// "Everything" quick search: finds papers whose full text holds the query.
//
// Desktop: the Rust full-text index (Tantivy, every PDF page) through `search_library_fulltext`,
// asked once typing pauses; a newer query cancels the answer of an older one. Browser build: the
// page text of PDFs kept in this browser, extracted with PDF.js only when the user asks ("Index
// PDF text") and kept in its own IndexedDB database.

import { invokeDesktopOrThrow, isTauriRuntime, mapNativeDocToRecord, type DocRecord, type NativeBootstrapPayload } from './bridge';
import { describeDesktopError } from './desktop_step';
import { loadStoredDocs, loadStoredPdf } from './browser_library_store';
import {
  foldForSearch,
  hitList,
  hitsByDoc,
  searchFoldedPages,
  toFullTextIndexQuery,
  indexQueryForDoc,
  staleIndexKeys,
  type FoldedPages,
  type FullTextHit,
  type IndexSearchHit,
} from './quick_search_core';

export type FullTextStatus = 'searching' | 'done' | 'error' | 'not-indexed';

export interface FullTextResult {
  query: string;
  libraryId: string;
  status: FullTextStatus;
  hits: Map<string, FullTextHit>;
  documents?: Map<string, DocRecord>;
  /** Plain words for the hint line (errors and the browser build's limit). */
  message: string;
}

const DEBOUNCE_MS = 320;
let current: FullTextResult | null = null;
let generation = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

/** The latest result for this query in the active library. */
export function fullTextResultFor(query: string, libraryId: string): FullTextResult | null {
  return current?.query === query.trim() && current.libraryId === libraryId ? current : null;
}

/** Adds search-only records without replacing the library's already-loaded copies. */
export function withFullTextDocuments(docs: DocRecord[], result: FullTextResult | null): DocRecord[] {
  if (!result?.documents?.size) return docs;
  const existing = new Set(docs.map((doc) => doc.id));
  return [...docs, ...[...result.documents.values()].filter((doc) => !existing.has(doc.id))];
}

/** Drops pending work (the mode changed or the box was cleared). */
export function cancelFullTextSearch(): void {
  generation++;
  if (timer) clearTimeout(timer);
  timer = null;
  current = null;
}

/**
 * Asks for full-text matches of `query` once typing pauses. `onUpdate` runs when the answer
 * arrives (and not at all if a newer query replaced this one).
 */
export function requestFullTextSearch(query: string, libraryId: string, onUpdate: () => void): void {
  const q = query.trim();
  if (!q) {
    cancelFullTextSearch();
    return;
  }
  if (fullTextResultFor(q, libraryId)) return;
  const gen = ++generation;
  if (timer) clearTimeout(timer);
  current = { query: q, libraryId, status: 'searching', hits: new Map(), message: '' };
  timer = setTimeout(() => {
    timer = null;
    void runSearch(q, libraryId).then((res) => {
      if (gen !== generation) return;
      current = { query: q, libraryId, ...res };
      onUpdate();
    });
  }, DEBOUNCE_MS);
}

async function runSearch(q: string, libraryId: string): Promise<Omit<FullTextResult, 'query' | 'libraryId'>> {
  if (isTauriRuntime()) {
    const indexQuery = toFullTextIndexQuery(q);
    if (!indexQuery) return { status: 'done', hits: new Map(), message: '' };
    try {
      const [passages, records] = await invokeDesktopOrThrow<[IndexSearchHit[], NativeBootstrapPayload['documents']]>('search_library_fulltext', { libraryId, query: indexQuery });
      const hits = hitsByDoc(passages);
      const documents = new Map<string, DocRecord>();
      for (const { document, tags } of records) {
        if (document.library_id === libraryId && hits.has(document.id)) {
          documents.set(document.id, mapNativeDocToRecord(document, tags));
        }
      }
      for (const id of hits.keys()) if (!documents.has(id)) hits.delete(id);
      return { status: 'done', hits, documents, message: '' };
    } catch (e) {
      return { status: 'error', hits: new Map(), message: `The full-text index could not be searched: ${describeDesktopError(e)}` };
    }
  }
  const index = await loadBrowserIndex();
  if (index.size === 0) {
    return {
      status: 'not-indexed',
      hits: new Map(),
      message: 'This browser has not indexed the text of your PDFs, so only fields, tags, annotations and OCR text are searched.',
    };
  }
  return { status: 'done', hits: searchFoldedPages(index, q), message: '' };
}

/** Full-text hits for the local API: desktop index chunks, or this browser's page text. */
export async function fullTextHitsForApi(q: string, libraryId: string, limit: number, docId?: string): Promise<FullTextHit[] | { error: string }> {
  if (isTauriRuntime()) {
    const base = toFullTextIndexQuery(q);
    if (!base) return [];
    const indexQuery = docId ? indexQueryForDoc(base, docId) : base;
    try {
      const hits = await invokeDesktopOrThrow<IndexSearchHit[]>('search_library_hybrid', { libraryId, query: indexQuery, limit });
      const list = hitList(hits ?? []);
      return docId ? list.filter((h) => h.docId === docId) : list;
    } catch (e) {
      return { error: `the full-text index could not be searched: ${describeDesktopError(e)}` };
    }
  }
  const index = await loadBrowserIndex();
  if (index.size === 0) return { error: 'this browser has not indexed the text of its PDFs (Library, search mode Everything, Index PDF text)' };
  if (docId) {
    const pages = index.get(docId);
    return pages ? [...searchFoldedPages(new Map([[docId, pages]]), q, limit).values()] : [];
  }
  return [...searchFoldedPages(index, q, limit).values()];
}

// ------------------------------------------------------------------------------------------
// Browser build: page text of stored PDFs.
// ------------------------------------------------------------------------------------------

const DB_NAME = 'folio-studio-fulltext';
const STORE = 'pages';
/** Pages read per PDF (very long books are indexed up to here). */
const MAX_PAGES = 400;

let dbPromise: Promise<IDBDatabase> | null = null;
let memoryIndex: Map<string, FoldedPages> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('this browser has no IndexedDB storage'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('the full-text store could not be opened'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

async function loadBrowserIndex(): Promise<Map<string, FoldedPages>> {
  if (memoryIndex) return memoryIndex;
  const out = new Map<string, FoldedPages>();
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return resolve();
        const v = cur.value as { pages?: unknown };
        if (Array.isArray(v?.pages)) out.set(String(cur.key), v.pages.map(String));
        cur.continue();
      };
      req.onerror = () => reject(req.error ?? new Error('the full-text store could not be read'));
    });
  } catch {
    // No IndexedDB (private mode or blocked): nothing is indexed, which the hint line explains.
  }
  memoryIndex = out;
  return out;
}

/** Papers whose PDF is kept in this browser, and how many of them are indexed. */
export async function browserIndexCoverage(docs: DocRecord[]): Promise<{ stored: number; indexed: number }> {
  const index = await loadBrowserIndex();
  const stored = docs.filter((d) => d.browserStoredPdf || (d.localPdfBytes?.byteLength ?? 0) > 0);
  return { stored: stored.length, indexed: stored.filter((d) => index.has(d.id)).length };
}

/** Reads the page text of one PDF with PDF.js (folded for searching). */
async function extractPages(doc: DocRecord): Promise<FoldedPages | null> {
  const bytes = doc.localPdfBytes && doc.localPdfBytes.byteLength > 0 ? doc.localPdfBytes : await loadStoredPdf(doc.id);
  if (!bytes) return null;
  const { loadPdfDocument } = await import('./pdf_reader');
  const handle = await loadPdfDocument(`fulltext:${doc.id}`, { data: bytes });
  const pages: FoldedPages = [];
  const n = Math.min(handle.numPages, MAX_PAGES);
  for (let p = 1; p <= n; p++) {
    const page = await handle.doc.getPage(p);
    const content = await page.getTextContent();
    const text = content.items.map((it) => ('str' in it ? it.str : '')).join(' ');
    pages.push(foldForSearch(text.replace(/\s+/g, ' ')));
  }
  return pages;
}

/**
 * Drops the page text of papers this browser no longer keeps (deleted, here or in another tab),
 * so their text is neither searched nor left taking space. `docs` are records held in memory
 * that may not be saved yet. Returns how many entries were removed.
 */
async function pruneBrowserIndex(index: Map<string, FoldedPages>, docs: DocRecord[]): Promise<number> {
  const { docs: stored } = await loadStoredDocs();
  const live = new Set<string>([...stored.map((d) => d.id), ...docs.map((d) => d.id)]);
  const stale = staleIndexKeys(index.keys(), live);
  if (!stale.length) return 0;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    for (const id of stale) tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('the old page text could not be removed'));
    tx.onabort = () => reject(tx.error ?? new Error('removing the old page text was cancelled'));
  });
  for (const id of stale) index.delete(id);
  cancelFullTextSearch();
  return stale.length;
}

/**
 * Extracts and saves the page text of every stored PDF not indexed yet, after removing the text
 * of papers that are gone. Reports progress, keeps going past a PDF that cannot be read, and
 * returns the counts.
 */
export async function buildBrowserFullTextIndex(
  docs: DocRecord[],
  onProgress: (done: number, total: number) => void
): Promise<{ indexed: number; failed: number; removed: number }> {
  const index = await loadBrowserIndex();
  const removed = await pruneBrowserIndex(index, docs);
  const todo = docs.filter((d) => (d.browserStoredPdf || (d.localPdfBytes?.byteLength ?? 0) > 0) && !index.has(d.id));
  const db = await openDb();
  let indexed = 0;
  let failed = 0;
  for (let i = 0; i < todo.length; i++) {
    onProgress(i, todo.length);
    try {
      const pages = await extractPages(todo[i]);
      if (!pages) {
        failed++;
        continue;
      }
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put({ pages, at: Date.now() }, todo[i].id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('the browser refused to save the page text'));
        tx.onabort = () => reject(tx.error ?? new Error('saving the page text was cancelled (storage may be full)'));
      });
      index.set(todo[i].id, pages);
      indexed++;
    } catch {
      // A damaged or password-protected PDF is skipped; the summary counts it as not indexed.
      failed++;
    }
  }
  onProgress(todo.length, todo.length);
  // Results and pending requests may have been computed without these pages.
  cancelFullTextSearch();
  return { indexed, failed, removed };
}
