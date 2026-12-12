import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textRevision } from '../../src/auto_export_core.ts';
import { stableHash } from '../../src/import_merge_core.ts';
import {
  applyBundleToStore,
  buildStudioBundle,
  collectSuiteEntries,
  isSyncableSuiteKey,
  libraryRestoreEntries,
  privateBackupEntries,
  MemoryKeyValueStore,
  restoredRevisions,
  restoreSuiteEntries,
  sameSuiteEntries,
  summarizeSuiteEntries,
  validateStudioBundle,
} from '../../src/studio_vault_core.ts';

const extraKey = 'folio_qiqqa_doc_extra_v5';
const ownedKey = extraKey + ':lib-test';
const target = { libraryId: 'lib-test', native: false, ids: new Set(['match', 'new']), fallback: { new: { comments: 'legacy text' } }, isolated: false };

test('restore uses each changed writer’s exact scope, including combined Home and Knowledge revisions', () => {
  const before = {
    [extraKey]: 'existing default', [ownedKey]: 'old notes',
    folio_home_hub_v10: '{"homeRevision":"h1"}',
    folio_knowledge_suites_v1: '{"knowledgeRevision":"k2","knowledgeReceipt":"k1"}',
    folio_focus_productivity_v10: 'old progress', folio_focus_goal_v1: 'old goal',
    folio_research_projects_v1: '{"revision":"previous"}',
    folio_office_stats_lab_v1: '{"writer":"legacy private text"}',
    'folio_synthesis_matrix_v7:lib-test': '{"revision":"m1"}',
  };
  const after = {
    [extraKey]: before[extraKey], [ownedKey]: 'restored notes',
    [ownedKey + '__unreadable_1234']: 'recovery copy',
    folio_home_hub_v10: before.folio_home_hub_v10,
    folio_knowledge_suites_v1: '{"knowledgeRevision":"k3"}',
    folio_focus_goal_v1: 'new goal', folio_focus_scratchpad_v1: 'private scratchpad',
    folio_discourse_qce_v7: '[]',
    folio_research_projects_v1: '{"revision":"next"}',
    folio_office_stats_lab_v1: '{"revision":"office"}',
    'folio_word_doc_v8:lib-test': '{"revision":"word"}',
    folio_unprotected_suite: 'no lock',
  };
  const changes = restoredRevisions(before, after);
  const records = Object.fromEntries(changes.map(({ name, ...revision }) => [name, revision]));
  assert.deepEqual(records, {
    'folio-document-details:lib-test': { before: stableHash('old notes'), after: stableHash('restored notes') },
    'folio-home-knowledge-writes': { before: '["h1","k1"]', after: '["h1","k3"]', hash: true },
    'folio-focus-activity': { before: textRevision('old progress'), after: undefined },
    'folio-focus-sprintIntention': { before: textRevision('old goal'), after: textRevision('new goal') },
    'folio-focus-quickScratchpad': { before: undefined, after: textRevision('private scratchpad') },
    'folio-discourse-ledger': { before: stableHash(null), after: stableHash('[]') },
    'folio-research-projects': { before: 'previous', after: 'next', hash: true },
    'folio-writing-folio_office_stats_lab_v1': { before: 'legacy-' + stableHash(before.folio_office_stats_lab_v1), after: 'office', hash: true },
    'folio-writing-folio_word_doc_v8:lib-test': { before: undefined, after: 'word', hash: true },
    'folio-writing-folio_synthesis_matrix_v7:lib-test': { before: 'm1', after: undefined, hash: true },
  });
  assert.equal(changes.length, Object.keys(records).length);
  assert.deepEqual(restoredRevisions(before, before), []);
  assert.deepEqual(restoredRevisions({ [extraKey]: '{}' }, {}), [
    { name: 'folio-document-details', before: stableHash('{}'), after: stableHash(null) },
  ]);
});

test('a delayed rollback restores its own writes and leaves later additions, deletions and edits alone', () => {
  const store = new MemoryKeyValueStore();
  const before = { folio_changed: 'old', folio_deleted: 'old', folio_removed: 'old', folio_keep: 'old' };
  const applied = { folio_changed: 'restored', folio_deleted: 'restored', folio_added: 'restored', folio_keep: 'restored' };
  const current = { folio_added: 'restored', folio_changed: 'later edit', folio_new: 'later addition', folio_keep: 'restored' };
  for (const [k, value] of Object.entries(current)) store.setItem(k, value);
  assert.equal(sameSuiteEntries(applied, current), false);
  assert.equal(restoreSuiteEntries(store, before, applied), true);
  assert.equal(sameSuiteEntries(collectSuiteEntries(store), {
    folio_changed: 'later edit', folio_new: 'later addition', folio_removed: 'old', folio_keep: 'old',
  }), true);
});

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

test('old backups restore marks to the matching file and retain only local passwords for every version', () => {
  const existing = { [ownedKey]: JSON.stringify({ match: {
    browserPdfId: 'active', comments: 'Today', primaryFileName: 'Supplement.pdf', pdfPassword: 'local-active',
    highlights: [{ id: 'new' }], otherPdfFiles: { earlier: { pdfPassword: 'local-earlier' } },
  } }) };
  const backup = { [ownedKey]: JSON.stringify({ match: {
    browserPdfId: 'earlier', comments: 'Recovered note', primaryFileName: 'Earlier.pdf', pdfPassword: 'foreign-earlier',
    highlights: [{ id: 'old' }], otherPdfFiles: { active: { primaryFileName: 'Wrong.pdf', pdfPassword: 'foreign-active' } },
  } }) };
  const restored = libraryRestoreEntries(existing, backup, target);
  const row = JSON.parse(restored[ownedKey]).match;
  assert.equal(row.comments, 'Recovered note');
  assert.equal(row.primaryFileName, 'Supplement.pdf');
  assert.equal(row.pdfPassword, 'local-active');
  assert.deepEqual(row.highlights, [{ id: 'new' }]);
  assert.deepEqual(row.otherPdfFiles.earlier, {
    primaryFileName: 'Earlier.pdf', pdfPassword: 'local-earlier', highlights: [{ id: 'old' }],
  });
  assert.doesNotMatch(restored[ownedKey], /foreign-/);
  assert.doesNotMatch(privateBackupEntries(restored)[ownedKey], /pdfPassword|local-/);
  assert.doesNotMatch(privateBackupEntries(backup)[ownedKey], /pdfPassword|foreign-/);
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
