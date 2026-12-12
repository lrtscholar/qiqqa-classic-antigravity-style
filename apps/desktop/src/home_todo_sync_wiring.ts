// Runs Home's two-way to-do sync with the Notion "Research To-Dos" board (the merge itself is the
// pure home_todo_sync.ts). Sync runs after Home renders and whenever the Notion suite saves, and
// only while the user has it switched on.

import { onLocalStoreChange } from './local_store';
import { withHomeKnowledgeWrite } from './knowledge_store_lock';
import { localYmd } from './date_local';
import { stableHash } from './import_merge_core';
import { newId } from './new_id';
import { blockedMoves } from './knowledge_db_wip';
import {
  applyFieldsToRow,
  applyFieldsToTodo,
  boardIsUsable,
  buildResearchTodosDatabase,
  describeSyncReport,
  RESEARCH_TODOS_DB_ID,
  RESEARCH_TODOS_DB_NAME,
  resolveConflict,
  restoreTombstone,
  rowFields,
  rowFromTodo,
  syncTodosWithBoard,
  todoFields,
  todoFromRow,
  type TodoSyncFields,
  type TodoTombstone,
} from './home_todo_sync';
import type { ResearchDatabase } from './knowledge_types';
import { loadHomeHubState, persistHomeChanges, saveHomeHubState, type HomeHubPersistedState } from './qiqqa_start_hub_state';
import { loadSuite } from './suite_loader';

const KNOWLEDGE_KEY = 'folio_knowledge_suites_v1';

interface SyncHooks {
  /** Re-renders Home if it is still on screen. */
  rerender: () => void;
  isShown: () => boolean;
  toast: (msg: string) => void;
}

let hooks: SyncHooks | null = null;
let running = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

/** Called by each Home render so a sync started elsewhere can refresh Home and report. */
export function bindTodoSyncHooks(h: SyncHooks): void {
  hooks = h;
  if (!listening) {
    listening = true;
    onLocalStoreChange((key) => {
      if (key === KNOWLEDGE_KEY && !running) scheduleTodoSync();
    });
  }
}

/** Queues a sync shortly (several changes in a row cause one sync). */
export function scheduleTodoSync(delayMs = 250): void {
  if (!loadHomeHubState().todoSync.enabled) return;
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void runTodoSync();
  }, delayMs);
}

/** What sync needs from the Notion suite (the knowledge suite module provides it). */
export interface TodoBoardApi {
  /** The loaded suite refreshes its cache inside the shared Home/Knowledge transaction. */
  withKnowledgeWrite?: <T>(job: () => T, failure: T) => Promise<T>;
  readNotionDatabase: (id: string) => ResearchDatabase | null;
  writeNotionDatabase: (db: ResearchDatabase) => boolean;
  deleteNotionDatabase: (id: string) => boolean;
  showNotionDatabase: (id: string) => void | Promise<void>;
}

let loadBoard: () => Promise<TodoBoardApi> = () => loadSuite('knowledge');

/** Test hook: replace the Notion suite with a stand-in. */
export function setTodoBoardLoaderForTests(fn: () => Promise<TodoBoardApi>): void {
  loadBoard = fn;
}

/**
 * Saves the board, then Home. If Home cannot be saved, the board is put back as it was (a board
 * this pass created is removed again), so neither side runs ahead of the other. 'diverged' means
 * that put-back failed too, so the board kept this pass's changes while Home did not.
 */
type CommitResult = 'ok' | 'failed' | 'diverged' | 'limited';
function commit(hub: HomeHubPersistedState, board: TodoBoardApi, before: ResearchDatabase | null, next: ResearchDatabase | null): CommitResult {
  if (next && before) {
    const blocked = blockedMoves(before, next);
    if (blocked) {
      hooks?.toast(blocked);
      return 'limited';
    }
  }
  if (next && !board.writeNotionDatabase(next)) return 'failed';
  if (saveHomeHubState(hub)) return 'ok';
  if (!next) return 'failed';
  const undone = before ? board.writeNotionDatabase(before) : board.deleteNotionDatabase(next.id);
  return undone ? 'failed' : 'diverged';
}

function commitFailureMessage(r: CommitResult): string {
  return r === 'diverged'
    ? 'To-do sync stopped: Home could not be saved and the board could not be put back, so the board has changes Home does not. Nothing was deleted; check both and press Sync now.'
    : 'To-do sync stopped: a save failed, so neither Home nor the board was changed.';
}

export interface TaskSyncReview {
  id: string;
  home: TodoSyncFields;
  board?: TodoSyncFields;
  taskHash: string;
  rowHash: string;
}

type ResumeResult = 'disabled' | 'stale' | 'unavailable' | CommitResult;

/** Read once for the review dialog and again for the explicit decision. An
 * existing row is the source for shared fields. Its memo and other fields
 * are never overwritten. Creating a missing row requires separate consent. */
export async function reviewTaskSync(id: string, reviewed?: TaskSyncReview): Promise<TaskSyncReview | ResumeResult> {
  let board: TodoBoardApi;
  try {
    board = await loadBoard();
  } catch {
    return 'failed';
  }
  const write = board.withKnowledgeWrite ?? withHomeKnowledgeWrite;
  return write<TaskSyncReview | ResumeResult>(() => {
    const hub = loadHomeHubState();
    if (hub.focusHistoryUnavailable) return 'failed';
    const task = hub.todos.find((item) => item.id === id);
    if (!task?.quickCaptureHomeOnly) return 'stale';
    if (!hub.todoSync.enabled) return 'disabled';
    const db = board.readNotionDatabase(RESEARCH_TODOS_DB_ID);
    if (!db || !boardIsUsable(db)) return 'unavailable';
    const matches = db.rows.filter((item) => item.id === id);
    const row = matches[0];
    if (matches.length > 1 || (row && !rowFields(row).title.trim())) return 'unavailable';
    const taskHash = stableHash(task);
    const rowHash = stableHash(row);
    if (!reviewed) return { id, home: todoFields(task), board: row && rowFields(row), taskHash, rowHash };
    if (reviewed.id !== id || taskHash !== reviewed.taskHash || rowHash !== reviewed.rowHash) return 'stale';

    if (row) Object.assign(task, applyFieldsToTodo(task, rowFields(row)));
    delete task.quickCaptureHomeOnly;
    hub.todoSync.detachedRows = hub.todoSync.detachedRows?.filter((item) => item !== id);
    hub.todoSync.base[id] = todoFields(task);
    const next = row ? null : { ...db, rows: [rowFromTodo(task, new Date().toISOString()), ...db.rows] };
    return commit(hub, board, db, next);
  }, 'failed');
}

function pause(reason: string): void {
  const hub = loadHomeHubState();
  hub.todoSync.enabled = false;
  hub.todoSync.pausedReason = reason;
  saveHomeHubState(hub);
  hooks?.toast(reason);
  if (hooks?.isShown()) hooks.rerender();
}

/** Recreate custom columns when the original board was deleted. Never
 * replace a definition on a surviving board. */
function recoverColumns(db: ResearchDatabase, copy: TodoTombstone): void {
  for (const prop of copy.customProperties ?? []) {
    if (!db.properties.some((column) => column.id === prop.id)) db.properties.push(prop);
  }
}

/** A crash after the board write can leave an identical row awaiting
 * acknowledgment. A different row is someone else's work. */
function resumeRestores(hub: HomeHubPersistedState, db: ResearchDatabase): boolean {
  for (const copy of hub.todoSync.tombstones) {
    if (!copy.pendingRestore || !copy.row) continue;
    const task = hub.todos.find((item) => item.id === copy.id);
    if (!task) return false;
    const fields = todoFields(task);
    const row = stableHash(rowFields(copy.row)) === stableHash(fields) ? copy.row : applyFieldsToRow(copy.row, fields);
    const existing = db.rows.find((item) => item.id === copy.id);
    if (existing && stableHash(existing) !== stableHash(row) && stableHash(existing) !== stableHash(copy.row)) {
      copy.restoreConflict = true;
      hub.todoSync.enabled = false;
      hub.todoSync.pausedReason = `“${task.text}” has a different board row. Restore as a separate task to keep both versions.`;
      if (saveHomeHubState(hub)) hooks?.toast(hub.todoSync.pausedReason);
      if (hooks?.isShown()) hooks.rerender();
      return false;
    }
    if (!existing) db.rows.push(row);
    recoverColumns(db, copy);
  }
  hub.todoSync.tombstones = hub.todoSync.tombstones.filter((copy) => !copy.pendingRestore);
  return true;
}

export function restoreSeparateTask(id: string): Promise<boolean> {
  return withHomeKnowledgeWrite(() => {
    const hub = loadHomeHubState();
    const copy = hub.todoSync.tombstones.find((item) => item.id === id);
    const task = hub.todos.find((item) => item.id === id);
    if (!copy?.pendingRestore || !copy.restoreConflict || !copy.row || !task) return false;
    task.id = copy.id = copy.row.id = newId('td');
    delete copy.restoreConflict;
    hub.todoSync.pausedReason = '';
    return saveHomeHubState(hub);
  }, false);
}

/** One sync pass. `enable` switches sync on first and creates the board if it is missing. */
export async function runTodoSync(opts: { enable?: boolean } = {}): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    if (!loadHomeHubState().todoSync.enabled && !opts.enable) return;
    let board: TodoBoardApi;
    try {
      board = await loadBoard();
    } catch (err) {
      hooks?.toast(`To-do sync could not load the Notion suite: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    const write = board.withKnowledgeWrite ?? withHomeKnowledgeWrite;
    const ok = await write(() => {
      syncNow(board, opts);
      return true;
    }, false);
    if (!ok) hooks?.toast('Could not open Home and the board for editing. Try syncing again.');
  } finally {
    running = false;
    if (again) {
      again = false;
      scheduleTodoSync();
    }
  }
}

function syncNow(board: TodoBoardApi, opts: { enable?: boolean }) {
  // Read inside the lock. Both stores may have changed while loading the suite.
  const hub = loadHomeHubState();
  if (!hub.todoSync.enabled && !opts.enable) return;
  const before = board.readNotionDatabase(RESEARCH_TODOS_DB_ID);
  if (!before && !opts.enable) {
    // Never read a missing board as "every to-do was deleted": stop and say so.
    pause(`The "${RESEARCH_TODOS_DB_NAME}" board is gone from the Notion suite, so sync stopped. Your Home to-dos are unchanged.`);
    return;
  }
  if (before && !boardIsUsable(before)) {
    pause(`The "${RESEARCH_TODOS_DB_NAME}" board no longer has its Task and Status properties, so sync stopped. Nothing was changed.`);
    return;
  }
  const db = before ? (JSON.parse(JSON.stringify(before)) as ResearchDatabase) : buildResearchTodosDatabase();
  const pending = hub.todoSync.tombstones.some((copy) => copy.pendingRestore);
  if (pending && !resumeRestores(hub, db)) return;
  // Agreed values from an earlier board no longer apply to a new, empty one.
  const state = before ? hub.todoSync : { ...hub.todoSync, base: {} };
  const res = syncTodosWithBoard(hub.todos, db.rows, { ...state, enabled: true });
  for (const copy of res.state.tombstones) {
    if (!copy.row || state.tombstones.includes(copy)) continue;
    const shared = rowFields(copy.row);
    const extra = db.properties.filter((prop) => !Object.hasOwn(shared, prop.id) && Object.hasOwn(copy.row!.cells, prop.id));
    if (extra.length) copy.customProperties = extra;
  }
  hub.todos = res.todos;
  hub.todoSync = res.state;
  db.rows = res.rows;
  const saved = commit(hub, board, before, pending || res.boardChanged || !before ? db : null);
  if (saved === 'limited') return;
  if (saved !== 'ok') {
    hooks?.toast(commitFailureMessage(saved));
    return;
  }
  const msg = describeSyncReport(res.report);
  if (opts.enable) {
    hooks?.toast(
      `Home to-dos now sync with the Notion "${RESEARCH_TODOS_DB_NAME}" board (${res.todos.length} to-do${res.todos.length === 1 ? '' : 's'}).${msg ? ` ${msg}` : ''}`
    );
  } else if (msg) {
    hooks?.toast(msg);
  }
  if ((pending || res.homeChanged || res.boardChanged || opts.enable) && hooks?.isShown()) hooks.rerender();
}

/** Switches sync off; nothing on either side is removed. */
export function stopTodoSync(): Promise<boolean> {
  // A queued sync may be confirming a deletion and its recovery copy.
  // Change only the switch on the version that actually won that write.
  return withHomeKnowledgeWrite(() => {
    const hub = loadHomeHubState();
    hub.todoSync.enabled = false;
    hub.todoSync.pausedReason = '';
    return saveHomeHubState(hub);
  }, false);
}

/** Opens the board in the Notion suite. */
export async function showTodoBoard(open: () => void): Promise<void> {
  const board = await loadBoard();
  await board.showNotionDatabase(RESEARCH_TODOS_DB_ID);
  open();
}

/**
 * Brings back a to-do or board row that sync removed. With sync on and the board there, both
 * sides get it back; otherwise (sync paused, board gone) it comes back as a Home to-do only and no
 * board is created.
 */
export type RestoreResult = 'ok' | 'missing' | 'save' | 'diverged' | 'limited';

export async function restoreRemovedTodo(id: string): Promise<RestoreResult> {
  if (!loadHomeHubState().todoSync.enabled) {
    // A local restore needs no board module or readable Knowledge store.
    const local = await withHomeKnowledgeWrite(() => restoreNow(id), 'save');
    if (local !== 'sync') return local;
  }
  const board = await loadBoard();
  const write = board.withKnowledgeWrite ?? withHomeKnowledgeWrite;
  const saved = await write<RestoreResult | 'sync'>(() => restoreNow(id, board), 'save');
  if (saved !== 'sync') return saved;
  await runTodoSync();
  return 'ok';
}

function restoreNow(id: string, board?: TodoBoardApi): RestoreResult | 'sync' {
  const hub = loadHomeHubState();
  if (!board && hub.todoSync.enabled) return 'sync';
  const copy = hub.todoSync.tombstones.find((item) => item.id === id);
  if (!copy || copy.pendingRestore) return 'missing';
  const before = board?.readNotionDatabase(RESEARCH_TODOS_DB_ID) ?? null;
  const useBoard = hub.todoSync.enabled && !!before && boardIsUsable(before) && !before.rows.some((r) => r.id === id);
  const rows = useBoard ? before!.rows : [];
  const res = restoreTombstone(hub.todos, rows, hub.todoSync, id);
  if (!res) return 'missing';
  hub.todoSync = res.state;
  if (!useBoard || !board) {
    const today = localYmd();
    if (copy.row) hub.todoSync.tombstones.unshift({ ...copy, pendingRestore: true });
    hub.todos = [...res.rows.filter((r) => !res.todos.some((task) => task.id === r.id)).map((r) => todoFromRow(r, today)), ...res.todos];
    return saveHomeHubState(hub) ? 'ok' : 'save';
  }
  hub.todos = res.todos;
  const db = { ...(JSON.parse(JSON.stringify(before)) as ResearchDatabase), rows: res.rows };
  recoverColumns(db, copy);
  const saved = commit(hub, board, before, db);
  if (saved !== 'ok') return saved === 'failed' ? 'save' : saved;
  return 'sync';
}

/** Settles an edit-on-both-sides conflict: take the board's value, or keep Home's. */
export async function resolveTodoConflict(id: string, field: keyof TodoSyncFields, useBoard: boolean): Promise<boolean> {
  const hub = loadHomeHubState();
  const res = resolveConflict(hub.todos, hub.todoSync, id, field, useBoard);
  if (!res) return false;
  hub.todos = res.todos;
  hub.todoSync = res.state;
  if (!await persistHomeChanges(hub)) return false;
  scheduleTodoSync(0);
  return true;
}

/** Forgets one removed item for good (the user asked to). */
export function forgetRemovedTodo(id: string): Promise<boolean> {
  const hub = loadHomeHubState();
  hub.todoSync.tombstones = hub.todoSync.tombstones.filter((t) => t.pendingRestore || t.id !== id);
  return persistHomeChanges(hub);
}
