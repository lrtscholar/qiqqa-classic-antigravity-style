// Active highlight/box colours and the page scale for Fit Width, Fit Page and N-Up layouts.
import type { PdfReaderTabState } from './qiqqa_reader_types';
import { QIQQA_HIGHLIGHT_COLOURS } from './qiqqa_widgets';
import { cropScaleMultipliers } from './reader_view_core';
import {
  DEFAULT_STAGE_CHROME,
  MIN_MULTI_COLUMN_SCALE,
  fitColumnCount,
  widthScaleForColumns,
  type StageChrome,
} from './qiqqa_reader_fit';

export * from './qiqqa_reader_fit';

export function getActiveHighlightColor(rs: PdfReaderTabState): { hex: string; label: string } {
  if (rs.useCustomHighlightHex) {
    return { hex: rs.customHighlightHex || '#fde047', label: rs.customSemanticLabel || 'Custom' };
  }
  const c = QIQQA_HIGHLIGHT_COLOURS[rs.highlightColorIdx] ?? QIQQA_HIGHLIGHT_COLOURS[0];
  return { hex: c.hex, label: c.semanticLabel };
}

export function getActiveBoxBorderColor(rs: PdfReaderTabState): string {
  const c = QIQQA_HIGHLIGHT_COLOURS[rs.boxColorIdx] ?? QIQQA_HIGHLIGHT_COLOURS[4];
  return c.borderHex;
}

function px(v: string | null | undefined): number {
  const n = parseFloat(v || '');
  return Number.isFinite(n) ? n : 0;
}

/** Measure the stage's real padding, the grid gap and the sheet chrome, so the fit matches the CSS. */
export function measureStageChrome(stageEl: HTMLElement): StageChrome {
  if (typeof getComputedStyle !== 'function') return DEFAULT_STAGE_CHROME;
  const cs = getComputedStyle(stageEl);
  const grid = stageEl.querySelector<HTMLElement>('.pdf-pages-grid');
  const gap = grid ? px(getComputedStyle(grid).columnGap) : DEFAULT_STAGE_CHROME.gap;
  const sheet = stageEl.querySelector<HTMLElement>('[data-page-sheet], .pdf-page-sheet');
  let sheetX = DEFAULT_STAGE_CHROME.sheetX;
  if (sheet) {
    const ss = getComputedStyle(sheet);
    sheetX = px(ss.borderLeftWidth) + px(ss.borderRightWidth) + px(ss.paddingLeft) + px(ss.paddingRight);
  }
  // The stage reserves its scrollbar gutter (scrollbar-gutter: stable), so clientWidth already excludes it;
  // keep a few px for subpixel rounding of the floored canvas widths.
  return { padX: px(cs.paddingLeft) + px(cs.paddingRight), gap, sheetX, headroom: 6 };
}

/** Columns the primary pane's 1/2/4-Up layout actually uses at the stage's current width. */
export function effectiveColumnsForStage(stageEl: HTMLElement, rs: PdfReaderTabState, baseW = 612): number {
  const requested = rs.zoomLayout === '4up' ? 4 : rs.zoomLayout === '2up' ? 2 : 1;
  if (requested === 1 || stageEl.clientWidth < 120) return requested;
  const crop = cropScaleMultipliers(rs.columnCrop ? rs.marginCrop : null);
  return fitColumnCount(stageEl.clientWidth, requested, baseW / crop.w, measureStageChrome(stageEl));
}

export function computeTargetScaleForStage(
  stageEl: HTMLElement,
  rs: PdfReaderTabState,
  pane: 'primary' | 'secondary',
  baseW = 612,
  baseH = 792
): number {
  const fitMode = pane === 'secondary' ? rs.secondaryFitMode : rs.fitMode;
  const manualScale = pane === 'secondary' ? rs.secondaryScale : rs.scale;
  if (pane === 'primary' && rs.zoomLayout === 'nup') {
    return 0.44;
  }
  const stageW = stageEl.clientWidth;
  const stageH = stageEl.clientHeight;
  if (stageW < 120) return manualScale;

  const cols = pane === 'primary' ? effectiveColumnsForStage(stageEl, rs, baseW) : 1;
  const chrome = measureStageChrome(stageEl);
  const vertPad = rs.continuousScroll ? 40 : 44;
  // Auto Margin Crop: the visible page is the cropped fraction of the full page, so fit that.
  const crop = cropScaleMultipliers(rs.columnCrop ? rs.marginCrop : null);
  const minScale = cols > 1 ? MIN_MULTI_COLUMN_SCALE : 0.42;
  const sw = widthScaleForColumns(stageW, cols, baseW / crop.w, chrome);

  if (fitMode === 'page' || (pane === 'primary' && rs.zoomLayout === 'whole' && fitMode !== 'manual')) {
    const sh = stageH > 120 ? (stageH - vertPad) / (Math.max(1, baseH) / crop.h) : sw;
    return Number(Math.max(minScale, Math.min(4.2, Math.min(sw, sh))).toFixed(3));
  }

  if (fitMode === 'width') {
    return Number(Math.max(minScale, Math.min(4.5, sw)).toFixed(3));
  }

  return manualScale;
}
