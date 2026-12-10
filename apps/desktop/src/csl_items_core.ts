// Library records → CSL-JSON items and BibTeX / BibLaTeX / CSL-JSON / RIS exports (pure, unit-tested).
// Used by Create Bibliography, Quick Copy, auto-export and the /folio/export pull route.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { parseAuthors } from './citation_format';
import { balanceBraces } from './bib_formats';
import type { ExportFormatId } from './csl_style_core';

export type CslJsonItem = Record<string, unknown>;

export interface DocWithExtra {
  doc: DocRecord;
  extra: DocExtraUserMeta | null;
}

const CSL_TYPE_BY_BIB: Record<string, string> = {
  article: 'article-journal',
  inproceedings: 'paper-conference',
  conference: 'paper-conference',
  proceedings: 'book',
  book: 'book',
  inbook: 'chapter',
  incollection: 'chapter',
  phdthesis: 'thesis',
  mastersthesis: 'thesis',
  thesis: 'thesis',
  techreport: 'report',
  report: 'report',
  manual: 'report',
  online: 'webpage',
  misc: 'document',
  unpublished: 'manuscript',
};

const RIS_TYPE_BY_CSL: Record<string, string> = {
  'article-journal': 'JOUR',
  'paper-conference': 'CPAPER',
  book: 'BOOK',
  chapter: 'CHAP',
  thesis: 'THES',
  report: 'RPRT',
  webpage: 'ELEC',
  manuscript: 'UNPB',
  document: 'GEN',
};

/** The citekey used to cite a record (its id when it has none). */
export function citeIdOf(doc: DocRecord): string {
  return (doc.citekey || '').trim() || doc.id;
}

function custom(extra: DocExtraUserMeta | null, ...keys: string[]): string {
  for (const k of keys) {
    const hit = extra?.customBibFields?.find((f) => f.key.trim().toLowerCase() === k && f.value.trim());
    if (hit) return hit.value.trim();
  }
  return '';
}

function bibTypeOf(doc: DocRecord, extra: DocExtraUserMeta | null): string {
  const t = (extra?.bibType || '').toLowerCase().trim();
  if (t) return t;
  if (/arxiv|preprint/i.test(doc.venue)) return 'misc';
  return doc.doc_kind === 'vanilla' && !doc.venue ? 'misc' : 'article';
}

/** Builds a CSL-JSON item from a record and its extra details. Fields the record lacks stay out. */
export function docToCslItem(doc: DocRecord, extra: DocExtraUserMeta | null): CslJsonItem {
  const bibType = bibTypeOf(doc, extra);
  let type = CSL_TYPE_BY_BIB[bibType] ?? 'article-journal';
  if (bibType === 'misc' && /arxiv|preprint|biorxiv|ssrn/i.test(doc.venue)) type = 'article';
  const item: CslJsonItem = { id: citeIdOf(doc), type, title: doc.title || '' };
  const people = parseAuthors(doc.authors_display);
  if (people.length) item.author = people.map((p) => (p.given ? { family: p.family, given: p.given } : { literal: p.family }));
  const editors = custom(extra, 'editor');
  if (editors) item.editor = parseAuthors(editors).map((p) => (p.given ? { family: p.family, given: p.given } : { literal: p.family }));
  if (doc.year) {
    const month = Number(custom(extra, 'month')) || 0;
    item.issued = { 'date-parts': [month >= 1 && month <= 12 ? [doc.year, month] : [doc.year]] };
  }
  const venue = (doc.venue || '').trim();
  if (venue) {
    if (type === 'book' || type === 'report' || type === 'thesis') {
      if (!extra?.publisher) item.publisher = venue;
    } else if (type === 'chapter' || type === 'paper-conference') item['container-title'] = venue;
    else item['container-title'] = venue;
  }
  if (extra?.volume?.trim()) item.volume = extra.volume.trim();
  if (extra?.number?.trim()) item.issue = extra.number.trim();
  if (extra?.pages?.trim()) item.page = extra.pages.trim().replace(/--/g, '–');
  if (extra?.publisher?.trim()) item.publisher = extra.publisher.trim();
  const place = custom(extra, 'address', 'location');
  if (place) item['publisher-place'] = place;
  const edition = custom(extra, 'edition');
  if (edition) item.edition = edition;
  if (doc.doi?.trim()) item.DOI = doc.doi.trim();
  const url = custom(extra, 'url');
  if (url) item.URL = url;
  const isbn = custom(extra, 'isbn');
  if (isbn) item.ISBN = isbn;
  const issn = custom(extra, 'issn');
  if (issn) item.ISSN = issn;
  const short = custom(extra, 'journal_abbrev', 'shortjournal', 'journalabbreviation');
  if (short) item['container-title-short'] = short;
  if (doc.abstract_text?.trim()) item.abstract = doc.abstract_text.trim();
  return item;
}

function bibAuthors(raw: string): string {
  return parseAuthors(raw)
    .map((p) => (p.given ? `${p.family}, ${p.given}` : `{${p.family}}`))
    .join(' and ');
}

/** One BibTeX (or BibLaTeX) entry. A record's own raw BibTeX override wins for BibTeX. */
export function docToBibtexEntry(doc: DocRecord, extra: DocExtraUserMeta | null, flavour: 'bibtex' | 'biblatex' = 'bibtex'): string {
  if (flavour === 'bibtex' && extra?.rawBibtexOverride?.trim()) return extra.rawBibtexOverride.trim();
  const type = bibTypeOf(doc, extra);
  const key = citeIdOf(doc).replace(/[^A-Za-z0-9_:.\-+/]/g, '');
  const esc = balanceBraces;
  const lines = [`@${type}{${key},`];
  const field = (name: string, value: string) => {
    if (value.trim()) lines.push(`  ${name} = {${esc(value.trim())}},`);
  };
  const bracedTitle = custom(extra, 'title_braced');
  if (bracedTitle) lines.push(`  title = {${bracedTitle}},`);
  else field('title', doc.title);
  field('author', bibAuthors(doc.authors_display));
  if (doc.year) {
    const month = custom(extra, 'month');
    if (flavour === 'biblatex') field('date', /^\d{1,2}$/.test(month) ? `${doc.year}-${month.padStart(2, '0')}` : String(doc.year));
    else field('year', String(doc.year));
  }
  const venueField =
    type === 'inproceedings' || type === 'incollection' || type === 'inbook'
      ? 'booktitle'
      : type === 'book' || type === 'misc' || type === 'techreport' || type === 'phdthesis' || type === 'mastersthesis'
        ? ''
        : flavour === 'biblatex'
          ? 'journaltitle'
          : 'journal';
  if (venueField) field(venueField, doc.venue);
  else if (type === 'misc') field('howpublished', doc.venue);
  else if (type === 'techreport') field('institution', doc.venue);
  else if (type === 'phdthesis' || type === 'mastersthesis') field('school', doc.venue);
  else if (!extra?.publisher) field('publisher', doc.venue);
  field('volume', extra?.volume ?? '');
  field('number', extra?.number ?? '');
  field('pages', (extra?.pages ?? '').replace(/\s*[–—-]+\s*/g, '--'));
  field('publisher', extra?.publisher ?? '');
  field('doi', doc.doi ?? '');
  for (const cf of extra?.customBibFields ?? []) {
    const k = cf.key.trim().toLowerCase().replace(/\s+/g, '_');
    if (!k || k === 'title_braced' || (k === 'month' && flavour === 'biblatex') || !/^[a-z][a-z0-9_.-]*$/.test(k)) continue;
    if (lines.some((l) => l.startsWith(`  ${k} = `))) continue;
    field(k, cf.value);
  }
  field('abstract', doc.abstract_text ?? '');
  lines.push('}');
  return lines.join('\n');
}

function risLines(doc: DocRecord, extra: DocExtraUserMeta | null): string {
  const item = docToCslItem(doc, extra);
  const out: string[] = [`TY  - ${RIS_TYPE_BY_CSL[String(item.type)] ?? 'GEN'}`];
  const add = (tag: string, v: unknown) => {
    const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
    if (s) out.push(`${tag}  - ${s}`);
  };
  add('ID', citeIdOf(doc));
  add('TI', doc.title);
  for (const p of parseAuthors(doc.authors_display)) add('AU', p.given ? `${p.family}, ${p.given}` : p.family);
  if (doc.year) add('PY', String(doc.year));
  add('T2', item['container-title']);
  add('VL', item.volume);
  add('IS', item.issue);
  const pages = String(item.page ?? '');
  if (pages) {
    const [sp, ep] = pages.split(/\s*[–—-]+\s*/);
    add('SP', sp);
    add('EP', ep);
  }
  add('PB', item.publisher);
  add('CY', item['publisher-place']);
  add('DO', item.DOI);
  add('UR', item.URL);
  add('SN', item.ISBN ?? item.ISSN);
  add('AB', item.abstract);
  for (const t of doc.tags ?? []) add('KW', t);
  out.push('ER  - ');
  return out.join('\r\n');
}

/** Exports records in one of the export formats (UTF-8 text). */
export function exportDocs(items: DocWithExtra[], format: ExportFormatId): string {
  switch (format) {
    case 'csljson':
      return `${JSON.stringify(items.map((i) => docToCslItem(i.doc, i.extra)), null, 2)}\n`;
    case 'ris':
      return items.length ? `${items.map((i) => risLines(i.doc, i.extra)).join('\r\n\r\n')}\r\n` : '';
    case 'bibtex':
    case 'biblatex':
      return items.length ? `${items.map((i) => docToBibtexEntry(i.doc, i.extra, format)).join('\n\n')}\n` : '';
  }
}
