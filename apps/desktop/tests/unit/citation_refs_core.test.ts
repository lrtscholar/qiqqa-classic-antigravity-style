import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chunk,
  citationPairs,
  countBackward,
  doisToFetch,
  emptyRefCache,
  parseReferenceBatch,
  rankSnowball,
  refSetOf,
  shortOpenAlexId,
  validateRefCache,
} from '../../src/citation_refs_core';
import type { DocRecord } from '../../src/bridge';

function doc(id: string, doi: string | null, year: number): DocRecord {
  return {
    id, doc_kind: 'vanilla', title: `Paper ${id}`, authors_display: '', year, venue: '', reading_stage: 'Unread', rating: 0,
    is_favourite: false, page_or_spine_cnt: 1, citekey: id, doi, tags: [], auto_tags: [], abstract_text: '', excerpt_html: '', portals: [],
  };
}

const batch = {
  results: [
    { id: 'https://openalex.org/W10', doi: 'https://doi.org/10.1000/A', referenced_works: ['https://openalex.org/W20', 'https://openalex.org/W99'] },
    { id: 'https://openalex.org/W20', doi: 'https://doi.org/10.1000/b', referenced_works: ['https://openalex.org/W99'] },
    { id: 'https://openalex.org/W30', doi: 'https://doi.org/10.1000/c', referenced_works: [] },
    { id: 'junk' },
  ],
};

test('reference batches parse into DOI-keyed entries with short OpenAlex ids', () => {
  const got = parseReferenceBatch(batch, 5);
  assert.deepEqual(Object.keys(got).sort(), ['10.1000/a', '10.1000/b', '10.1000/c']);
  assert.deepEqual(got['10.1000/a'], { id: 'W10', refs: ['W20', 'W99'], fetchedAt: 5 });
  assert.equal(shortOpenAlexId('https://openalex.org/w123'), 'W123');
  assert.equal(shortOpenAlexId(null), '');
  assert.deepEqual(chunk([1, 2, 3], 2), [[1, 2], [3]]);
});

test('only new, stale or retried DOIs are fetched', () => {
  const cache = emptyRefCache();
  cache.byDoi['10.1000/a'] = { id: 'W10', refs: [], fetchedAt: 1000 };
  cache.byDoi['10.1000/x'] = null;
  const now = 1000 + 10 * 864e5;
  assert.deepEqual(doisToFetch(['10.1000/A', 'https://doi.org/10.1000/b', '10.1000/x', 'nonsense', '10.1000/b'], cache, now), ['10.1000/b']);
  assert.deepEqual(doisToFetch(['10.1000/x'], cache, now, undefined, true), ['10.1000/x']);
  assert.deepEqual(doisToFetch(['10.1000/a'], cache, now, 864e5), ['10.1000/a']);
  assert.equal(validateRefCache({ version: 2, byDoi: {} }), null);
  assert.deepEqual(validateRefCache({ version: 1, byDoi: { a: { id: 'W1', refs: ['W2', 3], fetchedAt: 1 }, b: 'bad', c: null } }), {
    version: 1,
    byDoi: { a: { id: 'W1', refs: ['W2'], fetchedAt: 1 }, c: null },
  });
});

test('citation pairs and shared references come from reference lists', () => {
  const cache = emptyRefCache();
  Object.assign(cache.byDoi, parseReferenceBatch(batch));
  const docs = [doc('a', '10.1000/a', 2020), doc('b', '10.1000/B', 2010), doc('c', '10.1000/c', 2015), doc('d', null, 2018)];
  assert.deepEqual(citationPairs(docs.map((d) => ({ docId: d.id, doi: d.doi })), cache), [['a', 'b']]);
  // a and b both list W99, so their coupling (shared references) is 1.
  const shared = [...refSetOf('10.1000/a', cache)!].filter((r) => refSetOf('10.1000/b', cache)!.has(r));
  assert.deepEqual(shared, ['W99']);
  assert.equal(refSetOf(null, cache), null);
});

test('snowball hits rank by seeds connected and skip library works', () => {
  const details = [
    { id: 'https://openalex.org/W99', title: 'Shared root', doi: 'https://doi.org/10.9999/root', publication_year: 1990, cited_by_count: 5 },
    { id: 'https://openalex.org/W77', title: 'Popular but linked once', publication_year: 2001, cited_by_count: 900 },
    { id: 'https://openalex.org/W55', title: 'Already mine', doi: 'https://doi.org/10.9999/mine' },
    { id: 'https://openalex.org/W99', title: 'Shared root duplicate' },
  ];
  const hits = rankSnowball(details, countBackward([['W99', 'W77'], ['W99']]), new Map(), new Set(['10.9999/mine']), new Set());
  assert.deepEqual(hits.map((h) => h.openAlexId), ['W99', 'W77']);
  assert.equal(hits[0].citedBySeeds, 2);
});
