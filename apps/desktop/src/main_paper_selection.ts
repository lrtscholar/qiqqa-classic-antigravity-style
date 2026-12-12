// Commands launched from the palette, keyboard or an editor must agree with
// the focused pane. The last document opened elsewhere is not a Library row.
import { getSelectedDoc, setToast, state } from './app_state';
import { shell } from './app_shell';
import type { DocRecord } from './bridge';
import { fullTextResultFor, withFullTextDocuments } from './fulltext_search';

export type PaperTarget = { libraryId: string; doc: DocRecord; fromCatalog?: boolean };

function currentCatalogPaperId(): string | null {
  const { treeSelection: tree, classicCurrent: classic, scope } = state.libFilters;
  if (scope?.kind === 'trash') return null;
  if (tree) {
    return tree.libraryId === state.activeLibraryId && tree.scope !== 'trash' &&
      tree.ids.length === 1 && tree.ids[0] === tree.current ? tree.current : null;
  }
  return classic?.libraryId === state.activeLibraryId ? classic.id : null;
}

function readerPaperId(): string | undefined {
  const dock = state.dockLayout;
  const reader = dock.tabs.find((t) => t.id === dock.activeTabByGroup[dock.focusedGroup] && t.kind === 'reader');
  return reader ? reader.docId ?? state.selectedDocId : undefined;
}

/** A named action owns its exact source even if a different pane has focus.
 * Library controls also require the current visible row. */
export function resolvePaper(request?: PaperTarget): DocRecord | undefined {
  const libraryId = state.activeLibraryId;
  if (request && request.libraryId !== libraryId) return;
  const fromCatalog = request ? request.fromCatalog : state.tab === 'library';
  if (!request && !fromCatalog && state.tab !== 'reader') return getSelectedDoc();
  const id = fromCatalog ? currentCatalogPaperId() : request ? request.doc.id : readerPaperId();
  if (!id || (request && request.doc.id !== id)) return;
  const loaded = state.docs.find((d) => d.id === id);
  const target = loaded ?? (fromCatalog ? fullTextResultFor(state.searchQuery, libraryId)?.documents?.get(id) : undefined);
  if (!target || (request && request.doc !== target)) return;
  // Keep a search-only paper available after opening another view.
  if (!loaded) state.docs.push(target);
  return target;
}

export function requirePaper(request?: PaperTarget): DocRecord | undefined {
  const paper = resolvePaper(request);
  if (!paper) setToast('Select one available paper in the active library first.');
  return paper;
}

/** Bulk commands honor deliberate Classic checks and the tree's ordered
 * selection, including an empty one. Trash never offers a live record. */
export function selectedPaperIds(): Set<string> {
  if (state.tab !== 'library') {
    const id = state.tab === 'reader' ? readerPaperId() : state.selectedDocId;
    return new Set(id ? [id] : []);
  }
  const f = state.libFilters;
  if (f.scope?.kind === 'trash') return new Set();
  const tree = f.treeSelection;
  if (tree) return new Set(tree.libraryId === state.activeLibraryId && tree.scope !== 'trash' ? tree.ids : []);
  if (f.checkedDocIds.length) {
    const owner = f.checkedLibraryId ?? f.classicCurrent?.libraryId;
    return new Set(owner === state.activeLibraryId ? f.checkedDocIds : []);
  }
  const id = currentCatalogPaperId();
  return new Set(id ? [id] : []);
}

/** A connector response supplies its own complete snapshot. Never supplement
 * it from a different active workspace while a request is pending. */
export function selectedPapers(docs?: DocRecord[], ids = selectedPaperIds()): DocRecord[] {
  if (!ids.size) return [];
  const available = docs ?? (state.tab === 'library'
    ? withFullTextDocuments(state.docs, fullTextResultFor(state.searchQuery, state.activeLibraryId)) : state.docs);
  const byId = new Map(available.map((doc) => [doc.id, doc]));
  return Array.from(ids, (id) => byId.get(id)).filter((doc): doc is DocRecord => !!doc);
}

/** Avoid global button IDs. In a split workspace several papers can have
 * the same Reader commands, and focus may change while a PDF is opening. */
export function runReaderCommand(command: 'fit-width' | 'fit-page' | 'ocr', request?: PaperTarget): void {
  const doc = requirePaper(request);
  if (!doc) return;
  const libraryId = state.activeLibraryId;
  const active = () => state.tab === 'reader' && state.activeLibraryId === libraryId && readerPaperId() === doc.id;
  if (!active()) shell.openDocInReader(doc.id);
  const group = state.dockLayout.focusedGroup;
  const tab = state.dockLayout.activeTabByGroup[group];
  const run = () => {
    if (!active() || group !== state.dockLayout.focusedGroup || tab !== state.dockLayout.activeTabByGroup[group]) return true;
    const pane = document.querySelector<HTMLElement>(`[data-dtl-content="${group}"]`);
    if (pane?.dataset.readerDocumentId !== doc.id || pane.dataset.readerLibraryId !== libraryId) return false;
    const button = (command === 'ocr' && pane.querySelector<HTMLButtonElement>('#pr-banner-ocr-page')) ||
      pane.querySelector<HTMLButtonElement>(`#pr-btn-${command}`);
    if (!button) return false;
    button.click();
    return true;
  };
  if (!run()) setTimeout(() => {
    if (!run()) setToast('This Reader command is unavailable for the selected document.');
  }, 400);
}
