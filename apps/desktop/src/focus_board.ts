// A Home task and its board row can outlive the dialog and the selected
// database. The pending receipt lives in the same save as the original row.
import { stableHash } from './import_merge_core';
import { KNOWLEDGE_KEY } from './knowledge_store_lock';
import type { DbRowRecord, NotionSuiteState } from './knowledge_types';
import { isLocalStoreLocked, readLocal, removeLocal, saveLocalJson } from './local_store';
import type { ResearchTodoItem } from './qiqqa_start_hub_state';

export const STARTER_BOARD = { id: 'db-publications', name: 'Publication & R&R Pipeline' };
export const SCRATCH_BOARD_KEY = 'folio_focus_scratchpad_board_v1';
const choiceLabel = 'the scratchpad board selection';

/** Keep only the board ID and a fingerprint. Never attach a previous
 * selection to different text restored from a vault or another window. */
export function scratchBoardId(text: string): string | undefined {
  if (!text.trim()) return;
  const raw = readLocal(SCRATCH_BOARD_KEY, undefined, choiceLabel);
  if (isLocalStoreLocked(SCRATCH_BOARD_KEY)) return '';
  if (raw === null) return;
  try {
    const stored = JSON.parse(raw);
    if (typeof stored?.id !== 'string' || typeof stored?.fingerprint !== 'string') return '';
    return stored.fingerprint === stableHash(text) ? stored.id : undefined;
  } catch { return ''; }
}

/** Call only under the scratchpad writer after confirming the text. */
export function saveScratchBoard(text: string, id: string): boolean {
  if (!text.trim()) return removeLocal(SCRATCH_BOARD_KEY, choiceLabel);
  return saveLocalJson(SCRATCH_BOARD_KEY, { id, fingerprint: stableHash(text) }, choiceLabel);
}

/** Display only. Mutations read the destinations again under the shared writer. */
export function captureBoardOptions() {
  const state = readCaptureBoard();
  const boards = state === undefined ? [STARTER_BOARD]
    : (state?.databases ?? []).map(({ id, name }) => ({ id, name }));
  const active = boards.find((board) => board.id === state?.activeDbId) ?? boards[0];
  return { boards, active };
}

export function readCaptureBoard(): NotionSuiteState | null | undefined {
  const raw = readLocal(KNOWLEDGE_KEY, undefined, 'the knowledge suite');
  if (isLocalStoreLocked(KNOWLEDGE_KEY)) return null;
  if (raw === null) return undefined; // A new profile has not opened a board yet.
  try {
    const board = JSON.parse(raw)?.notion;
    if (!Array.isArray(board?.databases) || board.databases.some((db: unknown) =>
      !Array.isArray((db as { rows?: unknown[] } | null)?.rows)
      || typeof (db as ResearchBoard).id !== 'string' || typeof (db as ResearchBoard).name !== 'string')) return null;
    return board;
  } catch {
    return null;
  }
}

type ResearchBoard = NotionSuiteState['databases'][number];

export function pendingBoardTasks(): Map<string, ResearchTodoItem> | null {
  const key = 'folio_home_hub_v10';
  const raw = readLocal(key, undefined, 'Home');
  if (isLocalStoreLocked(key) || !raw) return null;
  try {
    const tasks: ResearchTodoItem[] = JSON.parse(raw).todos;
    return new Map(tasks.filter((t) => t.quickCaptureBoardPending).map((t) => [t.id, t]));
  } catch {
    return null;
  }
}

export function inspectBoardTask(board: NotionSuiteState | undefined, task: ResearchTodoItem): 'copy' | 'saved' | 'conflict' {
  if (!board) return task.quickCaptureBoardId && task.quickCaptureBoardId !== STARTER_BOARD.id ? 'conflict' : 'copy';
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
  board: NotionSuiteState, live: Map<string, ResearchTodoItem>, task: ResearchTodoItem, databaseId: string, row: DbRowRecord,
): void {
  const pending = Object.entries(board.pendingHomeRows ?? {}).filter(([id]) => live.has(id));
  board.pendingHomeRows = {
    ...Object.fromEntries(pending),
    [task.id]: { databaseId, rowHash: stableHash(row), taskHash: stableHash(task) },
  };
}
