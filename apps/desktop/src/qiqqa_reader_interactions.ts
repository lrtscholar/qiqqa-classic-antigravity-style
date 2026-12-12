// Stage-level hand pan, Ctrl+wheel zoom and multi-page selection highlighting.
import { activePdfId } from './pdf_file_details';
import { newId } from './new_id';
import { getActiveHighlightColor } from './qiqqa_reader_scale';
import { localYmd } from './date_local';
import { computeEpubCfiFromSelection } from './epub_reader';
import type { QiqqaReaderCtx } from './qiqqa_reader_types';
import { paintPageHighlightsInPlace } from './qiqqa_reader_highlights';
import { QIQQA_HIGHLIGHT_COLOURS, openPopupMenuAt } from './qiqqa_widgets';
import type { DocExtraUserMeta, NormalizedPageRect } from './qiqqa_widgets';
import { setSynthesisCellValue } from './research_power_tools';
import { annotationDeepLink, unionRect } from './reader_annot_core';
import { emitReaderClip } from './reader_clip_events';
import { captureReaderCopy, copyClipWithCitation, copyReaderText, makeReaderClip } from './reader_copy';
import type { PdfMarkupStyle } from './qiqqa_doc_extra';
import { openTranslateDialog } from './reader_translate';

// ============================================================================
// Stage-Level Hand Pan, Smooth Ctrl+Wheel Zoom, & Multi-Page Selection Highlighting
// ============================================================================

export function computeNormalizedRectsOnSheet(range: Range, sheet: HTMLElement): NormalizedPageRect[] {
  const sr = sheet.getBoundingClientRect();
  if (sr.width <= 0 || sr.height <= 0) return [];
  const rawRects = Array.from(range.getClientRects());
  const norm: NormalizedPageRect[] = [];
  for (const r of rawRects) {
    if (r.width < 2 || r.height < 2) continue;
    const cy = (r.top + r.bottom) / 2;
    const cx = (r.left + r.right) / 2;
    if (cy < sr.top - 4 || cy > sr.bottom + 4 || cx < sr.left - 4 || cx > sr.right + 4) continue;
    const left = Math.max(0, Math.min(1, (r.left - sr.left) / sr.width));
    const top = Math.max(0, Math.min(1, (r.top - sr.top) / sr.height));
    const right = Math.max(left, Math.min(1, (r.right - sr.left) / sr.width));
    const bottom = Math.max(top, Math.min(1, (r.bottom - sr.top) / sr.height));
    if (right - left > 0.002 && bottom - top > 0.002) {
      norm.push({ left, top, width: right - left, height: bottom - top });
    }
  }
  norm.sort((a, b) => (Math.abs(a.top - b.top) < 0.008 ? a.left - b.left : a.top - b.top));
  const merged: NormalizedPageRect[] = [];
  for (const cur of norm) {
    const prev = merged[merged.length - 1];
    const prevCenterY = prev ? prev.top + prev.height * 0.5 : 0;
    const curCenterY = cur.top + cur.height * 0.5;
    const sameLine =
      prev && Math.abs(prevCenterY - curCenterY) < Math.max(prev.height, cur.height) * 0.55;
    // Keep gap <= 0.011 (~6.7pt on 612pt page) so word spaces merge cleanly without ever bridging a 10-18pt two-column gutter!
    if (prev && sameLine && cur.left <= prev.left + prev.width + 0.011) {
      const newRight = Math.max(prev.left + prev.width, cur.left + cur.width);
      const newBottom = Math.max(prev.top + prev.height, cur.top + cur.height);
      prev.left = Math.min(prev.left, cur.left);
      prev.top = Math.min(prev.top, cur.top);
      prev.width = newRight - prev.left;
      prev.height = newBottom - prev.top;
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

export function wireStageLevelInteractions(
  container: HTMLElement,
  ctx: QiqqaReaderCtx,
  extra: DocExtraUserMeta,
  isEpub: boolean,
  refreshRightMetadataInPlace: () => void,
  rescalePrimaryInPlace: () => void
) {
  const { doc, rState: rs } = ctx;
  const displayed = { ...doc };

  for (const stageSel of ['#pr-stage', '#pr-stage-secondary']) {
    const stageEl = container.querySelector<HTMLElement>(stageSel);
    if (!stageEl) continue;

    // 1. Hand Tool Drag-to-Pan (skips [data-hl-id] so highlights stay clickable in Hand mode too!)
    let handDragging = false;
    let panStartX = 0;
    let panStartY = 0;
    let startScrollLeft = 0;
    let startScrollTop = 0;
    stageEl.addEventListener('pointerdown', (e) => {
      if (rs.toolMode !== 'hand') return;
      if ((e.target as HTMLElement).closest('button, input, textarea, .pdf-box-annotation, [data-hl-id]')) {
        return;
      }
      handDragging = true;
      panStartX = e.clientX;
      panStartY = e.clientY;
      startScrollLeft = stageEl.scrollLeft;
      startScrollTop = stageEl.scrollTop;
      stageEl.setPointerCapture(e.pointerId);
    });
    stageEl.addEventListener('pointermove', (e) => {
      if (handDragging) {
        stageEl.scrollLeft = startScrollLeft - (e.clientX - panStartX);
        stageEl.scrollTop = startScrollTop - (e.clientY - panStartY);
        return;
      }
      // Show pointer cursor when hovering over an existing highlight through the transparent text layer
      if (rs.toolMode === 'select' || rs.toolMode === 'highlight') {
        const overHl = document
          .elementsFromPoint(e.clientX, e.clientY)
          .some((el) => el instanceof HTMLElement && el.hasAttribute('data-hl-id'));
        stageEl.style.cursor = overHl ? 'pointer' : '';
      }
    });
    const stopHand = () => {
      handDragging = false;
    };
    stageEl.addEventListener('pointerup', stopHand);
    stageEl.addEventListener('pointercancel', stopHand);
    stageEl.addEventListener('lostpointercapture', stopHand);

    // 2. Smooth In-Place Ctrl + MouseWheel Zoom (zero workspace flash!)
    stageEl.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.12 : -0.12;
        if (stageSel === '#pr-stage-secondary') {
          rs.secondaryFitMode = 'manual';
          rs.secondaryScale = Math.min(3.5, Math.max(0.45, Number((rs.secondaryScale + delta).toFixed(2))));
          ctx.onRerender();
        } else {
          rs.fitMode = 'manual';
          rs.scale = Math.min(4.0, Math.max(0.45, Number((rs.scale + delta).toFixed(2))));
          { const b = container.querySelector('#pr-btn-fit-width'); b?.classList.remove('primary'); b?.setAttribute('aria-pressed', 'false'); }
          { const b = container.querySelector('#pr-btn-fit-page'); b?.classList.remove('primary'); b?.setAttribute('aria-pressed', 'false'); }
          rescalePrimaryInPlace();
        }
      },
      { passive: false }
    );

    // 3. Text Selection -> Multi-Page Calibrated Visual Highlight OR Qiqqa PDFTextSelectPopup
    stageEl.addEventListener('mouseup', (ev) => {
      if (rs.toolMode !== 'select' && rs.toolMode !== 'highlight' && rs.toolMode !== 'hand') return;
      const sel = window.getSelection();
      const text = sel && sel.rangeCount > 0 ? sel.toString().replace(/\s+/g, ' ').trim() : '';

      if (rs.toolMode === 'hand' || (rs.toolMode === 'highlight' && rs.highlightEraseMode) || text.length < 2) {
        if (ev.clientX > 0 || ev.clientY > 0) {
          const hitHl = document
            .elementsFromPoint(ev.clientX, ev.clientY)
            .find((el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute('data-hl-id'));
          if (hitHl && ev.target !== hitHl) {
            hitHl.dispatchEvent(
              new MouseEvent('click', {
                bubbles: false,
                clientX: ev.clientX,
                clientY: ev.clientY,
              })
            );
          }
        }
        return;
      }

      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);

      // Collect normalized rects across ALL intersected PDF page sheets (cleanly supports multi-page selections!)
      const perSheetRects: { sheet: HTMLElement; pageNum: number; rects: NormalizedPageRect[] }[] = [];
      if (!isEpub) {
        stageEl.querySelectorAll<HTMLElement>('[data-page-sheet]').forEach((sh) => {
          try {
            if (range.intersectsNode(sh)) {
              const rList = computeNormalizedRectsOnSheet(range, sh);
              if (rList.length > 0) {
                perSheetRects.push({
                  sheet: sh,
                  pageNum: Number(sh.dataset.pageSheet) || rs.page,
                  rects: rList,
                });
              }
            }
          } catch {
            // ignore
          }
        });
      }

      const firstPageNum = perSheetRects[0]?.pageNum ?? rs.page;
      const epubHost = container.querySelector<HTMLElement>('#pr-epub-host');
      const cfi =
        isEpub && epubHost
          ? computeEpubCfiFromSelection(epubHost, sel)?.cfi ?? `ch.${rs.epubChapterIdx + 1}`
          : `p.${firstPageNum}`;

      const commitVisualHighlight = (hex: string, semLabel: string, style: PdfMarkupStyle = 'highlight') => {
        const styleField = style === 'highlight' ? {} : { style };
        if (!isEpub && perSheetRects.length === 0) {
          ctx.onToast('No selectable text in this area. If this is a scanned PDF, click OCR on the toolbar.');
          return;
        }
        extra.highlights = extra.highlights ?? [];
        if (isEpub) {
          const sourceId = newId('hl');
          extra.highlights.push({
            id: sourceId,
            page: rs.epubChapterIdx + 1,
            cfi,
            rects: [],
            color: hex,
            semanticLabel: semLabel,
            text,
            comment: '',
            tags: [],
            createdAt: localYmd(),
            ...styleField,
          });
          ctx.onSaveHighlight(doc, text, hex, cfi);
          captureReaderCopy(makeReaderClip(displayed, true, text, rs.epubChapterIdx + 1, 'quote', {
            sourceLibraryId: ctx.libraryId, highlightColor: hex,
            provenanceUrl: annotationDeepLink(displayed.id, { sourceId, page: rs.epubChapterIdx + 1, bbox: null }, ctx.libraryId),
          }));
          sel.removeAllRanges();
          ctx.onRerender();
          return;
        }

        const first = perSheetRects.reduce((a, b) => a.pageNum <= b.pageNum ? a : b);
        const sourceId = newId('hl');
        for (const item of perSheetRects) {
          extra.highlights.push({
            id: item === first ? sourceId : newId('hl'),
            page: item.pageNum,
            rects: item.rects,
            color: hex,
            semanticLabel: semLabel,
            text,
            comment: '',
            tags: [],
            createdAt: localYmd(),
            ...styleField,
          });
          paintPageHighlightsInPlace(item.sheet, item.pageNum, ctx, extra, refreshRightMetadataInPlace);
        }
        ctx.onSaveHighlight(displayed, text, hex, cfi, perSheetRects[0].rects);
        // Highlights double as quote clips for the Clipboard Manager (same contract as Copy).
        const pages = perSheetRects.map((r) => r.pageNum);
        const firstHlPage = first.pageNum;
        const lastHlPage = pages.length ? Math.max(...pages) : firstPageNum;
        captureReaderCopy(
          makeReaderClip(displayed, false, text, firstHlPage, 'quote', {
            provenanceUrl: annotationDeepLink(displayed.id, { sourceId, page: firstHlPage, bbox: unionRect(first.rects) }, ctx.libraryId, activePdfId(displayed)),
            sourceLibraryId: ctx.libraryId,
            highlightColor: hex,
            ...(lastHlPage > firstHlPage ? { pageEnd: lastHlPage } : {}),
          })
        );
        sel.removeAllRanges();
        refreshRightMetadataInPlace();
      };

      if (rs.toolMode === 'highlight') {
        const activeCol = getActiveHighlightColor(rs);
        commitVisualHighlight(activeCol.hex, activeCol.label, rs.markupStyle || 'highlight');
        return;
      }
      const activeMarkCol = getActiveHighlightColor(rs);
      const clipPage = isEpub ? rs.epubChapterIdx + 1 : firstPageNum;
      const passage = { page: clipPage, quote: text, pdfId: activePdfId(displayed) };

      openPopupMenuAt(ev.clientX, ev.clientY + 6, [
        { kind: 'header', label: 'Quick Highlight Selection (12 Semantic Colours)' },
        ...QIQQA_HIGHLIGHT_COLOURS.slice(0, 6).map((c) => ({
          label: `Highlight: ${c.name} (${c.semanticLabel})`,
          swatchHex: c.hex,
          onClick: () => commitVisualHighlight(c.hex, c.semanticLabel),
        })),
        {
          label: 'More Highlight Colours (7–12)…',
          iconName: 'highlighter',
          onClick: () => {
            openPopupMenuAt(
              ev.clientX,
              ev.clientY + 6,
              QIQQA_HIGHLIGHT_COLOURS.slice(6).map((c) => ({
                label: `Highlight: ${c.name} (${c.semanticLabel})`,
                swatchHex: c.hex,
                onClick: () => commitVisualHighlight(c.hex, c.semanticLabel),
              }))
            );
          },
        },
        { kind: 'header', label: 'Text Markup (active colour)' },
        {
          label: 'Underline',
          swatchHex: activeMarkCol.hex,
          onClick: () => commitVisualHighlight(activeMarkCol.hex, activeMarkCol.label, 'underline'),
        },
        {
          label: 'Strikethrough',
          swatchHex: activeMarkCol.hex,
          onClick: () => commitVisualHighlight(activeMarkCol.hex, activeMarkCol.label, 'strike'),
        },
        {
          label: 'Squiggly Underline',
          swatchHex: activeMarkCol.hex,
          onClick: () => commitVisualHighlight(activeMarkCol.hex, activeMarkCol.label, 'squiggly'),
        },
        { kind: 'separator' },
        { kind: 'header', label: 'Synthesis & Qiqqa Selection Actions' },
        {
          label: 'Save as evidence in Research Studio',
          iconName: 'quote',
          onClick: () => ctx.onResearchStudio?.(displayed, { text, page: clipPage }),
        },
        {
          label: 'Copy',
          iconName: 'copy',
          shortcut: 'Ctrl+C',
          onClick: () => {
            copyReaderText(makeReaderClip(displayed, isEpub, text, clipPage, 'quote', { sourceLibraryId: ctx.libraryId }), text, 'Copied selected text', ctx.onToast);
          },
        },
        {
          label: 'Copy with Citation (Author, Year, p.)',
          iconName: 'quote',
          onClick: () => copyClipWithCitation(makeReaderClip(displayed, isEpub, text, clipPage, 'quote', { sourceLibraryId: ctx.libraryId }), ctx.onToast),
        },
        {
          label: 'Add to Clipboard Stack',
          iconName: 'copy',
          shortcut: 'Ctrl+Shift+C',
          onClick: () => {
            const accepted = emitReaderClip(makeReaderClip(displayed, isEpub, text, clipPage, 'quote', { sourceLibraryId: ctx.libraryId }));
            ctx.onToast(accepted ? `Added to Clipboard Stack with p.${clipPage} provenance` : 'Passage not saved to the stack. Copy the text or retry.');
          },
        },
        {
          label: 'Send Selection → Matrix (Key Quantitative Metric)',
          iconName: 'sheet',
          onClick: async () => {
            if (await setSynthesisCellValue(doc.id, 'metric', `[${cfi}] ${text}`, true, ctx.libraryId, passage) !== 'saved') return;
            ctx.onToast('Saved selection to Synthesis Matrix → Key Quantitative Metric (✓ Verified)');
          },
        },
        {
          label: 'Send Selection → Matrix (Methodology)',
          iconName: 'sheet',
          onClick: async () => {
            if (await setSynthesisCellValue(doc.id, 'methodology', `[${cfi}] ${text}`, true, ctx.libraryId, passage) !== 'saved') return;
            ctx.onToast('Saved selection to Synthesis Matrix → Methodology (✓ Verified)');
          },
        },
        {
          label: '+ Create FSRS Flashcard from passage',
          iconName: 'cards',
          onClick: () =>
            ctx.onCreateFlashcard(doc, `Explain key point from @${doc.citekey} (${cfi}):`, text),
        },
        {
          label: 'Clip passage to Markdown Note',
          iconName: 'notes',
          onClick: () => ctx.onClipToNote(doc, text, cfi),
        },
        { kind: 'separator' },
        {
          label: 'Speed Read Selection',
          iconName: 'play',
          onClick: () => ctx.onOpenSpeedRead(text, `${doc.title} (Selection)`),
        },
        {
          label: 'Search the web (Crossref / Scholar)',
          iconName: 'globe',
          onClick: () => ctx.onOpenWebSearch(text, 'scholar'),
        },
        {
          label: 'Search your library',
          iconName: 'search',
          onClick: () => ctx.onSearchLibrary(text),
        },
        {
          label: 'Lookup in Dictionary',
          iconName: 'book',
          onClick: () => ctx.onOpenWebSearch(text, 'dict'),
        },
        {
          label: 'Translate (local model)…',
          iconName: 'globe',
          onClick: () => openTranslateDialog(text, doc, clipPage, ctx.onToast, ctx.onOpenLocalModelSettings),
        },
        {
          label: 'Add as a tag',
          iconName: 'tag',
          onClick: () => {
            const cleanTag = text.slice(0, 36);
            if (!doc.tags.includes(cleanTag)) doc.tags.push(cleanTag);
            ctx.onMutateDoc(doc, [cleanTag]);
            refreshRightMetadataInPlace();
          },
        },
        {
          label: 'Use as BibTeX Sniffer search terms',
          iconName: 'sniffer',
          onClick: () => ctx.onOpenSniffer(doc, text),
        },
        { kind: 'separator' },
        {
          label: 'Use as paper Title',
          onClick: () => {
            doc.title = text.replace(/\s+/g, ' ');
            ctx.onMutateDoc(doc);
            refreshRightMetadataInPlace();
          },
        },
        {
          label: 'Use as paper Authors',
          onClick: () => {
            doc.authors_display = text.replace(/\s+/g, ' ');
            ctx.onMutateDoc(doc);
            refreshRightMetadataInPlace();
          },
        },
        {
          label: 'Use as paper Year',
          onClick: () => {
            const ym = text.match(/\b(19|20)\d{2}\b/);
            if (ym) doc.year = Number(ym[0]);
            ctx.onMutateDoc(doc);
            refreshRightMetadataInPlace();
          },
        },
        {
          label: 'Use as paper Abstract override',
          onClick: () => {
            doc.abstract_text = text;
            ctx.onMutateDoc(doc);
            refreshRightMetadataInPlace();
          },
        },
      ]);
    });
  }
}
