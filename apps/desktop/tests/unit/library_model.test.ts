import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onLocalStoreProblem, resetLocalStoreForTests } from '../../src/local_store';

class MemoryStorage {
  data = new Map<string, string>();
  failWrites = false;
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
    if (this.failWrites) throw new DOMException('Storage is full', 'QuotaExceededError');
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

const lc = await import('../../src/library_collections');
const prefs = await import('../../src/library_model_prefs');
const trash = await import('../../src/library_trash');
const rc = await import('../../src/retraction_check');
const cols = await import('../../src/library_columns');
const { ScholarlyFetchError } = await import('../../src/scholarly_fetch');

type Col = import('../../src/library_collections').LibraryCollection;
const col = (id: string, parent: string | null, name = id, sort = 0, deleted: number | null = null): Col => ({
  id,
  parent_id: parent,
  name,
  sort_order: sort,
  created_at_ms: 1,
  modified_at_ms: 1,
  deleted_at_ms: deleted,
});

test('collection tree: nesting, expansion, descendants and cycle refusal', () => {
  const list = [col('a', null, 'Alpha', 1), col('b', null, 'Beta', 0), col('a1', 'a', 'Child 10', 1), col('a2', 'a', 'Child 9', 0), col('a1x', 'a1'), col('gone', 'a', 'Gone', 2, 5)];
  const collapsed = lc.buildCollectionTree(list, new Set());
  assert.deepEqual(collapsed.map((r) => r.collection.id), ['b', 'a']);
  assert.equal(collapsed[1].hasChildren, true);
  const open = lc.buildCollectionTree(list, new Set(['a', 'a1']));
  assert.deepEqual(open.map((r) => [r.collection.id, r.depth]), [['b', 0], ['a', 0], ['a2', 1], ['a1', 1], ['a1x', 2]]);
  assert.deepEqual(lc.descendantIds(list, 'a').sort(), ['a', 'a1', 'a1x', 'a2', 'gone']);
  assert.equal(lc.wouldCycle(list, 'a', 'a1x'), true);
  assert.equal(lc.wouldCycle(list, 'a', 'a'), true);
  assert.equal(lc.wouldCycle(list, 'a1', 'b'), false);
  // A parent loop in synced data still shows every collection.
  const loop = lc.buildCollectionTree([col('x', 'y'), col('y', 'x')], new Set(['x', 'y']));
  assert.equal(loop.length, 2);
});

test('a parent loop from concurrent moves is cut in one place for the tree, descendants and trash', () => {
  // y moved under x last, so y loses its move and goes to the top; x stays under y.
  const x = { ...col('x', 'y'), modified_at_ms: 5 };
  const y = { ...col('y', 'x'), modified_at_ms: 9 };
  const z = col('z', 'x');
  for (const list of [[x, y, z], [z, y, x]]) {
    const rows = lc.buildCollectionTree(list, new Set(['x', 'y']));
    assert.deepEqual(rows.map((r) => [r.collection.id, r.depth]), [['y', 0], ['x', 1], ['z', 2]]);
    assert.deepEqual(lc.descendantIds(list, 'x').sort(), ['x', 'z'], 'trashing x leaves y alone');
    assert.deepEqual(lc.descendantIds(list, 'y').sort(), ['x', 'y', 'z']);
    assert.equal(lc.effectiveParents(list).get('y'), null);
  }
  // Equal times: the larger id goes to the top, on every device.
  assert.equal(lc.effectiveParents([col('a', 'b'), col('b', 'a')]).get('b'), null);
});

test('HLC wall time is read as hex milliseconds', () => {
  assert.equal(lc.hlcWallMs('0000018c2b3a4f00-0001-dev'), 0x18c2b3a4f00);
});

test('local backend: create, nest, file items, subcollection view, trash, restore, purge, relations', async () => {
  const reports: string[] = [];
  lc.configureLibraryModel({ report: (m) => reports.push(m) });
  await lc.loadLibraryModel({ kind: 'local' });
  const top = await lc.createCollection('  Reading  ');
  assert.ok(top);
  assert.equal(top.name, 'Reading');
  const sub = await lc.createCollection('Methods', top.id);
  assert.ok(sub);
  assert.equal(await lc.createCollection('   '), null);
  assert.equal(await lc.addDocsToCollection(top.id, ['d1', 'd2', 'd1']), 2);
  assert.equal(await lc.addDocsToCollection(top.id, ['d1']), 0);
  assert.equal(await lc.addDocsToCollection(sub.id, ['d3']), 1);
  assert.deepEqual([...lc.docIdsInCollection(top.id)].sort(), ['d1', 'd2']);
  assert.deepEqual([...lc.docIdsInCollection(top.id, true)].sort(), ['d1', 'd2', 'd3']);
  assert.equal(lc.isUnfiled('d4'), true);
  assert.equal(lc.isUnfiled('d3'), false);
  assert.equal(await lc.moveCollection(top.id, sub.id), false);
  assert.match(reports.at(-1) ?? '', /cannot go inside itself/);

  assert.equal(await lc.setItemsRelated('d1', 'd2', true), true);
  assert.deepEqual(lc.relatedDocIds('d2'), ['d1']);
  assert.equal(await lc.setItemsRelated('d1', 'd1', true), false);

  // Persisted under the syncable key and reloaded intact.
  assert.ok(storage.getItem('folio_library_collections_v1'));
  await lc.loadLibraryModel({ kind: 'local' });
  assert.equal(lc.listCollections().length, 2);
  assert.deepEqual(lc.relatedDocIds('d1'), ['d2']);

  assert.equal(await lc.trashCollection(top.id), true);
  assert.equal(lc.listCollections().length, 0);
  assert.equal(lc.trashedCollections().length, 2);
  assert.equal(lc.isUnfiled('d1'), true, 'items in a trashed collection count as unfiled');
  assert.equal(await lc.addDocsToCollection(top.id, ['d9']), null);
  assert.equal(await lc.restoreCollection(sub.id), true, 'restoring a child restores its parent');
  assert.equal(lc.listCollections().length, 2);
  assert.equal(await lc.trashCollection(sub.id), true);
  assert.equal(await lc.purgeCollection(sub.id), true);
  assert.deepEqual(lc.listCollections({ includeTrashed: true }).map((c) => c.id), [top.id]);

  await lc.forgetDocsLocally(['d1']);
  assert.deepEqual([...lc.docIdsInCollection(top.id)], ['d2']);
  assert.deepEqual(lc.relatedDocIds('d2'), []);
});

test('failed local collection writes leave the visible and persisted model intact', async () => {
  storage.clear();
  await lc.loadLibraryModel({ kind: 'local' });
  const top = await lc.createCollection('Reading');
  assert.ok(top);
  const child = await lc.createCollection('Methods', top.id);
  assert.ok(child);
  assert.equal(await lc.addDocsToCollection(top.id, ['p1']), 1);
  assert.equal(await lc.addDocsToCollection(child.id, ['p2']), 1);
  assert.equal(await lc.setItemsRelated('p1', 'p2', true), true);
  assert.equal(await lc.trashCollection(child.id), true);
  const before = storage.getItem('folio_library_collections_v1');
  const reports: string[] = [];
  const stopReporting = onLocalStoreProblem((message) => reports.push(message));
  let changes = 0;
  const stopListening = lc.onLibraryModelChange(() => { changes++; });
  storage.failWrites = true;
  try {
    assert.equal(await lc.createCollection('Unsaved'), null);
    assert.equal(await lc.renameCollection(top.id, 'Renamed'), false);
    assert.equal(await lc.moveCollection(child.id, null), false);
    assert.equal(await lc.trashCollection(top.id), false);
    assert.equal(await lc.restoreCollection(child.id), false);
    assert.equal(await lc.purgeCollection(child.id), false);
    assert.equal(await lc.addDocsToCollection(top.id, ['p3']), null);
    assert.equal(await lc.removeDocsFromCollection(top.id, ['p1']), null);
    assert.equal(await lc.setItemsRelated('p1', 'p2', false), false);
    assert.equal(await lc.forgetDocsLocally(['p1']), false);
    assert.equal(changes, 0, 'failed writes do not publish model changes');
    assert.ok(reports.some((message) => message.includes('the storage area is full')));
  } finally {
    storage.failWrites = false;
    stopListening();
    stopReporting();
  }

  const assertUnchanged = () => {
    assert.equal(lc.getCollection(top.id)?.name, 'Reading');
    assert.equal(lc.getCollection(top.id)?.deleted_at_ms, null);
    assert.equal(lc.getCollection(child.id)?.parent_id, top.id);
    assert.deepEqual(lc.trashedCollections().map((c) => c.id), [child.id]);
    assert.deepEqual([...lc.docIdsInCollection(top.id)], ['p1']);
    assert.deepEqual(lc.relatedDocIds('p1'), ['p2']);
    assert.equal(lc.listCollections({ includeTrashed: true }).length, 2);
  };
  assertUnchanged();
  assert.equal(storage.getItem('folio_library_collections_v1'), before);
  await lc.loadLibraryModel({ kind: 'local' });
  assertUnchanged();
  assert.equal(await lc.addDocsToCollection(top.id, ['p3']), 1, 'filing succeeds on retry');
});

test('permanent document cleanup leaves newer saved collection data from another tab intact', async () => {
  const key = 'folio_library_collections_v1';
  const saved = storage.getItem(key);
  try {
    const first = col('c1', null);
    const second = col('c2', null);
    storage.setItem(key, JSON.stringify({
      collections: [first], members: { c1: ['gone'] }, relations: [['gone', 'kept']],
    }));
    await lc.loadLibraryModel({ kind: 'local' });

    storage.setItem(key, JSON.stringify({
      collections: [first, second],
      members: { c1: ['gone'], c2: ['gone', 'kept'] },
      relations: [['gone', 'kept'], ['kept', 'unrelated']],
    }));
    assert.equal(await lc.forgetDocsLocally(['gone']), true);
    assert.deepEqual(JSON.parse(storage.getItem(key)!), {
      collections: [first, second], members: { c2: ['kept'] }, relations: [['kept', 'unrelated']],
    });
    assert.deepEqual([...lc.docIdsInCollection('c1')], []);
  } finally {
    if (saved === null) storage.removeItem(key);
    else storage.setItem(key, saved);
    await lc.loadLibraryModel({ kind: 'local' });
  }
});

test('collection cleanup reads current saved trash before deleting in a stale tab', async () => {
  const key = 'folio_library_collections_v1';
  const saved = storage.getItem(key);
  try {
    const trashed = col('c1', null, 'Restored elsewhere', 0, 2);
    const deleted = col('c2', null, 'Old trash', 1, 2);
    const newCollection = col('c3', null, 'Created elsewhere', 2);
    storage.setItem(key, JSON.stringify({ collections: [trashed, deleted], members: { c1: ['first'] }, relations: [] }));
    await lc.loadLibraryModel({ kind: 'local' });

    const restored = { ...trashed, deleted_at_ms: null };
    storage.setItem(key, JSON.stringify({
      collections: [restored, deleted, newCollection],
      members: { c1: ['first'], c2: ['second'], c3: ['third'] },
      relations: [],
    }));
    assert.equal(await lc.purgeCollection('c1'), false);
    assert.equal(await lc.emptyLocalCollectionTrash(null), 1);
    assert.deepEqual(JSON.parse(storage.getItem(key)!), {
      collections: [restored, newCollection], members: { c1: ['first'], c3: ['third'] }, relations: [],
    });
    assert.deepEqual([...lc.docIdsInCollection('c3')], ['third']);
  } finally {
    if (saved === null) storage.removeItem(key);
    else storage.setItem(key, saved);
    await lc.loadLibraryModel({ kind: 'local' });
  }
});

test('local collection mutations rebound from stale state and refuse a stale restore', async () => {
  const key = 'folio_library_collections_v1';
  const prior = storage.getItem(key);
  try {
    const old = col('old', null, 'Old trash', 0, 2);
    const kept = col('kept', null, 'Keep');
    storage.setItem(key, JSON.stringify({ collections: [old, kept], members: {}, relations: [] }));
    await lc.loadLibraryModel({ kind: 'local' });

    const newer = col('newer', null, 'Added elsewhere', 4);
    const current = JSON.stringify({
      collections: [kept, newer], members: { newer: ['third'] }, relations: [['first', 'third']],
    });
    storage.setItem(key, current);
    assert.equal(await lc.restoreCollection(old.id), false);
    assert.equal(storage.getItem(key), current);
    assert.deepEqual(lc.trashedCollections(), []);
    assert.deepEqual([...lc.docIdsInCollection(newer.id)], ['third']);

    // An unrelated edit uses the latest names, memberships and relations from storage.
    const renamedElsewhere = { ...newer, name: 'Renamed elsewhere' };
    storage.setItem(key, JSON.stringify({
      collections: [kept, renamedElsewhere], members: { newer: ['third', 'fourth'] }, relations: [['first', 'third']],
    }));
    assert.equal(await lc.renameCollection(kept.id, 'Renamed here'), true);
    assert.equal(lc.getCollection(newer.id)?.name, 'Renamed elsewhere');
    assert.deepEqual([...lc.docIdsInCollection(newer.id)], ['third', 'fourth']);
    assert.deepEqual(lc.relatedDocIds('first'), ['third']);
  } finally {
    if (prior === null) storage.removeItem(key);
    else storage.setItem(key, prior);
    await lc.loadLibraryModel({ kind: 'local' });
  }
});

test('automatic trash cleanup keeps a younger subcollection and its items', async () => {
  const key = 'folio_library_collections_v1';
  const saved = storage.getItem(key);
  try {
    storage.setItem(key, JSON.stringify({
      collections: [col('parent', null, 'Old', 0, 2), col('child', 'parent', 'Young', 0, 4)],
      members: { child: ['paper'] },
      relations: [],
    }));
    await lc.loadLibraryModel({ kind: 'local' });

    assert.equal(await lc.emptyLocalCollectionTrash(3), 1);
    await lc.loadLibraryModel({ kind: 'local' });
    assert.deepEqual(lc.trashedCollections().map((c) => [c.id, c.parent_id]), [['child', null]]);
    assert.equal(await lc.restoreCollection('child'), true);
    assert.deepEqual([...lc.docIdsInCollection('child')], ['paper']);
    assert.equal(await lc.purgeCollection('child'), false, 'permanent deletion refuses a live collection');
  } finally {
    if (saved === null) storage.removeItem(key);
    else storage.setItem(key, saved);
    await lc.loadLibraryModel({ kind: 'local' });
  }
});

test('coloured tags: nine positions, reorder, toggle plan, emoji tags', () => {
  let list: import('../../src/library_model_prefs').ColoredTag[] = [];
  for (let i = 1; i <= 9; i++) {
    const r = prefs.assignTagColor(list, `t${i}`, prefs.TAG_COLOR_PALETTE[i % 10].hex, i);
    assert.ok(Array.isArray(r));
    list = r;
  }
  const tenth = prefs.assignTagColor(list, 't10', '#d93025', 1);
  assert.ok(!Array.isArray(tenth));
  const moved = prefs.assignTagColor(list, 'T9', '#d93025', 1);
  assert.ok(Array.isArray(moved));
  assert.equal(moved[0].name, 'T9');
  assert.equal(moved.length, 9);
  assert.equal(prefs.removeTagColor(moved, 't9').length, 8);
  assert.deepEqual(prefs.toggleColoredTagPlan(1, list, [['t1'], ['x']]), { tag: 't1', add: true });
  assert.deepEqual(prefs.toggleColoredTagPlan(1, list, [['T1'], ['t1']]), { tag: 't1', add: false });
  assert.equal(prefs.toggleColoredTagPlan(9, list.slice(0, 3), [['a']]), null);
  assert.deepEqual(prefs.coloredTagsOf(['t3', 'zzz', 't1'], list).map((t) => t.name), ['t1', 't3']);
  assert.deepEqual(prefs.emojiTagsOf(['⭐', '📌 todo', 'plain', '©2020', '👍🏽']), ['⭐', '📌', '👍🏽']);
  assert.equal(prefs.tagColorClass('#1A73E8'), 'lm-tc-5');
  assert.equal(prefs.tagColorClass('#123456'), 'lm-tc-9');
  assert.equal(prefs.saveColoredTags(list), true);
  assert.equal(prefs.loadColoredTags().length, 9);
});

test('library model prefs: defaults and normalisation', () => {
  const d = prefs.defaultLibraryModelPrefs();
  assert.equal(d.trashAutoEmptyDays, 30);
  assert.equal(d.weeklyRetractionCheck, false);
  assert.equal(d.showAutomaticTags, true);
  const p = prefs.updateLibraryModelPrefs({ showSubcollectionItems: true });
  assert.equal(p.showSubcollectionItems, true);
  assert.equal(prefs.loadLibraryModelPrefs().showSubcollectionItems, true);
});

test('trash auto-empty cut-off and days remaining', () => {
  const day = 86_400_000;
  const now = 100 * day;
  const entries = [{ deletedAtMs: now - 31 * day }, { deletedAtMs: now - 29 * day }, { deletedAtMs: 0 }];
  assert.deepEqual(trash.dueForAutoEmpty(entries, 30, now), [entries[0]]);
  assert.deepEqual(trash.dueForAutoEmpty(entries, 0, now), []);
  assert.equal(trash.daysUntilAutoEmpty(now - 29 * day, 30, now), 1);
  assert.equal(trash.daysUntilAutoEmpty(now, 0, now), null);
  trash.setBrowserTrash([]);
  trash.addToBrowserTrash([{ id: 'x' } as never], 5);
  assert.equal(trash.trashEntries(false)[0].deletedAtMs, 5);
  assert.equal(trash.takeFromBrowserTrash(['x']).length, 1);
  assert.equal(trash.trashEntries(false).length, 0);
});

test('retraction check reads Crossref updated-by, caches, and treats 404 as not in Crossref', async () => {
  rc.resetRetractionCacheForTests({});
  const urls: string[] = [];
  const fetchJson = async (url: string): Promise<unknown> => {
    urls.push(url);
    if (url.endsWith(encodeURIComponent('10.1000/retracted'))) {
      return { message: { 'updated-by': [{ type: 'retraction', DOI: '10.1000/notice', updated: { 'date-parts': [[2021, 3, 4]] }, source: 'retraction-watch', label: 'Retraction' }] } };
    }
    if (url.endsWith(encodeURIComponent('10.1000/concern'))) return { message: { 'updated-by': [{ type: 'expression_of_concern', DOI: '10.1000/eoc' }] } };
    if (url.endsWith(encodeURIComponent('10.1000/missing'))) throw new ScholarlyFetchError('not found', true);
    if (url.endsWith(encodeURIComponent('10.1000/down'))) throw new Error('HTTP 503');
    return { message: { 'updated-by': [{ type: 'correction', DOI: '10.1000/corr' }] } };
  };
  const res = await rc.checkRetractions(['https://doi.org/10.1000/RETRACTED', '10.1000/concern', '10.1000/clean', '10.1000/missing', '10.1000/down', null, 'not-a-doi'], { fetchJson, now: () => 42 });
  assert.equal(urls.length, 5);
  assert.ok(urls.every((u) => u.startsWith('https://api.crossref.org/works/')));
  assert.equal(res.checked, 3);
  assert.equal(res.skippedNoDoi, 2);
  assert.deepEqual(res.notInCrossref, ['10.1000/missing']);
  assert.equal(res.failed.length, 1);
  assert.deepEqual(res.flagged.map((f) => [f.doi, f.status]).sort(), [['10.1000/concern', 'concern'], ['10.1000/retracted', 'retracted']]);
  assert.equal(rc.retractionStatus('10.1000/retracted'), 'retracted');
  assert.equal(rc.retractionRecord('10.1000/retracted')?.notices[0].date, '2021-03-04');
  assert.equal(rc.retractionStatus('10.1000/clean'), 'clear', 'corrections do not flag an item');
  assert.equal(rc.retractionStatus('10.1000/missing'), 'unchecked');
  assert.equal(rc.retractionStatus('10.1000/down'), 'unchecked');
  // The cache survives a reload from storage.
  rc.resetRetractionCacheForTests(null);
  assert.equal(rc.retractionStatus('10.1000/retracted'), 'retracted');
  assert.deepEqual(rc.parseCrossrefUpdates({ message: { 'update-to': [{ type: 'retraction' }] } }).isNoticeFor, ['retraction']);
  assert.equal(rc.weeklyCheckDue(false, 0, 10 ** 12), false);
  assert.equal(rc.weeklyCheckDue(true, 0, 10 ** 12), true);
  assert.equal(rc.weeklyCheckDue(true, 10 ** 12 - 1000, 10 ** 12), false);
});

test('item columns: text and natural sort keys', () => {
  const doc = {
    id: 'd',
    title: 'T',
    authors_display: 'Doe, J.',
    year: 2020,
    doi: null,
    doc_kind: 'pdf',
    tags: [],
    csl: { type: 'article-journal', title: 'T', volume: '12', issue: '3', page: '5-9', issued: { 'date-parts': [[2020, 5]] } },
    modified_at_ms: 7,
  } as never;
  const ex = { highlights: [{}, {}], boxAnnotations: [{}] } as never;
  cols.setNotesCounter(() => 4);
  assert.equal(cols.itemColumnText('itemtype', doc, ex), 'Journal article');
  assert.equal(cols.itemColumnText('volume', doc, ex), '12');
  assert.equal(cols.itemColumnText('bibpages', doc, ex), '5-9');
  assert.equal(cols.itemColumnText('annotations', doc, ex), '3');
  assert.equal(cols.itemColumnText('notes', doc, ex), '4');
  assert.equal(cols.itemColumnText('attachment', doc, ex), 'PDF');
  assert.equal(cols.itemColumnSortKey('modified', doc, ex), 7);
  assert.equal(typeof cols.itemColumnSortKey('date', doc, ex), 'string');
  cols.setNotesCounter(() => 0);
});

test('item editor: creator reorder stays in bounds', async () => {
  const { moveCreator } = await import('../../src/item_editor_ui');
  const a = { family: 'A', given: '', role: 'author' as const };
  const b = { family: 'B', given: '', role: 'editor' as const };
  assert.deepEqual(moveCreator([a, b], 1, -1).map((c) => c.family), ['B', 'A']);
  assert.deepEqual(moveCreator([a, b], 0, -1).map((c) => c.family), ['A', 'B']);
  assert.deepEqual(moveCreator([a, b], 1, 1).map((c) => c.family), ['A', 'B']);
});
