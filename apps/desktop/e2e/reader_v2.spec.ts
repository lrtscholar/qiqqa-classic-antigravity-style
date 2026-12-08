import type { Locator, Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

// v2.0 Reader parity (Domain 3): hover reference portals + smart jump, text markup styles,
// callouts, equation crop, auto margin crop, book spread, synced split scroll, follow-along
// Read Aloud, copy with provenance and Split Studio named layouts.

async function openFirstPaper(page: Page) {
  await boot(page);
  await runPaletteAction(page, 'Open Active Research Library');
  await page.locator('[data-cat-open]').first().click();
  await expect(page.locator('[data-pdf-text-layer="1"] span').first()).toBeVisible({ timeout: 15000 });
}

/** Moves the mouse over `needle` inside a text-layer span. */
async function hoverText(page: Page, span: Locator, needle: string) {
  await span.scrollIntoViewIfNeeded();
  const text = (await span.textContent()) ?? '';
  const box = (await span.boundingBox())!;
  const i = text.indexOf(needle);
  const x = box.x + ((i + needle.length / 2) / Math.max(1, text.length)) * box.width;
  await page.mouse.move(x, box.y + box.height / 2);
}

async function zoomMenu(page: Page, label: string | RegExp) {
  await clickToolbarButton(page, '#pr-btn-zoom');
  await page.getByText(label).first().click();
}

test('hover portals preview citations and figures, and click jumps with Backspace to return', async ({ page, pageErrors }) => {
  await openFirstPaper(page);
  const total = Number(((await page.locator('#pr-total-pages-lbl').innerText()).match(/\d+/) ?? ['0'])[0]);
  await page.locator('#pr-stage [data-page-sheet="2"]').scrollIntoViewIfNeeded();
  const citeSpan = page.locator('[data-pdf-text-layer="2"] span', { hasText: '[1]' }).first();
  await expect(citeSpan).toBeVisible({ timeout: 15000 });

  await hoverText(page, citeSpan, '[1]');
  const pop = page.locator('#reader-portal-pop');
  await expect(pop).toBeVisible({ timeout: 8000 });
  await expect(pop).toContainText('Ye, J.');
  await page.keyboard.press('Escape');
  await page.mouse.move(5, 5);

  const figSpan = page.locator('[data-pdf-text-layer="2"] span', { hasText: 'Figure 1' }).first();
  await hoverText(page, figSpan, 'Figure 1');
  await expect(pop).toBeVisible({ timeout: 8000 });
  await expect(pop).toContainText('Figure 1');
  await expect(pop.locator('canvas')).toBeVisible({ timeout: 8000 });
  await page.mouse.move(5, 5);
  await expect(pop).toBeHidden({ timeout: 4000 });

  // Click on [1] jumps to the reference list; Backspace returns.
  await hoverText(page, citeSpan, '[1]');
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator('#pr-page-input')).toHaveValue(String(total), { timeout: 6000 });
  await expect(page.locator(`#pr-stage [data-page-sheet="${total}"] .reader-jump-flash`)).toHaveCount(1);
  await page.locator('#pr-stage').focus();
  await page.keyboard.press('Backspace');
  await expect(citeSpan).toBeInViewport({ timeout: 6000 });
  expect(pageErrors).toEqual([]);
});

test('underline, strikethrough and callout annotations persist on the page', async ({ page, pageErrors }) => {
  await openFirstPaper(page);
  await clickToolbarButton(page, '#pr-tool-hl');
  await page.locator('[data-markup-style="underline"]').click();
  await expect(page.locator('[data-markup-style="underline"]')).toHaveAttribute('aria-pressed', 'true');
  const span = page.locator('[data-pdf-text-layer="1"] span').nth(3);
  const b = (await span.boundingBox())!;
  await page.mouse.move(b.x + 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 2, b.y + b.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-pdf-hl-layer="1"] .pdf-mark-underline').first()).toBeVisible();

  // Restyle it to strikethrough from the inspector.
  await page.locator('[data-pdf-hl-layer="1"] .pdf-mark-underline').first().click({ force: true });
  await page.locator('#qiqqa-hl-popover [data-hlp-style="strike"]').click();
  await expect(page.locator('[data-pdf-hl-layer="1"] .pdf-mark-strike').first()).toBeVisible();

  // Callout: press on the anchor, drag to where the note goes.
  await clickToolbarButton(page, '#pr-tool-annot');
  await page.locator('[data-box-style="callout"]').click();
  const sheet = (await page.locator('#pr-stage [data-page-sheet="1"]').boundingBox())!;
  await page.mouse.move(sheet.x + sheet.width * 0.3, sheet.y + sheet.height * 0.45);
  await page.mouse.down();
  await page.mouse.move(sheet.x + sheet.width * 0.55, sheet.y + sheet.height * 0.3, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('[data-pdf-box-layer="1"] .pdf-callout-svg line')).toHaveCount(1);
  await expect(page.locator('[data-pdf-box-layer="1"] .pdf-callout-dot')).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('equation crop turns a snapshot into LaTeX with a live preview', async ({ page, pageErrors }) => {
  await openFirstPaper(page);
  await clickToolbarButton(page, '#pr-tool-cam');
  const sheet = (await page.locator('#pr-stage [data-page-sheet="1"]').boundingBox())!;
  await page.mouse.move(sheet.x + sheet.width * 0.1, sheet.y + sheet.height * 0.12);
  await page.mouse.down();
  await page.mouse.move(sheet.x + sheet.width * 0.6, sheet.y + sheet.height * 0.2, { steps: 6 });
  await page.mouse.up();
  await page.locator('#cam-equation').click();
  const modal = page.locator('#reader-eq-modal');
  await expect(modal).toBeVisible();
  await modal.locator('#eq-latex').fill('E = mc^2');
  await expect(modal.locator('#eq-preview .katex')).toBeVisible({ timeout: 8000 });
  await page.evaluate(() => {
    (window as unknown as { __clips: unknown[] }).__clips = [];
    window.addEventListener('folio:clip', (e) => (window as unknown as { __clips: unknown[] }).__clips.push((e as CustomEvent).detail));
  });
  await modal.locator('#eq-stack').click();
  const clip = await page.evaluate(() => (window as unknown as { __clips: { contentType: string; latex: string }[] }).__clips[0]);
  expect(clip).toMatchObject({ contentType: 'equation', latex: 'E = mc^2' });
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  expect(pageErrors).toEqual([]);
});

test('auto margin crop, book spread and synced split scroll keep the reader usable', async ({ page, pageErrors }) => {
  await openFirstPaper(page);
  await zoomMenu(page, /^Auto Margin Crop \(/);
  await expect(page.locator('#pr-stage .pdf-page-sheet.margin-cropped').first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator('[data-pdf-text-layer="1"] span').first()).toBeVisible({ timeout: 10000 });
  // The calibrated text layer still lines up with the canvas: a span sits inside the visible sheet.
  const sheetBox = (await page.locator('#pr-stage [data-page-sheet="1"]').boundingBox())!;
  const spanBox = (await page.locator('[data-pdf-text-layer="1"] span').nth(2).boundingBox())!;
  expect(spanBox.x).toBeGreaterThanOrEqual(sheetBox.x - 1);
  expect(spanBox.x + spanBox.width).toBeLessThanOrEqual(sheetBox.x + sheetBox.width + 1);
  await zoomMenu(page, /^Auto Margin Crop \(/);
  await expect(page.locator('#pr-stage .pdf-page-sheet.margin-cropped')).toHaveCount(0);

  await zoomMenu(page, /^Book Spread/);
  await expect(page.locator('#pr-pages-host.layout-2up .pdf-spread-spacer')).toHaveCount(1);
  await clickToolbarButton(page, '#pr-layout-1up');
  await expect(page.locator('#pr-pages-host.layout-1up')).toBeVisible();

  await clickToolbarButton(page, '#pr-btn-split');
  await page.getByText('Split Same PDF: Left | Right (Read + References)').click();
  await expect(page.locator('#pr-stage-secondary [data-page-sheet="1"]')).toBeVisible();
  await page.locator('#pr-stage-secondary').evaluate((el) => el.scrollTo({ top: 0 }));
  await page.locator('#pr-sec-sync').click();
  await expect(page.locator('#pr-sec-sync')).toHaveAttribute('aria-pressed', 'true');
  const before = await page.locator('#pr-stage-secondary').evaluate((el) => el.scrollTop);
  await page.locator('#pr-stage').evaluate((el) => el.scrollBy(0, 500));
  await expect.poll(() => page.locator('#pr-stage-secondary').evaluate((el) => el.scrollTop)).not.toBe(before);
  expect(pageErrors).toEqual([]);
});

test('read aloud shows follow-along controls and copy carries provenance', async ({ page, pageErrors }) => {
  await openFirstPaper(page);
  await page.evaluate(() => {
    (window as unknown as { __clips: unknown[] }).__clips = [];
    window.addEventListener('folio:clip', (e) => (window as unknown as { __clips: unknown[] }).__clips.push((e as CustomEvent).detail));
  });
  await expect(page.locator('#pr-root-focus')).toHaveAttribute('data-clip-doc', /.+/);
  const span = page.locator('[data-pdf-text-layer="1"] span').nth(3);
  await span.selectText();
  await page.keyboard.press('Control+Shift+C');
  const clip = await page.evaluate(() => (window as unknown as { __clips: { contentType: string; page: number; sourceDocId: string; provenanceUrl: string; origin: string }[] }).__clips[0]);
  expect(clip).toMatchObject({ contentType: 'quote', page: 1, origin: 'Reader' });
  expect(clip.provenanceUrl).toMatch(/^folio:\/\/doc\/.+\?page=1$/);

  await clickToolbarButton(page, '#pr-btn-misc');
  await page.getByText(/Read Aloud from Page 1/).click();
  const bar = page.locator('#pr-tts-bar');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText(/Page\s*1\s*\/\s*\d+/);
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await bar.locator('#pr-tts-stop').click();
  await expect(bar).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('Split Studio saves, loads and deletes named layouts', async ({ page, pageErrors }) => {
  await boot(page);
  await runPaletteAction(page, 'Open Split Studio');
  await expect(page.locator('.split-studio-shell')).toBeVisible();
  await page.locator('[data-preset="quarters"]').click();
  await page.locator('#split-layout-name').fill('Lit review 2x2');
  await page.locator('#btn-split-layout-save').click();
  await expect(page.locator('#split-layout-sel option', { hasText: 'Lit review 2x2' })).toHaveCount(1);
  await page.locator('[data-preset="single"]').click();
  await expect(page.locator('.split-slot')).toHaveCount(1);
  await page.locator('#split-layout-sel').selectOption('Lit review 2x2');
  await page.locator('#btn-split-layout-load').click();
  await expect(page.locator('.split-slot')).toHaveCount(4);
  await page.locator('#btn-split-link-pages').click();
  await expect(page.locator('#btn-split-link-pages')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#split-layout-sel').selectOption('Lit review 2x2');
  await page.locator('#btn-split-layout-del').click();
  await expect(page.locator('#split-layout-sel option', { hasText: 'Lit review 2x2' })).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
