import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { applyLibraryFilters, createDefaultLibraryFilters, docFacetValues } from '../../src/qiqqa_library_filters';

const doc = (id: string, over: Partial<DocRecord> = {}): DocRecord =>
  ({
    id,
    title: `Title ${id}`,
    authors_display: 'Smith, J and Jones, K',
    year: 2020,
    venue: 'AMR',
    tags: [],
    auto_tags: [],
    rating: 0,
    is_favourite: false,
    reading_stage: '',
    doc_kind: 'pdf',
    page_or_spine_cnt: 10,
    citekey: 'smith2020',
    ...over,
  }) as DocRecord;

const noExtra = () => ({});

test('docFacetValues splits authors and fills placeholders for empty fields', () => {
  const d = doc('a', { venue: '', reading_stage: '', year: undefined as unknown as number });
  assert.deepEqual(docFacetValues(d, 0, 'author', {}, undefined), ['Smith, J', 'Jones, K']);
  assert.deepEqual(docFacetValues(d, 0, 'tags', {}, undefined), ['(untagged)']);
  assert.deepEqual(docFacetValues(d, 0, 'publication', {}, undefined), ['(unknown venue)']);
  assert.deepEqual(docFacetValues(d, 0, 'stage', {}, undefined), ['(unassigned)']);
  assert.deepEqual(docFacetValues(d, 0, 'year', {}, undefined), ['(unknown)']);
  assert.deepEqual(docFacetValues(d, 0, 'theme', {}, undefined), ['(run Expedition)']);
});

test('docFacetValues reports ratings, favourites, themes and types', () => {
  const d = doc('a', { rating: 4, is_favourite: true, doc_kind: 'vanilla' });
  assert.deepEqual(docFacetValues(d, 0, 'rating', {}, undefined), ['4 ★', '★ Favourite']);
  assert.deepEqual(docFacetValues(d, 0, 'type', {}, undefined), ['vanilla_reference']);
  const themes = [
    { label: 'Trust', doc_indices: [1] },
    { label: 'Voice', doc_indices: [0] },
  ] as never;
  assert.deepEqual(docFacetValues(d, 0, 'theme', {}, themes), ['1. Voice']);
});

test('applyLibraryFilters honours OR, AND and NOT facets', () => {
  const docs = [doc('a', { tags: ['x', 'y'] }), doc('b', { tags: ['x'] }), doc('c', { tags: [] })];
  const f = createDefaultLibraryFilters();
  f.facets.tags.selected = ['x', 'y'];
  const ids = () => applyLibraryFilters(docs, '', f, noExtra).map((r) => r.doc.id).sort();
  assert.deepEqual(ids(), ['a', 'b']);
  f.facets.tags.op = 'AND';
  assert.deepEqual(ids(), ['a']);
  f.facets.tags.negate = true;
  assert.deepEqual(ids(), ['b', 'c']);
});

test('applyLibraryFilters sorts by the chosen field and breaks ties by title', () => {
  const docs = [doc('b', { year: 2019 }), doc('a', { year: 2021 }), doc('c', { year: 2019 })];
  const f = createDefaultLibraryFilters();
  assert.deepEqual(
    applyLibraryFilters(docs, '', f, noExtra).map((r) => r.doc.id),
    ['a', 'b', 'c']
  );
  f.sortAsc = true;
  assert.deepEqual(
    applyLibraryFilters(docs, '', f, noExtra).map((r) => r.doc.id),
    ['b', 'c', 'a']
  );
  f.sortField = 'title';
  f.sortAsc = false;
  assert.deepEqual(
    applyLibraryFilters(docs, '', f, noExtra).map((r) => r.doc.id),
    ['c', 'b', 'a']
  );
});

test('applyLibraryFilters keeps the original index of each document', () => {
  const docs = [doc('a', { year: 2000 }), doc('b', { year: 2010 })];
  const rows = applyLibraryFilters(docs, '', createDefaultLibraryFilters(), noExtra);
  assert.deepEqual(
    rows.map((r) => [r.doc.id, r.origIdx]),
    [
      ['b', 1],
      ['a', 0],
    ]
  );
});
