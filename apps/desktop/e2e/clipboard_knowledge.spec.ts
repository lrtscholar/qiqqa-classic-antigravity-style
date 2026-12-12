import type { Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';
import type { PersistedKnowledgeSuitesState as Suite } from '../src/knowledge_types';

const key = 'folio_knowledge_suites_v1';
const saved = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as Suite | null, key);
const notes = async (page: Page) => (await saved(page))?.obsidian.notes ?? [];
const cards = async (page: Page) => (await saved(page))?.anki.cards ?? [];

test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await context.addInitScript(() => {
    let text = '';
    Object.defineProperty(navigator, 'clipboard', { value: {
      readText: async () => text, writeText: async (s: string) => { text = s; },
    } });
  });
});

async function peerOf(page: Page, errors: string[]) {
  const peer = await page.context().newPage();
  peer.on('pageerror', (err) => errors.push(err.message));
  await peer.addInitScript((k) => window.addEventListener('storage', (event) => {
    if (event.key === k) event.stopImmediatePropagation();
  }, true), key);
  await boot(peer);
  return peer;
}

async function capture(page: Page, text: string, source = 'ye2022stochastic', library = 'default') {
  expect(await page.evaluate(({ text, source, library }) => !window.dispatchEvent(new CustomEvent('folio:clip', {
    cancelable: true, detail: source ? {
      text, contentType: 'quote', sourceLibraryId: library, sourceDocId: 'doc-fsrs', citekey: source, page: 3,
    } : { text },
  })), { text, source, library })).toBe(true);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('folio_clip_pending/')))).toEqual([]);
}

async function select(page: Page, ...texts: string[]) {
  if (!await page.locator('.cs-pane').isVisible()) await page.keyboard.press('Control+Alt+v');
  await expect(page.locator('.cs-pane')).toBeVisible();
  const clear = page.locator('#cs-sel-none');
  if (await clear.isEnabled()) await clear.click();
  for (const text of texts) await page.locator('.cs-card').filter({ hasText: text }).locator('.cs-check').click();
}

async function send(page: Page, text: string) {
  await capture(page, text);
  await select(page, text);
  await page.locator('[data-target="vault"]').click();
  await expect.poll(async () => (await notes(page)).some((n) => n.body.includes(text))).toBe(true);
}

test('a stale export rereads the latest excerpt and typed Markdown even without Knowledge storage events', async ({ page, pageErrors }) => {
  await boot(page);
  const stale = await peerOf(page, pageErrors);
  await send(stale, 'First selected passage');
  await send(page, 'Second selected passage');
  const editor = page.locator('#obs-md-textarea');
  await expect(editor).toHaveValue(/Second selected passage/);
  const writing = (await editor.inputValue()) + '\nUnique paragraph written here.  \n\n';
  await editor.fill(writing);
  await expect.poll(async () => (await notes(stale))[0]?.body).toBe(writing);
  await send(stale, 'Third selected passage');
  await stale.reload();
  await expect(stale.locator('.qiqqa-statusbar')).toBeVisible();
  const result = await notes(stale);
  expect(result).toHaveLength(1);
  expect(result[0].body.startsWith(writing)).toBe(true);
  for (const text of ['First', 'Second', 'Third']) expect(result[0].body.split(text + ' selected passage')).toHaveLength(2);
  expect(pageErrors).toEqual([]);
});

test('unknown or inconsistent sources do not inherit a literature note, deck or card link', async ({ page, pageErrors }) => {
  await boot(page);
  await send(page, 'Original evidence');
  const original = (await notes(page))[0];
  expect(original.citationSource).toBe('literature');
  await capture(page, 'Personal observation', '');
  await select(page, 'Original evidence', 'Personal observation');
  await page.locator('[data-target="vault"]').click();
  await expect.poll(async () => (await notes(page)).length).toBe(2);
  let result = await notes(page);
  expect(result[0]).toMatchObject({ citationSource: 'snapshot', folder: '00 Inbox / Fleeting' });
  expect(result[0].citationLibraryId).toBeUndefined();
  expect(result[0].frontmatter.docId).toBeUndefined();
  expect(result[0].body).toContain('Original evidence');
  expect(result[0].body).toContain('Personal observation');
  expect(result[1]).toEqual(original);
  await select(page, 'Original evidence', 'Personal observation');
  await page.locator('[data-target="anki"]').click();
  await expect.poll(async () => (await cards(page)).length).toBe(2);
  const pair = await cards(page);
  expect(pair.every((c) => c.deck_id === 'Clipboard::Mixed')).toBe(true);
  expect(pair.filter((c) => c.source_anchor_id)).toHaveLength(1);
  await capture(page, 'Mismatched source', 'another-paper');
  await select(page, 'Original evidence', 'Mismatched source');
  await page.locator('[data-target="vault"]').click();
  await expect.poll(async () => (await notes(page)).length).toBe(3);
  result = await notes(page);
  expect(result[0].citationSource).toBe('snapshot');
  expect(result[0].citationLibraryId).toBeUndefined();
  expect(result[2]).toEqual(original);
  expect(pageErrors).toEqual([]);
});

test('two exports share the same writer without Web Locks or Knowledge storage notifications', async ({ page, context, pageErrors }) => {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined });
    window.addEventListener('storage', (event) => {
      if (event.key === 'folio_knowledge_suites_v1') event.stopImmediatePropagation();
    }, true);
  });
  await boot(page);
  const peer = await peerOf(page, pageErrors);
  await capture(page, 'Simultaneous one');
  await capture(peer, 'Simultaneous two');
  await select(page, 'Simultaneous one');
  await select(peer, 'Simultaneous two');
  for (const target of ['vault', 'anki']) {
    if (target === 'anki') {
      await select(page, 'Simultaneous one');
      await select(peer, 'Simultaneous two');
    }
    await Promise.all([page, peer].map((p) => p.locator('[data-target="' + target + '"]').click()));
    if (target === 'vault') {
      await expect.poll(async () => (await notes(page))[0]?.body.split('Simultaneous ').length).toBe(3);
    } else {
      await expect.poll(async () => (await cards(page)).length).toBe(2);
    }
  }
  await page.reload();
  expect(await notes(page)).toHaveLength(1);
  const text = (await notes(page))[0].body;
  expect(text).toContain('Simultaneous one');
  expect(text).toContain('Simultaneous two');
  expect(new Set((await cards(page)).map((c) => c.id)).size).toBe(2);
  expect(pageErrors).toEqual([]);
});

test('a conflicting editor keeps its draft after blur and can recover it as a separate note', async ({ page, pageErrors }) => {
  await boot(page);
  const stale = await peerOf(page, pageErrors);
  await send(stale, 'Existing source text');
  const editor = stale.locator('#obs-md-textarea');
  await expect(editor).toHaveValue(/Existing source text/);
  const prior = await editor.inputValue();
  await send(page, 'A later excerpt');
  const draft = prior + '\nA conflicting paragraph';
  await editor.fill(draft);
  await expect(stale.getByLabel('Unsaved draft')).toHaveValue(draft);
  await editor.blur();
  expect(await stale.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
  expect((await notes(page))[0].body).toContain('A later excerpt');
  await stale.getByRole('button', { name: 'Save as new note' }).click();
  await expect.poll(async () => (await notes(page)).length).toBe(2);
  await stale.reload();
  const result = await notes(stale);
  expect(result[0].body).toBe(draft);
  expect(result[0].citationLibraryId).toBeUndefined();
  expect(result[0].capturedPapers).toEqual([]);
  expect(result[1].body).toContain('A later excerpt');
  expect(result[1].body).not.toContain('A conflicting paragraph');
  expect(pageErrors).toEqual([]);
});

test('a stale Notion chooser appends after the newest memo and preserves cards from another tab', async ({ page, pageErrors }) => {
  await boot(page);
  const stale = await peerOf(page, pageErrors);
  await capture(stale, 'Initial database excerpt');
  await select(stale, 'Initial database excerpt');
  await stale.locator('[data-target="notion"]').click();
  await stale.locator('#cs-n-title').fill('Research questions');
  await stale.locator('#cs-n-go').click();
  const memo = async (tab: Page) => (await saved(tab))?.notion.databases[0]?.rows[0]?.notesMd;
  await expect.poll(() => memo(page)).toContain('Initial database excerpt');
  await capture(stale, 'Second database excerpt');
  await select(stale, 'Second database excerpt');
  await stale.locator('[data-target="notion"]').click();
  await stale.locator('#cs-n-row').selectOption({ label: 'Research questions' });
  await runPaletteAction(page, 'Notion');
  await page.locator('button[data-db-peek]').first().click();
  const field = page.locator('#not-peek-md');
  const writing = (await field.inputValue()) + '\nMy latest memo.  \n';
  await field.fill(writing);
  await expect.poll(() => memo(stale)).toBe(writing);
  await capture(page, 'Additional flashcard question');
  await select(page, 'Additional flashcard question');
  await page.locator('[data-target="anki"]').click();
  await expect.poll(async () => (await cards(stale)).length).toBe(1);
  await stale.locator('#cs-n-go').click();
  await expect.poll(() => memo(stale)).toContain('Second database excerpt');
  await stale.reload();
  expect((await memo(stale))?.startsWith(writing)).toBe(true);
  expect(await cards(stale)).toHaveLength(1);
  expect((await saved(stale))?.notion.databases[0].rows).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});

test('quota refusal leaves the last save intact and an editable draft can be retried', async ({ page, pageErrors }) => {
  await page.addInitScript((key) => {
    let full = false;
    const set = Storage.prototype.setItem;
    window.addEventListener('set-quota', (event) => { full = (event as CustomEvent<boolean>).detail; });
    Storage.prototype.setItem = function (k, value) {
      if (k === key && full) {
        document.documentElement.dataset.failedKnowledge = 'yes';
        throw new DOMException('No space', 'QuotaExceededError');
      }
      return set.call(this, k, value);
    };
  }, key);
  const quota = (full: boolean) => page.evaluate((detail) => {
    delete document.documentElement.dataset.failedKnowledge;
    window.dispatchEvent(new CustomEvent('set-quota', { detail }));
  }, full);
  await boot(page);
  await send(page, 'Saved before storage refusal');
  const editor = page.locator('#obs-md-textarea');
  await expect(editor).toHaveValue(/Saved before storage refusal/);
  const before = await editor.inputValue();
  await quota(true);
  const writing = before + '\nUnsaved paragraph for retry';
  await editor.fill(writing);
  await expect(page.getByLabel('Unsaved draft')).toHaveValue(writing);
  expect((await notes(page))[0].body).toBe(before);
  await quota(false);
  await page.getByRole('button', { name: 'Retry save' }).click();
  await expect.poll(async () => (await notes(page))[0].body).toBe(writing);
  await expect(page.getByLabel('Unsaved draft')).toHaveCount(0);

  await capture(page, 'Refused clip for later');
  await select(page, 'Refused clip for later');
  for (const target of ['vault', 'anki']) {
    await quota(true);
    await page.locator('[data-target="' + target + '"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-failed-knowledge', 'yes');
    expect((await notes(page))[0].body).toBe(writing);
    expect(await cards(page)).toHaveLength(0);
  }
  await quota(false);
  await page.locator('[data-target="vault"]').click();
  await expect.poll(async () => (await notes(page))[0].body).toContain('Refused clip for later');
  await page.reload();
  const after = (await notes(page))[0].body;
  expect(after.startsWith(writing)).toBe(true);
  expect(after.split('Refused clip for later')).toHaveLength(2);
  expect(await cards(page)).toHaveLength(0);
  expect(pageErrors).toEqual([]);
});

test('queued keystrokes and late storage events keep the last input and cursor', async ({ page, pageErrors }) => {
  await boot(page);
  await send(page, 'Saved before delayed typing');
  const editor = page.locator('#obs-md-textarea');
  await expect(editor).toHaveValue(/Saved before delayed typing/);
  const before = await editor.inputValue();
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    void navigator.locks.request('folio-home-knowledge-writes', () => new Promise<void>((release) => {
      window.addEventListener('release-knowledge-test', () => release(), { once: true });
      resolve();
    })).catch(reject);
  }));
  const latest = before + '\nThe finished paragraph';
  try {
    await editor.fill(before + '\nFirst draft');
    await editor.fill(before + '\nSecond draft');
    await editor.fill(latest);
    await editor.evaluate((input: HTMLTextAreaElement) => {
      input.setSelectionRange(3, 7);
      window.dispatchEvent(new StorageEvent('storage', { key: 'folio_knowledge_suites_v1', newValue: '{}' }));
    });
    expect((await notes(page))[0].body).toBe(before);
    expect(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event('release-knowledge-test')));
  }
  await expect.poll(async () => (await notes(page))[0]?.body).toBe(latest);
  await expect(editor).toBeFocused();
  expect(await editor.evaluate((input: HTMLTextAreaElement) => [input.selectionStart, input.selectionEnd])).toEqual([3, 7]);
  await editor.blur();
  await expect(editor).toHaveValue(latest);
  expect(pageErrors).toEqual([]);
});

test('a split pane cannot overwrite a peer excerpt and can save its text separately', async ({ page, pageErrors }) => {
  await boot(page);
  await send(page, 'Initial split excerpt');
  const stale = await peerOf(page, pageErrors);
  await runPaletteAction(stale, 'Open Split Studio');
  await stale.locator('[data-pkind]').first().selectOption('note');
  const editor = stale.locator('[data-nbody]').first();
  await expect(editor).toHaveValue(/Initial split excerpt/);
  const draft = (await editor.inputValue()) + '\nPending work from split view';
  await editor.fill(draft);
  await send(page, 'Later split excerpt');
  await stale.locator('[data-nsave]').first().click();
  await expect(stale.locator('[data-ncopy]').first()).toBeVisible();
  await expect(editor).toHaveValue(draft);
  const original = (await notes(page))[0];
  expect(original.body).toContain('Later split excerpt');
  expect(original.body).not.toContain('Pending work from split view');
  await stale.locator('[data-ncopy]').first().click();
  await expect.poll(async () => (await notes(page)).length).toBe(2);
  const result = await notes(page);
  expect(result[0].body).toBe(draft);
  expect(result[0].citationLibraryId).toBeUndefined();
  expect(result[0].capturedPapers).toEqual([]);
  expect(result[1]).toEqual(original);
  expect(pageErrors).toEqual([]);
});

test('manual sync and a real Reader highlight preserve the full clipped passage and typed text', async ({ page, pageErrors }) => {
  await boot(page);
  const excerpt = 'A verbatim sentence I want to keep.';
  await send(page, excerpt);
  const editor = page.locator('#obs-md-textarea');
  await expect(editor).toHaveValue(/A verbatim sentence/);
  const typed = '\nMy own interpretation with two spaces.  \n\n';
  const writing = (await editor.inputValue()) + typed;
  await editor.fill(writing);
  await editor.blur();
  await expect.poll(async () => (await notes(page))[0]?.body).toBe(writing);
  const id = (await notes(page))[0].id;
  const suffix = writing.slice(writing.indexOf('## Clipped excerpts'));
  expect(suffix).toContain(excerpt);
  await page.locator('#obs-lit-doc-picker').selectOption('doc-fsrs');
  const body = async () => (await notes(page)).find((n) => n.id === id)?.body;
  await expect.poll(body).toContain('Synced Highlights & Claims');
  expect((await body())?.endsWith(suffix)).toBe(true);
  const synced = await body();
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open="doc-fsrs"]').first().click();
  const text = page.locator('#pr-stage [data-pdf-text-layer="1"] span').nth(3);
  await expect(text).toBeVisible({ timeout: 15000 });
  await clickToolbarButton(page, '#pr-tool-hl');
  await text.evaluate((span) => {
    const range = document.createRange();
    range.selectNodeContents(span);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    span.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await expect.poll(body).not.toBe(synced);
  await expect.poll(body).toMatch(/Synced Highlights & Claims \([1-9]/);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect((await body())?.endsWith(suffix)).toBe(true);
  expect(await notes(page)).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});

for (const noLocks of [false, true]) {
  test(`renaming the clipped paper keeps both writers usable before reload (Web Locks ${noLocks ? 'off' : 'on'})`, async ({ page, pageErrors }) => {
    if (noLocks) await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }));
    await boot(page);
    const old = 'ye2022stochastic', next = 'ye2022learning';
    const quote = 'Original excerpt with @ye2022stochastic in its text';
    await send(page, quote);
    const before = (await notes(page))[0];
    const original = before.body.slice(before.body.indexOf('## Clipped excerpts'));
    expect(original).toContain(quote);
    await runPaletteAction(page, 'Open Qiqqa BibTeX Sniffer Wizard');
    const input = page.locator('#snf-f-key');
    await expect(input).toBeVisible();
    for (let i = 0; i < 6 && (await input.inputValue()) !== old; i++) await clickToolbarButton(page, '#snf-next');
    await expect(input).toHaveValue(old);
    await input.fill(next);
    await input.press('Tab');
    const current = async () => (await notes(page)).find((note) => note.id === before.id);
    await expect.poll(async () => (await current())?.frontmatter.citekey).toBe(next);
    expect((await current())?.body.endsWith(original)).toBe(true);
    const stack = () => page.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1')!).clips);
    expect(await stack()).toMatchObject([{ text: quote, citekey: next }]);
    const extra = 'Second passage after changing a key';
    await capture(page, extra, next);
    await select(page, extra);
    await page.locator('[data-target="vault"]').click();
    await expect.poll(async () => (await current())?.body).toContain(extra);
    await page.reload();
    await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
    expect(await stack()).toHaveLength(2);
    expect(await notes(page)).toHaveLength(1);
    expect((await current())?.body).toContain(original);
    expect(pageErrors).toEqual([]);
  });
}

// Exercise the real window listener. Only the IPC transport is simulated.
type ApiReply = { status: number; body: { notes: { id: string; markdown: string }[] } };
async function installLocalNotesRequest(page: Page) {
  await page.addInitScript(() => {
    const host = window as Window & { __TAURI_INTERNALS__?: unknown; requestTestNotes?: () => Promise<unknown> };
    let send: ((event: unknown) => void) | undefined;
    let reply: (result: unknown) => void;
    const wire = {
      transformCallback: (fn: unknown) => fn,
      invoke: async (name: string, args: { event: string; handler: (e: unknown) => void }) => {
        if (name === 'load_studio_suite_snapshot') return { entries: {} };
        if (name === 'save_studio_suite_snapshot') return { written: 0 };
        if (name === 'plugin:event|listen' && args.event === 'folio://local-api-request') {
          send = args.handler;
          delete host.__TAURI_INTERNALS__;
          return 1;
        }
        if (name === 'resolve_local_api_request') {
          delete host.__TAURI_INTERNALS__;
          reply(args);
          return true;
        }
        return null;
      },
    };
    host.__TAURI_INTERNALS__ = wire;
    host.requestTestNotes = () => new Promise((resolve, reject) => {
      reply = resolve;
      if (!send) return reject(new Error('Local read handler was not installed.'));
      host.__TAURI_INTERNALS__ = wire;
      send({ payload: { id: 93, request: { kind: 'itemNotes', id: 'doc-fsrs' } } });
    });
  });
}

async function linkedNotes(page: Page) {
  const result = await page.evaluate(() =>
    (window as Window & { requestTestNotes: () => Promise<ApiReply> }).requestTestNotes());
  expect(result.status).toBe(200);
  return result.body.notes;
}

const stack = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1')!));
const fakeClipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

async function prepareTransfer(page: Page, format: string) {
  await capture(page, 'Foreign Smith excerpt', 'ye2022stochastic', 'peer-B');
  await capture(page, 'Local Ye excerpt');
  await select(page, 'Foreign Smith excerpt', 'Local Ye excerpt');
  await page.locator('#cs-format').selectOption(format);
  await expect.poll(async () => (await stack(page)).format).toBe(format);
}

async function pasteHead(page: Page, selector: string, cancel?: 'paste' | 'beforeinput') {
  await page.locator(selector).evaluate(async (el, cancel) => {
    const data = new DataTransfer();
    data.setData('text/plain', (await navigator.clipboard.readText()).replace(/\n/g, '\r\n'));
    if (cancel) el.addEventListener(cancel, (e) => e.preventDefault(), { once: true });
    const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (el.dispatchEvent(paste)) document.execCommand('insertText', false, data.getData('text/plain'));
  }, cancel);
}

for (const changed of [false, true]) test(`Stack transfer: a refused FIFO paste or drop keeps an ordinary note private after reload (format change ${changed})`, async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Markdown Research Notes');
  await page.locator('#obs-empty-new').click();
  const note = page.locator('#obs-md-textarea');
  await note.fill('Private commentary');
  await prepareTransfer(page, 'obsidian');
  await page.locator('#cs-queue').click();
  await expect.poll(() => fakeClipboard(page)).toContain('Foreign Smith excerpt');
  const copied = await fakeClipboard(page);
  if (changed) await page.locator('#cs-format').selectOption('bulleted');
  await note.press('Control+End');
  await pasteHead(page, '#obs-md-textarea');
  expect(await fakeClipboard(page)).toBe(copied);
  await expect(page.locator('#status-toast')).toContainText('Clipboard Stack → Obsidian note');
  await expect(note).toHaveValue('Private commentary');
  await page.locator('.cs-grip').first().dragTo(note);
  await expect(note).toHaveValue('Private commentary');
  await expect.poll(async () => (await notes(page))[0].body).toBe('Private commentary');
  await installLocalNotesRequest(page);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect((await stack(page)).queue.index).toBe(0);
  expect((await notes(page))[0].body).toBe('Private commentary');
  expect(await linkedNotes(page)).toEqual([]);
  expect(pageErrors).toEqual([]);
});

for (const changed of [false, true]) test(`Stack transfer: canceled FIFO paste and Writer ownership after reload (format change ${changed})`, async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Writer Pro');
  const body = page.locator('#aos-w-body-ta');
  await body.fill('My draft. ');
  await prepareTransfer(page, 'bulleted');
  await page.locator('#cs-queue').click();
  await expect.poll(() => fakeClipboard(page)).toContain('Foreign Smith excerpt');
  const copied = await fakeClipboard(page);
  if (changed) await page.locator('#cs-format').selectOption('plain');
  await body.press('Control+End');
  for (const cancel of ['paste', 'beforeinput'] as const) {
    await pasteHead(page, '#aos-w-body-ta', cancel);
    await expect(body).toHaveValue('My draft. ');
    expect((await stack(page)).queue.index).toBe(0);
  }
  await pasteHead(page, '#aos-w-body-ta');
  await expect(body).toHaveValue('My draft. ' + copied);
  await expect.poll(() => fakeClipboard(page)).toContain('Local Ye excerpt');
  if (changed) expect(await fakeClipboard(page)).toBe('Local Ye excerpt');
  const writer = () => page.evaluate(() => JSON.parse(localStorage.getItem('folio_office_stats_lab_v1')!).writer);
  await expect.poll(async () => (await writer()).passages?.length).toBe(1);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Writer Pro');
  await expect(page.locator('.aos-root')).toContainText('0 cited');
  await expect(body).toHaveValue(/Foreign Smith excerpt/);
  expect((await stack(page)).queue.index).toBe(1);
  await select(page, 'Foreign Smith excerpt', 'Local Ye excerpt');
  if (changed) await page.locator('#cs-format').selectOption('bulleted');
  await page.locator('.cs-grip').first().dragTo(body);
  await expect(body).toHaveValue(/Local Ye excerpt/);
  await expect.poll(async () => (await writer()).passages?.length).toBe(3);
  expect((await writer()).passages.filter((p: { tag?: unknown }) => p.tag)).toHaveLength(1);
  await body.blur();
  await expect(page.locator('.aos-root')).toContainText('1 cited');
  expect(pageErrors).toEqual([]);
});

test('Stack transfer: real mixed canvas drag exposes only the scoped local paper after reload', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Markdown Research Notes');
  await page.locator('[data-obs-mode=canvas]').first().click();
  await prepareTransfer(page, 'obsidian');
  await page.locator('.cs-grip').first().dragTo(page.locator('#obs-canvas-viewport'));
  await expect.poll(async () => (await saved(page))?.obsidian.canvases[0].nodes.length).toBe(2);
  const nodes = (await saved(page))!.obsidian.canvases[0].nodes;
  expect(nodes[0].sourceLibraryId).toBe('peer-B');
  expect(nodes[0].docId).toBeUndefined();
  expect(nodes[1].docId).toBe('doc-fsrs');
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Open Markdown Research Notes');
  await expect(page.locator('[aria-label="Open the source paper"]')).toHaveCount(1);
  await expect(page.locator('[data-cnode-id="' + nodes[0].id + '"] [data-fks-open-doc]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('Stack transfer: stopped FIFO and manually copied clips keep their original scope without stepping a queue', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Markdown Research Notes');
  await page.locator('#obs-empty-new').click();
  const note = page.locator('#obs-md-textarea');
  await note.fill('Private text.');
  await prepareTransfer(page, 'obsidian');
  await page.locator('#cs-queue').click();
  await expect.poll(() => fakeClipboard(page)).toContain('Foreign Smith excerpt');
  await page.locator('#cs-q-stop').click();
  await expect.poll(async () => (await stack(page)).queue).toBeNull();
  await page.locator('#cs-format').selectOption('plain');
  await note.press('Control+End');
  await pasteHead(page, '#obs-md-textarea');
  await expect(page.locator('#status-toast')).toContainText('Clipboard Stack → Obsidian note');
  await expect(note).toHaveValue('Private text.');
  expect((await stack(page)).queue).toBeNull();

  await page.locator('#cs-format').selectOption('obsidian');
  await page.locator('#cs-queue').click();
  await expect.poll(async () => (await stack(page)).queue?.index).toBe(0);
  await select(page, 'Foreign Smith excerpt');
  await page.locator('#cs-to-system').click();
  await expect(page.locator('#status-toast')).toContainText('Copied 1 clip');
  await note.press('Control+End');
  await pasteHead(page, '#obs-md-textarea');
  await expect(page.locator('#status-toast')).toContainText('Clipboard Stack → Obsidian note');
  await expect(note).toHaveValue('Private text.');
  await expect.poll(async () => (await notes(page))[0].body).toBe(await note.inputValue());
  expect((await stack(page)).queue.index).toBe(0);
  await installLocalNotesRequest(page);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect(await linkedNotes(page)).toEqual([]);
  expect(pageErrors).toEqual([]);
});

for (const mode of ['obsidian', 'bulleted', 'legacy'] as const) {
  test(`Shared FIFO keeps a private note out of another paper's API response (${mode})`, async ({ page, pageErrors }) => {
    await boot(page);
    await runPaletteAction(page, 'Open Markdown Research Notes');
    await page.locator('#obs-empty-new').click();
    const note = page.locator('#obs-md-textarea');
    await note.fill('Private commentary');
    await expect.poll(async () => (await notes(page))[0]?.body).toBe('Private commentary');
    await page.keyboard.press('Control+Alt+v');
    const sender = await peerOf(page, pageErrors);
    await prepareTransfer(sender, mode === 'legacy' ? 'obsidian' : mode);
    await sender.locator('#cs-queue').click();
    await expect.poll(async () => (await stack(sender)).queue?.receipt?.confirmed).toBe(true);
    const copied = await fakeClipboard(sender);
    expect(copied).toContain('Foreign Smith excerpt');
    await expect(page.locator('.cs-queue')).toContainText('clip 1 of 2');
    if (mode !== 'obsidian') {
      await sender.locator('#cs-format').selectOption('plain');
      await expect.poll(async () => (await stack(sender)).format).toBe('plain');
      if (mode === 'legacy') await sender.evaluate(() => {
        const key = 'folio_clip_stack_v1';
        const stored = JSON.parse(localStorage.getItem(key)!);
        delete stored.queue.receipt;
        localStorage.setItem(key, JSON.stringify(stored));
      });
      await page.reload();
      await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
      await runPaletteAction(page, 'Open Markdown Research Notes');
    }
    // Deliver the sender's exact bytes to the other window's in-memory clipboard.
    await page.evaluate((text) => navigator.clipboard.writeText(text), copied);
    await note.press('Control+End');
    await pasteHead(page, '#obs-md-textarea');
    await expect(page.locator('#status-toast')).toContainText('Clipboard Stack → Obsidian note');
    await expect(note).toHaveValue('Private commentary');
    expect((await stack(sender)).queue.index).toBe(0);
    expect(await fakeClipboard(page)).toBe(copied);
    await installLocalNotesRequest(page);
    await page.reload();
    await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
    expect((await stack(page)).queue.index).toBe(0);
    expect((await notes(page))[0].body).toBe('Private commentary');
    expect(await linkedNotes(page)).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}

test('Shared FIFO leaves the clipboard alone when reservation storage fails and reports failed confirmation', async ({ page, pageErrors }) => {
  await boot(page);
  await prepareTransfer(page, 'obsidian');
  await page.evaluate(async () => {
    await navigator.clipboard.writeText('Earlier clipboard');
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === 'folio_clip_stack_v1') {
        const mode = document.body.dataset.refusal;
        if (mode === 'silent') return;
        if (mode === 'quota' || (mode === 'confirm' && JSON.parse(value).queue?.receipt?.confirmed)) {
          throw new DOMException('No space', 'QuotaExceededError');
        }
      }
      set.call(this, name, value);
    };
  });
  for (const mode of ['quota', 'silent', 'confirm']) {
    await page.evaluate((mode) => { document.body.dataset.refusal = mode; }, mode);
    await page.locator('#cs-queue').click();
    if (mode === 'confirm') {
      await expect(page.locator('#status-toast')).toContainText('could not confirm');
      expect(await fakeClipboard(page)).toContain('Foreign Smith excerpt');
      expect((await stack(page)).queue.receipt.confirmed).toBe(false);
    } else {
      await expect(page.locator('#status-toast')).toContainText('clipboard is unchanged');
      expect(await fakeClipboard(page)).toBe('Earlier clipboard');
      expect((await stack(page)).queue).toBeNull();
    }
  }
  await page.evaluate(() => { delete document.body.dataset.refusal; });
  await page.locator('#cs-q-retry').click();
  await expect.poll(async () => (await stack(page)).queue.receipt.confirmed).toBe(true);
  expect(pageErrors).toEqual([]);
});

async function delayFormatEdit(page: Page) {
  await expect(page.locator('#cs-format')).toHaveValue('obsidian');
  await page.evaluate(() => {
    const request = navigator.locks.request.bind(navigator.locks);
    Object.defineProperty(navigator.locks, 'request', {
      configurable: true,
      value: async (...args: Parameters<typeof navigator.locks.request>) => {
        if (args[0] === 'folio-clip-stack') {
          Reflect.deleteProperty(navigator.locks, 'request');
          document.body.dataset.editWaiting = 'yes';
          await new Promise<void>((resolve) => window.addEventListener('release-edit', () => resolve(), { once: true }));
        }
        return request(...args);
      },
    });
  });
  await page.locator('#cs-format').selectOption('bulleted');
  await expect(page.locator('body')).toHaveAttribute('data-edit-waiting', 'yes');
  return () => page.evaluate(() => window.dispatchEvent(new Event('release-edit')));
}

async function denyReplacement(sender: Page, automatic: boolean) {
  await sender.evaluate(async (automatic) => {
    const write = navigator.clipboard.writeText;
    navigator.clipboard.writeText = async () => {
      navigator.clipboard.writeText = write;
      throw new DOMException('Test refusal', 'NotAllowedError');
    };
    if (automatic) {
      const field = document.createElement('textarea');
      field.id = 'automatic-target';
      document.body.appendChild(field);
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', await navigator.clipboard.readText());
      field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    }
  }, automatic);
  if (!automatic) await sender.locator('#cs-q-next').click();
  else await expect(sender.locator('#automatic-target')).toHaveValue(/Foreign Smith excerpt/);
  await expect(sender.locator('#status-toast')).toContainText('Could not copy');
  await expect(sender.locator('#cs-q-retry')).toBeVisible();
}

for (const mode of ['pending note', 'pending Writer', 'denied Next', 'denied automatic'] as const) {
  test(`Shared FIFO keeps private commentary safe during a ${mode} edit or copy`, async ({ page, pageErrors }) => {
    await boot(page);
    const writing = mode === 'pending Writer';
    await runPaletteAction(page, writing ? 'Writer Pro' : 'Open Markdown Research Notes');
    if (!writing) await page.locator('#obs-empty-new').click();
    const selector = writing ? '#aos-w-body-ta' : '#obs-md-textarea';
    const field = page.locator(selector);
    await field.fill('Private commentary');
    if (!writing) await expect.poll(async () => (await notes(page))[0]?.body).toBe('Private commentary');
    await page.keyboard.press('Control+Alt+v');
    const sender = await peerOf(page, pageErrors);
    await prepareTransfer(sender, 'obsidian');
    const release = mode.startsWith('pending') ? await delayFormatEdit(page) : undefined;
    let copied = '';
    try {
      await sender.locator('#cs-queue').click();
      await expect.poll(async () => (await stack(page)).queue?.receipt?.confirmed).toBe(true);
      copied = await fakeClipboard(sender);
      expect(copied).toContain('Foreign Smith excerpt');
      if (!release) {
        const original = (await stack(sender)).queue.receipt;
        await denyReplacement(sender, mode === 'denied automatic');
        const pending = (await stack(page)).queue.receipt;
        expect(pending.confirmed).toBe(false);
        expect(pending.prior).toEqual({ revision: original.revision, digest: original.digest });
        expect(await fakeClipboard(sender)).toBe(copied);
      }
      await page.evaluate((text) => navigator.clipboard.writeText(text), copied);
      await field.press('Control+End');
      await pasteHead(page, selector);
    } finally { await release?.(); }
    if (release) await expect.poll(async () => (await stack(page)).format).toBe('bulleted');
    else {
      expect((await stack(page)).queue.receipt.confirmed).toBe(false);
      await sender.locator('#cs-q-retry').click();
      await expect.poll(async () => (await stack(sender)).queue?.receipt?.confirmed).toBe(true);
      expect((await stack(sender)).queue.receipt.prior).toBeUndefined();
      expect(await fakeClipboard(sender)).toContain('Local Ye excerpt');
    }
    if (writing) {
      await expect(field).toHaveValue('Private commentary' + copied);
      await field.blur();
      await expect(page.locator('.aos-root')).toContainText('0 cited');
    } else {
      await expect(field).toHaveValue('Private commentary');
      await expect.poll(async () => (await notes(page))[0]?.body).toBe(await field.inputValue());
      await installLocalNotesRequest(page);
      await page.reload();
      await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
      expect(await linkedNotes(page)).toEqual([]);
    }
    expect(pageErrors).toEqual([]);
  });
}

test('Shared FIFO confirms a local Writer insertion once after cancellation and a format change', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Writer Pro');
  const writer = page.locator('#aos-w-body-ta');
  await writer.fill('Research draft. ');
  const sender = await peerOf(page, pageErrors);
  await prepareTransfer(sender, 'bulleted');
  await sender.locator('#cs-queue').click();
  await expect.poll(async () => (await stack(sender)).queue?.receipt?.confirmed).toBe(true);
  await sender.locator('#cs-q-next').click();
  await expect.poll(async () => (await stack(sender)).queue?.index).toBe(1);
  await expect.poll(async () => (await stack(sender)).queue?.receipt?.confirmed).toBe(true);
  const copied = await fakeClipboard(sender);
  expect(copied).toContain('Local Ye excerpt');
  await sender.locator('#cs-format').selectOption('plain');
  await expect.poll(async () => (await stack(sender)).format).toBe('plain');
  await page.evaluate((text) => navigator.clipboard.writeText(text), copied);
  await writer.press('Control+End');
  await pasteHead(page, '#aos-w-body-ta', 'beforeinput');
  await expect(writer).toHaveValue('Research draft. ');
  expect((await stack(sender)).queue.index).toBe(1);
  await pasteHead(page, '#aos-w-body-ta');
  await expect(writer).toHaveValue('Research draft. ' + copied);
  await expect.poll(async () => (await stack(sender)).queue).toBeNull();
  await writer.blur();
  await expect(page.locator('.aos-root')).toContainText('1 cited');
  expect(pageErrors).toEqual([]);
});

test('Shared FIFO advances a foreign Writer quote to the local head without crediting a local reference', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Writer Pro');
  const writer = page.locator('#aos-w-body-ta');
  await writer.fill('Private draft. ');
  const sender = await peerOf(page, pageErrors);
  await prepareTransfer(sender, 'bulleted');
  await sender.locator('#cs-queue').click();
  await expect.poll(async () => (await stack(sender)).queue?.receipt?.confirmed).toBe(true);
  const copied = await fakeClipboard(sender);
  await sender.locator('#cs-format').selectOption('plain');
  await expect.poll(async () => (await stack(sender)).format).toBe('plain');
  await page.evaluate((text) => navigator.clipboard.writeText(text), copied);
  await writer.press('Control+End');
  await pasteHead(page, '#aos-w-body-ta');
  await expect(writer).toHaveValue('Private draft. ' + copied);
  await expect.poll(async () => (await stack(sender)).queue?.index).toBe(1);
  await expect.poll(() => fakeClipboard(page)).toBe('Local Ye excerpt');
  await expect.poll(async () => (await stack(sender)).queue?.receipt?.confirmed).toBe(true);
  await writer.blur();
  await expect(page.locator('.aos-root')).toContainText('0 cited');
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Writer Pro');
  await expect(writer).toHaveValue('Private draft. ' + copied);
  await expect(page.locator('.aos-root')).toContainText('0 cited');
  expect(pageErrors).toEqual([]);
});

async function foreignNote(page: Page) {
  await boot(page);
  const text = 'An excerpt from a different library';
  const accepted = await page.evaluate((text) => !window.dispatchEvent(new CustomEvent('folio:clip', {
    detail: { sourceDocId: 'doc-fsrs', sourceLibraryId: 'peer-B', citekey: 'ye2022stochastic', text, page: 3, contentType: 'quote' },
    cancelable: true,
  })), text);
  expect(accepted).toBe(true);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('folio_clip_pending/')))).toEqual([]);
  await select(page, text);
  await page.locator('#cs-format').selectOption('obsidian');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1')!).format)).toBe('obsidian');
  await page.locator('[data-target="vault"]').click();
  await expect(page.locator('#obs-md-textarea')).toHaveValue(/different library/);
}

test('a split save and a conflict copy keep foreign writing out of local API results', async ({ page, pageErrors }) => {
  await foreignNote(page);
  const peer = await page.context().newPage();
  peer.on('pageerror', (err) => pageErrors.push(err.message));
  await installLocalNotesRequest(peer);
  await boot(peer);
  expect(await linkedNotes(peer)).toEqual([]);
  await runPaletteAction(peer, 'Open Split Studio');
  await peer.locator('[data-pkind]').first().selectOption('note');
  const editor = peer.locator('[data-nbody]').first();
  await expect(editor).toHaveValue(/different library/);
  await editor.fill((await editor.inputValue()) + '\nA private observation');
  await peer.locator('[data-nsave]').first().click();
  await expect.poll(async () => (await notes(peer))[0].body).toContain('private observation');
  await expect(peer.locator('[data-nsave]').first()).toBeEnabled();
  expect(await linkedNotes(peer)).toEqual([]);
  await editor.fill((await editor.inputValue()) + '\nConflicting draft');
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Open Split Studio');
  await page.locator('[data-pkind]').first().selectOption('note');
  const live = page.locator('[data-nbody]').first();
  await expect(live).toHaveValue(/private observation/);
  await live.fill((await live.inputValue()) + '\nNewer version');
  await page.locator('[data-nsave]').first().click();
  await expect.poll(async () => (await notes(peer))[0].body).toContain('Newer version');
  await peer.locator('[data-nsave]').first().click();
  await peer.locator('[data-ncopy]').first().click();
  await expect.poll(async () => (await notes(peer)).length).toBe(2);
  expect((await notes(peer))[0].body).toContain('Conflicting draft');
  expect(await linkedNotes(peer)).toEqual([]);
  await peer.reload();
  await expect(peer.locator('.qiqqa-statusbar')).toBeVisible();
  expect(await linkedNotes(peer)).toEqual([]);
  expect(pageErrors).toEqual([]);
});

for (const refusal of ['quota', 'silent']) test(`a recovered foreign Markdown draft cannot rebind quoted keys to the active library (${refusal})`, async ({ page, pageErrors }) => {
  await foreignNote(page);
  const editor = page.locator('#obs-md-textarea');
  const draft = (await editor.inputValue()) + '\nPrivate writing [[@ye2022stochastic]]';
  await page.evaluate(({ key, refusal }) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key && value.includes('Private writing')) {
        Storage.prototype.setItem = set;
        if (refusal === 'silent') return;
        throw new DOMException('Storage refusal', 'QuotaExceededError');
      }
      set.call(this, name, value);
    };
  }, { key, refusal });
  await editor.fill(draft);
  await editor.blur();
  await page.getByRole('button', { name: /Save as (a )?new note/i }).first().click();
  await expect.poll(async () => (await notes(page)).length).toBe(2);
  expect((await notes(page))[0].body).toBe(draft);
  await expect(page.locator('#obs-live-preview')).toContainText('Private writing');
  await expect(page.locator('#obs-live-preview [data-fks-open-doc]')).toHaveCount(0);
  await installLocalNotesRequest(page);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect(await linkedNotes(page)).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('a peer deletion disappears from the next itemNotes response without reload', async ({ page, pageErrors }) => {
  await boot(page);
  await send(page, 'A scoped local clip');
  const original = (await notes(page))[0];
  const peer = await page.context().newPage();
  peer.on('pageerror', (err) => pageErrors.push(err.message));
  await installLocalNotesRequest(peer);
  await peer.addInitScript(() => window.addEventListener('storage', (e) => e.stopImmediatePropagation(), true));
  await boot(peer);
  expect((await linkedNotes(peer)).map((n) => n.id)).toEqual([original.id]);
  await page.locator('#obs-new-zettel').click();
  await page.locator(`[data-obs-select-note="${original.id}"]`).first().click();
  await expect(page.locator('#obs-md-textarea')).toHaveValue(/A scoped local clip/);
  await page.locator('#obs-delete-note').click();
  await expect.poll(async () => (await notes(peer)).some((n) => n.id === original.id)).toBe(false);
  expect(await linkedNotes(peer)).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('unified restore requires a new preview after a peer changes only a note', async ({ page, pageErrors }) => {
  await boot(page);
  await send(page, 'Keep my saved excerpt');
  const peer = await peerOf(page, pageErrors);
  const entries = await peer.evaluate((k) => ({
    [k]: localStorage.getItem(k)!, folio_clip_stack_v1: localStorage.getItem('folio_clip_stack_v1')!,
  }), key);
  const backup = { format: 'folio-studio-suites', version: 1, device_id: 'test', hlc: '', saved_at_ms: 1, entries };
  await peer.keyboard.press('Control+Alt+b');
  await peer.locator('#svm-restore-file').setInputFiles({
    name: 'earlier.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(peer.locator('#svm-restore-confirm')).toBeVisible();
  const editor = page.locator('#obs-md-textarea');
  const revised = (await editor.inputValue()) + '\nMy new paragraph';
  await editor.fill(revised);
  await editor.blur();
  await expect.poll(async () => (await notes(peer))[0].body).toBe(revised);
  expect(await peer.evaluate(() => localStorage.getItem('folio_clip_stack_v1'))).toBe(entries.folio_clip_stack_v1);
  await peer.locator('#svm-restore-confirm').click();
  await expect(peer.locator('#studio-vault-modal')).toContainText('Saved work changed while the confirmation was open');
  await expect(peer.locator('#svm-restore-confirm')).toHaveCount(0);
  await peer.reload();
  expect((await notes(peer))[0].body).toBe(revised);
  expect(pageErrors).toEqual([]);
});

for (const source of ['foreign', 'local']) test('promoting a ' + source + ' Notion memo respects its paper identity and commentary', async ({ page, pageErrors }) => {
  await boot(page);
  const text = 'Quoted result for the row [' + source + '](folio://doc/doc-fsrs?library=default&page=3)';
  const owner = source === 'local' ? 'default' : 'peer-B';
  expect(await page.evaluate(({ text, owner }) => !window.dispatchEvent(new CustomEvent('folio:clip', {
    detail: { text, contentType: 'quote', sourceDocId: 'doc-fsrs', sourceLibraryId: owner, citekey: 'ye2022stochastic', page: 3 },
    cancelable: true,
  })), { text, owner })).toBe(true);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('folio_clip_pending/')))).toEqual([]);
  await select(page, 'Quoted result for the row');
  await page.locator('#cs-format').selectOption('obsidian');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1')!).format)).toBe('obsidian');
  await page.locator('[data-target="notion"]').click();
  await page.locator('#cs-n-title').fill('Evidence, ' + source);
  await page.locator('#cs-n-go').click();
  const memo = async () => (await saved(page))?.notion.databases[0]?.rows[0]?.notesMd;
  await expect.poll(memo).toContain('Quoted result for the row');
  // The stack opens this row's database after confirming the save.
  await expect(page.locator('button[data-db-peek]').first()).toBeVisible();
  await page.locator('button[data-db-peek]').first().click();
  const editor = page.locator('#not-peek-md');
  await expect(editor).toHaveValue(/Quoted result/);
  const links = '[data-fks-open-doc], [data-folio-prov]';
  const verifyLinks = async (selector: string) => {
    const targets = page.locator(selector).locator(links);
    if (source === 'local') await expect(targets.first()).toBeVisible();
    else await expect(targets).toHaveCount(0);
  };
  await verifyLinks('.fks-peek-drawer');
  const comment = (await editor.inputValue()) + '\nPrivate interpretation [[@ye2022stochastic]]';
  await editor.fill(comment);
  await editor.blur();
  await expect.poll(memo).toBe(comment);
  await page.locator('#not-peek-to-obsidian').click();
  await expect(page.locator('#obs-md-textarea')).toHaveValue(/Private interpretation/);
  await verifyLinks('#obs-live-preview');
  const note = (await notes(page))[0];
  expect(note.body).toContain(comment);
  expect(note.citationSource).toBe('snapshot');
  expect(note.capturedPapers?.map((paper) => paper.docId)).toEqual(source === 'local' ? ['doc-fsrs'] : []);
  await installLocalNotesRequest(page);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  expect((await linkedNotes(page)).map((n) => n.id)).toEqual(source === 'local' ? [note.id] : []);
  expect(pageErrors).toEqual([]);
});
