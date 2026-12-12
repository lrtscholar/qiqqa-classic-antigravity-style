// The app shell's in-memory state, its stored pieces (doc extras, Word document, workbook, Classic configuration) and tiny shared helpers.
import { setOpenExternalReporter } from './open_external';
import { escapeHtml } from './html_util';
import { isTauriRuntime } from './bridge';
import { browserCatalogId, catalogKey, catalogLibraries } from './browser_catalog';
import type {
  AudioRecordingItem,
  CanvasBoardEdge,
  CanvasBoardNode,
  CitationNetworkDto,
  CompiledTypstResult,
  DocRecord,
  DuplicateClusterDto,
  ExpeditionDto,
  GroundedExcerptDto,
  InkNotebookRecord,
  InkStrokeItem,
  LibraryRecord,
  NoteRecord,
  ScreeningDoc,
  SpreadsheetWorkbookDto,
  SrsCardItem,
  StylusTelemetrySnapshot,
  WatchFolderItem,
  WordDocumentModelDto,
} from './bridge';
import {
  INITIAL_MANUSCRIPT_BODY,
  SEED_DOCUMENTS,
  SEED_SCREENING_POOL,
} from './data';
import type { ProxyRule } from './connector_proxies';
import type { RenderedGraphNode } from './discovery';
import type { EpubTypographyState } from './epub_reader';
import type { InkLayer, PaperModeType } from './ink';
import { createDefaultSpreadsheet } from './office_panes';
import { workbookFile } from './office_documents';
import { wordFiles } from './office_word_state';
import {
  createDefaultBrainstormState,
  createDefaultPivotState,
  createDefaultQiqqaExpeditionState,
} from './qiqqa_discovery_modules';
import type { QiqqaBrainstormState, QiqqaExpeditionState, QiqqaPivotState } from './qiqqa_discovery_modules';
import { createInitialDockLayoutState } from './qiqqa_dock_layout';
import type { DockLayoutState, DockTabKind, LibrarySearchSheet } from './qiqqa_dock_layout';
import {
  createDefaultInCiteState,
  createDefaultQiqqaConfigState,
  createDefaultSnifferState,
  createDefaultWebBrowserState,
} from './qiqqa_incite_sniffer_config';
import type {
  AnnotationReportConfig,
  QiqqaConfigurationState,
  QiqqaInCiteState,
  QiqqaSnifferState,
  QiqqaWebBrowserState,
} from './qiqqa_incite_sniffer_config';
import { createDefaultLibraryFilters } from './qiqqa_library_filters';
import type { LibraryFilterState } from './qiqqa_library_filters';
import type { PdfReaderTabState } from './qiqqa_reader_types';
import type { InkHitWithLibrary } from './ink_view_actions';
import { createDefaultStartPageState } from './qiqqa_start';
import type { StartPageState } from './qiqqa_start';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { DocExtraStore } from './doc_extra_store';
import { DEFAULT_MODEL_PACKS } from './settings';
import type { AutoTagRuleState, ModelPackRow } from './settings';
import { createDefaultSplitWorkspaceState } from './split_workspace';
import type { SplitWorkspaceState } from './split_workspace';
import { loadAppearanceSettings } from './theme_and_layout';
import type { AppearanceSettings } from './theme_and_layout';
import { asRecord, loadLocalJson, onLocalStoreProblem, saveLocalJson } from './local_store';

export const manualViewState = { activeChapterId: 'ch1', filterQuery: '' };

type StudioTheme = 'qiqqa' | 'parchment' | 'dark';

export const DOC_EXTRAS_STORAGE_KEY = catalogKey('folio_qiqqa_doc_extra_v5');

export const docExtraStore = new DocExtraStore(DOC_EXTRAS_STORAGE_KEY);

const words = wordFiles();
type PublishingState = Pick<AppState, 'manuscriptTitle' | 'manuscriptAuthor' | 'manuscriptBody'
  | 'compiledTypst' | 'typstCompileError' | 'rustCslBibLines'>;
const manuscripts = new Map<string, PublishingState>();
function publishing(libraryId: string): PublishingState {
  const current = manuscripts.get(libraryId);
  if (current) return current;
  const initial: PublishingState = {
    manuscriptTitle: 'Offline-First Active Recall and Systematic Synthesis in Large Academic Libraries',
    manuscriptAuthor: 'Folio Studio Researcher',
    manuscriptBody: INITIAL_MANUSCRIPT_BODY,
    compiledTypst: null,
    typstCompileError: null,
    rustCslBibLines: [],
  };
  manuscripts.set(libraryId, initial);
  return initial;
}

export function previousWordDocument() {
  return words.previous(state.activeLibraryId, state.docs);
}

export function wordRecovery(libraryId: string, reopen: () => void) {
  return words.recovery(libraryId, reopen, state.docs);
}

export function saveWordDocToStorage(doc: WordDocumentModelDto) {
  const libraryId = state.activeLibraryId;
  const docs = state.docs;
  const replacing = doc !== words.open(libraryId, docs).doc;
  const current = () => libraryId === state.activeLibraryId && docs === state.docs;
  // A keystroke belongs in its original library even if navigation has since
  // continued. Transfers require that the active destination is still open.
  return words.save(libraryId, doc, replacing ? current : undefined).then((saved) => saved && current());
}

const firstWorkbook = () => createDefaultSpreadsheet(initialPapers);

export function loadSavedWorkbook(): SpreadsheetWorkbookDto {
  return workbookFile.open(firstWorkbook);
}

export function saveWorkbookToStorage(wb: SpreadsheetWorkbookDto, previous = wb) {
  return workbookFile.save(wb, previous);
}

export async function changeWorkbook<R>(update: (book: SpreadsheetWorkbookDto) => R): Promise<R | null> {
  const result = await workbookFile.change(firstWorkbook, update);
  if (result !== null) state.workbook = loadSavedWorkbook();
  return result;
}

export interface AppState {
  tab: DockTabKind;
  dockLayout: DockLayoutState;
  appearance: AppearanceSettings;
  qConfig: QiqqaConfigurationState;
  startPage: StartPageState;
  readerStateByTab: Record<string, PdfReaderTabState>;
  inCiteState: QiqqaInCiteState;
  expeditionState: QiqqaExpeditionState;
  brainstormState: QiqqaBrainstormState;
  pivotState: QiqqaPivotState;
  snifferState: QiqqaSnifferState;
  webState: QiqqaWebBrowserState;
  annReportDocs: DocRecord[];
  annReportCfg: AnnotationReportConfig;
  searchSheet?: LibrarySearchSheet;
  docExtras: Record<string, DocExtraUserMeta>;

  theme: StudioTheme;
  touchMode: boolean;
  libraries: LibraryRecord[];
  activeLibraryId: string;
  notebooks: InkNotebookRecord[];
  activeNotebookId: string;
  activeInkPage: number;
  /** Mirror of the vault's notes for the split-workspace note pane (the vault is the store). */
  notesList: NoteRecord[];
  /** Words in the vault's notes, for the Home dashboard. */
  vaultWordCount: number;
  usingNativeVaultDocs: boolean;
  /** Identity of the most recent completed desktop hydration, including its sample fallback. */
  nativeCatalogLoad: 'loading' | 'ready' | 'error' | null;
  citationLibraryLoad: { libraryId: string; native: boolean } | null;

  wordDoc: WordDocumentModelDto;
  workbook: SpreadsheetWorkbookDto;
  splitWorkspace: SplitWorkspaceState;

  searchQuery: string;
  groundedDrawerOpen: boolean;
  groundedExcerpts: GroundedExcerptDto[];
  duplicateDrawerOpen: boolean;
  duplicateClusters: DuplicateClusterDto[];

  libFilters: LibraryFilterState;
  showPivot: boolean;
  docs: DocRecord[];
  selectedDocId: string;
  openTabDocIds: string[];

  activePortalIdx: number;
  pdfPageByDoc: Record<string, number>;
  pdfScale: number;
  epubChapterByDoc: Record<string, number>;
  epubTypo: EpubTypographyState;
  lastComputedCfi: string;
  readingRulerActive: boolean;
  columnCrop: boolean;
  showWritingMargin: boolean;
  marginNotes: Record<string, string[]>;
  ttsPlaying: boolean;
  ttsWordIdx: number;

  inkTool: 'pen' | 'fountain' | 'highlighter' | 'eraser' | 'lasso';
  inkColor: string;
  inkWidth: number;
  inkPenOnly: boolean;
  inkPageTranscript: string;
  inkSearchQuery: string;
  inkSearchHits: InkHitWithLibrary[];
  inkSearchAllLibraries: boolean;
  inkTemplate: 'dot_grid' | 'ruled' | 'grid' | 'cornell' | 'blank';
  paperMode: PaperModeType;
  inkLayers: InkLayer[];
  activeLayerId: string;
  selectedStrokeIds: Set<string>;
  snapToShape: boolean;
  smartDarkInvert: boolean;
  inkStrokes: InkStrokeItem[];
  inkUndoStack: InkStrokeItem[][];
  inkRedoStack: InkStrokeItem[][];
  audioPlayheadMs: number;
  audioDurationMs: number;
  isRecordingAudio: boolean;
  recordedAudioUrl: string | null;
  audioRecordings: AudioRecordingItem[];
  stylusTelemetry: StylusTelemetrySnapshot;

  canvasNodes: CanvasBoardNode[];
  canvasEdges: CanvasBoardEdge[];
  canvasZoom: number;
  canvasPanX: number;
  canvasPanY: number;
  canvasSelectedNodeId: string | null;
  canvasLinkFromId: string | null;

  /** Mirror of the Anki studio's cards (the studio is the store). */
  srsCards: SrsCardItem[];

  reviewSubtab: 'elas' | 'citations' | 'expedition';
  screeningModelPreset: 'elas_ultra' | 'naive_bayes';
  screeningPool: ScreeningDoc[];
  consecutiveExcludes: number;
  stoppingSuggested: boolean;
  liveCitationNet: CitationNetworkDto | null;
  selectedCitationNode: RenderedGraphNode | null;
  liveExpedition: ExpeditionDto | null;
  autoTagRules: AutoTagRuleState;

  cslStyle: 'apa' | 'ieee' | 'chicago' | 'nature';
  publishFormat: 'typst' | 'pandoc' | 'latex' | 'docx';
  manuscriptTitle: string;
  manuscriptAuthor: string;
  manuscriptBody: string;
  compiledTypst: CompiledTypstResult | null;
  typstCompileError: string | null;
  rustCslBibLines: string[];

  watchFolders: WatchFolderItem[];
  modelPacks: ModelPackRow[];
  lastSyncInfo: string;
  daemonStatus: { browserCapture: string; lanListener: string };
  connectorSettings: { token: string; allowZoteroConnector: boolean } | null;
  /** Library proxies (EZproxy, OpenAthens) the browser extension learned; see connector_proxies.ts. */
  connectorProxies: ProxyRule[];
  toast: string;
}

// Declared before `state` because building `state` loads the Configuration from this key. Declared
// after it, the read hit the temporal dead zone, the error was swallowed, and saved Configuration
// settings were never restored at startup.
export const QCONFIG_KEY = 'folio_qiqqa_config_v1';

const initialPapers = browserCatalogId === 'default' ? SEED_DOCUMENTS : [];
const firstPaper = initialPapers[0]?.id ?? '';
export const state: AppState = {
  tab: 'start',
  dockLayout: createInitialDockLayoutState(),
  appearance: loadAppearanceSettings(),
  qConfig: loadQiqqaConfig(),
  startPage: createDefaultStartPageState(),
  readerStateByTab: {},
  inCiteState: createDefaultInCiteState(firstPaper),
  expeditionState: createDefaultQiqqaExpeditionState(firstPaper),
  brainstormState: createDefaultBrainstormState(),
  pivotState: createDefaultPivotState(),
  snifferState: createDefaultSnifferState(firstPaper),
  webState: createDefaultWebBrowserState(),
  annReportDocs: [],
  annReportCfg: {
    includeHighlights: true,
    includeBoxNotes: true,
    includeComments: true,
    includeAbstract: true,
    includeBibtex: false,
    onlyFavourites: false,
    minRating: 0,
    stageFilter: '',
    selectedTags: new Set<string>(),
  },
  docExtras: docExtraStore.records,

  theme: 'qiqqa',
  touchMode: false,
  libraries: !isTauriRuntime() ? catalogLibraries() : [
    {
      id: 'default',
      title: 'Research Library',
      description: 'Default portable Qiqqa vault',
      watch_folders: [],
      created_at_ms: Date.now(),
    },
  ],
  activeLibraryId: browserCatalogId,
  notebooks: [{ id: 'default-notebook', title: 'Research Scratchpad', attached_doc_id: null }],
  activeNotebookId: 'default-notebook',
  activeInkPage: 0,
  notesList: [],
  vaultWordCount: 0,
  usingNativeVaultDocs: false,
  nativeCatalogLoad: null,
  citationLibraryLoad: null,

  get wordDoc() { return words.open(this.activeLibraryId, this.docs).doc; },
  set wordDoc(value) { words.open(this.activeLibraryId, this.docs).doc = value; },
  workbook: loadSavedWorkbook(),
  splitWorkspace: createDefaultSplitWorkspaceState(
    initialPapers,
    [],
    [{ id: 'default-notebook', title: 'Research Scratchpad', attached_doc_id: null }]
  ),

  searchQuery: '',
  groundedDrawerOpen: false,
  groundedExcerpts: [],
  duplicateDrawerOpen: false,
  duplicateClusters: [],

  libFilters: createDefaultLibraryFilters(),
  showPivot: false,
  docs: structuredClone(initialPapers),
  selectedDocId: firstPaper,
  openTabDocIds: firstPaper ? [firstPaper] : [],

  activePortalIdx: 0,
  pdfPageByDoc: {},
  pdfScale: 1.25,
  epubChapterByDoc: {},
  epubTypo: { fontFamily: 'serif', fontSizePx: 17, lineHeight: 1.72 },
  lastComputedCfi: 'epubcfi(/6/14[ch04]!/4/2/8,/1:0,/1:142)',
  readingRulerActive: false,
  columnCrop: false,
  showWritingMargin: true,
  marginNotes: !firstPaper ? {} : {
    [SEED_DOCUMENTS[0].id]: [
      'Compare DSR stability curve against SM-2 baseline on 10k-card decks.',
      'Check Eq. (2) decay factor when desired retention R = 0.90.',
    ],
  },
  ttsPlaying: false,
  ttsWordIdx: -1,

  inkTool: 'fountain',
  inkColor: '#1b1917',
  inkWidth: 3.4,
  inkPenOnly: false,
  inkPageTranscript: '',
  inkSearchQuery: '',
  inkSearchHits: [],
  inkSearchAllLibraries: false,
  inkTemplate: 'dot_grid',
  paperMode: 'fixed',
  inkLayers: [
    { id: 'layer-base', name: 'Handwritten Notes', visible: true, locked: false },
    { id: 'layer-hl', name: 'Highlights & Callouts', visible: true, locked: false },
    { id: 'layer-diagrams', name: 'Diagrams & Shapes', visible: true, locked: false },
  ],
  activeLayerId: 'layer-base',
  selectedStrokeIds: new Set(),
  snapToShape: false,
  smartDarkInvert: true,
  inkStrokes: [
    {
      id: 'seed-stroke-1',
      layerId: 'layer-base',
      tool: 'fountain',
      color: '#1b1917',
      width: 3.4,
      audioOffsetMs: 1200,
      points: [
        { x: 90, y: 120, pressure: 0.4, tilt_x: 10, tilt_y: -5, dt_ms: 0 },
        { x: 140, y: 98, pressure: 0.72, tilt_x: 12, tilt_y: -5, dt_ms: 16 },
        { x: 205, y: 112, pressure: 0.85, tilt_x: 11, tilt_y: -4, dt_ms: 32 },
        { x: 270, y: 95, pressure: 0.65, tilt_x: 10, tilt_y: -4, dt_ms: 48 },
        { x: 335, y: 116, pressure: 0.35, tilt_x: 8, tilt_y: -3, dt_ms: 64 },
      ],
    },
    {
      id: 'seed-stroke-2',
      layerId: 'layer-hl',
      tool: 'highlighter',
      color: '#eab308',
      width: 16,
      audioOffsetMs: 4200,
      points: [
        { x: 86, y: 168, pressure: 0.6, tilt_x: 0, tilt_y: 0, dt_ms: 0 },
        { x: 355, y: 168, pressure: 0.6, tilt_x: 0, tilt_y: 0, dt_ms: 32 },
      ],
    },
  ],
  inkUndoStack: [],
  inkRedoStack: [],
  audioPlayheadMs: 10000,
  audioDurationMs: 10000,
  isRecordingAudio: false,
  recordedAudioUrl: null,
  audioRecordings: [],
  stylusTelemetry: {
    total_samples: 0,
    buffered_samples: 0,
    estimated_hz: 120,
    avg_pressure: 0.55,
    max_tilt_deg: 12,
    palm_rejections: 0,
  },


  canvasNodes: [],
  canvasEdges: [],
  canvasZoom: 1.0,
  canvasPanX: 0,
  canvasPanY: 0,
  canvasSelectedNodeId: null,
  canvasLinkFromId: null,

  srsCards: [],

  reviewSubtab: 'elas',
  screeningModelPreset: 'elas_ultra',
  screeningPool: structuredClone(SEED_SCREENING_POOL),
  consecutiveExcludes: 0,
  stoppingSuggested: false,
  liveCitationNet: null,
  selectedCitationNode: null,
  liveExpedition: null,
  autoTagRules: {
    whitelist: ['fsrs', 'xy-cut++', 'active-learning', 'epub-cfi', 'citation-network'],
    blacklist: ['et al', 'figure', 'table', 'introduction', 'copyright'],
  },

  cslStyle: 'apa',
  publishFormat: 'typst',
  get manuscriptTitle() { return publishing(this.activeLibraryId).manuscriptTitle; },
  set manuscriptTitle(value) { publishing(this.activeLibraryId).manuscriptTitle = value; },
  get manuscriptAuthor() { return publishing(this.activeLibraryId).manuscriptAuthor; },
  set manuscriptAuthor(value) { publishing(this.activeLibraryId).manuscriptAuthor = value; },
  get manuscriptBody() { return publishing(this.activeLibraryId).manuscriptBody; },
  set manuscriptBody(value) { publishing(this.activeLibraryId).manuscriptBody = value; },
  get compiledTypst() { return publishing(this.activeLibraryId).compiledTypst; },
  set compiledTypst(value) { publishing(this.activeLibraryId).compiledTypst = value; },
  get typstCompileError() { return publishing(this.activeLibraryId).typstCompileError; },
  set typstCompileError(value) { publishing(this.activeLibraryId).typstCompileError = value; },
  get rustCslBibLines() { return publishing(this.activeLibraryId).rustCslBibLines; },
  set rustCslBibLines(value) { publishing(this.activeLibraryId).rustCslBibLines = value; },

  watchFolders: [],
  modelPacks: structuredClone(DEFAULT_MODEL_PACKS),
  lastSyncInfo:
    'Cloud-Folder Safe Mode: ops/<device>.jsonl append-only · 0 conflicts · BLAKE3 CAS intact',
  connectorSettings: null,
  connectorProxies: [],
  daemonStatus: {
    browserCapture: isTauriRuntime() ? 'Active on http://127.0.0.1:23119' : 'The extension needs the desktop app; in this browser, use the Save to Folio bookmarklet below',
    lanListener: 'Not running',
  },
  toast: isTauriRuntime()
    ? 'Ready. Right-click a tab to split or float it.'
    : 'Ready (browser preview). Right-click a tab to split it.',
};

// The sync journal retains every background update. A delayed confirmation
// should leave the user's last action (and any Undo button) on screen.
let lastActionAt = -Infinity;
export function setSyncNotice(msg: string) {
  if (performance.now() - lastActionAt < 4000 || document.querySelector('#status-toast .status-toast-action')) return;
  setToast(msg);
}

export function setToast(msg: string) {
  lastActionAt = performance.now();
  state.toast = msg;
  const el = document.getElementById('status-toast');
  if (el) {
    el.textContent = msg;
    el.title = msg;
  }
}

/**
 * A status message with one action button in front of it (for example Undo). The next message
 * replaces both; the button works once.
 */
export function setToastAction(msg: string, label: string, run: () => void) {
  setToast(msg);
  const el = document.getElementById('status-toast');
  if (!el) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'aug-small-btn status-toast-action';
  b.dataset.toastLibrary = state.activeLibraryId;
  b.textContent = label;
  b.setAttribute('aria-label', `${label}: ${msg}`);
  b.addEventListener('click', () => {
    b.remove();
    run();
  }, { once: true });
  el.prepend(b);
}

setOpenExternalReporter((message) => setToast(message));

// Failed local saves reach the status bar instead of being swallowed. Saves can run on every
// keystroke, so the same message is shown at most every 30 seconds.
let lastStoreProblem = { message: '', atMs: 0 };
onLocalStoreProblem((message) => {
  const now = Date.now();
  if (message === lastStoreProblem.message && now - lastStoreProblem.atMs < 30_000) return;
  lastStoreProblem = { message, atMs: now };
  console.warn('[Folio storage]', message);
  setToast(message);
});

export { escapeHtml };

export function getSelectedDoc(): DocRecord {
  return state.docs.find((d) => d.id === state.selectedDocId) ?? state.docs[0];
}


/** Classic Configuration (Novice/Expert, captions, startup options) persists across restarts. */
function loadQiqqaConfig() {
  const base = createDefaultQiqqaConfigState();
  return loadLocalJson(
    QCONFIG_KEY,
    'Configuration settings',
    (v) => {
      const rec = asRecord(v);
      return rec ? { ...base, ...(rec as Partial<typeof base>) } : null;
    },
    () => base
  );
}

export function persistQiqqaConfig() {
  const { darkMode: _dark, ...rest } = state.qConfig;
  // On failure the in-memory setting still applies for this session, and the user is told.
  saveLocalJson(QCONFIG_KEY, rest, 'the Configuration settings');
}
