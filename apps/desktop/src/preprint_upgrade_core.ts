// Preprint → published version. For an item that is a preprint (item type "Preprint", or an
// arXiv / SSRN / bioRxiv / medRxiv / OSF / Research Square identifier) this finds the version
// published in a journal or proceedings: Crossref's "is-preprint-of" relation on the preprint's
// DOI first, then OpenAlex (which files the preprint under the published work, or lists the
// published version among its locations). A candidate is offered only when Crossref has a record
// for it and it is the same work (its "has-preprint" relation names the preprint, or the titles
// match). Upgrading keeps the record (id, annotations, files) and moves the preprint's
// identifiers into Extra. Runs only when the user asks; requests go through scholarly_fetch.

import { normalizeItemType, type CslItem } from './csl_item';
import { titleSimilarity } from './library_dupes_core';
import { normalizeDoi } from './metadata_resolve_core';

export interface PreprintIds {
  /** The preprint's DOI (given, or derived from an arXiv or SSRN id), lower case. */
  doi: string;
  arxiv: string;
  ssrn: string;
  /** "arXiv", "SSRN", "bioRxiv or medRxiv", … or "" when only the item type says preprint. */
  server: string;
}

const DOI_SERVERS: [RegExp, string][] = [
  [/^10\.48550\/arxiv\./i, 'arXiv'],
  [/^10\.2139\/ssrn\./i, 'SSRN'],
  [/^10\.1101\//, 'bioRxiv or medRxiv'],
  [/^10\.31234\//, 'PsyArXiv'],
  [/^10\.31235\//, 'SocArXiv'],
  [/^10\.31219\//, 'OSF Preprints'],
  [/^10\.20944\/preprints/i, 'Preprints.org'],
  [/^10\.21203\/rs\./i, 'Research Square'],
  [/^10\.36227\/techrxiv/i, 'TechRxiv'],
  [/^10\.26434\/chemrxiv/i, 'ChemRxiv'],
];

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** The server a DOI belongs to when it is a preprint server's DOI, else "". */
export function preprintServerOfDoi(doi: string): string {
  const d = normalizeDoi(doi);
  return DOI_SERVERS.find(([re]) => re.test(d))?.[1] ?? '';
}

/** Preprint identifiers of an item, or null when nothing marks it as a preprint. */
export function preprintIdsOf(item: CslItem): PreprintIds | null {
  const doi = normalizeDoi(str(item.DOI)).toLowerCase();
  const text = [str(item.URL), str(item.note), str(item.number), str(item['container-title']), str(item.publisher)].join('\n');
  let arxiv = /^10\.48550\/arxiv\.(.+)$/i.exec(doi)?.[1] ?? '';
  if (!arxiv) {
    const m = /arxiv(?:\.org\/(?:abs|pdf)\/|:\s*)(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})/i.exec(text);
    arxiv = m?.[1] ?? '';
  }
  arxiv = arxiv.replace(/v\d+$/i, '');
  let ssrn = /^10\.2139\/ssrn\.(\d+)$/i.exec(doi)?.[1] ?? '';
  if (!ssrn) ssrn = /ssrn\.com\/(?:abstract=|sol3\/papers\.cfm\?abstract_id=)(\d+)|\bSSRN:\s*(\d+)/i.exec(text)?.slice(1).find(Boolean) ?? '';
  let server = preprintServerOfDoi(doi);
  if (!server && arxiv) server = 'arXiv';
  if (!server && ssrn) server = 'SSRN';
  if (!server && /\b(bioRxiv|medRxiv)\b/i.test(text)) server = 'bioRxiv or medRxiv';
  const isPreprintType = normalizeItemType(item.type) === 'article';
  if (!server && !isPreprintType) return null;
  let pdoi = server && preprintServerOfDoi(doi) ? doi : '';
  if (!pdoi && arxiv) pdoi = `10.48550/arxiv.${arxiv.toLowerCase()}`;
  if (!pdoi && ssrn) pdoi = `10.2139/ssrn.${ssrn}`;
  if (!pdoi && isPreprintType) pdoi = doi;
  return { doi: pdoi, arxiv, ssrn, server };
}

const CROSSREF_TO_CSL: Record<string, string> = {
  'journal-article': 'article-journal',
  'proceedings-article': 'paper-conference',
  'book-chapter': 'chapter',
  book: 'book',
  monograph: 'book',
  'edited-book': 'book',
  'posted-content': 'article',
  report: 'report',
  dissertation: 'thesis',
  dataset: 'dataset',
};

function crossrefDate(m: Record<string, unknown>): CslItem['issued'] | undefined {
  for (const k of ['published-print', 'published-online', 'issued', 'published']) {
    const parts = (m[k] as { 'date-parts'?: unknown[][] } | undefined)?.['date-parts']?.[0];
    if (Array.isArray(parts) && parts.length && Number(parts[0]) > 0) return { 'date-parts': [parts.map((p) => Number(p)).filter((n) => Number.isFinite(n))] };
  }
  return undefined;
}

const stripTags = (s: string) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/** A CSL item from a Crossref `/works/{doi}` message. */
export function cslFromCrossref(message: unknown): CslItem | null {
  const m = message as Record<string, unknown> | null;
  if (!m || typeof m !== 'object') return null;
  const first = (k: string) => stripTags(str((m[k] as unknown[] | undefined)?.[0] ?? m[k]));
  const title = first('title');
  if (!title) return null;
  const item: CslItem = { type: CROSSREF_TO_CSL[str(m.type)] ?? normalizeItemType(str(m.type)), title };
  const authors = (Array.isArray(m.author) ? m.author : [])
    .map((a) => a as { family?: string; given?: string; name?: string })
    .map((a) => (a.family ? { family: a.family, ...(a.given ? { given: a.given } : {}) } : a.name ? { literal: a.name } : null))
    .filter((a) => a !== null);
  if (authors.length) item.author = authors;
  const set = (key: string, v: string) => {
    if (v) item[key] = v;
  };
  set('container-title', first('container-title'));
  set('container-title-short', first('short-container-title'));
  set('volume', str(m.volume));
  set('issue', str(m.issue));
  set('page', str(m.page));
  set('publisher', str(m.publisher));
  set('ISSN', first('ISSN'));
  set('DOI', normalizeDoi(str(m.DOI)).toLowerCase());
  set('URL', str(m.URL));
  const issued = crossrefDate(m);
  if (issued) item.issued = issued;
  return item;
}

/** DOIs Crossref's relation of `kind` names (e.g. "is-preprint-of", "has-preprint"). */
export function crossrefRelationDois(message: unknown, kind: string): string[] {
  const rel = (message as { relation?: Record<string, unknown> } | null)?.relation?.[kind];
  return (Array.isArray(rel) ? rel : [])
    .map((r) => r as { id?: string; 'id-type'?: string })
    .filter((r) => (r['id-type'] ?? 'doi').toLowerCase() === 'doi' && r.id)
    .map((r) => normalizeDoi(r.id!).toLowerCase())
    .filter((d) => d.startsWith('10.'));
}

/** Published-version DOIs OpenAlex knows for a preprint DOI (its work's DOI, or published locations). */
export function openAlexPublishedDois(work: unknown, preprintDoi: string): string[] {
  const w = work as { doi?: string; type?: string; locations?: unknown[] } | null;
  const out: string[] = [];
  const add = (raw: string | undefined) => {
    const d = normalizeDoi(raw ?? '').toLowerCase();
    if (d.startsWith('10.') && d !== preprintDoi && !preprintServerOfDoi(d) && !out.includes(d)) out.push(d);
  };
  if (!w) return out;
  add(w.doi);
  for (const l of Array.isArray(w.locations) ? w.locations : []) {
    const loc = l as { version?: string; landing_page_url?: string; source?: { type?: string } | null };
    if (loc.version !== 'publishedVersion' || (loc.source?.type && loc.source.type !== 'journal' && loc.source.type !== 'conference')) continue;
    const m = /doi\.org\/(10\.\S+)$/i.exec(loc.landing_page_url ?? '');
    if (m) add(decodeURIComponent(m[1]));
  }
  return out;
}

export interface PublishedVersion {
  preprint: PreprintIds;
  published: CslItem;
  /** "Crossref" (the preprint's is-preprint-of relation) or "OpenAlex". */
  foundVia: string;
  /** Why it is the same work: "Crossref links the two records" or "the titles match". */
  evidence: string;
}

export type PublishedLookup = { found: PublishedVersion } | { none: string };

/**
 * Looks for the published version. `fetchJson` throws on network errors; a 404 is reported by
 * `isNotFound(err)`. Every candidate DOI is checked against Crossref before it is offered.
 */
export async function findPublishedVersion(
  item: CslItem,
  fetchJson: (url: string) => Promise<unknown>,
  isNotFound: (err: unknown) => boolean
): Promise<PublishedLookup> {
  const ids = preprintIdsOf(item);
  if (!ids) return { none: 'This item is not marked as a preprint (item type Preprint, or an arXiv, SSRN or bioRxiv identifier).' };
  if (!ids.doi) return { none: 'This preprint has no DOI or arXiv/SSRN id to look up.' };
  const tryGet = async (url: string) => {
    try {
      return await fetchJson(url);
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  };
  const candidates: { doi: string; via: string }[] = [];
  if (!ids.doi.startsWith('10.48550/')) {
    const pre = (await tryGet(`https://api.crossref.org/works/${encodeURIComponent(ids.doi)}`)) as { message?: unknown } | null;
    for (const d of crossrefRelationDois(pre?.message, 'is-preprint-of')) candidates.push({ doi: d, via: 'Crossref' });
  }
  if (!candidates.length) {
    const oa = await tryGet(`https://api.openalex.org/works/doi:${encodeURIComponent(ids.doi)}?select=id,doi,type,locations`);
    for (const d of openAlexPublishedDois(oa, ids.doi)) candidates.push({ doi: d, via: 'OpenAlex' });
  }
  if (!candidates.length) return { none: `No published version is recorded yet for ${ids.doi} (Crossref and OpenAlex were asked).` };
  for (const c of candidates.slice(0, 3)) {
    const got = (await tryGet(`https://api.crossref.org/works/${encodeURIComponent(c.doi)}`)) as { message?: unknown } | null;
    const published = cslFromCrossref(got?.message);
    if (!published || normalizeItemType(published.type) === 'article') continue;
    const linked = crossrefRelationDois(got?.message, 'has-preprint').includes(ids.doi) || c.via === 'Crossref';
    const sameTitle = titleSimilarity(str(item.title), str(published.title)) >= 0.8;
    if (!linked && !sameTitle) continue;
    return { found: { preprint: ids, published, foundVia: c.via, evidence: linked ? 'Crossref links the two records' : 'the titles match' } };
  }
  return { none: 'A possible published version was found, but Crossref does not confirm it is the same work, so nothing is offered.' };
}

/** Lines added to Extra so the preprint stays findable after the upgrade. */
export function preprintExtraLines(old: CslItem, ids: PreprintIds): string[] {
  const lines: string[] = [];
  if (ids.arxiv) lines.push(`arXiv: ${ids.arxiv}`);
  if (ids.ssrn) lines.push(`SSRN: ${ids.ssrn}`);
  if (ids.doi) lines.push(`Preprint DOI: ${ids.doi}`);
  const url = str(old.URL);
  if (url) lines.push(`Preprint URL: ${url}`);
  if (ids.server) lines.push(`Preprint server: ${ids.server}`);
  return lines;
}

const PREPRINT_ONLY_FIELDS = ['number', 'genre', 'publisher', 'publisher-place', 'container-title', 'collection-title', 'status', 'version'];

/**
 * The upgraded item: the published record's fields over the preprint's, with the preprint's
 * own fields (number, genre, server as publisher) dropped, its abstract, language and other
 * fields the published record lacks kept, and the preprint identifiers added to Extra.
 */
export function upgradedItem(old: CslItem, found: PublishedVersion): CslItem {
  const next: CslItem = { ...old };
  for (const k of PREPRINT_ONLY_FIELDS) delete next[k];
  for (const [k, v] of Object.entries(found.published)) if (v !== undefined && v !== '') next[k] = v;
  const note = str(old.note);
  const have = new Set(note.split('\n').map((l) => l.trim()));
  const add = preprintExtraLines(old, found.preprint).filter((l) => !have.has(l));
  if (add.length) next.note = [note.trim(), ...add].filter(Boolean).join('\n');
  return next;
}

export interface FieldChange {
  label: string;
  before: string;
  after: string;
}

const DIFF_FIELDS: [string, string][] = [
  ['type', 'Item type'],
  ['title', 'Title'],
  ['author', 'Authors'],
  ['container-title', 'Publication'],
  ['issued', 'Date'],
  ['volume', 'Volume'],
  ['issue', 'Issue'],
  ['page', 'Pages'],
  ['publisher', 'Publisher'],
  ['DOI', 'DOI'],
  ['URL', 'URL'],
  ['note', 'Extra'],
];

function show(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.map((a) => { const o = a as { family?: string; given?: string; literal?: string }; return o.literal ?? [o.family, o.given].filter(Boolean).join(', '); }).join('; ');
  const dp = (v as { 'date-parts'?: unknown[][] })['date-parts']?.[0];
  if (Array.isArray(dp)) return dp.join('-');
  return JSON.stringify(v);
}

/** The fields the upgrade changes, for the review dialog. */
export function upgradeChanges(old: CslItem, next: CslItem): FieldChange[] {
  return DIFF_FIELDS.map(([k, label]) => ({ label, before: show(old[k]), after: show(next[k]) })).filter((c) => c.before !== c.after);
}
