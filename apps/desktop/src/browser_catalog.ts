// A browser tab belongs to exactly one library for its lifetime. The URL identifies
// that library, so another tab, an outstanding IndexedDB write or the Back button
// cannot redirect its writes to a different catalog. The original database and keys
// remain the default. Native libraries are owned by the desktop engine.
import { isTauriRuntime, type LibraryRecord } from './bridge';
import { asRecord, editSavedLocalRecord, loadLocalJson, reportLocalStoreProblem } from './local_store';

export const BROWSER_CATALOG_KEY = 'folio_browser_catalogs_v1';
const PARAM = 'folioLibrary';
const DEFAULT = 'default';
interface Directory {
  libraries: LibraryRecord[];
  hidden: string[];
}

function initialDirectory(): Directory {
  return {
    libraries: [{ id: DEFAULT, title: 'Research Library', description: 'Default portable Qiqqa vault', watch_folders: [], created_at_ms: 0 }],
    hidden: [],
  };
}

export function parseBrowserDirectory(raw: unknown): Directory | null {
  const value = asRecord(raw);
  if (!value || !Array.isArray(value.libraries) || !Array.isArray(value.hidden)) return null;
  const seen = new Set<string>();
  for (const input of value.libraries) {
    const lib = asRecord(input);
    if (!lib || typeof lib.id !== 'string' || !/^(default|(?:lib|bundle|intranet)-[a-z0-9-]{1,45})$/.test(lib.id)
      || seen.has(lib.id) || typeof lib.title !== 'string' || !lib.title.trim() || typeof lib.description !== 'string'
      || !Array.isArray(lib.watch_folders) || typeof lib.created_at_ms !== 'number') return null;
    seen.add(lib.id);
  }
  if (!seen.has(DEFAULT) || !value.hidden.every((id) => id !== DEFAULT && seen.has(id))) return null;
  return { libraries: value.libraries, hidden: value.hidden };
}

export function browserDirectory(): Directory {
  return loadLocalJson(BROWSER_CATALOG_KEY, 'the browser library list', parseBrowserDirectory, initialDirectory);
}

export function selectBrowserCatalog(query: string, libraries: LibraryRecord[]): string {
  const id = new URLSearchParams(query).get(PARAM);
  return libraries.find((l) => l.id === id)?.id ?? DEFAULT;
}

function currentBrowserCatalog() {
  if (typeof window === 'undefined' || isTauriRuntime() || !window.location?.search) return DEFAULT;
  return selectBrowserCatalog(window.location.search, browserDirectory().libraries);
}

export const browserCatalogId = currentBrowserCatalog();

export function catalogKey(base: string, id = browserCatalogId): string {
  return id === DEFAULT ? base : `${base}:${id}`;
}

export function browserCatalogUrl(current: string, id: string): string {
  const url = new URL(current);
  url.hash = '';
  if (id === DEFAULT) url.searchParams.delete(PARAM);
  else url.searchParams.set(PARAM, id);
  url.searchParams.set('openCatalog', '1');
  return url.toString();
}

export function catalogLibraries(dir = browserDirectory()): LibraryRecord[] {
  return dir.libraries.filter((lib) => !dir.hidden.includes(lib.id) || lib.id === browserCatalogId);
}

export function changeBrowserDirectory(edit: (dir: Directory) => boolean): boolean {
  let valid = false;
  const save = () => editSavedLocalRecord(BROWSER_CATALOG_KEY, 'the browser library list', (raw) => {
    const dir = !Object.keys(raw).length ? initialDirectory() : parseBrowserDirectory(raw);
    if (!dir || !edit(dir) || !parseBrowserDirectory(dir)) return false;
    valid = true;
    Object.assign(raw, dir);
    return true;
  }, { createIfMissing: true });
  const ok = save() && valid;
  if (!ok) reportLocalStoreProblem('Could not update the browser library list. Refresh and try again.');
  return ok;
}
