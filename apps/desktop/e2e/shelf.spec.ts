import { boot, expect, runPaletteAction, test } from './fixtures';

// Paper covers on the 3D Shelf are big enough to read the title, can be resized, and keep the size.
test('3D Shelf covers show a readable title and the size setting persists', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, '3D Paper Shelf');
  const front = page.locator('.s3g-book-slot.s3g-active .s3g-cover-title');
  await expect(front).toBeVisible();
  const titlePx = async () => front.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(await titlePx(), 'front cover title size in px').toBeGreaterThanOrEqual(14);
  const coverW = async () =>
    page.locator('.s3g-book-slot.s3g-active').evaluate((el) => (el as HTMLElement).offsetWidth);
  const before = await coverW();

  // Resize with the slider, then the size survives a reload.
  await page.locator('#s3g-size').fill('160');
  await page.locator('#s3g-size').dispatchEvent('change');
  await expect(page.locator('#s3g-size-val')).toHaveText('160%');
  await expect.poll(coverW).toBeGreaterThan(before * 1.4);
  await boot(page);
  await runPaletteAction(page, '3D Paper Shelf');
  await expect(page.locator('#s3g-size')).toHaveValue('160');

  // Every 3D style renders covers with titles.
  for (const mode of ['carousel', 'wall', 'tunnel', 'bookshelf', 'tabletop', 'coverflow']) {
    await page.locator(`[data-smode="${mode}"]`).click();
    await expect(page.locator(`[data-smode="${mode}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.s3g-cover-title').first()).toBeVisible();
  }
  await page.locator('#s3g-cover-label').selectOption('jacket');
  await expect(page.locator('.s3g-jacket').first()).toBeVisible();
  expect(pageErrors).toEqual([]);
});
