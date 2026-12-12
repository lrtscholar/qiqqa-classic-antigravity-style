// A portable library is a reference snapshot. It has no authority over the
// current library, vault document ids, local files, or saved PDF passwords.
import type { DocRecord, LibraryRecord } from './bridge';
import { asRecord } from './local_store';
import type { DocExtraUserMeta, PdfBoxAnnotationItem, PdfHighlightItem } from './qiqqa_doc_extra';
import { CREATOR_ROLES, isCslItem, type CslItem } from './csl_item';
import { isPlaceholder } from './metadata_resolve_core';
import { isSampleDoc } from './sample_library';

export interface BundleArchive {
  title: string;
  docs: DocRecord[];
  extras: Record<string, DocExtraUserMeta>;
  exportedAt?: string;
}

export function shareBundle(library: Pick<LibraryRecord, 'id' | 'title'>, docs: DocRecord[], extras: Record<string, DocExtraUserMeta>) {
  const entries = docs.filter((d) => !isSampleDoc(d.id) && !d.trashed_at_ms);
  return {
    format: 'qiqqa-bundle-v6', exportedAt: new Date().toISOString(),
    library: { id: library.id, title: library.title },
    // Build a portable reference from the same field list in both directions.
    // Cached chapters, page OCR, thumbnails and machine-local fields never travel.
    docs: entries.map((doc) => reference(doc, true)),
    docExtras: Object.fromEntries(entries.flatMap(({ id }) => {
      if (!Object.hasOwn(extras, id) || !extras[id]) return [];
      return [[id, readExtra({ ...extras[id] })]];
    })),
  };
}

const text = (v: unknown) => typeof v === 'string' ? v : '';
const strings = (v: unknown) => Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
const page = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0;
const values = (v: unknown) => Array.isArray(v) ? v.map(asRecord).filter((v) => !!v) : [];
const position = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
const rectangle = (r: Record<string, unknown>) => ({
  left: position(r.left), top: position(r.top), width: position(r.width), height: position(r.height),
});
const color = (value: unknown) => /^#[\da-f]{6}$/i.test(text(value)) ? text(value) : '#ffed80';

function readExtra(ex: Record<string, unknown>): DocExtraUserMeta {
  const highlights: PdfHighlightItem[] = values(ex.highlights).filter((m) => text(m.id) && page(m.page)).map((m) => ({
    id: text(m.id), page: page(m.page), color: color(m.color), cfi: text(m.cfi), createdAt: text(m.createdAt),
    text: text(m.text), comment: text(m.comment), semanticLabel: text(m.semanticLabel), tags: strings(m.tags),
    rects: values(m.rects).map(rectangle),
    style: m.style === 'underline' || m.style === 'strike' || m.style === 'squiggly' ? m.style : 'highlight',
  }));
  const boxAnnotations: PdfBoxAnnotationItem[] = values(ex.boxAnnotations).filter((m) => text(m.id) && page(m.page)).map((m) => ({
    id: text(m.id), page: page(m.page), color: color(m.color), ...rectangle(m), tags: strings(m.tags),
    text: text(m.text), extractedText: text(m.extractedText), creator: text(m.creator), createdAt: text(m.createdAt),
  }));
  return {
    bibType: text(ex.bibType), comments: text(ex.comments), volume: text(ex.volume), number: text(ex.number),
    pages: text(ex.pages), publisher: text(ex.publisher), colour: text(ex.colour) ? color(ex.colour) : '',
    dateAdded: '', dateLastRead: '', dateLastCited: '', citekeyPinned: ex.citekeyPinned === true,
    highlights, boxAnnotations,
  };
}

function readableAbstract(value: unknown) {
  const abstract = text(value);
  return isPlaceholder('abstract', abstract) ? '' : abstract;
}

// New editor fields (including private notes and archive locations) must never
// become public by default. Keep this list independent of the editor's schema.
const citationFields = [
  'title', 'title-short', 'container-title', 'container-title-short', 'collection-title', 'collection-number',
  'volume', 'issue', 'page', 'number-of-pages', 'number-of-volumes', 'edition', 'publisher', 'publisher-place',
  'number', 'genre', 'medium', 'section', 'authority', 'dimensions', 'scale', 'version', 'status', 'event',
  'event-place', 'ISBN', 'ISSN', 'DOI', 'language', 'archive', 'call-number', 'license',
  'keyword', 'PMID', 'PMCID', 'original-title', 'volume-title',
];

// Accept plain web links only. URL() can repair malformed authorities, so
// check the original as well. Queries, fragments and path parameters can
// contain access tokens or signatures. Stripping them can change the source.
function portableLink(value: unknown): value is string {
  if (typeof value !== 'string' || /[\s\\?#;@\x00-\x1f\x7f]/.test(value)
    || !/^https?:\/\/[^/%]+(?:\/|$)/i.test(value)) return false;
  try {
    const url = new URL(value);
    const path = decodeURIComponent(url.pathname);
    return !url.username && !url.password && !!url.hostname
      && !/[\\?#;@]/.test(path) && !/\/(?:access[-_]?token|session(?:id)?|signature|token)(?:[=/]|$)/i.test(path);
  } catch {
    // Malformed addresses and broken escapes are omitted from the citation.
    return false;
  }
}

export function portableCitation(input: unknown): CslItem | undefined {
  if (!isCslItem(input)) return;
  const copy: CslItem = { type: input.type };
  const scalar = (value: unknown) => typeof value === 'string' || typeof value === 'number';
  for (const key of citationFields) {
    const field = input[key];
    if (scalar(field)) copy[key] = field;
  }
  if (portableLink(input.URL)) copy.URL = input.URL;
  const abstract = readableAbstract(input.abstract);
  if (abstract) copy.abstract = abstract;
  for (const { id } of CREATOR_ROLES) {
    const names = values(input[id]).map((name) => Object.fromEntries(
      ['family', 'given', 'literal', 'suffix', 'dropping-particle', 'non-dropping-particle', 'comma-suffix', 'static-ordering']
        .filter((key) => typeof name[key] === 'string' || typeof name[key] === 'boolean')
        .map((key) => [key, name[key]])));
    if (names.length) copy[id] = names;
  }
  for (const key of ['issued', 'accessed', 'submitted', 'original-date', 'event-date', 'available-date']) {
    const date = asRecord(input[key]);
    if (!date) continue;
    const parts = date['date-parts'];
    const safe = Object.fromEntries(['raw', 'literal', 'season', 'circa']
      .filter((key) => scalar(date[key]) || key === 'circa' && typeof date[key] === 'boolean')
      .map((key) => [key, date[key]]));
    if (Array.isArray(parts) && parts.every((v) => Array.isArray(v) && v.every(scalar))) safe['date-parts'] = parts;
    if (Object.keys(safe).length) copy[key] = safe;
  }
  return copy;
}

/** Whitelist fields before a portable reference is used as a browser record.
 * Never request a CAS blob or an external path supplied by a bundle. */
function reference(input: unknown, exporting = false): DocRecord {
  const d = asRecord(input);
  const id = text(d?.id);
  if (!d || !id.trim() || Object.hasOwn(Object.prototype, id) || typeof d.title !== 'string'
    || !['pdf', 'epub_fixed', 'epub_reflow', 'vanilla'].includes(text(d.doc_kind))) {
    throw new Error('The bundle contains an unreadable document record.');
  }
  const book = d.doc_kind === 'epub_fixed' || d.doc_kind === 'epub_reflow'
    || d.doc_kind === 'vanilla' && d.referenceUnit === 'chapter';
  return {
    id, title: d.title, authors_display: text(d.authors_display), year: page(d.year) || null, venue: text(d.venue),
    doc_kind: exporting ? d.doc_kind as DocRecord['doc_kind'] : 'vanilla',
    ...(book && { referenceUnit: 'chapter' as const }),
    reading_stage: text(d.reading_stage), rating: Math.min(5, page(d.rating)), is_favourite: d.is_favourite === true,
    page_or_spine_cnt: page(d.page_or_spine_cnt),
    citekey: text(d.citekey), doi: text(d.doi) || null, tags: strings(d.tags), auto_tags: strings(d.auto_tags),
    abstract_text: readableAbstract(d.abstract_text), excerpt_html: '', portals: [],
    csl: portableCitation(d.csl),
  };
}

export function parseBundle(input: unknown, fallback: string): BundleArchive {
  const bundle = asRecord(input);
  if (!bundle || !Array.isArray(bundle.docs) || (bundle.format && bundle.format !== 'qiqqa-bundle-v6')) {
    throw new Error('Choose a Qiqqa bundle library file.');
  }
  const ids = new Set<string>();
  const docs = bundle.docs.map((doc) => reference(doc)).filter((d) => !isSampleDoc(d.id));
  const extras: Record<string, DocExtraUserMeta> = {};
  const incoming = asRecord(bundle.docExtras) ?? {};
  for (const doc of docs) {
    if (ids.has(doc.id)) throw new Error('This bundle repeats a document identifier.');
    ids.add(doc.id);
    const extra = asRecord(incoming[doc.id]);
    if (extra) extras[doc.id] = readExtra(extra);
  }
  const title = text(asRecord(bundle.library)?.title).trim() || fallback;
  return { title, docs, extras, exportedAt: text(bundle.exportedAt) };
}

export function bundleMatches(bundle: BundleArchive, query: string): DocRecord[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return bundle.docs;
  return bundle.docs.filter((doc) => {
    const ex = bundle.extras[doc.id];
    const body = [doc.title, doc.citekey, doc.authors_display, doc.year, doc.venue, doc.doi, ...doc.tags, doc.abstract_text,
      ex?.comments, ...ex?.highlights?.flatMap((m) => [m.text, m.comment]) ?? [],
      ...ex?.boxAnnotations.flatMap((m) => [m.text, m.extractedText]) ?? []].join(' ').toLowerCase();
    return words.every((word) => body.includes(word));
  });
}
