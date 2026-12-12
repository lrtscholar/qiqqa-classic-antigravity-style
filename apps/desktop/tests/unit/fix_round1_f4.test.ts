import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { DocRecord, NoteRecord } from '../../src/bridge';
import { boxImportHash, highlightImportHash, mergeImported, noteImportHash, stableHash } from '../../src/import_merge_core';
import { API_NOTES_FOLDER, apiNoteFor, notesLinkedTo } from '../../src/local_api_core';
import { indexQueryForDoc, quickSearchPlaceholder, staleIndexKeys, toFullTextIndexQuery } from '../../src/quick_search_core';

function doc(over: Partial<DocRecord>): DocRecord {
  return { id: 'd', title: 'A paper', citekey: '', ...over } as unknown as DocRecord;
}

test('stable hashes ignore key order and see every value', () => {
  assert.equal(stableHash({ a: 1, b: [1, { y: 2, x: 1 }] }), stableHash({ b: [1, { x: 1, y: 2 }], a: 1 }));
  assert.notEqual(stableHash({ a: 1 }), stableHash({ a: 2 }));
  assert.equal(stableHash('x').length, 16);
  assert.notEqual(highlightImportHash({ text: 't', comment: '', color: '#fff', tags: [] }), highlightImportHash({ text: 't', comment: 'c', color: '#fff', tags: [] }));
  assert.notEqual(
    boxImportHash({ text: 't', color: '#fff', tags: [], page: 1, left: 0, top: 0, width: 1, height: 1 }),
    boxImportHash({ text: 't', color: '#fff', tags: [], page: 1, left: 0.5, top: 0, width: 1, height: 1 })
  );
});

test('a re-import replaces only what Folio left alone', () => {
  const imported = { title: 'Note', folder: 'Zotero', body: 'v1', frontmatter: { tags: ['zotero'] } };
  const h = noteImportHash(imported);
  const zoteroV2 = { ...imported, body: 'v2' };
  assert.equal(mergeImported(undefined, undefined, zoteroV2, noteImportHash), 'added');
  assert.equal(mergeImported(imported, h, zoteroV2, noteImportHash), 'updated');
  assert.equal(mergeImported({ ...imported, body: 'mine' }, h, zoteroV2, noteImportHash), 'conflict');
  assert.equal(mergeImported({ ...imported, folder: 'Moved' }, h, zoteroV2, noteImportHash), 'conflict', 'moving a note counts as an edit');
  assert.equal(mergeImported(zoteroV2, h, zoteroV2, noteImportHash), 'unchanged');
  assert.equal(mergeImported(imported, undefined, zoteroV2, noteImportHash), 'conflict', 'no stored hash: never overwrite');
});

test('notes added through the API are linked to their item by docId, not only by citekey', () => {
  const d = doc({ id: 'doc-1', title: 'Soil carbon', citekey: '' });
  const n = apiNoteFor(d, '## Note\n\nText', 'note-1', '2026-01-01T00:00:00Z');
  assert.equal(n.folder, API_NOTES_FOLDER);
  assert.equal(n.frontmatter.docId, 'doc-1');
  assert.equal(n.frontmatter.citekey, '');
  const notes: NoteRecord[] = [
    { id: 'note-1', title: n.title, markdown_cache: n.body, doc_id: 'doc-1' },
    { id: 'note-2', title: 'Cites', markdown_cache: 'see @lee2021', doc_id: undefined },
    { id: 'note-3', title: 'Other', markdown_cache: 'nothing', doc_id: 'doc-2' },
  ];
  assert.deepEqual(notesLinkedTo(notes, d).map((x) => x.id), ['note-1']);
  assert.deepEqual(notesLinkedTo(notes, doc({ id: 'x', citekey: 'lee2021' })).map((x) => x.id), ['note-2']);
  assert.deepEqual(notesLinkedTo(notes, doc({ id: 'x', citekey: 'lee20' })).map((x) => x.id), [], 'a longer key is another paper');
});

test('full text for one item is searched inside that item', () => {
  const q = toFullTextIndexQuery('soil "carbon flux"');
  assert.equal(indexQueryForDoc(q, 'doc-1'), `+doc_id:"doc-1" ${q}`);
  assert.equal(indexQueryForDoc('+a', 'we"ird\\id'), '+doc_id:"weirdid" +a');
});

test('page text of papers that are gone is found for removal', () => {
  assert.deepEqual(staleIndexKeys(['a', 'b', 'c'], new Set(['a', 'c'])), ['b']);
  assert.deepEqual(staleIndexKeys([], new Set(['a'])), []);
});

test('the Zotero-familiar toolbar has the search mode menu and Advanced search', () => {
  assert.equal(quickSearchPlaceholder('everything'), 'Everything');
  assert.equal(quickSearchPlaceholder('fields'), 'Title, creator, year');
  const src = readFileSync(new URL('../../src/zotero_layout_ui.ts', import.meta.url), 'utf8');
  const toolbar = src.slice(src.indexOf('function toolbarHtml'), src.indexOf('function tagListHtml'));
  assert.match(toolbar, /quickSearchModeSelectHtml\(mode\)/);
  assert.match(toolbar, /id="lc-adv-search"/);
  assert.match(toolbar, /placeholder="\$\{quickSearchPlaceholder\(mode\)\}"/);
  assert.match(src, /label: 'Advanced search…'/);
  const palette = readFileSync(new URL('../../src/main_palette.ts', import.meta.url), 'utf8');
  assert.match(palette, /id: 'v11:advanced-search'/);
  assert.match(palette, /v11:search-mode-\$\{m\.id\}/);
});
