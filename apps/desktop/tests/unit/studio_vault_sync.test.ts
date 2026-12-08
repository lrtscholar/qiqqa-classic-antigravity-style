import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKeyValueStore, type StudioSuitesBundle } from '../../src/studio_vault_core.ts';
import { SuiteVaultSync, waitForVaultWrites, type VaultSyncDeps } from '../../src/studio_vault_sync.ts';

function bundle(entries: Record<string, string>): StudioSuitesBundle {
  return { format: 'folio-studio-suites', version: 1, device_id: 'd', hlc: '', saved_at_ms: 1, entries };
}

function harness(load: () => Promise<StudioSuitesBundle>) {
  const store = new MemoryKeyValueStore();
  const saves: { entries: Record<string, string>; prune: boolean }[] = [];
  const reports: string[] = [];
  const informs: string[] = [];
  let fireTimeout: (() => void) | null = null;
  const deps: VaultSyncDeps = {
    store,
    load,
    save: async (entries, prune) => {
      saves.push({ entries, prune });
      return { ok: true };
    },
    report: (m) => reports.push(m),
    inform: (m) => informs.push(m),
    setTimer: (fn) => {
      fireTimeout = fn;
      return 0;
    },
  };
  return { store, saves, reports, informs, sync: new SuiteVaultSync(deps), timeout: () => fireTimeout?.() };
}

test('hydrate timed out, then the first save does not prune the vault', async () => {
  let resolveLoad!: (b: StudioSuitesBundle) => void;
  const h = harness(() => new Promise((r) => (resolveLoad = r)));
  h.store.setItem('folio_word_doc_v8', '{"blocks":[]}');
  const p = h.sync.hydrate(2500);
  h.timeout();
  const res = await p;
  assert.equal(res.state, 'timed-out');
  assert.equal(h.sync.canPrune(), false);
  assert.match(h.reports.join(' '), /Nothing in the vault will be deleted/);

  const saved = await h.sync.flush();
  assert.equal(saved.ok, true);
  assert.equal(h.saves[0].prune, false, 'a save before the vault loaded must not delete vault suites');

  // The vault answers late: suites missing here are added, values edited here are kept.
  resolveLoad(bundle({ folio_knowledge_suites_v1: '{"vault":1}', folio_word_doc_v8: '{"blocks":["old"]}' }));
  await h.sync.lateLoad;
  assert.equal(h.store.getItem('folio_knowledge_suites_v1'), '{"vault":1}');
  assert.equal(h.store.getItem('folio_word_doc_v8'), '{"blocks":[]}');
  assert.match(h.informs.join(' '), /added 1 suite/);
  assert.equal(h.sync.canPrune(), true);
  await h.sync.flush();
  assert.equal(h.saves[1].prune, true);
  assert.deepEqual(Object.keys(h.saves[1].entries).sort(), ['folio_knowledge_suites_v1', 'folio_word_doc_v8']);
});

test('a failed vault load is reported and saves never prune', async () => {
  const h = harness(() => Promise.reject(new Error('database is locked')));
  const res = await h.sync.hydrate(2500);
  assert.equal(res.state, 'failed');
  assert.match(h.reports.join(' '), /database is locked/);
  await h.sync.flush();
  assert.equal(h.saves[0].prune, false);
});

test('a timed-out load that later fails is reported and pruning stays off', async () => {
  let rejectLoad!: (e: Error) => void;
  const h = harness(() => new Promise((_r, j) => (rejectLoad = j)));
  const p = h.sync.hydrate(10);
  h.timeout();
  await p;
  rejectLoad(new Error('disk I/O error'));
  await h.sync.lateLoad;
  assert.equal(h.sync.hydration, 'failed');
  assert.match(h.reports.join(' '), /disk I\/O error/);
  await h.sync.flush();
  assert.equal(h.saves[0].prune, false);
});

test('a vault answer without entries counts as a failed load', async () => {
  const h = harness(() => Promise.resolve(null as unknown as StudioSuitesBundle));
  assert.equal((await h.sync.hydrate(2500)).state, 'failed');
  assert.equal(h.sync.canPrune(), false);
});

test('a successful load overwrites local values and allows pruning', async () => {
  const h = harness(() => Promise.resolve(bundle({ folio_word_doc_v8: '{"blocks":["vault"]}' })));
  h.store.setItem('folio_word_doc_v8', '{"blocks":["stale"]}');
  const res = await h.sync.hydrate(2500);
  assert.deepEqual(res, { state: 'ok', written: 1 });
  assert.equal(h.store.getItem('folio_word_doc_v8'), '{"blocks":["vault"]}');
  await h.sync.flush();
  assert.equal(h.saves[0].prune, true);
});

test('a full restore may prune even before the vault loaded', async () => {
  const h = harness(() => Promise.reject(new Error('x')));
  await h.sync.hydrate(10);
  const res = await h.sync.flush({ forcePrune: true });
  assert.equal(res.pruned, true);
  assert.equal(h.saves[0].prune, true);
});

test('writes wait for a late vault load and are allowed once it succeeds', async () => {
  let resolveLoad!: (b: StudioSuitesBundle) => void;
  const h = harness(() => new Promise((r) => (resolveLoad = r)));
  const p = h.sync.hydrate(2500);
  h.timeout();
  await p;
  const ready = waitForVaultWrites(h.sync, 5000);
  resolveLoad(bundle({}));
  assert.equal(await ready, true);
});

test('writes stay off when the late vault load never settles or the load failed', async () => {
  const h = harness(() => new Promise(() => undefined));
  const p = h.sync.hydrate(2500);
  h.timeout();
  await p;
  assert.equal(await waitForVaultWrites(h.sync, 20), false);
  const failed = harness(() => Promise.reject(new Error('disk')));
  await failed.sync.hydrate(2500);
  assert.equal(await waitForVaultWrites(failed.sync, 20), false);
});
