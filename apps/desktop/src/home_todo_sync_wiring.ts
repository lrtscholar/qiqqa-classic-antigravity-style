// Runs Home's two-way to-do sync with the Notion "Research To-Dos" board (the merge itself is the
// pure home_todo_sync.ts). Sync runs after Home renders and whenever the Notion suite saves, and
// only while the user has it switched on.

import { onLocalStoreChange } from './local_store';
import {
  buildResearchTodosDatabase,
  describeSyncReport,
  RESEARCH_TODOS_DB_ID,
  RESEARCH_TODOS_DB_NAME,
  restoreTombstone,
  syncTodosWithBoard,
} from './home_todo_sync';
import { loadHomeHubState, saveHomeHubState, type HomeHubPersistedState } from './qiqqa_start_hub_state';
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
let timer: number | null = null;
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
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = null;
    void runTodoSync();
  }, delayMs);
}

/** Saves Home after a sync; on failure the board is put back so neither side runs ahead. */
async function commit(
  hub: HomeHubPersistedState,
  board: Awaited<ReturnType<typeof loadKnowledge>>,
  before: ReturnType<typeof buildResearchTodosDatabase> | null,
  next: ReturnType<typeof buildResearchTodosDatabase> | null
): Promise<boolean> {
  if (next && !board.writeNotionDatabase(next)) return false;
  if (saveHomeHubState(hub)) return true;
  if (next && before) board.writeNotionDatabase(before);
  return false;
}

function loadKnowledge() {
  return loadSuite('knowledge');
}

/** One sync pass. `enable` switches sync on first and creates the board if it is missing. */
export async function runTodoSync(opts: { enable?: boolean } = {}): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    const hub = loadHomeHubState();
    if (!hub.todoSync.enabled && !opts.enable) return;
    let board: Awaited<ReturnType<typeof loadKnowledge>>;
    try {
      board = await loadKnowledge();
    } catch (err) {
      hooks?.toast(`To-do sync could not load the Notion suite: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    let db = board.readNotionDatabase(RESEARCH_TODOS_DB_ID);
    if (!db) {
      if (!opts.enable) {
        // Never read a missing board as "every to-do was deleted": stop and say so.
        hub.todoSync.enabled = false;
        hub.todoSync.pausedReason = `The "${RESEARCH_TODOS_DB_NAME}" board is gone from the Notion suite, so sync stopped. Your Home to-dos are unchanged.`;
        saveHomeHubState(hub);
        hooks?.toast(hub.todoSync.pausedReason);
        if (hooks?.isShown()) hooks.rerender();
        return;
      }
      db = buildResearchTodosDatabase();
      // Agreed values from an earlier board no longer apply to a new, empty one.
      hub.todoSync.base = {};
    }
    const before = JSON.parse(JSON.stringify(db)) as typeof db;
    const res = syncTodosWithBoard(hub.todos, db.rows, { ...hub.todoSync, enabled: true });
    const firstRun = !!opts.enable;
    hub.todos = res.todos;
    hub.todoSync = res.state;
    db.rows = res.rows;
    const boardIsNew = !board.readNotionDatabase(RESEARCH_TODOS_DB_ID);
    const ok = await commit(hub, board, boardIsNew ? null : before, res.boardChanged || boardIsNew ? db : null);
    if (!ok) {
      hooks?.toast('To-do sync stopped: a save failed, so neither Home nor the board was changed.');
      return;
    }
    const msg = describeSyncReport(res.report);
    if (firstRun) {
      hooks?.toast(
        `Home to-dos now sync with the Notion "${RESEARCH_TODOS_DB_NAME}" board (${res.todos.length} to-do${res.todos.length === 1 ? '' : 's'}).${msg ? ` ${msg}` : ''}`
      );
    } else if (msg) {
      hooks?.toast(msg);
    }
    if ((res.homeChanged || res.boardChanged || firstRun) && hooks?.isShown()) hooks.rerender();
  } finally {
    running = false;
    if (again) {
      again = false;
      scheduleTodoSync();
    }
  }
}

/** Switches sync off; nothing on either side is removed. */
export function stopTodoSync(): void {
  const hub = loadHomeHubState();
  hub.todoSync.enabled = false;
  hub.todoSync.pausedReason = '';
  saveHomeHubState(hub);
}

/** Opens the board in the Notion suite. */
export async function showTodoBoard(open: () => void): Promise<void> {
  const board = await loadKnowledge();
  board.showNotionDatabase(RESEARCH_TODOS_DB_ID);
  open();
}

/** Brings back a to-do or board row that sync removed, then syncs so both sides have it again. */
export async function restoreRemovedTodo(id: string): Promise<boolean> {
  const hub = loadHomeHubState();
  const board = await loadKnowledge();
  const db = board.readNotionDatabase(RESEARCH_TODOS_DB_ID) ?? buildResearchTodosDatabase();
  const before = board.readNotionDatabase(RESEARCH_TODOS_DB_ID);
  const res = restoreTombstone(hub.todos, db.rows, hub.todoSync, id);
  if (!res) return false;
  hub.todos = res.todos;
  hub.todoSync = res.state;
  db.rows = res.rows;
  if (!(await commit(hub, board, before, db))) return false;
  await runTodoSync();
  return true;
}

/** Forgets one removed item for good (the user asked to). */
export function forgetRemovedTodo(id: string): void {
  const hub = loadHomeHubState();
  hub.todoSync.tombstones = hub.todoSync.tombstones.filter((t) => t.id !== id);
  saveHomeHubState(hub);
}
