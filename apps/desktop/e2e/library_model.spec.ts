import { boot, expect, runPaletteAction, test } from './fixtures';

const BIB = `@article{weick2005,
  title = {Organizing and the Process of {Sensemaking}},
  author = {Weick, Karl E. and Sutcliffe, Kathleen M. and Obstfeld, David},
  journal = {Organization Science}, year = {2005}, volume = {16}, number = {4}, pages = {409--421}
}
@book{march1994,
  title = {A Primer on Decision Making}, author = {March, James G.}, publisher = {Free Press}, year = {1994}
}`;

test('collections, unfiled view and trash work end to end in the browser build', async ({ page, pageErrors }) => {
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles([{ name: 'refs.bib', mimeType: 'text/plain', buffer: Buffer.from(BIB) }]);
  await expect(page.locator('#status-toast')).toContainText('Imported 2 references', { timeout: 10000 });
  await runPaletteAction(page, 'Open Active Research Library');
  const list = page.locator('#lc-listview');
  await expect(list).toContainText('Sensemaking');

  // New collection from the tree.
  await page.locator('#lm-new-col').click();
  await page.locator('#lm-ask-input').fill('Theory');
  await page.locator('#lm-ask-input').press('Enter');
  const col = page.locator('[data-lm-col]', { hasText: 'Theory' });
  await expect(col).toBeVisible();

  // File a paper by the context menu.
  await list.getByText('Organizing and the Process of Sensemaking').first().click({ button: 'right' });
  await page.getByText('Add to collection…').first().click();
  await page.locator('[data-pick]', { hasText: 'Theory' }).click();
  await expect(col.locator('.lm-count')).toHaveText('1');

  // The collection shows only its paper; Unfiled shows the other one.
  await col.click();
  await expect(list).toContainText('Sensemaking');
  await expect(list).not.toContainText('A Primer on Decision Making');
  await page.locator('[data-lm-scope="unfiled"]').click();
  await expect(list).toContainText('A Primer on Decision Making');
  await expect(list).not.toContainText('Sensemaking');

  // Move to trash, then restore from the Trash view.
  await list.getByText('A Primer on Decision Making').first().click({ button: 'right' });
  await page.getByText('Move to trash').first().click();
  const confirm = page.getByRole('button', { name: /Move to trash/ }).last();
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(page.locator('[data-lm-scope="trash"] .lm-count')).toHaveText('1');
  await page.locator('[data-lm-scope="trash"]').click();
  await expect(page.locator('.lm-trash')).toContainText('A Primer on Decision Making');
  await page.locator('[data-restore-doc]').first().click();
  await expect(page.locator('[data-lm-scope="trash"] .lm-count')).toHaveText('0');
  await page.locator('[data-lm-scope="library"]').click();
  await expect(list).toContainText('A Primer on Decision Making');
  expect(pageErrors).toEqual([]);
});
