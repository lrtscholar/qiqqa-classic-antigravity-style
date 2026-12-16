import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKeyValueStore, type StudioSuitesBundle } from '../../src/studio_vault_core.ts';
import { SuiteVaultSync, waitForVaultWrites, type VaultSyncDeps } from '../../src/studio_vault_sync.ts';

function bundle(entries: Record<string, string>): StudioSuitesBundle {
  return { format: 'folio-studio-suites', version: 1, device_id: 'd', hlc: '', saved_at_ms: 1, entries };
}

function harness(load: () => Promise<StudioSuitesBundle>) {
  const store = new MemoryKeyValueStore();
  const saves: { entries: Record<string, string>; prune: boolean; backUp: boolean }[] = [];
  const reports: string[] = [];
  const informs: string[] = [];
  let fireTimeout: (() => void) | null = null;
  const deps: VaultSyncDeps = {
    store,
    load,
    save: async (entries, prune, backUp) => {
      saves.push({ entries, prune, backUp });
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

test('hydrate timed out: nothing is saved until this window changes a suite, and never a prune', async () => {
  let resolveLoad!: (b: StudioSuitesBundle) => void;
  const h = harness(() => new Promise((r) => (resolveLoad = r)));
  // This window holds older copies of two suites the vault also holds.
  h.store.setItem('folio_word_doc_v8', '{"blocks":["stale"]}');
  h.store.setItem('folio_office_stats_lab_v1', '{"stale":true}');
  const p = h.sync.hydrate(2500);
  h.timeout();
  const res = await p;
  assert.equal(res.state, 'timed-out');
  assert.equal(h.sync.canPrune(), false);
  assert.match(h.reports.join(' '), /Nothing in the vault will be deleted/);

  // The upgrade/first flush with no changes here saves nothing at all.
  const first = await h.sync.flush();
  assert.equal(first.ok, true);
  assert.equal(first.skipped, true);
  assert.equal(h.saves.length, 0, 'stale values must not be written over the vault');

  // The user edits one suite: only that suite is sent, with overwrite backups on.
  h.store.setItem('folio_word_doc_v8', '{"blocks":["edited"]}');
  h.sync.markChanged('folio_word_doc_v8');
  await h.sync.flush();
  assert.equal(h.saves.length, 1);
  assert.deepEqual(Object.keys(h.saves[0].entries), ['folio_word_doc_v8']);
  assert.equal(h.saves[0].prune, false);
  assert.equal(h.saves[0].backUp, true);

  // The vault answers late. Missing suites load, guarded local work stays
  // even if this window was not the one that edited it.
  resolveLoad(
    bundle({
      folio_knowledge_suites_v1: '{"vault":1}',
      folio_office_stats_lab_v1: '{"newer":true}',
      folio_word_doc_v8: '{"blocks":["vault"]}',
    })
  );
  await h.sync.lateLoad;
  assert.equal(h.store.getItem('folio_knowledge_suites_v1'), '{"vault":1}');
  assert.equal(h.store.getItem('folio_office_stats_lab_v1'), '{"stale":true}');
  assert.equal(h.store.getItem('folio_word_doc_v8'), '{"blocks":["edited"]}');
  assert.match(h.informs.join(' '), /updated 1 suite/);
  assert.equal(h.sync.canPrune(), true);
  // The vault's different copy of the edited suite is backed up by the first full save, then never again.
  assert.match(h.informs.join(' '), /different copy of 2 suite/);
  await h.sync.flush();
  assert.equal(h.saves[1].prune, true);
  assert.equal(h.saves[1].backUp, true);
  await h.sync.flush();
  assert.equal(h.saves[2].backUp, false);
  assert.deepEqual(Object.keys(h.saves[1].entries).sort(), ['folio_knowledge_suites_v1', 'folio_office_stats_lab_v1', 'folio_word_doc_v8']);
});

test('a failed vault load is reported and saves send only changed suites, never pruning', async () => {
  const h = harness(() => Promise.reject(new Error('database is locked')));
  h.store.setItem('folio_word_doc_v8', '{}');
  h.store.setItem('folio_workbook_v8', '{}');
  const res = await h.sync.hydrate(2500);
  assert.equal(res.state, 'failed');
  assert.match(h.reports.join(' '), /database is locked/);
  h.sync.markChanged('folio_workbook_v8');
  await h.sync.flush();
  assert.deepEqual(Object.keys(h.saves[0].entries), ['folio_workbook_v8']);
  assert.equal(h.saves[0].prune, false);
  assert.equal(h.saves[0].backUp, true);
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
  h.store.setItem('folio_word_doc_v8', '{}');
  h.sync.markChanged('folio_word_doc_v8');
  await h.sync.flush();
  assert.equal(h.saves[0].prune, false);
});

test('a vault answer without entries counts as a failed load', async () => {
  const h = harness(() => Promise.resolve(null as unknown as StudioSuitesBundle));
  assert.equal((await h.sync.hydrate(2500)).state, 'failed');
  assert.equal(h.sync.canPrune(), false);
});

test('a successful load refreshes preferences and preserves unflushed documents before pruning', async () => {
  const local = { 'folio_word_doc_v8:default': '{"blocks":[]}', 'folio_office_stats_lab_v1:second': '{"writer":{"title":"active"}}',
    folio_word_doc_v8: '{"blocks":[{"kind":"paragraph","text":"peer"}]}',
    folio_workbook_v8: '{"sheets":[{"name":"peer","cells":[]}]}', folio_office_stats_lab_v1: '{"writer":{"bodyMarkdown":"peer"}}' };
  const keys = Object.keys(local);
  const h = harness(() => Promise.resolve(bundle({
    ...Object.fromEntries(keys.map((key) => [key, '{}'])), folio_cite_prefs_v1: '{"style":"new"}',
  })));
  for (const [key, value] of Object.entries(local)) h.store.setItem(key, value);
  h.store.setItem('folio_cite_prefs_v1', '{"style":"old"}');
  const res = await h.sync.hydrate(2500);
  assert.deepEqual(res, { state: 'ok', written: 1 });
  assert.equal(h.store.getItem('folio_cite_prefs_v1'), '{"style":"new"}');
  for (const [key, value] of Object.entries(local)) assert.equal(h.store.getItem(key), value);
  assert.deepEqual(h.sync.keptOverVault.sort(), keys.sort());
  await h.sync.flush();
  assert.equal(h.saves[0].prune, true);
  assert.equal(h.saves[0].backUp, true);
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

test('a late load with no conflicting edit asks for no extra backup', async () => {
  let resolveLoad!: (b: StudioSuitesBundle) => void;
  const h = harness(() => new Promise((r) => (resolveLoad = r)));
  const p = h.sync.hydrate(10);
  h.timeout();
  await p;
  h.store.setItem('folio_word_doc_v8', '{"same":1}');
  h.sync.markChanged('folio_word_doc_v8');
  resolveLoad(bundle({ folio_word_doc_v8: '{"same":1}' }));
  await h.sync.lateLoad;
  assert.equal(h.sync.backUpNextFullSave, false);
  await h.sync.flush();
  assert.equal(h.saves[0].backUp, false);
});

test('a failed full save keeps the pending conflict backup for the next one', async () => {
  let resolveLoad!: (b: StudioSuitesBundle) => void;
  const store = new MemoryKeyValueStore();
  const saves: boolean[] = [];
  let fail = true;
  const sync = new SuiteVaultSync({
    store,
    load: () => new Promise((r) => (resolveLoad = r)),
    save: async (_e, _p, backUp) => {
      saves.push(backUp);
      return fail ? { ok: false, error: 'disk full' } : { ok: true };
    },
    report: () => {},
    setTimer: (fn) => {
      fn();
      return 0;
    },
  });
  await sync.hydrate(1);
  store.setItem('folio_word_doc_v8', 'mine');
  sync.markChanged('folio_word_doc_v8');
  resolveLoad(bundle({ folio_word_doc_v8: 'vault' }));
  await sync.lateLoad;
  await sync.flush();
  fail = false;
  await sync.flush();
  await sync.flush();
  assert.deepEqual(saves, [true, true, false]);
});

test('restore saves can ask the vault to back up what they replace', async () => {
  const h = harness(() => Promise.resolve(bundle({})));
  await h.sync.hydrate(10);
  await h.sync.flush({ forcePrune: true, backUpOverwritten: true });
  assert.equal(h.saves[0].backUp, true);
  assert.equal(h.saves[0].prune, true);
});

test('opening a second window before a desktop flush preserves its peer’s newer stack and requests a backup', async () => {
  const key = 'folio_clip_stack_v1';
  const local = '{"clips":[{"id":"one","text":"saved passage","note":"new note"}]}';
  for (const late of [false, true]) {
    let resolveLoad!: (b: StudioSuitesBundle) => void;
    const h = harness(() => new Promise((resolve) => { resolveLoad = resolve; }));
    const pending = h.sync.hydrate(2500);
    if (late) { h.timeout(); await pending; }
    h.store.setItem(key, local);
    resolveLoad(bundle({ [key]: '{"clips":[]}', folio_word_doc_v8: '{"blocks":[]}' }));
    await pending;
    await h.sync.lateLoad;
    assert.equal(h.store.getItem(key), local);
    assert.equal(h.store.getItem('folio_word_doc_v8'), '{"blocks":[]}');
    assert.deepEqual(h.sync.keptOverVault, [key]);
    assert.equal(h.sync.canPrune(), true);
    await h.sync.flush();
    assert.equal(h.saves[0].entries[key], local);
    assert.equal(h.saves[0].backUp, true);
  }
  const fresh = harness(async () => bundle({ [key]: local }));
  assert.equal((await fresh.sync.hydrate(2500)).written, 1);
  assert.equal(fresh.store.getItem(key), local);
});

test('a writer delay cannot let a late snapshot replace a new Word edit or resurrect a peer deletion', async () => {
  const globals = ['window', 'indexedDB', 'navigator'] as const;
  const previous = globals.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  let started!: () => void;
  const entered = new Promise<void>((resolve) => { started = resolve; });
  let grant!: () => void;
  const ready = new Promise<void>((resolve) => { grant = resolve; });
  const locks: string[] = [];
  const request = async (name: string, _opts: LockOptions, run: (lock: object) => Promise<unknown>) => {
    locks.push(name);
    started();
    await ready;
    return run({});
  };
  const succeed = (result: unknown) => {
    const event = { result, onsuccess: () => {} };
    queueMicrotask(() => event.onsuccess());
    return event;
  };
  // Model the reservation transaction: it stays active until getKey stops
  // scheduling requests, then releases the next outer writer.
  const transaction = () => {
    let inFlight = 0;
    const tx = {
      oncomplete: () => {},
      onabort: () => {},
      abort: () => tx.onabort(),
      objectStore: () => ({
        get: () => succeed(undefined),
        put: () => succeed('lock'),
        getKey: () => {
          const read = succeed('lock');
          inFlight++;
          queueMicrotask(() => { if (!--inFlight) tx.oncomplete(); });
          return read;
        },
      }),
    };
    return tx;
  };
  const fake = { open: () => succeed({ transaction, close: () => {} }) };
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request } } });
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fake });
    let resolve!: (b: StudioSuitesBundle) => void;
    const h = harness(() => new Promise((done) => { resolve = done; }));
    const word = 'folio_word_doc_v8', sheet = 'folio_workbook_v8';
    h.store.setItem(sheet, 'removed by a peer during loading');
    const pending = h.sync.hydrate(50);
    h.timeout();
    assert.equal((await pending).state, 'timed-out');
    resolve(bundle({
      folio_clip_stack_v1: '{"clips":[]}', folio_knowledge_suites_v1: '{"vault":1}',
      [word]: 'older manuscript', [sheet]: 'older sheet',
    }));
    await entered;
    h.store.setItem(word, 'new paragraph');
    h.sync.markChanged(word);
    h.store.removeItem(sheet);
    grant();
    await h.sync.lateLoad;
    assert.equal(h.sync.hydration, 'ok');
    assert.equal(h.store.getItem(word), 'new paragraph');
    assert.equal(h.store.getItem(sheet), null);
    assert.equal(h.store.getItem('folio_clip_stack_v1'), '{"clips":[]}');
    assert.equal(h.store.getItem('folio_knowledge_suites_v1'), '{"vault":1}');
    // The abandoned Word receipt must not survive the retry. Only the
    // missing Knowledge and clipboard suites participate in the final pass.
    assert.deepEqual(locks, ['folio-clip-stack', 'folio-home-knowledge-writes', 'folio-writing-folio_word_doc_v8',
      'folio-clip-stack', 'folio-home-knowledge-writes']);
    assert.deepEqual(h.sync.keptOverVault.sort(), [word, sheet].sort());
    await h.sync.flush();
    assert.equal(h.saves[0].backUp, true);
    assert.equal(h.saves[0].entries[word], 'new paragraph');
    assert.equal(h.saves[0].entries[sheet], undefined);
  } finally {
    grant();
    globals.forEach((key, i) => {
      const descriptor = previous[i];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test('opening a peer before autosave preserves local Knowledge even before the listener runs', async () => {
  const key = 'folio_knowledge_suites_v1';
  const latest = JSON.stringify({ notes: ['A new note before opening the second window'] });
  const h = harness(async () => bundle({ [key]: '{"notes":[]}', folio_clip_stack_v1: '{"clips":[]}' }));
  h.store.setItem(key, latest);
  assert.deepEqual(await h.sync.hydrate(2500), { state: 'ok', written: 1 });
  assert.equal(h.store.getItem(key), latest);
  assert.deepEqual(h.sync.keptOverVault, [key]);
  await h.sync.flush();
  assert.equal(h.saves[0].backUp, true);
  assert.equal(h.saves[0].entries[key], latest);
});
