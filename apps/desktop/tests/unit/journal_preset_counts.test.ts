import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { RESEARCH_FIELDS, type JournalWorkItemDto, type SavedJournalAlert } from '../../src/journal_catalog';
import { relevanceKey, poolOrders } from '../../src/journal_pool_index';
import { loadJournalAlertsState, mergeWorksIntoLocalPool } from '../../src/journal_pool_state';
import { presetNewCounter } from '../../src/journal_preset_counts';
import { filterDownloadedPoolSync } from '../../src/journal_pool_filter';
import { applyView, newViewPreset, openFilterPreset, sanitizeSavedAlerts } from '../../src/journal_saved_views';

const FIELDS = RESEARCH_FIELDS.map((f) => f.id);
const SINCE = 1000;

function item(doi: string, issn: string, title: string, downloadedAtMs: number, cites = 0): JournalWorkItemDto {
  return {
    doi, title, authors: ['Doe, J.'], authors_display: 'Doe, J.', year: 2026, published_date: '2026-11-01', venue: `V ${issn}`,
    issns: [issn], abstract_text: '', url: '', work_type: 'journal-article', cited_by_count: cites, citekey: doi, bibtex: '',
    downloadedAtMs, syncSource: 'crossref-live',
  } as JournalWorkItemDto;
}

function state() {
  const st = loadJournalAlertsState();
  st.localPool = mergeWorksIntoLocalPool(
    [],
    [
      item('10.1/a', '2222-2222', 'Routines in teams', 5000),
      item('10.1/b', '2222-2222', 'Platform ecosystems', 5000),
      item('10.1/c', '1111-1111', 'Routines and change', 5000),
      item('10.1/old', '2222-2222', 'Routines, earlier', 10),
    ],
    'crossref-live'
  ).merged;
  for (const it of st.localPool) it.downloadedAtMs = it.doi === '10.1/old' ? 10 : 5000;
  const journal: SavedJournalAlert = { id: 'j', label: 'Journal 2222', kind: 'journal', issns: ['2222-2222'], createdAtMs: 1 };
  const keyword: SavedJournalAlert = { id: 'k', label: 'Routines', kind: 'keyword', issns: [], query: 'routines', createdAtMs: 1 };
  st.savedAlerts = [journal, keyword];
  return st;
}

test('journal and keyword presets count by their own definition, whatever venue or search is open', () => {
  const st = state();
  const count = presetNewCounter(FIELDS);
  assert.deepEqual(count(st, [], SINCE), { j: 2, k: 2 });
  // A venue picked in the directory and a typed search do not change the preset counts.
  const st2 = { ...st, selectedJournalIssn: '1111-1111', searchQuery: 'platform', rankFilter: 'A' as never, yearMinFilter: 2030 };
  assert.deepEqual(presetNewCounter(FIELDS)(st2, [], SINCE), { j: 2, k: 2 });
  // The same counter, switched venue: the memo must not hand back a count made under other filters.
  assert.deepEqual(count(st2, [], SINCE), { j: 2, k: 2 });
});

test('an opened keyword clears stale text, then intersects its Boolean expression with subsequent searches', () => {
  const st = state();
  st.searchQuery = 'platform';
  st.savedAlerts[1].query = 'routines OR missing -earlier';
  openFilterPreset(st, 'k');
  assert.equal(st.searchQuery, '');
  const matches = () => filterDownloadedPoolSync(st, []).map((it) => it.doi);
  assert.deepEqual(matches(), ['10.1/a', '10.1/c']);
  st.searchQuery = 'platform OR teams';
  assert.deepEqual(matches(), ['10.1/a']);
  const preset = newViewPreset(st, 'narrowed', Date.now());
  st.savedAlerts.push(preset);
  const counts = presetNewCounter(FIELDS)(st, [], SINCE);
  assert.equal(counts.k, 2);
  assert.equal(counts[preset.id], 1);
  st.savedAlerts = sanitizeSavedAlerts([JSON.parse(JSON.stringify(preset))], FIELDS)!;
  applyView(st, st.savedAlerts[0].view!, FIELDS);
  assert.deepEqual(matches(), ['10.1/a'], 'the view retains both expressions after the preset is removed');
  assert.deepEqual(filterDownloadedPoolSync(st, [], { fieldId: 'ALL_FIELDS', query: 'platform' }).map((x) => x.doi),
    ['10.1/b'], 'an independent Home search does not inherit a hidden keyword');
  st.searchQuery = '';
  assert.deepEqual(matches(), ['10.1/a', '10.1/c']);
});

test('a multi-journal preset keeps its journal list when saved as a view', () => {
  const st = state();
  st.savedAlerts[0].issns.push('3333-3333');
  openFilterPreset(st, 'j');
  const view = newViewPreset(st, 'journals', 1);
  st.savedAlerts = [view];
  applyView(st, view.view!, FIELDS);
  assert.deepEqual(filterDownloadedPoolSync(st, []).map((it) => it.doi), ['10.1/a', '10.1/b', '10.1/old']);
  assert.equal(presetNewCounter(FIELDS)(st, [], SINCE)[view.id], 2);
});

test('preset counts are computed again when the pool, the library, the lists or the presets change', () => {
  const st = state();
  const docs: DocRecord[] = []; // the app passes one library array and changes it in place
  const count = presetNewCounter(FIELDS);
  const first = count(st, docs, SINCE);
  assert.equal(count(st, docs, SINCE), first, 'nothing changed: the cached object is reused');

  st.dismissedDois = ['10.1/a'];
  assert.deepEqual(count(st, docs, SINCE), { j: 1, k: 1 }, 'a dismissed article leaves the counts');

  st.localPool = [...st.localPool, item('10.1/d', '2222-2222', 'Routines again', 6000)];
  assert.deepEqual(count(st, docs, SINCE), { j: 2, k: 2 }, 'a new pool array is counted afresh');

  const view = (id: string, issn: string, statusFilter: string) =>
    ({ id, label: id, kind: 'view', issns: [], createdAtMs: 1,
      view: { fieldId: 'ALL_FIELDS', issn, query: '', rankFilter: 'ALL', statusFilter, yearMinFilter: 0, minCitationsFilter: 0, sortBy: 'published' } }) as SavedJournalAlert;
  st.savedAlerts = [...st.savedAlerts, view('v', '1111-1111', 'all'), view('lib', '', 'in_library')];
  assert.deepEqual(count(st, docs, SINCE), { j: 2, k: 2, v: 1, lib: 0 }, 'a saved view counts by its own saved filters');

  docs.push({ id: 'd1', doi: '10.1/b', title: 'Platform ecosystems', citekey: 'b' } as unknown as DocRecord);
  assert.equal(count(st, docs, SINCE).lib, 1, 'adding to the library (same array) recomputes the counts');
  assert.equal(count(st, docs, 0).j, 0, 'no visit boundary yet: nothing is new');
});

test('the relevance order built with the pool matches sorting the packed keys on demand', () => {
  const st = loadJournalAlertsState();
  st.localPool = mergeWorksIntoLocalPool(
    [],
    Array.from({ length: 300 }, (_, i) => item(`10.2/${i}`, i % 2 ? '1111-1111' : '2222-2222', `T ${i}`, 1, (i * 37) % 500)),
    'crossref-live'
  ).merged;
  const o = poolOrders(st.localPool);
  const keys = Array.from(o.base, (b, i) => relevanceKey(b, i));
  const expected = keys.map((k, i) => [k, i] as const).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
  assert.deepEqual(Array.from(o.relevance), expected);
  assert.deepEqual(Array.from(o.relevanceKey), keys);
});

test('same-length replacements in DOI histories and author watches refresh counts without serializing the histories', () => {
  const st = state();
  const count = presetNewCounter(FIELDS);
  const docs: DocRecord[] = [];
  st.dismissedDois = ['10.1/a'];
  // A render must not convert a potentially very long history to JSON.
  Object.defineProperty(st.dismissedDois, 'toJSON', { value: () => assert.fail('serialized dismissal history') });
  const first = count(st, docs, SINCE);
  assert.deepEqual(first, { j: 1, k: 1 });
  assert.equal(count(st, docs, SINCE), first);
  st.dismissedDois[0] = '10.1/B';
  assert.deepEqual(count(st, docs, SINCE), { j: 1, k: 2 });
  for (const list of [st.readDois, st.starredDois, st.watchedAuthors]) {
    list.push('original');
    const prior = count(st, docs, SINCE);
    list[0] = 'replaced';
    const current = count(st, docs, SINCE);
    assert.notEqual(current, prior);
    assert.equal(count(st, docs, SINCE), current);
  }
});
