// Home and the Notion-style board use separate stores. Keep a retry marker on
// the Home task until both destinations have acknowledged this exact task id.
import { withHomeKnowledgeWrite } from './knowledge_store_lock';
import { inspectBoardTask, readCaptureBoard, STARTER_BOARD } from './focus_board';
import { stableHash } from './import_merge_core';
import { localYmd } from './date_local';
import { isStillParked, unparkDistraction, type ParkedDistraction, type TaskActivityCredit } from './focus_productivity';
import { newId } from './new_id';
import { finishTaskActivity, loadHomeHubState, saveHomeHubState, stageTaskActivity, type ResearchTodoItem } from './qiqqa_start_hub_state';
import type { CaptureTaskResult } from './quick_capture';

interface Prepared { task: ResearchTodoItem; copy: boolean }

/** The user's explicit resolution changes only the Home task. Existing board
 * edits stay untouched and a removed row cannot return through auto-sync. */
export function keepTaskOnHome(id: string, text: string): Promise<'saved' | 'changed' | 'failed'> {
  return withHomeKnowledgeWrite(() => {
    const home = loadHomeHubState();
    if (home.focusHistoryUnavailable) return 'failed';
    const task = home.todos.find((item) => item.id === id);
    if (!task?.quickCaptureBoardPending || task.text !== text) return 'changed';
    delete task.quickCaptureBoardPending;
    delete task.quickCaptureBoardId;
    task.quickCaptureHomeOnly = true;
    home.todoSync.detachedRows = [...new Set([...(home.todoSync.detachedRows ?? []), id])];
    delete home.todoSync.base[id];
    home.todoSync.conflicts = home.todoSync.conflicts.filter((conflict) => conflict.id !== id);
    return saveHomeHubState(home) ? 'saved' : 'failed';
  }, 'failed');
}

export async function captureHomeTask(
  text: string,
  saveBoard: (task: ResearchTodoItem) => Promise<boolean>,
  retryId?: string,
  confirmationOnly = false,
  displayedBoardId?: string,
): Promise<CaptureTaskResult> {
  const prepared = await withHomeKnowledgeWrite<Prepared | CaptureTaskResult>(
    () => prepareTask(text.trim(), retryId, confirmationOnly, displayedBoardId), { status: 'home-failed' },
  );
  if ('status' in prepared) return prepared;
  const { task, copy } = prepared;
  let confirmed = !copy;
  if (copy) {
    try {
      confirmed = await saveBoard(task);
    } catch {
      // The module may have failed to load, or the save may have succeeded
      // before a callback failed. Check the actual records under the lock.
    }
  }
  const result = await withHomeKnowledgeWrite<CaptureTaskResult | TaskActivityCredit>(
    () => confirmTask(task, confirmed),
    { status: confirmed ? 'confirmation-failed' : 'board-failed', taskId: task.id },
  );
  if ('status' in result) return result;
  if (!await finishTaskActivity(result)) return { status: 'activity-failed', taskId: task.id, day: result.day };
  return { status: 'saved' };
}

function prepareTask(line: string, retryId: string | undefined, confirmationOnly: boolean, displayedBoardId?: string): Prepared | CaptureTaskResult {
  const hub = loadHomeHubState();
  if (!line || hub.focusHistoryUnavailable) return { status: 'home-failed' };
  let task: ResearchTodoItem | undefined = retryId
    ? hub.todos.find((t) => t.id === retryId)
    : hub.todos.find((t) => (t.quickCaptureBoardPending || t.quickCaptureHomeOnly) && t.text === line);
  if ((retryId || confirmationOnly) && (!task || task.text !== line)) return { status: 'home-changed' };
  if (task?.quickCaptureHomeOnly) return { status: 'home-only' };
  const board = readCaptureBoard();
  if (board === null) {
    return task ? { status: confirmationOnly ? 'confirmation-failed' : 'board-failed', taskId: task.id }
      : { status: 'home-failed' };
  }
  if (!task) {
    const target = displayedBoardId !== undefined
      ? (board?.databases ?? [STARTER_BOARD]).find((d) => d.id === displayedBoardId)
      : board?.databases.find((d) => d.id === board.activeDbId) ?? board?.databases[0];
    if (displayedBoardId !== undefined && !target) return { status: 'board-missing' };
    task = {
      id: newId('td'), text: line, done: false, priority: 'medium',
      milestone: 'Quick Capture', dueDate: '', createdAt: localYmd(),
      linkedCitekeys: Array.from(line.matchAll(/@([a-zA-Z0-9_-]+)/g), (m) => m[1]),
      quickCaptureBoardPending: true,
      // An uninitialized board opens its first database. Do not redirect
      // this insertion if another window changes the selection in between.
      quickCaptureBoardId: target?.id ?? '',
    };
    hub.todos.unshift(task);
    if (!saveHomeHubState(hub)) return { status: 'home-failed' };
  }
  if (displayedBoardId && task.quickCaptureBoardId && task.quickCaptureBoardId !== displayedBoardId) {
    return { status: 'board-changed', taskId: task.id };
  }
  const receipt = board?.pendingHomeRows?.[task.id];
  if (receipt && task.quickCaptureBoardPending && receipt.taskHash !== stableHash(task)) return { status: 'home-changed' };
  const status = inspectBoardTask(board, task);
  if (status === 'conflict' || (status === 'copy' && (confirmationOnly || !task.quickCaptureBoardPending))) {
    return { status: 'board-changed', taskId: task.id };
  }
  if (!task.quickCaptureBoardPending) return { status: 'saved' };
  return { task, copy: status === 'copy' };
}

function confirmTask(task: ResearchTodoItem, confirmed: boolean): CaptureTaskResult | TaskActivityCredit {
  // Re-read Home after the async import. Never restore an older list or a removed task.
  const latest = loadHomeHubState();
  const failed: CaptureTaskResult = { status: confirmed ? 'confirmation-failed' : 'board-failed', taskId: task.id };
  if (latest.focusHistoryUnavailable) return failed;
  const stored: ResearchTodoItem | undefined = latest.todos.find((t) => t.id === task.id);
  if (!stored || stored.text !== task.text) return { status: 'home-changed' };
  if (stored.quickCaptureHomeOnly) return { status: 'home-only' };
  if (stored.quickCaptureBoardPending && stableHash(stored) !== stableHash(task)) return { status: 'home-changed' };
  const board = readCaptureBoard();
  if (board === null) return failed;
  const status = inspectBoardTask(board, stored);
  if (status === 'copy' && !confirmed) return failed;
  if (status !== 'saved') return { status: 'board-changed', taskId: task.id };
  if (stored.quickCaptureBoardPending) {
    delete stored.quickCaptureBoardPending;
    delete stored.quickCaptureBoardId;
    const credit = stageTaskActivity(latest, task.id, 'capture');
    if (!saveHomeHubState(latest)) return { status: 'confirmation-failed', taskId: task.id };
    return credit;
  }
  return { status: 'saved' };
}

type ParkResult = 'saved' | 'stale' | 'failed' | 'parked';

/** Save the destination before removing the original. A stable id lets two
 * windows (or a retry after a failed removal) finish the very same move. */
export async function captureParkedTask(item: ParkedDistraction): Promise<ParkResult> {
  if (!await isStillParked(item)) return 'stale';
  const id = `td-parked-${item.id}`;
  const destination = await withHomeKnowledgeWrite<ParkResult>(() => {
    const current = loadHomeHubState();
    const existing = current.todos.find((task) => task.id === id);
    if (existing) return existing.text === item.text ? 'saved' : 'stale';
    current.todos.unshift({
      id, text: item.text, done: false, priority: 'medium',
      milestone: 'Literature Review', dueDate: '', createdAt: localYmd(),
      linkedCitekeys: Array.from(item.text.matchAll(/@([a-zA-Z0-9_-]+)/g)).map((m) => m[1]),
    });
    return saveHomeHubState(current) ? 'saved' : 'failed';
  }, 'failed');
  if (destination !== 'saved') return destination;
  if (await unparkDistraction(item.id)) return 'saved';
  return await isStillParked(item) === false ? 'saved' : 'parked';
}
