// Clean-Sheet Qiqqa PDFReadingControl + EPUB 2/3 Reader (v0.8.0 Multi-Persona Hardened):
// - True Dynamic Fit-Width & Fit-Page with ResizeObserver live reflow across any monitor or split pane
// - Full pdfjs-dist v6.5.438 calibrated TextLayer (--total-scale-factor, --font-height, --scale-x, .endOfContent)
// - Dual-Tier Local CPU OCR (Windows 10/11 Native OcrEngine + WASM Apache-2.0 tesseract.js) for scanned PDFs
// - 12 Semantic Highlight Colours + Custom Hex + Eraser + Multi-Page Range Selection + Matrix/QCE Linking
// - Persisted High-DPI Freehand Stylus Ink (extra.inkStrokes) with Undo (Ctrl+Z)
// - Visual On-Page Search Highlighting (Ctrl+F) with Match-by-Match Next/Prev (Enter / Shift+Enter)
// - Immediate Keyboard Navigation (Space, PageDown/Up, Arrows, Home/End, W, F, Ctrl+0, Alt+Left/Right, Esc)
// - Honest Bibliographic Reference Stage for citation-only Vanilla/Crossref records (zero hallucinated PDFs!)
//
// renderQiqqaReaderView builds a ReaderSession for one render and hands it to the qiqqa_reader_* modules:
// layout (markup), sidebar, nav, search, ocr, loader (PDF stream), tools, menus and keyboard.

import { ensureBrowserPdfBytes } from './browser_library_store';
import { measuredPdfPages, pdfRevision, UNAVAILABLE_PDF } from './pdf_file_details';
import { clearPendingEvidence, discardSupersededEvidence, evidenceTarget } from './reader_evidence';
import { openExternal } from './open_external';
import { isTauriRuntime, type DocRecord } from './bridge';
import type { EpubChapterPayload } from './epub_reader';
import { ensureDocExtraNormalized } from './qiqqa_widgets';
import { loadAppearanceSettings } from './theme_and_layout';
import { localYmd } from './date_local';
import { applySafeEpubHighlights } from './qiqqa_reader_epub';
import { wireStageLevelInteractions } from './qiqqa_reader_interactions';
import { wireReaderKeyboard } from './qiqqa_reader_keyboard';
import { mountReaderLayout } from './qiqqa_reader_layout';
import { cleanupStageObservers, mountPdfStream, showMissingPdfPage } from './qiqqa_reader_loader';
import { wireCompanionAndMiscMenu, wireSplitControls, wireToolbarMenus } from './qiqqa_reader_menus';
import { refreshRightMetadataInPlace, wirePageNavigation, wireRulerAndMinimap } from './qiqqa_reader_nav';
import { wireOcrButton } from './qiqqa_reader_ocr';
import { updateSearchUiInPlace, wireSearchBox } from './qiqqa_reader_search';
import { buildReaderLeftSidebar, wireLeftSidebarLinks } from './qiqqa_reader_sidebar';
import { mountReaderSidePanel } from './reader_side_panel';
import { wireSubToolbarInPlace, wireToolButtons, wireZoomButtons } from './qiqqa_reader_tools';
import type { QiqqaReaderCtx, ReaderSession } from './qiqqa_reader_types';
import { wireReaderCopyProvenance } from './reader_copy';
import { attachReadAloud } from './reader_tts';

export {
  createDefaultPdfReaderTabState,
  type PdfReaderTabState,
  type QiqqaReaderCtx,
  type StageCleanupGroup,
} from './qiqqa_reader_types';
import { doiUrl } from './doi_url';

function hasGenuineOrSeedPdf(doc: DocRecord): boolean {
  if (doc.doc_kind !== 'pdf') return false;
  if (doc.localPdfBytes && doc.localPdfBytes.byteLength > 0) return true;
  if (isTauriRuntime() && doc.content_blake3) return true;
  // Built-in Folio Studio demonstration papers use deterministic IDs 'doc-*'
  if (doc.id.startsWith('doc-')) return true;
  return false;
}

export function renderQiqqaReaderView(container: HTMLElement, ctx: QiqqaReaderCtx) {
  document.getElementById('qiqqa-row-hover-popup')?.remove();
  document.getElementById('reader-portal-pop')?.remove();
  cleanupStageObservers(container);

  const prevActiveEl = document.activeElement as HTMLElement | null;
  const wasSearchFocused = Boolean(prevActiveEl && container.contains(prevActiveEl) && prevActiveEl.id === 'pr-pdf-search');
  const prevSearchCaret =
    wasSearchFocused && prevActiveEl instanceof HTMLInputElement
      ? [prevActiveEl.selectionStart ?? prevActiveEl.value.length, prevActiveEl.selectionEnd ?? prevActiveEl.value.length]
      : null;

  const { doc, rState: rs } = ctx;
  if (doc.browserStoredPdf && !doc.localPdfBytes) {
    // Browser build: the PDF is in this browser's storage; read it, then draw the reader.
    const openingRevision = pdfRevision(ctx.libraryId, doc);
    const opening = document.createElement('p');
    opening.textContent = 'Opening the PDF saved in this browser…';
    container.replaceChildren(opening);
    void ensureBrowserPdfBytes(doc).then((r) => {
      if (!opening.isConnected) return;
      // A missed promotion changed the document in place. Rebuild the
      // host callbacks too, so the next save checks the newly displayed file.
      if (r.ok && openingRevision !== pdfRevision(ctx.libraryId, doc)) ctx.onRerender();
      else if (r.ok) renderQiqqaReaderView(container, ctx);
      else if (r.missing)
        container.textContent = 'This browser no longer has the PDF for this record (its storage may have been cleared). Attach the file again.';
      else container.textContent = `This browser could not read the saved PDF (${r.reason}). Reload the page to try again; the file has not been deleted.`;
    });
    return;
  }
  const source = evidenceTarget(ctx.libraryId, doc);
  discardSupersededEvidence(source);
  if (rs.requestedPdfId && source.pdfId !== rs.requestedPdfId) {
    clearPendingEvidence(source);
    const warning = document.createElement('p');
    warning.setAttribute('role', 'status');
    warning.textContent = UNAVAILABLE_PDF;
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'aug-small-btn';
    open.textContent = 'Open current PDF';
    open.addEventListener('click', () => {
      rs.requestedPdfId = undefined;
      rs.page = 1;
      renderQiqqaReaderView(container, ctx);
    });
    container.replaceChildren(warning, open);
    return;
  }
  const revision = pdfRevision(ctx.libraryId, doc);
  if (rs.browserPdfRevision !== revision) {
    if (rs.browserPdfRevision && !rs.requestedPdfId) rs.page = rs.secondaryPage = 1;
    rs.browserPdfRevision = revision;
    rs.browserPdfPages = undefined;
    rs.inPdfHits = [];
    rs.inPdfActiveIdx = 0;
    rs.inPdfQuery = '';
    rs.marginCrop = null;
    rs.detectedScannedPdf = false;
    rs.sidePanel = undefined;
    rs.activePortalIdx = 0;
    rs.pageInkStrokes = {};
    rs.bookmarks = {};
    rs.visitedHistory = [];
    rs.visitedCursor = 0;
  }
  rs.requestedPdfId = undefined;
  if (!doc.portals[rs.activePortalIdx]) rs.activePortalIdx = 0;
  if (rs.continuousScroll === undefined) rs.continuousScroll = true;
  if (!rs.fitMode) rs.fitMode = 'width';
  if (!rs.secondaryFitMode) rs.secondaryFitMode = 'width';
  if (!rs.inlineSplitMode) rs.inlineSplitMode = 'none';
  if (!rs.inlineSplitRatio) rs.inlineSplitRatio = 0.52;
  if (!rs.secondaryPage) rs.secondaryPage = Math.max(1, doc.page_or_spine_cnt || 1);
  if (!rs.secondaryScale) rs.secondaryScale = 1.0;
  if (rs.boxColorIdx === undefined) rs.boxColorIdx = 4;
  if (!Array.isArray(rs.visitedHistory) || rs.visitedHistory.length === 0) rs.visitedHistory = [rs.page || 1];
  if (rs.visitedCursor === undefined) rs.visitedCursor = rs.visitedHistory.length - 1;
  if (rs.inPdfActiveIdx === undefined) rs.inPdfActiveIdx = 0;
  if (!rs.markupStyle) rs.markupStyle = 'highlight';
  if (!rs.boxStyle) rs.boxStyle = 'box';
  if (rs.spreadCoverAlone === undefined) rs.spreadCoverAlone = false;
  if (rs.marginCrop === undefined || (rs.marginCrop && rs.marginCropDocId !== doc.id)) rs.marginCrop = null;
  if (rs.syncScroll === undefined) rs.syncScroll = false;
  if (rs.hoverPortals === undefined) rs.hoverPortals = true;

  const extra = ensureDocExtraNormalized(ctx.getExtra(doc));
  // Migrate any legacy volatile strokes into persistent extra.inkStrokes
  if (rs.pageInkStrokes && Object.keys(rs.pageInkStrokes).length > 0) {
    extra.inkStrokes = extra.inkStrokes ?? {};
    for (const [k, strokes] of Object.entries(rs.pageInkStrokes)) {
      const pNum = Number(k);
      if (strokes.length > 0 && (!extra.inkStrokes[pNum] || extra.inkStrokes[pNum].length === 0)) {
        extra.inkStrokes[pNum] = strokes;
      }
    }
    rs.pageInkStrokes = {};
  }
  extra.dateLastRead = localYmd();

  const isEpub = doc.doc_kind.startsWith('epub');
  const hasPdfPayload = hasGenuineOrSeedPdf(doc);
  const epubChapters: EpubChapterPayload[] =
    isEpub && doc.epubChapters && doc.epubChapters.length > 0
      ? doc.epubChapters
      : isEpub
        ? [
            {
              spine_index: 0,
              href: 'ch01.xhtml',
              title: doc.title,
              plain_text: `${doc.abstract_text}\n\nReflowable EPUB 2/3 chapter rendered with durable EPUB CFI 1.1 anchoring and 12-colour persistent highlights.`,
              cfi_prefix: '/6/2!',
            },
          ]
        : [];

  const measured = revision ? measuredPdfPages(doc) : undefined;
  if (measured && showMissingPdfPage(container, ctx)) return;
  const totalPages = isEpub ? Math.max(1, epubChapters.length) : Math.max(1, measured ?? (doc.page_or_spine_cnt || 1));
  // A newly promoted PDF can have a one-page estimate. Preserve a requested
  // annotation page until PDF.js has read the real page tree.
  const limit = revision && !measured ? Infinity : totalPages;
  rs.page = Math.min(limit, Math.max(1, rs.page));
  rs.secondaryPage = Math.min(limit, Math.max(1, rs.secondaryPage));
  if (isEpub) {
    rs.epubChapterIdx = Math.min(epubChapters.length - 1, Math.max(0, rs.epubChapterIdx));
  }

  const appAppearance = loadAppearanceSettings();

  const rv: ReaderSession = {
    source,
    container,
    ctx,
    doc,
    rs,
    extra,
    isEpub,
    hasPdfPayload,
    epubChapters,
    appAppearance,
    totalPages,
    loadedPdfProxy: null,
    primaryViewportCtrl: null,
    secondaryViewportCtrl: null,
    zeroTextPages: new Set<number>(),
    readerRightVisibleTabs: ['properties', 'annotations', 'preview'],
  };

  mountReaderLayout(rv, buildReaderLeftSidebar(rv));

  if (isEpub) {
    const epubEl = container.querySelector<HTMLElement>('#pr-epub-host');
    if (epubEl) {
      applySafeEpubHighlights(
        epubEl,
        extra.highlights ?? [],
        rs.epubChapterIdx + 1,
        ctx,
        extra,
        () => refreshRightMetadataInPlace(rv)
      );
    }
  }

  // Wire Vanilla Reference Stage buttons if citation-only record
  if (!isEpub && !hasPdfPayload) {
    container.querySelector('#pr-vanilla-doi')?.addEventListener('click', () => {
      if (doc.doi) {
        void openExternal(doiUrl(doc.doi));
      } else {
        ctx.onOpenWebSearch(doc.title, 'scholar');
      }
    });
    container.querySelector('#pr-vanilla-attach')?.addEventListener('click', () => {
      ctx.onAttachFileToVanilla?.(doc);
    });
    container.querySelector('#pr-vanilla-sniffer')?.addEventListener('click', () => {
      ctx.onOpenSniffer(doc);
    });
  }

  refreshRightMetadataInPlace(rv);

  wireRulerAndMinimap(rv);

  // Mount Continuous Lazy PDF.js Stream + Live ResizeObserver + Local OCR Banner
  if (!isEpub && hasPdfPayload) mountPdfStream(rv);

  updateSearchUiInPlace(rv, false);

  wireToolButtons(rv);
  wireZoomButtons(rv);
  wireOcrButton(rv);
  wireSubToolbarInPlace(rv);
  wireSplitControls(rv);
  wireToolbarMenus(rv);
  wirePageNavigation(rv);
  wireCompanionAndMiscMenu(rv);
  wireSearchBox(rv);
  wireLeftSidebarLinks(rv);
  mountReaderSidePanel(rv);

  // Wire Hand Drag-to-Pan, Smooth In-Place Ctrl+Wheel Zoom, Multi-Page Text Highlighting, & EPUB Selection
  wireStageLevelInteractions(
    container,
    ctx,
    extra,
    isEpub,
    () => refreshRightMetadataInPlace(rv),
    () => rv.primaryViewportCtrl?.rescaleInPlace()
  );

  wireReaderKeyboard(rv);
  wireReaderCopyProvenance(rv);
  attachReadAloud(rv);

  // Restore search focus OR automatically focus #pr-stage so keyboard shortcuts & scrolling work immediately!
  window.requestAnimationFrame(() => {
    if (wasSearchFocused) {
      const nextSearch = container.querySelector<HTMLInputElement>('#pr-pdf-search');
      if (nextSearch) {
        nextSearch.focus({ preventScroll: true });
        if (prevSearchCaret) nextSearch.setSelectionRange(prevSearchCaret[0], prevSearchCaret[1]);
      }
      return;
    }
    const active = document.activeElement;
    if (!active || active === document.body || !document.querySelector('.qiqqa-modal-backdrop, .q-drawer-backdrop')) {
      if (!active || active === document.body) {
        container.querySelector<HTMLElement>('#pr-stage')?.focus({ preventScroll: true });
      }
    }
  });
}
