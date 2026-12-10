import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { cancelFullTextSearch, fullTextResultFor, requestFullTextSearch, withFullTextDocuments } from '../../src/fulltext_search';
import type { DocRecord, NativeBootstrapPayload } from '../../src/bridge';
import type { IndexSearchHit } from '../../src/quick_search_core';

test('Everything searches and publishes only the active library for an identical query', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  type Reply = [IndexSearchHit[], NativeBootstrapPayload['documents']];
  const pending = new Map<string, (reply: Reply) => void>();
  const queries: string[] = [];
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      __TAURI_INTERNALS__: {
        invoke: (cmd: string, { libraryId, query }: { libraryId: string; query: string }) => {
          assert.equal(cmd, 'search_library_fulltext');
          assert.equal(query, '+soil');
          queries.push(libraryId);
          return new Promise<Reply>((resolve) => pending.set(libraryId, resolve));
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
    const hit: IndexSearchHit = { chunk_id: id + ':p2', doc_id: id, title: id, location: 'page:2', snippet_html: '<b>soil</b>', score: 1 };
    const document = {
      id, library_id: id, doc_kind: 'pdf', content_blake3: null, page_or_spine_cnt: 2,
      title: id, authors_display: 'Kim, S.', year: 2024, venue: 'Journal', doi: null, arxiv_id: null,
      citekey: id, abstract_text: '', reading_stage: 'Unread', rating: 0, is_favourite: false,
    } as const;
    resolve([
      [hit, { ...hit, doc_id: 'foreign', chunk_id: 'foreign:p2' }],
      [
        { document, tags: [['Soil', 'manual', 1], ['Field notes', 'auto', 1]] },
        { document: { ...document, id: 'foreign', library_id: 'another-library' }, tags: [] },
      ],
    ]);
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
  const result = fullTextResultFor('soil', 'library-c');
  assert.deepEqual([...result!.hits.keys()], ['library-c']);
  assert.equal(result?.hits.get('library-c')?.page, 2);
  assert.equal(fullTextResultFor('soil', 'library-b'), null);
  assert.deepEqual(result?.documents?.get('library-c')?.tags, ['Soil']);
  assert.deepEqual(result?.documents?.get('library-c')?.auto_tags, ['Field notes']);

  const bootstrap = Array.from({ length: 500 }, (_, n) => ({ id: `first-${n}` }) as DocRecord);
  const docs = withFullTextDocuments(bootstrap, result);
  assert.equal(docs.length, 501);
  assert.equal(docs[500].id, 'library-c');
  const inMemory = { ...docs[500], title: 'New in-memory title' };
  assert.equal(withFullTextDocuments([inMemory], result)[0], inMemory);
  cancelFullTextSearch();
  assert.equal(fullTextResultFor('soil', 'library-c'), null);
});
