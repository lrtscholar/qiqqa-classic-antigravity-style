import type { Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';
import { mockNativeHydration } from './native_library_fixture';

const writerKey = 'folio_office_stats_lab_v1:default';
const matrixKey = 'folio_synthesis_matrix_v7';

async function withoutWebLocks(page: Page) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }));
}

async function seedProjects(page: Page) {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({ version: 1, libraryId: 'default', sampleContent: false,
      activeSubSuite: 'writer', writer: { mode: 'manuscript', title: 'Draft destination', bodyMarkdown: 'Original ending.' } }));
    localStorage.setItem('folio_research_projects_v1', JSON.stringify({ version: 1, libraries: [{
      libraryId: 'default', activeId: 'alpha',
      projects: ['alpha', 'beta'].map((id) => ({ id, title: id, question: '', archived: false, paperIds: [],
        draft: id + ' draft.', wordTarget: 1000, updatedAt: '', ideas: [], reviews: [], evidence: [] })),
    }] }));
  }, writerKey);
}

async function confirmDialog(page: Page, id: 'alpha' | 'beta') {
  await runPaletteAction(page, 'Research Studio · Project draft');
  if (id === 'beta') {
    await page.getByLabel('Current research project').selectOption(id);
    await expect(page.locator('[data-section-nav="overview"]')).toHaveAttribute('aria-current', 'page');
    await page.locator('[data-section-nav="writing"]').click();
  }
  await expect(page.getByLabel('Project draft')).toHaveValue(id + ' draft.');
  await page.locator('[data-rw-writer]').click();
  await expect(page.locator('.rs-dialog [data-append]')).toBeVisible();
}

async function writerBody(page: Page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').writer?.bodyMarkdown, writerKey);
}

function confirm(page: Page) {
  return page.locator('.rs-dialog [data-append]').evaluate((button: HTMLButtonElement) => button.click());
}

for (const fallback of [false, true]) {
  test('two confirmed appends preserve the winner and require the second draft to be reviewed again' +
    (fallback ? ' without Web Locks' : ''), async ({ page, pageErrors }) => {
    const other = await page.context().newPage();
    other.on('pageerror', (error) => pageErrors.push(error.message));
    try {
      if (fallback) await Promise.all([withoutWebLocks(page), withoutWebLocks(other)]);
      await seedProjects(page);
      await boot(page);
      await confirmDialog(page, 'alpha');
      await boot(other);
      await confirmDialog(other, 'beta');
      await Promise.all([confirm(page), confirm(other)]);
      await expect.poll(() => writerBody(page)).toMatch(/^Original ending\.\n\n(alpha|beta) draft\.$/);
      const first = (await writerBody(page)).includes('alpha') ? page : other;
      const second = first === page ? other : page;
      await expect(first.locator('#aos-w-body-ta')).toHaveValue(await writerBody(first));
      await expect(second.locator('.rs-dialog [data-error]')).toContainText('manuscript changed');
      await expect(second.locator('[data-append]')).toBeVisible();
      await second.locator('.rs-dialog [data-cancel]').click();
      await second.locator('[data-rw-writer]').click();
      await expect(second.locator('.rs-dialog details')).toContainText(first === page ? 'alpha draft.' : 'beta draft.');
      await confirm(second);
      await expect(second.locator('#aos-w-body-ta')).toHaveValue(/^Original ending\.\n\n(alpha|beta) draft\.\n\n(alpha|beta) draft\.$/);
      const result = await writerBody(page);
      expect(result.split('alpha draft.')).toHaveLength(2);
      expect(result.split('beta draft.')).toHaveLength(2);
      expect(pageErrors).toEqual([]);
    } finally {
      await other.close();
    }
  });
}

test('a Writer edit committed after opening a confirmation survives the stale append', async ({ page, pageErrors }) => {
  await seedProjects(page);
  await boot(page);
  await confirmDialog(page, 'alpha');
  const other = await page.context().newPage();
  try {
    await boot(other);
    await runPaletteAction(other, 'Writer Pro');
    await other.locator('#aos-w-body-ta').fill('Edited in the other pane.');
    await expect.poll(() => writerBody(page)).toBe('Edited in the other pane.');
    await confirm(page);
    await expect(page.locator('.rs-dialog [data-error]')).toContainText('manuscript changed');
    expect(await writerBody(page)).toBe('Edited in the other pane.');
    expect(pageErrors).toEqual([]);
  } finally {
    await other.close();
  }
});

test('cancel while waiting for the manuscript lock prevents a late append', async ({ page, pageErrors }) => {
  await seedProjects(page);
  await boot(page);
  await confirmDialog(page, 'alpha');
  const name = 'folio-writing-' + writerKey;
  await page.evaluate((lock) => new Promise<void>((started) => {
    void navigator.locks.request(lock, () => new Promise<void>((release) => {
      window.addEventListener('release-manuscript', () => release(), { once: true });
      started();
    }));
  }), name);
  try {
    await confirm(page);
    await expect.poll(() => page.evaluate(async (lock) =>
      (await navigator.locks.query()).pending?.some((entry) => entry.name === lock), name)).toBeTruthy();
    await page.locator('.rs-dialog [data-cancel]').click();
    await expect(page.locator('.rs-dialog [data-append]')).toHaveCount(0);
  } finally {
    await page.evaluate(async (lock) => {
      window.dispatchEvent(new Event('release-manuscript'));
      await navigator.locks.request(lock, () => {});
    }, name);
  }
  expect(await writerBody(page)).toBe('Original ending.');
  await expect(page.getByLabel('Project draft')).toHaveValue('alpha draft.');
  expect(pageErrors).toEqual([]);
});

test('two concurrent Quick Word edits never report a second successful write', async ({ page, pageErrors }) => {
  const other = await page.context().newPage();
  const key = 'folio_word_doc_v8:default';
  try {
    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({
      libraryId: 'default', title: 'First version', blocks: [{ kind: 'paragraph', text: 'Keep this paragraph.' }],
    })), key);
    await boot(page);
    await boot(other);
    await Promise.all([page, other].map((p) => runPaletteAction(p, 'Open Built-In Word')));
    const title = (p: Page) => p.locator('[data-wact="doc-title"]');
    await Promise.all([title(page).fill('Pane A'), title(other).fill('Pane B')]);
    const current = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}'), key);
    await expect.poll(async () => (await current()).title).toMatch(/^Pane [AB]$/);
    const first = await current();
    const stale = first.title === 'Pane A' ? other : page;
    await expect(stale.locator('#status-toast')).toContainText('Quick Word file changed');
    await expect(title(stale)).toHaveValue(first.title === 'Pane A' ? 'Pane B' : 'Pane A');
    expect((await current()).title).toBe(first.title);
    expect(first.blocks[0].text).toBe('Keep this paragraph.');
    expect(pageErrors).toEqual([]);
  } finally {
    await other.close();
  }
});

test('two panes merge different Matrix cells and let the user resolve the same-cell conflict', async ({ page, pageErrors }) => {
  const other = await page.context().newPage();
  try {
    await withoutWebLocks(other);
    await Promise.all([boot(page), boot(other)]);
    await Promise.all([page, other].map((p) => runPaletteAction(p, 'Synthesis Matrix')));
    const cell = (p: Page, col: string) => p.locator(`.q-matrix-cell-ta[data-sm-doc="doc-fsrs"][data-sm-col="${col}"]`);
    const values = () => page.evaluate((key) => {
      const row = JSON.parse(localStorage.getItem(key) ?? '{}').cells?.['doc-fsrs'];
      return [row?.objective?.value, row?.dataset?.value];
    }, matrixKey);
    await Promise.all([cell(page, 'objective').fill('First objective.'), cell(other, 'dataset').fill('Other data.')]);
    await expect.poll(values).toEqual(['First objective.', 'Other data.']);
    await cell(other, 'objective').fill('Second objective.');
    await expect(other.locator('[data-sm-review]')).toBeVisible();
    await other.locator('[data-sm-review]').click();
    const dialog = other.getByRole('dialog');
    await expect(dialog).toContainText('First objective.');
    await expect(dialog).toContainText('Second objective.');
    expect(await values()).toEqual(['First objective.', 'Other data.']);
    await dialog.locator('[data-sm-retry]').click();
    await expect.poll(values).toEqual(['Second objective.', 'Other data.']);
    await expect(other.locator('[data-sm-review]')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  } finally {
    await other.close();
  }
});

test('two native library panes each keep their own Matrix after both have mounted', async ({ page, pageErrors }) => {
  const other = await page.context().newPage();
  try {
    await Promise.all([page, other].map((p) => mockNativeHydration(p)));
    await Promise.all([boot(page), boot(other)]);
    await expect(other.locator('#status-toast')).toContainText('Vault hydrated');
    other.once('dialog', (dialog) => dialog.accept('New native library'));
    await clickToolbarButton(other, '#sp-btn-libraries');
    await other.getByText('Create New Local Library', { exact: true }).click();
    await expect.poll(() => other.evaluate(() => window.__folioHydrationTest.bootstraps)).toContain('library-b');
    await other.evaluate(() => window.__folioHydrationTest.finishSwitch());
    await expect(other.locator('#lc-listview')).toContainText('Paper in the new library');
    await Promise.all([page, other].map((p) => runPaletteAction(p, 'Synthesis Matrix')));
    const one = page.locator('.q-matrix-cell-ta').first();
    const two = other.locator('.q-matrix-cell-ta').first();
    await expect(one).toBeVisible();
    await expect(two).toBeVisible();
    const current = () => page.evaluate((key) => ['library-a', 'library-b'].map((lib) => {
      const state = JSON.parse(localStorage.getItem(key + ':' + lib) ?? '{}');
      return Object.values(state.cells ?? {}).flatMap((row) => Object.values(row as Record<string, {
        value: string; citationLibraryId: string;
      }>).filter((cell) => cell.citationLibraryId === lib).map((cell) => cell.value));
    }), matrixKey);
    await one.fill('Alpha personal [@Old]');
    await expect.poll(async () => (await current())[0]).toEqual(['Alpha personal [@Old]']);
    await two.fill('Beta personal [@Old]');
    await expect.poll(current).toEqual([['Alpha personal [@Old]'], ['Beta personal [@Old]']]);
    expect(pageErrors).toEqual([]);
  } finally {
    await other.close();
  }
});

test('unassigned desktop Matrix entries require explicit review and recovery keeps the original', async ({ page, pageErrors }) => {
  await mockNativeHydration(page);
  const original = JSON.stringify({ cells: { 'current-native-paper': {
    objective: { value: 'Recovered objective.', autoExtracted: false, verified: true },
  } } });
  await page.addInitScript(({ key, original }) => localStorage.setItem(key, original), { key: matrixKey, original });
  await boot(page);
  await expect(page.locator('#status-toast')).toContainText('Vault hydrated');
  await runPaletteAction(page, 'Synthesis Matrix');
  const objective = page.locator('.q-matrix-cell-ta[data-sm-col="objective"]').first();
  await expect(objective).not.toHaveValue('Recovered objective.');
  await page.locator('[data-sm-earlier]').click();
  await expect(page.getByRole('dialog')).toContainText('Recovered objective.');
  await page.locator('[data-sm-recover]').click();
  await expect(objective).toHaveValue('Recovered objective.');
  const saved = await page.evaluate((key) => ({
    original: localStorage.getItem(key),
    entry: JSON.parse(localStorage.getItem(key + ':library-a') ?? '{}').cells?.['current-native-paper']?.objective,
  }), matrixKey);
  expect(saved.original).toBe(original);
  expect(saved.entry).toMatchObject({ value: 'Recovered objective.', citationLibraryId: 'library-a' });
  await expect(page.locator('[data-sm-earlier]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('a Reader selection reaches a visible Matrix column and the literature note links back to the paper', async ({ page, pageErrors }) => {
  await boot(page);
  const saved = () => page.evaluate((key) =>
    JSON.parse(localStorage.getItem(key) ?? '{}').cells?.['doc-xycut']?.methodology?.value, matrixKey);
  const authored = 'Methods match [@ye2022stochastic].';
  await runPaletteAction(page, 'Synthesis Matrix');
  await page.locator('.q-matrix-cell-ta[data-sm-doc="doc-xycut"][data-sm-col="methodology"]').fill(authored);
  await expect.poll(saved).toBe(authored);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open="doc-xycut"]').first().click();
  const span = page.locator('[data-pdf-text-layer="1"] span').nth(3);
  await expect(span).toBeVisible({ timeout: 15000 });
  const reader = page.locator('[data-clip-doc]').filter({ has: page.locator('[data-pdf-text-layer="1"]') }).first();
  const id = await reader.getAttribute('data-clip-doc');
  expect(id).toBeTruthy();
  await clickToolbarButton(page, '#pr-tool-hl');
  await page.locator('[data-markup-style="underline"]').click();
  const b = (await span.boundingBox())!;
  await page.mouse.move(b.x + 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 2, b.y + b.height / 2, { steps: 6 });
  await page.mouse.up();
  const mark = page.locator('[data-pdf-hl-layer="1"] .pdf-mark-underline').first();
  await expect(mark).toBeVisible();
  // The text selection layer intentionally sits above the underline.
  // Click its real viewport position so Reader can hit-test the mark below.
  // Re-read the box if PDF.js replaced this layer after the selection.
  const column = page.locator('#hlp-matrix-col');
  await expect(async () => {
    if (!await column.isVisible()) {
      const box = await mark.boundingBox();
      expect(box).toBeTruthy();
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    }
    await expect(column).toBeVisible({ timeout: 750 });
  }).toPass({ timeout: 12000 });
  await column.selectOption('methodology');
  await page.locator('#hlp-send-matrix').click();
  await expect.poll(() => page.evaluate(({ key, id }) =>
    JSON.parse(localStorage.getItem(key) ?? '{}').cells?.[id]?.methodology?.value, { key: matrixKey, id: id! }))
    .toMatch(/\[p\.1\] \S/);
  const mixed = await saved();
  expect(mixed.startsWith(authored + '\n• ')).toBeTruthy();
  await clickToolbarButton(page, '#pr-btn-misc');
  await page.getByText(/Send Paper \+ Highlights to Obsidian Literature Note/).click();
  const link = page.locator('#obs-live-preview .fks-callout-title a[data-folio-prov]').first();
  await expect(link).toHaveAttribute('data-folio-prov', 'folio://doc/' + id + '?page=1&library=default');
  await link.click();
  await expect(mark).toBeVisible();
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-id="doc-fsrs"]').first().click();
  const properties = page.locator('[data-dm-tab=properties]');
  if (!await properties.isVisible()) await page.getByTitle(/^Expand Document Inspector/).first().click();
  await expect(properties).toBeVisible();
  await properties.click();
  const key = page.locator('#dm-bib-key');
  await key.fill('Changed2025');
  await key.blur();
  await expect.poll(saved).toBe(mixed.replace('ye2022stochastic', 'Changed2025'));
  expect(pageErrors).toEqual([]);
});

test('Notes shows two escaped prices as text and keeps both source links clickable', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Research Studio · Project draft');
  await page.getByLabel('Project draft').fill('“Price \\$10.” [@ye2022stochastic] (p. 1) “Price \\$20.” [@vandeschoot2021open] (p. 2)');
  await page.locator('[data-rw-note]').click();
  const preview = page.locator('#obs-live-preview');
  await expect(preview).toContainText('Price $10.');
  await expect(preview).toContainText('Price $20.');
  await expect(preview.locator('.katex-error')).toHaveCount(0);
  const links = preview.locator('a[data-folio-prov]');
  await expect(links).toHaveCount(2);
  await expect(links.nth(0)).toHaveAttribute('data-folio-prov', /page=1&library=default/);
  await expect(links.nth(1)).toHaveAttribute('data-folio-prov', /page=2&library=default/);
  await links.nth(0).click();
  await expect(page.locator('[data-clip-doc="doc-fsrs"] .pdf-page-sheet').first()).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('new and previous Notes links refuse a different library’s same-ID paper', async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    const note = { id: 'owned', title: 'Source test', body: [
      '[Earlier](folio://doc/doc-fsrs?page=1)', '[Current](folio://doc/doc-fsrs?page=2&library=lib-original)',
    ].join('\n\n'), citationLibraryId: 'lib-original', citationSource: 'draft',
      folder: '00 Inbox / Fleeting', pinned: false, createdAt: '', updatedAt: '',
      frontmatter: { tags: [], aliases: [], status: 'seedling', citekey: '' } };
    localStorage.setItem('folio_knowledge_suites_v1', JSON.stringify({ version: 1, activeSuite: 'obsidian',
      obsidian: { notes: [note], activeNoteId: note.id, workspaceMode: 'split' } }));
  });
  await boot(page);
  await runPaletteAction(page, 'Obsidian');
  const links = page.locator('#obs-live-preview a[data-folio-prov]');
  await expect(links).toHaveCount(2);
  for (const link of await links.all()) {
    await link.click();
    await expect(page.locator('#status-toast')).toContainText('another library');
    await expect(page.locator('[data-clip-doc="doc-fsrs"]')).toHaveCount(0);
  }
  expect(pageErrors).toEqual([]);
});
