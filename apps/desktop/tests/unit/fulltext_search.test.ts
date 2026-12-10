import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { cancelFullTextSearch, fullTextResultFor, requestFullTextSearch } from '../../src/fulltext_search';
import type { IndexSearchHit } from '../../src/quick_search_core';

test('Everything searches and publishes only the active library for an identical query', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = new Map<string, (hits: IndexSearchHit[]) => void>();
  const queries: string[] = [];
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      __TAURI_INTERNALS__: {
        invoke: (cmd: string, { libraryId, query }: { libraryId: string; query: string }) => {
          assert.equal(cmd, 'search_library_hybrid');
          assert.equal(query, '+soil');
          queries.push(libraryId);
          return new Promise<IndexSearchHit[]>((resolve) => pending.set(libraryId, resolve));
        },
      },
    },
  });
  t.after(() => {
    cancelFullTextSearch();
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });

  const updates: string[] = [];
  const request = (id: string) => requestFullTextSearch('soil', id, () => updates.push(id));
  const finish = async (id: string) => {
    const resolve = pending.get(id);
    assert.ok(resolve, id);
    resolve([{ chunk_id: id + ':p2', doc_id: id, title: id, location: 'page:2', snippet_html: '<b>soil</b>', score: 1 }]);
    await setImmediate();
  };

  request('library-a');
  t.mock.timers.tick(300);
  request('library-a'); // Repeated paints do not postpone the same pending request.
  t.mock.timers.tick(20);
  assert.deepEqual(queries, ['library-a']);
  await finish('library-a');
  assert.deepEqual([...fullTextResultFor(' soil ', 'library-a')!.hits.keys()], ['library-a']);
  request('library-a');
  t.mock.timers.tick(320);
  assert.deepEqual(queries, ['library-a']);

  request('library-b');
  assert.equal(fullTextResultFor('soil', 'library-a'), null);
  assert.equal(fullTextResultFor('soil', 'library-b')?.status, 'searching');
  assert.equal(fullTextResultFor('soil', 'library-b')?.hits.size, 0);
  t.mock.timers.tick(320);
  request('library-c');
  t.mock.timers.tick(320);
  await finish('library-c');
  await finish('library-b'); // The late IPC reply must not overwrite the new library.
  assert.deepEqual(queries, ['library-a', 'library-b', 'library-c']);
  assert.deepEqual(updates, ['library-a', 'library-c']);
  assert.deepEqual([...fullTextResultFor('soil', 'library-c')!.hits.keys()], ['library-c']);
  assert.equal(fullTextResultFor('soil', 'library-b'), null);
  cancelFullTextSearch();
  assert.equal(fullTextResultFor('soil', 'library-c'), null);
});
