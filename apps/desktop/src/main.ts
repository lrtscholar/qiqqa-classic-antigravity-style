
import { pdfSourceAvailable, UNAVAILABLE_PDF } from './pdf_file_details';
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
  insertCitationIntoManuscriptAndWord,
  openSnifferForDoc,
  sendMatrixToIronCalcTab,
  stopTimers,
} from './main_actions';
import { hydrateFromNativeDesktop, ingestBrowserFileObjects, setupGlobalDragAndDrop, setupNativeDaemonListeners } from './main_native';
import { registerBrowserAppShell } from './pwa_register';
import { installWebCaptureHandler } from './main_web_capture';
import { researchCatalogStatus } from './main_research';
import { catalogWriteBlocked, startBrowserLibrary } from './browser_library';
import { isTauriRuntime } from './bridge';
import { syncLibraryModel } from './main_library_model';
import { configure as configureAttachmentScreens } from './main_attachments';
import {
  appendQuickCaptureToVaultLazy,
  applyWorkspacePresetNow,
  buildShelf3dCtx,
  cloneDocTab,
  computeOcrStatusSummary,
  getDocExtra,
  importCrossrefJournalWork,
  openDocInReader,
  openFeatureAtlasNow,
  openQuickAppearanceDrawerNow,
  openQuickCaptureNow,
  openToolMdiTab,
  openUniversalCommandPaletteNow,
  persistDocMutation,
  unsplitAllPanesNow,
} from './main_shell_actions';
import { bindAppShell } from './app_shell';
import { docExtraStore, setSyncNotice, setToast, state } from './app_state';
import { isPortalWindowMode, mountTearOffPortalWindow } from './portal_window';
import { prefetchSuitesWhenIdle } from './suite_loader';
import { syncKnowledgeMirrors } from './main_knowledge_sync';
import { describeVaultSyncStatus, onVaultSyncStatus } from './studio_vault';
import {
  applyUiCustomizationToDom,
  installToolbarDisclosureEngine,
  onUiCustomizationChange,
  refreshChordLabels,
} from './ui_customization';
import { installSvgTextScaler } from './svg_text_scale';
import { flashProvenanceRect, installResearchBus, observeResearchGraph, rebaselineResearchGraph } from './research_bus';
import { refreshShellAppearance, renderApp } from './main_app_render';
import { handleGlobalKeydown, rewriteCitekeyInMemory } from './main_shortcuts';
import { installClipStackCapture } from './main_clip_stack';
import { installCiteWiring } from './main_cite';
import { installLocalApiWiring } from './main_local_api';
import { startFeedAutoRefresh } from './feeds_store';
import { renderWorkspace } from './main_workspace';
import {
  applyNamedLayoutNow,
  cycleToolbarModeNow,
  openCpuAiLabNow,
  openCustomizeWorkspaceNow,
  openKnowledgeSuiteNow,
  openOfficeStatsLabNow,
  openOpenDiscoveryNow,
  openShelf3dSuiteNow,
  openSubmissionDeskNow,
  openUnifiedVaultNow,
  saveCurrentLayoutNow,
} from './main_suite_openers';
import { mountFirstRunModeChoice } from './main_app_render';
import { hasChosenExperienceMode } from './main_experience_mode';
import { loadNativeDocumentDetail, runGroundedSearchQa } from './main_doc_detail';
import { renderWordTabView } from './main_workspace';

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
  refreshShellAppearance,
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
// Global Classic Qiqqa Keyboard Shortcuts & Boot
// ============================================================================

if (isPortalWindowMode()) {
  void mountTearOffPortalWindow((id, file) => docExtraStore.savedPdfPassword(id, file));
} else {
  window.addEventListener('keydown', handleGlobalKeydown);
  window.addEventListener('folio:draft-discarded', () => {
    if (document.querySelector('.rs-root')) renderWorkspace();
  });
  installClipStackCapture();
  installCiteWiring();
  installLocalApiWiring();
  // Feeds with a refresh interval (off unless the user picks one) refresh while the app is open.
  startFeedAutoRefresh();

  setupGlobalDragAndDrop();
  installSvgTextScaler();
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
    catalogWriteBlocked,
    getLibraryId: () => researchCatalogStatus() === 'ready' ? state.activeLibraryId : undefined,
    getDocs: () => state.docs,
    getExtra: (d) => docExtraStore.savedAnnotations(d.id),
    rewriteInMemoryCitekey: rewriteCitekeyInMemory,
    onNewSrsCards: (cards) => {
      state.srsCards = [...cards, ...state.srsCards];
    },
    onRefreshVisibleSuites: () => {
      const visible = Object.values(state.dockLayout.activeTabByGroup)
        .map((id) => state.dockLayout.tabs.find((t) => t.id === id)?.kind)
        .filter(Boolean);
      if (visible.some((k) => k === 'knowledge_suite' || k === 'shelf3d' || k === 'office_stats' || k === 'matrix' || k === 'srs'
        || k === 'word' || k === 'workspace' || k === 'publish' || k === 'notes')) {
        renderWorkspace();
      }
    },
    onOpenProvenance: (prov) => {
      if (prov.libraryId && (prov.libraryId !== state.activeLibraryId || researchCatalogStatus() !== 'ready')) {
        const owner = state.libraries.find((library) => library.id === prov.libraryId)?.title;
        setToast(owner ? `Open “${owner}” to follow this source link.` : 'This source belongs to another library. Open the original library to follow it.');
        return;
      }
      const matches = state.docs.filter((d) => prov.docId ? d.id === prov.docId : prov.citekey && d.citekey.toLowerCase() === prov.citekey.toLowerCase());
      const doc = matches.length === 1 ? matches[0] : undefined;
      if (!doc) {
        setToast(`Source paper ${prov.citekey ? '@' + prov.citekey : prov.docId} is not in this library`);
        return;
      }
      if (!prov.documentOnly && !pdfSourceAvailable(doc, prov)) return setToast(UNAVAILABLE_PDF);
      openDocInReader(doc.id, prov.documentOnly ? undefined : prov.page);
      if (!prov.documentOnly) flashProvenanceRect({ ...prov, docId: doc.id }, state.activeLibraryId);
    },
    onToast: setToast,
    onSynced: setSyncNotice,
  });
  configureAttachmentScreens();
  renderApp();
  rebaselineResearchGraph();
  void setupNativeDaemonListeners();
  if (isTauriRuntime()) void hydrateFromNativeDesktop().then((ok) => {
    if (!ok && !state.citationLibraryLoad && state.nativeCatalogLoad === null) {
      state.nativeCatalogLoad = 'error';
      if (document.querySelector('[data-rs-loading]')) renderWorkspace();
    }
  });
  // Fill the card and note mirrors from the vault (the desktop hydrate also adopts older data).
  void syncKnowledgeMirrors();
  void startBrowserLibrary(observeResearchGraph).then(() => {
    if (!isTauriRuntime()) {
      rebaselineResearchGraph();
      if (document.querySelector('[data-rs-loading]')) renderWorkspace();
    }
    return installWebCaptureHandler();
  }).then(() => syncLibraryModel()).then(() => {
    if (isTauriRuntime()) return;
    const location = new URL(window.location.href);
    if (location.searchParams.get('openCatalog') !== '1') return;
    location.searchParams.delete('openCatalog');
    window.history.replaceState(null, '', location);
    openToolMdiTab('library');
  });
  registerBrowserAppShell((files) => void ingestBrowserFileObjects(files));
  prefetchSuitesWhenIdle();
  // Index the saved journal pool in idle time, so its first filter is as fast as the rest.
  void import('./journal_pool_index').then((m) => m.warmSavedPoolWhenIdle());
}

export * from './main_suite_openers';
export * from './main_shortcuts';
export * from './main_app_render';
export * from './main_doc_detail';
export * from './main_workspace';
export * from './main_experience_mode';
