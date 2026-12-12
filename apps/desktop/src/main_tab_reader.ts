// Classic Qiqqa Reader tab: wires the PDF/EPUB reader to annotations, flashcards, read-aloud and pop-outs.

import { escapeHtml, getSelectedDoc, setToast, state } from './app_state';
import { desktopStep, invokeDesktopOrThrow, invokeDesktopReporting, isTauriRuntime } from './bridge';
import { pinBrowserPortal } from './browser_library';
import { newId } from './new_id';
import { recordResearchActivityPulse } from './home_library_reader_pro';
import { shell } from './app_shell';
import { openResearchStudio } from './main_research';
import { changeReaderAnnotations } from './main_reader_annotations';
import { activePdfId, pdfRevision } from './pdf_file_details';
import type { DockTab } from './qiqqa_dock_layout';
import { openAnnotationReportOptionsModal, openSpeedReadModal } from './qiqqa_incite_sniffer_config';
import { createDefaultPdfReaderTabState, renderQiqqaReaderView } from './qiqqa_reader';
import { withSuite } from './suite_loader';
import { lookupIdentifier } from './identifier_lookup_ui';
import { describeImport, importParsedRecords } from './library_import';
import { html, setHtml } from './html_util';

export function renderQiqqaReaderTab(container: HTMLElement, tab: DockTab) {
  const doc = tab.docId === undefined ? getSelectedDoc() : state.docs.find((d) => d.id === tab.docId);
  if (!doc) {
    setHtml(container, html`<p role="status">This document is unavailable in the current library.</p>`);
    return;
  }
  if (!state.readerStateByTab[tab.id]) {
    state.readerStateByTab[tab.id] = createDefaultPdfReaderTabState(state.qConfig.isNovice);
    state.readerStateByTab[tab.id].page = state.pdfPageByDoc[doc.id] || 1;
    if (doc.doc_kind.startsWith('epub')) state.readerStateByTab[tab.id].epubChapterIdx = state.readerStateByTab[tab.id].page - 1;
  }
  const rs = state.readerStateByTab[tab.id];
  if (isTauriRuntime() && state.usingNativeVaultDocs && doc.doc_kind.startsWith('epub') && !doc.epubChapters?.length) {
    // Wait for the actual spine before resolving a jump from Evidence.
    setHtml(container, html`<p role="status">Loading chapters for ${doc.title}…</p>`);
    const status = container.firstElementChild;
    const showFailure = () => {
      if (!status?.isConnected || doc.epubChapters?.length) return;
      setHtml(container, html`<p role="alert">Could not load chapters for ${doc.title}.</p>
        <button class="aug-small-btn" data-retry-epub>Retry loading EPUB</button>`);
      container.querySelector('[data-retry-epub]')!.addEventListener('click', () => shell.renderWorkspace());
    };
    void shell.loadNativeDocumentDetail(doc.id).then(showFailure, showFailure);
    return;
  }

  const displayed = { ...doc };
  const libraryId = state.activeLibraryId;
  // Scope delayed source jumps to this reader, even in a multi-pane layout.
  container.dataset.readerDocumentId = doc.id;
  container.dataset.readerLibraryId = libraryId;
  container.dataset.readerFileId = activePdfId(doc) ?? '';
  renderQiqqaReaderView(container, {
    libraryId: state.activeLibraryId,
    doc,
    allDocs: state.docs,
    rState: rs,
    themes: state.liveExpedition?.themes,
    citationNet: state.liveCitationNet,
    marginNotes: state.marginNotes,
    ttsPlaying: state.ttsPlaying,
    getExtra: shell.getDocExtra,

    onRerender: () => {
      state.pdfPageByDoc[doc.id] = doc.doc_kind.startsWith('epub') ? rs.epubChapterIdx + 1 : rs.page;
      shell.renderWorkspace();
    },
    onMutateDoc: (d, addTags) => void shell.persistDocMutation(d, addTags),
    onPinPortal: async (sourcePage, page, label, caption) => {
      const pdfId = activePdfId(displayed);
      const revision = pdfRevision(libraryId, displayed);
      const current = () => state.activeLibraryId === libraryId && state.docs.includes(doc)
        && revision === pdfRevision(libraryId, doc);
      if (!revision || !pdfId || !current()) {
        setToast('Reopen the saved PDF before pinning a portal.');
        return false;
      }
      const prior = doc.portals.findIndex((p) => p.pdfId === pdfId && p.label === label && p.page === page);
      if (prior !== -1) {
        rs.activePortalIdx = prior;
        setToast(`${label} is already pinned on page ${page}.`);
        return false;
      }
      const target = { label, caption, sourcePage, page, target: `Page ${page}`, pdfId };
      if (isTauriRuntime()) {
        const step = await desktopStep<{ id: string; library_id: string }>('pin_document_portal', {
          libraryId, docId: displayed.id, sourcePage, targetPage: page, label, caption, expectedBlake3: displayed.content_blake3,
        }, 'pin the portal', setToast);
        if (!step.ok) return false;
        if (!step.value?.id || step.value.library_id !== libraryId || !current()) {
          setToast('Could not confirm the portal on this PDF. Reopen the paper to check its saved portals.');
          return false;
        }
        doc.portals = [...doc.portals.filter((p) => p.id !== step.value.id), { ...target, id: step.value.id }];
      } else {
        const result = await pinBrowserPortal(doc, revision, { ...target, id: newId('portal') });
        if (!result.saved) {
          setToast(`Could not pin the portal. ${result.reason}`);
          return false;
        }
      }
      rs.activePortalIdx = doc.portals.length - 1;
      return true;
    },
    onChangeAnnotations: (change) => changeReaderAnnotations(libraryId, displayed, change),
    onSaveHighlight: (d, marks) => {
      const current = state.docs.find((row) => row.id === d.id);
      if (!current || libraryId !== state.activeLibraryId || current.content_blake3 !== displayed.content_blake3 ||
          pdfRevision(libraryId, current) !== pdfRevision(libraryId, displayed)) {
        setToast('The file changed. Reopen the paper before highlighting.');
        return;
      }
      void shell.saveHighlightAndNote(displayed, marks).catch((error) =>
        setToast(`Could not save the highlight. ${String(error)}`));
    },
    onCreateFlashcard: (d, front, back) => void shell.createFlashcardFromExcerpt(d, front, back),
    onResearchStudio: (d, selection) => openResearchStudio(selection ? 'evidence' : 'papers', {
      initialDocId: d.id,
      initialSource: selection ? { ...selection, docId: d.id, kind: 'Direct quote', pdfId: activePdfId(d) } : undefined,
    }),
    onClipToNote: async (d, passage, loc) => {
      if (!await shell.appendQuickCaptureToVaultLazy(`> [!evidence] Excerpt from [[@${d.citekey}]] (${loc})\n> "${passage}"`, 'fleeting_note')) return false;
      const credited = await recordResearchActivityPulse(1);
      setToast(`Clipped the excerpt with a [[@${d.citekey}]] link into a new note in 00 Inbox / Fleeting.${credited ? '' : ' Activity could not be recorded.'}`);
      shell.openToolMdiTab('notes', undefined, 'notes', 'top-right');
      return true;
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
    onPopOutFloating: (d, page) => {
      if (state.activeLibraryId !== libraryId || pdfRevision(libraryId, displayed) !== pdfRevision(libraryId, d)) {
        return setToast('This paper changed. Reopen it before opening a new window.');
      }
      void shell.popOutDocFloating(d, page);
    },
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
      const libraryId = state.activeLibraryId;
      const hls = (shell.getDocExtra(d).highlights ?? []).map((h) => ({
        page: h.page,
        text: h.text,
        semanticLabel: h.semanticLabel,
        comment: h.comment,
      }));
      void withSuite('knowledge', async (k) => {
        const isCurrent = () => state.activeLibraryId === libraryId && state.docs.includes(d);
        if (!isCurrent()) return;
        const created = await k.createOrUpdateLiteratureNoteForDoc(d, hls, { libraryId, isCurrent });
        if (!isCurrent()) return;
        if (!created) return setToast('Could not save the literature note. Try again from the Reader.');
        recordResearchActivityPulse(2);
        shell.openKnowledgeSuiteNow('obsidian', 'top-right');
        setToast(created.needsReview ? 'Your note was preserved. Review the proposed source update in Notes.' : `Synced "${created.title}" into Obsidian Vault (${hls.length} highlights).`);
      });
    },
    onGenerateAnkiFromHighlights: (d) => {
      const hls = (shell.getDocExtra(d).highlights ?? []).map((h) => ({
        page: h.page,
        text: h.text,
        semanticLabel: h.semanticLabel,
        comment: h.comment,
      }));
      void withSuite('knowledge', async (k) => {
        const newCards = await k.autoGenerateAnkiDeckFromDocHighlights(d, hls);
        if (!newCards) return setToast('Could not save the generated cards. Check storage and retry.');
        if (newCards.length) recordResearchActivityPulse(2);
        shell.openKnowledgeSuiteNow('anki', 'top-right');
        setToast(`Created ${newCards.length} flashcard${newCards.length === 1 ? '' : 's'} from @${d.citekey}.`);
      });
    },
    onCreateNoteFromMarkdown: async (d, md) => {
      if (!await shell.appendQuickCaptureToVaultLazy(md, 'fleeting_note')) return;
      recordResearchActivityPulse(1);
      setToast(`Added the annotations with [[@${d.citekey}]] links to a new note in 00 Inbox / Fleeting.`);
      shell.openToolMdiTab('notes', undefined, 'notes', 'top-right');
    },
    onAddReferenceByIdentifier: (identifier) => addReferenceByIdentifier(identifier),
    onOpenLocalModelSettings: () => shell.openCpuAiLabNow('top-right'),
    onToast: setToast,
  });
}

/** Looks the identifier up (Crossref, OpenAlex, PubMed, arXiv…) and adds only what the lookup returns. */
export async function addReferenceByIdentifier(identifier: string): Promise<{ ok: boolean; message: string }> {
  const found = await lookupIdentifier(identifier);
  if (!found.ok) return { ok: false, message: found.error };
  const res = await importParsedRecords([found.rec]);
  shell.renderApp();
  if (res.skipped) return { ok: true, message: `"${found.rec.title.slice(0, 50)}" is already in the library.` };
  return { ok: res.added > 0, message: describeImport(res, 'the reference lookup') };
}
