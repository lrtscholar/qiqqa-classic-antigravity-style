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
    const notes: { frontmatter?: { docId?: string; citekey?: string } }[] = vault?.notes ?? [];
    return notes.filter((n) => n.frontmatter?.docId).map((n) => [n.frontmatter?.docId, n.frontmatter?.citekey]);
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
  await expect.poll(parents).toEqual(expect.arrayContaining([['doc-vanilla', 'tufte2001visual']]));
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
  await rows.first().click();
  await rows.last().click({ modifiers: ['Shift'] });
  await expect(page.locator('tr.zl-checked')).toHaveCount(4);
  await expect(page.locator('#zl-item-pane')).toContainText('4 items selected');
  await expect(page.locator('#zl-attach')).toBeDisabled();
  await page.locator('[data-lm-scope="retracted"]').click();
  await expect(page.locator('#zl-item-pane')).toContainText('0 items in this view');
  await page.locator('#lc-catalog-zone').press('Delete');
  await expect(page.locator('#lc-delete-confirm')).toHaveCount(0);
  await expect(page.locator('#zl-item-pane')).toContainText('0 items in this view');
  expect(pageErrors).toEqual([]);
});
