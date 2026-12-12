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
