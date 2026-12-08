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
import { itemsMatching, poolIndexFor, type PreparedPoolItem } from './journal_pool_index';

// ============================================================================
// Pure In-Memory (< 1ms, Zero Network Calls!) Local Pool Filter Engine
// ============================================================================

type Prepared = PreparedPoolItem;

/** 2.5 points per occurrence of a library word in the item's title and abstract, cached per library vocabulary. */
const overlapCache = new WeakMap<Set<string>, WeakMap<Prepared, number>>();

function libraryOverlap(p: Prepared, libTerms: Set<string>): number {
  if (!libTerms.size) return 0;
  let m = overlapCache.get(libTerms);
  if (!m) overlapCache.set(libTerms, (m = new WeakMap()));
  let v = m.get(p);
  if (v === undefined) {
    v = 0;
    for (const [w, n] of p.words) if (libTerms.has(w)) v += 2.5 * n;
    m.set(p, v);
  }
  return v;
}

/** Library DOIs and vocabulary, cached per docs array (the library can hold thousands of records). */
const libCache = new WeakMap<DocRecord[], { dois: Set<string>; terms: Set<string> }>();

function libraryFacts(docs: DocRecord[]): { dois: Set<string>; terms: Set<string> } {
  let f = libCache.get(docs);
  if (!f) {
    const terms = new Set<string>();
    for (const d of docs.slice(0, 60)) {
      for (const tok of `${d.title} ${d.tags?.join(' ') ?? ''}`.toLowerCase().split(/[^a-z0-9]+/)) if (tok.length >= 5) terms.add(tok);
    }
    f = { dois: new Set(docs.map((d) => (d.doi ?? '').toLowerCase()).filter(Boolean)), terms };
    libCache.set(docs, f);
  }
  return f;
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
  const rawParts = activeQuery
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const excludeTerms = rawParts.filter((p) => p.startsWith('-') && p.length > 1).map((p) => p.slice(1));
  const hasOr = rawParts.includes('or');
  const posTerms = rawParts.filter((p) => !p.startsWith('-') && p !== 'or' && p !== 'and');

  const normalizedTarget = fieldId !== 'ALL_FIELDS' && fieldId !== 'saved_alerts' ? normalizeFieldId(fieldId) : 'ALL_FIELDS';
  const index = poolIndexFor(st.localPool);
  // Word-prefix matches, looked up once per term rather than once per item.
  const excludeSets = excludeTerms.map((t) => itemsMatching(index, t));
  const posSets = posTerms.map((t) => itemsMatching(index, t));
  const matches: Prepared[] = [];
  index.items.forEach((p, idx) => {
    if (keep(p, idx)) matches.push(p);
  });

  function keep(p: Prepared, idx: number): boolean {
    const it = p.it;
    const doiLower = p.doi;
    if (dismissedSet.has(doiLower)) return false;

    if (rankFilter !== 'ALL' && it.rank !== rankFilter) return false;
    if (normalizedTarget !== 'ALL_FIELDS' && it.fieldId !== normalizedTarget) return false;
    if (alertIssns && alertIssns.size > 0) {
      if (!it.issns.some((i) => alertIssns!.has(i.toUpperCase()))) return false;
    }
    if (issn && !it.issns.some((i) => i.toUpperCase() === issn)) return false;
    if (yearMin > 0 && (it.year ?? 0) < yearMin) return false;
    if (minCitations > 0 && (it.cited_by_count ?? 0) < minCitations) return false;

    if (statusFilter === 'unread' && (readSet.has(doiLower) || libDois.has(doiLower))) return false;
    if (statusFilter === 'starred' && !starSet.has(doiLower)) return false;
    if (statusFilter === 'in_library' && !libDois.has(doiLower)) return false;
    if (statusFilter === 'watched_authors') {
      if (!watchedLower.some((w) => p.authors.includes(w))) return false;
    }

    if (excludeSets.some((set) => set.has(idx))) return false;
    if (posSets.length > 0) {
      const ok = hasOr ? posSets.some((set) => set.has(idx)) : posSets.every((set) => set.has(idx));
      if (!ok) return false;
    }
    return true;
  }

  const rankWeight = (r?: JournalRankTier): number =>
    r === 'Nature/Science' ? 3 : r === 'ABDC A*' ? 2 : 1;

  const uniquePos = [...new Set(posTerms)];
  const relevanceScore = (p: Prepared): number => {
    const it = p.it;
    // The library-vocabulary part depends only on the library and the item: computed once.
    let sc = rankWeight(it.rank) * 4 + Math.min(15, Math.log1p(it.cited_by_count || 0) * 3) + libraryOverlap(p, libTerms);
    for (const t of uniquePos) sc += 6 * (p.words.get(t) ?? 0);
    if (watchedLower.some((wa) => p.authors.includes(wa))) sc += 10;
    return sc;
  };

  if (sortBy === 'relevance') {
    // Score once per item, not once per comparison.
    const scored = matches.map((p) => ({ it: p.it, sc: relevanceScore(p) }));
    scored.sort((a, b) => b.sc - a.sc);
    return scored.map((x) => x.it);
  }
  if (sortBy === 'is-referenced-by-count' || sortBy === 'rank') {
    return matches
      .map((p) => p.it)
      .sort((a, b) => {
        if (sortBy === 'rank') {
          const dr = rankWeight(b.rank) - rankWeight(a.rank);
          if (dr !== 0) return dr;
        }
        return (b.cited_by_count || 0) - (a.cited_by_count || 0);
      });
  }
  // Newest first; ISO dates sort as plain strings (no locale rules needed).
  return matches.sort((a, b) => (a.dateKey < b.dateKey ? 1 : a.dateKey > b.dateKey ? -1 : 0)).map((p) => p.it);
}
