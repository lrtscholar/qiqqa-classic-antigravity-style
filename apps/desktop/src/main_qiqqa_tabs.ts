// Classic Qiqqa tabs: Start (Home), Library, Reader, InCite, Expedition and Configuration.
import {
  escapeHtml,
  getSelectedDoc,
  saveWordDocToStorage,
  saveWorkbookToStorage,
  setToast,
  state,
} from './app_state';
import { desktopStep, invokeDesktopOrThrow, invokeDesktopReporting, isTauriRuntime } from './bridge';
import { recordResearchActivityPulse } from './home_library_reader_pro';
import { shell } from './app_shell';
import { handleImportBibRis, openIdentifierLookupNow } from './main_actions';
import { applyMergeNow, deleteDocsNow, exportRenamedFilesNow, removeDocTags } from './main_library_actions';
import { persistCanvasToVault, scheduleNoteSave } from './main_notes_views';
import { refreshRustCslBibliography } from './main_publish_view';
import { refreshReviewTabFromRust } from './main_study_views';
import { createDefaultSpreadsheet, createDefaultWordDocument } from './office_panes';
import { openAutoTagBlackWhiteListModal, renderQiqqaExpeditionView } from './qiqqa_discovery_modules';
import type { DockTab } from './qiqqa_dock_layout';
import {
  openAnnotationReportOptionsModal,
  openPopupInCiteModal,
  openSpeedReadModal,
  renderQiqqaConfigurationView,
  renderQiqqaInCiteView,
} from './qiqqa_incite_sniffer_config';
import { renderQiqqaLibraryScreen } from './qiqqa_library';
import { createDefaultPdfReaderTabState, renderQiqqaReaderView } from './qiqqa_reader';
import { renderQiqqaStartPage } from './qiqqa_start';
import { checkModelPacks, fetchModelPackDiagnostics } from './settings';
import { mountSuite, withSuite } from './suite_loader';
import { openStudioModal } from './ui_modal';
import { copyTextReporting } from './copy_text';
import { countOwnCards, countOwnWords } from './home_counts';

export function renderQiqqaStartTab(container: HTMLElement) {
  const unscreened = state.screeningPool.filter((x) => x.decision === 0).length;
  const wordCount = countOwnWords(state.noteMarkdown, state.manuscriptBody);
  renderQiqqaStartPage(container, {
    sState: state.startPage,
    isNovice: state.qConfig.isNovice,
    experienceModeChosen: shell.hasChosenExperienceMode(),
    touchMode: state.touchMode,
    libraries: state.libraries,
    activeLibraryId: state.activeLibraryId,
    docs: state.docs,
    dueCardsCount: countOwnCards(state.srsCards),
    unscreenedCount: unscreened,
    getDocExtra: shell.getDocExtra,
    totalWordsWritten: wordCount,
    onRerender: () => shell.renderWorkspace(),
    onToggleNovice: () => {
      state.qConfig.isNovice = !state.qConfig.isNovice;
      setToast(
        state.qConfig.isNovice
          ? 'Switched to Classic Qiqqa Novice Mode'
          : 'Switched to Classic Qiqqa Expert Mode'
      );
      shell.renderApp();
    },
    onToggleTouchMode: () => {
      state.touchMode = !state.touchMode;
      state.inkPenOnly = state.touchMode;
      shell.renderApp();
    },
    onCrossLibrarySearch: (q) => {
      state.crossSearchQuery = q;
      state.searchQuery = q;
      shell.openToolMdiTab('crosssearch', `Search: ${q.slice(0, 22)}`, 'search');
      void shell.runGroundedSearchQa(true);
    },
    onRunGroundedQa: (q) => {
      state.crossSearchQuery = q;
      state.searchQuery = q;
      shell.openToolMdiTab('crosssearch', `Q&A: ${q.slice(0, 22)}`, 'sparkles');
      void shell.runGroundedSearchQa(true);
    },
    onOpenLibraryTab: (libId) => {
      if (libId !== state.activeLibraryId) {
        state.activeLibraryId = libId;
        if (isTauriRuntime()) void shell.hydrateFromNativeDesktop(false, libId);
      }
      shell.openToolMdiTab('library');
    },
    onCreateLocalLibrary: () => void shell.handleCreateLibrary(),
    onCreateIntranetLibrary: () => shell.openIntranetSyncAndBundleDialog(),
    onSyncLibraries: () => void shell.handleRunCloudSync(),
    onEditLibrary: (lib) => {
      const next = window.prompt('Rename Library:', lib.title);
      if (next?.trim()) {
        lib.title = next.trim();
        shell.renderApp();
      }
    },
    onDeleteLibrary: (lib) => {
      if (state.libraries.length <= 1) {
        setToast('Cannot delete the last remaining library');
        return;
      }
      state.libraries = state.libraries.filter((x) => x.id !== lib.id);
      state.activeLibraryId = state.libraries[0].id;
      shell.renderApp();
    },
    onImportQiqqa: () => void shell.handleImportQiqqa(),
    onImportZotero: () => void shell.handleImportZotero(),
    onAddFiles: () => void shell.handleAddFiles(),
    onOpenInCite: () => shell.openToolMdiTab('incite', 'Qiqqa InCite', 'quote'),
    onOpenExpedition: () => {
      void shell.refreshExpeditionFromRust(state.expeditionState.numThemes);
      shell.openToolMdiTab('expedition', 'Expedition', 'expedition');
    },
    onOpenBrainstorm: () => shell.openToolMdiTab('canvas', 'Brainstorm', 'brainstorm'),
    onOpenWebBrowser: () => shell.openToolMdiTab('web', 'Web Browser', 'globe'),
    onOpenConfig: () => shell.openToolMdiTab('settings', 'Configuration (Shift-F1)', 'settings'),
    onOpenBackgroundActivities: () => {
      setToast(
        `Background Daemons: OCR ${state.qConfig.ocrPaused ? 'Paused' : 'Active'} · Watch Folders (${state.watchFolders.length}) · ${state.daemonStatus.browserCapture}`
      );
    },
    onConvertDocxToPdf: () => shell.openToolMdiTab('publish', 'Typst & DOCX Publisher', 'pdf'),
    onBackupRestore: () => shell.openUnifiedVaultNow(),
    onOpenManualTab: () => shell.openToolMdiTab('manual', 'The Qiqqa Manual', 'book'),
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
    onOpenWordEditor: () => shell.openToolMdiTab('word'),
    onOpenExcelSheet: () => shell.openToolMdiTab('sheet'),
    onOpenStylusInk: () => shell.openToolMdiTab('ink'),
    onOpenNotes: () => shell.openToolMdiTab('notes'),
    onOpenFsrs: () => shell.openToolMdiTab('srs'),
    onOpenSystematicReview: () => {
      state.reviewSubtab = 'elas';
      void refreshReviewTabFromRust();
      shell.openToolMdiTab('review', 'Systematic Review (ELAS)', 'review');
    },
    onOpenSplitWorkspace: () => shell.openToolMdiTab('workspace'),
    onOpenJournalsTab: () => shell.openToolMdiTab('journals', 'ABDC & Nature/Science Pool', 'journal'),
    onOpenSynthesisMatrix: () => shell.openToolMdiTab('matrix', 'Synthesis Matrix', 'matrix'),
    onOpenDiscourseLedger: () => shell.openToolMdiTab('discourse', 'Discourse QCE Ledger', 'discourse'),
    onOpenBibLinter: () => shell.openBibtexLinterNow(),
    onOpenAppearanceDrawer: () => shell.openQuickAppearanceDrawerNow(),
    onOpenCommandPalette: () => shell.openUniversalCommandPaletteNow(),
    onOpenShelf3dTab: (sub) => shell.openShelf3dSuiteNow(sub),
    onOpenCpuAiTab: () => shell.openCpuAiLabNow(),
    onOpenKnowledgeSuiteTab: (sub) => shell.openKnowledgeSuiteNow(sub),
    onOpenOfficeStatsTab: (sub) => shell.openOfficeStatsLabNow(sub),
    onOpenFeatureAtlas: () => shell.openFeatureAtlasNow(),
    onOpenQuickCapture: () => shell.openQuickCaptureNow(),
    onMountHome3dShelf: (hostEl) =>
      mountSuite(hostEl, 'shelf3d', (m) => m.renderHome3dCoverFlowStrip(hostEl, shell.buildShelf3dCtx())),
    onAddJournalWorkToLibrary: (work) => void shell.importCrossrefJournalWork(work),
    onAppendQuoteToNotes: (quoteText, author) => {
      state.noteMarkdown += `\n\n> “${quoteText}”\n> — **${author}**`;
      scheduleNoteSave();
      setToast(`Added the quote by ${author} to your notes.`);
    },
    onOpenDocTab: (docId) => shell.openDocInReader(docId),
    onOpenDocSplitRight: (docId) => shell.openDocInReader(docId, undefined, 'top-right'),
    onToast: setToast,
  });
  shell.mountFirstRunModeChoice(container);
}

export function renderQiqqaLibraryTab(container: HTMLElement) {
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
    getExtra: shell.getDocExtra,

    onRerender: () => shell.renderWorkspace(),
    onSearchChange: (q) => {
      state.searchQuery = q;
      if (!q) state.groundedDrawerOpen = false;
      shell.renderWorkspace();
    },
    onRunGroundedQa: (q) => {
      if (q !== undefined) state.searchQuery = q;
      void shell.runGroundedSearchQa(false);
    },
    onCloseQa: () => {
      state.groundedDrawerOpen = false;
      shell.renderWorkspace();
    },
    onSelectDoc: (docId, silent) => {
      state.selectedDocId = docId;
      if (!silent) shell.renderWorkspace();
    },
    onOpenDocTab: (docId, page) => shell.openDocInReader(docId, page),
    onMutateDoc: (doc, addTags) => void shell.persistDocMutation(doc, addTags),

    onAddFiles: () => void shell.handleAddFiles(),
    onAddFolder: () => void shell.handleAddWatchFolder(false),
    onAddWatchFolder: () => void shell.handleAddWatchFolder(true),
    onAddVanilla: () => void shell.handleCreateVanilla(),
    onImportThirdParty: () => void shell.handleImportBibRis(),
    onCopyAnotherLibrary: () => shell.openIntranetSyncAndBundleDialog(),
    onSyncLibrary: () => void shell.handleRunCloudSync(),
    onScanWatchFolders: () => void shell.handleScanWatchFolders(),
    onOpenSyncDetails: () => shell.openIntranetSyncAndBundleDialog(),
    onEditLibrary: () => {
      if (!activeLib) return;
      const next = window.prompt('Edit Library Title:', activeLib.title);
      if (next?.trim()) {
        activeLib.title = next.trim();
        shell.renderApp();
      }
    },
    onDeleteLibrary: () =>
      setToast('Use Home (F1) -> Library Banner -> Delete to remove non-active libraries'),
    onOpenSniffer: (doc) => shell.openSnifferForDoc(doc ?? getSelectedDoc()),
    onOpenAnnotationReportModal: (docs) =>
      openAnnotationReportOptionsModal(
        docs,
        (filtered, cfg) => {
          state.annReportDocs = filtered;
          state.annReportCfg = cfg;
          shell.openToolMdiTab('annreport', 'Annotation Report', 'report');
        },
        shell.getDocExtra
      ),
    onOpenExpedition: (doc) => {
      if (doc) state.expeditionState.selectedDocId = doc.id;
      void shell.refreshExpeditionFromRust(state.expeditionState.numThemes);
      shell.openToolMdiTab('expedition', 'Expedition', 'expedition');
    },
    onOpenBrainstorm: (docs) => {
      if (docs && docs.length > 0) shell.dropDocsIntoBrainstorm(docs);
      shell.openToolMdiTab('canvas', 'Brainstorm', 'brainstorm');
    },
    onOpenPivot: () => shell.openToolMdiTab('pivot', 'Pivot Table', 'pivot'),
    onOpenCitationGraph: () => {
      state.reviewSubtab = 'citations';
      void refreshReviewTabFromRust();
      shell.openToolMdiTab('review', 'Citation Network', 'citations');
    },
    onOpenSystematicReview: () => {
      state.reviewSubtab = 'elas';
      void refreshReviewTabFromRust();
      shell.openToolMdiTab('review', 'Systematic Review (ELAS)', 'review');
    },
    onFindReferences: () => void shell.handleEnrichDoi(getSelectedDoc()),
    onOpenDuplicateChecker: async () => {
      await shell.handleRunDuplicateAudit();
      shell.openToolMdiTab('duplicates', 'Find Duplicates', 'duplicate');
    },
    onExportBibtex: () => void shell.handleExportBibOrRis('bib'),
    onExportRis: () => void shell.handleExportBibOrRis('ris'),
    onExportWordDocx: () => {
      state.wordDoc = createDefaultWordDocument(state.docs);
      saveWordDocToStorage(state.wordDoc);
      shell.openToolMdiTab('word');
    },
    onExportCitationMatrixExcel: () => {
      state.workbook = createDefaultSpreadsheet(state.docs);
      saveWorkbookToStorage(state.workbook);
      shell.openToolMdiTab('sheet');
    },
    onExportAnnotationsJson: () => void shell.handleGenerateAnnotationReport(),
    onExportBundleLibrary: () => shell.exportBundleLibraryNow(),
    onOpenManualTab: () => shell.openToolMdiTab('manual', 'The Qiqqa Manual', 'book'),
    onOpenSynthesisMatrix: () => shell.openToolMdiTab('matrix', 'Synthesis Matrix', 'matrix'),
    onOpenDiscourseLedger: () => shell.openToolMdiTab('discourse', 'Discourse QCE Ledger', 'discourse'),
    onOpenBibLinter: () => shell.openBibtexLinterNow(),
    onOpenJournalsTab: () => shell.openToolMdiTab('journals', 'ABDC & Nature/Science Pool', 'journal'),
    onOpenShelf3dTab: () => shell.openShelf3dSuiteNow('shelf3d'),
    onOpenCpuAiTab: () => shell.openCpuAiLabNow(),
    onOpenKnowledgeSuiteTab: (sub) => shell.openKnowledgeSuiteNow(sub),
    onImportParsedRecords: (items) => void shell.importParsedBibRecordsToLibrary(items),
    onImportBibliographyFile: () => void handleImportBibRis(),
    onLookupIdentifier: (doc) => openIdentifierLookupNow(doc),
    onRemoveTags: (doc, tags) => void removeDocTags(doc, tags),
    onDeleteDocs: (docs) => void deleteDocsNow(docs),
    onApplyMerge: (plan, others) => void applyMergeNow(plan, others),
    onExportRenamedFiles: (items) => void exportRenamedFilesNow(items),
    onRefreshAutoTags: () => void shell.refreshExpeditionFromRust(state.expeditionState.numThemes),
    onOpenAutoTagListsModal: () =>
      openAutoTagBlackWhiteListModal(state.autoTagRules, (next) => {
        state.autoTagRules = next;
        void shell.refreshExpeditionFromRust(state.expeditionState.numThemes);
      }),
    onAttachFileToVanilla: (doc) => void shell.attachPdfOrEpubToVanilla(doc),
    onAutoFindBibtex: (doc) => void shell.handleEnrichDoi(doc),
    onToast: setToast,

    catalogActions: {
      onOpen: (doc) => shell.openDocInReader(doc.id),
      onOpenInAnotherTab: (doc) => shell.cloneDocTab(doc.id, 'top-left'),
      onOpenSplitRight: (doc) => shell.openDocInReader(doc.id, undefined, 'top-right'),
      onOpenFloating: (doc) => void shell.popOutDocFloating(doc, 1),
      onViewAnnotations: (doc) =>
        openAnnotationReportOptionsModal(
          [doc],
          (filtered, cfg) => {
            state.annReportDocs = filtered;
            state.annReportCfg = cfg;
            shell.openToolMdiTab('annreport', 'Annotation Report', 'report');
          },
          shell.getDocExtra
        ),
      onExploreBrainstorm: (doc) => {
        shell.dropDocsIntoBrainstorm([doc]);
        shell.openToolMdiTab('canvas', 'Brainstorm', 'brainstorm');
      },
      onExploreExpedition: (doc) => {
        state.expeditionState.selectedDocId = doc.id;
        void shell.refreshExpeditionFromRust(state.expeditionState.numThemes);
        shell.openToolMdiTab('expedition', 'Expedition', 'expedition');
      },
      onExplorePivot: () => shell.openToolMdiTab('pivot', 'Pivot Table', 'pivot'),
      onCiteWordParen: (doc) => {
        const formatted = `(${doc.authors_display.split(',')[0]}, ${doc.year ?? 'n.d.'})`;
        shell.insertCitationIntoManuscriptAndWord(formatted, [doc.citekey]);
      },
      onCiteWordAuthorYear: (doc) => {
        const formatted = `${doc.authors_display.split(',')[0]} (${doc.year ?? 'n.d.'})`;
        shell.insertCitationIntoManuscriptAndWord(formatted, [doc.citekey]);
      },
      onCopySnippet: (doc) => {
        const snippet = `${doc.authors_display} (${doc.year ?? 'n.d.'}). ${doc.title}. ${doc.venue}.`;
        void copyTextReporting(snippet, `Copied formatted reference snippet for @${doc.citekey}`, setToast);
      },
      onCopyBibtexKey: (doc) => {
        void copyTextReporting(doc.citekey, `Copied BibTeX key "${doc.citekey}"`, setToast);
      },
      onCopyQiqqaUri: (doc) => {
        const uri = `qiqqa://library/${state.activeLibraryId}/doc/${doc.id}`;
        void copyTextReporting(uri, `Copied ${uri}`, setToast);
      },
      onReindexOcr: (doc) => {
        shell.openDocInReader(doc.id);
        setTimeout(() => {
          const btn =
            (document.getElementById('pr-banner-ocr-page') as HTMLButtonElement | null) ||
            (document.getElementById('pr-btn-ocr') as HTMLButtonElement | null);
          btn?.click();
        }, 400);
      },
      onCreateFsrsCard: (doc) => {
        void shell.createFlashcardFromExcerpt(
          doc,
          `Core finding of ${doc.title} (@${doc.citekey})?`,
          doc.abstract_text.slice(0, 260)
        );
      },
      onDelete: async (doc) => {
        if (isTauriRuntime() && state.usingNativeVaultDocs) {
          const del = await desktopStep('soft_delete_document', { docId: doc.id }, 'delete the record', setToast);
          if (!del.ok) return;
          await shell.hydrateFromNativeDesktop(true);
        } else {
          state.docs = state.docs.filter((d) => d.id !== doc.id);
        }
        setToast(`Deleted "${doc.title.slice(0, 32)}" from the library.`);
        shell.renderApp();
      },
    },
  });
}

// ============================================================================
// Classic Qiqqa PDF & EPUB Reading Control (`PDFReadingControl.xaml`)
// ============================================================================

export function renderQiqqaReaderTab(container: HTMLElement, tab: DockTab) {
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
    getExtra: shell.getDocExtra,

    onRerender: () => {
      state.pdfPageByDoc[doc.id] = rs.page;
      shell.renderWorkspace();
    },
    onMutateDoc: (d, addTags) => void shell.persistDocMutation(d, addTags),
    onSaveHighlight: (d, quote, colorHex, loc) => shell.saveHighlightAndNote(d, quote, colorHex, loc),
    onCreateFlashcard: (d, front, back) => void shell.createFlashcardFromExcerpt(d, front, back),
    onClipToNote: (d, passage, loc) => {
      state.noteMarkdown += `\n\n> "${passage}"\n> — [[${d.citekey}]] (${loc})`;
      scheduleNoteSave();
      shell.appendQuickCaptureToVaultLazy(`> [!evidence] Excerpt from [[@${d.citekey}]] (${loc})\n> "${passage}"`, 'fleeting_note');
      recordResearchActivityPulse(1);
      setToast(`Clipped excerpt with [[@${d.citekey}]] link into Obsidian Vault & Notes`);
      shell.openToolMdiTab('notes', undefined, 'notes', 'top-right');
    },
    onOpenSpeedRead: (txt, title) => openSpeedReadModal(txt, title),
    onToggleReadAloud: (d, fullTxt) => void shell.toggleKokoroReadAloud(d, fullTxt),
    onAttachFileToVanilla: (d) => void shell.attachPdfOrEpubToVanilla(d),
    onMarkOcrComplete: async (d, ocrTxt) => {
      d.ocr_status = 'ocr_done';
      shell.saveDocExtrasToStorage();
      if (isTauriRuntime() && state.usingNativeVaultDocs) {
        await invokeDesktopReporting('mark_document_ocr_complete', {
          docId: d.id,
          extractedText: ocrTxt,
        }, setToast);
      }
      const sb = document.getElementById('sb-ocr-item');
      if (sb) {
        sb.innerHTML = `OCR/Text: <strong>${escapeHtml(shell.computeOcrStatusSummary())}</strong>`;
      }
    },
    onOpenSniffer: (d, initialQuery) => shell.openSnifferForDoc(d, initialQuery),
    onAutoFindBibtex: (d) => void shell.handleEnrichDoi(d),
    onOpenWebSearch: (query, engine) => {
      state.webState.searchQuery = query;
      if (engine) state.webState.activeTabId = engine;
      shell.openToolMdiTab('web', 'Web Browser', 'globe');
    },
    onSearchLibrary: (query) => {
      state.searchQuery = query;
      shell.openToolMdiTab('library');
    },
    onOpenParentLibrary: () => shell.openToolMdiTab('library'),
    onOpenExpedition: (d) => {
      state.expeditionState.selectedDocId = d.id;
      void shell.refreshExpeditionFromRust(state.expeditionState.numThemes);
      shell.openToolMdiTab('expedition', 'Expedition', 'expedition');
    },
    onOpenBrainstorm: (d) => {
      shell.dropDocsIntoBrainstorm([d]);
      shell.openToolMdiTab('canvas', 'Brainstorm', 'brainstorm');
    },
    onOpenAnnotationReport: (d) =>
      openAnnotationReportOptionsModal(
        [d],
        (filtered, cfg) => {
          state.annReportDocs = filtered;
          state.annReportCfg = cfg;
          shell.openToolMdiTab('annreport', 'Annotation Report', 'report');
        },
        shell.getDocExtra
      ),
    onCloneDocTab: (d) => shell.cloneDocTab(d.id, 'top-right'),
    onOpenSameDocRefsSplit: (d) => void shell.handleOpenDocRefsSplit(d.id),
    onSplitWithTool: (target) => {
      rs.leftCollapsed = true;
      rs.rightCollapsed = true;
      rs.fitMode = 'width';
      if (target === 'quarters') {
        shell.openToolMdiTab('word', undefined, 'word', 'top-right');
        shell.openToolMdiTab('notes', undefined, 'notes', 'bottom-left');
        shell.openToolMdiTab('sheet', undefined, 'sheet', 'bottom-right');
        setToast('Opened 2×2 Quarters Split Workspace (PDF + Word + Notes + Excel).');
      } else {
        shell.openToolMdiTab(target, undefined, undefined, 'top-right');
        setToast(`Opened side-by-side split with ${target.toUpperCase()}.`);
      }
    },
    onPopOutFloating: (d, page) => void shell.popOutDocFloating(d, page),
    onPopOutPortal: (d, page) => void shell.popOutPortalWindow(d, page),
    onOpenOtherDoc: (docId) => shell.openDocInReader(docId),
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
      shell.insertCitationIntoManuscriptAndWord(formatted, [d.citekey]);
    },
    onSendTableToExcel: (d, lines) =>
      shell.sendMatrixToIronCalcTab(`Table Snapshot (@${d.citekey})`, lines),
    onSendToObsidianLitNote: (d) => {
      const hls = (shell.getDocExtra(d).highlights ?? []).map((h) => ({
        page: h.page,
        text: h.text,
        semanticLabel: h.semanticLabel,
        comment: h.comment,
      }));
      void withSuite('knowledge', (k) => {
        const created = k.createOrUpdateLiteratureNoteForDoc(d, hls);
        recordResearchActivityPulse(2);
        shell.openKnowledgeSuiteNow('obsidian', 'top-right');
        setToast(`Synced "${created.title}" into Obsidian Vault (${hls.length} highlights).`);
      });
    },
    onGenerateAnkiFromHighlights: (d) => {
      const hls = (shell.getDocExtra(d).highlights ?? []).map((h) => ({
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
        shell.openKnowledgeSuiteNow('anki', 'top-right');
        setToast(`Created ${newCards.length} flashcard${newCards.length === 1 ? '' : 's'} from @${d.citekey}.`);
      });
    },
    onToast: setToast,
  });
}

export function renderQiqqaInCiteTab(container: HTMLElement) {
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
    getExtra: shell.getDocExtra,

    onRerender: () => shell.renderWorkspace(),
    onChangeCslStyle: (st) => {
      state.cslStyle = st;
      void refreshRustCslBibliography();
      shell.renderWorkspace();
    },
    onSwitchLibrary: (libId) => {
      state.activeLibraryId = libId;
      if (isTauriRuntime()) void shell.hydrateFromNativeDesktop(false, libId);
      else shell.renderApp();
    },
    onInsertCitationIntoWord: (formatted, keys) =>
      shell.insertCitationIntoManuscriptAndWord(formatted, keys),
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
      shell.openToolMdiTab('word', undefined, 'word', 'top-right');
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
      shell.renderWorkspace();
    },
    onFormatExternalDocx: () => void shell.handleFormatExternalDocx(),
    onMigrateLegacyQiqqaDocx: () => void shell.handleMigrateLegacyQiqqaDocx(),
    onOpenWordTab: () => shell.openToolMdiTab('word', undefined, 'word', 'top-right'),
    onOpenTypstPublisher: () => shell.openToolMdiTab('publish', 'Typst & DOCX Publisher', 'pdf'),
    onOpenPopupInCite: () =>
      openPopupInCiteModal(state.docs, state.cslStyle, (formatted, keys) =>
        shell.insertCitationIntoManuscriptAndWord(formatted, keys)
      ),
    onOpenDocTab: (docId, page) => shell.openDocInReader(docId, page),
    onMutateDoc: (doc, addTags) => void shell.persistDocMutation(doc, addTags),
    onOpenSniffer: (doc) => shell.openSnifferForDoc(doc),
    onAutoFindBibtex: (doc) => void shell.handleEnrichDoi(doc),
    onOpenAnnotationReport: (doc) =>
      openAnnotationReportOptionsModal(
        [doc],
        (filtered, cfg) => {
          state.annReportDocs = filtered;
          state.annReportCfg = cfg;
          shell.openToolMdiTab('annreport', 'Annotation Report', 'report');
        },
        shell.getDocExtra
      ),
    onToast: setToast,
  });
}

export function renderQiqqaExpeditionTab(container: HTMLElement) {
  renderQiqqaExpeditionView(container, {
    libraryTitle:
      state.libraries.find((l) => l.id === state.activeLibraryId)?.title ?? 'Research Library',
    docs: state.docs,
    expedition: state.liveExpedition,
    eState: state.expeditionState,
    autoTagRules: state.autoTagRules,
    marginNotes: state.marginNotes,
    getExtra: shell.getDocExtra,

    onRerender: () => shell.renderWorkspace(),
    onRefreshExpedition: (numThemes) => void shell.refreshExpeditionFromRust(numThemes),
    onRefreshAutoTags: () => void shell.refreshExpeditionFromRust(state.expeditionState.numThemes),
    onSaveAutoTagRules: (rules) => {
      state.autoTagRules = rules;
      void shell.refreshExpeditionFromRust(state.expeditionState.numThemes);
    },
    onMutateDoc: (doc, addTags) => void shell.persistDocMutation(doc, addTags),
    onOpenDocTab: (docId, page) => shell.openDocInReader(docId, page),
    onOpenSniffer: (doc) => shell.openSnifferForDoc(doc),
    onAutoFindBibtex: (doc) => void shell.handleEnrichDoi(doc),
    onOpenAnnotationReport: (doc) =>
      openAnnotationReportOptionsModal([doc], (filtered, cfg) => {
        state.annReportDocs = filtered;
        state.annReportCfg = cfg;
        shell.openToolMdiTab('annreport', 'Annotation Report', 'report');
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
      shell.openToolMdiTab('canvas', 'Brainstorm', 'brainstorm');
      setToast(`Projected Expedition theme "${label}" onto Brainstorm canvas`);
    },
    onToast: setToast,
  });
}

// ============================================================================
// Classic Qiqqa Configuration (Shift+F1) + Model Packs, Watch Folders & Sync
// ============================================================================

export function renderQiqqaConfigTab(container: HTMLElement) {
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

    onRerender: () => shell.renderWorkspace(),
    onApplyAppearance: () => {
      state.theme = state.qConfig.darkMode ? 'dark' : 'qiqqa';
      state.smartDarkInvert = state.qConfig.smartDarkInvert;
      state.startPage.ocrPaused = state.qConfig.ocrPaused;
      shell.renderApp();
    },
    onToggleTouchMode: () => {
      state.touchMode = !state.touchMode;
      state.inkPenOnly = state.touchMode;
      setToast(
        state.touchMode
          ? 'Touchscreen & Stylus Mode ON — larger hit targets & palm rejection enabled'
          : 'Desktop Mouse/Keyboard Density restored'
      );
      shell.renderApp();
    },
    onResetDismissedBanners: () => {
      state.libFilters.hideEmptyBanner = false;
      state.libFilters.hideMissingBibBanner = false;
      setToast('Reset dismissed Library & Tutorial banners');
      shell.renderWorkspace();
    },
    onImportQiqqa: () => void shell.handleImportQiqqa(),
    onImportZotero: () => void shell.handleImportZotero(),
    onMigrateQiqqaDocx: () => void shell.handleMigrateLegacyQiqqaDocx(),
    onRefreshExpedition: () => void shell.refreshExpeditionFromRust(state.expeditionState.numThemes),
    onAddWatchFolder: () => void shell.handleAddWatchFolder(),
    onScanWatchFolders: () => void shell.handleScanWatchFolders(),
    onRunCloudSync: () => void shell.handleRunCloudSync(),
    onStartLanListener: () => void shell.handleStartLanListener(),
    onStopLanListener: () => void shell.handleStopLanListener(),
    onSyncLanPeer: (peerAddr, pairingCode) => void shell.handleSyncLanPeer(peerAddr, pairingCode),
    onTestBrowserCapture: () => void shell.handleTestBrowserCapture(),
    onCopyConnectorToken: () => {
      const token = state.connectorSettings?.token;
      if (!token) return;
      void copyTextReporting(token, 'Copied the connector token. Paste it into the extension.', setToast);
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
      shell.renderWorkspace();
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
      shell.renderWorkspace();
    },
    onPingAnkiConnect: () => void shell.handlePingAnkiConnect(),
    onRefreshModelPacks: async () => {
      const checked = await checkModelPacks();
      state.modelPacks = checked.packs;
      setToast(
        checked.checked
          ? `Checked ${checked.packs.length} MIT/Apache-2.0 CPU Model Packs on this computer`
          : `Could not check the model packs: ${checked.error}. The list shows the packs Folio Studio knows about, not what is installed.`
      );
      shell.renderWorkspace();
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
        shell.renderWorkspace();
      } catch (err) {
        setToast(`Model Pack download rejected: ${String(err)}`);
      }
    },
    onUninstallModelPack: async (packId) => {
      const removed = await desktopStep('uninstall_model_pack', { packId }, 'remove the model pack', setToast);
      state.modelPacks = await fetchModelPackDiagnostics();
      if (removed.ok) setToast(`Removed local model pack ${packId}`);
      shell.renderWorkspace();
    },
    onOpenAppearanceDrawer: () => shell.openQuickAppearanceDrawerNow(),
    onToast: setToast,
  });
}
