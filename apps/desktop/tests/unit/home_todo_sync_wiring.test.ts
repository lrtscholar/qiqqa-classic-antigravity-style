import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetLocalStoreForTests } from '../../src/local_store.ts';
import { RESEARCH_TODOS_DB_ID, buildResearchTodosDatabase, rowFromTodo } from '../../src/home_todo_sync.ts';
import { keepTaskOnHome } from '../../src/focus_tasks.ts';
import {
  resolveTodoConflict,
  restoreRemovedTodo,
  restoreSeparateTask,
  reviewTaskSync,
  runTodoSync,
  scheduleTodoSync,
  setTodoBoardLoaderForTests,
  type TodoBoardApi,
} from '../../src/home_todo_sync_wiring.ts';
import { loadHomeHubState, saveHomeHubState, type ResearchTodoItem } from '../../src/qiqqa_start_hub_state.ts';
import type { ResearchDatabase } from '../../src/knowledge_types.ts';

const HOME_KEY = 'folio_home_hub_v10';

class MemoryStorage {
  data = new Map<string, string>();
  failKeys = new Set<string>();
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
    if (this.failKeys.has(k)) throw new Error('QuotaExceededError');
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

/** A stand-in Notion suite holding databases in memory. */
class FakeBoard implements TodoBoardApi {
  async withKnowledgeWrite<T>(job: () => T): Promise<T> { return job(); }
  dbs = new Map<string, ResearchDatabase>();
  failWrites = false;
  failAfter = Infinity;
  readNotionDatabase(id: string) {
    const d = this.dbs.get(id);
    return d ? (JSON.parse(JSON.stringify(d)) as ResearchDatabase) : null;
  }
  writeNotionDatabase(db: ResearchDatabase) {
    if (this.failWrites || this.failAfter-- <= 0) return false;
    this.dbs.set(db.id, JSON.parse(JSON.stringify(db)));
    return true;
  }
  deleteNotionDatabase(id: string) {
    this.dbs.delete(id);
    return true;
  }
  showNotionDatabase() {}
  rows() {
    return (this.dbs.get(RESEARCH_TODOS_DB_ID)?.rows ?? []).map((r) => String(r.cells.title));
  }
}

let store: MemoryStorage;
let board: FakeBoard;
beforeEach(async () => {
  // Let a sync queued by the previous test (resolveTodoConflict schedules one) finish first.
  await new Promise((r) => setTimeout(r, 30));
  resetLocalStoreForTests();
  store = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = store;
  board = new FakeBoard();
  setTodoBoardLoaderForTests(async () => board);
});

function todo(id: string, text: string): ResearchTodoItem {
  return { id, text, done: false, priority: 'medium', milestone: '', dueDate: '', linkedCitekeys: [], createdAt: '2026-12-08' };
}
function addHomeTodo(t: ResearchTodoItem) {
  const hub = loadHomeHubState();
  hub.todos.unshift(t);
  saveHomeHubState(hub);
}

test('Sync now consumes a scheduled pass without invalidating a new review and still handles the next change', async (t) => {
  await runTodoSync({ enable: true });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let loads = 0;
  setTodoBoardLoaderForTests(async () => { loads++; return board; });
  addHomeTodo(todo('first', 'Finish the appendix'));
  scheduleTodoSync();
  await runTodoSync();
  const reviewed = store.getItem(HOME_KEY);
  assert.deepEqual(board.rows(), ['Finish the appendix']);
  t.mock.timers.tick(500);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(loads, 1);
  assert.equal(store.getItem(HOME_KEY), reviewed);

  addHomeTodo(todo('second', 'Check the figures'));
  scheduleTodoSync();
  t.mock.timers.tick(500);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(loads, 2);
  assert.deepEqual(board.rows().sort(), ['Check the figures', 'Finish the appendix']);
});

test('sync defers pending tasks, preserves an edited mirror, and resumes using only reviewed board values', async () => {
  const task = { ...todo('pending', 'Home draft'), quickCaptureBoardPending: true as const };
  addHomeTodo(task);
  await runTodoSync({ enable: true });
  assert.deepEqual(board.rows(), []);
  const mirror = rowFromTodo(todo('pending', 'Edited on the board'), '2026-12-11');
  mirror.notesMd = 'A linked analysis';
  board.dbs.get(RESEARCH_TODOS_DB_ID)!.rows.push(mirror);
  await runTodoSync();
  assert.deepEqual(board.rows(), ['Edited on the board']);
  assert.equal(loadHomeHubState().todos[0].text, 'Home draft');
  assert.equal(await keepTaskOnHome(task.id, task.text), 'saved');
  assert.equal(loadHomeHubState().todos[0].quickCaptureBoardPending, undefined);
  await runTodoSync();
  const before = await reviewTaskSync(task.id);
  if (typeof before === 'string') return assert.fail(before);
  assert.equal(before.home.title, 'Home draft');
  assert.equal(before.board?.title, 'Edited on the board');
  mirror.cells.title = 'A later board edit';
  assert.equal(await reviewTaskSync(task.id, before), 'stale');
  assert.equal(loadHomeHubState().todos[0].quickCaptureHomeOnly, true);
  assert.deepEqual(board.rows(), ['A later board edit']);
  const reviewed = await reviewTaskSync(task.id);
  if (typeof reviewed === 'string') return assert.fail(reviewed);
  const original = structuredClone(mirror);
  board.failWrites = true;
  assert.equal(await reviewTaskSync(task.id, reviewed), 'ok');
  const resumed = loadHomeHubState().todos[0];
  assert.equal(resumed.quickCaptureHomeOnly, undefined);
  assert.equal(resumed.text, 'A later board edit');
  await runTodoSync();
  assert.deepEqual(board.dbs.get(RESEARCH_TODOS_DB_ID)!.rows, [original]);
});

test('a deleted mirror returns only after explicit creation and a rejected Home commit rolls it back', async () => {
  const task = { ...todo('pending', 'Check mechanisms'), quickCaptureBoardPending: true as const };
  addHomeTodo(task);
  assert.equal(await keepTaskOnHome(task.id, task.text), 'saved');
  assert.equal(await reviewTaskSync(task.id), 'disabled');
  await runTodoSync({ enable: true });
  assert.deepEqual(board.rows(), []);
  const db = board.dbs.get(RESEARCH_TODOS_DB_ID)!;
  db.rows.push(rowFromTodo(task, '2026-12-11'));
  const before = await reviewTaskSync(task.id);
  if (typeof before === 'string') return assert.fail(before);
  db.rows = [];
  assert.equal(await reviewTaskSync(task.id, before), 'stale');
  await runTodoSync();
  assert.deepEqual(board.rows(), []);
  const create = await reviewTaskSync(task.id);
  if (typeof create === 'string') return assert.fail(create);
  assert.equal(create.board, undefined);
  db.rows.push(rowFromTodo(todo(task.id, 'Late addition'), '2026-12-11'));
  assert.equal(await reviewTaskSync(task.id, create), 'stale');
  assert.deepEqual(board.rows(), ['Late addition']);
  db.rows = [];
  store.failKeys.add(HOME_KEY);
  assert.equal(await reviewTaskSync(task.id, create), 'failed');
  assert.deepEqual(board.rows(), []);
  assert.equal(loadHomeHubState().todos[0].quickCaptureHomeOnly, true);
  store.failKeys.clear();
  assert.equal(await reviewTaskSync(task.id, create), 'ok');
  await runTodoSync();
  assert.equal(loadHomeHubState().todos[0].quickCaptureHomeOnly, undefined);
  assert.deepEqual(board.rows(), ['Check mechanisms']);
  assert.equal(await reviewTaskSync(task.id, create), 'stale');
});

test('a new Home edit invalidates resume and removing a detached task leaves its existing board row untouched', async () => {
  const task = { ...todo('pending', 'Compare sources'), quickCaptureBoardPending: true as const };
  addHomeTodo(task);
  await runTodoSync({ enable: true });
  board.dbs.get(RESEARCH_TODOS_DB_ID)!.rows.push(rowFromTodo(task, '2026-12-11'));
  assert.equal(await keepTaskOnHome(task.id, task.text), 'saved');
  const shown = await reviewTaskSync(task.id);
  if (typeof shown === 'string') return assert.fail(shown);
  const home = loadHomeHubState();
  home.todos[0].done = true;
  assert.equal(saveHomeHubState(home), true);
  assert.equal(await reviewTaskSync(task.id, shown), 'stale');
  home.todos = [];
  assert.equal(saveHomeHubState(home), true);
  await runTodoSync();
  await runTodoSync();
  assert.deepEqual(loadHomeHubState().todos, []);
  assert.deepEqual(board.rows(), ['Compare sources']);
});

test('stale layout edits preserve other windows’ tasks, board retry marker and synced metadata', () => {
  const stale = loadHomeHubState();
  const current = loadHomeHubState();
  current.todos.unshift({ ...todo('new', 'Evidence'), quickCaptureBoardPending: true });
  current.todoSync.enabled = true;
  assert.equal(saveHomeHubState(current), true);
  stale.quoteIdx = (stale.quoteIdx + 1) % 5;
  assert.equal(saveHomeHubState(stale), true);
  const saved = loadHomeHubState();
  assert.equal(saved.quoteIdx, stale.quoteIdx);
  assert.equal(saved.todoSync.enabled, true);
  assert.deepEqual(saved.todos, current.todos);
  assert.deepEqual(stale.todos, current.todos);
  assert.notEqual(stale.homeRevision, current.homeRevision);
});

test('independent tasks can be updated, but a stale edit cannot restore a deleted task or delete revised text', () => {
  addHomeTodo(todo('a', 'First'));
  addHomeTodo(todo('b', 'Second'));
  const left = loadHomeHubState();
  const right = loadHomeHubState();
  left.todos.find((t) => t.id === 'b')!.text = 'Edited';
  right.todos.find((t) => t.id === 'a')!.done = true;
  assert.equal(saveHomeHubState(left), true);
  assert.equal(saveHomeHubState(right), true);
  assert.deepEqual(loadHomeHubState().todos.map(({ id, text, done }) => [id, text, done]), [['b', 'Edited', false], ['a', 'First', true]]);
  const before = loadHomeHubState();
  const other = loadHomeHubState();
  other.todos[0].text = 'Revised again';
  assert.equal(saveHomeHubState(other), true);
  before.todos.splice(0, 1);
  assert.equal(saveHomeHubState(before), false);
  assert.equal(loadHomeHubState().todos[0].text, 'Revised again');
  const staleEdit = loadHomeHubState();
  other.todos.splice(0, 1);
  assert.equal(saveHomeHubState(other), true);
  staleEdit.todos[0].done = true;
  assert.equal(saveHomeHubState(staleEdit), false);
  assert.deepEqual(loadHomeHubState().todos.map((t) => t.id), ['a']);
});

test('a to-do added while the Notion suite is loading is kept and synced (no stale save)', async () => {
  addHomeTodo(todo('td-a', 'First'));
  setTodoBoardLoaderForTests(async () => {
    addHomeTodo(todo('td-b', 'Added during load'));
    return board;
  });
  await runTodoSync({ enable: true });
  assert.deepEqual(loadHomeHubState().todos.map((t) => t.id).sort(), ['td-a', 'td-b']);
  assert.deepEqual(board.rows().sort(), ['Added during load', 'First']);
});

test('a deleted board pauses sync and leaves every Home to-do in place', async () => {
  addHomeTodo(todo('td-a', 'Keep me'));
  await runTodoSync({ enable: true });
  board.dbs.clear();
  await runTodoSync();
  const hub = loadHomeHubState();
  assert.equal(hub.todoSync.enabled, false);
  assert.match(hub.todoSync.pausedReason, /gone/);
  assert.deepEqual(hub.todos.map((t) => t.text), ['Keep me']);
  assert.equal(hub.todoSync.tombstones.length, 0);
});

test('a board without its Status property pauses sync without changes', async () => {
  addHomeTodo(todo('td-a', 'Task'));
  await runTodoSync({ enable: true });
  const db = board.dbs.get(RESEARCH_TODOS_DB_ID)!;
  db.properties = db.properties.filter((p) => p.id !== 'status');
  await runTodoSync();
  assert.equal(loadHomeHubState().todoSync.enabled, false);
  assert.match(loadHomeHubState().todoSync.pausedReason, /Status/);
});

test('when Home cannot be saved, a board created by that sync is removed again', async () => {
  addHomeTodo(todo('td-a', 'Task'));
  store.failKeys.add(HOME_KEY);
  await runTodoSync({ enable: true });
  assert.equal(board.dbs.size, 0);
  store.failKeys.clear();
  assert.equal(loadHomeHubState().todoSync.enabled, false);
});

test('when Home cannot be saved, an existing board is put back as it was', async () => {
  addHomeTodo(todo('td-a', 'Task'));
  await runTodoSync({ enable: true });
  // Delete on Home, then fail the Home save: the board row must not be lost.
  const hub = loadHomeHubState();
  hub.todos = [];
  saveHomeHubState(hub);
  store.failKeys.add(HOME_KEY);
  await runTodoSync();
  store.failKeys.clear();
  assert.deepEqual(board.rows(), ['Task']);
});

test('a failed board write changes neither side', async () => {
  addHomeTodo(todo('td-a', 'Task'));
  board.failWrites = true;
  await runTodoSync({ enable: true });
  assert.equal(board.dbs.size, 0);
  assert.equal(loadHomeHubState().todoSync.enabled, false);
});

test('edit-on-both-sides conflict: the board value can be taken back and syncs out', async () => {
  addHomeTodo(todo('td-a', 'Old'));
  await runTodoSync({ enable: true });
  const hub = loadHomeHubState();
  hub.todos[0].text = 'Home title';
  saveHomeHubState(hub);
  board.dbs.get(RESEARCH_TODOS_DB_ID)!.rows[0].cells.title = 'Board title';
  await runTodoSync();
  const after = loadHomeHubState();
  assert.equal(after.todos[0].text, 'Home title');
  assert.deepEqual(after.todoSync.conflicts.map((c) => [c.field, c.homeValue, c.boardValue]), [['title', 'Home title', 'Board title']]);
  assert.ok(await resolveTodoConflict('td-a', 'title', true));
  await runTodoSync();
  assert.equal(loadHomeHubState().todos[0].text, 'Board title');
  assert.deepEqual(board.rows(), ['Board title']);
  assert.equal(loadHomeHubState().todoSync.conflicts.length, 0);
});

test('restore while sync is off brings the item back on Home only and creates no board', async () => {
  addHomeTodo(todo('td-a', 'Drop me'));
  await runTodoSync({ enable: true });
  const hub = loadHomeHubState();
  hub.todos = [];
  saveHomeHubState(hub);
  await runTodoSync();
  assert.equal(loadHomeHubState().todoSync.tombstones.length, 1);
  const off = loadHomeHubState();
  off.todoSync.enabled = false;
  saveHomeHubState(off);
  board.dbs.clear();
  setTodoBoardLoaderForTests(async () => { throw new Error('Local restore cannot require the board.'); });
  assert.equal(await restoreRemovedTodo('td-a'), 'ok');
  assert.equal(await restoreRemovedTodo('td-a'), 'missing');
  assert.deepEqual(loadHomeHubState().todos.map((t) => t.text), ['Drop me']);
  assert.equal(board.dbs.size, 0);
});

test('the board Home creates is the Kanban it expects', () => {
  assert.equal(buildResearchTodosDatabase().id, RESEARCH_TODOS_DB_ID);
});

async function pendingRestore() {
  addHomeTodo(todo('pending', 'Confirm sample frame'));
  await runTodoSync({ enable: true });
  const original = board.dbs.get(RESEARCH_TODOS_DB_ID)!;
  const row = original.rows[0];
  original.properties.push({ id: 'quality', type: 'tags', name: 'Quality' });
  row.cells.quality = ['verified', 'replicate'];
  row.notesMd = 'Retain my full memo';
  row.checklist = [{ id: 'step', text: 'Check the date', done: true }];
  const remove = loadHomeHubState();
  remove.todos = [];
  assert.equal(saveHomeHubState(remove), true);
  await runTodoSync();
  const paused = loadHomeHubState();
  assert.deepEqual(paused.todoSync.tombstones[0].row, row);
  paused.todoSync.enabled = false;
  assert.equal(saveHomeHubState(paused), true);
  assert.equal(await restoreRemovedTodo(row.id), 'ok');
  assert.deepEqual(board.rows(), []);
  assert.equal(loadHomeHubState().todoSync.tombstones[0].pendingRestore, true);
  return row;
}

test('restore with sync off retains custom columns, memo, steps and later Home changes until both writes succeed', async () => {
  const row = await pendingRestore();
  const restored = loadHomeHubState();
  restored.todos[0].done = true;
  assert.equal(saveHomeHubState(restored), true);
  board.failWrites = true;
  await runTodoSync({ enable: true });
  assert.deepEqual(loadHomeHubState().todoSync.tombstones[0].row, row);
  board.failWrites = false;
  store.failKeys.add(HOME_KEY);
  await runTodoSync({ enable: true });
  assert.deepEqual(board.rows(), []);
  assert.deepEqual(loadHomeHubState().todoSync.tombstones[0].row, row);
  store.failKeys.clear();
  board.dbs.clear();
  await runTodoSync({ enable: true });
  await runTodoSync();
  const db = board.dbs.get(RESEARCH_TODOS_DB_ID)!;
  assert.deepEqual(db.rows, [{ ...row, cells: { ...row.cells, status: 'Done' } }]);
  assert.equal(db.properties.find((p) => p.id === 'quality')?.name, 'Quality');
  assert.deepEqual(loadHomeHubState().todoSync.tombstones, []);
});

test('another board row at the same id cannot overwrite a pending restore or be replaced by it', async () => {
  const row = await pendingRestore();
  const changed = { ...row, notesMd: 'Independent row' };
  board.dbs.get(RESEARCH_TODOS_DB_ID)!.rows.push(changed);
  await runTodoSync({ enable: true });
  const paused = loadHomeHubState();
  assert.equal(paused.todoSync.enabled, false);
  assert.equal(paused.todoSync.tombstones[0].restoreConflict, true);
  assert.deepEqual(board.dbs.get(RESEARCH_TODOS_DB_ID)!.rows, [changed]);
  assert.equal(await restoreSeparateTask(row.id), true);
  await runTodoSync({ enable: true });
  const rows = board.dbs.get(RESEARCH_TODOS_DB_ID)!.rows;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], changed);
  assert.notEqual(rows[1].id, row.id);
  assert.deepEqual({ ...rows[1], id: row.id }, row);
});

test('deleting the Home projection again leaves the removed board row recoverable', async () => {
  const row = await pendingRestore();
  const home = loadHomeHubState();
  home.todos = [];
  assert.equal(saveHomeHubState(home), true);
  assert.deepEqual(loadHomeHubState().todoSync.tombstones[0].row, row);
  assert.equal(await restoreRemovedTodo(row.id), 'ok');
  await runTodoSync({ enable: true });
  assert.deepEqual(board.dbs.get(RESEARCH_TODOS_DB_ID)!.rows, [row]);
});

test('if Home cannot be saved and the board cannot be put back either, sync reports it and still removes nothing', async () => {
  addHomeTodo(todo('td-a', 'Task'));
  await runTodoSync({ enable: true });
  const hub = loadHomeHubState();
  hub.todos.unshift(todo('td-b', 'New'));
  saveHomeHubState(hub);
  const toasts: string[] = [];
  const { bindTodoSyncHooks } = await import('../../src/home_todo_sync_wiring.ts');
  bindTodoSyncHooks({ rerender: () => {}, isShown: () => false, toast: (m) => toasts.push(m) });
  store.failKeys.add(HOME_KEY);
  board.failAfter = 1; // the sync write succeeds, the put-back fails
  await runTodoSync();
  store.failKeys.clear();
  assert.match(toasts.at(-1) ?? '', /could not be put back/);
  assert.deepEqual(board.rows().sort(), ['New', 'Task']);
  board.failAfter = Infinity;
  await runTodoSync();
  assert.deepEqual(loadHomeHubState().todos.map((t) => t.text).sort(), ['New', 'Task']);
  assert.deepEqual(board.rows().sort(), ['New', 'Task']);
});

test('a full column leaves the complete restore on Home until the original board has room', async () => {
  const row = await pendingRestore();
  const db = board.dbs.get(RESEARCH_TODOS_DB_ID)!;
  const column = String(row.cells.status);
  db.rows.push({ ...row, id: 'other', notesMd: 'Separate memo' });
  db.wipLimits = { status: { [column]: 1 } };
  await runTodoSync({ enable: true });
  const pending = loadHomeHubState();
  assert.equal(pending.todoSync.enabled, false);
  assert.deepEqual(pending.todoSync.tombstones[0].row, row);
  assert.deepEqual(db.rows.map((r) => r.id), ['other']);
  db.wipLimits.status[column] = 2;
  await runTodoSync({ enable: true });
  assert.deepEqual(board.dbs.get(RESEARCH_TODOS_DB_ID)!.rows.find((r) => r.id === row.id), row);
  assert.equal(loadHomeHubState().todoSync.tombstones.length, 0);
});
