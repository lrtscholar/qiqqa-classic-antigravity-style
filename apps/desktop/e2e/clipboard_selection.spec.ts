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

// A native drag of selected text is distinct from a Playwright dragTo
// on the clip's handle. Start over a real selected text rectangle.
async function dragSelection(page: Page, selector: string, part: string) {
  const pre = page.locator(selector);
  await pre.scrollIntoViewIfNeeded();
  const start = await pre.evaluate((el, part) => {
    (el as HTMLElement).focus();
    const range = document.createRange();
    if (part) {
      const node = el.firstChild!;
      const offset = node.textContent!.indexOf(part);
      if (offset < 0) throw new Error('Missing drag selection');
      range.setStart(node, offset);
      range.setEnd(node, offset + part.length);
    } else range.selectNodeContents(el);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.addEventListener('dragstart', (event) => {
      document.body.dataset.dragSource = event.target instanceof Text ? 'text' : 'element';
      document.body.dataset.dragPrevented = String(event.defaultPrevented);
    }, { once: true });
    const rect = Array.from(range.getClientRects()).find((r) => r.width && r.height)!;
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, part);
  const box = (await page.locator(field).boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.waitForTimeout(350);
  await page.mouse.move(x, y, { steps: 14 });
  await page.mouse.move(x + 3, y + 3);
  await page.mouse.up();
  await expect(page.locator('body')).toHaveAttribute('data-drag-source', 'text');
  await expect(page.locator('body')).toHaveAttribute('data-drag-prevented', 'true');
}

for (const mode of ['preview', 'partial tag', 'queue review'] as const) {
  test('Stack gesture protects the private note on native selection drag from ' + mode, async ({ page, pageErrors }) => {
    await privateNote(page);
    await prepareTransfer(page, 'obsidian');
    if (mode === 'queue review') {
      await page.evaluate(() => {
        navigator.clipboard.writeText = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
      });
      await page.locator('#cs-queue').click();
      await expect(page.locator('#status-toast')).toContainText('Could not copy');
      await page.locator('.cs-queue summary').press('Enter');
    } else await select(page, foreign);
    await dragSelection(page, mode === 'queue review' ? queued : preview, mode === 'partial tag' ? label : '');
    await expect(page.locator('#status-toast')).toContainText('drag the clip handle');
    await expect(page.locator(field)).toHaveValue(personal);
    expect(await guards(page)).toEqual([]);
    await installLocalNotesRequest(page);
    await reload(page);
    expect((await notes(page))[0].body).toBe(personal);
    expect(await linkedNotes(page)).toEqual([]);
    if (mode === 'queue review') expect((await stack(page)).queue.index).toBe(0);
    expect(pageErrors).toEqual([]);
  });
}

test('Stack gesture distinguishes a mixed selection from a real clip handle', async ({ page, pageErrors }) => {
  await privateNote(page);
  await prepareTransfer(page, 'obsidian');
  await select(page, foreign);
  const result = await page.locator(preview).evaluate((el) => {
    const outside = document.createElement('span');
    outside.textContent = 'Start outside the pane';
    el.closest('.cs-pane')!.before(outside);
    const range = document.createRange();
    range.setStart(outside.firstChild!, 2);
    range.setEnd(el.firstChild!, el.firstChild!.textContent!.length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', selection.toString());
    const drag = new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer });
    outside.firstChild!.dispatchEvent(drag);
    const cut = new ClipboardEvent('cut', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() });
    outside.firstChild!.dispatchEvent(cut);
    selection.removeAllRanges();
    return { canceled: drag.defaultPrevented, payload: dataTransfer.getData('text/plain'), cut: cut.defaultPrevented };
  });
  expect(result).toEqual({ canceled: true, payload: '', cut: true });
  await select(page, 'Local Ye excerpt');
  await page.locator('.cs-card').filter({ hasText: 'Local Ye excerpt' }).locator('.cs-grip').dragTo(page.locator(field));
  await expect(page.locator(field)).toHaveValue(/Local Ye excerpt/);
  const body = await page.locator(field).inputValue();
  expect(body).toContain(personal);
  expect(body).toContain(label);
  expect(body).not.toContain(foreign);
  await expect.poll(async () => (await notes(page))[0].body).toBe(body);
  await installLocalNotesRequest(page);
  await reload(page);
  const note = (await notes(page))[0];
  expect(note.body).toBe(body);
  expect(note.captured?.some((s) => s.source?.libraryId === 'default' && s.source.docId === 'doc-fsrs')).toBe(true);
  // A free-form personal note has no paper owner. The explicit Vault
  // destination, covered above, creates a separate scoped note.
  expect(await linkedNotes(page)).toEqual([]);
  expect(pageErrors).toEqual([]);
});

for (const setup of ['inactive select-all', 'canceled preview drag'] as const) {
  test('Stack drop keeps every saved character with ' + setup, async ({ page, pageErrors }) => {
    const original = 'Confidential R14';
    await privateNote(page, original);
    await prepareTransfer(page, 'obsidian');
    const note = page.locator(field);
    const grip = (text: string) => page.locator('.cs-card').filter({ hasText: text }).locator('.cs-grip');
    if (setup === 'canceled preview drag') {
      await select(page, foreign);
      // Unlike an explicit handle drop, dragging a native selection must
      // never insert the excerpt or disturb the personal text.
      await dragSelection(page, preview, '');
      await expect(note).toHaveValue(original);
    }
    await select(page, 'Local Ye excerpt');
    const passage = (await page.locator(preview).textContent())!;
    expect(passage).toContain('Local Ye excerpt');
    expect(passage).toContain(label);
    if (setup === 'inactive select-all') {
      await note.press('Control+a');
      await page.locator('#cs-format').focus();
      await expect(note).not.toBeFocused();
      expect(await note.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, original.length]);
    }
    const targetPosition = await note.evaluate((el) => ({ x: Math.floor(el.clientWidth * 0.75), y: Math.floor(el.clientHeight * 0.75) }));
    await grip('Local Ye excerpt').dragTo(note, { targetPosition });
    const expected = original + passage;
    await expect(note).toHaveValue(expected);
    await expect.poll(async () => (await notes(page))[0].body).toBe(expected);
    await installLocalNotesRequest(page);
    await reload(page);
    const saved = (await notes(page))[0];
    expect(saved.body).toBe(expected);
    expect(saved.captured?.map((span) => span.text).join('')).toBe(passage);
    expect(saved.captured?.some((span) => span.source?.libraryId === 'default' && span.source.docId === 'doc-fsrs')).toBe(true);
    expect(await linkedNotes(page)).toEqual([]);
    expect(await linkedNotes(page, review)).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}

test('Stack drop positioning leaves intentional Paste replacement intact', async ({ page, pageErrors }) => {
  await privateNote(page);
  await localQuote(page, 'Intentional replacement');
  await page.locator('#cs-to-system').click();
  await expect(page.locator('#status-toast')).toContainText('Copied 1 clip');
  const text = await fakeClipboard(page);
  await page.locator(field).press('Control+a');
  await pasteHead(page, field);
  await expect(page.locator(field)).toHaveValue(text);
  await expect.poll(async () => (await notes(page))[0].body).toBe(text);
  await reload(page);
  expect((await notes(page))[0].body).toBe(text);
  expect(pageErrors).toEqual([]);
});

test('Stack drop inserts into controls and rich text even with a stale range or no caret API', async ({ page, pageErrors }) => {
  await boot(page);
  await capture(page, 'XYZ');
  await select(page, 'XYZ');
  await page.locator('#cs-format').selectOption('plain');
  await expect.poll(async () => (await stack(page)).format).toBe('plain');
  const result = await page.evaluate((clip) => {
    const values: string[] = [];
    for (const rich of [false, true]) for (const fallback of [false, true]) {
      const target = rich ? document.createElement('div') : document.createElement('input');
      document.body.appendChild(target);
      if (target instanceof HTMLInputElement) {
        target.value = 'abcdef';
        target.focus();
        target.select();
        // Even a beforeinput listener that expands the range cannot turn
        // this drop into a replacement.
        target.addEventListener('beforeinput', () => target.select(), { once: true });
      } else {
        target.contentEditable = 'true';
        target.textContent = 'abcdef';
        target.focus();
        window.getSelection()!.selectAllChildren(target);
        document.dispatchEvent(new Event('selectionchange'));
      }
      document.querySelector<HTMLElement>('#cs-format')!.focus();
      Object.defineProperty(document, 'caretPositionFromPoint', {
        configurable: true, value: fallback ? undefined : () => ({ offsetNode: rich ? target.firstChild : target, offset: 3 }),
      });
      Object.defineProperty(document, 'caretRangeFromPoint', { configurable: true, value: undefined });
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('application/x-folio-clips+json', JSON.stringify([clip]));
      dataTransfer.setData('text/plain', clip.text);
      target.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
      values.push(target instanceof HTMLInputElement ? target.value : target.textContent!);
    }
    return values;
  }, (await stack(page)).clips[0]);
  expect(result).toEqual(['abcXYZdef', 'abcdefXYZ', 'abcXYZdef', 'abcdefXYZ']);
  await expect(page.locator('#status-toast')).toContainText('at the end of the field');
  expect(pageErrors).toEqual([]);
});

async function openDraft(page: Page, body: string, note = '') {
  await localQuote(page, body, note);
  await page.locator('.cs-card').filter({ hasText: body }).locator('[data-act="edit"]').click();
  await expect(page.locator('.cs-edit-text')).toHaveValue(body);
}

// A synthetic Cut has no default browser edit. Simulate that edit only
// when the event was allowed. The OS clipboard is never involved.
async function draftTransfer(page: Page, selector: string, part: string, gesture: 'copy' | 'cut', deleteByCut = true) {
  return page.locator(selector).evaluate((el, { part, gesture, deleteByCut }) => {
    const draft = el as HTMLTextAreaElement;
    draft.focus();
    const start = draft.value.indexOf(part);
    if (start < 0) throw new Error('Missing clip draft selection');
    draft.setSelectionRange(start, start + part.length);
    const clipboardData = new DataTransfer();
    const event = new ClipboardEvent(gesture, { bubbles: true, cancelable: true, clipboardData });
    const allowed = draft.dispatchEvent(event);
    const selected = draft.value.slice(draft.selectionStart, draft.selectionEnd);
    const text = allowed ? selected : clipboardData.getData('text/plain');
    if (allowed && gesture === 'cut' && deleteByCut) {
      draft.setRangeText('', draft.selectionStart, draft.selectionEnd, 'end');
      draft.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteByCut' }));
    }
    return { allowed, text, selected, remaining: draft.value };
  }, { part, gesture, deleteByCut });
}

for (const mode of ['copy', 'cut', 'cut annotation', 'unconfirmed cut'] as const) {
  test('Stack gesture keeps a draft reference literal after a restarted peer receives a ' + mode, async ({ page, pageErrors }) => {
    await privateNote(page);
    const sender = await peerOf(page, pageErrors);
    const annotation = mode === 'cut annotation';
    await openDraft(sender, annotation ? 'Review evidence' : literal, annotation ? literal : '');
    const part = annotation ? '[@ye2022stochastic]' : literal;
    const gesture = mode === 'copy' ? 'copy' : 'cut';
    const result = await draftTransfer(sender, annotation ? '.cs-edit-note' : '.cs-edit-text', part, gesture, mode !== 'unconfirmed cut');
    expect(result.selected).toBe(part);
    expect(result.text).toBe(part);
    expect(result.allowed).toBe(gesture === 'cut');
    expect(result.remaining).toBe(mode === 'cut' || annotation ? literal.replace(part, '') : literal);
    const receipts = await guards(sender);
    expect(receipts).toHaveLength(1);
    expect(JSON.parse(receipts[0][1])).toMatchObject({ sources: [], status: mode === 'unconfirmed cut' ? 'event' : 'confirmed' });
    expect(JSON.stringify(receipts)).not.toMatch(/ye2022stochastic|literally|doc-asreview/);
    await checkPrivate(page, sender, part);
    expect(pageErrors).toEqual([]);
  });
}

test('Stack gesture keeps ordinary text editable after a cut and paste', async ({ page, pageErrors }) => {
  await privateNote(page);
  const sender = await peerOf(page, pageErrors);
  await openDraft(sender, 'Keep ordinary text here.');
  const result = await draftTransfer(sender, '.cs-edit-text', 'ordinary text ', 'cut');
  expect(result.allowed).toBe(true);
  expect(result.remaining).toBe('Keep here.');
  await sender.locator('.cs-edit [data-act="save"]').click();
  await expect.poll(async () => (await stack(sender)).clips[0].text).toBe('Keep here.');
  await pasteAfterRestart(page, sender, result.text);
  await expect(page.locator(field)).toHaveValue(personal + result.text);
  await expect.poll(async () => (await notes(page))[0].body).toBe(personal + result.text);
  await installLocalNotesRequest(page);
  await reload(page);
  expect(await linkedNotes(page)).toEqual([]);
  expect(await linkedNotes(page, review)).toEqual([]);
  expect(pageErrors).toEqual([]);
});

for (const refusal of ['silent', 'quota'] as const) {
  test('Stack gesture retains the original draft selection and prior output on ' + refusal + ' cut refusal', async ({ page, pageErrors }) => {
    await privateNote(page);
    const sender = await peerOf(page, pageErrors);
    await prepareTransfer(sender, 'obsidian');
    await select(sender, foreign);
    await sender.locator('#cs-to-system').click();
    await expect(sender.locator('#status-toast')).toContainText('Copied 1 clip');
    const prior = await guards(sender);
    const original = await fakeClipboard(sender);
    await openDraft(sender, literal);
    await sender.evaluate((mode) => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (!key.startsWith('folio_clip_output/')) write.call(this, key, value);
        else if (mode === 'quota') throw new DOMException('Full', 'QuotaExceededError');
      };
    }, refusal);
    const result = await draftTransfer(sender, '.cs-edit-text', literal, 'cut');
    expect(result).toEqual({ allowed: false, text: '', selected: literal, remaining: literal });
    await expect(sender.locator('#status-toast')).toContainText('Check storage and retry');
    expect(await guards(sender)).toEqual(prior);
    await checkPrivate(page, sender, original);
    expect(pageErrors).toEqual([]);
  });
}

test('Stack gesture permits movement inside the draft and blocks an external native drop', async ({ page, pageErrors }) => {
  await privateNote(page);
  await openDraft(page, literal);
  const result = await page.locator('.cs-edit-text').evaluate((el) => {
    const input = el as HTMLTextAreaElement;
    input.focus();
    input.select();
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', input.value);
    const dispatch = (target: Element, type: string) => target.dispatchEvent(
      new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    const start = dispatch(input, 'dragstart');
    const same = dispatch(document.querySelector('.cs-edit-note')!, 'drop');
    const external = dispatch(document.querySelector('#obs-md-textarea')!, 'drop');
    dispatch(input, 'dragend');
    return { start, same, external, text: dataTransfer.getData('text/plain'), types: dataTransfer.types };
  });
  expect(result).toMatchObject({ start: true, same: true, external: false, text: literal });
  expect(result.types).not.toContain('application/x-folio-clips+json');
  await expect(page.locator('.cs-edit-text')).toHaveValue(literal);
  await expect(page.locator(field)).toHaveValue(personal);
  expect(pageErrors).toEqual([]);
});
