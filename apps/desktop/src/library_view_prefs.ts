// Library catalog view settings: Qiqqa card rows or a Zotero-style table, row density, and which
// columns show in which order. Saved per install (folio_library_view_v1).

import { loadLocalJson, saveLocalJson } from './local_store';
import { ITEM_COLUMNS, type ItemColumnId } from './library_columns';

export type LibraryColumnId =
  | 'title'
  | 'authors'
  | 'year'
  | 'venue'
  | 'stage'
  | 'citekey'
  | 'rating'
  | 'pages'
  | 'tags'
  | 'added'
  | 'doi'
  | 'type'
  | ItemColumnId;

export type LibraryDensity = 'compact' | 'comfortable' | 'spacious';

export interface LibraryViewPrefs {
  mode: 'cards' | 'table';
  density: LibraryDensity;
  columns: LibraryColumnId[];
}

export const LIBRARY_COLUMNS: { id: LibraryColumnId; label: string; sortable: boolean }[] = [
  { id: 'title', label: 'Title', sortable: true },
  { id: 'authors', label: 'Authors', sortable: true },
  { id: 'year', label: 'Year', sortable: true },
  { id: 'venue', label: 'Publication', sortable: true },
  { id: 'stage', label: 'Reading stage', sortable: true },
  { id: 'citekey', label: 'Citekey', sortable: true },
  { id: 'rating', label: 'Rating', sortable: true },
  { id: 'pages', label: 'Page count', sortable: true },
  { id: 'tags', label: 'Tags', sortable: false },
  { id: 'added', label: 'Date added', sortable: true },
  { id: 'doi', label: 'DOI', sortable: false },
  { id: 'type', label: 'File type', sortable: false },
  ...ITEM_COLUMNS.map((c) => ({ ...c, sortable: true })),
];

const KEY = 'folio_library_view_v1';
const ALL = new Set(LIBRARY_COLUMNS.map((c) => c.id));

export function defaultLibraryViewPrefs(): LibraryViewPrefs {
  return { mode: 'cards', density: 'comfortable', columns: ['title', 'authors', 'year', 'venue', 'stage', 'citekey', 'rating', 'pages', 'tags'] };
}

/** Keeps known columns in order, drops duplicates, and always keeps Title. */
export function normalizeLibraryViewPrefs(v: unknown): LibraryViewPrefs | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Partial<LibraryViewPrefs>;
  const d = defaultLibraryViewPrefs();
  const cols = Array.isArray(o.columns) ? Array.from(new Set(o.columns.filter((c): c is LibraryColumnId => ALL.has(c as LibraryColumnId)))) : d.columns;
  if (!cols.includes('title')) cols.unshift('title');
  return {
    mode: o.mode === 'table' ? 'table' : 'cards',
    density: o.density === 'compact' || o.density === 'spacious' ? o.density : 'comfortable',
    columns: cols,
  };
}

export function loadLibraryViewPrefs(): LibraryViewPrefs {
  return loadLocalJson(KEY, 'library view settings', normalizeLibraryViewPrefs, defaultLibraryViewPrefs);
}

export function saveLibraryViewPrefs(p: LibraryViewPrefs) {
  saveLocalJson(KEY, p, 'the library view settings');
}

export function toggleColumn(p: LibraryViewPrefs, id: LibraryColumnId): LibraryViewPrefs {
  if (id === 'title') return p;
  const has = p.columns.includes(id);
  if (has) return { ...p, columns: p.columns.filter((c) => c !== id) };
  // Insert after the last shown column that comes before it in the canonical order.
  const order = LIBRARY_COLUMNS.map((c) => c.id);
  const rank = order.indexOf(id);
  let at = 0;
  p.columns.forEach((c, i) => {
    if (order.indexOf(c) < rank) at = i + 1;
  });
  const cols = [...p.columns];
  cols.splice(at, 0, id);
  return { ...p, columns: cols };
}

/** Moves `id` to sit before `before` (or to the end when `before` is null). */
export function moveColumn(p: LibraryViewPrefs, id: LibraryColumnId, before: LibraryColumnId | null): LibraryViewPrefs {
  if (id === before || !p.columns.includes(id)) return p;
  const rest = p.columns.filter((c) => c !== id);
  const at = before ? rest.indexOf(before) : -1;
  rest.splice(at < 0 ? rest.length : at, 0, id);
  return { ...p, columns: rest };
}
