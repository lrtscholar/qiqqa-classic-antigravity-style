// The app shell's in-memory state, its stored pieces (doc extras, Word document, workbook, Classic configuration) and tiny shared helpers.
import { escapeHtml } from './html_util';
import { isTauriRuntime } from './bridge';
import type {
  AudioRecordingItem,
  CanvasBoardEdge,
  CanvasBoardNode,
  CanvasBoardRecord,
  CitationNetworkDto,
  CompiledTypstResult,
  DocRecord,
  DuplicateClusterDto,
  ExpeditionDto,
  GraphEdgeDto,
  GroundedExcerptDto,
  InkNoteHitDto,
  InkNotebookRecord,
  InkStrokeItem,
  LibraryRecord,
  NoteRecord,
  SchedulePreviewDto,
  ScreeningDoc,
  SearchHitDto,
  SpreadsheetWorkbookDto,
  SrsCardItem,
  StylusTelemetrySnapshot,
  WatchFolderItem,
  WordDocumentModelDto,
} from './bridge';
import {
  INITIAL_NOTE_MARKDOWN,
  SEED_CANVAS_EDGES,
  SEED_CANVAS_NODES,
  SEED_DOCUMENTS,
  SEED_SCREENING_POOL,
  SEED_SRS_CARDS,
} from './data';
import type { RenderedGraphNode } from './discovery';
import type { EpubTypographyState } from './epub_reader';
import type { InkLayer, PaperModeType } from './ink';
import { createDefaultSpreadsheet, createDefaultWordDocument } from './office_panes';
import {
  createDefaultBrainstormState,
  createDefaultPivotState,
  createDefaultQiqqaExpeditionState,
} from './qiqqa_discovery_modules';
import type { QiqqaBrainstormState, QiqqaExpeditionState, QiqqaPivotState } from './qiqqa_discovery_modules';
import { createInitialDockLayoutState } from './qiqqa_dock_layout';
import type { DockLayoutState, DockTabKind } from './qiqqa_dock_layout';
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
import { createDefaultStartPageState } from './qiqqa_start';
import type { StartPageState } from './qiqqa_start';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { DEFAULT_MODEL_PACKS } from './settings';
import type { AutoTagRuleState, ModelPackRow } from './settings';
import { createDefaultSplitWorkspaceState } from './split_workspace';
import type { SplitWorkspaceState } from './split_workspace';
import { loadAppearanceSettings } from './theme_and_layout';
import type { AppearanceSettings } from './theme_and_layout';
import { asRecord, loadLocalJson, onLocalStoreProblem, saveLocalJson } from './local_store';

export const manualViewState = { activeChapterId: 'ch1', filterQuery: '' };

type StudioTheme = 'qiqqa' | 'parchment' | 'dark';

function loadSavedDocExtras(): Record<string, DocExtraUserMeta> {
  return loadLocalJson(
    'folio_qiqqa_doc_extra_v5',
    'extra document details',
    (v) => asRecord(v) as Record<string, DocExtraUserMeta> | null,
    () => ({})
  );
}

const WORD_DOC_STORAGE_KEY = 'folio_word_doc_v8';
const WORKBOOK_STORAGE_KEY = 'folio_workbook_v8';

function loadSavedWordDoc(docs: DocRecord[]): WordDocumentModelDto {
  // An empty document (no blocks) is a real saved state, not a reason to bring the sample back.
  return loadLocalJson(
    WORD_DOC_STORAGE_KEY,
    'Word document',
    (v) => (Array.isArray(asRecord(v)?.blocks) ? (v as WordDocumentModelDto) : null),
    () => createDefaultWordDocument(docs)
  );
}

export function saveWordDocToStorage(doc: WordDocumentModelDto) {
  saveLocalJson(WORD_DOC_STORAGE_KEY, doc, 'the Word document');
}

function loadSavedWorkbook(docs: DocRecord[]): SpreadsheetWorkbookDto {
  // A workbook always has at least one sheet; anything else is kept aside as unreadable.
  return loadLocalJson(
    WORKBOOK_STORAGE_KEY,
    'spreadsheet',
    (v) => {
      const sheets = asRecord(v)?.sheets;
      return Array.isArray(sheets) && sheets.length > 0 ? (v as SpreadsheetWorkbookDto) : null;
    },
    () => createDefaultSpreadsheet(docs)
  );
}

export function saveWorkbookToStorage(wb: SpreadsheetWorkbookDto) {
  saveLocalJson(WORKBOOK_STORAGE_KEY, wb, 'the spreadsheet');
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
  crossSearchQuery: string;
  docExtras: Record<string, DocExtraUserMeta>;

  theme: StudioTheme;
  touchMode: boolean;
  libraries: LibraryRecord[];
  activeLibraryId: string;
  notebooks: InkNotebookRecord[];
  activeNotebookId: string;
  activeInkPage: number;
  notesList: NoteRecord[];
  activeNoteId: string | null;
  activeNoteTitle: string;
  canvasesList: CanvasBoardRecord[];
  activeCanvasId: string | null;
  usingNativeVaultDocs: boolean;

  wordDoc: WordDocumentModelDto;
  workbook: SpreadsheetWorkbookDto;
  splitWorkspace: SplitWorkspaceState;

  searchQuery: string;
  groundedDrawerOpen: boolean;
  groundedHits: SearchHitDto[];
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
  inkSearchHits: InkNoteHitDto[];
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

  noteMarkdown: string;
  incomingBacklinks: GraphEdgeDto[];

  canvasNodes: CanvasBoardNode[];
  canvasEdges: CanvasBoardEdge[];
  canvasZoom: number;
  canvasPanX: number;
  canvasPanY: number;
  canvasSelectedNodeId: string | null;
  canvasLinkFromId: string | null;

  srsCards: SrsCardItem[];
  srsIdx: number;
  srsShowAnswer: boolean;
  srsShowCreator: boolean;
  srsPreview: SchedulePreviewDto | null;
  revealedOcclusions: Set<number>;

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
  toast: string;
}

// Declared before `state` because building `state` loads the Configuration from this key. Declared
// after it, the read hit the temporal dead zone, the error was swallowed, and saved Configuration
// settings were never restored at startup.
export const QCONFIG_KEY = 'folio_qiqqa_config_v1';

export const state: AppState = {
  tab: 'start',
  dockLayout: createInitialDockLayoutState(),
  appearance: loadAppearanceSettings(),
  qConfig: loadQiqqaConfig(),
  startPage: createDefaultStartPageState(),
  readerStateByTab: {},
  inCiteState: createDefaultInCiteState(SEED_DOCUMENTS[0].id),
  expeditionState: createDefaultQiqqaExpeditionState(SEED_DOCUMENTS[0].id),
  brainstormState: createDefaultBrainstormState(),
  pivotState: createDefaultPivotState(),
  snifferState: createDefaultSnifferState(SEED_DOCUMENTS[0].id),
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
  crossSearchQuery: '',
  docExtras: loadSavedDocExtras(),

  theme: 'qiqqa',
  touchMode: false,
  libraries: [
    {
      id: 'default',
      title: 'Research Library',
      description: 'Default portable Qiqqa vault',
      watch_folders: [],
      created_at_ms: Date.now(),
    },
  ],
  activeLibraryId: 'default',
  notebooks: [{ id: 'default-notebook', title: 'Research Scratchpad', attached_doc_id: null }],
  activeNotebookId: 'default-notebook',
  activeInkPage: 0,
  notesList: [
    {
      id: 'seed-note-1',
      title: 'Research Synthesis Notes',
      markdown_cache: INITIAL_NOTE_MARKDOWN,
    },
  ],
  activeNoteId: 'seed-note-1',
  activeNoteTitle: 'Research Synthesis Notes',
  canvasesList: [],
  activeCanvasId: null,
  usingNativeVaultDocs: false,

  wordDoc: loadSavedWordDoc(SEED_DOCUMENTS),
  workbook: loadSavedWorkbook(SEED_DOCUMENTS),
  splitWorkspace: createDefaultSplitWorkspaceState(
    SEED_DOCUMENTS,
    [
      {
        id: 'seed-note-1',
        title: 'Research Synthesis Notes',
        markdown_cache: INITIAL_NOTE_MARKDOWN,
      },
    ],
    [{ id: 'default-notebook', title: 'Research Scratchpad', attached_doc_id: null }]
  ),

  searchQuery: '',
  groundedDrawerOpen: false,
  groundedHits: [],
  groundedExcerpts: [],
  duplicateDrawerOpen: false,
  duplicateClusters: [],

  libFilters: createDefaultLibraryFilters(),
  showPivot: false,
  docs: structuredClone(SEED_DOCUMENTS),
  selectedDocId: SEED_DOCUMENTS[0].id,
  openTabDocIds: [SEED_DOCUMENTS[0].id],

  activePortalIdx: 0,
  pdfPageByDoc: {},
  pdfScale: 1.25,
  epubChapterByDoc: {},
  epubTypo: { fontFamily: 'serif', fontSizePx: 17, lineHeight: 1.72 },
  lastComputedCfi: 'epubcfi(/6/14[ch04]!/4/2/8,/1:0,/1:142)',
  readingRulerActive: false,
  columnCrop: false,
  showWritingMargin: true,
  marginNotes: {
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

  noteMarkdown: INITIAL_NOTE_MARKDOWN,
  incomingBacklinks: [],

  canvasNodes: structuredClone(SEED_CANVAS_NODES),
  canvasEdges: structuredClone(SEED_CANVAS_EDGES),
  canvasZoom: 1.0,
  canvasPanX: 0,
  canvasPanY: 0,
  canvasSelectedNodeId: null,
  canvasLinkFromId: null,

  srsCards: structuredClone(SEED_SRS_CARDS),
  srsIdx: 0,
  srsShowAnswer: false,
  srsShowCreator: false,
  srsPreview: null,
  revealedOcclusions: new Set(),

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
  manuscriptTitle:
    'Offline-First Active Recall and Systematic Synthesis in Large Academic Libraries',
  manuscriptAuthor: 'Folio Studio Researcher',
  manuscriptBody:
    '= Introduction\n\nModern academic libraries routinely exceed 10,000 PDFs and EPUBs. Combining deterministic BM25F retrieval with FSRS spaced repetition and active-learning abstract screening enables a single subscription-free desktop studio.\n\n= Bidirectional Anchoring\n\nFollowing Zettelkasten principles, every PDF region and EPUB CFI links directly to flashcards, notes, vector ink strokes, and local citation graphs.',
  compiledTypst: null,
  typstCompileError: null,
  rustCslBibLines: [],

  watchFolders: [],
  modelPacks: structuredClone(DEFAULT_MODEL_PACKS),
  lastSyncInfo:
    'Cloud-Folder Safe Mode: ops/<device>.jsonl append-only · 0 conflicts · BLAKE3 CAS intact',
  connectorSettings: null,
  daemonStatus: {
    browserCapture: isTauriRuntime() ? 'Active on http://127.0.0.1:23119' : 'Not available in the browser preview (desktop app only)',
    lanListener: 'Not running',
  },
  toast: isTauriRuntime()
    ? 'Ready. Right-click a tab to split or float it.'
    : 'Ready (browser preview). Right-click a tab to split it.',
};

export function setToast(msg: string) {
  state.toast = msg;
  const el = document.getElementById('status-toast');
  if (el) {
    el.textContent = msg;
    el.title = msg;
  }
}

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
