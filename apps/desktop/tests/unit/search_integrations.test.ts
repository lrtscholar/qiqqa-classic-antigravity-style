import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra';
import {
  compileToQuery,
  describeGroup,
  matchGroup,
  newGroup,
  normalizeGroup,
  parseQueryToGroup,
  pruneGroup,
  type AdvCondition,
  type AdvContext,
  type AdvGroup,
} from '../../src/adv_search_core';
import {
  allowsFullTextFallback,
  foldForSearch,
  hitsByDoc,
  queryTerms,
  searchFoldedPages,
  snippetParts,
  toFullTextIndexQuery,
} from '../../src/quick_search_core';
import { evaluateQiqqaAdvancedQuery } from '../../src/synthetic_pdf';

function doc(over: Partial<DocRecord>): DocRecord {
  return {
    id: 'd',
    doc_kind: 'pdf',
    title: '',
    authors_display: '',
    year: null,
    venue: '',
    reading_stage: '',
    rating: 0,
    is_favourite: false,
    page_or_spine_cnt: 0,
    citekey: '',
    doi: null,
    tags: [],
    auto_tags: [],
    abstract_text: '',
    excerpt_html: '',
    portals: [],
    ...over,
  };
}

function extra(over: Partial<DocExtraUserMeta> = {}): DocExtraUserMeta {
  return {
    bibType: 'article',
    volume: '',
    number: '',
    pages: '',
    publisher: '',
    comments: '',
    colour: '',
    dateAdded: '',
    dateLastRead: '',
    dateLastCited: '',
    boxAnnotations: [],
    highlights: [],
    ...over,
  };
}

const DOCS: DocRecord[] = [
  doc({ id: 'a', title: 'Graph neural networks for soil carbon', authors_display: 'Müller, Anna; Chen, Li', year: 2021, venue: 'Nature Geoscience', tags: ['ml', 'soil'], citekey: 'muller2021graph', doi: '10.1000/a', rating: 4, reading_stage: 'Read' }),
  doc({ id: 'b', title: 'A café survey of coffee drinkers', authors_display: 'Smith, Jo', year: 2018, venue: 'Journal of Coffee', tags: ['survey'], citekey: 'smith2018cafe', doc_kind: 'vanilla', reading_stage: 'Unread' }),
  doc({ id: 'c', title: 'Retracted results on H₂O transport', authors_display: 'Doe, Jane', year: 2015, venue: 'Water Letters', tags: ['water', 'ml'], citekey: 'doe2015water', doi: '10.1000/c', is_favourite: true }),
];

const EXTRAS: Record<string, DocExtraUserMeta> = {
  a: extra({ dateAdded: '2026-12-01', highlights: [{ id: 'h', page: 2, rects: [], color: 'yellow', semanticLabel: '', text: 'carbon flux estimate', comment: 'key result', tags: [], createdAt: '' }] }),
  b: extra({ dateAdded: '2024-01-15', comments: 'Read later' }),
  c: extra({ dateAdded: '2025-06-30', bibType: 'book' }),
};

const CTX: AdvContext = {
  getExtra: (d) => EXTRAS[d.id] ?? extra(),
  collectionIds: (id) => (id === 'a' ? ['col-thesis'] : id === 'c' ? ['col-thesis', 'col-water'] : []),
  notesCount: (id) => (id === 'c' ? 2 : 0),
  retraction: (doi) => (doi === '10.1000/c' ? 'retracted' : 'clear'),
  itemType: (_d, ex) => (ex.bibType === 'book' ? 'book' : 'article-journal'),
  now: Date.parse('2026-12-10T12:00:00Z'),
};

const cond = (field: AdvCondition['field'], op: AdvCondition['op'], value = ''): AdvCondition => ({ kind: 'cond', field, op, value });
const ids = (g: AdvGroup) => DOCS.filter((d) => matchGroup(g, d, CTX)).map((d) => d.id);
/** Papers the compiled query matches through the library's own query evaluator. */
const viaQuery = (q: string) => DOCS.filter((d) => evaluateQiqqaAdvancedQuery(d, q, EXTRAS[d.id]) > 0).map((d) => d.id);

test('folding ignores accents and typographic characters', () => {
  assert.equal(foldForSearch('Café'), 'cafe');
  assert.equal(foldForSearch('can’t'), "can't");
  assert.equal(foldForSearch('H₂O'), 'h2o');
  assert.equal(foldForSearch('Straße – Łódź'), 'strasse - lodz');
  assert.equal(foldForSearch('PLAIN ascii'), 'plain ascii');
  assert.ok(evaluateQiqqaAdvancedQuery(DOCS[1], 'cafe', EXTRAS.b) > 0);
  assert.ok(evaluateQiqqaAdvancedQuery(DOCS[2], 'h2o', EXTRAS.c) > 0);
  assert.ok(evaluateQiqqaAdvancedQuery(DOCS[0], 'muller', EXTRAS.a) > 0);
});

test('"Title, creator, year" mode searches only those fields and citation keys', () => {
  // "carbon flux" is in an annotation of a, not in its title/creators/year.
  assert.equal(evaluateQiqqaAdvancedQuery(DOCS[0], '"carbon flux"', EXTRAS.a, 'quick'), 0);
  assert.ok(evaluateQiqqaAdvancedQuery(DOCS[0], '"carbon flux"', EXTRAS.a, 'all') > 0);
  assert.ok(evaluateQiqqaAdvancedQuery(DOCS[0], 'muller2021graph', EXTRAS.a, 'quick') > 0);
  assert.ok(evaluateQiqqaAdvancedQuery(DOCS[0], '2021', EXTRAS.a, 'quick') > 0);
  // Fielded terms still work in that mode.
  assert.ok(evaluateQiqqaAdvancedQuery(DOCS[0], 'annotation:flux', EXTRAS.a, 'quick') > 0);
});

test('full-text queries for the index require every word and survive stray syntax', () => {
  assert.deepEqual(queryTerms('title:"Soil Carbon" -excluded neural AND nets'), { words: ['neural', 'nets'], phrases: ['soil carbon'] });
  assert.equal(toFullTextIndexQuery('"soil carbon" neural'), '+"soil carbon" +neural');
  assert.equal(toFullTextIndexQuery('foo:( bar" [xy'), '+bar +xy');
  assert.equal(toFullTextIndexQuery('café OR crème'), '+cafe +creme');
  assert.equal(toFullTextIndexQuery('-only'), '');
});

test('only plain words and phrases can expand a metadata query to page text', () => {
  for (const query of ['soil carbon', '"title: the AND operator"', 'non-linear effects', 'café "soil carbon"']) {
    assert.equal(allowsFullTextFallback(query), true, query);
  }
  for (const query of ['title:"soil carbon"', 'all:"soil carbon"', 'creator:kim soil', 'year:[2019 TO 2024]',
    'soil -carbon', 'soil !carbon', 'soil NOT carbon', 'soil OR carbon', 'soil && carbon', '+soil', 'soil~0.5', '"soil carbon"~2', 'soil*', '(soil OR carbon)']) {
    assert.equal(allowsFullTextFallback(query), false, query);
  }
});

test('index hits become one entry per paper with page and snippet, skipping vector-only hits', () => {
  const hits = hitsByDoc([
    { chunk_id: 'a:p3', doc_id: 'a', title: 'A', location: 'page:3', snippet_html: 'the <b>carbon</b> &amp; flux', score: 2 },
    { chunk_id: 'a:p7', doc_id: 'a', title: 'A', location: 'page:7', snippet_html: '<b>carbon</b> again', score: 5 },
    { chunk_id: 'b:0', doc_id: 'b', title: 'B', location: 'semantic', snippet_html: 'related', score: 9 },
    { chunk_id: 'c:0', doc_id: 'c', title: 'C', location: 'page:1', snippet_html: 'abstract with <b>carbon</b>', score: 1 },
  ]);
  assert.deepEqual([...hits.keys()].sort(), ['a', 'c']);
  assert.equal(hits.get('a')!.page, 7);
  assert.equal(hits.get('c')!.page, null);
  assert.equal(hits.get('c')!.where, 'abstract');
  assert.deepEqual(snippetParts('x <b>a&lt;b</b> <i>y</i>'), [
    { text: 'x ', mark: false },
    { text: 'a<b', mark: true },
    { text: ' y', mark: false },
  ]);
});

test('browser page-text search finds the first page holding every term', () => {
  const index = new Map([
    ['a', ['intro only', 'soil carbon and graph networks', 'more soil carbon soil carbon']],
    ['b', ['coffee', 'no match here']],
  ]);
  const hits = searchFoldedPages(index, 'Soil "graph networks"');
  assert.deepEqual([...hits.keys()], ['a']);
  assert.equal(hits.get('a')!.page, 2);
  assert.ok(hits.get('a')!.snippet.some((p) => p.mark && p.text === 'graph networks'));
  assert.equal(searchFoldedPages(index, '').size, 0);
});

test('conditions filter on fields, flags, collections, dates and nested groups', () => {
  assert.deepEqual(ids(newGroup('all', [cond('title', 'contains', 'carbon')])), ['a']);
  assert.deepEqual(ids(newGroup('all', [cond('creator', 'contains', 'muller')])), ['a'], 'accents ignored');
  assert.deepEqual(ids(newGroup('all', [cond('tag', 'is', 'ml'), cond('year', 'after', '2016')])), ['a']);
  assert.deepEqual(ids(newGroup('all', [cond('title', 'is', 'a cafe survey of coffee drinkers')])), ['b']);
  assert.deepEqual(ids(newGroup('all', [cond('title', 'is_not', 'a cafe survey of coffee drinkers')])), ['a', 'c']);
  assert.deepEqual(ids(newGroup('all', [cond('collection', 'is', 'col-thesis'), cond('collection', 'is_not', 'col-water')])), ['a']);
  assert.deepEqual(ids(newGroup('all', [cond('has_attachment', 'is_false')])), ['b']);
  assert.deepEqual(ids(newGroup('all', [cond('has_notes', 'is_true')])), ['b', 'c'], 'linked notes or a comment');
  assert.deepEqual(ids(newGroup('all', [cond('has_annotations', 'is_true')])), ['a']);
  assert.deepEqual(ids(newGroup('all', [cond('retracted', 'is_true')])), ['c']);
  assert.deepEqual(ids(newGroup('all', [cond('reading_stage', 'is', 'unread')])), ['b']);
  assert.deepEqual(ids(newGroup('all', [cond('item_type', 'is', 'book')])), ['c']);
  assert.deepEqual(ids(newGroup('all', [cond('favourite', 'is_true')])), ['c']);
  assert.deepEqual(ids(newGroup('all', [cond('rating', 'after', '3')])), ['a']);
  assert.deepEqual(ids(newGroup('all', [cond('date_added', 'in_last_days', '30')])), ['a']);
  assert.deepEqual(ids(newGroup('all', [cond('date_added', 'before', '2025-01-01')])), ['b']);
  assert.deepEqual(ids(newGroup('all', [cond('date_added', 'after', '2025-06-29')])), ['a', 'c']);
  assert.deepEqual(ids(newGroup('all', [cond('annotation', 'contains', 'flux')])), ['a']);
  // (tag is survey OR year before 2016) AND NOT title contains "coffee"
  const nested = newGroup('all', [newGroup('any', [cond('tag', 'is', 'survey'), cond('year', 'before', '2016')]), cond('title', 'not_contains', 'coffee')]);
  assert.deepEqual(ids(nested), ['c']);
  // Incomplete conditions are ignored; an empty group matches everything.
  assert.deepEqual(ids(newGroup('all', [cond('title', 'contains', '  ')])), ['a', 'b', 'c']);
  assert.deepEqual(ids(newGroup('all', [cond('year', 'is', 'abc')])), ['a', 'b', 'c']);
});

test('compiler writes the query language when it can, and agrees with the filter', () => {
  const cases: [AdvGroup, string][] = [
    [newGroup('all', [cond('title', 'contains', 'carbon')]), 'title:"carbon"'],
    [newGroup('all', [cond('tag', 'contains', 'ml'), cond('title', 'not_contains', 'water')]), '+tag:"ml" -title:"water"'],
    [newGroup('any', [cond('creator', 'contains', 'smith'), cond('creator', 'contains', 'doe')]), 'author:"smith" OR author:"doe"'],
    [newGroup('all', [cond('any', 'contains', 'soil carbon')]), 'all:"soil carbon"'],
    [newGroup('all', [cond('year', 'after', '2016'), cond('any', 'contains', 'soil carbon')]), '+year:{2016 TO 9999} +all:"soil carbon"'],
    [newGroup('all', [cond('year', 'before', '2020'), cond('year', 'is_not', '2018')]), '+year:{0 TO 2020} -year:2018'],
  ];
  for (const [g, q] of cases) {
    assert.equal(compileToQuery(g), q);
    assert.deepEqual(viaQuery(q), ids(g), `query ${q} and the filter agree`);
  }
  // Not expressible: the filter is used instead.
  assert.equal(compileToQuery(newGroup('all', [cond('title', 'is', 'x')])), null);
  assert.equal(compileToQuery(newGroup('all', [cond('title', 'not_contains', 'x')])), null, 'only exclusions');
  assert.equal(compileToQuery(newGroup('any', [cond('title', 'contains', 'x'), cond('title', 'not_contains', 'y')])), null);
  assert.equal(compileToQuery(newGroup('all', [cond('collection', 'is', 'c1')])), null);
  assert.equal(compileToQuery(newGroup('all', [cond('title', 'contains', 'a'), newGroup('any', [cond('tag', 'contains', 'b'), cond('tag', 'contains', 'c')])])), null);
  assert.equal(compileToQuery(newGroup('all', [cond('title', 'contains', 'say "hi"')])), null);
  assert.equal(compileToQuery(newGroup('all', [cond('abstract', 'contains', 'x')])), null);
  assert.equal(compileToQuery(newGroup('all', [])), '');
  // A group of one group is unwrapped before compiling.
  assert.equal(compileToQuery(newGroup('all', [newGroup('any', [cond('title', 'contains', 'x')])])), 'title:"x"');
});

test('queries open back into the builder where the builder can show them', () => {
  const roundTrip = (g: AdvGroup) => {
    const q = compileToQuery(g)!;
    assert.notEqual(q, null);
    assert.deepEqual(parseQueryToGroup(q), pruneGroup(g), q);
  };
  roundTrip(newGroup('all', [cond('title', 'contains', 'carbon')]));
  roundTrip(newGroup('all', [cond('tag', 'contains', 'ml'), cond('title', 'not_contains', 'water')]));
  roundTrip(newGroup('any', [cond('creator', 'contains', 'smith'), cond('creator', 'contains', 'doe')]));
  roundTrip(newGroup('all', [cond('year', 'after', '2016'), cond('any', 'contains', 'soil carbon'), cond('year', 'before', '2020'), cond('year', 'is_not', '2001')]));
  // Plain typed queries.
  assert.deepEqual(parseQueryToGroup('graph author:smith'), newGroup('all', [cond('any', 'contains', 'graph'), cond('creator', 'contains', 'smith')]));
  assert.deepEqual(parseQueryToGroup('NOT tag:old'), newGroup('all', [cond('tag', 'not_contains', 'old')]));
  // Syntax with no condition form.
  for (const q of ['graph~', 'te?t', '"a b"~3', 'title:x^2', 'year:[2000 TO 2010]', '(a OR b) c', 'a OR -b', 'unknown:field', 'a OR b AND c']) {
    assert.equal(parseQueryToGroup(q), null, q);
  }
});

test('saved trees are cleaned and described', () => {
  const g = normalizeGroup({
    kind: 'group',
    join: 'any',
    children: [
      { kind: 'cond', field: 'title', op: 'contains', value: 'x' },
      { kind: 'cond', field: 'bogus', op: 'is', value: 'y' },
      { kind: 'cond', field: 'year', op: 'contains', value: '1' },
      { kind: 'group', join: 'all', children: [{ kind: 'cond', field: 'retracted', op: 'is_true', value: '' }] },
    ],
  });
  assert.ok(g);
  assert.equal(g!.children.length, 2);
  assert.equal(describeGroup(g!), 'Title contains "x" or Retracted or with a concern: yes');
  assert.equal(normalizeGroup(null), null);
  assert.equal(normalizeGroup({ kind: 'cond' }), null);
});
