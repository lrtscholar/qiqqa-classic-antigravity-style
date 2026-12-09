import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLocal, resetLocalStoreForTests, saveLocalJson } from '../../src/local_store';

class MemoryStorage {
  data = new Map<string, string>();
  writes = 0;
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.writes++;
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  clear() {
    this.data.clear();
  }
}

const storage = new MemoryStorage();
(globalThis as { localStorage?: unknown }).localStorage = storage;
resetLocalStoreForTests();
// Imported after the reset so its change listener stays registered.
const state = await import('../../src/journal_pool_state');
const sync = await import('../../src/journal_pool_sync');

const KEY = 'folio_journal_alerts_v10';
const QUERY_KEY = 'folio_journal_query_v1';
const item = (doi: string) => ({
  doi,
  title: `Paper ${doi}`,
  authors_display: 'A. Author',
  venue: 'Academy of Management Journal',
  published: '2026-11-01',
  abstract_text: '',
  cited_by_count: 0,
});

test('typing in the journal search saves once after a pause, not on every keystroke', async () => {
  const st = state.loadJournalAlertsState();
  const before = storage.writes;
  for (const q of ['r', 'ro', 'rou', 'rout', 'routines']) {
    st.searchQuery = q;
    state.saveJournalQuerySoon(st, 20);
  }
  assert.equal(storage.writes, before, 'nothing written while typing');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(storage.writes, before + 1, 'one write after the pause');
  assert.deepEqual(JSON.parse(readLocal(QUERY_KEY)!), { q: 'routines' }, 'only the query is written');
  assert.ok(readLocal(QUERY_KEY)!.length < 100, 'a few bytes, not the pool');
  assert.equal(state.loadJournalAlertsState().searchQuery, 'routines', 'the query comes back on load');
  assert.equal(state.journalStateForEditing().searchQuery, 'routines', 'and in the journal view');
});

test('an immediate save replaces a pending one, and flush writes what is pending', async () => {
  const st = state.loadJournalAlertsState();
  st.searchQuery = 'pending';
  state.saveJournalQuerySoon(st, 1000);
  const before = storage.writes;
  state.flushJournalAlertsSave();
  assert.equal(storage.writes, before + 1);
  state.flushJournalAlertsSave();
  assert.equal(storage.writes, before + 1, 'nothing left to flush');
  st.searchQuery = 'soon';
  state.saveJournalQuerySoon(st, 20);
  st.searchQuery = 'now';
  state.saveJournalAlertsState(st);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(JSON.parse(readLocal(KEY)!).searchQuery, 'now');
  assert.deepEqual(JSON.parse(readLocal(QUERY_KEY)!), { q: 'now' }, 'the cancelled pending save does not run later');
});

test('Home parses the saved pool once per change and sees every change', () => {
  saveLocalJson(KEY, { ...state.loadJournalAlertsState(), localPool: [item('10.1/a'), item('10.1/b')] }, 'test');
  const a = state.peekJournalAlertsState();
  assert.equal(state.peekJournalAlertsState(), a, 'no re-parse while nothing changed');
  const docs: never[] = [];
  const p1 = sync.homeJournalPreview(docs);
  assert.equal(sync.homeJournalPreview(docs), p1, 'preview reused across Home re-renders');
  assert.equal(p1.totalPoolCount, 2);

  const editable = state.journalStateForEditing();
  editable.readDois.push('10.1/a');
  assert.equal(state.peekJournalAlertsState().readDois.length, 0, 'edits to the copy do not leak into the cache');
  state.saveJournalAlertsState(editable);

  const b = state.peekJournalAlertsState();
  assert.notEqual(b, a, 'a save makes the next read parse again');
  assert.deepEqual(b.readDois, ['10.1/a']);
  assert.notEqual(sync.homeJournalPreview(docs), p1, 'the preview is worked out again');
  assert.notEqual(sync.homeJournalPreview([]), sync.homeJournalPreview([]), 'a new library list also refreshes it');
});

test('"In library" and Home follow records added to, or edited in, the same library array', async () => {
  const { filterDownloadedPoolSync } = await import('../../src/journal_pool_filter');
  saveLocalJson(QUERY_KEY, { q: '' }, 'test');
  saveLocalJson(KEY, { ...state.loadJournalAlertsState(), searchQuery: '', readDois: [], localPool: [item('10.1/a'), item('10.1/b'), item('10.1/c')] }, 'test');
  const st = state.loadJournalAlertsState();
  const docs = [{ id: 'd1', title: 'Unrelated', doi: '10.9/x', tags: [] }] as unknown as Parameters<typeof filterDownloadedPoolSync>[1];
  const inLibrary = () => filterDownloadedPoolSync(st, docs, { statusFilter: 'in_library' }).length;
  assert.equal(inLibrary(), 0);
  assert.equal(sync.homeJournalPreview(docs).unreadCount, 3);

  // The app adds an imported or captured record to the same array.
  docs.push({ id: 'd2', title: 'Paper', doi: '10.1/a', tags: [] } as unknown as (typeof docs)[number]);
  assert.equal(inLibrary(), 1, 'an added record counts at once');
  assert.equal(sync.homeJournalPreview(docs).unreadCount, 2, 'Home sees it too');

  // A DOI look-up edits a record in place.
  docs[0].doi = '10.1/b';
  assert.equal(inLibrary(), 2, 'an edited DOI counts at once');
  assert.equal(sync.homeJournalPreview(docs).unreadCount, 1);

  docs.splice(1, 1);
  assert.equal(inLibrary(), 1, 'a removed record stops counting');
});

test('a re-sync that changes nothing keeps the same article objects (their cached text survives)', () => {
  const pool = state.mergeWorksIntoLocalPool([], [item('10.1/a'), item('10.1/b')], 'crossref-live').merged;
  const again = state.mergeWorksIntoLocalPool(pool, [item('10.1/a'), item('10.1/b')], 'openalex-live').merged;
  assert.ok(again.every((x) => pool.includes(x)), 'same objects when nothing changed');
  const cited = state.mergeWorksIntoLocalPool(pool, [{ ...item('10.1/a'), cited_by_count: 12 }], 'openalex-live').merged;
  const a = cited.find((x) => x.doi === '10.1/a')!;
  assert.equal(a.cited_by_count, 12);
  assert.ok(!pool.includes(a), 'a changed article is a new object');
  assert.ok(pool.includes(cited.find((x) => x.doi === '10.1/b')!), 'the unchanged one is kept');
});

test('a venue saved under a preset by an older build is dropped on load; outside a preset it stays', () => {
  const al = { id: 'k', label: 'K', kind: 'keyword', issns: [], query: 'trust', createdAtMs: 1 };
  saveLocalJson(KEY, { ...state.loadJournalAlertsState(), savedAlerts: [al], activeFieldId: 'saved_alerts', activeAlertId: 'k', selectedJournalIssn: '0363-7425' }, 'test');
  assert.equal(state.loadJournalAlertsState().selectedJournalIssn, '');
  saveLocalJson(KEY, { ...state.loadJournalAlertsState(), activeFieldId: 'ALL_FIELDS', selectedJournalIssn: '0363-7425' }, 'test');
  assert.equal(state.loadJournalAlertsState().selectedJournalIssn, '0363-7425');
});
