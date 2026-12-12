import type { Page } from '@playwright/test';
import { boot, expect, runPaletteAction, test } from './fixtures';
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
  // Studio stages a board field while typing and commits on change or blur.
  await field.blur();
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
