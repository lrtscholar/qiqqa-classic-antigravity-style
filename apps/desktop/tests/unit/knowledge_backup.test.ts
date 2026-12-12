import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { captureKnowledgeItem } from '../../src/knowledge_actions';
import { BEFORE_RESTORE, confirmedKnowledge, replaceKnowledge, reviewKnowledgeRestore } from '../../src/knowledge_backup';
import { parseKnowledgeSnapshot } from '../../src/knowledge_snapshot';
import { invalidateKnowledgeSuiteCache, loadSuiteState, STORAGE_KEY } from '../../src/knowledge_state';
import { createDefaultState } from '../../src/knowledge_seed';
import { resetLocalStoreForTests } from '../../src/local_store';
import { isSyncableSuiteKey } from '../../src/studio_vault_core';

const storage = new Map<string, string>();
let denied = '';
let interleave: (() => void) | undefined;

beforeEach(() => {
  resetLocalStoreForTests();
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
  assert.deepEqual({ ...recovered, knowledgeRevision: saved.knowledgeRevision }, saved);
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
