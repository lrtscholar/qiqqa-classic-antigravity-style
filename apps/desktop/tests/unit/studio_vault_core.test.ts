import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyBundleToStore,
  buildStudioBundle,
  collectSuiteEntries,
  isSyncableSuiteKey,
  libraryRestoreEntries,
  privateBackupEntries,
  MemoryKeyValueStore,
  restoreSuiteEntries,
  summarizeSuiteEntries,
  validateStudioBundle,
} from '../../src/studio_vault_core.ts';

const extraKey = 'folio_qiqqa_doc_extra_v5';
const ownedKey = extraKey + ':lib-test';
const target = { libraryId: 'lib-test', native: false, ids: new Set(['match', 'new']), fallback: { new: { comments: 'legacy text' } }, isolated: false };

test('a private snapshot retains full annotations without transferring PDF credentials', () => {
  const marks = { comments: 'review', customBibFields: [{ key: 'number', value: '3' }], ocrPages: { 1: { text: 'OCR' } } };
  const full = JSON.stringify({ match: { ...marks, pdfPassword: 'device-only' } });
  const original = { [extraKey]: full, [ownedKey]: full, [ownedKey + '__unreadable_42']: 'device-only' };
  const entries = privateBackupEntries(original);
  assert.ok(!JSON.stringify(entries).includes('device-only'));
  assert.equal(original[extraKey], full);
  assert.deepEqual(JSON.parse(entries[extraKey]).match, marks);
  assert.deepEqual(JSON.parse(entries[ownedKey]).match, marks);
  assert.throws(() => privateBackupEntries({ [ownedKey]: '{"a":null}' }), /Unreadable/);
});

test('restoring scoped documents preserves sibling notes, other papers and local passwords', () => {
  const existing = {
    [extraKey]: '{"match":{"comments":"A"}}',
    [ownedKey]: '{"match":{"comments":"B","pdfPassword":"local"},"later":{"comments":"unrelated"}}',
    folio_library_collections_v1: 'A collections',
    folio_removed_suite: 'obsolete',
  };
  const incoming = {
    [extraKey]: '{"match":{"comments":"earlier A"}}',
    [ownedKey]: '{"match":{"comments":"from backup","pdfPassword":"external"},"later":{"comments":"unowned"}}',
    folio_library_collections_v1: 'earlier collections',
    folio_new_suite: 'restored',
  };
  const result = libraryRestoreEntries(existing, incoming, target);
  assert.equal(result[extraKey], existing[extraKey]);
  assert.equal(result.folio_library_collections_v1, existing.folio_library_collections_v1);
  assert.deepEqual(JSON.parse(result[ownedKey]), {
    match: { comments: 'from backup', pdfPassword: 'local' }, new: { comments: 'legacy text' }, later: { comments: 'unrelated' },
  });
  assert.equal(result.folio_new_suite, 'restored');
  assert.ok(!Object.hasOwn(result, 'folio_removed_suite'));
  assert.throws(() => libraryRestoreEntries(existing, { [ownedKey]: '{broken' }, target));
});

test('a legacy recovery copies only portable references to a fresh catalog while the native vault restores by paper', () => {
  const current = { [extraKey]: '{"other":{"comments":"keep"}}', folio_active: 'current' };
  const incoming = { [extraKey]: '{"other":{"comments":"old"},"match":{"comments":"incoming"}}', folio_active: 'previous' };
  const isolated = libraryRestoreEntries(current, incoming, { ...target, isolated: true });
  assert.deepEqual(isolated, { ...current, [ownedKey]: '{"new":{"comments":"legacy text"}}' });
  const native = libraryRestoreEntries(current, incoming, { ...target, native: true });
  assert.deepEqual(JSON.parse(native[extraKey]), {
    other: { comments: 'keep' }, match: { comments: 'incoming' }, new: { comments: 'legacy text' },
  });
});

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

test('device-local recovery copies stay on the device during export, import and rollback', async () => {
  const store = seeded();
  const privateCopy = 'folio_scholarly_api_v1__unreadable_1234';
  const nestedCopy = 'folio_palette_mru_v7__unreadable_42__unreadable_43';
  const regularCopy = 'folio_knowledge_suites_v1__unreadable_1234';
  store.setItem(privateCopy, 'device secret');
  store.setItem(nestedCopy, 'local cache');
  store.setItem(regularCopy, 'recoverable notes');
  assert.equal(isSyncableSuiteKey(privateCopy), false);
  const entries = collectSuiteEntries(store);
  assert.equal(entries[regularCopy], 'recoverable notes');
  assert.ok(!(privateCopy in entries) && !(nestedCopy in entries));
  const incoming = { ...entries, [privateCopy]: 'foreign secret', [nestedCopy]: 'foreign cache' };
  const exported = await buildStudioBundle(incoming);
  assert.deepEqual(exported.entries, entries);
  assert.equal((await validateStudioBundle({ ...exported, entries: incoming })).ok, false);
  for (const mode of ['merge', 'replace'] as const) {
    assert.equal(applyBundleToStore(store, { entries: incoming }, mode).written, 0);
  }
  assert.equal(restoreSuiteEntries(store, incoming), true);
  assert.equal(store.getItem(privateCopy), 'device secret');
  assert.equal(store.getItem(nestedCopy), 'local cache');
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
