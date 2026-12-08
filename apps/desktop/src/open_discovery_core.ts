// v1.1.0 Multi-source open scholarly discovery & enrichment (pure core, unit-tested).
//
// Parsers for OpenAlex, Semantic Scholar, arXiv (Atom), PubMed E-utilities, Unpaywall and DOI
// CSL-JSON responses normalize into one `OpenWork` record. Results are merged into a local cache so
// every later filter, sort and facet runs offline in well under a millisecond, exactly like the
// pre-downloaded ABDC / Nature / Science pool. No network code lives here.

import { parseCrossrefResponse } from './metadata_resolve_core';

export type OpenSourceId = 'openalex' | 'crossref' | 'semanticscholar' | 'arxiv' | 'pubmed' | 'unpaywall' | 'doi';

export const OPEN_SOURCES: { id: OpenSourceId; label: string; license: string; needsEmail?: boolean }[] = [
  { id: 'openalex', label: 'OpenAlex', license: 'CC0 metadata' },
  { id: 'crossref', label: 'Crossref', license: 'Crossref REST API (metadata is facts, no copyright)' },
  { id: 'semanticscholar', label: 'Semantic Scholar', license: 'S2 API (public)' },
  { id: 'arxiv', label: 'arXiv', license: 'arXiv API (CC0 metadata)' },
  { id: 'pubmed', label: 'PubMed', license: 'NCBI E-utilities (public domain)' },
  { id: 'unpaywall', label: 'Unpaywall (open-access PDF by DOI)', license: 'Unpaywall API', needsEmail: true },
  { id: 'doi', label: 'DOI lookup', license: 'doi.org metadata (CSL-JSON content negotiation)' },
];

export interface OpenWork {
  key: string;
  sources: OpenSourceId[];
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  doi: string;
  url: string;
  oaPdfUrl: string;
  abstract: string;
  citedBy: number | null;
  fetchedAt: number;
}

export interface OpenDiscoveryCache {
  version: 1;
  works: Record<string, OpenWork>;
  queries: { q: string; sources: OpenSourceId[]; at: number; keys: string[] }[];
  unpaywallEmail: string;
}

export const MAX_CACHED_WORKS = 3000;

export function createEmptyOpenCache(): OpenDiscoveryCache {
  return { version: 1, works: {}, queries: [], unpaywallEmail: '' };
}

export function normalizeDoi(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw)
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .toLowerCase();
}

function normTitle(t: string): string {
  return t
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function workKey(w: Pick<OpenWork, 'doi' | 'title' | 'year'>): string {
  if (w.doi) return `doi:${w.doi}`;
  return `t:${normTitle(w.title).slice(0, 120)}|${w.year ?? ''}`;
}

function base(source: OpenSourceId, now: number): Omit<OpenWork, 'key' | 'title'> {
  return { sources: [source], authors: [], year: null, venue: '', doi: '', url: '', oaPdfUrl: '', abstract: '', citedBy: null, fetchedAt: now };
}

function finalize(w: Omit<OpenWork, 'key'>): OpenWork {
  const out = { ...w, title: w.title.replace(/\s+/g, ' ').trim() } as OpenWork;
  out.key = workKey(out);
  return out;
}

/** OpenAlex abstracts ship as an inverted index: {"word": [positions]}. */
export function invertedIndexToText(idx: Record<string, number[]> | null | undefined): string {
  if (!idx) return '';
  const slots: string[] = [];
  for (const [word, positions] of Object.entries(idx)) {
    for (const p of positions) slots[p] = word;
  }
  return slots.filter(Boolean).join(' ');
}

interface OpenAlexWork {
  id?: string;
  doi?: string | null;
  title?: string | null;
  display_name?: string | null;
  publication_year?: number | null;
  authorships?: { author?: { display_name?: string } }[];
  primary_location?: { source?: { display_name?: string } | null; landing_page_url?: string | null } | null;
  cited_by_count?: number;
  open_access?: { oa_url?: string | null };
  best_oa_location?: { pdf_url?: string | null } | null;
  abstract_inverted_index?: Record<string, number[]> | null;
}

export function parseOpenAlexResults(json: unknown, now = Date.now()): OpenWork[] {
  const results = (json as { results?: OpenAlexWork[] })?.results ?? [];
  return results
    .filter((r) => r && (r.title || r.display_name))
    .map((r) =>
      finalize({
        ...base('openalex', now),
        title: String(r.title || r.display_name),
        authors: (r.authorships ?? []).map((a) => a.author?.display_name ?? '').filter(Boolean),
        year: r.publication_year ?? null,
        venue: r.primary_location?.source?.display_name ?? '',
        doi: normalizeDoi(r.doi),
        url: r.primary_location?.landing_page_url || r.id || '',
        oaPdfUrl: r.best_oa_location?.pdf_url || r.open_access?.oa_url || '',
        abstract: invertedIndexToText(r.abstract_inverted_index),
        citedBy: typeof r.cited_by_count === 'number' ? r.cited_by_count : null,
      })
    );
}

interface S2Paper {
  paperId?: string;
  title?: string;
  year?: number | null;
  venue?: string;
  authors?: { name?: string }[];
  externalIds?: { DOI?: string; ArXiv?: string } | null;
  citationCount?: number;
  openAccessPdf?: { url?: string } | null;
  abstract?: string | null;
  url?: string;
}

export function parseSemanticScholarResults(json: unknown, now = Date.now()): OpenWork[] {
  const data = (json as { data?: S2Paper[] })?.data ?? [];
  return data
    .filter((p) => p && p.title)
    .map((p) =>
      finalize({
        ...base('semanticscholar', now),
        title: String(p.title),
        authors: (p.authors ?? []).map((a) => a.name ?? '').filter(Boolean),
        year: p.year ?? null,
        venue: p.venue ?? '',
        doi: normalizeDoi(p.externalIds?.DOI),
        url: p.url || (p.paperId ? `https://www.semanticscholar.org/paper/${p.paperId}` : ''),
        oaPdfUrl: p.openAccessPdf?.url ?? '',
        abstract: p.abstract ?? '',
        citedBy: typeof p.citationCount === 'number' ? p.citationCount : null,
      })
    );
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(block: string, name: string): string {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(block);
  return m ? decodeXml(m[1]) : '';
}

/** Minimal, dependency-free Atom parser for the arXiv API (works in the webview and in Node tests). */
export function parseArxivAtom(xml: string, now = Date.now()): OpenWork[] {
  const entries = xml.split(/<entry>/).slice(1).map((e) => e.split('</entry>')[0]);
  return entries
    .map((e) => {
      const id = tag(e, 'id');
      const pdf = /<link[^>]*title="pdf"[^>]*href="([^"]+)"/.exec(e)?.[1] ?? /<link[^>]*href="([^"]+)"[^>]*title="pdf"/.exec(e)?.[1] ?? '';
      const published = tag(e, 'published');
      const authors = Array.from(e.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)).map((m) => decodeXml(m[1]));
      const doi = tag(e, 'arxiv:doi');
      return finalize({
        ...base('arxiv', now),
        title: tag(e, 'title'),
        authors,
        year: published ? Number(published.slice(0, 4)) || null : null,
        venue: tag(e, 'arxiv:journal_ref') || 'arXiv preprint',
        doi: normalizeDoi(doi),
        url: id,
        oaPdfUrl: pdf,
        abstract: tag(e, 'summary'),
        citedBy: null,
      });
    })
    .filter((w) => w.title.length > 0);
}

interface PubmedSummary {
  uid?: string;
  title?: string;
  pubdate?: string;
  fulljournalname?: string;
  source?: string;
  authors?: { name?: string }[];
  articleids?: { idtype?: string; value?: string }[];
}

export function parsePubmedSummary(json: unknown, now = Date.now()): OpenWork[] {
  const result = (json as { result?: Record<string, PubmedSummary | string[]> })?.result;
  if (!result) return [];
  const uids = (result.uids as string[] | undefined) ?? [];
  return uids
    .map((uid) => result[uid] as PubmedSummary | undefined)
    .filter((r): r is PubmedSummary => Boolean(r && r.title))
    .map((r) => {
      const doi = r.articleids?.find((a) => a.idtype === 'doi')?.value;
      const pmc = r.articleids?.find((a) => a.idtype === 'pmc')?.value;
      return finalize({
        ...base('pubmed', now),
        title: String(r.title).replace(/\.$/, ''),
        authors: (r.authors ?? []).map((a) => a.name ?? '').filter(Boolean),
        year: r.pubdate ? Number(r.pubdate.slice(0, 4)) || null : null,
        venue: r.fulljournalname || r.source || '',
        doi: normalizeDoi(doi),
        url: `https://pubmed.ncbi.nlm.nih.gov/${r.uid}/`,
        oaPdfUrl: pmc ? `https://www.ncbi.nlm.nih.gov/pmc/articles/${pmc}/pdf/` : '',
        abstract: '',
        citedBy: null,
      });
    });
}

export function parseUnpaywall(json: unknown, now = Date.now()): OpenWork | null {
  const j = json as {
    doi?: string;
    title?: string;
    year?: number;
    journal_name?: string;
    z_authors?: { given?: string; family?: string }[] | null;
    best_oa_location?: { url_for_pdf?: string | null; url?: string | null } | null;
    doi_url?: string;
  };
  if (!j || !j.doi) return null;
  return finalize({
    ...base('unpaywall', now),
    title: j.title ?? '',
    authors: (j.z_authors ?? []).map((a) => [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean),
    year: j.year ?? null,
    venue: j.journal_name ?? '',
    doi: normalizeDoi(j.doi),
    url: j.doi_url ?? `https://doi.org/${j.doi}`,
    oaPdfUrl: j.best_oa_location?.url_for_pdf || j.best_oa_location?.url || '',
    abstract: '',
    citedBy: null,
  });
}

export function parseDoiCslJson(json: unknown, now = Date.now()): OpenWork | null {
  const j = json as {
    DOI?: string;
    title?: string | string[];
    author?: { given?: string; family?: string; literal?: string }[];
    issued?: { 'date-parts'?: number[][] };
    'container-title'?: string | string[];
    URL?: string;
    abstract?: string;
    'is-referenced-by-count'?: number;
  };
  if (!j || !j.DOI) return null;
  const title = Array.isArray(j.title) ? j.title[0] ?? '' : j.title ?? '';
  const venue = Array.isArray(j['container-title']) ? j['container-title'][0] ?? '' : j['container-title'] ?? '';
  return finalize({
    ...base('doi', now),
    title,
    authors: (j.author ?? []).map((a) => a.literal || [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean),
    year: j.issued?.['date-parts']?.[0]?.[0] ?? null,
    venue,
    doi: normalizeDoi(j.DOI),
    url: j.URL ?? `https://doi.org/${j.DOI}`,
    oaPdfUrl: '',
    abstract: (j.abstract ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    citedBy: typeof j['is-referenced-by-count'] === 'number' ? j['is-referenced-by-count'] : null,
  });
}

export function mergeOpenWork(a: OpenWork, b: OpenWork): OpenWork {
  const pick = <T>(x: T, y: T) => (x === '' || x === null || (Array.isArray(x) && x.length === 0) ? y : x);
  return {
    key: a.key,
    sources: Array.from(new Set([...a.sources, ...b.sources])),
    title: a.title.length >= b.title.length ? a.title : b.title,
    authors: a.authors.length >= b.authors.length ? a.authors : b.authors,
    year: pick(a.year, b.year),
    venue: pick(a.venue, b.venue),
    doi: pick(a.doi, b.doi),
    url: pick(a.url, b.url),
    oaPdfUrl: pick(a.oaPdfUrl, b.oaPdfUrl),
    abstract: a.abstract.length >= b.abstract.length ? a.abstract : b.abstract,
    citedBy: Math.max(a.citedBy ?? -1, b.citedBy ?? -1) >= 0 ? Math.max(a.citedBy ?? 0, b.citedBy ?? 0) : null,
    fetchedAt: Math.max(a.fetchedAt, b.fetchedAt),
  };
}

/** Merges fetched works into the cache (dedup by DOI, then by normalized title + year). */
export function mergeIntoCache(
  cache: OpenDiscoveryCache,
  works: OpenWork[],
  query?: { q: string; sources: OpenSourceId[]; at: number }
): { cache: OpenDiscoveryCache; added: number; enriched: number } {
  const next: OpenDiscoveryCache = { ...cache, works: { ...cache.works }, queries: [...cache.queries] };
  // Index title keys of DOI'd works so a DOI-less preprint merges into its published version.
  const titleIndex = new Map<string, string>();
  for (const w of Object.values(next.works)) titleIndex.set(`t:${normTitle(w.title).slice(0, 120)}|${w.year ?? ''}`, w.key);
  let added = 0;
  let enriched = 0;
  const keys: string[] = [];
  for (const w of works) {
    const tKey = `t:${normTitle(w.title).slice(0, 120)}|${w.year ?? ''}`;
    const existingKey = next.works[w.key] ? w.key : titleIndex.get(tKey);
    if (existingKey && next.works[existingKey]) {
      next.works[existingKey] = mergeOpenWork(next.works[existingKey], w);
      enriched++;
      keys.push(existingKey);
    } else {
      next.works[w.key] = w;
      titleIndex.set(tKey, w.key);
      added++;
      keys.push(w.key);
    }
  }
  const all = Object.values(next.works);
  if (all.length > MAX_CACHED_WORKS) {
    all.sort((x, y) => y.fetchedAt - x.fetchedAt);
    next.works = Object.fromEntries(all.slice(0, MAX_CACHED_WORKS).map((w) => [w.key, w]));
  }
  if (query) next.queries = [{ ...query, keys: Array.from(new Set(keys)) }, ...next.queries].slice(0, 40);
  return { cache: next, added, enriched };
}

export interface OpenFilter {
  text: string;
  source: OpenSourceId | 'all';
  oaOnly: boolean;
  yearMin: number | null;
  sort: 'relevance' | 'year' | 'cited';
}

/** Instant, offline filtering over the cached pool (never touches the network). */
export function filterOpenWorks(cache: OpenDiscoveryCache, f: OpenFilter): OpenWork[] {
  const tokens = f.text
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 1);
  const scored: { w: OpenWork; s: number }[] = [];
  for (const w of Object.values(cache.works)) {
    if (f.source !== 'all' && !w.sources.includes(f.source)) continue;
    if (f.oaOnly && !w.oaPdfUrl) continue;
    if (f.yearMin !== null && (w.year ?? 0) < f.yearMin) continue;
    let s = 0;
    if (tokens.length) {
      const title = w.title.toLowerCase();
      const hay = `${title} ${w.authors.join(' ').toLowerCase()} ${w.venue.toLowerCase()} ${w.abstract.toLowerCase()}`;
      if (!tokens.every((t) => hay.includes(t))) continue;
      s = tokens.reduce((acc, t) => acc + (title.includes(t) ? 3 : 1), 0);
    }
    scored.push({ w, s });
  }
  scored.sort((a, b) => {
    if (f.sort === 'year') return (b.w.year ?? 0) - (a.w.year ?? 0);
    if (f.sort === 'cited') return (b.w.citedBy ?? -1) - (a.w.citedBy ?? -1);
    return b.s - a.s || (b.w.citedBy ?? 0) - (a.w.citedBy ?? 0);
  });
  return scored.map((x) => x.w);
}

export function buildOpenCitekey(w: Pick<OpenWork, 'authors' | 'year' | 'title'>): string {
  const surname = (w.authors[0] ?? 'anon').trim().split(/\s+/).pop() ?? 'anon';
  const firstWord = w.title.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ').find((t) => t.length > 3) ?? '';
  return `${surname.toLowerCase().replace(/[^a-z0-9]/g, '')}${w.year ?? 'nd'}${firstWord}`;
}

/** Crossref `/works?query…` results as cache records (parsing shared with the reference look-up). */
export function parseCrossrefWorksForCache(json: unknown, now = Date.now()): OpenWork[] {
  return parseCrossrefResponse(json).map((w) =>
    finalize({
      ...base('crossref', now),
      title: w.title,
      authors: w.authors,
      year: w.year,
      venue: w.venue,
      doi: w.doi,
      url: w.doi ? `https://doi.org/${w.doi}` : w.url,
      abstract: w.abstract,
      citedBy: w.citedBy,
    })
  );
}
