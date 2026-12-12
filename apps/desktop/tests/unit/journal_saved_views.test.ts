import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyView, captureView, describeView, newViewPreset, sanitizeSavedAlerts, sanitizeView } from '../../src/journal_saved_views';
import type { JournalAlertsPersistedState } from '../../src/journal_catalog';
import { journalSyncIssns } from '../../src/journal_pool_sync';

function state(over: Partial<JournalAlertsPersistedState> = {}): JournalAlertsPersistedState {
  return {
    activeFieldId: 'ALL_FIELDS',
    selectedJournalIssn: '',
    activeAlertId: '',
    rankFilter: 'ALL',
    statusFilter: 'all',
    yearMinFilter: 0,
    minCitationsFilter: 0,
    searchQuery: '',
    sortBy: 'published',
    subView: 'stream',
    subscribedFieldIds: [],
    savedAlerts: [],
    watchedAuthors: [],
    readDois: [],
    starredDois: [],
    dismissedDois: [],
    localPool: [],
    lastPoolSyncMs: 0,
    ...over,
  } as JournalAlertsPersistedState;
}

test('manual sync preserves a watched venue or list through save and reopen, without sending any topics', () => {
  for (const ids of [['0363-7425'], ['0363-7425', '0304-405X']]) {
    const preset = { id: 'watch', label: 'Journals', kind: 'journal' as const, issns: ids, createdAtMs: 0 };
    const watched = state({
      savedAlerts: [preset], activeAlertId: 'watch', activeFieldId: 'saved_alerts',
      selectedJournalIssn: '0001-4273', searchQuery: 'private text',
    });
    assert.deepEqual(journalSyncIssns(watched), ids);
    const view = captureView(watched);
    const reopened = state();
    applyView(reopened, view, []);
    assert.deepEqual(journalSyncIssns(reopened), ids);
    assert.deepEqual(journalSyncIssns(state({ withinIssns: ids })), ids);
  }
  assert.deepEqual(journalSyncIssns(state({ withinIssns: ['0304-405x', '0304-405X'] })), ['0304-405X']);
  assert.deepEqual(journalSyncIssns(state({ selectedJournalIssn: '0363-7425', activeFieldId: 'abdc_mgmt' })), ['0363-7425']);
  assert.ok(journalSyncIssns(state({ activeFieldId: 'abdc_mgmt' }))!.includes('0363-7425'));
  assert.equal(journalSyncIssns(state({ searchQuery: 'private words' })), undefined);
  assert.throws(() => journalSyncIssns(state({ withinIssns: ['0363-7425', 'invalid&query=private'] })), /invalid ISSN/);
  assert.throws(() => journalSyncIssns(state({ withinIssns: Array.from({ length: 51 }, (_, i) => '0000-' + (1000 + i)) })), /up to 50/);
});

test('a saved view captures and restores every filter', () => {
  const st = state({
    activeFieldId: 'management' as JournalAlertsPersistedState['activeFieldId'],
    searchQuery: '  platform ecosystems ',
    rankFilter: 'ABDC A*',
    statusFilter: 'unread',
    yearMinFilter: 2025,
    minCitationsFilter: 15,
    sortBy: 'relevance',
  });
  const preset = newViewPreset(st, 'x', 1000);
  assert.equal(preset.kind, 'view');
  assert.equal(preset.view?.query, 'platform ecosystems');
  const other = state({ subView: 'digest' });
  applyView(other, preset.view!, ['management']);
  assert.equal(other.activeFieldId, 'management');
  assert.equal(other.searchQuery, 'platform ecosystems');
  assert.equal(other.rankFilter, 'ABDC A*');
  assert.equal(other.statusFilter, 'unread');
  assert.equal(other.yearMinFilter, 2025);
  assert.equal(other.minCitationsFilter, 15);
  assert.equal(other.sortBy, 'relevance');
  assert.equal(other.subView, 'stream');
});

test('a view opened from a keyword preset does not save the preset pseudo-field', () => {
  const v = captureView(state({ activeFieldId: 'saved_alerts', selectedJournalIssn: '0001-4273' }));
  assert.equal(v.fieldId, 'ALL_FIELDS');
  assert.equal(v.issn, '');
});

test('invalid values from an old or edited file fall back to defaults', () => {
  const st = state();
  applyView(
    st,
    { fieldId: 'gone', issn: '', query: 'q', rankFilter: 'B' as never, statusFilter: 'x' as never, yearMinFilter: -3, minCitationsFilter: Number.NaN, sortBy: 'y' as never },
    ['management']
  );
  assert.equal(st.activeFieldId, 'ALL_FIELDS');
  assert.equal(st.rankFilter, 'ALL');
  assert.equal(st.statusFilter, 'all');
  assert.equal(st.yearMinFilter, 0);
  assert.equal(st.minCitationsFilter, 0);
  assert.equal(st.sortBy, 'published');
});

test('the label names what the view filters on', () => {
  const v = captureView(state({ searchQuery: 'routines', rankFilter: 'ABDC A', minCitationsFilter: 40, sortBy: 'is-referenced-by-count' }));
  assert.equal(describeView(v, (id) => id), 'View: “routines” · ABDC A · ≥40 cites · by citations');
  assert.equal(describeView(captureView(state()), (id) => id), 'View: everything');
});

test('a damaged saved view is checked the same way for its count and when it is opened', () => {
  const bad = { fieldId: 42, issn: 7, query: null, rankFilter: 'S+', statusFilter: 'nope', yearMinFilter: -3, minCitationsFilter: 'x', sortBy: 'random' };
  const v = sanitizeView(bad, ['abdc_mgmt']);
  assert.deepEqual(v, { fieldId: 'ALL_FIELDS', issn: '', query: '', rankFilter: 'ALL', statusFilter: 'all', yearMinFilter: 0, minCitationsFilter: 0, sortBy: 'published' });
  const st = state({ searchQuery: 'live search', selectedJournalIssn: '1234-5678' });
  applyView(st, bad as never, ['abdc_mgmt']);
  assert.equal(st.searchQuery, '');
  assert.equal(st.selectedJournalIssn, '');
  // Missing keys never fall through to the live search box.
  assert.equal(sanitizeView(undefined, []).query, '');
  assert.equal(sanitizeView({ query: ' trust ', issn: ' 0363-7425 ' }, []).issn, '0363-7425');
});

test('saved presets from disk drop broken entries and check each view', () => {
  assert.equal(sanitizeSavedAlerts('not a list', []), null);
  const out = sanitizeSavedAlerts(
    [null, { label: 'no id' }, { id: 'a', label: 'AMR', issns: ['0363-7425', 5], createdAtMs: 1 }, { id: 'v', label: 'View', kind: 'view', view: { sortBy: 'rank', issn: 3 } }],
    []
  )!;
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].issns, ['0363-7425']);
  assert.equal(out[0].kind, 'journal');
  assert.equal(out[1].view?.sortBy, 'rank');
  assert.equal(out[1].view?.issn, '');
});

test('saving a view from a preset keeps its keyword and single journal, and an open view is recognised', async () => {
  const { viewIsOpen } = await import('../../src/journal_saved_views');
  const st = state({
    activeFieldId: 'saved_alerts',
    activeAlertId: 'k',
    savedAlerts: [{ id: 'k', label: 'AMR trust', kind: 'keyword', issns: ['0363-7425'], query: 'trust', createdAtMs: 1 }],
  } as never);
  const v = captureView(st);
  assert.equal(v.issn, '0363-7425');
  assert.equal(v.query, 'trust');
  const preset = newViewPreset(st, 'v', 2);
  const open = state({ sortBy: 'rank' });
  const saved = { ...newViewPreset(open, 'v', 3) };
  assert.ok(viewIsOpen(open, saved, []));
  open.sortBy = 'published';
  assert.ok(!viewIsOpen(open, saved, []));
  assert.ok(!viewIsOpen(open, preset.kind === 'view' ? { ...preset, kind: 'keyword' } : preset, []));
});

test('opening a journal or keyword preset clears a venue picked earlier, on every path', async () => {
  const { openFilterPreset } = await import('../../src/journal_saved_views');
  const st = state({ activeFieldId: 'abdc_mgmt', selectedJournalIssn: '0363-7425', subView: 'directory' } as never);
  openFilterPreset(st, 'k');
  assert.equal(st.activeFieldId, 'saved_alerts');
  assert.equal(st.activeAlertId, 'k');
  assert.equal(st.selectedJournalIssn, '', 'the venue buttons are hidden in a preset, so the venue goes');
  assert.equal(st.subView, 'stream');
});

test('one preset at most is marked open', async () => {
  const { openPresetId } = await import('../../src/journal_saved_views');
  const open = state({ sortBy: 'rank' });
  const a = newViewPreset(open, 'Same', 1);
  const b = { ...newViewPreset(open, 'Same', 2), id: 'b' };
  const k = { id: 'k', label: 'K', kind: 'keyword' as const, issns: [], query: 'x', createdAtMs: 1 };
  open.savedAlerts = [a, b, k];
  assert.equal(openPresetId(open, []), a.id, 'two identical views: only the first');
  open.activeFieldId = 'saved_alerts';
  open.activeAlertId = 'k';
  assert.equal(openPresetId(open, []), 'k', 'the preset in use wins over a matching view');
  open.activeAlertId = 'gone';
  assert.equal(openPresetId(open, []), a.id, 'a preset that no longer exists: the first preset is in effect, so it is marked');
  open.savedAlerts = [];
  assert.equal(openPresetId(open, []), null);
});

test('deleting the preset in use opens the next one, or all fields when none is left', async () => {
  const { removePreset } = await import('../../src/journal_saved_views');
  const p = (id: string, kind: 'journal' | 'keyword' | 'view' = 'keyword') => ({ id, label: id, kind, issns: [], createdAtMs: 1 });
  const st = state({ activeFieldId: 'saved_alerts', activeAlertId: 'a', savedAlerts: [p('v', 'view'), p('a'), p('b', 'journal')] } as never);
  removePreset(st, 'a');
  assert.deepEqual(st.savedAlerts.map((x) => x.id), ['v', 'b']);
  assert.equal(st.activeAlertId, 'b', 'the next journal or keyword preset opens; a view is not one');
  removePreset(st, 'v');
  assert.equal(st.activeAlertId, 'b', 'deleting another preset leaves the open one alone');
  removePreset(st, 'b');
  assert.equal(st.activeFieldId, 'ALL_FIELDS');
});

test('a stale preset id from an older build: the first preset is the one marked, and deleting it leaves preset mode cleanly', async () => {
  const { openPresetId, presetInUse, removePreset } = await import('../../src/journal_saved_views');
  const p = (id: string) => ({ id, label: id, kind: 'keyword' as const, issns: [], createdAtMs: 1 });
  const st = state({ activeFieldId: 'saved_alerts', activeAlertId: 'gone', savedAlerts: [p('a'), p('b')] } as never);
  assert.equal(presetInUse(st)?.id, 'a', 'the filter falls back to the first preset');
  assert.equal(openPresetId(st, []), 'a', 'so that is the one marked open');
  removePreset(st, 'a');
  assert.equal(st.activeAlertId, 'b');
  const lone = state({ activeFieldId: 'saved_alerts', activeAlertId: 'gone', savedAlerts: [p('b')] } as never);
  removePreset(lone, 'b');
  assert.equal(lone.activeFieldId, 'ALL_FIELDS', 'no preset left: back to all fields, not an empty preset view');
});
