import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyBundleToStore,
  buildStudioBundle,
  collectSuiteEntries,
  MemoryKeyValueStore,
  restoreSuiteEntries,
  summarizeSuiteEntries,
  validateStudioBundle,
} from '../../src/studio_vault_core.ts';

function seeded() {
  const s = new MemoryKeyValueStore();
  s.setItem('folio_knowledge_suites_v1', '{"obsidian":{}}');
  s.setItem('folio_office_stats_lab_v1', '{"writer":{}}');
  s.setItem('folio_palette_mru_v7', '["x"]');
  s.setItem('unrelated', 'keep');
  return s;
}

test('collect captures every syncable folio_* suite but not device-local caches', () => {
  const e = collectSuiteEntries(seeded());
  assert.deepEqual(Object.keys(e), ['folio_knowledge_suites_v1', 'folio_office_stats_lab_v1']);
});

test('bundle round-trips with SHA-256 integrity and rejects tampering', async () => {
  const b = await buildStudioBundle(collectSuiteEntries(seeded()), { nowMs: 1 });
  assert.equal((await validateStudioBundle(JSON.parse(JSON.stringify(b)))).ok, true);
  const tampered = { ...b, entries: { ...b.entries, folio_office_stats_lab_v1: '{"writer":"evil"}' } };
  const v = await validateStudioBundle(tampered);
  assert.equal(v.ok, false);
  assert.match(v.errors.join(' '), /SHA-256/);
  assert.equal((await validateStudioBundle({ format: 'x' })).ok, false);
  assert.equal((await validateStudioBundle({ format: 'folio-studio-suites', version: 1, entries: { '../evil': '{}' } })).ok, false);
});

test('replace restore removes suites absent from the backup; merge keeps them', () => {
  const s = seeded();
  const r1 = applyBundleToStore(s, { entries: { folio_knowledge_suites_v1: '{"obsidian":{"v":2}}' } }, 'merge');
  assert.equal(r1.written, 1);
  assert.equal(r1.removed, 0);
  assert.ok(s.getItem('folio_office_stats_lab_v1'));
  const r2 = applyBundleToStore(s, { entries: { folio_knowledge_suites_v1: '{"obsidian":{"v":2}}' } }, 'replace');
  assert.equal(r2.removed, 1);
  assert.equal(s.getItem('folio_office_stats_lab_v1'), null);
  assert.equal(s.getItem('unrelated'), 'keep');
  assert.equal(s.getItem('folio_palette_mru_v7'), '["x"]');
});

test('inventory labels known suites', () => {
  const rows = summarizeSuiteEntries({ folio_knowledge_suites_v1: '{}', folio_custom_x: 'abc' });
  assert.ok(rows.find((r) => r.key === 'folio_knowledge_suites_v1')!.label.includes('Obsidian'));
  assert.equal(rows.find((r) => r.key === 'folio_custom_x')!.group, 'Other');
});

test('a restore that fails part-way puts every suite back as it was', () => {
  const s = seeded();
  const before = { off: s.getItem('folio_office_stats_lab_v1'), know: s.getItem('folio_knowledge_suites_v1') };
  const origSet = s.setItem.bind(s);
  let calls = 0;
  s.setItem = (k: string, v: string) => {
    calls++;
    if (calls === 2) {
      const e = new Error('full');
      e.name = 'QuotaExceededError';
      throw e;
    }
    origSet(k, v);
  };
  const r = applyBundleToStore(
    s,
    { entries: { folio_knowledge_suites_v1: '{"new":1}', folio_word_doc_v8: '{"new":2}', folio_zz_v1: '{}' } },
    'replace'
  );
  assert.equal(r.error, 'the storage area is full');
  assert.equal(r.rollbackIncomplete, false);
  assert.equal(s.getItem('folio_office_stats_lab_v1'), before.off);
  assert.equal(s.getItem('folio_knowledge_suites_v1'), before.know);
  assert.equal(s.getItem('folio_word_doc_v8'), null);
});

test('restoreSuiteEntries removes suites added since the snapshot', () => {
  const s = seeded();
  const snap = collectSuiteEntries(s);
  s.setItem('folio_new_v1', '{}');
  s.setItem('folio_knowledge_suites_v1', 'changed');
  assert.equal(restoreSuiteEntries(s, snap), true);
  assert.deepEqual(collectSuiteEntries(s), snap);
  assert.equal(s.getItem('unrelated'), 'keep');
});

test('silent restore failures roll back earlier changes and report incomplete recovery', () => {
  const first = 'folio_knowledge_suites_v1';
  const second = 'folio_office_stats_lab_v1';
  for (const refuse of ['write', 'remove', 'rollback']) {
    const store = new MemoryKeyValueStore();
    store.setItem(first, 'old');
    store.setItem(second, 'keep');
    const set = store.setItem.bind(store);
    store.setItem = (key, raw) => {
      if (key !== second && !(key === first && raw === 'old' && refuse === 'rollback')) set(key, raw);
    };
    if (refuse === 'remove') store.removeItem = () => {};
    const entries = refuse === 'remove' ? { [first]: 'new' } : { [first]: 'new', [second]: 'replaced' };
    const result = applyBundleToStore(store, { entries }, 'replace');
    assert.match(result.error ?? '', /could not be/);
    assert.equal(result.rollbackIncomplete, refuse === 'rollback');
    assert.equal(store.getItem(first), refuse === 'rollback' ? 'new' : 'old');
    assert.equal(store.getItem(second), 'keep');
  }
});
