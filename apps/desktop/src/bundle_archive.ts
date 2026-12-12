// A portable library is a reference snapshot. It has no authority over the
// current library, vault document ids, local files, or saved PDF passwords.
import type { DocRecord, LibraryRecord } from './bridge';
import { asRecord } from './local_store';
import type { DocExtraUserMeta, PdfBoxAnnotationItem, PdfHighlightItem } from './qiqqa_doc_extra';
import { isCslItem } from './csl_item';
import { isSampleDoc } from './sample_library';

export interface BundleArchive {
  title: string;
  docs: DocRecord[];
  extras: Record<string, DocExtraUserMeta>;
  exportedAt?: string;
}

export function shareBundle(library: Pick<LibraryRecord, 'id' | 'title'>, docs: DocRecord[], extras: Record<string, DocExtraUserMeta>) {
  const entries = docs.filter((d) => !isSampleDoc(d.id));
  return {
    format: 'qiqqa-bundle-v6', exportedAt: new Date().toISOString(),
    library: { id: library.id, title: library.title },
    docs: entries.map(({ localPdfBytes: _bytes, browserStoredPdf: _stored, ...rest }) => rest),
    docExtras: Object.fromEntries(entries.flatMap(({ id }) => {
      if (!Object.hasOwn(extras, id) || !extras[id]) return [];
      const { pdfPassword: _password, primaryFileName: _localFile, ...details } = extras[id];
      return [[id, details]];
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
    dateAdded: text(ex.dateAdded), dateLastRead: text(ex.dateLastRead), dateLastCited: text(ex.dateLastCited),
    rawBibtexOverride: text(ex.rawBibtexOverride) || undefined, citekeyPinned: ex.citekeyPinned === true,
    customBibFields: values(ex.customBibFields).map((f) => ({ key: text(f.key), value: text(f.value) })),
    highlights, boxAnnotations,
  };
}

/** Whitelist fields before a portable reference is used as a browser record.
 * Never request a CAS blob or an external path supplied by a bundle. */
function reference(input: unknown): DocRecord {
  const d = asRecord(input);
  const id = text(d?.id);
  if (!d || !id.trim() || Object.hasOwn(Object.prototype, id) || typeof d.title !== 'string'
    || !['pdf', 'epub_fixed', 'epub_reflow', 'vanilla'].includes(text(d.doc_kind))) {
    throw new Error('The bundle contains an unreadable document record.');
  }
  const chapters = values(d.epubChapters).map((ch, index) => ({
    spine_index: index, title: text(ch.title), href: text(ch.href), cfi_prefix: text(ch.cfi_prefix), plain_text: text(ch.plain_text),
  }));
  const book = d.doc_kind === 'epub_fixed' || d.doc_kind === 'epub_reflow';
  return {
    id, title: d.title, authors_display: text(d.authors_display), year: page(d.year) || null, venue: text(d.venue),
    doc_kind: book && chapters.length ? d.doc_kind as 'epub_fixed' | 'epub_reflow' : 'vanilla',
    reading_stage: text(d.reading_stage), rating: Math.min(5, page(d.rating)), is_favourite: d.is_favourite === true,
    page_or_spine_cnt: book && chapters.length ? chapters.length : page(d.page_or_spine_cnt),
    citekey: text(d.citekey), doi: text(d.doi) || null, tags: strings(d.tags), auto_tags: strings(d.auto_tags),
    abstract_text: text(d.abstract_text), excerpt_html: '', portals: [], epubChapters: book && chapters.length ? chapters : undefined,
    csl: isCslItem(d.csl) ? d.csl : undefined,
  };
}

export function parseBundle(input: unknown, fallback: string): BundleArchive {
  const bundle = asRecord(input);
  if (!bundle || !Array.isArray(bundle.docs) || (bundle.format && bundle.format !== 'qiqqa-bundle-v6')) {
    throw new Error('Choose a Qiqqa bundle library file.');
  }
  const ids = new Set<string>();
  const docs = bundle.docs.map(reference).filter((d) => !isSampleDoc(d.id));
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
