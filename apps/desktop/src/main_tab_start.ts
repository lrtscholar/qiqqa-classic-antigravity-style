// Classic Qiqqa Start (Home) tab: wires the start page to library, reading and focus actions.

import { setToast, state } from './app_state';
import { isTauriRuntime } from './bridge';
import { browserDirectory, catalogLibraries, changeBrowserDirectory } from './browser_catalog';
import { openBrowserCatalog } from './browser_library';
import { shell } from './app_shell';
import { refreshReviewTabFromRust } from './main_study_views';
import { renderQiqqaStartPage } from './qiqqa_start';
import { openResearchStudio, renderResearchHome } from './main_research';
import { mountSuite, withSuite } from './suite_loader';
import { openStudioModal } from './ui_modal';
import { countOwnCards, countOwnWords } from './home_counts';
import { html, setHtml } from './html_util';

export function renderQiqqaStartTab(container: HTMLElement) {
  if (renderResearchHome(container)) return;
  const unscreened = state.screeningPool.filter((x) => x.decision === 0).length;
  const wordCount = countOwnWords(state.vaultWordCount, state.manuscriptBody);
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
    onOpenLibraryTab: async (libId) => {
      if (isTauriRuntime()) {
        if (!await shell.hydrateFromNativeDesktop(false, libId) || state.activeLibraryId !== libId) return;
      } else return openBrowserCatalog(libId);
      shell.openToolMdiTab('library');
    },
    onCreateLocalLibrary: () => void shell.handleCreateLibrary(),
    onCreateIntranetLibrary: () => shell.openIntranetSyncAndBundleDialog(),
    onSyncLibraries: () => void shell.handleRunCloudSync(),
    onEditLibrary: (lib) => {
      const next = window.prompt('Rename Library:', lib.title);
      if (next?.trim()) {
        if (!isTauriRuntime() && !changeBrowserDirectory((dir) => {
          const item = dir.libraries.find((l) => l.id === lib.id);
          if (!item) return false;
          item.title = next.trim();
          return true;
        })) return;
        lib.title = next.trim();
        shell.renderApp();
      }
    },
    hiddenLibraries: isTauriRuntime() ? [] : browserDirectory().hidden,
    onRestoreLibraries: () => {
      if (!changeBrowserDirectory((dir) => {
        dir.hidden = [];
        return true;
      })) return;
      state.libraries = catalogLibraries();
      shell.renderApp();
    },
    onDeleteLibrary: (lib) => {
      if (state.libraries.length <= 1 || lib.id === state.activeLibraryId || (!isTauriRuntime() && lib.id === 'default')) {
        setToast('Keep the active and default libraries visible. Open another library first.');
        return;
      }
      if (!isTauriRuntime() && !changeBrowserDirectory((dir) => {
        dir.hidden = [...new Set([...dir.hidden, lib.id])];
        return true;
      })) return;
      state.libraries = state.libraries.filter((x) => x.id !== lib.id);
      shell.renderApp();
      setToast(isTauriRuntime() ? 'Hidden until the next library refresh.' : 'Library hidden. Restore it from the Libraries menu.');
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
        title: 'About Folio Studio v2.0.1',
        width: '560px',
        render: (body) => {
          setHtml(body, html`
            <p style="margin:0 0 8px;">Folio Studio is a local-first reference manager and reading workspace that keeps Classic Qiqqa's layout and shortcuts (F1 Home, Shift+F1 Configuration). It runs on your computer, needs no account and sends no telemetry.</p>
            <ul style="margin:0 0 8px;padding-left:18px;line-height:1.5;">
              <li>Library, PDF/EPUB reader with annotations, InCite, Sniffer, Expedition, Brainstorm and Pivot.</li>
              <li>On-device search over your PDFs (keyword ranking plus hashed vectors) and an optional bridge to a local Ollama or llama.cpp model.</li>
              <li>Journal watch for ABDC A*/A and Nature/Science titles. New articles are fetched from Crossref when you sync; filtering then runs offline.</li>
              <li>v1.1: Submission Desk, Open Discovery (OpenAlex, Semantic Scholar, arXiv, PubMed), unified backup and restore, and customizable toolbars, shortcuts and layouts.</li>
              <li>Obsidian-style notes, Notion-style databases, spaced-repetition flashcards, Writer/Calc and a PRISMA 2020 flow diagram.</li>
            </ul>
            <p style="margin:0;color:var(--q-muted);font-size:12px;">Licensed MIT OR Apache-2.0. Optional model packs show their own licence before download.</p>`);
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
    onOpenResearchStudio: () => openResearchStudio(),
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
    onAppendQuoteToNotes: async (quoteText, author) => {
      try {
        const title = await withSuite('knowledge', (k) => k.appendToActiveVaultNote(`> “${quoteText}”\n> — **${author}**`, 'Quotes'));
        setToast(title === null
          ? 'Quote not saved. Check storage and retry Clip to Note.'
          : `Added the quote by ${author} to the note "${title}".`);
      } catch (error) {
        setToast(`Could not confirm the quote. Check Notes before retrying. ${String(error)}`);
      }
    },
    onOpenDocTab: (docId) => shell.openDocInReader(docId),
    onOpenDocSplitRight: (docId) => shell.openDocInReader(docId, undefined, 'top-right'),
    onToast: setToast,
  });
  shell.mountFirstRunModeChoice(container);
}
