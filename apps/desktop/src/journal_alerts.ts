// v1.0.0 Pre-Downloaded ABDC (A* & A) + Nature & Science Local Article Pool & Crossref Batch Sync
// Downloads latest papers from ABDC A*, ABDC A, Nature, and Science journals into a persistent
// local article pool (`st.localPool`), so EVERY filter (Rank Tier, Field, Venue, Keyword/Boolean,
// Year, Citations, Starred, Unread, Author Watchlist) selects instantaneously (< 1ms, 0 network calls)
// among already-downloaded articles & references!

import type { DocRecord } from './bridge';
import { type JournalAlertsPersistedState, type JournalWorkItemDto, RESEARCH_FIELDS } from './journal_catalog';
import { sanitizeView } from './journal_saved_views';
import { journalStateForEditing } from './journal_pool_state';
import { filterDownloadedPoolSync, libraryFacts } from './journal_pool_filter';
import { warmPoolIndex } from './journal_pool_index';
import { watchlistNewCounts } from './journal_radar';
import { enhanceJournalStream, visitBoundary } from './journal_triage';
import { wireJournalAlerts } from './journal_alerts_wiring';
import { renderJournalAlertsView } from './journal_alerts_view';

export interface JournalWatchCallbacks {
  docs: DocRecord[];
  ezProxyPrefix?: string;
  onAddWorkToLibrary: (work: JournalWorkItemDto) => void;
  /** Adds several works one after another (downloads in turn) and reports one summary. */
  onAddWorksToLibrary?: (works: JournalWorkItemDto[]) => Promise<Array<{ added: boolean }>>;
  onOpenExistingDoc: (docId: string) => void;
  onToast: (msg: string) => void;
  onBadgeChanged?: () => void;
}

/**
 * Renders the full dockable `'journals'` ABDC (A* & A) + Nature & Science Pre-Downloaded Local Pool!
 * Filtering is 100% synchronous and instantaneous (< 1ms, 0 network calls) over `st.localPool`.
 */
/** Mutable UI state for one Journal Alerts render: sync in progress and unsaved input drafts. */
export interface JournalAlertsUiState {
  syncingNow: boolean;
  draftAlertInput: string;
  draftAuthorWatch: string;
  dirSearch: string;
}

export function renderJournalAlertsTab(container: HTMLElement, cb: JournalWatchCallbacks) {
  // An editable copy that shares the saved pool array, so the index warmed at start-up applies.
  const st = journalStateForEditing();
  warmPoolIndex(st.localPool);
  const selectedBatchDois = new Set<string>();
  // Per-render UI state shared by the markup and the event wiring.
  const ui: JournalAlertsUiState = { syncingNow: false, draftAlertInput: '', draftAuthorWatch: '', dirSearch: '' };

  const fieldIds = RESEARCH_FIELDS.map((f) => f.id);
  /**
   * "New" counts per saved preset. Each preset counts by its own definition only (a view by its saved
   * filters; a journal or keyword preset by its journals and keyword with no other filter), so the counts
   * do not follow the search box, and they are computed again only when something they depend on changed.
   */
  // The library array changes in place, so its facts object (new whenever the library changes) is the key.
  let countsMemo: { key: string; pool: unknown; lib: unknown; counts: Record<string, number> } | null = null;
  const presetNewCounts = (since: number): Record<string, number> => {
    const key = JSON.stringify([since, st.savedAlerts, st.dismissedDois, st.readDois, st.starredDois, st.watchedAuthors]);
    if (countsMemo && countsMemo.key === key && countsMemo.pool === st.localPool && countsMemo.lib === libraryFacts(cb.docs)) return countsMemo.counts;
    const counts = watchlistNewCounts(
      st,
      (id) => {
        const saved = st.savedAlerts.find((a) => a.id === id)?.view;
        const v = saved ? sanitizeView(saved, fieldIds) : null;
        return v
          ? filterDownloadedPoolSync(st, cb.docs, {
              fieldId: v.fieldId as JournalAlertsPersistedState['activeFieldId'],
              issn: v.issn,
              query: v.query,
              rankFilter: v.rankFilter,
              statusFilter: v.statusFilter,
              yearMin: v.yearMinFilter,
              minCitations: v.minCitationsFilter,
              sortBy: v.sortBy,
            })
          : filterDownloadedPoolSync({ ...st, activeAlertId: id }, cb.docs, {
              fieldId: 'saved_alerts',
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
    countsMemo = { key, pool: st.localPool, lib: libraryFacts(cb.docs), counts };
    return counts;
  };
  const renderInstant = () => {
    const filtered = renderJournalAlertsView({ cb, container, selectedBatchDois, st, ui });

    bindEvents(filtered);
    if (st.subView === 'stream') {
      const since = visitBoundary();
      enhanceJournalStream(container, {
        items: st.localPool,
        st,
        watchlistNew: presetNewCounts(since),
      });
    }
  };

  const bindEvents = (filtered: JournalWorkItemDto[]) => {
    wireJournalAlerts({ cb, container, filtered, renderInstant, selectedBatchDois, st, ui });
  };

  // Render from the saved pool. The network is used only when the user presses Sync.
  renderInstant();
}

export * from './journal_catalog';
export * from './journal_pool_state';
export * from './journal_pool_filter';
export * from './journal_pool_sync';
export * from './journal_pool_export';
