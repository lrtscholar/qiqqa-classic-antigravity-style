import type { Page } from '@playwright/test';
import { audit, boot, clickToolbarButton, expect, expectAccessible, runPaletteAction, test } from './fixtures';

async function openDesktop(page: Page) {
  await boot(page);
  const firstRun = page.locator('[data-first-run=expert]');
  if (await firstRun.isVisible()) await firstRun.click();
  await page.evaluate(() => document.fonts.ready.then(() => true));
}

async function paper(page: Page) {
  await page.locator('#dtl-btn-themes').click();
  await page.locator('#qad-featured-looseleaf').click();
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', 'looseleaf');
}

test('Paper, pen and density carry across the workspace and leave Classic untouched', async ({ page, pageErrors }) => {
  await openDesktop(page);
  await paper(page);
  const root = page.locator('html');
  const drawer = page.locator('.q-appearance-drawer');
  for (const choice of ['rule=graph', 'pen=bold']) {
    const sample = drawer.locator(`[data-qad-ll-${choice}]`);
    await sample.press('Enter');
    await expect(sample).toHaveAttribute('aria-pressed', 'true');
    await expect(sample).toBeFocused();
  }
  await drawer.locator('[data-qad-density=compact]').click();
  await expect(root).toHaveAttribute('data-density', 'compact');
  await expect(root).toHaveAttribute('data-ll-pen', 'bold');
  await expect(root).toHaveAttribute('data-ll-rule', 'graph');
  expect(await root.evaluate((el) => getComputedStyle(el).getPropertyValue('--ll-binder').trim())).toBe('none');
  expectAccessible(await audit(page), 'Paper options');
  await drawer.locator('#qad-featured-qiqqa').click();
  await expect(root).toHaveAttribute('data-ll-style', '0');
  expect(await root.evaluate((el) => Array.from((el as HTMLElement).style).filter(k => k.startsWith('--ll-')))).toEqual([]);
  await drawer.locator('#qad-featured-looseleaf').press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.locator('#dtl-btn-themes')).toBeFocused();
  await page.reload();
  await expect(root).toHaveAttribute('data-ll-rule', 'graph');
  await expect(root).toHaveAttribute('data-ll-pen', 'bold');
  await expect(root).toHaveAttribute('data-density', 'compact');
  await page.keyboard.press('Shift+F1');
  await page.locator('#cfg-dark').check();
  await expect(root).toHaveAttribute('data-q-theme', 'll-night-library');
  await expect(page.locator('#cfg-dark')).toBeChecked();
  await page.setViewportSize({ width: 1540, height: 920 });
  await page.locator('#sb-dark-btn').click();
  await expect(root).toHaveAttribute('data-q-theme', 'looseleaf');
  await expect(page.locator('#cfg-dark')).not.toBeChecked();
  expect(pageErrors).toEqual([]);
});

test('Escape cancels a pending theme preview even if the pointer stays still', async ({ page, pageErrors }) => {
  await openDesktop(page);
  await paper(page);
  const root = page.locator('html');
  const drawer = page.locator('.q-appearance-drawer');
  await drawer.locator('[data-tg-search]').fill('latex article');
  const sample = drawer.locator('[data-qad-gallery-theme="g-ed-latex"]');
  await expect(sample).toBeVisible();
  // Exercise the queued hover and close in one task, even on a slow runner.
  await sample.evaluate((el) => {
    el.dispatchEvent(new PointerEvent('pointerenter'));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
  await expect(drawer).toHaveCount(0);
  await page.waitForTimeout(360);
  await expect(root).toHaveAttribute('data-q-theme', 'looseleaf');
  await expect(page.locator('#dtl-btn-themes')).toBeFocused();
  expect(pageErrors).toEqual([]);
});

test('a refused appearance save keeps the last paper on screen and on reopening', async ({ page, pageErrors }) => {
  await openDesktop(page);
  await paper(page);
  await page.locator('[data-qad-ll-rule=graph]').click();
  await expect(page.locator('html')).toHaveAttribute('data-ll-rule', 'graph');
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_appearance_v7') {
        Storage.prototype.setItem = setItem;
        throw new DOMException('Full', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    };
  });
  await page.locator('#qad-featured-qiqqa').click();
  await expect(page.locator('[data-qad-ll-rule=graph]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', 'looseleaf');
  await boot(page);
  await expect(page.locator('html')).toHaveAttribute('data-ll-rule', 'graph');
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', 'looseleaf');
  expect(pageErrors).toEqual([]);
});

test('appearance changes keep the ink transcript, source page and open editor mounted', async ({ page, pageErrors }) => {
  await openDesktop(page);
  await page.setViewportSize({ width: 1540, height: 930 });
  await paper(page);
  await page.keyboard.press('Escape');
  await runPaletteAction(page, 'Open Stylus Vector Ink');
  const transcript = page.locator('#input-ink-transcript');
  await transcript.fill('Unfinished ink transcript');
  const canvas = await page.locator('#ink-canvas').elementHandle();
  await page.locator('#dtl-btn-themes').click();
  await page.locator('[data-qad-density=compact]').click();
  await page.keyboard.press('Escape');
  await expect(transcript).toHaveValue('Unfinished ink transcript');
  await page.locator('#sb-dark-btn').click();
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', 'll-night-library');
  await expect(transcript).toHaveValue('Unfinished ink transcript');
  expect(await canvas!.evaluate((el) => el.isConnected)).toBe(true);

  await page.keyboard.press('Shift+F1');
  await page.locator('#sb-dark-btn').click();
  await expect(page.locator('#cfg-dark')).not.toBeChecked();
  await expect(page.locator('[data-cfg-theme-id=looseleaf]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-cfg-theme-id=ll-night-library]')).toHaveAttribute('aria-pressed', 'false');

  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open="doc-fsrs"]').first().click();
  const source = page.locator('.pdf-page-sheet').first();
  await expect(source).toBeVisible();
  const original = await source.elementHandle();
  await page.locator('#dtl-btn-themes').click();
  await page.locator('#qad-ruler').check();
  await page.locator('#qad-minimap').uncheck();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pr-reading-ruler')).toBeVisible();
  await expect(page.locator('#pr-minimap-gutter')).toBeHidden();
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true);
  expect(pageErrors).toEqual([]);
});

test('Configuration index reopens a closed section and keeps the destination visible', async ({ page, pageErrors }) => {
  await openDesktop(page);
  await page.keyboard.press('Shift+F1');
  const header = page.locator('[data-cfg-sec=citing]');
  const jump = page.locator('[data-cfg-jump=citing]');
  const picker = page.locator('.cfg-index-picker select');
  const navigate = async () => {
    if (await jump.isVisible()) await jump.click();
    else await picker.selectOption('citing');
    await expect(header).toHaveAttribute('aria-expanded', 'true');
    await expect(header).toBeFocused();
    await expect(header).toBeInViewport({ ratio: 0.9 });
    await expect(jump).toHaveAttribute('aria-current', 'location');
    await expect(picker).toHaveValue('citing');
  };
  await navigate();
  await header.press('Enter');
  await expect(header).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize({ width: 770, height: 810 });
  await expect(picker).toBeVisible();
  await picker.selectOption('appearance');
  await navigate();
  expectAccessible(await audit(page), 'Narrow settings index');
  expect(pageErrors).toEqual([]);
});

test('a stationary pointer cannot redirect a keyboard command after filtering', async ({ page, pageErrors }) => {
  await openDesktop(page);
  await page.keyboard.press('Control+k');
  const input = page.locator('#qcp-input');
  await input.fill('QCE');
  const row = page.locator('#qcp-row-2');
  await row.hover();
  await expect(row).toHaveAttribute('aria-selected', 'true');
  await input.press('End');
  await input.press('Space');
  await expect(page.locator('#qcp-row-0')).toHaveAttribute('data-qcp-id', 'power:discourse');
  await expect(input).toHaveAttribute('aria-activedescendant', 'qcp-row-0');
  await input.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-activedescendant', 'qcp-row-1');
  await input.press('ArrowUp');
  await input.press('Enter');
  await expect(page.locator('.dl-ledger')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('The feature guide filters by task, handles an empty list and opens the requested section', async ({ page, pageErrors }) => {
  await openDesktop(page);
  await page.keyboard.press('Control+k');
  const palette = page.locator('#qcp-input');
  await palette.fill('Feature list');
  await expect(palette).toHaveAttribute('aria-activedescendant', 'qcp-row-0');
  await palette.press('Shift+Tab');
  await expect(page.locator('[data-qcp-pref="#"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(palette).toBeFocused();
  await palette.press('Enter');
  const guide = page.locator('#folio-feature-atlas-modal');
  const input = guide.locator('#fam-search');
  await expect(input).toBeFocused();
  expectAccessible(await audit(page), 'Feature guide');
  const project = guide.locator('[data-fam-suite="Research Studio"]');
  if (await project.isVisible()) await project.click();
  else await guide.locator('#fam-picker').selectOption('Research Studio');
  await expect(project).toHaveAttribute('aria-pressed', 'true');
  await expect(guide.locator('[data-fam-launch="nav:settings"]')).toHaveCount(0);
  await input.fill('xyz-never-a-tool');
  await expect(guide.locator('#fam-count')).toHaveText('0 results');
  await guide.locator('[data-fam-clear]').click();
  await expect(input).toBeFocused();
  await page.setViewportSize({ width: 670, height: 730 });
  await expect(guide.locator('#fam-picker')).toBeVisible();
  await guide.locator('#fam-picker').selectOption('Research Studio');
  await input.fill('recall practice');
  await expect(guide.locator('#fam-count')).toHaveText('1 result');
  await expect(guide.locator('[data-fam-launch="research:practice"]')).toBeVisible();
  expectAccessible(await audit(page), 'Narrow guide');
  await input.press('Enter');
  await expect(guide).toHaveCount(0);
  await expect(page.locator('[data-section-nav=practice]')).toHaveAttribute('aria-current', 'page');
  expect(pageErrors).toEqual([]);
});

test('Night editor errors and active timers in expanded Deep ocean retain readable ink', async ({ page, pageErrors }) => {
  await openDesktop(page);
  await paper(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+F1');
  await page.locator('#cfg-dark').check();
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', 'll-night-library');
  await page.keyboard.press('F1');
  await clickToolbarButton(page, '#sp-btn-research');
  const studio = page.locator('.rs-root');
  const form = page.locator('#rs-editor form');
  await studio.locator('[data-project-editor]').first().click();
  await form.locator('[name=title]').fill('Unsaved draft');
  await page.keyboard.press('Escape');
  await expect(form.locator('.rs-error')).toContainText('Unsaved changes');
  expectAccessible(await audit(page), 'Night warning');
  await form.getByRole('button', { name: 'Discard changes' }).click();
  await expect(form).toHaveCount(0);
  await page.setViewportSize({ width: 1460, height: 915 });
  await page.locator('#sb-dark-btn').click();
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', 'looseleaf');
  await studio.locator('[data-ff-toggle]').first().click();
  await studio.locator('[data-expand-studio]').click();
  await studio.locator('[data-customize]').click();
  await form.locator('[name=accent][value=ocean]').check();
  await form.locator('[type=submit]').click();
  await expect(studio).toHaveAttribute('data-accent', 'ocean');
  const timer = page.locator('#sb-focus .ff-status-button');
  await expect(timer).toBeVisible();
  expectAccessible(await audit(page), 'Active timer');
  await timer.hover();
  expectAccessible(await audit(page), 'Timer on hover');
  expect(pageErrors).toEqual([]);
});

test('Studio clip picker uses the Ocean title and large type in Cream Stationery', async ({ page, pageErrors }) => {
  await boot(page);
  await page.evaluate(() => {
    localStorage.setItem('folio_looseleaf_default_v090', '1');
    localStorage.setItem('folio_appearance_v7', JSON.stringify({ themeId: 'g-st-cream' }));
    localStorage.setItem('folio_research_layout_v1', JSON.stringify({ accent: 'ocean', typeSize: 'large' }));
  });
  await boot(page);
  await expect(page.locator('html')).toHaveAttribute('data-q-theme', 'g-st-cream');
  await clickToolbarButton(page, '#sp-btn-research');
  await page.locator('[data-section-nav=evidence]').click();
  await page.locator('[data-clip-import]').click();
  const picker = page.locator('#rs-clip-picker');
  const bar = picker.locator('.qiqqa-modal-titlebar');
  await expect(bar).toHaveAttribute('data-accent', 'ocean');
  await expect(bar).toHaveAttribute('data-type-size', 'large');
  await expect(bar).toHaveCSS('background-color', 'rgb(24, 39, 62)');
  await expect(bar).toHaveCSS('color', 'rgb(240, 246, 255)');
  expect(await bar.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
  await expect(picker.locator('[data-stack]')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(picker.locator('[data-close-modal]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-clip-import]')).toBeFocused();
  expect(pageErrors).toEqual([]);
});
