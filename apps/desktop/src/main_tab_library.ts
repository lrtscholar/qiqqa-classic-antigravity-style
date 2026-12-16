// Classic Qiqqa Library tab: wires the library screen to import, edit, tag, export and sync actions.

import { setToast, state } from './app_state';
import { openBibliographyForDocs, openManuscriptScanNow } from './main_cite';
import { shell } from './app_shell';
import { openResearchStudio } from './main_research';
import { exportAnnotationsJson, handleImportBibRis, openIdentifierLookupNow } from './main_actions';
import { applyMergeNow, deleteDocsNow, exportRenamedFilesNow, removeDocTags } from './main_library_actions';
import { refreshReviewTabFromRust } from './main_study_views';
import { triggerBrowserDownload } from './bridge';
import { withSuite } from './suite_loader';
import { isSampleDoc } from './sample_library';
import { loadCitePrefs, loadCslLibrary } from './csl_style_store';
import { renderCitations } from './csl_render';
import { catalogThemes, openAutoTagBlackWhiteListModal } from './qiqqa_discovery_modules';
import { renderQiqqaLibraryScreen } from './qiqqa_library';
import { libraryModelActions, trashCount } from './main_library_model';
import { copyTextReporting } from './copy_text';
import { buildOpenUrl, loadOpenUrlPrefs } from './openurl_core';
import { itemOf } from './csl_item';
import { proxiedUrl } from './connector_proxies';
import { openExternal } from './open_external';
import { fullTextResultFor } from './fulltext_search';
import { runReaderCommand } from './main_paper_selection';

/** Library lookup: opens the item at the library's OpenURL resolver (through the learned proxy if asked). */
function libraryLookupNow(doc: Parameters<typeof itemOf>[0]): void {
  const prefs = loadOpenUrlPrefs();
  const link = buildOpenUrl(prefs.resolver, itemOf(doc, shell.getDocExtra(doc)));
  if (!link) {
    setToast('Set your library\'s OpenURL resolver first: Configuration, Search, feeds and integrations.');
    shell.openToolMdiTab('settings', 'Configuration (Shift-F1)', 'settings');
    return;
  }
  const proxy = prefs.useProxy ? state.connectorProxies.find((r) => r.loginPrefix) : undefined;
  void openExternal(proxy ? proxiedUrl(link, proxy) : link);
}

/** Keep an explicitly selected search result available to the reader and shell actions. */
function retainSearchDocument(docId: string): void {
  if (state.docs.some((d) => d.id === docId)) return;
  const doc = fullTextResultFor(state.searchQuery, state.activeLibraryId)?.documents?.get(docId);
  if (doc) state.docs.push(doc);
}

/** An export must never replace the user's working Word document or workbook. */
async function exportLibraryOffice(format: 'docx' | 'xlsx') {
  if (state.nativeCatalogLoad === 'loading' || state.nativeCatalogLoad === 'error') {
    return setToast('Finish loading the library before exporting all references.');
  }
  const personal = state.docs.filter((doc) => !isSampleDoc(doc.id));
  const docs = personal.length ? personal : state.docs;
  if (!docs.length) return setToast('There are no library records to export.');
  const sample = !personal.length;
  const items = format === 'docx' ? docs.map((doc) => ({ doc, extra: shell.getDocExtra(doc, null) })) : [];
  const file = (sample ? 'sample-' : '') + (format === 'docx' ? 'references.docx' : 'evidence-matrix.xlsx');
  try {
    const data = await withSuite('office', async (office) => {
      if (format === 'xlsx') return office.buildEvidenceXlsx(docs, sample);
      const prefs = loadCitePrefs();
      const { styles, locales } = await loadCslLibrary();
      const result = await renderCitations({
        items, styleKey: prefs.defaultStyle, locale: prefs.locale, bibliography: true,
      }, styles, locales, prefs);
      if (!result.entries.length || result.missingIds.length) throw new Error('Check the citation style and missing references.');
      return office.buildReferenceDocx(result.entries.map((entry) => entry.text), sample);
    });
    const kind = format === 'docx' ? 'wordprocessingml.document' : 'spreadsheetml.sheet';
    triggerBrowserDownload(file, data, `application/vnd.openxmlformats-officedocument.${kind}`);
    setToast(`Prepared ${file} for download.`);
  } catch (error) {
    setToast(`Could not export ${file}. ${error instanceof Error ? error.message : 'Check your library and retry.'}`);
  }
}

export function renderQiqqaLibraryTab(container: HTMLElement) {
  const libraryId = state.activeLibraryId;
  const activeLib = state.libraries.find((l) => l.id === libraryId);
  const expeditionOwner = state.expeditionState;
  const answer = state.askAnswer?.libraryId === libraryId && state.askAnswer.query === state.searchQuery.trim()
    && state.askAnswer.source !== 'pending' ? state.askAnswer : undefined;
  renderQiqqaLibraryScreen(container, {
    isNovice: state.qConfig.isNovice,
    touchMode: state.touchMode,
    activeLibrary: activeLib,
    libraryId,
    allDocs: state.docs,
    catalogLoad: state.nativeCatalogLoad,
    onRetryCatalog: () => void shell.hydrateFromNativeDesktop(true, state.activeLibraryId, true),
    selectedDocId: state.selectedDocId,
    resolveDocument: (id) => state.activeLibraryId !== libraryId ? null :
      state.docs.find((d) => d.id === id) ?? fullTextResultFor(state.searchQuery, libraryId)?.documents?.get(id) ?? null,
    searchQuery: state.searchQuery,
    filters: state.libFilters,
    themes: catalogThemes(state.liveExpedition, state.docs),
    groundedDrawerOpen: !!answer,
    groundedExcerpts: answer?.excerpts.filter((ex) => state.docs.some((doc) => doc.id === ex.doc_id)) ?? [],
    marginNotes: state.marginNotes,
    getExtra: shell.getDocExtra,

    onRerender: () => shell.renderWorkspace(),
    onLibraryLookup: (doc) => libraryLookupNow(doc),
    onSearchInput: (q) => {
      // The list waits for typing to stop. A pending answer cannot wait,
      // since its redraw would replace the new text before the debounce.
      if (state.askAnswer?.libraryId === libraryId && state.searchQuery !== q) state.askAnswer = undefined;
    },
    onSearchChange: (q) => {
      if (q !== state.searchQuery) state.askAnswer = undefined;
      state.searchQuery = q;
      shell.renderWorkspace();
    },
    onRunGroundedQa: (q) => {
      if (q !== undefined) state.searchQuery = q;
      void shell.runGroundedSearchQa(false);
    },
    onCloseQa: () => {
      state.askAnswer = undefined;
      shell.renderWorkspace();
    },
    onSelectDoc: (docId, silent) => {
      retainSearchDocument(docId);
      state.selectedDocId = docId;
      if (!silent) shell.renderWorkspace();
    },
    onOpenDocTab: (docId, page) => {
      retainSearchDocument(docId);
      shell.openDocInReader(docId, page);
    },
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
    onOpenSniffer: (doc) => shell.openSnifferForDoc({ doc, libraryId, fromCatalog: true }),
    onOpenAnnotationReportModal: (docs) => void shell.handleGenerateAnnotationReport(docs),
    onOpenExpedition: (doc) => {
      if (doc) state.expeditionState.selectedDocId = doc.id;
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
    onFindReferences: (doc) => {
      retainSearchDocument(doc.id);
      void shell.handleEnrichDoi(doc);
    },
    onOpenDuplicateChecker: async () => {
      await shell.handleRunDuplicateAudit();
      shell.openToolMdiTab('duplicates', 'Find Duplicates', 'duplicate');
    },
    onExportBibtex: () => void shell.handleExportBibOrRis('bib'),
    onExportRis: () => void shell.handleExportBibOrRis('ris'),
    onExportWordDocx: () => void exportLibraryOffice('docx'),
    onExportCitationMatrixExcel: () => void exportLibraryOffice('xlsx'),
    onExportAnnotationsJson: exportAnnotationsJson,
    onExportBundleLibrary: () => shell.exportBundleLibraryNow(),
    onOpenManualTab: () => shell.openToolMdiTab('manual', 'The Qiqqa Manual', 'book'),
    onOpenSynthesisMatrix: () => shell.openToolMdiTab('matrix', 'Synthesis Matrix', 'matrix'),
    onOpenResearchStudio: (selected) => openResearchStudio('papers', {
      incomingPapers: selected.map((doc) => doc.id), initialDocId: selected[0]?.id ?? state.selectedDocId ?? undefined,
    }),
    onOpenDiscourseLedger: () => shell.openToolMdiTab('discourse', 'Discourse QCE Ledger', 'discourse'),
    onOpenBibLinter: () => shell.openBibtexLinterNow(),
    onCreateBibliography: (docs, label) => openBibliographyForDocs(docs, label),
    onScanManuscript: () => openManuscriptScanNow(),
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
    onRefreshAutoTags: () => void shell.refreshExpeditionFromRust(state.expeditionState.numThemes, 'update'),
    onOpenAutoTagListsModal: () =>
      openAutoTagBlackWhiteListModal(state.autoTagRules, (next) => {
        if (state.expeditionState !== expeditionOwner) return setToast('Library changed. Reopen AutoTag rules to apply changes.');
        state.autoTagRules = next;
        void shell.refreshExpeditionFromRust(state.expeditionState.numThemes, 'update');
      }),
    onAttachFileToVanilla: (doc, stillCurrent) => void shell.attachPdfOrEpubToVanilla(doc, stillCurrent),
    onAutoFindBibtex: (doc) => void shell.handleEnrichDoi(doc),
    onToast: setToast,
    libraryModel: libraryModelActions,
    trashCount: trashCount(),

    catalogActions: {
      onOpen: (doc) => shell.openDocInReader(doc.id),
      onOpenInAnotherTab: (doc) => shell.cloneDocTab(doc.id, 'top-left'),
      onOpenSplitRight: (doc) => shell.openDocInReader(doc.id, undefined, 'top-right'),
      onOpenFloating: (doc) => void shell.popOutDocFloating(doc, 1),
      onViewAnnotations: (doc) => void shell.handleGenerateAnnotationReport([doc]),
      onExploreBrainstorm: (doc) => {
        shell.dropDocsIntoBrainstorm([doc]);
        shell.openToolMdiTab('canvas', 'Brainstorm', 'brainstorm');
      },
      onExploreExpedition: (doc) => {
        state.expeditionState.selectedDocId = doc.id;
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
      onReindexOcr: (doc) => runReaderCommand('ocr', { doc, libraryId, fromCatalog: true }),
      onCreateFsrsCard: (doc) => {
        void shell.createFlashcardFromExcerpt(
          doc,
          `Core finding of ${doc.title} (@${doc.citekey})?`,
          doc.abstract_text.slice(0, 260)
        );
      },
      onDelete: (doc) => void deleteDocsNow([doc]),
    },
  });
}

// ============================================================================
// Classic Qiqqa PDF & EPUB Reading Control (`PDFReadingControl.xaml`)
// ============================================================================
