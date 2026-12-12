// Classic Qiqqa InCite and Expedition tabs: citation insertion and topic-expedition wiring.

import { saveWordDocToStorage, setToast, state } from './app_state';
import { isTauriRuntime } from './bridge';
import { reformatWordReferences } from './word_citations';
import { pinWordReferences, wordCitationPlan, wordReviewWarning, wordWithList, wordWithoutList } from './word_citation_plan';
import { precedingCitations, renderWordReferences } from './office_word_pane';
import { literalMask } from './writing_ranges';
import { openBrowserCatalog } from './browser_library';
import { chordLabel } from './ui_customization';
import { shell } from './app_shell';
import { persistCanvasToVault } from './main_notes_views';
import { refreshRustCslBibliography } from './main_publish_view';
import { renderQiqqaExpeditionView } from './qiqqa_discovery_modules';
import {
  openAnnotationReportOptionsModal,
  openPopupInCiteModal,
  renderQiqqaInCiteView,
} from './qiqqa_incite_sniffer_config';

export function renderQiqqaInCiteTab(container: HTMLElement) {
  const wordPlainText = state.wordDoc.blocks
    .map((b) => (b.kind === 'table' || b.kind === 'quote' ? '' : literalMask(b.text, b.captured)))
    .join('\n');
  renderQiqqaInCiteView(container, {
    iState: state.inCiteState,
    activeLibrary: state.libraries.find((l) => l.id === state.activeLibraryId),
    libraries: state.libraries,
    docs: state.docs,
    cslStyle: state.cslStyle,
    preceding: precedingCitations(state.wordDoc, state.docs),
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
    onSwitchLibrary: async (libId) => {
      if (isTauriRuntime()) {
        if (!await shell.hydrateFromNativeDesktop(false, libId)) shell.renderWorkspace();
      } else {
        await openBrowserCatalog(libId);
      }
    },
    onInsertCitationIntoWord: (formatted, keys, keep) =>
      shell.insertCitationIntoManuscriptAndWord(formatted, keys, keep),
    onAppendBibliographyToWord: async () => {
      const { activeLibraryId, docs, wordDoc, cslStyle } = state;
      const before = JSON.stringify(wordDoc);
      const model = structuredClone(wordDoc);
      model.numeric = cslStyle === 'ieee' || cslStyle === 'nature';
      if (!wordWithoutList(model)) {
        setToast('The existing list has manual edits. Move your changes to a separate section before refreshing it.');
        return;
      }
      pinWordReferences(model, docs);
      reformatWordReferences(model, docs, cslStyle, true);
      const plan = wordCitationPlan(model, docs);
      const lines = await renderWordReferences(activeLibraryId, plan, cslStyle === 'ieee' || cslStyle === 'nature', setToast);
      if (!lines) return;
      if (activeLibraryId !== state.activeLibraryId || cslStyle !== state.cslStyle ||
          docs !== state.docs || before !== JSON.stringify(state.wordDoc)) {
        setToast('The document, style or library changed. Review it before building the bibliography.');
        return;
      }
      const next = wordWithList(model, lines);
      if (!next || !await saveWordDocToStorage(next)) return;
      shell.openToolMdiTab('word', undefined, 'word', 'top-right');
      setToast(`Updated the Quick Word bibliography with ${lines.length} cited source${lines.length === 1 ? '' : 's'}.`);
    },
    onReformatManuscript: async () => {
      const copy = structuredClone(state.wordDoc);
      copy.numeric = state.cslStyle === 'ieee' || state.cslStyle === 'nature';
      pinWordReferences(copy, state.docs);
      const review = wordReviewWarning(wordCitationPlan(copy, state.docs, true));
      if (review) return setToast(review);
      const count = reformatWordReferences(copy, state.docs, state.cslStyle);
      if (!count) return setToast('No changes. Use {CiteKey} placeholders or insert citations with InCite to reformat them.');
      if (!await saveWordDocToStorage(copy)) return;
      void refreshRustCslBibliography();
      setToast(`Updated ${count} Quick Word citation${count === 1 ? '' : 's'}.`);
      shell.renderWorkspace();
    },
    onFormatExternalDocx: () => void shell.handleFormatExternalDocx(),
    onMigrateLegacyQiqqaDocx: () => void shell.handleMigrateLegacyQiqqaDocx(),
    onOpenWordTab: () => shell.openToolMdiTab('word', undefined, 'word', 'top-right'),
    onOpenTypstPublisher: () => shell.openToolMdiTab('publish', 'Typst & DOCX Publisher', 'pdf'),
    onOpenPopupInCite: () =>
      openPopupInCiteModal(state.docs, state.cslStyle, (formatted, keys, keep) =>
        shell.insertCitationIntoManuscriptAndWord(formatted, keys, keep),
        shell.getDocExtra,
        chordLabel('popupInCite'), precedingCitations(state.wordDoc, state.docs)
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
