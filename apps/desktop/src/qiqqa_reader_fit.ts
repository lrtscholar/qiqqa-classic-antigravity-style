// Pure column/scale math for the reader's 1/2/4-Up layouts (no DOM, unit-tested).

/** Horizontal space the stage spends on things other than page canvases. */
export interface StageChrome {
  /** Stage left + right padding. */
  padX: number;
  /** Grid column gap between pages. */
  gap: number;
  /** Per-sheet border + padding, left + right. */
  sheetX: number;
  /** Headroom for a vertical scrollbar that may appear once pages render, plus pixel rounding. */
  headroom: number;
}

export const DEFAULT_STAGE_CHROME: StageChrome = { padX: 32, gap: 12, sheetX: 2, headroom: 18 };

/** Smallest scale at which an N-Up page stays legible as a thumbnail. Below it, drop a column instead. */
export const MIN_MULTI_COLUMN_SCALE = 0.18;

/** Width scale that fits `cols` pages (and their gaps and chrome) inside `stageW`, before clamping. */
export function widthScaleForColumns(stageW: number, cols: number, pageW: number, chrome: StageChrome): number {
  const usable = stageW - chrome.padX - chrome.headroom - (cols - 1) * chrome.gap - cols * chrome.sheetX;
  return usable / (cols * Math.max(1, pageW));
}

/**
 * Columns to lay out for a requested 1/2/4-Up layout: the requested count when the pages fit at a legible
 * scale, otherwise the largest smaller count that does (4 → 3 → 2 → 1), so no page is cut at the pane edge.
 */
export function fitColumnCount(stageW: number, requested: number, pageW: number, chrome: StageChrome): number {
  for (let cols = requested; cols > 1; cols--) {
    if (widthScaleForColumns(stageW, cols, pageW, chrome) >= MIN_MULTI_COLUMN_SCALE) return cols;
  }
  return 1;
}
