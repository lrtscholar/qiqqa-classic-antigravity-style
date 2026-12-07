import { setBibDetailsLookup } from './bib_details';
import { localYmd } from './date_local';
import { checkCitationLink } from './citation_link';
import { computeFsrs6PreviewAllRatings } from './fsrs6_core';
import { inferBibType } from './citation_format';
import { openStudioModal } from './ui_modal';
import {
  argbToHex,
  base64ToBytes,
  bytesToBase64,
  hexToArgb,
  invokeDesktop,
  invokeDesktopOrThrow,
  desktopStep,
  invokeDesktopReporting,
  isTauriRuntime,
  listenDesktopEvent,
  mapNativeDocToRecord,
  pickNativeFiles,
  pickNativeFolder,
  pickNativeSavePath,
  studioCasUrl,
  triggerBrowserDownload,
  type AudioRecordingItem,
  type CanvasBoardEdge,
  type CanvasBoardNode,
  type CanvasBoardRecord,
  type CitationNetworkDto,
  type CompiledTypstResult,
  type DocRecord,
  type DuplicateClusterDto,
  type ExpeditionDto,
  type GraphEdgeDto,
  type GroundedExcerptDto,
  type InkNoteHitDto,
  type InkNotebookRecord,
  type InkSample,
  type InkStrokeItem,
  type LibraryRecord,
  type NativeBootstrapPayload,
  type NativeDocDetailPayload,
  type NativeDocumentDto,
  type NoteRecord,
  type SchedulePreviewDto,
  type ScreeningDoc,
  type ScreeningQueueDto,
  type SearchHitDto,
  type SpreadsheetWorkbookDto,
  type SrsCardItem,
  type StylusTelemetrySnapshot,
  type SynthesizedAudioResult,
  type WatchFolderItem,
  type WordDocumentModelDto,
} from './bridge';
import {
  INITIAL_NOTE_MARKDOWN,
  SEED_CANVAS_EDGES,
  SEED_CANVAS_NODES,
  SEED_DOCUMENTS,
  SEED_SCREENING_POOL,
  SEED_SRS_CARDS,
} from './data';
import {
  drawLiveCitationNetwork,
  renderLiveExpeditionHtml,
  type RenderedGraphNode,
} from './discovery';
import { mountNoteEditor, renderMarkdownWithKatex, type NoteEditorHandle } from './editor';
import type { EpubTypographyState } from './epub_reader';
import {
  exportInkStrokesSvg,
  pointInPolygon,
  renderInkCanvasSurface,
  snapFreehandStroke,
  type InkLayer,
  type PaperModeType,
} from './ink';
import { icon, type IconName } from './icons';
import {
  createDefaultSpreadsheet,
  createDefaultWordDocument,
  insertTextIntoWordModelAtCursor,
  mountSpreadsheetPane,
  mountWordEditorPane,
} from './office_panes';
import { isPortalWindowMode, mountTearOffPortalWindow } from './portal_window';
import {
  createDefaultBrainstormState,
  createDefaultPivotState,
  createDefaultQiqqaExpeditionState,
  openAutoTagBlackWhiteListModal,
  renderMassDuplicateCheckingView,
  renderQiqqaBrainstormView,
  renderQiqqaExpeditionView,
  renderQiqqaPivotView,
  type QiqqaBrainstormState,
  type QiqqaExpeditionState,
  type QiqqaPivotState,
} from './qiqqa_discovery_modules';
import {
  createInitialDockLayoutState,
  renderCrossLibrarySearchView,
  renderDualTabbedLayout,
  type DockLayoutState,
  type DockLocation,
  type DockTab,
  type DockTabKind,
} from './qiqqa_dock_layout';
import {
  createDefaultInCiteState,
  createDefaultQiqqaConfigState,
  createDefaultSnifferState,
  createDefaultWebBrowserState,
  openAnnotationReportOptionsModal,
  openPopupInCiteModal,
  openSpeedReadModal,
  queryCrossrefCandidates,
  renderAnnotationReportViewerTab,
  renderQiqqaBibTexSnifferView,
  renderQiqqaConfigurationView,
  renderQiqqaInCiteView,
  renderQiqqaWebBrowserView,
  type AnnotationReportConfig,
  type QiqqaConfigurationState,
  type QiqqaInCiteState,
  type QiqqaSnifferState,
  type QiqqaWebBrowserState,
  type ScholarlySniffCandidate,
} from './qiqqa_incite_sniffer_config';
import {
  createDefaultLibraryFilters,
  renderQiqqaLibraryScreen,
  type LibraryFilterState,
} from './qiqqa_library';
import {
  createDefaultPdfReaderTabState,
  renderQiqqaReaderView,
  type PdfReaderTabState,
} from './qiqqa_reader';
import {
  createDefaultStartPageState,
  loadHomeHubState,
  renderQiqqaStartPage,
  saveHomeHubState,
  type StartPageState,
} from './qiqqa_start';
import {
  ensureDocExtraNormalized,
  formatDocBibtex,
  type DocExtraUserMeta,
  type PopupMenuEntry,
} from './qiqqa_widgets';
import {
  DEFAULT_MODEL_PACKS,
  fetchModelPackDiagnostics,
  type AutoTagRuleState,
  type ModelPackRow,
} from './settings';
import {
  createDefaultSplitWorkspaceState,
  mountSplitWorkspace,
  type SplitWorkspaceState,
} from './split_workspace';
import {
  loadIntranetConfigs,
  openIntranetLibraryDialog,
  renderQiqqaManualView,
  saveIntranetConfigs,
} from './synthetic_pdf';
import { openUniversalCommandPalette, type PaletteActionItem } from './command_palette';
import { renderJournalAlertsTab, type JournalWorkItemDto } from './journal_alerts';
import {
  openBibtexLinterModal,
  renderDiscourseLedgerTab,
  renderSynthesisMatrixTab,
  setSynthesisCellValue,
} from './research_power_tools';
import {
  LEAD_CORE_FEATURE_CATALOG,
  openFeatureAtlasModal,
  openGlobalQuickCaptureModal,
  recordResearchActivityPulse,
  type AtlasFeatureItem,
} from './home_library_reader_pro';
import type { MainStudioSubTab, Shelf3dGalaxyCtx } from './shelf3d_and_galaxy';
import type { DocPassageInput } from './cpu_semantic_llm_lab';
import type { KnowledgeSubSuite } from './knowledge_productivity_suites';
import type { OfficeStatsSubSuite } from './academic_office_and_stats_lab';
import {
  CPU_AI_LAB_FEATURE_CATALOG,
  KNOWLEDGE_SUITE_FEATURE_CATALOG,
  OFFICE_STATS_FEATURE_CATALOG,
  SHELF3D_GALAXY_FEATURE_CATALOG,
  V11_STUDIO_FEATURE_CATALOG,
} from './suite_catalogs';
import { mountSuite, prefetchSuitesWhenIdle, withSuite } from './suite_loader';
import {
  consumePendingLibraryMount,
  describeVaultSyncStatus,
  onVaultSyncStatus,
  openStudioVaultDialog,
} from './studio_vault';
import {
  applyUiCustomizationToDom,
  chordLabel,
  filterHiddenSuiteActions,
  getActiveKeymap,
  installToolbarDisclosureEngine,
  loadNamedLayouts,
  loadUiCustomization,
  mountPinnedToolsBar,
  onUiCustomizationChange,
  openCustomizeWorkspaceDialog,
  openToolbarModeMenu,
  promptLayoutName,
  refreshChordLabels,
  saveNamedLayout,
  saveUiCustomization,
} from './ui_customization';
import { installSvgTextScaler } from './svg_text_scale';
import { nextToolbarMode, sanitizeNamedLayout, TOOLBAR_MODES } from './ui_customization_core';
import { eventToChord, isBareChord, matchShortcut, type ShortcutActionId } from './keymap_core';
import {
  countPapersReadSince,
  flashProvenanceRect,
  installResearchBus,
  observeResearchGraph,
  openResearchSyncPanel,
  rebaselineResearchGraph,
} from './research_bus';
import {
  applyAppearanceSettingsToDom,
  CURATED_THEMES,
  getSidebarLayouts,
  loadAppearanceSettings,
  openQuickAppearanceDrawer,
  resetAllSidebarLayouts,
  resolveActivePalette,
  saveAppearanceSettings,
  saveSidebarLayouts,
  swapViewSidebars,
  type AppearanceSettings,
  type WorkspacePresetId,
} from './theme_and_layout';

const manualViewState = { activeChapterId: 'ch1', filterQuery: '' };

type StudioTheme = 'qiqqa' | 'parchment' | 'dark';

function loadSavedDocExtras(): Record<string, DocExtraUserMeta> {
  try {
    const raw = localStorage.getItem('folio_qiqqa_doc_extra_v5');
    if (raw) return JSON.parse(raw) as Record<string, DocExtraUserMeta>;
  } catch {
    // ignore
  }
  return {};
}

const WORD_DOC_STORAGE_KEY = 'folio_word_doc_v8';
const WORKBOOK_STORAGE_KEY = 'folio_workbook_v8';

function loadSavedWordDoc(docs: DocRecord[]): WordDocumentModelDto {
  try {
    const raw = localStorage.getItem(WORD_DOC_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as WordDocumentModelDto;
      if (parsed && Array.isArray(parsed.blocks) && parsed.blocks.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return createDefaultWordDocument(docs);
}

function saveWordDocToStorage(doc: WordDocumentModelDto) {
  try {
    localStorage.setItem(WORD_DOC_STORAGE_KEY, JSON.stringify(doc));
  } catch {
    // ignore
  }
}

function loadSavedWorkbook(docs: DocRecord[]): SpreadsheetWorkbookDto {
  try {
    const raw = localStorage.getItem(WORKBOOK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SpreadsheetWorkbookDto;
      if (parsed && Array.isArray(parsed.sheets) && parsed.sheets.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return createDefaultSpreadsheet(docs);
}

function saveWorkbookToStorage(wb: SpreadsheetWorkbookDto) {
  try {
    localStorage.setItem(WORKBOOK_STORAGE_KEY, JSON.stringify(wb));
  } catch {
    // ignore
  }
}

interface AppState {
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

const state: AppState = {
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

let ttsTimer: number | null = null;
let ttsAudioEl: HTMLAudioElement | null = null;
let activeNoteEditor: NoteEditorHandle | null = null;
let noteSaveTimer: number | null = null;
let activeLassoPolygon: { x: number; y: number }[] = [];
let mediaRecorder: MediaRecorder | null = null;
let audioChunks: Blob[] = [];
let recordingStartPerf = 0;
let recordingTickTimer: number | null = null;
let renderedCitationNodes: RenderedGraphNode[] = [];

function setToast(msg: string) {
  state.toast = msg;
  const el = document.getElementById('status-toast');
  if (el) {
    el.textContent = msg;
    el.title = msg;
  }
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function getSelectedDoc(): DocRecord {
  return state.docs.find((d) => d.id === state.selectedDocId) ?? state.docs[0];
}

// ============================================================================
// Live SQLite / CAS Multi-Library Hydration & Background Daemon Subscriptions
// ============================================================================

async function hydrateFromNativeDesktop(silent = false, targetLibraryId?: string) {
  if (!isTauriRuntime()) return;
  const boot = await invokeDesktop<NativeBootstrapPayload>('bootstrap_library_state', {
    libraryId: targetLibraryId ?? (state.usingNativeVaultDocs ? state.activeLibraryId : null),
  });
  if (!boot) return;

  if (boot.libraries && boot.libraries.length > 0) {
    state.libraries = boot.libraries;
  }
  state.activeLibraryId = boot.active_library_id;
  state.notebooks =
    boot.notebooks && boot.notebooks.length > 0
      ? boot.notebooks
      : [{ id: boot.default_notebook_id, title: 'Research Scratchpad', attached_doc_id: null }];
  if (!state.notebooks.some((n) => n.id === state.activeNotebookId)) {
    state.activeNotebookId = boot.default_notebook_id;
    state.activeInkPage = 0;
  }
  state.watchFolders = boot.watch_folders ?? [];
  state.connectorSettings =
    (await invokeDesktop<{ token: string; allowZoteroConnector: boolean }>('get_connector_settings')) ?? state.connectorSettings;
  state.audioRecordings = boot.audio_recordings ?? [];
  if (boot.model_packs && boot.model_packs.length > 0) {
    state.modelPacks = boot.model_packs;
  }

  if (boot.documents && boot.documents.length > 0) {
    state.usingNativeVaultDocs = true;
    state.docs = boot.documents.map((entry) => mapNativeDocToRecord(entry.document, entry.tags));
    if (!state.docs.some((d) => d.id === state.selectedDocId)) {
      state.selectedDocId = state.docs[0].id;
    }
    state.openTabDocIds = state.openTabDocIds.filter((id) => state.docs.some((d) => d.id === id));
    if (state.openTabDocIds.length === 0) {
      state.openTabDocIds = [state.selectedDocId];
    }
  } else if (targetLibraryId) {
    // Switching to a freshly created empty library
    state.usingNativeVaultDocs = true;
    state.docs = [];
    state.openTabDocIds = [];
  }

  if (boot.notes && boot.notes.length > 0) {
    state.notesList = boot.notes;
    const current = state.notesList.find((n) => n.id === state.activeNoteId) ?? state.notesList[0];
    state.activeNoteId = current.id;
    state.activeNoteTitle = current.title;
    state.noteMarkdown = current.markdown_cache;
  }

  if (boot.canvases && boot.canvases.length > 0) {
    state.canvasesList = boot.canvases;
    state.activeCanvasId = boot.canvases[0].id;
    try {
      const parsed = JSON.parse(boot.canvases[0].jsoncanvas_blob);
      if (Array.isArray(parsed.nodes)) state.canvasNodes = parsed.nodes;
      if (Array.isArray(parsed.edges)) state.canvasEdges = parsed.edges;
    } catch {
      // keep existing canvas nodes
    }
  }

  if (boot.due_cards && boot.due_cards.length > 0) {
    state.srsCards = boot.due_cards.map((c) => ({
      id: c.id,
      deck_id: c.deck_id,
      source_anchor_id: c.source_anchor_id,
      card_kind: c.card_kind,
      source_label: c.source_anchor_id ? `Anchor ${c.source_anchor_id.slice(0, 8)}` : 'Vault Deck',
      front: c.front_md,
      back: c.back_md,
      stability: c.stability,
      difficulty: c.difficulty,
      reps: c.reps,
      lapses: c.lapses,
      state: c.state,
      due_at_ms: c.due_at_ms,
    }));
  }

  if (boot.ink_strokes && boot.ink_strokes.length > 0) {
    state.inkStrokes = boot.ink_strokes.map((s) => ({
      id: s.id,
      layerId: s.layer_id || 'layer-base',
      tool:
        s.tool_kind === 'highlighter' || s.tool_kind === 'fountain' || s.tool_kind === 'shape'
          ? s.tool_kind
          : 'pen',
      color: argbToHex(s.color_argb),
      width: s.base_width,
      points: s.points,
      audioOffsetMs: s.audio_offset_ms ?? 0,
    }));
  }

  if (boot.audio_recordings && boot.audio_recordings.length > 0 && !state.recordedAudioUrl) {
    const latest = boot.audio_recordings[0];
    state.recordedAudioUrl = studioCasUrl(latest.blob_blake3, 'webm');
    state.audioDurationMs = Math.max(10000, latest.duration_ms);
  }

  if (!silent) {
    setToast(
      `Vault hydrated (${boot.libraries.length} libraries · ${boot.documents.length} docs · ${boot.due_cards.length} FSRS cards)`
    );
  }
  renderApp();
  rebaselineResearchGraph();
}

async function setupNativeDaemonListeners() {
  if (!isTauriRuntime()) return;
  await listenDesktopEvent<{ saved: number; doc_ids: string[] }>('folio://capture-received', (cap) => {
    setToast(`The browser extension added ${cap.saved} reference${cap.saved === 1 ? '' : 's'}.`);
    void hydrateFromNativeDesktop(true);
  });
  await listenDesktopEvent<number>('folio://watch-ingested', (count) => {
    setToast(`Added ${count} new document${count === 1 ? '' : 's'} from your watch folders.`);
    void hydrateFromNativeDesktop(true);
  });
  await listenDesktopEvent<string>('folio://lan-peer-synced', (peerId) => {
    state.lastSyncInfo = `Synced over the local network with ${peerId} at ${new Date().toLocaleTimeString()}`;
    setToast(`Synced with ${peerId} over the local network.`);
    void hydrateFromNativeDesktop(true);
  });
  await listenDesktopEvent<string>('folio://lan-listener-stopped', (reason) => {
    state.daemonStatus.lanListener = `LAN listener: ${reason}`;
    setToast(state.daemonStatus.lanListener);
    renderWorkspace();
  });
}

/**
 * Keeps the status bar on one row without cutting items off: the least important items
 * (data-sb-priority 5, then 4, ...) are hidden whole until the rest fit, leaving room for messages.
 */
function fitStatusBarByPriority() {
  const bar = document.querySelector<HTMLElement>('.qiqqa-statusbar');
  if (!bar) return;
  const items = Array.from(bar.querySelectorAll<HTMLElement>(':scope > [data-sb-priority]'));
  items.forEach((el) => (el.hidden = false));
  const toast = bar.querySelector<HTMLElement>('#status-toast');
  const minToast = Math.min(260, Math.max(120, bar.clientWidth * 0.18));
  const fits = () => {
    const used = items.reduce((w, el) => (el.hidden ? w : w + el.getBoundingClientRect().width + 6), 0);
    return used + (toast && toast.textContent?.trim() ? minToast : 0) <= bar.clientWidth - 12;
  };
  for (let p = 5; p >= 2 && !fits(); p--) {
    for (const el of items.filter((x) => Number(x.dataset.sbPriority) === p).reverse()) {
      if (fits()) break;
      el.hidden = true;
    }
  }
}
let statusBarResizeBound = false;
function bindStatusBarResize() {
  if (statusBarResizeBound) return;
  statusBarResizeBound = true;
  let raf = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(fitStatusBarByPriority);
  });
  document.fonts?.ready.then(() => fitStatusBarByPriority()).catch(() => {});
}

async function ingestBrowserFileObjects(files: FileList | File[]) {
  const arr = Array.from(files).filter((f) => {
    const low = f.name.toLowerCase();
    return low.endsWith('.pdf') || low.endsWith('.epub');
  });
  if (arr.length === 0) {
    setToast('Drop or pick .pdf or .epub files to ingest into Folio Studio');
    return;
  }

  let lastId: string | null = null;
  let importedCount = 0;
  const failedNames: string[] = [];
  for (const file of arr) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const isPdf = file.name.toLowerCase().endsWith('.pdf');
    if (isTauriRuntime()) {
      try {
        const outcome = await invokeDesktopOrThrow<{ doc_id: string }>('ingest_dropped_bytes', {
          libraryId: state.activeLibraryId,
          filename: file.name,
          bytesBase64: bytesToBase64(buf),
          tags: ['imported'],
        });
        lastId = outcome.doc_id;
        importedCount += 1;
      } catch {
        failedNames.push(file.name);
      }
    } else {
      const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const cleanTitle = file.name.replace(/\.(pdf|epub)$/i, '').replace(/[_-]+/g, ' ');
      const doc: DocRecord = {
        id,
        doc_kind: isPdf ? 'pdf' : 'epub_reflow',
        title: cleanTitle,
        authors_display: '',
        year: null,
        venue: '',
        reading_stage: 'Unread',
        rating: 0,
        is_favourite: false,
        page_or_spine_cnt: 1,
        citekey:
          cleanTitle
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '')
            .slice(0, 14) || 'localdoc',
        doi: null,
        tags: ['imported'],
        auto_tags: [],
        abstract_text: `Imported ${file.name} (${Math.round(buf.length / 1024)} KB). Open BibTeX Sniffer to add its details.`,
        excerpt_html: `<p>Loaded <strong>${escapeHtml(file.name)}</strong> (${Math.round(buf.length / 1024)} KB).</p>`,
        portals: [],
        localPdfBytes: isPdf ? buf : undefined,
      };
      state.docs.unshift(doc);
      lastId = id;
      importedCount += 1;
    }
  }

  if (isTauriRuntime()) {
    await hydrateFromNativeDesktop(true);
  }
  const fileWord = (n: number) => `${n} file${n === 1 ? '' : 's'}`;
  const failNote = failedNames.length
    ? ` Could not import ${fileWord(failedNames.length)}: ${failedNames.slice(0, 3).join(', ')}${failedNames.length > 3 ? '…' : ''}.`
    : '';
  if (importedCount > 0 || failNote) {
    setToast(
      (importedCount > 0
        ? isTauriRuntime()
          ? `Imported ${fileWord(importedCount)}.`
          : `Imported ${fileWord(importedCount)} into this browser session.`
        : '') + failNote
    );
  }
  if (lastId) openDocInReader(lastId);
}

function setupGlobalDragAndDrop() {
  let dragDepth = 0;
  const ensureOverlay = () => {
    let ov = document.getElementById('global-drop-overlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'global-drop-overlay';
      ov.className = 'drop-overlay';
      ov.innerHTML = `
        <div class="drop-overlay-card">
          <div style="font-family:var(--font-serif);font-size:20px;font-weight:600;margin-bottom:6px;">
            Drop PDF or EPUB into Folio Studio
          </div>
          <div style="font-size:13px;color:var(--ink-secondary);">
            ${isTauriRuntime() ? 'Each file is hashed, checked for near-duplicates and added to the full-text index.' : 'Files open in this browser session; the desktop app also indexes them.'}
          </div>
        </div>`;
      document.body.appendChild(ov);
    }
    return ov;
  };

  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepth += 1;
    ensureOverlay().classList.add('active');
  });
  window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      document.getElementById('global-drop-overlay')?.classList.remove('active');
    }
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    document.getElementById('global-drop-overlay')?.classList.remove('active');
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void ingestBrowserFileObjects(e.dataTransfer.files);
    }
  });
}

function ensureReadingRulerElement(): HTMLElement {
  let el = document.getElementById('sioyek-reading-ruler');
  if (!el) {
    el = document.createElement('div');
    el.id = 'sioyek-reading-ruler';
    el.className = 'reading-ruler-line';
    document.body.appendChild(el);
    window.addEventListener('mousemove', (ev) => {
      if (state.readingRulerActive && state.tab === 'reader') {
        el!.style.display = 'block';
        el!.style.top = `${Math.max(46, ev.clientY - 13)}px`;
      } else {
        el!.style.display = 'none';
      }
    });
  }
  el.style.display = state.readingRulerActive && state.tab === 'reader' ? 'block' : 'none';
  return el;
}

// ============================================================================
// Classic Qiqqa MainWindow Shell (`MainWindow.xaml`: DualTabbedLayout + StatusBar)
// ============================================================================

const DOCK_TAB_DEFAULTS: Record<
  Exclude<DockTabKind, 'start' | 'library' | 'reader'>,
  { title: string; iconName: IconName }
> = {
  incite: { title: 'Qiqqa InCite', iconName: 'quote' },
  expedition: { title: 'Expedition', iconName: 'expedition' },
  canvas: { title: 'Brainstorm', iconName: 'brainstorm' },
  web: { title: 'Web Browser', iconName: 'globe' },
  sniffer: { title: 'BibTeX Sniffer', iconName: 'sniffer' },
  pivot: { title: 'Pivot', iconName: 'pivot' },
  duplicates: { title: 'Find Duplicates', iconName: 'duplicate' },
  annreport: { title: 'Annotation Report', iconName: 'report' },
  crosssearch: { title: 'Cross-Library Search', iconName: 'search' },
  manual: { title: 'The Qiqqa Manual', iconName: 'book' },
  settings: { title: 'Configuration (Shift-F1)', iconName: 'settings' },
  word: { title: 'Word (.docx)', iconName: 'word' },
  sheet: { title: 'Excel (.xlsx)', iconName: 'sheet' },
  ink: { title: 'Stylus Ink', iconName: 'ink' },
  notes: { title: 'Notes & Backlinks', iconName: 'notes' },
  srs: { title: 'Active Recall (FSRS)', iconName: 'cards' },
  review: { title: 'Systematic Review & Graph', iconName: 'citations' },
  publish: { title: 'Typst & DOCX Publisher', iconName: 'pdf' },
  workspace: { title: 'Multi-Pane Workspace', iconName: 'split' },
  journals: { title: 'ABDC & Nature/Science Pool', iconName: 'journal' },
  matrix: { title: 'Synthesis Matrix', iconName: 'matrix' },
  discourse: { title: 'Discourse QCE Ledger', iconName: 'discourse' },
  shelf3d: { title: '3D Shelf & Citation Galaxy', iconName: 'citations' },
  cpu_ai: { title: 'CPU Embedding & Copilot', iconName: 'sparkles' },
  knowledge_suite: { title: 'Obsidian · Notion · Anki', iconName: 'notes' },
  office_stats: { title: 'Writer · Calc · PRISMA Lab', iconName: 'word' },
  open_discovery: { title: 'Open Discovery', iconName: 'globe' },
  submission_desk: { title: 'Submission Desk', iconName: 'lint' },
};

let pendingShelf3dSub: MainStudioSubTab | undefined;
let pendingKnowledgeSub: KnowledgeSubSuite | undefined;
let pendingOfficeSub: OfficeStatsSubSuite | undefined;

function openShelf3dSuiteNow(sub?: MainStudioSubTab, targetLocation?: DockLocation) {
  pendingShelf3dSub = sub;
  recordResearchActivityPulse(1);
  const title =
    sub === 'citation_galaxy'
      ? 'Citation Galaxy & Litmaps'
      : sub === 'topo_islands'
        ? 'Topic Islands 2.5D'
        : '3D Shelf & Cover-Flow';
  openToolMdiTab('shelf3d', title, 'citations', targetLocation);
}

function openCpuAiLabNow(targetLocation?: DockLocation) {
  recordResearchActivityPulse(1);
  openToolMdiTab('cpu_ai', 'CPU Embedding & Copilot', 'sparkles', targetLocation);
}

function openKnowledgeSuiteNow(
  sub: KnowledgeSubSuite = 'obsidian',
  targetLocation?: DockLocation
) {
  pendingKnowledgeSub = sub;
  recordResearchActivityPulse(1);
  const title =
    sub === 'obsidian'
      ? 'Obsidian Vault & Dataview'
      : sub === 'notion'
        ? 'Notion Research DBs'
        : 'Anki & FSRS-6 Studio';
  openToolMdiTab(
    'knowledge_suite',
    title,
    sub === 'anki' ? 'cards' : 'notes',
    targetLocation
  );
}

function openOfficeStatsLabNow(
  sub: OfficeStatsSubSuite = 'writer',
  targetLocation?: DockLocation
) {
  pendingOfficeSub = sub;
  recordResearchActivityPulse(1);
  const title =
    sub === 'writer'
      ? 'Academic Writer Pro'
      : sub === 'calc'
        ? 'Calc Statistical Sheet'
        : sub === 'slides'
          ? 'Impress Slides & Poster'
          : 'PRISMA 2020 & StatCheck';
  const ic: IconName =
    sub === 'calc' ? 'sheet' : sub === 'prisma_stats' ? 'chart' : 'word';
  openToolMdiTab('office_stats', title, ic, targetLocation);
}

function buildCombinedFeatureAtlasItems(): AtlasFeatureItem[] {
  const out: AtlasFeatureItem[] = [...LEAD_CORE_FEATURE_CATALOG];
  for (const item of V11_STUDIO_FEATURE_CATALOG) {
    out.push({ ...item, suite: 'v1.1.0 Studio & Submission' });
  }
  for (const item of SHELF3D_GALAXY_FEATURE_CATALOG) {
    const targetTab = item.category.includes('Citation')
      ? 'citation_galaxy'
      : item.category.includes('Topographic')
        ? 'topo_islands'
        : 'shelf3d';
    out.push({
      id: item.id.toUpperCase(),
      suite: `3D Shelf & Citation Galaxy · ${item.category}`,
      title: item.title,
      detail: `${item.category} — runs locally`,
      targetTab,
    });
  }
  for (const item of CPU_AI_LAB_FEATURE_CATALOG) {
    out.push({
      id: item.id.toUpperCase(),
      suite: `Local CPU Semantic AI & Copilot · ${item.category}`,
      title: item.title,
      detail: `${item.category} — runs on your CPU; optional local Ollama/llama.cpp`,
      targetTab: 'cpu_ai',
    });
  }
  for (const item of KNOWLEDGE_SUITE_FEATURE_CATALOG) {
    const targetTab = item.id.startsWith('not-')
      ? 'notion'
      : item.id.startsWith('ank-')
        ? 'anki'
        : 'obsidian';
    out.push({
      id: item.id.toUpperCase(),
      suite: `Knowledge Suites · ${item.category}`,
      title: item.title,
      detail: `${item.category} — Integrated local-first Obsidian / Notion / Anki FSRS-6 workflow`,
      targetTab,
    });
  }
  for (const item of OFFICE_STATS_FEATURE_CATALOG) {
    const targetTab = item.id.startsWith('c-')
      ? 'calc'
      : item.id.startsWith('s-')
        ? 'slides'
        : item.id.startsWith('p-')
          ? 'prisma_stats'
          : 'writer';
    out.push({
      id: item.id.toUpperCase(),
      suite: `Academic Office & Stats · ${item.category}`,
      title: item.title,
      detail: `${item.category} — writing, statistics, slides and meta-analysis`,
      targetTab,
    });
  }
  return out;
}

function openFeatureAtlasNow() {
  openFeatureAtlasModal({
    allFeatures: buildCombinedFeatureAtlasItems(),
    onLaunchTarget: (target) => {
      switch (target) {
        case 'appearance_drawer':
          openQuickAppearanceDrawerNow();
          break;
        case 'quick_capture':
          openQuickCaptureNow();
          break;
        case 'start':
          openToolMdiTab('start');
          break;
        case 'library':
          openToolMdiTab('library');
          break;
        case 'reader':
          openDocInReader(state.selectedDocId || state.docs[0]?.id || '');
          break;
        case 'journals':
          openToolMdiTab('journals', 'ABDC & Nature/Science Pool', 'journal');
          break;
        case 'shelf3d':
        case 'topo_islands':
        case 'citation_galaxy':
          openShelf3dSuiteNow(target);
          break;
        case 'cpu_ai':
          openCpuAiLabNow();
          break;
        case 'submission_desk':
          openSubmissionDeskNow();
          break;
        case 'open_discovery':
          openOpenDiscoveryNow();
          break;
        case 'vault':
          openUnifiedVaultNow();
          break;
        case 'research_sync':
          openResearchSyncPanel();
          break;
        case 'customize':
          openCustomizeWorkspaceNow('toolbar');
          break;
        case 'shortcuts':
          openCustomizeWorkspaceNow('shortcuts');
          break;
        case 'obsidian':
        case 'notion':
        case 'anki':
          openKnowledgeSuiteNow(target);
          break;
        case 'writer':
        case 'calc':
        case 'slides':
        case 'prisma_stats':
          openOfficeStatsLabNow(target);
          break;
        default:
          openToolMdiTab('start');
      }
    },
  });
}

function appendQuickCaptureToVaultLazy(
  text: string,
  kind: Parameters<typeof import('./knowledge_productivity_suites').appendQuickCaptureToVault>[1]
) {
  void withSuite('knowledge', (k) => k.appendQuickCaptureToVault(text, kind));
}

function openQuickCaptureNow() {
  openGlobalQuickCaptureModal({
    docs: state.docs,
    onSendToObsidian: (md) => {
      appendQuickCaptureToVaultLazy(md, 'fleeting_note');
      recordResearchActivityPulse(2);
      setToast('Sent Quick-Capture note into Obsidian Vault (00 Inbox / Fleeting).');
    },
    onAddTodo: (taskText) => {
      const hh = loadHomeHubState();
      const linkedCitekeys = Array.from(taskText.matchAll(/@([a-zA-Z0-9_-]+)/g)).map(
        (m) => m[1]
      );
      hh.todos.unshift({
        id: `td-${Date.now()}`,
        text: taskText,
        done: false,
        priority: 'medium',
        milestone: 'Quick Capture',
        dueDate: '',
        linkedCitekeys,
        createdAt: localYmd(),
      });
      saveHomeHubState(hh);
      appendQuickCaptureToVaultLazy(taskText, 'kanban_task');
      recordResearchActivityPulse(1);
      if (state.tab === 'start') renderWorkspace();
    },
    onToast: setToast,
  });
}

function buildShelf3dCtx(): Shelf3dGalaxyCtx {
  return {
    docs: state.docs,
    getHighlightsCount: (docId) => (state.docExtras[docId]?.highlights ?? []).length,
    onOpenDoc: (docId, page) => openDocInReader(docId, page),
    onOpenSplitDoc: (docId) => openDocInReader(docId, undefined, 'top-right'),
    onImportWork: (item) => {
      const yr = item.year ?? null;
      const firstAuthor =
        (item.authors_display.split(',')[0] ?? 'author')
          .trim()
          .split(/\s+/)
          .pop()
          ?.toLowerCase()
          .replace(/[^a-z0-9]/g, '') || 'paper';
      return importCrossrefJournalWork({
        doi: item.doi || '',
        title: item.title,
        authors: item.authors_display.split(',').map((s) => s.trim()).filter(Boolean),
        authors_display: item.authors_display,
        venue: item.venue || '',
        issns: [],
        published_date: yr ? `${yr}` : '',
        year: yr,
        work_type: 'journal-article',
        cited_by_count: 0,
        abstract_text: item.abstract_text,
        url: item.doi ? `https://doi.org/${item.doi}` : '',
        citekey: `${firstAuthor}${yr ?? 'nd'}`,
        bibtex: '',
      });
    },
    onCiteDoc: (doc) => {
      const formatted = `(${doc.authors_display.split(',')[0]}, ${doc.year ?? 'n.d.'})`;
      insertCitationIntoManuscriptAndWord(formatted, [doc.citekey]);
    },
    onToast: setToast,
  };
}

async function importParsedBibRecordsToLibrary(
  items: {
    title: string;
    authors: string[];
    year: number | null;
    venue: string;
    doi: string;
    abstract_text: string;
  }[]
) {
  let added = 0;
  let failed = 0;
  let incomplete = 0;
  for (const rec of items) {
    const yr = rec.year ?? null;
    const authorsDisplay = rec.authors.join(', ');
    const firstSurname =
      (rec.authors[0] ?? 'anon')
        .trim()
        .split(/[,\s]+/)[0]
        ?.toLowerCase()
        .replace(/[^a-z0-9]/g, '') || 'anon';
    const citekey = `${firstSurname}${yr ?? 'nd'}${rec.title.slice(0, 6).toLowerCase().replace(/[^a-z]/g, '')}`;
    if (!rec.doi || yr == null || !rec.venue) incomplete += 1;
    const ok = await importCrossrefJournalWork(
      {
        doi: rec.doi || '',
        title: rec.title,
        authors: rec.authors,
        authors_display: authorsDisplay,
        venue: rec.venue || '',
        issns: [],
        published_date: yr ? `${yr}` : '',
        year: yr,
        work_type: 'journal-article',
        cited_by_count: 0,
        abstract_text: rec.abstract_text,
        url: rec.doi ? `https://doi.org/${rec.doi}` : '',
        citekey,
        bibtex: '',
      },
      { quiet: true }
    );
    if (ok) added += 1;
    else failed += 1;
  }
  recordResearchActivityPulse(added);
  const recWord = (n: number) => `${n} reference${n === 1 ? '' : 's'}`;
  setToast(
    `Imported ${recWord(added)}` +
      (failed ? `; ${recWord(failed)} could not be saved` : '') +
      (incomplete ? `; ${recWord(incomplete)} lack a DOI, year or venue (left blank, not guessed)` : '') +
      '.'
  );
  renderApp();
}

setBibDetailsLookup((docId) => {
  const ex = state.docExtras[docId];
  if (!ex) return null;
  const details = { volume: (ex.volume || '').trim(), issue: (ex.number || '').trim(), pages: (ex.pages || '').trim() };
  return details.volume || details.issue || details.pages ? details : null;
});

/** The user's extra bibliographic details for a record, created with an inferred BibTeX type on first use. */
function getDocExtra(doc: DocRecord): DocExtraUserMeta {
  let ex = state.docExtras[doc.id];
  if (!ex) {
    ex = {
      bibType: inferBibType(doc.venue || '', doc.doc_kind || ''),
      volume: '',
      number: '',
      pages: '',
      publisher: /^Self-published/i.test(doc.venue) ? '' : doc.doc_kind === 'vanilla' ? doc.venue : '',
      rawBibtexOverride: undefined,
      comments: '',
      colour: '',
      dateAdded: localYmd(),
      dateLastRead: '',
      dateLastCited: '',
      boxAnnotations: [],
      highlights: [],
      customBibFields: [],
    };
    state.docExtras[doc.id] = ex;
  }
  return ensureDocExtraNormalized(ex);
}

function exportBundleLibraryNow() {
  const activeLib = state.libraries.find((l) => l.id === state.activeLibraryId);
  const payload = {
    format: 'qiqqa-bundle-v6',
    exportedAt: new Date().toISOString(),
    library: activeLib ?? { id: state.activeLibraryId, title: 'Bundle Library', description: '' },
    docs: state.docs.map((d) => ({ ...d, localPdfBytes: undefined })),
    docExtras: state.docExtras,
    brainstorm: { nodes: state.canvasNodes, edges: state.canvasEdges },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(activeLib?.title || 'qiqqa-library').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.qiqqa-bundle.json`;
  a.click();
  URL.revokeObjectURL(url);
  setToast(`Built & downloaded Bundle Library (${state.docs.length} documents)`);
}

function openIntranetSyncAndBundleDialog() {
  openIntranetLibraryDialog(
    state.libraries,
    state.activeLibraryId,
    (title, desc, syncPath, existingLibId) => void (async () => {
      const cfgs = loadIntranetConfigs();
      let targetId = existingLibId ?? `intranet-${Date.now()}`;
      if (!existingLibId && isTauriRuntime()) {
        // Create the library in the desktop vault first so folder scans have a real library.
        try {
          const created = await invokeDesktopOrThrow<LibraryRecord>('create_library', {
            title,
            description: desc || `Imports PDFs from the shared folder ${syncPath}`,
          });
          targetId = created.id;
        } catch (err) {
          setToast(`Could not create library "${title}": ${String(err)}`);
          return;
        }
      }
      if (!existingLibId) {
        state.libraries.push({
          id: targetId,
          title,
          description: desc || `Imports PDFs from the shared folder ${syncPath}`,
          watch_folders: syncPath ? [{ path: syncPath, auto_tags: ['intranet-sync'], recursive: true }] : [],
          created_at_ms: Date.now(),
        });
        state.activeLibraryId = targetId;
      } else {
        const lib = state.libraries.find((l) => l.id === existingLibId);
        if (lib) {
          lib.title = title;
          lib.description = desc || `Intranet Sync-Point: ${syncPath}`;
          if (syncPath && !lib.watch_folders.some((wf) => wf.path === syncPath)) {
            lib.watch_folders.push({ path: syncPath, auto_tags: ['intranet-sync'], recursive: true });
          }
        }
      }
      const prev = cfgs[targetId];
      cfgs[targetId] = {
        libraryId: targetId,
        libraryType: 'intranet',
        syncPointPath: syncPath,
        lastSyncedAt: prev?.lastSyncedAt ?? '',
      };
      saveIntranetConfigs(cfgs);
      renderApp();
      if (!syncPath) {
        setToast(`Saved library "${title}". Add a sync-point folder to sync it.`);
        return;
      }
      if (!isTauriRuntime()) {
        setToast(`Saved library "${title}". Not synced: folder sync runs in the desktop app only.`);
        return;
      }
      {
        try {
          await invokeDesktopOrThrow('add_watch_folder', { libraryId: targetId, path: syncPath, autoTags: ['intranet-sync'], recursive: true });
          const added = await invokeDesktopOrThrow<number>('scan_all_watch_folders', { libraryId: targetId });
          if (added > 0) await hydrateFromNativeDesktop(true);
          const after = loadIntranetConfigs();
          if (after[targetId]) after[targetId].lastSyncedAt = new Date().toLocaleString();
          saveIntranetConfigs(after);
          setToast(`Scanned ${syncPath} for "${title}": ${added} new document(s)`);
        } catch (err) {
          setToast(`Sync with ${syncPath} failed: ${String(err)}`);
        }
        renderApp();
      }
    })(),
    exportBundleLibraryNow,
    async (file) => {
      try {
        const txt = await file.text();
        const parsed = JSON.parse(txt) as {
          library?: { title?: string };
          docs?: DocRecord[];
          docExtras?: Record<string, DocExtraUserMeta>;
        };
        const newLibId = `bundle-${Date.now()}`;
        const bTitle = `[Bundle] ${parsed.library?.title || file.name.replace(/\.[^.]+$/, '')}`;
        state.libraries.push({
          id: newLibId,
          title: bTitle,
          description: 'Mounted Read-Only Qiqqa Bundle Archive',
          watch_folders: [],
          created_at_ms: Date.now(),
        });
        if (Array.isArray(parsed.docs)) {
          for (const d of parsed.docs) {
            if (!state.docs.some((x) => x.id === d.id)) state.docs.push(d);
          }
        }
        if (parsed.docExtras) {
          Object.assign(state.docExtras, parsed.docExtras);
          saveDocExtrasToStorage();
        }
        setToast(`Mounted Bundle Library "${bTitle}" (${parsed.docs?.length ?? 0} references)`);
        renderApp();
      } catch {
        setToast('Could not parse .qiqqa-bundle archive');
      }
    }
  );
}

/** Re-mounts library references carried by a restored unified backup (see studio_vault.ts). */
function mountPendingUnifiedBackupLibrary() {
  const payload = consumePendingLibraryMount() as
    | { library?: { title?: string }; docs?: DocRecord[]; docExtras?: Record<string, DocExtraUserMeta> }
    | undefined;
  if (!payload || !Array.isArray(payload.docs)) return;
  let added = 0;
  for (const d of payload.docs) {
    if (!state.docs.some((x) => x.id === d.id)) {
      state.docs.push(d);
      added++;
    }
  }
  if (payload.docExtras) {
    for (const [k, v] of Object.entries(payload.docExtras)) {
      if (!state.docExtras[k]) state.docExtras[k] = v;
    }
    saveDocExtrasToStorage();
  }
  setToast(`Restored unified backup · re-mounted ${added} library reference(s)`);
}

function saveDocExtrasToStorage() {
  try {
    localStorage.setItem('folio_qiqqa_doc_extra_v5', JSON.stringify(state.docExtras));
  } catch {
    // ignore storage quota
  }
  observeResearchGraph();
}

async function persistDocMutation(doc: DocRecord, addTags: string[] = []) {
  saveDocExtrasToStorage();
  if (!isTauriRuntime() || !state.usingNativeVaultDocs) return;
  const metaSaved = await desktopStep('update_document_meta', {
    docId: doc.id,
    readingStage: doc.reading_stage,
    rating: doc.rating,
    isFavourite: doc.is_favourite,
    addTags,
  }, 'save the change to the library database', setToast);
  if (!metaSaved.ok) return;
  await desktopStep('update_document_bibliographic_fields', {
    docId: doc.id,
    title: doc.title,
    authorsDisplay: doc.authors_display,
    year: doc.year,
    venue: doc.venue,
    doi: doc.doi,
    citekey: doc.citekey,
    abstractText: doc.abstract_text,
    bibtexRaw: getDocExtra(doc).rawBibtexOverride ?? null,
  }, 'save the reference details to the library database', setToast);
}

function openToolMdiTab(
  kind: Exclude<DockTabKind, 'reader'>,
  customTitle?: string,
  customIcon?: IconName,
  targetLocation?: DockLocation
) {
  stopTimers();
  const dest = targetLocation ?? state.dockLayout.focusedGroup ?? 'top-left';
  if (kind === 'start') {
    const startTab = state.dockLayout.tabs.find((t) => t.id === 'start')!;
    state.dockLayout.activeTabByGroup[startTab.location] = 'start';
    state.dockLayout.focusedGroup = startTab.location;
    state.tab = 'start';
    renderApp();
    return;
  }
  if (kind === 'library') {
    let libTab = state.dockLayout.tabs.find((t) => t.kind === 'library');
    const activeLib = state.libraries.find((l) => l.id === state.activeLibraryId);
    if (!libTab) {
      libTab = {
        id: 'library',
        kind: 'library',
        title: activeLib?.title ?? 'Research Library',
        iconName: 'library',
        canClose: true,
        location: dest,
        libraryId: state.activeLibraryId,
      };
      state.dockLayout.tabs.push(libTab);
    } else if (targetLocation) {
      libTab.location = targetLocation;
    }
    state.dockLayout.activeTabByGroup[libTab.location] = libTab.id;
    state.dockLayout.focusedGroup = libTab.location;
    state.tab = 'library';
    renderApp();
    return;
  }

  const id = `tool:${kind}`;
  let existing = state.dockLayout.tabs.find((t) => t.id === id);
  const meta = DOCK_TAB_DEFAULTS[kind];
  if (!existing) {
    existing = {
      id,
      kind,
      title: customTitle ?? meta.title,
      iconName: customIcon ?? meta.iconName,
      canClose: true,
      location: dest,
    };
    state.dockLayout.tabs.push(existing);
  } else {
    if (customTitle) existing.title = customTitle;
    if (customIcon) existing.iconName = customIcon;
    if (targetLocation) existing.location = targetLocation;
  }
  state.dockLayout.activeTabByGroup[existing.location] = existing.id;
  state.dockLayout.focusedGroup = existing.location;
  state.tab = kind;
  renderApp();

  if (kind === 'review') void refreshReviewTabFromRust();
  if (kind === 'srs') void refreshSrsIntervalPreview();
  if (kind === 'publish' || kind === 'incite') void refreshRustCslBibliography();
  if (kind === 'notes') void refreshNoteBacklinks();
  if (kind === 'settings' && isTauriRuntime()) {
    void fetchModelPackDiagnostics().then((p) => {
      state.modelPacks = p;
    });
  }
}

function closeDockTab(tabId: string) {
  const idx = state.dockLayout.tabs.findIndex((t) => t.id === tabId);
  if (idx < 0) return;
  const tab = state.dockLayout.tabs[idx];
  if (!tab.canClose) return;
  state.dockLayout.tabs.splice(idx, 1);
  delete state.readerStateByTab[tabId];
  if (tab.docId) {
    state.openTabDocIds = state.openTabDocIds.filter((id) => id !== tab.docId);
  }
  renderApp();
}

function openDocInReader(docId: string, page?: number, targetLocation?: DockLocation) {
  stopTimers();
  state.selectedDocId = docId;
  if (!state.openTabDocIds.includes(docId)) {
    state.openTabDocIds.push(docId);
  }
  const doc = state.docs.find((d) => d.id === docId);
  if (doc) {
    getDocExtra(doc).dateLastRead = localYmd();
    saveDocExtrasToStorage();
  }
  if (page && page >= 1) {
    state.pdfPageByDoc[docId] = page;
  }
  const tabId = `doc:${docId}`;
  let existing = state.dockLayout.tabs.find((t) => t.id === tabId);
  const dest = targetLocation ?? state.dockLayout.focusedGroup ?? 'top-left';
  if (!existing) {
    const ic: IconName = doc?.doc_kind.startsWith('epub')
      ? 'epub'
      : doc?.doc_kind === 'vanilla'
        ? 'vanilla'
        : 'pdf';
    existing = {
      id: tabId,
      kind: 'reader',
      title: doc ? doc.title.slice(0, 34) : 'Document',
      iconName: ic,
      canClose: true,
      location: dest,
      docId,
      tintColor: doc ? getDocExtra(doc).colour || undefined : undefined,
    };
    state.dockLayout.tabs.push(existing);
  } else if (targetLocation) {
    existing.location = targetLocation;
  }
  if (page && state.readerStateByTab[existing.id]) {
    state.readerStateByTab[existing.id].page = page;
  }
  state.dockLayout.activeTabByGroup[existing.location] = existing.id;
  state.dockLayout.focusedGroup = existing.location;
  state.tab = 'reader';
  renderApp();
  if (isTauriRuntime()) {
    void loadNativeDocumentDetail(docId);
  }
}

function cloneDocTab(docId: string, targetLocation: DockLocation, initialPage?: number) {
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return;
  const cloneId = `doc:${docId}:clone:${Date.now().toString(36)}`;
  const ic: IconName = doc.doc_kind.startsWith('epub')
    ? 'epub'
    : doc.doc_kind === 'vanilla'
      ? 'vanilla'
      : 'pdf';
  const page = initialPage ?? (state.pdfPageByDoc[docId] || 1);
  const rs = createDefaultPdfReaderTabState(state.qConfig.isNovice);
  rs.page = page;
  rs.leftCollapsed = true;
  rs.rightCollapsed = true;
  state.readerStateByTab[cloneId] = rs;
  state.dockLayout.tabs.push({
    id: cloneId,
    kind: 'reader',
    title: `${doc.title.slice(0, 24)} (p.${page})`,
    iconName: ic,
    canClose: true,
    location: targetLocation,
    docId,
  });
  state.dockLayout.activeTabByGroup[targetLocation] = cloneId;
  state.dockLayout.focusedGroup = targetLocation;
  renderApp();
}

/**
 * Adds a reference to the library. Missing fields stay missing: no placeholder DOI, year or venue
 * is ever invented. Returns true only when the reference was really saved.
 */
async function importCrossrefJournalWork(
  work: JournalWorkItemDto,
  opts: { quiet?: boolean } = {}
): Promise<boolean> {
  const doi = (work.doi || '').trim() || null;
  const titleKey = work.title.trim().toLowerCase();
  const existing = state.docs.find((d) =>
    doi
      ? (d.doi ?? '').toLowerCase() === doi.toLowerCase()
      : d.title.trim().toLowerCase() === titleKey
  );
  if (existing) {
    if (!opts.quiet) openDocInReader(existing.id);
    return true;
  }
  const fromDate = Number((work.published_date || '').slice(0, 4));
  const yearNum: number | null = work.year ?? (Number.isFinite(fromDate) && fromDate > 0 ? fromDate : null);
  const venue = (work.venue || '').trim();
  if (isTauriRuntime()) {
    try {
      const nativeDoc = await invokeDesktopOrThrow<NativeDocumentDto>('create_vanilla_reference', {
        libraryId: state.activeLibraryId,
        title: work.title,
        authors: work.authors_display,
        year: yearNum,
        venue,
        doi,
        bibtexRaw: work.bibtex,
        abstractText: work.abstract_text || null,
      });
      await hydrateFromNativeDesktop(true);
      state.selectedDocId = nativeDoc.id;
    } catch (err) {
      setToast(`Could not add "${work.title.slice(0, 42)}": ${String(err)}`);
      renderApp();
      return false;
    }
  } else {
    const id = `doc-jwatch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    state.docs.unshift({
      id,
      doc_kind: 'vanilla',
      title: work.title,
      authors_display: work.authors_display,
      year: yearNum,
      venue,
      reading_stage: 'Top Priority',
      rating: 0,
      is_favourite: false,
      page_or_spine_cnt: 1,
      citekey: work.citekey,
      doi,
      tags: [
        'journal-watch',
        ...(venue ? [venue.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)] : []),
      ],
      auto_tags: [],
      abstract_text: work.abstract_text || '',
      excerpt_html: `<p>${escapeHtml(work.abstract_text || work.title)}</p>`,
      portals: [],
    });
    state.selectedDocId = id;
  }
  if (!opts.quiet) {
    const missing = [!doi ? 'DOI' : '', yearNum == null ? 'year' : '', !venue ? 'venue' : '']
      .filter(Boolean)
      .join(', ');
    setToast(
      `Added "${work.title.slice(0, 42)}" (@${work.citekey}) to the library` +
        (missing ? `. Missing: ${missing}; add them in the reference details.` : '.')
    );
    renderApp();
  }
  return true;
}

function unsplitAllPanesNow(silentToast = false) {
  const keepActiveId =
    state.dockLayout.activeTabByGroup[state.dockLayout.focusedGroup] ||
    state.dockLayout.activeTabByGroup['top-left'] ||
    'start';
  for (const t of state.dockLayout.tabs) {
    t.location = 'top-left';
  }
  state.dockLayout.activeTabByGroup = {
    'top-left': keepActiveId,
    'top-right': '',
    'bottom-left': '',
    'bottom-right': '',
  };
  state.dockLayout.focusedGroup = 'top-left';
  for (const rs of Object.values(state.readerStateByTab)) {
    rs.leftCollapsed = state.qConfig.isNovice;
    rs.rightCollapsed = false;
  }
  if (!silentToast) {
    setToast('Merged all split panes back into a single full-width workspace');
  }
  renderApp();
}

function applyWorkspacePresetNow(preset: WorkspacePresetId) {
  state.appearance = loadAppearanceSettings();
  state.appearance.activePreset = preset;
  const layouts = getSidebarLayouts();

  if (preset === 'balanced') {
    state.appearance.readingRulerEnabled = false;
    layouts.library_left.collapsed = false;
    layouts.library_right.collapsed = false;
    layouts.reader_left.collapsed = false;
    layouts.reader_right.collapsed = false;
    saveSidebarLayouts();
    saveAppearanceSettings(state.appearance);
    unsplitAllPanesNow(true);
    setToast('Applied Workspace Preset 1: Single Full-Width Classic Qiqqa 3-Column Layout');
  } else if (preset === 'zen_reading') {
    state.appearance.readingRulerEnabled = true;
    layouts.reader_left.collapsed = true;
    layouts.reader_right.collapsed = true;
    saveSidebarLayouts();
    saveAppearanceSettings(state.appearance);
    unsplitAllPanesNow(true);
    openDocInReader(state.selectedDocId || state.docs[0]?.id || '', undefined, 'top-left');
    setToast('Applied Workspace Preset 2: Deep Reading Zen (Full Width + Focus Ruler)');
  } else if (preset === 'synthesis_matrix') {
    saveAppearanceSettings(state.appearance);
    openToolMdiTab('library', undefined, undefined, 'top-left');
    openToolMdiTab('matrix', 'Synthesis Matrix', 'matrix', 'top-right');
    setToast('Applied Workspace Preset 3: Synthesis Studio (Library + Literature Matrix Split)');
  } else if (preset === 'drafting_split') {
    saveAppearanceSettings(state.appearance);
    if (state.docs[0]) {
      openDocInReader(state.selectedDocId || state.docs[0].id, undefined, 'top-left');
    }
    openToolMdiTab('word', 'Word (.docx)', 'word', 'top-right');
    setToast('Applied Workspace Preset 4: Manuscript Split (PDF Reader + Word .docx)');
  }
}

function openBibtexLinterNow() {
  openBibtexLinterModal({
    docs: state.docs,
    getExtra: getDocExtra,
    onMutateAll: () => {
      saveDocExtrasToStorage();
      for (const d of state.docs) {
        void persistDocMutation(d);
      }
      renderWorkspace();
    },
    onOpenSniffer: (doc) => openSnifferForDoc(doc),
    onToast: setToast,
  });
}

function openQuickAppearanceDrawerNow() {
  state.appearance = loadAppearanceSettings();
  openQuickAppearanceDrawer({
    appearance: state.appearance,
    isNovice: state.qConfig.isNovice,
    touchMode: state.touchMode,
    onApplyAppearance: (next) => {
      state.appearance = next;
      const pal = resolveActivePalette(next);
      state.qConfig.darkMode = pal.scheme === 'dark';
      state.theme = pal.scheme === 'dark' ? 'dark' : 'qiqqa';
      renderApp();
    },
    onApplyPreset: (preset) => applyWorkspacePresetNow(preset),
    onToggleNovice: () => {
      state.qConfig.isNovice = !state.qConfig.isNovice;
      renderApp();
    },
    onToggleTouch: () => {
      state.touchMode = !state.touchMode;
      state.inkPenOnly = state.touchMode;
      renderApp();
    },
    onOpenFullConfig: () => openToolMdiTab('settings', 'Configuration (Shift-F1)', 'settings'),
    onRerender: () => renderApp(),
  });
}

function openUniversalCommandPaletteNow(initialQuery?: string) {
  const actions = buildPaletteActions();
  openUniversalCommandPaletteWithActions(actions, initialQuery);
}

/** Every Ctrl+K action; also feeds the pinned toolbar, hidden-suite filter and keymap customizer. */
function buildPaletteActions(): PaletteActionItem[] {
  const actions: PaletteActionItem[] = [
    {
      id: 'nav:home',
      category: 'Quick Navigation',
      title: 'Go to Home (quotes, to-dos and journal watch)',
      subtitle: 'Dashboard, Focus Sprint Timer, Smart Reading Queue & Top Journals',
      shortcut: 'F1',
      iconName: 'home',
      onExecute: () => openToolMdiTab('start'),
    },
    {
      id: 'nav:library',
      category: 'Quick Navigation',
      title: 'Open Active Research Library Catalog & Facet Explorer',
      subtitle: `${state.docs.length} papers · Tags, Reading Stages, Authors, AutoTags`,
      iconName: 'library',
      onExecute: () => openToolMdiTab('library'),
    },
    {
      id: 'power:feature-atlas',
      category: 'Research Suites',
      title: 'Feature list: find a tool by name',
      subtitle: 'Search and launch every capability (all themes together count as one feature)',
      keywords: 'atlas features catalog 300 347 guide help tour',
      iconName: 'sparkles',
      onExecute: () => openFeatureAtlasNow(),
    },
    {
      id: 'power:quick-capture',
      category: 'Research Suites',
      title: 'Quick-Capture Global Research Scratchpad',
      subtitle: 'Jot fleeting notes with @citekey autocomplete -> Obsidian Vault or Home To-Dos',
      shortcut: 'Alt+N',
      keywords: 'quick capture scratchpad fleeting note inbox alt+n',
      iconName: 'plus',
      onExecute: () => openQuickCaptureNow(),
    },
    {
      id: 'suite:shelf3d',
      category: 'Research Suites',
      title: '3D Paper Shelf, Cover-Flow & Tabletop Stacks',
      subtitle: '3D shelf with cover flow, card flip and piles',
      keywords: '3d shelf cover flow coverflow stacks tabletop books',
      iconName: 'library',
      onExecute: ({ shiftKey }) =>
        openShelf3dSuiteNow('shelf3d', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:citation-galaxy',
      category: 'Research Suites',
      title: 'Citation Galaxy, Litmaps Timeline & VOSviewer Network',
      subtitle: 'PageRank, Brandes betweenness bridges, snowballing, Topic Islands & GEXF/SVG export',
      keywords: 'citation mapping litmaps researchrabbit vosviewer pagerank betweenness snowballing',
      iconName: 'citations',
      onExecute: ({ shiftKey }) =>
        openShelf3dSuiteNow('citation_galaxy', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:cpu-ai',
      category: 'Research Suites',
      title: 'Local CPU Semantic Search & Copilot',
      subtitle: 'On-device semantic search, answers grounded in your PDFs, a heuristic claim checker, and an optional local Ollama/llama.cpp bridge',
      keywords: 'embeddinggemma matryoshka semantic search llm ollama llamacpp copilot reviewer2',
      iconName: 'sparkles',
      onExecute: ({ shiftKey }) => openCpuAiLabNow(shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:obsidian',
      category: 'Research Suites',
      title: 'Obsidian Vault, Live Dataview Query Engine & JSONCanvas',
      subtitle: 'Zettelkasten folders, Daily Lab Log, [[WikiLinks]], ![[Transclusion]] & Force Graph',
      keywords: 'obsidian zettelkasten dataview jsoncanvas wikilinks transclusion backlinks',
      iconName: 'notes',
      onExecute: ({ shiftKey }) =>
        openKnowledgeSuiteNow('obsidian', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:notion',
      category: 'Research Suites',
      title: 'Notion Relational Research Databases (Kanban, Gantt, Calendar)',
      subtitle: '5 pre-built R&R / Experiments / Grants DBs + custom schemas, formulas & @Paper relations',
      keywords: 'notion affine database kanban gantt calendar gallery roadmap tracker',
      iconName: 'matrix',
      onExecute: ({ shiftKey }) =>
        openKnowledgeSuiteNow('notion', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:anki',
      category: 'Research Suites',
      title: 'Anki & FSRS-6 Mastery Studio (Cloze & Image Occlusion)',
      subtitle: 'Parent::Child decks, auto-cards from PDF highlights, leech radar, .apkg & AnkiConnect',
      keywords: 'anki fsrs flashcards cloze image occlusion spaced repetition ankiconnect',
      iconName: 'cards',
      onExecute: ({ shiftKey }) =>
        openKnowledgeSuiteNow('anki', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:writer-pro',
      category: 'Research Suites',
      title: 'Academic Writer Pro & R&R Letter Studio (LibreOffice-Class)',
      subtitle: '7 journal templates (AMJ, AER, MISQ, Nature), Track Changes, Phrasebank & .fodt/.tex/.typ',
      keywords: 'libreoffice writer word track changes phrasebank reviewer response fodt latex typst',
      iconName: 'word',
      onExecute: ({ shiftKey }) =>
        openOfficeStatsLabNow('writer', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:calc-stats',
      category: 'Research Suites',
      title: 'Calc Statistical Sheet & OLS Regression Chart Studio',
      subtitle: 'Welch =T.TEST, =CORREL, =SLOPE, Viridis heatmaps, pivot tables & 95% CI SVG charts',
      keywords: 'calc excel spreadsheet regression ols ttest viridis chart fods',
      iconName: 'sheet',
      onExecute: ({ shiftKey }) =>
        openOfficeStatsLabNow('calc', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:slides-poster',
      category: 'Research Suites',
      title: 'Impress Academic Slide Deck & 3-Column Research Poster Studio',
      subtitle: 'Conference/JMP/Defense generators, KaTeX slides, rehearsal timer & HTML5/Poster export',
      keywords: 'slides presentation impress poster conference jmp defense timer',
      iconName: 'report',
      onExecute: ({ shiftKey }) =>
        openOfficeStatsLabNow('slides', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'suite:prisma-stats',
      category: 'Research Suites',
      title: 'PRISMA 2020, Meta-Analysis Forest/Funnel & StatCheck Lab',
      subtitle: 'DerSimonian–Laird random-effects, Egger test, Cochrane RoB 2, GRIM & exact StatCheck p-auditor',
      keywords: 'prisma meta-analysis forest plot funnel egger grim statcheck kappa power',
      iconName: 'chart',
      onExecute: ({ shiftKey }) =>
        openOfficeStatsLabNow('prisma_stats', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'power:journals',
      category: 'Research Power Tools',
      title: 'ABDC (A* & A) + Nature & Science Downloaded Article Pool',
      subtitle: 'Offline filtering of saved articles from ABDC A*/A, Nature and Science journals (sync to download)',
      keywords: 'abdc a* nature science crossref journals local pool issn management finance economics',
      iconName: 'journal',
      onExecute: () => openToolMdiTab('journals', 'ABDC & Nature/Science Pool', 'journal'),
    },
    {
      id: 'power:matrix',
      category: 'Research Power Tools',
      title: 'Build Literature Synthesis & Comparison Matrix',
      subtitle: 'Auto-extract Methods, Datasets & Findings · Export Excel, Word, LaTeX, Typst, Markdown',
      keywords: 'table comparison systematic review synthesis matrix excel word latex typst',
      iconName: 'matrix',
      onExecute: () => openToolMdiTab('matrix', 'Synthesis Matrix', 'matrix'),
    },
    {
      id: 'power:discourse',
      category: 'Research Power Tools',
      title: 'Open Questions–Claims–Evidence (QCE) & CiTO Citation-Intent Ledger',
      subtitle: 'Map Supporting vs Contrasting evidence & send structured outline to Word (.docx)',
      keywords: 'discourse graph claims evidence cito supports contrasts critiques argument',
      iconName: 'discourse',
      onExecute: () => openToolMdiTab('discourse', 'Discourse QCE Ledger', 'discourse'),
    },
    {
      id: 'power:linter',
      category: 'Research Power Tools',
      title: 'Audit & Auto-Fix Library in JabRef-Style BibTeX Integrity Linter',
      subtitle: 'Normalize DOI prefixes, page ranges (--), {Acronym} braces & duplicate keys',
      keywords: 'bibtex lint fix doi acronyms pages jabref quality',
      iconName: 'lint',
      onExecute: () => openBibtexLinterNow(),
    },
    {
      id: 'nav:incite',
      category: 'Quick Navigation',
      title: 'Open Qiqqa InCite Citation Manager & CSL Editor',
      subtitle: 'APA, IEEE, Chicago, Nature citations for Word (.docx) & Typst',
      shortcut: 'Ctrl+Shift+Z',
      iconName: 'quote',
      onExecute: () => openToolMdiTab('incite'),
    },
    {
      id: 'nav:sniffer',
      category: 'Quick Navigation',
      title: 'Open Qiqqa BibTeX Sniffer Wizard',
      subtitle: 'Live Crossref & DOI metadata verification with Goodness-of-Fit highlights',
      shortcut: 'Ctrl+B',
      iconName: 'sniffer',
      onExecute: () => openSnifferForDoc(getSelectedDoc()),
    },
    {
      id: 'nav:expedition',
      category: 'Quick Navigation',
      title: 'Open Qiqqa Expedition Topic Map & AutoTags',
      subtitle: 'CPU-local thematic clustering across your library',
      iconName: 'expedition',
      onExecute: () => openToolMdiTab('expedition'),
    },
    {
      id: 'nav:brainstorm',
      category: 'Quick Navigation',
      title: 'Open Infinite Brainstorm Canvas',
      subtitle: 'Visual concept mapping with live PDF & citation nodes',
      iconName: 'brainstorm',
      onExecute: () => openToolMdiTab('canvas'),
    },
    {
      id: 'nav:word',
      category: 'Quick Navigation',
      title: 'Open Built-In Word (.docx) Manuscript Editor',
      subtitle: 'Rich academic drafting with InCite citations & tables',
      iconName: 'word',
      onExecute: ({ shiftKey }) =>
        openToolMdiTab('word', undefined, 'word', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'nav:sheet',
      category: 'Quick Navigation',
      title: 'Open the spreadsheet (.xlsx)',
      subtitle: 'Formula engine & evidence matrices',
      iconName: 'sheet',
      onExecute: ({ shiftKey }) =>
        openToolMdiTab('sheet', undefined, 'sheet', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'nav:ink',
      category: 'Quick Navigation',
      title: 'Open Stylus Vector Ink & Digital Paper Notebook',
      subtitle: 'Pressure-sensitive pen, Cornell/Dot-Grid paper & SVG export',
      iconName: 'ink',
      onExecute: () => openToolMdiTab('ink'),
    },
    {
      id: 'nav:notes',
      category: 'Quick Navigation',
      title: 'Open Markdown Research Notes & [[Wikilinks]]',
      subtitle: 'KaTeX equations + bidirectional backlinks',
      iconName: 'notes',
      onExecute: ({ shiftKey }) =>
        openToolMdiTab('notes', undefined, 'notes', shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'nav:srs',
      category: 'Quick Navigation',
      title: 'Open FSRS-6 flashcards',
      subtitle: `${state.srsCards.length} cards in deck · AnkiConnect compatible`,
      iconName: 'cards',
      onExecute: () => openToolMdiTab('srs'),
    },
    {
      id: 'nav:review',
      category: 'Quick Navigation',
      title: 'Open Systematic Review (ELAS) & Citation Network Graph',
      subtitle: 'Active-learning abstract screening + interactive citation map',
      iconName: 'citations',
      onExecute: () => openToolMdiTab('review'),
    },
    {
      id: 'nav:manual',
      category: 'Quick Navigation',
      title: 'Read Built-In Qiqqa Manual & Shortcut Guide',
      subtitle: 'Complete offline guide to every feature',
      iconName: 'book',
      onExecute: () => openToolMdiTab('manual'),
    },
    {
      id: 'nav:settings',
      category: 'Quick Navigation',
      title: 'Open Full Qiqqa Configuration & CPU Model Packs',
      subtitle: 'All 10 system preference sections',
      shortcut: 'Shift+F1',
      iconName: 'settings',
      onExecute: () => openToolMdiTab('settings'),
    },
    // Reader, Zoom, OCR & Split View Commands
    {
      id: 'reader:fit-width',
      category: 'Reader & Split Views',
      title: 'Fit PDF to Full Stage Width (Dynamic Reflow)',
      subtitle: 'Expands PDF dynamically to fill full available stage width across any monitor',
      keywords: 'fit full width zoom expand page w',
      shortcut: 'W',
      iconName: 'zoom_in',
      onExecute: () => {
        const btn = document.getElementById('pr-btn-fit-width') as HTMLButtonElement | null;
        if (btn) btn.click();
        else {
          for (const rs of Object.values(state.readerStateByTab)) rs.fitMode = 'width';
          openDocInReader(state.selectedDocId || state.docs[0]?.id || '');
        }
      },
    },
    {
      id: 'reader:fit-page',
      category: 'Reader & Split Views',
      title: 'Fit Entire PDF Page Inside Viewport',
      subtitle: 'Scales full page height & width cleanly inside the stage',
      keywords: 'fit whole page height zoom f',
      shortcut: 'F',
      iconName: 'zoom_out',
      onExecute: () => {
        const btn = document.getElementById('pr-btn-fit-page') as HTMLButtonElement | null;
        if (btn) btn.click();
        else {
          for (const rs of Object.values(state.readerStateByTab)) rs.fitMode = 'page';
          openDocInReader(state.selectedDocId || state.docs[0]?.id || '');
        }
      },
    },
    {
      id: 'reader:run-ocr',
      category: 'Reader & Split Views',
      title: 'Run Local CPU OCR on Active PDF (Scanned / Image Pages)',
      subtitle: 'Extracts word bounding boxes locally via Windows Native OCR or WASM Tesseract',
      keywords: 'ocr scanned pdf recognize text highlightable',
      iconName: 'search',
      onExecute: () => {
        const bannerBtn = document.getElementById('pr-banner-ocr-page') as HTMLButtonElement | null;
        const tbBtn = document.getElementById('pr-btn-ocr') as HTMLButtonElement | null;
        if (bannerBtn) bannerBtn.click();
        else if (tbBtn) tbBtn.click();
        else {
          openDocInReader(state.selectedDocId || state.docs[0]?.id || '');
          setTimeout(() => {
            const b =
              (document.getElementById('pr-banner-ocr-page') as HTMLButtonElement | null) ||
              (document.getElementById('pr-btn-ocr') as HTMLButtonElement | null);
            b?.click();
          }, 400);
        }
      },
    },
    {
      id: 'split:unsplit',
      category: 'Reader & Split Views',
      title: 'Unsplit Workspace (Merge All Panes to Single Full-Width View)',
      subtitle: 'Returns all split panes back into one clean primary tab group',
      keywords: 'unsplit single pane merge close split',
      shortcut: 'Alt+1',
      iconName: 'dock_left',
      onExecute: () => unsplitAllPanesNow(),
    },
    {
      id: 'split:same-refs',
      category: 'Reader & Split Views',
      title: 'Split Paper + References Section Side-by-Side',
      subtitle: 'Read body on left while scrolling References independently on right',
      keywords: 'split references dual view side by side',
      iconName: 'split',
      onExecute: () => {
        const doc = getSelectedDoc() ?? state.docs[0];
        if (doc) void handleOpenDocRefsSplit(doc.id);
      },
    },
    {
      id: 'split:pdf-word',
      category: 'Reader & Split Views',
      title: 'Split PDF Reader + Word (.docx) Side-by-Side',
      subtitle: 'Read paper on left and write manuscript on right',
      shortcut: 'Alt+4',
      iconName: 'split',
      onExecute: () => applyWorkspacePresetNow('drafting_split'),
    },
    {
      id: 'split:lib-matrix',
      category: 'Reader & Split Views',
      title: 'Split Library + Literature Synthesis Matrix Side-by-Side',
      subtitle: 'Compare papers and verify matrix slots side-by-side',
      shortcut: 'Alt+3',
      iconName: 'matrix',
      onExecute: () => applyWorkspacePresetNow('synthesis_matrix'),
    },
    {
      id: 'split:zen',
      category: 'Reader & Split Views',
      title: 'Enter Deep Reading Zen Preset (Collapse Sidebars + Focus Ruler)',
      subtitle: 'Distraction-free full-bleed PDF reading with Sioyek line ruler',
      shortcut: 'Alt+2',
      iconName: 'ruler',
      onExecute: () => applyWorkspacePresetNow('zen_reading'),
    },
    {
      id: 'reader:toggle-ruler',
      category: 'Reader & Split Views',
      title: 'Toggle Sioyek Visual Focus Reading Ruler',
      subtitle: 'Highlights active horizontal reading band across dense columns',
      keywords: 'ruler focus line sioyek',
      iconName: 'ruler',
      onExecute: () => {
        const cur = loadAppearanceSettings();
        cur.readingRulerEnabled = !cur.readingRulerEnabled;
        saveAppearanceSettings(cur);
        state.appearance = cur;
        setToast(`Sioyek Focus Reading Ruler: ${cur.readingRulerEnabled ? 'ON' : 'OFF'}`);
        renderApp();
      },
    },
    // Sidebars & Layout Customization
    {
      id: 'sb:drawer',
      category: 'Themes & Appearance',
      title: 'Open Themes, Custom Palette & Sidebar Studio Drawer',
      subtitle: '16 themes, custom colors, fonts, UI scale, paper tints & sidebar controls',
      iconName: 'palette',
      onExecute: () => openQuickAppearanceDrawerNow(),
    },
    {
      id: 'sb:swap-lib',
      category: 'Sidebars & Layout',
      title: 'Swap Library Left ↔ Right Sidebars',
      subtitle: 'Move Filter Explorer to right and Document Metadata to left (or back)',
      keywords: 'sidebar move swap reshape library left right',
      iconName: 'swap_h',
      onExecute: () => {
        swapViewSidebars('library');
        openToolMdiTab('library');
        setToast('Swapped Library Left ↔ Right sidebars');
      },
    },
    {
      id: 'sb:swap-reader',
      category: 'Sidebars & Layout',
      title: 'Swap PDF Reader Left ↔ Right Sidebars',
      subtitle: 'Swap Discovery InfoBar and Document Metadata / Annotations panel',
      keywords: 'sidebar move swap reshape reader left right',
      iconName: 'swap_h',
      onExecute: () => {
        swapViewSidebars('reader');
        renderApp();
        setToast('Swapped PDF Reader Left ↔ Right sidebars');
      },
    },
    {
      id: 'sb:reset-all',
      category: 'Sidebars & Layout',
      title: 'Reset All Sidebar Widths, Section Orders & Dock Positions',
      subtitle: 'Restore default Classic Qiqqa sidebar proportions across Home, Library & Reader',
      keywords: 'sidebar reset default width dock',
      iconName: 'sync',
      onExecute: () => {
        resetAllSidebarLayouts();
        renderApp();
        setToast('Reset all sidebars to default widths and positions');
      },
    },
    // Paper Tints (all 7!)
    ...(
      [
        ['white', 'Crisp White Paper'],
        ['cream', 'Warm Cream Paper Tint'],
        ['sepia', 'Archival Sepia Paper Tint'],
        ['sage', 'Eye-Care Botanical Sage Paper Tint'],
        ['mist', 'Cool Daylight Mist Paper Tint'],
        ['dark_invert', 'Night Inverted PDF Contrast'],
        ['oled_dim', 'OLED Dimmed Low-Glare Paper'],
      ] as const
    ).map(([tintId, label]) => ({
      id: `tint:${tintId}`,
      category: 'Themes & Appearance' as const,
      title: `Set PDF Paper Comfort: ${label}`,
      subtitle: 'Reduces glare on PDF pages while preserving true highlight colors',
      keywords: `paper tint ${tintId} pdf comfort`,
      iconName: 'palette' as const,
      onExecute: () => {
        const cur = loadAppearanceSettings();
        cur.pdfPaperTint = tintId;
        saveAppearanceSettings(cur);
        state.appearance = cur;
        renderApp();
        setToast(`Applied ${label}`);
      },
    })),
    // All 16 Curated Themes!
    ...CURATED_THEMES.map((t) => ({
      id: `theme:${t.id}`,
      category: 'Themes & Appearance' as const,
      title: `Switch Theme: ${t.name}`,
      subtitle: `${t.category} · ${t.scheme === 'dark' ? 'Dark Low-Light' : 'Daylight / Warm'}`,
      keywords: `theme color appearance ${t.name.toLowerCase()} ${t.category.toLowerCase()}`,
      iconName: 'palette' as const,
      onExecute: () => {
        const cur = loadAppearanceSettings();
        cur.themeId = t.id;
        saveAppearanceSettings(cur);
        state.appearance = cur;
        state.qConfig.darkMode = t.scheme === 'dark';
        state.theme = t.scheme === 'dark' ? 'dark' : 'qiqqa';
        renderApp();
        setToast(`Activated Theme: ${t.name}`);
      },
    })),
    ...buildV11PaletteActions(),
  ];
  return filterHiddenSuiteActions(actions);
}

function openUniversalCommandPaletteWithActions(actions: PaletteActionItem[], initialQuery?: string) {
  openUniversalCommandPalette({
    actions,
    docs: state.docs,
    initialQuery,
    onOpenDoc: (docId, splitRight) =>
      openDocInReader(docId, undefined, splitRight ? 'top-right' : undefined),
    onCiteDoc: (doc) => {
      const formatted = `(${doc.authors_display.split(',')[0]}, ${doc.year ?? 'n.d.'})`;
      insertCitationIntoManuscriptAndWord(formatted, [doc.citekey]);
    },
    onFilterTag: (tag) => {
      const isUserTag = state.docs.some((d) => d.tags.includes(tag));
      if (isUserTag) {
        state.libFilters.facets.tags.selected = [tag];
        state.libFilters.activeSideTab = 'tags';
      } else {
        state.libFilters.facets.autotags.selected = [tag];
        state.libFilters.activeSideTab = 'autotags';
      }
      openToolMdiTab('library');
      setToast(`Filtered Library by #${tag}`);
    },
  });
}

function computeOcrStatusSummary(): string {
  if (state.qConfig.ocrPaused) return 'Paused';
  const pendingOcr = state.docs.filter((d) => {
    if (d.doc_kind !== 'pdf') return false;
    const ex = getDocExtra(d);
    const hasLocalOcr = ex.ocrPages && Object.keys(ex.ocrPages).length > 0;
    if (hasLocalOcr) return false;
    return d.ocr_status === 'none' || d.ocr_status === 'failed';
  }).length;
  const searchable = Math.max(0, state.docs.length - pendingOcr);
  return pendingOcr > 0
    ? `${pendingOcr} need OCR · ${searchable} searchable`
    : `0 pending OCR · ${searchable} searchable`;
}

// ============================================================================
// v1.1.0 Studio unification: vault, open discovery, submission desk, workspace customization
// ============================================================================

function openUnifiedVaultNow() {
  openStudioVaultDialog({
    buildLibraryPayload: () => {
      const activeLib = state.libraries.find((l) => l.id === state.activeLibraryId);
      return {
        format: 'qiqqa-bundle-v6',
        exportedAt: new Date().toISOString(),
        library: activeLib ?? { id: state.activeLibraryId, title: 'Bundle Library', description: '' },
        docs: state.docs.map((d) => ({ ...d, localPdfBytes: undefined })),
        docExtras: state.docExtras,
        brainstorm: { nodes: state.canvasNodes, edges: state.canvasEdges },
      };
    },
    librarySummary: () => ({
      papers: state.docs.length,
      annotatedPapers: state.docs.filter((d) => {
        const ex = state.docExtras[d.id] as { highlights?: unknown[]; boxAnnotations?: unknown[]; notes?: string } | undefined;
        return Boolean(ex && ((ex.highlights?.length ?? 0) > 0 || (ex.boxAnnotations?.length ?? 0) > 0 || (ex.notes ?? '').trim()));
      }).length,
    }),
    onToast: setToast,
  });
}

function openOpenDiscoveryNow(targetLocation?: DockLocation) {
  recordResearchActivityPulse(1);
  openToolMdiTab('open_discovery', 'Open Discovery', 'globe', targetLocation);
}

function openSubmissionDeskNow(targetLocation?: DockLocation) {
  recordResearchActivityPulse(1);
  openToolMdiTab('submission_desk', 'Submission Desk', 'lint', targetLocation);
}

function openCustomizeWorkspaceNow(tab: 'toolbar' | 'suites' | 'shortcuts' = 'toolbar') {
  openCustomizeWorkspaceDialog(
    { actions: buildPaletteActions(), onChanged: () => renderApp(), onToast: setToast },
    tab
  );
}

function applyNamedLayoutNow(name: string) {
  const entry = loadNamedLayouts().find((l) => l.name === name);
  if (!entry) return;
  const clean = sanitizeNamedLayout(entry.layout, new Set(state.docs.map((d) => d.id)));
  state.dockLayout = clean as unknown as DockLayoutState;
  for (const t of state.dockLayout.tabs) {
    if (t.docId && !state.openTabDocIds.includes(t.docId)) state.openTabDocIds.push(t.docId);
  }
  const focusedId = state.dockLayout.activeTabByGroup[state.dockLayout.focusedGroup];
  state.tab = state.dockLayout.tabs.find((t) => t.id === focusedId)?.kind ?? 'start';
  renderApp();
  setToast(`Restored layout "${entry.name}"`);
}

function saveCurrentLayoutNow() {
  promptLayoutName((name) => {
    saveNamedLayout(name, state.dockLayout);
    setToast(`Saved layout "${name}" · restore it from Split ▾ or the command palette`);
    renderApp();
  });
}

function buildNamedLayoutMenuEntries(): PopupMenuEntry[] {
  const layouts = loadNamedLayouts();
  const out: PopupMenuEntry[] = [
    { kind: 'separator' },
    { kind: 'header', label: 'Saved layouts' },
    {
      label: 'Save current layout as…',
      iconName: 'bookmark',
      shortcut: chordLabel('saveNamedLayout'),
      onClick: () => saveCurrentLayoutNow(),
    },
  ];
  for (const l of layouts) {
    out.push({ label: `Restore “${l.name}”`, iconName: 'split', onClick: () => applyNamedLayoutNow(l.name) });
  }
  return out;
}

function buildV11PaletteActions(): PaletteActionItem[] {
  const cat = 'v1.1.0 Studio & Submission' as const;
  const actions: PaletteActionItem[] = [
    {
      id: 'v11:submission-desk',
      category: cat,
      title: 'Submission Desk: journal compliance, milestones & writing streaks',
      subtitle: 'Word/abstract limits, anonymization audit, citation cross-check, back-planned deadlines',
      keywords: 'journal compliance amr amj smj nature science anonymize word limit abstract deadline streak velocity review packet',
      shortcut: chordLabel('submissionDesk'),
      iconName: 'lint',
      onExecute: (ev) => openSubmissionDeskNow(ev.shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'v11:unified-vault',
      category: cat,
      title: 'Unified Studio Vault: backup & restore everything',
      subtitle: 'One file with library, annotations and every suite (Obsidian, Notion, Anki, Writer, Galaxy…)',
      keywords: 'backup restore export import vault sqlite persistence bundle',
      shortcut: chordLabel('unifiedVault'),
      iconName: 'lock',
      onExecute: () => openUnifiedVaultNow(),
    },
    {
      id: 'v11:open-discovery',
      category: cat,
      title: 'Open Discovery: OpenAlex, Semantic Scholar, arXiv, PubMed, Unpaywall',
      subtitle: 'Search only on demand; results cached locally and filterable offline',
      keywords: 'openalex semantic scholar arxiv pubmed unpaywall doi enrich discovery open access',
      iconName: 'globe',
      onExecute: (ev) => openOpenDiscoveryNow(ev.shiftKey ? 'top-right' : undefined),
    },
    {
      id: 'v11:research-sync',
      category: cat,
      title: 'Research Sync: how highlights, tags & citekeys propagate',
      subtitle: 'Rules + journal for Obsidian notes, Synthesis Matrix, Anki, Notion and Writer',
      keywords: 'event bus propagate sync provenance highlight citekey rename literature note',
      iconName: 'sync',
      onExecute: () => openResearchSyncPanel(),
    },
    {
      id: 'v11:customize-workspace',
      category: cat,
      title: 'Customize Workspace: toolbar, pinned tools, hidden suites',
      subtitle: 'Streamlined / Standard / Full Expert toolbars and a pinned tools bar',
      keywords: 'customize toolbar pin hide suites density streamlined expert',
      shortcut: chordLabel('customizeWorkspace'),
      iconName: 'settings',
      onExecute: () => openCustomizeWorkspaceNow('toolbar'),
    },
    {
      id: 'v11:keyboard-shortcuts',
      category: cat,
      title: 'Keyboard Shortcuts: presets & conflict check',
      subtitle: 'Classic Qiqqa, Vim/Sioyek, Obsidian/VS Code or Zotero, plus your own chords',
      keywords: 'keyboard shortcuts keymap vim obsidian zotero hotkeys rebind',
      iconName: 'command',
      onExecute: () => openCustomizeWorkspaceNow('shortcuts'),
    },
    {
      id: 'v11:toolbar-mode',
      category: cat,
      title: `Cycle toolbar density (now: ${TOOLBAR_MODES.find((m) => m.id === loadUiCustomization().toolbarMode)?.label ?? 'Standard'})`,
      subtitle: 'Streamlined → Standard → Full Expert',
      keywords: 'toolbar density mode streamlined standard expert compact',
      shortcut: chordLabel('cycleToolbarMode'),
      iconName: 'ruler',
      onExecute: () => cycleToolbarModeNow(),
    },
    {
      id: 'v11:save-layout',
      category: cat,
      title: 'Save current split layout…',
      subtitle: 'Name the tabs and splitter positions to restore later',
      keywords: 'layout save split pane workspace named',
      shortcut: chordLabel('saveNamedLayout'),
      iconName: 'bookmark',
      onExecute: () => saveCurrentLayoutNow(),
    },
  ];
  for (const l of loadNamedLayouts()) {
    actions.push({
      id: `v11:layout:${l.name}`,
      category: cat,
      title: `Restore layout: ${l.name}`,
      subtitle: `${l.layout.tabs.length} tab(s) · saved ${new Date(l.savedAt).toLocaleDateString()}`,
      keywords: `layout restore ${l.name.toLowerCase()}`,
      iconName: 'split',
      onExecute: () => applyNamedLayoutNow(l.name),
    });
  }
  return actions;
}

function cycleToolbarModeNow() {
  const c = loadUiCustomization();
  c.toolbarMode = nextToolbarMode(c.toolbarMode);
  saveUiCustomization(c);
  renderApp();
  setToast(`Toolbar: ${TOOLBAR_MODES.find((m) => m.id === c.toolbarMode)?.label}`);
}

function rewriteCitekeyInMemory(from: string, to: string): number {
  const re = new RegExp(`@${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_:-])`, 'g');
  let count = 0;
  const swap = (t: string) =>
    t.replace(re, () => {
      count += 1;
      return `@${to}`;
    });
  state.manuscriptBody = swap(state.manuscriptBody);
  state.noteMarkdown = swap(state.noteMarkdown);
  const before = count;
  for (const b of state.wordDoc.blocks) {
    if (b.kind === 'table') b.rows = b.rows.map((r) => r.map(swap));
    else b.text = swap(b.text);
  }
  if (count > before) saveWordDocToStorage(state.wordDoc);
  return count;
}

function runShortcutAction(action: ShortcutActionId, isTyping: boolean): boolean {
  switch (action) {
    case 'palette':
      openUniversalCommandPaletteNow();
      return true;
    case 'home':
      openToolMdiTab('start');
      return true;
    case 'config':
      openToolMdiTab('settings', 'Configuration (Shift-F1)', 'settings');
      return true;
    case 'library':
      openToolMdiTab('library');
      return true;
    case 'quickCapture':
      openQuickCaptureNow();
      return true;
    case 'popupInCite':
      openPopupInCiteModal(state.docs, state.cslStyle, (formatted, keys) => {
        insertCitationIntoManuscriptAndWord(formatted, keys);
      });
      return true;
    case 'sniffer':
      if (isTyping) return false;
      openSnifferForDoc(getSelectedDoc());
      return true;
    case 'closeTab': {
      const focusedTabId = state.dockLayout.activeTabByGroup[state.dockLayout.focusedGroup];
      const tabObj = state.dockLayout.tabs.find((t) => t.id === focusedTabId);
      if (tabObj && tabObj.canClose) {
        closeDockTab(tabObj.id);
        return true;
      }
      return false;
    }
    case 'find':
      return focusScopedSearchBox();
    case 'preset1':
    case 'preset2':
    case 'preset3':
    case 'preset4': {
      if (isTyping) return false;
      const map: Record<string, WorkspacePresetId> = {
        preset1: 'balanced',
        preset2: 'zen_reading',
        preset3: 'synthesis_matrix',
        preset4: 'drafting_split',
      };
      applyWorkspacePresetNow(map[action]);
      return true;
    }
    case 'unifiedVault':
      openUnifiedVaultNow();
      return true;
    case 'submissionDesk':
      openSubmissionDeskNow();
      return true;
    case 'cycleToolbarMode':
      cycleToolbarModeNow();
      return true;
    case 'customizeWorkspace':
      openCustomizeWorkspaceNow('toolbar');
      return true;
    case 'saveNamedLayout':
      saveCurrentLayoutNow();
      return true;
  }
  return false;
}

function focusScopedSearchBox(): boolean {
  const focusedHost = document.querySelector(
    `[data-dtl-content="${state.dockLayout.focusedGroup}"]`
  ) as HTMLElement | null;
  const sel = '#pr-pdf-search, #lc-quick-search, #sm-filter, #inc-search-input, #web-q-input, #sp-global-search, #od-filter';
  const searchTarget =
    (focusedHost?.querySelector(sel) as HTMLInputElement | null) ||
    (document.querySelector(sel) as HTMLInputElement | null);
  if (!searchTarget) return false;
  searchTarget.focus();
  searchTarget.select();
  return true;
}

let v11MountToken = 0;
function mountLazyV11Tab(container: HTMLElement, kind: 'open_discovery' | 'submission_desk') {
  const token = ++v11MountToken;
  container.dataset.v11Mount = String(token);
  if (!container.firstChild) {
    container.innerHTML = '<div class="suite-loading" role="status">Loading…</div>';
  }
  const render = async () => {
    if (kind === 'open_discovery') {
      const m = await import('./open_discovery');
      if (container.dataset.v11Mount !== String(token)) return;
      m.renderOpenDiscoveryTab(container, {
        libraryDois: new Set(
          state.docs.map((d) => (d.doi ?? '').toLowerCase().trim()).filter(Boolean)
        ),
        onImport: (w, citekey) => {
          void importCrossrefJournalWork({
            doi: w.doi || '',
            title: w.title,
            authors: w.authors,
            authors_display: w.authors.join(', '),
            venue: w.venue || w.sources.join(', '),
            issns: [],
            published_date: w.year ? String(w.year) : '',
            year: w.year ?? null,
            work_type: 'journal-article',
            cited_by_count: w.citedBy ?? 0,
            abstract_text: w.abstract || '',
            url: w.oaPdfUrl || w.url || (w.doi ? `https://doi.org/${w.doi}` : ''),
            citekey,
            bibtex: '',
          });
        },
        onToast: setToast,
      });
    } else {
      const [m, writerProFallback] = await Promise.all([
        import('./submission_desk'),
        withSuite('office', (o) => o.getWriterProSnapshot(state.docs)).catch(() => null),
      ]);
      if (container.dataset.v11Mount !== String(token)) return;
      m.renderSubmissionDeskTab(container, {
        writerProFallback,
        docs: state.docs,
        quickWordText: () =>
          state.wordDoc.blocks
            .map((b) => (b.kind === 'table' ? b.rows.map((r) => r.join(' ')).join('\n') : b.text))
            .join('\n\n'),
        manuscriptText: () => state.manuscriptBody,
        papersReadSince: (iso) => countPapersReadSince(iso),
        onAddTodos: (items) => {
          const hh = loadHomeHubState();
          for (const it of items.slice().reverse()) {
            hh.todos.unshift({
              id: `td-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              text: it.text,
              done: false,
              priority: 'medium',
              milestone: 'Submission plan',
              dueDate: it.due,
              linkedCitekeys: [],
              createdAt: localYmd(),
            });
          }
          saveHomeHubState(hh);
        },
        onOpenWriterPro: () => openOfficeStatsLabNow('writer'),
        onToast: setToast,
      });
    }
  };
  render().catch((err) => {
    container.innerHTML = `<div class="suite-loading" role="alert">Could not load this tool: ${escapeHtml(String(err))}</div>`;
  });
}

const QCONFIG_KEY = 'folio_qiqqa_config_v1';

/** Classic Configuration (Novice/Expert, captions, startup options) persists across restarts. */
function loadQiqqaConfig() {
  const base = createDefaultQiqqaConfigState();
  try {
    const raw = localStorage.getItem(QCONFIG_KEY);
    if (raw) return { ...base, ...(JSON.parse(raw) as Partial<typeof base>) };
  } catch {
    /* fall back to defaults */
  }
  return base;
}

function persistQiqqaConfig() {
  try {
    const { darkMode: _dark, ...rest } = state.qConfig;
    localStorage.setItem(QCONFIG_KEY, JSON.stringify(rest));
  } catch {
    /* storage full or unavailable: keep the in-memory setting */
  }
}

function persistQiqqaConfigIfChosen() {
  // Save every change once the person has picked a mode (or changed any Configuration option).
  const strip = (c: typeof state.qConfig) => JSON.stringify({ ...c, darkMode: false });
  if (hasChosenExperienceMode() || strip(state.qConfig) !== strip(createDefaultQiqqaConfigState())) persistQiqqaConfig();
}

function hasChosenExperienceMode(): boolean {
  try {
    return localStorage.getItem(QCONFIG_KEY) !== null;
  } catch {
    return true;
  }
}

/** First run only: a short, dismissible choice between Novice (fewer buttons) and Expert (full Classic toolbars). */
function mountFirstRunModeChoice(container: HTMLElement) {
  if (hasChosenExperienceMode()) return;
  const card = document.createElement('section');
  card.className = 'folio-first-run';
  card.setAttribute('aria-labelledby', 'folio-first-run-h');
  card.style.cssText =
    'margin:8px 10px 0;padding:10px 12px;border:1px solid var(--q-link);border-radius:6px;background:var(--q-verylight);color:var(--q-text);display:flex;gap:12px;align-items:center;flex-wrap:wrap;';
  card.innerHTML = `
    <div style="flex:1;min-width:240px;">
      <strong id="folio-first-run-h">Welcome. How much of the toolbar would you like to see?</strong>
      <div style="font-size:max(12px, calc(12px * var(--q-fs, 1)));color:var(--q-muted);margin-top:2px;">Novice Mode hides advanced buttons on the Library and Reader toolbars. You can switch any time in Configuration (Shift+F1).</div>
    </div>
    <button class="aug-small-btn primary" data-first-run="novice">Start in Novice Mode</button>
    <button class="aug-small-btn" data-first-run="expert">Show all tools (Expert)</button>`;
  card.querySelectorAll<HTMLButtonElement>('[data-first-run]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.qConfig.isNovice = btn.dataset.firstRun === 'novice';
      persistQiqqaConfig();
      setToast(state.qConfig.isNovice ? 'Novice Mode on. Turn it off in Configuration (Shift+F1).' : 'Expert Mode: all tools shown.');
      renderApp();
    })
  );
  container.prepend(card);
}

function renderApp() {
  persistQiqqaConfigIfChosen();
  state.appearance = loadAppearanceSettings();
  const activePalette = applyAppearanceSettingsToDom(state.appearance);
  state.qConfig.darkMode = activePalette.scheme === 'dark';
  state.theme = activePalette.scheme === 'dark' ? 'dark' : 'qiqqa';
  document.documentElement.setAttribute('data-touch', String(state.touchMode));
  ensureReadingRulerElement();

  const root = document.getElementById('app');
  if (!root) return;

  root.innerHTML = `
    <div class="qiqqa-main-window ${state.qConfig.hideToolbarCaptions ? 'qiqqa-hide-captions' : ''}">
      <input id="hidden-file-picker" type="file" accept=".pdf,.epub" multiple style="display:none;" />

      <!-- Row 1: Classic Qiqqa DualTabbedLayout DockingManager (Home F1 + Libraries + Readers + Tools) -->
      <div class="dtl-root" id="dtl-root"></div>

      <!-- Row 2: Classic Qiqqa StatusBar.xaml & StatusBarItem boxes -->
      <footer class="qiqqa-statusbar">
        <button class="aug-small-btn" id="sb-version-btn" data-sb-priority="1" title="Click for v1.1.0 Manual &amp; Guide, or Shift+F1 for Configuration">
          <strong>Qiqqa · Folio v1.1.0</strong>
        </button>
        <button class="aug-small-btn" id="sb-atlas-btn" data-sb-priority="3" title="Browse and launch every tool in Folio Studio">
          ${icon('sparkles', 12)} <strong>Feature guide</strong>
        </button>
        <button class="aug-small-btn" id="sb-quicknote-btn" data-sb-priority="4" title="Global Quick-Capture Research Scratchpad (${escapeHtml(chordLabel('quickCapture'))})">
          ${icon('plus', 12)} <strong data-chord-for="quickCapture">${escapeHtml(chordLabel('quickCapture'))}</strong>
        </button>
        <button class="aug-small-btn" id="sb-cmdk-btn" data-sb-priority="1" title="Universal Command, Option, Theme &amp; Paper Finder (${escapeHtml(chordLabel('palette'))})">
          ${icon('command', 12)} <strong data-chord-for="palette">${escapeHtml(chordLabel('palette'))}</strong>
        </button>
        <button class="aug-small-btn" id="sb-toolbar-mode-btn" data-sb-priority="3" aria-haspopup="menu" title="Toolbar density (${escapeHtml(chordLabel('cycleToolbarMode'))}): Streamlined · Standard · Full Expert">
          ${icon('ruler', 12)} ${escapeHtml(TOOLBAR_MODES.find((m) => m.id === loadUiCustomization().toolbarMode)?.label ?? 'Standard')}
        </button>
        <button class="aug-small-btn" id="sb-theme-btn" data-sb-priority="2" title="Theme: ${escapeHtml(activePalette.name)}. Switch 24 Looseleaf Color Combinations, Customize Sidebars &amp; Workspace Presets">
          ${icon('palette', 12)} <span class="sb-ellipsis">${escapeHtml(activePalette.name.replace(/^\d+\.\s*/, ''))}</span>
        </button>
        <button class="aug-small-btn" id="sb-vault-btn" data-sb-priority="2" title="Unified Studio Vault: backup, restore and persistence status (${escapeHtml(chordLabel('unifiedVault'))})">
          ${icon('lock', 12)} <span id="sb-vault-status">${escapeHtml(describeVaultSyncStatus())}</span>
        </button>
        <span class="qiqqa-status-item" id="sb-ocr-item" data-sb-priority="5" title="Background PDF/EPUB Text &amp; Local CPU OCR Queue">
          OCR/Text: <strong>${escapeHtml(computeOcrStatusSummary())}</strong>
        </span>
        <span class="qiqqa-status-item" data-sb-priority="5" title="Local &amp; Intranet Sync-Point Watch Folders">
          Watch: <strong>${state.watchFolders.length} folder(s)</strong>
        </span>
        <button class="aug-small-btn" id="sb-touch-btn" data-sb-priority="4" title="Toggle Touchscreen &amp; Stylus Tablet Mode">
          ${icon('touch', 12)} ${state.touchMode ? 'Touch: ON' : 'Desktop'}
        </button>
        <button class="aug-small-btn" id="sb-dark-btn" data-sb-priority="2" title="Quick Toggle Daylight / Nocturnal Dark Theme">
          ${activePalette.scheme === 'dark' ? icon('sun', 12) : icon('moon', 12)}
        </button>
        <span id="status-toast" role="status" aria-live="polite" title="${escapeHtml(state.toast)}">
          ${escapeHtml(state.toast)}
        </span>
      </footer>
    </div>
  `;

  fitStatusBarByPriority();
  bindStatusBarResize();
  const hiddenPicker = document.getElementById('hidden-file-picker') as HTMLInputElement | null;
  hiddenPicker?.addEventListener('change', () => {
    if (hiddenPicker.files && hiddenPicker.files.length > 0) {
      void ingestBrowserFileObjects(hiddenPicker.files);
    }
  });
  document.getElementById('sb-version-btn')?.addEventListener('click', () => {
    openToolMdiTab('manual', 'The Qiqqa Manual', 'book');
  });
  document.getElementById('sb-atlas-btn')?.addEventListener('click', () => {
    openFeatureAtlasNow();
  });
  document.getElementById('sb-quicknote-btn')?.addEventListener('click', () => {
    openQuickCaptureNow();
  });
  document.getElementById('sb-cmdk-btn')?.addEventListener('click', () => {
    openUniversalCommandPaletteNow();
  });
  const modeBtn = document.getElementById('sb-toolbar-mode-btn');
  modeBtn?.addEventListener('click', () => openToolbarModeMenu(modeBtn, () => renderApp()));
  document.getElementById('sb-vault-btn')?.addEventListener('click', () => openUnifiedVaultNow());
  document.getElementById('sb-theme-btn')?.addEventListener('click', () => {
    openQuickAppearanceDrawerNow();
  });
  document.getElementById('sb-touch-btn')?.addEventListener('click', () => {
    state.touchMode = !state.touchMode;
    state.inkPenOnly = state.touchMode;
    renderApp();
  });
  document.getElementById('sb-dark-btn')?.addEventListener('click', () => {
    const cur = loadAppearanceSettings();
    if (activePalette.looseleafStyle) {
      cur.themeId = activePalette.scheme === 'dark' ? 'looseleaf' : 'll-night-library';
    } else {
      cur.themeId = activePalette.scheme === 'dark' ? 'qiqqa-blue' : 'dark-slate';
    }
    saveAppearanceSettings(cur);
    state.appearance = cur;
    renderApp();
  });

  renderWorkspace();
}

async function loadNativeDocumentDetail(docId: string) {
  const detail = await invokeDesktop<NativeDocDetailPayload>('get_document_detail', { docId });
  if (!detail) return;
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return;
  if (detail.epub_chapters && detail.epub_chapters.length > 0) {
    doc.epubChapters = detail.epub_chapters;
  }
  if (detail.annotations && detail.annotations.length > 0) {
    state.marginNotes[docId] = detail.annotations.map(([ann, anc]) =>
      anc.quote?.exact
        ? `"${anc.quote.exact.slice(0, 120)}"${ann.body_md ? ` — ${ann.body_md}` : ''}`
        : ann.body_md
    );
  }
  const mergedPortals: DocRecord['portals'] = [];
  if (detail.smart_jumps && detail.smart_jumps.length > 0) {
    for (const sj of detail.smart_jumps.slice(0, 12)) {
      mergedPortals.push({
        id: `sj-${sj.kind}-${sj.target_page}-${mergedPortals.length}`,
        label: sj.label,
        target: `Page ${sj.target_page}`,
        page: sj.target_page,
        caption: sj.target_snippet,
      });
    }
  }
  if (detail.portals && detail.portals.length > 0) {
    for (const p of detail.portals) {
      mergedPortals.push({
        id: p.id,
        label: p.label,
        target: 'Pinned Portal',
        page: 1,
        caption: `User-pinned synchronized portal (${p.label}).`,
      });
    }
  }
  if (mergedPortals.length > 0) {
    doc.portals = mergedPortals;
  }
  renderWorkspace();
}

async function runGroundedSearchQa(stayOnCrossSearch = false) {
  const q = state.searchQuery.trim();
  if (!q) {
    state.groundedDrawerOpen = false;
    renderWorkspace();
    return;
  }
  if (isTauriRuntime()) {
    const res = await invokeDesktop<[SearchHitDto[], GroundedExcerptDto[]]>('search_grounded_qa', {
      libraryId: state.activeLibraryId,
      question: q,
      maxExcerpts: 5,
    });
    if (res) {
      state.groundedHits = res[0];
      state.groundedExcerpts = res[1];
      state.groundedDrawerOpen = !stayOnCrossSearch;
      if (!stayOnCrossSearch) openToolMdiTab('library');
      else renderWorkspace();
      setToast(
        `Hybrid BM25F + Vector RRF found ${res[0].length} hit(s) and ${res[1].length} grounded excerpt(s)`
      );
      return;
    }
  }
  const terms = q
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2);
  const scored = state.docs
    .map((d) => {
      const text = `${d.title} ${d.abstract_text} ${d.tags.join(' ')}`.toLowerCase();
      const hits = terms.reduce((acc, t) => acc + (text.includes(t) ? 1 : 0), 0);
      return { d, score: hits / Math.max(1, terms.length) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  state.groundedHits = scored.map((x) => ({
    doc_id: x.d.id,
    title: x.d.title,
    location: 'abstract',
    snippet_html: x.d.abstract_text.slice(0, 180),
    score: x.score,
  }));
  state.groundedExcerpts = scored.slice(0, 4).map((x) => ({
    doc_id: x.d.id,
    title: x.d.title,
    location: `@${x.d.citekey}`,
    sentence: x.d.abstract_text,
    score: x.score,
  }));
  state.groundedDrawerOpen = !stayOnCrossSearch;
  if (!stayOnCrossSearch) openToolMdiTab('library');
  else renderWorkspace();
  setToast(`Grounded extractive Q&A matched ${state.groundedExcerpts.length} passage(s)`);
}

// ============================================================================
// Reusable Rust-Backed Classic Qiqqa & Studio Actions
// ============================================================================

async function handleCreateLibrary(defaultDesc = 'Local Portable Qiqqa Vault') {
  const name = window.prompt('New Library Name:', 'PhD Systematic Review');
  if (!name || !name.trim()) return;
  if (isTauriRuntime()) {
    const created = await invokeDesktopReporting<LibraryRecord>('create_library', {
      title: name.trim(),
      description: defaultDesc,
    }, setToast);
    if (created) {
      await hydrateFromNativeDesktop(false, created.id);
      openToolMdiTab('library');
      setToast(`Created & switched to library "${created.title}"`);
    }
  } else {
    const lib: LibraryRecord = {
      id: `lib-${Date.now()}`,
      title: name.trim(),
      description: defaultDesc,
      watch_folders: [],
      created_at_ms: Date.now(),
    };
    state.libraries.push(lib);
    state.activeLibraryId = lib.id;
    setToast(`Created library "${lib.title}"`);
    openToolMdiTab('library');
  }
}

async function handleAddFiles() {
  if (isTauriRuntime()) {
    const paths = await pickNativeFiles({
      title: 'Add PDF & EPUB Documents',
      multiple: true,
      extensions: ['pdf', 'epub'],
    });
    if (!paths || paths.length === 0) return;
    setToast(`Adding ${paths.length} document${paths.length === 1 ? '' : 's'}…`);
    const res = await desktopStep<{ doc_id: string }[]>(
      'ingest_local_files',
      { libraryId: state.activeLibraryId, paths, tags: ['imported'] },
      'add the files',
      setToast
    );
    if (!res.ok) return;
    await hydrateFromNativeDesktop(true);
    const n = res.value.length;
    setToast(
      n === paths.length
        ? `Added ${n} document${n === 1 ? '' : 's'} to the library.`
        : `Added ${n} of ${paths.length} documents; the others were already in the library or could not be read.`
    );
    if (n > 0) openDocInReader(res.value[n - 1].doc_id);
  } else {
    (document.getElementById('hidden-file-picker') as HTMLInputElement | null)?.click();
  }
}

async function handleCreateVanilla() {
  const title = window.prompt('Title of the reference (book, report, web page…):', '');
  if (!title || !title.trim()) return;
  const authors = (window.prompt('Authors, separated by semicolons (leave blank if unknown):', '') || '').trim();
  const yearStr = (window.prompt('Publication year (leave blank if unknown):', '') || '').trim();
  const yearParsed = Number(yearStr);
  const year = /^\d{3,4}$/.test(yearStr) && yearParsed > 0 ? yearParsed : null;
  const surname =
    (authors.split(/[;,]/)[0] ?? '').trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, '') ||
    title.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12);
  const citekey = `${surname}${year ?? 'nd'}`;
  const bibAuthors = authors ? `, author={${authors.replace(/;\s*/g, ' and ')}}` : '';
  await importCrossrefJournalWork({
    doi: '',
    title: title.trim(),
    authors: authors.split(';').map((x) => x.trim()).filter(Boolean),
    authors_display: authors.replace(/;\s*/g, ', '),
    venue: '',
    issns: [],
    published_date: year ? String(year) : '',
    year,
    work_type: 'book',
    cited_by_count: 0,
    abstract_text: '',
    url: '',
    citekey,
    bibtex: `@misc{${citekey}, title={${title.trim()}}${bibAuthors}${year ? `, year={${year}}` : ''}}`,
  });
}

async function attachPdfOrEpubToVanilla(doc: DocRecord) {
  if (!isTauriRuntime()) {
    setToast('In-place Vanilla Reference PDF/EPUB attachment runs natively in Tauri Desktop');
    return;
  }
  const files = await pickNativeFiles({
    title: 'Attach PDF or EPUB to Reference',
    multiple: false,
    extensions: ['pdf', 'epub'],
  });
  if (!files || files.length === 0) return;
  const upgraded = await desktopStep<NativeDocumentDto>(
    'attach_file_to_vanilla',
    { docId: doc.id, filePath: files[0] },
    'attach the file',
    setToast
  );
  if (!upgraded.ok) return;
  await hydrateFromNativeDesktop(true);
  setToast(`Attached the ${upgraded.value.doc_kind === 'pdf' ? 'PDF' : 'EPUB'} to this reference.`);
}

async function handleImportBibRis() {
  if (!isTauriRuntime()) {
    setToast('Native BibTeX (.bib) & RIS (.ris) importer runs inside Tauri Desktop');
    return;
  }
  const files = await pickNativeFiles({
    title: 'Import BibTeX (.bib) or RIS (.ris)',
    multiple: false,
    extensions: ['bib', 'bibtex', 'ris'],
  });
  if (!files || files.length === 0) return;
  const imported = await desktopStep<NativeDocumentDto[]>(
    'import_bibliography_file',
    { libraryId: state.activeLibraryId, filePath: files[0] },
    'import the bibliography file',
    setToast
  );
  if (!imported.ok) return;
  await hydrateFromNativeDesktop(true);
  const n = imported.value.length;
  setToast(`Imported ${n} reference${n === 1 ? '' : 's'}`);
}

async function handleExportBibOrRis(format: 'bib' | 'ris') {
  if (isTauriRuntime()) {
    const outPath = await pickNativeSavePath({
      title: `Export Library as ${format.toUpperCase()}`,
      defaultPath: `qiqqa-library.${format}`,
      extensions: [format],
    });
    if (!outPath) return;
    const bytes = await desktopStep<number>(
      'export_library_bibliography_file',
      { libraryId: state.activeLibraryId, format, outputPath: outPath },
      `export the ${format.toUpperCase()} file`,
      setToast
    );
    if (!bytes.ok) return;
    setToast(`Exported ${format.toUpperCase()} (${bytes.value} bytes) to ${outPath}`);
  } else {
    const text = state.docs
      .map((d) =>
        format === 'bib'
          ? formatDocBibtex(d, getDocExtra(d))
          : `TY  - JOUR\nTI  - ${d.title}\nAU  - ${d.authors_display}\nPY  - ${d.year ?? ''}\nER  -`
      )
      .join('\n\n');
    triggerBrowserDownload(`qiqqa-library.${format}`, new TextEncoder().encode(text), 'text/plain');
    setToast(`Exported ${format.toUpperCase()} for ${state.docs.length} documents`);
  }
}

async function handleEnrichDoi(targetDoc?: DocRecord, overrideIdent?: string) {
  const ident =
    overrideIdent ??
    window.prompt(
      'Enter DOI (e.g. 10.1145/3534678.3539081) or arXiv ID (e.g. 2504.10258) to resolve via Crossref / OpenAlex / Semantic Scholar / arXiv:',
      targetDoc?.doi ?? ''
    );
  if (!ident || !ident.trim()) return;
  setToast(`Resolving ${ident.trim()} via Crossref / OpenAlex / S2 / arXiv...`);
  if (isTauriRuntime()) {
    try {
      const enriched = await invokeDesktopOrThrow<NativeDocumentDto>(
        'enrich_document_by_identifier',
        {
          libraryId: state.activeLibraryId,
          docId: state.usingNativeVaultDocs && targetDoc ? targetDoc.id : null,
          identifier: ident.trim(),
        }
      );
      await hydrateFromNativeDesktop(true);
      state.selectedDocId = enriched.id;
      setToast(`Enriched "${enriched.title}" (@${enriched.citekey ?? 'ref'})`);
      renderApp();
    } catch (err) {
      setToast(`Identifier lookup failed: ${String(err)}`);
    }
  } else {
    const cands = await queryCrossrefCandidates(ident.trim());
    if (cands[0] && targetDoc) {
      targetDoc.title = cands[0].title;
      targetDoc.authors_display = cands[0].authors;
      targetDoc.year = cands[0].year;
      targetDoc.venue = cands[0].venue;
      targetDoc.doi = cands[0].doi;
      targetDoc.citekey = cands[0].citekey;
      setToast(`Matched "${cands[0].title}" via Crossref`);
      renderWorkspace();
    } else if (cands[0]) {
      await importSniffCandidateToLibrary(cands[0]);
    }
  }
}

async function importSniffCandidateToLibrary(cand: ScholarlySniffCandidate) {
  await importCrossrefJournalWork({
    doi: cand.doi || '',
    title: cand.title,
    authors: cand.authors.split(',').map((x) => x.trim()).filter(Boolean),
    authors_display: cand.authors,
    venue: cand.venue || '',
    issns: [],
    published_date: cand.year ? String(cand.year) : '',
    year: cand.year ?? null,
    work_type: 'journal-article',
    cited_by_count: 0,
    abstract_text: '',
    url: cand.doi ? `https://doi.org/${cand.doi}` : '',
    citekey: cand.citekey,
    bibtex: cand.bibtex || '',
  });
}

async function handleImportQiqqa() {
  if (!isTauriRuntime()) {
    setToast('Classic Qiqqa folder importer runs natively inside Tauri Desktop');
    return;
  }
  const dir = await pickNativeFolder('Select Classic Qiqqa Library Directory');
  if (!dir) return;
  const rep = await desktopStep<{ documents_imported: number; annotations_imported: number }>(
    'import_classic_qiqqa',
    { qiqqaDir: dir, libraryId: state.activeLibraryId },
    'import the Classic Qiqqa library',
    setToast
  );
  if (!rep.ok) return;
  await hydrateFromNativeDesktop(true);
  openToolMdiTab('library');
  setToast(
    `Imported ${rep.value.documents_imported} Classic Qiqqa documents and ${rep.value.annotations_imported} annotations.`
  );
}

async function handleImportZotero() {
  if (!isTauriRuntime()) {
    setToast('Zotero directory importer runs natively inside Tauri Desktop');
    return;
  }
  const dir = await pickNativeFolder('Select Zotero Data Directory (zotero.sqlite + storage/)');
  if (!dir) return;
  const rep = await desktopStep<{ items_imported: number }>(
    'import_zotero_local',
    { zoteroDir: dir, libraryId: state.activeLibraryId },
    'import the Zotero library',
    setToast
  );
  if (!rep.ok) return;
  await hydrateFromNativeDesktop(true);
  openToolMdiTab('library');
  setToast(`Imported ${rep.value.items_imported} Zotero reference${rep.value.items_imported === 1 ? '' : 's'}.`);
}

async function handleRunDuplicateAudit() {
  if (isTauriRuntime()) {
    const clusters = await desktopStep<DuplicateClusterDto[]>(
      'find_duplicate_clusters',
      { libraryId: state.activeLibraryId },
      'run the duplicate check',
      setToast
    );
    if (!clusters.ok) return;
    state.duplicateClusters = clusters.value;
  } else {
    state.duplicateClusters = [];
  }
  setToast(`Duplicate audit finished: ${state.duplicateClusters.length} potential pair(s)`);
}

async function handleGenerateAnnotationReport() {
  if (isTauriRuntime()) {
    const rep = await invokeDesktopReporting<[number, string]>('generate_annotation_report_md', {
      libraryId: state.activeLibraryId,
      title: `${state.libraries.find((l) => l.id === state.activeLibraryId)?.title ?? 'Research Library'} — Annotation Report`,
    }, setToast);
    if (rep) {
      const outPath = await pickNativeSavePath({
        title: 'Save Markdown Annotation Report',
        defaultPath: 'annotation-report.md',
        extensions: ['md'],
      });
      if (outPath) {
        const wrote = await desktopStep<number>(
          'write_text_file',
          { outputPath: outPath, content: rep[1] },
          'save the file',
          setToast
        );
        if (!wrote.ok) return;
        setToast(`Saved Annotation Report (${rep[0]} entries) -> ${outPath}`);
      } else {
        navigator.clipboard?.writeText(rep[1]).catch(() => {});
        setToast(`Copied Annotation Report (${rep[0]} entries) to clipboard`);
      }
      return;
    }
  }
  const report = state.docs
    .map(
      (d) =>
        `## ${d.title} (@${d.citekey})\n- Stage: ${d.reading_stage} | Rating: ${d.rating}/5\n- Key Excerpt: ${d.abstract_text}`
    )
    .join('\n\n');
  navigator.clipboard?.writeText(report).catch(() => {});
  setToast(`Copied Markdown Annotation Report across ${state.docs.length} documents`);
}

async function handleOpenDocRefsSplit(docId: string) {
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return;
  let refPage = Math.max(1, doc.page_or_spine_cnt || 1);
  if (isTauriRuntime()) {
    const detected = await invokeDesktop<number | null>('detect_references_page', {
      docId: doc.id,
    });
    if (detected && detected >= 1) refPage = detected;
  }
  openDocInReader(doc.id, state.pdfPageByDoc[doc.id] || 1, 'top-left');
  cloneDocTab(doc.id, 'top-right', refPage);
  setToast(
    `Split Same Paper in DualTabbedLayout · Right pane jumped to References (p.${refPage})`
  );
}

function saveHighlightAndNote(doc: DocRecord, quote: string, colorHex: string, loc: string) {
  if (!state.marginNotes[doc.id]) state.marginNotes[doc.id] = [];
  state.marginNotes[doc.id].push(`[${loc}] "${quote.slice(0, 160)}"`);
  saveDocExtrasToStorage();
  const pageNum = Number(loc.replace(/[^0-9]/g, '')) || 1;
  if (isTauriRuntime() && state.usingNativeVaultDocs) {
    void desktopStep(
      'add_document_annotation',
      {
        docId: doc.id,
        kind: 'highlight',
        page: pageNum,
        epubCfi: loc.startsWith('epubcfi') ? loc : null,
        quote,
        comment: '',
        colorArgb: hexToArgb(colorHex),
      },
      'save the highlight to the library database (it is kept in this window\'s notes)',
      setToast
    );
  }
  setToast(`Highlighted on @${doc.citekey} (${loc}).`);
  if (state.tab !== 'reader') {
    renderWorkspace();
  }
}

async function createFlashcardFromExcerpt(doc: DocRecord, front: string, back: string) {
  let savedId = `card-${Date.now()}`;
  if (isTauriRuntime()) {
    const saved = await desktopStep<{ id: string }>(
      'create_flashcard_simple',
      { libraryId: state.activeLibraryId, sourceAnchorId: null, front, back, kind: 'basic' },
      'save the flashcard',
      setToast
    );
    if (!saved.ok) return;
    savedId = saved.value.id;
  }
  state.srsCards.unshift({
    id: savedId,
    card_kind: 'basic',
    source_label: `@${doc.citekey}`,
    front,
    back,
    stability: 0,
    difficulty: 5.0,
    reps: 0,
  });
  setToast(`Created a flashcard from @${doc.citekey}.`);
}

async function toggleKokoroReadAloud(doc: DocRecord, fullTextOverride?: string) {
  if (state.ttsPlaying) {
    stopTimers();
    setToast('Stopped Read Out Loud playback');
    if (state.tab !== 'reader') renderWorkspace();
    return;
  }
  state.ttsPlaying = true;
  const speakText = (fullTextOverride && fullTextOverride.trim()) || doc.abstract_text || doc.title;
  const synth = await invokeDesktopReporting<SynthesizedAudioResult>('synthesize_read_aloud_audio', {
    text: speakText,
    voiceId: 'af_heart',
    speed: 1.0,
  }, setToast);
  if (synth?.wav_base64) {
    const wavBytes = base64ToBytes(synth.wav_base64);
    const copy = new Uint8Array(wavBytes.length);
    copy.set(wavBytes);
    const url = URL.createObjectURL(new Blob([copy.buffer], { type: 'audio/wav' }));
    ttsAudioEl = new Audio(url);
    ttsAudioEl.onended = () => {
      URL.revokeObjectURL(url);
      stopTimers();
      if (state.tab !== 'reader') renderWorkspace();
    };
    void ttsAudioEl.play().catch(() => {});
    setToast(`Reading out loud via local Kokoro TTS (${synth.word_cues.length} word cues)`);
  } else if ('speechSynthesis' in window) {
    const utt = new SpeechSynthesisUtterance(speakText);
    utt.onend = () => {
      stopTimers();
      if (state.tab !== 'reader') renderWorkspace();
    };
    window.speechSynthesis.speak(utt);
    setToast('Reading out loud via offline OS speech synthesis');
  }
}

function openSnifferForDoc(doc?: DocRecord, initialQuery?: string) {
  const target = doc ?? getSelectedDoc();
  if (target) {
    state.snifferState.currentDocId = target.id;
    state.snifferState.query =
      initialQuery ?? `${target.title} ${target.authors_display.split(';')[0] ?? ''}`.trim();
    state.snifferState.candidates = [];
  }
  openToolMdiTab('sniffer', 'BibTeX Sniffer', 'sniffer');
}

function insertCitationIntoManuscriptAndWord(formatted: string, citekeys: string[]) {
  const today = localYmd();
  for (const ck of citekeys) {
    const d = state.docs.find((x) => x.citekey === ck);
    if (d) getDocExtra(d).dateLastCited = today;
  }
  saveDocExtrasToStorage();

  const keyTokens = citekeys.map((k) => `@${k}`).join(' ');
  state.manuscriptBody += ` ${keyTokens}`;
  const inlineCitationText = `${formatted} ${citekeys.map((k) => `[@${k}]`).join(' ')}`;
  insertTextIntoWordModelAtCursor(state.wordDoc, inlineCitationText);
  saveWordDocToStorage(state.wordDoc);
  navigator.clipboard?.writeText(formatted).catch(() => {});
  setToast(`Inserted ${formatted} into Word (.docx) & Typst manuscript (and copied to clipboard)`);
  if (state.tab !== 'reader') {
    renderWorkspace();
  } else {
    // Re-mount any visible split Word pane in-place so split PDF + Word stays 100% live without flashing PDF canvases!
    const locs: DockLocation[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    for (const loc of locs) {
      const actId = state.dockLayout.activeTabByGroup[loc];
      const actTab = state.dockLayout.tabs.find((t) => t.id === actId);
      if (actTab?.kind === 'word') {
        const paneEl = document.querySelector<HTMLElement>(`[data-dtl-content="${loc}"]`);
        if (paneEl) renderWordTabView(paneEl);
      }
    }
  }
}

function sendMatrixToIronCalcTab(sheetTitle: string, matrix: string[][]) {
  const rows = Math.max(20, matrix.length + 4);
  const cols = Math.max(8, (matrix[0]?.length ?? 4) + 2);
  const cells = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix[r].length; c++) {
      const val = matrix[r][c] ?? '';
      cells.push({ row: r + 1, col: c + 1, input: val, display: val });
    }
  }
  const cleanBase =
    sheetTitle
      .replace(/[:\\/?*[\]]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 24) || 'Matrix';
  let uniqueName = cleanBase;
  let suffix = 2;
  while (state.workbook.sheets.some((s) => s.name.toLowerCase() === uniqueName.toLowerCase())) {
    uniqueName = `${cleanBase.slice(0, 20)} (${suffix})`;
    suffix += 1;
  }
  state.workbook.sheets.unshift({ name: uniqueName, rows, cols, cells });
  saveWorkbookToStorage(state.workbook);
  openToolMdiTab('sheet', 'Excel (.xlsx)', 'sheet', 'top-right');
  setToast(`Opened "${uniqueName}" as a new sheet in the spreadsheet tab.`);
}

function dropDocsIntoBrainstorm(docs: DocRecord[]) {
  docs.forEach((d, idx) => {
    const exists = state.canvasNodes.find((n) => n.text.includes(`@${d.citekey}`));
    if (!exists) {
      const id = `bs-doc-${d.id}-${Date.now()}-${idx}`;
      state.canvasNodes.push({
        id,
        type: 'text',
        x: 160 + (idx % 3) * 270,
        y: 150 + Math.floor(idx / 3) * 140,
        width: 245,
        height: 96,
        text: `${d.title.slice(0, 52)}\n${d.authors_display.slice(0, 36)} (${d.year ?? 'n.d.'})\n@${d.citekey}`,
        kindTag: d.doc_kind.toUpperCase(),
        color: '#1d4ed8',
      });
      state.canvasSelectedNodeId = id;
    } else {
      state.canvasSelectedNodeId = exists.id;
    }
  });
  void persistCanvasToVault();
}

async function refreshExpeditionFromRust(numThemes: number) {
  state.expeditionState.numThemes = numThemes;
  if (isTauriRuntime()) {
    const exp = await desktopStep<ExpeditionDto>(
      'run_expedition_and_autotags',
      {
        libraryId: state.activeLibraryId,
        numThemes,
        whitelist: state.autoTagRules.whitelist,
        blacklist: state.autoTagRules.blacklist,
        persistTags: true,
      },
      'run Expedition',
      setToast
    );
    if (!exp.ok) return;
    state.liveExpedition = exp.value;
    await hydrateFromNativeDesktop(true);
    setToast(`Expedition found ${exp.value.themes.length} themes and updated automatic tags on ${exp.value.tags_updated} papers.`);
    renderWorkspace();
    return;
  }
  setToast('Expedition runs in the desktop app; nothing was computed in this browser preview.');
  renderWorkspace();
}

async function popOutDockTabFloating(tab: DockTab) {
  if (tab.kind === 'reader' && tab.docId) {
    const doc = state.docs.find((d) => d.id === tab.docId);
    if (doc) await popOutDocFloating(doc, state.pdfPageByDoc[doc.id] || 1);
    return;
  }
  const paneKind =
    tab.kind === 'word' || tab.kind === 'sheet' || tab.kind === 'notes' || tab.kind === 'ink'
      ? tab.kind === 'notes'
        ? 'note'
        : tab.kind
      : 'citnet';
  const opened = await invokeDesktopReporting<boolean>('open_workspace_pane_window', {
    paneId: tab.id,
    kind: paneKind,
    libraryId: state.activeLibraryId,
    docId: tab.docId ?? null,
    page: 1,
    noteId: state.activeNoteId ?? null,
    notebookId: state.activeNotebookId ?? null,
    title: `${tab.title} — Floating Qiqqa Window`,
  }, setToast);
  if (!isTauriRuntime() && !opened) {
    window.open(
      `/?view=pane&kind=${paneKind}&lib=${encodeURIComponent(state.activeLibraryId)}`,
      '_blank',
      'width=980,height=740'
    );
  }
  setToast(`Popped out "${tab.title}" into floating multi-monitor window`);
}

async function popOutDocFloating(doc: DocRecord, page: number) {
  const opened = await invokeDesktopReporting<boolean>('open_workspace_pane_window', {
    paneId: `float-${doc.id}`,
    kind: 'doc',
    libraryId: state.activeLibraryId,
    docId: doc.id,
    page,
    noteId: null,
    notebookId: null,
    title: `${doc.title.slice(0, 42)} (p.${page})`,
  }, setToast);
  if (!isTauriRuntime() && !opened) {
    window.open(
      `/?view=pane&kind=doc&lib=${encodeURIComponent(state.activeLibraryId)}&doc=${encodeURIComponent(doc.id)}&page=${page}`,
      '_blank',
      'width=960,height=760'
    );
  }
  setToast(`Opened "${doc.title.slice(0, 34)}" in floating multi-monitor window`);
}

async function popOutPortalWindow(doc: DocRecord, page: number) {
  const res = await invokeDesktopReporting<boolean>('open_portal_window', {
    portalId: `portal-${doc.id}-${page}`,
    title: `${doc.title.slice(0, 38)} (p.${page})`,
    targetDocId: doc.id,
    page,
  }, setToast);
  if (!isTauriRuntime() && !res) {
    window.open(
      `/?view=portal&doc=${encodeURIComponent(doc.id)}&page=${page}`,
      '_blank',
      'width=860,height=720'
    );
  }
  setToast(`Spawned Sioyek Portal window (p.${page})`);
}

async function handleFormatExternalDocx() {
  if (!isTauriRuntime()) {
    setToast('External Word .docx CSL formatter runs natively inside Tauri Desktop');
    return;
  }
  const picked = await pickNativeFiles({
    title: 'Select Word .docx Manuscript',
    multiple: false,
    extensions: ['docx'],
  });
  if (!picked || picked.length === 0) return;
  const outPath = await pickNativeSavePath({
    title: 'Save Formatted Word .docx',
    defaultPath: 'formatted-manuscript.docx',
    extensions: ['docx'],
  });
  if (!outPath) return;
  const count = await desktopStep<number>(
    'format_docx_file',
    {
      libraryId: state.activeLibraryId,
      inputPath: picked[0],
      outputPath: outPath,
      citekeys: state.docs.map((d) => d.citekey),
      numeric: state.cslStyle === 'ieee' || state.cslStyle === 'nature',
    },
    'format the Word file',
    setToast
  );
  if (!count.ok) return;
  setToast(`Formatted ${count.value} citations and added the reference list in ${outPath}`);
}

async function handleMigrateLegacyQiqqaDocx() {
  if (!isTauriRuntime()) {
    setToast('Classic Qiqqa MERGEFIELD .docx migrator runs natively inside Tauri Desktop');
    return;
  }
  const files = await pickNativeFiles({
    title: 'Select Classic Qiqqa InCite .docx',
    multiple: false,
    extensions: ['docx'],
  });
  if (!files || files.length === 0) return;
  const outPath = await pickNativeSavePath({
    title: 'Save Migrated Portable .docx',
    defaultPath: 'migrated-manuscript.docx',
    extensions: ['docx'],
  });
  if (!outPath) return;
  const rep = await desktopStep<{ clusters_migrated: number }>(
    'migrate_qiqqa_docx_file',
    { libraryId: state.activeLibraryId, inputPath: files[0], outputPath: outPath },
    'convert the Qiqqa Word file',
    setToast
  );
  if (!rep.ok) return;
  setToast(`Converted ${rep.value.clusters_migrated} Qiqqa citation fields in ${outPath}`);
}

async function handleAddWatchFolder(recursive = true) {
  if (!isTauriRuntime()) {
    setToast('Native OS Watch Folder picker runs inside Tauri Desktop');
    return;
  }
  const dir = await pickNativeFolder('Choose Local Folder (PDF & EPUB)');
  if (!dir) return;
  const updated = await desktopStep<WatchFolderItem[]>(
    'add_watch_folder',
    { libraryId: state.activeLibraryId, path: dir, autoTags: ['watch-folder'], recursive },
    'add the watch folder',
    setToast
  );
  if (!updated.ok) return;
  state.watchFolders = updated.value;
  const scanned = await desktopStep<number>(
    'scan_all_watch_folders',
    { libraryId: state.activeLibraryId },
    'scan the watch folder',
    setToast
  );
  await hydrateFromNativeDesktop(true);
  if (scanned.ok) {
    setToast(`Watching ${dir}. The first scan added ${scanned.value} new file${scanned.value === 1 ? '' : 's'}.`);
  }
  renderWorkspace();
}

async function handleScanWatchFolders() {
  if (!isTauriRuntime()) {
    setToast('Watch folders are scanned by the desktop app; the browser preview cannot read local folders');
    return;
  }
  try {
    const added = await invokeDesktopOrThrow<number>('scan_all_watch_folders', { libraryId: state.activeLibraryId });
    if (added > 0) await hydrateFromNativeDesktop(true);
    setToast(`Watch folder scan complete: ${added} new document(s) added`);
  } catch (err) {
    setToast(`Watch folder scan failed: ${String(err)}`);
  }
}

async function handleRunCloudSync() {
  if (!isTauriRuntime()) {
    state.lastSyncInfo = 'Not synced: folder sync runs in the desktop app only';
    setToast(state.lastSyncInfo);
    renderWorkspace();
    return;
  }
  try {
    const rep = await invokeDesktopOrThrow<{ ops_applied: number; files_scanned: number }>('sync_cloud_folder_ops');
    state.lastSyncInfo = `Synced at ${new Date().toLocaleTimeString()}: applied ${rep.ops_applied} change(s) from ${rep.files_scanned} device log(s)`;
  } catch (err) {
    state.lastSyncInfo = `Sync failed: ${String(err)}`;
  }
  setToast(state.lastSyncInfo);
  renderWorkspace();
}

async function handleStartLanListener() {
  if (!isTauriRuntime()) {
    setToast('Not started: the LAN listener runs in the desktop app only');
    return;
  }
  try {
    // Started only on this explicit click. Peers must enter the pairing code shown in the result.
    const msg = await invokeDesktopOrThrow<string>('start_lan_sync_listener', {
      libraryId: state.activeLibraryId,
      bindAddr: '0.0.0.0:24242',
    });
    state.daemonStatus.lanListener = msg;
  } catch (err) {
    state.daemonStatus.lanListener = `LAN listener failed to start: ${String(err)}`;
  }
  state.lastSyncInfo = state.daemonStatus.lanListener;
  setToast(state.daemonStatus.lanListener);
  renderWorkspace();
}

async function handleStopLanListener() {
  if (!isTauriRuntime()) {
    setToast('The LAN listener runs in the desktop app only');
    return;
  }
  try {
    state.daemonStatus.lanListener = await invokeDesktopOrThrow<string>('stop_lan_sync_listener');
  } catch (err) {
    state.daemonStatus.lanListener = `Could not stop the LAN listener: ${String(err)}`;
  }
  setToast(state.daemonStatus.lanListener);
  renderWorkspace();
}

async function handleSyncLanPeer(peerAddr: string, pairingCode: string) {
  if (!peerAddr) {
    setToast('Enter a LAN peer address such as 192.168.1.42:24242');
    return;
  }
  if (!pairingCode) {
    setToast('Enter the pairing code shown on the other device');
    return;
  }
  if (!isTauriRuntime()) {
    setToast(`LAN P2P pull from ${peerAddr} runs natively inside Tauri Desktop`);
    return;
  }
  try {
    const sum = await invokeDesktopOrThrow<{ ops_applied: number; blobs_transferred: number }>(
      'sync_with_lan_peer_addr',
      { libraryId: state.activeLibraryId, peerAddr, pairingCode }
    );
    state.lastSyncInfo = `Pulled from ${peerAddr}: applied ${sum.ops_applied} change(s), copied ${sum.blobs_transferred} file(s)`;
    await hydrateFromNativeDesktop(true);
    setToast(state.lastSyncInfo);
    renderWorkspace();
  } catch (err) {
    setToast(`LAN sync error: ${String(err)}`);
  }
}

async function handleTestBrowserCapture() {
  if (!isTauriRuntime()) {
    setToast('The browser connector runs only in the desktop app; nothing was tested in this browser preview.');
    return;
  }
  // Asks the running connector over HTTP, the way the extension does; nothing is saved.
  const step = await desktopStep<{ listening: boolean; tokenAccepted: boolean }>(
    'ping_browser_connector',
    {},
    'check the browser connector',
    setToast
  );
  if (!step.ok) return;
  if (!step.value.listening) {
    setToast('The connector is not answering on 127.0.0.1:23119. Another program may be using that port; restart Folio Studio.');
  } else if (!step.value.tokenAccepted) {
    setToast('The connector answers but refused the token. Make a new token and paste it into the extension.');
  } else {
    setToast('The connector is listening on 127.0.0.1:23119 and accepts the token shown here.');
  }
}

async function handlePingAnkiConnect() {
  if (!isTauriRuntime()) {
    setToast('AnkiConnect v6 live ping targets http://127.0.0.1:8765 inside Tauri Desktop');
    return;
  }
  try {
    const ver = await invokeDesktopOrThrow<number>('ping_ankiconnect');
    setToast(`Connected to Anki Desktop! AnkiConnect API v${ver} online at 127.0.0.1:8765`);
  } catch {
    setToast('AnkiConnect not detected on 127.0.0.1:8765 (open Anki Desktop with AnkiConnect)');
  }
}

function stopTimers() {
  if (ttsTimer !== null) {
    window.clearInterval(ttsTimer);
    ttsTimer = null;
  }
  if (ttsAudioEl) {
    ttsAudioEl.pause();
    ttsAudioEl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  state.ttsPlaying = false;
}

function renderSplitStudioView(container: HTMLElement) {
  mountSplitWorkspace(container, {
    libraryId: state.activeLibraryId,
    theme: state.theme === 'dark' ? 'dark' : 'light',
    touchMode: state.touchMode,
    docs: state.docs,
    notes: state.notesList,
    notebooks: state.notebooks,
    wordDoc: state.wordDoc,
    workbook: state.workbook,
    citationNet: state.liveCitationNet,
    wsState: state.splitWorkspace,
    onWordChange: (next) => {
      state.wordDoc = next;
      saveWordDocToStorage(state.wordDoc);
    },
    onWorkbookChange: (next) => {
      state.workbook = next;
      saveWorkbookToStorage(state.workbook);
    },
    onCitationNetChange: (next) => {
      state.liveCitationNet = next;
    },
    onNoteSaved: (saved) => {
      const idx = state.notesList.findIndex((n) => n.id === saved.id);
      if (idx >= 0) state.notesList[idx] = saved;
      else state.notesList.unshift(saved);
    },
    onToast: (msg) => setToast(msg),
    onPersistState: () => {
      try {
        localStorage.setItem('folio_split_workspace_v1', JSON.stringify(state.splitWorkspace));
      } catch {
        // Ignore storage quota errors
      }
    },
  });
}

function renderWordTabView(container: HTMLElement) {
  mountWordEditorPane(container, {
    libraryId: state.activeLibraryId,
    docs: state.docs,
    docModel: state.wordDoc,
    onChange: (next) => {
      state.wordDoc = next;
      saveWordDocToStorage(state.wordDoc);
    },
    onToast: (msg) => setToast(msg),
  });
}

function renderSheetTabView(container: HTMLElement) {
  mountSpreadsheetPane(container, {
    libraryId: state.activeLibraryId,
    workbook: state.workbook,
    getLibraryDocs: () => state.docs,
    onChange: (next) => {
      state.workbook = next;
      saveWorkbookToStorage(state.workbook);
    },
    onToast: (msg) => setToast(msg),
  });
}

function renderWorkspace() {
  persistQiqqaConfigIfChosen();
  const host = document.getElementById('dtl-root');
  if (!host) return;
  if (activeNoteEditor) {
    activeNoteEditor.destroy();
    activeNoteEditor = null;
  }

  const activeLib = state.libraries.find((l) => l.id === state.activeLibraryId);
  for (const t of state.dockLayout.tabs) {
    if (t.kind === 'library') {
      const lib =
        state.libraries.find((l) => l.id === (t.libraryId || state.activeLibraryId)) ?? activeLib;
      if (lib) {
        t.title = lib.title;
        t.badge = String(state.docs.length);
      }
    } else if (t.kind === 'reader' && t.docId) {
      const doc = state.docs.find((d) => d.id === t.docId);
      if (doc) {
        t.tintColor = getDocExtra(doc).colour || undefined;
      }
    }
  }

  renderDualTabbedLayout(host, state.dockLayout, {
    isTauri: isTauriRuntime(),
    onActivateTab: (tab) => {
      stopTimers();
      state.dockLayout.activeTabByGroup[tab.location] = tab.id;
      state.dockLayout.focusedGroup = tab.location;
      state.tab = tab.kind;
      if (tab.docId) {
        state.selectedDocId = tab.docId;
        if (isTauriRuntime()) void loadNativeDocumentDetail(tab.docId);
      }
      if (tab.kind === 'review') void refreshReviewTabFromRust();
      if (tab.kind === 'srs') void refreshSrsIntervalPreview();
      if (tab.kind === 'publish' || tab.kind === 'incite') void refreshRustCslBibliography();
      if (tab.kind === 'notes') void refreshNoteBacklinks();
      renderWorkspace();
    },
    onFocusTab: (tab) => {
      state.tab = tab.kind;
      if (tab.docId) state.selectedDocId = tab.docId;
    },
    onMoveTab: (tabId, dest) => {
      const t = state.dockLayout.tabs.find((x) => x.id === tabId);
      if (!t) return;
      t.location = dest;
      state.dockLayout.activeTabByGroup[dest] = t.id;
      state.dockLayout.focusedGroup = dest;
      setToast(`Docked "${t.title}" to ${dest.replace('-', ' ')} group`);
      renderWorkspace();
    },
    onFloatTab: (tab) => void popOutDockTabFloating(tab),
    onCloneTab: (tab) => {
      if (tab.docId) cloneDocTab(tab.docId, 'top-right');
    },
    onSplitDocRefs: (tab) => {
      if (tab.docId) void handleOpenDocRefsSplit(tab.docId);
    },
    onCloseTab: (tabId) => closeDockTab(tabId),
    onCloseOtherTabs: (keepId) => {
      state.dockLayout.tabs = state.dockLayout.tabs.filter(
        (t) => !t.canClose || t.id === keepId
      );
      renderWorkspace();
    },
    onRenderPaneContent: (paneEl, tab) => renderPaneByDockTab(paneEl, tab),
    onOpenCommandPalette: () => openUniversalCommandPaletteNow(),
    onOpenAppearanceDrawer: () => openQuickAppearanceDrawerNow(),
    onUnsplitAll: () => unsplitAllPanesNow(),
    buildExtraSplitMenuEntries: () => buildNamedLayoutMenuEntries(),
    onMountPinnedTools: (slot) => mountPinnedToolsBar(slot, buildPaletteActions()),
  });
  refreshChordLabels(host);
  observeResearchGraph();
}

function renderPaneByDockTab(container: HTMLElement, tab: DockTab) {
  switch (tab.kind) {
    case 'start':
      renderQiqqaStartTab(container);
      break;
    case 'library':
      renderQiqqaLibraryTab(container);
      break;
    case 'reader':
      renderQiqqaReaderTab(container, tab);
      break;
    case 'incite':
      renderQiqqaInCiteTab(container);
      break;
    case 'expedition':
      renderQiqqaExpeditionTab(container);
      break;
    case 'canvas':
      renderBrainstormTabView(container);
      break;
    case 'web':
      renderQiqqaWebBrowserView(
        container,
        state.webState,
        () => renderWorkspace(),
        (cand) => void importSniffCandidateToLibrary(cand),
        (ident) => void handleEnrichDoi(undefined, ident),
        setToast
      );
      break;
    case 'sniffer':
      renderQiqqaBibTexSnifferView(container, {
        snState: state.snifferState,
        docs: state.docs,
        getExtra: getDocExtra,
        onRerender: () => renderWorkspace(),
        onMutateDoc: (doc) => void persistDocMutation(doc),
        onAutoEnrichDoi: (doc, ident) => void handleEnrichDoi(doc, ident),
        onOpenDocTab: (docId) => openDocInReader(docId),
        onToast: setToast,
      });
      break;
    case 'pivot':
      renderQiqqaPivotView(
        container,
        state.docs,
        state.pivotState,
        () => renderWorkspace(),
        (matrix) => sendMatrixToIronCalcTab('Qiqqa Pivot Matrix', matrix),
        (docId) => openDocInReader(docId)
      );
      break;
    case 'duplicates':
      renderMassDuplicateCheckingView(
        container,
        state.libraries.find((l) => l.id === state.activeLibraryId)?.title ?? 'Research Library',
        state.duplicateClusters,
        state.docs,
        (docId) => {
          const d = state.docs.find((x) => x.id === docId);
          if (d) {
            d.reading_stage = 'Duplicate';
            void persistDocMutation(d);
            setToast(`Marked "${d.title.slice(0, 32)}" as Reading Stage: Duplicate`);
            renderWorkspace();
          }
        },
        async (docId) => {
          if (isTauriRuntime() && state.usingNativeVaultDocs) {
            const del = await desktopStep('soft_delete_document', { docId }, 'remove the duplicate', setToast);
            if (!del.ok) return;
            await hydrateFromNativeDesktop(true);
          } else {
            state.docs = state.docs.filter((d) => d.id !== docId);
          }
          state.duplicateClusters = state.duplicateClusters.filter(
            (c) => c.duplicate_id !== docId && c.primary_id !== docId
          );
          setToast('Removed the duplicate from the library.');
          renderWorkspace();
        },
        (docId) => openDocInReader(docId)
      );
      break;
    case 'annreport':
      renderAnnotationReportViewerTab(
        container,
        state.annReportDocs.length > 0 ? state.annReportDocs : state.docs,
        state.annReportCfg,
        state.marginNotes,
        getDocExtra,
        (docId, page) => openDocInReader(docId, page),
        () => void handleGenerateAnnotationReport(),
        (docs) => {
          state.wordDoc.title = 'Qiqqa Annotation Report';
          state.wordDoc.blocks = [
            { kind: 'heading', level: 1, text: 'Qiqqa Annotation Report' },
            ...docs.flatMap((d) => [
              { kind: 'heading' as const, level: 2, text: `${d.title} (${d.year ?? 'n.d.'})` },
              {
                kind: 'paragraph' as const,
                text: `${d.authors_display} — ${d.venue} (@${d.citekey}) · Stage: ${d.reading_stage}`,
                italic: true,
              },
              {
                kind: 'quote' as const,
                text: (state.marginNotes[d.id] ?? [d.abstract_text]).join(' | '),
              },
            ]),
          ];
          saveWordDocToStorage(state.wordDoc);
          openToolMdiTab('word');
          setToast('Sent Annotation Report into built-in Word (.docx) editor.');
        }
      );
      break;
    case 'crosssearch':
      renderCrossLibrarySearchView(
        container,
        state.crossSearchQuery,
        state.groundedHits,
        state.groundedExcerpts,
        state.docs,
        (q) => {
          state.crossSearchQuery = q;
          state.searchQuery = q;
          void runGroundedSearchQa(true);
        },
        (docId) => openDocInReader(docId)
      );
      break;
    case 'journals':
      renderJournalAlertsTab(container, {
        docs: state.docs,
        ezProxyPrefix: state.qConfig.ezProxyPrefix,
        onAddWorkToLibrary: (work) => void importCrossrefJournalWork(work),
        onOpenExistingDoc: (docId) => openDocInReader(docId),
        onToast: setToast,
        onBadgeChanged: () => renderWorkspace(),
      });
      break;
    case 'matrix':
      renderSynthesisMatrixTab(container, {
        docs: state.docs,
        getExtra: getDocExtra,
        onOpenDoc: (docId) => openDocInReader(docId),
        onSplitDocBesideMatrix: (docId) => {
          const mTab = state.dockLayout.tabs.find((x) => x.kind === 'matrix');
          if (mTab) mTab.location = 'top-right';
          openDocInReader(docId, undefined, 'top-left');
          if (mTab) state.dockLayout.activeTabByGroup['top-right'] = mTab.id;
          renderWorkspace();
          setToast('Split PDF Reader (Left) | Synthesis Matrix (Right)');
        },
        onSendToIronCalc: (title, rows) => sendMatrixToIronCalcTab(title, rows),
        onInsertIntoWord: (title, headers, rows, citekeys) => {
          state.wordDoc.blocks.push(
            { kind: 'heading', level: 2, text: title },
            { kind: 'table', rows: [headers, ...rows] }
          );
          saveWordDocToStorage(state.wordDoc);
          if (citekeys.length > 0) {
            state.manuscriptBody += `\n\n// Literature Synthesis Matrix (${citekeys.map((k) => `@${k}`).join(' ')})`;
          }
          openToolMdiTab('word', 'Word (.docx)', 'word', 'top-right');
          setToast(`Inserted ${rows.length}-paper Literature Matrix table into Word (.docx).`);
        },
        onToast: setToast,
      });
      break;
    case 'discourse':
      renderDiscourseLedgerTab(container, {
        docs: state.docs,
        getExtra: getDocExtra,
        onOpenDoc: (docId) => openDocInReader(docId),
        onSendOutlineToWord: (markdownOutline, citekeys) => {
          state.wordDoc.blocks.push({
            kind: 'heading',
            level: 2,
            text: 'Questions–Claims–Evidence (QCE) Argument Outline',
          });
          for (const line of markdownOutline.split('\n').filter(Boolean)) {
            if (line.startsWith('### ')) {
              state.wordDoc.blocks.push({ kind: 'heading', level: 3, text: line.slice(4) });
            } else if (line.startsWith('- ')) {
              state.wordDoc.blocks.push({ kind: 'bullet', text: line.slice(2) });
            } else {
              state.wordDoc.blocks.push({ kind: 'paragraph', text: line.replace(/\*\*/g, '') });
            }
          }
          saveWordDocToStorage(state.wordDoc);
          if (citekeys.length > 0) {
            state.manuscriptBody += `\n\n${markdownOutline}`;
          }
          openToolMdiTab('word', 'Word (.docx)', 'word', 'top-right');
          setToast('Sent Discourse QCE Argument Outline into built-in Word (.docx).');
        },
        onToast: setToast,
      });
      break;
    case 'word':
      renderWordTabView(container);
      break;
    case 'sheet':
      renderSheetTabView(container);
      break;
    case 'workspace':
      renderSplitStudioView(container);
      break;
    case 'ink':
      renderInkView(container);
      break;
    case 'notes':
      renderNotesView(container);
      break;
    case 'srs':
      renderSrsView(container);
      break;
    case 'review':
      renderReviewView(container);
      break;
    case 'publish':
      renderPublishView(container);
      break;
    case 'manual':
      renderQiqqaManualView(container, manualViewState, () => renderWorkspace());
      break;
    case 'settings':
      renderQiqqaConfigTab(container);
      break;
    case 'shelf3d': {
      const sub = pendingShelf3dSub;
      pendingShelf3dSub = undefined;
      mountSuite(container, 'shelf3d', (m) =>
        m.renderShelf3dAndCitationGalaxyTab(container, buildShelf3dCtx(), sub)
      );
      break;
    }
    case 'cpu_ai': {
      const items: DocPassageInput[] = state.docs.map((doc) => {
        const ex = getDocExtra(doc);
        const ocrTextByPage: Record<number, string> = {};
        for (const [pgStr, pData] of Object.entries(ex.ocrPages ?? {})) {
          const pg = Number(pgStr);
          if (pg > 0 && pData?.text) ocrTextByPage[pg] = pData.text;
        }
        return {
          doc,
          highlights: (ex.highlights ?? []).map((h) => ({
            page: h.page,
            text: h.text,
            semanticLabel: h.semanticLabel,
            comment: h.comment,
          })),
          ocrTextByPage,
        };
      });
      mountSuite(container, 'cpu', (cpuMod) => cpuMod.renderCpuSemanticLlmLabTab(container, {
        items,
        onOpenDocAtPage: (docId, page) => openDocInReader(docId, page),
        onSendToNotes: (markdown, title) => {
          appendQuickCaptureToVaultLazy(`# ${title}\n\n${markdown}`, 'fleeting_note');
          state.noteMarkdown += `\n\n## ${title}\n${markdown}`;
          scheduleNoteSave();
          recordResearchActivityPulse(2);
          setToast(`Added "${title}" to your notes.`);
        },
        onSendToMatrix: (docId, slot, text) => {
          setSynthesisCellValue(docId, slot, text, true);
          recordResearchActivityPulse(1);
          setToast(`Pinned "${slot}" finding into Literature Synthesis Matrix.`);
        },
        onCreateFlashcard: (doc, front, back) => {
          void createFlashcardFromExcerpt(doc, front, back);
          recordResearchActivityPulse(1);
        },
        onAddMissingRef: (ref) => {
          const yr = ref.year ?? null;
          const firstSurname =
            (ref.authors.split(',')[0] ?? 'anon')
              .trim()
              .split(/\s+/)
              .pop()
              ?.toLowerCase()
              .replace(/[^a-z0-9]/g, '') || 'anon';
          void importCrossrefJournalWork({
            doi: ref.doi || '',
            title: ref.titleGuess || ref.raw,
            authors: (ref.authors || '').split(',').map((s) => s.trim()).filter(Boolean),
            authors_display: ref.authors || '',
            venue: '',
            issns: [],
            published_date: yr ? String(yr) : '',
            year: yr,
            work_type: 'journal-article',
            cited_by_count: 0,
            abstract_text: '',
            url: ref.doi ? `https://doi.org/${ref.doi}` : '',
            citekey: `${firstSurname}${yr ?? 'nd'}`,
            bibtex: '',
          });
        },
        onToast: setToast,
      }));
      break;
    }
    case 'knowledge_suite': {
      const sub = pendingKnowledgeSub;
      pendingKnowledgeSub = undefined;
      if (sub) {
        delete container.dataset.fksLastInitSuite;
      }
      mountSuite(container, 'knowledge', (km) => km.renderKnowledgeProductivitySuiteTab(
        container,
        {
          docs: state.docs,
          srsCards: state.srsCards,
          getDocHighlights: (docId) => {
            const d = state.docs.find((x) => x.id === docId);
            if (!d) return [];
            return (getDocExtra(d).highlights ?? []).map((h) => ({
              page: h.page,
              text: h.text,
              color: h.color,
              semanticLabel: h.semanticLabel,
              comment: h.comment,
            }));
          },
          onOpenDoc: (docId, page) => openDocInReader(docId, page),
          onMutateSrsCards: (cards) => {
            state.srsCards = cards;
            recordResearchActivityPulse(1);
          },
          onToast: setToast,
        },
        sub
      ));
      break;
    }
    case 'office_stats': {
      const sub = pendingOfficeSub;
      pendingOfficeSub = undefined;
      mountSuite(container, 'office', (om) => om.renderAcademicOfficeAndStatsLabTab(
        container,
        {
          docs: state.docs,
          onOpenDoc: (docId, page) => openDocInReader(docId, page),
          onExportToMainWord: (blocks) => {
            for (const b of blocks) {
              if (b.heading) {
                state.wordDoc.blocks.push({ kind: 'heading', level: 2, text: b.heading });
              }
              if (b.body) {
                state.wordDoc.blocks.push({ kind: 'paragraph', text: b.body });
              }
            }
            saveWordDocToStorage(state.wordDoc);
            recordResearchActivityPulse(2);
            openToolMdiTab('word', 'Word (.docx)', 'word', 'top-right');
            setToast('Exported Academic Writer Pro manuscript blocks into Main Word (.docx).');
          },
          onToast: setToast,
        },
        sub
      ));
      break;
    }
    case 'open_discovery':
    case 'submission_desk':
      mountLazyV11Tab(container, tab.kind);
      break;
  }
}

function renderQiqqaStartTab(container: HTMLElement) {
  const unscreened = state.screeningPool.filter((x) => x.decision === 0).length;
  const wordCount =
    state.noteMarkdown.split(/\s+/).filter(Boolean).length +
    state.manuscriptBody.split(/\s+/).filter(Boolean).length;
  renderQiqqaStartPage(container, {
    sState: state.startPage,
    isNovice: state.qConfig.isNovice,
    experienceModeChosen: hasChosenExperienceMode(),
    touchMode: state.touchMode,
    libraries: state.libraries,
    activeLibraryId: state.activeLibraryId,
    docs: state.docs,
    dueCardsCount: state.srsCards.length,
    unscreenedCount: unscreened,
    getDocExtra,
    totalWordsWritten: wordCount,
    onRerender: () => renderWorkspace(),
    onToggleNovice: () => {
      state.qConfig.isNovice = !state.qConfig.isNovice;
      setToast(
        state.qConfig.isNovice
          ? 'Switched to Classic Qiqqa Novice Mode'
          : 'Switched to Classic Qiqqa Expert Mode'
      );
      renderApp();
    },
    onToggleTouchMode: () => {
      state.touchMode = !state.touchMode;
      state.inkPenOnly = state.touchMode;
      renderApp();
    },
    onCrossLibrarySearch: (q) => {
      state.crossSearchQuery = q;
      state.searchQuery = q;
      openToolMdiTab('crosssearch', `Search: ${q.slice(0, 22)}`, 'search');
      void runGroundedSearchQa(true);
    },
    onRunGroundedQa: (q) => {
      state.crossSearchQuery = q;
      state.searchQuery = q;
      openToolMdiTab('crosssearch', `Q&A: ${q.slice(0, 22)}`, 'sparkles');
      void runGroundedSearchQa(true);
    },
    onOpenLibraryTab: (libId) => {
      if (libId !== state.activeLibraryId) {
        state.activeLibraryId = libId;
        if (isTauriRuntime()) void hydrateFromNativeDesktop(false, libId);
      }
      openToolMdiTab('library');
    },
    onCreateLocalLibrary: () => void handleCreateLibrary(),
    onCreateIntranetLibrary: () => openIntranetSyncAndBundleDialog(),
    onSyncLibraries: () => void handleRunCloudSync(),
    onEditLibrary: (lib) => {
      const next = window.prompt('Rename Library:', lib.title);
      if (next?.trim()) {
        lib.title = next.trim();
        renderApp();
      }
    },
    onDeleteLibrary: (lib) => {
      if (state.libraries.length <= 1) {
        setToast('Cannot delete the last remaining library');
        return;
      }
      state.libraries = state.libraries.filter((x) => x.id !== lib.id);
      state.activeLibraryId = state.libraries[0].id;
      renderApp();
    },
    onImportQiqqa: () => void handleImportQiqqa(),
    onImportZotero: () => void handleImportZotero(),
    onAddFiles: () => void handleAddFiles(),
    onOpenInCite: () => openToolMdiTab('incite', 'Qiqqa InCite', 'quote'),
    onOpenExpedition: () => {
      void refreshExpeditionFromRust(state.expeditionState.numThemes);
      openToolMdiTab('expedition', 'Expedition', 'expedition');
    },
    onOpenBrainstorm: () => openToolMdiTab('canvas', 'Brainstorm', 'brainstorm'),
    onOpenWebBrowser: () => openToolMdiTab('web', 'Web Browser', 'globe'),
    onOpenConfig: () => openToolMdiTab('settings', 'Configuration (Shift-F1)', 'settings'),
    onOpenBackgroundActivities: () => {
      setToast(
        `Background Daemons: OCR ${state.qConfig.ocrPaused ? 'Paused' : 'Active'} · Watch Folders (${state.watchFolders.length}) · ${state.daemonStatus.browserCapture}`
      );
    },
    onConvertDocxToPdf: () => openToolMdiTab('publish', 'Typst & DOCX Publisher', 'pdf'),
    onBackupRestore: () => openUnifiedVaultNow(),
    onOpenManualTab: () => openToolMdiTab('manual', 'The Qiqqa Manual', 'book'),
    onOpenAbout: () => {
      openStudioModal({
        id: 'folio-about-dialog',
        title: 'About Folio Studio v1.1.0',
        width: '560px',
        render: (body) => {
          body.innerHTML = `
            <p style="margin:0 0 8px;">Folio Studio is a local-first reference manager and reading workspace that keeps Classic Qiqqa's layout and shortcuts (F1 Home, Shift+F1 Configuration). It runs on your computer, needs no account and sends no telemetry.</p>
            <ul style="margin:0 0 8px;padding-left:18px;line-height:1.5;">
              <li>Library, PDF/EPUB reader with annotations, InCite, Sniffer, Expedition, Brainstorm and Pivot.</li>
              <li>On-device search over your PDFs (keyword ranking plus hashed vectors) and an optional bridge to a local Ollama or llama.cpp model.</li>
              <li>Journal watch for ABDC A*/A and Nature/Science titles. New articles are fetched from Crossref when you sync; filtering then runs offline.</li>
              <li>v1.1: Submission Desk, Open Discovery (OpenAlex, Semantic Scholar, arXiv, PubMed), unified backup and restore, and customizable toolbars, shortcuts and layouts.</li>
              <li>Obsidian-style notes, Notion-style databases, spaced-repetition flashcards, Writer/Calc and a PRISMA 2020 flow diagram.</li>
            </ul>
            <p style="margin:0;color:var(--q-muted);font-size:12px;">Licensed MIT OR Apache-2.0. Optional model packs show their own licence before download.</p>`;
        },
      });
    },
    onOpenWordEditor: () => openToolMdiTab('word'),
    onOpenExcelSheet: () => openToolMdiTab('sheet'),
    onOpenStylusInk: () => openToolMdiTab('ink'),
    onOpenNotes: () => openToolMdiTab('notes'),
    onOpenFsrs: () => openToolMdiTab('srs'),
    onOpenSystematicReview: () => {
      state.reviewSubtab = 'elas';
      void refreshReviewTabFromRust();
      openToolMdiTab('review', 'Systematic Review (ELAS)', 'review');
    },
    onOpenSplitWorkspace: () => openToolMdiTab('workspace'),
    onOpenJournalsTab: () => openToolMdiTab('journals', 'ABDC & Nature/Science Pool', 'journal'),
    onOpenSynthesisMatrix: () => openToolMdiTab('matrix', 'Synthesis Matrix', 'matrix'),
    onOpenDiscourseLedger: () => openToolMdiTab('discourse', 'Discourse QCE Ledger', 'discourse'),
    onOpenBibLinter: () => openBibtexLinterNow(),
    onOpenAppearanceDrawer: () => openQuickAppearanceDrawerNow(),
    onOpenCommandPalette: () => openUniversalCommandPaletteNow(),
    onOpenShelf3dTab: (sub) => openShelf3dSuiteNow(sub),
    onOpenCpuAiTab: () => openCpuAiLabNow(),
    onOpenKnowledgeSuiteTab: (sub) => openKnowledgeSuiteNow(sub),
    onOpenOfficeStatsTab: (sub) => openOfficeStatsLabNow(sub),
    onOpenFeatureAtlas: () => openFeatureAtlasNow(),
    onOpenQuickCapture: () => openQuickCaptureNow(),
    onMountHome3dShelf: (hostEl) =>
      mountSuite(hostEl, 'shelf3d', (m) => m.renderHome3dCoverFlowStrip(hostEl, buildShelf3dCtx())),
    onAddJournalWorkToLibrary: (work) => void importCrossrefJournalWork(work),
    onAppendQuoteToNotes: (quoteText, author) => {
      state.noteMarkdown += `\n\n> “${quoteText}”\n> — **${author}**`;
      scheduleNoteSave();
      setToast(`Added the quote by ${author} to your notes.`);
    },
    onOpenDocTab: (docId) => openDocInReader(docId),
    onOpenDocSplitRight: (docId) => openDocInReader(docId, undefined, 'top-right'),
    onToast: setToast,
  });
  mountFirstRunModeChoice(container);
}

function renderQiqqaLibraryTab(container: HTMLElement) {
  const activeLib = state.libraries.find((l) => l.id === state.activeLibraryId);
  renderQiqqaLibraryScreen(container, {
    isNovice: state.qConfig.isNovice,
    activeLibrary: activeLib,
    allDocs: state.docs,
    selectedDocId: state.selectedDocId,
    searchQuery: state.searchQuery,
    filters: state.libFilters,
    themes: state.liveExpedition?.themes,
    groundedDrawerOpen: state.groundedDrawerOpen,
    groundedExcerpts: state.groundedExcerpts,
    marginNotes: state.marginNotes,
    getExtra: getDocExtra,

    onRerender: () => renderWorkspace(),
    onSearchChange: (q) => {
      state.searchQuery = q;
      if (!q) state.groundedDrawerOpen = false;
      renderWorkspace();
    },
    onRunGroundedQa: (q) => {
      if (q !== undefined) state.searchQuery = q;
      void runGroundedSearchQa(false);
    },
    onCloseQa: () => {
      state.groundedDrawerOpen = false;
      renderWorkspace();
    },
    onSelectDoc: (docId, silent) => {
      state.selectedDocId = docId;
      if (!silent) renderWorkspace();
    },
    onOpenDocTab: (docId, page) => openDocInReader(docId, page),
    onMutateDoc: (doc, addTags) => void persistDocMutation(doc, addTags),

    onAddFiles: () => void handleAddFiles(),
    onAddFolder: () => void handleAddWatchFolder(false),
    onAddWatchFolder: () => void handleAddWatchFolder(true),
    onAddVanilla: () => void handleCreateVanilla(),
    onImportThirdParty: () => void handleImportBibRis(),
    onCopyAnotherLibrary: () => openIntranetSyncAndBundleDialog(),
    onSyncLibrary: () => void handleRunCloudSync(),
    onScanWatchFolders: () => void handleScanWatchFolders(),
    onOpenSyncDetails: () => openIntranetSyncAndBundleDialog(),
    onEditLibrary: () => {
      if (!activeLib) return;
      const next = window.prompt('Edit Library Title:', activeLib.title);
      if (next?.trim()) {
        activeLib.title = next.trim();
        renderApp();
      }
    },
    onDeleteLibrary: () =>
      setToast('Use Home (F1) -> Library Banner -> Delete to remove non-active libraries'),
    onOpenSniffer: (doc) => openSnifferForDoc(doc ?? getSelectedDoc()),
    onOpenAnnotationReportModal: (docs) =>
      openAnnotationReportOptionsModal(
        docs,
        (filtered, cfg) => {
          state.annReportDocs = filtered;
          state.annReportCfg = cfg;
          openToolMdiTab('annreport', 'Annotation Report', 'report');
        },
        getDocExtra
      ),
    onOpenExpedition: (doc) => {
      if (doc) state.expeditionState.selectedDocId = doc.id;
      void refreshExpeditionFromRust(state.expeditionState.numThemes);
      openToolMdiTab('expedition', 'Expedition', 'expedition');
    },
    onOpenBrainstorm: (docs) => {
      if (docs && docs.length > 0) dropDocsIntoBrainstorm(docs);
      openToolMdiTab('canvas', 'Brainstorm', 'brainstorm');
    },
    onOpenPivot: () => openToolMdiTab('pivot', 'Pivot Table', 'pivot'),
    onOpenCitationGraph: () => {
      state.reviewSubtab = 'citations';
      void refreshReviewTabFromRust();
      openToolMdiTab('review', 'Citation Network', 'citations');
    },
    onOpenSystematicReview: () => {
      state.reviewSubtab = 'elas';
      void refreshReviewTabFromRust();
      openToolMdiTab('review', 'Systematic Review (ELAS)', 'review');
    },
    onFindReferences: () => void handleEnrichDoi(getSelectedDoc()),
    onOpenDuplicateChecker: async () => {
      await handleRunDuplicateAudit();
      openToolMdiTab('duplicates', 'Find Duplicates', 'duplicate');
    },
    onExportBibtex: () => void handleExportBibOrRis('bib'),
    onExportRis: () => void handleExportBibOrRis('ris'),
    onExportWordDocx: () => {
      state.wordDoc = createDefaultWordDocument(state.docs);
      saveWordDocToStorage(state.wordDoc);
      openToolMdiTab('word');
    },
    onExportCitationMatrixExcel: () => {
      state.workbook = createDefaultSpreadsheet(state.docs);
      saveWorkbookToStorage(state.workbook);
      openToolMdiTab('sheet');
    },
    onExportAnnotationsJson: () => void handleGenerateAnnotationReport(),
    onExportBundleLibrary: () => exportBundleLibraryNow(),
    onOpenManualTab: () => openToolMdiTab('manual', 'The Qiqqa Manual', 'book'),
    onOpenSynthesisMatrix: () => openToolMdiTab('matrix', 'Synthesis Matrix', 'matrix'),
    onOpenDiscourseLedger: () => openToolMdiTab('discourse', 'Discourse QCE Ledger', 'discourse'),
    onOpenBibLinter: () => openBibtexLinterNow(),
    onOpenJournalsTab: () => openToolMdiTab('journals', 'ABDC & Nature/Science Pool', 'journal'),
    onOpenShelf3dTab: () => openShelf3dSuiteNow('shelf3d'),
    onOpenCpuAiTab: () => openCpuAiLabNow(),
    onOpenKnowledgeSuiteTab: (sub) => openKnowledgeSuiteNow(sub),
    onImportParsedRecords: (items) => void importParsedBibRecordsToLibrary(items),
    onRefreshAutoTags: () => void refreshExpeditionFromRust(state.expeditionState.numThemes),
    onOpenAutoTagListsModal: () =>
      openAutoTagBlackWhiteListModal(state.autoTagRules, (next) => {
        state.autoTagRules = next;
        void refreshExpeditionFromRust(state.expeditionState.numThemes);
      }),
    onAttachFileToVanilla: (doc) => void attachPdfOrEpubToVanilla(doc),
    onAutoFindBibtex: (doc) => void handleEnrichDoi(doc),
    onToast: setToast,

    catalogActions: {
      onOpen: (doc) => openDocInReader(doc.id),
      onOpenInAnotherTab: (doc) => cloneDocTab(doc.id, 'top-left'),
      onOpenSplitRight: (doc) => openDocInReader(doc.id, undefined, 'top-right'),
      onOpenFloating: (doc) => void popOutDocFloating(doc, 1),
      onViewAnnotations: (doc) =>
        openAnnotationReportOptionsModal(
          [doc],
          (filtered, cfg) => {
            state.annReportDocs = filtered;
            state.annReportCfg = cfg;
            openToolMdiTab('annreport', 'Annotation Report', 'report');
          },
          getDocExtra
        ),
      onExploreBrainstorm: (doc) => {
        dropDocsIntoBrainstorm([doc]);
        openToolMdiTab('canvas', 'Brainstorm', 'brainstorm');
      },
      onExploreExpedition: (doc) => {
        state.expeditionState.selectedDocId = doc.id;
        void refreshExpeditionFromRust(state.expeditionState.numThemes);
        openToolMdiTab('expedition', 'Expedition', 'expedition');
      },
      onExplorePivot: () => openToolMdiTab('pivot', 'Pivot Table', 'pivot'),
      onCiteWordParen: (doc) => {
        const formatted = `(${doc.authors_display.split(',')[0]}, ${doc.year ?? 'n.d.'})`;
        insertCitationIntoManuscriptAndWord(formatted, [doc.citekey]);
      },
      onCiteWordAuthorYear: (doc) => {
        const formatted = `${doc.authors_display.split(',')[0]} (${doc.year ?? 'n.d.'})`;
        insertCitationIntoManuscriptAndWord(formatted, [doc.citekey]);
      },
      onCopySnippet: (doc) => {
        const snippet = `${doc.authors_display} (${doc.year ?? 'n.d.'}). ${doc.title}. ${doc.venue}.`;
        navigator.clipboard?.writeText(snippet).catch(() => {});
        setToast(`Copied formatted reference snippet for @${doc.citekey}`);
      },
      onCopyBibtexKey: (doc) => {
        navigator.clipboard?.writeText(doc.citekey).catch(() => {});
        setToast(`Copied BibTeX key "${doc.citekey}"`);
      },
      onCopyQiqqaUri: (doc) => {
        const uri = `qiqqa://library/${state.activeLibraryId}/doc/${doc.id}`;
        navigator.clipboard?.writeText(uri).catch(() => {});
        setToast(`Copied ${uri}`);
      },
      onReindexOcr: (doc) => {
        openDocInReader(doc.id);
        setTimeout(() => {
          const btn =
            (document.getElementById('pr-banner-ocr-page') as HTMLButtonElement | null) ||
            (document.getElementById('pr-btn-ocr') as HTMLButtonElement | null);
          btn?.click();
        }, 400);
      },
      onCreateFsrsCard: (doc) => {
        void createFlashcardFromExcerpt(
          doc,
          `Core finding of ${doc.title} (@${doc.citekey})?`,
          doc.abstract_text.slice(0, 260)
        );
      },
      onDelete: async (doc) => {
        if (isTauriRuntime() && state.usingNativeVaultDocs) {
          const del = await desktopStep('soft_delete_document', { docId: doc.id }, 'delete the record', setToast);
          if (!del.ok) return;
          await hydrateFromNativeDesktop(true);
        } else {
          state.docs = state.docs.filter((d) => d.id !== doc.id);
        }
        setToast(`Deleted "${doc.title.slice(0, 32)}" from the library.`);
        renderApp();
      },
    },
  });
}

// ============================================================================
// 2. Classic Qiqqa PDF & EPUB Reading Control (`PDFReadingControl.xaml`)
// ============================================================================

function renderQiqqaReaderTab(container: HTMLElement, tab: DockTab) {
  const doc = state.docs.find((d) => d.id === tab.docId) ?? getSelectedDoc();
  if (!doc) return;
  if (!state.readerStateByTab[tab.id]) {
    state.readerStateByTab[tab.id] = createDefaultPdfReaderTabState(state.qConfig.isNovice);
    state.readerStateByTab[tab.id].page = state.pdfPageByDoc[doc.id] || 1;
  }
  const rs = state.readerStateByTab[tab.id];

  renderQiqqaReaderView(container, {
    doc,
    allDocs: state.docs,
    rState: rs,
    themes: state.liveExpedition?.themes,
    citationNet: state.liveCitationNet,
    marginNotes: state.marginNotes,
    ttsPlaying: state.ttsPlaying,
    getExtra: getDocExtra,

    onRerender: () => {
      state.pdfPageByDoc[doc.id] = rs.page;
      renderWorkspace();
    },
    onMutateDoc: (d, addTags) => void persistDocMutation(d, addTags),
    onSaveHighlight: (d, quote, colorHex, loc) => saveHighlightAndNote(d, quote, colorHex, loc),
    onCreateFlashcard: (d, front, back) => void createFlashcardFromExcerpt(d, front, back),
    onClipToNote: (d, passage, loc) => {
      state.noteMarkdown += `\n\n> "${passage}"\n> — [[${d.citekey}]] (${loc})`;
      scheduleNoteSave();
      appendQuickCaptureToVaultLazy(`> [!evidence] Excerpt from [[@${d.citekey}]] (${loc})\n> "${passage}"`, 'fleeting_note');
      recordResearchActivityPulse(1);
      setToast(`Clipped excerpt with [[@${d.citekey}]] link into Obsidian Vault & Notes`);
      openToolMdiTab('notes', undefined, 'notes', 'top-right');
    },
    onOpenSpeedRead: (txt, title) => openSpeedReadModal(txt, title),
    onToggleReadAloud: (d, fullTxt) => void toggleKokoroReadAloud(d, fullTxt),
    onAttachFileToVanilla: (d) => void attachPdfOrEpubToVanilla(d),
    onMarkOcrComplete: async (d, ocrTxt) => {
      d.ocr_status = 'ocr_done';
      saveDocExtrasToStorage();
      if (isTauriRuntime() && state.usingNativeVaultDocs) {
        await invokeDesktopReporting('mark_document_ocr_complete', {
          docId: d.id,
          extractedText: ocrTxt,
        }, setToast);
      }
      const sb = document.getElementById('sb-ocr-item');
      if (sb) {
        sb.innerHTML = `OCR/Text: <strong>${escapeHtml(computeOcrStatusSummary())}</strong>`;
      }
    },
    onOpenSniffer: (d, initialQuery) => openSnifferForDoc(d, initialQuery),
    onAutoFindBibtex: (d) => void handleEnrichDoi(d),
    onOpenWebSearch: (query, engine) => {
      state.webState.searchQuery = query;
      if (engine) state.webState.activeTabId = engine;
      openToolMdiTab('web', 'Web Browser', 'globe');
    },
    onSearchLibrary: (query) => {
      state.searchQuery = query;
      openToolMdiTab('library');
    },
    onOpenParentLibrary: () => openToolMdiTab('library'),
    onOpenExpedition: (d) => {
      state.expeditionState.selectedDocId = d.id;
      void refreshExpeditionFromRust(state.expeditionState.numThemes);
      openToolMdiTab('expedition', 'Expedition', 'expedition');
    },
    onOpenBrainstorm: (d) => {
      dropDocsIntoBrainstorm([d]);
      openToolMdiTab('canvas', 'Brainstorm', 'brainstorm');
    },
    onOpenAnnotationReport: (d) =>
      openAnnotationReportOptionsModal(
        [d],
        (filtered, cfg) => {
          state.annReportDocs = filtered;
          state.annReportCfg = cfg;
          openToolMdiTab('annreport', 'Annotation Report', 'report');
        },
        getDocExtra
      ),
    onCloneDocTab: (d) => cloneDocTab(d.id, 'top-right'),
    onOpenSameDocRefsSplit: (d) => void handleOpenDocRefsSplit(d.id),
    onSplitWithTool: (target) => {
      rs.leftCollapsed = true;
      rs.rightCollapsed = true;
      rs.fitMode = 'width';
      if (target === 'quarters') {
        openToolMdiTab('word', undefined, 'word', 'top-right');
        openToolMdiTab('notes', undefined, 'notes', 'bottom-left');
        openToolMdiTab('sheet', undefined, 'sheet', 'bottom-right');
        setToast('Opened 2×2 Quarters Split Workspace (PDF + Word + Notes + Excel).');
      } else {
        openToolMdiTab(target, undefined, undefined, 'top-right');
        setToast(`Opened side-by-side split with ${target.toUpperCase()}.`);
      }
    },
    onPopOutFloating: (d, page) => void popOutDocFloating(d, page),
    onPopOutPortal: (d, page) => void popOutPortalWindow(d, page),
    onOpenOtherDoc: (docId) => openDocInReader(docId),
    onLinkTwoDocs: (fromId, toId) => {
      if (!isTauriRuntime()) {
        setToast('Not linked: saving links between documents needs the desktop app');
        return;
      }
      void invokeDesktopOrThrow('add_manual_citation_edge', {
        libraryId: state.activeLibraryId,
        citingKey: `local:${fromId}`,
        citedKey: `local:${toId}`,
      })
        .then(() => setToast('Linked the two documents in the citation graph'))
        .catch((err) => setToast(`Could not link the documents: ${String(err)}`));
    },
    onCiteInWord: (d, narrative) => {
      const formatted = narrative
        ? `${d.authors_display.split(',')[0]} (${d.year ?? 'n.d.'})`
        : `(${d.authors_display.split(',')[0]}, ${d.year ?? 'n.d.'})`;
      insertCitationIntoManuscriptAndWord(formatted, [d.citekey]);
    },
    onSendTableToExcel: (d, lines) =>
      sendMatrixToIronCalcTab(`Table Snapshot (@${d.citekey})`, lines),
    onSendToObsidianLitNote: (d) => {
      const hls = (getDocExtra(d).highlights ?? []).map((h) => ({
        page: h.page,
        text: h.text,
        semanticLabel: h.semanticLabel,
        comment: h.comment,
      }));
      void withSuite('knowledge', (k) => {
        const created = k.createOrUpdateLiteratureNoteForDoc(d, hls);
        recordResearchActivityPulse(2);
        openKnowledgeSuiteNow('obsidian', 'top-right');
        setToast(`Synced "${created.title}" into Obsidian Vault (${hls.length} highlights).`);
      });
    },
    onGenerateAnkiFromHighlights: (d) => {
      const hls = (getDocExtra(d).highlights ?? []).map((h) => ({
        page: h.page,
        text: h.text,
        semanticLabel: h.semanticLabel,
        comment: h.comment,
      }));
      void withSuite('knowledge', (k) => {
        const newCards = k.autoGenerateAnkiDeckFromDocHighlights(d, hls);
        for (const c of newCards) {
          if (!state.srsCards.some((x) => x.id === c.id)) state.srsCards.push(c);
        }
        recordResearchActivityPulse(2);
        openKnowledgeSuiteNow('anki', 'top-right');
        setToast(`Created ${newCards.length} flashcard${newCards.length === 1 ? '' : 's'} from @${d.citekey}.`);
      });
    },
    onToast: setToast,
  });
}

function renderQiqqaInCiteTab(container: HTMLElement) {
  const wordPlainText = state.wordDoc.blocks
    .map((b) => ('text' in b ? b.text : b.rows.flat().join(' ')))
    .join('\n');
  renderQiqqaInCiteView(container, {
    iState: state.inCiteState,
    activeLibrary: state.libraries.find((l) => l.id === state.activeLibraryId),
    libraries: state.libraries,
    docs: state.docs,
    cslStyle: state.cslStyle,
    manuscriptContextText: `${wordPlainText}\n${state.manuscriptBody}`,
    rustBibLines: state.rustCslBibLines,
    marginNotes: state.marginNotes,
    getExtra: getDocExtra,

    onRerender: () => renderWorkspace(),
    onChangeCslStyle: (st) => {
      state.cslStyle = st;
      void refreshRustCslBibliography();
      renderWorkspace();
    },
    onSwitchLibrary: (libId) => {
      state.activeLibraryId = libId;
      if (isTauriRuntime()) void hydrateFromNativeDesktop(false, libId);
      else renderApp();
    },
    onInsertCitationIntoWord: (formatted, keys) =>
      insertCitationIntoManuscriptAndWord(formatted, keys),
    onAppendBibliographyToWord: () => {
      void refreshRustCslBibliography();
      const bibLines =
        state.rustCslBibLines.length > 0
          ? state.rustCslBibLines
          : state.docs.map(
              (d) => `${d.authors_display} (${d.year ?? 'n.d.'}). ${d.title}. ${d.venue}.`
            );
      state.wordDoc.blocks.push({ kind: 'heading', level: 2, text: 'References' });
      for (const line of bibLines) {
        state.wordDoc.blocks.push({ kind: 'paragraph', text: line });
      }
      saveWordDocToStorage(state.wordDoc);
      openToolMdiTab('word', undefined, 'word', 'top-right');
      setToast(`Appended ${bibLines.length} formatted CSL references into built-in Word (.docx).`);
    },
    onReformatManuscript: () => {
      // Qiqqa Manual Ch. 9 "Wave the Magic Wand": format {CiteKey} placeholders while keeping [@CiteKey] tokens intact for re-styling!
      let replacedCount = 0;
      const citedDocIndices = new Set<number>();
      for (const blk of state.wordDoc.blocks) {
        if ('text' in blk) {
          blk.text = blk.text.replace(/\{@?([a-zA-Z0-9_:-]+)\}/g, (full, key) => {
            const docIdx = state.docs.findIndex(
              (d) => d.citekey.toLowerCase() === String(key).toLowerCase()
            );
            if (docIdx < 0) return full;
            replacedCount += 1;
            citedDocIndices.add(docIdx);
            const d = state.docs[docIdx];
            const formatted =
              state.cslStyle === 'ieee' || state.cslStyle === 'nature'
                ? `[${docIdx + 1}]`
                : `(${(d.authors_display.split(/[,;]/)[0] || d.citekey).trim()}, ${d.year ?? 'n.d.'})`;
            return `${formatted} [@${d.citekey}]`;
          });
          // Also re-style any previously inserted `(Author, Year) [@citekey]` or `[1] [@citekey]` clusters!
          blk.text = blk.text.replace(
            /(?:\([^)\n]+\)|\[[0-9,\s–-]+\])\s*\[@([a-zA-Z0-9_:-]+)\]/g,
            (full, key) => {
              const docIdx = state.docs.findIndex(
                (d) => d.citekey.toLowerCase() === String(key).toLowerCase()
              );
              if (docIdx < 0) return full;
              citedDocIndices.add(docIdx);
              const d = state.docs[docIdx];
              const formatted =
                state.cslStyle === 'ieee' || state.cslStyle === 'nature'
                  ? `[${docIdx + 1}]`
                  : `(${(d.authors_display.split(/[,;]/)[0] || d.citekey).trim()}, ${d.year ?? 'n.d.'})`;
              return `${formatted} [@${d.citekey}]`;
            }
          );
        }
      }
      saveWordDocToStorage(state.wordDoc);
      void refreshRustCslBibliography();
      setToast(
        `Waved the Magic Wand (${state.cslStyle.toUpperCase()} CSL 1.0.2)${replacedCount > 0 ? ` — formatted ${replacedCount} {CiteKey} placeholder(s)` : ` — updated ${citedDocIndices.size} in-text citation(s)`}!`
      );
      renderWorkspace();
    },
    onFormatExternalDocx: () => void handleFormatExternalDocx(),
    onMigrateLegacyQiqqaDocx: () => void handleMigrateLegacyQiqqaDocx(),
    onOpenWordTab: () => openToolMdiTab('word', undefined, 'word', 'top-right'),
    onOpenTypstPublisher: () => openToolMdiTab('publish', 'Typst & DOCX Publisher', 'pdf'),
    onOpenPopupInCite: () =>
      openPopupInCiteModal(state.docs, state.cslStyle, (formatted, keys) =>
        insertCitationIntoManuscriptAndWord(formatted, keys)
      ),
    onOpenDocTab: (docId, page) => openDocInReader(docId, page),
    onMutateDoc: (doc, addTags) => void persistDocMutation(doc, addTags),
    onOpenSniffer: (doc) => openSnifferForDoc(doc),
    onAutoFindBibtex: (doc) => void handleEnrichDoi(doc),
    onOpenAnnotationReport: (doc) =>
      openAnnotationReportOptionsModal(
        [doc],
        (filtered, cfg) => {
          state.annReportDocs = filtered;
          state.annReportCfg = cfg;
          openToolMdiTab('annreport', 'Annotation Report', 'report');
        },
        getDocExtra
      ),
    onToast: setToast,
  });
}

function renderQiqqaExpeditionTab(container: HTMLElement) {
  renderQiqqaExpeditionView(container, {
    libraryTitle:
      state.libraries.find((l) => l.id === state.activeLibraryId)?.title ?? 'Research Library',
    docs: state.docs,
    expedition: state.liveExpedition,
    eState: state.expeditionState,
    autoTagRules: state.autoTagRules,
    marginNotes: state.marginNotes,
    getExtra: getDocExtra,

    onRerender: () => renderWorkspace(),
    onRefreshExpedition: (numThemes) => void refreshExpeditionFromRust(numThemes),
    onRefreshAutoTags: () => void refreshExpeditionFromRust(state.expeditionState.numThemes),
    onSaveAutoTagRules: (rules) => {
      state.autoTagRules = rules;
      void refreshExpeditionFromRust(state.expeditionState.numThemes);
    },
    onMutateDoc: (doc, addTags) => void persistDocMutation(doc, addTags),
    onOpenDocTab: (docId, page) => openDocInReader(docId, page),
    onOpenSniffer: (doc) => openSnifferForDoc(doc),
    onAutoFindBibtex: (doc) => void handleEnrichDoi(doc),
    onOpenAnnotationReport: (doc) =>
      openAnnotationReportOptionsModal([doc], (filtered, cfg) => {
        state.annReportDocs = filtered;
        state.annReportCfg = cfg;
        openToolMdiTab('annreport', 'Annotation Report', 'report');
      }),
    onShowTopicInBrainstorm: (_idx, label, docs) => {
      const hubId = `exp-hub-${Date.now()}`;
      state.canvasNodes.push({
        id: hubId,
        type: 'text',
        x: 160,
        y: 160,
        width: 220,
        height: 78,
        text: `Theme: ${label}`,
        kindTag: 'THEME',
        color: '#7c3aed',
      });
      docs.slice(0, 6).forEach((d, i) => {
        const angle = (i / Math.max(1, Math.min(6, docs.length))) * Math.PI * 2;
        const nid = `exp-doc-${Date.now()}-${i}`;
        state.canvasNodes.push({
          id: nid,
          type: 'text',
          x: Math.round(160 + Math.cos(angle) * 290),
          y: Math.round(160 + Math.sin(angle) * 210),
          width: 245,
          height: 92,
          text: `${d.title.slice(0, 48)}\n@${d.citekey}`,
          kindTag: 'PDF',
          color: '#1d4ed8',
        });
        state.canvasEdges.push({ id: `ee-${nid}`, fromNode: hubId, toNode: nid, label: 'theme' });
      });
      void persistCanvasToVault();
      openToolMdiTab('canvas', 'Brainstorm', 'brainstorm');
      setToast(`Projected Expedition theme "${label}" onto Brainstorm canvas`);
    },
    onToast: setToast,
  });
}

// ============================================================================
// 3. Vector Ink & Digital Paper (Multi-Notebook + Multi-Page + Undo/Redo + Width)
// ============================================================================

async function loadInkNotebookPage(notebookId: string, pageIndex: number) {
  state.activeNotebookId = notebookId;
  state.activeInkPage = Math.max(0, pageIndex);
  state.selectedStrokeIds.clear();
  state.inkUndoStack = [];
  state.inkRedoStack = [];
  if (isTauriRuntime()) {
    const strokes = await invokeDesktop<
      {
        id: string;
        layer_id: string;
        tool_kind: string;
        color_argb: number;
        base_width: number;
        audio_offset_ms: number | null;
        points: InkSample[];
      }[]
    >('list_notebook_page_strokes', {
      notebookId: state.activeNotebookId,
      pageIndex: state.activeInkPage,
    });
    state.inkStrokes = (strokes ?? []).map((s) => ({
      id: s.id,
      layerId: s.layer_id || 'layer-base',
      tool:
        s.tool_kind === 'highlighter' || s.tool_kind === 'fountain' || s.tool_kind === 'shape'
          ? s.tool_kind
          : 'pen',
      color: argbToHex(s.color_argb),
      width: s.base_width,
      points: s.points,
      audioOffsetMs: s.audio_offset_ms ?? 0,
    }));
    const savedTr = await invokeDesktop<string>('get_ink_page_transcript', {
      notebookId: state.activeNotebookId,
      pageIndex: state.activeInkPage,
    });
    state.inkPageTranscript = savedTr ?? '';
  }
  renderWorkspace();
}

function pushInkUndoSnapshot() {
  state.inkUndoStack.push(structuredClone(state.inkStrokes));
  if (state.inkUndoStack.length > 30) state.inkUndoStack.shift();
  state.inkRedoStack = [];
}

function renderInkView(container: HTMLElement) {
  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Digital Paper &amp; Vector Ink</h1>
        <span class="workspace-subtitle">Multi-Notebook &amp; Multi-Page SQLite zstd Ink · Touchscreen/Stylus Palm Rejection · Searchable Ink Retrieval</span>
      </div>
      <div class="toolbar">
        <select id="ink-notebook-select" class="select-ctrl">
          ${state.notebooks
            .map(
              (nb) =>
                `<option value="${escapeHtml(nb.id)}" ${nb.id === state.activeNotebookId ? 'selected' : ''}>${escapeHtml(nb.title)}</option>`
            )
            .join('')}
        </select>
        <button class="btn" id="btn-new-notebook">+ Notebook</button>
        <button class="btn" id="btn-ink-prev-page">← p.${state.activeInkPage + 1}</button>
        <button class="btn" id="btn-ink-next-page">p.${state.activeInkPage + 2} →</button>
        <button class="btn ${state.inkPenOnly ? 'active-toggle' : ''}" id="btn-ink-pen-only" title="Pen-Only locks drawing to Stylus while fingers pan/scroll">${state.inkPenOnly ? 'Pen-Only ON' : 'Pen + Touch'}</button>
        ${(['pen', 'fountain', 'highlighter', 'lasso', 'eraser'] as const)
          .map(
            (t) =>
              `<button class="btn ${state.inkTool === t ? 'active-toggle' : ''}" data-ink-tool="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`
          )
          .join('')}
        <input type="color" id="ink-color" value="${state.inkColor}" title="Ink Color" />
        <input type="range" id="ink-width-slider" min="1.5" max="12" step="0.5" value="${state.inkWidth}" title="Stroke Width (${state.inkWidth}px)" style="width:74px;" />
        <button class="btn" id="btn-ink-undo" title="Undo (Ctrl+Z)">↶</button>
        <button class="btn" id="btn-ink-redo" title="Redo (Ctrl+Y)">↷</button>
        <select id="ink-template" class="select-ctrl">
          <option value="dot_grid" ${state.inkTemplate === 'dot_grid' ? 'selected' : ''}>Dot Grid</option>
          <option value="ruled" ${state.inkTemplate === 'ruled' ? 'selected' : ''}>Ruled</option>
          <option value="grid" ${state.inkTemplate === 'grid' ? 'selected' : ''}>Grid</option>
          <option value="cornell" ${state.inkTemplate === 'cornell' ? 'selected' : ''}>Cornell</option>
          <option value="blank" ${state.inkTemplate === 'blank' ? 'selected' : ''}>Blank</option>
        </select>
        <select id="ink-paper-mode" class="select-ctrl">
          <option value="fixed" ${state.paperMode === 'fixed' ? 'selected' : ''}>Fixed</option>
          <option value="continuous" ${state.paperMode === 'continuous' ? 'selected' : ''}>Continuous</option>
          <option value="infinite" ${state.paperMode === 'infinite' ? 'selected' : ''}>Infinite</option>
        </select>
        <button class="btn ${state.snapToShape ? 'active-toggle' : ''}" id="btn-snap">Snap</button>
        <button class="btn ${state.smartDarkInvert ? 'active-toggle' : ''}" id="btn-smart-inv">Smart Dark</button>
        <button class="btn" id="btn-export-ink-pdf">PDF</button>
        <button class="btn" id="btn-export-svg">SVG</button>
        <button class="btn" id="btn-clear-ink">Clear</button>
      </div>
    </div>

    <div class="ink-studio-grid">
      <div class="ink-surface-wrap">
        <canvas id="ink-canvas" class="ink-canvas"></canvas>
      </div>

      <aside class="ink-layers-pane">
        <div class="inspector-section">
          <h4>Retrieve Handwritten Notes</h4>
          <div style="display:flex;gap:4px;margin-bottom:6px;">
            <input id="input-ink-search" class="search-input" style="border:1px solid var(--border-hairline);padding:4px 6px;border-radius:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));min-width:0;flex:1;" value="${escapeHtml(state.inkSearchQuery)}" placeholder="Search ink keywords..." />
            <button class="btn" id="btn-ink-search" style="padding:3px 7px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">Find</button>
          </div>
          ${
            state.inkSearchHits.length > 0
              ? `<div style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px;">
                  ${state.inkSearchHits
                    .slice(0, 5)
                    .map(
                      (h) =>
                        `<button class="btn" data-jump-ink-nb="${escapeHtml(h.notebook_id)}" data-jump-ink-pg="${h.page_index}" style="justify-content:flex-start;text-align:left;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));padding:4px 6px;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(h.notebook_title)} p.${h.page_index + 1} (${h.stroke_count}s)</button>`
                    )
                    .join('')}
                </div>`
              : ''
          }
          <textarea id="input-ink-transcript" rows="3" style="width:100%;border:1px solid var(--border-hairline);border-radius:4px;padding:6px;background:var(--bg-canvas);color:var(--ink-primary);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));resize:vertical;" placeholder="Keywords or OCR text for p.${state.activeInkPage + 1} so this handwritten page is searchable...">${escapeHtml(state.inkPageTranscript)}</textarea>
          <button class="btn btn-primary" id="btn-save-ink-transcript" style="width:100%;justify-content:center;margin-top:4px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">Index Page for Search</button>
        </div>

        <div class="inspector-section">
          <h4>Ink Layers (${state.inkLayers.length})</h4>
          <button class="btn" id="btn-add-layer" style="width:100%;justify-content:center;margin-bottom:8px;">+ New Layer</button>
          <div>
            ${state.inkLayers
              .map(
                (layer) => `
              <div class="layer-row ${layer.id === state.activeLayerId ? 'active' : ''}" data-select-layer="${layer.id}">
                <span>${escapeHtml(layer.name)}</span>
                <button class="btn" data-toggle-layer="${layer.id}" style="padding:2px 6px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">
                  ${layer.visible ? 'Hide' : 'Show'}
                </button>
              </div>`
              )
              .join('')}
          </div>
        </div>

        <div class="inspector-section">
          <h4>Lasso Selection</h4>
          <div style="font-size:12px;color:var(--ink-secondary);margin-bottom:8px;">
            Selected strokes: <strong>${state.selectedStrokeIds.size}</strong>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn" id="btn-lasso-nudge">Nudge +24px</button>
            <button class="btn" id="btn-lasso-delete">Delete Selected</button>
          </div>
        </div>

        <div class="inspector-section" style="margin-top:auto;">
          <h4>Live Stylus Telemetry</h4>
          <div id="stylus-telemetry-box" style="font-family:var(--font-mono);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--ink-muted);line-height:1.6;">
            Page: #${state.activeInkPage + 1}<br/>
            Cadence: ${Math.round(state.stylusTelemetry.estimated_hz)} Hz<br/>
            Avg Pressure: ${state.stylusTelemetry.avg_pressure.toFixed(2)}<br/>
            Max Tilt: ${Math.round(state.stylusTelemetry.max_tilt_deg)}°<br/>
            Palm Rejections: ${state.stylusTelemetry.palm_rejections}
          </div>
        </div>
      </aside>
    </div>

    <div class="ink-audio-bar">
      <button class="btn ${state.isRecordingAudio ? 'active-toggle' : ''}" id="btn-toggle-record">
        ${state.isRecordingAudio ? '<span class="rec-dot"></span> Stop &amp; Save Lecture' : '● Record Lecture'}
      </button>
      <input id="audio-scrub" type="range" min="0" max="${state.audioDurationMs}" step="100" value="${Math.min(state.audioPlayheadMs, state.audioDurationMs)}" style="flex:1;" />
      <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));" id="audio-time-label">${(state.audioPlayheadMs / 1000).toFixed(1)}s / ${(state.audioDurationMs / 1000).toFixed(1)}s</span>
      ${
        state.recordedAudioUrl
          ? `<audio id="ink-lecture-audio" controls src="${escapeHtml(state.recordedAudioUrl)}" style="height:26px;"></audio>`
          : `<span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);">Scrub or record audio synced to ink strokes</span>`
      }
    </div>
  `;

  document.getElementById('btn-ink-pen-only')?.addEventListener('click', () => {
    state.inkPenOnly = !state.inkPenOnly;
    setToast(
      state.inkPenOnly
        ? 'Pen-Only Palm Rejection ON — only Stylus writes; fingers pan safely'
        : 'Pen + Touch drawing enabled for touchscreen computers'
    );
    renderWorkspace();
  });

  document.getElementById('btn-save-ink-transcript')?.addEventListener('click', async () => {
    const tr = (document.getElementById('input-ink-transcript') as HTMLTextAreaElement | null)?.value.trim() || '';
    state.inkPageTranscript = tr;
    if (!tr) return;
    if (isTauriRuntime()) {
      const saved = await desktopStep(
        'upsert_ink_page_transcript',
        {
          libraryId: state.activeLibraryId,
          notebookId: state.activeNotebookId,
          pageIndex: state.activeInkPage,
          transcript: tr,
        },
        'save the page transcript',
        setToast
      );
      if (!saved.ok) return;
      setToast(`Saved the transcript of page ${state.activeInkPage + 1}; it is now searchable.`);
    } else {
      setToast(`Kept the transcript of page ${state.activeInkPage + 1} for this browser session.`);
    }
  });

  const runInkSearch = async () => {
    const q = (document.getElementById('input-ink-search') as HTMLInputElement | null)?.value.trim() || '';
    state.inkSearchQuery = q;
    if (isTauriRuntime()) {
      const hits = await invokeDesktop<InkNoteHitDto[]>('search_ink_notes', {
        libraryId: state.activeLibraryId,
        query: q,
      });
      if (hits) {
        state.inkSearchHits = hits;
        setToast(`Found ${hits.length} matching handwritten page(s)`);
        renderWorkspace();
        return;
      }
    }
    setToast('Index handwritten pages below to search & retrieve them instantaneously');
  };
  document.getElementById('btn-ink-search')?.addEventListener('click', () => void runInkSearch());
  document.getElementById('input-ink-search')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void runInkSearch();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-jump-ink-nb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nb = btn.dataset.jumpInkNb || state.activeNotebookId;
      const pg = Number(btn.dataset.jumpInkPg || '0');
      void loadInkNotebookPage(nb, pg);
    });
  });

  document.getElementById('ink-notebook-select')?.addEventListener('change', (e) => {
    void loadInkNotebookPage((e.target as HTMLSelectElement).value, 0);
  });
  document.getElementById('btn-new-notebook')?.addEventListener('click', async () => {
    const title = window.prompt('New Digital Paper Notebook Title:', `Lab Notes #${state.notebooks.length + 1}`);
    if (!title || !title.trim()) return;
    let nb: InkNotebookRecord = { id: `nb-${Date.now()}`, title: title.trim(), attached_doc_id: null };
    if (isTauriRuntime()) {
      const created = await desktopStep<InkNotebookRecord>(
        'create_ink_notebook_simple',
        { libraryId: state.activeLibraryId, title: title.trim(), attachedDocId: null },
        'create the notebook',
        setToast
      );
      if (!created.ok) return;
      nb = created.value;
    }
    state.notebooks.push(nb);
    await loadInkNotebookPage(nb.id, 0);
    setToast(`Created notebook "${nb.title}"`);
  });
  document.getElementById('btn-ink-prev-page')?.addEventListener('click', () => {
    if (state.activeInkPage > 0) void loadInkNotebookPage(state.activeNotebookId, state.activeInkPage - 1);
  });
  document.getElementById('btn-ink-next-page')?.addEventListener('click', () => {
    void loadInkNotebookPage(state.activeNotebookId, state.activeInkPage + 1);
  });

  document.getElementById('btn-ink-undo')?.addEventListener('click', () => {
    const prev = state.inkUndoStack.pop();
    if (!prev) return;
    state.inkRedoStack.push(structuredClone(state.inkStrokes));
    state.inkStrokes = prev;
    drawInkCanvas();
  });
  document.getElementById('btn-ink-redo')?.addEventListener('click', () => {
    const next = state.inkRedoStack.pop();
    if (!next) return;
    state.inkUndoStack.push(structuredClone(state.inkStrokes));
    state.inkStrokes = next;
    drawInkCanvas();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-ink-tool]').forEach((b) => {
    b.addEventListener('click', () => {
      state.inkTool = b.dataset.inkTool as AppState['inkTool'];
      if (state.inkTool !== 'lasso') activeLassoPolygon = [];
      renderWorkspace();
    });
  });
  document.getElementById('ink-color')?.addEventListener('input', (e) => {
    state.inkColor = (e.target as HTMLInputElement).value;
  });
  document.getElementById('ink-width-slider')?.addEventListener('input', (e) => {
    state.inkWidth = Number((e.target as HTMLInputElement).value);
  });
  document.getElementById('ink-template')?.addEventListener('change', (e) => {
    state.inkTemplate = (e.target as HTMLSelectElement).value as AppState['inkTemplate'];
    drawInkCanvas();
  });
  document.getElementById('ink-paper-mode')?.addEventListener('change', (e) => {
    state.paperMode = (e.target as HTMLSelectElement).value as PaperModeType;
    drawInkCanvas();
  });
  document.getElementById('btn-snap')?.addEventListener('click', () => {
    state.snapToShape = !state.snapToShape;
    setToast(state.snapToShape ? 'Deterministic Snap-to-Shape ON' : 'Freehand vector mode');
    renderWorkspace();
  });
  document.getElementById('btn-smart-inv')?.addEventListener('click', () => {
    state.smartDarkInvert = !state.smartDarkInvert;
    drawInkCanvas();
    renderWorkspace();
  });
  document.getElementById('btn-clear-ink')?.addEventListener('click', () => {
    pushInkUndoSnapshot();
    for (const s of state.inkStrokes) {
      void invokeDesktopReporting('delete_ink_stroke', { strokeId: s.id }, setToast);
    }
    state.inkStrokes = [];
    state.selectedStrokeIds.clear();
    drawInkCanvas();
  });
  document.getElementById('btn-export-svg')?.addEventListener('click', () => {
    const svg = exportInkStrokesSvg(state.inkStrokes);
    navigator.clipboard?.writeText(svg).catch(() => {});
    setToast(`Exported ${state.inkStrokes.length} vector strokes as SVG (${svg.length} bytes copied)`);
  });
  document.getElementById('btn-export-ink-pdf')?.addEventListener('click', async () => {
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: 'Export Vector Ink Notebook as PDF',
        defaultPath: 'research-notebook.pdf',
        extensions: ['pdf'],
      });
      if (!outPath) return;
      const bytes = await desktopStep<number>(
        'export_ink_notebook_pdf_file',
        { notebookId: state.activeNotebookId, title: 'Folio Studio Digital Paper', outputPath: outPath },
        'export the ink PDF',
        setToast
      );
      if (!bytes.ok) return;
      setToast(`Exported the ink notebook as a PDF (${bytes.value} bytes) to ${outPath}`);
    } else {
      const svg = exportInkStrokesSvg(state.inkStrokes);
      triggerBrowserDownload('folio-ink-notebook.svg', new TextEncoder().encode(svg), 'image/svg+xml');
      setToast('Downloaded vector ink sheet (.svg in preview · native PDF in Tauri Desktop)');
    }
  });

  document.getElementById('btn-toggle-record')?.addEventListener('click', async () => {
    if (state.isRecordingAudio && mediaRecorder) {
      mediaRecorder.stop();
      state.isRecordingAudio = false;
      if (recordingTickTimer !== null) {
        window.clearInterval(recordingTickTimer);
        recordingTickTimer = null;
      }
      renderWorkspace();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setToast('Microphone MediaRecorder unavailable in this WebView context');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunks = [];
      mediaRecorder = new MediaRecorder(stream);
      recordingStartPerf = performance.now();
      state.isRecordingAudio = true;
      state.audioPlayheadMs = 0;

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunks.push(ev.data);
      };
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunks, { type: 'audio/webm' });
        const durationMs = Math.max(1000, Math.round(performance.now() - recordingStartPerf));
        state.audioDurationMs = Math.max(state.audioDurationMs, durationMs);
        state.audioPlayheadMs = durationMs;

        if (isTauriRuntime()) {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const saved = await desktopStep<AudioRecordingItem>(
            'save_audio_recording_bytes',
            { libraryId: state.activeLibraryId, ext: 'webm', bytesBase64: bytesToBase64(bytes), durationMs },
            'save the recording to the library (it is still playable in this window)',
            setToast
          );
          if (saved.ok) {
            state.audioRecordings.unshift(saved.value);
            state.recordedAudioUrl = studioCasUrl(saved.value.blob_blake3, 'webm');
            setToast(`Saved a ${(durationMs / 1000).toFixed(1)} s recording to the library.`);
            renderWorkspace();
            return;
          }
        }
        state.recordedAudioUrl = URL.createObjectURL(blob);
        setToast(`Captured ${(durationMs / 1000).toFixed(1)}s lecture audio synced with strokes`);
        renderWorkspace();
      };

      mediaRecorder.start(250);
      recordingTickTimer = window.setInterval(() => {
        const elapsed = Math.round(performance.now() - recordingStartPerf);
        state.audioPlayheadMs = elapsed;
        state.audioDurationMs = Math.max(state.audioDurationMs, elapsed + 1000);
        const lbl = document.getElementById('audio-time-label');
        if (lbl) lbl.textContent = `${(elapsed / 1000).toFixed(1)}s REC`;
      }, 200);
      setToast('Recording microphone audio synced to handwritten stroke timestamps...');
      renderWorkspace();
    } catch (err) {
      setToast(`Microphone permission denied or unavailable: ${String(err)}`);
    }
  });

  const lectureAudio = document.getElementById('ink-lecture-audio') as HTMLAudioElement | null;
  lectureAudio?.addEventListener('timeupdate', () => {
    state.audioPlayheadMs = Math.round(lectureAudio.currentTime * 1000);
    const scrubEl = document.getElementById('audio-scrub') as HTMLInputElement | null;
    if (scrubEl) scrubEl.value = String(state.audioPlayheadMs);
    const lbl = document.getElementById('audio-time-label');
    if (lbl) {
      lbl.textContent = `${(state.audioPlayheadMs / 1000).toFixed(1)}s / ${(state.audioDurationMs / 1000).toFixed(1)}s`;
    }
    drawInkCanvas();
  });

  document.getElementById('btn-add-layer')?.addEventListener('click', () => {
    const id = `layer-${Date.now()}`;
    state.inkLayers.push({
      id,
      name: `Layer ${state.inkLayers.length + 1}`,
      visible: true,
      locked: false,
    });
    state.activeLayerId = id;
    renderWorkspace();
  });
  container.querySelectorAll<HTMLElement>('[data-select-layer]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).dataset.toggleLayer) return;
      state.activeLayerId = row.dataset.selectLayer!;
      renderWorkspace();
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-toggle-layer]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const layer = state.inkLayers.find((l) => l.id === btn.dataset.toggleLayer);
      if (layer) layer.visible = !layer.visible;
      renderWorkspace();
    });
  });

  document.getElementById('btn-lasso-nudge')?.addEventListener('click', () => {
    if (state.selectedStrokeIds.size === 0) return;
    pushInkUndoSnapshot();
    for (const s of state.inkStrokes) {
      if (state.selectedStrokeIds.has(s.id)) {
        for (const p of s.points) {
          p.x += 24;
          p.y += 12;
        }
      }
    }
    setToast(`Translated ${state.selectedStrokeIds.size} selected strokes`);
    drawInkCanvas();
  });
  document.getElementById('btn-lasso-delete')?.addEventListener('click', () => {
    if (state.selectedStrokeIds.size === 0) return;
    pushInkUndoSnapshot();
    for (const sid of state.selectedStrokeIds) {
      void invokeDesktopReporting('delete_ink_stroke', { strokeId: sid }, setToast);
    }
    state.inkStrokes = state.inkStrokes.filter((s) => !state.selectedStrokeIds.has(s.id));
    state.selectedStrokeIds.clear();
    renderWorkspace();
  });

  const scrub = document.getElementById('audio-scrub') as HTMLInputElement | null;
  scrub?.addEventListener('input', () => {
    state.audioPlayheadMs = Number(scrub.value);
    if (lectureAudio && Number.isFinite(lectureAudio.duration)) {
      lectureAudio.currentTime = Math.min(lectureAudio.duration, state.audioPlayheadMs / 1000);
    }
    const lbl = document.getElementById('audio-time-label');
    if (lbl) {
      lbl.textContent = `${(state.audioPlayheadMs / 1000).toFixed(1)}s / ${(state.audioDurationMs / 1000).toFixed(1)}s`;
    }
    drawInkCanvas();
  });

  setupInkPointerHandlers();
  drawInkCanvas();
}

function setupInkPointerHandlers() {
  const canvas = document.getElementById('ink-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;

  let activeStroke: InkStrokeItem | null = null;
  let draggingSelection = false;
  let lastDragPt: { x: number; y: number } | null = null;
  let startTime = 0;
  let palmCount = 0;

  const toLocal = (ev: PointerEvent): InkSample => {
    const r = canvas.getBoundingClientRect();
    return {
      x: ev.clientX - r.left,
      y: ev.clientY - r.top,
      pressure: ev.pressure > 0 ? ev.pressure : 0.55,
      tilt_x: ev.tiltX ?? 0,
      tilt_y: ev.tiltY ?? 0,
      dt_ms: Math.max(0, Math.round(performance.now() - startTime)),
    };
  };

  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'touch' && (state.inkPenOnly || ev.width > 34 || ev.height > 34)) {
      palmCount += 1;
      state.stylusTelemetry.palm_rejections += 1;
      return;
    }
    canvas.setPointerCapture(ev.pointerId);
    const pt = toLocal(ev);

    if (state.inkTool === 'eraser') {
      const removed = state.inkStrokes.filter((s) =>
        s.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 16)
      );
      if (removed.length > 0) {
        pushInkUndoSnapshot();
        for (const rem of removed) {
          void invokeDesktopReporting('delete_ink_stroke', { strokeId: rem.id }, setToast);
        }
        state.inkStrokes = state.inkStrokes.filter((s) => !removed.includes(s));
        drawInkCanvas();
      }
      return;
    }

    if (state.inkTool === 'lasso') {
      const hitSelected = state.inkStrokes.some(
        (s) =>
          state.selectedStrokeIds.has(s.id) &&
          s.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 22)
      );
      if (hitSelected) {
        draggingSelection = true;
        lastDragPt = { x: pt.x, y: pt.y };
        return;
      }
      state.selectedStrokeIds.clear();
      activeLassoPolygon = [{ x: pt.x, y: pt.y }];
      drawInkCanvas();
      return;
    }

    pushInkUndoSnapshot();
    startTime = performance.now();
    activeStroke = {
      id: `stk-${Date.now()}`,
      layerId: state.activeLayerId,
      tool: state.inkTool,
      color: state.inkTool === 'highlighter' ? '#eab308' : state.inkColor,
      width: state.inkTool === 'highlighter' ? Math.max(14, state.inkWidth * 3) : state.inkWidth,
      points: [pt],
      audioOffsetMs: state.audioPlayheadMs,
    };
    state.inkStrokes.push(activeStroke);
    drawInkCanvas();
  });

  canvas.addEventListener('pointermove', (ev) => {
    const pt = toLocal(ev);
    if (draggingSelection && lastDragPt) {
      const dx = pt.x - lastDragPt.x;
      const dy = pt.y - lastDragPt.y;
      lastDragPt = { x: pt.x, y: pt.y };
      for (const s of state.inkStrokes) {
        if (state.selectedStrokeIds.has(s.id)) {
          for (const p of s.points) {
            p.x += dx;
            p.y += dy;
          }
        }
      }
      drawInkCanvas();
      return;
    }
    if (state.inkTool === 'lasso' && activeLassoPolygon.length > 0) {
      activeLassoPolygon.push({ x: pt.x, y: pt.y });
      drawInkCanvas();
      return;
    }
    if (!activeStroke) return;
    const coalesced = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [ev];
    for (const c of coalesced) {
      activeStroke.points.push(toLocal(c));
    }
    drawInkCanvas();
  });

  canvas.addEventListener('pointerup', async () => {
    if (draggingSelection) {
      draggingSelection = false;
      lastDragPt = null;
      return;
    }
    if (state.inkTool === 'lasso' && activeLassoPolygon.length > 3) {
      const poly = activeLassoPolygon;
      activeLassoPolygon = [];
      state.selectedStrokeIds.clear();
      for (const s of state.inkStrokes) {
        if (s.points.some((p) => pointInPolygon(p, poly))) {
          state.selectedStrokeIds.add(s.id);
        }
      }
      setToast(`Lasso selected ${state.selectedStrokeIds.size} stroke(s) — drag inside selection to move`);
      renderWorkspace();
      return;
    }
    if (!activeStroke) return;
    const finished = activeStroke;
    activeStroke = null;

    if (state.snapToShape && finished.points.length >= 6) {
      const snapped = snapFreehandStroke(finished.points);
      if (snapped) {
        finished.tool = 'shape';
        finished.points = snapped.points;
        finished.snappedLabel = snapped.label;
        setToast(`Snapped stroke to ${snapped.label}`);
      }
    }
    drawInkCanvas();

    const saved = await invokeDesktopReporting<{ id: string }>('save_ink_stroke_points', {
      libraryId: state.activeLibraryId,
      notebookId: state.activeNotebookId,
      pageIndex: state.activeInkPage,
      layerId: finished.layerId ?? 'layer-base',
      tool: finished.tool,
      colorArgb: hexToArgb(finished.color),
      baseWidth: finished.width,
      audioOffsetMs: finished.audioOffsetMs,
      points: finished.points,
    }, setToast);
    if (saved?.id) finished.id = saved.id;

    const baseUs = Math.round(performance.now() * 1000);
    const snap = await invokeDesktopReporting<StylusTelemetrySnapshot>('push_stylus_batch', {
      samples: finished.points.map((p) => ({
        x: p.x,
        y: p.y,
        pressure: p.pressure,
        tilt_x: p.tilt_x,
        tilt_y: p.tilt_y,
        timestamp_us: baseUs + p.dt_ms * 1000,
        is_predicted: false,
      })),
      palmRejections: palmCount,
    }, setToast);
    palmCount = 0;
    if (snap) {
      state.stylusTelemetry = snap;
      const box = document.getElementById('stylus-telemetry-box');
      if (box) {
        box.innerHTML = `Page: #${state.activeInkPage + 1}<br/>Cadence: ${Math.round(snap.estimated_hz)} Hz<br/>Avg Pressure: ${snap.avg_pressure.toFixed(2)}<br/>Max Tilt: ${Math.round(snap.max_tilt_deg)}°<br/>Palm Rejections: ${snap.palm_rejections}`;
      }
    }
  });
}

function drawInkCanvas() {
  const canvas = document.getElementById('ink-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  renderInkCanvasSurface(canvas, {
    strokes: state.inkStrokes,
    layers: state.inkLayers,
    selectedStrokeIds: state.selectedStrokeIds,
    lassoPolygon: activeLassoPolygon,
    template: state.inkTemplate,
    paperMode: state.paperMode,
    theme: state.theme === 'dark' ? 'dark' : 'light',
    smartDarkInvert: state.smartDarkInvert,
    audioPlayheadMs: state.audioPlayheadMs,
  });
}

// ============================================================================
// 4. Multi-Note Zettelkasten & Bidirectional Knowledge Graph
// ============================================================================

async function refreshNoteBacklinks() {
  if (!isTauriRuntime()) return;
  const target = state.activeNoteTitle || state.activeNoteId || '';
  if (!target) return;
  const edges = await invokeDesktop<GraphEdgeDto[]>('list_entity_backlinks', {
    entityId: target,
  });
  state.incomingBacklinks = edges ?? [];
  if (state.tab === 'notes') {
    const strip = document.getElementById('incoming-backlinks-strip');
    if (strip) {
      strip.innerHTML =
        state.incomingBacklinks.length === 0
          ? '<span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);">No incoming graph backlinks to this note title yet.</span>'
          : state.incomingBacklinks
              .map(
                (e) =>
                  `<span class="tag-pill">${escapeHtml(e.src_kind)}:${escapeHtml(e.src_id.slice(0, 12))} (${escapeHtml(e.relation)})</span>`
              )
              .join('');
    }
  }
}

function scheduleNoteSave() {
  const current = state.notesList.find((n) => n.id === state.activeNoteId);
  if (current) {
    current.title = state.activeNoteTitle;
    current.markdown_cache = state.noteMarkdown;
  }
  if (!isTauriRuntime()) return;
  if (noteSaveTimer !== null) window.clearTimeout(noteSaveTimer);
  noteSaveTimer = window.setTimeout(async () => {
    const saved = await invokeDesktopReporting<NoteRecord>('save_note_markdown', {
      noteId: state.activeNoteId?.startsWith('seed-') ? null : state.activeNoteId,
      libraryId: state.activeLibraryId,
      title: state.activeNoteTitle || 'Untitled Note',
      markdown: state.noteMarkdown,
    }, setToast);
    if (saved?.id) {
      if (current) current.id = saved.id;
      state.activeNoteId = saved.id;
    }
  }, 600);
}

function renderNotesView(container: HTMLElement) {
  const selDoc = getSelectedDoc();
  container.innerHTML = `
    <div class="workspace-header">
      <div style="display:flex;align-items:center;gap:10px;flex:1;">
        <input id="note-title-input" class="enrich-input" style="max-width:340px;font-family:var(--font-serif);font-size:15px;font-weight:600;" value="${escapeHtml(state.activeNoteTitle)}" placeholder="Note title..." />
        <span class="workspace-subtitle">CodeMirror 6 · [[Wikilinks]] · KaTeX · SQLite Backlinks</span>
      </div>
      <div class="toolbar">
        <button class="btn" id="btn-new-note">+ New Note</button>
        ${selDoc ? `<button class="btn" id="btn-insert-cite">Insert [[${escapeHtml(selDoc.citekey)}]]</button>` : ''}
        <button class="btn" id="btn-insert-math">Insert $$LaTeX$$</button>
        <button class="btn btn-primary" id="btn-note-to-typst">Send to Manuscript</button>
      </div>
    </div>

    <div class="notes-studio-grid">
      <aside class="notes-list-pane">
        <div class="inspector-section" style="padding:10px;">
          <h4 style="margin:0;">Vault Notes (${state.notesList.length})</h4>
        </div>
        ${state.notesList
          .map(
            (n) => `
          <div class="note-list-item ${n.id === state.activeNoteId ? 'active' : ''}" data-select-note="${escapeHtml(n.id)}">
            <div>${escapeHtml(n.title || 'Untitled Note')}</div>
            <div style="font-family:var(--font-mono);font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--ink-muted);margin-top:2px;">
              ${n.markdown_cache.split(/\s+/).filter(Boolean).length} words
            </div>
          </div>`
          )
          .join('')}
      </aside>
      <div class="pane">
        <div id="cm-note-mount" class="cm-mount"></div>
      </div>
      <div class="pane" style="background:var(--paper-bg);">
        <div class="note-preview" id="note-katex-preview"></div>
        <div class="inspector-section" style="background:var(--bg-surface);margin-top:auto;">
          <h4 id="backlink-heading">Outgoing [[Wikilinks]]</h4>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;" id="note-backlinks-strip"></div>
          <h4>Incoming SQLite Graph Backlinks</h4>
          <div style="display:flex;flex-wrap:wrap;gap:6px;" id="incoming-backlinks-strip">
            <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);">Querying bidirectional graph_edges...</span>
          </div>
        </div>
      </div>
    </div>
  `;

  const updatePreview = (md: string) => {
    const previewEl = document.getElementById('note-katex-preview');
    if (previewEl) {
      previewEl.innerHTML = renderMarkdownWithKatex(md);
      previewEl.querySelectorAll<HTMLElement>('[data-wikilink]').forEach((chip) => {
        chip.addEventListener('click', () => {
          const key = chip.dataset.wikilink!;
          const doc = state.docs.find((d) => d.citekey === key);
          if (doc) openDocInReader(doc.id);
          else {
            const linkedNote = state.notesList.find(
              (n) => n.title.toLowerCase() === key.toLowerCase()
            );
            if (linkedNote) {
              state.activeNoteId = linkedNote.id;
              state.activeNoteTitle = linkedNote.title;
              state.noteMarkdown = linkedNote.markdown_cache;
              renderWorkspace();
            } else {
              setToast(`Linked concept node: [[${key}]]`);
            }
          }
        });
      });
    }

    const uniqueLinks = Array.from(
      new Set(Array.from(md.matchAll(/\[\[([^\]]+)\]\]/g)).map((m) => m[1]))
    );
    const heading = document.getElementById('backlink-heading');
    if (heading) {
      heading.textContent = `Outgoing [[Wikilinks]] (${uniqueLinks.length} linked entities)`;
    }
    const strip = document.getElementById('note-backlinks-strip');
    if (strip) {
      strip.innerHTML = uniqueLinks
        .map((l) => {
          const match = state.docs.find((d) => d.citekey === l);
          return `<span class="tag-pill" style="cursor:pointer;" data-jump-cite="${escapeHtml(l)}">${escapeHtml(l)}${match ? ` · ${escapeHtml(match.venue)}` : ''}</span>`;
        })
        .join('');
      strip.querySelectorAll<HTMLElement>('[data-jump-cite]').forEach((el) => {
        el.addEventListener('click', () => {
          const doc = state.docs.find((d) => d.citekey === el.dataset.jumpCite);
          if (doc) openDocInReader(doc.id);
        });
      });
    }
  };

  const cmHost = document.getElementById('cm-note-mount');
  if (cmHost) {
    activeNoteEditor = mountNoteEditor(cmHost, state.noteMarkdown, state.docs, (nextMd) => {
      state.noteMarkdown = nextMd;
      updatePreview(nextMd);
      scheduleNoteSave();
    });
  }
  updatePreview(state.noteMarkdown);
  void refreshNoteBacklinks();

  document.getElementById('note-title-input')?.addEventListener('input', (e) => {
    state.activeNoteTitle = (e.target as HTMLInputElement).value;
    scheduleNoteSave();
  });

  document.getElementById('btn-new-note')?.addEventListener('click', () => {
    const title = window.prompt('New Note Title:', `Reading Note #${state.notesList.length + 1}`);
    if (!title || !title.trim()) return;
    const id = `note-${Date.now()}`;
    const md = `# ${title.trim()}\n\n- Linked to [[${selDoc?.citekey ?? 'research'}]]\n`;
    state.notesList.unshift({ id, title: title.trim(), markdown_cache: md });
    state.activeNoteId = id;
    state.activeNoteTitle = title.trim();
    state.noteMarkdown = md;
    scheduleNoteSave();
    renderApp();
  });

  container.querySelectorAll<HTMLElement>('[data-select-note]').forEach((item) => {
    item.addEventListener('click', () => {
      const n = state.notesList.find((x) => x.id === item.dataset.selectNote);
      if (!n) return;
      state.activeNoteId = n.id;
      state.activeNoteTitle = n.title;
      state.noteMarkdown = n.markdown_cache;
      renderWorkspace();
    });
  });

  document.getElementById('btn-insert-cite')?.addEventListener('click', () => {
    if (!selDoc) return;
    const snippet = `\n- Reference linked to [[${selDoc.citekey}]]`;
    if (activeNoteEditor) activeNoteEditor.insertText(snippet);
  });

  document.getElementById('btn-insert-math')?.addEventListener('click', () => {
    const snippet = `\n$$\nR(t, S) = \\left(1 + \\frac{t}{9S}\\right)^{-1}\n$$\n`;
    if (activeNoteEditor) activeNoteEditor.insertText(snippet);
  });

  document.getElementById('btn-note-to-typst')?.addEventListener('click', () => {
    state.manuscriptBody += `\n\n= ${state.activeNoteTitle}\n${state.noteMarkdown.replace(/\[\[([^\]]+)\]\]/g, '@$1')}`;
    setToast('Appended note citations into manuscript');
    openToolMdiTab('publish');
  });
}

// ============================================================================
// 5. Classic Qiqqa Brainstorm (`Qiqqa/Brainstorm/SceneRenderingControl.xaml`)
// ============================================================================

async function persistCanvasToVault() {
  if (!isTauriRuntime()) return;
  const saved = await invokeDesktopReporting<{ id: string }>('save_canvas_json', {
    canvasId: state.activeCanvasId,
    libraryId: state.activeLibraryId,
    title: 'Research Brainstorm Board',
    jsoncanvasStr: JSON.stringify({ nodes: state.canvasNodes, edges: state.canvasEdges }),
  }, setToast);
  if (saved?.id) state.activeCanvasId = saved.id;
}

function renderBrainstormTabView(container: HTMLElement) {
  renderQiqqaBrainstormView(container, {
    bState: state.brainstormState,
    nodes: state.canvasNodes,
    edges: state.canvasEdges,
    selectedNodeId: state.canvasSelectedNodeId,
    zoom: state.canvasZoom,
    panX: state.canvasPanX,
    panY: state.canvasPanY,
    docs: state.docs,
    themes: state.liveExpedition?.themes ?? [],
    citationNet: state.liveCitationNet,
    marginNotes: state.marginNotes,
    getExtra: getDocExtra,

    onRerender: () => renderWorkspace(),
    onSelectNode: (id) => {
      state.canvasSelectedNodeId = id;
    },
    onViewportChange: (zoom, panX, panY) => {
      state.canvasZoom = zoom;
      state.canvasPanX = panX;
      state.canvasPanY = panY;
    },
    onMutateGraph: () => {
      void persistCanvasToVault();
    },
    onImportCanvasFile: async () => {
      if (!isTauriRuntime()) {
        setToast('Native .canvas JSON file import runs inside Tauri Desktop');
        return;
      }
      const files = await pickNativeFiles({
        title: 'Import obsidianmd/jsoncanvas (.canvas)',
        multiple: false,
        extensions: ['canvas', 'json'],
      });
      if (!files || files.length === 0) return;
      const raw = await invokeDesktopReporting<string>('read_text_file', { inputPath: files[0] }, setToast);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.nodes)) state.canvasNodes = parsed.nodes;
        if (Array.isArray(parsed.edges)) state.canvasEdges = parsed.edges;
        void persistCanvasToVault();
        setToast(
          `Imported ${state.canvasNodes.length} nodes & ${state.canvasEdges.length} edges from ${files[0]}`
        );
        renderWorkspace();
      } catch {
        setToast('Invalid .canvas JSON file');
      }
    },
    onSaveCanvasFile: async () => {
      const payload = JSON.stringify(
        { nodes: state.canvasNodes, edges: state.canvasEdges },
        null,
        2
      );
      if (isTauriRuntime()) {
        const outPath = await pickNativeSavePath({
          title: 'Save Brainstorm JSONCanvas 1.0 (.canvas)',
          defaultPath: 'research-brainstorm.canvas',
          extensions: ['canvas'],
        });
        if (!outPath) return;
        const wrote = await desktopStep<number>(
          'write_text_file',
          { outputPath: outPath, content: payload },
          'save the file',
          setToast
        );
        if (!wrote.ok) return;
        setToast(`Saved JSONCanvas 1.0 board -> ${outPath}`);
      } else {
        navigator.clipboard?.writeText(payload).catch(() => {});
        triggerBrowserDownload(
          'brainstorm.canvas',
          new TextEncoder().encode(payload),
          'application/json'
        );
        setToast(`Exported obsidianmd/jsoncanvas 1.0 (${state.canvasNodes.length} nodes)`);
      }
    },
    onOpenDocTab: (docId, page) => openDocInReader(docId, page),
    onMutateDoc: (doc, addTags) => void persistDocMutation(doc, addTags),
    onOpenSniffer: (doc) => openSnifferForDoc(doc),
    onAutoFindBibtex: (doc) => void handleEnrichDoi(doc),
    onOpenAnnotationReport: (doc) =>
      openAnnotationReportOptionsModal([doc], (filtered, cfg) => {
        state.annReportDocs = filtered;
        state.annReportCfg = cfg;
        openToolMdiTab('annreport', 'Annotation Report', 'report');
      }),
    onToast: setToast,
  });
}

// ============================================================================
// 6. Active Recall (FSRS-6 interval previews from the Rust fsrs crate + Card Creator + Anki .apkg Import)
// ============================================================================

function toNativeSrsCard(c: SrsCardItem) {
  return {
    id: c.id,
    deck_id: c.deck_id ?? `deck-${state.activeLibraryId}`,
    source_anchor_id: c.source_anchor_id ?? null,
    card_kind: c.card_kind,
    front_md: c.front,
    back_md: c.back,
    occlusion_json: null,
    state: c.state ?? 0,
    stability: c.stability,
    difficulty: c.difficulty,
    due_at_ms: c.due_at_ms ?? Date.now(),
    last_review_ms: null,
    reps: c.reps,
    lapses: c.lapses ?? 0,
    suspended: false,
    anki_guid: null,
    deleted_hlc: null,
  };
}

async function refreshSrsIntervalPreview() {
  if (!isTauriRuntime() || state.srsCards.length === 0) return;
  const card = state.srsCards[state.srsIdx % state.srsCards.length];
  const prev = await invokeDesktop<SchedulePreviewDto>('preview_srs_card_intervals', {
    card: toNativeSrsCard(card),
  });
  state.srsPreview = prev;
  if (state.tab === 'srs' && state.srsShowAnswer) {
    renderWorkspace();
  }
}

function fmtDays(days: number): string {
  if (days < 0.5) return `${Math.max(5, Math.round(days * 24 * 60))} min`;
  return `${Math.max(1, Math.round(days))} d`;
}

function renderSrsView(container: HTMLElement) {
  const card = state.srsCards[state.srsIdx % Math.max(1, state.srsCards.length)] ?? null;
  const prev = state.srsPreview;
  const againLbl = prev ? fmtDays(prev.again_days) : '10 min';
  const hardLbl = prev
    ? fmtDays(prev.hard_days)
    : `${Math.max(1, Math.round((card?.stability ?? 1) * 0.8 + 1))} d`;
  const goodLbl = prev
    ? fmtDays(prev.good_days)
    : `${Math.max(2, Math.round((card?.stability ?? 1) * 2.1 + 3))} d`;
  const easyLbl = prev
    ? fmtDays(prev.easy_days)
    : `${Math.max(5, Math.round((card?.stability ?? 1) * 3.4 + 6))} d`;

  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Active Recall &amp; Incremental Reading</h1>
        <span class="workspace-subtitle">FSRS-6 scheduling · interval previews · Anki .apkg import and export · AnkiConnect</span>
      </div>
      <div class="toolbar">
        <button class="btn btn-primary" id="btn-toggle-creator">${state.srsShowCreator ? 'Close Creator' : '+ New Card'}</button>
        <button class="btn" id="btn-import-apkg">Import Anki .apkg</button>
        <button class="btn" id="btn-export-apkg">Export Anki .apkg</button>
        <button class="btn" id="btn-push-ankiconnect">Push via AnkiConnect</button>
        ${card ? `<button class="btn" id="btn-next-card">Skip (${state.srsIdx + 1}/${state.srsCards.length})</button>` : ''}
      </div>
    </div>

    <div class="srs-stage">
      ${
        state.srsShowCreator
          ? `
        <div class="inline-form-card">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:13px;">Create New FSRS Flashcard</strong>
            <select id="new-card-kind" class="select-ctrl">
              <option value="basic">Basic Q&amp;A</option>
              <option value="cloze">Cloze Deletion</option>
              <option value="math_formula">LaTeX Formula</option>
              <option value="image_occlusion">Image Occlusion Labels</option>
            </select>
          </div>
          <input id="new-card-front" class="enrich-input" placeholder="Front prompt / question..." />
          <textarea id="new-card-back" rows="3" class="enrich-input" placeholder="Back answer (for Image Occlusion, comma-separated labels)..."></textarea>
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button class="btn btn-primary" id="btn-save-new-card">Save FSRS Card</button>
          </div>
        </div>
      `
          : ''
      }

      ${
        card
          ? `
        <div class="srs-card-box">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <span class="kind-chip kind-epub">${card.card_kind.replace('_', ' ')}</span>
            <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--accent-portal);">
              Anchor: ${escapeHtml(card.source_label)}
            </span>
          </div>

          <div style="font-family:var(--font-serif);font-size:19px;line-height:1.5;margin-bottom:14px;">
            ${escapeHtml(card.front)}
          </div>

          ${
            card.occlusion_labels
              ? `
            <div class="occlusion-diagram">
              <div style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);margin-bottom:10px;">
                IMAGE OCCLUSION MASK (Click masked boxes to reveal labels):
              </div>
              <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
                ${card.occlusion_labels
                  .map((lbl, idx) => {
                    const open = state.revealedOcclusions.has(idx) || state.srsShowAnswer;
                    return `<span class="occlusion-mask ${open ? 'revealed' : ''}" data-occ="${idx}">${open ? escapeHtml(lbl) : `[ Occluded #${idx + 1} ]`}</span>`;
                  })
                  .join(' → ')}
              </div>
            </div>
          `
              : ''
          }

          ${
            state.srsShowAnswer
              ? `
            <hr style="border:none;border-top:1px solid var(--border-hairline);margin:16px 0;" />
            <div style="font-family:var(--font-serif);font-size:16px;color:var(--ink-secondary);line-height:1.6;">
              ${escapeHtml(card.back)}
            </div>
            <div class="rating-bar">
              <button class="rating-btn" data-rate="1"><strong>1 · Again</strong><span>${againLbl}</span></button>
              <button class="rating-btn" data-rate="2"><strong>2 · Hard</strong><span>${hardLbl}</span></button>
              <button class="rating-btn" data-rate="3"><strong>3 · Good</strong><span>${goodLbl}</span></button>
              <button class="rating-btn" data-rate="4"><strong>4 · Easy</strong><span>${easyLbl}</span></button>
            </div>
          `
              : `
            <div style="margin-top:18px;">
              <button class="btn btn-primary" id="btn-reveal-ans" style="width:100%;justify-content:center;padding:10px;">
                Show answer and FSRS-6 intervals
              </button>
            </div>
          `
          }

          <div style="margin-top:16px;font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);display:flex;justify-content:space-between;">
            <span>Stability S = ${card.stability.toFixed(1)} d · Difficulty D = ${card.difficulty.toFixed(1)}</span>
            <span>Reps: ${card.reps}</span>
          </div>
        </div>
      `
          : `<div class="srs-card-box">No flashcards yet. Click <strong>+ New Card</strong> or highlight any passage in the Reader!</div>`
      }
    </div>
  `;

  document.getElementById('btn-toggle-creator')?.addEventListener('click', () => {
    state.srsShowCreator = !state.srsShowCreator;
    renderWorkspace();
  });

  document.getElementById('btn-save-new-card')?.addEventListener('click', async () => {
    const front = (document.getElementById('new-card-front') as HTMLInputElement | null)?.value.trim();
    const back = (document.getElementById('new-card-back') as HTMLTextAreaElement | null)?.value.trim();
    const kind = ((document.getElementById('new-card-kind') as HTMLSelectElement | null)?.value ||
      'basic') as SrsCardItem['card_kind'];
    if (!front || !back) {
      setToast('Enter both Front and Back for the flashcard');
      return;
    }
    let savedId = `card-new-${Date.now()}`;
    if (isTauriRuntime()) {
      const saved = await desktopStep<{ id: string }>(
        'create_flashcard_simple',
        { libraryId: state.activeLibraryId, sourceAnchorId: null, front, back, kind },
        'save the flashcard',
        setToast
      );
      if (!saved.ok) return;
      savedId = saved.value.id;
    }
    state.srsCards.unshift({
      id: savedId,
      card_kind: kind,
      source_label: 'Custom Studio Card',
      front,
      back,
      stability: 0,
      difficulty: 0,
      reps: 0,
      occlusion_labels:
        kind === 'image_occlusion'
          ? back
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
    });
    state.srsIdx = 0;
    state.srsShowCreator = false;
    state.srsShowAnswer = false;
    setToast(isTauriRuntime() ? 'Created a new flashcard.' : 'Created a new flashcard for this browser session.');
    renderApp();
  });

  document.getElementById('btn-import-apkg')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('Anki .apkg deck import runs natively via SQLite inside Tauri Desktop');
      return;
    }
    const files = await pickNativeFiles({
      title: 'Import Anki Deck (.apkg)',
      multiple: false,
      extensions: ['apkg'],
    });
    if (!files || files.length === 0) return;
    const imported = await desktopStep<unknown[]>(
      'import_apkg_file',
      { libraryId: state.activeLibraryId, filePath: files[0] },
      'import the Anki deck',
      setToast
    );
    if (!imported.ok) return;
    await hydrateFromNativeDesktop(true);
    const n = imported.value.length;
    setToast(`Imported ${n} flashcard${n === 1 ? '' : 's'} from the Anki deck.`);
  });

  document.getElementById('btn-reveal-ans')?.addEventListener('click', () => {
    state.srsShowAnswer = true;
    void refreshSrsIntervalPreview();
    renderWorkspace();
  });

  document.getElementById('btn-next-card')?.addEventListener('click', () => {
    state.srsIdx = (state.srsIdx + 1) % state.srsCards.length;
    state.srsShowAnswer = false;
    state.srsPreview = null;
    state.revealedOcclusions.clear();
    void refreshSrsIntervalPreview();
    renderWorkspace();
  });

  document.getElementById('btn-export-apkg')?.addEventListener('click', async () => {
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: 'Export Anki .apkg Deck',
        defaultPath: 'folio-studio-deck.apkg',
        extensions: ['apkg'],
      });
      if (!outPath) return;
      const sz = await desktopStep<number>(
        'export_library_apkg_to_file',
        { deckName: 'Folio Studio Research', outputPath: outPath },
        'export the Anki deck',
        setToast
      );
      if (!sz.ok) return;
      setToast(`Exported the Anki deck (${sz.value} bytes) to ${outPath}`);
    } else {
      setToast('Anki .apkg export runs in the desktop app; this browser preview cannot write the file.');
    }
  });

  if (card) {
    document.getElementById('btn-push-ankiconnect')?.addEventListener('click', async () => {
      if (!isTauriRuntime()) {
        setToast('Sending cards to Anki runs in the desktop app.');
        return;
      }
      const res = await desktopStep<number>(
        'push_card_ankiconnect',
        { deckName: 'Folio Studio', card: toNativeSrsCard(card) },
        'send the card to Anki (open Anki with the AnkiConnect add-on and try again)',
        setToast
      );
      if (res.ok) setToast(`Sent the card to Anki (note ID ${res.value}).`);
    });

    container.querySelectorAll<HTMLElement>('[data-occ]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.occ);
        if (state.revealedOcclusions.has(idx)) state.revealedOcclusions.delete(idx);
        else state.revealedOcclusions.add(idx);
        renderWorkspace();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-rate]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const r = Number(btn.dataset.rate) as 1 | 2 | 3 | 4;
        let where = 'in this browser session';
        if (isTauriRuntime()) {
          const res = await desktopStep<{
            stability: number;
            difficulty: number;
            reps: number;
            state: number;
            due_at_ms: number;
          }>(
            'review_flashcard',
            { card: toNativeSrsCard(card), rating: r, durationMs: 2400 },
            'save the review',
            setToast
          );
          if (!res.ok) return;
          card.stability = res.value.stability;
          card.difficulty = res.value.difficulty;
          card.reps = res.value.reps;
          card.state = res.value.state;
          card.due_at_ms = res.value.due_at_ms;
          where = 'to the library';
        } else {
          // Same FSRS-6 formulas as the desktop scheduler, kept only for this browser session.
          const next = computeFsrs6PreviewAllRatings(card, undefined, 0.9)[r];
          card.stability = next.nextStability;
          card.difficulty = next.nextDifficulty;
          card.reps = (card.reps ?? 0) + 1;
          card.state = next.nextState;
          card.due_at_ms = next.nextDueMs;
          card.lapses = next.nextLapses;
        }
        state.srsIdx = (state.srsIdx + 1) % state.srsCards.length;
        state.srsShowAnswer = false;
        state.srsPreview = null;
        state.revealedOcclusions.clear();
        const days = Math.max(0, Math.round((card.due_at_ms ?? Date.now()) - Date.now()) / 86_400_000);
        setToast(
          `Review saved ${where}. Next review ${days < 1 ? 'later today' : `in about ${Math.round(days)} day${Math.round(days) === 1 ? '' : 's'}`}.`
        );
        renderWorkspace();
      });
    });
  }
}

// ============================================================================
// 7. Real ASReview ELAS + Local Citation Network + Expedition c-TF-IDF / AutoTags
// ============================================================================

async function refreshReviewTabFromRust() {
  if (!isTauriRuntime()) return;
  if (state.reviewSubtab === 'elas') {
    const q = await invokeDesktop<ScreeningQueueDto>('get_screening_queue', {
      libraryId: state.activeLibraryId,
      modelPreset: state.screeningModelPreset,
    });
    if (q && q.items.length > 0) {
      state.screeningPool = q.items.map((it) => ({
        id: it.doc_id,
        title: it.title,
        authors: it.authors,
        year: it.year,
        venue: it.venue,
        abstract_text: it.abstract_text,
        score: it.score,
        decision: it.decision,
      }));
      state.consecutiveExcludes = q.consecutive_irrelevant;
      state.stoppingSuggested = q.stopping_suggested;
      if (state.tab === 'review') renderWorkspace();
    }
  } else if (state.reviewSubtab === 'citations') {
    const net = await invokeDesktop<CitationNetworkDto>('get_citation_network_view', {
      libraryId: state.activeLibraryId,
    });
    if (net) {
      state.liveCitationNet = net;
      if (state.tab === 'review') renderWorkspace();
    }
  } else if (state.reviewSubtab === 'expedition') {
    const exp = await invokeDesktopReporting<ExpeditionDto>('run_expedition_and_autotags', {
      libraryId: state.activeLibraryId,
      whitelist: state.autoTagRules.whitelist,
      blacklist: state.autoTagRules.blacklist,
      numThemes: 3,
      persistTags: false,
    }, setToast);
    if (exp) {
      state.liveExpedition = exp;
      if (state.tab === 'review') renderWorkspace();
    }
  }
}

function renderReviewView(container: HTMLElement) {
  const included = state.screeningPool.filter((d) => d.decision === 1).length;
  const excluded = state.screeningPool.filter((d) => d.decision === -1).length;
  const unscreened = state.screeningPool
    .filter((d) => d.decision === 0)
    .sort((a, b) => b.score - a.score);
  const nextDoc = unscreened[0] ?? null;
  const pctDone = Math.round(((included + excluded) / Math.max(1, state.screeningPool.length)) * 100);
  const selDoc = getSelectedDoc();

  const titleMap = {
    elas: 'Systematic Review — Real Rust ASReview ELAS',
    citations: 'Local Citation Network (PageRank + Leiden)',
    expedition: 'Expedition c-TF-IDF Themes & YAKE AutoTags',
  };
  const subMap = {
    elas: 'CPU TF-IDF + Double-Balanced Linear SVM / Naive Bayes Active Learning',
    citations: 'petgraph PageRank · Co-Citation · Bibliographic Coupling · OpenCitations / OpenAlex',
    expedition: 'Deterministic Spherical K-Means + c-TF-IDF + YAKE Whitelist/Blacklist',
  };

  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">${titleMap[state.reviewSubtab]}</h1>
        <span class="workspace-subtitle">${subMap[state.reviewSubtab]}</span>
      </div>
      <div class="toolbar">
        ${
          state.reviewSubtab === 'elas'
            ? `
          <select id="elas-model-select" class="select-ctrl">
            <option value="elas_ultra" ${state.screeningModelPreset === 'elas_ultra' ? 'selected' : ''}>Model: ELAS-Ultra (Linear SVM)</option>
            <option value="naive_bayes" ${state.screeningModelPreset === 'naive_bayes' ? 'selected' : ''}>Model: TF-IDF Naive Bayes</option>
          </select>
          <button class="btn" id="btn-export-prisma">Export PRISMA CSV</button>
        `
            : ''
        }
        ${
          state.reviewSubtab === 'citations'
            ? `<button class="btn" id="btn-link-manual-cit">+ Link Papers</button>${
                selDoc
                  ? `<button class="btn btn-primary" id="btn-fetch-live-cits">Fetch Citations for @${escapeHtml(selDoc.citekey)}</button>`
                  : ''
              }`
            : ''
        }
        <button class="btn ${state.reviewSubtab === 'elas' ? 'active-toggle' : ''}" id="sub-elas">ELAS Screening (${unscreened.length})</button>
        <button class="btn ${state.reviewSubtab === 'citations' ? 'active-toggle' : ''}" id="sub-cit">Citation Graph</button>
        <button class="btn ${state.reviewSubtab === 'expedition' ? 'active-toggle' : ''}" id="sub-exp">Expedition &amp; AutoTags</button>
      </div>
    </div>

    ${
      state.reviewSubtab === 'elas'
        ? `
      <div class="split-library">
        <div class="pane" style="padding:20px 26px;">
          ${
            nextDoc
              ? `
            <div class="srs-card-box">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                <span class="kind-chip kind-pdf">ELAS PRIORITY SCORE: ${(nextDoc.score * 100).toFixed(0)}%</span>
                <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);">${escapeHtml(nextDoc.venue)} (${nextDoc.year || 'n.d.'})</span>
              </div>
              <h2 style="font-family:var(--font-serif);margin:0 0 6px;">${escapeHtml(nextDoc.title)}</h2>
              <div style="font-size:12px;color:var(--ink-muted);margin-bottom:12px;">${escapeHtml(nextDoc.authors)}</div>
              <p style="font-family:var(--font-serif);font-size:15px;line-height:1.65;">${escapeHtml(nextDoc.abstract_text || 'No abstract extracted yet — inspect full PDF or enrich by DOI.')}</p>
              <div style="display:flex;gap:10px;margin-top:18px;">
                <button class="btn btn-primary" id="btn-screen-inc" style="flex:1;justify-content:center;padding:10px;">✓ Include (Relevant)</button>
                <button class="btn" id="btn-screen-exc" style="flex:1;justify-content:center;padding:10px;">✕ Exclude (Irrelevant)</button>
              </div>
            </div>
          `
              : `
            <div class="srs-card-box">
              <h2 style="font-family:var(--font-serif);margin-top:0;">Screening Queue Complete</h2>
              <p>Included ${included} records, excluded ${excluded} records. Export PRISMA CSV above or reset decisions.</p>
              <button class="btn btn-primary" id="btn-reset-screen">Reset Screening Pool</button>
            </div>
          `
          }
        </div>
        <div class="pane" style="background:var(--bg-surface);">
          <div class="inspector-section">
            <h4>Stopping Rule Diagnostics</h4>
            <div style="margin-bottom:8px;">Screened: <strong>${included + excluded} / ${state.screeningPool.length}</strong> (${pctDone}%)</div>
            <div class="progress-track"><div class="progress-fill" style="width:${pctDone}%"></div></div>
            <div style="margin-top:10px;font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-secondary);">
              <div>Included: ${included} · Excluded: ${excluded}</div>
              <div>Consecutive Excludes: ${state.consecutiveExcludes}${state.stoppingSuggested ? ' (STOPPING RULE REACHED)' : ''}</div>
              <div>Engine: Rust folio-review (${escapeHtml(state.screeningModelPreset)})</div>
            </div>
          </div>
          <div class="inspector-section">
            <h4>Top Ranked Unscreened Queue</h4>
            ${unscreened
              .slice(0, 12)
              .map(
                (u) => `
              <div style="padding:6px 0;border-bottom:1px solid var(--border-hairline);font-size:12px;">
                <span style="font-family:var(--font-mono);color:var(--accent-primary);">${(u.score * 100).toFixed(0)}%</span>
                ${escapeHtml(u.title.slice(0, 52))}
              </div>`
              )
              .join('')}
          </div>
        </div>
      </div>
    `
        : state.reviewSubtab === 'citations'
          ? `
      <div class="split-library">
        <div class="pane" style="position:relative;overflow:hidden;">
          <canvas id="citation-canvas" class="board-canvas"></canvas>
        </div>
        <div class="pane" style="background:var(--bg-surface);">
          <div class="inspector-section">
            <h4>Citation Graph Summary</h4>
            <div style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-secondary);">
              Nodes: ${state.liveCitationNet?.analysis.nodes.length ?? 6} · Edges: ${state.liveCitationNet?.edges.length ?? 6} · Leiden Communities: ${state.liveCitationNet?.analysis.community_count ?? 4}
            </div>
          </div>
          ${
            state.selectedCitationNode
              ? `
            <div class="inspector-section">
              <h4>Selected Node Metrics</h4>
              <div style="font-family:var(--font-serif);font-weight:600;margin-bottom:4px;">${escapeHtml(state.selectedCitationNode.label)}</div>
              <div style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-secondary);">
                Key: ${escapeHtml(state.selectedCitationNode.work_key)}<br/>
                PageRank: ${state.selectedCitationNode.pagerank.toFixed(4)}<br/>
                In-Degree (Cited By): ${state.selectedCitationNode.in_degree} · Out-Degree: ${state.selectedCitationNode.out_degree}<br/>
                Leiden Community: #${state.selectedCitationNode.community_id + 1}
              </div>
            </div>
          `
              : `<div class="inspector-section"><div style="font-size:12px;color:var(--ink-muted);">Click any node in the graph to inspect its PageRank, citation degrees, and Leiden community.</div></div>`
          }
          <div class="inspector-section">
            <h4>Top Co-Citations (Foundational Classics)</h4>
            ${
              (state.liveCitationNet?.analysis.top_cocitations ?? []).length === 0
                ? '<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--ink-muted);">Enrich papers by DOI or click Fetch Citations above to populate co-citation pairs.</div>'
                : state.liveCitationNet!.analysis.top_cocitations
                    .slice(0, 5)
                    .map(
                      (p) =>
                        `<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));padding:3px 0;">• ${escapeHtml(p.work_a.slice(0, 22))} ↔ ${escapeHtml(p.work_b.slice(0, 22))} (${p.shared_count})</div>`
                    )
                    .join('')
            }
          </div>
          <div class="inspector-section">
            <h4>Top Bibliographic Coupling</h4>
            ${
              (state.liveCitationNet?.analysis.top_bib_coupling ?? []).length === 0
                ? '<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--ink-muted);">Papers sharing outgoing references appear here automatically.</div>'
                : state.liveCitationNet!.analysis.top_bib_coupling
                    .slice(0, 5)
                    .map(
                      (p) =>
                        `<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));padding:3px 0;">• ${escapeHtml(p.work_a.slice(0, 22))} ↔ ${escapeHtml(p.work_b.slice(0, 22))} (${p.shared_count})</div>`
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    `
          : renderLiveExpeditionHtml(state.docs, state.autoTagRules, state.liveExpedition)
    }
  `;

  document.getElementById('sub-elas')?.addEventListener('click', () => {
    state.reviewSubtab = 'elas';
    renderWorkspace();
    void refreshReviewTabFromRust();
  });
  document.getElementById('sub-cit')?.addEventListener('click', () => {
    state.reviewSubtab = 'citations';
    renderWorkspace();
    void refreshReviewTabFromRust();
  });
  document.getElementById('sub-exp')?.addEventListener('click', () => {
    state.reviewSubtab = 'expedition';
    renderWorkspace();
    void refreshReviewTabFromRust();
  });

  document.getElementById('elas-model-select')?.addEventListener('change', (e) => {
    state.screeningModelPreset = (e.target as HTMLSelectElement)
      .value as AppState['screeningModelPreset'];
    void refreshReviewTabFromRust();
  });

  document.getElementById('btn-export-prisma')?.addEventListener('click', async () => {
    const csv = [
      'doc_id,title,year,venue,score,decision',
      ...state.screeningPool.map(
        (d) =>
          `"${d.id}","${d.title.replaceAll('"', '""')}",${d.year},"${d.venue.replaceAll('"', '""')}",${d.score.toFixed(4)},${d.decision === 1 ? 'include' : d.decision === -1 ? 'exclude' : 'unscreened'}`
      ),
    ].join('\n');
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: 'Export PRISMA Screening Decisions CSV',
        defaultPath: 'prisma-screening.csv',
        extensions: ['csv'],
      });
      if (!outPath) return;
      const wrote = await desktopStep<number>(
        'write_text_file',
        { outputPath: outPath, content: csv },
        'save the file',
        setToast
      );
      if (!wrote.ok) return;
      setToast(`Exported PRISMA CSV (${state.screeningPool.length} records) -> ${outPath}`);
    } else {
      triggerBrowserDownload('prisma-screening.csv', new TextEncoder().encode(csv), 'text/csv');
      setToast('Downloaded PRISMA screening CSV');
    }
  });

  document.getElementById('btn-link-manual-cit')?.addEventListener('click', async () => {
    const citing = window.prompt('Citing paper (citekey or DOI):', selDoc?.citekey || '');
    if (!citing || !citing.trim()) return;
    const cited = window.prompt('Cited paper (citekey or DOI):', '');
    if (!cited || !cited.trim()) return;
    const check = checkCitationLink(state.docs, citing, cited);
    if (!check.ok) {
      setToast(check.message);
      return;
    }
    if (!isTauriRuntime()) {
      setToast('Citation links are saved by the desktop app. Nothing was saved in this browser preview.');
      return;
    }
    try {
      const updated = await invokeDesktopOrThrow<CitationNetworkDto>('add_manual_citation_edge', {
        libraryId: state.activeLibraryId,
        citingKey: check.citing.citekey,
        citedKey: check.cited.citekey,
      });
      state.liveCitationNet = updated;
      setToast(`Saved citation link: @${check.citing.citekey} cites @${check.cited.citekey}`);
      renderWorkspace();
    } catch (err) {
      setToast(`Could not save the citation link: ${String(err)}`);
    }
  });

  document.getElementById('btn-fetch-live-cits')?.addEventListener('click', async () => {
    if (!selDoc || !isTauriRuntime()) {
      setToast('Live OpenCitations/OpenAlex citation graph fetcher runs inside Tauri Desktop');
      return;
    }
    setToast(`Fetching backward & forward citations for @${selDoc.citekey}...`);
    try {
      const added = await invokeDesktopOrThrow<number>('fetch_live_citations_for_doc', {
        libraryId: state.activeLibraryId,
        docId: selDoc.id,
      });
      setToast(`Added ${added} real citation edge(s) to the citation graph.`);
      await refreshReviewTabFromRust();
    } catch (err) {
      setToast(`Citation fetch note: ${String(err)}`);
    }
  });

  if (nextDoc) {
    const submitDecision = async (dec: 1 | -1) => {
      if (isTauriRuntime() && state.usingNativeVaultDocs) {
        const res = await desktopStep<ScreeningQueueDto>(
          'record_screening_decision',
          {
            libraryId: state.activeLibraryId,
            docId: nextDoc.id,
            decision: dec,
            predictedScore: nextDoc.score,
            modelPreset: state.screeningModelPreset,
          },
          'save the screening decision',
          setToast
        );
        if (!res.ok) return;
        const updated = res.value;
        {
          state.screeningPool = updated.items.map((it) => ({
            id: it.doc_id,
            title: it.title,
            authors: it.authors,
            year: it.year,
            venue: it.venue,
            abstract_text: it.abstract_text,
            score: it.score,
            decision: it.decision,
          }));
          state.consecutiveExcludes = updated.consecutive_irrelevant;
          state.stoppingSuggested = updated.stopping_suggested;
          setToast(
            `Saved. Re-ranked the ${state.screeningPool.filter((d) => d.decision === 0).length} records still to screen.`
          );
          renderApp();
          return;
        }
      }
      nextDoc.decision = dec;
      state.consecutiveExcludes = dec === 1 ? 0 : state.consecutiveExcludes + 1;
      setToast(dec === 1 ? `Included "${nextDoc.title.slice(0, 32)}..."` : `Excluded paper`);
      renderApp();
    };
    document.getElementById('btn-screen-inc')?.addEventListener('click', () => void submitDecision(1));
    document.getElementById('btn-screen-exc')?.addEventListener('click', () => void submitDecision(-1));
  }

  document.getElementById('btn-reset-screen')?.addEventListener('click', () => {
    state.screeningPool = structuredClone(SEED_SCREENING_POOL);
    state.consecutiveExcludes = 0;
    state.stoppingSuggested = false;
    renderApp();
  });

  document.getElementById('btn-run-expedition-rust')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('Real Rust Spherical K-Means c-TF-IDF + YAKE AutoTags run inside Tauri Desktop');
      return;
    }
    setToast('Computing c-TF-IDF Expedition clusters & persisting YAKE AutoTags...');
    const exp = await invokeDesktopReporting<ExpeditionDto>('run_expedition_and_autotags', {
      libraryId: state.activeLibraryId,
      whitelist: state.autoTagRules.whitelist,
      blacklist: state.autoTagRules.blacklist,
      numThemes: 3,
      persistTags: true,
    }, setToast);
    if (exp) {
      state.liveExpedition = exp;
      await hydrateFromNativeDesktop(true);
      setToast(`Found ${exp.themes.length} themes and updated the automatic tags on ${exp.tags_updated} papers.`);
      renderWorkspace();
    }
  });

  document.getElementById('btn-add-whitelist')?.addEventListener('click', () => {
    const inp = document.getElementById('input-whitelist-term') as HTMLInputElement | null;
    const term = inp?.value.trim().toLowerCase();
    if (term && !state.autoTagRules.whitelist.includes(term)) {
      state.autoTagRules.whitelist.push(term);
      setToast(`Added "${term}" to AutoTags whitelist`);
      renderWorkspace();
    }
  });
  document.getElementById('btn-add-blacklist')?.addEventListener('click', () => {
    const inp = document.getElementById('input-blacklist-term') as HTMLInputElement | null;
    const term = inp?.value.trim().toLowerCase();
    if (term && !state.autoTagRules.blacklist.includes(term)) {
      state.autoTagRules.blacklist.push(term);
      setToast(`Suppressed "${term}" in AutoTags blacklist`);
      renderWorkspace();
    }
  });

  if (state.reviewSubtab === 'citations') {
    const canvas = document.getElementById('citation-canvas') as HTMLCanvasElement | null;
    if (canvas) {
      renderedCitationNodes = drawLiveCitationNetwork(
        canvas,
        state.liveCitationNet,
        state.selectedCitationNode?.work_key ?? null
      );
      canvas.onclick = (ev) => {
        const rect = canvas.getBoundingClientRect();
        const x = ev.clientX - rect.left;
        const y = ev.clientY - rect.top;
        const hit = renderedCitationNodes.find((n) => Math.hypot(n.x - x, n.y - y) <= n.rad + 6);
        if (hit) {
          state.selectedCitationNode = hit;
          renderWorkspace();
        }
      };
    }
  }
}

// ============================================================================
// 8. Write & Publish (Editable Title/Author + @citekey Picker + Typst v0.15 + Real CSL)
// ============================================================================

async function refreshRustCslBibliography() {
  if (!isTauriRuntime() || state.docs.length === 0) return;
  const res = await invokeDesktop<[string[], string[]]>('render_library_csl_preview', {
    libraryId: state.activeLibraryId,
    citekeys: state.docs.slice(0, 10).map((d) => d.citekey),
    numeric: state.cslStyle === 'ieee' || state.cslStyle === 'nature',
  });
  if (res && res[1].length > 0) {
    state.rustCslBibLines = res[1];
    if (state.tab === 'publish') renderWorkspace();
  }
}

function buildFullTypstDocument(): string {
  return `#set page(paper: "a4", margin: 2.2cm)
#set text(size: 11pt)
#set heading(numbering: "1.1")

#align(center)[
  #text(size: 17pt, weight: "bold")[${state.manuscriptTitle}]
  #v(0.4em)
  #text(size: 11pt)[${state.manuscriptAuthor}]
]

${state.manuscriptBody}
`;
}

function renderPublishView(container: HTMLElement) {
  const mdBody = state.manuscriptBody
    .replace(/^= (.+)$/gm, '## $1')
    .replace(/@([a-zA-Z0-9_-]+)/g, '[@$1]');
  const latexBody = state.manuscriptBody
    .replace(/^= (.+)$/gm, '\\section{$1}')
    .replace(/@([a-zA-Z0-9_-]+)/g, '\\cite{$1}');

  const fullTypstSource = buildFullTypstDocument();
  const outputByFormat: Record<AppState['publishFormat'], string> = {
    typst: fullTypstSource,
    pandoc: `---\ntitle: "${state.manuscriptTitle}"\nauthor: "${state.manuscriptAuthor}"\nbibliography: library.bib\ncsl: ${state.cslStyle}.csl\n---\n\n${mdBody}`,
    latex: `\\documentclass[11pt]{article}\n\\usepackage[utf8]{inputenc}\n\\usepackage[backend=biber,style=${state.cslStyle === 'ieee' ? 'ieee' : 'authoryear'}]{biblatex}\n\\addbibresource{library.bib}\n\\title{${state.manuscriptTitle}}\n\\author{${state.manuscriptAuthor}}\n\\begin{document}\n\\maketitle\n\n${latexBody}\n\n\\printbibliography\n\\end{document}`,
    docx: `<!-- Folio Studio OOXML InCite Processor (word/document.xml) -->\n<!-- Replaces [@citekey] clusters with Hayagriva CSL 1.0.2 & appends References -->\n<w:body>\n  <w:p><w:r><w:t>${state.manuscriptTitle}</w:t></w:r></w:p>\n  <w:p><w:r><w:t>${mdBody.replace(/\n+/g, ' ')}</w:t></w:r></w:p>\n</w:body>`,
  };

  const renderedSource = outputByFormat[state.publishFormat];
  const formattedBib =
    state.rustCslBibLines.length > 0
      ? state.rustCslBibLines.join('\n\n')
      : state.docs
          .slice(0, 6)
          .map((d, idx) => {
            if (state.cslStyle === 'ieee' || state.cslStyle === 'nature') {
              return `[${idx + 1}] ${d.authors_display}, "${d.title}," ${d.venue}, ${d.year ?? 'n.d.'}.`;
            }
            return `${d.authors_display} (${d.year ?? 'n.d.'}). ${d.title}. ${d.venue}.${d.doi ? ` https://doi.org/${d.doi}` : ''}`;
          })
          .join('\n\n');

  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Write &amp; Publish — Embedded Typst v0.15 · CSL 1.0.2 · Word InCite</h1>
        <span class="workspace-subtitle">In-Process Pure-Rust Typst SVG &amp; PDF Compilation · Hayagriva + Citationberg · Annotation Reports</span>
      </div>
      <div class="toolbar">
        <select id="pub-format-select" class="select-ctrl">
          <option value="typst" ${state.publishFormat === 'typst' ? 'selected' : ''}>Typst (.typ)</option>
          <option value="pandoc" ${state.publishFormat === 'pandoc' ? 'selected' : ''}>Pandoc (.md)</option>
          <option value="latex" ${state.publishFormat === 'latex' ? 'selected' : ''}>LaTeX (.tex)</option>
          <option value="docx" ${state.publishFormat === 'docx' ? 'selected' : ''}>Word (.docx)</option>
        </select>
        <select id="csl-select" class="select-ctrl">
          <option value="apa" ${state.cslStyle === 'apa' ? 'selected' : ''}>CSL: APA 7th</option>
          <option value="ieee" ${state.cslStyle === 'ieee' ? 'selected' : ''}>CSL: IEEE</option>
          <option value="chicago" ${state.cslStyle === 'chicago' ? 'selected' : ''}>CSL: Chicago</option>
          <option value="nature" ${state.cslStyle === 'nature' ? 'selected' : ''}>CSL: Nature</option>
        </select>
        <button class="btn btn-primary" id="btn-compile-typst">Compile Typst (SVG + PDF)</button>
        ${state.compiledTypst ? `<button class="btn" id="btn-export-typst-pdf">Export PDF</button>` : ''}
        <button class="btn" id="btn-save-pub-file">Save Source</button>
        <button class="btn" id="btn-format-docx">Format .docx</button>
        <button class="btn" id="btn-gen-ann-rep">Annotation Report</button>
      </div>
    </div>

    <div class="split-2">
      <div class="pane" style="display:flex;flex-direction:column;">
        <div style="display:flex;gap:6px;padding:8px 12px;border-bottom:1px solid var(--border-hairline);background:var(--bg-chrome);flex-wrap:wrap;">
          <input id="pub-title-input" class="enrich-input" style="flex:2;min-width:180px;" value="${escapeHtml(state.manuscriptTitle)}" placeholder="Manuscript Title" />
          <input id="pub-author-input" class="enrich-input" style="flex:1;min-width:130px;" value="${escapeHtml(state.manuscriptAuthor)}" placeholder="Author(s)" />
          <select id="pub-cite-picker" class="select-ctrl">
            <option value="">+ Insert @citekey…</option>
            ${state.docs
              .slice(0, 30)
              .map((d) => `<option value="${escapeHtml(d.citekey)}">@${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 28))}</option>`)
              .join('')}
          </select>
        </div>
        <textarea id="typst-editor" class="note-editor-area" spellcheck="false">${escapeHtml(state.manuscriptBody)}</textarea>
      </div>
      <div class="pane reader-stage">
        ${
          state.typstCompileError
            ? `<div class="portal-figure-card" style="margin:0 0 12px;border-color:#dc2626;color:#dc2626;"><strong>Typst Compile Diagnostic:</strong> ${escapeHtml(state.typstCompileError)}</div>`
            : ''
        }
        ${
          state.publishFormat === 'typst' && state.compiledTypst
            ? `
          <div class="typst-svg-stack">
            <div style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--accent-success);">
              Compiled in-process by embedded Rust Typst v0.15 · ${state.compiledTypst.page_count} page(s) · PDF ready
            </div>
            ${state.compiledTypst.svg_pages
              .map((svg) => `<div class="typst-svg-page">${svg}</div>`)
              .join('')}
          </div>
        `
            : `
          <div class="paper-sheet" style="max-width:100%;">
            <h2 style="text-align:center;margin-bottom:4px;">${escapeHtml(state.manuscriptTitle)}</h2>
            <div style="text-align:center;font-family:var(--font-sans);font-size:12px;color:var(--ink-muted);margin-bottom:20px;">
              ${escapeHtml(state.manuscriptAuthor)} · Target: ${state.publishFormat.toUpperCase()} · CSL: ${state.cslStyle.toUpperCase()}
            </div>
            <pre class="code-block" style="margin-bottom:18px;">${escapeHtml(renderedSource)}</pre>
            <h3 style="font-size:16px;margin-bottom:8px;">Formatted Bibliography (${state.cslStyle.toUpperCase()}${state.rustCslBibLines.length > 0 ? ' · Hayagriva Rust CSL' : ''})</h3>
            <div style="font-size:13.5px;line-height:1.6;white-space:pre-wrap;">${escapeHtml(formattedBib)}</div>
          </div>
        `
        }
      </div>
    </div>
  `;

  document.getElementById('pub-title-input')?.addEventListener('input', (e) => {
    state.manuscriptTitle = (e.target as HTMLInputElement).value;
  });
  document.getElementById('pub-author-input')?.addEventListener('input', (e) => {
    state.manuscriptAuthor = (e.target as HTMLInputElement).value;
  });
  document.getElementById('pub-cite-picker')?.addEventListener('change', (e) => {
    const sel = e.target as HTMLSelectElement;
    if (!sel.value) return;
    state.manuscriptBody += ` @${sel.value}`;
    sel.value = '';
    renderWorkspace();
  });

  document.getElementById('pub-format-select')?.addEventListener('change', (e) => {
    state.publishFormat = (e.target as HTMLSelectElement).value as AppState['publishFormat'];
    renderApp();
  });
  document.getElementById('csl-select')?.addEventListener('change', (e) => {
    state.cslStyle = (e.target as HTMLSelectElement).value as AppState['cslStyle'];
    void refreshRustCslBibliography();
    renderApp();
  });
  document.getElementById('typst-editor')?.addEventListener('input', (e) => {
    state.manuscriptBody = (e.target as HTMLTextAreaElement).value;
  });

  document.getElementById('btn-compile-typst')?.addEventListener('click', async () => {
    state.publishFormat = 'typst';
    state.typstCompileError = null;
    if (isTauriRuntime()) {
      setToast('Compiling Typst v0.15 manuscript in-process (SVG + PDF)...');
      try {
        const res = await invokeDesktopOrThrow<CompiledTypstResult>('compile_typst_manuscript', {
          libraryId: state.activeLibraryId,
          typstSource: buildFullTypstDocument(),
        });
        state.compiledTypst = res;
        setToast(`Compiled ${res.page_count} page${res.page_count === 1 ? '' : 's'}. Click Export PDF to save.`);
      } catch (err) {
        state.typstCompileError = String(err);
        setToast(`Typst compile error: ${String(err)}`);
      }
      renderWorkspace();
    } else {
      setToast('Embedded pure-Rust Typst v0.15 compiler runs live inside Tauri Desktop & folio-cli compile-typst');
    }
  });

  document.getElementById('btn-export-typst-pdf')?.addEventListener('click', async () => {
    if (!state.compiledTypst) return;
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: 'Save Compiled Typst PDF',
        defaultPath: 'manuscript.pdf',
        extensions: ['pdf'],
      });
      if (!outPath) return;
      const written = await desktopStep<number>(
        'write_base64_file',
        { outputPath: outPath, bytesBase64: state.compiledTypst.pdf_base64 },
        'save the PDF',
        setToast
      );
      if (!written.ok) return;
      setToast(`Saved compiled Typst PDF (${written.value} bytes) to ${outPath}`);
    } else {
      triggerBrowserDownload(
        'manuscript.pdf',
        base64ToBytes(state.compiledTypst.pdf_base64),
        'application/pdf'
      );
    }
  });

  document.getElementById('btn-save-pub-file')?.addEventListener('click', async () => {
    const ext =
      state.publishFormat === 'typst'
        ? 'typ'
        : state.publishFormat === 'latex'
          ? 'tex'
          : 'md';
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: `Save ${state.publishFormat.toUpperCase()} Source`,
        defaultPath: `manuscript.${ext}`,
        extensions: [ext],
      });
      if (!outPath) return;
      const wrote = await desktopStep<number>(
        'write_text_file',
        { outputPath: outPath, content: renderedSource },
        'save the file',
        setToast
      );
      if (!wrote.ok) return;
      setToast(`Saved manuscript source -> ${outPath}`);
    } else {
      navigator.clipboard?.writeText(renderedSource).catch(() => {});
      triggerBrowserDownload(`manuscript.${ext}`, new TextEncoder().encode(renderedSource), 'text/plain');
      setToast(`Exported manuscript.${ext}`);
    }
  });

  document.getElementById('btn-format-docx')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('Native .docx Hayagriva CSL citation formatter runs inside Tauri Desktop');
      return;
    }
    const picked = await pickNativeFiles({
      title: 'Select Word .docx Manuscript',
      multiple: false,
      extensions: ['docx'],
    });
    if (!picked || picked.length === 0) return;
    const outPath = await pickNativeSavePath({
      title: 'Save Formatted Word .docx',
      defaultPath: 'formatted-manuscript.docx',
      extensions: ['docx'],
    });
    if (!outPath) return;
    const count = await desktopStep<number>(
      'format_docx_file',
      {
        libraryId: state.activeLibraryId,
        inputPath: picked[0],
        outputPath: outPath,
        citekeys: state.docs.map((d) => d.citekey),
        numeric: state.cslStyle === 'ieee' || state.cslStyle === 'nature',
      },
      'format the Word file',
      setToast
    );
    if (!count.ok) return;
    setToast(`Formatted ${count.value} citations and added the reference list in ${outPath}`);
  });

  document.getElementById('btn-gen-ann-rep')?.addEventListener('click', async () => {
    if (isTauriRuntime()) {
      const rep = await invokeDesktopReporting<[number, string]>('generate_annotation_report_md', {
        libraryId: state.activeLibraryId,
        title: `${state.manuscriptTitle} — Annotation Report`,
      }, setToast);
      if (rep) {
        const outPath = await pickNativeSavePath({
          title: 'Save Markdown Annotation Report',
          defaultPath: 'annotation-report.md',
          extensions: ['md'],
        });
        if (outPath) {
          const wrote = await desktopStep<number>(
            'write_text_file',
            { outputPath: outPath, content: rep[1] },
            'save the file',
            setToast
          );
          if (!wrote.ok) return;
          setToast(`Saved Rust Annotation Report (${rep[0]} entries) -> ${outPath}`);
        } else {
          navigator.clipboard?.writeText(rep[1]).catch(() => {});
          setToast(`Copied Rust Annotation Report (${rep[0]} entries) to clipboard`);
        }
        return;
      }
    }
    const report = state.docs
      .map(
        (d) =>
          `## ${d.title} (@${d.citekey})\n- Stage: ${d.reading_stage} | Rating: ${d.rating}/5\n- Key Excerpt: ${d.abstract_text}`
      )
      .join('\n\n');
    navigator.clipboard?.writeText(report).catch(() => {});
    setToast(`Generated Markdown Annotation Report across ${state.docs.length} documents`);
  });
}

// ============================================================================
// 9. Classic Qiqqa Configuration (Shift+F1) + Model Packs, Watch Folders & Sync
// ============================================================================

function renderQiqqaConfigTab(container: HTMLElement) {
  renderQiqqaConfigurationView(container, {
    cfg: state.qConfig,
    touchMode: state.touchMode,
    activeLibraryId: state.activeLibraryId,
    docsCount: state.docs.length,
    modelPacks: state.modelPacks,
    watchFolders: state.watchFolders,
    lastSyncInfo: state.lastSyncInfo,
    daemonStatus: state.daemonStatus,
    connector: state.connectorSettings,

    onRerender: () => renderWorkspace(),
    onApplyAppearance: () => {
      state.theme = state.qConfig.darkMode ? 'dark' : 'qiqqa';
      state.smartDarkInvert = state.qConfig.smartDarkInvert;
      state.startPage.ocrPaused = state.qConfig.ocrPaused;
      renderApp();
    },
    onToggleTouchMode: () => {
      state.touchMode = !state.touchMode;
      state.inkPenOnly = state.touchMode;
      setToast(
        state.touchMode
          ? 'Touchscreen & Stylus Mode ON — larger hit targets & palm rejection enabled'
          : 'Desktop Mouse/Keyboard Density restored'
      );
      renderApp();
    },
    onResetDismissedBanners: () => {
      state.libFilters.hideEmptyBanner = false;
      state.libFilters.hideMissingBibBanner = false;
      setToast('Reset dismissed Library & Tutorial banners');
      renderWorkspace();
    },
    onImportQiqqa: () => void handleImportQiqqa(),
    onImportZotero: () => void handleImportZotero(),
    onMigrateQiqqaDocx: () => void handleMigrateLegacyQiqqaDocx(),
    onRefreshExpedition: () => void refreshExpeditionFromRust(state.expeditionState.numThemes),
    onAddWatchFolder: () => void handleAddWatchFolder(),
    onScanWatchFolders: () => void handleScanWatchFolders(),
    onRunCloudSync: () => void handleRunCloudSync(),
    onStartLanListener: () => void handleStartLanListener(),
    onStopLanListener: () => void handleStopLanListener(),
    onSyncLanPeer: (peerAddr, pairingCode) => void handleSyncLanPeer(peerAddr, pairingCode),
    onTestBrowserCapture: () => void handleTestBrowserCapture(),
    onCopyConnectorToken: () => {
      const token = state.connectorSettings?.token;
      if (!token) return;
      void navigator.clipboard
        .writeText(token)
        .then(() => setToast('Copied the connector token. Paste it into the extension.'))
        .catch(() => setToast('Could not copy. Select the token and copy it by hand.'));
    },
    onRegenerateConnectorToken: async () => {
      if (!window.confirm('Make a new connector token? The extension stops saving until you paste the new token into it.')) return;
      const step = await desktopStep<{ token: string; allowZoteroConnector: boolean }>(
        'regenerate_connector_token',
        {},
        'make a new connector token',
        setToast
      );
      if (!step.ok) return;
      state.connectorSettings = step.value;
      setToast('Made a new connector token. Paste it into the extension.');
      renderWorkspace();
    },
    onSetAllowZoteroConnector: async (allow) => {
      const step = await desktopStep<{ token: string; allowZoteroConnector: boolean }>(
        'set_connector_allow_zotero',
        { allow },
        'change the Zotero Connector setting',
        setToast
      );
      if (step.ok) state.connectorSettings = step.value;
      setToast(
        step.ok
          ? allow
            ? 'The connector now also accepts the Zotero Connector.'
            : 'The connector now accepts only the Folio extension with its token.'
          : 'The Zotero Connector setting was not changed.'
      );
      renderWorkspace();
    },
    onPingAnkiConnect: () => void handlePingAnkiConnect(),
    onRefreshModelPacks: async () => {
      state.modelPacks = await fetchModelPackDiagnostics();
      setToast(`Verified ${state.modelPacks.length} MIT/Apache-2.0 CPU Model Packs`);
      renderWorkspace();
    },
    onDownloadModelPack: async (packId, url) => {
      if (!url) {
        setToast(`Enter an HTTPS artifact URL for ${packId}`);
        return;
      }
      if (!isTauriRuntime()) {
        setToast(`Streaming BLAKE3 installer for ${packId} runs natively inside Tauri Desktop`);
        return;
      }
      setToast(`Streaming & BLAKE3-verifying ${packId}...`);
      try {
        const receipt = await invokeDesktopOrThrow<{ bytes_written: number; blake3_hex: string }>(
          'download_model_pack',
          { packId, url }
        );
        state.modelPacks = await fetchModelPackDiagnostics();
        setToast(
          `Installed ${packId} (${Math.round(receipt.bytes_written / 1024)} KB · BLAKE3 ${receipt.blake3_hex.slice(0, 12)}...)`
        );
        renderWorkspace();
      } catch (err) {
        setToast(`Model Pack download rejected: ${String(err)}`);
      }
    },
    onUninstallModelPack: async (packId) => {
      const removed = await desktopStep('uninstall_model_pack', { packId }, 'remove the model pack', setToast);
      state.modelPacks = await fetchModelPackDiagnostics();
      if (removed.ok) setToast(`Removed local model pack ${packId}`);
      renderWorkspace();
    },
    onOpenAppearanceDrawer: () => openQuickAppearanceDrawerNow(),
    onToast: setToast,
  });
}

// ============================================================================
// Global Classic Qiqqa Keyboard Shortcuts & Boot
// ============================================================================

if (isPortalWindowMode()) {
  void mountTearOffPortalWindow();
} else {
  window.addEventListener('keydown', (e) => {
    const activeEl = document.activeElement;
    const isTyping =
      activeEl instanceof HTMLInputElement ||
      activeEl instanceof HTMLTextAreaElement ||
      activeEl instanceof HTMLSelectElement ||
      (activeEl instanceof HTMLElement && activeEl.isContentEditable);

    const hlPopover = document.getElementById('qiqqa-hl-popover');
    const popupMenu = document.querySelector('.aug-popup-menu') as HTMLElement | null;
    const drawerBackdrop = document.querySelector('.q-drawer-backdrop') as HTMLElement | null;
    const modalBackdrops = Array.from(
      document.querySelectorAll('.qiqqa-modal-backdrop')
    ) as HTMLElement[];
    const topModal = modalBackdrops[modalBackdrops.length - 1] ?? null;

    if (e.key === 'Escape') {
      if (hlPopover) {
        e.preventDefault();
        hlPopover.remove();
        return;
      }
      if (popupMenu) {
        e.preventDefault();
        popupMenu.remove();
        return;
      }
      if (topModal) {
        e.preventDefault();
        const closeBtn = topModal.querySelector(
          '[data-close-modal], .qiqqa-modal-close, #cmd-close, #blm-close, #pop-inc-close, #qman-close, #sr-close, #qssm-close, #chm-close, #qae-close, #qsh-close, #bwl-close, #qbpm-close, #fam-close, #qcm-close, #rpm-close, #ubx-close, #bcf-close'
        ) as HTMLButtonElement | null;
        if (closeBtn) closeBtn.click();
        else topModal.remove();
        return;
      }
      if (drawerBackdrop) {
        e.preventDefault();
        drawerBackdrop.remove();
        return;
      }
    }

    // Customizable keymap (Classic Qiqqa by default: F1 Home, Shift+F1 Configuration, Ctrl+K palette…).
    const chord = eventToChord(e);
    const action = chord ? matchShortcut(getActiveKeymap(), chord) : null;

    // While a modal dialog or appearance drawer is open, only the command palette may punch through;
    // background tab/layout shortcuts must not mutate the workspace underneath.
    if (topModal || drawerBackdrop) {
      if (action === 'palette' && !isBareChord(chord)) {
        e.preventDefault();
        if (topModal) {
          const closeBtn = topModal.querySelector(
            '[data-close-modal], .qiqqa-modal-close, #cmd-close, #blm-close, #pop-inc-close, #qman-close, #sr-close, #qssm-close, #chm-close, #qae-close, #qsh-close, #bwl-close, #qbpm-close, #fam-close, #qcm-close, #rpm-close, #ubx-close, #bcf-close'
          ) as HTMLButtonElement | null;
          if (closeBtn) closeBtn.click();
          else topModal.remove();
        }
        if (drawerBackdrop) drawerBackdrop.remove();
        openUniversalCommandPaletteNow();
      }
      return;
    }

    if (action) {
      // Bare chords (":" "/" "Shift+L") never fire while the user is typing.
      if (isTyping && isBareChord(chord)) return;
      if (runShortcutAction(action, isTyping)) {
        e.preventDefault();
        return;
      }
    }

    // Ink Undo/Redo shortcuts
    if (state.tab === 'ink' && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      document.getElementById(e.shiftKey ? 'btn-ink-redo' : 'btn-ink-undo')?.click();
    } else if (state.tab === 'ink' && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      document.getElementById('btn-ink-redo')?.click();
    }
  });

  setupGlobalDragAndDrop();
  installSvgTextScaler();
  mountPendingUnifiedBackupLibrary();
  applyUiCustomizationToDom();
  installToolbarDisclosureEngine();
  onUiCustomizationChange(() => {
    applyUiCustomizationToDom();
    refreshChordLabels();
  });
  onVaultSyncStatus((st) => {
    const el = document.getElementById('sb-vault-status');
    if (el) el.textContent = describeVaultSyncStatus(st);
  });
  installResearchBus({
    getDocs: () => state.docs,
    getExtra: (d) => getDocExtra(d),
    rewriteInMemoryCitekey: (from, to) => rewriteCitekeyInMemory(from, to),
    onNewSrsCards: (cards) => {
      state.srsCards = [...cards, ...state.srsCards];
    },
    onRefreshVisibleSuites: () => {
      const visible = Object.values(state.dockLayout.activeTabByGroup)
        .map((id) => state.dockLayout.tabs.find((t) => t.id === id)?.kind)
        .filter(Boolean);
      if (visible.some((k) => k === 'knowledge_suite' || k === 'shelf3d' || k === 'office_stats' || k === 'matrix' || k === 'srs')) {
        renderWorkspace();
      }
    },
    onOpenProvenance: (prov) => {
      const doc = state.docs.find((d) => d.id === prov.docId || (prov.citekey && d.citekey === prov.citekey));
      if (!doc) {
        setToast(`Source paper @${prov.citekey ?? prov.docId} is not in this library`);
        return;
      }
      openDocInReader(doc.id, prov.page);
      flashProvenanceRect(prov);
    },
    onToast: setToast,
  });
  renderApp();
  rebaselineResearchGraph();
  void setupNativeDaemonListeners();
  void hydrateFromNativeDesktop();
  prefetchSuitesWhenIdle();
}
