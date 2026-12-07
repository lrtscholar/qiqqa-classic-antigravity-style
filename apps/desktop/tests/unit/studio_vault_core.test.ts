import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyBundleToStore,
  buildStudioBundle,
  collectSuiteEntries,
  MemoryKeyValueStore,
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
