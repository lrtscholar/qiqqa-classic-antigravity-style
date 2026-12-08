// Reader stage: floating sub-toolbar, page placeholders and the lazy PDF.js viewport.
import { MIN_MULTI_COLUMN_SCALE, computeTargetScaleForStage, effectiveColumnsForStage, getActiveHighlightColor } from './qiqqa_reader_scale';
import type * as pdfjsLib from 'pdfjs-dist';
import type { DocRecord } from './bridge';
import type { EpubChapterPayload } from './epub_reader';
import { icon } from './icons';
import { injectOcrWordsIntoTextLayer, renderPdfPageToCanvas } from './pdf_reader';
import type { PdfReaderTabState, QiqqaReaderCtx, StageCleanupGroup } from './qiqqa_reader_types';
import {
  drawPageInkOverlayInSheet,
  paintPageBoxesInPlace,
  wireSingleSheetOverlayEvents,
} from './qiqqa_reader_boxes';
import { paintPageHighlightsInPlace } from './qiqqa_reader_highlights';
import { applySheetCrop, pageInkMarginsFromCanvas, rememberDocCrop } from './reader_crop';
import { rotateCrop, viewCrop, widenCropToFit } from './reader_view_core';
import { QIQQA_HIGHLIGHT_COLOURS, escapeHtml, hexToRgba } from './qiqqa_widgets';
import type { DocExtraUserMeta } from './qiqqa_widgets';

export function renderFloatingSubToolbarHtml(
  rs: PdfReaderTabState,
  isEpub: boolean,
  epubChapters: EpubChapterPayload[]
): string {
  if (isEpub) {
    return `
      <div class="pdf-subtoolbar-strip">
        <span style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">EPUB Typography:</span>
        <select id="pr-epub-font" style="padding:2px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
          <option value="serif" ${rs.epubTypo.fontFamily === 'serif' ? 'selected' : ''}>Book Serif</option>
          <option value="sans" ${rs.epubTypo.fontFamily === 'sans' ? 'selected' : ''}>Clean Sans</option>
          <option value="mono" ${rs.epubTypo.fontFamily === 'mono' ? 'selected' : ''}>Monospace</option>
        </select>
        <button class="aug-small-btn" id="pr-epub-fdec">A−</button>
        <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-variant-numeric:tabular-nums;">${rs.epubTypo.fontSizePx}px</span>
        <button class="aug-small-btn" id="pr-epub-finc">A+</button>
        <select id="pr-epub-ch-sel" style="padding:2px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;font-size:max(11px, calc(11px * var(--q-fs, 1)));max-width:240px;">
          ${epubChapters
            .map(
              (ch, i) =>
                `<option value="${i}" ${i === rs.epubChapterIdx ? 'selected' : ''}>${i + 1}. ${escapeHtml(ch.title)}</option>`
            )
            .join('')}
        </select>
      </div>`;
  }
  if (rs.toolMode === 'highlight') {
    const activeCol = getActiveHighlightColor(rs);
    return `
      <div class="pdf-subtoolbar-strip">
        <span style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">Highlighter (12 Semantic Colours):</span>
        <div style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap;">
          ${QIQQA_HIGHLIGHT_COLOURS.map(
            (c) =>
              `<button
                class="q-hl-swatch ${!rs.highlightEraseMode && !rs.useCustomHighlightHex && rs.highlightColorIdx === c.idx ? 'active' : ''}"
                data-hl-idx="${c.idx}"
                style="background:${c.hex};border-color:${c.borderHex};"
                title="${escapeHtml(c.name)} — ${escapeHtml(c.semanticLabel)}"
              ></button>`
          ).join('')}
          <input
            type="color"
            id="pr-hl-custom-col"
            value="${escapeHtml(rs.customHighlightHex)}"
            title="Pick Custom Highlight Colour"
            style="width:24px;height:22px;padding:0;border:1px solid var(--q-veryverydark);cursor:pointer;border-radius:3px;"
          />
          <button
            class="aug-small-btn ${rs.highlightEraseMode ? 'primary' : ''}"
            id="pr-hl-eraser"
            title="Toggle Highlighter Eraser — click any highlight on a page to erase it"
          >${icon('eraser', 13)} Eraser</button>
        </div>
        <div class="pr-seg-group" role="group" aria-label="Markup style">
          <button class="aug-small-btn" data-markup-style="highlight" title="Highlight selected text">Highlight</button>
          <button class="aug-small-btn" data-markup-style="underline" title="Underline selected text">Underline</button>
          <button class="aug-small-btn" data-markup-style="strike" title="Strike through selected text">Strike</button>
          <button class="aug-small-btn" data-markup-style="squiggly" title="Squiggly underline (Acrobat-style) for selected text">Squiggly</button>
        </div>
        <span class="q-semantic-pill ${rs.highlightEraseMode ? 'erase-active' : ''}" style="background:${rs.highlightEraseMode ? '' : hexToRgba(activeCol.hex, 0.35)};">
          ${rs.highlightEraseMode ? '🧹 Click any highlight to erase' : `Active: ${escapeHtml(activeCol.label)} — Select text on any page`}
        </span>
      </div>`;
  }
  if (rs.toolMode === 'annotation') {
    const curBoxCol = QIQQA_HIGHLIGHT_COLOURS[rs.boxColorIdx] ?? QIQQA_HIGHLIGHT_COLOURS[4];
    return `
      <div class="pdf-subtoolbar-strip">
        <span style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">Box Annotation (12 Colours):</span>
        <div style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap;">
          ${QIQQA_HIGHLIGHT_COLOURS.map(
            (c) =>
              `<button
                class="q-hl-swatch ${rs.boxColorIdx === c.idx ? 'active' : ''}"
                data-box-col-idx="${c.idx}"
                style="background:${c.hex};border-color:${c.borderHex};"
                title="${escapeHtml(c.name)} Box"
              ></button>`
          ).join('')}
        </div>
        <div class="pr-seg-group" role="group" aria-label="Box style">
          <button class="aug-small-btn" data-box-style="box" title="Plain box note">Box</button>
          <button class="aug-small-btn" data-box-style="callout" title="Callout: press on the spot to point at, drag to where the note goes">Callout</button>
        </div>
        <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">
          Drag anywhere on a PDF page to draw a semi-transparent <strong>${escapeHtml(curBoxCol.name)}</strong> box, type notes inside, or click <strong>Info</strong> for Tags/Rating!
        </span>
      </div>`;
  }
  if (rs.toolMode === 'select') {
    return `
      <div class="pdf-subtoolbar-strip">
        <button class="aug-small-btn ${!rs.selectBlockMode ? 'primary' : ''}" id="pr-sub-sel-sent">Sentence Select</button>
        <button class="aug-small-btn ${rs.selectBlockMode ? 'primary' : ''}" id="pr-sub-sel-blk">Block / Table Select</button>
        <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">Select text on any page for 12-Colour Quick Highlight &amp; Citation Actions · Press <strong>W</strong> for Fit Width</span>
      </div>`;
  }
  if (rs.toolMode === 'ink') {
    const inkPalette = ['#dc2626', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#0f172a'];
    return `
      <div class="pdf-subtoolbar-strip">
        <button class="aug-small-btn ${!rs.inkEraseMode ? 'primary' : ''}" id="pr-ink-draw">${icon('ink', 13)} Pen</button>
        ${inkPalette
          .map(
            (hex) =>
              `<button class="q-hl-swatch ${!rs.inkEraseMode && rs.inkColor.toLowerCase() === hex ? 'active' : ''}" data-ink-swatch="${hex}" style="background:${hex};border-color:#94a3b8;width:18px;height:18px;"></button>`
          )
          .join('')}
        <input type="color" id="pr-ink-col" value="${escapeHtml(rs.inkColor)}" style="width:24px;height:22px;padding:0;border:1px solid var(--q-veryverydark);" title="Custom Ink Colour" />
        <button class="aug-small-btn ${rs.inkEraseMode ? 'primary' : ''}" id="pr-ink-erase">${icon('eraser', 13)} Erase</button>
        <button class="aug-small-btn" id="pr-ink-undo" title="Undo Last Ink Stroke (Ctrl+Z)">↶ Undo</button>
        <button class="aug-small-btn" id="pr-ink-clear">Clear Page</button>
      </div>`;
  }
  if (rs.toolMode === 'camera') {
    return `
      <div class="pdf-subtoolbar-strip">
        <span style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">Snapshot Camera (Ctrl+R):</span>
        <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">Drag a rectangle over any diagram, equation, or table to capture PNG, send real table cells to Excel, or create an FSRS card.</span>
      </div>`;
  }
  return '';
}

export function renderVanillaReferenceStageHtml(doc: DocRecord, extra: DocExtraUserMeta): string {
  return `
    <div style="max-width:760px;width:94%;margin:24px auto;padding:26px 30px;background:var(--q-surface);color:var(--q-text);border:1px solid var(--q-veryverydark);border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,0.12);" class="qiqqa-selectable">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
        <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;padding:2px 8px;border-radius:999px;background:var(--q-bibtex-missing);border:1px solid var(--q-verydark);">
          Bibliographic Reference Record (No Local PDF Attached Yet)
        </span>
        <span style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);font-family:Consolas,monospace;">@${escapeHtml(doc.citekey)}</span>
      </div>
      <h2 style="margin:0 0 8px 0;font-size:19px;line-height:1.35;">${escapeHtml(doc.title)}</h2>
      <div style="font-size:13px;font-weight:600;color:var(--q-link);margin-bottom:4px;">${escapeHtml(doc.authors_display)}</div>
      <div style="font-size:12px;color:var(--q-muted);margin-bottom:16px;">
        ${escapeHtml(doc.venue || 'Journal / Venue')} (${doc.year ?? 'n.d.'})${doc.doi ? ` · DOI: <code>${escapeHtml(doc.doi)}</code>` : ''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:18px;">
        <button class="aug-small-btn primary" id="pr-vanilla-attach" style="padding:5px 12px;">${icon('import', 13)} Attach Local PDF / EPUB…</button>
        <button class="aug-small-btn" id="pr-vanilla-doi" style="padding:5px 12px;">${icon('globe', 13)} ${doc.doi ? 'Open Publisher DOI Page ↗' : 'Find Full-Text Online ↗'}</button>
        <button class="aug-small-btn" id="pr-vanilla-sniffer" style="padding:5px 12px;">Verify in BibTeX Sniffer</button>
      </div>
      <div style="padding:14px 16px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:6px;line-height:1.6;font-size:12.5px;">
        <strong style="display:block;margin-bottom:6px;">Abstract &amp; Notes</strong>
        <div>${escapeHtml(doc.abstract_text || 'No abstract stored yet. Attach a PDF or run BibTeX Sniffer to enrich.')}</div>
        ${extra.comments ? `<div style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--q-verydark);"><strong>Researcher Notes:</strong> ${escapeHtml(extra.comments)}</div>` : ''}
      </div>
    </div>
  `;
}

export function renderContinuousPdfPlaceholdersHtml(
  rs: PdfReaderTabState,
  totalPages: number,
  pane: 'primary' | 'secondary'
): string {
  const initScale = pane === 'secondary' ? rs.secondaryScale : rs.zoomLayout === 'nup' ? 0.44 : rs.scale;
  const isLandscapeRot = rs.rotationDeg === 90 || rs.rotationDeg === 270;
  const estWidth = Math.round((isLandscapeRot ? 792 : 612) * initScale);
  const estHeight = Math.round((isLandscapeRot ? 612 : 792) * initScale);

  const pageNumbers: number[] = [];
  if (pane === 'primary' && !rs.continuousScroll && rs.zoomLayout === 'whole') {
    pageNumbers.push(rs.page);
  } else {
    for (let p = 1; p <= totalPages; p++) pageNumbers.push(p);
  }

  const spreadSpacer =
    pane === 'primary' && rs.zoomLayout === '2up' && rs.spreadCoverAlone
      ? '<div class="pdf-spread-spacer" aria-hidden="true"></div>'
      : '';
  return spreadSpacer + pageNumbers
    .map(
      (pNum) => `
      <div
        class="pdf-page-sheet ${rs.negativeMode ? 'negative' : ''}"
        data-page-sheet="${pNum}"
        data-pane="${pane}"
        style="width:${estWidth}px;min-height:${estHeight}px;"
      >
        <canvas data-pdf-page-canvas="${pNum}" class="pdf-canvas-el" style="width:${estWidth}px;height:${estHeight}px;"></canvas>
        <div class="pdf-paper-tint-layer"></div>
        <div data-pdf-search-layer="${pNum}" class="pdf-search-hit-layer"></div>
        <div data-pdf-hl-layer="${pNum}" class="pdf-hl-layer"></div>
        <div
          data-pdf-text-layer="${pNum}"
          class="pdf-text-layer qiqqa-selectable"
          style="pointer-events:${(rs.toolMode === 'select' || rs.toolMode === 'highlight') && !rs.highlightEraseMode ? 'auto' : 'none'};"
        ></div>
        <canvas
          data-pdf-ink-overlay="${pNum}"
          class="pdf-ink-overlay"
          width="${estWidth}"
          height="${estHeight}"
          style="width:${estWidth}px;height:${estHeight}px;pointer-events:${rs.toolMode === 'ink' || rs.toolMode === 'annotation' || rs.toolMode === 'camera' ? 'auto' : 'none'};"
        ></canvas>
        <div data-pdf-box-layer="${pNum}" class="pdf-box-layer"></div>
        <div class="pdf-page-corner-badge">Page ${pNum} / ${totalPages}</div>
      </div>`
    )
    .join('');
}

export async function setupLazyPdfViewport(opts: {
  stageEl: HTMLElement;
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pane: 'primary' | 'secondary';
  ctx: QiqqaReaderCtx;
  extra: DocExtraUserMeta;
  cleanupGroup: StageCleanupGroup;
  refreshRightMetadataInPlace: () => void;
  paintSearchHighlightsOnSheet: (sheet: HTMLElement, pageNum: number) => void;
  onPageChanged?: (pageNum: number) => void;
  onPageHydratedInfo?: (pageNum: number, textItemCount: number) => void;
  onScaleUpdated?: (appliedScale: number) => void;
  initialPage: number;
}): Promise<{ rescaleInPlace: () => void; forceHydratePage: (p: number) => Promise<void> }> {
  const {
    stageEl,
    pdfDoc,
    pane,
    ctx,
    extra,
    cleanupGroup,
    refreshRightMetadataInPlace,
    paintSearchHighlightsOnSheet,
    onPageHydratedInfo,
    onScaleUpdated,
    initialPage,
  } = opts;
  const rs = ctx.rState;

  let basePageWidthPt = 612;
  let basePageHeightPt = 792;
  try {
    const firstPage = await pdfDoc.getPage(1);
    const vpUnit = firstPage.getViewport({
      scale: 1,
      rotation: ((firstPage.rotate || 0) + rs.rotationDeg) % 360,
    });
    basePageWidthPt = Math.max(72, vpUnit.width);
    basePageHeightPt = Math.max(72, vpUnit.height);
  } catch {
    // keep standard US Letter fallback
  }

  let effectiveScale = computeTargetScaleForStage(stageEl, rs, pane, basePageWidthPt, basePageHeightPt);
  // 2-Up / 4-Up drop to fewer columns when the pane is too narrow to show every page whole.
  const syncGridColumns = () => {
    if (pane !== 'primary') return;
    const grid = stageEl.querySelector<HTMLElement>('.pdf-pages-grid.layout-2up, .pdf-pages-grid.layout-4up');
    if (!grid) return;
    const cols = effectiveColumnsForStage(stageEl, rs, basePageWidthPt);
    const requested = rs.zoomLayout === '4up' ? 4 : 2;
    grid.style.gridTemplateColumns = cols === requested ? '' : `repeat(${cols}, auto)`;
    grid.dataset.cols = String(cols);
  };
  syncGridColumns();
  if (pane === 'primary') {
    rs.scale = effectiveScale;
    onScaleUpdated?.(effectiveScale);
  } else {
    rs.secondaryScale = effectiveScale;
  }

  // Crop in screen orientation (the detected crop rotated with the page view).
  const activeCrop = () => viewCrop(rs);
  // A cropped sheet keeps its full geometry (calibrated text layer) and hides the margins with
  // negative margins + clip-path. clip-path does not shrink scrollable overflow, so in fitted
  // modes the hidden right margin would add a horizontal scrollbar: clip it on the grid instead.
  // Manual zoom, and a fit clamped at the minimum legible scale, keep normal overflow so wide
  // pages can still be panned.
  const syncCropFit = () => {
    const grid = stageEl.querySelector<HTMLElement>('.pdf-pages-grid');
    if (!grid) return;
    const fitMode = pane === 'secondary' ? rs.secondaryFitMode : rs.fitMode;
    const cols = Number(grid.dataset.cols) || 1;
    const floor = cols > 1 ? MIN_MULTI_COLUMN_SCALE : 0.42;
    grid.classList.toggle('crop-fit', !!activeCrop() && fitMode !== 'manual' && effectiveScale > floor + 0.001);
  };
  // Safety net: when a rendered page has ink inside the document crop (a page the sample missed),
  // narrow the crop on those sides and re-lay out every pane, so Auto Margin Crop never hides
  // content. The canvas is in view orientation, so compare in view space and store un-rotated.
  const CROP_WIDENED_EVENT = 'folio:reader-crop-widened';
  let widenQueued = false;
  const relayoutForCrop = () => {
    if (widenQueued) return;
    widenQueued = true;
    window.requestAnimationFrame(() => {
      widenQueued = false;
      if (cleanupGroup.disposed || !stageEl.isConnected) return;
      // Keep the reader's place: remember the page and offset under the top edge.
      const anchorSheet = [...stageEl.querySelectorAll<HTMLElement>('[data-page-sheet]')].find(
        (sh) => sh.offsetTop + sh.offsetHeight > stageEl.scrollTop
      );
      const frac = anchorSheet ? (stageEl.scrollTop - anchorSheet.offsetTop) / Math.max(1, anchorSheet.offsetHeight) : 0;
      stageEl.querySelectorAll<HTMLElement>('[data-page-sheet]').forEach((sheet) => {
        applySheetCrop(sheet, parseFloat(sheet.style.width) || sheet.offsetWidth, parseFloat(sheet.style.minHeight) || sheet.offsetHeight, activeCrop());
      });
      rescaleInPlace();
      syncCropFit();
      if (anchorSheet) stageEl.scrollTop = Math.round(anchorSheet.offsetTop + frac * anchorSheet.offsetHeight);
    });
  };
  const guardCropAgainstPage = (cv: HTMLCanvasElement) => {
    const shown = activeCrop();
    if (!shown || !rs.marginCrop) return;
    const nextView = widenCropToFit(shown, pageInkMarginsFromCanvas(cv));
    if (!nextView) return;
    const deg = ((rs.rotationDeg || 0) % 360 + 360) % 360;
    rs.marginCrop = rotateCrop(nextView, (360 - deg) % 360);
    if (rs.marginCropDocId) rememberDocCrop(rs.marginCropDocId, rs.marginCrop);
    // Tell the other pane (same reader, same crop) to re-lay out too.
    stageEl.closest('#pr-root-focus')?.dispatchEvent(new CustomEvent(CROP_WIDENED_EVENT));
  };
  stageEl.closest('#pr-root-focus')?.addEventListener(CROP_WIDENED_EVENT, relayoutForCrop, { signal: cleanupGroup.abort.signal });
  const renderedAtScale = new Map<number, number>();
  const renderingPages = new Set<number>();

  const applyPlaceholderGeometry = () => {
    syncCropFit();
    const exactW = Math.floor(basePageWidthPt * effectiveScale);
    const exactH = Math.floor(basePageHeightPt * effectiveScale);
    stageEl.querySelectorAll<HTMLElement>('[data-page-sheet]').forEach((sheet) => {
      sheet.style.width = `${exactW}px`;
      sheet.style.minHeight = `${exactH}px`;
      applySheetCrop(sheet, exactW, exactH, activeCrop());
      const cv = sheet.querySelector<HTMLCanvasElement>('[data-pdf-page-canvas]');
      if (cv && !renderedAtScale.has(Number(sheet.dataset.pageSheet) || 1)) {
        cv.style.width = `${exactW}px`;
        cv.style.height = `${exactH}px`;
      }
      const pNum = Number(sheet.dataset.pageSheet) || 1;
      drawPageInkOverlayInSheet(sheet, extra, pNum, exactW, exactH);
      paintPageHighlightsInPlace(sheet, pNum, ctx, extra, refreshRightMetadataInPlace);
      paintPageBoxesInPlace(sheet, pNum, ctx, extra, refreshRightMetadataInPlace);
      wireSingleSheetOverlayEvents(sheet, pNum, ctx, extra, refreshRightMetadataInPlace);
    });
  };

  applyPlaceholderGeometry();

  const hydratePage = async (pNum: number, force = false) => {
    if (pNum < 1 || pNum > pdfDoc.numPages) return;
    if (!force && renderedAtScale.get(pNum) === effectiveScale) return;
    if (renderingPages.has(pNum)) return;
    const sheet = stageEl.querySelector<HTMLElement>(`[data-page-sheet="${pNum}"]`);
    const cv = sheet?.querySelector<HTMLCanvasElement>(`[data-pdf-page-canvas="${pNum}"]`);
    if (!sheet || !cv) return;

    const targetScaleSnapshot = effectiveScale;
    renderingPages.add(pNum);
    try {
      const textHost = sheet.querySelector<HTMLElement>(`[data-pdf-text-layer="${pNum}"]`);
      const dim = await renderPdfPageToCanvas(pdfDoc, pNum, cv, {
        scale: targetScaleSnapshot,
        rotation: rs.rotationDeg,
        textLayerHost: textHost,
        ocrOverride: extra.ocrPages?.[pNum] ?? null,
      });
      sheet.style.width = `${dim.width}px`;
      sheet.style.minHeight = `${dim.height}px`;
      applySheetCrop(sheet, dim.width, dim.height, activeCrop());
      guardCropAgainstPage(cv);
      drawPageInkOverlayInSheet(sheet, extra, pNum, dim.width, dim.height);
      paintPageHighlightsInPlace(sheet, pNum, ctx, extra, refreshRightMetadataInPlace);
      paintPageBoxesInPlace(sheet, pNum, ctx, extra, refreshRightMetadataInPlace);
      paintSearchHighlightsOnSheet(sheet, pNum);
      renderedAtScale.set(pNum, targetScaleSnapshot);
      onPageHydratedInfo?.(pNum, dim.textItemCount);
    } catch {
      // ignore cancelled render
    } finally {
      renderingPages.delete(pNum);
    }
  };

  if (initialPage > 1) {
    const targetSheet = stageEl.querySelector<HTMLElement>(`[data-page-sheet="${initialPage}"]`);
    if (targetSheet) {
      stageEl.scrollTop = Math.max(0, targetSheet.offsetTop - 8);
    }
  }

  for (const p of [initialPage - 1, initialPage, initialPage + 1, initialPage + 2]) {
    if (p >= 1 && p <= pdfDoc.numPages) void hydratePage(p);
  }

  if (typeof IntersectionObserver !== 'undefined') {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const ent of entries) {
          if (ent.isIntersecting) {
            const pNum = Number((ent.target as HTMLElement).dataset.pageSheet) || 1;
            void hydratePage(pNum);
          }
        }
      },
      { root: stageEl, rootMargin: '900px 0px' }
    );
    stageEl.querySelectorAll<HTMLElement>('[data-page-sheet]').forEach((sheet) => {
      observer.observe(sheet);
    });
    cleanupGroup.observers.push(observer);
  }

  // Smooth In-Place Rescale (used by Fit Width, Fit Page, ResizeObserver, +/- Buttons, & Ctrl+Wheel!)
  let hydrateTimer = 0;
  const rescaleInPlace = () => {
    const prevScrollRatio =
      stageEl.scrollHeight > stageEl.clientHeight
        ? stageEl.scrollTop / Math.max(1, stageEl.scrollHeight - stageEl.clientHeight)
        : 0;
    syncGridColumns();
    const nextScale = computeTargetScaleForStage(stageEl, rs, pane, basePageWidthPt, basePageHeightPt);
    if (Math.abs(nextScale - effectiveScale) < 0.004) {
      syncCropFit();
      return;
    }
    effectiveScale = nextScale;
    if (pane === 'primary') {
      rs.scale = effectiveScale;
      onScaleUpdated?.(effectiveScale);
    } else {
      rs.secondaryScale = effectiveScale;
    }

    syncCropFit();
    // Instantly CSS-scale existing canvases & sheets so zooming/resizing feels 60fps smooth, then crisp-render visible pages!
    const exactW = Math.floor(basePageWidthPt * effectiveScale);
    const exactH = Math.floor(basePageHeightPt * effectiveScale);
    stageEl.querySelectorAll<HTMLElement>('[data-page-sheet]').forEach((sheet) => {
      sheet.style.width = `${exactW}px`;
      sheet.style.minHeight = `${exactH}px`;
      applySheetCrop(sheet, exactW, exactH, activeCrop());
      const cv = sheet.querySelector<HTMLCanvasElement>('[data-pdf-page-canvas]');
      if (cv) {
        cv.style.width = `${exactW}px`;
        cv.style.height = `${exactH}px`;
      }
      const pNum = Number(sheet.dataset.pageSheet) || 1;
      const tl = sheet.querySelector<HTMLElement>('[data-pdf-text-layer]');
      if (tl) {
        if (tl.dataset.ocrLayer === '1' && extra.ocrPages?.[pNum]) {
          injectOcrWordsIntoTextLayer(tl, extra.ocrPages[pNum], exactW, exactH);
        } else {
          // A rotated PDF.js layer is laid out unrotated and turned by CSS (data-main-rotation),
          // so its box is the unrotated page size.
          const sideways = Number(tl.getAttribute('data-main-rotation')) % 180 !== 0;
          tl.style.width = `${sideways ? exactH : exactW}px`;
          tl.style.height = `${sideways ? exactW : exactH}px`;
          tl.style.setProperty('--scale-factor', `${effectiveScale}`);
          tl.style.setProperty('--total-scale-factor', `${effectiveScale}`);
        }
      }
      drawPageInkOverlayInSheet(sheet, extra, pNum, exactW, exactH);
    });

    if (prevScrollRatio > 0 && stageEl.scrollHeight > stageEl.clientHeight) {
      stageEl.scrollTop = Math.round(prevScrollRatio * (stageEl.scrollHeight - stageEl.clientHeight));
    }

    if (hydrateTimer) window.clearTimeout(hydrateTimer);
    hydrateTimer = window.setTimeout(() => {
      if (cleanupGroup.disposed || !stageEl.isConnected) return;
      renderedAtScale.clear();
      const sRect = stageEl.getBoundingClientRect();
      const visiblePages = new Set<number>();
      const curP = pane === 'secondary' ? rs.secondaryPage : rs.page;
      for (const p of [curP - 1, curP, curP + 1, curP + 2]) {
        if (p >= 1 && p <= pdfDoc.numPages) visiblePages.add(p);
      }
      stageEl.querySelectorAll<HTMLElement>('[data-page-sheet]').forEach((sh) => {
        const r = sh.getBoundingClientRect();
        if (r.bottom >= sRect.top - 300 && r.top <= sRect.bottom + 300) {
          const pn = Number(sh.dataset.pageSheet) || 1;
          visiblePages.add(pn);
        }
      });
      for (const p of visiblePages) {
        void hydratePage(p, true);
      }
    }, 95);
    cleanupGroup.timers.push(hydrateTimer);
  };

  if (typeof ResizeObserver !== 'undefined') {
    let lastObservedW = stageEl.clientWidth;
    let lastObservedH = stageEl.clientHeight;
    const ro = new ResizeObserver(() => {
      if (cleanupGroup.disposed || !stageEl.isConnected) {
        ro.disconnect();
        return;
      }
      const fitMode = pane === 'secondary' ? rs.secondaryFitMode : rs.fitMode;
      if (fitMode === 'manual') return;
      const wNow = stageEl.clientWidth;
      const hNow = stageEl.clientHeight;
      if (wNow < 80) return;
      if (Math.abs(wNow - lastObservedW) < 4 && (fitMode !== 'page' || Math.abs(hNow - lastObservedH) < 4)) {
        return;
      }
      lastObservedW = wNow;
      lastObservedH = hNow;
      rescaleInPlace();
    });
    ro.observe(stageEl);
    cleanupGroup.resizeObservers.push(ro);
  }

  // 60fps Scroll-Spy updating Page X of N, Minimap indicator, & Multi-Page OCR Banner
  let rafPending = false;
  stageEl.addEventListener(
    'scroll',
    () => {
      if (rafPending) return;
      rafPending = true;
      window.requestAnimationFrame(() => {
        rafPending = false;
        if (cleanupGroup.disposed || !stageEl.isConnected) return;
        const stageRect = stageEl.getBoundingClientRect();
        const probeY = stageRect.top + Math.min(180, stageRect.height * 0.32);
        let bestPage = pane === 'secondary' ? rs.secondaryPage : rs.page;
        let bestDist = Infinity;
        stageEl.querySelectorAll<HTMLElement>('[data-page-sheet]').forEach((sh) => {
          const r = sh.getBoundingClientRect();
          const dist =
            probeY >= r.top && probeY <= r.bottom
              ? 0
              : Math.min(Math.abs(r.top - probeY), Math.abs(r.bottom - probeY));
          if (dist < bestDist) {
            bestDist = dist;
            bestPage = Number(sh.dataset.pageSheet) || 1;
          }
        });
        if (pane === 'secondary') {
          if (rs.secondaryPage !== bestPage) {
            rs.secondaryPage = bestPage;
            const secIn = stageEl.parentElement?.querySelector<HTMLInputElement>('#pr-sec-page-in');
            if (secIn && document.activeElement !== secIn) secIn.value = String(bestPage);
          }
        } else if (rs.page !== bestPage) {
          rs.page = bestPage;
          const pageIn = stageEl
            .closest('#pr-root-focus')
            ?.querySelector<HTMLInputElement>('#pr-page-input');
          if (pageIn && document.activeElement !== pageIn) pageIn.value = String(bestPage);
          const mmInd = stageEl.parentElement?.querySelector<HTMLElement>('.q-minimap-cur-indicator');
          if (mmInd) {
            const curPct = Math.min(96, Math.max(1, ((rs.page - 0.5) / Math.max(1, pdfDoc.numPages)) * 100));
            mmInd.style.top = `${curPct.toFixed(2)}%`;
          }
          opts.onPageChanged?.(bestPage);
        }
      });
    },
    { passive: true }
  );

  return {
    rescaleInPlace,
    forceHydratePage: (p: number) => hydratePage(p, true),
  };
}
