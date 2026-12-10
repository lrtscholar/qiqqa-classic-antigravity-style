// Library records → CSL-JSON items and BibTeX / BibLaTeX / CSL-JSON / RIS exports (pure, unit-tested).
// Used by Create Bibliography, Quick Copy, auto-export and the /folio/export pull route.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { parseAuthors } from './citation_format';
import { balanceBraces, bibtexEntryKeys } from './bib_formats';
import { fieldText, isCslItem, itemOf, type CslItem } from './csl_item';
import { cslToBibtex, cslToRis } from './csl_formats';
import type { ExportFormatId } from './csl_style_core';

export type CslJsonItem = Record<string, unknown>;

export class DuplicateExportKeyError extends Error {}

export interface DocWithExtra {
  doc: DocRecord;
  extra: DocExtraUserMeta | null;
  /** CSL identifier for this render or JSON export when the ordinary key collides. */
  cslId?: string;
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
  dataset: 'dataset',
  software: 'software',
  patent: 'patent',
  jurisdiction: 'legal_case',
  legislation: 'legislation',
  movie: 'motion_picture',
  inreference: 'entry-encyclopedia',
  letter: 'personal_communication',
  standard: 'standard',
};

/** The citekey used to cite a record (its id when it has none). */
export function citeIdOf(doc: Pick<DocRecord, 'citekey' | 'id'>): string {
  return (doc.citekey || '').trim() || doc.id;
}

/** Gives every selected paper its own ID, reserving known keys even outside this selection. */
export function allocateCitationIds(
  entries: readonly { docId: string; key: string }[], libraryCounts?: ReadonlyMap<string, number>,
): string[] {
  const counts = new Map(libraryCounts);
  if (!libraryCounts) for (const { key } of entries) counts.set(key, (counts.get(key) ?? 0) + 1);
  const reserved = new Set(counts.keys());
  return entries.map(({ docId, key }) => {
    if ((counts.get(key) ?? 0) <= 1) return key;
    let id = `folio:${docId}`;
    while (reserved.has(id)) id = `folio:${id}`;
    reserved.add(id);
    return id;
  });
}

/** Explicit IDs for renderers and callers that assemble a cluster from selected papers. */
export function distinctCslItems(items: DocWithExtra[]): (DocWithExtra & { cslId: string })[] {
  const ids = allocateCitationIds(items.map(({ doc, cslId }) => ({ docId: doc.id, key: cslId ?? citeIdOf(doc) })));
  return items.map((item, i) => ({ ...item, cslId: ids[i] }));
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

const asNames = (raw: string) => parseAuthors(raw).map((p) => (p.given ? { family: p.family, given: p.given } : { literal: p.family }));

/**
 * Builds a CSL-JSON item from a record and its extra details. The record's structured item data
 * (`doc.csl`, see csl_item.ts itemOf) is the source: its type, every creator role, full dates and
 * type fields survive. Records without item data get a type from their BibTeX entry type; the
 * older extra-detail fields (editor, month, address, edition, URL, ISBN, ISSN, journal
 * abbreviation) fill only what the item lacks. Fields the record lacks stay out.
 */
export function docToCslItem(doc: DocRecord, extra: DocExtraUserMeta | null, cslId = citeIdOf(doc)): CslJsonItem {
  let item: CslItem;
  if (isCslItem(doc.csl)) item = itemOf(doc, extra);
  else {
    const bibType = bibTypeOf(doc, extra);
    let type = CSL_TYPE_BY_BIB[bibType] ?? 'article-journal';
    if (bibType === 'misc' && /arxiv|preprint|biorxiv|ssrn/i.test(doc.venue)) type = 'article';
    // A bare typed item lets itemOf place title, creators, year, venue and DOI by that type.
    item = itemOf({ ...doc, csl: { type } }, extra);
    if (!fieldText(item, 'title')) item.title = doc.title || '';
  }
  const out: CslJsonItem = { ...item, id: cslId };
  const fill = (key: string, value: unknown) => {
    const empty = out[key] === undefined || out[key] === '' || (Array.isArray(out[key]) && !(out[key] as unknown[]).length);
    if (empty && value !== undefined && value !== '' && !(Array.isArray(value) && !value.length)) out[key] = value;
  };
  fill('editor', asNames(custom(extra, 'editor')));
  const month = Number(custom(extra, 'month')) || 0;
  const parts = (out.issued as { 'date-parts'?: unknown[][] } | undefined)?.['date-parts'];
  if (doc.year && month >= 1 && month <= 12 && parts?.length === 1 && parts[0].length === 1 && parts[0][0] === doc.year) {
    out.issued = { 'date-parts': [[doc.year, month]] };
  }
  if (typeof out.page === 'string') out.page = out.page.replace(/--/g, '–');
  fill('publisher-place', custom(extra, 'address', 'location'));
  fill('edition', custom(extra, 'edition'));
  fill('URL', custom(extra, 'url'));
  fill('ISBN', custom(extra, 'isbn'));
  fill('ISSN', custom(extra, 'issn'));
  fill('container-title-short', custom(extra, 'journal_abbrev', 'shortjournal', 'journalabbreviation'));
  fill('abstract', doc.abstract_text?.trim() ?? '');
  return out;
}

/** The citekey written into BibTeX (characters BibTeX keys cannot hold are dropped). */
function bibKeyOf(doc: DocRecord): string {
  return citeIdOf(doc).replace(/[^A-Za-z0-9_:.\-+/]/g, '') || doc.id.replace(/[^A-Za-z0-9_:.\-+/]/g, '');
}

/** BibLaTeX names for the fields cslToBibtex writes under their BibTeX names. */
const BIBLATEX_RENAME: Record<string, string> = { journal: 'journaltitle', address: 'location', school: 'institution' };

/**
 * One BibTeX (or BibLaTeX) entry, written from the record's item data by cslToBibtex (so item
 * types, creator roles and type fields survive). A record's own raw BibTeX override wins for
 * BibTeX; a braced title and extra BibTeX fields the item does not carry are kept.
 */
export function docToBibtexEntry(doc: DocRecord, extra: DocExtraUserMeta | null, flavour: 'bibtex' | 'biblatex' = 'bibtex'): string {
  if (flavour === 'bibtex' && extra?.rawBibtexOverride?.trim()) return extra.rawBibtexOverride.trim();
  const item = docToCslItem(doc, extra) as CslItem;
  const lines = cslToBibtex(item, bibKeyOf(doc), { keywords: doc.tags }).split('\n');
  const close = lines.pop() ?? '}';
  const keyOf = (l: string) => /^ {2}([^ =]+) = /.exec(l)?.[1] ?? '';
  let out = lines.map((l) => {
    const k = keyOf(l);
    if (flavour === 'biblatex' && BIBLATEX_RENAME[k]) return l.replace(`  ${k} = `, `  ${BIBLATEX_RENAME[k]} = `);
    return l;
  });
  const bracedTitle = custom(extra, 'title_braced');
  if (bracedTitle) out = out.map((l) => (keyOf(l) === 'title' ? `  title = {${bracedTitle}},` : l));
  const present = new Set(out.map(keyOf));
  for (const cf of extra?.customBibFields ?? []) {
    const k = cf.key.trim().toLowerCase().replace(/\s+/g, '_');
    if (!k || k === 'title_braced' || (k === 'month' && flavour === 'biblatex') || !/^[a-z][a-z0-9_.-]*$/.test(k)) continue;
    if (present.has(k) || (flavour === 'biblatex' && present.has(BIBLATEX_RENAME[k] ?? k)) || !cf.value.trim()) continue;
    present.add(k);
    out.push(`  ${k} = {${balanceBraces(cf.value.trim())}},`);
  }
  return [...out, close].join('\n');
}

function risLines(doc: DocRecord, extra: DocExtraUserMeta | null): string {
  const item = docToCslItem(doc, extra) as CslItem;
  const body = cslToRis(item, { keywords: doc.tags }).split('\n');
  // The record's citekey goes in ID, right after TY, so a re-import can match it.
  body.splice(1, 0, `ID  - ${citeIdOf(doc).replace(/\s+/g, ' ')}`);
  return body.join('\r\n');
}

/** Exports records in one of the export formats (UTF-8 text). */
export function exportDocs(items: DocWithExtra[], format: ExportFormatId): string {
  switch (format) {
    case 'csljson':
      return `${JSON.stringify(distinctCslItems(items).map((i) => docToCslItem(i.doc, i.extra, i.cslId)), null, 2)}\n`;
    case 'ris': {
      const ids = new Set<string>();
      const records = items.map(({ doc, extra }) => {
        checkExportKey(ids, citeIdOf(doc).replace(/\s+/g, ' '));
        return risLines(doc, extra);
      });
      return records.length ? `${records.join('\r\n\r\n')}\r\n` : '';
    }
    case 'bibtex':
    case 'biblatex': {
      const ids = new Set<string>();
      const records = items.map(({ doc, extra }) => {
        const entry = docToBibtexEntry(doc, extra, format);
        const keys = format === 'bibtex' && extra?.rawBibtexOverride?.trim() ? bibtexEntryKeys(entry) : [bibKeyOf(doc)];
        for (const key of keys) checkExportKey(ids, key);
        return entry;
      });
      return records.length ? `${records.join('\n\n')}\n` : '';
    }
  }
}

function checkExportKey(seen: Set<string>, key: string): void {
  const folded = key.toLowerCase();
  if (seen.has(folded)) throw new DuplicateExportKeyError(`Multiple exported papers use the citation key “${key}”. Use unique keys in the library and any BibTeX overrides, then export again.`);
  seen.add(folded);
}
