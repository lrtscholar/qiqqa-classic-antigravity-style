// "Check the papers this paper cites": takes the paper's reference list (OpenAlex
// `referenced_works`, from the cache the Citation Galaxy and the reader's References tab use, and
// fetched only when it is not cached yet), looks up the DOIs of the cited works, and runs the
// same Crossref retraction check as the library on them. Runs only when the user asks.

import { chunk } from './citation_refs_core';
import { fetchReferenceLists, loadRefCache } from './citation_refs';
import { normalizeDoi } from './metadata_resolve_core';
import { checkRetractions, retractionRecord, statusOf, type RetractionNotice, type RetractionStatus } from './retraction_check';
import { fetchScholarlyJson } from './scholarly_fetch';

export interface CitedWork {
  /** OpenAlex id, e.g. "W2041144232". */
  id: string;
  doi: string;
  title: string;
  year: number | null;
}

export interface CitedRetractionReport {
  /** References in the paper's list. */
  cited: number;
  /** Of those, how many have a DOI (only those can be checked). */
  withDoi: number;
  checked: number;
  flagged: { work: CitedWork; status: RetractionStatus; notices: RetractionNotice[] }[];
  notInCrossref: number;
  failed: number;
  /** Why nothing could be checked (no DOI, no reference list), else null. */
  problem: string | null;
}

/** Reads `{results:[{id, doi, display_name, publication_year}]}` from an OpenAlex works answer. */
export function citedWorksFromOpenAlex(json: unknown): CitedWork[] {
  const results = (json as { results?: unknown[] } | null)?.results;
  const out: CitedWork[] = [];
  for (const raw of Array.isArray(results) ? results : []) {
    const r = raw as { id?: unknown; doi?: unknown; display_name?: unknown; title?: unknown; publication_year?: unknown } | null;
    const id = /(W\d+)\s*$/i.exec(String(r?.id ?? ''))?.[1]?.toUpperCase() ?? '';
    if (!id) continue;
    const year = Number(r?.publication_year);
    out.push({
      id,
      doi: normalizeDoi(typeof r?.doi === 'string' ? r.doi : ''),
      title: String(r?.display_name ?? r?.title ?? '').trim(),
      year: Number.isFinite(year) && year > 0 ? year : null,
    });
  }
  return out;
}

export interface CitedCheckDeps {
  fetchJson?: (url: string) => Promise<unknown>;
  /** Reference ids of the paper (default: the cached OpenAlex list, fetched when missing). */
  referenceIds?: (doi: string) => Promise<string[] | null>;
  onProgress?: (text: string) => void;
}

async function defaultReferenceIds(doi: string): Promise<string[] | null> {
  const key = normalizeDoi(doi);
  if (!loadRefCache().byDoi[key]) await fetchReferenceLists([{ doi } as Parameters<typeof fetchReferenceLists>[0][number]], true);
  return loadRefCache().byDoi[key]?.refs ?? null;
}

/** Checks the works a paper cites for retractions and expressions of concern. */
export async function checkCitedRetractions(doi: string | null | undefined, deps: CitedCheckDeps = {}): Promise<CitedRetractionReport> {
  const empty: CitedRetractionReport = { cited: 0, withDoi: 0, checked: 0, flagged: [], notInCrossref: 0, failed: 0, problem: null };
  if (!normalizeDoi(doi)) return { ...empty, problem: 'This paper has no DOI, so its reference list cannot be looked up.' };
  const fetchJson = deps.fetchJson ?? ((url: string) => fetchScholarlyJson(url));
  deps.onProgress?.('Getting the reference list from OpenAlex…');
  const ids = await (deps.referenceIds ?? defaultReferenceIds)(String(doi));
  if (!ids) return { ...empty, problem: 'OpenAlex has no reference list for this DOI.' };
  if (!ids.length) return { ...empty, problem: 'OpenAlex lists no references for this paper.' };
  const works: CitedWork[] = [];
  for (const batch of chunk(ids, 50)) {
    deps.onProgress?.(`Looking up the cited works (${works.length} of ${ids.length})…`);
    works.push(...citedWorksFromOpenAlex(await fetchJson(`https://api.openalex.org/works?filter=openalex:${batch.join('|')}&select=id,doi,display_name,publication_year&per-page=50`)));
  }
  const withDoi = works.filter((w) => w.doi);
  const res = await checkRetractions(
    withDoi.map((w) => w.doi),
    { fetchJson: deps.fetchJson, onProgress: (done, total) => deps.onProgress?.(`Checking the cited works with Crossref: ${done} of ${total}…`) }
  );
  const flagged: CitedRetractionReport['flagged'] = [];
  for (const w of withDoi) {
    const rec = retractionRecord(w.doi);
    const status = statusOf(rec);
    if ((status === 'retracted' || status === 'concern') && rec) flagged.push({ work: w, status, notices: rec.notices });
  }
  return { cited: ids.length, withDoi: withDoi.length, checked: res.checked, flagged, notInCrossref: res.notInCrossref.length, failed: res.failed.length, problem: null };
}
