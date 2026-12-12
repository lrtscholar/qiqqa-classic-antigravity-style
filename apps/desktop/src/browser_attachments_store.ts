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

/** Writes a record, and its file bytes when given. */
export async function putBrowserAttachment(rec: AttachmentRecord, bytes?: Uint8Array): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([META, FILES], 'readwrite');
  tx.objectStore(META).put(rec);
  if (bytes) tx.objectStore(FILES).put(bytes.slice(), rec.id);
  await done(tx);
}

export async function deleteBrowserAttachment(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([META, FILES], 'readwrite');
  tx.objectStore(META).delete(id);
  tx.objectStore(FILES).delete(id);
  await done(tx);
}

export async function loadBrowserAttachmentBytes(id: string): Promise<Uint8Array | null> {
  const db = await openDb();
  const v = await request(db.transaction(FILES, 'readonly').objectStore(FILES).get(id));
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return null;
}
