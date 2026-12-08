// Fetches and caches reference lists from OpenAlex for the Citation Galaxy, and snowballs from
// seed papers through real references (backward) and citing works (forward). Runs only when the
// user presses a button; results are cached locally so the galaxy works offline afterwards.

import type { DocRecord } from './bridge';
import {
  chunk,
  countBackward,
  doisToFetch,
  emptyRefCache,
  parseReferenceBatch,
  rankSnowball,
  shortOpenAlexId,
  validateRefCache,
  type RefCache,
  type SnowballHit,
} from './citation_refs_core';
import { loadLocalJson, onLocalStoreChange, saveLocalJson } from './local_store';
import { normalizeDoi } from './metadata_resolve_core';
import { fetchScholarlyJson } from './scholarly_fetch';

const KEY = 'folio_citation_refs_v1';
const SNOWBALL_SELECT = 'id,doi,title,display_name,publication_year,type,authorships,primary_location,biblio,cited_by_count,best_oa_location,open_access,referenced_works';

/** Parsed once, then kept in memory until the next save (galaxy views re-render often). */
let memo: RefCache | null = null;
// A vault restore or another write replaces the stored lists: read them again next time.
onLocalStoreChange((key) => {
  if (key === KEY) memo = null;
});

export function loadRefCache(): RefCache {
  if (!memo) memo = loadLocalJson(KEY, 'the reference lists cache', validateRefCache, emptyRefCache);
  return memo;
}

function saveRefCache(c: RefCache): boolean {
  memo = c;
  return saveLocalJson(KEY, c, 'the reference lists cache');
}

/** OpenAlex filter values are separated by | and , so DOIs holding those cannot be batched. */
function batchable(doi: string): boolean {
  return !/[|,]/.test(doi);
}

export interface RefFetchReport {
  asked: number;
  found: number;
  unknown: number;
  error: string | null;
  /** The lists were fetched but could not be saved on this computer (they last until reload). */
  notSaved: boolean;
}

/** Fetches reference lists for the documents' DOIs that are not cached yet. */
export async function fetchReferenceLists(docs: DocRecord[], retryUnknown = false): Promise<RefFetchReport> {
  const cache = loadRefCache();
  const todo = doisToFetch(docs.map((d) => d.doi ?? ''), cache, Date.now(), undefined, retryUnknown).filter(batchable);
  let found = 0;
  let error: string | null = null;
  for (const batch of chunk(todo, 40)) {
    try {
      const json = await fetchScholarlyJson(
        `https://api.openalex.org/works?filter=doi:${batch.map(encodeURIComponent).join('|')}&select=id,doi,referenced_works&per-page=50`
      );
      const got = parseReferenceBatch(json);
      for (const d of batch) {
        cache.byDoi[d] = got[d] ?? null;
        if (got[d]) found++;
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      break;
    }
  }
  const notSaved = todo.length > 0 && !saveRefCache(cache);
  const unknown = todo.filter((d) => cache.byDoi[d] === null).length;
  return { asked: todo.length, found, unknown, error, notSaved };
}

export interface RefCoverage {
  withDoi: number;
  withRefs: number;
}

export function referenceCoverage(docs: DocRecord[], cache: RefCache = loadRefCache()): RefCoverage {
  let withDoi = 0;
  let withRefs = 0;
  for (const d of docs) {
    if (!d.doi) continue;
    withDoi++;
    if (cache.byDoi[normalizeDoi(d.doi)]) withRefs++;
  }
  return { withDoi, withRefs };
}

export interface SnowballResult {
  hits: SnowballHit[];
  seedsUsed: number;
  error: string | null;
  /** One of the two OpenAlex requests failed: the hits are only half the picture. */
  partial: string | null;
}

/**
 * Snowballs from seed papers with a DOI: the works their bibliographies list (backward) and the
 * works that cite them (forward), ranked by how many seeds each one connects to.
 */
export async function snowballViaOpenAlex(seeds: DocRecord[], library: DocRecord[]): Promise<SnowballResult> {
  const withDoi = seeds.filter((s) => s.doi);
  if (!withDoi.length) return { hits: [], seedsUsed: 0, error: 'none of the seed papers has a DOI', partial: null };
  const rep = await fetchReferenceLists(withDoi);
  const cache = loadRefCache();
  const entries = withDoi.map((s) => cache.byDoi[normalizeDoi(s.doi!)]).filter((e): e is NonNullable<typeof e> => Boolean(e));
  if (!entries.length) return { hits: [], seedsUsed: 0, error: rep.error ?? 'OpenAlex does not know the seed papers’ DOIs', partial: null };
  const seedIds = new Set(entries.map((e) => e.id));
  const backward = countBackward(entries.map((e) => e.refs));
  const topRefs = [...backward.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([id]) => id);
  const details: unknown[] = [];
  const forward = new Map<string, number>();
  const errors: string[] = [];
  const [back, fwd] = await Promise.allSettled([
    topRefs.length
      ? fetchScholarlyJson<{ results?: unknown[] }>(`https://api.openalex.org/works?filter=openalex:${topRefs.join('|')}&select=${SNOWBALL_SELECT}&per-page=50`)
      : Promise.resolve({ results: [] }),
    fetchScholarlyJson<{ results?: unknown[] }>(
      `https://api.openalex.org/works?filter=cites:${[...seedIds].join('|')}&sort=cited_by_count:desc&select=${SNOWBALL_SELECT}&per-page=40`
    ),
  ]);
  if (back.status === 'fulfilled') details.push(...(back.value.results ?? []));
  else errors.push(`references: ${back.reason instanceof Error ? back.reason.message : String(back.reason)}`);
  if (fwd.status === 'fulfilled') {
    for (const w of fwd.value.results ?? []) {
      const refs = ((w as { referenced_works?: unknown[] }).referenced_works ?? []).map(shortOpenAlexId);
      forward.set(shortOpenAlexId((w as { id?: string }).id), refs.filter((r) => seedIds.has(r)).length);
      details.push(w);
    }
  } else errors.push(`citations: ${fwd.reason instanceof Error ? fwd.reason.message : String(fwd.reason)}`);
  const libDois = new Set(library.map((d) => normalizeDoi(d.doi)).filter(Boolean));
  const libTitles = new Set(library.map((d) => d.title.toLowerCase().trim()));
  const hits = rankSnowball(details, backward, forward, libDois, libTitles).filter((h) => !seedIds.has(h.openAlexId));
  return { hits, seedsUsed: entries.length, error: errors.length === 2 ? errors.join('; ') : null, partial: errors.length === 1 ? errors[0] : null };
}
