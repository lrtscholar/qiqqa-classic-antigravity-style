// Lane Z8: "not duplicates" and My publications marks, Recently read, connector filing into
// collections, automatic cites / cited-by links, checking the works a paper cites for
// retractions, preprint → published upgrade, installed CSL styles for the Word export, and the
// Zotero highlight palette.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resetLocalStoreForTests } from '../../src/local_store';

class MemoryStorage {
  data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

const storage = new MemoryStorage();
(globalThis as { localStorage?: unknown }).localStorage = storage;
resetLocalStoreForTests();

const marks = await import('../../src/library_marks');
const core = await import('../../src/connector_receiver_core');
const refs = await import('../../src/citation_refs_core');
const cited = await import('../../src/retraction_cited');
const rc = await import('../../src/retraction_check');
const pp = await import('../../src/preprint_upgrade_core');
const bridge = await import('../../src/cite_csl_bridge');
const docx = await import('../../src/office_docx');
const palette = await import('../../src/reader_zotero_palette');
const { ScholarlyFetchError, isNotFound } = await import('../../src/scholarly_fetch');
const { readZip } = await import('../../src/ooxml_zip');
const { createDefaultState } = await import('../../src/office_state');

test('"not duplicates" marks hide pairs, are stored and can be undone', () => {
  marks.resetLibraryMarksForTests();
  assert.equal(marks.markNotDuplicates(['a', 'b', 'c']), 3, 'every pair in the group');
  assert.equal(marks.markNotDuplicates(['b', 'a']), 0, 'already marked');
  assert.ok(marks.isNotDuplicatePair('c', 'a'));
  assert.ok(!marks.isNotDuplicatePair('a', 'a'));
  assert.deepEqual([...marks.notDuplicateIds()].sort(), ['a', 'b', 'c']);
  assert.deepEqual(marks.notDuplicatesOf('b').sort(), ['a', 'c']);
  const pairs = [
    { primary_id: 'b', duplicate_id: 'a' },
    { primary_id: 'a', duplicate_id: 'd' },
  ];
  assert.deepEqual(marks.withoutNotDuplicates(pairs), [{ primary_id: 'a', duplicate_id: 'd' }]);
  assert.ok(marks.unmarkNotDuplicates('a', 'b'));
  assert.ok(!marks.unmarkNotDuplicates('a', 'b'));
  marks.resetLibraryMarksForTests();
  assert.ok(!marks.isNotDuplicatePair('a', 'b'), 'read back from storage');
  assert.ok(marks.isNotDuplicatePair('a', 'c'));
  assert.match(storage.getItem('folio_not_duplicates_v1') ?? '', /"a\|c"/);
});

test('My publications and Recently read', () => {
  marks.resetLibraryMarksForTests();
  assert.ok(marks.setMyPublication(['p1', 'p2'], true));
  assert.ok(marks.setMyPublication(['p2'], false));
  marks.resetLibraryMarksForTests();
  assert.ok(marks.isMyPublication('p1'));
  assert.ok(!marks.isMyPublication('p2'));
  const now = new Date(2026, 11, 10, 12).getTime();
  assert.ok(marks.isRecentlyRead('2026-12-10', now));
  assert.ok(marks.isRecentlyRead('2026-11-15', now));
  assert.ok(!marks.isRecentlyRead('2026-10-01', now));
  assert.ok(!marks.isRecentlyRead('', now));
  assert.ok(!marks.isRecentlyRead('yesterday', now));
});

const rec = (title: string, doi = '', year = 2020, authors = ['Smith, A']) => ({
  title,
  doi,
  year,
  authors,
  venue: '',
  url: '',
  abstract: '',
  tags: [],
  bibType: 'article',
  citekey: '',
} as unknown as import('../../src/bib_formats').ParsedBibRecord);

test('connector saves: duplicates respect "not duplicates", and collections are joined or moved', () => {
  const docs = [{ id: 'd1', doi: '', title: 'Organizational learning', year: 2020, authors_display: 'Smith, A' }];
  const r = rec('Organizational Learning', '', 2020);
  assert.equal(core.findExistingDoc(docs, r)?.id, 'd1');
  assert.equal(core.findExistingDoc(docs, r, new Set(['d1'])), null, 'the user said this title is shared by different works');
  const withDoi = [{ ...docs[0], doi: '10.1/x' }];
  assert.equal(core.findExistingDoc(withDoi, rec('Other', '10.1/X'), new Set(['d1']))?.id, 'd1', 'a DOI still matches');

  assert.deepEqual(core.collectionMove(null, { tags: [], collectionId: 'c1' }), { leave: null, join: 'c1' });
  assert.deepEqual(core.collectionMove(null, { tags: [] }), { leave: null, join: null });
  assert.deepEqual(core.collectionMove({ tags: [], collectionId: 'c1' }, { tags: ['x'], collectionId: 'c1' }), { leave: null, join: null });
  assert.deepEqual(core.collectionMove({ tags: [], collectionId: 'c1' }, { tags: [], collectionId: 'c2' }), { leave: 'c1', join: 'c2' });
  assert.deepEqual(core.collectionMove({ tags: [], collectionId: 'c1' }, { tags: [] }), { leave: 'c1', join: null });
  assert.equal(core.normalizeTarget({ collectionId: '  c9 ' }).collectionId, 'c9');
});

test('automatic cites / cited by come from reference lists, apart from manual related items', () => {
  const cache = { version: 1 as const, byDoi: {
    '10.1/a': { id: 'W1', refs: ['W2', 'W9'], fetchedAt: 1 },
    '10.1/b': { id: 'W2', refs: [], fetchedAt: 1 },
    '10.1/c': { id: 'W3', refs: ['W1'], fetchedAt: 1 },
  } };
  const docs = [
    { docId: 'a', doi: '10.1/a' },
    { docId: 'b', doi: '10.1/B' },
    { docId: 'c', doi: '10.1/c' },
    { docId: 'd', doi: null },
  ];
  const pairs = refs.citationPairs(docs, cache);
  assert.deepEqual(refs.citationLinksOf('a', pairs, true), { cites: ['b'], citedBy: ['c'], known: true });
  assert.deepEqual(refs.citationLinksOf('b', pairs, true), { cites: [], citedBy: ['a'], known: true });
  assert.deepEqual(refs.citationLinksOf('d', pairs, false), { cites: [], citedBy: [], known: false });
});

test('the works a paper cites are checked for retractions', async () => {
  rc.resetRetractionCacheForTests({});
  assert.deepEqual(cited.citedWorksFromOpenAlex({ results: [{ id: 'https://openalex.org/W5', doi: 'https://doi.org/10.5/X', display_name: 'Five', publication_year: 2001 }, { id: 'bad' }] }), [
    { id: 'W5', doi: '10.5/x', title: 'Five', year: 2001 },
  ]);
  assert.match((await cited.checkCitedRetractions('')).problem ?? '', /no DOI/);
  assert.match((await cited.checkCitedRetractions('10.1/a', { referenceIds: async () => null })).problem ?? '', /no reference list/);
  const urls: string[] = [];
  const fetchJson = async (url: string) => {
    urls.push(url);
    if (url.includes('api.openalex.org')) {
      return { results: [
        { id: 'W1', doi: 'https://doi.org/10.9999/retracted', display_name: 'Bad paper', publication_year: 2010 },
        { id: 'W2', doi: 'https://doi.org/10.9999/fine', display_name: 'Fine paper' },
        { id: 'W3', doi: null, display_name: 'No DOI' },
      ] };
    }
    if (url.endsWith(encodeURIComponent('10.9999/retracted'))) {
      return { message: { 'updated-by': [{ type: 'retraction', DOI: '10.9999/notice', source: 'retraction-watch', updated: { 'date-parts': [[2020, 1, 2]] } }] } };
    }
    return { message: {} };
  };
  const rep = await cited.checkCitedRetractions('10.1/a', { fetchJson, referenceIds: async () => ['W1', 'W2', 'W3'] });
  assert.equal(rep.problem, null);
  assert.equal(rep.cited, 3);
  assert.equal(rep.withDoi, 2);
  assert.equal(rep.checked, 2);
  assert.equal(rep.flagged.length, 1);
  assert.equal(rep.flagged[0].work.title, 'Bad paper');
  assert.equal(rep.flagged[0].status, 'retracted');
  assert.match(urls[0], /filter=openalex:W1\|W2\|W3/);
});

const preprint = {
  type: 'article',
  title: 'Deep learning for widgets',
  author: [{ family: 'Doe', given: 'Jane' }],
  DOI: '10.48550/arXiv.2101.00001',
  URL: 'https://arxiv.org/abs/2101.00001v2',
  publisher: 'arXiv',
  number: '2101.00001',
  abstract: 'We study widgets.',
  issued: { 'date-parts': [[2021]] },
};

test('preprint identifiers are recognised from DOIs, URLs, Extra and the item type', () => {
  assert.deepEqual(pp.preprintIdsOf(preprint), { doi: '10.48550/arxiv.2101.00001', arxiv: '2101.00001', ssrn: '', server: 'arXiv' });
  assert.deepEqual(pp.preprintIdsOf({ type: 'report', title: 'x', URL: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=12345' }), { doi: '10.2139/ssrn.12345', arxiv: '', ssrn: '12345', server: 'SSRN' });
  assert.equal(pp.preprintIdsOf({ type: 'article-journal', title: 'x', DOI: '10.1101/2020.01.01.123' })?.server, 'bioRxiv or medRxiv');
  assert.equal(pp.preprintIdsOf({ type: 'article-journal', title: 'x', DOI: '10.1000/journal' }), null);
  assert.deepEqual(pp.preprintIdsOf({ type: 'article', title: 'x', DOI: '10.5555/wp' }), { doi: '10.5555/wp', arxiv: '', ssrn: '', server: '' });
  assert.equal(pp.preprintIdsOf({ type: 'article-journal', title: 'x', note: 'arXiv: 1901.12345' })?.arxiv, '1901.12345');
});

const published = {
  type: 'journal-article',
  title: ['Deep learning for <i>widgets</i>'],
  author: [{ family: 'Doe', given: 'Jane' }, { family: 'Roe', given: 'Rick' }],
  'container-title': ['Journal of Widgets'],
  volume: '12',
  issue: '3',
  page: '100-120',
  DOI: '10.1234/JOW.2022.1',
  URL: 'https://doi.org/10.1234/jow.2022.1',
  publisher: 'Widget Press',
  'published-print': { 'date-parts': [[2022, 5]] },
  relation: { 'has-preprint': [{ id: '10.48550/arxiv.2101.00001', 'id-type': 'doi' }] },
};

test('a published version is found through OpenAlex for arXiv and confirmed by Crossref', async () => {
  const urls: string[] = [];
  const fetchJson = async (url: string) => {
    urls.push(url);
    if (url.startsWith('https://api.openalex.org/works/doi:')) return { id: 'W1', doi: 'https://doi.org/10.1234/jow.2022.1', locations: [] };
    if (url === `https://api.crossref.org/works/${encodeURIComponent('10.1234/jow.2022.1')}`) return { message: published };
    throw new ScholarlyFetchError('not found', true);
  };
  const r = await pp.findPublishedVersion(preprint, fetchJson, isNotFound);
  assert.ok('found' in r, JSON.stringify(r));
  if (!('found' in r)) return;
  assert.ok(!urls.some((u) => u.includes('api.crossref.org/works/10.48550')), 'arXiv DOIs are not Crossref DOIs');
  assert.equal(r.found.foundVia, 'OpenAlex');
  assert.equal(r.found.evidence, 'Crossref links the two records');
  const next = pp.upgradedItem(preprint, r.found);
  assert.equal(next.type, 'article-journal');
  assert.equal(next.title, 'Deep learning for widgets');
  assert.equal(next['container-title'], 'Journal of Widgets');
  assert.equal(next.DOI, '10.1234/jow.2022.1');
  assert.equal(next.number, undefined, 'the arXiv number is dropped');
  assert.equal(next.publisher, 'Widget Press');
  assert.equal(next.abstract, 'We study widgets.', 'kept from the preprint');
  assert.deepEqual(next.issued, { 'date-parts': [[2022, 5]] });
  assert.match(String(next.note), /arXiv: 2101\.00001\nPreprint DOI: 10\.48550\/arxiv\.2101\.00001\nPreprint URL: https:\/\/arxiv\.org\/abs\/2101\.00001v2\nPreprint server: arXiv/);
  assert.equal(pp.upgradedItem({ ...preprint, note: next.note }, r.found).note, next.note, 'lines already in Extra are not added again');
  const changes = pp.upgradeChanges(preprint, next).map((c) => c.label);
  for (const l of ['Item type', 'Authors', 'Publication', 'Date', 'DOI', 'Extra']) assert.ok(changes.includes(l), l);
  assert.ok(!changes.includes('Title'));
});

test('Crossref is-preprint-of is used first; unconfirmed or absent versions are not offered', async () => {
  const ssrn = { type: 'article', title: 'Firms and markets', DOI: '10.2139/ssrn.999' };
  const pub = { ...published, title: ['Firms and markets'], DOI: '10.1/pub', relation: {} };
  const viaCrossref = async (url: string) => {
    if (url.endsWith(encodeURIComponent('10.2139/ssrn.999'))) return { message: { relation: { 'is-preprint-of': [{ id: '10.1/pub', 'id-type': 'doi' }] } } };
    if (url.endsWith(encodeURIComponent('10.1/pub'))) return { message: pub };
    throw new Error(`unexpected ${url}`);
  };
  const r = await pp.findPublishedVersion(ssrn, viaCrossref, isNotFound);
  assert.ok('found' in r && r.found.foundVia === 'Crossref');

  const nothing = async () => {
    throw new ScholarlyFetchError('not found', true);
  };
  const none = await pp.findPublishedVersion(ssrn, nothing, isNotFound);
  assert.ok('none' in none && /No published version/.test(none.none));

  const other = { ...published, title: ['Something else entirely'], relation: {} };
  const wrong = async (url: string) => {
    if (url.includes('openalex')) return { doi: 'https://doi.org/10.1234/jow.2022.1' };
    if (url.endsWith(encodeURIComponent('10.1234/jow.2022.1'))) return { message: other };
    throw new ScholarlyFetchError('not found', true);
  };
  const unconfirmed = await pp.findPublishedVersion(preprint, wrong, isNotFound);
  assert.ok('none' in unconfirmed && /does not confirm/.test(unconfirmed.none));
  assert.ok('none' in (await pp.findPublishedVersion({ type: 'article-journal', title: 'x' }, nothing, isNotFound)));
  await assert.rejects(pp.findPublishedVersion(preprint, async () => { throw new Error('offline'); }, isNotFound), /offline/);
});

test('OpenAlex published locations are read, preprint servers skipped', () => {
  const work = {
    doi: 'https://doi.org/10.48550/arxiv.2101.00001',
    locations: [
      { version: 'submittedVersion', landing_page_url: 'https://arxiv.org/abs/2101.00001' },
      { version: 'publishedVersion', landing_page_url: 'https://doi.org/10.1234/jow.2022.1', source: { type: 'journal' } },
      { version: 'publishedVersion', landing_page_url: 'https://doi.org/10.5555/repo', source: { type: 'repository' } },
    ],
  };
  assert.deepEqual(pp.openAlexPublishedDois(work, '10.48550/arxiv.2101.00001'), ['10.1234/jow.2022.1']);
});

test('citekeys map to records for CSL rendering', () => {
  const docs = [{ id: 'x1', citekey: 'doe2020' }, { id: 'x2', citekey: '' }] as unknown as import('../../src/bridge').DocRecord[];
  const r = bridge.docsForKeys(['doe2020', 'x2', 'missing', 'doe2020'], docs);
  assert.deepEqual(r.found.map((d) => d.id), ['x1', 'x2']);
  assert.deepEqual(r.unknown, ['missing']);
});

test('the Word export takes citations and references rendered with a CSL style', async () => {
  assert.deepEqual(docx.citationClustersOf('See [@a; @b] and @c, not me@mail.org.'), [['a', 'b'], ['c']]);
  const w = Object.assign(structuredClone(createDefaultState([]).writer), {
    trackedChanges: [],
    marginComments: [],
    abstractText: '',
    bodyMarkdown: 'Teams trust leaders [@doe2020; @roe2021].',
  });
  const out = docx.buildWriterDocx(w, [], '', { citations: new Map([['doe2020;roe2021', '(Doe 2020; Roe 2021)']]), entries: ['Doe, J. 2020. Widgets. Journal.'] });
  const files = await readZip(out.bytes);
  const xml = new TextDecoder().decode(files.get('word/document.xml'));
  assert.match(xml, /\(Doe 2020; Roe 2021\)/);
  assert.match(xml, /Doe, J\. 2020\. Widgets\. Journal\./);
});

test('the Zotero palette has its eight colours and the choice is stored', () => {
  assert.equal(palette.ZOTERO_ANNOTATION_COLOURS.length, 8);
  assert.equal(palette.loadHighlightPalette(), 'folio');
  assert.ok(palette.saveHighlightPalette('zotero'));
  assert.equal(palette.loadHighlightPalette(), 'zotero');
  assert.equal(palette.zoteroColourOf('#FFD400')?.name, 'Yellow');
  assert.equal(palette.zoteroColourOf('#123456'), undefined);
});
