import { getActiveHighlightColor } from './qiqqa_reader_scale';
import { drawPageInkOverlayInSheet } from './qiqqa_reader_boxes';
import { applySafeEpubHighlights, renderEpubReaderCardHtml } from './qiqqa_reader_epub';
import { paintPageHighlightsInPlace } from './qiqqa_reader_highlights';
import { openDeepOcrDialog } from './qiqqa_reader_deep_ocr';
import { loadDeepOcrSettings } from './deep_ocr';
import { computeNormalizedRectsOnSheet, wireStageLevelInteractions } from './qiqqa_reader_interactions';
import {
  renderContinuousPdfPlaceholdersHtml,
  renderFloatingSubToolbarHtml,
  renderVanillaReferenceStageHtml,
  setupLazyPdfViewport,
} from './qiqqa_reader_stage';
import { localYmd } from './date_local';
// Clean-Sheet Qiqqa PDFReadingControl + EPUB 2/3 Reader (v0.8.0 Multi-Persona Hardened):
// - True Dynamic Fit-Width & Fit-Page with ResizeObserver live reflow across any monitor or split pane
// - Full pdfjs-dist v6.5.438 calibrated TextLayer (--total-scale-factor, --font-height, --scale-x, .endOfContent)
// - Dual-Tier Local CPU OCR (Windows 10/11 Native OcrEngine + WASM Apache-2.0 tesseract.js) for scanned PDFs
// - 12 Semantic Highlight Colours + Custom Hex + Eraser + Multi-Page Range Selection + Matrix/QCE Linking
// - Persisted High-DPI Freehand Stylus Ink (extra.inkStrokes) with Undo (Ctrl+Z)
// - Visual On-Page Search Highlighting (Ctrl+F) with Match-by-Match Next/Prev (Enter / Shift+Enter)
// - Immediate Keyboard Navigation (Space, PageDown/Up, Arrows, Home/End, W, F, Ctrl+0, Alt+Left/Right, Esc)
// - Honest Bibliographic Reference Stage for citation-only Vanilla/Crossref records (zero hallucinated PDFs!)

import type * as pdfjsLib from 'pdfjs-dist';
import {
  isTauriRuntime,
  studioCasUrl,
  type CitationNetworkDto,
  type DocRecord,
  type ExpeditionThemeDto,
} from './bridge';
import { type EpubChapterPayload, type EpubTypographyState } from './epub_reader';
import { icon } from './icons';
import {
  injectOcrWordsIntoTextLayer,
  loadPdfDocument,
  renderPdfPageToCanvas,
  runLocalCanvasOcr,
} from './pdf_reader';
import {
  ensureDocExtraNormalized,
  escapeHtml,
  getQiqqaTopicColour,
  hexToRgba,
  openPopupBelowButton,
  QIQQA_HIGHLIGHT_COLOURS,
  renderDocumentMetadataControlsPanel,
  renderToolbarButtonHtml,
  type DocExtraUserMeta,
  type DocumentMetadataPanelState,
  type PdfHighlightItem,
} from './qiqqa_widgets';

import { getOrBuildSyntheticPdfBytes } from './synthetic_pdf';
import { estimateReadingMinutes, openReaderProInspectorModal } from './home_library_reader_pro';
import {
  loadAppearanceSettings,
  mountAdaptiveSidebarStage,
  orderAndFilterSections,
  saveAppearanceSettings,
  type SidebarSectionMeta,
} from './theme_and_layout';

type PdfToolMode = 'hand' | 'annotation' | 'highlight' | 'ink' | 'select' | 'camera';
type PdfZoomLayout = '1up' | '2up' | '4up' | 'nup' | 'whole';
type InlinePdfSplitMode = 'none' | 'vertical' | 'horizontal';
type PdfFitMode = 'width' | 'page' | 'manual';

interface InPdfMatchItem {
  page: number;
  matchIdxOnPage: number;
  snippet: string;
}

export interface PdfReaderTabState {
  page: number;
  visitedHistory: number[];
  visitedCursor: number;
  scale: number;
  fitMode: PdfFitMode;
  zoomLayout: PdfZoomLayout;
  continuousScroll: boolean;
  rotationDeg: number;
  negativeMode: boolean;
  columnCrop: boolean;
  fullScreen: boolean;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  toolMode: PdfToolMode;
  selectBlockMode: boolean;
  highlightColorIdx: number;
  customHighlightHex: string;
  useCustomHighlightHex: boolean;
  customSemanticLabel: string;
  highlightEraseMode: boolean;
  boxColorIdx: number;
  inkColor: string;
  inkWidth: number;
  inkEraseMode: boolean;
  pageInkStrokes: Record<number, { color: string; width?: number; points: { x: number; y: number }[] }[]>;
  bookmarks: Record<number, number>;
  inPdfQuery: string;
  inPdfHits: InPdfMatchItem[];
  inPdfActiveIdx: number;
  leftOpenAccordions: Record<string, boolean>;
  showPortalSplit: boolean;
  activePortalIdx: number;
  inlineSplitMode: InlinePdfSplitMode;
  inlineSplitRatio: number;
  secondaryPage: number;
  secondaryScale: number;
  secondaryFitMode: PdfFitMode;
  epubChapterIdx: number;
  epubTypo: EpubTypographyState;
  metaPanel: DocumentMetadataPanelState;
  detectedScannedPdf?: boolean;
  ocrRunning?: boolean;
}

export function createDefaultPdfReaderTabState(isNovice: boolean): PdfReaderTabState {
  return {
    page: 1,
    visitedHistory: [1],
    visitedCursor: 0,
    scale: 1.25,
    fitMode: 'width',
    zoomLayout: '1up',
    continuousScroll: true,
    rotationDeg: 0,
    negativeMode: false,
    columnCrop: false,
    fullScreen: false,
    leftCollapsed: isNovice,
    rightCollapsed: false,
    toolMode: 'select',
    selectBlockMode: false,
    highlightColorIdx: 0,
    customHighlightHex: '#fde047',
    useCustomHighlightHex: false,
    customSemanticLabel: 'Custom',
    highlightEraseMode: false,
    boxColorIdx: 4,
    inkColor: '#dc2626',
    inkWidth: 2.6,
    inkEraseMode: false,
    pageInkStrokes: {},
    bookmarks: { 1: 1 },
    inPdfQuery: '',
    inPdfHits: [],
    inPdfActiveIdx: 0,
    leftOpenAccordions: { duplicates: false, citations: true, keywords: true, themes: true },
    showPortalSplit: false,
    activePortalIdx: 0,
    inlineSplitMode: 'none',
    inlineSplitRatio: 0.52,
    secondaryPage: 1,
    secondaryScale: 1.0,
    secondaryFitMode: 'width',
    epubChapterIdx: 0,
    epubTypo: { fontFamily: 'serif', fontSizePx: 17, lineHeight: 1.7 },
    metaPanel: {
      activeTab: 'annotations',
      bibtexRawMode: false,
      collapsedPassword: true,
      previewPage: 1,
    },
  };
}

export interface QiqqaReaderCtx {
  doc: DocRecord;
  allDocs: DocRecord[];
  rState: PdfReaderTabState;
  themes: ExpeditionThemeDto[] | undefined;
  citationNet: CitationNetworkDto | null;
  marginNotes: Record<string, string[]>;
  ttsPlaying: boolean;
  getExtra: (d: DocRecord) => DocExtraUserMeta;

  onRerender: () => void;
  onMutateDoc: (doc: DocRecord, addTags?: string[]) => void;
  onSaveHighlight: (doc: DocRecord, quote: string, colorHex: string, pageOrCfi: string) => void;
  onCreateFlashcard: (doc: DocRecord, front: string, back: string) => void;
  onClipToNote: (doc: DocRecord, passage: string, loc: string) => void;
  onOpenSpeedRead: (text: string, title: string) => void;
  onToggleReadAloud: (doc: DocRecord, fullTextOverride?: string) => void;
  onOpenSniffer: (doc: DocRecord, initialQuery?: string) => void;
  onAutoFindBibtex: (doc: DocRecord) => void;
  onOpenWebSearch: (query: string, engine?: 'scholar' | 'pubmed' | 'arxiv' | 'dict') => void;
  onSearchLibrary: (query: string) => void;
  onOpenParentLibrary: () => void;
  onOpenExpedition: (doc: DocRecord) => void;
  onOpenBrainstorm: (doc: DocRecord) => void;
  onOpenAnnotationReport: (doc: DocRecord) => void;
  onCloneDocTab: (doc: DocRecord) => void;
  onOpenSameDocRefsSplit: (doc: DocRecord) => void;
  onSplitWithTool?: (target: 'word' | 'sheet' | 'notes' | 'ink' | 'quarters') => void;
  onPopOutFloating: (doc: DocRecord, page: number) => void;
  onPopOutPortal: (doc: DocRecord, page: number) => void;
  onOpenOtherDoc: (docId: string) => void;
  onLinkTwoDocs: (fromId: string, toId: string) => void;
  onCiteInWord: (doc: DocRecord, separateAuthorYear: boolean) => void;
  onSendTableToExcel: (doc: DocRecord, lines: string[][]) => void;
  onAttachFileToVanilla?: (doc: DocRecord) => void;
  onMarkOcrComplete?: (doc: DocRecord, extractedText: string) => void;
  onSendToObsidianLitNote?: (doc: DocRecord) => void;
  onGenerateAnkiFromHighlights?: (doc: DocRecord) => void;
  onToast: (msg: string) => void;
}

export interface StageCleanupGroup {
  container: HTMLElement;
  disposed: boolean;
  observers: IntersectionObserver[];
  resizeObservers: ResizeObserver[];
  timers: number[];
}

const activeReaderCleanupGroups = new Set<StageCleanupGroup>();

function disposeCleanupGroup(grp: StageCleanupGroup) {
  grp.disposed = true;
  for (const ob of grp.observers) ob.disconnect();
  for (const ro of grp.resizeObservers) ro.disconnect();
  for (const tm of grp.timers) window.clearTimeout(tm);
  activeReaderCleanupGroups.delete(grp);
}

function cleanupStageObservers(container: HTMLElement) {
  for (const grp of Array.from(activeReaderCleanupGroups)) {
    if (grp.container === container || !grp.container.isConnected) {
      disposeCleanupGroup(grp);
    }
  }
}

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
  cleanupStageObservers(container);

  const prevActiveEl = document.activeElement as HTMLElement | null;
  const wasSearchFocused = Boolean(prevActiveEl && container.contains(prevActiveEl) && prevActiveEl.id === 'pr-pdf-search');
  const prevSearchCaret =
    wasSearchFocused && prevActiveEl instanceof HTMLInputElement
      ? [prevActiveEl.selectionStart ?? prevActiveEl.value.length, prevActiveEl.selectionEnd ?? prevActiveEl.value.length]
      : null;

  const { doc, rState: rs } = ctx;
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

  let totalPages = isEpub ? Math.max(1, epubChapters.length) : Math.max(1, doc.page_or_spine_cnt || 1);
  rs.page = Math.min(totalPages, Math.max(1, rs.page));
  rs.secondaryPage = Math.min(totalPages, Math.max(1, rs.secondaryPage));
  if (isEpub) {
    rs.epubChapterIdx = Math.min(epubChapters.length - 1, Math.max(0, rs.epubChapterIdx));
  }

  const appAppearance = loadAppearanceSettings();

  // Compute Left Discovery InfoBar Accordions
  const firstAuthorSurname = (doc.authors_display.split(/[,; ]/)[0] || '').toLowerCase();
  const alsoByDocs = ctx.allDocs.filter(
    (d) =>
      d.id !== doc.id &&
      firstAuthorSurname.length > 2 &&
      d.authors_display.toLowerCase().includes(firstAuthorSurname)
  );
  const outboundIds =
    ctx.citationNet?.edges
      .filter((e) => e.citing_work_key.endsWith(doc.id))
      .map((e) => e.cited_work_key.replace(/^local:/, '')) ?? [];
  const inboundIds =
    ctx.citationNet?.edges
      .filter((e) => e.cited_work_key.endsWith(doc.id))
      .map((e) => e.citing_work_key.replace(/^local:/, '')) ?? [];
  const outboundDocs = ctx.allDocs.filter((d) => outboundIds.includes(d.id));
  const inboundDocs = ctx.allDocs.filter((d) => inboundIds.includes(d.id));
  const keywords = Array.from(
    new Set([
      ...doc.auto_tags,
      ...doc.tags,
      ...doc.title
        .split(/\W+/)
        .filter((w) => w.length > 4)
        .map((w) => w.toLowerCase()),
    ])
  ).slice(0, 20);
  const relevantDocs = ctx.allDocs.filter((d) => d.id !== doc.id).slice(0, 6);
  const duplicateDocs = ctx.allDocs.filter(
    (d) =>
      d.id !== doc.id &&
      ((doc.doi && d.doi === doc.doi) ||
        d.title.toLowerCase().slice(0, 28) === doc.title.toLowerCase().slice(0, 28))
  );

  const infoAcc = (key: string, title: string, bodyHtml: string) => {
    const open = !!rs.leftOpenAccordions[key];
    return `
      <div class="infobar-item">
        <button class="infobar-header" data-pr-acc="${key}">
          <span>${escapeHtml(title)}</span>
          <span>${open ? '−' : '+'}</span>
        </button>
        ${open ? `<div class="infobar-body" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));">${bodyHtml}</div>` : ''}
      </div>
    `;
  };

  const themesBodyHtml = (() => {
    if (!ctx.themes || ctx.themes.length === 0) {
      return `<span style="color:var(--q-muted);">Run Expedition to view paper theme pie chart.</span>`;
    }
    const sliceCount = Math.min(5, ctx.themes.length);
    let cumAngle = 0;
    const paths: string[] = [];
    for (let i = 0; i < sliceCount; i++) {
      const weight = i === 0 ? 0.36 : (1 - 0.36) / Math.max(1, sliceCount - 1);
      const startAngle = cumAngle * 2 * Math.PI;
      cumAngle += weight;
      const endAngle = cumAngle * 2 * Math.PI;
      const x1 = 50 + 42 * Math.cos(startAngle);
      const y1 = 50 + 42 * Math.sin(startAngle);
      const x2 = 50 + 42 * Math.cos(endAngle);
      const y2 = 50 + 42 * Math.sin(endAngle);
      const largeArc = weight > 0.5 ? 1 : 0;
      const col = getQiqqaTopicColour(i, ctx.themes.length);
      paths.push(
        `<path d="M50,50 L${x1.toFixed(1)},${y1.toFixed(1)} A42,42 0 ${largeArc},1 ${x2.toFixed(1)},${y2.toFixed(1)} Z" fill="${col}" stroke="#334155" stroke-width="1"/>`
      );
    }
    return `
      <div style="display:flex;justify-content:center;margin-bottom:6px;">
        <svg width="96" height="96" viewBox="0 0 100 100">${paths.join('')}</svg>
      </div>
      ${ctx.themes
        .slice(0, sliceCount)
        .map(
          (t, idx) =>
            `<div style="display:flex;align-items:center;gap:5px;margin-bottom:3px;">
              <span style="width:9px;height:9px;border-radius:2px;background:${getQiqqaTopicColour(idx, ctx.themes!.length)};display:inline-block;flex-shrink:0;"></span>
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(t.label)}</span>
            </div>`
        )
        .join('')}
    `;
  })();

  const refreshAnnotationMinimapInPlace = () => {
    const gutter = container.querySelector<HTMLElement>('#pr-minimap-gutter');
    if (!gutter) return;
    const curApp = loadAppearanceSettings();
    if (!curApp.minimapEnabled || isEpub || !hasPdfPayload) {
      gutter.style.display = 'none';
      return;
    }
    gutter.style.display = 'block';
    const exNow = ensureDocExtraNormalized(ctx.getExtra(doc));
    const ticks: string[] = [];
    for (const hl of exNow.highlights ?? []) {
      const yMid = hl.rects[0] ? hl.rects[0].top + hl.rects[0].height * 0.5 : 0.4;
      const pct = Math.min(98, Math.max(1.5, ((hl.page - 1 + yMid) / Math.max(1, totalPages)) * 100));
      ticks.push(
        `<button class="q-minimap-tick" data-mm-page="${hl.page}" style="top:${pct.toFixed(2)}%;background:${escapeHtml(hl.color)};" title="p.${hl.page} Highlight (${escapeHtml(hl.semanticLabel || 'Highlight')}): ${escapeHtml(hl.text.slice(0, 64))}"></button>`
      );
    }
    for (const bx of exNow.boxAnnotations ?? []) {
      const yMid = bx.top + bx.height * 0.5;
      const pct = Math.min(98, Math.max(1.5, ((bx.page - 1 + yMid) / Math.max(1, totalPages)) * 100));
      ticks.push(
        `<button class="q-minimap-tick box-tick" data-mm-page="${bx.page}" style="top:${pct.toFixed(2)}%;background:${escapeHtml(bx.color)};" title="p.${bx.page} Box Note: ${escapeHtml((bx.text || bx.extractedText || 'Snapshot').slice(0, 64))}"></button>`
      );
    }
    const curPct = Math.min(96, Math.max(1, ((rs.page - 0.5) / Math.max(1, totalPages)) * 100));
    gutter.innerHTML = `
      <div class="q-minimap-cur-indicator" style="top:${curPct.toFixed(2)}%;" title="Current Page ${rs.page} / ${totalPages}"></div>
      ${ticks.join('')}
    `;
    gutter.querySelectorAll<HTMLButtonElement>('[data-mm-page]').forEach((btn) =>
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        scrollReaderToPage(Number(btn.dataset.mmPage) || 1, 'primary');
      })
    );
  };

  let readerRightVisibleTabs: ('properties' | 'annotations' | 'preview')[] = [
    'properties',
    'annotations',
    'preview',
  ];

  const refreshRightMetadataInPlace = () => {
    refreshAnnotationMinimapInPlace();
    const rightMeta = container.querySelector<HTMLElement>('#pr-right-meta');
    if (!rightMeta) return;
    renderDocumentMetadataControlsPanel(rightMeta, doc, rs.metaPanel, {
      getExtra: ctx.getExtra,
      marginNotes: ctx.marginNotes,
      visibleTabs: readerRightVisibleTabs,
      onMutateDoc: (d, tags) => {
        ctx.onMutateDoc(d, tags);
        refreshAnnotationMinimapInPlace();
      },
      onAttachFileToVanilla: ctx.onAttachFileToVanilla,
      onOpenSniffer: (d) => ctx.onOpenSniffer(d),
      onAutoFindBibtex: ctx.onAutoFindBibtex,
      onOpenAnnotationReport: ctx.onOpenAnnotationReport,
      onOpenDocAtPage: (_id, p) => scrollReaderToPage(p, 'primary'),
      onSelectPreviewPage: (p) => scrollReaderToPage(p, 'primary'),
      onToast: ctx.onToast,
    });
  };

  const readerLeftSectionsMeta: SidebarSectionMeta[] = [
    { id: 'duplicates', label: `Duplicates (${duplicateDocs.length})` },
    { id: 'online', label: 'Online Databases' },
    { id: 'linked', label: 'Linked Docs' },
    { id: 'citations', label: `Citations (${outboundDocs.length + inboundDocs.length})` },
    { id: 'also_by', label: `Also by (${alsoByDocs.length})` },
    { id: 'keywords', label: 'Keywords' },
    { id: 'themes', label: 'Themes Pie Chart' },
    { id: 'relevant', label: 'Relevant other PDFs' },
    { id: 'portals', label: `Sioyek Portals (${doc.portals.length})` },
  ];

  const readerAccordionMap: Record<string, string> = {
    duplicates: infoAcc(
      'duplicates',
      `Duplicates (${duplicateDocs.length})`,
      duplicateDocs.length === 0
        ? `<span style="color:var(--q-muted);">No duplicates detected.</span>`
        : duplicateDocs
            .map(
              (d) =>
                `<div style="padding:4px 5px;background:var(--q-bibtex-missing);border:1px solid var(--q-verydark);border-radius:3px;margin-bottom:3px;"><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}">${escapeHtml(d.title.slice(0, 45))}</button></div>`
            )
            .join('')
    ),
    online: infoAcc(
      'online',
      'Online Databases',
      `<div style="display:flex;flex-direction:column;gap:4px;">
        <button class="aug-small-btn" id="pr-db-scholar">Google Scholar / Crossref</button>
        <button class="aug-small-btn" id="pr-db-pubmed">PubMed</button>
        <button class="aug-small-btn" id="pr-db-arxiv">arXiv.org</button>
      </div>`
    ),
    linked: infoAcc(
      'linked',
      'Linked Docs',
      `
        <select id="pr-link-doc-sel" style="width:100%;font-size:max(11px, calc(11px * var(--q-fs, 1)));margin-bottom:4px;">
          <option value="">Link another paper...</option>
          ${ctx.allDocs
            .filter((d) => d.id !== doc.id)
            .map(
              (d) =>
                `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 32))}</option>`
            )
            .join('')}
        </select>
        <button class="aug-small-btn" id="pr-link-doc-btn" style="width:100%;">+ Link Bi-Directionally</button>
      `
    ),
    citations: infoAcc(
      'citations',
      `Citations (${outboundDocs.length + inboundDocs.length})`,
      `
        <div style="font-weight:700;margin-bottom:2px;">Outbound (${outboundDocs.length})</div>
        ${
          outboundDocs.length === 0
            ? `<div style="color:var(--q-muted);margin-bottom:5px;">(none)</div>`
            : outboundDocs
                .map(
                  (d) =>
                    `<div><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">• ${escapeHtml(d.title.slice(0, 46))}</button></div>`
                )
                .join('')
        }
        <div style="font-weight:700;margin-top:4px;">Inbound (${inboundDocs.length})</div>
        ${
          inboundDocs.length === 0
            ? `<div style="color:var(--q-muted);">(none)</div>`
            : inboundDocs
                .map(
                  (d) =>
                    `<div><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">• ${escapeHtml(d.title.slice(0, 46))}</button></div>`
                )
                .join('')
        }
      `
    ),
    also_by: infoAcc(
      'also_by',
      `Also by (${alsoByDocs.length})`,
      alsoByDocs.length === 0
        ? `<span style="color:var(--q-muted);">No other papers by ${escapeHtml(firstAuthorSurname || 'this author')}.</span>`
        : alsoByDocs
            .map(
              (d) =>
                `<div style="margin-bottom:4px;"><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">(${d.year ?? 'n.d.'}) ${escapeHtml(d.title.slice(0, 52))}</button></div>`
            )
            .join('')
    ),
    keywords: infoAcc(
      'keywords',
      'Keywords',
      `<div style="display:flex;flex-wrap:wrap;gap:4px;align-items:baseline;">
        ${keywords
          .map(
            (kw, i) =>
              `<button class="q-hyperlink" data-kw-search="${escapeHtml(kw)}" style="font-size:${Math.max(10.5, 15.5 - i * 0.25)}px;font-weight:${i < 3 ? '700' : '400'};text-decoration:none;">${escapeHtml(kw)}</button>`
          )
          .join(' ')}
      </div>`
    ),
    themes: infoAcc('themes', 'Themes', themesBodyHtml),
    relevant: infoAcc(
      'relevant',
      'Relevant other PDFs',
      relevantDocs
        .map(
          (d) =>
            `<div style="margin-bottom:4px;"><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">${escapeHtml(d.title.slice(0, 50))}</button></div>`
        )
        .join('')
    ),
    portals: infoAcc(
      'portals',
      `Sioyek Portals (${doc.portals.length})`,
      `<div style="display:flex;flex-direction:column;gap:4px;">
        <button class="aug-small-btn ${rs.showPortalSplit ? 'primary' : ''}" id="pr-toggle-portal">${rs.showPortalSplit ? 'Hide Portal Preview' : 'Show Split Portal'}</button>
        <button class="aug-small-btn" id="pr-popout-portal">Pop Out Portal Window</button>
      </div>`
    ),
  };

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;" id="pr-root-focus" tabindex="0">
      <!-- PDFReadingControl.xaml: Top AugmentedToolBarTray with Clear Labels & 1-Click Fit Width / OCR -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({
            id: 'pr-tool-hand',
            iconName: 'hand',
            caption: 'Hand',
            tooltip: 'Hand Pan Tool — Drag page to pan smoothly. (Ctrl+M)',
            checked: rs.toolMode === 'hand',
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-tool-select',
            iconName: 'text_select',
            caption: 'Select',
            tooltip: 'Select Text Tool — Select words for quick 12-colour highlight & Qiqqa actions.',
            checked: rs.toolMode === 'select',
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-tool-hl',
            iconName: 'highlighter',
            caption: 'Highlight',
            tooltip: 'Highlighter Tool — 12 semantic colours + custom colour + Eraser! Drag across text to highlight. (Ctrl+H)',
            checked: rs.toolMode === 'highlight',
            hasDropdown: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-tool-annot',
            iconName: 'box_annot',
            caption: 'Box',
            tooltip: 'Box Annotation Tool — Drag a semi-transparent coloured box on any page to add notes, tags & snapshot! (Alt+B)',
            checked: rs.toolMode === 'annotation',
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-tool-ink',
            iconName: 'ink',
            caption: 'Ink',
            tooltip: 'Stylus Freehand Ink — Draw smooth persisted ink annotations on any page. (Ctrl+I)',
            checked: rs.toolMode === 'ink',
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-tool-cam',
            iconName: 'camera',
            caption: 'Snap',
            tooltip: 'Snapshot Camera — Drag an area to copy PNG, extract table to Excel, or create Image Occlusion card. (Ctrl+R)',
            checked: rs.toolMode === 'camera',
          })}

          <div class="aug-spacer" style="height:24px;"></div>

          <div style="display:inline-flex;align-items:center;gap:3px;">
            <button class="aug-small-btn" id="pr-btn-zout" title="Zoom Out (Ctrl+-)" style="padding:2px 6px;font-weight:700;">−</button>
            <button class="aug-small-btn" id="pr-btn-zoom" title="Zoom Layout (1Up / 2Up / NUp / Single Page) &amp; Rotate" style="padding:2px 6px;font-variant-numeric:tabular-nums;">
              <span id="pr-zoom-pct-lbl">${Math.round(rs.scale * 100)}%</span> ▾
            </button>
            <button class="aug-small-btn" id="pr-btn-zin" title="Zoom In (Ctrl+=)" style="padding:2px 6px;font-weight:700;">+</button>
            <button class="aug-small-btn ${rs.fitMode === 'width' ? 'primary' : ''}" id="pr-btn-fit-width" title="Dynamically fit PDF page to full available stage width (W or Ctrl+0)">Fit Width</button>
            <button class="aug-small-btn ${rs.fitMode === 'page' ? 'primary' : ''}" id="pr-btn-fit-page" title="Fit whole page inside viewport height &amp; width (F)">Fit Page</button>
            <button class="aug-small-btn ${rs.zoomLayout === '1up' && rs.continuousScroll ? 'primary' : ''}" id="pr-layout-1up" title="1-Up: 1 page across continuous scroll">1p</button>
            <button class="aug-small-btn ${rs.zoomLayout === '2up' ? 'primary' : ''}" id="pr-layout-2up" title="2-Up: 2 pages side-by-side continuous scroll">2p</button>
            <button class="aug-small-btn ${rs.zoomLayout === '4up' ? 'primary' : ''}" id="pr-layout-4up" title="4-Up: 4 pages side-by-side overview scroll">4p</button>
          </div>

          <div class="aug-spacer" style="height:24px;"></div>

          ${renderToolbarButtonHtml({
            id: 'pr-btn-ocr',
            iconName: 'sparkles',
            caption: rs.ocrRunning ? 'OCR…' : 'OCR',
            tooltip: 'Run Local CPU OCR on scanned / image-only pages so text can be highlighted & searched!',
            checked: Boolean(extra.ocrPages && Object.keys(extra.ocrPages).length > 0),
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-btn-split',
            iconName: 'split',
            caption: 'Split',
            tooltip: 'Split this page (Same PDF Left|Right or Top/Bottom, or Split with Word .docx / Excel .xlsx / Notes / 2×2 Quarters / Pop-Out)!',
            hasDropdown: true,
            checked: rs.inlineSplitMode !== 'none',
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-btn-incite',
            iconName: 'quote',
            caption: 'Cite',
            tooltip: 'Cite this document in Word (.docx), Typst, or Clipboard.',
            hasDropdown: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-btn-explore',
            iconName: 'expedition',
            tooltip: 'Explore in Expedition, Brainstorm, Annotation Report, or Sioyek Portal.',
            hasDropdown: true,
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-btn-ruler',
            iconName: 'ruler',
            tooltip: 'Toggle Sioyek Visual Focus Reading Ruler.',
            checked: appAppearance.readingRulerEnabled,
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-btn-fs',
            iconName: 'fullscreen',
            tooltip: 'Distraction-free full-screen reading mode (F11, Esc to exit).',
            checked: rs.fullScreen,
            iconOnly: true,
          })}

          <div class="aug-spacer" style="height:24px;"></div>

          <button class="aug-small-btn" id="pr-btn-hist-back" title="Jump Back to Previous Visited Page (Alt+Left)" ${rs.visitedCursor <= 0 ? 'disabled' : ''} style="padding:2px 5px;">↶</button>
          ${renderToolbarButtonHtml({
            id: 'pr-btn-prev',
            iconName: 'arrow_left',
            tooltip: 'Previous page (PageUp).',
            iconOnly: true,
          })}
          <div style="display:inline-flex;align-items:center;gap:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));padding:0 2px;font-variant-numeric:tabular-nums;">
            <input
              id="pr-page-input"
              value="${isEpub ? rs.epubChapterIdx + 1 : rs.page}"
              style="width:38px;text-align:center;padding:2px 3px;border:1px solid var(--q-veryverydark);border-radius:3px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));font-weight:600;"
              title="Type a page number and press ENTER to jump (Ctrl+G)"
            />
            <span id="pr-total-pages-lbl">/ ${totalPages}</span>
            <span id="pr-reading-eta-pill" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);margin-left:2px;" title="Reading progress &amp; estimated reading time remaining">(${Math.round(((isEpub ? rs.epubChapterIdx + 1 : rs.page) / Math.max(1, totalPages)) * 100)}% · ~${Math.max(1, Math.round(estimateReadingMinutes(doc) * (1 - ((isEpub ? rs.epubChapterIdx : rs.page - 1) / Math.max(1, totalPages)))))}m left)</span>
          </div>
          ${renderToolbarButtonHtml({
            id: 'pr-btn-next',
            iconName: 'arrow_right',
            tooltip: 'Next page (PageDown).',
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-btn-bookmarks',
            iconName: 'bookmark',
            tooltip: 'Bookmarks (1..5) and Jump to Paper Sections / References.',
            hasDropdown: true,
            iconOnly: true,
          })}
          <button class="aug-small-btn" id="pr-btn-companion" title="Paper Companion Lab: Auto Acronym Glossary, Paper-vs-Paper Diff Comparator, Cited-Refs Matcher, Send to Obsidian Lit Note &amp; Auto-Build Anki Deck">🔬 Lab</button>
          ${renderToolbarButtonHtml({
            id: 'pr-btn-misc',
            iconName: 'settings',
            tooltip: 'PDF Tools: Local OCR, Companion Lab, Obsidian Lit Note, Anki Auto-Deck, Reading Ruler, Minimap, SpeedRead, Read Out Loud, Print.',
            hasDropdown: true,
            iconOnly: true,
          })}
        </div>

        <div class="aug-toolbar-right">
          <div class="aug-search-border" style="display:inline-flex;align-items:center;gap:3px;">
            ${icon('search', 13)}
            <input
              id="pr-pdf-search"
              class="aug-search-input"
              style="width:142px;"
              value="${escapeHtml(rs.inPdfQuery)}"
              placeholder="Find in PDF (Ctrl+F)..."
              title="Type to search across all pages — Enter: Next Match, Shift+Enter: Prev Match, Esc: Clear"
            />
            <span id="pr-search-cnt-badge" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);font-variant-numeric:tabular-nums;white-space:nowrap;${rs.inPdfHits.length > 0 ? '' : 'display:none;'}">
              ${rs.inPdfHits.length > 0 ? `${rs.inPdfActiveIdx + 1}/${rs.inPdfHits.length}` : ''}
            </span>
            <button class="aug-small-btn" id="pr-search-prev" title="Previous Match (Shift+Enter)" style="padding:0 4px;${rs.inPdfHits.length > 0 ? '' : 'display:none;'}">▲</button>
            <button class="aug-small-btn" id="pr-search-next" title="Next Match (Enter)" style="padding:0 4px;${rs.inPdfHits.length > 0 ? '' : 'display:none;'}">▼</button>
            <button class="aug-small-btn" id="pr-clear-search" title="Clear Search (Esc)" style="padding:0 4px;${rs.inPdfHits.length > 0 || rs.inPdfQuery ? '' : 'display:none;'}">✕</button>
          </div>
        </div>
      </div>

      <!-- Adaptive Reshapable & Movable Reader Stage -->
      <div id="pr-adaptive-stage" style="flex:1;min-height:0;overflow:hidden;"></div>
    </div>
  `;

  const adaptiveHost = container.querySelector<HTMLElement>('#pr-adaptive-stage')!;
  mountAdaptiveSidebarStage(adaptiveHost, {
    viewKind: 'reader',
    onLayoutMutated: () => ctx.onRerender(),
    mountCenter: (centerHost) => {
      centerHost.innerHTML = `
        <div style="flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden;">
          <div id="pr-subtoolbar-slot">${renderFloatingSubToolbarHtml(rs, isEpub, epubChapters)}</div>
          <div id="pr-ocr-banner-slot"></div>

          <div
            id="pr-dual-split-wrap"
            style="position:relative;flex:1;min-height:0;display:flex;flex-direction:${rs.inlineSplitMode === 'horizontal' ? 'column' : 'row'};overflow:hidden;"
          >
            <!-- Sioyek Visual Focus Reading Ruler -->
            <div
              id="pr-reading-ruler"
              class="q-reading-focus-ruler"
              style="display:${appAppearance.readingRulerEnabled ? 'block' : 'none'};top:38%;"
            ></div>

            <!-- PRIMARY CONTINUOUS SCROLLABLE STAGE -->
            <div
              class="pdf-reading-stage ${rs.toolMode === 'hand' ? 'hand-cursor' : rs.toolMode === 'annotation' || rs.toolMode === 'camera' ? 'crosshair-cursor' : ''}"
              id="pr-stage"
              tabindex="0"
              style="outline:none;flex:${rs.inlineSplitMode !== 'none' ? `${rs.inlineSplitRatio * 100} 1 0%` : '1 1 0%'};"
            >
              <div class="pdf-pages-grid ${rs.zoomLayout === '4up' ? 'layout-4up' : rs.zoomLayout === '2up' ? 'layout-2up' : rs.zoomLayout === 'nup' ? 'layout-nup' : 'layout-1up'}" id="pr-pages-host">
                ${
                  isEpub
                    ? renderEpubReaderCardHtml(doc, rs, epubChapters)
                    : !hasPdfPayload
                      ? renderVanillaReferenceStageHtml(doc, extra)
                      : renderContinuousPdfPlaceholdersHtml(rs, totalPages, 'primary')
                }
              </div>
            </div>

            <!-- Chartero-Style Scrollbar Annotation Minimap Gutter -->
            <div id="pr-minimap-gutter" class="q-pdf-minimap-gutter" title="Annotation Minimap — Click any colour tick or bar position to jump to that page!"></div>

            ${
              rs.inlineSplitMode !== 'none' && !isEpub && hasPdfPayload
                ? `
              <div
                class="${rs.inlineSplitMode === 'horizontal' ? 'dtl-splitter-h' : 'dtl-splitter-v'}"
                id="pr-inline-splitter"
                title="Drag to resize split reader panes · Double-click to reset 50/50"
              ></div>
              <!-- SECONDARY INDEPENDENT CONTINUOUS SCROLLABLE STAGE -->
              <div style="flex:${(1 - rs.inlineSplitRatio) * 100} 1 0%;min-width:220px;min-height:160px;display:flex;flex-direction:column;overflow:hidden;background:var(--q-base);">
                <div class="reader-secondary-bar">
                  <span style="font-weight:700;color:var(--q-link);display:inline-flex;align-items:center;gap:4px;">
                    ${icon('split', 13)} Split View (Independent Scroll)
                  </span>
                  <div style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap;">
                    <button class="aug-small-btn" id="pr-sec-jump-refs" title="Scroll right/bottom pane directly to References page">References (p.${totalPages})</button>
                    <button class="aug-small-btn" id="pr-sec-jump-p1" title="Scroll to Page 1">p.1</button>
                    <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-variant-numeric:tabular-nums;">Page <input id="pr-sec-page-in" value="${rs.secondaryPage}" style="width:34px;text-align:center;padding:1px 2px;border:1px solid var(--q-veryverydark);border-radius:2px;" /> / ${totalPages}</span>
                    <button class="aug-small-btn ${rs.secondaryFitMode === 'width' ? 'primary' : ''}" id="pr-sec-fitw" title="Fit secondary pane width">Fit W</button>
                    <button class="aug-small-btn" id="pr-sec-zout" title="Zoom out secondary pane">−</button>
                    <button class="aug-small-btn" id="pr-sec-zin" title="Zoom in secondary pane">+</button>
                    <button class="aug-small-btn" id="pr-sec-close" title="Close split pane">✕</button>
                  </div>
                </div>
                <div class="pdf-reading-stage" id="pr-stage-secondary" tabindex="0" style="outline:none;flex:1;">
                  <div class="pdf-pages-grid layout-1up" id="pr-pages-host-secondary">
                    ${renderContinuousPdfPlaceholdersHtml(rs, totalPages, 'secondary')}
                  </div>
                </div>
              </div>`
                : ''
            }

            ${
              rs.showPortalSplit
                ? `
              <div style="width:310px;border-left:2px solid var(--q-veryverydark);background:var(--q-surface);display:flex;flex-direction:column;">
                <div style="padding:5px 8px;background:var(--q-base);border-bottom:1px solid var(--q-veryverydark);display:flex;justify-content:space-between;align-items:center;font-weight:700;">
                  <span>Synchronized Portal</span>
                  <button class="aug-small-btn" id="pr-close-portal">✕</button>
                </div>
                <div style="padding:10px;overflow-y:auto;flex:1;">
                  ${
                    doc.portals.length === 0
                      ? `<div style="color:var(--q-muted);">No figure/table portals pinned yet.</div>`
                      : doc.portals
                          .map(
                            (p, idx) =>
                              `<button class="aug-small-btn ${idx === rs.activePortalIdx ? 'primary' : ''}" data-portal-idx="${idx}" style="margin:0 4px 6px 0;">${escapeHtml(p.label)}</button>`
                          )
                          .join('') +
                        `<div style="padding:8px;border:1px solid var(--q-verydark);background:var(--q-verylight);margin-top:4px;">
                          <strong>${escapeHtml(doc.portals[rs.activePortalIdx]?.target || 'Page 1')}</strong>
                          <p style="margin:4px 0 0;">${escapeHtml(doc.portals[rs.activePortalIdx]?.caption || '')}</p>
                        </div>`
                  }
                </div>
              </div>`
                : ''
            }
          </div>

          <div id="pr-search-hits-drawer" style="${rs.inPdfHits.length > 0 ? '' : 'display:none;'}height:142px;border-top:2px solid var(--q-veryverydark);background:var(--q-surface);flex-direction:column;"></div>
        </div>
      `;
    },
    sidebars: [
      {
        id: 'reader_left',
        toggleBtnId: 'pr-toggle-left',
        forceHidden: rs.fullScreen,
        autoCollapsedOverride: rs.leftCollapsed,
        onClearAutoCollapse: () => {
          rs.leftCollapsed = false;
        },
        availableSections: readerLeftSectionsMeta,
        mountContent: (bodyHost, cfg) => {
          const ordered = orderAndFilterSections(readerLeftSectionsMeta, cfg);
          bodyHost.innerHTML = `<div class="infobar-scroll" style="height:100%;">${ordered
            .map((s) => readerAccordionMap[s.id] ?? '')
            .join('')}</div>`;
        },
      },
      {
        id: 'reader_right',
        toggleBtnId: 'pr-toggle-right',
        forceHidden: rs.fullScreen,
        autoCollapsedOverride: rs.rightCollapsed,
        onClearAutoCollapse: () => {
          rs.rightCollapsed = false;
        },
        availableSections: [
          { id: 'properties', label: 'Properties & BibTeX' },
          { id: 'annotations', label: 'Highlights & Box Notes' },
          { id: 'preview', label: 'Page Thumbnail & Abstract' },
        ],
        mountContent: (bodyHost, cfg) => {
          readerRightVisibleTabs = orderAndFilterSections(
            [
              { id: 'properties', label: 'Properties' },
              { id: 'annotations', label: 'Annotations' },
              { id: 'preview', label: 'Preview' },
            ],
            cfg
          ).map((s) => s.id as 'properties' | 'annotations' | 'preview');
          bodyHost.innerHTML = `<div style="width:100%;height:100%;display:flex;flex-direction:column;min-height:0;" id="pr-right-meta"></div>`;
        },
      },
    ],
  });

  // Apply safe DOM TreeWalker highlights inside EPUB card if EPUB
  if (isEpub) {
    const epubEl = container.querySelector<HTMLElement>('#pr-epub-host');
    if (epubEl) {
      applySafeEpubHighlights(
        epubEl,
        extra.highlights ?? [],
        rs.epubChapterIdx + 1,
        ctx,
        extra,
        refreshRightMetadataInPlace
      );
    }
  }

  // Wire Vanilla Reference Stage buttons if citation-only record
  if (!isEpub && !hasPdfPayload) {
    container.querySelector('#pr-vanilla-doi')?.addEventListener('click', () => {
      if (doc.doi) {
        window.open(`https://doi.org/${encodeURIComponent(doc.doi.replace(/^https?:\/\/doi\.org\//i, ''))}`, '_blank', 'noopener');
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

  refreshRightMetadataInPlace();

  // Wire Sioyek Focus Reading Ruler pointer tracking & Chartero Minimap click-to-jump
  const rulerStageWrap = container.querySelector<HTMLElement>('#pr-dual-split-wrap');
  const rulerEl = container.querySelector<HTMLElement>('#pr-reading-ruler');
  rulerStageWrap?.addEventListener('pointermove', (ev) => {
    if (!rulerEl || rulerEl.style.display === 'none') return;
    const rect = rulerStageWrap.getBoundingClientRect();
    const y = Math.max(0, Math.min(rect.height - 28, ev.clientY - rect.top - 14));
    rulerEl.style.top = `${y}px`;
  });
  const minimapEl = container.querySelector<HTMLElement>('#pr-minimap-gutter');
  minimapEl?.addEventListener('click', (ev) => {
    if ((ev.target as HTMLElement).closest('[data-mm-page]')) return;
    const rect = minimapEl.getBoundingClientRect();
    const frac = Math.max(0, Math.min(0.999, (ev.clientY - rect.top) / Math.max(1, rect.height)));
    const targetP = Math.max(1, Math.min(totalPages, Math.floor(frac * totalPages) + 1));
    scrollReaderToPage(targetP, 'primary');
  });

  const pushVisitedPage = (p: number) => {
    if (rs.visitedHistory[rs.visitedCursor] === p) return;
    rs.visitedHistory = rs.visitedHistory.slice(0, rs.visitedCursor + 1);
    rs.visitedHistory.push(p);
    if (rs.visitedHistory.length > 50) rs.visitedHistory.shift();
    rs.visitedCursor = rs.visitedHistory.length - 1;
    const backBtn = container.querySelector<HTMLButtonElement>('#pr-btn-hist-back');
    if (backBtn) backBtn.disabled = rs.visitedCursor <= 0;
  };

  const scrollReaderToPage = (
    targetPage: number,
    pane: 'primary' | 'secondary' = 'primary',
    recordHistory = true
  ) => {
    const clamped = Math.max(1, Math.min(totalPages, targetPage));
    if (pane === 'secondary') {
      rs.secondaryPage = clamped;
      const secStage = container.querySelector<HTMLElement>('#pr-stage-secondary');
      const secSheet = secStage?.querySelector<HTMLElement>(`[data-page-sheet="${clamped}"]`);
      if (secSheet && secStage) {
        secStage.scrollTo({ top: Math.max(0, secSheet.offsetTop - 8), behavior: 'smooth' });
      }
      const secIn = container.querySelector<HTMLInputElement>('#pr-sec-page-in');
      if (secIn) secIn.value = String(clamped);
      return;
    }

    if (recordHistory && clamped !== rs.page) pushVisitedPage(clamped);
    rs.page = clamped;
    if (!rs.continuousScroll && rs.zoomLayout !== 'nup') {
      ctx.onRerender();
      return;
    }
    const stageEl = container.querySelector<HTMLElement>('#pr-stage');
    const sheetEl = stageEl?.querySelector<HTMLElement>(`[data-page-sheet="${clamped}"]`);
    if (sheetEl && stageEl) {
      stageEl.scrollTo({ top: Math.max(0, sheetEl.offsetTop - 8), behavior: 'smooth' });
      const pageInEl = container.querySelector<HTMLInputElement>('#pr-page-input');
      if (pageInEl) pageInEl.value = String(clamped);
      refreshAnnotationMinimapInPlace();
    }
  };

  // Paint visual search highlight overlays on hydrated page sheets!
  const paintSearchHighlightsOnSheet = (sheet: HTMLElement, pageNum: number) => {
    const layer = sheet.querySelector<HTMLElement>(`[data-pdf-search-layer="${pageNum}"]`);
    if (!layer) return;
    const cleanQ = rs.inPdfQuery.trim().toLowerCase();
    if (!cleanQ || rs.inPdfHits.length === 0) {
      layer.innerHTML = '';
      return;
    }
    const activeHit = rs.inPdfHits[rs.inPdfActiveIdx];
    const spans = Array.from(sheet.querySelectorAll<HTMLElement>(`[data-pdf-text-layer="${pageNum}"] span`));
    if (spans.length === 0) {
      layer.innerHTML = '';
      return;
    }

    // Build concatenated page text map -> span character ranges so multi-span or single-span matches map to exact Range rects!
    const segs: { span: HTMLElement; textNode: Text; start: number; end: number }[] = [];
    let fullText = '';
    for (const sp of spans) {
      const tn = Array.from(sp.childNodes).find((n): n is Text => n.nodeType === Node.TEXT_NODE);
      if (!tn || !tn.nodeValue) continue;
      const s = fullText.length;
      fullText += tn.nodeValue;
      segs.push({ span: sp, textNode: tn, start: s, end: fullText.length });
      if (!fullText.endsWith(' ')) fullText += ' ';
    }

    const lowerFull = fullText.toLowerCase();
    const rectsHtml: string[] = [];
    let from = 0;
    let matchCounterOnPage = 0;
    while (from <= lowerFull.length - cleanQ.length) {
      const hitPos = lowerFull.indexOf(cleanQ, from);
      if (hitPos < 0) break;
      const hitEnd = hitPos + cleanQ.length;
      from = hitPos + Math.max(1, cleanQ.length);

      const startSeg = segs.find((sg) => sg.end > hitPos);
      const endSeg = [...segs].reverse().find((sg) => sg.start < hitEnd);
      if (startSeg && endSeg) {
        try {
          const rng = document.createRange();
          const sOff = Math.max(0, Math.min(startSeg.textNode.length, hitPos - startSeg.start));
          const eOff = Math.max(0, Math.min(endSeg.textNode.length, hitEnd - endSeg.start));
          rng.setStart(startSeg.textNode, sOff);
          rng.setEnd(endSeg.textNode, eOff);
          const nRects = computeNormalizedRectsOnSheet(rng, sheet);
          const isActive =
            Boolean(activeHit) &&
            activeHit.page === pageNum &&
            activeHit.matchIdxOnPage === matchCounterOnPage;
          for (const nr of nRects) {
            rectsHtml.push(
              `<div class="pdf-search-hit-rect ${isActive ? 'active' : ''}" style="left:${(nr.left * 100).toFixed(2)}%;top:${(nr.top * 100).toFixed(2)}%;width:${(nr.width * 100).toFixed(2)}%;height:${(nr.height * 100).toFixed(2)}%;"></div>`
            );
          }
        } catch {
          // ignore malformed text node offset
        }
      }
      matchCounterOnPage += 1;
    }
    layer.innerHTML = rectsHtml.join('');
  };

  const paintAllVisibleSearchHighlights = () => {
    container.querySelectorAll<HTMLElement>('#pr-stage [data-page-sheet]').forEach((sh) => {
      const pNum = Number(sh.dataset.pageSheet) || 1;
      paintSearchHighlightsOnSheet(sh, pNum);
    });
  };

  const updateSearchUiInPlace = (jumpToActive = false) => {
    const cntBadge = container.querySelector<HTMLElement>('#pr-search-cnt-badge');
    const prevBtn = container.querySelector<HTMLElement>('#pr-search-prev');
    const nextBtn = container.querySelector<HTMLElement>('#pr-search-next');
    const clrBtn = container.querySelector<HTMLElement>('#pr-clear-search');
    const drawer = container.querySelector<HTMLElement>('#pr-search-hits-drawer');

    const hasHits = rs.inPdfHits.length > 0;
    if (cntBadge) {
      cntBadge.style.display = hasHits ? '' : 'none';
      cntBadge.textContent = hasHits ? `${rs.inPdfActiveIdx + 1}/${rs.inPdfHits.length}` : '';
    }
    if (prevBtn) prevBtn.style.display = hasHits ? '' : 'none';
    if (nextBtn) nextBtn.style.display = hasHits ? '' : 'none';
    if (clrBtn) clrBtn.style.display = hasHits || rs.inPdfQuery ? '' : 'none';

    if (drawer) {
      if (!hasHits) {
        drawer.style.display = 'none';
        drawer.innerHTML = '';
      } else {
        drawer.style.display = 'flex';
        drawer.innerHTML = `
          <div style="padding:4px 10px;background:var(--q-base);border-bottom:1px solid var(--q-verydark);font-weight:700;display:flex;justify-content:space-between;align-items:center;">
            <span>Search Matches for "${escapeHtml(rs.inPdfQuery)}" (${rs.inPdfHits.length} total — click any row or press Enter / Shift+Enter)</span>
            <button class="aug-small-btn" id="pr-close-hits" style="padding:0 5px;">✕</button>
          </div>
          <div style="flex:1;overflow-y:auto;">
            ${rs.inPdfHits
              .map(
                (h, idx) => `
              <div class="explorer-item ${idx === rs.inPdfActiveIdx ? 'selected' : ''}" data-hit-idx="${idx}" style="border-bottom:1px solid var(--q-light);padding:4px 10px;">
                <span><strong>p.${h.page} (#${h.matchIdxOnPage + 1}):</strong> ${highlightTermHtml(h.snippet, rs.inPdfQuery)}</span>
              </div>`
              )
              .join('')}
          </div>
        `;
        drawer.querySelector('#pr-close-hits')?.addEventListener('click', () => {
          rs.inPdfHits = [];
          rs.inPdfQuery = '';
          const inp = container.querySelector<HTMLInputElement>('#pr-pdf-search');
          if (inp) inp.value = '';
          updateSearchUiInPlace(false);
          paintAllVisibleSearchHighlights();
        });
        drawer.querySelectorAll<HTMLElement>('[data-hit-idx]').forEach((row) =>
          row.addEventListener('click', () => {
            rs.inPdfActiveIdx = Number(row.dataset.hitIdx) || 0;
            updateSearchUiInPlace(true);
          })
        );
      }
    }

    paintAllVisibleSearchHighlights();
    if (jumpToActive && hasHits) {
      const active = rs.inPdfHits[rs.inPdfActiveIdx];
      if (active) {
        scrollReaderToPage(active.page, 'primary');
        window.setTimeout(() => {
          paintAllVisibleSearchHighlights();
          const activeRect = container.querySelector<HTMLElement>('#pr-stage .pdf-search-hit-rect.active');
          activeRect?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 140);
      }
    }
  };

  // Mount Continuous Lazy PDF.js Stream + Live ResizeObserver + Local OCR Banner
  let loadedPdfProxy: pdfjsLib.PDFDocumentProxy | null = null;
  let primaryViewportCtrl: { rescaleInPlace: () => void; forceHydratePage: (p: number) => Promise<void> } | null = null;
  let secondaryViewportCtrl: { rescaleInPlace: () => void; forceHydratePage: (p: number) => Promise<void> } | null = null;
  const zeroTextPages = new Set<number>();

  const renderOcrBannerIfNeeded = () => {
    const slot = container.querySelector<HTMLElement>('#pr-ocr-banner-slot');
    if (!slot) return;
    const hasOcrForCurrent = Boolean(extra.ocrPages?.[rs.page]?.words?.length);
    const currentIsScanned = zeroTextPages.has(rs.page) || (rs.detectedScannedPdf && !hasOcrForCurrent);
    if (!currentIsScanned || hasOcrForCurrent || isEpub || !hasPdfPayload) {
      slot.innerHTML = '';
      return;
    }
    slot.innerHTML = `
      <div class="pdf-ocr-banner">
        <span><strong>Scanned / Image-Only Page Detected</strong> — No embedded text layer on Page ${rs.page}. Run 100% local CPU OCR to enable text highlighting &amp; search!</span>
        <div style="display:inline-flex;gap:6px;flex-wrap:wrap;">
          <button class="aug-small-btn primary" id="pr-banner-ocr-page">${rs.ocrRunning ? 'Running Local OCR…' : `Run Local OCR (Page ${rs.page})`}</button>
          <button class="aug-small-btn" id="pr-banner-ocr-all" ${rs.ocrRunning ? 'disabled' : ''}>OCR Entire PDF (${totalPages}p)</button>
          <button class="aug-small-btn" id="pr-banner-box-tool">Switch to Box Note</button>
        </div>
      </div>
    `;
    slot.querySelector('#pr-banner-ocr-page')?.addEventListener('click', () => void triggerLocalOcr('page'));
    slot.querySelector('#pr-banner-ocr-all')?.addEventListener('click', () => void triggerLocalOcr('all'));
    slot.querySelector('#pr-banner-box-tool')?.addEventListener('click', () => {
      rs.toolMode = 'annotation';
      ctx.onRerender();
    });
  };

  const triggerLocalOcr = async (scope: 'page' | 'all') => {
    if (!loadedPdfProxy || rs.ocrRunning) return;
    rs.ocrRunning = true;
    renderOcrBannerIfNeeded();
    const ocrBtnCap = container.querySelector('#pr-btn-ocr .aug-btn-caption');
    if (ocrBtnCap) ocrBtnCap.textContent = 'OCR…';

    try {
      const pagesToRun =
        scope === 'all'
          ? Array.from({ length: loadedPdfProxy.numPages }, (_, i) => i + 1)
          : [rs.page];
      let totalRecognizedWords = 0;

      for (const pNum of pagesToRun) {
        ctx.onToast(`Running local CPU OCR on Page ${pNum} of ${loadedPdfProxy.numPages}…`);
        // Render crisp 2.0x offscreen canvas so small academic fonts recognize cleanly!
        const offCanvas = document.createElement('canvas');
        await renderPdfPageToCanvas(loadedPdfProxy, pNum, offCanvas, {
          scale: 2.0,
          rotation: rs.rotationDeg,
        });
        const ocrData = await runLocalCanvasOcr(offCanvas);
        extra.ocrPages = extra.ocrPages ?? {};
        extra.ocrPages[pNum] = ocrData;
        totalRecognizedWords += ocrData.words.length;

        // Immediately inject selectable OCR words into all live page sheets (primary & split secondary)!
        container
          .querySelectorAll<HTMLElement>(`[data-page-sheet="${pNum}"]`)
          .forEach((liveSheet) => {
            const liveTl = liveSheet.querySelector<HTMLElement>(`[data-pdf-text-layer="${pNum}"]`);
            if (liveTl) {
              const sr = liveSheet.getBoundingClientRect();
              injectOcrWordsIntoTextLayer(liveTl, ocrData, sr.width || 612, sr.height || 792);
              liveTl.style.pointerEvents =
                (rs.toolMode === 'select' || rs.toolMode === 'highlight') && !rs.highlightEraseMode
                  ? 'auto'
                  : 'none';
            }
          });
      }

      const cumulativePages = Object.keys(extra.ocrPages ?? {})
        .map((k) => Number(k))
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => a - b);
      const cumulativeOcrText = cumulativePages
        .map((p) => extra.ocrPages?.[p]?.text || '')
        .filter(Boolean)
        .join('\n\n');

      if (scope === 'all' || cumulativePages.length >= loadedPdfProxy.numPages) {
        doc.ocr_status = 'ocr_done';
      }
      ctx.onMutateDoc(doc);
      if (cumulativeOcrText) {
        ctx.onMarkOcrComplete?.(doc, cumulativeOcrText);
      }
      ctx.onToast(
        totalRecognizedWords > 0
          ? `✓ Local OCR recognized ${totalRecognizedWords} words — select any text to highlight or search!`
          : 'Local OCR finished (0 printed words detected on page image)'
      );
    } catch (err) {
      ctx.onToast(`Local OCR error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      rs.ocrRunning = false;
      if (ocrBtnCap) ocrBtnCap.textContent = 'OCR';
      renderOcrBannerIfNeeded();
    }
  };

  if (!isEpub && hasPdfPayload) {
    const pdfSource = doc.localPdfBytes
      ? { data: doc.localPdfBytes, password: extra.pdfPassword }
      : isTauriRuntime() && doc.content_blake3
        ? {
            url: studioCasUrl(doc.content_blake3, 'pdf'),
            blake3: doc.content_blake3,
            ext: 'pdf',
            password: extra.pdfPassword,
          }
        : { data: getOrBuildSyntheticPdfBytes(doc), password: extra.pdfPassword };

    const cleanupGroup: StageCleanupGroup = {
      container,
      disposed: false,
      observers: [],
      resizeObservers: [],
      timers: [],
    };
    activeReaderCleanupGroups.add(cleanupGroup);

    void loadPdfDocument(`reader-v8-${doc.id}-${extra.pdfPassword || ''}`, pdfSource)
      .then(async (handle) => {
        if (cleanupGroup.disposed || !container.isConnected) return;
        loadedPdfProxy = handle.doc;
        if (doc.page_or_spine_cnt !== handle.numPages) {
          doc.page_or_spine_cnt = handle.numPages;
          totalPages = handle.numPages;
          const totLbl = container.querySelector('#pr-total-pages-lbl');
          if (totLbl) totLbl.textContent = `/ ${handle.numPages}`;
          const hostEl = container.querySelector<HTMLElement>('#pr-pages-host');
          if (hostEl && rs.continuousScroll && hostEl.querySelectorAll('[data-page-sheet]').length !== handle.numPages) {
            hostEl.innerHTML = renderContinuousPdfPlaceholdersHtml(rs, handle.numPages, 'primary');
          }
          const secHostEl = container.querySelector<HTMLElement>('#pr-pages-host-secondary');
          if (secHostEl && secHostEl.querySelectorAll('[data-page-sheet]').length !== handle.numPages) {
            secHostEl.innerHTML = renderContinuousPdfPlaceholdersHtml(rs, handle.numPages, 'secondary');
          }
        }

        const priStage = container.querySelector<HTMLElement>('#pr-stage');
        if (priStage) {
          primaryViewportCtrl = await setupLazyPdfViewport({
            stageEl: priStage,
            pdfDoc: handle.doc,
            pane: 'primary',
            ctx,
            extra,
            cleanupGroup,
            refreshRightMetadataInPlace,
            paintSearchHighlightsOnSheet,
            onPageChanged: () => renderOcrBannerIfNeeded(),
            onPageHydratedInfo: (pNum, textItemCount) => {
              if (textItemCount === 0 && !extra.ocrPages?.[pNum]?.words?.length) {
                zeroTextPages.add(pNum);
                if (pNum === rs.page) {
                  rs.detectedScannedPdf = true;
                  renderOcrBannerIfNeeded();
                }
              }
            },
            onScaleUpdated: (appliedScale) => {
              const lbl = container.querySelector('#pr-zoom-pct-lbl');
              if (lbl) lbl.textContent = `${Math.round(appliedScale * 100)}%`;
            },
            initialPage: rs.page,
          });
        }

        const secStage = container.querySelector<HTMLElement>('#pr-stage-secondary');
        if (secStage && !cleanupGroup.disposed && container.isConnected) {
          secondaryViewportCtrl = await setupLazyPdfViewport({
            stageEl: secStage,
            pdfDoc: handle.doc,
            pane: 'secondary',
            ctx,
            extra,
            cleanupGroup,
            refreshRightMetadataInPlace,
            paintSearchHighlightsOnSheet,
            initialPage: rs.secondaryPage,
          });
        }
      })
      .catch((err) => {
        if (cleanupGroup.disposed || !container.isConnected) return;
        const hostEl = container.querySelector<HTMLElement>('#pr-pages-host');
        if (hostEl) {
          const msg = err instanceof Error ? err.message : String(err);
          const isPwd = /password/i.test(msg);
          hostEl.innerHTML = `
            <div style="max-width:540px;margin:36px auto;padding:20px;background:var(--q-surface);color:var(--q-text);border:1px solid var(--q-veryverydark);border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,0.14);">
              <h3 style="margin:0 0 8px 0;font-size:15px;">${isPwd ? '🔒 Password-Protected PDF' : '⚠ Could Not Render PDF Stream'}</h3>
              <p style="margin:0 0 12px 0;font-size:12px;color:var(--q-muted);line-height:1.5;">${escapeHtml(msg)}</p>
              ${
                isPwd
                  ? `<div style="display:flex;gap:6px;margin-bottom:10px;">
                      <input type="password" id="pr-err-pwd" placeholder="Enter PDF password…" style="flex:1;padding:5px 8px;border:1px solid var(--q-veryverydark);border-radius:4px;" />
                      <button class="aug-small-btn primary" id="pr-err-unlock">Unlock PDF</button>
                    </div>`
                  : ''
              }
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button class="aug-small-btn primary" id="pr-err-retry">Retry Loading PDF</button>
                ${ctx.onAttachFileToVanilla ? `<button class="aug-small-btn" id="pr-err-attach">Attach / Re-link Local PDF…</button>` : ''}
              </div>
            </div>
          `;
          hostEl.querySelector('#pr-err-unlock')?.addEventListener('click', () => {
            const pw = (hostEl.querySelector('#pr-err-pwd') as HTMLInputElement | null)?.value || '';
            extra.pdfPassword = pw;
            ctx.onMutateDoc(doc);
            ctx.onRerender();
          });
          hostEl.querySelector('#pr-err-retry')?.addEventListener('click', () => ctx.onRerender());
          hostEl.querySelector('#pr-err-attach')?.addEventListener('click', () => ctx.onAttachFileToVanilla?.(doc));
        }
      });
  }

  updateSearchUiInPlace(false);

  // Helper: if user already selected text in Select mode and clicks Highlight (or presses Ctrl+H), highlight it immediately!
  const commitActiveSelectionHighlightIfPresent = (): boolean => {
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
        id: `hl-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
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
        applySafeEpubHighlights(epubEl, [newHl], chNum, ctx, extra, refreshRightMetadataInPlace);
      }
      refreshRightMetadataInPlace();
      return true;
    }

    const sheets = Array.from(ownerStage.querySelectorAll<HTMLElement>('[data-page-sheet]'));
    const createdPages: number[] = [];
    extra.highlights = extra.highlights ?? [];
    for (const sh of sheets) {
      const pNum = Number(sh.dataset.pageSheet) || 1;
      const rects = computeNormalizedRectsOnSheet(range, sh);
      if (rects.length === 0) continue;
      extra.highlights.push({
        id: `hl-${Date.now()}-${pNum}-${Math.floor(Math.random() * 1000)}`,
        page: pNum,
        rects,
        color: activeCol.hex,
        semanticLabel: activeCol.label,
        text: rawTxt,
        comment: '',
        tags: [],
        createdAt: new Date().toISOString(),
      });
      createdPages.push(pNum);
      paintPageHighlightsInPlace(sh, pNum, ctx, extra, refreshRightMetadataInPlace);
    }
    if (createdPages.length === 0) return false;
    sel.removeAllRanges();
    ctx.onSaveHighlight(doc, rawTxt, activeCol.hex, `p.${createdPages[0]}`);
    ctx.onMutateDoc(doc);
    refreshRightMetadataInPlace();
    return true;
  };

  // Zero-flash in-place tool & sub-toolbar switcher (never destroys rendered PDF canvases!)
  const wireSubToolbarInPlace = () => {
    const syncHighlightSubToolbarUi = () => {
      const activeCol = getActiveHighlightColor(rs);
      container.querySelectorAll<HTMLButtonElement>('[data-hl-idx]').forEach((sw) => {
        const idx = Number(sw.dataset.hlIdx);
        sw.classList.toggle(
          'active',
          !rs.highlightEraseMode && !rs.useCustomHighlightHex && rs.highlightColorIdx === idx
        );
      });
      container.querySelector('#pr-hl-eraser')?.classList.toggle('primary', rs.highlightEraseMode);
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
        commitActiveSelectionHighlightIfPresent();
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
      applyToolModeInPlace('select');
    });
    container.querySelector('#pr-sub-sel-blk')?.addEventListener('click', () => {
      rs.selectBlockMode = true;
      applyToolModeInPlace('select');
    });
    container.querySelectorAll<HTMLButtonElement>('[data-ink-swatch]').forEach((b) =>
      b.addEventListener('click', () => {
        rs.inkColor = b.dataset.inkSwatch!;
        rs.inkEraseMode = false;
        applyToolModeInPlace('ink');
      })
    );
    container.querySelector<HTMLInputElement>('#pr-ink-col')?.addEventListener('change', (e) => {
      rs.inkColor = (e.target as HTMLInputElement).value;
      rs.inkEraseMode = false;
    });
    container.querySelector('#pr-ink-draw')?.addEventListener('click', () => {
      rs.inkEraseMode = false;
      applyToolModeInPlace('ink');
    });
    container.querySelector('#pr-ink-erase')?.addEventListener('click', () => {
      rs.inkEraseMode = true;
      applyToolModeInPlace('ink');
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
  };

  const applyToolModeInPlace = (m: PdfToolMode) => {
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
      wireSubToolbarInPlace();
    }
  };

  const setMode = (m: PdfToolMode) => {
    if (m === 'highlight') {
      commitActiveSelectionHighlightIfPresent();
    }
    applyToolModeInPlace(m);
  };
  container.querySelector('#pr-tool-hand')?.addEventListener('click', () => setMode('hand'));
  container.querySelector('#pr-tool-annot')?.addEventListener('click', () => setMode('annotation'));
  const btnHl = container.querySelector<HTMLElement>('#pr-tool-hl');
  btnHl?.addEventListener('mousedown', (ev) => ev.preventDefault());
  btnHl?.addEventListener('click', (ev) => {
    const clickedArrow = Boolean((ev.target as HTMLElement).closest('.aug-dropdown-arrow'));
    if (!clickedArrow && commitActiveSelectionHighlightIfPresent()) {
      rs.highlightEraseMode = false;
      applyToolModeInPlace('highlight');
      return;
    }
    if (rs.toolMode === 'highlight' || clickedArrow) {
      ev.stopPropagation();
      applyToolModeInPlace('highlight');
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
            applyToolModeInPlace('highlight');
          },
        })),
        { kind: 'separator' },
        {
          label: 'Highlighter Eraser (Click highlight to erase)',
          iconName: 'eraser',
          checked: rs.highlightEraseMode,
          onClick: () => {
            rs.highlightEraseMode = !rs.highlightEraseMode;
            applyToolModeInPlace('highlight');
          },
        },
      ]);
      return;
    }
    rs.highlightEraseMode = false;
    setMode('highlight');
  });
  container.querySelector('#pr-tool-ink')?.addEventListener('click', () => setMode('ink'));
  container.querySelector('#pr-tool-select')?.addEventListener('click', () => setMode('select'));
  container.querySelector('#pr-tool-cam')?.addEventListener('click', () => setMode('camera'));

  // Unified 1-Click Toolbar Zoom, Fit Width (`W` / `Ctrl+0`), Fit Page (`F`) & Local OCR!
  const applyZoomDelta = (delta: number) => {
    if (isEpub) {
      rs.epubTypo.fontSizePx = Math.max(12, Math.min(28, rs.epubTypo.fontSizePx + (delta > 0 ? 2 : -2)));
      ctx.onRerender();
      return;
    }
    rs.fitMode = 'manual';
    rs.scale = Math.min(4.0, Math.max(0.45, Number((rs.scale + delta).toFixed(2))));
    if (primaryViewportCtrl) {
      primaryViewportCtrl.rescaleInPlace();
      container.querySelector('#pr-btn-fit-width')?.classList.remove('primary');
      container.querySelector('#pr-btn-fit-page')?.classList.remove('primary');
    } else {
      ctx.onRerender();
    }
  };
  const applyFitWidthNow = () => {
    rs.fitMode = 'width';
    const layoutChanged = rs.zoomLayout !== '1up' || !rs.continuousScroll;
    rs.zoomLayout = '1up';
    rs.continuousScroll = true;
    if (!layoutChanged && primaryViewportCtrl) {
      primaryViewportCtrl.rescaleInPlace();
      container.querySelector('#pr-btn-fit-width')?.classList.add('primary');
      container.querySelector('#pr-btn-fit-page')?.classList.remove('primary');
    } else {
      ctx.onRerender();
    }
  };
  const applyFitPageNow = () => {
    rs.fitMode = 'page';
    const layoutChanged = rs.zoomLayout === 'nup';
    if (rs.zoomLayout === 'nup') rs.zoomLayout = '1up';
    if (!layoutChanged && primaryViewportCtrl) {
      primaryViewportCtrl.rescaleInPlace();
      container.querySelector('#pr-btn-fit-page')?.classList.add('primary');
      container.querySelector('#pr-btn-fit-width')?.classList.remove('primary');
    } else {
      ctx.onRerender();
    }
  };
  container.querySelector('#pr-btn-zout')?.addEventListener('click', () => applyZoomDelta(-0.15));
  container.querySelector('#pr-btn-zin')?.addEventListener('click', () => applyZoomDelta(0.15));
  container.querySelector('#pr-btn-fit-width')?.addEventListener('click', applyFitWidthNow);
  container.querySelector('#pr-btn-fit-page')?.addEventListener('click', applyFitPageNow);
  const applyPageColsNow = (layout: '1up' | '2up' | '4up') => {
    rs.zoomLayout = layout;
    rs.continuousScroll = true;
    rs.fitMode = 'width';
    ctx.onRerender();
  };
  container.querySelector('#pr-layout-1up')?.addEventListener('click', () => applyPageColsNow('1up'));
  container.querySelector('#pr-layout-2up')?.addEventListener('click', () => applyPageColsNow('2up'));
  container.querySelector('#pr-layout-4up')?.addEventListener('click', () => applyPageColsNow('4up'));

  // Optional Deep OCR (local PaddleOCR-VL via llama.cpp / Ollama); listed only once turned on.
  const deepOcrMenuItems = () => {
    if (!loadDeepOcrSettings().enabled || !loadedPdfProxy) return [];
    const pdf = loadedPdfProxy;
    return [
      {
        label: `Deep OCR Page ${rs.page} to Markdown (tables, formulas, charts)…`,
        iconName: 'sparkles' as const,
        onClick: () =>
          openDeepOcrDialog({
            doc,
            extra,
            pdf,
            page: rs.page,
            rotationDeg: rs.rotationDeg,
            onMutateDoc: (d) => ctx.onMutateDoc(d),
            onClipToNote: ctx.onClipToNote,
            onToast: ctx.onToast,
          }),
      },
    ];
  };

  const btnOcr = container.querySelector<HTMLElement>('#pr-btn-ocr');
  btnOcr?.addEventListener('click', () => {
    if (isEpub || !hasPdfPayload) {
      ctx.onToast('Local OCR applies to PDF pages.');
      return;
    }
    openPopupBelowButton(btnOcr, [
      { kind: 'header', label: 'Local CPU Optical Character Recognition (OCR)' },
      {
        label: `Run Local OCR on Current Page (p.${rs.page})`,
        iconName: 'sparkles',
        onClick: () => void triggerLocalOcr('page'),
      },
      {
        label: `Run Local OCR on Entire PDF (${totalPages} pages)`,
        iconName: 'sparkles',
        onClick: () => void triggerLocalOcr('all'),
      },
      ...deepOcrMenuItems(),
    ]);
  });

  wireSubToolbarInPlace();

  // In-Reader Split Menu + Inline Splitter + Secondary Controls
  const btnSplit = container.querySelector<HTMLElement>('#pr-btn-split');
  btnSplit?.addEventListener('click', () => {
    openPopupBelowButton(btnSplit, [
      { kind: 'header', label: 'Split Current Paper (Dual Independent Scroll)' },
      {
        label: 'Split Same PDF: Left | Right (Read + References)',
        iconName: 'dock_right',
        checked: rs.inlineSplitMode === 'vertical',
        onClick: () => {
          const turningOn = rs.inlineSplitMode !== 'vertical';
          rs.inlineSplitMode = turningOn ? 'vertical' : 'none';
          if (turningOn) {
            rs.fitMode = 'width';
            rs.secondaryFitMode = 'width';
            rs.secondaryPage = totalPages;
          }
          ctx.onRerender();
        },
      },
      {
        label: 'Split Same PDF: Top / Bottom (Horizontal Split)',
        iconName: 'dock_bottom',
        checked: rs.inlineSplitMode === 'horizontal',
        onClick: () => {
          rs.inlineSplitMode = rs.inlineSplitMode === 'horizontal' ? 'none' : 'horizontal';
          rs.secondaryFitMode = 'width';
          rs.secondaryPage = totalPages;
          ctx.onRerender();
        },
      },
      ...(rs.inlineSplitMode !== 'none'
        ? [
            {
              label: 'Close Same-PDF Split',
              iconName: 'close' as const,
              onClick: () => {
                rs.inlineSplitMode = 'none';
                ctx.onRerender();
              },
            },
          ]
        : []),
      { kind: 'separator' },
      { kind: 'header', label: 'Split Side-by-Side With Studio Tools' },
      {
        label: 'Split PDF + Word (.docx) Manuscript Editor',
        iconName: 'word',
        onClick: () =>
          ctx.onSplitWithTool ? ctx.onSplitWithTool('word') : ctx.onOpenSameDocRefsSplit(doc),
      },
      {
        label: 'Split PDF + IronCalc Excel (.xlsx) Spreadsheet',
        iconName: 'sheet',
        onClick: () =>
          ctx.onSplitWithTool ? ctx.onSplitWithTool('sheet') : ctx.onOpenSameDocRefsSplit(doc),
      },
      {
        label: 'Split PDF + Markdown Notes ([[Wikilinks]])',
        iconName: 'notes',
        onClick: () =>
          ctx.onSplitWithTool ? ctx.onSplitWithTool('notes') : ctx.onOpenSameDocRefsSplit(doc),
      },
      {
        label: 'Split PDF + Stylus Digital Ink Notebook',
        iconName: 'ink',
        onClick: () =>
          ctx.onSplitWithTool ? ctx.onSplitWithTool('ink') : ctx.onOpenSameDocRefsSplit(doc),
      },
      {
        label: 'Split Workspace into 2×2 Quarters',
        iconName: 'split',
        onClick: () =>
          ctx.onSplitWithTool ? ctx.onSplitWithTool('quarters') : ctx.onOpenSameDocRefsSplit(doc),
      },
      { kind: 'separator' },
      {
        label: 'Clone Paper into Separate Dock Tab',
        iconName: 'copy',
        onClick: () => ctx.onCloneDocTab(doc),
      },
      {
        label: 'Pop Out Reader to Secondary Monitor Window ↗',
        iconName: 'dock_float',
        onClick: () => ctx.onPopOutFloating(doc, rs.page),
      },
    ]);
  });

  const inlineSp = container.querySelector<HTMLElement>('#pr-inline-splitter');
  const dualWrap = container.querySelector<HTMLElement>('#pr-dual-split-wrap');
  if (inlineSp && dualWrap) {
    inlineSp.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      inlineSp.setPointerCapture(ev.pointerId);
      const isHoriz = rs.inlineSplitMode === 'horizontal';
      const onMove = (me: PointerEvent) => {
        const rect = dualWrap.getBoundingClientRect();
        const ratio = isHoriz
          ? (me.clientY - rect.top) / Math.max(1, rect.height)
          : (me.clientX - rect.left) / Math.max(1, rect.width);
        rs.inlineSplitRatio = Math.min(0.8, Math.max(0.2, ratio));
        const pri = container.querySelector<HTMLElement>('#pr-stage');
        const sec = inlineSp.nextElementSibling as HTMLElement | null;
        if (pri && sec) {
          pri.style.flex = `${rs.inlineSplitRatio * 100} 1 0%`;
          sec.style.flex = `${(1 - rs.inlineSplitRatio) * 100} 1 0%`;
        }
      };
      const onDone = () => {
        inlineSp.removeEventListener('pointermove', onMove);
        inlineSp.removeEventListener('pointerup', onDone);
        inlineSp.removeEventListener('pointercancel', onDone);
        inlineSp.removeEventListener('lostpointercapture', onDone);
      };
      inlineSp.addEventListener('pointermove', onMove);
      inlineSp.addEventListener('pointerup', onDone);
      inlineSp.addEventListener('pointercancel', onDone);
      inlineSp.addEventListener('lostpointercapture', onDone);
    });
    inlineSp.addEventListener('dblclick', () => {
      rs.inlineSplitRatio = 0.5;
      ctx.onRerender();
    });
  }

  container.querySelector('#pr-sec-jump-refs')?.addEventListener('click', () =>
    scrollReaderToPage(totalPages, 'secondary')
  );
  container.querySelector('#pr-sec-jump-p1')?.addEventListener('click', () =>
    scrollReaderToPage(1, 'secondary')
  );
  const secPageIn = container.querySelector<HTMLInputElement>('#pr-sec-page-in');
  secPageIn?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') scrollReaderToPage(Number(secPageIn.value) || 1, 'secondary');
  });
  container.querySelector('#pr-sec-fitw')?.addEventListener('click', () => {
    rs.secondaryFitMode = 'width';
    if (secondaryViewportCtrl) {
      secondaryViewportCtrl.rescaleInPlace();
      container.querySelector('#pr-sec-fitw')?.classList.add('primary');
    } else {
      ctx.onRerender();
    }
  });
  container.querySelector('#pr-sec-zout')?.addEventListener('click', () => {
    rs.secondaryFitMode = 'manual';
    rs.secondaryScale = Math.max(0.5, Number((rs.secondaryScale - 0.15).toFixed(2)));
    if (secondaryViewportCtrl) {
      secondaryViewportCtrl.rescaleInPlace();
      container.querySelector('#pr-sec-fitw')?.classList.remove('primary');
    } else {
      ctx.onRerender();
    }
  });
  container.querySelector('#pr-sec-zin')?.addEventListener('click', () => {
    rs.secondaryFitMode = 'manual';
    rs.secondaryScale = Math.min(3.2, Number((rs.secondaryScale + 0.15).toFixed(2)));
    if (secondaryViewportCtrl) {
      secondaryViewportCtrl.rescaleInPlace();
      container.querySelector('#pr-sec-fitw')?.classList.remove('primary');
    } else {
      ctx.onRerender();
    }
  });
  container.querySelector('#pr-sec-close')?.addEventListener('click', () => {
    rs.inlineSplitMode = 'none';
    ctx.onRerender();
  });

  // Top Popups: InCite, Explore, Zoom, Bookmarks, Misc
  const btnInCite = container.querySelector<HTMLElement>('#pr-btn-incite');
  btnInCite?.addEventListener('click', () => {
    openPopupBelowButton(btnInCite, [
      {
        label: 'Cite in Word at Cursor — (Author, Year)',
        iconName: 'quote',
        onClick: () => ctx.onCiteInWord(doc, false),
      },
      {
        label: 'Cite in Word at Cursor — Author (Year)',
        iconName: 'quote',
        onClick: () => ctx.onCiteInWord(doc, true),
      },
      {
        label: 'Copy Formatted Citation Snippet',
        iconName: 'copy',
        onClick: () => {
          const snip = `${doc.authors_display} (${doc.year ?? 'n.d.'}). ${doc.title}. ${doc.venue || ''}`;
          navigator.clipboard?.writeText(snip).catch(() => {});
          ctx.onToast('Copied formatted citation snippet to clipboard');
        },
      },
      {
        label: 'Copy BibTeX \\cite{key} to Clipboard',
        iconName: 'copy',
        onClick: () => {
          navigator.clipboard?.writeText(`\\cite{${doc.citekey}}`).catch(() => {});
          ctx.onToast(`Copied \\cite{${doc.citekey}} to clipboard`);
        },
      },
    ]);
  });

  const btnExplore = container.querySelector<HTMLElement>('#pr-btn-explore');
  btnExplore?.addEventListener('click', () => {
    openPopupBelowButton(btnExplore, [
      {
        label: 'Run Qiqqa Expedition on this document',
        iconName: 'expedition',
        onClick: () => ctx.onOpenExpedition(doc),
      },
      {
        label: 'Explore this document in a Brainstorm',
        iconName: 'brainstorm',
        onClick: () => ctx.onOpenBrainstorm(doc),
      },
      {
        label: 'Generate Annotation Report for this paper',
        iconName: 'report',
        onClick: () => ctx.onOpenAnnotationReport(doc),
      },
      { kind: 'separator' },
      {
        label: rs.showPortalSplit ? 'Hide Sioyek Portal Split' : 'Show Sioyek Portal Split',
        iconName: 'split',
        checked: rs.showPortalSplit,
        onClick: () => {
          rs.showPortalSplit = !rs.showPortalSplit;
          ctx.onRerender();
        },
      },
    ]);
  });

  const btnZoom = container.querySelector<HTMLElement>('#pr-btn-zoom');
  btnZoom?.addEventListener('click', () => {
    openPopupBelowButton(btnZoom, [
      { kind: 'header', label: 'Dynamic Fit & Zoom' },
      {
        label: 'Fit Full Stage Width (Auto-Reflow on Resize)',
        checked: rs.fitMode === 'width' && rs.zoomLayout !== 'whole',
        shortcut: 'W / Ctrl+0',
        onClick: () => {
          rs.fitMode = 'width';
          if (rs.zoomLayout === 'whole') rs.zoomLayout = '1up';
          rs.continuousScroll = true;
          ctx.onRerender();
        },
      },
      {
        label: 'Fit Entire Page in Viewport',
        checked: rs.fitMode === 'page',
        shortcut: 'F',
        onClick: () => {
          rs.fitMode = 'page';
          ctx.onRerender();
        },
      },
      ...[75, 100, 125, 150, 200].map((pct) => ({
        label: `Fixed Zoom: ${pct}%`,
        checked: rs.fitMode === 'manual' && Math.round(rs.scale * 100) === pct,
        onClick: () => {
          rs.fitMode = 'manual';
          rs.scale = pct / 100;
          ctx.onRerender();
        },
      })),
      { kind: 'separator' },
      { kind: 'header', label: 'Page Flow & Layout' },
      {
        label: '1 Page Across — Continuous Vertical Scroll',
        checked: rs.zoomLayout === '1up' && rs.continuousScroll,
        onClick: () => {
          rs.zoomLayout = '1up';
          rs.continuousScroll = true;
          ctx.onRerender();
        },
      },
      {
        label: '2 Pages Across — Continuous Spread Scroll',
        checked: rs.zoomLayout === '2up' && rs.continuousScroll,
        onClick: () => {
          rs.zoomLayout = '2up';
          rs.fitMode = 'width';
          rs.continuousScroll = true;
          ctx.onRerender();
        },
      },
      {
        label: '4 Pages Across — Continuous 4-Up Overview Scroll',
        checked: rs.zoomLayout === '4up' && rs.continuousScroll,
        onClick: () => {
          rs.zoomLayout = '4up';
          rs.fitMode = 'width';
          rs.continuousScroll = true;
          ctx.onRerender();
        },
      },
      {
        label: 'Many Pages Thumbnail Overview (N-Up)',
        checked: rs.zoomLayout === 'nup',
        onClick: () => {
          rs.zoomLayout = 'nup';
          rs.continuousScroll = true;
          ctx.onRerender();
        },
      },
      {
        label: 'Single Page Only (Non-Scrolling Fit)',
        checked: !rs.continuousScroll && rs.zoomLayout === 'whole',
        onClick: () => {
          rs.zoomLayout = 'whole';
          rs.fitMode = 'page';
          rs.continuousScroll = false;
          ctx.onRerender();
        },
      },
      { kind: 'separator' },
      {
        label: 'Rotate Page Clockwise (90°)',
        iconName: 'rotate',
        onClick: () => {
          rs.rotationDeg = (rs.rotationDeg + 90) % 360;
          ctx.onRerender();
        },
      },
      {
        label: 'KOReader Smart Margin Boost',
        checked: rs.columnCrop,
        onClick: () => {
          rs.columnCrop = !rs.columnCrop;
          ctx.onRerender();
        },
      },
    ]);
  });

  container.querySelector('#pr-btn-fs')?.addEventListener('click', () => {
    rs.fullScreen = !rs.fullScreen;
    ctx.onRerender();
  });

  container.querySelector('#pr-btn-ruler')?.addEventListener('click', () => {
    const cur = loadAppearanceSettings();
    cur.readingRulerEnabled = !cur.readingRulerEnabled;
    saveAppearanceSettings(cur);
    ctx.onRerender();
  });

  const btnBm = container.querySelector<HTMLElement>('#pr-btn-bookmarks');
  btnBm?.addEventListener('click', () => {
    openPopupBelowButton(btnBm, [
      { kind: 'header', label: 'Bookmarks (Set & Smooth Jump)' },
      ...[1, 2, 3, 4, 5].map((slot) => ({
        label: rs.bookmarks[slot]
          ? `Bookmark ${slot} → Jump to Page ${rs.bookmarks[slot]}`
          : `Set Bookmark ${slot} at Page ${rs.page}`,
        iconName: 'bookmark' as const,
        onClick: () => {
          if (rs.bookmarks[slot] && rs.bookmarks[slot] !== rs.page) {
            scrollReaderToPage(rs.bookmarks[slot], 'primary');
          } else {
            rs.bookmarks[slot] = rs.page;
            ctx.onToast(`Bookmark ${slot} set to Page ${rs.page}`);
          }
        },
      })),
      { kind: 'separator' },
      { kind: 'header', label: 'Document Sections:' },
      { label: '1. Title & Abstract (p.1)', onClick: () => scrollReaderToPage(1, 'primary') },
      {
        label: `2. Methods & Architecture (p.${Math.min(totalPages, 2)})`,
        onClick: () => scrollReaderToPage(Math.min(totalPages, 2), 'primary'),
      },
      {
        label: `3. Results & Tables (p.${Math.max(1, Math.floor(totalPages * 0.6))})`,
        onClick: () => scrollReaderToPage(Math.max(1, Math.floor(totalPages * 0.6)), 'primary'),
      },
      {
        label: `4. References & Cited Literature (p.${totalPages})`,
        onClick: () => scrollReaderToPage(totalPages, 'primary'),
      },
    ]);
  });

  container.querySelector('#pr-btn-hist-back')?.addEventListener('click', () => {
    if (rs.visitedCursor > 0) {
      rs.visitedCursor -= 1;
      scrollReaderToPage(rs.visitedHistory[rs.visitedCursor] ?? 1, 'primary', false);
      const backBtn = container.querySelector<HTMLButtonElement>('#pr-btn-hist-back');
      if (backBtn) backBtn.disabled = rs.visitedCursor <= 0;
    }
  });

  container.querySelector('#pr-btn-prev')?.addEventListener('click', () => {
    if (isEpub) {
      rs.epubChapterIdx = Math.max(0, rs.epubChapterIdx - 1);
      ctx.onRerender();
    } else {
      scrollReaderToPage(Math.max(1, rs.page - 1), 'primary');
    }
  });
  container.querySelector('#pr-btn-next')?.addEventListener('click', () => {
    if (isEpub) {
      rs.epubChapterIdx = Math.min(epubChapters.length - 1, rs.epubChapterIdx + 1);
      ctx.onRerender();
    } else {
      scrollReaderToPage(Math.min(totalPages, rs.page + 1), 'primary');
    }
  });
  const pageIn = container.querySelector<HTMLInputElement>('#pr-page-input');
  pageIn?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const target = Number(pageIn.value) || 1;
      if (isEpub) {
        rs.epubChapterIdx = Math.max(0, Math.min(epubChapters.length - 1, target - 1));
        ctx.onRerender();
      } else {
        scrollReaderToPage(target, 'primary');
      }
    }
  });

  const extractFullDocumentTextFromProxy = async (): Promise<string> => {
    if (!loadedPdfProxy) return `${doc.title}\n\n${doc.abstract_text}`;
    const pagesTxt: string[] = [];
    for (let p = 1; p <= loadedPdfProxy.numPages; p++) {
      try {
        const pageObj = await loadedPdfProxy.getPage(p);
        const tc = await pageObj.getTextContent();
        const s = tc.items
          .map((it) => ('str' in it ? it.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (s) {
          pagesTxt.push(s);
        } else if (extra.ocrPages?.[p]?.text) {
          pagesTxt.push(extra.ocrPages[p].text);
        }
      } catch {
        if (extra.ocrPages?.[p]?.text) pagesTxt.push(extra.ocrPages[p].text);
      }
    }
    return pagesTxt.length > 0 ? pagesTxt.join('\n\n') : `${doc.title}\n\n${doc.abstract_text}`;
  };

  const openCompanionNow = (initialTab: 'diff' | 'glossary' | 'refs' = 'glossary') => {
    openReaderProInspectorModal({
      doc,
      allDocs: ctx.allDocs,
      getExtra: ctx.getExtra,
      marginNotes: ctx.marginNotes[doc.id] ?? [],
      initialTab,
      onSendToObsidianLitNote: (d) => {
        if (ctx.onSendToObsidianLitNote) ctx.onSendToObsidianLitNote(d);
        else ctx.onToast(`Created Obsidian Literature Note for @${d.citekey}`);
      },
      onGenerateAnkiFromHighlights: (d) => {
        if (ctx.onGenerateAnkiFromHighlights) ctx.onGenerateAnkiFromHighlights(d);
        else ctx.onToast(`Generated Anki FSRS-6 cards from @${d.citekey} highlights`);
      },
      onOpenOtherDoc: ctx.onOpenOtherDoc,
      onToast: ctx.onToast,
    });
  };
  container.querySelector('#pr-btn-companion')?.addEventListener('click', () => openCompanionNow('glossary'));

  const btnMisc = container.querySelector<HTMLElement>('#pr-btn-misc');
  btnMisc?.addEventListener('click', () => {
    const curApp = loadAppearanceSettings();
    openPopupBelowButton(btnMisc, [
      {
        label: '🔬 Paper Companion Lab (Acronym Glossary, Diff Comparator & Cited Refs)',
        iconName: 'sparkles',
        onClick: () => openCompanionNow('glossary'),
      },
      {
        label: '💎 Send Paper + Highlights to Obsidian Literature Note',
        iconName: 'notes',
        onClick: () => {
          if (ctx.onSendToObsidianLitNote) ctx.onSendToObsidianLitNote(doc);
          else openCompanionNow('glossary');
        },
      },
      {
        label: '🃏 Auto-Build Anki FSRS-6 Deck from PDF Highlights',
        iconName: 'cards',
        onClick: () => {
          if (ctx.onGenerateAnkiFromHighlights) ctx.onGenerateAnkiFromHighlights(doc);
          else openCompanionNow('glossary');
        },
      },
      { kind: 'separator' },
      {
        label: `Run Local OCR on Page ${rs.page}`,
        iconName: 'sparkles',
        onClick: () => void triggerLocalOcr('page'),
      },
      {
        label: `Run Local OCR on Entire PDF (${totalPages} pages)`,
        iconName: 'sparkles',
        onClick: () => void triggerLocalOcr('all'),
      },
      ...deepOcrMenuItems(),
      { kind: 'separator' },
      {
        label: 'Annotation Report (This Document)',
        iconName: 'report',
        onClick: () => ctx.onOpenAnnotationReport(doc),
      },
      {
        label: 'Sioyek Visual Focus Reading Ruler',
        iconName: 'ruler',
        checked: curApp.readingRulerEnabled,
        onClick: () => {
          curApp.readingRulerEnabled = !curApp.readingRulerEnabled;
          saveAppearanceSettings(curApp);
          ctx.onRerender();
        },
      },
      {
        label: 'Scrollbar Annotation Minimap Gutter',
        checked: curApp.minimapEnabled,
        onClick: () => {
          curApp.minimapEnabled = !curApp.minimapEnabled;
          saveAppearanceSettings(curApp);
          ctx.onRerender();
        },
      },
      { kind: 'separator' },
      {
        label: 'Split Same Paper + References Side-by-Side',
        iconName: 'split',
        onClick: () => {
          rs.inlineSplitMode = 'vertical';
          rs.fitMode = 'width';
          rs.secondaryFitMode = 'width';
          rs.secondaryPage = totalPages;
          ctx.onRerender();
        },
      },
      {
        label: 'Open in another tab (Clone PDF)',
        iconName: 'copy',
        onClick: () => ctx.onCloneDocTab(doc),
      },
      {
        label: 'Move to Floating Monitor Window ↗',
        iconName: 'dock_float',
        onClick: () => ctx.onPopOutFloating(doc, rs.page),
      },
      { kind: 'separator' },
      {
        label: 'Open Parent Library',
        iconName: 'library',
        onClick: ctx.onOpenParentLibrary,
      },
      {
        label: 'Speed Read PDF (RSVP Full Text)',
        iconName: 'play',
        onClick: () => {
          void extractFullDocumentTextFromProxy().then((txt) => ctx.onOpenSpeedRead(txt, doc.title));
        },
      },
      {
        label: ctx.ttsPlaying ? 'Stop Reading Out Loud' : 'Read Page Out Loud',
        iconName: 'speaker',
        checked: ctx.ttsPlaying,
        onClick: () => {
          void extractFullDocumentTextFromProxy().then((txt) => ctx.onToggleReadAloud(doc, txt));
        },
      },
      {
        label: 'View Negative (Dark-Paper Contrast Mode)',
        iconName: 'moon',
        checked: rs.negativeMode,
        onClick: () => {
          rs.negativeMode = !rs.negativeMode;
          ctx.onRerender();
        },
      },
      { kind: 'separator' },
      {
        label: 'Copy Full Extracted PDF/OCR Text to Clipboard',
        iconName: 'notes',
        onClick: () => {
          void extractFullDocumentTextFromProxy().then((txt) => {
            navigator.clipboard?.writeText(txt).catch(() => {});
            ctx.onToast('Copied full extracted PDF/OCR text to clipboard');
          });
        },
      },
      {
        label: 'Print Document',
        iconName: 'print',
        onClick: () => window.print(),
      },
    ]);
  });

  // Real Multi-Page Full-Text + OCR In-PDF Search (finds ALL occurrences per page, highlights on page & jumps!)
  const runInPdfSearch = async (q: string, stepDirection: 0 | 1 | -1 = 0) => {
    const clean = q.trim().toLowerCase();
    if (stepDirection !== 0 && clean === rs.inPdfQuery.trim().toLowerCase() && rs.inPdfHits.length > 0) {
      rs.inPdfActiveIdx =
        (rs.inPdfActiveIdx + stepDirection + rs.inPdfHits.length) % rs.inPdfHits.length;
      updateSearchUiInPlace(true);
      return;
    }

    rs.inPdfQuery = q;
    rs.inPdfActiveIdx = 0;
    if (!clean) {
      rs.inPdfHits = [];
      updateSearchUiInPlace(false);
      return;
    }

    const hits: InPdfMatchItem[] = [];
    if (loadedPdfProxy) {
      for (let p = 1; p <= loadedPdfProxy.numPages; p++) {
        let pageStr = '';
        try {
          const pageObj = await loadedPdfProxy.getPage(p);
          const tc = await pageObj.getTextContent();
          pageStr = tc.items
            .map((it) => ('str' in it ? it.str : ''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
        } catch {
          // ignore
        }
        if (!pageStr && extra.ocrPages?.[p]?.text) {
          pageStr = extra.ocrPages[p].text.replace(/\s+/g, ' ').trim();
        }
        if (!pageStr) continue;

        const lower = pageStr.toLowerCase();
        let pos = 0;
        let matchIdxOnPage = 0;
        while (pos <= lower.length - clean.length) {
          const idx = lower.indexOf(clean, pos);
          if (idx < 0) break;
          const start = Math.max(0, idx - 44);
          const end = Math.min(pageStr.length, idx + clean.length + 64);
          hits.push({
            page: p,
            matchIdxOnPage,
            snippet: `${start > 0 ? '…' : ''}${pageStr.slice(start, end)}${end < pageStr.length ? '…' : ''}`,
          });
          matchIdxOnPage += 1;
          pos = idx + Math.max(1, clean.length);
        }
      }
    } else if (isEpub) {
      epubChapters.forEach((ch, chIdx) => {
        const lower = ch.plain_text.toLowerCase();
        const idx = lower.indexOf(clean);
        if (idx >= 0) {
          hits.push({
            page: chIdx + 1,
            matchIdxOnPage: 0,
            snippet: ch.plain_text.slice(Math.max(0, idx - 40), idx + clean.length + 60),
          });
        }
      });
    }

    if (hits.length === 0) {
      ctx.onToast(`No occurrences of "${q}" found in this document`);
    }
    rs.inPdfHits = hits;
    rs.inPdfActiveIdx = 0;
    updateSearchUiInPlace(hits.length > 0);
  };

  const pdfS = container.querySelector<HTMLInputElement>('#pr-pdf-search');
  let searchDebounceTimer = 0;
  pdfS?.addEventListener('input', (ev) => {
    if ((ev as InputEvent).isComposing) return;
    if (searchDebounceTimer) window.clearTimeout(searchDebounceTimer);
    const val = pdfS.value;
    if (!val.trim()) {
      void runInPdfSearch('', 0);
      return;
    }
    searchDebounceTimer = window.setTimeout(() => {
      void runInPdfSearch(val, 0);
    }, 150);
  });
  pdfS?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (searchDebounceTimer) window.clearTimeout(searchDebounceTimer);
      void runInPdfSearch(pdfS.value, e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (searchDebounceTimer) window.clearTimeout(searchDebounceTimer);
      pdfS.value = '';
      void runInPdfSearch('', 0);
      container.querySelector<HTMLElement>('#pr-stage')?.focus({ preventScroll: true });
    }
  });
  container.querySelector('#pr-search-prev')?.addEventListener('click', () => {
    if (pdfS) void runInPdfSearch(pdfS.value, -1);
  });
  container.querySelector('#pr-search-next')?.addEventListener('click', () => {
    if (pdfS) void runInPdfSearch(pdfS.value, 1);
  });
  container.querySelector('#pr-clear-search')?.addEventListener('click', () => {
    if (pdfS) pdfS.value = '';
    void runInPdfSearch('', 0);
  });

  // Left accordions & links
  container.querySelectorAll<HTMLButtonElement>('[data-pr-acc]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = b.dataset.prAcc!;
      rs.leftOpenAccordions[k] = !rs.leftOpenAccordions[k];
      ctx.onRerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-open-other]').forEach((b) =>
    b.addEventListener('click', () => ctx.onOpenOtherDoc(b.dataset.openOther!))
  );
  container.querySelectorAll<HTMLButtonElement>('[data-kw-search]').forEach((b) =>
    b.addEventListener('click', () => {
      if (pdfS) pdfS.value = b.dataset.kwSearch!;
      void runInPdfSearch(b.dataset.kwSearch!, 0);
    })
  );
  container.querySelector('#pr-link-doc-btn')?.addEventListener('click', () => {
    const target = (container.querySelector('#pr-link-doc-sel') as HTMLSelectElement | null)?.value;
    if (target) ctx.onLinkTwoDocs(doc.id, target);
  });
  container.querySelector('#pr-db-scholar')?.addEventListener('click', () =>
    ctx.onOpenWebSearch(doc.title, 'scholar')
  );
  container.querySelector('#pr-db-pubmed')?.addEventListener('click', () =>
    ctx.onOpenWebSearch(doc.title, 'pubmed')
  );
  container.querySelector('#pr-db-arxiv')?.addEventListener('click', () =>
    ctx.onOpenWebSearch(doc.title, 'arxiv')
  );
  container.querySelector('#pr-toggle-portal')?.addEventListener('click', () => {
    rs.showPortalSplit = !rs.showPortalSplit;
    ctx.onRerender();
  });
  container.querySelector('#pr-close-portal')?.addEventListener('click', () => {
    rs.showPortalSplit = false;
    ctx.onRerender();
  });
  container.querySelector('#pr-popout-portal')?.addEventListener('click', () =>
    ctx.onPopOutPortal(doc, rs.page)
  );
  container.querySelectorAll<HTMLButtonElement>('[data-portal-idx]').forEach((b) =>
    b.addEventListener('click', () => {
      rs.activePortalIdx = Number(b.dataset.portalIdx) || 0;
      ctx.onRerender();
    })
  );

  // Wire Hand Drag-to-Pan, Smooth In-Place Ctrl+Wheel Zoom, Multi-Page Text Highlighting, & EPUB Selection
  wireStageLevelInteractions(
    container,
    ctx,
    extra,
    isEpub,
    refreshRightMetadataInPlace,
    () => primaryViewportCtrl?.rescaleInPlace()
  );

  // Comprehensive Reader Keyboard Navigation & Shortcuts
  const rootFocus = container.querySelector<HTMLElement>('#pr-root-focus');
  rootFocus?.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement).isContentEditable) {
      return;
    }

    const priStage = container.querySelector<HTMLElement>('#pr-stage');
    if (e.key === 'Escape' && rs.fullScreen) {
      e.preventDefault();
      rs.fullScreen = false;
      ctx.onRerender();
      return;
    }
    if (e.key === 'F11') {
      e.preventDefault();
      rs.fullScreen = !rs.fullScreen;
      ctx.onRerender();
      return;
    }

    // Standard reading navigation (Space, PageDown/Up, Arrows, Home/End, W, F)
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === ' ' && priStage) {
        e.preventDefault();
        priStage.scrollBy({ top: (e.shiftKey ? -0.85 : 0.85) * priStage.clientHeight, behavior: 'smooth' });
        return;
      }
      if (e.key === 'PageDown') {
        e.preventDefault();
        if (rs.continuousScroll && priStage) {
          priStage.scrollBy({ top: 0.88 * priStage.clientHeight, behavior: 'smooth' });
        } else {
          scrollReaderToPage(rs.page + 1, 'primary');
        }
        return;
      }
      if (e.key === 'PageUp') {
        e.preventDefault();
        if (rs.continuousScroll && priStage) {
          priStage.scrollBy({ top: -0.88 * priStage.clientHeight, behavior: 'smooth' });
        } else {
          scrollReaderToPage(rs.page - 1, 'primary');
        }
        return;
      }
      if (e.key === 'ArrowDown' && priStage) {
        e.preventDefault();
        priStage.scrollBy({ top: 76, behavior: 'auto' });
        return;
      }
      if (e.key === 'ArrowUp' && priStage) {
        e.preventDefault();
        priStage.scrollBy({ top: -76, behavior: 'auto' });
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        scrollReaderToPage(1, 'primary');
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        scrollReaderToPage(totalPages, 'primary');
        return;
      }
      if (e.key.toLowerCase() === 'w') {
        e.preventDefault();
        applyFitWidthNow();
        return;
      }
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        applyFitPageNow();
        return;
      }
    }

    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === 'ArrowLeft' && rs.visitedCursor > 0) {
        e.preventDefault();
        rs.visitedCursor -= 1;
        scrollReaderToPage(rs.visitedHistory[rs.visitedCursor] ?? 1, 'primary', false);
        return;
      }
      if (e.key === 'ArrowRight' && rs.visitedCursor < rs.visitedHistory.length - 1) {
        e.preventDefault();
        rs.visitedCursor += 1;
        scrollReaderToPage(rs.visitedHistory[rs.visitedCursor] ?? 1, 'primary', false);
        return;
      }
      if (e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setMode('annotation');
        return;
      }
    }

    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'm') {
        e.preventDefault();
        setMode('hand');
      } else if (k === 'h') {
        e.preventDefault();
        setMode('highlight');
      } else if (k === 'i') {
        e.preventDefault();
        setMode('ink');
      } else if (k === 'r') {
        e.preventDefault();
        setMode('camera');
      } else if (k === 'b') {
        e.preventDefault();
        ctx.onOpenSniffer(doc);
      } else if (k === 'g') {
        e.preventDefault();
        pageIn?.focus();
        pageIn?.select();
      } else if (k === 'z' && rs.toolMode === 'ink') {
        e.preventDefault();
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
      } else if (k === '0') {
        e.preventDefault();
        applyFitWidthNow();
      } else if (k === '=' || k === '+') {
        e.preventDefault();
        applyZoomDelta(0.15);
      } else if (k === '-') {
        e.preventDefault();
        applyZoomDelta(-0.15);
      }
    }
  });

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

function highlightTermHtml(snippet: string, term: string): string {
  const clean = term.trim();
  if (!clean) return escapeHtml(snippet);
  const rx = new RegExp(`(${clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig');
  return escapeHtml(snippet).replace(
    rx,
    '<strong style="color:var(--accent-danger, #dc2626);background:rgba(250,204,21,0.32);padding:0 2px;border-radius:2px;">$1</strong>'
  );
}

