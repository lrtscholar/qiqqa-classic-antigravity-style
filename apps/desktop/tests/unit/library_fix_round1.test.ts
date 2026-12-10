// Fix round 1 (judge J2 #11, #14, #15): honest cited-works report, vault marks as per-item
// synced ops (moved out of local storage once), and import step failures reported.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resetLocalStoreForTests } from '../../src/local_store';

class MemoryStorage {
  data = new Map<string, string>();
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

type Call = { cmd: string; args?: Record<string, unknown> };
const calls: Call[] = [];
let fail = false;
/** Records in each vault library (for library_records_present); null: every id is present. */
let libraryRecords: Record<string, string[]> | null = null;
(globalThis as { window?: unknown }).window = {
  __TAURI_INTERNALS__: {
    invoke: async (cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      if (fail) throw new Error('vault is read-only');
      if (cmd === 'library_records_present') {
        const ids = (args?.ids as string[] | undefined) ?? [];
        const lib = libraryRecords?.[String(args?.libraryId)];
        return libraryRecords ? ids.filter((id) => lib?.includes(id)) : ids;
      }
      return (args?.keys as string[] | undefined)?.length ?? 0;
    },
  },
};

const marks = await import('../../src/library_marks');
const cited = await import('../../src/retraction_cited');
const imp = await import('../../src/library_import_core');

test('vault marks are sent one key at a time and local ones move into the vault once', async () => {
  storage.setItem('folio_my_publications_v1', JSON.stringify({ ids: ['old1'] }));
  storage.setItem('folio_not_duplicates_v1', JSON.stringify({ pairs: ['a|b'] }));
  resetLocalStoreForTests();
  marks.resetLibraryMarksForTests();
  let notified = 0;
  const off = marks.onLibraryMarksChange(() => notified++);
  const reports: string[] = [];
  await marks.adoptNativeMarks('lib1', [['my-publication', 'p1']], (m) => reports.push(m));
  assert.deepEqual(
    calls.filter((c) => c.cmd !== 'library_records_present').map((c) => [c.cmd, c.args?.mark, c.args?.keys, c.args?.present]),
    [
      ['set_library_marks', 'not-duplicate', ['a|b'], true],
      ['set_library_marks', 'my-publication', ['old1'], true],
    ]
  );
  assert.equal(storage.getItem('folio_my_publications_v1'), null, 'moved, so cleared here');
  assert.equal(storage.getItem('folio_not_duplicates_v1'), null);
  assert.ok(marks.isMyPublication('p1') && marks.isMyPublication('old1'));
  assert.ok(marks.isNotDuplicatePair('b', 'a'));

  calls.length = 0;
  assert.equal(marks.markNotDuplicates(['x', 'y', 'z']), 3);
  assert.ok(marks.setMyPublication(['p1'], false));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(
    calls.map((c) => [c.args?.mark, c.args?.keys, c.args?.present]),
    [
      ['not-duplicate', ['x|y', 'x|z', 'y|z'], true],
      ['my-publication', ['p1'], false],
    ]
  );
  assert.equal(marks.isMyPublication('p1'), false);
  assert.ok(marks.notDuplicateIds().has('z'));
  assert.equal(storage.getItem('folio_not_duplicates_v1'), null, 'vault marks never go to local storage');
  assert.ok(notified >= 3);

  // A failed send is reported and undone here.
  fail = true;
  assert.ok(marks.unmarkNotDuplicates('x', 'y'));
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(marks.isNotDuplicatePair('x', 'y'), 'restored after the failure');
  assert.ok(reports.some((m) => /read-only/.test(m)), reports.join('\n'));
  fail = false;

  // Back to a local library: local storage again.
  await marks.adoptNativeMarks(null, [], () => {});
  assert.equal(marks.isMyPublication('old1'), false);
  assert.equal(marks.markNotDuplicates(['m', 'n']), 1);
  assert.match(storage.getItem('folio_not_duplicates_v1') ?? '', /m\|n/);
  off();
});

test('a failed move from local storage keeps the local marks for the next try', async () => {
  storage.setItem('folio_my_publications_v1', JSON.stringify({ ids: ['keep'] }));
  resetLocalStoreForTests();
  marks.resetLibraryMarksForTests();
  fail = true;
  await marks.adoptNativeMarks('lib1', [], () => {});
  fail = false;
  assert.match(storage.getItem('folio_my_publications_v1') ?? '', /keep/);
  await marks.adoptNativeMarks(null, [], () => {});
});

test('local marks move only into the library their records belong to (fix round 2)', async () => {
  storage.setItem('folio_my_publications_v1', JSON.stringify({ ids: ['p1', 'p2'] }));
  storage.setItem('folio_not_duplicates_v1', JSON.stringify({ pairs: ['a1|b1', 'a1|x2', 'a2|b2'] }));
  resetLocalStoreForTests();
  marks.resetLibraryMarksForTests();
  libraryRecords = { lib1: ['p1', 'a1', 'b1'], lib2: ['p2', 'x2', 'a2', 'b2'] };
  calls.length = 0;
  await marks.adoptNativeMarks('lib1', [], () => {});
  const sent = () => calls.filter((c) => c.cmd === 'set_library_marks').map((c) => [c.args?.libraryId, c.args?.mark, c.args?.keys]);
  assert.deepEqual(sent(), [
    ['lib1', 'not-duplicate', ['a1|b1']],
    ['lib1', 'my-publication', ['p1']],
  ]);
  assert.ok(marks.isMyPublication('p1') && !marks.isMyPublication('p2'), 'lib1 shows only its own marks');
  // The other library's marks wait in local storage.
  assert.deepEqual(JSON.parse(storage.getItem('folio_my_publications_v1') ?? '{}').ids, ['p2']);
  assert.deepEqual(JSON.parse(storage.getItem('folio_not_duplicates_v1') ?? '{}').pairs, ['a1|x2', 'a2|b2']);
  calls.length = 0;
  await marks.adoptNativeMarks('lib2', [], () => {});
  assert.deepEqual(sent(), [
    ['lib2', 'not-duplicate', ['a2|b2']],
    ['lib2', 'my-publication', ['p2']],
  ]);
  assert.ok(marks.isMyPublication('p2'));
  assert.equal(storage.getItem('folio_my_publications_v1'), null, 'all moved, so cleared');
  // A pair across two libraries belongs to neither: it stays.
  assert.deepEqual(JSON.parse(storage.getItem('folio_not_duplicates_v1') ?? '{}').pairs, ['a1|x2']);
  libraryRecords = null;
  storage.removeItem('folio_not_duplicates_v1');
  resetLocalStoreForTests();
  await marks.adoptNativeMarks(null, [], () => {});
});

test('the cited-works report counts only checked works and gives no all-clear when checks failed', () => {
  const base = { cited: 12, withDoi: 10, checked: 0, flagged: [], notInCrossref: 0, failed: 10, problem: null };
  const none = cited.citedReportSummary(base);
  assert.match(none.intro, /None of them could be checked/);
  assert.equal(none.allClear, null);
  const some = cited.citedReportSummary({ ...base, checked: 7, failed: 2, notInCrossref: 1 });
  assert.match(some.intro, /7 were checked/);
  assert.match(some.intro, /1 is not in Crossref, 2 could not be checked/);
  assert.match(some.allClear ?? '', /2 could not be checked/);
  const all = cited.citedReportSummary({ ...base, checked: 10, failed: 0 });
  assert.equal(all.allClear, 'None of the checked works is retracted or under an expression of concern.');
});

test('records saved without their item data are counted in the import report', () => {
  const line = imp.describeImport({ added: 3, skipped: 1, failed: 0, lastId: null, incomplete: 2, incompleteError: 'disk full' }, 'refs.bib');
  assert.equal(line, 'Imported 3 references from refs.bib; 1 reference already in the library (skipped); 2 references saved without their tags or full item data (disk full).');
  assert.equal(imp.describeImport({ added: 1, skipped: 0, failed: 0, lastId: null }, 'x'), 'Imported 1 reference from x.');
});

test('collections tree keys follow the WAI-ARIA tree pattern', async () => {
  const { treeKeyAction } = await import('../../src/library_tree_keys');
  // My library, A (expanded) > A1 (collapsed, has children), B, then the Trash view.
  const items = [
    { level: 1, expandable: false, expanded: false },
    { level: 2, expandable: true, expanded: true },
    { level: 3, expandable: true, expanded: false },
    { level: 2, expandable: false, expanded: false },
    { level: 1, expandable: false, expanded: false },
  ];
  assert.deepEqual(treeKeyAction(items, 0, 'ArrowDown'), { kind: 'focus', index: 1 });
  assert.deepEqual(treeKeyAction(items, 4, 'ArrowDown'), { kind: 'none' });
  assert.deepEqual(treeKeyAction(items, 0, 'ArrowUp'), { kind: 'none' });
  assert.deepEqual(treeKeyAction(items, 3, 'Home'), { kind: 'focus', index: 0 });
  assert.deepEqual(treeKeyAction(items, 1, 'End'), { kind: 'focus', index: 4 });
  assert.deepEqual(treeKeyAction(items, 1, 'ArrowRight'), { kind: 'focus', index: 2 }, 'expanded: to the first child');
  assert.deepEqual(treeKeyAction(items, 2, 'ArrowRight'), { kind: 'expand', index: 2 });
  assert.deepEqual(treeKeyAction(items, 3, 'ArrowRight'), { kind: 'none' });
  assert.deepEqual(treeKeyAction(items, 1, 'ArrowLeft'), { kind: 'collapse', index: 1 });
  assert.deepEqual(treeKeyAction(items, 2, 'ArrowLeft'), { kind: 'focus', index: 1 }, 'to the parent');
  assert.deepEqual(treeKeyAction(items, 3, 'ArrowLeft'), { kind: 'focus', index: 0 });
  assert.deepEqual(treeKeyAction(items, 0, 'ArrowLeft'), { kind: 'none' });
  assert.deepEqual(treeKeyAction(items, 3, 'Enter'), { kind: 'activate', index: 3 });
  assert.deepEqual(treeKeyAction(items, 3, 'x'), { kind: 'none' });
  assert.deepEqual(treeKeyAction([], 0, 'ArrowDown'), { kind: 'none' });
});
