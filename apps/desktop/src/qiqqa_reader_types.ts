// Shared reader types: per-tab reader state, the host callbacks (QiqqaReaderCtx) and the per-render
// ReaderSession that the qiqqa_reader_* modules receive instead of closing over renderQiqqaReaderView locals.
import type * as pdfjsLib from 'pdfjs-dist';
import type { CitationNetworkDto, DocRecord, ExpeditionThemeDto } from './bridge';
import type { EpubChapterPayload, EpubTypographyState } from './epub_reader';
import type { DocExtraUserMeta, DocumentMetadataPanelState } from './qiqqa_widgets';
import type { NormalizedPageRect, PdfMarkupStyle } from './qiqqa_doc_extra';
import type { MarginCrop } from './reader_view_core';
import type { AnnotFilter } from './reader_annot_core';
import type { AppearanceSettings } from './theme_and_layout';

export type PdfToolMode = 'hand' | 'annotation' | 'highlight' | 'ink' | 'select' | 'camera';
export type PdfZoomLayout = '1up' | '2up' | '4up' | 'nup' | 'whole';
export type InlinePdfSplitMode = 'none' | 'vertical' | 'horizontal';
export type PdfFitMode = 'width' | 'page' | 'manual';

export interface InPdfMatchItem {
  page: number;
  matchIdxOnPage: number;
  snippet: string;
}

/** Reader sidebar (Annotations · Pages · Outline · References) state kept across re-renders. */
export interface ReaderSidePanelState {
  tab: 'annotations' | 'pages' | 'outline' | 'refs';
  filter: AnnotFilter;
  showFilters: boolean;
  /** Selected annotation keys (see reader_annot_core ReaderAnnot.key). */
  selected: string[];
  outlineQuery: string;
  /** User outline entry being edited, if any. */
  editingOutlineId: string | null;
  /** The last delete from the sidebar, for Undo (kept until the next delete or reader change). */
  lastDeletion?: import('./reader_annot_core').AnnotationDeletion | null;
}

export interface PdfReaderTabState {
  browserPdfRevision?: string;
  /** The PDF parser's actual page count for this revision, independent of catalog estimates. */
  browserPdfPages?: number;
  requestedPdfId?: string;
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
  /** Text markup drawn by the Highlight tool: highlight, underline, strikethrough or squiggly. */
  markupStyle: PdfMarkupStyle;
  /** Box tool shape: plain box note or callout with a leader line. */
  boxStyle: 'box' | 'callout';
  /** 2-Up book spread: page 1 sits alone on the right like a printed cover. */
  spreadCoverAlone: boolean;
  /** Detected blank margins hidden by Auto Margin Crop (columnCrop on). */
  marginCrop: MarginCrop | null;
  /** Document the detected marginCrop belongs to, so a reused tab state never applies another PDF's crop. */
  marginCropDocId?: string;
  /** Same-PDF split panes scroll together, keeping their page offset. */
  syncScroll: boolean;
  /** Hover previews for citations, figures, tables, equations and sections. */
  hoverPortals: boolean;
  /** Reader sidebar state; created on first use. */
  sidePanel?: ReaderSidePanelState;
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
    markupStyle: 'highlight',
    boxStyle: 'box',
    spreadCoverAlone: false,
    marginCrop: null,
    syncScroll: false,
    hoverPortals: true,
  };
}

export interface QiqqaReaderCtx {
  libraryId: string;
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
  onPinPortal: (sourcePage: number, targetPage: number, label: string, caption: string) => Promise<boolean>;
  onSaveHighlight: (doc: DocRecord, quote: string, colorHex: string, pageOrCfi: string, rects?: NormalizedPageRect[],
    otherPages?: { page: number; text: string; rects: NormalizedPageRect[] }[]) => void;
  onCreateFlashcard: (doc: DocRecord, front: string, back: string) => void;
  /** True only after the destination note was saved. A failed transfer must leave the draft editable. */
  onClipToNote: (doc: DocRecord, passage: string, loc: string) => Promise<boolean>;
  onResearchStudio?: (doc: DocRecord, selection?: { text: string; page: number }) => void;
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
  /** Looks an identifier (DOI…) up and adds what the lookup returns to the library. */
  onAddReferenceByIdentifier?: (identifier: string) => Promise<{ ok: boolean; message: string }>;
  /** Saves Markdown as a new note (Add to note from the annotations sidebar). */
  onCreateNoteFromMarkdown?: (doc: DocRecord, markdown: string) => void;
  /** Opens the local model (copilot) settings. */
  onOpenLocalModelSettings?: () => void;
}

export interface StageCleanupGroup {
  container: HTMLElement;
  disposed: boolean;
  observers: IntersectionObserver[];
  resizeObservers: ResizeObserver[];
  timers: number[];
  /** Aborted on dispose: pass `{ signal: abort.signal }` to listeners added per render. */
  abort: AbortController;
  /** Run on dispose (close popups, bars and other per-render UI). */
  disposers: (() => void)[];
}

export interface ReaderViewportCtrl {
  rescaleInPlace: () => void;
  forceHydratePage: (p: number) => Promise<void>;
}

/** State shared by the reader modules for one render of renderQiqqaReaderView. */
export interface ReaderSession {
  /** Immutable file and library that supplied the displayed pages. */
  readonly source: import('./reader_evidence').EvidenceTarget;
  container: HTMLElement;
  ctx: QiqqaReaderCtx;
  doc: DocRecord;
  rs: PdfReaderTabState;
  extra: DocExtraUserMeta;
  isEpub: boolean;
  hasPdfPayload: boolean;
  epubChapters: EpubChapterPayload[];
  appAppearance: AppearanceSettings;
  /** Updated once PDF.js reports the real page count. */
  totalPages: number;
  loadedPdfProxy: pdfjsLib.PDFDocumentProxy | null;
  primaryViewportCtrl: ReaderViewportCtrl | null;
  secondaryViewportCtrl: ReaderViewportCtrl | null;
  zeroTextPages: Set<number>;
  readerRightVisibleTabs: ('properties' | 'annotations' | 'preview')[];
  /** Called after annotations change (refreshRightMetadataInPlace), so the sidebar list follows. */
  onAnnotationsChanged?: () => void;
  /** Called with the current page when the visible page changes. */
  onPageShown?: (page: number) => void;
}
