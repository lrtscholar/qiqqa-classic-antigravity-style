// Classic Qiqqa InCite and Expedition tabs: citation insertion and topic-expedition wiring.

import { saveWordDocToStorage, setToast, state } from './app_state';
import { isTauriRuntime } from './bridge';
import { wordCitationPlan } from './office_word_citations';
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
    .map((b) => ('text' in b ? b.text : b.rows.flat().join(' ')))
    .join('\n');
  renderQiqqaInCiteView(container, {
    iState: state.inCiteState,
    activeLibrary: state.libraries.find((l) => l.id === state.activeLibraryId),
    libraries: state.libraries,
    docs: state.docs,
    cslStyle: state.cslStyle,
    manuscriptContextText: state.manuscriptBody,
    wordContext: {
      text: wordPlainText,
      keys: new Set(wordCitationPlan(state.wordDoc, state.docs, state.activeLibraryId).keys),
    },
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
        state.activeLibraryId = libId;
        shell.renderApp();
      }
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
        if ('text' in blk && blk.kind !== 'quote' && !blk.passages) {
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
        shell.insertCitationIntoManuscriptAndWord(formatted, keys),
        shell.getDocExtra,
        chordLabel('popupInCite')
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
