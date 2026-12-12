// Real reference lists for the Citation Galaxy (pure core, unit-tested). OpenAlex publishes each
// work's `referenced_works` (OpenAlex ids). With those, "A cites B" is a fact from the paper's
// bibliography instead of a guess from shared words, and bibliographic coupling counts shared
// references instead of shared tags.

import { normalizeDoi, parseOpenAlexItem, type ResolvedWork } from './metadata_resolve_core';

export interface RefEntry {
  /** OpenAlex id of the work, e.g. "W2041144232". */
  id: string;
  /** OpenAlex ids of the works it cites. */
  refs: string[];
  fetchedAt: number;
}

export interface RefCache {
  version: 1;
  /** Keyed by normalized DOI. `null` means OpenAlex had no work for that DOI when asked. */
  byDoi: Record<string, RefEntry | null>;
}

export function emptyRefCache(): RefCache {
  return { version: 1, byDoi: {} };
}

export function shortOpenAlexId(raw: unknown): string {
  const m = /(W\d+)\s*$/i.exec(String(raw ?? ''));
  return m ? m[1].toUpperCase() : '';
}

/** Validates a stored cache; bad entries are dropped, not guessed at. */
export function validateRefCache(v: unknown): RefCache | null {
  const r = v as { version?: unknown; byDoi?: unknown } | null;
  if (!r || typeof r !== 'object' || r.version !== 1 || !r.byDoi || typeof r.byDoi !== 'object') return null;
  const out = emptyRefCache();
  for (const [doi, e] of Object.entries(r.byDoi as Record<string, unknown>)) {
    if (e === null) {
      out.byDoi[doi] = null;
      continue;
    }
    const x = e as Partial<RefEntry>;
    if (typeof x?.id === 'string' && Array.isArray(x.refs) && typeof x.fetchedAt === 'number') {
      out.byDoi[doi] = { id: x.id, refs: x.refs.filter((s): s is string => typeof s === 'string'), fetchedAt: x.fetchedAt };
    }
  }
  return out;
}

/** Parses `/works?filter=doi:a|b&select=id,doi,referenced_works`. */
export function parseReferenceBatch(json: unknown, now = Date.now()): Record<string, RefEntry> {
  const out: Record<string, RefEntry> = {};
  const results = (json as { results?: { id?: string; doi?: string; referenced_works?: unknown[] }[] } | null)?.results ?? [];
  for (const w of results) {
    const doi = normalizeDoi(w.doi);
    const id = shortOpenAlexId(w.id);
    if (!doi || !id) continue;
    out[doi] = { id, refs: (w.referenced_works ?? []).map(shortOpenAlexId).filter(Boolean), fetchedAt: now };
  }
  return out;
}

/**
 * DOIs worth asking about: valid ones never asked before, and lists older than `maxAgeMs`
 * (papers gain no new references, but OpenAlex fixes its parsing). With `retryUnknown`, DOIs
 * OpenAlex did not know last time are asked again.
 */
export function doisToFetch(dois: string[], cache: RefCache, now = Date.now(), maxAgeMs = 90 * 864e5, retryUnknown = false): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of dois) {
    const d = normalizeDoi(raw);
    if (!/^10\.\d{4,9}\/\S+$/.test(d) || seen.has(d)) continue;
    seen.add(d);
    const e = cache.byDoi[d];
    if (e === undefined || (e === null && retryUnknown) || (e && now - e.fetchedAt > maxAgeMs)) out.push(d);
  }
  return out;
}

export function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

export interface DocRefInfo {
  docId: string;
  doi: string | null;
}

/** Library-internal citation pairs [citingDocId, citedDocId] proven by reference lists. */
export function citationPairs(docs: DocRefInfo[], cache: RefCache): [string, string][] {
  const idToDoc = new Map<string, string>();
  for (const d of docs) {
    const e = d.doi ? cache.byDoi[normalizeDoi(d.doi)] : undefined;
    if (e) idToDoc.set(e.id, d.docId);
  }
  const pairs: [string, string][] = [];
  for (const d of docs) {
    const e = d.doi ? cache.byDoi[normalizeDoi(d.doi)] : undefined;
    if (!e) continue;
    for (const r of e.refs) {
      const target = idToDoc.get(r);
      if (target && target !== d.docId) pairs.push([d.docId, target]);
    }
  }
  return pairs;
}

/** The reference set of a document, or null when its reference list is unknown. */
export function refSetOf(doi: string | null, cache: RefCache): Set<string> | null {
  const e = doi ? cache.byDoi[normalizeDoi(doi)] : undefined;
  return e ? new Set(e.refs) : null;
}

export interface SnowballHit {
  work: ResolvedWork;
  openAlexId: string;
  /** Seeds whose bibliography lists this work. */
  citedBySeeds: number;
  /** Seeds this work cites. */
  citesSeeds: number;
}

/**
 * Ranks snowball candidates: works linked to more seeds first (Litmaps/ResearchRabbit style),
 * then by citation count. Works already in the library are dropped.
 */
export function rankSnowball(
  details: unknown[],
  backward: Map<string, number>,
  forward: Map<string, number>,
  libraryDois: Set<string>,
  libraryTitles: Set<string>
): SnowballHit[] {
  const out: SnowballHit[] = [];
  const seen = new Set<string>();
  for (const raw of details) {
    const id = shortOpenAlexId((raw as { id?: string } | null)?.id);
    const work = parseOpenAlexItem(raw);
    if (!id || !work || seen.has(id)) continue;
    seen.add(id);
    if ((work.doi && libraryDois.has(work.doi)) || libraryTitles.has(work.title.toLowerCase().trim())) continue;
    out.push({ work, openAlexId: id, citedBySeeds: backward.get(id) ?? 0, citesSeeds: forward.get(id) ?? 0 });
  }
  return out.sort(
    (a, b) => b.citedBySeeds + b.citesSeeds - (a.citedBySeeds + a.citesSeeds) || (b.work.citedBy ?? 0) - (a.work.citedBy ?? 0)
  );
}

/** Counts how many seeds list each referenced work. */
export function countBackward(seedRefs: string[][]): Map<string, number> {
  const m = new Map<string, number>();
  for (const refs of seedRefs) for (const r of new Set(refs)) m.set(r, (m.get(r) ?? 0) + 1);
  return m;
}

/**
 * Automatic "cites / cited by" links of one record inside the library, from the cached
 * reference lists: `cites` are records in its reference list, `citedBy` records whose
 * reference list holds it. `known` is false when the record's own list was never fetched.
 */
export function citationLinksOf(docId: string, pairs: [string, string][], ownListKnown: boolean): { cites: string[]; citedBy: string[]; known: boolean } {
  const cites: string[] = [];
  const citedBy: string[] = [];
  for (const [from, to] of pairs) {
    if (from === docId && !cites.includes(to)) cites.push(to);
    if (to === docId && !citedBy.includes(from)) citedBy.push(from);
  }
  return { cites, citedBy, known: ownListKnown };
}
