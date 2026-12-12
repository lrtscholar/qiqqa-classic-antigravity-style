// Reader tool modes (hand/select/highlight/box/ink/camera), the floating sub-toolbar and zoom/fit actions.
import { newId } from './new_id';
import type { EpubTypographyState } from './epub_reader';
import { hexToRgba, openPopupBelowButton, QIQQA_HIGHLIGHT_COLOURS, type PdfHighlightItem } from './qiqqa_widgets';
import { drawPageInkOverlayInSheet } from './qiqqa_reader_boxes';
import { applySafeEpubHighlights } from './qiqqa_reader_epub';
import { paintPageHighlightsInPlace } from './qiqqa_reader_highlights';
import { computeNormalizedRectsOnSheet } from './qiqqa_reader_interactions';
import { refreshRightMetadataInPlace } from './qiqqa_reader_nav';
import { getActiveHighlightColor } from './qiqqa_reader_scale';
import { renderFloatingSubToolbarHtml } from './qiqqa_reader_stage';
import { saveHighlightPalette, ZOTERO_ANNOTATION_COLOURS, zoteroColourOf } from './reader_zotero_palette';
import type { PdfReaderTabState, PdfToolMode, ReaderSession } from './qiqqa_reader_types';

export function commitActiveSelectionHighlightIfPresent(rv: ReaderSession): boolean {
  const { container, ctx, doc, rs, extra, isEpub } = rv;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return false;
  const rawTxt = sel.toString().trim().replace(/\s+/g, ' ');
  if (rawTxt.length < 2) return false;
  const range = sel.getRangeAt(0);
  const priStage = container.querySelector<HTMLElement>('#pr-stage');
  const secStage = container.querySelector<HTMLElement>('#pr-stage-secondary');
  const ownerStage =
    priStage && priStage.contains(range.commonAncestorContainer)
      ? priStage
      : secStage && secStage.contains(range.commonAncestorContainer)
        ? secStage
        : null;
  if (!ownerStage) return false;

  const activeCol = getActiveHighlightColor(rs);
  if (isEpub) {
    const chNum = rs.epubChapterIdx + 1;
    const newHl: PdfHighlightItem = {
      id: newId('hl'),
      page: chNum,
      rects: [],
      color: activeCol.hex,
      semanticLabel: activeCol.label,
      text: rawTxt,
      comment: '',
      tags: [],
      createdAt: new Date().toISOString(),
    };
    extra.highlights = extra.highlights ?? [];
    extra.highlights.push(newHl);
    ctx.onSaveHighlight(doc, rawTxt, activeCol.hex, `ch.${chNum}`);
    ctx.onMutateDoc(doc);
    sel.removeAllRanges();
    const epubEl = container.querySelector<HTMLElement>('#pr-epub-host');
    if (epubEl) {
      applySafeEpubHighlights(epubEl, [newHl], chNum, ctx, extra, () => refreshRightMetadataInPlace(rv));
    }
    refreshRightMetadataInPlace(rv);
    return true;
  }

  const sheets = Array.from(ownerStage.querySelectorAll<HTMLElement>('[data-page-sheet]'));
  let first: Pick<PdfHighlightItem, 'page' | 'rects'> | undefined;
  extra.highlights = extra.highlights ?? [];
  for (const sh of sheets) {
    const pNum = Number(sh.dataset.pageSheet) || 1;
    const rects = computeNormalizedRectsOnSheet(range, sh);
    if (rects.length === 0) continue;
    extra.highlights.push({
      id: newId('hl'),
      page: pNum,
      rects,
      color: activeCol.hex,
      semanticLabel: activeCol.label,
      text: rawTxt,
      comment: '',
      tags: [],
      createdAt: new Date().toISOString(),
      ...(rs.markupStyle && rs.markupStyle !== 'highlight' ? { style: rs.markupStyle } : {}),
    });
    first ??= { page: pNum, rects };
    paintPageHighlightsInPlace(sh, pNum, ctx, extra, () => refreshRightMetadataInPlace(rv));
  }
  if (!first) return false;
  sel.removeAllRanges();
  ctx.onSaveHighlight(doc, rawTxt, activeCol.hex, `p.${first.page}`, first.rects);
  ctx.onMutateDoc(doc);
  refreshRightMetadataInPlace(rv);
  return true;
}

export function wireSubToolbarInPlace(rv: ReaderSession) {
  const { container, ctx, doc, rs, extra } = rv;
  const syncHighlightSubToolbarUi = () => {
    const activeCol = getActiveHighlightColor(rs);
    container.querySelectorAll<HTMLButtonElement>('[data-hl-idx]').forEach((sw) => {
      const idx = Number(sw.dataset.hlIdx);
      sw.classList.toggle(
        'active',
        !rs.highlightEraseMode && !rs.useCustomHighlightHex && rs.highlightColorIdx === idx
      );
    });
    container.querySelectorAll<HTMLButtonElement>('[data-hl-zotero]').forEach((sw) => {
      sw.classList.toggle('active', !rs.highlightEraseMode && rs.useCustomHighlightHex && rs.customHighlightHex.toLowerCase() === sw.dataset.hlZotero);
    });
    container.querySelector('#pr-hl-eraser')?.classList.toggle('primary', rs.highlightEraseMode);
    container.querySelectorAll<HTMLButtonElement>('[data-hl-zotero]').forEach((b) => {
    b.addEventListener('mousedown', (ev) => ev.preventDefault());
    b.addEventListener('click', () => {
      rs.useCustomHighlightHex = true;
      rs.customHighlightHex = b.dataset.hlZotero!;
      rs.customSemanticLabel = b.dataset.hlName || 'Zotero colour';
      rs.highlightEraseMode = false;
      syncHighlightSubToolbarUi();
      commitActiveSelectionHighlightIfPresent(rv);
    });
  });
  container.querySelector<HTMLSelectElement>('#pr-hl-palette')?.addEventListener('change', (ev) => {
    const p = (ev.target as HTMLSelectElement).value === 'zotero' ? 'zotero' : 'folio';
    saveHighlightPalette(p);
    if (p === 'zotero' && !(rs.useCustomHighlightHex && zoteroColourOf(rs.customHighlightHex))) {
      rs.useCustomHighlightHex = true;
      rs.customHighlightHex = ZOTERO_ANNOTATION_COLOURS[0].hex;
      rs.customSemanticLabel = ZOTERO_ANNOTATION_COLOURS[0].name;
    } else if (p === 'folio') rs.useCustomHighlightHex = false;
    applyToolModeInPlace(rv, rs.toolMode);
  });
  container.querySelectorAll<HTMLButtonElement>('[data-markup-style]').forEach((b) => {
      const on = (rs.markupStyle || 'highlight') === b.dataset.markupStyle;
      b.classList.toggle('primary', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const pill = container.querySelector<HTMLElement>('.pdf-subtoolbar-strip .q-semantic-pill');
    if (pill) {
      pill.classList.toggle('erase-active', rs.highlightEraseMode);
      if (!rs.highlightEraseMode) {
        pill.style.background = hexToRgba(activeCol.hex, 0.35);
      }
      pill.textContent = rs.highlightEraseMode
        ? '🧹 Click any highlight to erase'
        : `Active: ${activeCol.label} — Select text on any page`;
    }
    container.querySelectorAll<HTMLElement>('[data-pdf-text-layer]').forEach((tl) => {
      tl.style.pointerEvents =
        (rs.toolMode === 'select' || rs.toolMode === 'highlight') && !rs.highlightEraseMode
          ? 'auto'
          : 'none';
    });
  };

  container.querySelectorAll<HTMLButtonElement>('[data-hl-idx]').forEach((b) =>
    b.addEventListener('mousedown', (ev) => ev.preventDefault())
  );
  container.querySelectorAll<HTMLButtonElement>('[data-hl-idx]').forEach((b) =>
    b.addEventListener('click', () => {
      rs.highlightColorIdx = Number(b.dataset.hlIdx);
      rs.useCustomHighlightHex = false;
      rs.highlightEraseMode = false;
      syncHighlightSubToolbarUi();
      commitActiveSelectionHighlightIfPresent(rv);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-markup-style]').forEach((b) => {
    b.addEventListener('mousedown', (ev) => ev.preventDefault());
    b.addEventListener('click', () => {
      rs.markupStyle = (b.dataset.markupStyle as PdfReaderTabState['markupStyle']) || 'highlight';
      rs.highlightEraseMode = false;
      syncHighlightSubToolbarUi();
      commitActiveSelectionHighlightIfPresent(rv);
    });
  });
  syncHighlightSubToolbarUi();
  const syncBoxStyleUi = () =>
    container.querySelectorAll<HTMLButtonElement>('[data-box-style]').forEach((b) => {
      const on = (rs.boxStyle || 'box') === b.dataset.boxStyle;
      b.classList.toggle('primary', on);
      b.setAttribute('aria-pressed', String(on));
    });
  syncBoxStyleUi();
  container.querySelectorAll<HTMLButtonElement>('[data-box-style]').forEach((b) =>
    b.addEventListener('click', () => {
      rs.boxStyle = b.dataset.boxStyle === 'callout' ? 'callout' : 'box';
      syncBoxStyleUi();
    })
  );
  container.querySelector<HTMLInputElement>('#pr-hl-custom-col')?.addEventListener('change', (e) => {
    rs.customHighlightHex = (e.target as HTMLInputElement).value;
    rs.useCustomHighlightHex = true;
    rs.highlightEraseMode = false;
    syncHighlightSubToolbarUi();
  });
  container.querySelector('#pr-hl-eraser')?.addEventListener('click', () => {
    rs.highlightEraseMode = !rs.highlightEraseMode;
    syncHighlightSubToolbarUi();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-box-col-idx]').forEach((b) =>
    b.addEventListener('click', () => {
      rs.boxColorIdx = Number(b.dataset.boxColIdx);
      container.querySelectorAll<HTMLButtonElement>('[data-box-col-idx]').forEach((sw) => {
        sw.classList.toggle('active', Number(sw.dataset.boxColIdx) === rs.boxColorIdx);
      });
    })
  );
  container.querySelector('#pr-sub-sel-sent')?.addEventListener('click', () => {
    rs.selectBlockMode = false;
    applyToolModeInPlace(rv, 'select');
  });
  container.querySelector('#pr-sub-sel-blk')?.addEventListener('click', () => {
    rs.selectBlockMode = true;
    applyToolModeInPlace(rv, 'select');
  });
  container.querySelectorAll<HTMLButtonElement>('[data-ink-swatch]').forEach((b) =>
    b.addEventListener('click', () => {
      rs.inkColor = b.dataset.inkSwatch!;
      rs.inkEraseMode = false;
      applyToolModeInPlace(rv, 'ink');
    })
  );
  container.querySelector<HTMLInputElement>('#pr-ink-col')?.addEventListener('change', (e) => {
    rs.inkColor = (e.target as HTMLInputElement).value;
    rs.inkEraseMode = false;
  });
  container.querySelector('#pr-ink-draw')?.addEventListener('click', () => {
    rs.inkEraseMode = false;
    applyToolModeInPlace(rv, 'ink');
  });
  container.querySelector('#pr-ink-erase')?.addEventListener('click', () => {
    rs.inkEraseMode = true;
    applyToolModeInPlace(rv, 'ink');
  });
  container.querySelector('#pr-ink-undo')?.addEventListener('click', () => {
    const strokes = extra.inkStrokes?.[rs.page];
    if (strokes && strokes.length > 0) {
      strokes.pop();
      ctx.onMutateDoc(doc);
      const sh = container.querySelector<HTMLElement>(`#pr-stage [data-page-sheet="${rs.page}"]`);
      if (sh) {
        const sr = sh.getBoundingClientRect();
        drawPageInkOverlayInSheet(sh, extra, rs.page, sr.width, sr.height);
      }
    }
  });
  container.querySelector('#pr-ink-clear')?.addEventListener('click', () => {
    extra.inkStrokes = extra.inkStrokes ?? {};
    extra.inkStrokes[rs.page] = [];
    ctx.onMutateDoc(doc);
    const sh = container.querySelector<HTMLElement>(`#pr-stage [data-page-sheet="${rs.page}"]`);
    if (sh) {
      const sr = sh.getBoundingClientRect();
      drawPageInkOverlayInSheet(sh, extra, rs.page, sr.width, sr.height);
    }
  });

  // EPUB Typography Sub-Toolbar bindings
  container.querySelector<HTMLSelectElement>('#pr-epub-font')?.addEventListener('change', (e) => {
    rs.epubTypo.fontFamily = (e.target as HTMLSelectElement).value as EpubTypographyState['fontFamily'];
    ctx.onRerender();
  });
  container.querySelector('#pr-epub-fdec')?.addEventListener('click', () => {
    rs.epubTypo.fontSizePx = Math.max(12, Math.min(28, rs.epubTypo.fontSizePx - 2));
    ctx.onRerender();
  });
  container.querySelector('#pr-epub-finc')?.addEventListener('click', () => {
    rs.epubTypo.fontSizePx = Math.min(28, rs.epubTypo.fontSizePx + 2);
    ctx.onRerender();
  });
  container.querySelector<HTMLSelectElement>('#pr-epub-ch-sel')?.addEventListener('change', (e) => {
    rs.epubChapterIdx = Number((e.target as HTMLSelectElement).value) || 0;
    ctx.onRerender();
  });
}

export function applyToolModeInPlace(rv: ReaderSession, m: PdfToolMode) {
  const { container, rs, isEpub, epubChapters } = rv;
  rs.toolMode = m;
  const btnMap: [string, PdfToolMode][] = [
    ['#pr-tool-hand', 'hand'],
    ['#pr-tool-select', 'select'],
    ['#pr-tool-hl', 'highlight'],
    ['#pr-tool-annot', 'annotation'],
    ['#pr-tool-ink', 'ink'],
    ['#pr-tool-cam', 'camera'],
  ];
  for (const [selStr, modeVal] of btnMap) {
    container.querySelector(selStr)?.classList.toggle('checked', m === modeVal);
  }
  container.querySelectorAll<HTMLElement>('#pr-stage, #pr-stage-secondary').forEach((st) => {
    st.classList.toggle('hand-cursor', m === 'hand');
    st.classList.toggle('crosshair-cursor', m === 'annotation' || m === 'camera');
  });
  container.querySelectorAll<HTMLElement>('[data-pdf-text-layer]').forEach((tl) => {
    tl.style.pointerEvents =
      (m === 'select' || m === 'highlight') && !rs.highlightEraseMode ? 'auto' : 'none';
  });
  container.querySelectorAll<HTMLElement>('[data-pdf-ink-overlay]').forEach((ov) => {
    ov.style.pointerEvents =
      m === 'ink' || m === 'annotation' || m === 'camera' ? 'auto' : 'none';
  });
  const subSlot = container.querySelector<HTMLElement>('#pr-subtoolbar-slot');
  if (subSlot) {
    subSlot.innerHTML = renderFloatingSubToolbarHtml(rs, isEpub, epubChapters);
    wireSubToolbarInPlace(rv);
  }
}

export function setMode(rv: ReaderSession, m: PdfToolMode) {
  if (m === 'highlight') {
    commitActiveSelectionHighlightIfPresent(rv);
  }
  applyToolModeInPlace(rv, m);
}

export function wireToolButtons(rv: ReaderSession) {
  const { container, rs } = rv;
  container.querySelector('#pr-tool-hand')?.addEventListener('click', () => setMode(rv, 'hand'));
  container.querySelector('#pr-tool-annot')?.addEventListener('click', () => setMode(rv, 'annotation'));
  const btnHl = container.querySelector<HTMLElement>('#pr-tool-hl');
  btnHl?.addEventListener('mousedown', (ev) => ev.preventDefault());
  btnHl?.addEventListener('click', (ev) => {
    const clickedArrow = Boolean((ev.target as HTMLElement).closest('.aug-dropdown-arrow'));
    if (!clickedArrow && commitActiveSelectionHighlightIfPresent(rv)) {
      rs.highlightEraseMode = false;
      applyToolModeInPlace(rv, 'highlight');
      return;
    }
    if (rs.toolMode === 'highlight' || clickedArrow) {
      ev.stopPropagation();
      applyToolModeInPlace(rv, 'highlight');
      openPopupBelowButton(btnHl, [
        { kind: 'header', label: '12 Semantic Highlight Colours (Ctrl+H)' },
        ...QIQQA_HIGHLIGHT_COLOURS.map((c) => ({
          label: `${c.name} — ${c.semanticLabel}`,
          swatchHex: c.hex,
          checked: !rs.highlightEraseMode && !rs.useCustomHighlightHex && rs.highlightColorIdx === c.idx,
          onClick: () => {
            rs.highlightColorIdx = c.idx;
            rs.useCustomHighlightHex = false;
            rs.highlightEraseMode = false;
            applyToolModeInPlace(rv, 'highlight');
          },
        })),
        { kind: 'separator' },
        {
          label: 'Highlighter Eraser (Click highlight to erase)',
          iconName: 'eraser',
          checked: rs.highlightEraseMode,
          onClick: () => {
            rs.highlightEraseMode = !rs.highlightEraseMode;
            applyToolModeInPlace(rv, 'highlight');
          },
        },
      ]);
      return;
    }
    rs.highlightEraseMode = false;
    setMode(rv, 'highlight');
  });
  container.querySelector('#pr-tool-ink')?.addEventListener('click', () => setMode(rv, 'ink'));
  container.querySelector('#pr-tool-select')?.addEventListener('click', () => setMode(rv, 'select'));
  container.querySelector('#pr-tool-cam')?.addEventListener('click', () => setMode(rv, 'camera'));
}

export function applyZoomDelta(rv: ReaderSession, delta: number) {
  const { container, ctx, rs, isEpub } = rv;
  if (isEpub) {
    rs.epubTypo.fontSizePx = Math.max(12, Math.min(28, rs.epubTypo.fontSizePx + (delta > 0 ? 2 : -2)));
    ctx.onRerender();
    return;
  }
  rs.fitMode = 'manual';
  rs.scale = Math.min(4.0, Math.max(0.45, Number((rs.scale + delta).toFixed(2))));
  if (rv.primaryViewportCtrl) {
    rv.primaryViewportCtrl.rescaleInPlace();
    { const b = container.querySelector('#pr-btn-fit-width'); b?.classList.remove('primary'); b?.setAttribute('aria-pressed', 'false'); }
    { const b = container.querySelector('#pr-btn-fit-page'); b?.classList.remove('primary'); b?.setAttribute('aria-pressed', 'false'); }
  } else {
    ctx.onRerender();
  }
}

export function applyFitWidthNow(rv: ReaderSession) {
  const { container, ctx, rs } = rv;
  rs.fitMode = 'width';
  const layoutChanged = rs.zoomLayout !== '1up' || !rs.continuousScroll;
  rs.zoomLayout = '1up';
  rs.continuousScroll = true;
  if (!layoutChanged && rv.primaryViewportCtrl) {
    rv.primaryViewportCtrl.rescaleInPlace();
    { const b = container.querySelector('#pr-btn-fit-width'); b?.classList.add('primary'); b?.setAttribute('aria-pressed', 'true'); }
    { const b = container.querySelector('#pr-btn-fit-page'); b?.classList.remove('primary'); b?.setAttribute('aria-pressed', 'false'); }
  } else {
    ctx.onRerender();
  }
}

export function applyFitPageNow(rv: ReaderSession) {
  const { container, ctx, rs } = rv;
  rs.fitMode = 'page';
  const layoutChanged = rs.zoomLayout === 'nup';
  if (rs.zoomLayout === 'nup') rs.zoomLayout = '1up';
  if (!layoutChanged && rv.primaryViewportCtrl) {
    rv.primaryViewportCtrl.rescaleInPlace();
    { const b = container.querySelector('#pr-btn-fit-page'); b?.classList.add('primary'); b?.setAttribute('aria-pressed', 'true'); }
    { const b = container.querySelector('#pr-btn-fit-width'); b?.classList.remove('primary'); b?.setAttribute('aria-pressed', 'false'); }
  } else {
    ctx.onRerender();
  }
}

function applyPageColsNow(rv: ReaderSession, layout: '1up' | '2up' | '4up') {
  const { ctx, rs } = rv;
  rs.zoomLayout = layout;
  rs.continuousScroll = true;
  rs.fitMode = 'width';
  ctx.onRerender();
}

export function wireZoomButtons(rv: ReaderSession) {
  const { container } = rv;
  container.querySelector('#pr-btn-zout')?.addEventListener('click', () => applyZoomDelta(rv, -0.15));
  container.querySelector('#pr-btn-zin')?.addEventListener('click', () => applyZoomDelta(rv, 0.15));
  container.querySelector('#pr-btn-fit-width')?.addEventListener('click', () => applyFitWidthNow(rv));
  container.querySelector('#pr-btn-fit-page')?.addEventListener('click', () => applyFitPageNow(rv));
  container.querySelector('#pr-layout-1up')?.addEventListener('click', () => applyPageColsNow(rv, '1up'));
  container.querySelector('#pr-layout-2up')?.addEventListener('click', () => applyPageColsNow(rv, '2up'));
  container.querySelector('#pr-layout-4up')?.addEventListener('click', () => applyPageColsNow(rv, '4up'));
}
