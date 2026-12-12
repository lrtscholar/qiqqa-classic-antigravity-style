// Extra attachments of library items (supplements, other versions, web snapshots, linked
// files): the records, a per-library index for the item list's columns, and every operation,
// through the desktop engine or, in the browser build, this browser's IndexedDB.
//
// An item's own file (DocRecord.content_blake3 / localPdfBytes) stays its primary attachment;
// "Set as primary" swaps an extra PDF or EPUB with it, keeping the old one as an attachment.

import { base64ToBytes, bytesToBase64, desktopStep, invokeDesktop, isTauriRuntime, type DocRecord, type NativeDocumentDto } from './bridge';
import { deleteBrowserAttachment, loadBrowserAttachmentBytes, loadBrowserAttachments, preparePrimarySwap, putBrowserAttachment, type StoredAttachment } from './browser_attachments_store';
import { readPrimaryForSwap, replaceStoredPrimary, undoStoredPrimary } from './browser_library_store';
import { loadAttachmentBaseDir } from './attachment_prefs';
import { newId } from './new_id';
import { activePdfId, identifyPdf } from './pdf_file_details';
import type { ProxyRule } from './connector_proxies';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';

export type AttachmentKind = 'stored' | 'linked' | 'snapshot';

export interface SnapshotHighlightRec {
  id: string;
  exact: string;
  prefix: string;
  suffix: string;
  color: string;
  comment: string;
  created_at_ms: number;
}

export interface AttachmentRecord {
  id: string;
  /** A promoted browser attachment can return to its original annotations. */
  browserPdfId?: string;
  /** Preserve the effective user or template name separately from the imported file name. */
  browserPrimaryName?: string;
  library_id: string;
  doc_id: string;
  kind: AttachmentKind;
  title: string;
  file_name: string;
  content_blake3: string | null;
  ext: string;
  link_path: string | null;
  link_relative: boolean;
  mime: string;
  size_bytes: number;
  source_url: string;
  highlights: SnapshotHighlightRec[];
  added_at_ms: number;
  modified_at_ms: number;
  deleted_hlc: string | null;
}

export interface AttachmentView {
  attachment: AttachmentRecord;
  /** Where the file is on this computer (desktop); null in the browser. */
  path: string | null;
  exists: boolean;
}

export type Report = (message: string) => void;
export type OpResult<T> = { ok: true; value: T } | { ok: false; error: string };

const byDoc = new Map<string, AttachmentRecord[]>();
const trashedByDoc = new Map<string, AttachmentRecord[]>();
const primaryBytes = new Map<string, number>();
const listeners = new Set<() => void>();

export function onAttachmentsChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function changed(): void {
  for (const cb of [...listeners]) cb();
}

function setIndex(list: AttachmentRecord[], primary: Record<string, number> = {}): void {
  byDoc.clear();
  trashedByDoc.clear();
  for (const a of list) {
    const m = a.deleted_hlc ? trashedByDoc : byDoc;
    const arr = m.get(a.doc_id) ?? [];
    arr.push(a);
    m.set(a.doc_id, arr);
  }
  for (const m of [byDoc, trashedByDoc]) for (const arr of m.values()) arr.sort((x, y) => x.added_at_ms - y.added_at_ms);
  primaryBytes.clear();
  for (const [k, v] of Object.entries(primary)) primaryBytes.set(k, Number(v) || 0);
}

/** Test hook and browser loader: replaces the index. */
export function setAttachmentIndexForTests(list: AttachmentRecord[], primary: Record<string, number> = {}): void {
  setIndex(list, primary);
}

/** Loads the library's attachments (desktop engine or this browser). Failures leave it empty. */
export async function loadAttachmentIndex(libraryId: string): Promise<void> {
  if (isTauriRuntime()) {
    const idx = await invokeDesktop<{ attachments: AttachmentRecord[]; primary_bytes: Record<string, number> }>('get_attachment_index', { libraryId });
    setIndex(idx?.attachments ?? [], idx?.primary_bytes ?? {});
  } else {
    try {
      setIndex(await loadBrowserAttachments());
    } catch {
      // No IndexedDB (private window, old browser): the browser build then has no extra
      // attachments, which the Attachments section says when the user tries to add one.
      setIndex([]);
    }
  }
  changed();
}

/** Live extra attachments of an item, oldest first. */
export function attachmentsOf(docId: string): AttachmentRecord[] {
  return byDoc.get(docId) ?? [];
}

export function trashedAttachmentsOf(docId: string): AttachmentRecord[] {
  return trashedByDoc.get(docId) ?? [];
}

export function hasPrimaryFile(doc: Pick<DocRecord, 'doc_kind'>): boolean {
  return doc.doc_kind !== 'vanilla';
}

/** Files of an item: its primary file (if any) plus extra attachments. */
export function attachmentCount(doc: Pick<DocRecord, 'id' | 'doc_kind'>): number {
  return (hasPrimaryFile(doc) ? 1 : 0) + attachmentsOf(doc.id).length;
}

/** Total size in bytes of an item's files that are known here (linked files by their recorded size). */
export function attachmentBytes(doc: Pick<DocRecord, 'id' | 'doc_kind' | 'localPdfBytes'>): number {
  const primary = primaryBytes.get(doc.id) ?? doc.localPdfBytes?.byteLength ?? 0;
  return (hasPrimaryFile(doc) ? primary : 0) + attachmentsOf(doc.id).reduce((n, a) => n + (a.size_bytes || 0), 0);
}

export function formatBytes(n: number): string {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export function kindLabel(a: Pick<AttachmentRecord, 'kind' | 'ext'>): string {
  if (a.kind === 'snapshot') return 'Web snapshot';
  const what = a.ext === 'pdf' ? 'PDF' : a.ext === 'epub' ? 'EPUB' : a.ext ? a.ext.toUpperCase() : 'File';
  return a.kind === 'linked' ? `${what} (linked)` : what;
}

/** True when Folio's own viewer can show it. */
export function isViewable(a: Pick<AttachmentRecord, 'kind' | 'ext'>): boolean {
  return a.kind === 'snapshot' || a.ext === 'pdf' || a.ext === 'epub' || a.ext === 'html' || a.ext === 'htm';
}

const EXT_MIME: Record<string, string> = { pdf: 'application/pdf', epub: 'application/epub+zip', html: 'text/html', htm: 'text/html', txt: 'text/plain', csv: 'text/csv', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

export function extOf(name: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name.trim());
  return m ? m[1].toLowerCase() : 'bin';
}

function stemOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  return base.replace(/\.[A-Za-z0-9]{1,8}$/, '') || 'Attachment';
}

function baseArg(): string | null {
  return loadAttachmentBaseDir() || null;
}

async function browserUpdate(id: string, change: (a: AttachmentRecord) => void): Promise<OpResult<AttachmentRecord>> {
  const a = [...byDoc.values(), ...trashedByDoc.values()].flat().find((x) => x.id === id);
  if (!a) return { ok: false, error: 'the attachment is gone' };
  const next = { ...a };
  change(next);
  next.modified_at_ms = Date.now();
  try {
    await putBrowserAttachment(next, undefined, a);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  const all = [...byDoc.values(), ...trashedByDoc.values()].flat().filter((x) => x.id !== id);
  setIndex([...all, next], Object.fromEntries(primaryBytes));
  changed();
  return { ok: true, value: next };
}

async function desktop<T>(cmd: string, args: Record<string, unknown>, what: string, report: Report, libraryId?: string): Promise<OpResult<T>> {
  const r = await desktopStep<T>(cmd, args, what, report);
  if (r.ok && libraryId) await loadAttachmentIndex(libraryId);
  return r;
}

/** The item's attachments with their locations (trashed ones too when asked). */
export async function listAttachmentViews(docId: string, includeTrashed: boolean): Promise<AttachmentView[]> {
  if (isTauriRuntime()) {
    return (await invokeDesktop<AttachmentView[]>('list_doc_attachments', { docId, includeTrashed, baseDir: baseArg() })) ?? [];
  }
  const live = attachmentsOf(docId).map((a) => ({ attachment: a, path: null, exists: true }));
  return includeTrashed ? [...live, ...trashedAttachmentsOf(docId).map((a) => ({ attachment: a, path: null, exists: true }))] : live;
}

/** Adds file bytes as a stored attachment (desktop: into the content store; browser: IndexedDB). */
export async function addAttachmentBytes(doc: Pick<DocRecord, 'id'>, libraryId: string, fileName: string, bytes: Uint8Array, report: Report, opts: { title?: string; sourceUrl?: string } = {}): Promise<OpResult<AttachmentRecord>> {
  if (isTauriRuntime()) {
    return desktop<AttachmentRecord>(
      'add_attachment_bytes',
      { docId: doc.id, fileName, bytesBase64: bytesToBase64(bytes), title: opts.title ?? null, sourceUrl: opts.sourceUrl ?? null },
      `add "${fileName}"`,
      report,
      libraryId
    );
  }
  const now = Date.now();
  const ext = extOf(fileName);
  const rec: AttachmentRecord = {
    id: newId('att'),
    library_id: libraryId,
    doc_id: doc.id,
    kind: 'stored',
    title: (opts.title ?? stemOf(fileName)).slice(0, 300),
    file_name: fileName.split(/[\\/]/).pop() ?? fileName,
    content_blake3: null,
    ext,
    link_path: null,
    link_relative: false,
    mime: EXT_MIME[ext] ?? 'application/octet-stream',
    size_bytes: bytes.byteLength,
    source_url: opts.sourceUrl ?? '',
    highlights: [],
    added_at_ms: now,
    modified_at_ms: now,
    deleted_hlc: null,
  };
  try {
    await putBrowserAttachment(rec, bytes);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    report(`Could not add "${fileName}" in this browser: ${error}`);
    return { ok: false, error };
  }
  setIndex([...[...byDoc.values(), ...trashedByDoc.values()].flat(), rec], Object.fromEntries(primaryBytes));
  changed();
  return { ok: true, value: rec };
}

/** Desktop: adds a file from disk, copied (stored) or linked where it is. */
export function addAttachmentPath(docId: string, libraryId: string, path: string, linked: boolean, report: Report): Promise<OpResult<AttachmentRecord>> {
  return desktop<AttachmentRecord>('add_attachment_file', { docId, path, linked, title: null, baseDir: baseArg() }, `${linked ? 'link' : 'add'} ${path}`, report, libraryId);
}

export function renameAttachment(a: AttachmentRecord, names: { title?: string; fileName?: string }, report: Report): Promise<OpResult<AttachmentRecord>> {
  if (isTauriRuntime()) {
    return desktop<AttachmentRecord>('update_attachment_names', { attachmentId: a.id, title: names.title ?? null, fileName: names.fileName ?? null }, 'rename the attachment', report, a.library_id);
  }
  return browserUpdate(a.id, (x) => {
    if (names.title !== undefined) x.title = names.title.trim().slice(0, 300) || x.title;
    if (names.fileName !== undefined) {
      x.file_name = names.fileName;
      delete x.browserPrimaryName;
    }
  });
}

export function trashAttachment(a: AttachmentRecord, report: Report): Promise<OpResult<AttachmentRecord>> {
  if (isTauriRuntime()) return desktop<AttachmentRecord>('trash_attachment', { attachmentId: a.id }, 'remove the attachment', report, a.library_id);
  return browserUpdate(a.id, (x) => {
    x.deleted_hlc = String(Date.now());
  });
}

export function restoreAttachment(a: AttachmentRecord, report: Report): Promise<OpResult<AttachmentRecord>> {
  if (isTauriRuntime()) return desktop<AttachmentRecord>('restore_attachment', { attachmentId: a.id }, 'restore the attachment', report, a.library_id);
  return browserUpdate(a.id, (x) => {
    x.deleted_hlc = null;
  });
}

export async function purgeAttachment(a: AttachmentRecord, report: Report): Promise<OpResult<boolean>> {
  if (isTauriRuntime()) return desktop<boolean>('purge_attachment', { attachmentId: a.id }, 'delete the attachment', report, a.library_id);
  try {
    await deleteBrowserAttachment(a);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    report(`Could not delete the attachment: ${error}`);
    return { ok: false, error };
  }
  setIndex([...byDoc.values(), ...trashedByDoc.values()].flat().filter((x) => x.id !== a.id), Object.fromEntries(primaryBytes));
  changed();
  return { ok: true, value: true };
}

/** Removes an item's attachments from this browser for good (browser build "Delete permanently"). */
export async function purgeBrowserAttachmentsOf(docIds: readonly string[]): Promise<void> {
  if (isTauriRuntime()) return;
  const gone = new Set(docIds);
  // Auto-empty can run before the in-memory attachment index has loaded.
  const stored = await loadBrowserAttachments();
  for (const a of stored) {
    if (gone.has(a.doc_id)) await deleteBrowserAttachment(a);
  }
  setIndex([...byDoc.values(), ...trashedByDoc.values()].flat().filter((a) => !gone.has(a.doc_id)), Object.fromEntries(primaryBytes));
  changed();
}

/**
 * Browser build, duplicate merge: moves the live attachments of the merged copies to the kept
 * record (file bytes stay under the same id, so nothing is copied). Trashed ones stay with
 * their copy. Returns how many moved. The desktop engine does this inside its merge step.
 */
export async function moveBrowserAttachments(fromIds: string[], keepId: string, report: Report): Promise<number> {
  if (isTauriRuntime()) return 0;
  let n = 0;
  for (const id of fromIds) {
    for (const a of attachmentsOf(id)) {
      const moved: AttachmentRecord = { ...a, doc_id: keepId, modified_at_ms: Date.now() };
      try {
        await putBrowserAttachment(moved, undefined, a);
      } catch (e) {
        report(`An attachment of the merged copy could not be moved (${e instanceof Error ? e.message : String(e)}); it stays with the copy in the trash.`);
        continue;
      }
      n++;
    }
  }
  if (n) {
    const all = [...byDoc.values(), ...trashedByDoc.values()].flat();
    const ids = new Set(fromIds);
    setIndex(all.map((x) => (ids.has(x.doc_id) && !x.deleted_hlc ? { ...x, doc_id: keepId } : x)), Object.fromEntries(primaryBytes));
    changed();
  }
  return n;
}

/** The attachment's file bytes (for the viewer and for "Set as primary" in the browser). */
export async function readAttachmentBytes(a: AttachmentRecord): Promise<OpResult<Uint8Array>> {
  if (isTauriRuntime()) {
    const r = await desktopStep<string>('read_attachment_base64', { attachmentId: a.id, baseDir: baseArg() }, 'read the attachment', () => {});
    return r.ok ? { ok: true, value: base64ToBytes(r.value) } : r;
  }
  try {
    const b = await loadBrowserAttachmentBytes(a.id);
    return b ? { ok: true, value: b } : { ok: false, error: 'the file is no longer in this browser' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ---- desktop-only file operations ----

export const DESKTOP_ONLY_FILES =
  'Linked files, "Show file" and opening files in other apps need the desktop app: a web page cannot reach files on your computer. In the browser, files are stored in this browser.';

export function relinkAttachment(a: AttachmentRecord, path: string, report: Report) {
  return desktop<AttachmentRecord>('relink_attachment', { attachmentId: a.id, path, baseDir: baseArg() }, 'relink the file', report, a.library_id);
}

export function convertLinkedToStored(a: AttachmentRecord, report: Report) {
  return desktop<AttachmentRecord>('convert_linked_to_stored', { attachmentId: a.id, baseDir: baseArg() }, 'convert the linked file to a stored file', report, a.library_id);
}

export function convertStoredToLinked(a: AttachmentRecord, destPath: string, report: Report) {
  return desktop<AttachmentRecord>('convert_stored_to_linked', { attachmentId: a.id, destPath, baseDir: baseArg() }, 'convert the stored file to a linked file', report, a.library_id);
}

export function renameLinkedFile(a: AttachmentRecord, newName: string, report: Report) {
  return desktop<AttachmentRecord>('rename_linked_attachment_file', { attachmentId: a.id, newName, baseDir: baseArg() }, 'rename the file on disk', report, a.library_id);
}

export function setAttachmentPrimaryDesktop(
  a: AttachmentRecord, previousName: string, report: Report, previousHash: string | null | undefined,
) {
  const expected = {
    library_id: a.library_id, doc_id: a.doc_id, previous_blake3: previousHash ?? null, next_blake3: a.content_blake3,
  };
  return desktop<NativeDocumentDto>('set_attachment_primary', { attachmentId: a.id, previousName, expected }, 'make it the primary file', report, a.library_id);
}

export function openAttachmentExternally(docId: string, a: AttachmentRecord | null, fileName: string | null, report: Report) {
  return desktopStep<string>('open_attachment_externally', { docId, attachmentId: a?.id ?? null, fileName, baseDir: baseArg() }, 'open the file', report);
}

export function showAttachmentFile(docId: string, a: AttachmentRecord | null, report: Report) {
  return desktopStep<string>('show_attachment_file', { docId, attachmentId: a?.id ?? null, baseDir: baseArg() }, 'show the file', report);
}

export function saveSnapshotHighlights(a: AttachmentRecord, highlights: SnapshotHighlightRec[], report: Report): Promise<OpResult<AttachmentRecord>> {
  if (isTauriRuntime()) return desktop<AttachmentRecord>('set_snapshot_highlights', { attachmentId: a.id, highlights }, 'save the highlights', report, a.library_id);
  return browserUpdate(a.id, (x) => {
    x.highlights = highlights;
  });
}

/** The attachment and catalog databases cannot share a transaction. Always
 * preserve both files before removing either, even if the window exits early. */
export async function setAttachmentPrimaryInBrowser(
  doc: DocRecord, source: AttachmentRecord, previousName: string, validate: () => void,
): Promise<DocRecord> {
  if (source.ext !== 'pdf' || source.kind !== 'stored' || source.deleted_hlc || source.doc_id !== doc.id) {
    throw new Error('Choose a saved PDF attachment of this paper.');
  }
  const original = await readPrimaryForSwap(doc);
  const now = Date.now();
  const keep: StoredAttachment | undefined = original && {
    bytes: original,
    record: {
      id: newId('att'), library_id: source.library_id, doc_id: doc.id, kind: 'stored',
      title: 'Previous: ' + previousName.replace(/\.pdf$/i, ''), file_name: doc.browserPdfName || previousName,
      browserPdfId: activePdfId(doc), browserPrimaryName: previousName,
      content_blake3: doc.content_blake3 ?? null, ext: 'pdf', link_path: null, link_relative: false,
      mime: 'application/pdf', size_bytes: original.byteLength, source_url: '', highlights: [],
      added_at_ms: now, modified_at_ms: now, deleted_hlc: null,
    },
  };
  validate();
  const bytes = await preparePrimarySwap(source, keep);
  let next: DocRecord | undefined;
  try {
    const fileId = source.browserPdfId ?? await identifyPdf(bytes);
    next = await replaceStoredPrimary(doc, original, bytes, source.file_name, fileId, validate);
    await deleteBrowserAttachment(source, bytes, keep);
    return next;
  } catch (error) {
    try {
      if (next) await undoStoredPrimary(doc, original, next);
      if (keep) await deleteBrowserAttachment(keep.record, keep.bytes);
    } catch {
      // Interrupted rollback leaves extra copies. Never delete an unverified file.
      throw new Error('The file exchange was interrupted. Reload and check the primary file and attachments before trying again.');
    }
    throw error;
  }
}

// ---- the app around the attachment screens (set once by main_attachments.ts) ----

export interface AttachmentHost {
  libraryId: () => string;
  docs: () => DocRecord[];
  getExtra: (doc: DocRecord) => DocExtraUserMeta;
  saveExtras: () => void;
  /** Browser build: saves a record (and its PDF) in this browser. */
  persistDoc: (doc: DocRecord) => Promise<boolean>;
  /** Immediately use the committed file even for papers outside the startup catalog page. */
  adoptDesktopPrimary?: (doc: DocRecord, saved: NativeDocumentDto) => boolean;
  promotePdf?: (doc: DocRecord, source: AttachmentRecord, previousName: string) => Promise<OpResult<true>>;
  /** Desktop: reloads the records after the engine changed them. */
  hydrate: () => Promise<void>;
  openInReader: (docId: string) => void;
  toast: (message: string) => void;
  /** A message with one action button (Undo); without it, the plain message is shown. */
  toastAction?: (message: string, label: string, run: () => void) => void;
  rerender: () => void;
  proxies: () => ProxyRule[];
}

let hostImpl: AttachmentHost | null = null;

export function configureAttachmentHost(h: AttachmentHost): void {
  hostImpl = h;
}

/** True once start-up has connected the attachment screens to the app. */
export function attachmentHostReady(): boolean {
  return hostImpl !== null;
}

export function attachmentHost(): AttachmentHost {
  if (!hostImpl) throw new Error('attachment screens used before start-up');
  return hostImpl;
}

/** The primary file's name: the one set by the user or the template, else the title. */
export function primaryFileNameOf(doc: DocRecord, extra: DocExtraUserMeta | null | undefined): string {
  const ext = doc.doc_kind.startsWith('epub') ? 'epub' : 'pdf';
  const set = extra?.primaryFileName?.trim();
  if (set) return set;
  if (doc.browserPdfName) return doc.browserPdfName;
  const stem = (doc.title || 'document').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return `${stem || 'document'}.${ext}`;
}
