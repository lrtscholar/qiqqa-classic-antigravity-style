import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLAGSHIP_JOURNALS, lookupCatalogJournal, type JournalWorkItemDto } from '../../src/journal_catalog';
import { addWordScores, buildPoolIndex, itemsMatching, scanMatches } from '../../src/journal_pool_index';
import { formatPoolAsCsv, formatPoolAsRis } from '../../src/journal_pool_export';
import { mergeWorksIntoLocalPool, parseCrossrefWebviewPayload } from '../../src/journal_pool_state';

const work = (doi: string, over: Partial<JournalWorkItemDto> = {}): JournalWorkItemDto =>
  ({
    doi,
    title: 'T',
    authors: ['Smith, J'],
    authors_display: 'Smith, J',
    year: 2025,
    published_date: '2025-01',
    venue: 'V',
    issns: [],
    abstract_text: '',
    url: `https://doi.org/${doi}`,
    work_type: 'journal-article',
    cited_by_count: 1,
    citekey: 'smith2025t',
    bibtex: '@article{x}',
    ...over,
  }) as JournalWorkItemDto;

test('catalog lookup matches by ISSN (case-insensitive) and by venue title', () => {
  const j = FLAGSHIP_JOURNALS[0];
  assert.equal(lookupCatalogJournal([` ${j.issn.toLowerCase()} `]), j);
  assert.equal(lookupCatalogJournal([], j.title.toUpperCase()), j);
  assert.equal(lookupCatalogJournal(['0000-0000'], 'zz no such venue zz'), undefined);
});

test('merging into the pool dedupes by DOI, keeps the higher citation count and sorts newest first', () => {
  const existing = [work('10.1/A', { cited_by_count: 5, published_date: '2024-01' })];
  const incoming = [
    work('10.1/a', { cited_by_count: 9, abstract_text: 'new abstract' }),
    work('10.1/b', { published_date: '2026-03' }),
    work('', {}),
  ];
  const { merged, addedCount } = mergeWorksIntoLocalPool(existing, incoming, 'crossref-live');
  assert.equal(addedCount, 1);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].doi, '10.1/b', 'newest first');
  const a = merged.find((m) => m.doi.toLowerCase() === '10.1/a')!;
  assert.equal(a.cited_by_count, 9);
  assert.equal(a.abstract_text, 'new abstract');
  assert.equal(merged[0].syncSource, 'crossref-live');
});

test('Crossref payload parsing skips front matter and items without DOI, and builds unique citekeys', () => {
  const item = (doi: string, title: string) => ({
    DOI: doi,
    title: [title],
    author: [{ family: "O'Neil", given: 'Ann' }],
    published: { 'date-parts': [[2025, 3, 7]] },
    'container-title': ['Some Journal'],
    'is-referenced-by-count': 4,
  });
  const out = parseCrossrefWebviewPayload({
    message: {
      items: [item('10.1/x', 'Theory of Firms'), item('10.1/y', 'Theory of Firms'), item('10.1/z', 'Front Matter'), item('', 'No DOI')],
    },
  });
  assert.equal(out.length, 2);
  assert.equal(out[0].authors_display, "O'Neil, Ann");
  assert.equal(out[0].published_date, '2025-03-07');
  assert.equal(out[0].citekey, 'oneil2025theory');
  assert.notEqual(out[1].citekey, out[0].citekey);
  assert.equal(out[0].cited_by_count, 4);
  assert.deepEqual(parseCrossrefWebviewPayload({}), []);
});

test('CSV export quotes fields and escapes embedded quotes; RIS has one ER per record', () => {
  const items = [work('10.1/q', { title: 'Say "hi"' }), work('10.1/r')];
  const csv = formatPoolAsCsv(items).split('\n');
  assert.equal(csv[0], 'Rank,Venue,Year,PublishedDate,Title,Authors,Citations,DOI,Citekey');
  assert.match(csv[1], /"Say ""hi"""/);
  const ris = formatPoolAsRis(items);
  assert.equal(ris.match(/^ER {2}- $/gm)?.length, 2);
  assert.match(ris, /^AU {2}- Smith, J$/m);
  assert.doesNotMatch(formatPoolAsRis([work('10.1/undated', { year: null })]), /^PY  -/m);
});

test('journal prefix matches agree while warming and after indexing, even when punctuation changes the mode', () => {
  const items = [
    work('z/y', { title: 'Brisk winter', abstract_text: 'deviant riskscape', citekey: 'ab10.1' }),
    work('z/k', { title: 'Brisk', abstract_text: 'None', venue: 'Long-risk' }),
    work('z/s', { title: 'Brisk', authors_display: 'Risky, T', abstract_text: 'x10' }),
    work('z/a', { title: 'Brisk', abstract_text: 'No match' }),
  ];
  const index = buildPoolIndex(items);
  const check = (term: string, bits: number[]) => {
    assert.deepEqual(Array.from(scanMatches(items, term)), bits, 'before indexing ' + term);
    assert.deepEqual(Array.from(itemsMatching(index, term)), bits, 'indexed ' + term);
  };
  for (const term of ['r', 'ri', 'ris', 'risk']) check(term, [1, 1, 1, 0]);
  check('risks', [1, 0, 0, 0]);
  check('10', [0, 0, 0, 0]);
  check('10.', [1, 0, 0, 0]);
  check('10.1', [1, 0, 0, 0]);
  check('z/', [1, 1, 1, 1]);
});

test('sync reuses words but reassigns positions, relevance counts exclude metadata, and edited abstracts are retokenized', () => {
  const a = work('x', { title: 'Risk, risk', abstract_text: 'RISK', venue: 'Risk', authors_display: 'Risk' });
  const b = work('risk', { title: 'Decision', abstract_text: 'Uncertainty', citekey: 'risk' });
  const first = buildPoolIndex([a, b]);
  const updated = buildPoolIndex([b, { ...a, abstract_text: 'Attention' }]);
  assert.equal(updated.itemWords[0], first.itemWords[1], 'unchanged object retains the item word list');
  assert.deepEqual(Array.from(itemsMatching(updated, 'risk')), [1, 1]);
  const scores = new Float64Array(2);
  addWordScores(first, 'risk', 2, scores);
  assert.deepEqual(Array.from(scores), [6, 0]);
  scores.fill(0);
  addWordScores(updated, 'risk', 2, scores);
  assert.deepEqual(Array.from(scores), [0, 4]);
  assert.deepEqual(Array.from(itemsMatching(updated, 'attention')), [0, 1]);
});

test('a longer prefix may start later in an article, and an earlier non-word match must be ignored', () => {
  const pool = [
    work('x', { title: 'Roles in organizations', abstract_text: 'Brisk markets and risk assessment' }),
    work('y', { title: 'Return to work', abstract_text: 'Brisk markets' }),
    work('z', { title: 'Risk redistribution' }),
  ];
  const index = buildPoolIndex(pool);
  for (const term of ['r', 'ri', 'ris', 'risk', 'risk.', 'red', 'redi', 'redistribution', 'riz']) {
    assert.deepEqual(scanMatches(pool, term), itemsMatching(index, term), term);
  }
  assert.deepEqual(Array.from(scanMatches(pool, 'risk')), [1, 0, 1]);
});
