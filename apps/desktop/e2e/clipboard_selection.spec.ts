import type { Page } from '@playwright/test';
import { boot, expect, runPaletteAction, test } from './fixtures';
import {
  capture, fakeClipboard, installLocalNotesRequest, linkedNotes, notes, pasteHead, peerOf, prepareTransfer,
  select, stack, useTestClipboard,
} from './clipboard_transfer';

test.beforeEach(async ({ context }) => useTestClipboard(context));

const field = '#obs-md-textarea';
const personal = 'Private commentary';
const foreign = 'Foreign Smith excerpt';
const label = '[[@ye2022stochastic]]';
const literal = 'This token is cited literally: [@ye2022stochastic]';
const review = 'doc-asreview';
const source = 'vandeschoot2021open';
const preview = 'pre[aria-label="Formatted preview"]';
const queued = 'pre[aria-label="Queued clip"]';
const guards = (page: Page) => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('folio_clip_output/')));

async function privateNote(page: Page, body = personal) {
  await boot(page);
  await runPaletteAction(page, 'Open Markdown Research Notes');
  await page.locator('#obs-empty-new').click();
  await page.locator(field).fill(body);
  await expect.poll(async () => (await notes(page))[0]?.body).toBe(body);
}

async function reload(page: Page) {
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
}

async function pasteAfterRestart(page: Page, sender: Page, text: string, body = personal) {
  await sender.close();
  await reload(page);
  await runPaletteAction(page, 'Open Markdown Research Notes');
  await expect(page.locator(field)).toHaveValue(body);
  await page.evaluate((s) => navigator.clipboard.writeText(s), text);
  await page.locator(field).press('Control+End');
  await pasteHead(page, field);
}

async function checkPrivate(page: Page, sender: Page, text: string) {
  await pasteAfterRestart(page, sender, text);
  // Studio's Markdown editor remembers exact literal spans. Pasting into a
  // private note must never give it the identity of an unrelated paper.
  const expected = personal + text.replace(/\r\n?/g, '\n');
  await expect(page.locator(field)).toHaveValue(expected);
  await expect.poll(async () => (await notes(page))[0]?.body).toBe(expected);
  await installLocalNotesRequest(page);
  await reload(page);
  const note = (await notes(page))[0];
  expect(note.body).toBe(expected);
  expect(note.captured?.map((span) => span.text).join('')).toBe(expected.slice(personal.length));
  expect(await linkedNotes(page)).toEqual([]);
  expect(await linkedNotes(page, review)).toEqual([]);
}

async function localQuote(page: Page, body: string, note = '') {
  await capture(page, body, source, 'default', { docId: review, note });
  await select(page, body);
  await page.locator('#cs-format').selectOption('obsidian');
  await expect.poll(async () => (await stack(page)).format).toBe('obsidian');
  await expect(page.locator(preview)).toContainText('[[@' + source + ']]');
}

// Exercise the DOM copy listener with a real text range and a disposable
// event payload. Never issue a keyboard copy or touch the OS clipboard.
async function nativeCopy(page: Page, selector = preview, part = '', ignoreWrite = false) {
  const target = page.locator(selector);
  await expect(target).toBeVisible();
  return target.evaluate((el, { part, ignoreWrite }) => {
    (el as HTMLElement).focus();
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    const range = document.createRange();
    if (part) {
      const node = el.firstChild!;
      const start = node.textContent!.indexOf(part);
      if (start < 0) throw new Error('Expected fragment missing from preview');
      range.setStart(node, start);
      range.setEnd(node, start + part.length);
    } else range.selectNodeContents(el);
    selection.addRange(range);
    const intended = selection.toString();
    const clipboardData = new DataTransfer();
    if (ignoreWrite) clipboardData.setData = () => {};
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData });
    el.dispatchEvent(event);
    return { prevented: event.defaultPrevented, intended, text: event.defaultPrevented ? clipboardData.getData('text/plain') : intended };
  }, { part, ignoreWrite });
}

for (const mode of ['complete', 'partial tag', 'queue review', 'confirmed head', 'collection'] as const) {
  test('A native Stack selection protects a private note after both windows close or reload — ' + mode, async ({ page, pageErrors }) => {
    await privateNote(page);
    const sender = await peerOf(page, pageErrors);
    if (mode === 'collection') {
      await sender.keyboard.press('Control+Alt+v');
      await sender.locator('#cs-collection').check();
      await expect.poll(async () => (await stack(sender)).collectionMode).toBe(true);
    }
    await prepareTransfer(sender, 'obsidian');
    const clips = (await stack(sender)).clips;
    if (mode === 'queue review') {
      await sender.evaluate(() => {
        navigator.clipboard.writeText = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
      });
      await sender.locator('#cs-queue').click();
      await expect(sender.locator('#status-toast')).toContainText('Could not copy');
      await expect(sender.locator('#cs-q-retry')).toBeVisible();
      await sender.locator('#cs-format').selectOption('plain');
      await expect.poll(async () => (await stack(sender)).format).toBe('plain');
      await sender.locator('.cs-queue summary').press('Enter');
    } else if (mode === 'confirmed head') {
      await sender.locator('#cs-queue').click();
      await expect.poll(async () => (await stack(sender)).queue?.receipt?.confirmed).toBe(true);
      await select(sender, foreign);
    } else await select(sender, foreign);
    const result = await nativeCopy(sender, mode === 'queue review' ? queued : preview, mode === 'partial tag' ? label : '');
    expect(result.prevented).toBe(true);
    expect(result.text).toBe(result.intended);
    expect(result.text).toContain(label);
    if (mode === 'partial tag') expect(result.text).toBe(label);
    else expect(result.text).toContain(foreign);
    expect(result.text).not.toContain('Local Ye excerpt');
    const receipts = await guards(sender);
    expect(receipts).toHaveLength(1);
    expect(JSON.stringify(receipts)).not.toMatch(/Foreign Smith|peer-B|ye2022stochastic|doc-fsrs/);
    expect(JSON.parse(receipts[0][1]).sources).toHaveLength(mode === 'partial tag' ? 0 : 1);
    if (mode === 'confirmed head' || mode === 'queue review') {
      await expect.poll(async () => (await stack(sender)).queue?.receipt?.confirmed).toBe(false);
    }
    if (mode === 'confirmed head') {
      // Even successful insertion of identical bytes must not advance.
      await sender.evaluate(async (text) => {
        await navigator.clipboard.writeText(text);
        const target = document.createElement('textarea');
        target.id = 'ordinary-field';
        document.body.appendChild(target);
      }, result.text);
      await pasteHead(sender, '#ordinary-field');
      await expect(sender.locator('#ordinary-field')).toHaveValue(result.text);
      await expect(sender.locator('#cs-q-retry')).toBeVisible();
    }
    await checkPrivate(page, sender, result.text);
    expect((await stack(page)).clips).toEqual(clips);
    if (mode === 'confirmed head' || mode === 'queue review') expect((await stack(page)).queue.index).toBe(0);
    expect(pageErrors).toEqual([]);
  });
}

for (const location of ['quotation', 'annotation'] as const) {
  test('Copy all leaves the private note unassociated when another key appears in the ' + location, async ({ page, pageErrors }) => {
    await privateNote(page);
    const sender = await peerOf(page, pageErrors);
    if (location === 'quotation') await localQuote(sender, literal);
    else await localQuote(sender, 'A review passage', literal);
    await sender.locator('#cs-to-system').press('Enter');
    await expect(sender.locator('#status-toast')).toContainText('Copied 1 clip');
    const text = await fakeClipboard(sender);
    expect(text).toContain(literal);
    expect(text).toContain('[[@' + source + ']]');
    await checkPrivate(page, sender, text);
    expect(pageErrors).toEqual([]);
  });
}

test('The scoped export preserves a quoted reference and attributes the extract only to its source', async ({ page, pageErrors }) => {
  await privateNote(page);
  await localQuote(page, literal);
  await page.locator('[data-target="vault"]').click();
  await expect.poll(async () => (await notes(page)).length).toBe(2);
  await installLocalNotesRequest(page);
  await reload(page);
  expect(await linkedNotes(page)).toEqual([]);
  const linked = await linkedNotes(page, review);
  expect(linked).toHaveLength(1);
  expect(linked[0].markdown).toContain(literal);
  expect(linked[0].markdown).toContain(`[[@folio://doc/${review}?library=default|@${source}]]`);
  expect(linked[0].markdown).not.toContain(personal);
  expect((await notes(page)).some((note) => note.body === personal)).toBe(true);
  expect(pageErrors).toEqual([]);
});

test('A local preview preserves the original source separately from an authored citation', async ({ page, pageErrors }) => {
  const authored = 'My comparison [@tufte2001visual].\n';
  await privateNote(page, authored);
  const sender = await peerOf(page, pageErrors);
  await localQuote(sender, 'Review evidence');
  const result = await nativeCopy(sender);
  expect(result.text).toBe(result.intended);
  await pasteAfterRestart(page, sender, result.text, authored);
  const expected = authored + result.text;
  await expect(page.locator(field)).toHaveValue(expected);
  await expect.poll(async () => (await notes(page))[0]?.body).toBe(expected);
  await installLocalNotesRequest(page);
  await reload(page);
  const note = (await notes(page))[0];
  expect(note.body).toBe(expected);
  expect(note.captured?.some((s) => s.source?.libraryId === 'default' && s.source.docId === review)).toBe(true);
  expect((await linkedNotes(page, 'doc-vanilla')).map((n) => n.id)).toEqual([note.id]);
  expect(await linkedNotes(page)).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('Writer recognizes only the generated label when copying a preview and a literal fragment', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Writer Pro');
  const field = '#aos-w-body-ta';
  await page.locator(field).fill('My draft. ');
  const sender = await peerOf(page, pageErrors);
  await localQuote(sender, literal);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('folio_office_stats_lab_v1:default')!).writer);
  let expected = 'My draft. ';
  for (const part of ['', '[@ye2022stochastic]']) {
    const { text } = await nativeCopy(sender, preview, part);
    expected += text;
    await page.evaluate((s) => navigator.clipboard.writeText(s), text);
    await page.locator(field).press('Control+End');
    await pasteHead(page, field);
    await expect(page.locator(field)).toHaveValue(expected);
    await expect.poll(async () => (await saved()).bodyMarkdown).toBe(expected);
  }
  await sender.close();
  await reload(page);
  await runPaletteAction(page, 'Writer Pro');
  await expect(page.locator(field)).toHaveValue(expected);
  await expect(page.locator('.aos-root')).toContainText('1 cited');
  const writer = await saved();
  expect(writer.bindings).toHaveLength(1);
  expect(writer.bindings[0]).toMatchObject({ docId: review, libraryId: 'default' });
  const passages = writer.captured.map((s: { text: string }) => s.text).join('');
  expect(passages.match(/\[@ye2022stochastic\]/g)).toHaveLength(2);
  expect(writer.captured.at(-1).source).toBeUndefined();
  expect(pageErrors).toEqual([]);
});

for (const failure of ['storage refusal', 'silent event refusal'] as const) {
  test('A native selection retains the previous output after ' + failure, async ({ page, pageErrors }) => {
    await privateNote(page);
    const sender = await peerOf(page, pageErrors);
    await prepareTransfer(sender, 'obsidian');
    await select(sender, foreign);
    await sender.locator('#cs-to-system').click();
    await expect(sender.locator('#status-toast')).toContainText('Copied 1 clip');
    const first = await fakeClipboard(sender);
    const prior = await guards(sender);
    await select(sender, 'Local Ye excerpt');
    if (failure === 'storage refusal') await sender.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, value) {
        if (!k.startsWith('folio_clip_output/')) write.call(this, k, value);
      };
    });
    const result = await nativeCopy(sender, preview, '', failure === 'silent event refusal');
    expect(result.prevented).toBe(true);
    expect(result.text).toBe('');
    await expect(sender.locator('#status-toast')).toContainText('Could not');
    expect(await guards(sender)).toEqual(expect.arrayContaining(prior));
    await checkPrivate(page, sender, first);
    expect(pageErrors).toEqual([]);
  });
}
