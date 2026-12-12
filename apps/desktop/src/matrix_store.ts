// Matrix changes are per-cell. A second pane never owns the rest of this
// pane's snapshot, even when both panes show the same paper and columns.
import { browserCatalogId } from './browser_catalog';
import { asRecord, loadLocalJson, readLocal, reportLocalStoreProblem, saveLocalJson } from './local_store';
import { nativeSaveWarning } from './native_close';
import { newId } from './new_id';
import { BASE_MATRIX_KEY, matrixLibraryKey } from './studio_vault_core';
import { writingWrite } from './writing_store_lock';
import { appendHighlight, appendSelection, contributorsOf, retractHighlight, type MarkId, type MatrixContributor } from './matrix_highlights';
import type { AuthoredSpan } from './matrix_authorship';

export interface MatrixColumnDef {
  id: string;
  label: string;
  builtIn: boolean;
  /** Extraction question for a custom column ("Which country is the sample from?"). */
  question?: string;
}

/** An independent entry retains its own review state and origin when the
 * same column also contains other selections or synchronized highlights. */
export interface MatrixEntry {
  value: string;
  verified: boolean;
  autoExtracted: boolean;
  /** Sentence in the paper the value came from (custom-column fills). */
  sourceQuote?: string;
  sourcePage?: number;
  /** The primary PDF that supplied a page quote, retained through later file swaps. */
  sourcePdfId?: string;
  sourceKind?: string;
  /** How the value was filled: best-matching sentence, or the local model (quote checked). */
  fillMethod?: 'sentence-match' | 'local-model';
  /** The local model answered but its quote is not in the paper's text. */
  unverifiedModelAnswer?: boolean;
}

export interface MatrixCellData extends MatrixEntry {
  /** A manual edit has a known library. Imported text and synced highlights stay verbatim. */
  citationLibraryId?: string;
  /** Undefined on an entirely authored legacy cell, explicit on mixed text. */
  authoredSpans?: AuthoredSpan[];
  /** Persistent entries are never owned by an erasable annotation. */
  entries?: MatrixEntry[];
  /** Deduplicated lines retain every synchronized mark that supplied them. */
  contributors?: MatrixContributor[];
  /** Prose edited from a model answer still needs review. It cannot inherit
   * a matched quote from the previous wording or be replaced by a refill. */
  revisedModelAnswer?: boolean;
}

export interface SynthesisMatrixPersistedState {
  title: string;
  includedDocIds: string[]; // empty means all library docs
  columns: MatrixColumnDef[];
  cells: Record<string, Record<string, MatrixCellData>>; // docId -> colId -> cell
  filterQuery: string;
}

const DEFAULT_MATRIX_COLUMNS: MatrixColumnDef[] = [
  { id: 'objective', label: 'Objective / Research Question', builtIn: true },
  { id: 'methodology', label: 'Methodology & Model', builtIn: true },
  { id: 'dataset', label: 'Dataset / Sample', builtIn: true },
  { id: 'metric', label: 'Key Metric & Finding', builtIn: true },
  { id: 'limitations', label: 'Limitations / Scope', builtIn: true },
  { id: 'artifacts', label: 'Code / Artifacts / Tags', builtIn: true },
];

// Previous Reader menus saved selections under IDs that the Matrix never
// displayed. Preserve both values if the corresponding real cell was edited.
const oldReaderColumns = new Map([
  ['col_objective', 'objective'], ['col_method', 'methodology'], ['col_dataset', 'dataset'],
  ['col_findings', 'metric'], ['col_limits', 'limitations'], ['col_code', 'artifacts'],
]);

function recoverReaderColumns(state: SynthesisMatrixPersistedState) {
  for (const [alias, id] of oldReaderColumns) {
    if (state.columns.some((column) => column.id === alias)) continue;
    const column = state.columns.find((item) => item.id === id);
    if (!column) continue;
    let conflict = false;
    for (const row of Object.values(state.cells)) {
      const previous = row[alias];
      if (!previous) continue;
      const current = row[id];
      if (current && (!current.autoExtracted || current.verified)) {
        conflict = true;
      } else {
        row[id] = previous;
        delete row[alias];
      }
    }
    if (conflict) state.columns.push({ id: alias, label: column.label + ' (earlier selection)', builtIn: false });
  }
  return state;
}

function empty(): SynthesisMatrixPersistedState {
  return { title: 'Literature Synthesis & Evidence Matrix', includedDocIds: [],
    columns: structuredClone(DEFAULT_MATRIX_COLUMNS), cells: Object.create(null), filterQuery: '' };
}

function read(key: string, expectedLibrary?: string): SynthesisMatrixPersistedState {
  return loadLocalJson(key, 'synthesis matrix', (value) => {
    const data = asRecord(value) as Partial<SynthesisMatrixPersistedState> | null;
    if (!data || (data.cells && !asRecord(data.cells))) return null;
    const owner = asRecord(value)?.libraryId;
    if (expectedLibrary && owner !== undefined && owner !== expectedLibrary) {
      reportLocalStoreProblem('This Matrix file belongs to another library. It was left unchanged.');
      // Keep the owner marker so the commit guard also rejects a later edit.
      return { ...empty(), libraryId: owner };
    }
    const cells: SynthesisMatrixPersistedState['cells'] = Object.create(null);
    for (const [doc, row] of Object.entries(data.cells ?? {})) {
      if (!asRecord(row) || Object.values(row).some((cell) => typeof cell?.value !== 'string')) return null;
      cells[doc] = Object.assign(Object.create(null), row);
    }
    if (Array.isArray(data.columns) && data.columns.some((column) =>
      !column || typeof column.id !== 'string' || typeof column.label !== 'string')) return null;
    return recoverReaderColumns({
      ...empty(),
      ...data,
      columns: data.columns?.length && Array.isArray(data.columns) ? data.columns : structuredClone(DEFAULT_MATRIX_COLUMNS),
      cells,
      filterQuery: typeof data.filterQuery === 'string' ? data.filterQuery : '',
      includedDocIds: Array.isArray(data.includedDocIds) ? data.includedDocIds : [],
    });
  }, empty);
}

function put(st: SynthesisMatrixPersistedState, doc: string, col: string, value: MatrixCellData) {
  if (!Object.hasOwn(st.cells, doc)) Object.defineProperty(st.cells, doc, {
    configurable: true, enumerable: true, writable: true, value: Object.create(null),
  });
  Object.defineProperty(st.cells[doc], col, { configurable: true, enumerable: true, writable: true, value });
}

function previousMatrix(libraryId: string): SynthesisMatrixPersistedState | undefined {
  if (libraryId === 'default' || /^(?:lib|bundle|intranet)-/.test(libraryId)) return;
  if (!readLocal(BASE_MATRIX_KEY)) return;
  const previous = read(BASE_MATRIX_KEY);
  if (asRecord(previous)?.libraryId === undefined) return previous;
}

function fresh(libraryId: string): SynthesisMatrixPersistedState {
  const key = matrixLibraryKey(libraryId);
  if (readLocal(key) !== null) return read(key, libraryId);
  const result = empty();
  const previous = previousMatrix(libraryId);
  if (!previous) return result;
  // The historical native matrix had one key across all libraries. Migrate
  // only cells with a recorded origin, never assume an ID alone is proof.
  const cols = new Set<string>();
  for (const [doc, row] of Object.entries(previous.cells)) {
    for (const [col, cell] of Object.entries(row ?? {})) {
      if (cell?.citationLibraryId !== libraryId) continue;
      put(result, doc, col, cell);
      cols.add(col);
    }
  }
  for (const col of previous.columns) {
    if (cols.has(col.id) && !result.columns.some((c) => c.id === col.id)) result.columns.push(col);
  }
  return result;
}

export function earlierMatrixCells(libraryId: string, docIds: Set<string>) {
  const previous = previousMatrix(libraryId);
  if (!previous) return [];
  return Object.entries(previous.cells).flatMap(([doc, row]) => {
    if (!docIds.has(doc)) return [];
    return Object.entries(row ?? {}).flatMap(([col, cell]) => {
      if (!cell || cell.citationLibraryId || (cell.autoExtracted && !cell.verified) || !cell.value?.trim()) return [];
      const column = previous.columns.find((c) => c.id === col);
      return column ? [{ doc, column, cell }] : [];
    });
  });
}

interface Editor {
  libraryId: string;
  // Last values submitted from this particular pane. Other windows cannot
  // silently advance this base while the user is typing in an older view.
  before: SynthesisMatrixPersistedState;
}
const editors = new WeakMap<SynthesisMatrixPersistedState, Editor>();

interface UncommittedCell { libraryId: string; doc: string; col: string; value: MatrixCellData; failed: boolean }
const uncommitted = new Map<string, UncommittedCell>();
const updateCloseGuard = nativeSaveWarning(
  'A Matrix edit is still unsaved. Save or review your changes before closing.', () => uncommitted.size > 0,
);
const draftKey = (libraryId: string, doc: string, col: string) => JSON.stringify([libraryId, doc, col]);

if (typeof window !== 'undefined') window.addEventListener('beforeunload', (event) => {
  if (!uncommitted.size) return;
  event.preventDefault();
  event.returnValue = true;
});

export function unresolvedMatrixCells(libraryId: string) {
  return [...uncommitted.values()].filter((cell) => cell.libraryId === libraryId && cell.failed);
}

export function discardMatrixDraft(libraryId: string, doc: string, col: string) {
  uncommitted.delete(draftKey(libraryId, doc, col));
  updateCloseGuard();
}

export function loadSynthesisMatrixState(libraryId = browserCatalogId): SynthesisMatrixPersistedState {
  const state = fresh(libraryId);
  editors.set(state, { libraryId, before: structuredClone(state) });
  return state;
}

function persist(libraryId: string, state: SynthesisMatrixPersistedState): boolean {
  const key = matrixLibraryKey(libraryId);
  const current = asRecord(state);
  if (current?.libraryId !== undefined && current.libraryId !== libraryId) {
    reportLocalStoreProblem('This Matrix file belongs to another library. It was left unchanged.');
    return false;
  }
  return saveLocalJson(key, { ...state, libraryId, revision: newId('matrix') }, 'the synthesis matrix');
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

type Delta = { doc: string; col: string; before?: MatrixCellData; next: MatrixCellData };
export type MatrixResult = 'saved' | 'conflict' | 'failed';

function mergeCell(state: SynthesisMatrixPersistedState, delta: Delta, bulkFill = false): boolean {
  const { doc, col, before, next } = delta;
  const current = state.cells[doc]?.[col];
  if (same(current, next)) return true;
  if (!same(current, before)) {
    // A re-extraction or initial fill is expendable. A changed, authored cell
    // always wins over an automatic write from a stale pane.
    // Undoing an edit can also restore an unchecked suggestion. That is
    // an explicit edit and must remain available to review on conflict.
    if (bulkFill && next.autoExtracted && !next.verified) return true;
    return false;
  }
  put(state, doc, col, next);
  return true;
}

type SyncResult = MatrixResult | 'unchanged';

function commit(libraryId: string, edit: (state: SynthesisMatrixPersistedState) => boolean): Promise<MatrixResult>;
function commit(libraryId: string, edit: (state: SynthesisMatrixPersistedState) => boolean | 'unchanged'): Promise<SyncResult>;
function commit(libraryId: string, edit: (state: SynthesisMatrixPersistedState) => boolean | 'unchanged'): Promise<SyncResult> {
  return writingWrite<SyncResult>(matrixLibraryKey(libraryId), 'your synthesis matrix', () => {
    const state = fresh(libraryId);
    const change = edit(state);
    if (change === 'unchanged') return change;
    if (!change) return 'conflict';
    return persist(libraryId, state) ? 'saved' : 'failed';
  }, 'failed');
}

/** Only snapshot the edited cell on each keystroke. The original version is
 * compared inside the same transaction as the replacement. */
export function saveMatrixCell(view: SynthesisMatrixPersistedState, doc: string, col: string): Promise<MatrixResult> {
  const editor = editors.get(view);
  const value = view.cells[doc]?.[col];
  if (!editor || !value) return Promise.resolve('failed');
  const delta = { doc, col, before: editor.before.cells[doc]?.[col], next: structuredClone(value) };
  put(editor.before, doc, col, delta.next);
  const key = draftKey(editor.libraryId, doc, col);
  const entry = { libraryId: editor.libraryId, doc, col, value: delta.next, failed: false };
  uncommitted.set(key, entry);
  updateCloseGuard();
  return commit(editor.libraryId, (state) => {
    if (!state.columns.some((column) => column.id === col)) return false;
    return mergeCell(state, delta);
  }).then((result) => {
    if (uncommitted.get(key) === entry) {
      if (result === 'saved') uncommitted.delete(key);
      else entry.failed = true;
      updateCloseGuard();
    }
    return result;
  });
}

/** Bulk actions (new columns, initial fill and filters) use a three-way merge.
 * A conflict rejects the whole action rather than hiding an overwritten edit. */
export function saveSynthesisMatrixState(view: SynthesisMatrixPersistedState): Promise<MatrixResult> {
  const editor = editors.get(view);
  if (!editor) return Promise.resolve('failed');
  const { before, libraryId } = editor;
  const next = structuredClone(view);
  editor.before = next;
  const changes: Delta[] = [];
  for (const [doc, row] of Object.entries(next.cells)) {
    for (const [col, value] of Object.entries(row)) {
      const base = before.cells[doc]?.[col];
      if (!same(base, value)) changes.push({ doc, col, before: base, next: value });
    }
  }
  const removed = before.columns.filter((col) => !next.columns.some((c) => c.id === col.id));
  const added = next.columns.filter((col) => !before.columns.some((c) => c.id === col.id));
  const properties = (['title', 'filterQuery', 'includedDocIds'] as const).filter((prop) => !same(before[prop], next[prop]));
  if (!changes.length && !removed.length && !added.length && !properties.length && readLocal(matrixLibraryKey(libraryId)) !== null) {
    return Promise.resolve('saved');
  }
  return commit(libraryId, (state) => {
    for (const prop of properties) {
      if (!same(state[prop], before[prop]) && !same(state[prop], next[prop])) return false;
      Object.assign(state, { [prop]: next[prop] });
    }
    for (const col of removed) {
      if (Object.entries(state.cells).some(([doc, row]) => !same(row[col.id], before.cells[doc]?.[col.id]))) return false;
      state.columns = state.columns.filter((c) => c.id !== col.id);
    }
    for (const col of added) {
      const existing = state.columns.find((c) => c.id === col.id);
      if (existing && !same(existing, col)) return false;
      if (!existing) state.columns.push(col);
    }
    for (const change of changes) {
      if (!state.columns.some((col) => col.id === change.col)) {
        if (!change.next.autoExtracted) return false;
        continue;
      }
      if (!mergeCell(state, change, true)) return false;
    }
    return true;
  });
}

/** Review the saved value before choosing which version to keep. A second
 * intervening edit still triggers a new conflict, even on explicit retry. */
export function acceptMatrixBase(view: SynthesisMatrixPersistedState, doc: string, col: string, value?: MatrixCellData) {
  const editor = editors.get(view);
  if (!editor) return;
  if (value) put(editor.before, doc, col, structuredClone(value));
  else if (editor.before.cells[doc]) delete editor.before.cells[doc][col];
}

// A recolor or a text change can move the same annotation across columns.
// Remove its previous contribution and add its new one in the same writer.
export function syncMatrixHighlight(
  libraryId: string, docId: string, mark: MarkId,
  next?: { column: string; page: number; quote: string; line: string },
): Promise<SyncResult> {
  if (!mark.annotationId) return Promise.resolve('failed');
  return commit(libraryId, (state) => {
    let changed = false;
    if (next && !state.columns.some((col) => col.id === next.column)) return false;
    for (const [col, cell] of Object.entries(state.cells[docId] ?? {})) {
      if (col === next?.column && contributorsOf(cell).some((c) => c.annotationId === mark.annotationId &&
          c.pdfId === mark.pdfId && c.line === next.line && c.page === next.page && c.quote === next.quote)) continue;
      const remaining = retractHighlight(cell, mark, libraryId);
      if (remaining !== cell) {
        put(state, docId, col, remaining);
        changed = true;
      }
    }
    if (next) {
      const { column, ...source } = next;
      const cell = state.cells[docId]?.[column];
      const added = appendHighlight(cell, { ...source, ...mark }, libraryId);
      if (added !== cell) {
        put(state, docId, column, added);
        changed = true;
      }
    }
    // A replay or an unowned legacy passage did not edit anyone's Matrix.
    return changed || 'unchanged';
  });
}

export function setSynthesisCellValue(
  docId: string, colId: string, text: string, verified = true, libraryId = browserCatalogId,
  passage?: { page: number; quote: string; pdfId?: string },
): Promise<MatrixResult> {
  return addMatrixSelections(docId, colId, [{ text, passage }], verified, libraryId);
}

/** All pages of a selection commit together in the same Matrix writer. */
export function addMatrixSelections(
  docId: string, colId: string, selections: { text: string; passage?: { page: number; quote: string; pdfId?: string } }[],
  verified: boolean, libraryId: string,
): Promise<MatrixResult> {
  if (!selections.length || selections.some(({ text }) => !text.trim())) return Promise.resolve('failed');
  return commit(libraryId, (state) => {
    if (!state.columns.some((col) => col.id === colId)) {
      reportLocalStoreProblem('The Matrix column is no longer available. Reopen the Matrix to choose a column.');
      return false;
    }
    for (const { text, passage } of selections) {
      const entry: MatrixEntry = {
        value: text.trim(), verified, autoExtracted: false,
        ...(passage && {
          sourceQuote: passage.quote, sourcePage: passage.page, sourcePdfId: passage.pdfId, sourceKind: 'Reader selection',
        }),
      };
      put(state, docId, colId, appendSelection(state.cells[docId]?.[colId], entry, libraryId));
    }
    return true;
  });
}

export function writeMatrixCell(
  docId: string, colId: string, cell: MatrixCellData, libraryId = browserCatalogId,
): Promise<'saved' | 'checked' | 'column-gone' | 'failed'> {
  return writingWrite<'saved' | 'checked' | 'column-gone' | 'failed'>(matrixLibraryKey(libraryId), 'your synthesis matrix', () => {
    const state = fresh(libraryId);
    if (!state.columns.some((c) => c.id === colId)) return 'column-gone';
    const current = state.cells[docId]?.[colId];
    if (current?.verified || (current && !current.autoExtracted)) return 'checked';
    put(state, docId, colId, cell);
    return persist(libraryId, state) ? 'saved' : 'failed';
  }, 'failed');
}
