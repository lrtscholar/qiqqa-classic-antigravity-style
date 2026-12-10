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

test('the collections tree and the Move to… list work from the keyboard alone', async ({ page, pageErrors }) => {
  await boot(page);
  await page.locator('#hidden-file-picker').setInputFiles([{ name: 'refs.bib', mimeType: 'text/plain', buffer: Buffer.from(BIB) }]);
  await expect(page.locator('#status-toast')).toContainText('Imported 2 references', { timeout: 10000 });
  await runPaletteAction(page, 'Open Active Research Library');
  for (const name of ['Methods', 'Theory']) {
    await page.locator('#lm-new-col').click();
    await page.locator('#lm-ask-input').fill(name);
    await page.locator('#lm-ask-input').press('Enter');
    await expect(page.locator('[data-lm-col]', { hasText: name })).toBeVisible();
  }
  const tree = page.getByRole('tree', { name: 'Library, collections and views' });
  const item = (name: RegExp) => tree.getByRole('treeitem', { name });
  // Section labels name groups of the tree; every row is a tree item with a selection state.
  await expect(tree.getByRole('group', { name: 'Views' }).getByRole('treeitem', { name: /^Trash, 0 items$/ })).toBeVisible();
  await expect(item(/^My library, \d+ items$/)).toHaveAttribute('aria-selected', 'true');
  await expect(item(/^My library/)).toHaveAttribute('aria-expanded', 'true');
  // One tab stop: only one row is in the tab order.
  await expect(tree.locator('[role="treeitem"][tabindex="0"]')).toHaveCount(1);

  // Arrow keys move, Enter opens (and the focus stays on the row).
  await item(/^My library/).focus();
  await page.keyboard.press('ArrowDown');
  await expect(item(/^Methods, 0 items$/)).toBeFocused();
  await expect(item(/^Methods/)).toHaveAttribute('aria-level', '2');
  await page.keyboard.press('Enter');
  await expect(item(/^Methods/)).toHaveAttribute('aria-selected', 'true');
  await expect(item(/^My library/)).toHaveAttribute('aria-selected', 'false');
  await expect(item(/^Methods/)).toBeFocused();

  // Shift+F10 opens the row menu; Move to… is a list box with one tab stop.
  await page.keyboard.press('Shift+F10');
  await page.getByText('Move to…').first().click();
  const box = page.getByRole('listbox', { name: 'New place for the collection' });
  await expect(box.getByRole('option', { name: /Top level \(here now\)/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(box.getByRole('option', { name: 'Methods' })).toHaveCount(0);
  await expect(box.locator('[role="option"][tabindex="0"]')).toHaveCount(1);
  const theory = box.getByRole('option', { name: 'Theory' });
  await expect(theory).toBeFocused();
  await expect(theory).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page.locator('#status-toast')).toContainText('Moved "Methods" to "Theory"');

  // Methods is now a child of Theory, one level deeper, inside Theory's group.
  await expect(item(/^Theory/)).toHaveAttribute('aria-expanded', 'true');
  await expect(item(/^Theory/).getByRole('group').getByRole('treeitem', { name: /^Methods/ })).toHaveAttribute('aria-level', '3');
  await item(/^Methods/).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(item(/^Theory/)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(item(/^Theory/)).toHaveAttribute('aria-expanded', 'false');
  await expect(item(/^Methods/)).toHaveCount(0);
  await expect(item(/^Theory/)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(item(/^Theory/)).toHaveAttribute('aria-expanded', 'true');

  // F2 renames; End goes to the last row (Trash).
  await item(/^Theory/).focus();
  await page.keyboard.press('F2');
  await page.locator('#lm-ask-input').fill('Theories');
  await page.locator('#lm-ask-input').press('Enter');
  await expect(item(/^Theories/)).toBeVisible();
  await item(/^Theories/).focus();
  await page.keyboard.press('End');
  await expect(item(/^Trash/)).toBeFocused();
  expect(pageErrors).toEqual([]);
});
