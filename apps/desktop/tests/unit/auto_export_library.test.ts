import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import {
  loadAutoExports,
  readConnectorCitationSource,
  readNativeCitationExportSource,
  runAutoExport,
  saveAutoExports,
  setAutoExportSource,
} from '../../src/auto_export.ts';
import { parseAutoExports, type AutoExportLibrary } from '../../src/auto_export_core.ts';
import { exportDocs, type DocWithExtra } from '../../src/csl_items_core.ts';
import { docsForPicks, pullExportUrl } from '../../src/cayw_core.ts';
import { renderedCaywAnswer } from '../../src/cayw_answer.ts';
import { caywPickFor, searchDocsForCayw } from '../../src/cayw_picker.ts';

function desktop(t: TestContext, invoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown>): void {
  const storage = new Map<string, string>();
  const globals = {
    window: { __TAURI_INTERNALS__: { invoke } },
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
}

const first: AutoExportLibrary = { id: 'vault:A', title: 'Library A' };
const second: AutoExportLibrary = { id: 'vault:B', title: 'Library B' };

test('auto-export refuses a foreign library, unbound legacy rule, or in-flight library switch', async (t) => {
  const written = new Map([['/vault/refs.json', 'previous contents']]);
  desktop(t, async (cmd, args) => {
    assert.equal(cmd, 'write_text_file');
    const text = String(args.content);
    written.set(String(args.outputPath), text);
    return text.length;
  });
  const [rule, legacy] = parseAutoExports([
    { id: 'a', library: first, scope: { kind: 'library' }, format: 'csljson', path: '/vault/refs.json' },
    { id: 'legacy', scope: { kind: 'library' }, format: 'csljson', path: '/vault/refs.json' },
  ]);
  assert.ok(saveAutoExports([rule, legacy]));
  let current: AutoExportLibrary | null = second;
  let calls = 0;
  const pending = Promise.withResolvers<DocWithExtra[]>();
  const reading = Promise.withResolvers<void>();
  setAutoExportSource({
    current: () => current,
    items: async () => {
      calls++;
      reading.resolve();
      return pending.promise;
    },
  }, () => undefined);

  assert.equal((await runAutoExport(rule, true)).ok, false);
  assert.equal((await runAutoExport(legacy, true)).ok, false);
  assert.equal(calls, 0);

  current = first;
  const exporting = runAutoExport(rule, true);
  await reading.promise;
  current = null;
  pending.resolve([]);
  assert.equal((await exporting).ok, false);
  assert.equal(written.get('/vault/refs.json'), 'previous contents');
  assert.equal(loadAutoExports()[0].lastExportAt, null);

  // An intentionally empty, successfully loaded subset can still be written on demand.
  current = first;
  assert.deepEqual(await runAutoExport(rule, true), { ok: true, count: 0 });
  assert.equal(written.get('/vault/refs.json'), '[]\n');
});

test('the native export source uses all rows, same-library membership and the real metadata', async (t) => {
  const documents = Array.from({ length: 503 }, (_, i) => ({
    document: {
      id: `paper-${i}`, library_id: 'A', doc_kind: 'vanilla', content_blake3: null,
      page_or_spine_cnt: 1, title: `Paper ${i}`, authors_display: '', year: null,
      venue: '', doi: null, arxiv_id: null, citekey: i === 502 ? null : `p${i}`, abstract_text: '',
      reading_stage: 'Unread', rating: 0, is_favourite: false,
    },
    tags: i === 502 ? [['thesis', 'manual', 1]] : [],
  }));
  const nativeCollection = (id: string, parent_id: string | null) => ({
    id, parent_id, library_id: 'A', name: id, sort_order: 0, created_at_ms: 0, modified_at_ms: 0, deleted_hlc: null,
  });
  const snapshot = {
    library_id: 'A',
    documents,
    collections: [nativeCollection('top', null), nativeCollection('child', 'top')],
    memberships: [['child', 'paper-502']],
  };
  let response: unknown = snapshot;
  desktop(t, async (cmd, args) => {
    if (cmd === 'csl_store_list') return [];
    if (cmd === 'render_csl_items') {
      const request = args.request as { items: { id: string; title: string }[]; clusters: { id: string }[][] };
      assert.deepEqual(request.items.map(({ id, title }) => ({ id, title })), [{ id: 'paper-502', title: 'Paper 502' }]);
      assert.deepEqual(request.clusters, [[{ id: 'paper-502' }]]);
      return { citations: [{ text: '(Paper 502)', html: '(Paper 502)' }], bibliography: [], hangingIndent: false, missingIds: [] };
    }
    assert.equal(cmd, 'read_citation_export_snapshot');
    assert.deepEqual(args, { libraryId: 'A' });
    return response;
  });

  const source = await readNativeCitationExportSource('A');
  assert.equal(source.docs.length, 503);
  assert.deepEqual(source.collectionDocs('top', true), new Set(['paper-502']));
  assert.deepEqual(source.collectionDocs('top', false), new Set());
  assert.deepEqual(source.collectionIds('paper-502'), ['child']);
  const older = source.docs.at(-1)!;
  assert.equal(older.title, 'Paper 502');
  assert.deepEqual(older.tags, ['thesis']);
  assert.equal(older.abstract_text, '');
  assert.equal(older.authors_display, '');
  assert.equal(JSON.parse(exportDocs([{ doc: older, extra: null }], 'csljson'))[0].id, 'paper-502');

  // A picker that started in A and a pull URL built for A retain that library after a switch.
  let active = first.id;
  const fromOpenLibrary = (id: string) => (id === active ? source : null);
  const pendingPicker = readConnectorCitationSource(active, fromOpenLibrary);
  const pull = new URL(pullExportUrl({ kind: 'library' }, 'csljson', null, active));
  active = second.id;
  const picker = await pendingPicker;
  const docs = searchDocsForCayw(picker.docs, 'Paper 502');
  assert.equal(docs.length, 1);
  const picks = docs.map(caywPickFor);
  const items = docsForPicks(picker.docs, picks).map((doc) => ({ doc, extra: null }));
  assert.equal((await renderedCaywAnswer(items, picks, 'formatted-citation', {})).body, '(Paper 502)');
  assert.equal(JSON.parse((await renderedCaywAnswer(items, picks, 'json', {})).body)[0].id, 'paper-502');
  assert.equal((await readConnectorCitationSource(pull.searchParams.get('library')!, fromOpenLibrary)).docs.length, 503);

  response = { ...snapshot, library_id: 'B' };
  await assert.rejects(readNativeCitationExportSource('A'), /different library/);
  await assert.rejects(readConnectorCitationSource('sample', fromOpenLibrary), /open the named library/i);
});
