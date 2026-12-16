import type { DocRecord } from './bridge';
import type { Evidence } from './research_project';
import type { OpenWork } from './open_discovery_core';
import { externalHttpUrl } from './open_external';
import { doiUrl } from './doi_url';
import { fetchScholarlyJson } from './scholarly_fetch';
import { isSampleDoc } from './sample_library';
import { tokens, fold, matches } from './discovery_core';

export interface Lead {
  title: string;
  byline: string;
  origin: string;
  abstract: string;
  url: string;
  docId: string;
  evidence?: Evidence;
}

export interface Results {
  query: string;
  coverage: string;
  leads: Lead[];
}

const doiKey = (raw: string | null) => String(raw || '').trim()
  .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '').toLowerCase();

export function sourceUrl(raw: string) {
  const value = raw.trim();
  return /^(?:doi:\s*)?10\.\d{4,9}\/\S+$/i.test(value) ? doiUrl(value) : externalHttpUrl(value);
}

export function librarySearch(query: string, docs: DocRecord[], evidence: Evidence[], scope: string): Results {
  const terms = tokens(query);
  const excerpts = new Map<string, Evidence>();
  for (const e of evidence) {
    if (!excerpts.has(e.docId) && matches(fold(e.text), terms)) excerpts.set(e.docId, e);
  }
  const ranked: { rank: number; lead: Lead }[] = [];
  let scanned = 0;
  for (const d of docs) {
    if (isSampleDoc(d.id)) continue;
    scanned++;
    const title = d.title || d.citekey || 'Untitled reference';
    const meta = [d.authors_display, d.year, d.venue].filter(Boolean).join(' · ');
    const quote = excerpts.get(d.id);
    const text = [title, meta, d.doi, ...d.tags, ...d.auto_tags, d.abstract_text].join(' ');
    if (!terms.length || (!quote && !matches(fold(text), terms))) continue;
    ranked.push({
      rank: (matches(fold(title), terms) ? 2 : 0) + (quote ? 1 : 0),
      lead: { title, byline: meta, origin: 'Library', abstract: d.abstract_text, docId: d.id, evidence: quote,
        url: d.doi ? sourceUrl(d.doi) : '' },
    });
  }
  ranked.sort((a, b) => b.rank - a.rank);
  return { query, coverage: `${scope} · ${ranked.length} matches in ${scanned} records and their project excerpts`,
    leads: ranked.map(r => r.lead) };
}

export function abstractClue(abstract: string, query: string) {
  const terms = tokens(query);
  const lines = abstract.split(/(?<=[.!?])\s+/).filter(Boolean);
  let best = '', score = -1;
  for (const line of lines) {
    const text = fold(line);
    const n = terms.filter(t => text.includes(t)).length * 2 +
      Number(/\b(defined?|distinguish|assume|classify|procedure|measured?|whereas)\b/i.test(line));
    if (n > score) { best = line; score = n; }
  }
  return best.length > 440 ? best.slice(0, 440) + '…' : best;
}

export async function publicSearch(query: string, docs: DocRecord[], fetchJson: (url: string) => Promise<unknown> = fetchScholarlyJson): Promise<Results> {
  const { parseOpenAlexResults, parseCrossrefWorksForCache, mergeOpenWork } = await import('./open_discovery_core');
  const q = encodeURIComponent(query);
  const services = [
    { name: 'OpenAlex', url: `https://api.openalex.org/works?search=${q}&per-page=20`,
      parse: (data: unknown) => {
        if (!Array.isArray((data as { results?: unknown })?.results)) throw new Error();
        return parseOpenAlexResults(data);
      } },
    { name: 'Crossref', url: `https://api.crossref.org/works?query.bibliographic=${q}&rows=20&select=DOI,title,author,issued,published-print,published-online,container-title,type,abstract,URL`,
      parse: (data: unknown) => {
        if (!Array.isArray((data as { message?: { items?: unknown } })?.message?.items)) throw new Error();
        return parseCrossrefWorksForCache(data);
      } },
  ];
  const batches = await Promise.allSettled(services.map(async s => s.parse(await fetchJson(s.url))));
  const local = new Map<string, string>();
  for (const d of docs) {
    if (isSampleDoc(d.id)) continue;
    const doi = doiKey(d.doi);
    if (doi) local.set(doi, local.has(doi) ? '' : d.id);
  }
  const works: OpenWork[] = [];
  const unique = new Map<string, number>();
  const coverage = batches.map((batch, i) => {
    const name = services[i].name;
    if (batch.status === 'rejected') return `${name} unavailable · check connection or API settings and retry`;
    for (const w of batch.value as OpenWork[]) {
      const doi = doiKey(w.doi);
      const index = doi ? unique.get(doi) : undefined;
      if (index !== undefined) works[index] = mergeOpenWork(works[index], w);
      else {
        if (doi) unique.set(doi, works.length);
        works.push(w);
      }
    }
    return `${name} returned ${batch.value.length}`;
  });
  const leads = works.map(w => ({
    title: String(w.title), byline: [w.authors.join(', '), w.year, w.venue].filter(Boolean).join(' · '),
    origin: w.sources.map(s => s === 'openalex' ? 'OpenAlex' : 'Crossref').join(' + '),
    abstract: String(w.abstract || ''), url: sourceUrl(doiKey(w.doi)) || externalHttpUrl(String(w.url || '')),
    docId: local.get(doiKey(w.doi)) || '',
  }));
  return { query, leads, coverage: coverage.join(' · ') + ` · ${leads.length} leads after DOI matching` };
}
