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
import { CAYW_FORMATS, caywKeyCounts, docsForPicks, isRenderedCayw, pullExportUrl } from '../../src/cayw_core.ts';
import { renderedCaywAnswer, textCaywAnswer } from '../../src/cayw_answer.ts';
import { mapNativeDocToRecord, type DocRecord, type NativeDocumentDto } from '../../src/bridge.ts';
import { resolveCitationKey } from '../../src/citation_link.ts';
import { docsForKeys, renderKeyClustersWithCsl } from '../../src/cite_csl_bridge.ts';
import { loadCitePrefs } from '../../src/csl_style_store.ts';
import { findDocByCitekeyOrId } from '../../src/knowledge_md_frontmatter.ts';
import { matchKeysToLibrary, scanManuscriptKeys } from '../../src/manuscript_scan_core.ts';
import { resolveCitekeyEntry } from '../../src/office_writer_core.ts';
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
  assert.deepEqual(searchDocsForCayw(picker.docs, '@paper-502'), docs);
  const picks = docs.map(caywPickFor);
  const items = docsForPicks(picker.docs, picks).map((doc) => ({ doc, extra: null }));
  assert.equal((await renderedCaywAnswer(items, picks, 'formatted-citation', {})).body, '(Paper 502)');
  assert.equal(JSON.parse((await renderedCaywAnswer(items, picks, 'json', {})).body)[0].id, 'paper-502');
  assert.equal((await readConnectorCitationSource(pull.searchParams.get('library')!, fromOpenLibrary)).docs.length, 503);

  response = { ...snapshot, library_id: 'B' };
  await assert.rejects(readNativeCitationExportSource('A'), /different library/);
  await assert.rejects(readConnectorCitationSource('sample', fromOpenLibrary), /open the named library/i);
});

test('live native records, CAYW and export round-trip the same key, with safe old aliases', async (t) => {
  const id = '019493ab-acde-7fac-aaaa-0123456789ab';
  const oldKey = '019493ab-acd';
  const document: NativeDocumentDto = {
    id, library_id: 'A', doc_kind: 'vanilla', content_blake3: null, page_or_spine_cnt: 1,
    title: 'Paper with no stored key', authors_display: 'Sato, Mira', year: 2020,
    venue: 'Research Journal', doi: null, arxiv_id: null, citekey: null, abstract_text: '',
    reading_stage: 'Unread', rating: 0, is_favourite: false,
  };
  desktop(t, async (cmd, args) => {
    if (cmd === 'csl_store_list') return [];
    if (cmd === 'render_csl_items') {
      const request = args.request as { items: { id: string }[]; clusters: { id: string }[][] };
      assert.deepEqual(request.items.map((item) => item.id), [id]);
      assert.deepEqual(request.clusters, [[{ id }], [{ id }], [{ id }]]);
      const cite = { text: '[1]', html: '[1]' };
      return { citations: [cite, cite, cite], bibliography: [{ ...cite, id }], hangingIndent: false, missingIds: [] };
    }
    assert.equal(cmd, 'read_citation_export_snapshot');
    assert.deepEqual(args, { libraryId: 'A' });
    return { library_id: 'A', documents: [{ document, tags: [] }], collections: [], memberships: [] };
  });
  const provisional = mapNativeDocToRecord(document, []);
  const live = mapNativeDocToRecord(document, [], true);
  const [exported] = (await readNativeCitationExportSource('A')).docs;
  assert.equal(provisional.citekey, id);
  assert.equal(provisional.legacyNativeCitekey, undefined, 'a partial catalog cannot prove a short key is unique');
  assert.equal(live.citekey, id);
  assert.equal(live.legacyNativeCitekey, oldKey);
  assert.equal(exported.citekey, id);
  assert.equal(exported.legacyNativeCitekey, oldKey);
  assert.equal(mapNativeDocToRecord({ ...document, citekey: id }, [], true).legacyNativeCitekey, oldKey);
  assert.equal(mapNativeDocToRecord({ ...document, citekey: 'PinnedKey' }, [], true).legacyNativeCitekey, undefined);

  const picks = [caywPickFor(exported)];
  assert.equal(caywPickFor(live).citekey, picks[0].citekey);
  const reply = textCaywAnswer(picks, 'pandoc', {}, caywKeyCounts([exported]));
  assert.equal(reply.body, `[@${id}]`);
  assert.equal(JSON.parse(exportDocs([{ doc: live, extra: null }], 'csljson'))[0].id, id);
  assert.match(exportDocs([{ doc: exported, extra: null }], 'bibtex'), new RegExp(`{${id},`));
  assert.deepEqual(matchKeysToLibrary(scanManuscriptKeys(reply.body).keys, [exported]), [
    { key: id, docId: id, caseMismatch: false },
  ]);

  const legacy = [{ key: oldKey, count: 1 }];
  assert.deepEqual(matchKeysToLibrary(legacy, [provisional]), [{ key: oldKey, docId: null, caseMismatch: false }]);
  assert.deepEqual(matchKeysToLibrary(legacy, [exported]), [{ key: oldKey, docId: id, caseMismatch: false, legacyAlias: true }]);
  assert.deepEqual(docsForKeys([id, oldKey], [live]), { found: [live], unknown: [], ambiguous: [] });
  const rendered = await renderKeyClustersWithCsl([[oldKey, id], [id], [oldKey], ['gone']], [live],
    () => null, loadCitePrefs().defaultStyle, true);
  assert.deepEqual(rendered.citations.map(({ text }) => text), ['[1]', '[1]', '[1]', '']);
  assert.deepEqual(rendered.entries.map((entry) => entry.id), [id]);
  assert.deepEqual(rendered.unknownKeys, ['gone']);
  assert.equal(resolveCitekeyEntry(oldKey, [live]).docId, id);
  assert.equal(resolveCitekeyEntry(oldKey, [live]).citekey, oldKey, 'an old manuscript keeps its key in Writer’s bibliography');
  assert.equal(findDocByCitekeyOrId([live], `@${oldKey}|An old link`), live);
  assert.equal(resolveCitationKey([live], oldKey), live);

  const collision = mapNativeDocToRecord({ ...document, id: '019493ab-acdf-7200-bbbb-0123456789ab' }, [], true);
  const collidingDocs = [live, collision];
  assert.deepEqual(matchKeysToLibrary(legacy, collidingDocs), [{ key: oldKey, docId: null, caseMismatch: false, ambiguous: true }]);
  assert.deepEqual(docsForKeys([oldKey], collidingDocs), { found: [], unknown: [], ambiguous: [oldKey] });
  assert.equal(resolveCitekeyEntry(oldKey, collidingDocs).missing, true);
  assert.equal(findDocByCitekeyOrId(collidingDocs, oldKey), undefined);
  assert.equal(resolveCitationKey(collidingDocs, oldKey), null);
  const pinned = mapNativeDocToRecord({ ...document, id: 'other-doc', citekey: oldKey.toUpperCase() }, [], true);
  const exact = mapNativeDocToRecord({ ...document, id: 'explicit-old-key', citekey: oldKey }, [], true);
  assert.equal(matchKeysToLibrary(legacy, [...collidingDocs, pinned])[0].docId, pinned.id);
  assert.equal(matchKeysToLibrary(legacy, [...collidingDocs, pinned, exact])[0].docId, exact.id);
  assert.equal(resolveCitekeyEntry(oldKey, [...collidingDocs, pinned, exact]).docId, exact.id);
  assert.equal(resolveCitekeyEntry(pinned.id, [...collidingDocs, pinned, exact]).docId, pinned.id);
  assert.equal(findDocByCitekeyOrId([...collidingDocs, pinned, exact], pinned.id), pinned);
});

test('CAYW resolves duplicate keys by the selected document, keeps locators, and refuses ambiguous editor keys', async (t) => {
  function paper(id: string, title: string, citekey: string): DocRecord {
    return {
      id, title, citekey, doc_kind: 'vanilla',
      authors_display: 'Scholar, Jane', year: 2020, venue: 'Research Journal',
      reading_stage: 'Unread', rating: 0, is_favourite: false, page_or_spine_cnt: 1,
      doi: null, tags: [], auto_tags: [], abstract_text: '', excerpt_html: '', portals: [],
    };
  }
  const first = paper('a', 'Earlier study', 'same-key');
  const last = paper('b', 'Later study', 'same-key');
  const unique = paper('c', 'Independent study', 'folio:a');
  const library = [first, unique, last];
  const counts = caywKeyCounts(library);
  const makeItems = (picks: ReturnType<typeof caywPickFor>[]) => docsForPicks(library, picks).map((doc) => ({ doc, extra: null }));

  // selected=1 and the picker both build picks from a particular DocRecord.
  const [selected] = library.filter((p) => p.id === 'a').map(caywPickFor);
  const [picked] = searchDocsForCayw(library, 'earlier').map(caywPickFor);
  assert.deepEqual(selected, picked);
  assert.deepEqual(docsForPicks(library, [picked]), [first]);
  assert.deepEqual(docsForPicks(library, [{ citekey: 'same-key' }]), []);
  assert.deepEqual(docsForPicks(library, [{ docId: 'missing', citekey: 'folio:a' }]), []);

  for (const { id } of CAYW_FORMATS) {
    if (isRenderedCayw(id)) continue;
    const reply = textCaywAnswer([selected], id, {}, counts);
    assert.equal(reply.status, 409, id);
    assert.match(reply.body, /assign and pin unique citation keys/i);
  }
  assert.deepEqual(textCaywAnswer([caywPickFor(unique)], 'pandoc', {}, counts), {
    status: 200, body: '[@folio:a]', contentType: 'text/plain; charset=utf-8',
  });

  const group = [
    { ...picked, locator: ' 5 ' },
    { ...caywPickFor(last), locator: '2', label: 'chapter' },
    { ...caywPickFor(first), locator: '19' },
    caywPickFor(unique),
  ];
  desktop(t, async (cmd, args) => {
    if (cmd === 'csl_store_list') return [];
    assert.equal(cmd, 'render_csl_items');
    const request = args.request as { items: { id: string; title: string }[]; clusters: { id: string }[][] };
    assert.deepEqual(request.items.map(({ id, title }) => ({ id, title })), [
      { id: 'folio:folio:a', title: 'Earlier study' },
      { id: 'folio:b', title: 'Later study' },
      { id: 'folio:a', title: 'Independent study' },
    ]);
    assert.deepEqual(request.clusters, [[
      { id: 'folio:folio:a', locator: '5', label: 'page' },
      { id: 'folio:b', locator: '2', label: 'chapter' },
      { id: 'folio:folio:a', locator: '19', label: 'page' },
      { id: 'folio:a' },
    ]]);
    return { citations: [{ text: '(Grouped citations)', html: '(Grouped citations)' }], bibliography: [], hangingIndent: false, missingIds: [] };
  });

  const json = await renderedCaywAnswer(makeItems(group), group, 'json', { keyCounts: counts });
  assert.deepEqual(JSON.parse(json.body).map(({ id, title }: { id: string; title: string }) => ({ id, title })), [
    { id: 'folio:folio:a', title: 'Earlier study' },
    { id: 'folio:b', title: 'Later study' },
    { id: 'folio:a', title: 'Independent study' },
  ]);
  const single = await renderedCaywAnswer(makeItems([selected]), [selected], 'json', { keyCounts: counts });
  assert.equal(JSON.parse(single.body)[0].id, 'folio:folio:a');
  assert.equal(JSON.parse(single.body)[0].title, first.title);
  assert.equal((await renderedCaywAnswer(makeItems(group), group, 'formatted-citation', { keyCounts: counts })).body, '(Grouped citations)');
  assert.equal(first.citekey, 'same-key');
});
