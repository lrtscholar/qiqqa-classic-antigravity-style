// Browser build: keeps the user's own library records and PDFs in this browser's IndexedDB, so a
// reload or a new visit finds them again. The desktop app never uses this (its library lives in
// SQLite and the content store). Sample records are never written here.
//
// Records and PDF bytes live in separate object stores: records load at start-up, while a PDF is
// read only when it is opened, so a large library does not fill memory.

import type { DocRecord } from './bridge';

const DB_NAME = 'folio-studio-browser-library';
const DB_VERSION = 1;
const DOCS = 'docs';
const PDFS = 'pdfs';

export type StoredDoc = Omit<DocRecord, 'localPdfBytes'>;

let dbPromise: Promise<IDBDatabase> | null = null;

export function browserStorageAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (!browserStorageAvailable()) {
      reject(new Error('this browser has no IndexedDB storage'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DOCS)) db.createObjectStore(DOCS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(PDFS)) db.createObjectStore(PDFS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB could not be opened'));
    req.onblocked = () => reject(new Error('another Folio Studio tab is upgrading the browser library; close it and reload'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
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

/**
 * Writes the given records (and any PDF bytes not stored yet) and removes the records in
 * `deletedIds`. Records this tab never saw (added in another tab) are left alone. Returns the
 * ids whose PDFs were written in this call.
 */
export async function saveStoredDocs(docs: DocRecord[], deletedIds: string[] = []): Promise<string[]> {
  const db = await openDb();
  const tx = db.transaction([DOCS, PDFS], 'readwrite');
  const docStore = tx.objectStore(DOCS);
  const pdfStore = tx.objectStore(PDFS);
  const written: string[] = [];
  for (const d of docs) {
    const writePdf = Boolean(d.localPdfBytes && d.localPdfBytes.byteLength > 0 && !d.browserStoredPdf);
    if (writePdf) {
      pdfStore.put(d.localPdfBytes!.slice(), d.id);
      written.push(d.id);
    }
    docStore.put(toStoredDoc(d, writePdf));
  }
  for (const id of deletedIds) {
    docStore.delete(id);
    pdfStore.delete(id);
  }
  await done(tx);
  return written;
}

/** Deletes records and PDFs only if no candidate has already been restored by another tab. */
export async function purgeStoredTrash(ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  const db = await openDb();
  const tx = db.transaction([DOCS, PDFS], 'readwrite');
  const docs = tx.objectStore(DOCS);
  const pdfs = tx.objectStore(PDFS);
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
    };
  }
  try {
    await done(tx);
  } catch (error) {
    if (alreadyRestored) throw new Error('A paper is no longer in the saved trash. Reload to see the current library.');
    throw error;
  }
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
