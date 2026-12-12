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

async function capture(page: Page, text: string, source = 'ye2022stochastic') {
  expect(await page.evaluate(({ text, source }) => !window.dispatchEvent(new CustomEvent('folio:clip', {
    cancelable: true, detail: source ? {
      text, contentType: 'quote', sourceLibraryId: 'default', sourceDocId: 'doc-fsrs', citekey: source, page: 3,
    } : { text },
  })), { text, source })).toBe(true);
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
