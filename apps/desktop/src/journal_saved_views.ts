// Saved journal-pool views (pure, unit-tested): a preset that stores the whole filter state (field or journal,
// search, rank, status, year, citations and sort) and restores it in one click.
import { newId } from './new_id';
import type { JournalAlertsPersistedState, SavedJournalAlert, SavedPoolView } from './journal_catalog';

const RANKS = ['ALL', 'ABDC A*', 'ABDC A', 'Nature/Science', 'Unranked'] as const;
const STATUSES = ['all', 'unread', 'starred', 'in_library', 'watched_authors'] as const;
const SORTS = ['published', 'is-referenced-by-count', 'rank', 'relevance'] as const;

/** A saved view can outlive the preset it was based on. Keep all its terms and venues. */
export function captureView(st: JournalAlertsPersistedState): SavedPoolView {
  const fromPreset = st.activeFieldId === 'saved_alerts';
  const al = presetInUse(st);
  const typed = st.searchQuery.trim();
  const scope = fromPreset ? al?.query?.trim() : st.withinQuery;
  const venues = fromPreset ? al?.issns : st.withinIssns;
  return {
    fieldId: fromPreset ? 'ALL_FIELDS' : st.activeFieldId,
    issn: fromPreset ? (al?.issns.length === 1 ? al.issns[0] : '') : st.selectedJournalIssn,
    query: typed || (fromPreset ? scope ?? '' : ''),
    ...(scope && (typed || !fromPreset) ? { withinQuery: scope } : {}),
    ...(venues?.length && (!fromPreset || venues.length > 1) ? { withinIssns: [...venues] } : {}),
    rankFilter: st.rankFilter,
    statusFilter: st.statusFilter,
    yearMinFilter: st.yearMinFilter,
    minCitationsFilter: st.minCitationsFilter,
    sortBy: st.sortBy,
  };
}

/** True when the pool shows exactly what this saved view restores (so the list can mark it as open). */
export function viewIsOpen(st: JournalAlertsPersistedState, al: SavedJournalAlert, knownFieldIds: readonly string[]): boolean {
  if (al.kind !== 'view' || !al.view || st.activeFieldId === 'saved_alerts') return false;
  return JSON.stringify(captureView(st)) === JSON.stringify(sanitizeView(al.view, knownFieldIds));
}

/**
 * The preset filtering the list in preset mode: the one opened, or the first preset when that one is
 * gone (the same fallback filterDownloadedPoolSync uses, so the marked preset is the one in effect).
 */
export function presetInUse(st: JournalAlertsPersistedState): SavedJournalAlert | undefined {
  if (st.activeFieldId !== 'saved_alerts') return undefined;
  return st.savedAlerts.find((a) => a.id === st.activeAlertId) ?? st.savedAlerts[0];
}

/** The one preset marked open: the preset in use, or else the first saved view matching the filters. */
export function openPresetId(st: JournalAlertsPersistedState, knownFieldIds: readonly string[]): string | null {
  if (st.activeFieldId === 'saved_alerts') return presetInUse(st)?.id ?? null;
  const chosen = st.savedAlerts.find((al) => al.id === st.activeAlertId);
  if (chosen && viewIsOpen(st, chosen, knownFieldIds)) return chosen.id;
  return st.savedAlerts.find((al) => viewIsOpen(st, al, knownFieldIds))?.id ?? null;
}

/**
 * Opens a journal or keyword preset. The venue buttons are hidden inside a preset, so a venue picked
 * earlier is cleared: it would otherwise narrow the list (and the pool sync) where nobody can see it.
 */
export function openFilterPreset(st: JournalAlertsPersistedState, id: string): void {
  clearPresetScope(st);
  st.searchQuery = '';
  st.activeFieldId = 'saved_alerts';
  st.activeAlertId = id;
  st.selectedJournalIssn = '';
  st.subView = 'stream';
}

export function clearPresetScope(st: JournalAlertsPersistedState): void {
  st.activeAlertId = '';
  st.withinQuery = undefined;
  st.withinIssns = undefined;
}

/**
 * Deletes a preset. When it was the one in use (also through the first-preset fallback after an older
 * build left a stale id), the next journal or keyword preset opens, or all fields when none is left.
 */
export function removePreset(st: JournalAlertsPersistedState, id: string): void {
  const inUse = presetInUse(st);
  st.savedAlerts = st.savedAlerts.filter((a) => a.id !== id);
  if (st.activeFieldId !== 'saved_alerts') return;
  const stillOpen = st.savedAlerts.find((a) => a.id === st.activeAlertId && a.kind !== 'view');
  if (inUse && inUse.id !== id && stillOpen) return;
  const next = st.savedAlerts.find((a) => a.kind !== 'view');
  if (next) openFilterPreset(st, next.id);
  else {
    clearPresetScope(st);
    st.activeFieldId = 'ALL_FIELDS';
  }
}

/** A short label naming what the view filters on. */
export function describeView(v: SavedPoolView, fieldLabel: (id: string) => string): string {
  const parts: string[] = [];
  if (v.withinQuery) parts.push(`within “${v.withinQuery}”`);
  if (v.withinIssns?.length) parts.push(`ISSNs ${v.withinIssns.join(', ')}`);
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
  return { id: newId('al'), label, kind: 'view', issns: [], view: captureView(st), createdAtMs: nowMs };
}

/**
 * A saved view with every value checked. Values from an older or hand-edited file that are not valid
 * filters fall back to the defaults, so neither the stream nor the preset counts can be thrown off.
 */
export function sanitizeView(raw: unknown, knownFieldIds: readonly string[]): SavedPoolView {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof SavedPoolView, unknown>>;
  const str = (x: unknown) => (typeof x === 'string' ? x : '');
  const count = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0);
  const pick = <T extends string>(x: unknown, allowed: readonly T[], fallback: T): T =>
    typeof x === 'string' && (allowed as readonly string[]).includes(x) ? (x as T) : fallback;
  const fieldId = str(v.fieldId);
  const withinQuery = str(v.withinQuery).trim();
  const withinIssns = Array.isArray(v.withinIssns) ? v.withinIssns.map(str).map((s) => s.trim()).filter(Boolean) : [];
  return {
    fieldId: fieldId === 'ALL_FIELDS' || knownFieldIds.includes(fieldId) ? fieldId : 'ALL_FIELDS',
    issn: str(v.issn).trim(),
    query: str(v.query).trim(),
    ...(withinQuery ? { withinQuery } : {}),
    ...(withinIssns.length ? { withinIssns } : {}),
    rankFilter: pick(v.rankFilter, RANKS, 'ALL'),
    statusFilter: pick(v.statusFilter, STATUSES, 'all'),
    yearMinFilter: count(v.yearMinFilter),
    minCitationsFilter: count(v.minCitationsFilter),
    sortBy: pick(v.sortBy, SORTS, 'published'),
  };
}

/** Saved presets from disk: entries without an id, a label or a journal list are dropped; views are checked. */
export function sanitizeSavedAlerts(raw: unknown, knownFieldIds: readonly string[]): SavedJournalAlert[] | null {
  if (!Array.isArray(raw)) return null;
  const out: SavedJournalAlert[] = [];
  for (const a of raw as Partial<Record<keyof SavedJournalAlert, unknown>>[]) {
    if (!a || typeof a !== 'object' || typeof a.id !== 'string' || typeof a.label !== 'string') continue;
    const kind = a.kind === 'keyword' || a.kind === 'view' ? a.kind : 'journal';
    out.push({
      id: a.id,
      label: a.label,
      kind,
      issns: Array.isArray(a.issns) ? a.issns.filter((x): x is string => typeof x === 'string') : [],
      ...(typeof a.query === 'string' ? { query: a.query } : {}),
      ...(kind === 'view' ? { view: sanitizeView(a.view, knownFieldIds) } : {}),
      createdAtMs: typeof a.createdAtMs === 'number' && Number.isFinite(a.createdAtMs) ? a.createdAtMs : 0,
    });
  }
  return out;
}

/** Restores a saved view into the state (checked first, see sanitizeView). */
export function applyView(st: JournalAlertsPersistedState, raw: SavedPoolView, knownFieldIds: readonly string[]): void {
  const v = sanitizeView(raw, knownFieldIds);
  st.activeAlertId = '';
  st.withinQuery = v.withinQuery;
  st.withinIssns = v.withinIssns;
  st.activeFieldId = v.fieldId as JournalAlertsPersistedState['activeFieldId'];
  st.selectedJournalIssn = v.issn;
  st.searchQuery = v.query;
  st.rankFilter = v.rankFilter;
  st.statusFilter = v.statusFilter;
  st.yearMinFilter = v.yearMinFilter;
  st.minCitationsFilter = v.minCitationsFilter;
  st.sortBy = v.sortBy;
  st.subView = 'stream';
}
