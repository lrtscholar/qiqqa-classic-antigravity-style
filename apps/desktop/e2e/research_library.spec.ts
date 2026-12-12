import type { Page } from '@playwright/test';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { mockNativeHydration } from './native_library_fixture';

test('Research Studio waits for a complete catalog and retries without treating the first 500 as the library', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, true);
  await boot(page);
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.catalogReads.length)).toBe(1);
  await clickToolbarButton(page, '#sp-btn-research');
  const loading = page.locator('[data-rs-loading]');
  await expect(loading).toContainText('Loading your library');
  await expect(page.locator('[data-section-nav]')).toHaveCount(0);
  await page.evaluate(() => window.__folioHydrationTest.finishCatalog(false));
  await expect(loading).toContainText('Could not load the full library');
  await loading.getByRole('button', { name: 'Retry' }).click();
  await expect.poll(() => page.evaluate(() => window.__folioHydrationTest.catalogReads.length)).toBe(2);
  await page.evaluate(() => window.__folioHydrationTest.finishCatalog());
  await page.locator('[data-section-nav=atlas]').click();
  await expect(page.locator('[data-match-count]')).toContainText('501');
  await page.locator('[data-matches] [data-text]').fill('archived study');
  await expect(page.locator('[data-result]')).toHaveCount(1);
  await expect(page.locator('[data-result]')).toContainText('An archived study');
  await page.locator('[data-add-paper]').click();
  await page.locator('[data-scope=project]').click();
  await expect(page.locator('[data-result]')).toContainText('An archived study');
  await expect(page.locator('[data-match-count]')).toContainText('1 matching paper');
  expect(pageErrors).toEqual([]);
});

test('Research Studio keeps a cold EPUB chapter jump after a failed detail load and retry', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, false, false, true);
  await boot(page);
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav=evidence]').click();
  await page.locator('[data-add-evidence]').click();
  const form = page.locator('#rs-editor form');
  await form.locator('[name=paper]').selectOption('current-native-paper');
  await expect(form.getByLabel('Chapter (optional)')).toBeVisible();
  await form.locator('[name=text]').fill('A note about part three');
  await form.locator('[name=page]').fill('3');
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await expect(page.locator('[data-evidence]')).toContainText('ch. 3');
  await page.locator('[data-act=source]').click();
  const retry = page.getByRole('button', { name: 'Retry loading EPUB' });
  await expect(retry).toBeVisible();
  await page.evaluate(() => { window.__folioHydrationTest.bookReady = true; });
  await retry.click();
  await expect(page.getByText('Distinctive paragraph in part 3', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Distinctive paragraph in part 1', { exact: true })).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('checked EPUB evidence never substitutes the last chapter for an unresolved locator', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, false, false, true);
  const evidence = async () => {
    await runPaletteAction(page, 'Research Studio');
    await page.locator('[data-section-nav=evidence]').click();
  };
  await boot(page);
  await evidence();
  await page.locator('[data-add-evidence]').click();
  const form = page.locator('#rs-editor form');
  await form.locator('[name=paper]').selectOption('current-native-paper');
  await form.locator('[name=text]').fill('My original chapter number');
  await form.locator('[name=page]').fill('19');
  await form.locator('[name=checked]').check();
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await page.evaluate(() => { window.__folioHydrationTest.bookReady = true; });
  await page.locator('[data-act=source]').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Chapter 19' })).toContainText('3 chapters');
  await expect(page.getByText('Distinctive paragraph in part 3', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open EPUB at chapter 1' }).click();
  await expect(page.getByText('Distinctive paragraph in part 1', { exact: true }).first()).toBeVisible();
  await evidence();
  const note = page.locator('[data-evidence]');
  await expect(note).toContainText('Chapter 19 cannot be opened');
  await expect(note.locator('[data-act=source], [data-act=card]')).toHaveCount(0);
  await note.locator('[data-act=edit]').click();
  await expect(form.locator('[name=page]')).toHaveValue('19');
  await expect(form.locator('[data-printed-page]')).toContainText('3 chapters');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await evidence();
  await expect(note).toContainText('Chapter 19 cannot be opened');
  await expect(note).toContainText('Source checked');
  await expect(note.locator('[data-act=source], [data-act=card]')).toHaveCount(0);
  await note.locator('[data-act=edit]').click();
  await form.locator('[name=page]').fill('3');
  await expect(form.locator('[data-printed-page]')).toBeHidden();
  await expect(form.locator('[name=checked]')).not.toBeChecked();
  await form.getByRole('button', { name: 'Save changes' }).click();
  await page.evaluate(() => { window.__folioHydrationTest.bookReady = true; });
  await note.locator('[data-act=source]').click();
  await expect(page.getByText('Distinctive paragraph in part 3', { exact: true }).first()).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('EPUB popup and toolbar pass distinct zero-based spine indexes and intact CFIs to the vault', async ({ page, pageErrors }) => {
  await mockNativeHydration(page, false, false, true);
  await boot(page);
  await page.evaluate(() => { window.__folioHydrationTest.bookReady = true; });
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open]').first().click();
  const chapter = page.locator('#pr-epub-ch-sel');
  const saved = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('book-annotations') || '[]'));
  for (const index of [2, 0]) {
    await chapter.selectOption(String(index));
    const paragraph = page.locator('#pr-epub-host p[data-para-idx="0"]');
    await expect(paragraph).toHaveText('Distinctive paragraph in part ' + (index + 1));
    await paragraph.evaluate((p, index) => {
      const node = p.firstChild!;
      const range = document.createRange();
      range.setStart(node, 12);
      range.setEnd(node, 31);
      const sel = getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      if (index === 2) {
        const rect = range.getBoundingClientRect();
        p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: rect.left + 1, clientY: rect.top + 2 }));
      }
    }, index);
    if (index === 2) await page.locator('.aug-menu-item').filter({ hasText: 'Highlight:' }).first().click();
    else await page.locator('#pr-tool-hl').press('Enter');
    await expect.poll(saved).toHaveLength(index === 2 ? 1 : 2);
    expect((await saved()).at(-1)).toMatchObject({
      libraryId: 'library-a', docId: 'current-native-paper', page: index, expectedBlake3: 'b'.repeat(64),
      quote: 'paragraph in part ' + (index + 1), epubCfi: `epubcfi(/6/${(index + 1) * 2}!/4/2,/1:12,/1:31)`, quads: [],
    });
    await expect(paragraph.locator('mark')).toHaveText('paragraph in part ' + (index + 1));
  }
  expect(pageErrors).toEqual([]);
});

for (const nativeBlocks of [false, true]) test('EPUB highlights return to the selected repeated words across ' +
  (nativeBlocks ? 'native XHTML blocks with legacy offsets' : 'separate indexed paragraphs'), async ({ page, pageErrors }) => {
  await mockNativeHydration(page, false, false, true);
  const text = ['Early: same phrase was rejected.', 'Later: same phrase was accepted.', 'This is a new paragraph.'];
  await boot(page);
  await page.evaluate(({ text, nativeBlocks }) => {
    sessionStorage.setItem('book-paragraphs', text.join(nativeBlocks ? '\u2029' : '\n\n'));
    window.__folioHydrationTest.bookReady = true;
  }, { text, nativeBlocks });
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open]').first().click();
  const chapter = page.locator('#pr-epub-ch-sel');
  await chapter.selectOption('2');
  const paras = page.locator('#pr-epub-host .epub-flow-content p');
  await expect(paras).toHaveText(text);
  const select = async (cross: boolean) => {
    await paras.nth(1).evaluate((paragraph, cross) => {
      const node = paragraph.lastChild as Text;
      const start = node.data.indexOf(cross ? 'accepted.' : 'same phrase');
      const range = document.createRange();
      range.setStart(node, start);
      if (cross) range.setEnd(paragraph.nextElementSibling!.firstChild!, 'This is a'.length);
      else range.setEnd(node, start + 'same phrase'.length);
      const sel = getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      const rect = range.getBoundingClientRect();
      paragraph.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: rect.left + 1, clientY: rect.top + 2 }));
    }, cross);
    await page.locator('.aug-menu-item').filter({ hasText: 'Highlight:' }).first().click();
  };
  await select(false);
  await expect(paras.nth(0).locator('mark')).toHaveCount(0);
  await expect(paras.nth(1).locator('mark')).toHaveText('same phrase');
  await select(true);
  await expect(paras.locator('mark')).toHaveText(['same phrase', 'accepted.', 'This is a']);
  const rows = await page.evaluate(() => JSON.parse(sessionStorage.getItem('book-annotations')!));
  expect(rows).toMatchObject(nativeBlocks ? [
    { page: 2, quote: 'same phrase', epubCfi: 'epubcfi(/6/6!/4/2,/1:40,/1:51)' },
    { page: 2, quote: 'accepted. This is a', epubCfi: 'epubcfi(/6/6!/4/2,/1:56,/1:75)' },
  ] : [
    { page: 2, quote: 'same phrase', epubCfi: 'epubcfi(/6/6!/4/4,/1:7,/1:18)' },
    { page: 2, quote: 'accepted. This is a', epubCfi: 'epubcfi(/6/6!/4,/4/1:23,/6/1:9)' },
  ]);
  await chapter.selectOption('0');
  await chapter.selectOption('2');
  await expect(paras.nth(0).locator('mark')).toHaveCount(0);
  await expect(paras.locator('mark')).toHaveText(['same phrase', 'accepted.', 'This is a']);
  const ids = await paras.locator('mark').evaluateAll((marks) => marks.map((m) => m.getAttribute('data-hl-id')));
  expect(ids[0]).not.toBe(ids[1]);
  expect(ids[1]).toBe(ids[2]);
  await paras.nth(2).locator('mark').click();
  await page.locator('[data-hlp-style=strike]').click();
  await expect(paras.locator('mark[data-mark-style=strike]')).toHaveCount(2);
  await paras.nth(2).locator('mark').click();
  await page.locator('#hlp-del').click();
  await expect(paras.locator('mark')).toHaveText(['same phrase']);
  await expect(paras).toHaveText(text);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('book-deletion')!))).toMatchObject({
    deleted: true, marks: [{ id: 'book-1' }],
  });
  expect(pageErrors).toEqual([]);
});

async function previewTestBundle(page: Page) {
  await clickToolbarButton(page, '#sp-btn-libraries');
  await page.getByText('Open / Build a Bundle Library (.qiqqa-bundle)', { exact: true }).click();
  const payload = {
    format: 'qiqqa-bundle-v6', library: { title: 'Separate collection' },
    docs: [
      { id: 'current-native-paper', doc_kind: 'pdf', title: 'Overlapping ID', authors_display: 'Source author', tags: [] },
      { id: 'outsider-b', doc_kind: 'epub_reflow', abstract_text: 'Stored in local BLAKE3 CAS and indexed in Tantivy BM25F + SQLite WAL.', title: 'Foreign paper <img src=x>', tags: ['Boundary'] },
    ],
    docExtras: {
      'current-native-paper': { comments: 'Separate reading note', pdfPassword: 'never-import-this' },
      'outsider-b': { highlights: [{ id: 'h', page: 2, text: 'Distinctive bundle phrase' }] },
    },
  };
  await page.locator('#intr-import-bundle').setInputFiles({
    name: 'separate.qiqqa-bundle.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)),
  });
  const preview = page.locator('#bundle-preview');
  await expect(preview).toContainText('Separate collection');
  await expect(preview.locator('[data-bundle-item]')).toHaveCount(2);
  await expect(preview.locator('[data-detail]')).toContainText('Separate reading note');
  await preview.locator('[data-bundle-search]').fill('distinctive phrase');
  await expect(preview.locator('[data-bundle-item]')).toHaveCount(1);
  await expect(preview.locator('[data-detail]')).toContainText('Foreign paper <img src=x>');
  await expect(preview.locator('img')).toHaveCount(0);
  await expect(preview.locator('[data-detail]')).toContainText('Highlight · ch. 2');
  await expect(preview.locator('[data-detail]')).not.toContainText('BLAKE3');
  return preview;
}

test('native bundle preview searches and exports without merging papers or replacing annotations', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  await boot(page);
  const extras = () => page.evaluate(() => localStorage.getItem('folio_qiqqa_doc_extra_v5'));
  const before = await extras();
  const preview = await previewTestBundle(page);
  await expect(preview.locator('[data-save]')).toHaveCount(0);
  expectAccessible(await audit(page), 'Read-only archive');
  const download = page.waitForEvent('download');
  await preview.locator('[data-export]').click();
  const file = await download;
  const data = JSON.parse(await (await import('node:fs/promises')).readFile((await file.path())!, 'utf8'));
  expect(data.map((item: {id: string}) => item.id)).toEqual(['outsider-b']);
  await preview.locator('[data-close]').click();
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav=papers]').click();
  await expect(page.locator('[data-rp-view]')).toHaveCount(1);
  await expect(page.locator('[data-rp-view]')).toContainText('Different current study');
  expect(await extras()).toBe(before);
  expect(pageErrors).toEqual([]);
});

test('a bundle becomes an isolated browser catalog only on explicit save', async ({ page, pageErrors }) => {
  await boot(page);
  const preview = await previewTestBundle(page);
  await preview.locator('[data-save]').click();
  await expect(page).toHaveURL(/folioLibrary=bundle-/);
  await expect(page).not.toHaveURL(/openCatalog/);
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Research Studio');
  await page.locator('[data-section-nav=papers]').click();
  await expect(page.locator('[data-rp-view]')).toHaveCount(2);
  const id = new URL(page.url()).searchParams.get('folioLibrary');
  const raw = await page.evaluate((key) => localStorage.getItem(key), `folio_qiqqa_doc_extra_v5:${id}`);
  expect(raw).toContain('Distinctive bundle phrase');
  expect(raw).not.toContain('never-import-this');
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Research Studio');
  await page.locator('[data-section-nav=papers]').click();
  await page.locator('[data-rp-view=outsider-b]').click();
  await page.getByRole('button', { name: 'Annotations', exact: true }).click();
  const source = page.locator('.rs-papers-source').filter({ hasText: 'Distinctive bundle phrase' });
  await expect(source).toContainText('chapter 2');
  await source.locator('[data-rp-capture]').click();
  const form = page.locator('#rs-editor form');
  await expect(form.getByLabel('Chapter (optional)')).toHaveValue('2');
  await form.getByRole('button', { name: 'Save evidence' }).click();
  await page.locator('[data-section-nav=evidence]').click();
  await expect(page.locator('[data-evidence]')).toContainText('ch. 2');
  await page.locator('[data-section-nav=papers]').click();
  await page.locator('[data-rp-view=outsider-b]').click();
  await page.getByRole('button', { name: 'Annotations', exact: true }).click();
  await source.locator('[data-rp-open]').click();
  await page.locator('[data-dm-tab=annotations]').click();
  await expect(page.locator('.doc-meta-panel')).toContainText('Chapter 2 · Highlight');
  await page.goto('/');
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await runPaletteAction(page, 'Research Studio');
  await page.locator('[data-section-nav=papers]').click();
  await expect(page.locator('[data-rp-view=doc-fsrs]')).toBeVisible();
  await expect(page.locator('[data-rp-view=outsider-b]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
