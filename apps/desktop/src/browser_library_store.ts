// Browser build: keeps the user's own library records and PDFs in this browser's IndexedDB, so a
// reload or a new visit finds them again. The desktop app never uses this (its library lives in
// SQLite and the content store). Sample records are never written here.
//
// Records and PDF bytes live in separate object stores: records load at start-up, while a PDF is
// read only when it is opened, so a large library does not fill memory.

import type { DocRecord } from './bridge';
import { browserCatalogId, catalogKey } from './browser_catalog';

const DB_NAME = 'folio-studio-browser-library';
const DB_VERSION = 2;
const DOCS = 'docs';
const PDFS = 'pdfs';
const PURGES = 'purges';

export interface BrowserPurgeCleanup {
  id: string;
  revision: number;
}

interface StoredPurge extends BrowserPurgeCleanup {
  pending: boolean;
}

export type StoredDoc = Omit<DocRecord, 'localPdfBytes'>;

const databases = new Map<string, Promise<IDBDatabase>>();

export function browserStorageAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(id = browserCatalogId): Promise<IDBDatabase> {
  const existing = databases.get(id);
  if (existing) return existing;
  const dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (!browserStorageAvailable()) {
      reject(new Error('this browser has no IndexedDB storage'));
      return;
    }
    const req = indexedDB.open(catalogKey(DB_NAME, id), DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DOCS)) db.createObjectStore(DOCS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(PDFS)) db.createObjectStore(PDFS);
      if (!db.objectStoreNames.contains(PURGES)) db.createObjectStore(PURGES, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        databases.delete(id);
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB could not be opened'));
    req.onblocked = () => reject(new Error('another Folio Studio tab is upgrading the browser library; close it and reload'));
  });
  databases.set(id, dbPromise);
  dbPromise.catch(() => {
    databases.delete(id);
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('the browser refused to save'));
    tx.onabort = () => reject(tx.error ?? new Error('the save was cancelled (storage may be full)'));
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('the browser could not read its library'));
  });
}

/** A record as stored: no in-memory PDF bytes, and a flag saying whether its PDF is stored. */
export function toStoredDoc(d: DocRecord, pdfStored: boolean): StoredDoc {
  const { localPdfBytes: _bytes, ...rest } = d;
  return { ...rest, browserStoredPdf: pdfStored || Boolean(d.browserStoredPdf) };
}

/** Basic shape check, so a damaged entry is skipped instead of breaking the library. */
export function isStoredDoc(v: unknown): v is StoredDoc {
  const d = v as Partial<StoredDoc> | null;
  return Boolean(d && typeof d.id === 'string' && typeof d.title === 'string' && typeof d.doc_kind === 'string' && Array.isArray(d.tags));
}

/** Puts stored records ahead of the samples, skipping any id already in memory. */
export function mergeRestoredDocs(current: DocRecord[], stored: DocRecord[]): DocRecord[] {
  const have = new Set(current.map((d) => d.id));
  const fresh = stored.filter((d) => !have.has(d.id));
  return [...fresh, ...current];
}

export async function loadStoredDocs(): Promise<{ docs: StoredDoc[]; skipped: number }> {
  const db = await openDb();
  const all = await request(db.transaction(DOCS, 'readonly').objectStore(DOCS).getAll());
  const docs = all.filter(isStoredDoc);
  return { docs, skipped: all.length - docs.length };
}

/** Writes the document and any new PDF bytes, returning whether this write stored a PDF. */
function storeDocument(doc: DocRecord, docs: IDBObjectStore, pdfs: IDBObjectStore): boolean {
  const writePdf = Boolean(doc.localPdfBytes && doc.localPdfBytes.byteLength > 0 && !doc.browserStoredPdf);
  if (writePdf) pdfs.put(doc.localPdfBytes!.slice(), doc.id);
  docs.put(toStoredDoc(doc, writePdf));
  return writePdf;
}

/** Saves the local library snapshot while respecting IDs permanently deleted by another tab. */
export async function saveStoredDocs(
  docs: DocRecord[], deletedIds: string[] = [], catalogId = browserCatalogId,
): Promise<{ written: string[]; purged: string[] }> {
  const db = await openDb(catalogId);
  const tx = db.transaction([DOCS, PDFS, PURGES], 'readwrite');
  const docStore = tx.objectStore(DOCS);
  const pdfStore = tx.objectStore(PDFS);
  const written: string[] = [];
  const purged: string[] = [];
  const purges = tx.objectStore(PURGES);
  const ids = purges.getAll();
  ids.onsuccess = () => {
    const retired = new Map<string, StoredPurge>(ids.result.map((row: StoredPurge) => [row.id, row]));
    for (const doc of docs) {
      const prior = retired.get(doc.id);
      if (prior) {
        purged.push(doc.id);
        // A stale tab can have written extra details separately before saving the record.
        purges.put({ id: doc.id, pending: true, revision: (prior.revision ?? 0) + 1 } satisfies StoredPurge);
      } else if (storeDocument(doc, docStore, pdfStore)) {
        written.push(doc.id);
      }
    }
    for (const id of deletedIds) {
      docStore.delete(id);
      pdfStore.delete(id);
    }
  };
  await done(tx);
  return { written, purged };
}

/** Deletes records and PDFs only if no candidate has already been restored by another tab. */
export async function purgeStoredTrash(ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  const db = await openDb();
  const tx = db.transaction([DOCS, PDFS, PURGES], 'readwrite');
  const docs = tx.objectStore(DOCS);
  const pdfs = tx.objectStore(PDFS);
  const purges = tx.objectStore(PURGES);
  let alreadyRestored = false;
  for (const id of ids) {
    const get = docs.get(id);
    get.onsuccess = () => {
      if (get.result && typeof get.result.trashed_at_ms !== 'number') {
        alreadyRestored = true;
        tx.abort();
        return;
      }
      docs.delete(id);
      pdfs.delete(id);
      const prior = purges.get(id);
      prior.onsuccess = () => {
        if (!prior.result) purges.put({ id, pending: true, revision: 0 } satisfies StoredPurge);
      };
    };
  }
  try {
    await done(tx);
  } catch (error) {
    if (alreadyRestored) throw new Error('A paper is no longer in the saved trash. Reload to see the current library.');
    throw error;
  }
}

/** Commits moves into and out of Trash without writing retired IDs or unrelated records. */
export async function setStoredTrashState(
  docs: readonly DocRecord[],
  deletedAtMs: number | null,
): Promise<{ changedDocs: DocRecord[]; purged: string[] }> {
  const db = await openDb();
  const tx = db.transaction([DOCS, PDFS, PURGES], 'readwrite');
  const docStore = tx.objectStore(DOCS);
  const pdfStore = tx.objectStore(PDFS);
  const purges = tx.objectStore(PURGES);
  const changedDocs: DocRecord[] = [];
  const purged: string[] = [];
  for (const doc of docs) {
    const check = purges.getKey(doc.id);
    check.onsuccess = () => {
      if (check.result !== undefined) {
        purged.push(doc.id);
        return;
      }
      const get = docStore.get(doc.id);
      get.onsuccess = () => {
        const { trashed_at_ms: prior, ...next } = isStoredDoc(get.result) ? get.result : doc;
        const updated = deletedAtMs === null ? next : { ...next, trashed_at_ms: prior ?? deletedAtMs };
        if (storeDocument(updated, docStore, pdfStore)) updated.browserStoredPdf = true;
        changedDocs.push(updated);
      };
    };
  }
  await done(tx);
  return { changedDocs, purged };
}

/** Related asset cleanup can resume after the browser closes or the process exits. */
export async function pendingBrowserPurges(ids?: readonly string[]): Promise<BrowserPurgeCleanup[]> {
  const db = await openDb();
  const wanted = ids && new Set(ids);
  const rows: StoredPurge[] = await request(db.transaction(PURGES, 'readonly').objectStore(PURGES).getAll());
  return rows
    .filter((row) => row.pending && (!wanted || wanted.has(row.id)))
    .map(({ id, revision }) => ({ id, revision: revision ?? 0 }));
}

/** Clears only the work this cleanup saw; another tab may have scheduled newer work. */
export async function completeBrowserPurges(work: readonly BrowserPurgeCleanup[]): Promise<boolean> {
  const db = await openDb();
  const tx = db.transaction(PURGES, 'readwrite');
  const purges = tx.objectStore(PURGES);
  let newerWork = false;
  for (const { id, revision } of work) {
    const get = purges.get(id);
    get.onsuccess = () => {
      const marker: StoredPurge | undefined = get.result;
      if (!marker?.pending) return;
      if ((marker.revision ?? 0) === revision) {
        purges.put({ id, pending: false, revision } satisfies StoredPurge);
      } else {
        newerWork = true;
      }
    };
  }
  await done(tx);
  return !newerWork;
}

export async function loadStoredPdf(docId: string): Promise<Uint8Array | null> {
  const db = await openDb();
  const v = await request(db.transaction(PDFS, 'readonly').objectStore(PDFS).get(docId));
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return null;
}

/** For a browser-stored record, loads its PDF into memory once; true when bytes are ready. */
export type PdfBytesResult = { ok: true } | { ok: false; missing: boolean; reason: string };

/** Loads the record's PDF from this browser; says whether it is gone or could not be read. */
/**
 * The records a save from this tab may delete: ones it loaded or saved earlier (`known`) that it
 * no longer holds. Records another tab added, which this tab never saw, are never deleted.
 */
export function idsDeletedByThisTab(known: Iterable<string>, current: Set<string>): string[] {
  return [...known].filter((id) => !current.has(id));
}

export async function ensureBrowserPdfBytes(doc: DocRecord): Promise<PdfBytesResult> {
  if (doc.localPdfBytes && doc.localPdfBytes.byteLength > 0) return { ok: true };
  if (!doc.browserStoredPdf) return { ok: false, missing: true, reason: 'no PDF is saved for this record' };
  try {
    const bytes = await loadStoredPdf(doc.id);
    if (!bytes) return { ok: false, missing: true, reason: 'the saved PDF is no longer in this browser' };
    doc.localPdfBytes = bytes;
    return { ok: true };
  } catch (err) {
    return { ok: false, missing: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/** Asks the browser not to evict this site's storage under pressure. True if granted. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    // Some browsers throw here in private windows: report "not granted", which makes the caller
    // tell the user to export a backup. Nothing else depends on it.
    return false;
  }
}

export async function browserStorageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e && typeof e.usage === 'number' && typeof e.quota === 'number' ? { usage: e.usage, quota: e.quota } : null;
  } catch {
    // The estimate is informational only (shown as "unknown"); a failure changes no data.
    return null;
  }
}
