// Two-way sync between Home (F1) to-dos and the Notion-style "Research To-Dos" Kanban database
// (pure, unit-tested). A to-do and its board row share one id. Each sync compares both sides with
// the values agreed at the last sync (`base`), so an edit on one side is carried to the other and
// an edit on both keeps the Home value and counts a conflict.
//
// Nothing is deleted silently: a to-do deleted on Home takes its board row with it only if the row
// was not changed since the last sync, and the removed row is kept as a tombstone the user can
// restore. The same holds the other way round. If the board itself is gone, sync pauses instead of
// treating every to-do as deleted.

import type { DbPropertyDef, DbRowRecord, ResearchDatabase } from './knowledge_types';
import type { ResearchTodoItem } from './qiqqa_start_hub_state';

export const RESEARCH_TODOS_DB_ID = 'db-research-todos';
export const RESEARCH_TODOS_DB_NAME = 'Research To-Dos';
export const TODO_STATUSES = ['To Do', 'In Progress', 'Done'] as const;
export const TODO_PRIORITIES = ['High', 'Medium', 'Low'] as const;
export const TODO_MILESTONES = ['Literature Review', 'Methodology', 'Experiments', 'Manuscript Draft', 'Submission'];

/** The fields both sides share. */
export interface TodoSyncFields {
  title: string;
  status: string;
  priority: string;
  milestone: string;
  due: string;
}
const FIELD_KEYS: (keyof TodoSyncFields)[] = ['title', 'status', 'priority', 'milestone', 'due'];

export interface TodoTombstone {
  id: string;
  /** Where the user deleted it: 'home' means the board row was removed by sync, 'notion' the to-do. */
  deletedOn: 'home' | 'notion';
  removedAt: string;
  title: string;
  todo?: ResearchTodoItem;
  row?: DbRowRecord;
  /** Restored on Home, still waiting for a confirmed write of the full board row. */
  pendingRestore?: true;
  restoreConflict?: true;
  customProperties?: DbPropertyDef[];
}

/** A field edited on both sides between two syncs: Home's value was kept, the board's is saved here. */
export interface TodoConflict {
  id: string;
  field: keyof TodoSyncFields;
  title: string;
  homeValue: string;
  boardValue: string;
  at: string;
}

/** Copies kept for restore: the newest ones, up to this many (older ones are listed as dropped). */
export const MAX_KEPT_COPIES = 50;

export interface TodoSyncState {
  enabled: boolean;
  /** A new or recovered Knowledge backup is not a series of board deletions. */
  restoreReview?: true;
  /** Rows detached from Home stay untouched even if the Home-only task is later deleted. */
  detachedRows?: string[];
  lastSyncAt: string;
  base: Record<string, TodoSyncFields>;
  tombstones: TodoTombstone[];
  /** Board values that lost to Home's in an edit on both sides, offered back to the user. */
  conflicts: TodoConflict[];
  /** Set when sync stopped itself (for example because the board was deleted). */
  pausedReason: string;
}

export function defaultTodoSyncState(): TodoSyncState {
  return { enabled: false, lastSyncAt: '', base: {}, tombstones: [], conflicts: [], pausedReason: '' };
}

/** Restores a saved sync state, dropping anything malformed. */
export function normalizeTodoSyncState(v: unknown): TodoSyncState {
  const d = defaultTodoSyncState();
  if (!v || typeof v !== 'object' || Array.isArray(v)) return d;
  const o = v as Partial<TodoSyncState>;
  const base: Record<string, TodoSyncFields> = {};
  if (o.base && typeof o.base === 'object') {
    for (const [id, f] of Object.entries(o.base)) {
      if (f && typeof f === 'object') base[id] = toFields(f as Partial<TodoSyncFields>);
    }
  }
  return {
    enabled: o.enabled === true && o.restoreReview !== true,
    ...(o.restoreReview === true && { restoreReview: true }),
    ...(Array.isArray(o.detachedRows) && { detachedRows: o.detachedRows.filter((id) => typeof id === 'string') }),
    lastSyncAt: typeof o.lastSyncAt === 'string' ? o.lastSyncAt : '',
    base,
    tombstones: Array.isArray(o.tombstones) ? keepRemovals(o.tombstones.filter(isTombstone)) : [],
    conflicts: Array.isArray(o.conflicts) ? o.conflicts.filter(isConflict).slice(0, MAX_KEPT_COPIES) : [],
    pausedReason: typeof o.pausedReason === 'string' ? o.pausedReason : '',
  };
}

// A pending restore is still live data, outside the recent removals limit.
function keepRemovals(items: TodoTombstone[]): TodoTombstone[] {
  let removed = 0;
  return items.filter((item) => item.pendingRestore || ++removed <= MAX_KEPT_COPIES);
}

function isTombstone(t: unknown): t is TodoTombstone {
  const o = t as TodoTombstone | null;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string') return false;
  if (o.deletedOn === 'home') {
    return !!o.row && typeof o.row === 'object' && !!o.row.cells && typeof o.row.cells === 'object' && o.row.id === o.id;
  }
  if (o.deletedOn === 'notion') {
    return !!o.todo && typeof o.todo === 'object' && typeof o.todo.text === 'string' && o.todo.id === o.id;
  }
  return false;
}

const FIELD_SET = new Set<string>(['title', 'status', 'priority', 'milestone', 'due']);

function isConflict(c: unknown): c is TodoConflict {
  const o = c as TodoConflict | null;
  return (
    !!o &&
    typeof o === 'object' &&
    typeof o.id === 'string' &&
    FIELD_SET.has(o.field) &&
    typeof o.homeValue === 'string' &&
    typeof o.boardValue === 'string'
  );
}

function toFields(f: Partial<Record<keyof TodoSyncFields, unknown>>): TodoSyncFields {
  const s = (x: unknown) => (typeof x === 'string' ? x : x == null ? '' : String(x));
  return { title: s(f.title), status: s(f.status), priority: s(f.priority), milestone: s(f.milestone), due: s(f.due) };
}

function sameFields(a: TodoSyncFields, b: TodoSyncFields): boolean {
  return FIELD_KEYS.every((k) => a[k] === b[k]);
}

const PRIO_FROM_LABEL: Record<string, ResearchTodoItem['priority']> = {
  critical: 'high',
  urgent: 'high',
  high: 'high',
  medium: 'medium',
  normal: 'medium',
  low: 'low',
};

export function priorityFromLabel(label: string): ResearchTodoItem['priority'] {
  return PRIO_FROM_LABEL[label.trim().toLowerCase()] ?? 'medium';
}

function priorityLabel(p: ResearchTodoItem['priority']): string {
  return p === 'high' ? 'High' : p === 'low' ? 'Low' : 'Medium';
}

export function todoFields(t: ResearchTodoItem): TodoSyncFields {
  // A board label Home cannot show (a custom column, "Critical") is kept while Home agrees with it.
  const status = t.done ? 'Done' : t.kanbanStatus && t.kanbanStatus !== 'Done' ? t.kanbanStatus : 'To Do';
  const priority =
    t.notionPriority && priorityFromLabel(t.notionPriority) === t.priority ? t.notionPriority : priorityLabel(t.priority);
  return { title: t.text, status, priority, milestone: t.milestone ?? '', due: t.dueDate ?? '' };
}

export function rowFields(r: DbRowRecord): TodoSyncFields {
  const f = toFields(r.cells as Partial<Record<keyof TodoSyncFields, unknown>>);
  return { ...f, status: f.status || 'To Do', priority: f.priority || 'Medium' };
}

function citekeysIn(text: string): string[] {
  return Array.from(text.matchAll(/@([a-zA-Z0-9_-]+)/g)).map((m) => m[1]);
}

export function applyFieldsToTodo(t: ResearchTodoItem, f: TodoSyncFields): ResearchTodoItem {
  return {
    ...t,
    text: f.title,
    done: f.status === 'Done',
    kanbanStatus: f.status,
    priority: priorityFromLabel(f.priority),
    notionPriority: f.priority,
    milestone: f.milestone,
    dueDate: f.due,
    linkedCitekeys: citekeysIn(f.title),
  };
}

export function todoFromRow(r: DbRowRecord, today: string): ResearchTodoItem {
  const base: ResearchTodoItem = {
    id: r.id,
    text: '',
    done: false,
    priority: 'medium',
    milestone: '',
    dueDate: '',
    linkedCitekeys: [],
    createdAt: (r.createdAt || today).slice(0, 10),
  };
  return applyFieldsToTodo(base, rowFields(r));
}

export function applyFieldsToRow(r: DbRowRecord, f: TodoSyncFields): DbRowRecord {
  return { ...r, cells: { ...r.cells, title: f.title, status: f.status, priority: f.priority, milestone: f.milestone, due: f.due } };
}

export function rowFromTodo(t: ResearchTodoItem, nowIso: string): DbRowRecord {
  return applyFieldsToRow({ id: t.id, cells: {}, notesMd: '', checklist: [], createdAt: nowIso }, todoFields(t));
}

/** The board Home syncs with: a Kanban grouped by Status. */
export function buildResearchTodosDatabase(): ResearchDatabase {
  return {
    id: RESEARCH_TODOS_DB_ID,
    name: RESEARCH_TODOS_DB_NAME,
    icon: '✅',
    description: 'Synced both ways with the To-Do card on Home (F1). Drag cards between columns to change their status.',
    properties: [
      { id: 'title', name: 'Task', type: 'title', aggregation: 'count' },
      { id: 'status', name: 'Status', type: 'status', options: [...TODO_STATUSES], aggregation: 'none' },
      { id: 'priority', name: 'Priority', type: 'priority', options: [...TODO_PRIORITIES], aggregation: 'none' },
      { id: 'milestone', name: 'Milestone', type: 'select', options: [...TODO_MILESTONES], aggregation: 'none' },
      { id: 'due', name: 'Due', type: 'date', aggregation: 'min' },
    ],
    rows: [],
    activeView: 'kanban',
    groupByPropId: 'status',
    calendarDatePropId: 'due',
    ganttStartPropId: 'due',
    ganttEndPropId: 'due',
    ganttScale: 'weeks',
    calendarMonthIso: '',
    filterCombine: 'and',
    filters: [],
    sorts: [],
    searchQuery: '',
  };
}

export interface TodoSyncReport {
  pushed: number;
  pulled: number;
  createdOnBoard: number;
  createdOnHome: number;
  removedFromBoard: number;
  removedFromHome: number;
  /** Deleted on one side but edited on the other since the last sync, so it was kept. */
  keptEdited: number;
  conflicts: number;
  /** Titles of the items with a conflict, for the message. */
  conflictTitles: string[];
}

export interface TodoSyncResult {
  todos: ResearchTodoItem[];
  rows: DbRowRecord[];
  state: TodoSyncState;
  report: TodoSyncReport;
  homeChanged: boolean;
  boardChanged: boolean;
}

/** One sync pass. Inputs are not mutated. */
export function syncTodosWithBoard(
  todos: readonly ResearchTodoItem[],
  rows: readonly DbRowRecord[],
  state: TodoSyncState,
  now: Date = new Date()
): TodoSyncResult {
  const nowIso = now.toISOString();
  const today = nowIso.slice(0, 10);
  const report: TodoSyncReport = {
    pushed: 0,
    pulled: 0,
    createdOnBoard: 0,
    createdOnHome: 0,
    removedFromBoard: 0,
    removedFromHome: 0,
    keptEdited: 0,
    conflicts: 0,
    conflictTitles: [],
  };
  const conflicts = [...state.conflicts];
  const base: Record<string, TodoSyncFields> = {};
  const tombstones = [...state.tombstones];
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const todoById = new Map(todos.map((t) => [t.id, t]));
  const detached = new Set(state.detachedRows);
  for (const t of todos) {
    if (t.quickCaptureBoardPending || t.quickCaptureHomeOnly) detached.add(t.id);
    else detached.delete(t.id);
  }
  const outTodos: ResearchTodoItem[] = [];
  const outRows: DbRowRecord[] = [];
  let homeChanged = false;
  let boardChanged = false;

  // Home order first (newest on top), then board-only rows in board order.
  for (const t of todos) {
    // A pending transfer has its own receipt. Do not create, delete or
    // reconcile either copy while the user is deciding how to resolve it.
    if (detached.has(t.id)) {
      outTodos.push(t);
      continue;
    }
    const r = rowById.get(t.id);
    const b = state.base[t.id];
    const tf = todoFields(t);
    if (r) {
      const rf = rowFields(r);
      const merged = { ...tf };
      const recordConflict = (k: keyof TodoSyncFields) => {
        report.conflicts++;
        if (!report.conflictTitles.includes(tf.title)) report.conflictTitles.push(tf.title);
        const old = conflicts.findIndex((c) => c.id === t.id && c.field === k);
        if (old >= 0) conflicts.splice(old, 1);
        conflicts.unshift({ id: t.id, field: k, title: tf.title, homeValue: tf[k], boardValue: rf[k], at: nowIso });
      };
      for (const k of FIELD_KEYS) {
        if (!b) {
          if (!tf[k] && rf[k]) merged[k] = rf[k];
          // No agreed value yet and the two sides differ: Home's value is used, the board's is offered back.
          if (tf[k] && rf[k] && tf[k] !== rf[k]) recordConflict(k);
          continue;
        }
        const homeEdit = tf[k] !== b[k];
        const boardEdit = rf[k] !== b[k];
        if (!homeEdit && boardEdit) merged[k] = rf[k];
        if (homeEdit && boardEdit && tf[k] !== rf[k]) recordConflict(k);
      }
      if (sameFields(merged, tf)) outTodos.push(t);
      else {
        outTodos.push(applyFieldsToTodo(t, merged));
        homeChanged = true;
        report.pulled++;
      }
      base[t.id] = merged;
    } else if (b && sameFields(tf, b)) {
      // Deleted on the board and untouched on Home since: remove it here too, keeping a copy.
      tombstones.unshift({ id: t.id, deletedOn: 'notion', removedAt: nowIso, title: t.text, todo: t });
      homeChanged = true;
      report.removedFromHome++;
    } else {
      // New on Home, or deleted on the board after an edit here: (re)create the row.
      outTodos.push(t);
      base[t.id] = tf;
      if (b) report.keptEdited++;
      else report.createdOnBoard++;
    }
  }

  const homeOrderRows: DbRowRecord[] = [];
  for (const r of rows) {
    if (detached.has(r.id)) {
      homeOrderRows.push(r);
      continue;
    }
    const t = todoById.get(r.id);
    const b = state.base[r.id];
    if (t) {
      if (!base[r.id]) continue; // removed from Home just above
      const merged = base[r.id];
      if (sameFields(rowFields(r), merged)) homeOrderRows.push(r);
      else {
        homeOrderRows.push(applyFieldsToRow(r, merged));
        boardChanged = true;
        report.pushed++;
      }
      continue;
    }
    const rf = rowFields(r);
    if (!b && !rf.title.trim()) {
      // A blank card someone is still filling in on the board: leave it there, bring it over once it has a title.
      outRows.push(r);
      continue;
    }
    if (b && sameFields(rf, b)) {
      // Deleted on Home and untouched on the board since: remove the row, keeping a copy.
      tombstones.unshift({ id: r.id, deletedOn: 'home', removedAt: nowIso, title: rf.title, row: r });
      boardChanged = true;
      report.removedFromBoard++;
      continue;
    }
    // New on the board, or deleted on Home after an edit on the board: (re)create the to-do.
    outRows.push(r);
    outTodos.push(todoFromRow(r, today));
    base[r.id] = rf;
    homeChanged = true;
    if (b) report.keptEdited++;
    else report.createdOnHome++;
  }

  // Rows for Home to-dos that the board does not have yet.
  const finalRows = [...homeOrderRows, ...outRows];
  const onBoard = new Set(finalRows.map((r) => r.id));
  for (const t of outTodos) {
    if (detached.has(t.id) || onBoard.has(t.id)) continue;
    finalRows.push(rowFromTodo(t, nowIso));
    boardChanged = true;
  }
  // Keep the board's own row order for rows it already had.
  const boardIndex = new Map(rows.map((r, i) => [r.id, i]));
  finalRows.sort((a, b) => (boardIndex.get(a.id) ?? rows.length) - (boardIndex.get(b.id) ?? rows.length));

  return {
    todos: outTodos,
    rows: finalRows,
    state: {
      ...state,
      base,
      ...(detached.size || state.detachedRows ? { detachedRows: [...detached].filter((id) => rowById.has(id)) } : {}),
      // One copy per id (the newest removal wins), newest first, up to MAX_KEPT_COPIES.
      tombstones: keepRemovals(tombstones.filter((t, i) => tombstones.findIndex((x) => x.id === t.id) === i)),
      // Conflicts for items that no longer exist on Home cannot be applied any more.
      conflicts: conflicts.filter((c) => !detached.has(c.id) && outTodos.some((t) => t.id === c.id)).slice(0, MAX_KEPT_COPIES),
      lastSyncAt: nowIso,
      pausedReason: '',
    },
    report,
    homeChanged,
    boardChanged,
  };
}

/**
 * Puts a tombstoned item back on the side it was removed from and forgets the agreed values, so the
 * next sync treats it as new and recreates it on the other side.
 */
export function restoreTombstone(
  todos: readonly ResearchTodoItem[],
  rows: readonly DbRowRecord[],
  state: TodoSyncState,
  id: string
): { todos: ResearchTodoItem[]; rows: DbRowRecord[]; state: TodoSyncState } | null {
  const tomb = state.tombstones.find((t) => t.id === id);
  if (!tomb || tomb.pendingRestore || todos.some((task) => task.id === id) || rows.some((row) => row.id === id)) return null;
  const base = { ...state.base };
  delete base[id];
  const nextState = { ...state, base, tombstones: state.tombstones.filter((t) => t !== tomb) };
  const outTodos = [...todos];
  const outRows = [...rows];
  if (tomb.row && !outRows.some((r) => r.id === id)) outRows.push(tomb.row);
  if (tomb.todo && !outTodos.some((t) => t.id === id)) outTodos.unshift(tomb.todo);
  return { todos: outTodos, rows: outRows, state: nextState };
}

/** One plain sentence for a sync that changed something, or '' when nothing worth a toast happened. */
export function describeSyncReport(r: TodoSyncReport): string {
  const parts: string[] = [];
  if (r.createdOnHome) parts.push(`${r.createdOnHome} new from the board`);
  if (r.pulled) parts.push(`${r.pulled} updated from the board`);
  if (r.removedFromHome) parts.push(`${r.removedFromHome} removed here because it was deleted on the board`);
  if (r.removedFromBoard) parts.push(`${r.removedFromBoard} removed from the board`);
  if (r.keptEdited) parts.push(`${r.keptEdited} kept because it was edited after being deleted on the other side`);
  if (r.conflicts) {
    const names = r.conflictTitles.slice(0, 3).map((t) => `“${t}”`).join(', ');
    const more = r.conflictTitles.length > 3 ? ` and ${r.conflictTitles.length - 3} more` : '';
    parts.push(`${names}${more} edited on both sides: Home's value kept, the board's is under "Conflicts" on the To-Do card`);
  }
  if (parts.length === 0) return '';
  const undo = r.removedFromHome || r.removedFromBoard ? ' Restore from "Removed" on the To-Do card.' : '';
  return `To-do sync: ${parts.join('; ')}.${undo}`;
}

/**
 * Settles a conflict. With `useBoard` the to-do takes the board's value (the next sync carries it
 * back to the board); otherwise Home's value stays. Either way the entry is cleared.
 */
export function resolveConflict(
  todos: readonly ResearchTodoItem[],
  state: TodoSyncState,
  id: string,
  field: keyof TodoSyncFields,
  useBoard: boolean
): { todos: ResearchTodoItem[]; state: TodoSyncState } | null {
  const c = state.conflicts.find((x) => x.id === id && x.field === field);
  if (!c) return null;
  const nextState = { ...state, conflicts: state.conflicts.filter((x) => x !== c) };
  if (!useBoard) return { todos: [...todos], state: nextState };
  const out = todos.map((t) => (t.id === id ? applyFieldsToTodo(t, { ...todoFields(t), [field]: c.boardValue }) : t));
  return { todos: out, state: nextState };
}

/** True when a board still has the properties sync writes to (title and status). */
export function boardIsUsable(db: { properties: { id: string }[] }): boolean {
  return ['title', 'status'].every((id) => db.properties.some((p) => p.id === id));
}
