import type { Locator, Page } from '@playwright/test';
import { boot, clickToolbarButton, expect, runPaletteAction, test } from './fixtures';

// v2.0 Reader parity (Domain 3): hover reference portals + smart jump, text markup styles,
// callouts, equation crop, auto margin crop, book spread, synced split scroll, follow-along
// Read Aloud, copy with provenance and Split Studio named layouts.

/** Saves a proof screenshot when READER_PROOF_DIR is set (used for the parity ledger). */
async function proof(page: Page, name: string) {
  const dir = process.env.READER_PROOF_DIR;
  if (!dir) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir.replace(/\/$/, '')}/${name}.png` });
}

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
  await proof(page, '01-hover-citation-portal');
  await page.keyboard.press('Escape');
  await page.mouse.move(5, 5);

  const figSpan = page.locator('[data-pdf-text-layer="2"] span', { hasText: 'Figure 1' }).first();
  await hoverText(page, figSpan, 'Figure 1');
  await expect(pop).toBeVisible({ timeout: 8000 });
  await expect(pop).toContainText('Figure 1');
  await expect(pop.locator('canvas')).toBeVisible({ timeout: 8000 });
  await proof(page, '02-hover-figure-portal');
  await page.mouse.move(5, 5);
  await expect(pop).toBeHidden({ timeout: 4000 });

  // Keyboard: select the reference text, Alt+Enter opens the preview and focuses it; Escape closes.
  await figSpan.evaluate((el) => {
    const text = el.firstChild!;
    const i = (text.textContent ?? '').indexOf('Figure 1');
    const r = document.createRange();
    r.setStart(text, i);
    r.setEnd(text, i + 'Figure 1'.length);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(r);
  });
  await page.locator('#pr-root-focus').focus();
  await page.keyboard.press('Alt+Enter');
  await expect(pop).toBeVisible({ timeout: 8000 });
  await expect(pop.locator('button:focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  await page.evaluate(() => window.getSelection()?.removeAllRanges());

  // Click on [1] jumps to the reference list; Backspace returns.
  await hoverText(page, citeSpan, '[1]');
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator('#pr-page-input')).toHaveValue(String(total), { timeout: 6000 });
  await expect(page.locator(`#pr-stage [data-page-sheet="${total}"] .reader-jump-flash`)).toHaveCount(1);
  await expect(page.locator(`[data-pdf-text-layer="${total}"] span`).first()).toBeVisible({ timeout: 8000 });
  await proof(page, '03-smart-jump-to-reference');
  await page.locator('#pr-stage').focus();
  await page.keyboard.press('Backspace');
  await expect(citeSpan).toBeInViewport({ timeout: 6000 });
  expect(pageErrors).toEqual([]);
});

test('underline, strikethrough and callout annotations persist on the page', async ({ page, pageErrors }) => {
  await openFirstPaper(page);
  await page.evaluate(() => {
    (window as unknown as { __clips: unknown[] }).__clips = [];
    window.addEventListener('folio:clip', (e) => (window as unknown as { __clips: unknown[] }).__clips.push((e as CustomEvent).detail));
  });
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
  // Each new highlight also reaches the Clipboard Manager as a quote clip with its colour.
  const hlClip = await page.evaluate(() => (window as unknown as { __clips: { contentType: string; highlightColor?: string; origin: string }[] }).__clips.at(-1));
  expect(hlClip).toMatchObject({ contentType: 'quote', origin: 'Reader' });
  expect(hlClip?.highlightColor).toMatch(/^#/);

  // Restyle it to strikethrough from the inspector.
  await page.locator('[data-pdf-hl-layer="1"] .pdf-mark-underline').first().click({ force: true });
  await page.locator('#qiqqa-hl-popover [data-hlp-style="strike"]').click();
  await expect(page.locator('[data-pdf-hl-layer="1"] .pdf-mark-strike').first()).toBeVisible();
  await proof(page, '04-underline-restyled-to-strikethrough');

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
  const dot = page.locator('[data-pdf-box-layer="1"] .pdf-callout-dot');
  const before = await dot.getAttribute('aria-valuetext');
  await dot.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(dot).not.toHaveAttribute('aria-valuetext', before ?? '');
  await proof(page, '05-callout-with-leader-line');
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
  await proof(page, '06-equation-crop-to-latex');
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
  await proof(page, '07-auto-margin-crop');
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
  await proof(page, '08-book-spread-cover-alone');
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
  await proof(page, '09-synced-split-scroll');
  expect(pageErrors).toEqual([]);
});

/** Ink under a text-layer span versus the span box, in CSS px (h = span height). */
async function glyphOffset(page: Page, pageNum: number, spanIndex: number) {
  return page.evaluate(([pn, si]) => {
    const span = document.querySelectorAll<HTMLElement>(`[data-pdf-text-layer="${pn}"] span`)[si];
    const cv = document.querySelector<HTMLCanvasElement>(`[data-pdf-page-canvas="${pn}"]`);
    if (!span || !cv) return null;
    const s = span.getBoundingClientRect();
    const c = cv.getBoundingClientRect();
    const kx = cv.width / c.width;
    const ky = cv.height / c.height;
    // Band one line-height above and below the span, a little wider than it.
    const x0 = Math.max(0, Math.floor((s.left - s.height - c.left) * kx));
    const x1 = Math.min(cv.width, Math.ceil((s.right + s.height - c.left) * kx));
    const y0 = Math.max(0, Math.floor((s.top - s.height - c.top) * ky));
    const y1 = Math.min(cv.height, Math.ceil((s.bottom + s.height - c.top) * ky));
    const data = cv.getContext('2d')!.getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
    const w = data.width;
    const dark = (x: number, y: number) => {
      const i = (y * w + x) * 4;
      return data.data[i + 3] > 0 && data.data[i] + data.data[i + 1] + data.data[i + 2] < 384;
    };
    const rowHasInk = (y: number) => {
      for (let x = 0; x < w; x++) if (dark(x, y)) return true;
      return false;
    };
    // The ink line containing the span's vertical centre (rows a..b), so neighbouring lines don't count.
    const mid = Math.min(data.height - 1, Math.max(0, Math.round((s.top + s.height / 2 - c.top) * ky - y0)));
    if (!rowHasInk(mid)) return { found: false, dx: 0, dy: 0, h: s.height };
    let a = mid;
    while (a > 0 && rowHasInk(a - 1)) a--;
    let b = mid;
    while (b < data.height - 1 && rowHasInk(b + 1)) b++;
    let left = Infinity;
    for (let y = a; y <= b; y++)
      for (let x = 0; x < w; x++)
        if (dark(x, y)) {
          if (x < left) left = x;
          break;
        }
    const inkMid = c.top + (y0 + (a + b) / 2) / ky;
    const inkLeft = c.left + (x0 + left) / kx;
    return { found: true, dy: inkMid - (s.top + s.height / 2), dx: inkLeft - s.left, h: s.height };
  }, [pageNum, spanIndex] as const);
}

/** Widest visible row of (cropped) sheets, and whether every visible sheet lies inside the stage. */
async function rowFit(page: Page, stageSel = '#pr-stage') {
  return page.evaluate((sel) => {
    const stage = document.querySelector<HTMLElement>(sel)!;
    const st = stage.getBoundingClientRect();
    const cs = getComputedStyle(stage);
    const contentW = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const rows = new Map<number, { l: number; r: number }>();
    let outside = 0;
    for (const sheet of stage.querySelectorAll<HTMLElement>('.pdf-page-sheet')) {
      const r = sheet.getBoundingClientRect();
      const m = /inset\(([\d.]+)px ([\d.]+)px ([\d.]+)px ([\d.]+)px\)/.exec(sheet.style.clipPath || '');
      const L = m ? Number(m[4]) : 0;
      const R = m ? Number(m[2]) : 0;
      const visL = r.left + L;
      const visR = r.right - R;
      if (visL < st.left - 1 || visR > st.left + stage.clientWidth + 1) outside++;
      const key = Math.round(r.top / 4);
      const row = rows.get(key) ?? { l: Infinity, r: -Infinity };
      row.l = Math.min(row.l, visL);
      row.r = Math.max(row.r, visR);
      rows.set(key, row);
    }
    const spacer = stage.querySelector<HTMLElement>('.pdf-spread-spacer');
    if (spacer && spacer.offsetWidth > 0) {
      const r = spacer.getBoundingClientRect();
      const row = rows.get(Math.round(r.top / 4));
      if (row) row.l = Math.min(row.l, r.left);
    }
    const widest = Math.max(...[...rows.values()].map((x) => x.r - x.l));
    const grid = stage.querySelector<HTMLElement>('.pdf-pages-grid');
    return {
      widest,
      contentW,
      outside,
      cropFit: !!grid?.classList.contains('crop-fit'),
      scrollable: stage.scrollWidth - stage.clientWidth,
    };
  }, stageSel);
}

/** Every text span on the page lies inside the sheet's visible (clipped) box. */
async function spansOutsideVisibleBox(page: Page, pageNum: number) {
  return page.evaluate((pn) => {
    const sheet = document.querySelector<HTMLElement>(`#pr-stage [data-page-sheet="${pn}"]`)!;
    const r = sheet.getBoundingClientRect();
    const m = /inset\(([\d.]+)px ([\d.]+)px ([\d.]+)px ([\d.]+)px\)/.exec(sheet.style.clipPath || '');
    const [T, R, B, L] = m ? [1, 2, 3, 4].map((i) => Number(m[i])) : [0, 0, 0, 0];
    const out: string[] = [];
    for (const sp of sheet.querySelectorAll<HTMLElement>('[data-pdf-text-layer] span')) {
      const b = sp.getBoundingClientRect();
      if (!(sp.textContent ?? '').trim() || b.width === 0) continue;
      if (b.left < r.left + L - 1 || b.right > r.right - R + 1 || b.top < r.top + T - 1 || b.bottom > r.bottom - B + 1)
        out.push((sp.textContent ?? '').slice(0, 40));
    }
    return out;
  }, pageNum);
}

test('auto margin crop keeps the text layer on the glyphs, hides no text and Fit Width fills the stage in 1/2/4-Up', async ({ page, pageErrors }) => {
  await openFirstPaper(page);
  const spanIdx = 2;
  await expect.poll(async () => (await glyphOffset(page, 1, spanIdx))?.found, { timeout: 8000 }).toBe(true);
  const plain = (await glyphOffset(page, 1, spanIdx))!;
  await zoomMenu(page, /^Auto Margin Crop \(/);
  await expect(page.locator('#pr-stage .pdf-page-sheet.margin-cropped').first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator('[data-pdf-text-layer="1"] span').nth(spanIdx)).toBeVisible({ timeout: 10000 });
  // Same misfit (if any) as without crop, scaled to the new zoom: within 2 px.
  await expect
    .poll(async () => {
      const g = await glyphOffset(page, 1, spanIdx);
      if (!g || !g.found) return false;
      const k = g.h / Math.max(1, plain.h);
      return Math.abs(g.dx - plain.dx * k) <= 2 && Math.abs(g.dy - plain.dy * k) <= 2;
    }, { timeout: 8000, message: 'text layer still sits on the glyphs with crop on' })
    .toBe(true);
  // Title page included: nothing on page 1 (e.g. the keyword line) is clipped away.
  await expect.poll(() => spansOutsideVisibleBox(page, 1), { timeout: 8000 }).toEqual([]);
  // A page the sampler may skip: rendered pages narrow the crop if they need to.
  await page.locator('#pr-stage [data-page-sheet="2"]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-pdf-text-layer="2"] span').first()).toBeVisible({ timeout: 10000 });
  await expect.poll(() => spansOutsideVisibleBox(page, 2), { timeout: 8000 }).toEqual([]);

  await zoomMenu(page, /^Book Spread/);
  for (const layout of ['1up', '2up', '4up']) {
    // The 1/2/4-Up buttons switch to that layout in Fit Width mode.
    await page.keyboard.press('Escape');
    await clickToolbarButton(page, `#pr-layout-${layout}`);
    await expect(page.locator(`#pr-pages-host.layout-${layout}`)).toBeVisible();
    // Only the layout button shows as active (Fit Width lights up in 1-Up alone); the fit itself is checked below.
    await expect(page.locator(`#pr-layout-${layout}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#pr-btn-fit-width')).toHaveAttribute('aria-pressed', String(layout === '1up'));
    if (layout === '2up') await expect(page.locator('#pr-pages-host .pdf-spread-spacer')).toHaveCount(1);
    await expect
      .poll(async () => {
        const f = await rowFit(page);
        // Visible pages stay inside the stage and fill its content width (within 40 px of chrome).
        return f.outside === 0 && f.widest >= f.contentW - 40 && f.widest <= f.contentW + 1;
      }, { timeout: 8000, message: `Fit Width in ${layout}` })
      .toBe(true);
  }
  expect(pageErrors).toEqual([]);
});

test('auto margin crop keeps panning in manual zoom and a zoomed split pane, and follows page rotation', async ({ page, pageErrors }) => {
  await openFirstPaper(page);
  await zoomMenu(page, /^Auto Margin Crop \(/);
  await expect(page.locator('#pr-stage .pdf-page-sheet.margin-cropped').first()).toBeVisible({ timeout: 10000 });
  await expect.poll(async () => (await rowFit(page)).cropFit).toBe(true);
  for (let i = 0; i < 4; i++) await clickToolbarButton(page, '#pr-btn-zin');
  await expect
    .poll(async () => {
      const f = await rowFit(page);
      return !f.cropFit && f.scrollable > 0;
    }, { timeout: 8000, message: 'manual zoom wider than the stage scrolls sideways' })
    .toBe(true);

  await clickToolbarButton(page, '#pr-btn-fit-width');
  await clickToolbarButton(page, '#pr-btn-split');
  await page.getByText('Split Same PDF: Left | Right (Read + References)').click();
  await expect(page.locator('#pr-stage-secondary [data-page-sheet="1"]')).toBeVisible();
  for (let i = 0; i < 6; i++) await page.locator('#pr-sec-zin').click();
  await expect
    .poll(async () => {
      const f = await rowFit(page, '#pr-stage-secondary');
      return !f.cropFit && f.scrollable > 0;
    }, { timeout: 8000, message: 'zoomed secondary pane scrolls sideways' })
    .toBe(true);
  // The primary pane never hides page content without a way to scroll to it (at the minimum
  // legible scale a narrow pane keeps its horizontal scrollbar instead of clipping).
  const primary = await rowFit(page);
  expect(primary.outside === 0 || (!primary.cropFit && primary.scrollable > 0)).toBe(true);

  // Rotated view: the crop turns with the page, so no text is clipped at 90°.
  await clickToolbarButton(page, '#pr-sec-close').catch(() => undefined);
  await zoomMenu(page, /^Rotate Page Clockwise/);
  await expect(page.locator('[data-pdf-text-layer="1"] span').first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#pr-stage .pdf-page-sheet.margin-cropped').first()).toBeVisible({ timeout: 10000 });
  await expect.poll(() => spansOutsideVisibleBox(page, 1), { timeout: 10000, message: 'no text clipped on a rotated page' }).toEqual([]);
  // The selectable text turns with the page: the turned layer covers the canvas exactly and its
  // spans sit on drawn ink, also after zooming (which resizes layers in place, without re-render).
  const rotatedLayerOnInk = () =>
    page.evaluate(() => {
      const cv = document.querySelector<HTMLCanvasElement>('[data-pdf-page-canvas="1"]')!;
      const tl = document.querySelector<HTMLElement>('[data-pdf-text-layer="1"]')!;
      const c = cv.getBoundingClientRect();
      const t = tl.getBoundingClientRect();
      const boxOk = [c.left - t.left, c.top - t.top, c.right - t.right, c.bottom - t.bottom].every((d) => Math.abs(d) <= 2);
      const kx = cv.width / c.width;
      const ky = cv.height / c.height;
      const g = cv.getContext('2d')!;
      const spans = [...tl.querySelectorAll<HTMLElement>('span')].filter((sp) => (sp.textContent ?? '').trim().length > 3);
      let onInk = 0;
      for (const sp of spans) {
        const b = sp.getBoundingClientRect();
        const x = Math.max(0, Math.floor((b.left - c.left) * kx));
        const y = Math.max(0, Math.floor((b.top - c.top) * ky));
        const w = Math.max(1, Math.min(cv.width - x, Math.floor(b.width * kx)));
        const h = Math.max(1, Math.min(cv.height - y, Math.floor(b.height * ky)));
        if (x >= cv.width || y >= cv.height) continue;
        const d = g.getImageData(x, y, w, h).data;
        let ink = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] + d[i + 1] + d[i + 2] < 660) ink++;
        if (ink / (w * h) > 0.05) onInk++;
      }
      return { boxOk, spans: spans.length, share: spans.length ? onInk / spans.length : 0 };
    });
  const layerFits = async () => {
    const r = await rotatedLayerOnInk();
    return r.boxOk && r.spans >= 10 && r.share >= 0.85;
  };
  await expect.poll(layerFits, { timeout: 10000, message: 'rotated text layer covers the canvas and lies on the glyphs' }).toBe(true);
  // Zoom in place (no re-render yet) and check again straight away, then after hydration.
  await clickToolbarButton(page, '#pr-btn-zout');
  expect((await rotatedLayerOnInk()).boxOk).toBe(true);
  await expect.poll(layerFits, { timeout: 10000, message: 'rotated text layer still fits after zoom' }).toBe(true);
  await clickToolbarButton(page, '#pr-btn-fit-width');
  expect((await rotatedLayerOnInk()).boxOk).toBe(true);
  await expect.poll(layerFits, { timeout: 10000, message: 'rotated text layer still fits after Fit Width' }).toBe(true);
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
  await proof(page, '13-copy-with-provenance');

  await clickToolbarButton(page, '#pr-btn-misc');
  await page.getByText(/Read Aloud from Page 1/).click();
  const bar = page.locator('#pr-tts-bar');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText(/Page\s*1\s*\/\s*\d+/);
  await proof(page, '12-read-aloud-follow-along');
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
  await proof(page, '10-split-studio-named-layouts');
  await page.locator('#split-layout-sel').selectOption('Lit review 2x2');
  await page.locator('#btn-split-layout-del').click();
  await expect(page.locator('#split-layout-sel option', { hasText: 'Lit review 2x2' })).toHaveCount(0);
  await page.locator('#btn-split-layout-undo').click();
  await expect(page.locator('#split-layout-sel option', { hasText: 'Lit review 2x2' })).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('ink lasso selects strokes and copies them as SVG', async ({ page, context, pageErrors }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
  await boot(page);
  await runPaletteAction(page, 'Open Stylus Vector Ink');
  const canvas = page.locator('#ink-canvas');
  await expect(canvas).toBeVisible({ timeout: 10000 });
  await page.locator('[data-ink-tool="pen"]').click();
  const box = (await canvas.boundingBox())!;
  const cx = box.x + box.width / 2;
  // Lower part of the page: sample notebooks may already have strokes near the top.
  const cy = box.y + box.height * 0.78;
  await page.mouse.move(cx - 60, cy);
  await page.mouse.down();
  for (let i = 0; i <= 12; i++) await page.mouse.move(cx - 60 + i * 10, cy + Math.sin(i / 2) * 18);
  await page.mouse.up();

  await page.locator('[data-ink-tool="lasso"]').click();
  const ring = [
    [cx - 80, cy - 30],
    [cx + 80, cy - 30],
    [cx + 80, cy + 30],
    [cx - 80, cy + 30],
    [cx - 80, cy - 28],
  ];
  await page.mouse.move(ring[0][0], ring[0][1]);
  await page.mouse.down();
  for (const [x, y] of ring.slice(1)) await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByText(/Selected strokes:\s*[1-9]/)).toBeVisible({ timeout: 6000 });
  await page.locator('#btn-lasso-copy').click();
  await expect(page.getByText(/Copied \d+ stroke\(s\) as SVG/).first()).toBeVisible({ timeout: 6000 });
  await proof(page, '11-ink-lasso-actions-and-all-library-search');
  await expect(page.locator('#btn-lasso-ocr')).toHaveText('Text OCR');
  expect(pageErrors).toEqual([]);
});
