// Home and the Notion-style board use separate stores. Keep a retry marker on
// the Home task until both destinations have acknowledged this exact task id.
import { withHomeKnowledgeWrite } from './knowledge_store_lock';
import { localYmd } from './date_local';
import { isStillParked, recordResearchActivityPulse, unparkDistraction, type ParkedDistraction } from './focus_productivity';
import { newId } from './new_id';
import { loadHomeHubState, saveHomeHubState, type ResearchTodoItem } from './qiqqa_start_hub_state';
import type { CaptureTaskResult } from './quick_capture';

export async function captureHomeTask(
  text: string,
  saveBoard: (task: ResearchTodoItem) => Promise<boolean>,
  retryId?: string,
): Promise<CaptureTaskResult> {
  const prepared = await withHomeKnowledgeWrite<ResearchTodoItem | CaptureTaskResult>(
    () => prepareTask(text.trim(), retryId), { status: 'home-failed' },
  );
  if ('status' in prepared) return prepared;
  const task = prepared;
  try {
    if (!await saveBoard(task)) return { status: 'board-failed', taskId: task.id };
  } catch {
    // The knowledge suite may not have loaded. Preserve the durable Home task for retry.
    return { status: 'board-failed', taskId: task.id };
  }
  const result = await withHomeKnowledgeWrite<CaptureTaskResult | 'credit'>(
    () => confirmTask(task), { status: 'confirmation-failed', taskId: task.id },
  );
  if (result !== 'credit') return result;
  const day = localYmd();
  if (!await recordResearchActivityPulse(1, day)) return { status: 'activity-failed', taskId: task.id, day };
  return { status: 'saved' };
}

function prepareTask(line: string, retryId?: string): ResearchTodoItem | CaptureTaskResult {
  const hub = loadHomeHubState();
  if (!line || hub.focusHistoryUnavailable) return { status: 'home-failed' };
  let task = retryId
    ? hub.todos.find((t) => t.id === retryId)
    : hub.todos.find((t) => t.quickCaptureBoardPending && t.text === line);
  if (retryId) {
    // A retry is never permission to recreate a removed task or overwrite a newer edit.
    if (!task || task.text !== line) return { status: 'home-changed' };
    if (!task.quickCaptureBoardPending) return { status: 'saved' };
  }
  if (!task) {
    task = {
      id: newId('td'), text: line, done: false, priority: 'medium',
      milestone: 'Quick Capture', dueDate: '', createdAt: localYmd(),
      linkedCitekeys: Array.from(line.matchAll(/@([a-zA-Z0-9_-]+)/g), (m) => m[1]),
      quickCaptureBoardPending: true,
    };
    hub.todos.unshift(task);
    if (!saveHomeHubState(hub)) return { status: 'home-failed' };
  }
  return task;
}

function confirmTask(task: ResearchTodoItem): CaptureTaskResult | 'credit' {
  // Re-read Home after the async import. Never restore an older list or a removed task.
  const latest = loadHomeHubState();
  if (latest.focusHistoryUnavailable) return { status: 'confirmation-failed', taskId: task.id };
  const stored = latest.todos.find((t) => t.id === task.id);
  if (!stored || stored.text !== task.text) return { status: 'home-changed' };
  if (stored.quickCaptureBoardPending) {
    delete stored.quickCaptureBoardPending;
    if (!saveHomeHubState(latest)) return { status: 'confirmation-failed', taskId: task.id };
    return 'credit';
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
