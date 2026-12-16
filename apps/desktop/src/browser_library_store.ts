// Browser build: keeps the user's own library records and PDFs in this browser's IndexedDB, so a
// reload or a new visit finds them again. The desktop app never uses this (its library lives in
// SQLite and the content store). Sample records are never written here.
//
// Records and PDF bytes live in separate object stores: records load at start-up, while a PDF is
// read only when it is opened, so a large library does not fill memory.

import type { DocRecord } from './bridge';
import { browserCatalogId, catalogKey } from './browser_catalog';
import { asRecord } from './local_store';
import { newId } from './new_id';
import { activePdfId, identifyPdf, NO_PDF, validPdfId } from './pdf_file_details';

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
  const { localPdfBytes: _bytes, browserStoredPdf, ...rest } = d;
  return { ...rest, browserStoredPdf: pdfStored || Boolean(browserStoredPdf) };
}

/** Compare saved metadata, including nested fields, without reading cached PDF content. */
export function storedVersion(doc: DocRecord): string {
  return JSON.stringify(toStoredDoc(doc, false));
}

function needsPdfWrite(doc: DocRecord): boolean {
  return Boolean(doc.localPdfBytes?.byteLength && !doc.browserStoredPdf);
}

export function hasStoredChanges(docs: readonly DocRecord[], baseline: ReadonlyMap<string, string>): boolean {
  return docs.length !== baseline.size || docs.some((doc) =>
    needsPdfWrite(doc) || storedVersion(doc) !== baseline.get(doc.id));
}

/** Freeze the metadata to be written before awaiting IndexedDB. A later edit stays dirty. */
export function changedStoredDocs(docs: readonly DocRecord[], baseline: ReadonlyMap<string, string>): DocRecord[] {
  const pending: DocRecord[] = [];
  for (const doc of docs) {
    const writePdf = needsPdfWrite(doc);
    if (!writePdf && storedVersion(doc) === baseline.get(doc.id)) continue;
    const snapshot: DocRecord = structuredClone(toStoredDoc(doc, false));
    if (writePdf) snapshot.localPdfBytes = doc.localPdfBytes;
    pending.push(snapshot);
  }
  return pending;
}

/** Basic shape check, so a damaged entry is skipped instead of breaking the library. */
export function isStoredDoc(v: unknown): v is StoredDoc {
  const d = v as Partial<StoredDoc> | null;
  return Boolean(d && typeof d.id === 'string' && typeof d.title === 'string' && typeof d.doc_kind === 'string' && Array.isArray(d.tags)
    && (d.browserPdfId === undefined || validPdfId(d.browserPdfId)));
}

/** Puts stored records ahead of the samples, skipping any id already in memory. */
export function mergeRestoredDocs(current: DocRecord[], stored: DocRecord[]): DocRecord[] {
  const have = new Set(current.map((d) => d.id));
  const fresh = stored.filter((d) => !have.has(d.id));
  return [...fresh, ...current];
}

/**
 * A known ID can carry newer metadata. Adopt it only when this tab has no pending edit.
 * A missing local row with a baseline is a pending deletion, not a new remote addition.
 * Keep the last acknowledged version on conflicts so a later write cannot overwrite the peer.
 */
export function mergeBrowserUpdate(
  current: readonly DocRecord[],
  stored: readonly StoredDoc[],
  baseline: ReadonlyMap<string, string>,
  deleted: ReadonlySet<string>,
  complete: boolean,
): { docs: DocRecord[]; baseline: Map<string, string> } {
  const remote = new Map(stored.map((doc) => [doc.id, doc]));
  const next = new Map(baseline);
  const retained: DocRecord[] = [];
  for (const local of current) {
    const { id } = local;
    const saved = remote.get(id);
    if (!saved) {
      // A damaged row is skipped on read. Only infer a deletion from a complete snapshot.
      if (!baseline.has(id) || (!complete && !deleted.has(id))) retained.push(local);
      continue;
    }
    remote.delete(id);
    const before = baseline.get(id);
    const localVersion = storedVersion(local);
    const savedVersion = storedVersion(saved);
    if (needsPdfWrite(local) || (localVersion !== before && localVersion !== savedVersion)) {
      // A local metadata draft cannot retain a superseded PDF. Keep its original
      // write precondition so the next save still detects the competing edit.
      if (!needsPdfWrite(local) && saved.browserStoredPdf && saved.browserPdfRevision !== local.browserPdfRevision) {
        const { localPdfBytes: _oldPdf, ...draft } = local;
        retained.push({ ...draft, browserStoredPdf: true, browserPdfRevision: saved.browserPdfRevision,
          browserPdfName: saved.browserPdfName, browserPdfId: saved.browserPdfId, doc_kind: saved.doc_kind,
          portals: saved.portals, browserPortalFiles: saved.browserPortalFiles,
          page_or_spine_cnt: saved.page_or_spine_cnt, ocr_status: saved.ocr_status, content_blake3: saved.content_blake3 });
        continue;
      }
      // A move keeps its place in the live/trash lists even while a local draft awaits resolution.
      if (local.trashed_at_ms !== saved.trashed_at_ms) {
        const { trashed_at_ms: _old, ...rest } = local;
        retained.push(saved.trashed_at_ms === undefined ? rest : { ...rest, trashed_at_ms: saved.trashed_at_ms });
        // Rebase only a pure move, never an unrelated metadata edit made in the other tab.
        if (storedVersion({ ...saved, trashed_at_ms: local.trashed_at_ms }) === before) next.set(id, savedVersion);
      } else retained.push(local);
      continue;
    }
    next.set(id, savedVersion);
    if (localVersion === savedVersion) retained.push(local);
    else if (local.browserStoredPdf && saved.browserStoredPdf && local.localPdfBytes &&
      local.browserPdfRevision === saved.browserPdfRevision && local.content_blake3 === saved.content_blake3
      && (local.browserPdfRevision || local.content_blake3)) {
      retained.push({ ...saved, localPdfBytes: local.localPdfBytes });
    } else retained.push(saved);
  }
  const added: DocRecord[] = [];
  for (const [id, doc] of remote) {
    if (baseline.has(id)) continue;
    added.push(doc);
    next.set(id, storedVersion(doc));
  }
  const existing = new Set(stored.map((doc) => doc.id));
  for (const id of baseline.keys()) {
    if ((complete || deleted.has(id)) && !existing.has(id)) next.delete(id);
  }
  return { docs: [...added, ...retained], baseline: next };
}

/** Check references once their project writer is ready. A suspended window
 * can miss both a trash notification and a subsequent permanent deletion. */
export async function storedSourcesAvailable(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const db = await openDb();
  const docs = db.transaction(DOCS, 'readonly').objectStore(DOCS);
  const available = await Promise.all(ids.map(async (id) => {
    const doc = await request(docs.get(id));
    return isStoredDoc(doc) && typeof doc.trashed_at_ms !== 'number';
  }));
  return available.every(Boolean);
}

/** Check only referenced records. Run the callback before the readonly
 * transaction releases the rows, so an already queued deletion cannot slip
 * between the check and a user-initiated handoff. No PDF bytes are loaded. */
export async function withStoredSources(
  expected: ReadonlyMap<string, string | undefined>, accept: () => boolean,
): Promise<boolean> {
  if (!expected.size) return accept();
  const db = await openDb();
  const tx = db.transaction(DOCS, 'readonly');
  const docs = tx.objectStore(DOCS);
  let valid = true;
  let remaining = expected.size;
  let accepted = false;
  for (const [id, version] of expected) {
    const row = docs.get(id);
    row.onsuccess = () => {
      try {
        const record: unknown = row.result;
        if (record !== undefined && !isStoredDoc(record)) valid = false;
        const saved = isStoredDoc(record) && typeof record.trashed_at_ms !== 'number'
          ? storedVersion(record) : undefined;
        if (saved !== version) valid = false;
        if (!--remaining && valid) accepted = accept();
      } catch { tx.abort(); }
    };
  }
  await done(tx);
  return accepted;
}

export async function loadStoredDocs(): Promise<{ docs: StoredDoc[]; skipped: number }> {
  const db = await openDb();
  const all = await request(db.transaction(DOCS, 'readonly').objectStore(DOCS).getAll());
  const docs = all.filter(isStoredDoc);
  return { docs, skipped: all.length - docs.length };
}

/** Capture other saved state synchronously while this read transaction still
 * excludes catalog writers. A partial library is never a successful backup. */
export async function withStoredSnapshot<T>(capture: (docs: StoredDoc[]) => T): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(DOCS, 'readonly');
  const rows = tx.objectStore(DOCS).getAll();
  let snapshot: T;
  let failure: unknown;
  rows.onsuccess = () => {
    try {
      if (!rows.result.every(isStoredDoc)) throw new Error('The saved library contains an unreadable paper.');
      snapshot = capture(rows.result);
    } catch (error) {
      failure = error;
      tx.abort();
    }
  };
  try {
    await done(tx);
  } catch (error) {
    throw failure ?? error;
  }
  return snapshot!;
}

/** An ID can also appear in a different catalog or in an independently edited
 * copy of a file. Refuse ambiguous matches before restoring its annotations. */
export function missingBackupRows(
  incoming: readonly DocRecord[], current: readonly StoredDoc[], retired: ReadonlySet<string> = new Set(),
): DocRecord[] {
  const stored = new Map(current.map((doc) => [doc.id, doc]));
  const seen = new Set<string>();
  const missing: DocRecord[] = [];
  const different = (a: string | number | null, b: string | number | null) =>
    a && b && String(a).trim().toLowerCase() !== String(b).trim().toLowerCase();
  for (const doc of incoming) {
    if (seen.has(doc.id)) throw new Error('This backup repeats a paper identifier.');
    seen.add(doc.id);
    const row = stored.get(doc.id);
    if (retired.has(doc.id) || row?.trashed_at_ms != null) {
      throw new Error('A paper in this backup has been deleted. Recover the references in a separate browser library.');
    }
    if (!row) missing.push(doc);
    else if (row.title.trim() !== doc.title.trim() || different(doc.doi, row.doi)
      || different(doc.authors_display, row.authors_display) || different(doc.year, row.year)) {
      throw new Error('A different paper already uses a backup identifier. Recover the references in a separate browser library.');
    }
  }
  return missing;
}

type PortalFiles = NonNullable<DocRecord['browserPortalFiles']>;
type Pin = DocRecord['portals'][number];

/** Only the private browser snapshot can carry pins. Validate both the
 * grouping and each pin, and never copy credentials, URLs or file paths
 * from unrelated properties on an imported record. */
function readPinFiles(raw: unknown, legacy = false): PortalFiles {
  const files = asRecord(raw);
  const invalid = () => new Error('A portal pin has an invalid PDF, page or description. Check the backup and try again.');
  if (!files) throw invalid();
  const result: PortalFiles = Object.create(null);
  const ids = new Set<string>();
  const page = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 10_000_000;
  for (const [file, list] of Object.entries(files)) {
    if (!validPdfId(file) || file === NO_PDF || !Array.isArray(list)) throw invalid();
    for (const item of list) {
      const pin = asRecord(item);
      if (!pin || typeof pin.id !== 'string' || !pin.id.trim() || ids.has(pin.id) ||
          (pin.pdfId !== file && !(legacy && pin.pdfId === undefined)) ||
          typeof pin.label !== 'string' || !pin.label.trim() || typeof pin.caption !== 'string' ||
          typeof pin.target !== 'string' || !page(pin.page) ||
          (pin.sourcePage !== undefined && !page(pin.sourcePage)) ||
          (pin.formula !== undefined && typeof pin.formula !== 'string')) throw invalid();
      ids.add(pin.id);
      (result[file] ??= []).push({
        id: pin.id, pdfId: file, label: pin.label, caption: pin.caption, target: pin.target, page: pin.page,
        ...(pin.sourcePage !== undefined && { sourcePage: pin.sourcePage }),
        ...(pin.formula !== undefined && { formula: pin.formula }),
      });
    }
  }
  return result;
}

function pinsForDoc(doc: StoredDoc): PortalFiles {
  if ((doc.browserPortalFiles !== undefined && !asRecord(doc.browserPortalFiles)) ||
      (doc.portals !== undefined && !Array.isArray(doc.portals))) throw new Error('The saved portal pins are unreadable.');
  const files = { ...doc.browserPortalFiles };
  if (doc.portals?.length) {
    const file = activePdfId(doc);
    if (!doc.browserStoredPdf || !file || !validPdfId(file)) throw new Error('A pinned portal has no saved PDF.');
    files[file] = [...doc.portals, ...(files[file] ?? [])];
  }
  return readPinFiles(files, true);
}

export function backupBrowserPins(docs: readonly StoredDoc[]) {
  const records: Record<string, PortalFiles> = Object.create(null);
  for (const doc of docs) {
    const files = pinsForDoc(doc);
    if (Object.keys(files).length) records[doc.id] = files;
  }
  return records;
}

/** Recovered references have no primary file. Keep pins offline until the
 * user attaches the matching bytes, even after another backup and restore. */
export function recoverBrowserPins(docs: DocRecord[], raw: unknown) {
  if (raw === undefined) return;
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  const records = asRecord(raw);
  if (!records) throw new Error('This backup has unreadable portal pins.');
  for (const [id, files] of Object.entries(records)) {
    const doc = byId.get(id);
    if (!doc) throw new Error('A portal pin belongs to a paper missing from this backup.');
    doc.browserPortalFiles = readPinFiles(files);
  }
}

/** Preserve local pins added since export. A reused ID with different
 * content is a conflict, even if it moved to a different PDF. */
export function mergeRestoredPins(doc: StoredDoc, incoming: PortalFiles): StoredDoc {
  const files = pinsForDoc(doc);
  const originals = new Map<string, Pin>(Object.values(files).flat().map((pin) => [pin.id, pin]));
  let changed = false;
  for (const [file, list] of Object.entries(readPinFiles(incoming))) {
    for (const pin of list) {
      const existing = originals.get(pin.id);
      if (existing) {
        if (JSON.stringify(existing) !== JSON.stringify(pin)) {
          throw new Error('A saved portal pin differs from the backup. Your current pins were left unchanged.');
        }
        continue;
      }
      (files[file] ??= []).push(pin);
      changed = true;
    }
  }
  if (!changed) return doc;
  const active = activePdfId(doc);
  const portals = active ? files[active] ?? [] : [];
  if (active) delete files[active];
  return { ...doc, portals, browserPortalFiles: Object.keys(files).length ? files : undefined };
}

/** Read the destination, check collisions and insert new references in one
 * transaction. The synchronous suite write may still abort the inserts. */
export async function restoreStoredReferences(
  catalogId: string, incoming: readonly DocRecord[], validate: () => void, apply: () => void,
): Promise<void> {
  const db = await openDb(catalogId);
  const tx = db.transaction([DOCS, PURGES], 'readwrite');
  const docs = tx.objectStore(DOCS);
  const current = docs.getAll();
  const retired = tx.objectStore(PURGES).getAllKeys();
  let failure: unknown;
  const abort = (error: unknown) => {
    failure = error;
    tx.abort();
  };
  const finish = () => {
    try { apply(); }
    catch (error) { abort(error); }
  };
  retired.onsuccess = () => {
    try {
      validate();
      if (!current.result.every(isStoredDoc)) throw new Error('The destination contains an unreadable paper.');
      const fresh = missingBackupRows(incoming, current.result, new Set(retired.result.map(String)));
      // Retain the live row, PDF pointer and trash state. Only add missing
      // pins after validating the paper and checking the latest file.
      let last: IDBRequest | undefined;
      for (const doc of fresh) last = docs.add(toStoredDoc(doc, false));
      const stored = new Map<string, StoredDoc>(current.result.map((doc: StoredDoc) => [doc.id, doc]));
      for (const doc of incoming) {
        const prior = stored.get(doc.id);
        if (!prior || !doc.browserPortalFiles) continue;
        const merged = mergeRestoredPins(prior, doc.browserPortalFiles);
        if (merged !== prior) last = docs.put(merged);
      }
      // A failed insert never exposes replacements for the user's other suites.
      if (last) last.onsuccess = finish;
      else finish();
    } catch (error) {
      abort(error);
    }
  };
  try {
    await done(tx);
  } catch (error) {
    throw failure ?? error;
  }
}

/** Writes the document and any new PDF bytes, returning whether this write stored a PDF. */
function storeDocument(doc: DocRecord, docs: IDBObjectStore, pdfs: IDBObjectStore): boolean {
  const writePdf = needsPdfWrite(doc);
  if (writePdf) {
    pdfs.put(doc.localPdfBytes!.slice(), doc.id);
    doc.browserPdfRevision = newId('pdf');
  }
  docs.put(toStoredDoc(doc, writePdf));
  return writePdf;
}

function pdfBytes(raw: unknown): Uint8Array | undefined {
  const bytes = raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw;
  return bytes instanceof Uint8Array && bytes.length ? bytes : undefined;
}

/** Read the committed primary directly. Never substitute Reader cache bytes or
 * treat a missing file on a PDF record as an empty reference. */
export async function readPrimaryForSwap(doc: DocRecord): Promise<Uint8Array | undefined> {
  const expected = storedVersion(doc);
  const db = await openDb();
  const tx = db.transaction([DOCS, PDFS], 'readonly');
  const [row, raw] = await Promise.all([request(tx.objectStore(DOCS).get(doc.id)), request(tx.objectStore(PDFS).get(doc.id))]);
  if (!isStoredDoc(row) || row.trashed_at_ms != null || storedVersion(row) !== expected) {
    throw new Error('The saved paper changed. Reopen it before replacing its file.');
  }
  if (row.doc_kind === 'vanilla' && !row.browserStoredPdf && raw === undefined) return;
  if (row.doc_kind !== 'pdf' || !row.browserStoredPdf || !pdfBytes(raw)) {
    throw new Error('The original primary file could not be read. Both files were left in place.');
  }
  return pdfBytes(raw);
}

/** Switch the visible list in the same transaction as the bytes. Older
 * untagged pins follow the file that was open when they were first archived. */
export function selectBrowserPortals(doc: StoredDoc, fileId: string) {
  if (!validPdfId(fileId) || fileId === NO_PDF) throw new Error('The attachment has an invalid file identifier.');
  const previous = activePdfId(doc) ?? NO_PDF;
  if (previous === fileId) return { portals: doc.portals, browserPortalFiles: doc.browserPortalFiles };
  const files = { ...doc.browserPortalFiles };
  if (doc.portals?.length) files[previous] = doc.portals;
  const portals = Object.hasOwn(files, fileId) ? files[fileId] : [];
  if (Object.hasOwn(files, fileId)) readPinFiles({ [fileId]: portals }, true);
  delete files[fileId];
  return { portals, browserPortalFiles: Object.keys(files).length ? files : undefined };
}

/** Only exchange the exact file already copied into durable attachment storage.
 * The metadata, new revision and bytes commit together or all stay unchanged. */
export async function replaceStoredPrimary(
  doc: DocRecord, original: Uint8Array | undefined, bytes: Uint8Array, fileName: string, fileId: string, validate: () => void,
): Promise<DocRecord> {
  if (!validPdfId(fileId)) throw new Error('The attachment has an invalid file identifier.');
  const db = await openDb();
  const tx = db.transaction([DOCS, PDFS, PURGES], 'readwrite');
  const docs = tx.objectStore(DOCS);
  const pdfs = tx.objectStore(PDFS);
  const read = docs.get(doc.id);
  const previous = pdfs.get(doc.id);
  const retired = tx.objectStore(PURGES).getKey(doc.id);
  let failure: unknown;
  let next: DocRecord;
  retired.onsuccess = () => {
    try {
      validate();
      const current = pdfBytes(previous.result);
      const unchanged = original
        ? current?.length === original.length && original.every((byte, i) => byte === current[i])
        : previous.result === undefined;
      if (!unchanged || !bytes.length || !isStoredDoc(read.result) || retired.result !== undefined
        || read.result.trashed_at_ms != null || storedVersion(read.result) !== storedVersion(doc)) {
        throw new Error('The paper or its primary file changed. Reload before trying again.');
      }
      next = { ...read.result, ...selectBrowserPortals(read.result, fileId),
        doc_kind: 'pdf', browserStoredPdf: false, browserPdfName: fileName, browserPdfId: fileId,
        content_blake3: null, localPdfBytes: bytes, page_or_spine_cnt: 1, ocr_status: 'none' };
      storeDocument(next, docs, pdfs);
      next.browserStoredPdf = true;
    } catch (error) {
      failure = error;
      tx.abort();
    }
  };
  try { await done(tx); } catch (error) { throw failure ?? error; }
  return next!;
}

/** Attachment cleanup can fail after the catalog commit. Undo only our exact
 * promotion. Never overwrite a newer primary or a later metadata edit. */
export async function undoStoredPrimary(
  previous: DocRecord, original: Uint8Array | undefined, promoted: DocRecord,
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([DOCS, PDFS], 'readwrite');
  const docs = tx.objectStore(DOCS);
  const pdfs = tx.objectStore(PDFS);
  const current = docs.get(promoted.id);
  const file = pdfs.get(promoted.id);
  let failure: unknown;
  file.onsuccess = () => {
    try {
      const bytes = pdfBytes(file.result);
      if (!isStoredDoc(current.result) || storedVersion(current.result) !== storedVersion(promoted)
        || !bytes || bytes.length !== promoted.localPdfBytes?.length
        || !bytes.every((byte, i) => byte === promoted.localPdfBytes![i])) {
        throw new Error('The primary file changed again.');
      }
      docs.put(toStoredDoc(previous, false));
      if (original) pdfs.put(original, previous.id);
      else pdfs.delete(previous.id);
    } catch (error) {
      failure = error;
      tx.abort();
    }
  };
  try { await done(tx); } catch (error) { throw failure ?? error; }
}

/** Compare and write only this tab's edits in a single transaction. An omitted baseline is insert-only. */
export async function saveStoredDocs(
  docs: DocRecord[], deletedIds: string[] = [], catalogId = browserCatalogId,
  baseline: ReadonlyMap<string, string> = new Map(),
): Promise<{ written: string[]; purged: string[] }> {
  for (const doc of docs) if (needsPdfWrite(doc)) {
    const fileId = await identifyPdf(doc.localPdfBytes!);
    if (doc.browserPortalFiles) Object.assign(doc, selectBrowserPortals(doc, fileId));
    doc.browserPdfId = fileId;
  }
  const db = await openDb(catalogId);
  const tx = db.transaction([DOCS, PDFS, PURGES], 'readwrite');
  const docStore = tx.objectStore(DOCS);
  const pdfStore = tx.objectStore(PDFS);
  const written: string[] = [];
  const purged: string[] = [];
  const purges = tx.objectStore(PURGES);
  let conflict = false;
  const compareAndWrite = (id: string, doc?: DocRecord) => {
    const get = docStore.get(id);
    get.onsuccess = () => {
      const current: unknown = get.result;
      if (!doc && current === undefined) return;
      const prior = isStoredDoc(current) ? storedVersion(current) : undefined;
      if (doc && !needsPdfWrite(doc) && prior === storedVersion(doc)) return;
      if (prior !== baseline.get(id) || (current !== undefined && prior === undefined)) {
        conflict = true;
        tx.abort();
        return;
      }
      if (!doc) {
        docStore.delete(id);
        pdfStore.delete(id);
      } else if (storeDocument(doc, docStore, pdfStore)) {
        written.push(id);
      }
    };
  };
  const ids = purges.getAll();
  ids.onsuccess = () => {
    const retired = new Map<string, StoredPurge>(ids.result.map((row: StoredPurge) => [row.id, row]));
    const changed = new Set(docs.map((d) => d.id));
    for (const [id, prior] of retired) {
      if (!baseline.has(id) && !changed.has(id)) continue;
      purged.push(id);
      // Even an unchanged stale row can have written extra details outside this transaction.
      purges.put({ id, pending: true, revision: (prior.revision ?? 0) + 1 } satisfies StoredPurge);
    }
    for (const doc of docs) if (!retired.has(doc.id)) compareAndWrite(doc.id, doc);
    for (const id of deletedIds) if (!retired.has(id)) compareAndWrite(id);
  };
  try {
    await done(tx);
  } catch (error) {
    if (conflict) throw new Error('Another tab changed the same paper. Copy your edits before reloading the library.');
    throw error;
  }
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
  let missing = false;
  for (const doc of docs) {
    const check = purges.getKey(doc.id);
    check.onsuccess = () => {
      if (check.result !== undefined) {
        purged.push(doc.id);
        return;
      }
      const get = docStore.get(doc.id);
      get.onsuccess = () => {
        // New local rows were saved before this move. A missing row here may have been removed
        // elsewhere, and falling back to the stale local copy would bring it back.
        if (!isStoredDoc(get.result)) {
          missing = true;
          tx.abort();
          return;
        }
        const { trashed_at_ms: prior, ...next } = get.result;
        const updated = deletedAtMs === null ? next : { ...next, trashed_at_ms: prior ?? deletedAtMs };
        if (storeDocument(updated, docStore, pdfStore)) updated.browserStoredPdf = true;
        changedDocs.push(updated);
      };
    };
  }
  try {
    await done(tx);
  } catch (error) {
    if (missing) throw new Error('A paper is missing from the saved library. Reload before trying again.');
    throw error;
  }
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

/** A completed cleanup is still a tombstone, including for tabs that missed the broadcast. */
export async function retiredBrowserPapers(): Promise<Set<string>> {
  const db = await openDb();
  const ids = await request(db.transaction(PURGES, 'readonly').objectStore(PURGES).getAllKeys());
  return new Set(ids.map(String));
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

let primaryChanged: ((doc: DocRecord, saved: StoredDoc) => void) | undefined;

/** The library owns edit baselines. Let it acknowledge a replacement discovered
 * while opening a PDF, even when the peer's notification never arrived. */
export function onStoredPrimaryChange(listener: (doc: DocRecord, saved: StoredDoc) => void) {
  primaryChanged = listener;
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

/** Read the identity and bytes of one primary together. A portal opening
 * during a promotion must never pair the old name with the new bytes. */
export async function readBrowserPdfSource(docId: string) {
  const db = await openDb();
  const tx = db.transaction([DOCS, PDFS], 'readonly');
  const [saved, raw] = await Promise.all([
    request(tx.objectStore(DOCS).get(docId)), request(tx.objectStore(PDFS).get(docId)),
  ]);
  const bytes = pdfBytes(raw);
  if (!bytes || !isStoredDoc(saved) || saved.id !== docId || !saved.browserStoredPdf ||
      saved.doc_kind !== 'pdf' || saved.trashed_at_ms != null) return;
  return { saved, bytes };
}

export async function ensureBrowserPdfBytes(doc: DocRecord): Promise<PdfBytesResult> {
  if (doc.localPdfBytes && doc.localPdfBytes.byteLength > 0) return { ok: true };
  if (!doc.browserStoredPdf) return { ok: false, missing: true, reason: 'no PDF is saved for this record' };
  try {
    const revision = doc.browserPdfRevision;
    const source = await readBrowserPdfSource(doc.id);
    if (doc.browserPdfRevision !== revision) return ensureBrowserPdfBytes(doc);
    if (!source) {
      return { ok: false, missing: true, reason: 'the saved PDF is no longer in this browser' };
    }
    const { saved, bytes } = source;
    if (saved.browserPdfRevision !== revision || saved.content_blake3 !== doc.content_blake3) {
      if (primaryChanged) primaryChanged(doc, saved);
      else Object.assign(doc, saved);
    }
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
