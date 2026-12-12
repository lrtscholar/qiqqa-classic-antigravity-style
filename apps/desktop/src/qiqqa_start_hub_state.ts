// Home Hub persisted state: card layout, research wisdom quotes, to-dos and storage.

import { withHomeKnowledgeWrite } from './knowledge_store_lock';
import { newId } from './new_id';
import { localYmd } from './date_local';
import { recordTaskActivity, type TaskActivityCredit } from './focus_productivity';
import { RESEARCH_FIELDS, type PoolRankFilter, type ResearchFieldId } from './journal_alerts';
import { isLocalStoreLocked, preserveUnreadable, readLocal, reportLocalStoreProblem, saveLocalJson } from './local_store';
import { migrateCardOrder, normalizeSpan, type HomeCardSpan } from './home_card_layout';
import { defaultTodoSyncState, normalizeTodoSyncState, type TodoSyncState } from './home_todo_sync';

// ============================================================================
// Persistent Home Hub State (Quotes, 3D Shelf/Workbenches, To-Dos, Velocity & ABDC Pool)
// ============================================================================

export type HomeHubCardId =
  | 'quotes'
  | 'workbenches'
  | 'libraries'
  | 'todos'
  | 'velocity'
  | 'journal_watch'
  | 'parking';

export interface ResearchQuote {
  id: string;
  text: string;
  author: string;
  context: string;
}

// Only verbatim quotations with a named, checkable source. Translations are marked as such.
export const RESEARCH_WISDOM_QUOTES: ResearchQuote[] = [
  {
    id: 'q3',
    text: 'The first principle is that you must not fool yourself — and you are the easiest person to fool.',
    author: 'Richard P. Feynman',
    context: 'Cargo Cult Science, Caltech commencement address (1974)',
  },
  {
    id: 'q7',
    text: 'Consider a future device for individual use, which is a sort of mechanized private file and library.',
    author: 'Vannevar Bush',
    context: 'As We May Think, The Atlantic (1945)',
  },
  {
    id: 'q9',
    text: 'We may say most aptly that the Analytical Engine weaves algebraical patterns just as the Jacquard-loom weaves flowers and leaves.',
    author: 'Ada Lovelace',
    context: 'Notes on the Analytical Engine, Note A (1843)',
  },
  {
    id: 'q14',
    text: 'Thought is only a flash between two long nights, but this flash is everything.',
    author: 'Henri Poincaré',
    context: 'The Value of Science (1905), English translation',
  },
  {
    id: 'q15',
    text: 'Read not to contradict and confute; nor to believe and take for granted; nor to find talk and discourse; but to weigh and consider.',
    author: 'Francis Bacon',
    context: 'Of Studies, Essays (1625)',
  },
  {
    id: 'q16',
    text: 'Above all else show the data.',
    author: 'Edward R. Tufte',
    context: 'The Visual Display of Quantitative Information (1983)',
  },
  {
    id: 'q17',
    text: 'If I have seen further it is by standing on the shoulders of Giants.',
    author: 'Isaac Newton',
    context: 'Letter to Robert Hooke (1675/76)',
  },
  {
    id: 'q18',
    text: 'Essentially, all models are wrong, but some are useful.',
    author: 'George E. P. Box & Norman R. Draper',
    context: 'Empirical Model-Building and Response Surfaces (1987)',
  },
];

export function visibleQuotes(hub: HomeHubPersistedState): ResearchQuote[] {
  const saved = hub.showSavedQuotesOnly
    ? RESEARCH_WISDOM_QUOTES.filter((q) => hub.bookmarkedQuoteIds.includes(q.id)) : [];
  return saved.length ? saved : RESEARCH_WISDOM_QUOTES;
}

export interface ResearchTodoItem {
  id: string;
  text: string;
  done: boolean;
  priority: 'high' | 'medium' | 'low';
  milestone: string;
  dueDate: string;
  linkedCitekeys: string[];
  createdAt: string;
  /** The board column when synced with the Notion "Research To-Dos" Kanban (e.g. "In Progress"). */
  kanbanStatus?: string;
  /** The board's own priority label (e.g. "Critical"), kept while it agrees with `priority`. */
  notionPriority?: string;
  /** Retry Quick Capture's board copy with the same row id after a partial save. */
  quickCaptureBoardPending?: true;
  /** The selected database at capture. An empty id means a new profile's first database. */
  quickCaptureBoardId?: string;
  /** Explicitly keep the task out of two-way sync until its owner resumes it. */
  quickCaptureHomeOnly?: true;
}

export interface HomeHubPersistedState {
  homeRevision?: string;
  /** Issued with each successful task transition, even when activity storage is full. */
  taskActivity?: { series: string; issued: number; pending: TaskActivityCredit[] };
  cardOrder: HomeHubCardId[];
  hiddenCards: HomeHubCardId[];
  cardSpans: Record<HomeHubCardId, HomeCardSpan>;
  quoteIdx: number;
  bookmarkedQuoteIds: string[];
  showSavedQuotesOnly: boolean;
  todos: ResearchTodoItem[];
  todoFilter: 'all' | 'active' | 'done' | 'high';
  focusPresetMinutes: 25 | 50 | 10;
  focusMinutesLoggedToday: number;
  focusSessionsCompleted: number;
  focusDateYmd?: string;
  /** Transient. Defaults shown during a failed read must never become migration data. */
  focusHistoryUnavailable?: true;
  homeJournalField: ResearchFieldId | 'ALL_FIELDS';
  homeJournalRank: PoolRankFilter;
  homeJournalQuery: string;
  showHome3dShelf: boolean;
  /** Two-way sync of `todos` with the Notion "Research To-Dos" board. */
  todoSync: TodoSyncState;
}

/** Default card order (Classic Qiqqa start page: libraries with the reading queue first). */
export const DEFAULT_CARD_ORDER: HomeHubCardId[] = [
  'libraries',
  'todos',
  'velocity',
  'quotes',
  'parking',
  'workbenches',
  'journal_watch',
];

export function defaultCardSpans(): Record<HomeHubCardId, HomeCardSpan> {
  return { quotes: 8, parking: 4, workbenches: 12, libraries: 12, todos: 6, velocity: 6, journal_watch: 12 };
}

function normalizeSpans(saved: unknown): Record<HomeHubCardId, HomeCardSpan> {
  const out = defaultCardSpans();
  const rec = saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
  for (const id of DEFAULT_CARD_ORDER) if (id in rec) out[id] = normalizeSpan(rec[id], out[id]);
  return out;
}

export const HOME_HUB_STORAGE_KEY = 'folio_home_hub_v10';

/** Ids and opening words of the three sample to-dos that builds before v1.1.0 saved as if they were the user's. */
const SEEDED_TODOS: Record<string, string> = {
  'td-1': 'Compare three-component memory equations',
  'td-2': 'Extract active-learning recall metrics',
  'td-3': 'Draft Related Work section on local-first citation graphs',
};

/** Removes the old sample to-dos (matched by id and text, so a user's edited copy stays). */
export function dropSeededTodos<T extends { id?: unknown; text?: unknown }>(todos: T[]): T[] {
  return todos.filter((t) => {
    const prefix = typeof t.id === 'string' ? SEEDED_TODOS[t.id] : undefined;
    return !(prefix && typeof t.text === 'string' && t.text.startsWith(prefix));
  });
}
const LEGACY_HOME_HUB_KEY = 'folio_home_hub_v7';

function readHome(): HomeHubPersistedState {
  const dayOfYear = Math.floor(
    (Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000
  );
  const def: HomeHubPersistedState = {
    cardOrder: [...DEFAULT_CARD_ORDER],
    hiddenCards: [],
    cardSpans: defaultCardSpans(),
    quoteIdx: dayOfYear % RESEARCH_WISDOM_QUOTES.length,
    bookmarkedQuoteIds: [],
    showSavedQuotesOnly: false,
    // Starts empty: the user's own to-dos only (earlier builds seeded three invented ones).
    todos: [],
    todoFilter: 'all',
    focusPresetMinutes: 25,
    focusMinutesLoggedToday: 0,
    focusSessionsCompleted: 0,
    homeJournalField: 'ALL_FIELDS',
    homeJournalRank: 'ALL',
    homeJournalQuery: '',
    showHome3dShelf: true,
    todoSync: defaultTodoSyncState(),
  };
  let source = HOME_HUB_STORAGE_KEY;
  try {
    let raw = readLocal(source, undefined, 'Home settings');
    if (raw === null && !isLocalStoreLocked(source)) {
      source = LEGACY_HOME_HUB_KEY;
      raw = readLocal(source, undefined, 'older Home settings');
    }
    if (!raw) return isLocalStoreLocked(source) ? { ...def, focusHistoryUnavailable: true } : def;
    const parsed = JSON.parse(raw) as Partial<HomeHubPersistedState>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a Start page state');
    const activity = parsed.taskActivity;
    if (activity !== undefined && (!activity || !/^tasks-[a-f0-9-]+$/.test(activity.series)
      || !Number.isSafeInteger(activity.issued) || activity.issued < 0 || !Array.isArray(activity.pending)
      || activity.pending.some((credit) => !credit || credit.series !== activity.series
        || !Number.isSafeInteger(credit.index) || credit.index < 1 || credit.index > activity.issued
        || !['added', 'completed', 'capture'].includes(credit.kind) || typeof credit.taskId !== 'string'
        || !/^\d{4}-\d{2}-\d{2}$/.test(credit.day)))) throw new Error('Invalid task activity');
    const order = migrateCardOrder(parsed.cardOrder, DEFAULT_CARD_ORDER);
    const validField =
      parsed.homeJournalField === 'ALL_FIELDS' ||
      RESEARCH_FIELDS.some((f) => f.id === parsed.homeJournalField)
        ? parsed.homeJournalField!
        : 'ALL_FIELDS';
    return {
      ...def,
      ...parsed,
      homeJournalField: validField,
      // Legacy fields now seed the weekly focus chart. Keep the recorded day even when
      // someone first opens this version the morning after their last sprint.
      focusDateYmd: typeof parsed.focusDateYmd === 'string' ? parsed.focusDateYmd : undefined,
      focusHistoryUnavailable: undefined,
      cardOrder: order,
      hiddenCards: Array.isArray(parsed.hiddenCards)
        ? parsed.hiddenCards.filter((id) => DEFAULT_CARD_ORDER.includes(id))
        : [],
      cardSpans: normalizeSpans(parsed.cardSpans),
      todos: Array.isArray(parsed.todos) ? dropSeededTodos(parsed.todos) : def.todos,
      todoSync: normalizeTodoSyncState(parsed.todoSync),
      bookmarkedQuoteIds: Array.isArray(parsed.bookmarkedQuoteIds)
        ? parsed.bookmarkedQuoteIds
        : def.bookmarkedQuoteIds,
    };
  } catch {
    preserveUnreadable(source, 'Start page settings');
    return { ...def, focusHistoryUnavailable: true };
  }
}

// A mounted dashboard can outlive changes made in another window. Keep a private
// snapshot of what the user actually saw, outside the synced Home record.
const snapshots = new WeakMap<HomeHubPersistedState, HomeHubPersistedState>();
export function loadHomeHubState(): HomeHubPersistedState {
  const home = readHome();
  snapshots.set(home, structuredClone(home));
  return home;
}

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function mergeTodos(before: ResearchTodoItem[], edited: ResearchTodoItem[], latest: ResearchTodoItem[]): ResearchTodoItem[] | null {
  const original = new Map(before.map((todo) => [todo.id, todo]));
  const desired = new Map(edited.map((todo) => [todo.id, todo]));
  const current = new Map(latest.map((todo) => [todo.id, todo]));
  if (original.size !== before.length || desired.size !== edited.length || current.size !== latest.length) return null;
  const created: ResearchTodoItem[] = [];
  for (const id of new Set([...original.keys(), ...desired.keys()])) {
    const old = original.get(id);
    const next = desired.get(id);
    const saved = current.get(id);
    if (equal(old, next) || equal(next, saved)) continue;
    // A removed or edited task cannot be recreated, checked or deleted by a
    // window still showing its former text. Other tasks merge independently.
    if (!equal(old, saved)) return null;
    if (!next) current.delete(id);
    else if (!old) created.push(next);
    else current.set(id, next);
  }
  return [...created, ...current.values()];
}

export function mergeHomeChanges(
  before: HomeHubPersistedState, edited: HomeHubPersistedState, latest: HomeHubPersistedState,
): HomeHubPersistedState | null {
  if (equal(before, latest)) return { ...edited };
  const output = { ...latest };
  for (const key of Object.keys(edited) as (keyof HomeHubPersistedState)[]) {
    if (key === 'homeRevision' || key === 'focusHistoryUnavailable' || equal(edited[key], before[key])) continue;
    if (key === 'todos') {
      const rows = mergeTodos(before.todos, edited.todos, latest.todos);
      if (!rows) return null;
      output.todos = rows;
    } else {
      if (!equal(before[key], latest[key]) && !equal(edited[key], latest[key])) return null;
      Object.assign(output, { [key]: edited[key] });
    }
  }
  return output;
}

/** Synchronous for a transaction already holding the Home/Knowledge lock.
 * Standalone callers use persistHomeChanges below. */
export function saveHomeHubState(st: HomeHubPersistedState): boolean {
  const latest = readHome();
  if (st.focusHistoryUnavailable || latest.focusHistoryUnavailable) {
    reportLocalStoreProblem('Home settings could not be read. Changes were not saved. Reopen Home to retry.');
    return false;
  }
  const before = snapshots.get(st);
  const merged = before ? mergeHomeChanges(before, st, latest) : { ...st };
  if (!merged) {
    reportLocalStoreProblem('Another window changed this part of Home. Your edit was not saved. Reopen Home to review the latest version.');
    return false;
  }
  // Deleting the Home projection again must leave its full row recoverable.
  for (const copy of merged.todoSync.tombstones) {
    if (copy.pendingRestore && !merged.todos.some((task) => task.id === copy.id)) delete copy.pendingRestore;
  }
  merged.homeRevision = newId('home');
  if (!saveLocalJson(HOME_HUB_STORAGE_KEY, merged, 'the Start page settings')) return false;
  Object.assign(st, merged);
  snapshots.set(st, structuredClone(st));
  return true;
}

export function persistHomeChanges(st: HomeHubPersistedState): Promise<boolean> {
  return withHomeKnowledgeWrite(() => saveHomeHubState(st), false);
}

/** Detach exactly this action before the first await. An unrelated control
 * must never pick up an in-flight or rejected deletion from a shared view. */
export async function persistHomeAction(view: HomeHubPersistedState): Promise<boolean> {
  const base = snapshots.get(view);
  if (!base) return persistHomeChanges(view);
  const edit = structuredClone(view);
  snapshots.set(edit, base);
  Object.assign(view, structuredClone(base));
  if (!await persistHomeChanges(edit)) return false;
  Object.assign(view, edit);
  snapshots.set(view, structuredClone(edit));
  return true;
}

export const TASK_ACTIVITY_RETRY = 'Task saved. Retry its activity update in Quick Capture (Alt+N).';
const creditId = (credit: TaskActivityCredit) => `${credit.series}-${credit.index}`;

/** Call while holding the Home lock. A task and the dated point(s) it
 * earned either both enter Home or neither does. */
export function stageTaskActivity(
  home: HomeHubPersistedState, taskId: string, kind: TaskActivityCredit['kind'],
): TaskActivityCredit {
  const book = home.taskActivity ??= { series: newId('tasks'), issued: 0, pending: [] };
  if (!Number.isSafeInteger(book.issued + 1)) throw new Error('Too many pending task activity entries.');
  const credit = { series: book.series, index: ++book.issued, taskId, kind, day: localYmd() };
  book.pending.push(credit);
  return credit;
}

export function pendingTaskActivity() {
  const home = readHome();
  return (home.taskActivity?.pending ?? []).map((credit) => ({
    id: creditId(credit), day: credit.day, action: credit.kind,
    text: home.todos.find((t) => t.id === credit.taskId)?.text ?? 'Removed task',
  }));
}

/** Never nest the two independent storage locks. A missing acknowledgement
 * leaves a retryable receipt on Home, even if the task itself is later removed. */
export async function finishTaskActivity(credit: TaskActivityCredit): Promise<boolean> {
  if (!await recordTaskActivity(credit)) return false;
  return withHomeKnowledgeWrite(() => {
    const home = loadHomeHubState();
    if (home.focusHistoryUnavailable) return false;
    const book = home.taskActivity;
    if (!book || book.series !== credit.series) return false;
    const index = book.pending.findIndex((item) => item.index === credit.index);
    if (index < 0) return true; // The other window already acknowledged this receipt.
    if (!equal(book.pending[index], credit)) return false;
    book.pending.splice(index, 1);
    return saveHomeHubState(home);
  }, false);
}

export async function retryTaskActivity(id: string): Promise<boolean> {
  const credit = await withHomeKnowledgeWrite(() => {
    const home = readHome();
    if (home.focusHistoryUnavailable) return null;
    return home.taskActivity?.pending.find((item) => creditId(item) === id);
  }, null);
  if (!credit) return credit === undefined;
  return finishTaskActivity(credit);
}

export async function addHomeTask(task: ResearchTodoItem,
  verify?: (commit: () => boolean) => Promise<boolean>,
): Promise<'saved' | 'activity-failed' | 'failed'> {
  const added = structuredClone(task);
  const credit = await withHomeKnowledgeWrite(() => {
    const home = loadHomeHubState();
    if (home.focusHistoryUnavailable || home.todos.some((row) => row.id === added.id)) return null;
    home.todos.unshift(added);
    const pending = stageTaskActivity(home, added.id, 'added');
    return saveHomeHubState(home) ? pending : null;
  }, null, verify);
  if (!credit) return 'failed';
  return await finishTaskActivity(credit) ? 'saved' : 'activity-failed';
}

type ToggleResult = 'changed' | 'activity-failed' | 'unchanged' | 'conflict' | 'failed';

/** Only the window that actually changes an open task to done earns credit. */
export async function setHomeTaskDone(shown: ResearchTodoItem, done: boolean): Promise<ToggleResult> {
  const expected = structuredClone(shown);
  const result = await withHomeKnowledgeWrite<ToggleResult | TaskActivityCredit>(() => {
    const home = loadHomeHubState();
    const current = home.todos.find((t) => t.id === expected.id);
    if (!current || current.text !== expected.text) return 'conflict';
    if (current.done === done) return 'unchanged';
    current.done = done;
    const credit = done ? stageTaskActivity(home, current.id, 'completed') : undefined;
    return saveHomeHubState(home) ? credit ?? 'changed' : 'failed';
  }, 'failed');
  if (typeof result === 'string') return result;
  return await finishTaskActivity(result) ? 'changed' : 'activity-failed';
}
