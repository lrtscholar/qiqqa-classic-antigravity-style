import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

// Exercises the reader wiring that lives in the qiqqa_reader_* modules: zoom and fit, tool modes,
// in-PDF search, keyboard shortcuts, the split pane, the left InfoBar and the toolbar menus.
test('Reader toolbar, search, keyboard and split controls work without page errors', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open]').first().click();
  await expect(page.locator('[data-pdf-text-layer="1"] span').first()).toBeVisible({ timeout: 15000 });

  // Zoom in, then Fit Width restores width fitting.
  const zoomLbl = page.locator('#pr-zoom-pct-lbl');
  const before = await zoomLbl.innerText();
  await clickToolbarButton(page, '#pr-btn-zin');
  await expect(zoomLbl).not.toHaveText(before);
  await expect(page.locator('#pr-btn-fit-width')).not.toHaveClass(/primary/);
  await clickToolbarButton(page, '#pr-btn-fit-width');
  await expect(page.locator('#pr-btn-fit-width')).toHaveClass(/primary/);

  // Tool modes switch in place.
  await clickToolbarButton(page, '#pr-tool-hand');
  await expect(page.locator('#pr-tool-hand')).toHaveClass(/checked/);
  await expect(page.locator('#pr-stage')).toHaveClass(/hand-cursor/);
  await clickToolbarButton(page, '#pr-tool-select');
  await expect(page.locator('#pr-tool-select')).toHaveClass(/checked/);

  // In-PDF search finds a word from page 1 and opens the hits drawer.
  const word = ((await page.locator('[data-pdf-text-layer="1"]').innerText()).match(/[A-Za-z]{6,}/) ?? ['the'])[0];
  await page.locator('#pr-pdf-search').fill(word);
  await expect(page.locator('#pr-search-cnt-badge')).toHaveText(/^1\/\d+$/, { timeout: 10000 });
  await expect(page.locator('#pr-search-hits-drawer [data-hit-idx]').first()).toBeVisible();
  await clickToolbarButton(page, '#pr-clear-search');
  await expect(page.locator('#pr-search-hits-drawer')).toBeHidden();

  // Keyboard: Ctrl+M switches to Hand from the stage.
  await page.locator('#pr-stage').focus();
  await page.keyboard.press('Control+m');
  await expect(page.locator('#pr-tool-hand')).toHaveClass(/checked/);

  // Toolbar menus open.
  await clickToolbarButton(page, '#pr-btn-zoom');
  await expect(page.getByText('Fit Entire Page in Viewport')).toBeVisible();
  await page.keyboard.press('Escape');
  await clickToolbarButton(page, '#pr-btn-bookmarks');
  await expect(page.getByText(/Bookmark 1 /).first()).toBeVisible();
  await page.keyboard.press('Escape');

  // Same-PDF split opens a secondary pane and closes again.
  await clickToolbarButton(page, '#pr-btn-split');
  await page.getByText('Split Same PDF: Left | Right (Read + References)').click();
  await expect(page.locator('#pr-stage-secondary')).toBeVisible();
  await clickToolbarButton(page, '#pr-sec-close');
  await expect(page.locator('#pr-stage-secondary')).toHaveCount(0);

  expect(pageErrors).toEqual([]);
});
