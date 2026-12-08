// Saved journal-pool views (pure, unit-tested): a preset that stores the whole filter state (field or journal,
// search, rank, status, year, citations and sort) and restores it in one click.
import type { JournalAlertsPersistedState, SavedJournalAlert, SavedPoolView } from './journal_catalog';

const RANKS = ['ALL', 'ABDC A*', 'ABDC A', 'Nature/Science'] as const;
const STATUSES = ['all', 'unread', 'starred', 'in_library', 'watched_authors'] as const;
const SORTS = ['published', 'is-referenced-by-count', 'rank', 'relevance'] as const;

/** The current filter state as a saved view. A view opened from a preset keeps that preset's own filters. */
export function captureView(st: JournalAlertsPersistedState): SavedPoolView {
  return {
    fieldId: st.activeFieldId === 'saved_alerts' ? 'ALL_FIELDS' : st.activeFieldId,
    issn: st.activeFieldId === 'saved_alerts' ? '' : st.selectedJournalIssn,
    query: st.searchQuery.trim(),
    rankFilter: st.rankFilter,
    statusFilter: st.statusFilter,
    yearMinFilter: st.yearMinFilter,
    minCitationsFilter: st.minCitationsFilter,
    sortBy: st.sortBy,
  };
}

/** A short label naming what the view filters on. */
export function describeView(v: SavedPoolView, fieldLabel: (id: string) => string): string {
  const parts: string[] = [];
  if (v.query) parts.push(`“${v.query}”`);
  if (v.issn) parts.push(`ISSN ${v.issn}`);
  else if (v.fieldId !== 'ALL_FIELDS') parts.push(fieldLabel(v.fieldId));
  if (v.rankFilter !== 'ALL') parts.push(v.rankFilter);
  if (v.statusFilter !== 'all') parts.push(v.statusFilter.replace('_', ' '));
  if (v.yearMinFilter > 0) parts.push(`${v.yearMinFilter}+`);
  if (v.minCitationsFilter > 0) parts.push(`≥${v.minCitationsFilter} cites`);
  if (v.sortBy !== 'published') parts.push(`by ${v.sortBy === 'is-referenced-by-count' ? 'citations' : v.sortBy}`);
  return parts.length ? `View: ${parts.join(' · ')}` : 'View: everything';
}

export function newViewPreset(st: JournalAlertsPersistedState, label: string, nowMs: number): SavedJournalAlert {
  return { id: `al-${nowMs}`, label, kind: 'view', issns: [], view: captureView(st), createdAtMs: nowMs };
}

/**
 * Restores a saved view into the state. Values from an older or hand-edited file that are not valid filters
 * fall back to the defaults instead of leaving the pool in a state the controls cannot show.
 */
export function applyView(st: JournalAlertsPersistedState, v: SavedPoolView, knownFieldIds: readonly string[]): void {
  const fieldOk = v.fieldId === 'ALL_FIELDS' || knownFieldIds.includes(v.fieldId);
  st.activeFieldId = (fieldOk ? v.fieldId : 'ALL_FIELDS') as JournalAlertsPersistedState['activeFieldId'];
  st.selectedJournalIssn = typeof v.issn === 'string' ? v.issn : '';
  st.searchQuery = typeof v.query === 'string' ? v.query : '';
  st.rankFilter = (RANKS as readonly string[]).includes(v.rankFilter) ? v.rankFilter : 'ALL';
  st.statusFilter = (STATUSES as readonly string[]).includes(v.statusFilter) ? v.statusFilter : 'all';
  st.yearMinFilter = Number.isFinite(v.yearMinFilter) && v.yearMinFilter >= 0 ? v.yearMinFilter : 0;
  st.minCitationsFilter = Number.isFinite(v.minCitationsFilter) && v.minCitationsFilter >= 0 ? v.minCitationsFilter : 0;
  st.sortBy = (SORTS as readonly string[]).includes(v.sortBy) ? v.sortBy : 'published';
  st.subView = 'stream';
}
