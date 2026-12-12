import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { captureKnowledgeItem } from '../../src/knowledge_actions';
import { createResearchNote } from '../../src/knowledge_legacy_bridge';
import { editKnowledgeRecord, knowledgeRevision } from '../../src/knowledge_store_lock';
import {
  STORAGE_KEY, failedNoteEdits, invalidateKnowledgeSuiteCache, loadSuiteState, retryNoteEdit,
  saveLiveNote, saveSuiteState, withKnowledgeWrite,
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
