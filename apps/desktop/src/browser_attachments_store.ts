// Browser build: keeps extra attachments (records and file bytes) in this browser's IndexedDB,
// in a database of their own so the library's records database keeps its schema. The desktop
// app keeps attachments in SQLite and the content store instead.

import type { AttachmentRecord } from './attachments_core';

import { catalogKey } from './browser_catalog';
const DB_NAME = catalogKey('folio-studio-browser-attachments');
const META = 'meta';
const FILES = 'files';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('this browser has no IndexedDB storage'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB could not be opened'));
    req.onblocked = () => reject(new Error('another Folio Studio tab is upgrading the attachment store; close it and reload'));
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
    req.onerror = () => reject(req.error ?? new Error('the browser could not read its attachments'));
  });
}

function isRecord(v: unknown): v is AttachmentRecord {
  const r = v as Partial<AttachmentRecord> | null;
  return Boolean(r && typeof r.id === 'string' && typeof r.doc_id === 'string' && typeof r.kind === 'string');
}

export async function loadBrowserAttachments(): Promise<AttachmentRecord[]> {
  const db = await openDb();
  const all = await request(db.transaction(META, 'readonly').objectStore(META).getAll());
  return all.filter(isRecord);
}

const changed = () => new Error('Another window changed the attachment. Reload before trying again.');
const matches = (current: unknown, expected: AttachmentRecord) => JSON.stringify(current) === JSON.stringify(expected);

/** Compare the record the user actually saw before renaming, moving or removing
 * it. A stale inspector must never recreate a promoted attachment without bytes. */
export async function putBrowserAttachment(rec: AttachmentRecord, bytes?: Uint8Array, expected?: AttachmentRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([META, FILES], 'readwrite');
  const records = tx.objectStore(META);
  const current = records.get(rec.id);
  let failure: unknown;
  current.onsuccess = () => {
    try {
      if (expected ? !matches(current.result, expected) : current.result !== undefined) throw changed();
      records.put(rec);
      if (bytes) tx.objectStore(FILES).put(bytes.slice(), rec.id);
    } catch (error) {
      failure = error;
      tx.abort();
    }
  };
  try { await done(tx); } catch (error) { throw failure ?? error; }
}

export interface StoredAttachment {
  record: AttachmentRecord;
  bytes: Uint8Array;
}

function checkFile(value: unknown, expected: AttachmentRecord, bytes?: Uint8Array): Uint8Array {
  const data = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
  if (!(data instanceof Uint8Array) || !data.length || data.length !== expected.size_bytes) {
    throw new Error('The saved attachment is missing or incomplete.');
  }
  if (bytes && (data.length !== bytes.length || !data.every((b, i) => b === bytes[i]))) throw changed();
  return data;
}

/** This transaction commits the old primary as a separate file BEFORE the
 * catalog can replace it. The supplement stays intact through both writes. */
export async function preparePrimarySwap(source: AttachmentRecord, keep?: StoredAttachment): Promise<Uint8Array> {
  const db = await openDb();
  const tx = db.transaction([META, FILES], 'readwrite');
  const meta = tx.objectStore(META);
  const files = tx.objectStore(FILES);
  const current = meta.get(source.id);
  const file = files.get(source.id);
  let bytes: Uint8Array;
  let failure: unknown;
  file.onsuccess = () => {
    try {
      if (!matches(current.result, source)) throw changed();
      bytes = checkFile(file.result, source);
      if (keep) {
        meta.add(keep.record);
        files.add(keep.bytes, keep.record.id);
      }
    } catch (error) {
      failure = error;
      tx.abort();
    }
  };
  try { await done(tx); } catch (error) { throw failure ?? error; }
  return bytes!;
}

/** The final removal of a promoted supplement checks both copies. A competing
 * edit, missing file or failed transaction leaves the supplement intact. */
export async function deleteBrowserAttachment(expected: AttachmentRecord, bytes?: Uint8Array, keep?: StoredAttachment): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([META, FILES], 'readwrite');
  const meta = tx.objectStore(META);
  const files = tx.objectStore(FILES);
  const old = keep && meta.get(keep.record.id);
  const archived = keep && files.get(keep.record.id);
  const source = bytes && files.get(expected.id);
  const current = meta.get(expected.id);
  let failure: unknown;
  current.onsuccess = () => {
    try {
      if (!matches(current.result, expected) || (keep && !matches(old?.result, keep.record))) throw changed();
      if (keep) checkFile(archived?.result, keep.record, keep.bytes);
      if (bytes) checkFile(source?.result, expected, bytes);
      meta.delete(expected.id);
      files.delete(expected.id);
    } catch (error) {
      failure = error;
      tx.abort();
    }
  };
  try { await done(tx); } catch (error) { throw failure ?? error; }
}

export async function loadBrowserAttachmentBytes(id: string): Promise<Uint8Array | null> {
  const db = await openDb();
  const v = await request(db.transaction(FILES, 'readonly').objectStore(FILES).get(id));
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return null;
}
