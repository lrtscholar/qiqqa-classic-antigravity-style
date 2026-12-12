import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { captureHomeTask } from '../../src/focus_tasks';
import { saveScratchBoard, scratchBoardId, SCRATCH_BOARD_KEY } from '../../src/focus_board';
import { isSyncableSuiteKey } from '../../src/studio_vault_core';
import { loadFocusProductivityState } from '../../src/focus_productivity';
import { buildResearchTodosDatabase, rowFields, todoFields } from '../../src/home_todo_sync';
import { appendQuickCaptureToVault, captureKnowledgeItem } from '../../src/knowledge_actions';
import { setWipLimit } from '../../src/knowledge_db_wip';
import { invalidateKnowledgeSuiteCache, loadSuiteState, saveSuiteState, STORAGE_KEY } from '../../src/knowledge_state';
import { resetLocalStoreForTests } from '../../src/local_store';
import {
  addHomeTask, finishTaskActivity, loadHomeHubState, pendingTaskActivity, retryTaskActivity,
  saveHomeHubState, setHomeTaskDone, type ResearchTodoItem,
} from '../../src/qiqqa_start_hub_state';

const home = 'folio_home_hub_v10';
const line = 'Evaluate the baseline in @methods';
const board = async (task: ResearchTodoItem) => appendQuickCaptureToVault(task.text, 'kanban_task', task);
const rows = () => loadSuiteState().notion.databases.flatMap((d) => d.rows);
const points = () => Object.values(loadFocusProductivityState().dailyActivityByYmd).reduce((sum, n) => sum + n, 0);
let data: Map<string, string>;
let denied = '';

beforeEach(() => {
  resetLocalStoreForTests();
  invalidateKnowledgeSuiteCache();
  denied = '';
  data = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem(key: string, value: string) {
        if (key === denied) throw new DOMException('full', 'QuotaExceededError');
        data.set(key, value);
      },
    },
  });
});

test('the local scratchpad board belongs only to the matching saved text', () => {
  assert.equal(scratchBoardId(line), undefined);
  assert.equal(saveScratchBoard(line, 'db-publications'), true);
  assert.equal(isSyncableSuiteKey(SCRATCH_BOARD_KEY), false);
  assert.ok(!data.get(SCRATCH_BOARD_KEY)!.includes(line));
  assert.equal(scratchBoardId(line), 'db-publications');
  assert.equal(scratchBoardId(line + ' changed'), undefined);
  denied = SCRATCH_BOARD_KEY;
  assert.equal(saveScratchBoard(line, 'db-experiments'), false);
  assert.equal(scratchBoardId(line), 'db-publications');
  data.set(SCRATCH_BOARD_KEY, '{bad');
  assert.equal(scratchBoardId(line), '');
});

for (const kind of ['fleeting_note', 'kanban_task', 'anki_card'] as const) {
  test(`a failed ${kind} insert never leaks through the live cache or a later unrelated save`, () => {
    const live = loadSuiteState();
    assert.equal(saveSuiteState(live), true);
    const before = JSON.stringify(live);
    denied = STORAGE_KEY;
    assert.equal(appendQuickCaptureToVault(line, kind), false);
    assert.equal(JSON.stringify(live), before);
    assert.equal(data.get(STORAGE_KEY), before);
    denied = '';
    assert.equal(saveSuiteState(live), true);
    invalidateKnowledgeSuiteCache();
    assert.equal(JSON.stringify(loadSuiteState()), before);
    assert.equal(appendQuickCaptureToVault(line, kind), true);
    invalidateKnowledgeSuiteCache();
    const after = loadSuiteState();
    if (kind === 'fleeting_note') {
      assert.equal(after.obsidian.notes.length, 1);
      assert.equal(after.obsidian.activeNoteId, after.obsidian.notes[0].id);
      assert.ok(after.obsidian.notes[0].body.includes(line));
    } else if (kind === 'kanban_task') {
      assert.equal(rows().length, 1);
      assert.equal(rows()[0].cells.title, line);
    } else {
      assert.equal(after.anki.cards.length, 1);
      assert.deepEqual(Object.keys(after.anki.cardMeta), [after.anki.cards[0].id]);
    }
  });
}

test('a failed Home write creates neither a board row nor an activity point', async () => {
  denied = home;
  assert.equal((await captureHomeTask(line, board)).status, 'home-failed');
  assert.deepEqual(loadHomeHubState().todos, []);
  assert.equal(data.has(STORAGE_KEY), false);
  assert.equal(points(), 0);
});

test('board failure keeps exactly one Home task across retries, reload and a successful copy', async () => {
  denied = STORAGE_KEY;
  assert.equal((await captureHomeTask(line, board)).status, 'board-failed');
  const task = loadHomeHubState().todos[0];
  assert.equal(task.quickCaptureBoardPending, true);
  assert.deepEqual(task.linkedCitekeys, ['methods']);
  assert.equal(rows().length, 0);
  assert.equal(points(), 0);
  invalidateKnowledgeSuiteCache();
  assert.equal((await captureHomeTask(line, async () => { throw new Error('Chunk unavailable'); })).status, 'board-failed');
  assert.equal(loadHomeHubState().todos.length, 1);
  denied = '';
  assert.equal((await captureHomeTask(line, board)).status, 'saved');
  assert.equal(loadHomeHubState().todos[0].quickCaptureBoardPending, undefined);
  assert.deepEqual(loadHomeHubState().todos.map((t) => t.id), [task.id]);
  invalidateKnowledgeSuiteCache();
  assert.deepEqual(rows().map((r) => r.id), [task.id]);
  assert.equal(points(), 1);
});

test('a retry cannot recreate a task changed or removed in another tab', async () => {
  const first = await captureHomeTask(line, async () => false);
  assert.equal(first.status, 'board-failed');
  const hub = loadHomeHubState();
  hub.todos[0].text = 'Edited in the other window';
  saveHomeHubState(hub);
  assert.equal((await captureHomeTask(line, board, first.taskId)).status, 'home-changed');
  assert.deepEqual(loadHomeHubState().todos.map((t) => t.text), ['Edited in the other window']);
  hub.todos = [];
  saveHomeHubState(hub);
  assert.equal((await captureHomeTask(line, board, first.taskId)).status, 'home-changed');
  assert.deepEqual(loadHomeHubState().todos, []);
  assert.equal(points(), 0);
  assert.equal(rows().length, 0);
});

test('denied credit after both task saves returns a distinct partial result with its original day', async () => {
  denied = 'folio_focus_productivity_v10';
  const result = await captureHomeTask(line, board);
  assert.equal(result.status, 'activity-failed');
  const task = loadHomeHubState().todos[0];
  assert.equal(result.taskId, task.id);
  assert.equal(result.day, task.createdAt);
  assert.equal(task.quickCaptureBoardPending, undefined);
  assert.deepEqual(rows().map((row) => row.id), [task.id]);
  assert.equal(points(), 0);
  const [pending] = pendingTaskActivity();
  assert.equal(pending.action, 'capture');
  assert.equal(pending.day, result.day);
  denied = '';
  assert.equal(await retryTaskActivity(pending.id), true);
  assert.equal(points(), 1);
  assert.deepEqual(rows().map((row) => row.id), [task.id]);
  assert.deepEqual(pendingTaskActivity(), []);
});

const task: ResearchTodoItem = {
  id: 'test-task', text: line, priority: 'medium', milestone: 'Draft', done: false,
  linkedCitekeys: ['methods'], dueDate: '', createdAt: '2026-01-08',
};

test('dated credits survive a failed task write, out-of-order retries and two attempts to finish the same entry', async () => {
  denied = home;
  assert.equal(await addHomeTask(task), 'failed');
  assert.deepEqual(pendingTaskActivity(), []);
  denied = 'folio_focus_productivity_v10';
  assert.equal(await addHomeTask(task), 'activity-failed');
  assert.equal(await setHomeTaskDone(task, true), 'activity-failed');
  assert.equal(await setHomeTaskDone(task, true), 'unchanged');
  const [first, second] = pendingTaskActivity();
  assert.notEqual(first.id, second.id);
  assert.equal(first.action, 'added');
  assert.equal(second.action, 'completed');
  assert.equal(points(), 0);
  denied = '';
  assert.deepEqual(await Promise.all([retryTaskActivity(second.id), retryTaskActivity(second.id)]), [true, true]);
  assert.equal(points(), 2);
  assert.deepEqual(pendingTaskActivity(), [first]);
  assert.equal(await retryTaskActivity(first.id), true);
  assert.equal(await retryTaskActivity(second.id), true);
  assert.equal(points(), 3);
  assert.equal(loadFocusProductivityState().dailyActivityByYmd[first.day], 3);
  assert.deepEqual(Object.values(loadFocusProductivityState().homeCredits ?? {}), [{ through: 2, later: [] }]);
  assert.deepEqual(pendingTaskActivity(), []);
  assert.deepEqual(loadHomeHubState().todos, [{ ...task, done: true }]);
});

test('a lost Home acknowledgement cannot duplicate already credited points or recreate a deleted task', async () => {
  denied = 'folio_focus_productivity_v10';
  assert.equal(await addHomeTask(task), 'activity-failed');
  denied = '';
  const hub = loadHomeHubState();
  hub.todos = [];
  const receipt = hub.taskActivity!.pending[0];
  receipt.day = '2025-11-17';
  assert.equal(saveHomeHubState(hub), true);
  const [entry] = pendingTaskActivity();
  denied = home;
  assert.equal(await retryTaskActivity(entry.id), false);
  assert.equal(points(), 1);
  assert.deepEqual(pendingTaskActivity(), [entry]);
  denied = '';
  assert.equal(await retryTaskActivity(entry.id), true);
  assert.equal(await finishTaskActivity(receipt), true);
  assert.deepEqual(loadFocusProductivityState().dailyActivityByYmd, { '2025-11-17': 1 });
  assert.deepEqual(pendingTaskActivity(), []);
  assert.deepEqual(loadHomeHubState().todos, []);
});

test('reopening and completing a task is a new transition, duplicate completion is not', async () => {
  assert.equal(await addHomeTask(task), 'saved');
  assert.equal(await setHomeTaskDone(task, true), 'changed');
  assert.equal(await setHomeTaskDone(task, true), 'unchanged');
  assert.equal(await setHomeTaskDone(task, false), 'changed');
  assert.equal(await setHomeTaskDone(task, true), 'changed');
  assert.equal(points(), 5);
  assert.deepEqual(pendingTaskActivity(), []);
});

test('an already confirmed retry never adds a duplicate task or awards the same point twice', async () => {
  const first = await captureHomeTask(line, async () => false);
  assert.equal(first.status, 'board-failed');
  assert.equal((await captureHomeTask(line, board, first.taskId)).status, 'saved');
  assert.equal((await captureHomeTask(line, board, first.taskId)).status, 'saved');
  assert.equal(rows().length, 1);
  assert.equal(loadHomeHubState().todos.length, 1);
  assert.equal(points(), 1);
});

test('a lost Home acknowledgement after a board save retries without duplicating either record', async () => {
  assert.equal((await captureHomeTask(line, async (task) => {
    const saved = await board(task);
    denied = home;
    return saved;
  })).status, 'confirmation-failed');
  assert.equal(points(), 0);
  assert.equal(rows().length, 1);
  invalidateKnowledgeSuiteCache();
  denied = '';
  assert.equal((await captureHomeTask(line, board)).status, 'saved');
  assert.equal(rows().length, 1);
  assert.equal(loadHomeHubState().todos.length, 1);
  assert.equal(points(), 1);
});

for (const action of ['delete', 'edit', 'move', 'confirm'] as const) {
  test(`confirmation-only retry verifies the original row without a second board write after ${action}`, async () => {
    const saved = await captureHomeTask(line, async (task) => {
      const result = await board(task);
      denied = home;
      return result;
    });
    assert.equal(saved.status, 'confirmation-failed');
    denied = '';
    const state = loadSuiteState();
    const [original, other] = state.notion.databases;
    assert.equal(state.notion.pendingHomeRows?.[saved.taskId].databaseId, original.id);
    assert.ok(!JSON.stringify(state.notion.pendingHomeRows).includes(line));
    if (action === 'delete') original.rows.splice(0);
    if (action === 'move') other.rows.push(original.rows.shift()!);
    if (action === 'edit') original.rows[0].notesMd = 'Later edit';
    state.notion.activeDbId = other.id;
    assert.equal(saveSuiteState(state), true);
    const before = data.get(STORAGE_KEY);
    let inserts = 0;
    const unexpected = async () => { inserts++; return false; };
    const result = await captureHomeTask(line, unexpected, saved.taskId, true);
    assert.equal(result.status, action === 'confirm' ? 'saved' : 'board-changed');
    if (action !== 'confirm') {
      invalidateKnowledgeSuiteCache();
      assert.equal((await captureHomeTask(line, unexpected)).status, 'board-changed');
    }
    assert.equal(inserts, 0);
    assert.equal(data.get(STORAGE_KEY), before);
    assert.equal(points(), action === 'confirm' ? 1 : 0);
    assert.equal(loadHomeHubState().todos.length, 1);
  });
}

test('a failed board copy keeps its original database across selection changes and removes obsolete receipts later', async () => {
  const state = loadSuiteState();
  const [first, second] = state.notion.databases;
  state.notion.activeDbId = first.id;
  assert.equal(saveSuiteState(state), true);
  const pending = await captureHomeTask(line, async () => false);
  assert.equal(pending.status, 'board-failed');
  state.notion.activeDbId = second.id;
  assert.equal(saveSuiteState(state), true);
  assert.equal((await captureHomeTask(line, board, pending.taskId)).status, 'saved');
  assert.equal(first.rows[0].id, pending.taskId);
  assert.equal(second.rows.length, 0);
  assert.equal((await captureHomeTask('A different task', board)).status, 'saved');
  assert.equal(second.rows.length, 1);
  assert.deepEqual(Object.keys(state.notion.pendingHomeRows!), [second.rows[0].id]);
  assert.equal(points(), 2);
});

test('a selected board survives another window changing the active view before first submit', async () => {
  const state = loadSuiteState();
  const [target, other] = state.notion.databases;
  state.notion.activeDbId = other.id;
  assert.equal(saveSuiteState(state), true);
  assert.equal((await captureHomeTask(line, board, undefined, false, target.id)).status, 'saved');
  assert.deepEqual(target.rows.map((row) => row.cells.title), [line]);
  assert.equal(other.rows.length, 0);
  assert.equal((await captureHomeTask('Removed target', board, undefined, false, 'gone')).status, 'board-missing');
  assert.equal(loadHomeHubState().todos.length, 1);
});

test('toolbar and Alt+N enforce the latest column limit with one saved Home task and a retryable destination', async () => {
  const state = loadSuiteState();
  const [target, other] = state.notion.databases;
  state.notion.activeDbId = other.id;
  setWipLimit(target, 'status', 'Idea', 1);
  assert.equal(saveSuiteState(state), true);
  assert.equal(await captureKnowledgeItem('First', 'kanban_task', undefined, target.id), true);
  let reason = '';
  const toolbar = () => captureKnowledgeItem('Second', 'kanban_task', undefined, target.id, (msg) => { reason = msg; });
  assert.equal(await toolbar(), false);
  assert.match(reason, /Idea.+limit of 1/);
  const blocked = await captureHomeTask(line, board, undefined, false, target.id);
  if (blocked.status !== 'board-failed') return assert.fail(blocked.status);
  assert.equal(loadHomeHubState().todos.length, 1);
  assert.equal(loadHomeHubState().todos[0].quickCaptureBoardPending, true);
  assert.equal(rows().length, 1);
  assert.equal(points(), 0);
  const latest = loadSuiteState();
  setWipLimit(latest.notion.databases[0], 'status', 'Idea', 3);
  assert.equal(saveSuiteState(latest), true);
  assert.equal((await captureHomeTask(line, board, blocked.taskId, false, target.id)).status, 'saved');
  assert.equal(await toolbar(), true);
  assert.deepEqual(loadSuiteState().notion.databases[0].rows.map((row) => row.cells.title), ['Second', line, 'First']);
  assert.equal(loadSuiteState().notion.databases[1].rows.length, 0);
  assert.equal(loadHomeHubState().todos.length, 1);
  assert.equal(points(), 1);
});

test('the Research To-Dos mirror checks its own status limit before accepting a capture', async () => {
  const state = loadSuiteState();
  const tasks = buildResearchTodosDatabase();
  state.notion.databases.push(tasks);
  setWipLimit(tasks, 'status', 'To Do', 1);
  assert.equal(saveSuiteState(state), true);
  const send = (text: string) => captureHomeTask(text, board, undefined, false, tasks.id);
  assert.equal((await send('First')).status, 'saved');
  assert.equal((await send(line)).status, 'board-failed');
  assert.equal(rows().length, 1);
  assert.equal(points(), 1);
});

test('a failed first capture still uses the opening database after another tab initializes and switches boards', async () => {
  denied = STORAGE_KEY;
  const pending = await captureHomeTask(line, board);
  assert.equal(pending.status, 'board-failed');
  denied = '';
  const state = loadSuiteState();
  const [first, second] = state.notion.databases;
  state.notion.activeDbId = second.id;
  assert.equal(saveSuiteState(state), true);
  assert.equal((await captureHomeTask(line, board, pending.taskId)).status, 'saved');
  assert.equal(first.rows[0].id, pending.taskId);
  assert.equal(second.rows.length, 0);
  assert.equal(points(), 1);
});

test('a late board acknowledgement never rolls back a different Home change or restores a removed task', async () => {
  assert.equal((await captureHomeTask(line, async (task) => {
    const changed = loadHomeHubState();
    changed.todos = [];
    changed.quoteIdx = 2;
    assert.equal(saveHomeHubState(changed), true);
    return board(task);
  })).status, 'home-changed');
  assert.deepEqual(loadHomeHubState().todos, []);
  assert.equal(loadHomeHubState().quoteIdx, 2);
  assert.equal(points(), 0);
});

test('a missing target is recoverable and an active Research To-Dos board shares the Home id and fields', async () => {
  const state = loadSuiteState();
  state.notion.databases = [];
  assert.equal((await captureHomeTask(line, board)).status, 'board-failed');
  const db = buildResearchTodosDatabase();
  state.notion.databases.push(db);
  state.notion.activeDbId = db.id;
  assert.equal((await captureHomeTask(line, board)).status, 'saved');
  const task = loadHomeHubState().todos[0];
  assert.equal(db.rows[0].id, task.id);
  assert.deepEqual(rowFields(db.rows[0]), todoFields(task));
  assert.equal(points(), 1);
});
