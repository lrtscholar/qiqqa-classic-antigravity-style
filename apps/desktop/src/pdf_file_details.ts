// A reference owns its bibliography and reading note. The coordinates, OCR,
// outline, local password and name belong to a particular PDF of that reference.
import type { DocRecord } from './bridge';
import type { DocExtraUserMeta, PdfFileExtra } from './qiqqa_doc_extra';
import { newId } from './new_id';
import { isChapterSource } from './source_metadata';

export const ORIGINAL_PDF = 'original';
export const NO_PDF = 'no-pdf';
const fields = [
  'primaryFileName', 'pdfPassword', 'highlights', 'boxAnnotations', 'inkStrokes',
  'ocrPages', 'deepOcrPages', 'userOutline', 'importedPdfAnnots',
] as const satisfies readonly (keyof PdfFileExtra)[];

export function validPdfId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(value) && !Object.hasOwn(Object.prototype, value);
}

type PdfIdentity = Partial<Pick<DocRecord, 'doc_kind' | 'browserStoredPdf' | 'browserPdfId' | 'content_blake3'>>;

export function activePdfId(doc: PdfIdentity): string | undefined {
  if (doc.browserStoredPdf) return doc.browserPdfId ?? ORIGINAL_PDF;
  if (doc.doc_kind === 'pdf' && doc.content_blake3 && /^[a-f0-9]{64}$/i.test(doc.content_blake3)) {
    return 'blake3-' + doc.content_blake3.toLowerCase();
  }
  return undefined;
}

/** The same content can return under a new browser revision. Never reuse a
 * Reader search, byte handle or page count from an earlier opening. */
export function pdfRevision(libraryId: string, doc: DocRecord): string | undefined {
  const id = activePdfId(doc);
  if (id) return JSON.stringify([libraryId, doc.id, id, doc.browserPdfRevision]);
}

type PdfSource = { page?: number; pdfId?: string; pdfPageCount?: number; epubChapterCount?: number };
const measurements = new WeakMap<DocRecord, { revision: string; count: number }>();

/** Parser measurements are not catalog metadata. A replacement invalidates
 * them even when it reuses the same mutable document object. */
export function recordPdfPages(doc: DocRecord, count: number) {
  const revision = pdfRevision('', doc);
  if (revision && Number.isSafeInteger(count) && count > 0) measurements.set(doc, { revision, count });
}

export function measuredPdfPages(doc: DocRecord) {
  const known = measurements.get(doc);
  return known && known.revision === pdfRevision('', doc) ? known.count : undefined;
}

/** A legacy untagged page belongs to the original, never a newly promoted PDF. */
function samePdf(doc: DocRecord, source: PdfSource): boolean {
  if (!source.page && !source.pdfId) return true;
  const active = activePdfId(doc);
  if (source.pdfId) return source.pdfId === active;
  if (doc.doc_kind === 'pdf' && doc.content_blake3 && !doc.browserStoredPdf) return false;
  return !active || active === ORIGINAL_PDF;
}

/** Catalog page and spine counts can be estimates. Use the opened source, or
 * the measured limit retained with a locator that could not be resolved. */
export function locatorIssue(doc: DocRecord, source: PdfSource) {
  const book = isChapterSource(doc);
  if ((!book && doc.doc_kind !== 'pdf') || !source.page || !samePdf(doc, source)) return;
  const count = book ? doc.epubChapters?.length || source.epubChapterCount : measuredPdfPages(doc) ?? source.pdfPageCount;
  if (!count || !Number.isSafeInteger(count) || count < 1 || source.page <= count) return;
  return book ? {
    label: 'Unresolved chapter',
    message: `This EPUB has ${count} ${count === 1 ? 'chapter' : 'chapters'}. Chapter ${source.page} cannot be opened. Its number is kept as text.`,
  } : {
    label: 'Printed locator',
    message: `This PDF has ${count} ${count === 1 ? 'page' : 'pages'}. Page ${source.page} is a printed locator only, with no PDF jump.`,
  };
}

export function pdfPageWarning(doc: DocRecord, source: PdfSource): string | undefined {
  return locatorIssue(doc, source)?.message;
}

export function pdfSourceAvailable(doc: DocRecord, source: PdfSource): boolean {
  return samePdf(doc, source) && !pdfPageWarning(doc, source);
}

export const UNAVAILABLE_PDF = 'This source belongs to a different PDF. Make the original file primary to open it.';

/** A matching file reattached after a reference-only recovery can regain its
 * marks. In a browser without Web Crypto use a private, persistent file ID. */
export async function identifyPdf(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) return newId('file');
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return 'file-' + Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
}

function fileFields(extra: PdfFileExtra): PdfFileExtra {
  return Object.fromEntries(fields.filter((key) => extra[key] !== undefined).map((key) => [key, extra[key]]));
}

function hasDetails(extra: PdfFileExtra): boolean {
  return Object.values(extra).some((value) => value && (typeof value !== 'object' || Object.keys(value).length));
}

/** Project one file into the Reader's normal fields. Never mutate old arrays
 * still held by a Reader or an asynchronous annotation tool. */
export function selectPdf(extra: DocExtraUserMeta, id: string): DocExtraUserMeta {
  if (extra.browserPdfId === id) return extra;
  const old = extra.browserPdfId ?? ORIGINAL_PDF;
  const next = { ...extra, browserPdfId: id };
  if (id === old) return next;
  const files = { ...extra.otherPdfFiles };
  const previous = fileFields(extra);
  if (hasDetails(previous)) files[old] = previous;
  for (const field of fields) delete next[field];
  if (Object.hasOwn(files, id)) Object.assign(next, fileFields(files[id]));
  delete files[id];
  if (Object.keys(files).length) next.otherPdfFiles = files;
  else delete next.otherPdfFiles;
  return next;
}

/** Remove credentials in both the visible and archived files. */
export function stripPdfPasswords(extra: Record<string, unknown>) {
  delete extra.pdfPassword;
  if (extra.otherPdfFiles) {
    for (const file of Object.values(extra.otherPdfFiles as Record<string, PdfFileExtra>)) delete file.pdfPassword;
  }
}

/** A metadata restore does not replace the local primary bytes. Keep the
 * currently installed file and any other versions absent from the backup. */
export function restorePdfDetails(current: Record<string, unknown> | undefined, incoming: Record<string, unknown>) {
  const copy = structuredClone(incoming);
  stripPdfPasswords(copy);
  if (!current) return copy;
  if (!current.browserPdfId && !copy.browserPdfId && !current.otherPdfFiles && !copy.otherPdfFiles) {
    if (typeof current.pdfPassword === 'string') copy.pdfPassword = current.pdfPassword;
    return copy;
  }
  const local = current as unknown as DocExtraUserMeta;
  const restored = copy as unknown as DocExtraUserMeta;
  const owner = local.browserPdfId ?? ORIGINAL_PDF;
  const source = restored.browserPdfId ?? ORIGINAL_PDF;
  const existing = { ...local.otherPdfFiles, [owner]: fileFields(local) };
  const files = { ...existing, ...restored.otherPdfFiles, [source]: fileFields(restored) };
  // A backup of the former primary can restore its annotations. It cannot
  // relabel the new primary or overwrite newer notes on that other file.
  if (source !== owner) files[owner] = existing[owner];
  for (const [id, old] of Object.entries(existing)) {
    if (typeof old.pdfPassword === 'string') files[id] = { ...files[id], pdfPassword: old.pdfPassword };
  }
  for (const key of fields) delete copy[key];
  Object.assign(copy, files[owner]);
  delete files[owner];
  copy.browserPdfId = owner;
  if (Object.keys(files).length) copy.otherPdfFiles = files;
  else delete copy.otherPdfFiles;
  return copy;
}
