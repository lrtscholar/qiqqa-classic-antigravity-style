import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { migrateCardOrder, moveCard, nextSpan, normalizeSpan, snapSpanToWidth } from '../../src/home_card_layout.ts';
import { buildYearHeatmap, heatLevel, HEATMAP_WEEKS } from '../../src/year_heatmap.ts';
import { dropSeededParkItems, loadFocusProductivityState, SEEDED_SCRATCHPAD } from '../../src/focus_productivity.ts';
import {
  buildResearchTodosDatabase,
  boardIsUsable,
  defaultTodoSyncState,
  describeSyncReport,
  MAX_KEPT_COPIES,
  normalizeTodoSyncState,
  restoreTombstone,
  syncTodosWithBoard,
  type TodoSyncState,
} from '../../src/home_todo_sync.ts';
import { DEFAULT_CARD_ORDER, loadHomeHubState, type ResearchTodoItem } from '../../src/qiqqa_start_hub_state.ts';
import { isSyncableSuiteKey, SUITE_REGISTRY } from '../../src/studio_vault_core.ts';
import type { DbRowRecord } from '../../src/knowledge_types.ts';

// ---------- card layout ----------

test('card spans: old 6/12 values stay, odd values snap, the button cycles 4→6→8→12→4', () => {
  assert.equal(normalizeSpan(6), 6);
  assert.equal(normalizeSpan(12), 12);
  assert.equal(normalizeSpan(7), 6);
  assert.equal(normalizeSpan(9), 8);
  assert.equal(normalizeSpan(3), 4);
  assert.equal(normalizeSpan('x', 8), 8);
  assert.deepEqual([4, 6, 8, 12].map((s) => nextSpan(s as 4)), [6, 8, 12, 4]);
});

test('edge resize snaps the dragged width to the nearest allowed span', () => {
  // 12 columns of 90px with 10px gaps = 1190px.
  assert.equal(snapSpanToWidth(390, 1190, 10), 4);
  assert.equal(snapSpanToWidth(590, 1190, 10), 6);
  assert.equal(snapSpanToWidth(790, 1190, 10), 8);
  assert.equal(snapSpanToWidth(1300, 1190, 10), 12);
  assert.equal(snapSpanToWidth(50, 1190, 10), 4);
});

test('drag-reorder moves a card before or after the drop target', () => {
  const order = ['a', 'b', 'c', 'd'];
  assert.deepEqual(moveCard(order, 'a', 'c', false), ['b', 'a', 'c', 'd']);
  assert.deepEqual(moveCard(order, 'a', 'c', true), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moveCard(order, 'd', 'a', false), ['d', 'a', 'b', 'c']);
  assert.deepEqual(moveCard(order, 'b', 'b', true), order);
  assert.deepEqual(moveCard(order, 'z' as 'a', 'b', true), order);
});

test('saved card order keeps the user order and slots in new cards (parking) next to their neighbour', () => {
  const saved = ['quotes', 'libraries', 'todos', 'velocity', 'workbenches', 'journal_watch', 'bogus', 'todos'];
  const out = migrateCardOrder(saved, DEFAULT_CARD_ORDER);
  assert.deepEqual(out, ['quotes', 'parking', 'libraries', 'todos', 'velocity', 'workbenches', 'journal_watch']);
  assert.deepEqual(migrateCardOrder(undefined, DEFAULT_CARD_ORDER), DEFAULT_CARD_ORDER);
  assert.ok(loadHomeHubState().cardOrder.includes('parking'));
});

// ---------- heatmap ----------

test('heatmap covers 365 days in 53 Sunday-first weeks ending this week', () => {
  for (const day of ['2026-12-08', '2026-12-12', '2026-12-13', '2027-03-01']) {
    const [y, m, d] = day.split('-').map(Number);
    const model = buildYearHeatmap({}, new Date(y, m - 1, d, 15));
    assert.equal(model.weeks.length, HEATMAP_WEEKS);
    assert.ok(model.weeks.every((w) => w.length === 7));
    const inWindow = model.weeks.flat().filter((c) => c.inWindow);
    assert.equal(inWindow.length, 365, day);
    assert.equal(inWindow[inWindow.length - 1].ymd, day);
    assert.equal(model.lastYmd, day);
    assert.equal(new Date(model.weeks[0][0].ymd + 'T12:00').getDay(), 0);
    assert.ok(model.months.length >= 12 && model.months.length <= 13, `${day}: ${model.months.length} month labels`);
  }
});

test('heatmap counts active days, totals and streaks inside the window only', () => {
  const today = new Date(2026, 11, 8, 10);
  const model = buildYearHeatmap(
    {
      '2026-12-08': 2,
      '2026-12-07': 1,
      '2026-12-06': 4,
      '2026-12-01': 1,
      '2026-12-02': 1,
      '2026-12-03': 1,
      '2026-12-04': 1,
      '2025-12-08': 9, // outside: 366 days ago
      '2025-12-09': 3, // first day inside
    },
    today
  );
  assert.equal(model.activeDays, 8);
  assert.equal(model.totalActions, 14);
  assert.equal(model.currentStreak, 3);
  assert.equal(model.longestStreak, 4);
  assert.equal(model.firstYmd, '2025-12-09');
  // A run that ended yesterday still counts until today is over.
  assert.equal(buildYearHeatmap({ '2026-12-07': 1, '2026-12-06': 1 }, today).currentStreak, 2);
  assert.deepEqual([0, 1, 2, 3, 5, 6, 8, 9, 40].map(heatLevel), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
});

// ---------- parking lot ----------

test('the parking lot starts empty and the old seeded sample is dropped', () => {
  assert.deepEqual(loadFocusProductivityState().distractionPark, []);
  const kept = dropSeededParkItems([
    { id: 'dp-1', text: 'Verify robustness check on staggered adoption specification', createdAt: '2026-01-01' },
    { id: 'dp-1', text: 'Verify robustness check on staggered adoption specification (mine)', createdAt: '2026-01-01' },
    { id: 'dp-x', text: 'Email co-author', createdAt: '2026-01-02' },
  ]);
  assert.deepEqual(kept.map((x) => x.text), ['Verify robustness check on staggered adoption specification (mine)', 'Email co-author']);
});

// ---------- to-do ⇄ Notion board sync ----------

function todo(id: string, text: string, extra: Partial<ResearchTodoItem> = {}): ResearchTodoItem {
  return { id, text, done: false, priority: 'medium', milestone: 'Methodology', dueDate: '', linkedCitekeys: [], createdAt: '2026-12-01', ...extra };
}
function row(id: string, cells: DbRowRecord['cells']): DbRowRecord {
  return { id, cells, notesMd: '', checklist: [], createdAt: '2026-12-01T00:00:00.000Z' };
}
const on = (): TodoSyncState => ({ ...defaultTodoSyncState(), enabled: true });
const NOW = new Date('2026-12-08T09:00:00Z');

test('first sync copies Home to-dos to the board and board rows to Home', () => {
  const res = syncTodosWithBoard(
    [todo('td-a', 'Read @barney1991', { priority: 'high' })],
    [row('r-1', { title: 'Code interviews', status: 'In Progress', priority: 'Low' })],
    on(),
    NOW
  );
  assert.equal(res.rows.length, 2);
  const a = res.rows.find((r) => r.id === 'td-a')!;
  assert.deepEqual(
    { t: a.cells.title, s: a.cells.status, p: a.cells.priority, m: a.cells.milestone },
    { t: 'Read @barney1991', s: 'To Do', p: 'High', m: 'Methodology' }
  );
  const b = res.todos.find((t) => t.id === 'r-1')!;
  assert.equal(b.text, 'Code interviews');
  assert.equal(b.priority, 'low');
  assert.equal(b.kanbanStatus, 'In Progress');
  assert.equal(b.done, false);
  assert.equal(res.report.createdOnBoard, 1);
  assert.equal(res.report.createdOnHome, 1);
  assert.ok(res.homeChanged && res.boardChanged);
  // A second pass with nothing edited changes nothing.
  const again = syncTodosWithBoard(res.todos, res.rows, res.state, NOW);
  assert.ok(!again.homeChanged && !again.boardChanged);
});

test('edits flow both ways: drag to Done on the board, rename on Home', () => {
  const first = syncTodosWithBoard([todo('td-a', 'Draft intro'), todo('td-b', 'Run models')], [], on(), NOW);
  const rows = first.rows.map((r) => (r.id === 'td-a' ? { ...r, cells: { ...r.cells, status: 'Done', priority: 'Critical' } } : r));
  const todos = first.todos.map((t) => (t.id === 'td-b' ? { ...t, text: 'Run robustness models' } : t));
  const res = syncTodosWithBoard(todos, rows, first.state, NOW);
  const a = res.todos.find((t) => t.id === 'td-a')!;
  assert.equal(a.done, true);
  assert.equal(a.priority, 'high');
  assert.equal(res.rows.find((r) => r.id === 'td-b')!.cells.title, 'Run robustness models');
  assert.equal(res.report.pulled, 1);
  assert.equal(res.report.pushed, 1);
  // The board's own "Critical" label is not overwritten with "High" on the next pass.
  const again = syncTodosWithBoard(res.todos, res.rows, res.state, NOW);
  assert.equal(again.rows.find((r) => r.id === 'td-a')!.cells.priority, 'Critical');
  assert.ok(!again.boardChanged && !again.homeChanged);
  // Unticking on Home moves the card back out of Done.
  const undone = again.todos.map((t) => (t.id === 'td-a' ? { ...t, done: false } : t));
  const back = syncTodosWithBoard(undone, again.rows, again.state, NOW);
  assert.equal(back.rows.find((r) => r.id === 'td-a')!.cells.status, 'To Do');
});

test('an edit on both sides keeps Home and reports the conflict', () => {
  const first = syncTodosWithBoard([todo('td-a', 'Old')], [], on(), NOW);
  const res = syncTodosWithBoard(
    [{ ...first.todos[0], text: 'Home text' }],
    [{ ...first.rows[0], cells: { ...first.rows[0].cells, title: 'Board text' } }],
    first.state,
    NOW
  );
  assert.equal(res.todos[0].text, 'Home text');
  assert.equal(res.rows[0].cells.title, 'Home text');
  assert.equal(res.report.conflicts, 1);
});

test('deleting on Home tombstones the board row; restore brings both back', () => {
  const first = syncTodosWithBoard([todo('td-a', 'Keep'), todo('td-b', 'Drop me')], [], on(), NOW);
  const res = syncTodosWithBoard(first.todos.filter((t) => t.id !== 'td-b'), first.rows, first.state, NOW);
  assert.deepEqual(res.rows.map((r) => r.id), ['td-a']);
  assert.equal(res.report.removedFromBoard, 1);
  assert.equal(res.state.tombstones.length, 1);
  assert.equal(res.state.tombstones[0].deletedOn, 'home');
  assert.equal(res.state.tombstones[0].row?.cells.title, 'Drop me');
  const restored = restoreTombstone(res.todos, res.rows, res.state, 'td-b')!;
  const after = syncTodosWithBoard(restored.todos, restored.rows, restored.state, NOW);
  assert.deepEqual(after.todos.map((t) => t.id).sort(), ['td-a', 'td-b']);
  assert.deepEqual(after.rows.map((r) => r.id).sort(), ['td-a', 'td-b']);
  assert.equal(after.state.tombstones.length, 0);
});

test('a row edited on the board after the to-do was deleted on Home is kept, not removed', () => {
  const first = syncTodosWithBoard([todo('td-a', 'Task')], [], on(), NOW);
  const edited = [{ ...first.rows[0], cells: { ...first.rows[0].cells, status: 'In Progress' } }];
  const res = syncTodosWithBoard([], edited, first.state, NOW);
  assert.equal(res.rows.length, 1);
  assert.equal(res.todos.length, 1);
  assert.equal(res.todos[0].kanbanStatus, 'In Progress');
  assert.equal(res.report.keptEdited, 1);
  assert.equal(res.state.tombstones.length, 0);
});

test('deleting on the board tombstones the untouched Home to-do; an edited one is kept', () => {
  const first = syncTodosWithBoard([todo('td-a', 'A'), todo('td-b', 'B')], [], on(), NOW);
  const todos = first.todos.map((t) => (t.id === 'td-b' ? { ...t, text: 'B edited' } : t));
  const res = syncTodosWithBoard(todos, [], first.state, NOW);
  assert.deepEqual(res.todos.map((t) => t.id), ['td-b']);
  assert.equal(res.report.removedFromHome, 1);
  assert.equal(res.report.keptEdited, 1);
  assert.equal(res.state.tombstones[0].todo?.text, 'A');
  assert.deepEqual(res.rows.map((r) => r.id), ['td-b']);
});

test('the board is a Kanban grouped by Status with the synced properties', () => {
  const db = buildResearchTodosDatabase();
  assert.equal(db.activeView, 'kanban');
  assert.equal(db.groupByPropId, 'status');
  assert.deepEqual(db.properties.map((p) => p.id), ['title', 'status', 'priority', 'milestone', 'due']);
  assert.deepEqual(db.rows, []);
});

// ---------- vault registry ----------

test('every syncable folio_* key in the source has a label in SUITE_REGISTRY', () => {
  const src = join(import.meta.dirname, '..', '..', 'src');
  const keys = new Set<string>();
  for (const f of readdirSync(src, { recursive: true }) as string[]) {
    if (!/\.(ts|js|mjs)$/.test(f)) continue;
    for (const m of readFileSync(join(src, f), 'utf8').matchAll(/['`"](folio_[a-z0-9_]+_v\d+)['`"]/g)) keys.add(m[1]);
  }
  const labelled = new Set(SUITE_REGISTRY.map((e) => e.key));
  const missing = [...keys].filter((k) => isSyncableSuiteKey(k) && !labelled.has(k)).sort();
  assert.deepEqual(missing, []);
  assert.ok(SUITE_REGISTRY.every((e) => e.label.trim().length > 0));
});

test('the scratchpad starts empty and the old invented notes are dropped; edited text stays', () => {
  assert.equal(loadFocusProductivityState().quickScratchpad, '');
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return mem.size; },
    key: (i: number) => [...mem.keys()][i] ?? null,
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const save = (pad: string) =>
      mem.set('folio_focus_productivity_v10', JSON.stringify({ quickScratchpad: pad, activityRecordedOnly: true }));
    save(SEEDED_SCRATCHPAD);
    assert.equal(loadFocusProductivityState().quickScratchpad, '');
    save(SEEDED_SCRATCHPAD + '\n- my own line');
    assert.equal(loadFocusProductivityState().quickScratchpad, SEEDED_SCRATCHPAD + '\n- my own line');
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test('a blank card on the board stays there until it has a title', () => {
  const res = syncTodosWithBoard([], [row('r-blank', { title: '', status: 'To Do' })], on(), NOW);
  assert.equal(res.todos.length, 0);
  assert.deepEqual(res.rows.map((r) => r.id), ['r-blank']);
  const named = syncTodosWithBoard([], [row('r-blank', { title: 'Now named', status: 'To Do' })], res.state, NOW);
  assert.deepEqual(named.todos.map((t) => t.text), ['Now named']);
});

test('a conflict keeps the board value as an entry and names the item in the message', () => {
  const first = syncTodosWithBoard([todo('td-a', 'Old')], [], on(), NOW);
  const res = syncTodosWithBoard(
    [{ ...first.todos[0], priority: 'high' }],
    [{ ...first.rows[0], cells: { ...first.rows[0].cells, priority: 'Low' } }],
    first.state,
    NOW
  );
  assert.deepEqual(res.state.conflicts.map((c) => [c.id, c.field, c.homeValue, c.boardValue]), [['td-a', 'priority', 'High', 'Low']]);
  assert.match(describeSyncReport(res.report), /“Old” edited on both sides/);
});

test('saved sync state drops malformed copies and keeps at most the newest copies', () => {
  const good = (i: number) => ({ id: `r${i}`, deletedOn: 'home', removedAt: '', title: 't', row: { id: `r${i}`, cells: { title: 't' }, notesMd: '', checklist: [], createdAt: '' } });
  const st = normalizeTodoSyncState({
    tombstones: [
      { id: 'x', deletedOn: 'home', title: 'no row' },
      { id: 'y', deletedOn: 'notion', todo: { id: 'y' } },
      { id: 'z', deletedOn: 'sideways' },
      ...Array.from({ length: MAX_KEPT_COPIES + 5 }, (_, i) => good(i)),
    ],
    conflicts: [{ id: 'a', field: 'bogus', homeValue: '', boardValue: '' }],
  });
  assert.equal(st.tombstones.length, MAX_KEPT_COPIES);
  assert.equal(st.tombstones[0].id, 'r0');
  assert.deepEqual(st.conflicts, []);
});

test('a board missing Task or Status is not usable for sync', () => {
  const db = buildResearchTodosDatabase();
  assert.ok(boardIsUsable(db));
  assert.ok(!boardIsUsable({ properties: db.properties.filter((p) => p.id !== 'status') }));
});

test('a first link where both sides already differ keeps Home and records the board value', () => {
  const res = syncTodosWithBoard(
    [todo('td-a', 'Home words')],
    [row('td-a', { title: 'Board words', status: 'To Do', priority: 'Medium' })],
    on(),
    NOW
  );
  assert.equal(res.rows[0].cells.title, 'Home words');
  assert.deepEqual(res.state.conflicts.map((c) => [c.field, c.boardValue]), [['title', 'Board words']]);
});

test('a board update keeps the live row objects an open peek drawer holds, and drops removed keys', async () => {
  const { mergeDatabaseInPlace } = await import('../../src/notion_db_merge.ts');
  const live = buildResearchTodosDatabase() as ReturnType<typeof buildResearchTodosDatabase> & { stale?: string };
  live.stale = 'old';
  live.rows = [row('a', { title: 'A', status: 'To Do', gone: 'x' }), row('b', { title: 'B' })];
  const peekRow = live.rows[0];
  const rowsArray = live.rows;
  const next = JSON.parse(JSON.stringify({ ...live, stale: undefined }));
  delete next.stale;
  next.rows = [{ ...next.rows[0], cells: { title: 'A2', status: 'Done' } }, row('c', { title: 'C' })];
  mergeDatabaseInPlace(live, next);
  assert.equal(live.rows, rowsArray);
  assert.equal(live.rows[0], peekRow);
  assert.deepEqual(peekRow.cells, { title: 'A2', status: 'Done' });
  assert.deepEqual(live.rows.map((r) => r.id), ['a', 'c']);
  assert.ok(!('stale' in live));
  // An edit made through the drawer's captured row is on the saved object.
  peekRow.cells.title = 'Edited in peek';
  assert.equal(live.rows.find((r) => r.id === 'a')!.cells.title, 'Edited in peek');
});
