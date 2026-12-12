import test from 'node:test';
import assert from 'node:assert/strict';
import { respectCaptureOptOut, collectSuiteEntries, MemoryKeyValueStore, type StudioSuitesBundle } from '../../src/studio_vault_core.ts';
import { SuiteVaultSync } from '../../src/studio_vault_sync.ts';
import { restoreQuestion, restoreSuiteBackup } from '../../src/studio_vault_backups.ts';

const backup: StudioSuitesBundle = {
  format: 'folio-studio-suites',
  version: 1,
  device_id: 'd',
  hlc: '',
  saved_at_ms: Date.UTC(2026, 11, 8, 9, 30),
  entries: { folio_word_doc_v8: '{"blocks":["from backup"]}', folio_workbook_v8: '{"sheets":[1]}' },
};

function seeded() {
  const store = new MemoryKeyValueStore();
  store.setItem('folio_word_doc_v8', '{"blocks":["current"]}');
  store.setItem('folio_knowledge_suites_v1', '{"vault":1}');
  return store;
}

test('a restore whose vault save fails puts every suite back', async () => {
  const store = seeded();
  const before = collectSuiteEntries(store);
  const res = await restoreSuiteBackup('removed-1.json', {
    store,
    read: async () => ({ ok: true, value: backup }),
    flush: async () => false,
  });
  assert.equal(res.ok, false);
  assert.match(!res.ok ? res.message : '', /Restore undone.*unchanged/);
  assert.deepEqual(collectSuiteEntries(store), before);
});

test('a restore in a window that never loaded the vault sends the restored suites with backups, then rolls back on failure', async () => {
  const store = seeded();
  const before = collectSuiteEntries(store);
  const saves: { keys: string[]; prune: boolean; backUp: boolean }[] = [];
  const sync = new SuiteVaultSync({
    store,
    load: () => Promise.reject(new Error('locked')),
    save: async (entries, prune, backUp) => {
      saves.push({ keys: Object.keys(entries).sort(), prune, backUp });
      return { ok: false, error: 'disk full' };
    },
    report: () => {},
  });
  await sync.hydrate(10);
  const res = await restoreSuiteBackup('overwritten-1.json', {
    store,
    read: async () => ({ ok: true, value: backup }),
    flush: async (keys) => {
      for (const k of keys) sync.markChanged(k);
      return (await sync.flush({ backUpOverwritten: true })).ok;
    },
  });
  assert.equal(res.ok, false);
  assert.deepEqual(saves, [{ keys: ['folio_word_doc_v8', 'folio_workbook_v8'], prune: false, backUp: true }]);
  assert.deepEqual(collectSuiteEntries(store), before);
});

test('a successful restore applies the backup over current suites', async () => {
  const store = seeded();
  const res = await restoreSuiteBackup('removed-1.json', {
    store,
    read: async () => ({ ok: true, value: backup }),
    flush: async () => true,
  });
  assert.deepEqual(res, { ok: true, count: 2 });
  assert.equal(store.getItem('folio_word_doc_v8'), '{"blocks":["from backup"]}');
  assert.equal(store.getItem('folio_knowledge_suites_v1'), '{"vault":1}');
});

test('an unreadable or empty backup changes nothing', async () => {
  const store = seeded();
  const before = collectSuiteEntries(store);
  const unreadable = await restoreSuiteBackup('removed-2.json', { store, read: async () => ({ ok: false, error: 'invalid suite backup' }), flush: async () => true });
  assert.match(!unreadable.ok ? unreadable.message : '', /Could not read the backup: invalid suite backup/);
  const empty = await restoreSuiteBackup('removed-3.json', { store, read: async () => ({ ok: true, value: { ...backup, entries: {} } }), flush: async () => true });
  assert.equal(empty.ok, false);
  assert.deepEqual(collectSuiteEntries(store), before);
});

test('the confirm names the suites and when the backup was saved', () => {
  const q = restoreQuestion({ keys: Object.keys(backup.entries), saved_at_ms: backup.saved_at_ms, kind: 'removed' });
  assert.match(q, /Restore 2 suite\(s\)/);
  assert.match(q, /Quick Word/);
  assert.match(q, /2026/);
  assert.match(q, /keeps a backup copy/);
});

test('rollback never removes a new peer capture or overwrites another window’s note after a delayed save', async () => {
  for (const throws of [false, true]) {
    const store = seeded();
    const res = await restoreSuiteBackup('removed-1.json', {
      store,
      read: async () => ({ ok: true, value: backup }),
      flush: async () => {
        store.setItem('folio_clip_stack_v1', '{"clips":[{"id":"peer","text":"Retain me"}]}');
        store.setItem('folio_knowledge_suites_v1', '{"note":"peer edit"}');
        store.setItem('folio_workbook_v8', '{"sheets":[2]}');
        if (throws) throw new Error('desktop unavailable');
        return false;
      },
    });
    assert.equal(res.ok, false);
    assert.equal(store.getItem('folio_word_doc_v8'), '{"blocks":["current"]}');
    assert.equal(store.getItem('folio_knowledge_suites_v1'), '{"note":"peer edit"}');
    assert.equal(store.getItem('folio_workbook_v8'), '{"sheets":[2]}');
    assert.match(store.getItem('folio_clip_stack_v1')!, /Retain me/);
  }
});

test('a peer copy made after confirmation cancels even a successful delayed read of a suite backup', async () => {
  const store = seeded();
  const key = 'folio_clip_stack_v1';
  const fresh = '{"clips":[{"id":"new","text":"Added after confirmation"}]}';
  let saved = false;
  const result = await restoreSuiteBackup('overwritten-1.json', {
    store,
    read: async () => {
      await Promise.resolve();
      store.setItem(key, fresh);
      return { ok: true, value: { ...backup, entries: { [key]: '{"clips":[]}' } } };
    },
    flush: async () => { saved = true; return true; },
  });
  assert.equal(result.ok, false);
  assert.equal(saved, false);
  assert.equal(store.getItem(key), fresh);
});

test('restoring older clips backs up the latest local bytes first and never opts in to capture', async () => {
  const key = 'folio_clip_stack_v1';
  const current = JSON.stringify({ version: 1, captureAll: false, collectionMode: false, clips: [{ text: 'Just copied' }] });
  const older = JSON.stringify({ version: 1, captureAll: true, collectionMode: true, clips: [{ text: 'Earlier' }] });
  for (const failure of ['none', 'preserve', 'save', 'changed during backup']) {
    const store = seeded();
    store.setItem(key, current);
    const latest = current.replace('Just copied', 'Another copy');
    const events: string[] = [];
    let savedCopy = '';
    let storedOnCopy: string | null = null;
    let written: string | null = null;
    const result = await restoreSuiteBackup('overwritten-4.json', {
      store, read: async () => ({ ok: true, value: { ...backup, entries: { [key]: older } } }),
      preserve: async (before) => {
        events.push('preserve');
        savedCopy = before[key];
        storedOnCopy = store.getItem(key);
        if (failure === 'changed during backup') store.setItem(key, latest);
        return failure !== 'preserve';
      },
      flush: async () => {
        events.push('save');
        written = store.getItem(key);
        return failure !== 'save';
      },
    });
    assert.equal(result.ok, failure === 'none');
    assert.equal(savedCopy, current);
    assert.equal(storedOnCopy, current);
    const canApply = failure === 'none' || failure === 'save';
    assert.deepEqual(events, canApply ? ['preserve', 'save'] : ['preserve']);
    if (canApply) assert.deepEqual(JSON.parse(written ?? '{}'), {
      version: 1, captureAll: false, collectionMode: false, clips: [{ text: 'Earlier' }],
    });
    assert.equal(store.getItem(key), failure === 'changed during backup' ? latest : failure === 'none' ? written : current);
  }
});

test('even an empty backup cannot undo a privacy decision or turn on collection mode', () => {
  const key = 'folio_clip_stack_v1';
  const before = { [key]: '{"clips":[],"captureAll":false}' };
  const after = respectCaptureOptOut(before, {});
  assert.equal(JSON.parse(after![key]).captureAll, false);
  const active = respectCaptureOptOut({}, { [key]: '{"clips":[],"collectionMode":true}' });
  assert.equal(JSON.parse(active![key]).collectionMode, false);
  for (const raw of ['{', 'null', '{"clips":[],"captureAll":"false"}', '{"clips":1}']) {
    assert.equal(respectCaptureOptOut(before, { [key]: raw }), undefined);
    assert.equal(JSON.parse(respectCaptureOptOut({ [key]: raw }, {})![key]).captureAll, false);
  }
});
