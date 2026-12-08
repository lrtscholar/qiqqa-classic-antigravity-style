import {
  renderQiqqaConfigTab,
  renderQiqqaExpeditionTab,
  renderQiqqaInCiteTab,
  renderQiqqaLibraryTab,
  renderQiqqaReaderTab,
  renderQiqqaStartTab,
} from './main_qiqqa_tabs';
import { bindAppShell } from './app_shell';
import {
  QCONFIG_KEY,
  escapeHtml,
  getSelectedDoc,
  manualViewState,
  persistQiqqaConfig,
  saveWordDocToStorage,
  saveWorkbookToStorage,
  setToast,
  state,
} from './app_state';
import { renderInkView } from './main_ink_view';
import {
  destroyActiveNoteEditor,
  persistCanvasToVault,
  refreshNoteBacklinks,
  renderBrainstormTabView,
  renderNotesView,
  scheduleNoteSave,
} from './main_notes_views';
import { buildNamedLayoutMenuEntries, buildPaletteActions } from './main_palette';
import { refreshRustCslBibliography, renderPublishView } from './main_publish_view';
import {
  refreshReviewTabFromRust,
  refreshSrsIntervalPreview,
  renderReviewView,
  renderSrsView,
} from './main_study_views';
import { setBibDetailsLookup } from './bib_details';
import { localYmd } from './date_local';
import { inferBibType } from './citation_format';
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
  describeReferencesJump,
  findReferencesPage,
  studioCasUrl,
  triggerBrowserDownload,
  type DocRecord,
  type DuplicateClusterDto,
  type ExpeditionDto,
  type GroundedExcerptDto,
  type LibraryRecord,
  type NativeBootstrapPayload,
  type NativeDocDetailPayload,
  type NativeDocumentDto,
  type SearchHitDto,
  type SynthesizedAudioResult,
  type WatchFolderItem,
} from './bridge';

import { icon, type IconName } from './icons';
import { insertTextIntoWordModelAtCursor, mountSpreadsheetPane, mountWordEditorPane } from './office_panes';
import { isPortalWindowMode, mountTearOffPortalWindow } from './portal_window';
import { renderMassDuplicateCheckingView, renderQiqqaPivotView } from './qiqqa_discovery_modules';
import {
  renderCrossLibrarySearchView,
  renderDualTabbedLayout,
  type DockLayoutState,
  type DockLocation,
  type DockTab,
  type DockTabKind,
} from './qiqqa_dock_layout';
import {
  createDefaultQiqqaConfigState,
  openPopupInCiteModal,
  queryCrossrefCandidates,
  renderAnnotationReportViewerTab,
  renderQiqqaBibTexSnifferView,
  renderQiqqaWebBrowserView,
  type ScholarlySniffCandidate,
} from './qiqqa_incite_sniffer_config';

import { createDefaultPdfReaderTabState } from './qiqqa_reader';
import { loadHomeHubState, saveHomeHubState } from './qiqqa_start';
import { ensureDocExtraNormalized, formatDocBibtex, type DocExtraUserMeta } from './qiqqa_widgets';
import { fetchModelPackDiagnostics } from './settings';
import { mountSplitWorkspace } from './split_workspace';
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
import { saveLocalJson } from './local_store';
import {
  applyUiCustomizationToDom,
  chordLabel,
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
  getSidebarLayouts,
  loadAppearanceSettings,
  openQuickAppearanceDrawer,
  resolveActivePalette,
  saveAppearanceSettings,
  saveSidebarLayouts,
  type WorkspacePresetId,
} from './theme_and_layout';
import { copyText, copyTextReporting } from './copy_text';

// View modules reach these shell actions through app_shell.ts (function declarations are hoisted).
bindAppShell({
  appendQuickCaptureToVaultLazy,
  applyNamedLayoutNow,
  applyWorkspacePresetNow,
  attachPdfOrEpubToVanilla,
  buildShelf3dCtx,
  cloneDocTab,
  computeOcrStatusSummary,
  createFlashcardFromExcerpt,
  cycleToolbarModeNow,
  dropDocsIntoBrainstorm,
  exportBundleLibraryNow,
  getDocExtra,
  handleAddFiles,
  handleAddWatchFolder,
  handleCreateLibrary,
  handleCreateVanilla,
  handleEnrichDoi,
  handleExportBibOrRis,
  handleFormatExternalDocx,
  handleGenerateAnnotationReport,
  handleImportBibRis,
  handleImportQiqqa,
  handleImportZotero,
  handleMigrateLegacyQiqqaDocx,
  handleOpenDocRefsSplit,
  handlePingAnkiConnect,
  handleRunCloudSync,
  handleRunDuplicateAudit,
  handleScanWatchFolders,
  handleStartLanListener,
  handleStopLanListener,
  handleSyncLanPeer,
  handleTestBrowserCapture,
  hasChosenExperienceMode,
  hydrateFromNativeDesktop,
  importCrossrefJournalWork,
  importParsedBibRecordsToLibrary,
  insertCitationIntoManuscriptAndWord,
  mountFirstRunModeChoice,
  openBibtexLinterNow,
  openCpuAiLabNow,
  openCustomizeWorkspaceNow,
  openDocInReader,
  openFeatureAtlasNow,
  openIntranetSyncAndBundleDialog,
  openKnowledgeSuiteNow,
  openOfficeStatsLabNow,
  openOpenDiscoveryNow,
  openQuickAppearanceDrawerNow,
  openQuickCaptureNow,
  openShelf3dSuiteNow,
  openSnifferForDoc,
  openSubmissionDeskNow,
  openToolMdiTab,
  openUnifiedVaultNow,
  openUniversalCommandPaletteNow,
  persistDocMutation,
  popOutDocFloating,
  popOutPortalWindow,
  refreshExpeditionFromRust,
  renderApp,
  renderWorkspace,
  runGroundedSearchQa,
  saveCurrentLayoutNow,
  saveDocExtrasToStorage,
  saveHighlightAndNote,
  sendMatrixToIronCalcTab,
  toggleKokoroReadAloud,
  unsplitAllPanesNow,
});

let ttsTimer: number | null = null;
let ttsAudioEl: HTMLAudioElement | null = null;
// ============================================================================
// Live SQLite / CAS Multi-Library Hydration & Background Daemon Subscriptions
// ============================================================================

export async function hydrateFromNativeDesktop(silent = false, targetLibraryId?: string) {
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

  // The vault's due list replaces the sample cards even when it is empty, so a desktop review
  // never shows sample cards as if they were the user's own.
  if (boot.due_cards) {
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

export function openShelf3dSuiteNow(sub?: MainStudioSubTab, targetLocation?: DockLocation) {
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

export function openCpuAiLabNow(targetLocation?: DockLocation) {
  recordResearchActivityPulse(1);
  openToolMdiTab('cpu_ai', 'CPU Embedding & Copilot', 'sparkles', targetLocation);
}

export function openKnowledgeSuiteNow(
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

export function openOfficeStatsLabNow(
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

export function openFeatureAtlasNow() {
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

export function appendQuickCaptureToVaultLazy(
  text: string,
  kind: Parameters<typeof import('./knowledge_productivity_suites').appendQuickCaptureToVault>[1]
) {
  void withSuite('knowledge', (k) => k.appendQuickCaptureToVault(text, kind));
}

export function openQuickCaptureNow() {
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

export function buildShelf3dCtx(): Shelf3dGalaxyCtx {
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

export async function importParsedBibRecordsToLibrary(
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
export function getDocExtra(doc: DocRecord): DocExtraUserMeta {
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

export function exportBundleLibraryNow() {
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

export function openIntranetSyncAndBundleDialog() {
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

export function saveDocExtrasToStorage() {
  saveLocalJson('folio_qiqqa_doc_extra_v5', state.docExtras, 'the extra document details');
  observeResearchGraph();
}

export async function persistDocMutation(doc: DocRecord, addTags: string[] = []) {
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

export function openToolMdiTab(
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

export function openDocInReader(docId: string, page?: number, targetLocation?: DockLocation) {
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

export function cloneDocTab(docId: string, targetLocation: DockLocation, initialPage?: number) {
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
export async function importCrossrefJournalWork(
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

export function unsplitAllPanesNow(silentToast = false) {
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

export function applyWorkspacePresetNow(preset: WorkspacePresetId) {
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

export function openBibtexLinterNow() {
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

export function openQuickAppearanceDrawerNow() {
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

export function openUniversalCommandPaletteNow(initialQuery?: string) {
  const actions = buildPaletteActions();
  openUniversalCommandPaletteWithActions(actions, initialQuery);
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

export function computeOcrStatusSummary(): string {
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

export function openUnifiedVaultNow() {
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
        // Highlights stored in the record's excerpt (as the sample papers have) count too.
        const excerptHighlights = /class="[^"]*\bhl-span\b/.test(d.excerpt_html ?? '');
        return excerptHighlights || Boolean(ex && ((ex.highlights?.length ?? 0) > 0 || (ex.boxAnnotations?.length ?? 0) > 0 || (ex.notes ?? '').trim()));
      }).length,
    }),
    onToast: setToast,
  });
}

export function openOpenDiscoveryNow(targetLocation?: DockLocation) {
  recordResearchActivityPulse(1);
  openToolMdiTab('open_discovery', 'Open Discovery', 'globe', targetLocation);
}

export function openSubmissionDeskNow(targetLocation?: DockLocation) {
  recordResearchActivityPulse(1);
  openToolMdiTab('submission_desk', 'Submission Desk', 'lint', targetLocation);
}

export function openCustomizeWorkspaceNow(tab: 'toolbar' | 'suites' | 'shortcuts' = 'toolbar') {
  openCustomizeWorkspaceDialog(
    { actions: buildPaletteActions(), onChanged: () => renderApp(), onToast: setToast },
    tab
  );
}

export function applyNamedLayoutNow(name: string) {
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

export function saveCurrentLayoutNow() {
  promptLayoutName((name) => {
    saveNamedLayout(name, state.dockLayout);
    setToast(`Saved layout "${name}" · restore it from Split ▾ or the command palette`);
    renderApp();
  });
}

export function cycleToolbarModeNow() {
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
        onOpenDoc: (docId) => openDocInReader(docId),
        onToast: setToast,
      });
    }
  };
  render().catch((err) => {
    container.innerHTML = `<div class="suite-loading" role="alert">Could not load this tool: ${escapeHtml(String(err))}</div>`;
  });
}

function persistQiqqaConfigIfChosen() {
  // Save every change once the person has picked a mode (or changed any Configuration option).
  const strip = (c: typeof state.qConfig) => JSON.stringify({ ...c, darkMode: false });
  if (hasChosenExperienceMode() || strip(state.qConfig) !== strip(createDefaultQiqqaConfigState())) persistQiqqaConfig();
}

export function hasChosenExperienceMode(): boolean {
  try {
    return localStorage.getItem(QCONFIG_KEY) !== null;
  } catch {
    return true;
  }
}

/** First run only: a short, dismissible choice between Novice (fewer buttons) and Expert (full Classic toolbars). */
export function mountFirstRunModeChoice(container: HTMLElement) {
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

export function renderApp() {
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

export async function runGroundedSearchQa(stayOnCrossSearch = false) {
  const q = state.searchQuery.trim();
  if (!q) {
    state.groundedDrawerOpen = false;
    renderWorkspace();
    return;
  }
  let desktopFailure = '';
  if (isTauriRuntime()) {
    const step = await desktopStep<[SearchHitDto[], GroundedExcerptDto[]]>(
      'search_grounded_qa',
      { libraryId: state.activeLibraryId, question: q, maxExcerpts: 5 },
      'run the full-text search',
      () => {}
    );
    if (!step.ok) desktopFailure = step.error;
    else {
      const res = step.value;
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
  setToast(
    desktopFailure
      ? `Full-text search failed (${desktopFailure}). Searched titles, abstracts and tags instead: ${state.groundedExcerpts.length} passage(s).`
      : `Grounded extractive Q&A matched ${state.groundedExcerpts.length} passage(s)`
  );
}

// ============================================================================
// Reusable Rust-Backed Classic Qiqqa & Studio Actions
// ============================================================================

export async function handleCreateLibrary(defaultDesc = 'Local Portable Qiqqa Vault') {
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

export async function handleAddFiles() {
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

export async function handleCreateVanilla() {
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

export async function attachPdfOrEpubToVanilla(doc: DocRecord) {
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

export async function handleImportBibRis() {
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

export async function handleExportBibOrRis(format: 'bib' | 'ris') {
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

export async function handleEnrichDoi(targetDoc?: DocRecord, overrideIdent?: string) {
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

export async function handleImportQiqqa() {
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

export async function handleImportZotero() {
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

export async function handleRunDuplicateAudit() {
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

export async function handleGenerateAnnotationReport() {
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
        await copyTextReporting(rep[1], `Copied Annotation Report (${rep[0]} entries) to clipboard`, setToast);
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
  await copyTextReporting(report, `Copied Markdown Annotation Report across ${state.docs.length} documents`, setToast);
}

export async function handleOpenDocRefsSplit(docId: string) {
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return;
  const lookup = await findReferencesPage(doc.id, doc.page_or_spine_cnt || 1);
  openDocInReader(doc.id, state.pdfPageByDoc[doc.id] || 1, 'top-left');
  cloneDocTab(doc.id, 'top-right', lookup.page);
  setToast(`Split Same Paper in DualTabbedLayout · ${describeReferencesJump(lookup, 'Right pane')}`);
}

export function saveHighlightAndNote(doc: DocRecord, quote: string, colorHex: string, loc: string) {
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

export async function createFlashcardFromExcerpt(doc: DocRecord, front: string, back: string) {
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

export async function toggleKokoroReadAloud(doc: DocRecord, fullTextOverride?: string) {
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

export function openSnifferForDoc(doc?: DocRecord, initialQuery?: string) {
  const target = doc ?? getSelectedDoc();
  if (target) {
    state.snifferState.currentDocId = target.id;
    state.snifferState.query =
      initialQuery ?? `${target.title} ${target.authors_display.split(';')[0] ?? ''}`.trim();
    state.snifferState.candidates = [];
  }
  openToolMdiTab('sniffer', 'BibTeX Sniffer', 'sniffer');
}

export async function insertCitationIntoManuscriptAndWord(formatted: string, citekeys: string[]) {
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
  const copied = await copyText(formatted);
  setToast(
    copied.ok
      ? `Inserted ${formatted} into Word (.docx) & Typst manuscript (and copied to clipboard)`
      : `Inserted ${formatted} into Word (.docx) & Typst manuscript. It was not copied to the clipboard: ${copied.error}`
  );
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

export function sendMatrixToIronCalcTab(sheetTitle: string, matrix: string[][]) {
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

export function dropDocsIntoBrainstorm(docs: DocRecord[]) {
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

export async function refreshExpeditionFromRust(numThemes: number) {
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
  if (isTauriRuntime()) {
    // A failure was already reported by invokeDesktopReporting.
    if (opened) setToast(`Opened "${tab.title}" in its own window.`);
    return;
  }
  const win = window.open(
    `/?view=pane&kind=${paneKind}&lib=${encodeURIComponent(state.activeLibraryId)}`,
    '_blank',
    'width=980,height=740'
  );
  setToast(win ? `Opened "${tab.title}" in a new browser window.` : 'The browser blocked the new window. Allow pop-ups for this page and try again.');
}

export async function popOutDocFloating(doc: DocRecord, page: number) {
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
  if (isTauriRuntime()) {
    if (opened) setToast(`Opened "${doc.title.slice(0, 34)}" in its own window.`);
    return;
  }
  const win = window.open(
    `/?view=pane&kind=doc&lib=${encodeURIComponent(state.activeLibraryId)}&doc=${encodeURIComponent(doc.id)}&page=${page}`,
    '_blank',
    'width=960,height=760'
  );
  setToast(win ? `Opened "${doc.title.slice(0, 34)}" in a new browser window.` : 'The browser blocked the new window. Allow pop-ups for this page and try again.');
}

export async function popOutPortalWindow(doc: DocRecord, page: number) {
  const res = await invokeDesktopReporting<boolean>('open_portal_window', {
    portalId: `portal-${doc.id}-${page}`,
    title: `${doc.title.slice(0, 38)} (p.${page})`,
    targetDocId: doc.id,
    page,
  }, setToast);
  if (isTauriRuntime()) {
    if (res) setToast(`Opened a portal window on page ${page}.`);
    return;
  }
  const win = window.open(
    `/?view=portal&doc=${encodeURIComponent(doc.id)}&page=${page}`,
    '_blank',
    'width=860,height=720'
  );
  setToast(win ? `Opened a portal window on page ${page}.` : 'The browser blocked the new window. Allow pop-ups for this page and try again.');
}

export async function handleFormatExternalDocx() {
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

export async function handleMigrateLegacyQiqqaDocx() {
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

export async function handleAddWatchFolder(recursive = true) {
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

export async function handleScanWatchFolders() {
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

export async function handleRunCloudSync() {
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

export async function handleStartLanListener() {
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

export async function handleStopLanListener() {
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

export async function handleSyncLanPeer(peerAddr: string, pairingCode: string) {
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

export async function handleTestBrowserCapture() {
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

export async function handlePingAnkiConnect() {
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
      saveLocalJson('folio_split_workspace_v1', state.splitWorkspace, 'the split workspace layout');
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

export function renderWorkspace() {
  persistQiqqaConfigIfChosen();
  const host = document.getElementById('dtl-root');
  if (!host) return;
  destroyActiveNoteEditor();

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
