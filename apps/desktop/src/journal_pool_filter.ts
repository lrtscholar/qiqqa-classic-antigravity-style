// Pure in-memory (zero network) filter engine for the downloaded Journal Watch pool.

import type { DocRecord } from './bridge';
import type {
  JournalAlertsPersistedState,
  JournalWorkItemDto,
  PoolRankFilter,
  PoolSortMode,
  PoolStatusFilter,
  ResearchFieldId,
} from './journal_catalog';
import { normalizeFieldId } from './journal_pool_state';
import { addWordScores, itemsMatching, poolOrders, readyPoolIndex, relevanceKey, scanMatches, type PoolIndex, type PoolOrders } from './journal_pool_index';

/** Home only presents tier, field and text. Use the same complete scope for
 * its preview, manual sync and opening the full results in Journal Radar. */
export function homeJournalFilters(home: {
  homeJournalRank: PoolRankFilter; homeJournalField: ResearchFieldId | 'ALL_FIELDS'; homeJournalQuery: string;
}) {
  return {
    rankFilter: home.homeJournalRank, activeFieldId: home.homeJournalField, searchQuery: home.homeJournalQuery,
    selectedJournalIssn: '', activeAlertId: '', withinQuery: undefined, withinIssns: undefined,
    statusFilter: 'all', yearMinFilter: 0, minCitationsFilter: 0, sortBy: 'published', subView: 'stream',
  } as const;
}

// ============================================================================
// Pure In-Memory (< 1ms, Zero Network Calls!) Local Pool Filter Engine
// ============================================================================

/** Read state can be large and edited in place. Compare the actual strings
 * to keep search and the saved-view counters in sync without serializing
 * histories or allocating several Sets on every keystroke. */
interface WatchList {
  snapshot: readonly string[];
  lower: readonly string[];
  keys: ReadonlySet<string>;
}
const listCache = new WeakMap<string[], WatchList>();

export function journalList(items: string[]): WatchList {
  const known = listCache.get(items);
  if (known && known.snapshot.length === items.length) {
    let i = 0;
    while (i < items.length && items[i] === known.snapshot[i]) i++;
    if (i === items.length) return known;
  }
  const lower = items.map((value) => value.toLowerCase()).filter(Boolean);
  const next = { snapshot: items.slice(), lower, keys: new Set(lower) };
  listCache.set(items, next);
  return next;
}

export interface LibraryFacts {
  dois: Set<string>;
  /** Map to the live library array so replacing a record with the same DOI stays visible. */
  byDoi: Map<string, number>;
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
  const byDoi = new Map<string, number>();
  for (let i = 0; i < docs.length; i++) {
    const doi = docs[i].doi?.toLowerCase();
    if (doi && !byDoi.has(doi)) byDoi.set(doi, i);
  }
  const facts = { dois: new Set(byDoi.keys()), byDoi, terms };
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

/** Relevance before the query: positions in sort-key order, and each position's packed key. */
interface RelevanceBase {
  order: Uint32Array;
  key: Float64Array;
}

const relevanceCache = new WeakMap<PoolOrders, { byLib: WeakMap<Float64Array, RelevanceBase> }>();

/**
 * The pool sorted by rank, citations and library overlap, computed once per pool and library, so a
 * keystroke walks matches already in order and re-sorts only the items its query words boost.
 */
function relevanceBase(orders: PoolOrders, lib: Float64Array | null): RelevanceBase {
  let slot = relevanceCache.get(orders);
  if (!slot) relevanceCache.set(orders, (slot = { byLib: new WeakMap() }));
  if (!lib) return { order: orders.relevance, key: orders.relevanceKey }; // built with the pool's sort orders
  const hit = slot.byLib.get(lib);
  if (hit) return hit;
  const n = orders.base.length;
  const key = new Float64Array(n);
  for (let i = 0; i < n; i++) key[i] = relevanceKey(orders.base[i] + (lib ? lib[i] : 0), i);
  const sorted = Float64Array.from(key).sort();
  const order = new Uint32Array(n);
  for (let k = 0; k < n; k++) order[k] = ((sorted[k] % 65536) + 65536) % 65536;
  const made = { order, key };
  slot.byLib.set(lib, made);
  return made;
}

/** Reused, zeroed buffers for relevance scoring: allocating them per keystroke fed the garbage collector. */
const scratchBufs: Float64Array[] = [new Float64Array(0), new Float64Array(0)];
function scratch(slot: 0 | 1, n: number): Float64Array {
  if (scratchBufs[slot].length < n) scratchBufs[slot] = new Float64Array(Math.max(n, scratchBufs[slot].length * 2));
  const view = scratchBufs[slot].subarray(0, n);
  view.fill(0);
  return view;
}

/** Keep the preset and the search box separate, especially for "a OR b" within "c OR d". */
function parseTerms(text: string) {
  const parts = text.toLowerCase().split(/\s+/).filter(Boolean);
  return {
    exclude: parts.filter((p) => p.startsWith('-') && p.length > 1).map((p) => p.slice(1)),
    any: parts.includes('or'),
    positive: parts.filter((p) => !p.startsWith('-') && p !== 'or' && p !== 'and'),
  };
}

export function filterDownloadedPoolSync(
  st: JournalAlertsPersistedState,
  docs: DocRecord[],
  overrides?: Partial<{
    rankFilter: PoolRankFilter;
    fieldId: ResearchFieldId | 'ALL_FIELDS' | 'saved_alerts';
    issn: string;
    query: string;
    withinQuery: string;
    withinIssns: string[];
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

  const activeQuery = (overrides?.query ?? st.searchQuery).trim();
  // Home and the preset counters provide their own field, independent of the open view.
  const ownField = overrides?.fieldId !== undefined;
  let withinQuery = overrides?.withinQuery ?? (ownField ? undefined : st.withinQuery);
  const withinIssns = overrides?.withinIssns ?? (ownField ? undefined : st.withinIssns);
  let alertIssns: Set<string> | null = null;
  if (fieldId === 'saved_alerts') {
    const al = st.savedAlerts.find((a) => a.id === st.activeAlertId) ?? st.savedAlerts[0];
    if (al?.issns.length) alertIssns = new Set(al.issns.map((x) => x.toUpperCase()));
    withinQuery = al?.query;
  } else if (withinIssns?.length) {
    alertIssns = new Set(withinIssns.map((x) => x.toUpperCase()));
  }

  const dismissedSet = journalList(st.dismissedDois).keys;
  const readSet = journalList(st.readDois).keys;
  const starSet = journalList(st.starredDois).keys;
  const { dois: libDois, terms: libTerms } = libraryFacts(docs);
  const watchedLower = journalList(st.watchedAuthors).lower;

  // Parse simple Boolean/exclude query tokens (`-exclude`, `OR`, space-separated terms)
  const search = parseTerms(activeQuery);
  const scope = withinQuery ? parseTerms(withinQuery) : null;
  const posTerms = scope ? search.positive.concat(scope.positive) : search.positive;
  const excludeTerms = scope ? search.exclude.concat(scope.exclude) : search.exclude;

  const normalizedTarget = fieldId !== 'ALL_FIELDS' && fieldId !== 'saved_alerts' ? normalizeFieldId(fieldId) : 'ALL_FIELDS';
  const pool = st.localPool;
  const needsText = posTerms.length > 0 || excludeTerms.length > 0 || sortBy === 'relevance';
  // The word index answers text terms. Until its idle-time build has run, a search falls back to
  // a boundary-aware text scan, never to building the index on the keystroke.
  const index = needsText ? readyPoolIndex(pool) : null;
  const termBits = (t: string): Uint8Array => (index ? itemsMatching(index, t) : scanMatches(pool, t));
  const excludeBits = excludeTerms.map(termBits);
  const posBits = search.positive.map(termBits);
  const scopeBits = scope?.positive.map(termBits);

  const orders = poolOrders(pool);
  // No library words means no overlap: skip it, so the cached base order is reused.
  const lib = sortBy === 'relevance' && index && libTerms.size > 0 ? libraryOverlap(index, libTerms) : null;
  const rel = sortBy === 'relevance' ? relevanceBase(orders, lib) : null;
  // Walk the pool in the requested order, so the matches come out already sorted.
  const walk = rel ? rel.order : sortBy === 'is-referenced-by-count' ? orders.cites : sortBy === 'rank' ? orders.rank : orders.date;
  const anyDoiSets = dismissedSet.size > 0 || statusFilter === 'unread' || statusFilter === 'starred' || statusFilter === 'in_library';
  const matchIdx: number[] = [];
  for (let k = 0; k < walk.length; k++) {
    const i = walk[k];
    // Live objects: citations, rank, dates and links are always the pool's current values.
    const it = pool[i];
    if (rankFilter !== 'ALL' && (it.rank ?? 'Unranked') !== rankFilter) continue;
    if (normalizedTarget !== 'ALL_FIELDS' && it.fieldId !== normalizedTarget) continue;
    if (yearMin > 0 && (it.year ?? 0) < yearMin) continue;
    if (minCitations > 0 && (it.cited_by_count ?? 0) < minCitations) continue;
    if (excludeBits.length && excludeBits.some((b) => b[i] === 1)) continue;
    if (scopeBits?.length && !(scope?.any ? scopeBits.some((b) => b[i] === 1) : scopeBits.every((b) => b[i] === 1))) continue;
    if (posBits.length > 0 && !(search.any ? posBits.some((b) => b[i] === 1) : posBits.every((b) => b[i] === 1))) continue;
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

  if (rel) {
    // Matches are already in base-relevance order. Query words (6 points per occurrence) and
    // watched authors (10 points) raise some items: sort just those, then merge them back in.
    const termScore = scratch(0, pool.length);
    if (index) for (const t of new Set(posTerms)) addWordScores(index, t, 6, termScore);
    const boosted = scratch(1, matchIdx.length);
    let nb = 0;
    let w = 0;
    for (let k = 0; k < matchIdx.length; k++) {
      const i = matchIdx[k];
      let extra = termScore[i];
      if (watchedLower.length) {
        const a = pool[i].authors_display.toLowerCase();
        if (watchedLower.some((x) => a.includes(x))) extra += 10;
      }
      if (extra > 0) boosted[nb++] = relevanceKey(orders.base[i] + (lib ? lib[i] : 0) + extra, i);
      else matchIdx[w++] = i;
    }
    if (nb > 0) {
      const top = boosted.subarray(0, nb).sort();
      const rest = matchIdx.slice(0, w);
      let a = 0;
      let b = 0;
      for (let k = 0; k < matchIdx.length; k++) {
        if (b >= nb || (a < w && rel.key[rest[a]] < top[b])) matchIdx[k] = rest[a++];
        else matchIdx[k] = ((top[b++] % 65536) + 65536) % 65536;
      }
    }
  }
  return matchIdx.map((i) => pool[i]);
}
