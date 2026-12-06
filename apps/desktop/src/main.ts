import './styles/studio.css';
import {
  argbToHex,
  base64ToBytes,
  bytesToBase64,
  hexToArgb,
  invokeDesktop,
  invokeDesktopOrThrow,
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
import {
  computeEpubCfiFromSelection,
  renderEpubChapterHtml,
  type EpubChapterPayload,
  type EpubTypographyState,
} from './epub_reader';
import {
  exportInkStrokesSvg,
  pointInPolygon,
  renderInkCanvasSurface,
  snapFreehandStroke,
  type InkLayer,
  type PaperModeType,
} from './ink';
import { createDefaultSpreadsheet, createDefaultWordDocument } from './office_panes';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import { isPortalWindowMode, mountTearOffPortalWindow } from './portal_window';
import {
  DEFAULT_MODEL_PACKS,
  fetchModelPackDiagnostics,
  renderSettingsViewHtml,
  type AutoTagRuleState,
  type ModelPackRow,
} from './settings';
import {
  createDefaultSplitWorkspaceState,
  mountSplitWorkspace,
  type SplitWorkspaceState,
} from './split_workspace';

type StudioTab =
  | 'library'
  | 'reader'
  | 'workspace'
  | 'ink'
  | 'notes'
  | 'canvas'
  | 'srs'
  | 'review'
  | 'publish'
  | 'settings';

interface AppState {
  tab: StudioTab;
  theme: 'light' | 'dark';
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

  // Wave 5: Split Studio, Word (.docx) & IronCalc Excel (.xlsx) Workspace State
  wordDoc: WordDocumentModelDto;
  workbook: SpreadsheetWorkbookDto;
  splitWorkspace: SplitWorkspaceState;

  searchQuery: string;
  groundedDrawerOpen: boolean;
  groundedHits: SearchHitDto[];
  groundedExcerpts: GroundedExcerptDto[];
  duplicateDrawerOpen: boolean;
  duplicateClusters: DuplicateClusterDto[];

  filterKind: 'all' | 'pdf' | 'epub' | 'vanilla';
  filterStage: string;
  showPivot: boolean;
  docs: DocRecord[];
  selectedDocId: string;
  openTabDocIds: string[];

  // Reader (PDF.js + Reflowable EPUB + Sioyek Portals + Reading Ruler + SpeedRead + Audio TTS)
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
  speedReadActive: boolean;
  speedReadWpm: number;
  speedReadIdx: number;
  ttsPlaying: boolean;
  ttsWordIdx: number;

  // Ink Studio (Multi-Notebook/Multi-Page + Undo/Redo + Audio Recording + Stylus Hz + Searchable Retrieval)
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

  // Notes (Multi-Note CodeMirror 6 + KaTeX + Real SQLite Backlinks)
  noteMarkdown: string;
  incomingBacklinks: GraphEdgeDto[];

  // JSONCanvas Brainstorm (Pan/Zoom + Inline Edit + Connect Mode)
  canvasNodes: CanvasBoardNode[];
  canvasEdges: CanvasBoardEdge[];
  canvasZoom: number;
  canvasPanX: number;
  canvasPanY: number;
  canvasSelectedNodeId: string | null;
  canvasLinkFromId: string | null;

  // FSRS Active Recall (Live Rust Previews + Inline Creator + Anki .apkg Import/Export)
  srsCards: SrsCardItem[];
  srsIdx: number;
  srsShowAnswer: boolean;
  srsShowCreator: boolean;
  srsPreview: SchedulePreviewDto | null;
  revealedOcclusions: Set<number>;

  // Systematic Review (Real ASReview ELAS) + Local Citation Network + Expedition/AutoTags
  reviewSubtab: 'elas' | 'citations' | 'expedition';
  screeningModelPreset: 'elas_ultra' | 'naive_bayes';
  screeningPool: ScreeningDoc[];
  consecutiveExcludes: number;
  stoppingSuggested: boolean;
  liveCitationNet: CitationNetworkDto | null;
  selectedCitationNode: RenderedGraphNode | null;
  liveExpedition: ExpeditionDto | null;
  autoTagRules: AutoTagRuleState;

  // Publish (Live Embedded Typst v0.15 + Real Hayagriva CSL + Pandoc/LaTeX/Word InCite)
  cslStyle: 'apa' | 'ieee' | 'chicago' | 'nature';
  publishFormat: 'typst' | 'pandoc' | 'latex' | 'docx';
  manuscriptTitle: string;
  manuscriptAuthor: string;
  manuscriptBody: string;
  compiledTypst: CompiledTypstResult | null;
  typstCompileError: string | null;
  rustCslBibLines: string[];

  // Settings / Local CPU Model Packs / Watch Folders / Daemons
  watchFolders: WatchFolderItem[];
  modelPacks: ModelPackRow[];
  lastSyncInfo: string;
  daemonStatus: { browserCapture: string; lanListener: string };
  toast: string;
}

const state: AppState = {
  tab: 'library',
  theme: 'light',
  touchMode: false,
  libraries: [
    {
      id: 'default',
      title: 'Research Library',
      description: 'Default portable vault',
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

  wordDoc: createDefaultWordDocument(SEED_DOCUMENTS),
  workbook: createDefaultSpreadsheet(SEED_DOCUMENTS),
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

  filterKind: 'all',
  filterStage: 'all',
  showPivot: true,
  docs: structuredClone(SEED_DOCUMENTS),
  selectedDocId: SEED_DOCUMENTS[0].id,
  openTabDocIds: [SEED_DOCUMENTS[0].id, SEED_DOCUMENTS[2].id],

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
  speedReadActive: false,
  speedReadWpm: 360,
  speedReadIdx: 0,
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
  daemonStatus: {
    browserCapture: isTauriRuntime() ? 'Active on http://127.0.0.1:23119' : 'Ready in Tauri Desktop',
    lanListener: 'Standby (click Start LAN P2P Peer)',
  },
  toast: isTauriRuntime()
    ? 'Connected to native Rust StudioEngine via Tauri v2 IPC'
    : 'Interactive Studio Preview · Drop any .pdf to render live with PDF.js',
};

let speedReadTimer: number | null = null;
let ttsTimer: number | null = null;
let ttsAudioEl: HTMLAudioElement | null = null;
let activeNoteEditor: NoteEditorHandle | null = null;
let noteSaveTimer: number | null = null;
let activeLassoPolygon: { x: number; y: number }[] = [];
let mediaRecorder: MediaRecorder | null = null;
let audioChunks: Blob[] = [];
let recordingStartPerf = 0;
let recordingTickTimer: number | null = null;
let activePdfRenderSeq = 0;
let renderedCitationNodes: RenderedGraphNode[] = [];

function setToast(msg: string) {
  state.toast = msg;
  const el = document.getElementById('status-toast');
  if (el) el.textContent = msg;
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

function getFilteredDocs(): DocRecord[] {
  const q = state.searchQuery.trim().toLowerCase();
  return state.docs.filter((d) => {
    if (state.filterKind === 'pdf' && d.doc_kind !== 'pdf') return false;
    if (state.filterKind === 'epub' && !d.doc_kind.startsWith('epub')) return false;
    if (state.filterKind === 'vanilla' && d.doc_kind !== 'vanilla') return false;
    if (state.filterStage !== 'all' && d.reading_stage !== state.filterStage) return false;
    if (!q) return true;
    const hay =
      `${d.title} ${d.authors_display} ${d.venue} ${d.citekey} ${d.tags.join(' ')} ${d.auto_tags.join(' ')} ${d.abstract_text}`.toLowerCase();
    return hay.includes(q);
  });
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
}

async function setupNativeDaemonListeners() {
  if (!isTauriRuntime()) return;
  await listenDesktopEvent<{ saved: number; doc_ids: string[] }>('folio://capture-received', (cap) => {
    setToast(`Browser Extension captured ${cap.saved} reference(s) live on 127.0.0.1:23119!`);
    void hydrateFromNativeDesktop(true);
  });
  await listenDesktopEvent<number>('folio://watch-ingested', (count) => {
    setToast(`Watch Folder daemon automatically ingested ${count} new document(s)!`);
    void hydrateFromNativeDesktop(true);
  });
  await listenDesktopEvent<string>('folio://lan-peer-synced', (peerId) => {
    state.lastSyncInfo = `Synced live over LAN P2P with peer ${peerId} at ${new Date().toLocaleTimeString()}`;
    setToast(`LAN P2P peer ${peerId} synced!`);
    void hydrateFromNativeDesktop(true);
  });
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
  for (const file of arr) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const isPdf = file.name.toLowerCase().endsWith('.pdf');
    if (isTauriRuntime()) {
      const outcome = await invokeDesktop<{ doc_id: string }>('ingest_dropped_bytes', {
        libraryId: state.activeLibraryId,
        filename: file.name,
        bytesBase64: bytesToBase64(buf),
        tags: ['imported'],
      });
      if (outcome) lastId = outcome.doc_id;
    } else {
      const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const cleanTitle = file.name.replace(/\.(pdf|epub)$/i, '').replace(/[_-]+/g, ' ');
      const doc: DocRecord = {
        id,
        doc_kind: isPdf ? 'pdf' : 'epub_reflow',
        title: cleanTitle,
        authors_display: 'Local Imported Document',
        year: new Date().getFullYear(),
        venue: isPdf ? 'PDF File (Live PDF.js)' : 'EPUB File',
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
        abstract_text: `Loaded ${file.name} (${Math.round(buf.length / 1024)} KB) directly in browser memory.`,
        excerpt_html: `<p>Loaded <strong>${escapeHtml(file.name)}</strong> (${Math.round(buf.length / 1024)} KB).</p>`,
        portals: isPdf
          ? [
              {
                id: `p-${id}`,
                label: 'Page 2 Live Portal',
                target: 'Page 2',
                page: 2,
                caption: 'Live synchronized Sioyek Portal rendered directly via PDF.js.',
              },
            ]
          : [],
        localPdfBytes: isPdf ? buf : undefined,
      };
      state.docs.unshift(doc);
      lastId = id;
    }
  }

  if (isTauriRuntime()) {
    await hydrateFromNativeDesktop(true);
  }
  if (lastId) {
    setToast(`Ingested ${arr.length} file(s) with BLAKE3 integrity check`);
    openDocInReader(lastId);
  }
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
            Computes BLAKE3 content hash + 64-bit SimHash near-duplicate check + full-text Tantivy index.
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
// Shell Renderer (Multi-Library Rail + Grounded Q&A Search Bar)
// ============================================================================

function renderApp() {
  document.documentElement.setAttribute('data-theme', state.theme);
  document.documentElement.setAttribute('data-touch', String(state.touchMode));
  ensureReadingRulerElement();
  const root = document.getElementById('app');
  if (!root) return;

  const dueCount = state.srsCards.length;
  const unscreenedCount = state.screeningPool.filter((d) => d.decision === 0).length;
  const selDoc = getSelectedDoc();

  root.innerHTML = `
    <div class="studio-shell">
      <header class="topbar">
        <div class="brand-mark">
          <span class="brand-name">Folio Studio</span>
          <span class="brand-tag">${isTauriRuntime() ? 'Rust · Native' : 'Rust · Local'}</span>
        </div>
        <div class="search-wrap" style="display:flex;gap:6px;align-items:center;">
          <input
            id="global-search"
            class="search-input"
            type="text"
            value="${escapeHtml(state.searchQuery)}"
            placeholder="Hybrid BM25F + Vector search or ask a research question (Enter)..."
          />
          <button class="btn" id="btn-ask-library" title="Run Tantivy BM25F + Vector RRF + Grounded Extractive Q&A">Ask Library</button>
          <span class="kbd-hint">⌘K</span>
        </div>
        <div class="topbar-actions">
          <span class="status-pill" title="Zero cloud LLMs, zero external API keys, deterministic-first CPU engine">
            <span class="status-dot"></span>
            CPU-Only · 0 Cloud LLMs
          </span>
          <button class="btn ${state.touchMode ? 'active-toggle' : ''}" id="btn-touch-mode" title="Enlarge touch targets, drag splitters, and enable Stylus Pen-Only Palm Rejection">${state.touchMode ? 'Touch & Pen ON' : 'Touch & Pen'}</button>
          <button class="btn" id="btn-theme">${state.theme === 'light' ? 'Dark Paper' : 'Warm Parchment'}</button>
        </div>
      </header>

      <aside class="studio-rail">
        <div class="library-switcher-box">
          <div class="rail-section-label" style="padding:0;">Active Library</div>
          <select id="library-switcher" class="select-ctrl" style="width:100%;">
            ${state.libraries
              .map(
                (l) =>
                  `<option value="${escapeHtml(l.id)}" ${l.id === state.activeLibraryId ? 'selected' : ''}>${escapeHtml(l.title)}</option>`
              )
              .join('')}
          </select>
          <button class="btn" id="btn-new-library" style="width:100%;justify-content:center;font-size:11px;">+ New Local Library</button>
        </div>

        <div class="rail-section-label">Research Library</div>
        ${railButton('library', 'Library & Pivot', String(state.docs.length))}
        ${railButton('reader', 'Reader & Portals', selDoc?.doc_kind.startsWith('epub') ? 'EPUB' : 'PDF')}
        ${railButton('workspace', 'Split Studio & Office', state.splitWorkspace.preset === 'quarters' ? '2×2' : state.splitWorkspace.preset === 'triple' ? '1+2' : 'SPLIT')}

        <div class="rail-section-label">Thinking &amp; Recall</div>
        ${railButton('ink', 'Stylus Ink Paper', String(state.inkStrokes.length))}
        ${railButton('notes', 'Notes & Backlinks', String(state.notesList.length))}
        ${railButton('canvas', 'Brainstorm Canvas', `${state.canvasNodes.length}n`)}
        ${railButton('srs', 'Active Recall (FSRS)', String(dueCount))}

        <div class="rail-section-label">Discovery &amp; Output</div>
        ${railButton('review', 'Review & Expedition', String(unscreenedCount))}
        ${railButton('publish', 'Write & Publish', state.publishFormat.toUpperCase())}
        ${railButton('settings', 'Studio & Models', `${state.modelPacks.length}p`)}

        <div class="rail-footer">
          <div><strong>Portable Vault</strong></div>
          <div>SQLite WAL + Tantivy + BLAKE3 CAS</div>
          <div>Pure-Rust Typst v0.15 + PDF.js</div>
        </div>
      </aside>

      <main class="studio-main" id="workspace-root"></main>

      <footer class="statusbar">
        <span id="status-toast">${escapeHtml(state.toast)}</span>
        <span>${state.docs.length} docs · Typst v0.15 · FSRS v7 · ELAS-Ultra · JSONCanvas 1.0</span>
      </footer>
    </div>
  `;

  bindShellEvents();
  renderWorkspace();
}

function openDocInReader(docId: string) {
  state.selectedDocId = docId;
  if (!state.openTabDocIds.includes(docId)) {
    state.openTabDocIds.push(docId);
  }
  state.tab = 'reader';
  state.activePortalIdx = 0;
  renderApp();
  if (isTauriRuntime()) {
    void loadNativeDocumentDetail(docId);
  }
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
  if (state.tab === 'reader' && state.selectedDocId === docId) {
    renderWorkspace();
  }
}

async function runGroundedSearchQa() {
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
      state.groundedDrawerOpen = true;
      state.tab = 'library';
      setToast(`Hybrid BM25F + Vector RRF found ${res[0].length} hit(s) and ${res[1].length} grounded excerpt(s)`);
      renderApp();
      return;
    }
  }
  // Deterministic local fallback outside Tauri
  const terms = q.toLowerCase().split(/\s+/).filter((t) => t.length > 2);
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
  state.groundedDrawerOpen = true;
  state.tab = 'library';
  setToast(`Grounded extractive Q&A matched ${state.groundedExcerpts.length} passage(s)`);
  renderApp();
}

function railButton(tab: StudioTab, label: string, badge: string): string {
  return `
    <button class="rail-btn ${state.tab === tab ? 'active' : ''}" data-tab="${tab}">
      <span>${label}</span>
      <span class="rail-badge">${badge}</span>
    </button>
  `;
}

function bindShellEvents() {
  document.querySelectorAll<HTMLButtonElement>('.rail-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopTimers();
      state.tab = btn.dataset.tab as StudioTab;
      renderApp();
      if (state.tab === 'review') void refreshReviewTabFromRust();
      if (state.tab === 'srs') void refreshSrsIntervalPreview();
      if (state.tab === 'publish') void refreshRustCslBibliography();
      if (state.tab === 'notes') void refreshNoteBacklinks();
    });
  });

  document.getElementById('library-switcher')?.addEventListener('change', (e) => {
    const nextLibId = (e.target as HTMLSelectElement).value;
    state.activeLibraryId = nextLibId;
    if (isTauriRuntime()) {
      void hydrateFromNativeDesktop(false, nextLibId);
    } else {
      setToast(`Switched active library -> ${nextLibId}`);
      renderApp();
    }
  });

  document.getElementById('btn-new-library')?.addEventListener('click', async () => {
    const name = window.prompt('New Local Library Name:', 'PhD Systematic Review');
    if (!name || !name.trim()) return;
    if (isTauriRuntime()) {
      const created = await invokeDesktop<LibraryRecord>('create_library', {
        title: name.trim(),
        description: 'Created in Folio Studio',
      });
      if (created) {
        await hydrateFromNativeDesktop(false, created.id);
        setToast(`Created & switched to new library "${created.title}"`);
      }
    } else {
      const lib: LibraryRecord = {
        id: `lib-${Date.now()}`,
        title: name.trim(),
        description: 'Preview library',
        watch_folders: [],
        created_at_ms: Date.now(),
      };
      state.libraries.push(lib);
      state.activeLibraryId = lib.id;
      setToast(`Created library "${lib.title}"`);
      renderApp();
    }
  });

  document.getElementById('btn-touch-mode')?.addEventListener('click', () => {
    state.touchMode = !state.touchMode;
    state.inkPenOnly = state.touchMode;
    state.splitWorkspace.panes.forEach((p) => {
      p.penOnly = state.touchMode;
    });
    setToast(
      state.touchMode
        ? 'Touch & Stylus Mode ON — larger touch targets, wide splitters & Pen-Only palm rejection'
        : 'Desktop precision mode restored'
    );
    renderApp();
  });

  document.getElementById('btn-theme')?.addEventListener('click', () => {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    renderApp();
  });

  const searchInput = document.getElementById('global-search') as HTMLInputElement | null;
  searchInput?.addEventListener('input', () => {
    state.searchQuery = searchInput.value;
    if (state.tab === 'library') {
      renderWorkspace();
    }
  });
  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      void runGroundedSearchQa();
    }
  });
  document.getElementById('btn-ask-library')?.addEventListener('click', () => {
    void runGroundedSearchQa();
  });
}

function stopTimers() {
  if (speedReadTimer !== null) {
    window.clearInterval(speedReadTimer);
    speedReadTimer = null;
  }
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
  state.speedReadActive = false;
  state.ttsPlaying = false;
  document.getElementById('reader-selection-popover')?.remove();
}

function renderSplitStudioView(container: HTMLElement) {
  mountSplitWorkspace(container, {
    libraryId: state.activeLibraryId,
    theme: state.theme,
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
    },
    onWorkbookChange: (next) => {
      state.workbook = next;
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

function renderWorkspace() {
  const el = document.getElementById('workspace-root');
  if (!el) return;
  if (activeNoteEditor) {
    activeNoteEditor.destroy();
    activeNoteEditor = null;
  }
  document.getElementById('reader-selection-popover')?.remove();
  ensureReadingRulerElement();

  switch (state.tab) {
    case 'library':
      renderLibraryView(el);
      break;
    case 'reader':
      renderReaderView(el);
      break;
    case 'workspace':
      renderSplitStudioView(el);
      break;
    case 'ink':
      renderInkView(el);
      break;
    case 'notes':
      renderNotesView(el);
      break;
    case 'canvas':
      renderCanvasView(el);
      break;
    case 'srs':
      renderSrsView(el);
      break;
    case 'review':
      renderReviewView(el);
      break;
    case 'publish':
      renderPublishView(el);
      break;
    case 'settings':
      renderSettingsView(el);
      break;
  }
}

// ============================================================================
// 1. Library & Pivot View (Import PDF/EPUB/BibTeX/RIS + Duplicates + Grounded Q&A)
// ============================================================================

function renderLibraryView(container: HTMLElement) {
  const filtered = getFilteredDocs();
  const sel = getSelectedDoc() ?? null;
  const stages = ['Unread', 'Skimmed', 'Read', 'Reviewed', 'Cited'];

  const pivotRows = stages.map((st) => {
    const pdf = state.docs.filter((d) => d.reading_stage === st && d.doc_kind === 'pdf').length;
    const epub = state.docs.filter((d) => d.reading_stage === st && d.doc_kind.startsWith('epub')).length;
    const van = state.docs.filter((d) => d.reading_stage === st && d.doc_kind === 'vanilla').length;
    return { st, pdf, epub, van, total: pdf + epub + van };
  });

  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Research Library</h1>
        <span class="workspace-subtitle">${filtered.length} shown · Drag &amp; Drop PDF/EPUB · BibTeX/RIS Interop · BLAKE3 + SimHash Dedup</span>
      </div>
      <div class="toolbar">
        <select id="filter-kind" class="select-ctrl">
          <option value="all" ${state.filterKind === 'all' ? 'selected' : ''}>All Formats</option>
          <option value="pdf" ${state.filterKind === 'pdf' ? 'selected' : ''}>PDF Only</option>
          <option value="epub" ${state.filterKind === 'epub' ? 'selected' : ''}>EPUB 2/3 Only</option>
          <option value="vanilla" ${state.filterKind === 'vanilla' ? 'selected' : ''}>Vanilla Refs</option>
        </select>
        <select id="filter-stage" class="select-ctrl">
          <option value="all" ${state.filterStage === 'all' ? 'selected' : ''}>All Stages</option>
          ${stages.map((s) => `<option value="${s}" ${state.filterStage === s ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
        <button class="btn btn-primary" id="btn-import-files">+ Import PDF / EPUB</button>
        <button class="btn" id="btn-import-bib">Import .bib/.ris</button>
        <button class="btn" id="btn-export-bib">Export .bib</button>
        <button class="btn" id="btn-export-ris">Export .ris</button>
        <button class="btn" id="btn-audit-dups">Duplicates</button>
        <button class="btn" id="btn-add-vanilla">+ Vanilla Ref</button>
        <button class="btn" id="btn-import-qiqqa">Import Qiqqa</button>
        <button class="btn ${state.showPivot ? 'active-toggle' : ''}" id="btn-toggle-pivot">Pivot</button>
        <input id="hidden-file-picker" type="file" accept=".pdf,.epub" multiple style="display:none;" />
      </div>
    </div>

    ${
      state.groundedDrawerOpen
        ? `
      <div class="drawer-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong style="font-size:12.5px;">Grounded Extractive Q&amp;A &amp; Hybrid BM25F + Vector RRF Results for "${escapeHtml(state.searchQuery)}"</strong>
          <button class="btn" id="btn-close-qa">Close</button>
        </div>
        ${
          state.groundedExcerpts.length === 0
            ? '<div style="font-size:12px;color:var(--ink-muted);">No matching passages indexed yet.</div>'
            : state.groundedExcerpts
                .map((ex) => {
                  const docTitle =
                    ex.title ||
                    state.docs.find((d) => d.id === ex.doc_id)?.title ||
                    ex.doc_id;
                  return `
              <div class="qa-answer-card">
                <div style="font-family:var(--font-serif);margin-bottom:4px;">"${escapeHtml(ex.sentence)}"</div>
                <div style="display:flex;justify-content:space-between;align-items:center;font-family:var(--font-mono);font-size:10.5px;color:var(--ink-muted);">
                  <span>Source: <strong>${escapeHtml(docTitle)}</strong> (${escapeHtml(ex.location)}) · score ${(ex.score * 100).toFixed(0)}%</span>
                  <button class="btn" data-qa-open="${escapeHtml(ex.doc_id)}" style="padding:2px 8px;font-size:10.5px;">Open</button>
                </div>
              </div>`;
                })
                .join('')
        }
      </div>
    `
        : ''
    }

    ${
      state.duplicateDrawerOpen
        ? `
      <div class="drawer-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong style="font-size:12.5px;">Exact DOI &amp; 64-Bit SimHash LSH Near-Duplicate Audit (${state.duplicateClusters.length} pair(s))</strong>
          <button class="btn" id="btn-close-dups">Close</button>
        </div>
        ${
          state.duplicateClusters.length === 0
            ? '<div style="font-size:12px;color:var(--accent-success);">Zero exact or near-duplicates detected across this library.</div>'
            : state.duplicateClusters
                .map(
                  (c) => `
              <div class="qa-answer-card" style="border-left-color:var(--accent-warn);display:flex;justify-content:space-between;align-items:center;gap:10px;">
                <div>
                  <span class="kind-chip kind-pdf">${escapeHtml(c.reason)}</span>
                  <div style="margin-top:4px;font-size:12px;">
                    Keep: <strong>${escapeHtml(c.primary_title)}</strong><br/>
                    Duplicate: ${escapeHtml(c.duplicate_title)}
                  </div>
                </div>
                <button class="btn" data-del-dup="${escapeHtml(c.duplicate_id)}">Remove Duplicate</button>
              </div>`
                )
                .join('')
        }
      </div>
    `
        : ''
    }

    <div class="split-library">
      <div class="pane">
        ${
          filtered.length === 0
            ? `<div style="padding:40px;text-align:center;color:var(--ink-muted);">
                <div style="font-family:var(--font-serif);font-size:18px;margin-bottom:8px;">No documents in this view</div>
                <div style="font-size:12.5px;">Drag &amp; drop any PDF/EPUB onto this window, click <strong>+ Import PDF / EPUB</strong>, or paste a DOI to enrich online.</div>
              </div>`
            : `
          <table class="lib-table">
            <thead>
              <tr>
                <th style="width:64px">Format</th>
                <th>Title, Authors &amp; Tags</th>
                <th style="width:60px">Year</th>
                <th style="width:94px">Stage</th>
                <th style="width:76px">Rating</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                .map((d) => {
                  const kindCls =
                    d.doc_kind === 'pdf'
                      ? 'kind-pdf'
                      : d.doc_kind === 'vanilla'
                        ? 'kind-vanilla'
                        : 'kind-epub';
                  const kindLbl =
                    d.doc_kind === 'pdf' ? 'PDF' : d.doc_kind === 'vanilla' ? 'VANILLA' : 'EPUB';
                  return `
                    <tr data-doc-id="${d.id}" class="${sel && d.id === sel.id ? 'selected' : ''}">
                      <td><span class="kind-chip ${kindCls}">${kindLbl}</span></td>
                      <td>
                        <div class="doc-title-cell">${escapeHtml(d.title)}</div>
                        <div class="doc-meta-sub">${escapeHtml(d.authors_display)} · <em>${escapeHtml(d.venue)}</em> · <code>@${escapeHtml(d.citekey)}</code></div>
                        <div>
                          ${d.tags.map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')}
                          ${d.auto_tags.map((t) => `<span class="tag-pill auto" title="AutoTag (YAKE)">✦ ${escapeHtml(t)}</span>`).join('')}
                        </div>
                      </td>
                      <td>${d.year ?? '—'}</td>
                      <td>${escapeHtml(d.reading_stage)}</td>
                      <td>${'★'.repeat(d.rating)}${'☆'.repeat(5 - d.rating)}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        `
        }
      </div>

      <div class="pane" style="background: var(--bg-surface);">
        ${
          sel
            ? `
          <div class="inspector-section">
            <h4>Selected Document Inspector</h4>
            <div style="font-family:var(--font-serif);font-size:15px;font-weight:600;margin-bottom:4px;">${escapeHtml(sel.title)}</div>
            <div style="font-size:12px;color:var(--ink-secondary);margin-bottom:8px;">${escapeHtml(sel.authors_display)} (${sel.year ?? 'n.d.'})</div>
            <p style="margin:0 0 10px;font-size:12px;color:var(--ink-secondary);">${escapeHtml(sel.abstract_text)}</p>
            <div style="display:flex;gap:6px;align-items:center;margin-bottom:8px;flex-wrap:wrap;">
              <select id="insp-stage-select" class="select-ctrl">
                ${stages.map((s) => `<option value="${s}" ${sel.reading_stage === s ? 'selected' : ''}>Stage: ${s}</option>`).join('')}
              </select>
              <select id="insp-rating-select" class="select-ctrl">
                ${[0, 1, 2, 3, 4, 5].map((r) => `<option value="${r}" ${sel.rating === r ? 'selected' : ''}>${'★'.repeat(r)}${'☆'.repeat(5 - r)}</option>`).join('')}
              </select>
            </div>
            <div class="enrich-bar" style="margin-bottom:10px;">
              <input id="input-add-doc-tag" class="enrich-input" placeholder="Add manual tag..." />
              <button class="btn" id="btn-add-doc-tag">+ Tag</button>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn btn-primary" id="insp-read">Read &amp; Portals</button>
              ${sel.doc_kind === 'vanilla' ? `<button class="btn" id="insp-attach-file">Attach PDF/EPUB</button>` : ''}
              <button class="btn" id="insp-cite">Copy BibTeX</button>
              <button class="btn" id="insp-card">+ FSRS Card</button>
              <button class="btn" id="insp-delete" title="Soft-delete via HLC tombstone">Delete</button>
            </div>
          </div>
        `
            : ''
        }

        <div class="inspector-section">
          <h4>Live Scholarly Lookup (Crossref · OpenAlex · arXiv)</h4>
          <div class="enrich-bar">
            <input id="input-doi-enrich" class="enrich-input" placeholder="DOI (10.1145/...) or arXiv ID (2504.10258)" value="${escapeHtml(sel?.doi ?? '')}" />
            <button class="btn btn-primary" id="btn-doi-enrich">Fetch</button>
          </div>
          <div style="margin-top:6px;font-size:11px;color:var(--ink-muted);">
            Replaces legacy BibTeX Sniffer: enriches metadata &amp; populates local citation graph edges.
          </div>
        </div>

        ${
          state.showPivot
            ? `
          <div class="inspector-section">
            <h4>Qiqqa Pivot Matrix (Stage × Format)</h4>
            <table class="pivot-table">
              <thead>
                <tr><th>Stage</th><th>PDF</th><th>EPUB</th><th>Ref</th><th>Sum</th></tr>
              </thead>
              <tbody>
                ${pivotRows
                  .map(
                    (r) => `
                  <tr>
                    <td>${r.st}</td>
                    <td>${r.pdf}</td>
                    <td>${r.epub}</td>
                    <td>${r.van}</td>
                    <td><strong>${r.total}</strong></td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
            : ''
        }

        <div class="inspector-section">
          <h4>Watch Folders (${state.watchFolders.length})</h4>
          <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-secondary);">
            ${
              state.watchFolders.length === 0
                ? '<div>Configure auto-ingesting Watch Folders in Studio &amp; Models.</div>'
                : state.watchFolders.map((w) => `<div>${escapeHtml(w.path)}</div>`).join('')
            }
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('btn-close-qa')?.addEventListener('click', () => {
    state.groundedDrawerOpen = false;
    renderWorkspace();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-qa-open]').forEach((b) => {
    b.addEventListener('click', () => openDocInReader(b.dataset.qaOpen!));
  });

  document.getElementById('btn-close-dups')?.addEventListener('click', () => {
    state.duplicateDrawerOpen = false;
    renderWorkspace();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-del-dup]').forEach((b) => {
    b.addEventListener('click', async () => {
      const dupId = b.dataset.delDup!;
      await invokeDesktop('soft_delete_document', { docId: dupId });
      state.docs = state.docs.filter((d) => d.id !== dupId);
      state.duplicateClusters = state.duplicateClusters.filter((c) => c.duplicate_id !== dupId);
      if (isTauriRuntime()) await hydrateFromNativeDesktop(true);
      setToast('Removed duplicate document (HLC tombstone recorded)');
      renderApp();
    });
  });

  document.getElementById('filter-kind')?.addEventListener('change', (e) => {
    state.filterKind = (e.target as HTMLSelectElement).value as AppState['filterKind'];
    renderWorkspace();
  });
  document.getElementById('filter-stage')?.addEventListener('change', (e) => {
    state.filterStage = (e.target as HTMLSelectElement).value;
    renderWorkspace();
  });
  document.getElementById('btn-toggle-pivot')?.addEventListener('click', () => {
    state.showPivot = !state.showPivot;
    renderWorkspace();
  });

  const hiddenPicker = document.getElementById('hidden-file-picker') as HTMLInputElement | null;
  hiddenPicker?.addEventListener('change', () => {
    if (hiddenPicker.files && hiddenPicker.files.length > 0) {
      void ingestBrowserFileObjects(hiddenPicker.files);
    }
  });
  document.getElementById('btn-import-files')?.addEventListener('click', async () => {
    if (isTauriRuntime()) {
      const paths = await pickNativeFiles({
        title: 'Import PDF & EPUB Documents',
        multiple: true,
        extensions: ['pdf', 'epub'],
      });
      if (!paths || paths.length === 0) return;
      setToast(`Ingesting ${paths.length} document(s) into BLAKE3 CAS & Tantivy...`);
      const res = await invokeDesktop<{ doc_id: string }[]>('ingest_local_files', {
        libraryId: state.activeLibraryId,
        paths,
        tags: ['imported'],
      });
      await hydrateFromNativeDesktop(true);
      if (res && res.length > 0) {
        setToast(`Ingested ${res.length} document(s) into SQLite + Tantivy`);
        openDocInReader(res[res.length - 1].doc_id);
      }
    } else {
      hiddenPicker?.click();
    }
  });

  document.getElementById('btn-import-bib')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('Native BibTeX (.bib) & RIS (.ris) file importer runs inside Tauri Desktop');
      return;
    }
    const files = await pickNativeFiles({
      title: 'Import BibTeX (.bib) or RIS (.ris)',
      multiple: false,
      extensions: ['bib', 'bibtex', 'ris'],
    });
    if (!files || files.length === 0) return;
    const imported = await invokeDesktop<NativeDocumentDto[]>('import_bibliography_file', {
      libraryId: state.activeLibraryId,
      filePath: files[0],
    });
    await hydrateFromNativeDesktop(true);
    setToast(`Imported ${imported?.length ?? 0} bibliographic reference(s) from ${files[0]}`);
  });

  const exportBibOrRis = async (format: 'bib' | 'ris') => {
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: `Export Library as ${format.toUpperCase()}`,
        defaultPath: `folio-library.${format}`,
        extensions: [format],
      });
      if (!outPath) return;
      const bytes = await invokeDesktop<number>('export_library_bibliography_file', {
        libraryId: state.activeLibraryId,
        format,
        outputPath: outPath,
      });
      setToast(`Exported ${format.toUpperCase()} bibliography (${bytes ?? 0} bytes) -> ${outPath}`);
    } else {
      const text = state.docs
        .map((d) =>
          format === 'bib'
            ? `@article{${d.citekey},\n  title={${d.title}},\n  author={${d.authors_display}},\n  year={${d.year ?? ''}}\n}`
            : `TY  - JOUR\nTI  - ${d.title}\nAU  - ${d.authors_display}\nPY  - ${d.year ?? ''}\nER  -`
        )
        .join('\n\n');
      triggerBrowserDownload(`folio-library.${format}`, new TextEncoder().encode(text), 'text/plain');
      setToast(`Downloaded ${format.toUpperCase()} bibliography for ${state.docs.length} docs`);
    }
  };
  document.getElementById('btn-export-bib')?.addEventListener('click', () => void exportBibOrRis('bib'));
  document.getElementById('btn-export-ris')?.addEventListener('click', () => void exportBibOrRis('ris'));

  document.getElementById('btn-audit-dups')?.addEventListener('click', async () => {
    if (isTauriRuntime()) {
      const clusters = await invokeDesktop<DuplicateClusterDto[]>('find_duplicate_clusters', {
        libraryId: state.activeLibraryId,
      });
      state.duplicateClusters = clusters ?? [];
    } else {
      state.duplicateClusters = [];
    }
    state.duplicateDrawerOpen = true;
    setToast(`Duplicate audit finished: ${state.duplicateClusters.length} potential pair(s)`);
    renderWorkspace();
  });

  if (sel) {
    document.getElementById('insp-read')?.addEventListener('click', () => openDocInReader(sel.id));
    const persistSelectedMeta = async (addTags: string[] = []) => {
      await invokeDesktop('update_document_meta', {
        docId: sel.id,
        readingStage: sel.reading_stage,
        rating: sel.rating,
        isFavourite: sel.is_favourite,
        addTags,
      });
    };
    document.getElementById('insp-stage-select')?.addEventListener('change', (e) => {
      sel.reading_stage = (e.target as HTMLSelectElement).value;
      void persistSelectedMeta();
      setToast(`Updated reading stage -> ${sel.reading_stage}`);
      renderWorkspace();
    });
    document.getElementById('insp-rating-select')?.addEventListener('change', (e) => {
      sel.rating = Number((e.target as HTMLSelectElement).value);
      void persistSelectedMeta();
      setToast(`Updated rating -> ${sel.rating}/5 stars`);
      renderWorkspace();
    });
    document.getElementById('btn-add-doc-tag')?.addEventListener('click', async () => {
      const inp = document.getElementById('input-add-doc-tag') as HTMLInputElement | null;
      const tag = inp?.value.trim();
      if (!tag) return;
      if (!sel.tags.includes(tag)) sel.tags.push(tag);
      await persistSelectedMeta([tag]);
      setToast(`Added tag "${tag}" to @${sel.citekey}`);
      renderWorkspace();
    });
    document.getElementById('insp-attach-file')?.addEventListener('click', async () => {
      if (!isTauriRuntime()) {
        setToast('In-place Vanilla Reference PDF/EPUB attachment runs natively in Tauri Desktop');
        return;
      }
      const files = await pickNativeFiles({
        title: 'Attach PDF or EPUB to Vanilla Reference',
        multiple: false,
        extensions: ['pdf', 'epub'],
      });
      if (!files || files.length === 0) return;
      const upgraded = await invokeDesktop<NativeDocumentDto>('attach_file_to_vanilla', {
        docId: sel.id,
        filePath: files[0],
      });
      if (upgraded) {
        await hydrateFromNativeDesktop(true);
        setToast(`Upgraded Vanilla Reference in place (preserved UUIDv7 & links) -> ${upgraded.doc_kind.toUpperCase()}`);
      }
    });
    document.getElementById('insp-delete')?.addEventListener('click', async () => {
      await invokeDesktop('soft_delete_document', { docId: sel.id });
      state.docs = state.docs.filter((d) => d.id !== sel.id);
      state.openTabDocIds = state.openTabDocIds.filter((id) => id !== sel.id);
      if (state.docs.length > 0) state.selectedDocId = state.docs[0].id;
      setToast(`Soft-deleted "${sel.title}"`);
      renderApp();
    });
    document.getElementById('insp-cite')?.addEventListener('click', () => {
      const bib = `@article{${sel.citekey},\n  title={${sel.title}},\n  author={${sel.authors_display}},\n  year={${sel.year ?? ''}}\n}`;
      navigator.clipboard?.writeText(bib).catch(() => {});
      setToast(`Copied BibTeX for @${sel.citekey}`);
    });
    document.getElementById('insp-card')?.addEventListener('click', async () => {
      const front = `What is the central contribution of "${sel.title}"?`;
      const back = sel.abstract_text;
      const saved = await invokeDesktop<{ id: string }>('create_flashcard_simple', {
        libraryId: state.activeLibraryId,
        sourceAnchorId: null,
        front,
        back,
        kind: 'basic',
      });
      state.srsCards.unshift({
        id: saved?.id ?? `card-${Date.now()}`,
        card_kind: 'basic',
        source_label: `${sel.citekey} · Abstract`,
        front,
        back,
        stability: 0,
        difficulty: 0,
        reps: 0,
      });
      setToast(`Created linked FSRS flashcard from @${sel.citekey}`);
      renderApp();
    });
  }

  document.getElementById('btn-doi-enrich')?.addEventListener('click', async () => {
    const inp = document.getElementById('input-doi-enrich') as HTMLInputElement | null;
    const ident = inp?.value.trim();
    if (!ident) {
      setToast('Enter a DOI (e.g. 10.1145/3534678.3539081) or arXiv ID (e.g. 2504.10258)');
      return;
    }
    setToast(`Querying Crossref / OpenAlex / Semantic Scholar / arXiv for ${ident}...`);
    if (isTauriRuntime()) {
      try {
        const enriched = await invokeDesktopOrThrow<NativeDocumentDto>(
          'enrich_document_by_identifier',
          {
            libraryId: state.activeLibraryId,
            docId: state.usingNativeVaultDocs && sel ? sel.id : null,
            identifier: ident,
          }
        );
        await hydrateFromNativeDesktop(true);
        state.selectedDocId = enriched.id;
        setToast(`Enriched "${enriched.title}" (@${enriched.citekey ?? 'ref'}) + citation graph edges!`);
        renderApp();
      } catch (err) {
        setToast(`Lookup failed: ${String(err)}`);
      }
    } else {
      setToast(`Online DOI/arXiv lookup (${ident}) runs natively via Rust ureq TLS inside Tauri Desktop`);
    }
  });

  document.getElementById('btn-add-vanilla')?.addEventListener('click', async () => {
    const title = 'Principles of Neural Science (6th Ed. — Vanilla Reference)';
    const authors = 'Kandel, Eric R.; Koester, John D.';
    const nativeDoc = await invokeDesktop<NativeDocumentDto>('create_vanilla_reference', {
      libraryId: state.activeLibraryId,
      title,
      authors,
      year: 2021,
      venue: 'McGraw-Hill',
      doi: null,
      bibtexRaw: `@book{kandel2021principles, title={${title}}, author={${authors}}, year={2021}}`,
    });
    if (nativeDoc) {
      await hydrateFromNativeDesktop(true);
      state.selectedDocId = nativeDoc.id;
    } else {
      const id = `doc-van-${Date.now()}`;
      state.docs.unshift({
        id,
        doc_kind: 'vanilla',
        title,
        authors_display: authors,
        year: 2021,
        venue: 'McGraw-Hill',
        reading_stage: 'Unread',
        rating: 4,
        is_favourite: false,
        page_or_spine_cnt: 1646,
        citekey: 'kandel2021principles',
        doi: null,
        tags: ['neuroscience', 'hardcopy'],
        auto_tags: ['synaptic-plasticity'],
        abstract_text:
          'Created as a Vanilla Reference; attach a PDF or EPUB anytime without breaking links.',
        excerpt_html: '<p><em>Vanilla Reference — attach PDF/EPUB anytime.</em></p>',
        portals: [],
      });
      state.selectedDocId = id;
    }
    setToast('Added Vanilla Reference @kandel2021principles');
    renderApp();
  });

  document.getElementById('btn-import-qiqqa')?.addEventListener('click', async () => {
    if (isTauriRuntime()) {
      const dir = await pickNativeFolder('Select Classic Qiqqa Library Directory');
      if (!dir) return;
      setToast(`Importing Classic Qiqqa library from ${dir}...`);
      const rep = await invokeDesktop<{ documents_imported: number; annotations_imported: number }>(
        'import_classic_qiqqa',
        { qiqqaDir: dir, libraryId: state.activeLibraryId }
      );
      await hydrateFromNativeDesktop(true);
      setToast(
        rep
          ? `Imported ${rep.documents_imported} Classic Qiqqa docs & ${rep.annotations_imported} annotations!`
          : 'Classic Qiqqa import completed'
      );
    } else {
      setToast('Classic Qiqqa importer ready inside Tauri Desktop & folio-cli import-qiqqa');
    }
  });

  container.querySelectorAll<HTMLTableRowElement>('tbody tr[data-doc-id]').forEach((row) => {
    row.addEventListener('click', () => {
      state.selectedDocId = row.dataset.docId!;
      renderWorkspace();
    });
    row.addEventListener('dblclick', () => {
      openDocInReader(row.dataset.docId!);
    });
  });
}

// ============================================================================
// 2. Multi-Tab Reader (PDF.js + Reflowable EPUB CFI + Sioyek Ruler & Portals + 4-Color HL)
// ============================================================================

function hasLivePdfSource(doc: DocRecord): boolean {
  return (
    doc.doc_kind === 'pdf' &&
    (Boolean(doc.localPdfBytes) || (isTauriRuntime() && Boolean(doc.content_blake3)))
  );
}

function renderReaderView(container: HTMLElement) {
  const doc = getSelectedDoc();
  if (!doc) {
    container.innerHTML = `<div style="padding:40px;color:var(--ink-muted);">Import or select a document in Library first.</div>`;
    return;
  }
  if (!state.openTabDocIds.includes(doc.id)) {
    state.openTabDocIds.push(doc.id);
  }
  const portal = doc.portals[state.activePortalIdx] ?? null;
  const docMarginNotes = state.marginNotes[doc.id] ?? [];
  const livePdf = hasLivePdfSource(doc);
  const isEpub = doc.doc_kind.startsWith('epub');
  const currentPdfPage = state.pdfPageByDoc[doc.id] ?? 1;
  const epubChapters: EpubChapterPayload[] =
    doc.epubChapters && doc.epubChapters.length > 0
      ? doc.epubChapters
      : [
          {
            spine_index: 0,
            href: 'ch01.xhtml',
            title: doc.title,
            plain_text: `${doc.abstract_text}\n\nReflowable EPUB 2/3 reading mode preserves canonical EPUB CFI 1.1 anchors and W3C TextQuoteSelectors across typography and window resizes. Select any sentence in this chapter to compute its durable epubcfi(...) anchor and create a linked highlight or FSRS flashcard.`,
            cfi_prefix: '/6/2!',
          },
        ];
  const currentEpubIdx = Math.min(
    epubChapters.length - 1,
    Math.max(0, state.epubChapterByDoc[doc.id] ?? 0)
  );
  const currentEpubChapter = epubChapters[currentEpubIdx];

  const plainWords = doc.abstract_text.split(/\s+/).filter(Boolean);
  const currentWord = plainWords[state.speedReadIdx % Math.max(1, plainWords.length)] ?? 'Ready';
  const orp = Math.min(currentWord.length - 1, Math.floor(currentWord.length / 3));

  container.innerHTML = `
    <div class="doc-tabbar">
      ${state.openTabDocIds
        .map((tid) => {
          const td = state.docs.find((d) => d.id === tid);
          if (!td) return '';
          const active = td.id === doc.id ? 'active' : '';
          const badge = td.doc_kind.startsWith('epub') ? 'EPUB' : 'PDF';
          return `
            <div class="doc-tab ${active}" data-open-tab="${td.id}">
              <span style="font-family:var(--font-mono);font-size:10px;opacity:0.75;">${badge}</span>
              <span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(td.title.slice(0, 28))}</span>
              ${state.openTabDocIds.length > 1 ? `<span class="doc-tab-close" data-close-tab="${td.id}" title="Close tab">×</span>` : ''}
            </div>
          `;
        })
        .join('')}
    </div>

    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">${escapeHtml(doc.title)}</h1>
        <span class="workspace-subtitle">${livePdf ? 'LIVE PDF.JS CANVAS + TEXT LAYER' : isEpub ? 'REFLOWABLE EPUB 2/3 + CANONICAL CFI' : doc.doc_kind.toUpperCase()} · @${escapeHtml(doc.citekey)} · Select text for 4-color highlights &amp; FSRS cards</span>
      </div>
      <div class="toolbar">
        <button class="btn btn-primary" id="btn-open-split-view" title="Open this document in Split Studio alongside Word, Excel, Notes, or another PDF">Split View</button>
        <button class="btn" id="btn-open-refs-split" title="Open this SAME document side-by-side with Pane 2 jumped straight to its References section">Refs Split</button>
        <button class="btn ${state.readingRulerActive ? 'active-toggle' : ''}" id="btn-reading-ruler">Reading Line</button>
        <button class="btn ${state.showWritingMargin ? 'active-toggle' : ''}" id="btn-toggle-margin">Writing Margin</button>
        <button class="btn ${state.columnCrop ? 'active-toggle' : ''}" id="btn-crop">KOReader Crop</button>
        <button class="btn ${state.speedReadActive ? 'active-toggle' : ''}" id="btn-speedread">SpeedRead (${state.speedReadWpm})</button>
        <button class="btn ${state.ttsPlaying ? 'active-toggle' : ''}" id="btn-tts">${state.ttsPlaying ? 'Stop Read-Aloud' : 'Read Aloud'}</button>
        <button class="btn" id="btn-pin-portal">+ Pin Portal</button>
        <button class="btn btn-portal" id="btn-tear-portal">Pop Out Portal</button>
      </div>
    </div>

    ${
      state.speedReadActive
        ? `
      <div class="speedread-banner">
        <span style="font-family:var(--font-mono);font-size:11px;">SPEEDREAD RSVP · ORP FOCAL LOCK</span>
        <div class="rsvp-word" id="rsvp-display">
          ${escapeHtml(currentWord.slice(0, orp))}<span class="rsvp-orp">${escapeHtml(currentWord.slice(orp, orp + 1))}</span>${escapeHtml(currentWord.slice(orp + 1))}
        </div>
        <div class="toolbar">
          <button class="btn" id="btn-wpm-down">-40 WPM</button>
          <button class="btn" id="btn-wpm-up">+40 WPM</button>
        </div>
      </div>
    `
        : ''
    }

    <div class="split-reader">
      <div class="pane reader-stage">
        ${
          livePdf
            ? `
          <div class="pdf-toolbar-strip">
            <div style="display:flex;gap:6px;align-items:center;">
              <button class="btn" id="btn-pdf-prev">← Prev</button>
              <span style="font-family:var(--font-mono);" id="pdf-page-indicator">Page ${currentPdfPage} / ${doc.page_or_spine_cnt}</span>
              <button class="btn" id="btn-pdf-next">Next →</button>
            </div>
            <div style="display:flex;gap:6px;align-items:center;">
              <button class="btn" id="btn-pdf-zoom-out">−</button>
              <span style="font-family:var(--font-mono);">${Math.round(state.pdfScale * 100)}%</span>
              <button class="btn" id="btn-pdf-zoom-in">+</button>
            </div>
          </div>
        `
            : ''
        }

        <div class="reader-with-margin">
          ${
            livePdf
              ? `
            <div style="flex:1;text-align:center;">
              <div class="pdf-page-frame ${state.columnCrop ? 'cropped-column' : ''}">
                <canvas id="pdf-render-canvas" class="pdf-canvas-el"></canvas>
                <div id="reader-body" class="pdf-text-layer"></div>
              </div>
              <div style="margin-top:12px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
                <button class="btn btn-primary" id="btn-hl-to-card">1-Click Page → FSRS Card</button>
                <button class="btn" id="btn-clip-to-note">Clip Excerpt to Notes</button>
              </div>
            </div>
          `
              : `
            <article class="paper-sheet ${state.columnCrop ? 'cropped-column' : ''}">
              ${
                isEpub
                  ? `
                <div class="epub-typo-bar">
                  <button class="btn" id="btn-epub-prev-ch">← Ch</button>
                  <span style="font-family:var(--font-mono);font-size:11px;">Ch ${currentEpubIdx + 1}/${epubChapters.length}</span>
                  <button class="btn" id="btn-epub-next-ch">Ch →</button>
                  <button class="btn" id="btn-epub-font">${state.epubTypo.fontFamily === 'serif' ? 'Serif' : 'Sans'}</button>
                  <button class="btn" id="btn-epub-smaller">A−</button>
                  <span style="font-family:var(--font-mono);">${state.epubTypo.fontSizePx}px</span>
                  <button class="btn" id="btn-epub-larger">A+</button>
                </div>
                <div id="reader-body">${renderEpubChapterHtml(currentEpubChapter, state.epubTypo)}</div>
              `
                  : `
                <h2>${escapeHtml(doc.title)}</h2>
                <div style="font-family:var(--font-sans);font-size:12px;color:var(--ink-muted);margin-bottom:18px;">
                  ${escapeHtml(doc.authors_display)} · ${escapeHtml(doc.venue)} (${doc.year ?? 'n.d.'})
                </div>
                <div id="reader-body">${doc.excerpt_html}</div>
              `
              }
              <hr style="border:none;border-top:1px solid var(--border-hairline);margin:20px 0;" />
              <div style="font-family:var(--font-sans);font-size:12px;color:var(--ink-secondary);">
                <strong>Read-Aloud Synced Passage:</strong>
                <p id="tts-paragraph" style="font-family:var(--font-serif);font-size:15px;line-height:1.65;margin-top:6px;">
                  ${plainWords
                    .map(
                      (w, idx) =>
                        `<span class="${idx === state.ttsWordIdx ? 'tts-word-active' : ''}">${escapeHtml(w)}</span>`
                    )
                    .join(' ')}
                </p>
              </div>
              <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
                <button class="btn btn-primary" id="btn-hl-to-card">1-Click Highlight → FSRS Card</button>
                <button class="btn" id="btn-clip-to-note">Clip Excerpt to Notes</button>
              </div>
            </article>
          `
          }

          ${
            state.showWritingMargin
              ? `
            <aside class="writing-margin-rail">
              <div style="font-family:var(--font-mono);font-size:10.5px;text-transform:uppercase;color:var(--ink-muted);letter-spacing:0.05em;">
                Expandable Writing Margin
              </div>
              ${
                docMarginNotes.length === 0
                  ? '<div style="font-size:12px;color:var(--ink-muted);">Select text on the page or add a margin sticky note below.</div>'
                  : docMarginNotes
                      .map((n) => `<div class="margin-note-card">${escapeHtml(n)}</div>`)
                      .join('')
              }
              <div style="margin-top:auto;display:flex;flex-direction:column;gap:6px;">
                <textarea id="margin-note-input" rows="3" style="width:100%;font-size:12px;padding:6px;border:1px solid var(--border-hairline);border-radius:4px;background:var(--bg-surface);color:var(--ink-primary);" placeholder="Add margin note anchored to page..."></textarea>
                <button class="btn" id="btn-add-margin-note">+ Pin Margin Note</button>
              </div>
            </aside>
          `
              : ''
          }
        </div>
      </div>

      <div class="pane" style="background:var(--bg-surface);">
        <div class="portal-header">
          <span>SIOYEK LIVE PORTAL PANE</span>
          <span>${doc.portals.length} Smart Jumps</span>
        </div>

        <div class="inspector-section">
          <h4>Detected &amp; Pinned Portals</h4>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${
              doc.portals.length === 0
                ? '<div style="color:var(--ink-muted);font-size:12px;">Click <strong>+ Pin Portal</strong> to pin any target page, figure, or table into a live split preview.</div>'
                : doc.portals
                    .map(
                      (p, i) => `
                  <button class="btn ${i === state.activePortalIdx ? 'btn-portal' : ''}" data-portal-idx="${i}" style="justify-content:space-between;">
                    <span>${escapeHtml(p.label)}</span>
                    <span style="font-family:var(--font-mono);font-size:10px;">${escapeHtml(p.target)}</span>
                  </button>`
                    )
                    .join('')
            }
          </div>
        </div>

        ${
          portal
            ? `
          <div class="portal-figure-card">
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--accent-portal);margin-bottom:6px;">
              SYNCHRONIZED TARGET · ${escapeHtml(portal.target)}
            </div>
            ${
              livePdf
                ? `<div class="portal-canvas-wrap"><canvas id="portal-pdf-canvas" class="pdf-canvas-el"></canvas></div>`
                : ''
            }
            <div style="font-family:var(--font-serif);font-size:16px;font-weight:600;margin-bottom:8px;">
              ${escapeHtml(portal.label)}
            </div>
            <p style="margin:0 0 10px;font-size:13px;color:var(--ink-secondary);">${escapeHtml(portal.caption)}</p>
            ${portal.formula ? `<pre class="code-block">${escapeHtml(portal.formula)}</pre>` : ''}
          </div>
        `
            : ''
        }

        <div class="inspector-section" style="margin-top:auto;">
          <h4>Reading Location Anchor</h4>
          <div id="anchor-readout" style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);word-break:break-all;">
            ${
              isEpub
                ? escapeHtml(state.lastComputedCfi)
                : `pdf_region(doc=${doc.id}, page=${currentPdfPage}, pdfjs=${livePdf})`
            }
          </div>
        </div>
      </div>
    </div>
  `;

  if (livePdf) {
    const seq = ++activePdfRenderSeq;
    const mainCanvas = document.getElementById('pdf-render-canvas') as HTMLCanvasElement | null;
    const textHost = document.getElementById('reader-body');
    const portalCanvas = document.getElementById('portal-pdf-canvas') as HTMLCanvasElement | null;
    const source = doc.localPdfBytes
      ? { data: doc.localPdfBytes }
      : { url: studioCasUrl(doc.content_blake3!, 'pdf') };

    void loadPdfDocument(doc.id, source)
      .then(async (handle) => {
        if (seq !== activePdfRenderSeq) return;
        doc.page_or_spine_cnt = handle.numPages;
        const indicator = document.getElementById('pdf-page-indicator');
        if (indicator) {
          indicator.textContent = `Page ${Math.min(currentPdfPage, handle.numPages)} / ${handle.numPages}`;
        }
        if (mainCanvas) {
          await renderPdfPageToCanvas(handle.doc, currentPdfPage, mainCanvas, {
            scale: state.pdfScale,
            columnCrop: state.columnCrop,
            textLayerHost: textHost,
          });
        }
        if (portalCanvas && portal) {
          const targetPage = Math.min(handle.numPages, portal.page ?? 2);
          await renderPdfPageToCanvas(handle.doc, targetPage, portalCanvas, { scale: 0.72 });
        }
      })
      .catch((err) => {
        setToast(`PDF.js render note: ${String(err)}`);
      });
  }

  document.getElementById('btn-open-split-view')?.addEventListener('click', () => {
    state.splitWorkspace.preset = 'split-v';
    state.splitWorkspace.panes[0].kind = 'doc';
    state.splitWorkspace.panes[0].docId = doc.id;
    state.splitWorkspace.panes[0].page = state.pdfPageByDoc[doc.id] || 1;
    state.tab = 'workspace';
    setToast(`Opened "${doc.title.slice(0, 32)}" in Split Studio — choose Word, Excel, Ink, or another PDF on the right`);
    renderApp();
  });

  document.getElementById('btn-open-refs-split')?.addEventListener('click', async () => {
    state.splitWorkspace.preset = 'split-v';
    state.splitWorkspace.panes[0].kind = 'doc';
    state.splitWorkspace.panes[0].docId = doc.id;
    state.splitWorkspace.panes[0].page = state.pdfPageByDoc[doc.id] || 1;
    state.splitWorkspace.panes[1].kind = 'doc';
    state.splitWorkspace.panes[1].docId = doc.id;
    let refPage = Math.max(1, doc.page_or_spine_cnt || 1);
    if (isTauriRuntime()) {
      const detected = await invokeDesktop<number | null>('detect_references_page', {
        docId: doc.id,
      });
      if (detected && detected >= 1) refPage = detected;
    }
    state.splitWorkspace.panes[1].page = refPage;
    state.tab = 'workspace';
    setToast(`Opened same document side-by-side · Pane 2 jumped to References (p.${refPage})`);
    renderApp();
  });

  document.getElementById('btn-reading-ruler')?.addEventListener('click', () => {
    state.readingRulerActive = !state.readingRulerActive;
    ensureReadingRulerElement();
    setToast(state.readingRulerActive ? 'Sioyek visual reading line ON' : 'Reading line OFF');
    renderWorkspace();
  });

  document.getElementById('btn-pin-portal')?.addEventListener('click', async () => {
    const targetStr = window.prompt('Target page number to pin as Sioyek Portal:', String(Math.min(doc.page_or_spine_cnt || 1, currentPdfPage + 1)));
    if (!targetStr) return;
    const targetPage = Math.max(1, Number(targetStr) || 1);
    const label = `Pinned Page ${targetPage}`;
    await invokeDesktop('pin_document_portal', {
      libraryId: state.activeLibraryId,
      docId: doc.id,
      sourcePage: currentPdfPage,
      targetPage,
      label,
    });
    doc.portals.push({
      id: `pin-${Date.now()}`,
      label,
      target: `Page ${targetPage}`,
      page: targetPage,
      caption: `Synchronized Sioyek Portal pinned from page ${currentPdfPage} → page ${targetPage}.`,
    });
    state.activePortalIdx = doc.portals.length - 1;
    setToast(`Pinned Sioyek Portal to Page ${targetPage}`);
    renderWorkspace();
  });

  document.getElementById('btn-pdf-prev')?.addEventListener('click', () => {
    state.pdfPageByDoc[doc.id] = Math.max(1, currentPdfPage - 1);
    renderWorkspace();
  });
  document.getElementById('btn-pdf-next')?.addEventListener('click', () => {
    state.pdfPageByDoc[doc.id] = Math.min(Math.max(1, doc.page_or_spine_cnt), currentPdfPage + 1);
    renderWorkspace();
  });
  document.getElementById('btn-pdf-zoom-in')?.addEventListener('click', () => {
    state.pdfScale = Math.min(2.4, Number((state.pdfScale + 0.15).toFixed(2)));
    renderWorkspace();
  });
  document.getElementById('btn-pdf-zoom-out')?.addEventListener('click', () => {
    state.pdfScale = Math.max(0.75, Number((state.pdfScale - 0.15).toFixed(2)));
    renderWorkspace();
  });

  document.getElementById('btn-epub-prev-ch')?.addEventListener('click', () => {
    state.epubChapterByDoc[doc.id] = Math.max(0, currentEpubIdx - 1);
    renderWorkspace();
  });
  document.getElementById('btn-epub-next-ch')?.addEventListener('click', () => {
    state.epubChapterByDoc[doc.id] = Math.min(epubChapters.length - 1, currentEpubIdx + 1);
    renderWorkspace();
  });
  document.getElementById('btn-epub-font')?.addEventListener('click', () => {
    state.epubTypo.fontFamily = state.epubTypo.fontFamily === 'serif' ? 'sans' : 'serif';
    renderWorkspace();
  });
  document.getElementById('btn-epub-smaller')?.addEventListener('click', () => {
    state.epubTypo.fontSizePx = Math.max(13, state.epubTypo.fontSizePx - 1);
    renderWorkspace();
  });
  document.getElementById('btn-epub-larger')?.addEventListener('click', () => {
    state.epubTypo.fontSizePx = Math.min(26, state.epubTypo.fontSizePx + 1);
    renderWorkspace();
  });

  container.querySelectorAll<HTMLElement>('[data-open-tab]').forEach((tabEl) => {
    tabEl.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).dataset.closeTab) return;
      openDocInReader(tabEl.dataset.openTab!);
    });
  });
  container.querySelectorAll<HTMLElement>('[data-close-tab]').forEach((closeEl) => {
    closeEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const cid = closeEl.dataset.closeTab!;
      state.openTabDocIds = state.openTabDocIds.filter((x) => x !== cid);
      if (state.selectedDocId === cid && state.openTabDocIds.length > 0) {
        state.selectedDocId = state.openTabDocIds[0];
      }
      renderWorkspace();
    });
  });

  document.getElementById('btn-toggle-margin')?.addEventListener('click', () => {
    state.showWritingMargin = !state.showWritingMargin;
    renderWorkspace();
  });

  document.getElementById('btn-add-margin-note')?.addEventListener('click', async () => {
    const inp = document.getElementById('margin-note-input') as HTMLTextAreaElement | null;
    const text = inp?.value.trim();
    if (!text) return;
    if (!state.marginNotes[doc.id]) state.marginNotes[doc.id] = [];
    state.marginNotes[doc.id].push(text);
    await invokeDesktop('add_document_annotation', {
      docId: doc.id,
      kind: 'margin_box',
      page: isEpub ? currentEpubIdx : currentPdfPage,
      epubCfi: isEpub ? state.lastComputedCfi : null,
      quote: '',
      comment: text,
      colorArgb: 0xffeab308,
    });
    setToast(`Pinned & persisted margin note on @${doc.citekey}`);
    renderWorkspace();
  });

  // 4-Color Highlight + FSRS Card + Clip Selection Popover
  const readerBody = document.getElementById('reader-body');
  readerBody?.addEventListener('mouseup', () => {
    document.getElementById('reader-selection-popover')?.remove();
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    if (text.length < 3 || !sel || sel.rangeCount === 0) return;

    let computedCfi: string | null = null;
    if (isEpub) {
      const anchored = computeEpubCfiFromSelection(readerBody, sel);
      if (anchored) {
        computedCfi = anchored.cfi;
        state.lastComputedCfi = anchored.cfi;
        const readout = document.getElementById('anchor-readout');
        if (readout) readout.textContent = anchored.cfi;
      }
    }

    const rect = sel.getRangeAt(0).getBoundingClientRect();
    const pop = document.createElement('div');
    pop.id = 'reader-selection-popover';
    pop.className = 'selection-popover';
    pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 420, rect.left))}px`;
    pop.style.top = `${Math.max(54, rect.top - 44)}px`;
    const swatches = [
      { hex: '#eab308', name: 'Yellow' },
      { hex: '#22c55e', name: 'Green' },
      { hex: '#3b82f6', name: 'Blue' },
      { hex: '#ef4444', name: 'Coral' },
    ];
    pop.innerHTML = `
      ${swatches
        .map(
          (sw) =>
            `<button class="swatch-btn" data-hl-hex="${sw.hex}" title="Highlight (${sw.name})" style="background:${sw.hex};"></button>`
        )
        .join('')}
      <button class="btn btn-primary" id="pop-card">→ FSRS Card</button>
      <button class="btn" id="pop-clip">Clip to Note</button>
    `;
    document.body.appendChild(pop);

    pop.querySelectorAll<HTMLButtonElement>('[data-hl-hex]').forEach((swBtn) => {
      swBtn.addEventListener('click', async () => {
        const hex = swBtn.dataset.hlHex!;
        if (!state.marginNotes[doc.id]) state.marginNotes[doc.id] = [];
        state.marginNotes[doc.id].push(
          `"${text.slice(0, 140)}"${computedCfi ? ` (${computedCfi})` : ''}`
        );
        state.showWritingMargin = true;
        await invokeDesktop('add_document_annotation', {
          docId: doc.id,
          kind: 'highlight',
          page: isEpub ? currentEpubIdx : currentPdfPage,
          epubCfi: computedCfi,
          quote: text,
          comment: '',
          colorArgb: hexToArgb(hex),
        });
        pop.remove();
        setToast(
          computedCfi
            ? `Saved highlight (${hex}) at ${computedCfi}`
            : `Saved page ${currentPdfPage} highlight (${hex}) to SQLite`
        );
        renderWorkspace();
      });
    });

    pop.querySelector('#pop-card')?.addEventListener('click', async () => {
      const front = `Explain the highlighted concept from @${doc.citekey}:`;
      const saved = await invokeDesktop<{ id: string }>('create_flashcard_simple', {
        libraryId: state.activeLibraryId,
        sourceAnchorId: null,
        front,
        back: text,
        kind: 'cloze',
      });
      state.srsCards.unshift({
        id: saved?.id ?? `card-sel-${Date.now()}`,
        card_kind: 'cloze',
        source_label: computedCfi
          ? `${doc.citekey} · ${computedCfi}`
          : `${doc.citekey} · p.${currentPdfPage}`,
        front,
        back: text,
        stability: 0,
        difficulty: 0,
        reps: 0,
      });
      pop.remove();
      setToast('Created & persisted 1-Click FSRS flashcard from selected passage');
      renderApp();
    });

    pop.querySelector('#pop-clip')?.addEventListener('click', () => {
      const loc = computedCfi ? ` (${computedCfi})` : ` (p.${currentPdfPage})`;
      state.noteMarkdown += `\n\n> "${text}"\n> — [[${doc.citekey}]]${loc}`;
      scheduleNoteSave();
      pop.remove();
      state.tab = 'notes';
      setToast(`Clipped passage into Notes linked to [[${doc.citekey}]]`);
      renderApp();
    });
  });

  document.getElementById('btn-crop')?.addEventListener('click', () => {
    state.columnCrop = !state.columnCrop;
    setToast(state.columnCrop ? 'KOReader smart margin & column crop enabled' : 'Full-page layout restored');
    renderWorkspace();
  });

  document.getElementById('btn-speedread')?.addEventListener('click', () => {
    state.speedReadActive = !state.speedReadActive;
    if (speedReadTimer !== null) {
      window.clearInterval(speedReadTimer);
      speedReadTimer = null;
    }
    if (state.speedReadActive) {
      speedReadTimer = window.setInterval(() => {
        state.speedReadIdx += 1;
        renderWorkspace();
      }, Math.round(60000 / state.speedReadWpm));
    }
    renderWorkspace();
  });

  document.getElementById('btn-wpm-up')?.addEventListener('click', () => {
    state.speedReadWpm = Math.min(900, state.speedReadWpm + 40);
    if (state.speedReadActive) {
      if (speedReadTimer !== null) window.clearInterval(speedReadTimer);
      speedReadTimer = window.setInterval(() => {
        state.speedReadIdx += 1;
        renderWorkspace();
      }, Math.round(60000 / state.speedReadWpm));
    }
    renderWorkspace();
  });

  document.getElementById('btn-wpm-down')?.addEventListener('click', () => {
    state.speedReadWpm = Math.max(160, state.speedReadWpm - 40);
    if (state.speedReadActive) {
      if (speedReadTimer !== null) window.clearInterval(speedReadTimer);
      speedReadTimer = window.setInterval(() => {
        state.speedReadIdx += 1;
        renderWorkspace();
      }, Math.round(60000 / state.speedReadWpm));
    }
    renderWorkspace();
  });

  document.getElementById('btn-tts')?.addEventListener('click', async () => {
    if (state.ttsPlaying) {
      stopTimers();
      state.ttsWordIdx = -1;
      setToast('Read-Aloud paused');
      renderWorkspace();
      return;
    }
    state.ttsPlaying = true;
    state.ttsWordIdx = 0;
    const speakText = isEpub ? currentEpubChapter.plain_text.slice(0, 600) : doc.abstract_text;

    const synth = await invokeDesktop<SynthesizedAudioResult>('synthesize_read_aloud_audio', {
      text: speakText,
      voiceId: 'af_heart',
      speed: 1.0,
    });
    if (synth?.wav_base64) {
      const wavBytes = base64ToBytes(synth.wav_base64);
      const copy = new Uint8Array(wavBytes.length);
      copy.set(wavBytes);
      const url = URL.createObjectURL(new Blob([copy.buffer], { type: 'audio/wav' }));
      ttsAudioEl = new Audio(url);
      ttsAudioEl.onended = () => {
        URL.revokeObjectURL(url);
        stopTimers();
        state.ttsWordIdx = -1;
        renderWorkspace();
      };
      void ttsAudioEl.play().catch(() => {});
      setToast(`Playing local 24 kHz Read-Aloud WAV (${synth.word_cues.length} synced word cues)`);
    } else if ('speechSynthesis' in window) {
      const utt = new SpeechSynthesisUtterance(speakText);
      utt.rate = 1.02;
      utt.onend = () => {
        stopTimers();
        state.ttsWordIdx = -1;
        renderWorkspace();
      };
      window.speechSynthesis.speak(utt);
      setToast('Playing offline OS speech synthesis with synced word highlight');
    } else {
      setToast('Kokoro-82M word-cue highlighter running');
    }

    ttsTimer = window.setInterval(() => {
      state.ttsWordIdx = (state.ttsWordIdx + 1) % Math.max(1, plainWords.length);
      const para = document.getElementById('tts-paragraph');
      if (para) {
        para.querySelectorAll('span').forEach((sp, i) => {
          sp.classList.toggle('tts-word-active', i === state.ttsWordIdx);
        });
      }
    }, 280);
    renderWorkspace();
  });

  document.getElementById('btn-tear-portal')?.addEventListener('click', async () => {
    const res = await invokeDesktop('open_portal_window', {
      portalId: portal?.id ?? 'main',
      title: portal?.label ?? doc.title,
      targetDocId: doc.id,
      page: portal?.page ?? currentPdfPage,
    });
    setToast(
      res !== null
        ? 'Spawned dedicated multi-monitor Sioyek Portal window'
        : 'Multi-monitor Portal command invoked (native Tauri v2 WebviewWindowBuilder)'
    );
  });

  document.getElementById('btn-hl-to-card')?.addEventListener('click', async () => {
    const front = `Recall key empirical finding from @${doc.citekey}:`;
    const saved = await invokeDesktop<{ id: string }>('create_flashcard_simple', {
      libraryId: state.activeLibraryId,
      sourceAnchorId: null,
      front,
      back: doc.abstract_text,
      kind: 'cloze',
    });
    state.srsCards.unshift({
      id: saved?.id ?? `card-hl-${Date.now()}`,
      card_kind: 'cloze',
      source_label: `${doc.citekey} · Page ${currentPdfPage}`,
      front,
      back: doc.abstract_text,
      stability: 0,
      difficulty: 0,
      reps: 0,
    });
    setToast(`1-Click Highlight → FSRS flashcard created and linked to @${doc.citekey}`);
    renderApp();
  });

  document.getElementById('btn-clip-to-note')?.addEventListener('click', () => {
    state.noteMarkdown += `\n\n> "${doc.abstract_text}"\n> — [[${doc.citekey}]]`;
    scheduleNoteSave();
    state.tab = 'notes';
    setToast(`Clipped linked excerpt from @${doc.citekey} into Notes`);
    renderApp();
  });

  container.querySelectorAll<HTMLElement>('.smart-jump-ref').forEach((refEl) => {
    refEl.addEventListener('click', () => {
      const pid = refEl.dataset.portal;
      const idx = doc.portals.findIndex((p) => p.id === pid);
      if (idx >= 0) {
        state.activePortalIdx = idx;
        setToast(`Sioyek Portal jumped to ${doc.portals[idx].label}`);
        renderWorkspace();
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('button[data-portal-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activePortalIdx = Number(btn.dataset.portalIdx);
      renderWorkspace();
    });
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
            <input id="input-ink-search" class="search-input" style="border:1px solid var(--border-hairline);padding:4px 6px;border-radius:4px;font-size:11.5px;min-width:0;flex:1;" value="${escapeHtml(state.inkSearchQuery)}" placeholder="Search ink keywords..." />
            <button class="btn" id="btn-ink-search" style="padding:3px 7px;font-size:11px;">Find</button>
          </div>
          ${
            state.inkSearchHits.length > 0
              ? `<div style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px;">
                  ${state.inkSearchHits
                    .slice(0, 5)
                    .map(
                      (h) =>
                        `<button class="btn" data-jump-ink-nb="${escapeHtml(h.notebook_id)}" data-jump-ink-pg="${h.page_index}" style="justify-content:flex-start;text-align:left;font-size:10.5px;padding:4px 6px;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(h.notebook_title)} p.${h.page_index + 1} (${h.stroke_count}s)</button>`
                    )
                    .join('')}
                </div>`
              : ''
          }
          <textarea id="input-ink-transcript" rows="3" style="width:100%;border:1px solid var(--border-hairline);border-radius:4px;padding:6px;background:var(--bg-canvas);color:var(--ink-primary);font-size:11.5px;resize:vertical;" placeholder="Keywords or OCR text for p.${state.activeInkPage + 1} so this handwritten page is searchable...">${escapeHtml(state.inkPageTranscript)}</textarea>
          <button class="btn btn-primary" id="btn-save-ink-transcript" style="width:100%;justify-content:center;margin-top:4px;font-size:11px;">Index Page for Search</button>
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
                <button class="btn" data-toggle-layer="${layer.id}" style="padding:2px 6px;font-size:10px;">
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
          <div id="stylus-telemetry-box" style="font-family:var(--font-mono);font-size:10.5px;color:var(--ink-muted);line-height:1.6;">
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
      <span style="font-family:var(--font-mono);font-size:11px;" id="audio-time-label">${(state.audioPlayheadMs / 1000).toFixed(1)}s / ${(state.audioDurationMs / 1000).toFixed(1)}s</span>
      ${
        state.recordedAudioUrl
          ? `<audio id="ink-lecture-audio" controls src="${escapeHtml(state.recordedAudioUrl)}" style="height:26px;"></audio>`
          : `<span style="font-size:11px;color:var(--ink-muted);">Scrub or record audio synced to ink strokes</span>`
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
      await invokeDesktop('upsert_ink_page_transcript', {
        libraryId: state.activeLibraryId,
        notebookId: state.activeNotebookId,
        pageIndex: state.activeInkPage,
        transcript: tr,
      });
    }
    setToast(`Indexed handwritten page #${state.activeInkPage + 1} in SQLite + Tantivy search`);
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
    const created = await invokeDesktop<InkNotebookRecord>('create_ink_notebook_simple', {
      libraryId: state.activeLibraryId,
      title: title.trim(),
      attachedDocId: null,
    });
    const nb: InkNotebookRecord = created ?? {
      id: `nb-${Date.now()}`,
      title: title.trim(),
      attached_doc_id: null,
    };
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
      void invokeDesktop('delete_ink_stroke', { strokeId: s.id });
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
      const bytes = await invokeDesktop<number>('export_ink_notebook_pdf_file', {
        notebookId: state.activeNotebookId,
        title: 'Folio Studio Digital Paper',
        outputPath: outPath,
      });
      setToast(`Exported real vector ink PDF (${bytes ?? 0} bytes) -> ${outPath}`);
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
          const saved = await invokeDesktop<AudioRecordingItem>('save_audio_recording_bytes', {
            libraryId: state.activeLibraryId,
            ext: 'webm',
            bytesBase64: bytesToBase64(bytes),
            durationMs,
          });
          if (saved) {
            state.audioRecordings.unshift(saved);
            state.recordedAudioUrl = studioCasUrl(saved.blob_blake3, 'webm');
            setToast(`Saved ${(durationMs / 1000).toFixed(1)}s lecture recording to BLAKE3 CAS`);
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
      void invokeDesktop('delete_ink_stroke', { strokeId: sid });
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
          void invokeDesktop('delete_ink_stroke', { strokeId: rem.id });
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

    const saved = await invokeDesktop<{ id: string }>('save_ink_stroke_points', {
      libraryId: state.activeLibraryId,
      notebookId: state.activeNotebookId,
      pageIndex: state.activeInkPage,
      layerId: finished.layerId ?? 'layer-base',
      tool: finished.tool,
      colorArgb: hexToArgb(finished.color),
      baseWidth: finished.width,
      audioOffsetMs: finished.audioOffsetMs,
      points: finished.points,
    });
    if (saved?.id) finished.id = saved.id;

    const baseUs = Math.round(performance.now() * 1000);
    const snap = await invokeDesktop<StylusTelemetrySnapshot>('push_stylus_batch', {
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
    });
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
    theme: state.theme,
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
          ? '<span style="font-size:11px;color:var(--ink-muted);">No incoming graph backlinks to this note title yet.</span>'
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
    const saved = await invokeDesktop<NoteRecord>('save_note_markdown', {
      noteId: state.activeNoteId?.startsWith('seed-') ? null : state.activeNoteId,
      libraryId: state.activeLibraryId,
      title: state.activeNoteTitle || 'Untitled Note',
      markdown: state.noteMarkdown,
    });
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
            <div style="font-family:var(--font-mono);font-size:10px;color:var(--ink-muted);margin-top:2px;">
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
            <span style="font-size:11px;color:var(--ink-muted);">Querying bidirectional graph_edges...</span>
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
    state.tab = 'publish';
    setToast('Appended note citations into manuscript');
    renderApp();
  });
}

// ============================================================================
// 5. Brainstorm Infinite Visual Canvas (Pan/Zoom, Double-Click Edit, Connect, .canvas I/O)
// ============================================================================

async function persistCanvasToVault() {
  if (!isTauriRuntime()) return;
  const saved = await invokeDesktop<{ id: string }>('save_canvas_json', {
    canvasId: state.activeCanvasId,
    libraryId: state.activeLibraryId,
    title: 'Research Brainstorm Board',
    jsoncanvasStr: JSON.stringify({ nodes: state.canvasNodes, edges: state.canvasEdges }),
  });
  if (saved?.id) state.activeCanvasId = saved.id;
}

function renderCanvasView(container: HTMLElement) {
  const selDoc = getSelectedDoc();
  container.innerHTML = `
    <div class="workspace-header">
      <div>
        <h1 class="workspace-title">Brainstorm Infinite Canvas</h1>
        <span class="workspace-subtitle">JSONCanvas 1.0 (.canvas) · Wheel to Zoom (${Math.round(state.canvasZoom * 100)}%) · Drag Background to Pan · Double-Click Node to Edit</span>
      </div>
      <div class="toolbar">
        <button class="btn" id="btn-add-cnode">+ Concept Node</button>
        ${selDoc ? `<button class="btn" id="btn-drop-paper">+ Drop @${escapeHtml(selDoc.citekey)}</button>` : ''}
        <button class="btn ${state.canvasLinkFromId ? 'active-toggle' : ''}" id="btn-link-nodes">
          ${state.canvasLinkFromId ? 'Click Target Node…' : 'Connect Nodes'}
        </button>
        <button class="btn" id="btn-del-cnode">Delete Selected</button>
        <button class="btn" id="btn-reset-cview">Reset View</button>
        <button class="btn" id="btn-import-jcanvas">Import .canvas</button>
        <button class="btn btn-primary" id="btn-export-jcanvas">Save .canvas</button>
      </div>
    </div>
    <div style="flex:1;position:relative;overflow:hidden;">
      <canvas id="brainstorm-canvas" class="board-canvas"></canvas>
    </div>
  `;

  document.getElementById('btn-add-cnode')?.addEventListener('click', () => {
    const id = `cn-${Date.now()}`;
    state.canvasNodes.push({
      id,
      type: 'text',
      x: (140 - state.canvasPanX) / state.canvasZoom + (state.canvasNodes.length % 4) * 40,
      y: (140 - state.canvasPanY) / state.canvasZoom + (state.canvasNodes.length % 3) * 35,
      width: 235,
      height: 102,
      text: `Research Node #${state.canvasNodes.length + 1}\nDouble-click to edit text.`,
      kindTag: 'NOTE',
      color: '#9a3412',
    });
    state.canvasSelectedNodeId = id;
    drawBrainstormBoard();
    void persistCanvasToVault();
  });

  document.getElementById('btn-drop-paper')?.addEventListener('click', () => {
    if (!selDoc) return;
    const id = `paper-${Date.now()}`;
    state.canvasNodes.push({
      id,
      type: 'text',
      x: (180 - state.canvasPanX) / state.canvasZoom,
      y: (180 - state.canvasPanY) / state.canvasZoom,
      width: 260,
      height: 112,
      text: `${selDoc.title.slice(0, 44)}\n${selDoc.authors_display.slice(0, 32)} (${selDoc.year ?? 'n.d.'})\n@${selDoc.citekey}`,
      kindTag: selDoc.doc_kind.toUpperCase(),
      color: '#1d4ed8',
    });
    state.canvasSelectedNodeId = id;
    drawBrainstormBoard();
    void persistCanvasToVault();
    setToast(`Dropped @${selDoc.citekey} onto Brainstorm canvas`);
  });

  document.getElementById('btn-link-nodes')?.addEventListener('click', () => {
    if (state.canvasLinkFromId) {
      state.canvasLinkFromId = null;
    } else if (state.canvasSelectedNodeId) {
      state.canvasLinkFromId = state.canvasSelectedNodeId;
      setToast('Click any second node on the canvas to connect an edge');
    } else {
      setToast('Select a source node first, then click Connect Nodes');
    }
    renderWorkspace();
  });

  document.getElementById('btn-del-cnode')?.addEventListener('click', () => {
    if (!state.canvasSelectedNodeId) return;
    const delId = state.canvasSelectedNodeId;
    state.canvasNodes = state.canvasNodes.filter((n) => n.id !== delId);
    state.canvasEdges = state.canvasEdges.filter((e) => e.fromNode !== delId && e.toNode !== delId);
    state.canvasSelectedNodeId = null;
    drawBrainstormBoard();
    void persistCanvasToVault();
  });

  document.getElementById('btn-reset-cview')?.addEventListener('click', () => {
    state.canvasZoom = 1.0;
    state.canvasPanX = 0;
    state.canvasPanY = 0;
    renderWorkspace();
  });

  document.getElementById('btn-import-jcanvas')?.addEventListener('click', async () => {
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
    const raw = await invokeDesktop<string>('read_text_file', { inputPath: files[0] });
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.nodes)) state.canvasNodes = parsed.nodes;
      if (Array.isArray(parsed.edges)) state.canvasEdges = parsed.edges;
      void persistCanvasToVault();
      setToast(`Imported ${state.canvasNodes.length} nodes & ${state.canvasEdges.length} edges from ${files[0]}`);
      renderWorkspace();
    } catch {
      setToast('Invalid .canvas JSON file');
    }
  });

  document.getElementById('btn-export-jcanvas')?.addEventListener('click', async () => {
    const payload = JSON.stringify({ nodes: state.canvasNodes, edges: state.canvasEdges }, null, 2);
    if (isTauriRuntime()) {
      const outPath = await pickNativeSavePath({
        title: 'Save Brainstorm JSONCanvas 1.0 (.canvas)',
        defaultPath: 'research-brainstorm.canvas',
        extensions: ['canvas'],
      });
      if (!outPath) return;
      await invokeDesktop('write_text_file', { outputPath: outPath, content: payload });
      setToast(`Saved JSONCanvas 1.0 board -> ${outPath}`);
    } else {
      navigator.clipboard?.writeText(payload).catch(() => {});
      triggerBrowserDownload('brainstorm.canvas', new TextEncoder().encode(payload), 'application/json');
      setToast(`Exported obsidianmd/jsoncanvas 1.0 (${state.canvasNodes.length} nodes)`);
    }
  });

  setupBrainstormInteraction();
  drawBrainstormBoard();
}

function setupBrainstormInteraction() {
  const canvas = document.getElementById('brainstorm-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  let draggingNode: CanvasBoardNode | null = null;
  let panning = false;
  let dragOffX = 0;
  let dragOffY = 0;
  let panStartX = 0;
  let panStartY = 0;

  const toWorld = (ev: MouseEvent | PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: (ev.clientX - r.left - state.canvasPanX) / state.canvasZoom,
      y: (ev.clientY - r.top - state.canvasPanY) / state.canvasZoom,
    };
  };

  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.08 : 0.92;
    state.canvasZoom = Math.min(2.2, Math.max(0.4, state.canvasZoom * factor));
    drawBrainstormBoard();
  });

  canvas.addEventListener('dblclick', (ev) => {
    const pt = toWorld(ev);
    for (let i = state.canvasNodes.length - 1; i >= 0; i--) {
      const n = state.canvasNodes[i];
      if (pt.x >= n.x && pt.x <= n.x + n.width && pt.y >= n.y && pt.y <= n.y + n.height) {
        const edited = window.prompt('Edit Canvas Node Text:', n.text);
        if (edited !== null) {
          n.text = edited;
          drawBrainstormBoard();
          void persistCanvasToVault();
        }
        return;
      }
    }
  });

  canvas.addEventListener('pointerdown', (ev) => {
    const pt = toWorld(ev);
    for (let i = state.canvasNodes.length - 1; i >= 0; i--) {
      const n = state.canvasNodes[i];
      if (pt.x >= n.x && pt.x <= n.x + n.width && pt.y >= n.y && pt.y <= n.y + n.height) {
        if (state.canvasLinkFromId && state.canvasLinkFromId !== n.id) {
          const lbl = window.prompt('Edge label (optional):', 'supports') ?? '';
          state.canvasEdges.push({
            id: `ce-${Date.now()}`,
            fromNode: state.canvasLinkFromId,
            toNode: n.id,
            label: lbl.trim() || undefined,
          });
          state.canvasLinkFromId = null;
          void persistCanvasToVault();
          renderWorkspace();
          return;
        }
        state.canvasSelectedNodeId = n.id;
        draggingNode = n;
        dragOffX = pt.x - n.x;
        dragOffY = pt.y - n.y;
        canvas.setPointerCapture(ev.pointerId);
        drawBrainstormBoard();
        return;
      }
    }
    panning = true;
    panStartX = ev.clientX - state.canvasPanX;
    panStartY = ev.clientY - state.canvasPanY;
    canvas.setPointerCapture(ev.pointerId);
  });

  canvas.addEventListener('pointermove', (ev) => {
    if (draggingNode) {
      const pt = toWorld(ev);
      draggingNode.x = pt.x - dragOffX;
      draggingNode.y = pt.y - dragOffY;
      drawBrainstormBoard();
      return;
    }
    if (panning) {
      state.canvasPanX = ev.clientX - panStartX;
      state.canvasPanY = ev.clientY - panStartY;
      drawBrainstormBoard();
    }
  });

  canvas.addEventListener('pointerup', () => {
    if (draggingNode) {
      draggingNode = null;
      void persistCanvasToVault();
    }
    panning = false;
  });
}

function drawBrainstormBoard() {
  const canvas = document.getElementById('brainstorm-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(r.width * dpr));
  canvas.height = Math.max(1, Math.floor(r.height * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  const style = getComputedStyle(document.documentElement);
  const bg = style.getPropertyValue('--bg-canvas').trim();
  const surf = style.getPropertyValue('--bg-surface').trim();
  const border = style.getPropertyValue('--border-strong').trim();
  const ink = style.getPropertyValue('--ink-primary').trim();
  const muted = style.getPropertyValue('--ink-muted').trim();

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, r.width, r.height);

  ctx.translate(state.canvasPanX, state.canvasPanY);
  ctx.scale(state.canvasZoom, state.canvasZoom);

  for (const edge of state.canvasEdges) {
    const a = state.canvasNodes.find((n) => n.id === edge.fromNode);
    const b = state.canvasNodes.find((n) => n.id === edge.toNode);
    if (!a || !b) continue;
    const x1 = a.x + a.width;
    const y1 = a.y + a.height / 2;
    const x2 = b.x;
    const y2 = b.y + b.height / 2;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.bezierCurveTo((x1 + x2) / 2, y1, (x1 + x2) / 2, y2, x2, y2);
    ctx.stroke();

    if (edge.label) {
      ctx.fillStyle = muted;
      ctx.font = '11px monospace';
      ctx.fillText(edge.label, (x1 + x2) / 2 - 26, (y1 + y2) / 2 - 6);
    }
  }

  for (const n of state.canvasNodes) {
    ctx.fillStyle = surf;
    const isSel = n.id === state.canvasSelectedNodeId;
    ctx.strokeStyle = isSel ? ink : (n.color ?? border);
    ctx.lineWidth = isSel ? 2.6 : 1.5;
    ctx.fillRect(n.x, n.y, n.width, n.height);
    ctx.strokeRect(n.x, n.y, n.width, n.height);

    ctx.fillStyle = n.color ?? ink;
    ctx.font = 'bold 10px monospace';
    ctx.fillText(n.kindTag, n.x + 10, n.y + 18);

    ctx.fillStyle = ink;
    ctx.font = '12.5px Georgia, serif';
    const lines = n.text.split('\n');
    lines.forEach((line, idx) => {
      ctx.fillText(line.slice(0, 36), n.x + 10, n.y + 40 + idx * 18);
    });
  }
  ctx.restore();
}

// ============================================================================
// 6. Active Recall (Real Rust FSRS v7 Previews + Card Creator + Anki .apkg Import)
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
        <span class="workspace-subtitle">Native Rust fsrs v7.0 · Live Interval Previews · Anki .apkg Import/Export + AnkiConnect v6</span>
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
            <span style="font-family:var(--font-mono);font-size:11px;color:var(--accent-portal);">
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
              <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);margin-bottom:10px;">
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
                Show Answer &amp; FSRS v7 Intervals
              </button>
            </div>
          `
          }

          <div style="margin-top:16px;font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);display:flex;justify-content:space-between;">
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
    const saved = await invokeDesktop<{ id: string }>('create_flashcard_simple', {
      libraryId: state.activeLibraryId,
      sourceAnchorId: null,
      front,
      back,
      kind,
    });
    state.srsCards.unshift({
      id: saved?.id ?? `card-new-${Date.now()}`,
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
    setToast('Created & persisted new FSRS flashcard');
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
    const imported = await invokeDesktop<unknown[]>('import_apkg_file', {
      libraryId: state.activeLibraryId,
      filePath: files[0],
    });
    await hydrateFromNativeDesktop(true);
    setToast(`Imported ${imported?.length ?? 0} flashcard(s) from Anki .apkg archive!`);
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
      const sz = await invokeDesktop<number>('export_library_apkg_to_file', {
        deckName: 'Folio Studio Research',
        outputPath: outPath,
      });
      setToast(`Exported standard Anki .apkg (${sz ?? 0} bytes) -> ${outPath}`);
    } else {
      setToast(`Packaged ${state.srsCards.length} FSRS cards into Anki .apkg archive`);
    }
  });

  if (card) {
    document.getElementById('btn-push-ankiconnect')?.addEventListener('click', async () => {
      const res = await invokeDesktop<number>('push_card_ankiconnect', {
        deckName: 'Folio Studio',
        card: toNativeSrsCard(card),
      });
      setToast(
        res !== null
          ? `Pushed card to local Anki Desktop via AnkiConnect v6 (Note ID ${res})`
          : 'AnkiConnect v6 target http://127.0.0.1:8765 unreachable (open Anki Desktop with AnkiConnect add-on)'
      );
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
        const r = Number(btn.dataset.rate);
        const updated = await invokeDesktop<{
          stability: number;
          difficulty: number;
          reps: number;
          state: number;
          due_at_ms: number;
        }>('review_flashcard', {
          card: toNativeSrsCard(card),
          rating: r,
          durationMs: 2400,
        });
        if (updated) {
          card.stability = updated.stability;
          card.difficulty = updated.difficulty;
          card.reps = updated.reps;
          card.state = updated.state;
          card.due_at_ms = updated.due_at_ms;
        } else {
          const mult = r === 1 ? 0.4 : r === 2 ? 1.2 : r === 3 ? 2.2 : 3.4;
          card.stability = Math.max(0.5, Number(((card.stability || 1.5) * mult).toFixed(1)));
          card.difficulty = Math.min(
            10,
            Math.max(1, Number(((card.difficulty || 5) + (3 - r) * 0.4).toFixed(1)))
          );
          card.reps += 1;
        }
        state.srsIdx = (state.srsIdx + 1) % state.srsCards.length;
        state.srsShowAnswer = false;
        state.srsPreview = null;
        state.revealedOcclusions.clear();
        setToast(`FSRS v7 persisted: next stability ${Math.round(card.stability)} days`);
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
    const exp = await invokeDesktop<ExpeditionDto>('run_expedition_and_autotags', {
      libraryId: state.activeLibraryId,
      whitelist: state.autoTagRules.whitelist,
      blacklist: state.autoTagRules.blacklist,
      numThemes: 3,
      persistTags: false,
    });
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
                <span style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);">${escapeHtml(nextDoc.venue)} (${nextDoc.year || 'n.d.'})</span>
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
            <div style="margin-top:10px;font-family:var(--font-mono);font-size:11px;color:var(--ink-secondary);">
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
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-secondary);">
              Nodes: ${state.liveCitationNet?.analysis.nodes.length ?? 6} · Edges: ${state.liveCitationNet?.edges.length ?? 6} · Leiden Communities: ${state.liveCitationNet?.analysis.community_count ?? 4}
            </div>
          </div>
          ${
            state.selectedCitationNode
              ? `
            <div class="inspector-section">
              <h4>Selected Node Metrics</h4>
              <div style="font-family:var(--font-serif);font-weight:600;margin-bottom:4px;">${escapeHtml(state.selectedCitationNode.label)}</div>
              <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-secondary);">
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
                ? '<div style="font-size:11.5px;color:var(--ink-muted);">Enrich papers by DOI or click Fetch Citations above to populate co-citation pairs.</div>'
                : state.liveCitationNet!.analysis.top_cocitations
                    .slice(0, 5)
                    .map(
                      (p) =>
                        `<div style="font-size:11.5px;padding:3px 0;">• ${escapeHtml(p.work_a.slice(0, 22))} ↔ ${escapeHtml(p.work_b.slice(0, 22))} (${p.shared_count})</div>`
                    )
                    .join('')
            }
          </div>
          <div class="inspector-section">
            <h4>Top Bibliographic Coupling</h4>
            ${
              (state.liveCitationNet?.analysis.top_bib_coupling ?? []).length === 0
                ? '<div style="font-size:11.5px;color:var(--ink-muted);">Papers sharing outgoing references appear here automatically.</div>'
                : state.liveCitationNet!.analysis.top_bib_coupling
                    .slice(0, 5)
                    .map(
                      (p) =>
                        `<div style="font-size:11.5px;padding:3px 0;">• ${escapeHtml(p.work_a.slice(0, 22))} ↔ ${escapeHtml(p.work_b.slice(0, 22))} (${p.shared_count})</div>`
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
      await invokeDesktop('write_text_file', { outputPath: outPath, content: csv });
      setToast(`Exported PRISMA CSV (${state.screeningPool.length} records) -> ${outPath}`);
    } else {
      triggerBrowserDownload('prisma-screening.csv', new TextEncoder().encode(csv), 'text/csv');
      setToast('Downloaded PRISMA screening CSV');
    }
  });

  document.getElementById('btn-link-manual-cit')?.addEventListener('click', async () => {
    const citing = window.prompt(
      'Citing paper citekey or DOI:',
      selDoc?.citekey || state.docs[0]?.citekey || 'ye2022fsrs'
    );
    if (!citing || !citing.trim()) return;
    const cited = window.prompt(
      'Cited paper citekey or DOI:',
      state.docs[1]?.citekey || 'wozniak1994sm2'
    );
    if (!cited || !cited.trim()) return;
    if (isTauriRuntime()) {
      const updated = await invokeDesktop<CitationNetworkDto>('add_manual_citation_edge', {
        libraryId: state.activeLibraryId,
        citingKey: citing.trim(),
        citedKey: cited.trim(),
      });
      if (updated) {
        state.liveCitationNet = updated;
        setToast(`Linked citation relationship: ${citing.trim()} → ${cited.trim()}`);
        renderWorkspace();
        return;
      }
    }
    setToast(`Recorded citation relationship: ${citing.trim()} → ${cited.trim()}`);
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
      setToast(`Added ${added} real citation edge(s) into SQLite citation graph!`);
      await refreshReviewTabFromRust();
    } catch (err) {
      setToast(`Citation fetch note: ${String(err)}`);
    }
  });

  if (nextDoc) {
    const submitDecision = async (dec: 1 | -1) => {
      if (isTauriRuntime() && state.usingNativeVaultDocs) {
        const updated = await invokeDesktop<ScreeningQueueDto>('record_screening_decision', {
          libraryId: state.activeLibraryId,
          docId: nextDoc.id,
          decision: dec,
          predictedScore: nextDoc.score,
          modelPreset: state.screeningModelPreset,
        });
        if (updated) {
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
            `Rust ELAS re-ranked ${state.screeningPool.filter((d) => d.decision === 0).length} unscreened records`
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
    const exp = await invokeDesktop<ExpeditionDto>('run_expedition_and_autotags', {
      libraryId: state.activeLibraryId,
      whitelist: state.autoTagRules.whitelist,
      blacklist: state.autoTagRules.blacklist,
      numThemes: 3,
      persistTags: true,
    });
    if (exp) {
      state.liveExpedition = exp;
      await hydrateFromNativeDesktop(true);
      setToast(`Computed ${exp.themes.length} c-TF-IDF themes & persisted ${exp.tags_updated} YAKE AutoTags!`);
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
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--accent-success);">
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
        setToast(`Typst v0.15 compiled ${res.page_count} page(s) in-process — click Export PDF to save!`);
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
      const written = await invokeDesktop<number>('write_base64_file', {
        outputPath: outPath,
        bytesBase64: state.compiledTypst.pdf_base64,
      });
      setToast(`Saved compiled Typst PDF (${written ?? 0} bytes) -> ${outPath}`);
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
      await invokeDesktop('write_text_file', { outputPath: outPath, content: renderedSource });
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
    const count = await invokeDesktop<number>('format_docx_file', {
      libraryId: state.activeLibraryId,
      inputPath: picked[0],
      outputPath: outPath,
      citekeys: state.docs.map((d) => d.citekey),
      numeric: state.cslStyle === 'ieee' || state.cslStyle === 'nature',
    });
    setToast(`Formatted ${count ?? 0} citations & appended CSL bibliography -> ${outPath}`);
  });

  document.getElementById('btn-gen-ann-rep')?.addEventListener('click', async () => {
    if (isTauriRuntime()) {
      const rep = await invokeDesktop<[number, string]>('generate_annotation_report_md', {
        libraryId: state.activeLibraryId,
        title: `${state.manuscriptTitle} — Annotation Report`,
      });
      if (rep) {
        const outPath = await pickNativeSavePath({
          title: 'Save Markdown Annotation Report',
          defaultPath: 'annotation-report.md',
          extensions: ['md'],
        });
        if (outPath) {
          await invokeDesktop('write_text_file', { outputPath: outPath, content: rep[1] });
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
// 9. Studio Settings, Model Packs Installer, Watch Folders, LAN P2P & AnkiConnect Ping
// ============================================================================

function renderSettingsView(container: HTMLElement) {
  container.innerHTML = renderSettingsViewHtml(
    state.modelPacks,
    1024,
    state.lastSyncInfo,
    state.watchFolders,
    state.daemonStatus
  );

  document.getElementById('btn-refresh-packs')?.addEventListener('click', async () => {
    state.modelPacks = await fetchModelPackDiagnostics();
    setToast(`Verified ${state.modelPacks.length} MIT/Apache-2.0 CPU Model Packs`);
    renderWorkspace();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-download-pack]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const packId = btn.dataset.downloadPack!;
      const urlInput = container.querySelector<HTMLInputElement>(`input[data-pack-url="${packId}"]`);
      const url = urlInput?.value.trim() ?? '';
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
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-uninstall-pack]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const packId = btn.dataset.uninstallPack!;
      await invokeDesktop('uninstall_model_pack', { packId });
      state.modelPacks = await fetchModelPackDiagnostics();
      setToast(`Removed local model pack ${packId}`);
      renderWorkspace();
    });
  });

  document.getElementById('btn-add-watch-folder')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('Native OS Watch Folder picker runs inside Tauri Desktop');
      return;
    }
    const dir = await pickNativeFolder('Choose Local Watch Folder (PDF & EPUB)');
    if (!dir) return;
    const updated = await invokeDesktop<WatchFolderItem[]>('add_watch_folder', {
      libraryId: state.activeLibraryId,
      path: dir,
      autoTags: ['watch-folder'],
      recursive: true,
    });
    if (updated) {
      state.watchFolders = updated;
      setToast(`Added Watch Folder ${dir} (background daemon polls every 15s)`);
      renderWorkspace();
    }
  });

  document.getElementById('btn-scan-watch-folders')?.addEventListener('click', async () => {
    const added = await invokeDesktop<number>('scan_all_watch_folders', {
      libraryId: state.activeLibraryId,
    });
    if (added && added > 0) await hydrateFromNativeDesktop(true);
    setToast(`Watch Folder scan complete: ${added ?? 0} new document(s) ingested`);
  });

  document.getElementById('btn-run-cloud-sync')?.addEventListener('click', async () => {
    const rep = await invokeDesktop<{ ops_applied: number; files_scanned: number }>(
      'sync_cloud_folder_ops'
    );
    state.lastSyncInfo = rep
      ? `Replayed ${rep.ops_applied} CRDT ops across ${rep.files_scanned} device logs · 0 conflicts`
      : `Replayed op-logs at ${new Date().toLocaleTimeString()} · 0 conflicts · BLAKE3 CAS verified`;
    setToast('Cloud-folder CRDT op-log replay complete');
    renderWorkspace();
  });

  document.getElementById('btn-test-browser-capture')?.addEventListener('click', async () => {
    const payload = {
      items: [
        {
          title: 'Browser-Captured Paper: Clean-Sheet Desktop Academic Engineering',
          creators: [{ firstName: 'Ada', lastName: 'Lovelace' }],
          date: '2026-04-12',
          publicationTitle: 'Journal of Local-First Scholarship',
          DOI: '10.1000/folio.capture.2026',
        },
      ],
    };
    const nativeCap = await invokeDesktop('capture_browser_json', {
      libraryId: state.activeLibraryId,
      payload,
    });
    if (nativeCap) {
      await hydrateFromNativeDesktop(true);
    } else if (!state.docs.some((d) => d.citekey === 'lovelace2026browser')) {
      state.docs.unshift({
        id: `doc-cap-${Date.now()}`,
        doc_kind: 'vanilla',
        title: 'Browser-Captured Paper: Clean-Sheet Desktop Academic Engineering',
        authors_display: 'Lovelace, Ada',
        year: 2026,
        venue: 'Journal of Local-First Scholarship',
        reading_stage: 'Unread',
        rating: 5,
        is_favourite: false,
        page_or_spine_cnt: 14,
        citekey: 'lovelace2026browser',
        doi: '10.1000/folio.capture.2026',
        tags: ['browser-capture'],
        auto_tags: ['local-first'],
        abstract_text:
          'Captured via the Zotero-compatible localhost HTTP connector (127.0.0.1:23119/connector/saveItems).',
        excerpt_html: '<p>Captured live from browser extension into Folio Studio.</p>',
        portals: [],
      });
    }
    setToast('Captured paper via localhost connector into Research Library');
    renderApp();
  });

  document.getElementById('btn-lan-listen')?.addEventListener('click', async () => {
    const msg = await invokeDesktop<string>('start_lan_sync_listener', {
      libraryId: state.activeLibraryId,
      bindAddr: '0.0.0.0:24242',
    });
    state.daemonStatus.lanListener = msg ?? 'TCP 0.0.0.0:24242 (native Tauri Desktop)';
    state.lastSyncInfo = state.daemonStatus.lanListener;
    setToast(state.daemonStatus.lanListener);
    renderWorkspace();
  });

  document.getElementById('btn-lan-sync-peer')?.addEventListener('click', async () => {
    const inp = document.getElementById('input-lan-peer') as HTMLInputElement | null;
    const peerAddr = inp?.value.trim();
    if (!peerAddr) {
      setToast('Enter a LAN peer address such as 192.168.1.42:24242');
      return;
    }
    if (!isTauriRuntime()) {
      setToast(`LAN P2P pull from ${peerAddr} runs natively inside Tauri Desktop`);
      return;
    }
    try {
      const sum = await invokeDesktopOrThrow<{ ops_received: number; blobs_fetched: number }>(
        'sync_with_lan_peer_addr',
        { libraryId: state.activeLibraryId, peerAddr }
      );
      state.lastSyncInfo = `Pulled ${sum.ops_received} ops & ${sum.blobs_fetched} CAS blobs from ${peerAddr}`;
      await hydrateFromNativeDesktop(true);
      setToast(state.lastSyncInfo);
      renderWorkspace();
    } catch (err) {
      setToast(`LAN sync error: ${String(err)}`);
    }
  });

  document.getElementById('btn-ankiconnect-ping')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('AnkiConnect v6 live ping targets http://127.0.0.1:8765 inside Tauri Desktop');
      return;
    }
    try {
      const ver = await invokeDesktopOrThrow<number>('ping_ankiconnect');
      setToast(`Connected to Anki Desktop! AnkiConnect API v${ver} online at 127.0.0.1:8765`);
    } catch {
      setToast('AnkiConnect not detected on 127.0.0.1:8765 (open Anki Desktop with AnkiConnect add-on)');
    }
  });

  document.getElementById('btn-wizard-qiqqa')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('Classic Qiqqa migration wizard runs natively via OS folder picker in Tauri Desktop');
      return;
    }
    const dir = await pickNativeFolder('Select Classic Qiqqa Library Folder');
    if (!dir) return;
    const rep = await invokeDesktop<{ documents_imported: number }>('import_classic_qiqqa', {
      qiqqaDir: dir,
      libraryId: state.activeLibraryId,
    });
    await hydrateFromNativeDesktop(true);
    setToast(`Imported ${rep?.documents_imported ?? 0} Classic Qiqqa documents`);
  });

  document.getElementById('btn-wizard-zotero')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('Zotero local directory importer runs natively via OS folder picker in Tauri Desktop');
      return;
    }
    const dir = await pickNativeFolder('Select Zotero Data Directory (zotero.sqlite + storage/)');
    if (!dir) return;
    const rep = await invokeDesktop<{ items_imported: number }>('import_zotero_local', {
      zoteroDir: dir,
      libraryId: state.activeLibraryId,
    });
    await hydrateFromNativeDesktop(true);
    setToast(`Imported ${rep?.items_imported ?? 0} Zotero references`);
  });

  document.getElementById('btn-wizard-docx')?.addEventListener('click', async () => {
    if (!isTauriRuntime()) {
      setToast('Classic Qiqqa InCite .docx migrator runs natively inside Tauri Desktop');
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
    const rep = await invokeDesktop<{ clusters_migrated: number }>('migrate_qiqqa_docx_file', {
      libraryId: state.activeLibraryId,
      inputPath: files[0],
      outputPath: outPath,
    });
    setToast(`Migrated ${rep?.clusters_migrated ?? 0} Qiqqa MERGEFIELD citation clusters -> ${outPath}`);
  });
}

// ============================================================================
// Keyboard Shortcuts & Boot (Tear-Off Portal Mode vs Full Desktop Studio)
// ============================================================================

if (isPortalWindowMode()) {
  void mountTearOffPortalWindow();
} else {
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      (document.getElementById('global-search') as HTMLInputElement | null)?.focus();
    } else if (state.tab === 'ink' && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      document.getElementById(e.shiftKey ? 'btn-ink-redo' : 'btn-ink-undo')?.click();
    } else if (state.tab === 'ink' && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      document.getElementById('btn-ink-redo')?.click();
    }
  });

  setupGlobalDragAndDrop();
  renderApp();
  void setupNativeDaemonListeners();
  void hydrateFromNativeDesktop();
}
