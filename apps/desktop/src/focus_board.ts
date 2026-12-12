// A Home task and its board row can outlive the dialog and the selected
// database. The pending receipt lives in the same save as the original row.
import { stableHash } from './import_merge_core';
import { KNOWLEDGE_KEY } from './knowledge_store_lock';
import type { DbRowRecord, NotionSuiteState } from './knowledge_types';
import { isLocalStoreLocked, readLocal } from './local_store';
import type { ResearchTodoItem } from './qiqqa_start_hub_state';

export type BoardTask = ResearchTodoItem & { quickCaptureBoardId?: string };

/** Only call these readers inside the shared Home/Knowledge writer. */
export function readCaptureBoard(): NotionSuiteState | null | undefined {
  const raw = readLocal(KNOWLEDGE_KEY, undefined, 'the knowledge suite');
  if (isLocalStoreLocked(KNOWLEDGE_KEY)) return null;
  if (raw === null) return undefined; // A new profile has not opened a board yet.
  try {
    const board = JSON.parse(raw)?.notion;
    if (!Array.isArray(board?.databases) || board.databases.some((db: unknown) =>
      !Array.isArray((db as { rows?: unknown[] } | null)?.rows))) return null;
    return board;
  } catch {
    return null;
  }
}

export function pendingBoardTasks(): Map<string, BoardTask> | null {
  const key = 'folio_home_hub_v10';
  const raw = readLocal(key, undefined, 'Home');
  if (isLocalStoreLocked(key) || !raw) return null;
  try {
    const tasks: BoardTask[] = JSON.parse(raw).todos;
    return new Map(tasks.filter((t) => t.quickCaptureBoardPending).map((t) => [t.id, t]));
  } catch {
    return null;
  }
}

export function inspectBoardTask(board: NotionSuiteState | undefined, task: BoardTask): 'copy' | 'saved' | 'conflict' {
  if (!board) return task.quickCaptureBoardId ? 'conflict' : 'copy';
  const receipt = board.pendingHomeRows?.[task.id];
  const expectedId = receipt?.databaseId ?? task.quickCaptureBoardId;
  if (expectedId && !board.databases.some((db) => db.id === expectedId)) return 'conflict';
  let found = false;
  for (const db of board.databases) {
    for (const row of db.rows) {
      if (row.id !== task.id) continue;
      if (found || row.cells.title !== task.text || (expectedId && db.id !== expectedId)) return 'conflict';
      if (receipt && (receipt.rowHash !== stableHash(row)
        || (task.quickCaptureBoardPending && receipt.taskHash !== stableHash(task)))) return 'conflict';
      found = true;
    }
  }
  if (found) return 'saved';
  return receipt ? 'conflict' : 'copy';
}

/** Reap earlier receipts once Home has acknowledged them. No article, note
 * or task text is copied into the receipt, including for deleted rows. */
export function rememberBoardTask(
  board: NotionSuiteState, live: Map<string, BoardTask>, task: BoardTask, databaseId: string, row: DbRowRecord,
): void {
  const pending = Object.entries(board.pendingHomeRows ?? {}).filter(([id]) => live.has(id));
  board.pendingHomeRows = {
    ...Object.fromEntries(pending),
    [task.id]: { databaseId, rowHash: stableHash(row), taskHash: stableHash(task) },
  };
}
