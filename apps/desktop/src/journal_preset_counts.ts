// "New" counts per saved journal preset, kept apart from the view so they can be unit-tested.

import type { DocRecord } from './bridge';
import type { JournalAlertsPersistedState } from './journal_catalog';
import { filterDownloadedPoolSync, journalList, libraryFacts } from './journal_pool_filter';
import { watchlistNewCounts } from './journal_radar';
import { sanitizeView } from './journal_saved_views';

/**
 * Returns a function giving, for each saved preset, how many of its matches arrived after `since`.
 * Each preset counts by its own definition only: a view by its saved filters; a journal or keyword
 * preset by its journals and keyword, with every other filter neutral (no selected venue, no search
 * text). So the counts never follow what the user has open. They are computed again only when
 * something they depend on changed: the presets, the read/star/dismiss lists, watched authors, the
 * pool array or the library (its facts object is new whenever the library changes).
 */
export function presetNewCounter(
  fieldIds: readonly string[]
): (st: JournalAlertsPersistedState, docs: DocRecord[], since: number) => Record<string, number> {
  let memo: { key: string; activity: ReturnType<typeof journalList>[]; pool: unknown; lib: unknown; counts: Record<string, number> } | null = null;
  return (st, docs, since) => {
    const key = JSON.stringify([since, st.savedAlerts]);
    const activity = [st.dismissedDois, st.readDois, st.starredDois, st.watchedAuthors].map(journalList);
    const lib = libraryFacts(docs);
    if (memo && memo.key === key && memo.pool === st.localPool && memo.lib === lib
        && activity.every((list, index) => list === memo?.activity[index])) return memo.counts;
    const counts = watchlistNewCounts(
      st,
      (id) => {
        const saved = st.savedAlerts.find((a) => a.id === id)?.view;
        const v = saved ? sanitizeView(saved, [...fieldIds]) : null;
        return v
          ? filterDownloadedPoolSync(st, docs, {
              fieldId: v.fieldId as JournalAlertsPersistedState['activeFieldId'],
              issn: v.issn,
              query: v.query,
              withinQuery: v.withinQuery ?? '',
              withinIssns: v.withinIssns ?? [],
              rankFilter: v.rankFilter,
              statusFilter: v.statusFilter,
              yearMin: v.yearMinFilter,
              minCitations: v.minCitationsFilter,
              sortBy: v.sortBy,
            })
          : filterDownloadedPoolSync({ ...st, activeAlertId: id }, docs, {
              fieldId: 'saved_alerts',
              issn: '',
              query: '',
              rankFilter: 'ALL',
              statusFilter: 'all',
              yearMin: 0,
              minCitations: 0,
              sortBy: 'published',
            });
      },
      since
    );
    memo = { key, activity, pool: st.localPool, lib, counts };
    return counts;
  };
}
