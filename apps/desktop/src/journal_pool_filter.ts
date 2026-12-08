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
import { enrichPoolItem, normalizeFieldId } from './journal_pool_state';

// ============================================================================
// Pure In-Memory (< 1ms, Zero Network Calls!) Local Pool Filter Engine
// ============================================================================

interface Prepared {
  it: JournalWorkItemDto;
  doi: string;
  hay: string;
  /** Word counts of title + abstract (relevance sort). */
  words: Map<string, number>;
  authors: string;
}

/** Per-item work done once per pool item object, not on every keystroke (pool items are replaced, never mutated). */
const prepared = new WeakMap<JournalWorkItemDto, Prepared>();

function countWords(text: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const w of text.toLowerCase().split(/[^a-z0-9]+/)) if (w) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
}

function prep(raw: JournalWorkItemDto): Prepared {
  let p = prepared.get(raw);
  if (!p) {
    const it = enrichPoolItem(raw);
    p = {
      it,
      doi: it.doi.toLowerCase(),
      hay: `${it.title} ${it.authors_display} ${it.venue} ${it.abstract_text} ${it.citekey} ${it.doi}`.toLowerCase(),
      words: countWords(`${it.title} ${it.abstract_text}`),
      authors: it.authors_display.toLowerCase(),
    };
    prepared.set(raw, p);
  }
  return p;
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
  const libDois = new Set(docs.map((d) => (d.doi ?? '').toLowerCase()).filter(Boolean));
  const watchedLower = st.watchedAuthors.map((a) => a.toLowerCase()).filter(Boolean);

  // Library vocabulary for relevance scoring
  const libTerms = new Set<string>();
  for (const d of docs.slice(0, 60)) {
    for (const tok of `${d.title} ${d.tags?.join(' ') ?? ''}`.toLowerCase().split(/[^a-z0-9]+/)) {
      if (tok.length >= 5) libTerms.add(tok);
    }
  }

  // Parse simple Boolean/exclude query tokens (`-exclude`, `OR`, space-separated terms)
  const rawParts = activeQuery
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const excludeTerms = rawParts.filter((p) => p.startsWith('-') && p.length > 1).map((p) => p.slice(1));
  const hasOr = rawParts.includes('or');
  const posTerms = rawParts.filter((p) => !p.startsWith('-') && p !== 'or' && p !== 'and');

  const normalizedTarget = fieldId !== 'ALL_FIELDS' && fieldId !== 'saved_alerts' ? normalizeFieldId(fieldId) : 'ALL_FIELDS';
  const matches: Prepared[] = [];
  for (const rawIt of st.localPool) {
    const p = prep(rawIt);
    if (keep(p)) matches.push(p);
  }

  function keep(p: Prepared): boolean {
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

    if (posTerms.length > 0 || excludeTerms.length > 0) {
      const hay = p.hay;
      if (excludeTerms.some((ex) => hay.includes(ex))) return false;
      if (posTerms.length > 0) {
        const ok = hasOr ? posTerms.some((t) => hay.includes(t)) : posTerms.every((t) => hay.includes(t));
        if (!ok) return false;
      }
    }
    return true;
  }

  const rankWeight = (r?: JournalRankTier): number =>
    r === 'Nature/Science' ? 3 : r === 'ABDC A*' ? 2 : 1;

  const posSet = new Set(posTerms);
  const relevanceScore = (p: Prepared): number => {
    const it = p.it;
    let sc = rankWeight(it.rank) * 4 + Math.min(15, Math.log1p(it.cited_by_count || 0) * 3);
    for (const [w, n] of p.words) {
      if (libTerms.has(w)) sc += 2.5 * n;
      if (posSet.has(w)) sc += 6 * n;
    }
    if (watchedLower.some((wa) => p.authors.includes(wa))) sc += 10;
    return sc;
  };

  if (sortBy === 'relevance') {
    // Score once per item, not once per comparison.
    const scored = matches.map((p) => ({ it: p.it, sc: relevanceScore(p) }));
    scored.sort((a, b) => b.sc - a.sc);
    return scored.map((x) => x.it);
  }
  return matches.map((p) => p.it).sort((a, b) => {
    if (sortBy === 'is-referenced-by-count') {
      return (b.cited_by_count || 0) - (a.cited_by_count || 0);
    }
    if (sortBy === 'rank') {
      const dr = rankWeight(b.rank) - rankWeight(a.rank);
      if (dr !== 0) return dr;
      return (b.cited_by_count || 0) - (a.cited_by_count || 0);
    }
    return (b.published_date || String(b.year ?? '')).localeCompare(
      a.published_date || String(a.year ?? '')
    );
  });
}
