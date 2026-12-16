import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  isLocalStoreLocked,
  loadLocalJson,
  onLocalStoreChange,
  onLocalStoreProblem,
  preserveUnreadable,
  readLocal,
  removeLocal,
  resetLocalStoreForTests,
  saveLocal,
  saveLocalJson,
  tryWriteLocal,
} from '../../src/local_store';

function memoryStorage(opts: { failWrites?: boolean } = {}) {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (opts.failWrites) {
        const err = new Error('quota');
        err.name = 'QuotaExceededError';
        throw err;
      }
      data.set(k, v);
    },
  };
}

beforeEach(() => resetLocalStoreForTests());

test('a successful save stores the text and raises nothing', () => {
  const store = memoryStorage();
  const messages: string[] = [];
  onLocalStoreProblem((m) => messages.push(m));
  assert.equal(saveLocalJson('k', { a: 1 }, 'the notes', store), true);
  assert.equal(store.data.get('k'), '{"a":1}');
  assert.deepEqual(messages, []);
});

test('a failed save returns false and tells the user in plain words', () => {
  const messages: string[] = [];
  onLocalStoreProblem((m) => messages.push(m));
  assert.equal(saveLocal('k', 'v', 'the notes', memoryStorage({ failWrites: true })), false);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /^Could not save the notes: the storage area is full\./);
});

test('problems raised before a listener exists are delivered when it registers', () => {
  saveLocal('k', 'v', 'the notes', null);
  const messages: string[] = [];
  onLocalStoreProblem((m) => messages.push(m));
  assert.deepEqual(messages, ['Could not save the notes: this window has no local storage']);
});

test('unreadable data is copied to a recovery key before anything can overwrite it', () => {
  const store = memoryStorage();
  store.data.set('suite', '{broken');
  const messages: string[] = [];
  onLocalStoreProblem((m) => messages.push(m));
  const kept = preserveUnreadable('suite', 'suite data', store, 42);
  assert.deepEqual(kept, { recoveryKey: 'suite__unreadable_42', locked: false });
  assert.equal(store.data.get('suite__unreadable_42'), '{broken');
  assert.match(messages[0], /suite__unreadable_42/);
  // The key is not locked, so the next save may replace the unreadable original.
  assert.equal(saveLocal('suite', '{}', 'suite data', store), true);
});

test('when the recovery copy fails, the key is locked and the stored data stays untouched', () => {
  const store = memoryStorage();
  store.data.set('suite', '{broken');
  const failing = { getItem: store.getItem, setItem: () => { throw new Error('quota'); } };
  const messages: string[] = [];
  onLocalStoreProblem((m) => messages.push(m));
  const kept = preserveUnreadable('suite', 'suite data', failing, 42);
  assert.deepEqual(kept, { recoveryKey: null, locked: true });
  // Even a storage that now accepts writes must not receive the samples over the user's data.
  assert.equal(saveLocalJson('suite', { sample: true }, 'suite data', store), false);
  assert.equal(store.data.get('suite'), '{broken');
  assert.match(messages[0], /left untouched/);
  assert.match(messages[1], /^Did not save suite data:/);
});

test('nothing stored means nothing to preserve and no lock', () => {
  assert.deepEqual(preserveUnreadable('none', 'x', memoryStorage()), { recoveryKey: null, locked: false });
  assert.equal(saveLocal('none', 'v', 'x', memoryStorage()), true);
});

test('a one-shot read failure locks writes and removal without treating the key as empty', () => {
  const store = memoryStorage();
  const raw = '{"note":"preserve every byte"}';
  store.data.set('draft', raw);
  let reads = 0;
  const intermittent = {
    ...store,
    getItem(key: string) {
      if (++reads === 1) throw new Error('read temporarily denied');
      return store.getItem(key);
    },
    removeItem(key: string) { store.data.delete(key); },
  };
  const messages: string[] = [];
  onLocalStoreProblem((message) => messages.push(message));
  const value = loadLocalJson('draft', 'scratchpad', () => 'loaded', () => 'fallback', intermittent);
  assert.equal(value, 'fallback');
  assert.equal(reads, 1);
  assert.equal(isLocalStoreLocked('draft'), true);
  assert.equal(readLocal('draft', intermittent), raw);
  assert.equal(saveLocal('draft', 'overwrite', 'scratchpad', intermittent), false);
  assert.equal(tryWriteLocal('draft', 'overwrite', intermittent), false);
  assert.equal(removeLocal('draft', 'scratchpad', intermittent), false);
  assert.deepEqual([...store.data], [['draft', raw]]);
  assert.match(messages[0], /read temporarily denied/);
  assert.equal(readLocal('empty', intermittent), null);
  assert.equal(isLocalStoreLocked('empty'), false);
});

test('tryWriteLocal fails quietly so a caller can trim and retry', () => {
  const messages: string[] = [];
  onLocalStoreProblem((m) => messages.push(m));
  assert.equal(tryWriteLocal('cache', 'big', memoryStorage({ failWrites: true })), false);
  assert.equal(tryWriteLocal('cache', 'small', memoryStorage()), true);
  assert.deepEqual(messages, []);
});

test('silently dropped writes, removals and recovery copies never acknowledge success', () => {
  const store = memoryStorage();
  store.data.set('note', 'before');
  const dropped = { ...store, setItem() {}, removeItem() {} };
  const changes: string[] = [];
  const messages: string[] = [];
  onLocalStoreChange((key) => changes.push(key));
  onLocalStoreProblem((message) => messages.push(message));
  assert.equal(saveLocal('note', 'after', 'note', dropped), false);
  assert.equal(tryWriteLocal('pending', 'remember', dropped), false);
  assert.equal(removeLocal('note', 'note', dropped), false);
  assert.equal(removeLocal('note', 'note', null), false);
  assert.deepEqual(preserveUnreadable('note', 'note', dropped), { recoveryKey: null, locked: true });
  assert.equal(saveLocal('note', 'replacement', 'note', store), false);
  assert.equal(store.getItem('note'), 'before');
  assert.deepEqual(changes, []);
  assert.match(messages[0], /verify the saved value/);
  assert.equal(messages.length, 5);
});
