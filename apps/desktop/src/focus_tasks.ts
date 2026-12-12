// Home and the Notion-style board use separate stores. Keep a retry marker on
// the Home task until both destinations have acknowledged this exact task id.
import { localYmd } from './date_local';
import { recordResearchActivityPulse } from './focus_productivity';
import { newId } from './new_id';
import { loadHomeHubState, saveHomeHubState, type ResearchTodoItem } from './qiqqa_start_hub_state';
import type { CaptureTaskResult } from './quick_capture';

export async function captureHomeTask(
  text: string,
  saveBoard: (task: ResearchTodoItem) => Promise<boolean>,
  retryId?: string,
): Promise<CaptureTaskResult> {
  const hub = loadHomeHubState();
  const line = text.trim();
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

  try {
    if (!await saveBoard(task)) return { status: 'board-failed', taskId: task.id };
  } catch {
    // The knowledge suite may not have loaded. Preserve the durable Home task for retry.
    return { status: 'board-failed', taskId: task.id };
  }

  // Re-read Home after the async import. Never restore an older list or a removed task.
  const latest = loadHomeHubState();
  if (latest.focusHistoryUnavailable) return { status: 'confirmation-failed', taskId: task.id };
  const stored = latest.todos.find((t) => t.id === task.id);
  if (!stored || stored.text !== task.text) return { status: 'home-changed' };
  if (stored.quickCaptureBoardPending) {
    delete stored.quickCaptureBoardPending;
    if (!saveHomeHubState(latest)) return { status: 'confirmation-failed', taskId: task.id };
    const day = localYmd();
    if (!await recordResearchActivityPulse(1, day)) return { status: 'activity-failed', taskId: task.id, day };
  }
  return { status: 'saved' };
}
