import {
  attachPdfOrEpubToVanilla,
  dropDocsIntoBrainstorm,
  handleAddFiles,
  handleAddWatchFolder,
  handleCreateLibrary,
  handleCreateVanilla,
  handleExportBibOrRis,
  handleFormatExternalDocx,
  handleImportBibRis,
  handleImportQiqqa,
  handleImportZotero,
  handleMigrateLegacyQiqqaDocx,
  handlePingAnkiConnect,
  handleRunCloudSync,
  handleRunDuplicateAudit,
  handleScanWatchFolders,
  handleStartLanListener,
  handleStopLanListener,
  handleSyncLanPeer,
  handleTestBrowserCapture,
  popOutDocFloating,
  popOutPortalWindow,
  refreshExpeditionFromRust,
  saveHighlightAndNote,
  toggleKokoroReadAloud,
} from './main_actions';
import {
  exportBundleLibraryNow,
  importParsedBibRecordsToLibrary,
  openBibtexLinterNow,
  openIntranetSyncAndBundleDialog,
  saveDocExtrasToStorage,
} from './main_shell_actions';
import {
  createFlashcardFromExcerpt,
  handleEnrichDoi,
  handleGenerateAnnotationReport,
  handleOpenDocRefsSplit,
  importSniffCandidateToLibrary,
  insertCitationIntoManuscriptAndWord,
  openSnifferForDoc,
  popOutDockTabFloating,
  sendMatrixToIronCalcTab,
  stopTimers,
} from './main_actions';
import {
  bindStatusBarResize,
  ensureReadingRulerElement,
  fitStatusBarByPriority,
  hydrateFromNativeDesktop,
  ingestBrowserFileObjects,
  setupGlobalDragAndDrop,
  setupNativeDaemonListeners,
} from './main_native';
import {
  appendQuickCaptureToVaultLazy,
  applyWorkspacePresetNow,
  buildShelf3dCtx,
  cloneDocTab,
  closeDockTab,
  computeOcrStatusSummary,
  getDocExtra,
  importCrossrefJournalWork,
  mountPendingUnifiedBackupLibrary,
  openDocInReader,
  openFeatureAtlasNow,
  openQuickAppearanceDrawerNow,
  openQuickCaptureNow,
  openToolMdiTab,
  openUniversalCommandPaletteNow,
  persistDocMutation,
  unsplitAllPanesNow,
} from './main_shell_actions';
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

import { localYmd } from './date_local';
import {
  invokeDesktop,
  desktopStep,
  isTauriRuntime,
  type DocRecord,
  type GroundedExcerptDto,
  type NativeDocDetailPayload,
  type SearchHitDto,
} from './bridge';

import { icon, type IconName } from './icons';
import { mountSpreadsheetPane, mountWordEditorPane } from './office_panes';
import { isPortalWindowMode, mountTearOffPortalWindow } from './portal_window';
import { renderMassDuplicateCheckingView, renderQiqqaPivotView } from './qiqqa_discovery_modules';
import {
  renderCrossLibrarySearchView,
  renderDualTabbedLayout,
  type DockLayoutState,
  type DockLocation,
  type DockTab,
} from './qiqqa_dock_layout';
import {
  createDefaultQiqqaConfigState,
  openPopupInCiteModal,
  renderAnnotationReportViewerTab,
  renderQiqqaBibTexSnifferView,
  renderQiqqaWebBrowserView,
} from './qiqqa_incite_sniffer_config';


import { loadHomeHubState, saveHomeHubState } from './qiqqa_start';
import { mountSplitWorkspace } from './split_workspace';
import { renderQiqqaManualView } from './synthetic_pdf';
import { renderJournalAlertsTab } from './journal_alerts';
import {
  renderDiscourseLedgerTab,
  renderSynthesisMatrixTab,
  setSynthesisCellValue,
} from './research_power_tools';
import { recordResearchActivityPulse } from './home_library_reader_pro';
import type { MainStudioSubTab } from './shelf3d_and_galaxy';
import type { DocPassageInput } from './cpu_semantic_llm_lab';
import type { KnowledgeSubSuite } from './knowledge_productivity_suites';
import type { OfficeStatsSubSuite } from './academic_office_and_stats_lab';
import { mountSuite, prefetchSuitesWhenIdle, withSuite } from './suite_loader';
import { describeVaultSyncStatus, onVaultSyncStatus, openStudioVaultDialog } from './studio_vault';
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
  rebaselineResearchGraph,
} from './research_bus';
import {
  applyAppearanceSettingsToDom,
  loadAppearanceSettings,
  saveAppearanceSettings,
  type WorkspacePresetId,
} from './theme_and_layout';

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
  loadNativeDocumentDetail,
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
  renderWordTabView,
  renderWorkspace,
  runGroundedSearchQa,
  saveCurrentLayoutNow,
  saveDocExtrasToStorage,
  saveHighlightAndNote,
  sendMatrixToIronCalcTab,
  stopTimers,
  toggleKokoroReadAloud,
  unsplitAllPanesNow,
});

// ============================================================================
// Classic Qiqqa MainWindow Shell (`MainWindow.xaml`: DualTabbedLayout + StatusBar)
// ============================================================================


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

export async function loadNativeDocumentDetail(docId: string) {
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

export function renderWordTabView(container: HTMLElement) {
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
        },
        setToast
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
