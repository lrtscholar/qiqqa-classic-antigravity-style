import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { captureKnowledgeItem } from '../../src/knowledge_actions';
import { appendToActiveVaultNote, createResearchNote } from '../../src/knowledge_legacy_bridge';
import { addClipClozeCards, appendClipsToNotionRow, appendClipsToVault } from '../../src/knowledge_clip_targets';
import { editKnowledgeRecord, knowledgeRevision } from '../../src/knowledge_store_lock';
import {
  STORAGE_KEY, failedNoteEdits, invalidateKnowledgeSuiteCache, loadSuiteState, retryNoteEdit,
  saveLiveNote, saveSuiteState, withKnowledgeWrite, persistSuiteView,
  commitFieldEdit, failedFieldEdits, hasPendingBoardEdit, openFieldEditor, openNoteEditor, stageFieldEdit, watchFieldRecovery,
  openBoardCellEditor, canCombineField,
} from '../../src/knowledge_state';
import type { PersistedKnowledgeSuitesState } from '../../src/knowledge_types';
import { resetLocalStoreForTests } from '../../src/local_store';

const storage = new Map<string, string>();
let denied = false;
let unreadable = false;

beforeEach(() => {
  resetLocalStoreForTests();
  invalidateKnowledgeSuiteCache();
  storage.clear();
  denied = unreadable = false;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem(key: string) {
        if (unreadable && key === STORAGE_KEY) throw new Error('read denied');
        return storage.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        if (denied && key === STORAGE_KEY) throw new DOMException('full', 'QuotaExceededError');
        storage.set(key, value);
      },
    },
  });
});

const capture = (body: string) => captureKnowledgeItem(body, 'fleeting_note');
const stored = (): PersistedKnowledgeSuitesState => JSON.parse(storage.get(STORAGE_KEY)!);

test('a view change is replayed against the current suite without erasing confirmed inserts', async () => {
  const board = loadSuiteState();
  board.activeSubSuite = 'notion';
  assert.equal(await persistSuiteView(board), true);
  const view = loadSuiteState();
  assert.equal(await capture('Confirmed from another window'), true);
  const inserted = stored().obsidian.notes[0];
  view.notion.databases[0].activeView = 'kanban';
  assert.equal(await persistSuiteView(view), true);
  assert.deepEqual(stored().obsidian.notes, [inserted]);
  assert.equal(stored().notion.databases[0].activeView, 'kanban');
  assert.equal(stored().knowledgeReceipt, undefined);
});

test('keyed lists retain unrelated edits and refuse stale deletes or concurrent changes to one field', async () => {
  assert.equal(await capture('Initial'), true);
  const view = loadSuiteState();
  const original = view.obsidian.notes[0];
  assert.equal(await capture('Newer insert'), true);
  original.pinned = true;
  assert.equal(await persistSuiteView(view), true);
  const snapshot = stored();
  assert.equal(snapshot.obsidian.notes.length, 2);
  assert.equal(snapshot.obsidian.notes.find((n) => n.id === original.id)?.pinned, true);
  const deletion = loadSuiteState();
  const editor = structuredClone(original);
  assert.equal(await withKnowledgeWrite(() => {
    const state = loadSuiteState();
    state.obsidian.notes.find((n) => n.id === editor.id)!.title = 'Another editor';
    return saveSuiteState(state);
  }, false), true);
  const confirmed = stored();
  original.title = 'Conflicting edit';
  assert.equal(await persistSuiteView(view), false);
  deletion.obsidian.notes = deletion.obsidian.notes.filter((n) => n.id !== editor.id);
  assert.equal(await persistSuiteView(deletion), false);
  assert.deepEqual(stored(), confirmed);
});

test('a denied view edit cannot leak through a later, unrelated UI action', async () => {
  assert.equal(await capture('Original title'), true);
  const view = loadSuiteState();
  const title = view.obsidian.notes[0].title;
  denied = true;
  view.obsidian.notes[0].title = 'Rejected';
  assert.equal(await persistSuiteView(view), false);
  denied = false;
  view.notion.databases[0].activeView = 'kanban';
  assert.equal(await persistSuiteView(view), true);
  assert.equal(stored().obsidian.notes[0].title, title);
  assert.equal(stored().notion.databases[0].activeView, 'kanban');
});

test('a synchronous writer cannot bypass the lock in a window', async () => {
  assert.equal(await capture('Keep'), true);
  const saved = stored();
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
    const view = loadSuiteState();
    view.obsidian.notes.length = 0;
    assert.equal(saveSuiteState(view), false);
    assert.equal(saveSuiteState(view, { publishAfterSave: true }), false);
    assert.deepEqual(stored(), saved);
  } finally {
    if (windowDescriptor) Object.defineProperty(globalThis, 'window', windowDescriptor);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('a cached view cannot replace a capture or an intervening raw citation change', async () => {
  const initial = loadSuiteState();
  assert.equal(await capture('First'), true);
  const first = knowledgeRevision();
  assert.ok(first);
  assert.equal(saveSuiteState(initial), false);
  const view = loadSuiteState();
  assert.equal(await editKnowledgeRecord('citation key', (raw) => {
    const rec = raw.obsidian as PersistedKnowledgeSuitesState['obsidian'];
    rec.notes[0].frontmatter.citekey = 'new-key';
    return true;
  }), true);
  assert.notEqual(knowledgeRevision(), first);
  assert.equal(saveSuiteState(view), false);
  assert.equal(await withKnowledgeWrite(() => createResearchNote('Study', 'Second', 'default', 'draft'), false), true);
  const notes = stored().obsidian.notes;
  assert.equal(notes.length, 2);
  assert.equal(notes[0].body, 'Second');
  assert.equal(notes[1].frontmatter.citekey, 'new-key');
  assert.deepEqual(loadSuiteState().obsidian.notes, notes);
});

test('every synchronous suite mutation advances its revision and keeps the last serialized receipt', async () => {
  assert.equal(await capture('Keep this paper'), true);
  const first = loadSuiteState();
  const original = first.knowledgeRevision;
  let revision = original;
  const changes = [
    (s: PersistedKnowledgeSuitesState) => { s.anki.decks.push('New material'); },
    (s: PersistedKnowledgeSuitesState) => { s.notion.databases[0].name = 'Studies'; },
    (s: PersistedKnowledgeSuitesState) => { s.obsidian.canvases[0].title = 'Unrelated diagram'; },
  ];
  for (const update of changes) {
    invalidateKnowledgeSuiteCache();
    const next = loadSuiteState();
    update(next);
    assert.equal(saveSuiteState(next), true);
    assert.notEqual(knowledgeRevision(), revision);
    revision = knowledgeRevision();
    assert.equal(stored().knowledgeReceipt, original);
  }
  const visible = first.obsidian.notes[0];
  assert.equal(await saveLiveNote(first, visible, { ...visible, body: 'A clearer claim' }, 'A clearer claim', false), true);
  assert.equal(first.knowledgeRevision, original);
  assert.equal(stored().knowledgeReceipt, undefined);
  first.obsidian.workspaceMode = 'split';
  assert.equal(saveSuiteState(first), false);
  assert.equal(saveSuiteState(first, { publishAfterSave: true }), false);
  const current = stored();
  assert.ok(current.anki.decks.includes('New material'));
  assert.equal(current.notion.databases[0].name, 'Studies');
  assert.equal(current.obsidian.canvases[0].title, 'Unrelated diagram');
  assert.equal(current.obsidian.notes[0].body, 'A clearer claim');
});

test('an older writer that did not advance its revision still cannot be overwritten by an editor snapshot', async () => {
  assert.equal(await capture('Original'), true);
  const editor = loadSuiteState();
  const note = editor.obsidian.notes[0];
  const update = stored();
  update.obsidian.notes.unshift({ ...note, id: 'imported', body: 'From a regular file import' });
  update.notion.databases[0].description = 'Different analysis';
  storage.set(STORAGE_KEY, JSON.stringify(update));
  assert.equal(saveSuiteState(editor), false);
  assert.equal(await saveLiveNote(editor, note, { ...note, body: 'Revision' }, 'Revision', false), true);
  assert.equal(saveSuiteState(editor), false);
  assert.deepEqual(stored().obsidian.notes.map((n) => n.body), ['From a regular file import', 'Revision']);
  assert.equal(stored().notion.databases[0].description, 'Different analysis');
});

test('a rejected whole-view mutation cannot leak into another suite through its cache or stale controls', async () => {
  assert.equal(await capture('Do not remove'), true);
  const before = storage.get(STORAGE_KEY);
  const failed = loadSuiteState();
  failed.obsidian.notes = [];
  denied = true;
  assert.equal(saveSuiteState(failed), false);
  denied = false;
  failed.activeSubSuite = 'anki';
  assert.equal(saveSuiteState(failed), false);
  assert.equal(storage.get(STORAGE_KEY), before);
  const next = loadSuiteState();
  assert.equal(next.obsidian.notes.length, 1);
  next.anki.decks.push('Test');
  assert.equal(saveSuiteState(next), true);
  assert.equal(stored().obsidian.notes.length, 1);
  assert.equal(stored().anki.decks.at(-1), 'Test');
  assert.equal(await editKnowledgeRecord('citation key', (raw) => {
    const rec = raw.obsidian as PersistedKnowledgeSuitesState['obsidian'];
    rec.notes[0].frontmatter.citekey = 'a-new-key';
    return true;
  }), true);
  assert.equal(stored().knowledgeReceipt, undefined);
  assert.equal(saveSuiteState(next), false);
});

test('a change during serialization wins over a whole-view write', async () => {
  assert.equal(await capture('Original'), true);
  const old = loadSuiteState();
  const next = stored();
  next.anki.decks.push('Committed during serialization');
  const title = 'Local change';
  Object.defineProperty(old.obsidian.canvases[0], 'title', { enumerable: true, get() {
    storage.set(STORAGE_KEY, JSON.stringify(next));
    return title;
  } });
  assert.equal(saveSuiteState(old), false);
  assert.equal(stored().anki.decks.at(-1), 'Committed during serialization');
  assert.notEqual(stored().obsidian.canvases[0].title, title);
});

test('only confirmed inserts advance the receipt or replace a working cache', async () => {
  assert.equal(await capture('saved'), true);
  const prior = loadSuiteState();
  const before = storage.get(STORAGE_KEY);
  denied = true;
  assert.equal(await capture('denied'), false);
  assert.equal(await withKnowledgeWrite(() => createResearchNote('test', 'denied'), false), false);
  assert.equal(await editKnowledgeRecord('rename', (raw) => { raw.example = 'changed'; return true; }), false);
  assert.equal(storage.get(STORAGE_KEY), before);
  assert.equal(loadSuiteState(), prior);
  assert.equal(loadSuiteState().obsidian.notes.length, 1);
  denied = false;
  assert.equal(await capture('saved too'), true);
  assert.equal(stored().obsidian.notes.length, 2);
  assert.notEqual(knowledgeRevision(), prior.knowledgeRevision);
});

test('a read failure or malformed existing record cannot be replaced by defaults during an insert', async () => {
  storage.set(STORAGE_KEY, '{incomplete');
  assert.equal(await capture('denied'), false);
  assert.equal(storage.get(STORAGE_KEY), '{incomplete');
  unreadable = true;
  assert.equal(await capture('still denied'), false);
  assert.equal(storage.get(STORAGE_KEY), '{incomplete');
});

test('retrying a failed Markdown edit updates its original note alongside a later capture', async () => {
  assert.equal(await capture('First'), true);
  const view = loadSuiteState();
  const active = view.obsidian.notes[0];
  denied = true;
  const next = { ...active, body: 'My edit' };
  assert.equal(await saveLiveNote(view, active, next, next.body, false), false);
  assert.equal(failedNoteEdits()[0].text, 'My edit');
  assert.notEqual(active.body, 'My edit');
  denied = false;
  assert.equal(await capture('Second'), true);
  assert.equal(await retryNoteEdit(active.id, false), true);
  const { notes, activeNoteId } = stored().obsidian;
  assert.equal(notes.length, 2);
  assert.equal(notes[0].id, activeNoteId);
  assert.equal(notes[1].body, 'My edit');
  assert.equal(saveSuiteState(view), false);
  assert.deepEqual(failedNoteEdits(), []);
});

test('a competing YAML edit stays recoverable without changing another window’s version', async () => {
  assert.equal(await capture('First'), true);
  const view = loadSuiteState();
  const active = view.obsidian.notes[0];
  const draft = { ...active, title: 'My title', body: 'My edit', nativeId: 'original-native' };
  const remote = stored();
  remote.obsidian.notes[0].title = 'Title from another window';
  storage.set(STORAGE_KEY, JSON.stringify(remote));
  assert.equal(await saveLiveNote(view, active, draft, 'Raw YAML draft', true), false);
  assert.equal(failedNoteEdits()[0].status, 'conflict');
  assert.equal(await retryNoteEdit(active.id, false), false);
  assert.equal(await retryNoteEdit(active.id, true), true);
  assert.equal(await retryNoteEdit(active.id, true), false);
  const { notes } = stored().obsidian;
  assert.deepEqual(notes.map((note) => note.title), ['My title (recovered)', 'Title from another window']);
  assert.equal(notes[0].body, 'My edit');
  assert.equal(notes[0].nativeId, undefined);
  assert.notEqual(notes[0].id, active.id);
  assert.deepEqual(failedNoteEdits(), []);
});

test('a remounted note reuses the failed text and checks the actual base after a remote update', async () => {
  assert.equal(await capture('Original'), true);
  const original = loadSuiteState();
  const note = original.obsidian.notes[0];
  const { editor } = openNoteEditor(original, note, false);
  denied = true;
  assert.equal(await saveLiveNote(original, note, { ...note, body: 'Draft' }, 'Draft', false, editor), false);
  const changed = stored();
  const remote = changed.obsidian.notes[0];
  remote.body = 'Their draft';
  storage.set(STORAGE_KEY, JSON.stringify(changed));
  denied = false;
  invalidateKnowledgeSuiteCache();
  const fresh = loadSuiteState();
  const remount = openNoteEditor(fresh, fresh.obsidian.notes[0], false);
  assert.equal(remount.pending?.text, 'Draft');
  assert.equal(remount.editor, editor);
  assert.equal(await saveLiveNote(fresh, remote, { ...note, body: 'Draft!' }, 'Draft!', false, remount.editor), false);
  assert.equal(failedNoteEdits()[0].status, 'conflict');
  assert.equal(stored().obsidian.notes[0].body, 'Their draft');
  assert.equal(await retryNoteEdit(remote.id, true), true);
  assert.deepEqual(stored().obsidian.notes.map((n) => n.body), ['Draft!', 'Their draft']);
});

for (const field of ['memo', 'title'] as const) {
  test(`the board ${field} writer verifies reviewed text before accepting or combining versions`, async () => {
    assert.equal(await captureKnowledgeItem('Original', 'kanban_task'), true);
    const db = stored().notion.databases[0];
    const row = db.rows[0];
    const read = () => {
      const current = stored().notion.databases[0].rows[0];
      return field === 'memo' ? current.notesMd : String(current.cells.title);
    };
    const { editor: mine } = openFieldEditor(db.id, row.id, field, read());
    const { editor: other } = openFieldEditor(db.id, row.id, field, read());
    assert.equal(await commitFieldEdit(stageFieldEdit(other, 'Their first draft')), true);
    const edit = stageFieldEdit(mine, 'My draft');
    assert.equal(await commitFieldEdit(edit), false);
    assert.equal(edit.reviewed, 'Their first draft');
    const latest = stored();
    const changed = latest.notion.databases[0].rows[0];
    if (field === 'memo') changed.notesMd = 'Third';
    else changed.cells.title = 'Third';
    storage.set(STORAGE_KEY, JSON.stringify(latest));
    assert.equal(await commitFieldEdit(edit, 'saved'), false);
    assert.equal(edit.reviewed, 'Third');
    assert.equal(read(), 'Third');
    denied = true;
    assert.equal(await commitFieldEdit(edit, 'both'), false);
    assert.equal(read(), 'Third');
    assert.equal(hasPendingBoardEdit(db.id, row.id), true);
    denied = false;
    assert.equal(await commitFieldEdit(edit, 'both'), true);
    assert.equal(read(), field === 'memo' ? 'Third\n\nMy draft' : 'Third · My draft');
    assert.equal(hasPendingBoardEdit(db.id, row.id), false);
    assert.equal(await commitFieldEdit(edit, 'both'), false);
  });
}

test('note title edits preserve a concurrent body and cannot replace a new title silently', async () => {
  assert.equal(await capture('A note'), true);
  const original = stored().obsidian.notes[0];
  const a = openFieldEditor(null, original.id, 'title', original.title).editor;
  const b = openFieldEditor(null, original.id, 'title', original.title).editor;
  const fresh = stored();
  fresh.obsidian.notes[0].body = 'From another editor';
  storage.set(STORAGE_KEY, JSON.stringify(fresh));
  assert.equal(await commitFieldEdit(stageFieldEdit(a, 'First title')), true);
  const competing = stageFieldEdit(b, 'Second title');
  assert.equal(await commitFieldEdit(competing), false);
  assert.equal(competing.reviewed, 'First title');
  assert.equal(await commitFieldEdit(competing, 'mine'), true);
  assert.equal(stored().obsidian.notes[0].title, 'Second title');
  assert.equal(stored().obsidian.notes[0].body, 'From another editor');
});

test('a detached drawer keeps its draft and cannot recreate an externally deleted row', async () => {
  assert.equal(await captureKnowledgeItem('Original', 'kanban_task'), true);
  const db = stored().notion.databases[0];
  const row = db.rows[0];
  const { editor } = openFieldEditor(db.id, row.id, 'memo', row.notesMd);
  const edit = stageFieldEdit(editor, 'Unfinished');
  watchFieldRecovery(() => {});
  assert.equal(failedFieldEdits()[0].text, 'Unfinished');
  const changed = stored();
  changed.notion.databases[0].rows = [];
  storage.set(STORAGE_KEY, JSON.stringify(changed));
  assert.equal(await commitFieldEdit(edit), false);
  assert.equal(edit.status, 'removed');
  assert.equal(await appendClipsToNotionRow(db.id, row.id, 'clip', 'No replacement'), null);
  assert.equal(stored().notion.databases[0].rows.length, 0);
  assert.equal(await commitFieldEdit(edit, 'discard'), true);
  assert.deepEqual(failedFieldEdits(), []);
});

test('failed quote, clipboard memo, card and note transfers leave the store and cache unchanged', async () => {
  assert.equal(await capture('Keep this note'), true);
  const db = stored().notion.databases[0];
  const before = storage.get(STORAGE_KEY);
  const live = loadSuiteState();
  const cards = [{ text: 'Use a counterfactual.', contentType: 'quote', docId: 'doc', page: 2, citekey: 'key' }];
  denied = true;
  assert.equal(await appendToActiveVaultNote('quote', 'Quotes'), null);
  assert.equal(await appendClipsToNotionRow(db.id, null, 'memo', 'Test'), null);
  assert.equal(await addClipClozeCards(cards), null);
  assert.equal(await appendClipsToVault('clip', [], 1), null);
  assert.equal(storage.get(STORAGE_KEY), before);
  assert.equal(loadSuiteState(), live);
  assert.equal(JSON.stringify(live), before);
  denied = false;
  assert.equal(await capture('Independent save'), true);
  assert.equal(stored().obsidian.notes.length, 2);
  assert.equal(stored().notion.databases[0].rows.length, 0);
  assert.equal(stored().anki.cards.length, 0);
  assert.deepEqual(await addClipClozeCards(cards), { count: 1, deck: 'Clipboard::key' });
  assert.equal(stored().anki.cards.length, 1);
  assert.ok(stored().anki.decks.includes('Clipboard::key'));
});

test('a toolbar task names its displayed database and never falls back when it disappears', async () => {
  assert.equal(await capture('Initial'), true);
  const s = stored();
  const [original, next] = s.notion.databases;
  s.notion.activeDbId = next.id;
  storage.set(STORAGE_KEY, JSON.stringify(s));
  assert.equal(await captureKnowledgeItem('Original board', 'kanban_task', undefined, original.id), true);
  assert.equal(stored().notion.databases[0].rows[0].cells.title, 'Original board');
  s.notion.databases.shift();
  storage.set(STORAGE_KEY, JSON.stringify(s));
  assert.equal(await captureKnowledgeItem('Missing', 'kanban_task', undefined, original.id), false);
  assert.equal(stored().notion.databases[0].rows.length, 0);
  assert.equal(await captureKnowledgeItem('Explicit choice', 'kanban_task', undefined, next.id), true);
  assert.equal(stored().notion.databases[0].rows[0].cells.title, 'Explicit choice');
});

test('a board field compares typed versions, carries tags through remount and detects a removed property', async () => {
  assert.equal(await captureKnowledgeItem('Original', 'kanban_task'), true);
  const changed = stored();
  const db = changed.notion.databases[0];
  const row = db.rows[0];
  const tags = openBoardCellEditor(db, row, 'tags')!;
  const check = openBoardCellEditor(db, row, 'camera_ready')!;
  const venue = openBoardCellEditor(db, row, 'venue')!;
  row.cells.tags = ['Review', 'Methods'];
  row.cells.camera_ready = false;
  db.properties = db.properties.filter((p) => p.id !== 'venue');
  storage.set(STORAGE_KEY, JSON.stringify(changed));
  const mine = stageFieldEdit(tags.editor, 'Methods, Theory');
  assert.equal(await commitFieldEdit(mine), false);
  assert.equal(openBoardCellEditor(db, row, 'tags')!.draft, 'Methods, Theory');
  assert.equal(mine.reviewed, 'Review, Methods');
  assert.equal(await commitFieldEdit(mine, 'both'), true);
  const toggle = stageFieldEdit(check.editor, 'true');
  assert.equal(await commitFieldEdit(toggle), false);
  assert.equal(toggle.reviewed, 'false');
  assert.equal(canCombineField(check.editor), false);
  assert.equal(await commitFieldEdit(toggle, 'both'), false);
  assert.equal(await commitFieldEdit(toggle, 'mine'), true);
  const gone = stageFieldEdit(venue.editor, 'Preserve the original submission outlet');
  assert.equal(await commitFieldEdit(gone), false);
  assert.equal(gone.status, 'removed');
  assert.equal(await commitFieldEdit(gone, 'discard'), true);
  const cells = stored().notion.databases[0].rows[0].cells;
  assert.equal(cells.camera_ready, true);
  assert.equal(cells.venue, undefined);
  assert.deepEqual(cells.tags, ['Review', 'Methods', 'Theory']);
});

test('board cell retry rechecks the current work-in-progress limit under the lock', async () => {
  for (const text of ['First', 'Second']) assert.equal(await captureKnowledgeItem(text, 'kanban_task'), true);
  const state = stored();
  const db = state.notion.databases[0];
  const { editor } = openBoardCellEditor(db, db.rows[0], 'status')!;
  db.wipLimits = { status: { Drafting: 1 } };
  db.rows[1].cells.status = 'Drafting';
  storage.set(STORAGE_KEY, JSON.stringify(state));
  const edit = stageFieldEdit(editor, 'Drafting');
  assert.equal(await commitFieldEdit(edit), false);
  assert.equal(edit.status, 'blocked');
  assert.match(edit.blocked!, /limit of 1/);
  assert.notEqual(stored().notion.databases[0].rows[0].cells.status, 'Drafting');
  db.rows[1].cells.status = 'Submitted';
  storage.set(STORAGE_KEY, JSON.stringify(state));
  denied = true;
  assert.equal(await commitFieldEdit(edit), false);
  assert.equal(edit.status, 'unsaved');
  denied = false;
  assert.equal(await commitFieldEdit(edit), true);
  assert.equal(stored().notion.databases[0].rows[0].cells.status, 'Drafting');
  assert.deepEqual(failedFieldEdits(), []);
});
