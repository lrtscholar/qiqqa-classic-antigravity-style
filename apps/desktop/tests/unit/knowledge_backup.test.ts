import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { captureKnowledgeItem, deleteNotionDatabase, readNotionDatabase, showNotionDatabase, writeNotionDatabase } from '../../src/knowledge_actions';
import { rateStudyCard, undoRating } from '../../src/knowledge_anki_rating';
import { ankiUi, resetStudySession } from '../../src/knowledge_anki_ui_state';
import { RESEARCH_TODOS_DB_ID, rowFromTodo } from '../../src/home_todo_sync';
import { restoreRemovedTodo, reviewRestoredSync, runTodoSync, setTodoBoardLoaderForTests } from '../../src/home_todo_sync_wiring';
import { HOME_HUB_STORAGE_KEY as HOME, loadHomeHubState, saveHomeHubState, type ResearchTodoItem } from '../../src/qiqqa_start_hub_state';
import { BEFORE_RESTORE, confirmedKnowledge, replaceKnowledge, reviewKnowledgeRestore } from '../../src/knowledge_backup';
import { parseKnowledgeSnapshot } from '../../src/knowledge_snapshot';
import { invalidateKnowledgeSuiteCache, loadSuiteState, STORAGE_KEY, withKnowledgeWrite } from '../../src/knowledge_state';
import { createDefaultState } from '../../src/knowledge_seed';
import { resetLocalStoreForTests } from '../../src/local_store';
import { isSyncableSuiteKey } from '../../src/studio_vault_core';

const storage = new Map<string, string>();
let denied = '';
let interleave: (() => void) | undefined;
const board = { readNotionDatabase, writeNotionDatabase, deleteNotionDatabase, showNotionDatabase, withKnowledgeWrite };

beforeEach(() => {
  resetLocalStoreForTests();
  resetStudySession();
  setTodoBoardLoaderForTests(async () => board);
  invalidateKnowledgeSuiteCache();
  storage.clear();
  denied = '';
  interleave = undefined;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem(key: string, value: string) {
        if (denied === key) throw new DOMException('full', 'QuotaExceededError');
        storage.set(key, value);
        if (key === BEFORE_RESTORE && interleave) {
          const run = interleave;
          interleave = undefined;
          run();
        }
      },
      removeItem: (key: string) => storage.delete(key),
    },
  });
});

const snapshot = () => JSON.stringify(createDefaultState());
const current = () => storage.get(STORAGE_KEY)!;
async function review(file?: string) {
  const result = await reviewKnowledgeRestore(file);
  if ('error' in result) return assert.fail(result.error);
  return result;
}

test('a backup reads the latest committed bytes even when another version remains mounted', async () => {
  assert.equal(await captureKnowledgeItem('First', 'fleeting_note'), true);
  const mounted = loadSuiteState();
  const newer = JSON.parse(current());
  newer.obsidian.notes.push({ ...newer.obsidian.notes[0], id: 'remote', body: 'Second' });
  newer.knowledgeRevision = 'newer';
  storage.set(STORAGE_KEY, JSON.stringify(newer));
  const result = await confirmedKnowledge();
  if ('error' in result) return assert.fail(result.error);
  assert.equal(mounted.obsidian.notes.length, 1);
  assert.deepEqual(result.state, newer);
  assert.deepEqual(parseKnowledgeSnapshot(JSON.stringify(result.state)), newer);
});

test('replace compares both bytes and revision, including a change during recovery copy creation', async () => {
  await captureKnowledgeItem('Original', 'fleeting_note');
  const candidate = await review(snapshot());
  const saved = JSON.parse(current());
  saved.obsidian.notes[0].body = 'Edited with unchanged revision';
  storage.set(STORAGE_KEY, JSON.stringify(saved));
  assert.equal(await replaceKnowledge(candidate), 'changed');
  assert.equal(storage.has(BEFORE_RESTORE), false);
  const updated = await review(snapshot());
  saved.knowledgeRevision = 'peer';
  interleave = () => storage.set(STORAGE_KEY, JSON.stringify(saved));
  assert.equal(await replaceKnowledge(updated), 'changed');
  assert.deepEqual(JSON.parse(current()), saved);
  assert.equal(storage.has(BEFORE_RESTORE), false);
  const finalReview = await review(snapshot());
  storage.set(STORAGE_KEY, '{unreadable');
  assert.equal(await replaceKnowledge(finalReview), 'changed');
  assert.equal(current(), '{unreadable');
  assert.equal(storage.has(BEFORE_RESTORE), false);
});

test('restore and undo cover notes, database rows and cards, always rotating the revision', async () => {
  await captureKnowledgeItem('First', 'fleeting_note');
  await captureKnowledgeItem('Forward :: Reverse', 'anki_card');
  await captureKnowledgeItem('Discuss methods', 'kanban_task');
  const original = current();
  const saved = JSON.parse(original);
  const stored = await review(snapshot());
  assert.equal(await replaceKnowledge(stored), 'saved');
  assert.notEqual(JSON.parse(current()).knowledgeRevision, saved.knowledgeRevision);
  assert.equal(loadSuiteState().obsidian.notes.length, 0);
  assert.equal(storage.get(BEFORE_RESTORE), original);
  assert.equal(isSyncableSuiteKey(BEFORE_RESTORE), false);
  const replaced = current();
  assert.equal(await replaceKnowledge(await review()), 'saved');
  assert.equal(storage.get(BEFORE_RESTORE), replaced);
  const recovered = JSON.parse(current());
  assert.notEqual(recovered.knowledgeRevision, saved.knowledgeRevision);
  assert.equal(recovered.knowledgeReceipt, undefined);
  assert.equal(recovered.knowledgeRestoreId, recovered.knowledgeRevision);
  assert.notEqual(recovered.knowledgeRestoreId, JSON.parse(replaced).knowledgeRestoreId);
  const { knowledgeRestoreId, ...recoveredData } = recovered;
  assert.deepEqual({ ...recoveredData, knowledgeRevision: saved.knowledgeRevision }, saved);
  assert.equal(loadSuiteState().obsidian.notes.length, 1);
});

test('a recovery or destination quota error preserves the original and an earlier recovery copy', async () => {
  await captureKnowledgeItem('Keep me', 'fleeting_note');
  const saved = current();
  const older = snapshot();
  storage.set(BEFORE_RESTORE, older);
  const change = await review(snapshot());
  for (const key of [BEFORE_RESTORE, STORAGE_KEY]) {
    denied = key;
    assert.equal(await replaceKnowledge(change), key === BEFORE_RESTORE ? 'copy-failed' : 'failed');
    assert.equal(storage.get(BEFORE_RESTORE), older);
    assert.equal(current(), saved);
  }
  denied = '';
  storage.set(BEFORE_RESTORE, saved);
  assert.equal(await replaceKnowledge(change), 'changed');
  assert.equal(current(), saved);
  assert.equal(storage.get(BEFORE_RESTORE), saved);
});

test('malformed file sections and nested fields cannot replace any saved records', async () => {
  await captureKnowledgeItem('Retain', 'fleeting_note');
  await captureKnowledgeItem('Question :: Answer', 'anki_card');
  await captureKnowledgeItem('Record results', 'kanban_task');
  const before = current();
  const invalid = [
    (s: any) => { s.obsidian.notes = null; },
    (s: any) => { s.obsidian.notes.push(s.obsidian.notes[0]); },
    (s: any) => { s.obsidian.notes[0].frontmatter.tags = [42]; },
    (s: any) => { s.obsidian.canvases[0].nodes = [{ id: 'a' }]; },
    (s: any) => { s.obsidian.notes[0].bindings = [{}]; },
    (s: any) => { s.notion.databases[0].rows[0].checklist = [{ id: 'a', done: 'false' }]; },
    (s: any) => { s.notion.databases[0].rows[0].cells.title = {}; },
    (s: any) => { s.notion.databases[0].properties[0].type = 'invalid'; },
    (s: any) => { s.notion.databases[0].wipLimits = { status: { Idea: 'three' } }; },
    (s: any) => { s.anki.cards[0].front = null; },
    (s: any) => { s.anki.cardMeta[s.anki.cards[0].id].tags = null; },
    (s: any) => { delete s.anki.reviewHistoryByDay; },
    (s: any) => { s.anki = []; },
    (s: any) => { s.version = 2; },
    (s: any) => { s.notion.databases[0].id = '__proto__'; },
  ];
  for (const corrupt of invalid) {
    const file = JSON.parse(before);
    corrupt(file);
    assert.ok('error' in await reviewKnowledgeRestore(JSON.stringify(file)), String(corrupt));
  }
  assert.ok('error' in await reviewKnowledgeRestore('{broken'));
  assert.equal(await captureKnowledgeItem('Another task', 'kanban_task'), true);
  assert.deepEqual(JSON.parse(current()).obsidian.notes, JSON.parse(before).obsidian.notes);
  assert.equal(storage.has(BEFORE_RESTORE), false);
});

test('an unreadable saved collection cannot be exported or silently defaulted by an unrelated save', async () => {
  const bad = JSON.parse(snapshot());
  bad.obsidian.notes = null;
  storage.set(STORAGE_KEY, JSON.stringify(bad));
  assert.ok('error' in await confirmedKnowledge());
  assert.equal(await captureKnowledgeItem('Must refuse', 'kanban_task'), false);
  assert.equal(current(), JSON.stringify(bad));
});

function task(id: string): ResearchTodoItem {
  return { id, text: `Task ${id}`, priority: 'medium', done: false, milestone: '', dueDate: '',
    linkedCitekeys: [], createdAt: '2026-12-12' };
}
const rows = () => readNotionDatabase(RESEARCH_TODOS_DB_ID)!.rows;
async function preview() {
  const plan = await reviewRestoredSync();
  if (typeof plan === 'string') return assert.fail(plan);
  return plan;
}

test('R10 restoring an empty linked board preserves 52 tasks and an older removal across recovery and a queued peer sync', async () => {
  await runTodoSync({ enable: true });
  const empty = current();
  const hub = loadHomeHubState();
  const row = rowFromTodo(task('removed'), '2026-12-12');
  row.notesMd = 'Original memo';
  row.checklist = [{ id: 'step', text: 'Original step', done: false }];
  const copy = { id: row.id, title: 'Original', deletedOn: 'home' as const, row, removedAt: '2026-12-12' };
  hub.todoSync.tombstones.push(copy);
  hub.todos = Array.from({ length: 52 }, (_, i) => task(String(i)));
  assert.ok(saveHomeHubState(hub));
  await runTodoSync();
  assert.equal(rows().length, 52);
  const candidate = await review(empty);
  assert.equal(candidate.home.tasks, 52);
  assert.equal(candidate.home.copies, 1);
  let resume!: () => void;
  setTodoBoardLoaderForTests(() => new Promise((resolve) => { resume = () => resolve(board); }));
  const waiting = runTodoSync({ enable: true });
  assert.equal(await replaceKnowledge(candidate), 'saved');
  resume();
  await waiting;
  setTodoBoardLoaderForTests(async () => board);
  await runTodoSync();
  assert.deepEqual(rows(), []);
  assert.equal(loadHomeHubState().todoSync.enabled, false);
  assert.equal(loadHomeHubState().todoSync.restoreReview, true);
  assert.deepEqual(loadHomeHubState().todos, hub.todos);
  assert.deepEqual(loadHomeHubState().todoSync.tombstones, [copy]);
  const first = await preview();
  assert.equal(first.newOnBoard.length, 52);
  assert.equal(await replaceKnowledge(await review()), 'saved');
  assert.equal(await reviewRestoredSync(first), 'stale');
  assert.equal(rows().length, 52);
  assert.equal(await reviewRestoredSync(await preview()), 'ok');
  assert.deepEqual(loadHomeHubState().todos, hub.todos);
  assert.deepEqual(loadHomeHubState().todoSync.tombstones, [copy]);
  assert.equal(await restoreRemovedTodo(row.id), 'ok');
  assert.deepEqual(rows().find((item) => item.id === row.id), row);
});

test('R10 restore refuses an intervening Home edit and compensates rejected pause, destination and resume writes', async () => {
  await runTodoSync({ enable: true });
  const empty = current();
  const hub = loadHomeHubState();
  hub.todos.push(task('one'));
  assert.ok(saveHomeHubState(hub));
  await runTodoSync();
  const before = current();
  storage.set(BEFORE_RESTORE, snapshot());
  const old = storage.get(BEFORE_RESTORE);
  const candidate = await review(empty);
  const edited = JSON.parse(storage.get(HOME)!);
  edited.todos[0].text = 'A newer draft';
  interleave = () => storage.set(HOME, JSON.stringify(edited));
  assert.equal(await replaceKnowledge(candidate), 'changed');
  assert.equal(await replaceKnowledge(candidate), 'changed');
  const latest = await review(empty);
  for (denied of [HOME, STORAGE_KEY]) {
    assert.equal(await replaceKnowledge(latest), denied === HOME ? 'pause-failed' : 'failed');
    assert.equal(storage.get(HOME), JSON.stringify(edited));
    assert.equal(storage.get(BEFORE_RESTORE), old);
    assert.equal(current(), before);
  }
  denied = '';
  assert.equal(await replaceKnowledge(latest), 'saved');
  const paused = storage.get(HOME);
  for (denied of [STORAGE_KEY, HOME]) {
    assert.equal(await reviewRestoredSync(await preview()), 'failed');
    assert.equal(storage.get(HOME), paused);
    assert.deepEqual(rows(), []);
  }
  denied = '';
  const stale = await preview();
  const peer = loadHomeHubState();
  peer.todos.push(task('two'));
  assert.ok(saveHomeHubState(peer));
  assert.equal(await reviewRestoredSync(stale), 'stale');
  const earlier = await preview();
  await captureKnowledgeItem('A peer note', 'fleeting_note');
  assert.equal(await reviewRestoredSync(earlier), 'stale');
  assert.equal(await reviewRestoredSync(await preview()), 'ok');
  assert.equal(loadHomeHubState().todoSync.restoreReview, undefined);
  assert.deepEqual(rows().map((row) => row.cells.title), ['A newer draft', 'Task two']);
});

test('R10 merge choices preserve notes, retire matching removed IDs and keep different copies separately recoverable', async () => {
  await runTodoSync({ enable: true });
  const hub = loadHomeHubState();
  hub.todos = [task('one')];
  const old = rowFromTodo(task('other'), '2026-12-12');
  old.notesMd = 'Older full text';
  hub.todoSync.tombstones = [
    { id: 'revived', title: 'Former', todo: task('revived'), deletedOn: 'notion', removedAt: '2026-12-12' },
    { id: 'other', title: 'Older', row: old, deletedOn: 'home', removedAt: '2026-12-12' },
  ];
  assert.ok(saveHomeHubState(hub));
  await runTodoSync();
  const file = JSON.parse(current());
  const db = file.notion.databases.find((item: { id: string }) => item.id === RESEARCH_TODOS_DB_ID);
  db.rows[0].cells.title = 'Restored title';
  db.rows[0].cells.status = 'Done';
  db.rows[0].notesMd = 'Board note';
  db.rows.push(rowFromTodo(task('revived'), '2026-12-12'), { ...old, notesMd: 'Another version' });
  assert.equal(await replaceKnowledge(await review(JSON.stringify(file))), 'saved');
  const plan = await preview();
  assert.deepEqual(plan.newOnHome, ['Task revived', 'Task other']);
  assert.deepEqual(plan.differences.map((diff) => diff.field), ['title', 'status']);
  assert.equal(await reviewRestoredSync(plan, [true, false]), 'ok');
  const merged = loadHomeHubState();
  assert.equal(merged.todos[0].text, 'Restored title');
  assert.equal(rows()[0].notesMd, 'Board note');
  assert.equal(rows()[0].cells.status, 'To Do');
  assert.equal(merged.todoSync.tombstones.length, 1);
  const [separate] = merged.todoSync.tombstones;
  assert.notEqual(separate.id, old.id);
  assert.equal(separate.row?.notesMd, 'Older full text');
  assert.equal(await restoreRemovedTodo('revived'), 'missing');
  assert.equal(await restoreRemovedTodo(separate.id), 'ok');
  assert.equal(rows().find((row) => row.id === old.id)?.notesMd, 'Another version');
  assert.equal(rows().find((row) => row.id === separate.id)?.notesMd, 'Older full text');
});

test('Cram skips deleted cards from older profiles without losing queue order or undo safety', async () => {
  assert.ok(await captureKnowledgeItem('One :: Answer', 'anki_card'));
  assert.ok(await captureKnowledgeItem('Two :: Answer', 'anki_card'));
  const saved = JSON.parse(current());
  const [one, two] = saved.anki.cards.map((c: { id: string }) => c.id);
  saved.anki.cramActive = true;
  saved.anki.cramQueueIds = ['gone', two, 'also-gone', one];
  const old = JSON.stringify(saved);
  storage.set(STORAGE_KEY, old);
  invalidateKnowledgeSuiteCache();
  const shown = loadSuiteState();
  assert.deepEqual(shown.anki.cramQueueIds, [two, one]);
  assert.equal(current(), old);
  assert.equal(await rateStudyCard(shown, one, 3), 'changed');
  assert.equal(typeof await rateStudyCard(shown, two, 1), 'object');
  assert.deepEqual(JSON.parse(current()).anki.cramQueueIds, [one, two]);
  assert.equal(await undoRating(), 'saved');
  assert.deepEqual(JSON.parse(current()).anki.cramQueueIds, [two, one]);
  saved.anki.cramQueueIds = ['gone'];
  storage.set(STORAGE_KEY, JSON.stringify(saved));
  invalidateKnowledgeSuiteCache();
  assert.equal(loadSuiteState().anki.cramActive, false);
  assert.deepEqual(loadSuiteState().anki.cramQueueIds, []);
});

test('R10 a denied undo is retryable and restores absence of daily history and the original cram queue', async () => {
  assert.ok(await captureKnowledgeItem('Question :: Answer', 'anki_card'));
  const saved = JSON.parse(current());
  const id = saved.anki.cards[0].id;
  saved.anki.cramActive = true;
  saved.anki.cramQueueIds = [id];
  delete saved.anki.cardMeta[id];
  storage.set(STORAGE_KEY, JSON.stringify(saved));
  invalidateKnowledgeSuiteCache();
  assert.equal(typeof await rateStudyCard(loadSuiteState(), id, 3), 'object');
  const rated = current();
  denied = STORAGE_KEY;
  assert.equal(await undoRating(), 'failed');
  assert.equal(current(), rated);
  denied = '';
  assert.equal(await undoRating(), 'saved');
  assert.deepEqual(JSON.parse(current()).anki, saved.anki);
  assert.equal(await undoRating(), 'empty');
});

test('R10 undo refuses stale card, metadata, queue or day versions and clears on replacement and recovery', async () => {
  await captureKnowledgeItem('Question :: Answer', 'anki_card');
  const original = current();
  const id = JSON.parse(original).anki.cards[0].id;
  for (const edit of [
    (anki: any) => { anki.cards[0].front = 'A newer question'; },
    (anki: any) => { anki.cardMeta[id].flag = 'green'; },
    (anki: any) => { anki.cramQueueIds = [id]; },
    (anki: any) => { anki.reviewHistoryByDay[Object.keys(anki.reviewHistoryByDay)[0]]++; },
  ]) {
    assert.equal(typeof await rateStudyCard(loadSuiteState(), id, 3), 'object');
    const newer = JSON.parse(current());
    edit(newer.anki);
    storage.set(STORAGE_KEY, JSON.stringify(newer));
    assert.equal(await undoRating(), 'changed');
    assert.equal(current(), JSON.stringify(newer));
    assert.equal(await undoRating(), 'empty');
    assert.equal(await replaceKnowledge(await review(original)), 'saved');
  }
  const stale = loadSuiteState();
  assert.equal(typeof await rateStudyCard(stale, id, 3), 'object');
  const peerStack = [...ankiUi.ankiUndoStack];
  const rated = current();
  assert.equal(await replaceKnowledge(await review(original)), 'saved');
  assert.equal(await undoRating(), 'empty');
  assert.equal(await rateStudyCard(stale, id, 3), 'changed');
  assert.equal(typeof await rateStudyCard(loadSuiteState(), id, 3), 'object');
  assert.equal(await replaceKnowledge(await review()), 'saved');
  assert.equal(await undoRating(), 'empty');
  // A second window still holds an undo for precisely the same post-rating values.
  assert.deepEqual(JSON.parse(current()).anki, JSON.parse(rated).anki);
  ankiUi.ankiUndoStack.push(...peerStack);
  const restored = current();
  assert.equal(await undoRating(), 'changed');
  assert.equal(current(), restored);
});
