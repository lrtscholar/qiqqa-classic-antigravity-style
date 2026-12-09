// v1.0.0 Pre-Downloaded ABDC (A* & A) + Nature & Science Local Article Pool & Crossref Batch Sync
// Downloads latest papers from ABDC A*, ABDC A, Nature, and Science journals into a persistent
// local article pool (`st.localPool`), so EVERY filter (Rank Tier, Field, Venue, Keyword/Boolean,
// Year, Citations, Starred, Unread, Author Watchlist) selects instantaneously (< 1ms, 0 network calls)
// among already-downloaded articles & references!

import type { DocRecord } from './bridge';
import { type JournalAlertsPersistedState, type JournalWorkItemDto, RESEARCH_FIELDS } from './journal_catalog';
import { sanitizeView } from './journal_saved_views';
import { journalStateForEditing } from './journal_pool_state';
import { filterDownloadedPoolSync } from './journal_pool_filter';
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
  const renderInstant = () => {
    const filtered = renderJournalAlertsView({ cb, container, selectedBatchDois, st, ui });

    bindEvents(filtered);
    if (st.subView === 'stream') {
      const since = visitBoundary();
      enhanceJournalStream(container, {
        items: st.localPool,
        st,
        watchlistNew: watchlistNewCounts(
          st,
          (id) => {
            const saved = st.savedAlerts.find((a) => a.id === id)?.view;
            // A saved view counts what its own filters match (checked, as when it is opened); other presets
            // narrow by journal or keyword.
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
              : filterDownloadedPoolSync({ ...st, activeAlertId: id }, cb.docs, { fieldId: 'saved_alerts' });
          },
          since
        ),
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
