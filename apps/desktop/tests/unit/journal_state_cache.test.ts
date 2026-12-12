import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLocal, resetLocalStoreForTests, saveLocalJson } from '../../src/local_store';

class MemoryStorage {
  data = new Map<string, string>();
  writes = 0;
  rejectKey = '';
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
    if (this.rejectKey === k) throw new DOMException('Full', 'QuotaExceededError');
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
  await state.flushJournalAlertsSave();
  assert.equal(storage.writes, before + 1);
  await state.flushJournalAlertsSave();
  assert.equal(storage.writes, before + 1, 'nothing left to flush');
  st.searchQuery = 'soon';
  state.saveJournalQuerySoon(st, 20);
  await state.editJournal('the new search', (fresh) => { fresh.searchQuery = 'now'; }, true);
  await new Promise((r) => setTimeout(r, 60));
  const saved = JSON.parse(readLocal(KEY)!);
  assert.equal(Object.hasOwn(saved, 'searchQuery'), false);
  assert.deepEqual(JSON.parse(readLocal(QUERY_KEY)!), { q: 'now', version: saved.queryVersion },
    'the cancelled pending save cannot replace the new device-local search');
  assert.equal(state.loadJournalAlertsState().searchQuery, 'now', 'the earlier device-local query cannot override the change');
});

test('Home parses the saved pool once per change and sees every change', async () => {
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
  await state.editJournal('the read status', (fresh) => { fresh.readDois.push('10.1/a'); });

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

test('failed changes do not leak into the read cache or the query, and retry rebases on a peer edit', async () => {
  const prior = { starredDois: ['one'], savedAlerts: [], searchQuery: 'brisk', queryVersion: 'before' };
  saveLocalJson(KEY, prior, 'test');
  saveLocalJson(QUERY_KEY, { q: 'old', version: 'before' }, 'test');
  const cached = state.peekJournalAlertsState();
  storage.rejectKey = KEY;
  const ok = await state.editJournal('the saved view', (fresh) => {
    fresh.searchQuery = '';
    fresh.savedAlerts.unshift({ id: 'saved', label: 'Trust', kind: 'keyword', query: 'trust', issns: [], createdAtMs: 1 });
  }, true);
  assert.equal(ok, false);
  assert.match(state.journalSaveFailure()!, /saved view/);
  assert.equal(state.peekJournalAlertsState(), cached);
  assert.deepEqual(JSON.parse(readLocal(KEY)!), prior);
  assert.equal(JSON.parse(readLocal(QUERY_KEY)!).q, 'old');
  // Simulate localStorage becoming current before a storage event is delivered.
  storage.rejectKey = '';
  storage.setItem(KEY, JSON.stringify({ ...prior, starredDois: ['two'], revision: 'peer' }));
  assert.equal(await state.retryJournalSave(), true);
  assert.equal(state.journalSaveFailure(), null);
  assert.deepEqual(state.peekJournalAlertsState().starredDois, ['two']);
  assert.deepEqual(state.peekJournalAlertsState().savedAlerts.map((a) => a.id), ['saved']);
  assert.equal(state.journalStateForEditing().searchQuery, '', 'versioned query suppresses the older device-local text');
});

test('a rejected search remains editable and retries only the small query key', async () => {
  const full = readLocal(KEY);
  const st = state.journalStateForEditing();
  storage.rejectKey = QUERY_KEY;
  st.searchQuery = 'draft';
  state.saveJournalQuerySoon(st, 1000);
  assert.equal(await state.flushJournalAlertsSave(), false);
  assert.equal(state.journalStateForEditing().searchQuery, 'draft');
  assert.equal(state.loadJournalAlertsState().searchQuery, '');
  storage.rejectKey = '';
  assert.equal(await state.retryJournalSave(), true);
  assert.equal(state.loadJournalAlertsState().searchQuery, 'draft');
  assert.equal(readLocal(KEY), full);
});

test('sorting while typing saves the pool once, then the separate device-local query', async () => {
  const st = state.journalStateForEditing();
  const before = storage.writes;
  st.searchQuery = 'newly typed';
  state.saveJournalQuerySoon(st, 1000);
  assert.equal(await state.editJournal('sort', (fresh) => { fresh.sortBy = 'rank'; }), true);
  assert.doesNotMatch(readLocal(KEY)!, /newly typed/);
  assert.equal(state.journalStateForEditing().searchQuery, st.searchQuery);
  const pool = readLocal(KEY);
  assert.equal(storage.writes, before + 1);
  await state.flushJournalAlertsSave();
  assert.equal(storage.writes, before + 2);
  assert.equal(readLocal(KEY), pool);
  assert.equal(state.loadJournalAlertsState().searchQuery, st.searchQuery);
  await state.editJournal('star', (fresh) => { fresh.starredDois.push('one'); });
  assert.doesNotMatch(readLocal(KEY)!, /newly typed/);
  st.searchQuery = '';
  state.saveJournalQuerySoon(st);
  await state.flushJournalAlertsSave();
  const { collectSuiteEntries } = await import('../../src/studio_vault_core');
  assert.doesNotMatch(JSON.stringify(collectSuiteEntries(storage)), /newly typed/);
  assert.equal(state.loadJournalAlertsState().searchQuery, '');
});

test('a rejected nonempty search switch cannot publish half the new scope, then retries against current data', async () => {
  saveLocalJson(KEY, { queryVersion: 'original', statusFilter: 'starred' }, 'test');
  saveLocalJson(QUERY_KEY, { q: 'old', version: 'original' }, 'test');
  storage.rejectKey = KEY;
  const change = () => state.editJournal('Home filters', (st) => {
    st.searchQuery = 'new filter';
    st.statusFilter = 'all';
  }, true);
  assert.equal(await change(), false);
  assert.equal(state.loadJournalAlertsState().searchQuery, 'old');
  assert.equal(state.loadJournalAlertsState().statusFilter, 'starred');
  storage.rejectKey = '';
  assert.equal(await state.retryJournalSave(), true);
  assert.equal(state.loadJournalAlertsState().searchQuery, 'new filter');
  assert.equal(state.loadJournalAlertsState().statusFilter, 'all');
  assert.doesNotMatch(readLocal(KEY)!, /old|new filter/);
  storage.rejectKey = QUERY_KEY;
  const before = readLocal(KEY);
  assert.equal(await state.editJournal('author', (st) => { st.searchQuery = 'another'; }, true), false);
  assert.equal(state.loadJournalAlertsState().searchQuery, 'new filter');
  assert.equal(readLocal(KEY), before);
  storage.rejectKey = '';
  assert.equal(await state.retryJournalSave(), true);
  assert.equal(state.loadJournalAlertsState().searchQuery, 'another');
});

test('a legacy inline query migrates locally, a deliberately saved view still travels', async () => {
  saveLocalJson(KEY, {
    searchQuery: 'legacy draft', queryVersion: 'legacy',
    savedAlerts: [{ id: 'v', label: 'Selected', kind: 'view', issns: [], view: { query: 'chosen terms' } }],
  }, 'test');
  assert.equal(state.loadJournalAlertsState().searchQuery, 'legacy draft');
  await state.editJournal('sort', (fresh) => { fresh.sortBy = 'relevance'; });
  assert.doesNotMatch(readLocal(KEY)!, /legacy draft/);
  assert.equal(state.loadJournalAlertsState().searchQuery, 'legacy draft');
  assert.equal(JSON.parse(readLocal(KEY)!).savedAlerts[0].view.query, 'chosen terms');
});

test('a sort preserves a large saved pool, histories and unrecognized fields', async () => {
  const ids = Array.from({ length: 3100 }, (_, i) => 'article-' + i);
  saveLocalJson(KEY, {
    localPool: ids.map(item), readDois: ids, starredDois: ids, dismissedDois: ids, extra: 'retained',
  }, 'test');
  await state.editJournal('sort', (fresh) => { fresh.sortBy = 'rank'; });
  const latest = JSON.parse(readLocal(KEY)!);
  assert.equal(latest.sortBy, 'rank');
  assert.equal(latest.extra, 'retained');
  assert.equal(latest.localPool.length, ids.length);
  assert.deepEqual(latest.starredDois, ids);
  assert.deepEqual(latest.readDois, ids);
  assert.deepEqual(latest.dismissedDois, ids);
});

test('restore takes the journal writer lock when replacing or removing a saved record', async () => {
  const { restoredRevisions } = await import('../../src/studio_vault_core');
  const before = { [KEY]: JSON.stringify({ revision: 'before' }) };
  const after = { [KEY]: JSON.stringify({ revision: 'after' }) };
  assert.deepEqual(restoredRevisions(before, after), [{ name: 'folio-journal-pool', before: 'before', after: 'after', hash: true }]);
  assert.deepEqual(restoredRevisions(after, {}), [{ name: 'folio-journal-pool', before: 'after', after: undefined, hash: true }]);
});

test('Vault sync and backups redact legacy searches and Home text without damaging saved views or rollback', async () => {
  const { collectSuiteEntries, privateBackupEntries, buildStudioBundle, validateStudioBundle,
    MemoryKeyValueStore, commitSuiteRestore } = await import('../../src/studio_vault_core');
  const { SuiteVaultSync } = await import('../../src/studio_vault_sync');
  const store = new MemoryKeyValueStore();
  const prior = JSON.stringify({
    searchQuery: 'private unsaved text', revision: 'before',
    savedAlerts: [{ kind: 'view', view: { query: 'terms I saved' } }, { kind: 'keyword', query: 'topic I saved' }],
    localPool: [{ title: 'Retain me' }],
  });
  const home = JSON.stringify({ homeJournalQuery: 'private Home text', todos: ['retained'] });
  const raw = {
    [KEY]: prior, folio_journal_alerts_v7: prior, [QUERY_KEY]: 'private draft',
    [KEY + '__unreadable_1']: 'private unreadable text',
    folio_home_hub_v10: home, folio_home_hub_v7: home,
  };
  for (const [k, v] of Object.entries(raw)) store.setItem(k, v);
  const before = collectSuiteEntries(store);
  const bundle = await buildStudioBundle(raw);
  assert.equal((await validateStudioBundle(bundle)).ok, true);
  let sent = {};
  const syncer = new SuiteVaultSync({
    store, load: async () => ({ ...bundle, entries: {} }),
    save: async (entries) => { sent = entries; return { ok: true }; }, report: assert.fail,
  });
  await syncer.flush({ forcePrune: true });
  for (const digest of [before, privateBackupEntries(raw), bundle.entries, sent]) {
    assert.doesNotMatch(JSON.stringify(digest), /private/);
    assert.match(JSON.stringify(digest), /terms I saved/);
    assert.match(JSON.stringify(digest), /topic I saved/);
    assert.match(JSON.stringify(digest), /Retain me/);
    assert.match(JSON.stringify(digest), /retained/);
  }
  assert.equal(store.getItem(KEY), prior);
  const result = await commitSuiteRestore(store, before, { [KEY]: '{"revision":"different"}' }, async (write) => {
    write();
    throw new Error('Simulated save failure');
  });
  assert.equal(result.ok, false);
  assert.equal(store.getItem(KEY), prior);
  assert.equal(store.getItem('folio_home_hub_v10'), home);
  assert.equal(store.getItem(QUERY_KEY), 'private draft');
  const damaged = { ...before, [KEY]: '{"searchQuery":"private truncated value' };
  const blocked = await commitSuiteRestore(store, before, damaged, async (write) => write());
  assert.equal(blocked.ok, false);
  assert.equal(store.getItem(KEY), prior);
  assert.equal(store.getItem('folio_home_hub_v10'), home);
  const unrelated = await commitSuiteRestore(store, before, { ...before, folio_other: 'updated' }, async (write) => write());
  assert.equal(unrelated.ok, true);
  assert.equal(store.getItem(KEY), prior);
  assert.equal(store.getItem('folio_home_hub_v10'), home);
  assert.equal(store.getItem('folio_other'), 'updated');
});

test('a legacy stale ID falling back to a saved view applies the filters that will be marked current', () => {
  saveLocalJson(KEY, {
    activeFieldId: 'saved_alerts', activeAlertId: 'removed', searchQuery: 'brisk',
    savedAlerts: [{ id: 'v', kind: 'view', label: 'Trust', issns: [], view: { query: 'trust', sortBy: 'rank' } }],
  }, 'test');
  saveLocalJson(QUERY_KEY, { q: 'brisk' }, 'test');
  const st = state.loadJournalAlertsState();
  assert.equal(st.activeAlertId, 'v');
  assert.equal(st.activeFieldId, 'ALL_FIELDS');
  assert.equal(st.searchQuery, 'trust');
  assert.equal(st.sortBy, 'rank');
});
