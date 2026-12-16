import type { Page } from '@playwright/test';
import { boot, expect, runPaletteAction, test } from './fixtures';

const knowledge = 'folio_knowledge_suites_v1';
const office = 'folio_office_stats_lab_v1:default';
const word = 'folio_word_doc_v8:default';

async function notes(page: Page) {
  await boot(page);
  await runPaletteAction(page, 'Obsidian');
}

function savedPapers(page: Page) {
  return page.evaluate((key) => {
    const list = JSON.parse(localStorage.getItem(key) ?? '{}').obsidian?.notes ?? [];
    return list.filter((n: { citationSource: string }) => n.citationSource === 'literature')
      .map((n: { frontmatter: { docId: string } }) => n.frontmatter.docId).sort();
  }, knowledge);
}

function unloadBlocked(page: Page) {
  return page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
}

test('a foreign literature note cannot route a matching citekey to this library from preview or outgoing links', async ({ page, pageErrors }) => {
  await page.addInitScript((key) => {
    const note = { id: 'foreign', title: 'Other library', citationSource: 'literature', citationLibraryId: 'lib-elsewhere',
      body: 'Reading [[@ye2022stochastic#p=7|source]]', folder: '10 Literature Notes', createdAt: '', updatedAt: '',
      frontmatter: { tags: [], aliases: [], status: 'literature', citekey: 'ye2022stochastic', docId: 'doc-fsrs' } };
    localStorage.setItem(key, JSON.stringify({ version: 1, activeSuite: 'obsidian',
      obsidian: { notes: [note], activeNoteId: note.id, workspaceMode: 'split' } }));
  }, knowledge);
  await notes(page);
  await expect(page.locator('#obs-live-preview')).toContainText('source');
  await expect(page.getByText(/@ye2022stochastic#p=7 · Another library/)).toHaveCount(1);
  await expect(page.locator('[data-fks-open-doc]')).toHaveCount(0);
  await expect(page.locator('[data-clip-doc="doc-fsrs"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('two simultaneous literature-note saves persist both papers, including without Web Locks', async ({ page, pageErrors }) => {
  const other = await page.context().newPage();
  try {
    await other.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }));
    other.on('pageerror', (error) => pageErrors.push(error.message));
    await Promise.all([notes(page), notes(other)]);
    const picker = (p: Page) => p.locator('#obs-lit-doc-picker, #obs-empty-lit');
    await Promise.all([picker(page).selectOption('doc-fsrs'), picker(other).selectOption('doc-asreview')]);
    await expect.poll(() => savedPapers(page)).toEqual(['doc-asreview', 'doc-fsrs']);
    await page.reload();
    await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
    expect(await savedPapers(page)).toEqual(['doc-asreview', 'doc-fsrs']);
    expect(pageErrors).toEqual([]);
  } finally {
    await other.close();
  }
});

test('a failed literature-note save has no success message or cached ghost and the same picker can retry', async ({ page, pageErrors }) => {
  await notes(page);
  await page.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name: string, version?: number) => {
      if (name === 'folio-home-knowledge-writes') throw new Error('Storage busy');
      return open(name, version);
    };
    window.addEventListener('retry-note', () => { indexedDB.open = open; }, { once: true });
  });
  const picker = page.locator('#obs-lit-doc-picker, #obs-empty-lit');
  await picker.selectOption('doc-asreview');
  await expect(page.locator('#status-toast')).toContainText('Could not save the literature note');
  expect(await savedPapers(page)).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event('retry-note')));
  await picker.selectOption('doc-asreview');
  await expect.poll(() => savedPapers(page)).toEqual(['doc-asreview']);
  await expect(page.locator('#obs-live-preview')).toContainText('Bibliographic Provenance');
  expect(pageErrors).toEqual([]);
});

test('rejecting an insertion after a Library rename preserves the original identical word', async ({ page, pageErrors }) => {
  const initial = 'Keep EVIDENCE here. [@ye2022stochastic] ends ';
  const renamed = initial.replace('ye2022stochastic', 'Expanded2025');
  const saved = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').writer?.bodyMarkdown, office);
  await page.addInitScript(({ key, initial }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      version: 1, libraryId: 'default', sampleContent: false, activeSubSuite: 'writer',
      writer: { title: 'A revision', mode: 'manuscript', bodyMarkdown: initial,
        trackChangesEnabled: true, trackedChanges: [], marginComments: [] },
    }));
  }, { key: office, initial });
  await boot(page);
  await runPaletteAction(page, 'Writer Pro');
  const body = page.locator('#aos-w-body-ta');
  await body.fill(initial + 'EVIDENCE');
  await expect.poll(saved).toBe(initial + 'EVIDENCE');
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-id="doc-fsrs"]').first().click();
  await page.locator('[data-dm-tab=properties]').click();
  const key = page.locator('#dm-bib-key');
  await expect(key).toHaveValue('ye2022stochastic');
  await key.fill('Expanded2025');
  await key.blur();
  await expect.poll(saved).toBe(renamed + 'EVIDENCE');
  await runPaletteAction(page, 'Writer Pro');
  await page.locator('[data-tc-act=reject]').click();
  await expect(body).toHaveValue(renamed);
  await expect.poll(saved).toBe(renamed);
  expect(pageErrors).toEqual([]);
});

for (const [kind, action, selector, key] of [
  ['office', 'Writer Pro', '#aos-w-body-ta', office],
  ['word', 'Open Built-In Word', '[data-wact="doc-title"]', word],
] as const) {
  test(action + ' checks the exact version reviewed before replacing any manuscript field', async ({ page, pageErrors }) => {
    const other = await page.context().newPage();
    other.on('pageerror', (error) => pageErrors.push(error.message));
    try {
      await boot(page);
      await boot(other);
      await Promise.all([page, other].map((p) => runPaletteAction(p, action)));
      const saved = () => page.evaluate(({ key, kind }) => {
        const doc = JSON.parse(localStorage.getItem(key) ?? '{}');
        return kind === 'office' ? doc.writer?.bodyMarkdown : doc.title;
      }, { key, kind });
      await other.locator(selector).fill('First saved version');
      await expect.poll(saved).toBe('First saved version');
      await page.locator(selector).fill('My recovered version');
      const recovery = page.locator(`[data-unsaved-file="${kind}"]`);
      const compare = page.locator('#office-compare');
      await recovery.locator('[data-review]').click();
      await expect(compare.locator('textarea').first()).toHaveValue('First saved version');
      await expect(compare.locator('textarea').nth(1)).toHaveValue('My recovered version');
      await other.locator(selector).fill('More recent version');
      await expect.poll(saved).toBe('More recent version');
      await compare.locator('[data-apply]').click();
      await expect(compare.getByRole('status')).toContainText('changed again');
      await compare.locator('[data-cancel]').click();
      await expect(page.locator(selector)).toHaveValue('My recovered version');
      expect(await saved()).toBe('More recent version');
      await recovery.locator('[data-review]').click();
      await expect(compare.locator('textarea').first()).toHaveValue('More recent version');
      await compare.locator('[data-apply]').click();
      await expect.poll(saved).toBe('My recovered version');
      await expect(compare).toBeHidden();
      await expect(recovery).toBeHidden();
      await expect(page.locator(selector)).toHaveValue('My recovered version');
      expect(await unloadBlocked(page)).toBeFalsy();
      expect(pageErrors).toEqual([]);
    } finally {
      await other.close();
    }
  });

  test(action + ' keeps a rejected edit across navigation and reload until explicit discard', async ({ page, pageErrors }) => {
    const other = await page.context().newPage();
    other.on('pageerror', (error) => pageErrors.push(error.message));
    try {
      await page.addInitScript(({ office, word }) => {
        if (!localStorage.getItem(office)) localStorage.setItem(office, JSON.stringify({ version: 1, libraryId: 'default',
          sampleContent: false, activeSubSuite: 'writer', writer: { title: 'My draft', mode: 'manuscript', bodyMarkdown: 'First',
            trackChangesEnabled: false, trackedChanges: [], marginComments: [] } }));
        if (!localStorage.getItem(word)) localStorage.setItem(word, JSON.stringify({
          libraryId: 'default', title: 'First', blocks: [{ kind: 'paragraph', text: 'First paragraph' }],
        }));
      }, { office, word });
      await boot(page);
      await boot(other);
      await Promise.all([page, other].map((p) => runPaletteAction(p, action)));
      await expect(page.locator(selector)).toHaveValue('First');
      const saved = () => page.evaluate(({ key, kind }) => {
        const doc = JSON.parse(localStorage.getItem(key) ?? '{}');
        return kind === 'office' ? doc.writer?.bodyMarkdown : doc.title;
      }, { key, kind });
      await other.locator(selector).fill('Saved by the other tab');
      await expect.poll(saved).toBe('Saved by the other tab');
      await page.locator(selector).fill('Keep my version too');
      const recovery = page.locator(`[data-unsaved-file="${kind}"]`);
      await expect(recovery).toBeVisible();
      expect(await unloadBlocked(page)).toBeTruthy();
      await recovery.locator('[data-retry]').click();
      await expect(recovery.locator('[data-message]')).toContainText('Download this version');
      expect(await saved()).toBe('Saved by the other tab');
      await runPaletteAction(page, 'Open Active Research Library');
      await runPaletteAction(page, action);
      await expect(page.locator(selector)).toHaveValue('Keep my version too');
      page.on('dialog', (dialog) => void dialog.accept());
      await page.reload();
      await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
      await runPaletteAction(page, action);
      await expect(recovery).toBeVisible();
      await expect(page.locator(selector)).toHaveValue('Keep my version too');
      expect(await unloadBlocked(page)).toBeTruthy();
      const download = page.waitForEvent('download');
      await recovery.locator('[data-file]').click();
      expect((await download).suggestedFilename()).toContain('(unsaved).json');
      await recovery.locator('[data-discard]').click();
      await recovery.locator('[data-cancel]').click();
      await expect(page.locator(selector)).toHaveValue('Keep my version too');
      await recovery.locator('[data-discard]').click();
      await recovery.locator('[data-confirm]').click();
      await expect(page.locator(selector)).toHaveValue('Saved by the other tab');
      await expect(recovery).toBeHidden();
      expect(await unloadBlocked(page)).toBeFalsy();
      expect(pageErrors).toEqual([]);
    } finally {
      await other.close();
    }
  });
}
