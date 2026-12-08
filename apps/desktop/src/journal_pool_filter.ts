// Pure in-memory (zero network) filter engine for the downloaded Journal Watch pool.

import type { DocRecord } from './bridge';
import type {
  JournalAlertsPersistedState,
  JournalRankTier,
  JournalWorkItemDto,
  PoolRankFilter,
  PoolSortMode,
  PoolStatusFilter,
  ResearchFieldId,
} from './journal_catalog';
import { normalizeFieldId } from './journal_pool_state';
import { addWordScores, itemsMatching, readyPoolIndex, scanMatches, type PoolIndex } from './journal_pool_index';

// ============================================================================
// Pure In-Memory (< 1ms, Zero Network Calls!) Local Pool Filter Engine
// ============================================================================

export interface LibraryFacts {
  dois: Set<string>;
  terms: Set<string>;
}

/** How many leading records give the library vocabulary used by relevance. */
const LIB_TERM_DOCS = 60;

interface LibrarySnapshot {
  facts: LibraryFacts;
  /** The values the facts were built from, to notice records added, removed or edited in place. */
  dois: (string | null | undefined)[];
  titles: string[];
  tags: (string[] | undefined)[];
  tagCounts: number[];
}

/**
 * Library DOIs and vocabulary. The library array is changed in place (imports, captures, DOI
 * edits), so the cache is checked against the DOI of every record and the titles and tags of the
 * first records: a reference comparison per record, about 10 microseconds for 5,000 records.
 */
const libCache = new WeakMap<DocRecord[], LibrarySnapshot>();

function snapshotHolds(snap: LibrarySnapshot, docs: DocRecord[]): boolean {
  if (snap.dois.length !== docs.length) return false;
  for (let i = 0; i < docs.length; i++) if (docs[i].doi !== snap.dois[i]) return false;
  for (let i = 0; i < snap.titles.length; i++) {
    const d = docs[i];
    if (d.title !== snap.titles[i] || d.tags !== snap.tags[i] || (d.tags?.length ?? 0) !== snap.tagCounts[i]) return false;
  }
  return true;
}

/** The library's DOIs and leading vocabulary. The same object comes back until the library changes. */
export function libraryFacts(docs: DocRecord[]): LibraryFacts {
  const cached = libCache.get(docs);
  if (cached && snapshotHolds(cached, docs)) return cached.facts;
  const lead = docs.slice(0, LIB_TERM_DOCS);
  const terms = new Set<string>();
  for (const d of lead) {
    for (const tok of `${d.title} ${d.tags?.join(' ') ?? ''}`.toLowerCase().split(/[^a-z0-9]+/)) if (tok.length >= 5) terms.add(tok);
  }
  const facts = { dois: new Set(docs.map((d) => (d.doi ?? '').toLowerCase()).filter(Boolean)), terms };
  libCache.set(docs, {
    facts,
    dois: docs.map((d) => d.doi),
    titles: lead.map((d) => d.title),
    tags: lead.map((d) => d.tags),
    tagCounts: lead.map((d) => d.tags?.length ?? 0),
  });
  return facts;
}

/** 2.5 points per occurrence of a library word in an item's title and abstract, cached per index and library. */
const overlapCache = new WeakMap<Set<string>, WeakMap<PoolIndex, Float64Array>>();

function libraryOverlap(index: PoolIndex, libTerms: Set<string>): Float64Array {
  let byIndex = overlapCache.get(libTerms);
  if (!byIndex) overlapCache.set(libTerms, (byIndex = new WeakMap()));
  let v = byIndex.get(index);
  if (!v) {
    v = new Float64Array(index.size);
    for (const w of libTerms) addWordScores(index, w, 2.5, v);
    byIndex.set(index, v);
  }
  return v;
}

const rankWeight = (r?: JournalRankTier): number => (r === 'Nature/Science' ? 3 : r === 'ABDC A*' ? 2 : 1);

interface PoolOrders {
  /** Positions sorted newest first, most cited first, and by rank then citations. */
  date: Uint32Array;
  cites: Uint32Array;
  rank: Uint32Array;
  /** Relevance base per position: rank weight and citations. */
  base: Float64Array;
}

/**
 * Sort orders per pool array, computed once. Pool arrays and their items are never changed in
 * place (a sync builds a new array, see journal_pool_perf.test.ts), so the orders stay valid.
 */
const orderCache = new WeakMap<JournalWorkItemDto[], PoolOrders>();

function poolOrders(pool: JournalWorkItemDto[]): PoolOrders {
  let o = orderCache.get(pool);
  if (!o) {
    const idx = Array.from(pool.keys());
    const dateKey = pool.map((it) => it.published_date || String(it.year ?? ''));
    const cites = pool.map((it) => it.cited_by_count || 0);
    const rw = pool.map((it) => rankWeight(it.rank));
    o = {
      date: Uint32Array.from([...idx].sort((a, b) => (dateKey[a] < dateKey[b] ? 1 : dateKey[a] > dateKey[b] ? -1 : a - b))),
      cites: Uint32Array.from([...idx].sort((a, b) => cites[b] - cites[a] || a - b)),
      rank: Uint32Array.from([...idx].sort((a, b) => rw[b] - rw[a] || cites[b] - cites[a] || a - b)),
      base: Float64Array.from(idx, (i) => rw[i] * 4 + Math.min(15, Math.log1p(cites[i]) * 3)),
    };
    orderCache.set(pool, o);
  }
  return o;
}

/** Reused, zeroed buffers for relevance scoring: allocating them per keystroke fed the garbage collector. */
const scratchBufs: Float64Array[] = [new Float64Array(0), new Float64Array(0)];
function scratch(slot: 0 | 1, n: number): Float64Array {
  if (scratchBufs[slot].length < n) scratchBufs[slot] = new Float64Array(Math.max(n, scratchBufs[slot].length * 2));
  const view = scratchBufs[slot].subarray(0, n);
  view.fill(0);
  return view;
}

export function filterDownloadedPoolSync(
  st: JournalAlertsPersistedState,
  docs: DocRecord[],
  overrides?: Partial<{
    rankFilter: PoolRankFilter;
    fieldId: ResearchFieldId | 'ALL_FIELDS' | 'saved_alerts';
    issn: string;
    query: string;
    statusFilter: PoolStatusFilter;
    yearMin: number;
    minCitations: number;
    sortBy: PoolSortMode;
  }>
): JournalWorkItemDto[] {
  const rankFilter = overrides?.rankFilter ?? st.rankFilter;
  const fieldId = overrides?.fieldId ?? st.activeFieldId;
  const issn = (overrides?.issn ?? st.selectedJournalIssn).trim().toUpperCase();
  const statusFilter = overrides?.statusFilter ?? st.statusFilter;
  const yearMin = overrides?.yearMin ?? st.yearMinFilter;
  const minCitations = overrides?.minCitations ?? st.minCitationsFilter;
  const sortBy = overrides?.sortBy ?? st.sortBy;

  let activeQuery = (overrides?.query ?? st.searchQuery).trim();
  let alertIssns: Set<string> | null = null;
  if (fieldId === 'saved_alerts') {
    const al = st.savedAlerts.find((a) => a.id === st.activeAlertId) ?? st.savedAlerts[0];
    if (al) {
      if (al.issns.length > 0) alertIssns = new Set(al.issns.map((x) => x.toUpperCase()));
      if (al.query && !activeQuery) activeQuery = al.query;
    }
  }

  const dismissedSet = new Set(st.dismissedDois.map((d) => d.toLowerCase()));
  const readSet = new Set(st.readDois.map((d) => d.toLowerCase()));
  const starSet = new Set(st.starredDois.map((d) => d.toLowerCase()));
  const { dois: libDois, terms: libTerms } = libraryFacts(docs);
  const watchedLower = st.watchedAuthors.map((a) => a.toLowerCase()).filter(Boolean);

  // Parse simple Boolean/exclude query tokens (`-exclude`, `OR`, space-separated terms)
  const rawParts = activeQuery.toLowerCase().split(/\s+/).filter(Boolean);
  const excludeTerms = rawParts.filter((p) => p.startsWith('-') && p.length > 1).map((p) => p.slice(1));
  const hasOr = rawParts.includes('or');
  const posTerms = rawParts.filter((p) => !p.startsWith('-') && p !== 'or' && p !== 'and');

  const normalizedTarget = fieldId !== 'ALL_FIELDS' && fieldId !== 'saved_alerts' ? normalizeFieldId(fieldId) : 'ALL_FIELDS';
  const pool = st.localPool;
  const needsText = posTerms.length > 0 || excludeTerms.length > 0 || sortBy === 'relevance';
  // The word index answers text terms. Until its idle-time build has run, a search falls back to
  // a plain substring scan (a few ms once), never to building the index on the keystroke.
  const index = needsText ? readyPoolIndex(pool) : null;
  const termBits = (t: string): Uint8Array => (index ? itemsMatching(index, t) : scanMatches(pool, t));
  const excludeBits = excludeTerms.map(termBits);
  const posBits = posTerms.map(termBits);

  const orders = poolOrders(pool);
  // Walk the pool in the requested order, so the matches come out already sorted.
  const walk = sortBy === 'is-referenced-by-count' ? orders.cites : sortBy === 'rank' ? orders.rank : orders.date;
  const anyDoiSets = dismissedSet.size > 0 || statusFilter === 'unread' || statusFilter === 'starred' || statusFilter === 'in_library';
  const matchIdx: number[] = [];
  for (let k = 0; k < walk.length; k++) {
    const i = sortBy === 'relevance' ? k : walk[k];
    // Live objects: citations, rank, dates and links are always the pool's current values.
    const it = pool[i];
    if (rankFilter !== 'ALL' && it.rank !== rankFilter) continue;
    if (normalizedTarget !== 'ALL_FIELDS' && it.fieldId !== normalizedTarget) continue;
    if (yearMin > 0 && (it.year ?? 0) < yearMin) continue;
    if (minCitations > 0 && (it.cited_by_count ?? 0) < minCitations) continue;
    if (excludeBits.length && excludeBits.some((b) => b[i] === 1)) continue;
    if (posBits.length > 0 && !(hasOr ? posBits.some((b) => b[i] === 1) : posBits.every((b) => b[i] === 1))) continue;
    if (alertIssns && alertIssns.size > 0 && !it.issns.some((x) => alertIssns!.has(x.toUpperCase()))) continue;
    if (issn && !it.issns.some((x) => x.toUpperCase() === issn)) continue;
    if (anyDoiSets) {
      const doiLower = it.doi.toLowerCase();
      if (dismissedSet.has(doiLower)) continue;
      if (statusFilter === 'unread' && (readSet.has(doiLower) || libDois.has(doiLower))) continue;
      if (statusFilter === 'starred' && !starSet.has(doiLower)) continue;
      if (statusFilter === 'in_library' && !libDois.has(doiLower)) continue;
    }
    if (statusFilter === 'watched_authors') {
      const a = it.authors_display.toLowerCase();
      if (!watchedLower.some((w) => a.includes(w))) continue;
    }
    matchIdx.push(i);
  }

  if (sortBy === 'relevance') {
    const lib = index ? libraryOverlap(index, libTerms) : null;
    // Query words: 6 points per occurrence, added along each word's own item list.
    const termScore = scratch(0, pool.length);
    if (index) for (const t of new Set(posTerms)) addWordScores(index, t, 6, termScore);
    // Sort keys: score (descending) packed with the position as tie-breaker, sorted natively.
    const keys = scratch(1, matchIdx.length);
    for (let k = 0; k < matchIdx.length; k++) {
      const i = matchIdx[k];
      let sc = orders.base[i] + (lib ? lib[i] : 0) + termScore[i];
      if (watchedLower.length) {
        const a = pool[i].authors_display.toLowerCase();
        if (watchedLower.some((w) => a.includes(w))) sc += 10;
      }
      // Pack the score with the position as tie-breaker. Positions must stay below 65,536; the pool
      // is capped far below that (MAX_POOL_ITEMS in journal_pool_state.ts).
      keys[k] = -Math.round(sc * 1000) * 65536 + i;
    }
    keys.sort();
    for (let k = 0; k < keys.length; k++) matchIdx[k] = ((keys[k] % 65536) + 65536) % 65536;
  }
  return matchIdx.map((i) => pool[i]);
}
