// Active highlight/box colours and the page scale for Fit Width, Fit Page and N-Up layouts.
import type { PdfReaderTabState } from './qiqqa_reader_types';
import { QIQQA_HIGHLIGHT_COLOURS } from './qiqqa_widgets';
import { cropScaleMultipliers } from './reader_view_core';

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

  const cols =
    pane === 'primary'
      ? rs.zoomLayout === '4up'
        ? 4
        : rs.zoomLayout === '2up'
          ? 2
          : 1
      : 1;
  const colGap = cols === 4 ? 36 : cols === 2 ? 16 : 0;
  // Account for 32px stage padding + 2px per-sheet border + 8px scrollbar/rounding headroom
  const horizPad = 40 + cols * 2;
  const vertPad = rs.continuousScroll ? 40 : 44;
  const crop = cropScaleMultipliers(rs.columnCrop ? rs.marginCrop : null);
  const minScale = cols > 1 ? 0.18 : 0.42;

  if (fitMode === 'page' || (pane === 'primary' && rs.zoomLayout === 'whole' && fitMode !== 'manual')) {
    const sw = ((stageW - horizPad - colGap) * crop.w) / (cols * Math.max(1, baseW));
    const sh = stageH > 120 ? ((stageH - vertPad) * crop.h) / Math.max(1, baseH) : sw;
    return Number(Math.max(minScale, Math.min(4.2, Math.min(sw, sh))).toFixed(3));
  }

  if (fitMode === 'width') {
    const sw = ((stageW - horizPad - colGap) * crop.w) / (cols * Math.max(1, baseW));
    return Number(Math.max(minScale, Math.min(4.5, sw)).toFixed(3));
  }

  return manualScale;
}
