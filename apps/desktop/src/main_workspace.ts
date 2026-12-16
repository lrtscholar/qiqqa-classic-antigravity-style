// Dock workspace rendering: split studio, Word/Sheet tabs, lazy v1.1 tabs and the per-tab pane renderer.

import { userDocs } from './browser_library';
import { lookupDetailsForIncompleteRecords, needsDetails } from './main_metadata_lookup';
import { newId } from './new_id';
import {
  createFlashcardFromExcerpt,
  handleEnrichDoi,
  saveAnnotationFile,
  handleOpenDocRefsSplit,
  importSniffCandidateToLibrary,
  popOutDockTabFloating,
  sendMatrixToIronCalcTab,
  stopTimers,
} from './main_actions';
import { refreshKnowledgeMirrors } from './main_knowledge_sync';
import { hydrateFromNativeDesktop } from './main_native';
import {
  appendQuickCaptureToVaultLazy,
  buildShelf3dCtx,
  cloneDocTab,
  closeDockTab,
  getDocExtra,
  importCrossrefJournalWork,
  importJournalWorksInTurn,
  openDocInReader,
  openQuickAppearanceDrawerNow,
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
import { loadSavedWorkbook, manualViewState, previousWordDocument, saveWordDocToStorage, saveWorkbookToStorage, setToast, state, wordRecovery } from './app_state';
import { mountWritingRecovery } from './writing_recovery';
import { renderInkView } from './main_ink_view';
import { renderBrainstormTabView } from './main_notes_views';
import { buildNamedLayoutMenuEntries, buildPaletteActions } from './main_palette';
import { refreshRustCslBibliography, renderPublishView } from './main_publish_view';
import { refreshReviewTabFromRust, renderReviewView } from './main_study_views';
import { desktopStep, isTauriRuntime } from './bridge';
import { mountSpreadsheetPane, mountWordEditorPane, saveWordCopy } from './office_panes';
import { renderMassDuplicateCheckingView, renderQiqqaPivotView } from './qiqqa_discovery_modules';
import { openDuplicateMergeDialog } from './library_dupes_ui';
import { isNotDuplicatePair, markNotDuplicates, withoutNotDuplicates } from './library_marks';
import type { DocRecord } from './bridge';
import { applyMergeNow } from './main_library_actions';
import { renderCrossLibrarySearchView, renderDualTabbedLayout, type DockTab } from './qiqqa_dock_layout';
import {
  renderAnnotationReportViewerTab,
  renderQiqqaBibTexSnifferView,
  renderQiqqaWebBrowserView,
} from './qiqqa_incite_sniffer_config';
import { mountSplitWorkspace } from './split_workspace';
import { renderQiqqaManualView } from './synthetic_pdf';
import { renderJournalAlertsTab } from './journal_alerts';
import { addReferenceByIdentifier } from './main_tab_reader';
import { loadSynthesisMatrixState, renderDiscourseLedgerTab, renderSynthesisMatrixTab, setSynthesisCellValue } from './research_power_tools';
import { summarizeScreening } from './screening_core';
import { extractionEffectPapers, loadWorkflow, reviewSummaryExtras } from './review_workflow';
import { recordResearchActivityPulse } from './home_library_reader_pro';
import type { DocPassageInput } from './cpu_semantic_llm_lab';
import { mountSuite } from './suite_loader';
import { saveLocalJson } from './local_store';
import { mountPinnedToolsBar, refreshChordLabels } from './ui_customization';
import { observeResearchGraph } from './research_bus';
import { loadNativeDocumentDetail, runGroundedSearchQa } from './main_doc_detail';
import { takePendingKnowledgeSub, takePendingOfficeSub, takePendingShelf3dSub } from './main_suite_openers';
import type { KnowledgeSubSuite } from './knowledge_productivity_suites';
import { localYmd } from './date_local';
import { html, setHtml } from './html_util';
import { openOfficeStatsLabNow } from './main_suite_openers';
import { loadHomeHubState, persistHomeChanges } from './qiqqa_start_hub_state';
import { countPapersReadSince } from './research_bus';
import { withSuite } from './suite_loader';
import { persistQiqqaConfigIfChosen } from './main_experience_mode';
import { renderClipStackTab } from './main_clip_stack';
import { activePdfId, pdfSourceAvailable, UNAVAILABLE_PDF } from './pdf_file_details';
import { evidenceTarget, setPendingEvidence } from './reader_evidence';
import { doiUrl } from './doi_url';

function renderSplitStudioView(container: HTMLElement) {
  const libraryId = state.activeLibraryId;
  const docs = state.docs;
  mountSplitWorkspace(container, {
    libraryId: state.activeLibraryId,
    passwordFor: (id, file) => {
      const doc = docs.find((d) => d.id === id);
      if (doc && activePdfId(doc) === file) return getDocExtra(doc).pdfPassword;
    },
    get theme(): 'dark' | 'light' { return state.theme === 'dark' ? 'dark' : 'light'; },
    touchMode: state.touchMode,
    docs: state.docs,
    notes: state.notesList,
    notebooks: state.notebooks,
    get wordDoc() { return state.wordDoc; },
    isWordCurrent: (model) => state.activeLibraryId === libraryId && docs === state.docs && state.wordDoc === model,
    numeric: state.cslStyle === 'ieee' || state.cslStyle === 'nature',
    onWordOpenSource: (id) => openDocInReader(id),
    onWordReplace: async (next) => {
      if (state.activeLibraryId !== libraryId || docs !== state.docs || !await saveWordDocToStorage(next)) return;
      return state.wordDoc;
    },
    onWordMount: (root) => mountWritingRecovery(root, 'word', libraryId, wordRecovery(libraryId, renderWorkspace)),
    get workbook() { return state.workbook = loadSavedWorkbook(); },
    citationNet: state.liveCitationNet,
    wsState: state.splitWorkspace,
    onWordChange: (next) => {
      if (state.activeLibraryId !== libraryId || docs !== state.docs || state.wordDoc !== next) return;
      void saveWordDocToStorage(next);
    },
    onWorkbookChange: (next, previous) => {
      void saveWorkbookToStorage(next, previous);
      state.workbook = next;
    },
    onCitationNetChange: (next) => {
      state.liveCitationNet = next;
    },
    onSaveNote: async (rec) => withSuite('knowledge', async (k) => {
      const saved = await k.saveVaultNoteRecord(rec);
      // Replace the list so the Library cannot reuse counts for the prior note.
      refreshKnowledgeMirrors(k);
      return saved;
    }),
    onToast: (msg) => setToast(msg),
    onPersistState: () => {
      saveLocalJson('folio_split_workspace_v1', state.splitWorkspace, 'the split workspace layout');
    },
  });
}

export function renderWordTabView(container: HTMLElement) {
  const libraryId = state.activeLibraryId;
  const previous = previousWordDocument();
  if (previous) {
    const library = state.libraries.find((lib) => lib.id === libraryId)?.title ?? 'this library';
    setHtml(container, html`<div class="office-pane-shell"><div class="word-paper-scroll">
      <section class="word-paper-page">
        <h2>Choose your Quick Word document for ${library}</h2>
        <p>The previous document has no library label. Copy it here if this library contains its sources.
          The original stays intact. ${previous.append ? 'A copy will be added to the end of your current document.' : ''}</p>
        <strong>${previous.title || 'Untitled document'}</strong>
        <blockquote>${previous.excerpt || 'No text excerpt'}</blockquote>
        <div class="office-toolbar">
          <button class="btn btn-primary" type="button" data-word-copy>${previous.append ? 'Append a copy' : 'Copy previous document here'}</button>
          <button class="btn" type="button" data-word-new>${previous.append ? 'Keep current document' : 'Start separately'}</button>
        </div>
        <p data-word-choice-error role="alert"></p>
      </section>
    </div></div>`);
    const choose = async (copy: boolean) => {
      const prompt = container.querySelector('[data-word-choice-error]')!;
      const current = () => prompt.isConnected && state.activeLibraryId === libraryId;
      if (!current()) return;
      const saved = await previous.choose(copy, current);
      if (!current()) return;
      if (!saved) {
        prompt.textContent = 'The document changed or could not be saved. Reopen Quick Word to try again.';
        return;
      }
      renderWordTabView(container);
    };
    container.querySelector('[data-word-copy]')!.addEventListener('click', () => choose(true));
    container.querySelector('[data-word-new]')!.addEventListener('click', () => choose(false));
    return;
  }
  const docs = state.docs;
  mountWordEditorPane(container, {
    libraryId: state.activeLibraryId,
    docs: state.docs,
    docModel: state.wordDoc,
    onReplace: async (next) => {
      if (state.activeLibraryId !== libraryId || docs !== state.docs || !await saveWordDocToStorage(next)) return;
      return state.wordDoc;
    },
    onOpenDoc: (id) => openDocInReader(id),
    numeric: state.cslStyle === 'ieee' || state.cslStyle === 'nature',
    isCurrent: (model) => state.activeLibraryId === libraryId && docs === state.docs && state.wordDoc === model,
    onMount: (root) => mountWritingRecovery(root, 'word', libraryId, wordRecovery(libraryId, renderWorkspace)),
    onChange: (next) => {
      if (state.activeLibraryId !== libraryId || docs !== state.docs || state.wordDoc !== next) return;
      void saveWordDocToStorage(next);
    },
    onToast: (msg) => setToast(msg),
  });
}

function renderSheetTabView(container: HTMLElement) {
  mountSpreadsheetPane(container, {
    libraryId: state.activeLibraryId,
    workbook: state.workbook = loadSavedWorkbook(),
    getLibraryDocs: () => state.docs,
    onChange: (next, previous) => {
      void saveWorkbookToStorage(next, previous);
      state.workbook = next;
    },
    onToast: (msg) => setToast(msg),
  });
}

function renderKnowledgeSuite(container: HTMLElement, sub: KnowledgeSubSuite | undefined) {
  const libraryId = state.activeLibraryId;
  let docs = state.docs;
  const current = () => container.isConnected && libraryId === state.activeLibraryId && docs === state.docs;
  if (state.nativeCatalogLoad === 'loading') {
    container.addEventListener('folio:catalog-ready', () => {
      if (!container.isConnected || state.activeLibraryId !== libraryId) return;
      docs = state.docs;
      // A lazily opening suite reads the new array on first render. A
      // mounted graph also needs to rebuild its visible endpoints.
      container.querySelector('.fks-note-graph')?.dispatchEvent(new Event('folio:catalog-ready'));
    }, { once: true });
  }
  mountSuite(container, 'knowledge', (km) => km.renderKnowledgeProductivitySuiteTab(
    container,
    {
      get docs() { return docs; }, libraryId, isCurrent: current,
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
      onOpenDoc: (docId, page) => {
        if (!current() || docs.filter((d) => d.id === docId).length !== 1) return setToast('Reopen this library to follow the paper link.');
        openDocInReader(docId, page);
      },
      onMutateSrsCards: (cards) => {
        state.srsCards = cards;
        recordResearchActivityPulse(1);
      },
      onToast: setToast,
    },
    sub
  ));
}

export function renderWorkspace() {
  persistQiqqaConfigIfChosen();
  const host = document.getElementById('dtl-root');
  if (!host) return;

  const activeLib = state.libraries.find((l) => l.id === state.activeLibraryId);
  for (const t of state.dockLayout.tabs) {
    if (t.kind === 'library' && activeLib) {
      t.libraryId = activeLib.id;
      t.title = activeLib.title;
      t.badge = String(state.docs.length);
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
      if (tab.kind === 'publish' || tab.kind === 'incite') void refreshRustCslBibliography();
      renderWorkspace();
    },
    onFocusTab: (tab, cause) => {
      state.tab = tab.kind;
      // A layout refresh alone must not overwrite the last deliberate selection.
      if (cause === 'interaction' && tab.docId) state.selectedDocId = tab.docId;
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
  // Lets the Clipboard Stack attribute copies made in this pane to its paper.
  if (tab.docId) container.dataset.clipDoc = tab.docId;
  else delete container.dataset.clipDoc;
  const libraryId = state.activeLibraryId;
  const openEvidence = (docId: string, page: number, quote: string, pdfId?: string) => {
    const doc = state.docs.find((d) => d.id === docId);
    if (!doc || state.activeLibraryId !== libraryId || !pdfSourceAvailable(doc, { page, pdfId })) return setToast(UNAVAILABLE_PDF);
    setPendingEvidence(evidenceTarget(libraryId, doc), page, quote);
    openDocInReader(docId, page);
  };
  switch (tab.kind) {
    case 'clipboard':
      renderClipStackTab(container);
      break;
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
        libraryId,
        isActive: (session, id) => state.activeLibraryId === libraryId && state.snifferState === session && state.docs.some((d) => d.id === id),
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
        withoutNotDuplicates(state.duplicateClusters),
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
        (docId) => openDocInReader(docId),
        (primaryId, dupId) => {
          const docs = [primaryId, dupId].map((id) => state.docs.find((d) => d.id === id)).filter((d): d is DocRecord => !!d);
          if (docs.length < 2) return;
          void openDuplicateMergeDialog({ docs, getExtra: getDocExtra, onMerge: (plan, others) => void applyMergeNow(plan, others) });
        },
        (primaryId, dupId) => {
          if (markNotDuplicates([primaryId, dupId]) || isNotDuplicatePair(primaryId, dupId)) {
            setToast('Marked as not duplicates. Undo from the item pane of either paper.');
            renderWorkspace();
          }
        }
      );
      break;
    case 'annreport': {
      const activeDocs = new Set(state.docs);
      renderAnnotationReportViewerTab(
        container,
        state.annReportDocs.filter((d) => activeDocs.has(d)),
        state.annReportCfg,
        state.marginNotes,
        getDocExtra,
        (docId, page) => openDocInReader(docId, page),
        (text, expired) => void saveAnnotationFile(text, 'md', () => expired() || libraryId !== state.activeLibraryId),
        (report, expired) => void saveWordCopy(report, libraryId, () =>
          expired() || state.activeLibraryId !== libraryId, setToast),
        setToast
      );
      break;
    }
    case 'crosssearch':
      renderCrossLibrarySearchView(
        container,
        state.searchSheet?.libraryId === state.activeLibraryId ? state.searchSheet : undefined,
        state.docs,
        state.nativeCatalogLoad,
        (q) => void runGroundedSearchQa(true, q),
        (docId, page) => {
          if (state.docs.some((doc) => doc.id === docId)) openDocInReader(docId, page);
        }
      );
      break;
    case 'journals':
      renderJournalAlertsTab(container, {
        docs: state.docs,
        ezProxyPrefix: state.qConfig.ezProxyPrefix,
        onAddWorkToLibrary: (work) => importCrossrefJournalWork(work),
        onAddWorksToLibrary: (works) => importJournalWorksInTurn(works),
        onAddByIdentifier: (identifier) => addReferenceByIdentifier(identifier),
        onOpenExistingDoc: (docId) => openDocInReader(docId),
        onToast: setToast,
        onBadgeChanged: () => {
          // Refresh a visible Home preview without destroying the focused Journal Radar pane.
          const home = document.querySelector<HTMLElement>('[data-dtl-content]:has(#sp-btn-journals)');
          if (home) renderQiqqaStartTab(home);
        },
      });
      break;
    case 'matrix':
      renderSynthesisMatrixTab(container, {
        libraryId: state.activeLibraryId,
        docs: state.docs,
        getExtra: getDocExtra,
        onOpenDoc: (docId) => openDocInReader(docId),
        onOpenDocAtEvidence: openEvidence,
        onSplitDocBesideMatrix: (docId) => {
          const mTab = state.dockLayout.tabs.find((x) => x.kind === 'matrix');
          if (mTab) mTab.location = 'top-right';
          openDocInReader(docId, undefined, 'top-left');
          if (mTab) state.dockLayout.activeTabByGroup['top-right'] = mTab.id;
          renderWorkspace();
          setToast('Split PDF Reader (Left) | Synthesis Matrix (Right)');
        },
        onSendToIronCalc: (title, rows) => sendMatrixToIronCalcTab(title, rows),
        onInsertIntoWord: async (title, headers, rows, citekeys) => {
          const copy = structuredClone(state.wordDoc);
          copy.blocks.push(
            { kind: 'heading', level: 2, text: title },
            { kind: 'table', rows: [headers, ...rows] }
          );
          if (!await saveWordDocToStorage(copy)) return;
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
        tab,
        docs: state.docs,
        libraryId: state.activeLibraryId,
        currentDocs: (libraryId) => state.activeLibraryId === libraryId ? state.docs : [],
        getExtra: getDocExtra,
        onOpenDoc: (docId) => openDocInReader(docId),
        onSendOutlineToWord: async ({ markdown: markdownOutline, citekeys, blocks }) => {
          const copy = structuredClone(state.wordDoc);
          copy.blocks.push({
            kind: 'heading',
            level: 2,
            text: 'Questions–Claims–Evidence (QCE) Argument Outline',
          });
          copy.blocks.push(...blocks);
          if (!await saveWordDocToStorage(copy)) return;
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
      // The classic Notes tab is the vault: one store for every note.
      renderKnowledgeSuite(container, 'obsidian');
      break;
    case 'srs':
      // The classic Flashcards tab is the Anki studio: one store for every card.
      renderKnowledgeSuite(container, 'anki');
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
      const sub = takePendingShelf3dSub();
      mountSuite(container, 'shelf3d', (m) =>
        m.renderShelf3dAndCitationGalaxyTab(container, buildShelf3dCtx(), sub)
      );
      break;
    }
    case 'cpu_ai': {
      const files = new Map(state.docs.map((doc) => [doc.id, activePdfId(doc)]));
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
        onOpenDocAtEvidence: (id, page, quote) => openEvidence(id, page, quote, files.get(id)),
        onSendToNotes: async (markdown, title) => {
          if (!await appendQuickCaptureToVaultLazy(`# ${title}\n\n${markdown}`, 'fleeting_note')) return;
          const credited = await recordResearchActivityPulse(2);
          setToast(`Added "${title}" to your notes.${credited ? '' : ' Activity could not be recorded.'}`);
        },
        onSendBriefToNotion: async (brief) =>
          await withSuite('knowledge', async (k) => {
            const res = await k.sendPaperBriefToNotion(brief);
            recordResearchActivityPulse(1);
            return res.createdRow
              ? `Added @${brief.citekey} to the "Paper Briefs" database${res.createdDb ? ' (new database in the Notion suite)' : ''}.`
              : `Updated the brief in @${brief.citekey}'s row of "Paper Briefs"; your status, tags and other notes are unchanged.`;
          }),
        onSendToMatrix: async (docId, slot, text) => {
          if (await setSynthesisCellValue(docId, slot, text, true, state.activeLibraryId) !== 'saved') return;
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
            url: doiUrl(ref.doi),
            citekey: `${firstSurname}${yr ?? 'nd'}`,
            bibtex: '',
          });
        },
        onToast: setToast,
      }));
      break;
    }
    case 'knowledge_suite': {
      const sub = takePendingKnowledgeSub();
      if (sub) {
        delete container.dataset.fksLastInitSuite;
      }
      renderKnowledgeSuite(container, sub);
      break;
    }
    case 'office_stats': {
      const sub = takePendingOfficeSub();
      const libraryId = state.activeLibraryId;
      const docs = state.docs;
      mountSuite(container, 'office', (om) => om.renderAcademicOfficeAndStatsLabTab(
        container,
        {
          libraryId,
          libraryTitle: state.libraries.find((lib) => lib.id === libraryId)?.title ?? 'Current library',
          isCurrent: () => state.activeLibraryId === libraryId && state.docs === docs && container.isConnected,
          docs,
          onOpenDoc: (docId, page) => openDocInReader(docId, page),
          onExportToMainWord: async (blocks) => {
            if (libraryId !== state.activeLibraryId || state.docs !== docs) return;
            const copy = structuredClone(state.wordDoc);
            copy.blocks.push(...blocks);
            if (!await saveWordDocToStorage(copy)) return;
            recordResearchActivityPulse(2);
            openToolMdiTab('word', 'Word (.docx)', 'word', 'top-right');
            setToast('Exported Academic Writer Pro manuscript blocks into Main Word (.docx).');
          },
          getSynthesisMatrix: () => loadSynthesisMatrixState(libraryId),
          getExtra: getDocExtra,
          getExtractionEffects: () => extractionEffectPapers(state.screeningPool, loadWorkflow(`review-${state.activeLibraryId}`)),
          getDocHighlights: (docId) => {
            const d = state.docs.find((x) => x.id === docId);
            if (!d) return [];
            return (getDocExtra(d).highlights ?? []).map((h) => ({
              id: h.id,
              page: h.page,
              text: h.text,
              tags: h.tags ?? [],
              comment: h.comment,
              semanticLabel: h.semanticLabel,
            }));
          },
          getScreeningSummary: () => ({ ...summarizeScreening(state.screeningPool), ...reviewSummaryExtras(state.screeningPool, loadWorkflow(`review-${state.activeLibraryId}`)) }),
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

/** Global Classic Qiqqa keyboard handling: Escape closes the top overlay, then shortcuts and ink undo/redo. */

let v11MountToken = 0;
export function mountLazyV11Tab(container: HTMLElement, kind: 'open_discovery' | 'submission_desk') {
  const token = ++v11MountToken;
  container.dataset.v11Mount = String(token);
  if (!container.firstChild) {
    setHtml(container, html`<div class="suite-loading" role="status">Loading…</div>`);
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
            authors_display: w.authors.join('; '),
            venue: w.venue,
            issns: [],
            published_date: w.year ? String(w.year) : '',
            year: w.year ?? null,
            work_type: 'journal-article',
            cited_by_count: w.citedBy ?? 0,
            abstract_text: w.abstract || '',
            url: w.oaPdfUrl || w.url || doiUrl(w.doi),
            citekey,
            bibtex: '',
          });
        },
        onToast: setToast,
        incompleteCount: userDocs().filter(needsDetails).length,
        onLookupIncomplete: () => void lookupDetailsForIncompleteRecords(),
      });
    } else {
      const libraryId = state.activeLibraryId;
      const docs = state.docs;
      const [m, writerProFallback] = await Promise.all([
        import('./submission_desk'),
        withSuite('office', (o) => o.getWriterProSnapshot(docs, libraryId)).catch((err: unknown) => {
          setToast(
            `Submission Desk could not load your Writer Pro manuscripts (${err instanceof Error ? err.message : String(err)}), so it checks Quick Word and the manuscript tab only.`
          );
          return null;
        }),
      ]);
      if (container.dataset.v11Mount !== String(token) || state.activeLibraryId !== libraryId || state.docs !== docs) return;
      m.renderSubmissionDeskTab(container, {
        writerProFallback,
        docs,
        quickWordText: () =>
          state.wordDoc.blocks
            .map((b) => (b.kind === 'table' ? b.rows.map((r) => r.join(' ')).join('\n') : b.text))
            .join('\n\n'),
        manuscriptText: () => state.manuscriptBody,
        papersReadSince: (iso) => countPapersReadSince(iso),
        onAddTodos: async (items) => {
          const hh = loadHomeHubState();
          for (const it of items.slice().reverse()) {
            hh.todos.unshift({
              id: newId('td'),
              text: it.text,
              done: false,
              priority: 'medium',
              milestone: 'Submission plan',
              dueDate: it.due,
              linkedCitekeys: [],
              createdAt: localYmd(),
            });
          }
          return persistHomeChanges(hh);
        },
        onOpenWriterPro: () => openOfficeStatsLabNow('writer'),
        onOpenDoc: (docId) => openDocInReader(docId),
        onToast: setToast,
      });
    }
  };
  render().catch((err) => {
    setHtml(container, html`<div class="suite-loading" role="alert">Could not load this tool: ${String(err)}</div>`);
  });
}
