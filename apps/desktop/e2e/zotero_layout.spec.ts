import type { Page } from '@playwright/test';
import { audit, boot, expect, expectAccessible, runPaletteAction, test } from './fixtures';
import { checkColumnAlignment } from './library_table_checks';

const BIB = `@article{weick2005,
  title = {Organizing and the Process of {Sensemaking}},
  author = {Weick, Karl E. and Sutcliffe, Kathleen M. and Obstfeld, David},
  journal = {Organization Science}, year = {2005}, volume = {16}, number = {4}, pages = {409--421}
}
@book{march1994,
  title = {A Primer on Decision Making}, author = {March, James G.}, publisher = {Free Press}, year = {1994}
}`;

test('Zotero-familiar layout: three panes, item pane, tag selector and switching back', async ({ page, pageErrors }) => {
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles([{ name: 'refs.bib', mimeType: 'text/plain', buffer: Buffer.from(BIB) }]);
  await expect(page.locator('#status-toast')).toContainText('Imported 2 references', { timeout: 10000 });
  await runPaletteAction(page, 'Open Active Research Library');
  await expect(page.locator('[data-zotero-layout]')).toHaveCount(0);

  // Turn the layout on from the command palette; decline the keymap switch.
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await expect(page.locator('#lm-ask-confirm')).toContainText('Zotero keyboard shortcuts');
  await page.locator('#lm-confirm-cancel').click();
  const root = page.locator('[data-zotero-layout]');
  await expect(root).toBeVisible();

  // Left pane: collections tree and tag selector.
  const left = page.getByRole('complementary', { name: 'Collections and tags' });
  await expect(left).toContainText('My library');
  await expect(left.locator('[data-lm-scope="unfiled"]')).toBeVisible();
  await expect(left.locator('[data-lm-scope="trash"]')).toBeVisible();
  await expect(left.locator('#zl-tag-filter')).toBeVisible();

  // Centre: items tree table with Title / Creator / Date columns.
  const grid = page.getByRole('treegrid', { name: 'Items' });
  await expect(grid).toBeVisible();
  await expect(grid).toContainText('Weick');
  await expect(grid).toContainText('1994');
  const row = grid.locator('tr.q-cat-item', { hasText: 'Sensemaking' });
  await row.click();
  await expect(row).toHaveAttribute('aria-selected', 'true');
  await checkColumnAlignment(grid);

  // Right: item pane with collapsible sections.
  const pane = page.getByRole('complementary', { name: 'Item pane' });
  await expect(pane.locator('.zl-pane-title')).toContainText('Sensemaking');
  const abstractToggle = pane.locator('[data-zl-sec="abstract"]');
  await expect(abstractToggle).toHaveAttribute('aria-expanded', 'true');
  await abstractToggle.click();
  await expect(pane.locator('[data-zl-sec="abstract"]')).toHaveAttribute('aria-expanded', 'false');
  await pane.locator('[data-zl-nav="abstract"]').click();
  await expect(pane.locator('[data-zl-sec="abstract"]')).toHaveAttribute('aria-expanded', 'true');

  // Add a tag in the item pane; it shows up in the tag selector and filters the table.
  await pane.locator('#zl-add-tag').fill('sensemaking-core');
  await pane.locator('#zl-add-tag-form button[type="submit"]').click();
  const tagBtn = left.locator('[data-zl-tag="sensemaking-core"]');
  await expect(tagBtn).toBeVisible();
  await tagBtn.click();
  await expect(left.locator('[data-zl-tag="sensemaking-core"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(grid).toContainText('Sensemaking');
  await expect(grid).not.toContainText('A Primer on Decision Making');
  await left.locator('[data-zl-tag="sensemaking-core"]').click();
  await expect(grid).toContainText('A Primer on Decision Making');

  expectAccessible(await audit(page), 'Zotero-familiar library');

  // Switch back through Configuration > Appearance > Layout.
  await runPaletteAction(page, 'Library layout: switch to Folio (default)');
  if (await page.locator('#lm-ask-confirm').isVisible().catch(() => false)) await page.locator('#lm-confirm-cancel').click();
  await expect(page.locator('[data-zotero-layout]')).toHaveCount(0);
  await expect(page.locator('#lc-listview')).toContainText('Sensemaking');
  expect(pageErrors).toEqual([]);
});

async function openRelatedPair(page: Page) {
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles([{ name: 'refs.bib', mimeType: 'text/plain', buffer: Buffer.from(BIB) }]);
  await expect(page.locator('#status-toast')).toContainText('Imported 2 references', { timeout: 10000 });
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const first = page.locator('tr[data-cat-id]', { hasText: 'Sensemaking' });
  const second = page.locator('tr[data-cat-id]', { hasText: 'A Primer on Decision Making' });
  await first.click();
  return { first, second, zone: page.locator('#lc-catalog-zone') };
}

test('Related links select the visible paper in both directions and respect active filters', async ({ page, pageErrors }) => {
  const { first, second, zone } = await openRelatedPair(page);
  const pane = page.locator('#zl-item-pane');
  await pane.locator('#zl-add-rel').click();
  await page.locator('[data-rel-pick]', { hasText: 'A Primer on Decision Making' }).click();
  const link = pane.locator('[data-zl-rel]', { hasText: 'A Primer on Decision Making' });
  await link.click();
  await expect(zone).toBeFocused();
  await expect(second).toHaveAttribute('aria-selected', 'true');
  await expect(first).toHaveAttribute('aria-selected', 'false');
  await expect(pane.locator('.zl-pane-title')).toContainText('A Primer on Decision Making');
  await pane.locator('[data-zl-rel]', { hasText: 'Sensemaking' }).press('Enter');
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await expect(second).toHaveAttribute('aria-selected', 'false');
  await expect(pane.locator('.zl-pane-title')).toContainText('Sensemaking');

  await pane.locator('#zl-add-tag').fill('Reading list');
  await pane.locator('#zl-add-tag-form button[type="submit"]').click();
  const filter = page.locator('[data-zl-tag="Reading list"]');
  await filter.click();
  await expect(second).toHaveCount(0);
  await link.click();
  await expect(page.locator('#status-toast')).toContainText('outside this view');
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await filter.click();
  await link.click();
  await expect(second).toHaveAttribute('aria-selected', 'true');
  expect(pageErrors).toEqual([]);
});

test('pending batch edits never touch live records after a selection or layout change', async ({ page, pageErrors }) => {
  const { first, second, zone } = await openRelatedPair(page);
  const prepare = async () => {
    await second.click({ modifiers: ['Control'] });
    await zone.press('Control+e');
    await expect(page.locator('#be-apply')).toContainText('2 papers');
    await page.locator('#be-add').fill('Stale batch');
    await page.locator('#be-ff').selectOption('title');
    await page.locator('#be-find').fill('a');
    await page.locator('#be-repl').fill('X');
  };
  const applyStale = async () => {
    await page.locator('#be-apply').click();
    await expect(page.locator('#status-toast')).toContainText('The selected papers changed');
    // Rebuild from the live records so a changed value cannot hide behind a stale DOM.
    if (await page.locator('[data-zotero-layout]').count()) {
      await page.locator('[data-lm-scope="library"]').click();
    } else {
      await zone.press('Control+a');
    }
    await expect(page.locator('#lc-listview')).toContainText('Sensemaking');
    await expect(page.locator('#lc-listview')).toContainText('A Primer on Decision Making');
  };

  await prepare();
  await first.dispatchEvent('click');
  await applyStale();
  await expect(page.locator('[data-zl-tag="Stale batch"]')).toHaveCount(0);
  await first.click();
  await prepare();
  await page.evaluate(() => {
    const key = 'folio_library_layout_v1';
    const prefs = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(key, JSON.stringify({ ...prefs, layout: 'folio' }));
    document.querySelector<HTMLElement>('[data-lm-scope="unfiled"]')!.click();
  });
  await expect(page.locator('[data-zotero-layout]')).toHaveCount(0);
  await applyStale();
  // A Classic toolbar trigger must survive opening and closing the dialog.
  const editChecked = page.locator('#lc-batch-edit-button');
  await editChecked.click();
  await page.locator('#be-cancel').click();
  await expect(editChecked).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('the live item owns expansion, attachments and child notes, even across a queued vault write', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();

  const fsrs = page.locator('tr[data-cat-id="doc-fsrs"]');
  const review = page.locator('tr[data-cat-id="doc-asreview"]');
  const reference = page.locator('tr[data-cat-id="doc-vanilla"]');
  const zone = page.locator('#lc-catalog-zone');
  const attach = page.locator('#zl-attach');
  const child = page.locator('.aug-menu-item', { hasText: 'New child note on' });
  const parents = () => page.evaluate(() => {
    const vault = JSON.parse(localStorage.getItem('folio_knowledge_suites_v1') ?? '{}').obsidian;
    type Parent = { citationLibraryId?: string; citationSource?: string; frontmatter?: { docId?: string; citekey?: string } };
    const notes: Parent[] = vault?.notes ?? [];
    return notes.filter((n) => n.frontmatter?.docId)
      .map((n) => [n.frontmatter?.docId, n.frontmatter?.citekey, n.citationLibraryId, n.citationSource]);
  });

  await fsrs.click();
  await review.click();
  await zone.press('ArrowRight');
  await expect(review).toHaveAttribute('aria-expanded', 'true');
  await expect(fsrs).toHaveAttribute('aria-expanded', 'false');
  await expect(zone).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(review).toHaveAttribute('aria-expanded', 'false');
  await expect(attach).toBeDisabled();
  await page.locator('#zl-folio-tools').click();
  await page.locator('.aug-menu-item', { hasText: 'BibTeX Sniffer' }).click();
  await expect(page.locator('#snf-f-key')).toHaveValue('vandeschoot2021open');
  await page.locator('#snf-f-pdf').check();
  await runPaletteAction(page, 'Open Active Research Library');
  await reference.click();
  await page.locator('#zl-folio-tools').click();
  await page.locator('.aug-menu-item', { hasText: 'BibTeX Sniffer' }).click();
  await expect(page.locator('#snf-f-key')).toHaveValue('tufte2001visual');
  await expect(page.locator('#snf-f-pdf')).toBeChecked();
  await expect(page.locator('#snf-query-input')).toHaveValue(/The Visual Display/);
  await runPaletteAction(page, 'Open Active Research Library');

  // A filtered-out selection cannot open a paper, attach a file or create a child.
  await reference.click();
  await expect(attach).toBeEnabled();
  await page.locator('[data-lm-scope="retracted"]').click();
  await expect(page.locator('tr[data-cat-id]')).toHaveCount(0);
  await expect(attach).toBeDisabled();
  await zone.press('Enter');
  await page.locator('#zl-new-note').click();
  await expect(page.locator('.aug-menu-item', { hasText: 'New standalone note' })).toBeVisible();
  await expect(child).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('[data-lm-scope="library"]').click();

  await fsrs.click();
  await expect(attach).toBeDisabled();
  await reference.click();
  await expect(attach).toBeEnabled();
  await expect(page.locator('.zl-pane-title')).toContainText('The Visual Display');
  const before = await parents();
  const lock = 'folio-home-knowledge-writes';
  await page.evaluate((name) => new Promise<void>((held) => {
    void navigator.locks.request(name, () => new Promise<void>((release) => {
      window.addEventListener('release-note-writer', () => release(), { once: true });
      held();
    }));
  }), lock);
  try {
    await page.locator('#zl-new-note').click();
    await expect(child).toContainText('The Visual Display');
    await child.click();
    await expect.poll(() => page.evaluate(async (name) =>
      (await navigator.locks.query()).pending?.some((l) => l.name === name), lock)).toBe(true);
    await fsrs.click();
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event('release-note-writer')));
  }
  await expect(page.locator('#status-toast')).toContainText('selected paper changed');
  expect(await parents()).toEqual(before);

  // Clicking the correct item again must really save to that item, including its key.
  await reference.click();
  await page.locator('#zl-new-note').click();
  await expect(child).toContainText('The Visual Display');
  await child.click();
  await expect.poll(parents).toEqual(expect.arrayContaining([['doc-vanilla', 'tufte2001visual', 'default', 'draft']]));
  expect(await parents()).toHaveLength(before.length + 1);
  expect(pageErrors).toEqual([]);
});

test('Then by Creator determines the displayed order, arrow keys and Shift range', async ({ page, pageErrors }) => {
  await boot(page);
  const tied = `@article{barney1991,title={Firm Resources and Sustained Competitive Advantage},author={Barney, Jay},year={1991}}
@article{grant1991,title={The Resource-Based Theory of Competitive Advantage: Implications for Strategy Formulation},author={Grant, Robert M.},year={1991}}
@article{march1991,title={Exploration and Exploitation in Organizational Learning},author={March, James G.},year={1991}}
@article{rumelt1991,title={How Much Does Industry Matter?},author={Rumelt, Richard P.},year={1991}}`;
  await page.locator('#hidden-file-picker').setInputFiles([{ name: 'ties.bib', mimeType: 'text/plain', buffer: Buffer.from(tied) }]);
  await expect(page.locator('#status-toast')).toContainText('Imported 4 references', { timeout: 10000 });
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  await page.locator('#zl-secondary').selectOption('author');
  const rows = page.locator('tr[data-cat-id]', { hasText: '1991' });
  await expect(rows).toHaveText([/Firm Resources/, /The Resource-Based/, /Exploration and/, /How Much/]);
  await rows.nth(1).click();
  await page.locator('#lc-catalog-zone').press('ArrowDown');
  await expect(rows.nth(2)).toHaveAttribute('aria-selected', 'true');
  const zone = page.locator('#lc-catalog-zone');
  const picked = page.locator('tr[data-cat-id][aria-selected="true"]');
  const ids = await rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-cat-id')));
  const selected = async (indices: number[]) => {
    await expect(page.locator('.zl-count')).toContainText(`, ${indices.length} selected`);
    await expect(page.locator('tr.zl-checked')).toHaveCount(indices.length);
    expect(await picked.evaluateAll((els) => els.map((el) => el.getAttribute('data-cat-id'))))
      .toEqual(indices.map((i) => ids[i]));
  };
  await rows.first().click();
  await rows.nth(1).click({ modifiers: ['Control'] });
  await selected([0, 1]);
  await expect(page.locator('#zl-attach')).toBeDisabled();
  await page.locator('#zl-new-note').click();
  await expect(page.locator('.aug-menu-item', { hasText: 'New standalone note' })).toBeVisible();
  await expect(page.locator('.aug-menu-item', { hasText: 'New child note on' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  const dragged = await rows.nth(1).evaluate((row) => {
    const dataTransfer = new DataTransfer();
    row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }));
    return JSON.parse(dataTransfer.getData('application/x-folio-doc-ids+json'));
  });
  expect(dragged).toEqual(ids.slice(0, 2));
  await rows.first().click({ button: 'right' });
  await expect(page.locator('.aug-menu-item', { hasText: 'Edit item data' })).toHaveCount(0);
  await page.locator('.aug-menu-item', { hasText: 'Move to trash (2)' }).click();
  const confirmation = page.locator('#lc-delete-confirm');
  await expect(confirmation).toContainText('Firm Resources');
  await expect(confirmation).toContainText('The Resource-Based');
  await expect(confirmation).not.toContainText('Exploration and');
  await page.locator('#del-cancel').click();

  await rows.nth(1).click({ modifiers: ['Control'] });
  await selected([0]);
  await expect(page.locator('.zl-pane-title')).toContainText('Firm Resources');
  await rows.first().click({ modifiers: ['Control'] });
  await selected([]);
  await expect(page.locator('#zl-attach')).toBeDisabled();
  await zone.press('Delete');
  await expect(confirmation).toHaveCount(0);

  await rows.first().click();
  await rows.last().click({ modifiers: ['Shift'] });
  await selected([0, 1, 2, 3]);
  await expect(page.locator('#zl-item-pane')).toContainText('4 items selected');
  await expect(page.locator('#zl-attach')).toBeDisabled();
  await zone.press('Shift+ArrowUp');
  await selected([0, 1, 2]);
  await rows.nth(1).click({ modifiers: ['Shift'] });
  await selected([0, 1]);
  await rows.nth(2).click();
  await selected([2]);
  await expect(page.locator('#zl-attach')).toBeEnabled();
  await zone.press('Delete');
  await expect(confirmation).toContainText('Exploration and');
  await expect(confirmation).not.toContainText('Firm Resources');
  await page.locator('#del-cancel').click();
  await page.evaluate(() => localStorage.setItem('folio_tag_colors_v1', JSON.stringify([{ name: 'Focused review', color: '#d93025' }])));
  await zone.press('1');
  await expect(page.locator('#zl-item-pane')).toContainText('Focused review');
  await rows.nth(1).click();
  await expect(page.locator('#zl-item-pane')).not.toContainText('Focused review');
  await rows.last().click({ modifiers: ['Shift'] });
  await selected([1, 2, 3]);
  await page.locator('[data-lm-scope="retracted"]').click();
  await expect(page.locator('#zl-item-pane')).toContainText('0 items in this view');
  await page.locator('#lc-catalog-zone').press('Delete');
  await expect(page.locator('#lc-delete-confirm')).toHaveCount(0);
  await expect(page.locator('#zl-item-pane')).toContainText('0 items in this view');

  // A layout preference can change in a second window while the old
  // confirmation remains mounted on document.body. Recreate that refresh.
  await page.locator('[data-lm-scope="library"]').click();
  await rows.first().click();
  await rows.nth(1).click({ modifiers: ['Control'] });
  await zone.press('Delete');
  await expect(confirmation).toContainText('2 papers');
  await page.evaluate(() => {
    const key = 'folio_library_layout_v1';
    const prefs = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(key, JSON.stringify({ ...prefs, layout: 'folio' }));
    document.querySelector<HTMLElement>('[data-lm-scope="unfiled"]')!.click();
  });
  await expect(page.locator('[data-zotero-layout]')).toHaveCount(0);
  await page.locator('#del-ok').click();
  await expect(page.locator('#status-toast')).toContainText('The selected papers changed');
  await expect(page.locator('#lc-listview')).toContainText('Firm Resources');
  await expect(page.locator('#lc-listview')).toContainText('The Resource-Based');
  expect(pageErrors).toEqual([]);
});

test('only the owning library shows linked notes in the item pane and the expanded row', async ({ page, pageErrors }) => {
  await boot(page);
  await page.evaluate(() => {
    const key = 'folio_knowledge_suites_v1';
    const vault = JSON.parse(localStorage.getItem(key) ?? '{}');
    const now = new Date().toISOString();
    const make = (id: string, title: string, citationLibraryId: string) => ({
      id, title, citationLibraryId, citationSource: 'literature', body: '# ' + title, pinned: false,
      folder: '00 Inbox / Fleeting', createdAt: now, updatedAt: now,
      frontmatter: { docId: 'doc-fsrs', citekey: 'ye2022stochastic', status: 'seedling', tags: [], aliases: [] },
    });
    vault.obsidian ??= {};
    vault.obsidian.notes = [make('test-local', 'My reading notes', 'default'), make('test-peer', 'Peer reading notes', 'peer-B')];
    localStorage.setItem(key, JSON.stringify(vault));
  });
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  await page.locator('tr[data-cat-id="doc-fsrs"]').click();
  await expect(page.locator('#zl-item-pane [data-zl-note]')).toHaveText(['My reading notes']);
  await page.locator('#lc-catalog-zone').press('ArrowRight');
  await expect(page.locator('[data-zl-child="note"]')).toHaveCount(1);
  await expect(page.locator('[data-zl-child="note"]')).toContainText('My reading notes');
  await expect(page.locator('[data-zotero-layout]')).not.toContainText('Peer reading notes');
  expect(pageErrors).toEqual([]);
});

test('palette lookup follows the filtered Classic row and rejects empty or ambiguous selections', async ({ page, pageErrors }) => {
  await boot(page);
  await page.route(/^https:\/\/api\.(?:crossref|openalex)\.org\//, (route) =>
    route.fulfill({ status: 200, json: { message: { items: [] }, results: [] } }));
  await runPaletteAction(page, 'Open Active Research Library');
  const review = page.locator('[data-cat-id="doc-asreview"]');
  const book = page.locator('[data-cat-id="doc-vanilla"]');
  const search = page.locator('#lc-quick-search');
  const zone = page.locator('#lc-catalog-zone');
  const dialog = page.locator('#reference-lookup-modal');
  const lookup = async (valid: boolean, refocus = true) => {
    // Escape in a focused native search field would reset the query.
    if (refocus) await zone.focus();
    await runPaletteAction(page, 'Look up details of the selected record');
    if (valid) {
      await expect(dialog.getByRole('dialog')).toHaveAccessibleName(/The Visual Display of Quantitative Information/);
      await dialog.locator('[data-close-modal]').click();
    } else {
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('#status-toast')).toContainText('Select one available paper');
    }
  };
  await review.click();
  await search.fill('Quantitative Information');
  await expect(book).toHaveAttribute('aria-current', 'true');
  await expect(review).toHaveCount(0);
  await page.keyboard.press('Shift+F1');
  await page.locator('[data-dtl-close="tool:settings"]').click();
  await expect(book).toHaveAttribute('aria-current', 'true');
  // No click or focus in Library between closing the tool and the command.
  await lookup(true, false);
  await search.fill('no-matching-paper-here');
  await expect(page.locator('[data-cat-id]')).toHaveCount(0);
  await lookup(false);

  await search.clear();
  await review.click();
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  await review.click();
  await book.click({ modifiers: ['Control'] });
  await expect(page.locator('.zl-count')).toContainText('2 selected');
  await lookup(false);
  await review.click();
  await search.fill('Quantitative Information');
  await expect(review).toHaveCount(0);
  await expect(page.locator('.zl-count')).toContainText('0 selected');
  await lookup(false);
  await book.click();
  await lookup(true);
  expect(pageErrors).toEqual([]);
});

test('keyboard focus back into a split Library sends lookup to its visible paper', async ({ page, pageErrors }) => {
  await boot(page);
  await page.route(/^https:\/\/api\.(?:crossref|openalex)\.org\//, (route) =>
    route.fulfill({ status: 200, json: { message: { items: [] }, results: [] } }));
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-id="doc-asreview"]').first().dblclick();
  const reader = page.locator('[data-dtl-tab="doc:doc-asreview"]');
  await reader.click({ button: 'right' });
  await page.getByText('Move pane to top-right-hand group (Split Side-by-Side)').click();
  const search = page.locator('#lc-quick-search');
  await search.fill('Quantitative Information');
  await expect(page.locator('[data-cat-id="doc-vanilla"]')).toHaveAttribute('aria-current', 'true');
  await page.locator('[data-dtl-content="top-right"]').dispatchEvent('pointerdown');
  await page.locator('#lc-catalog-zone').focus();
  await runPaletteAction(page, 'Look up details of the selected record');
  await expect(page.locator('#reference-lookup-modal').getByRole('dialog')).toHaveAccessibleName(/Quantitative Information/);
  expect(pageErrors).toEqual([]);
});

test('the linter opens the named paper despite a different, multiple or empty Library selection', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  const review = page.locator('tr[data-cat-id="doc-asreview"]');
  const book = page.locator('tr[data-cat-id="doc-vanilla"]');
  const key = page.locator('#snf-f-key');
  const pool = page.locator('#snf-f-pdf');
  const wizard = 'Open Qiqqa BibTeX Sniffer Wizard';
  await review.click();
  await runPaletteAction(page, wizard);
  await expect(key).toHaveValue('vandeschoot2021open');
  await pool.check();

  for (const count of [1, 2, 0]) {
    await runPaletteAction(page, 'Open Active Research Library');
    await review.click();
    if (count !== 1) await (count === 2 ? book : review).click({ modifiers: ['Control'] });
    await expect(page.locator('tr[data-cat-id][aria-selected="true"]')).toHaveCount(count);
    if (count !== 1) {
      // Neither implicit action may fall back to the last selected record.
      if (count === 2) await page.locator('#lc-catalog-zone').press('Control+b');
      else await runPaletteAction(page, wizard);
      await expect(page.locator('#status-toast')).toContainText('Select one paper in this view');
      await expect(page.locator('[data-zotero-layout]')).toBeVisible();
    }
    await page.locator('#zl-folio-tools').click();
    await page.locator('.aug-menu-item', { hasText: 'Lint the bibliography and citekeys' }).click();
    await page.locator('[data-blm-sniff="doc-vanilla"]').first().click();
    await expect(key).toHaveValue('tufte2001visual');
    await expect(page.locator('#snf-query-input')).toHaveValue('The Visual Display of Quantitative Information Tufte, Edward R.');
    await expect(pool).toBeChecked();
    await expect(page.getByText('Library item outside current filters', { exact: true })).toBeVisible();
  }
  expect(pageErrors).toEqual([]);
});

test('BibTeX Sniffer drops a delayed response after Next and clears imports on a query edit', async ({ page, pageErrors }) => {
  await boot(page);
  const endpoint = /^https:\/\/api\.crossref\.org\/works\?/;
  let release!: () => void;
  const waitForNext = new Promise<void>((resolve) => { release = resolve; });
  await page.route(endpoint, async (route) => {
    await waitForNext;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ message: { items: [{
        title: ['The Visual Display of Quantitative Information'], type: 'book',
        author: [{ family: 'Tufte', given: 'Edward R.' }], issued: { 'date-parts': [[2001]] },
      }] } }),
    });
  });
  await runPaletteAction(page, 'Open Active Research Library');
  await runPaletteAction(page, 'Library layout: switch to Zotero-familiar');
  await page.locator('#lm-confirm-cancel').click();
  await page.locator('tr[data-cat-id="doc-vanilla"]').click();
  await page.locator('#zl-folio-tools').click();
  await page.locator('.aug-menu-item', { hasText: 'BibTeX Sniffer' }).click();
  await expect(page.locator('#snf-f-key')).toHaveValue('tufte2001visual');
  const start = page.locator('#snf-run-search');
  const imports = page.locator('[data-snf-import]');
  const requested = page.waitForRequest(endpoint);
  try {
    await start.click();
    await requested;
    await page.locator('#snf-next').click();
    await expect(page.locator('#snf-f-key')).not.toHaveValue('tufte2001visual');
    await expect(start).toHaveText('Search Crossref');
  } finally {
    release();
  }
  const response = await (await requested).response();
  expect(response?.status()).toBe(200);
  await response?.finished();
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(imports).toHaveCount(0);
  await expect(page.locator('#snf-f-title')).not.toHaveValue(/The Visual Display/);

  // The same mocked response belongs on its original paper once a new search runs.
  await page.locator('#snf-prev').click();
  await expect(page.locator('#snf-f-key')).toHaveValue('tufte2001visual');
  await start.click();
  await expect(imports).toHaveCount(1);
  await page.locator('#snf-query-input').fill('A different query');
  await expect(imports).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
