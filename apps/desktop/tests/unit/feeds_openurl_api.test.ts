import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra';
import {
  doiFromIdentifier,
  emptyFeedState,
  feedsDue,
  isRead,
  mergeFetchedItems,
  normalizeFeedState,
  normalizeFeedUrl,
  parseFeed,
  parseOpml,
  removeFeed,
  setRead,
  toOpml,
  unreadCount,
  type FeedSubscription,
} from '../../src/feed_core';
import { buildOpenUrl, checkResolverUrl, openUrlPairs } from '../../src/openurl_core';
import { answerApiRequest, type LocalApiData } from '../../src/local_api_core';

const RSS = `<?xml version="1.0"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:prism="http://prismstandard.org/namespaces/basic/2.0/">
<channel><title>Test Journal &amp; Letters</title><link>https://journal.example.org</link>
<item><title>Soil &lt;i&gt;carbon&lt;/i&gt; flux</title><link>https://journal.example.org/a1</link>
<guid>urn:a1</guid><prism:doi>10.1234/abc.5</prism:doi><dc:creator>Ann Lee; Bo Kim</dc:creator>
<pubDate>Tue, 03 Nov 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>An <b>abstract</b>.</p>]]></description></item>
<item><title>Second</title><link>https://doi.org/10.5555/xyz</link><guid>urn:a2</guid></item>
<item><title>No DOI here</title><link>https://journal.example.org/a3</link></item>
</channel></rss>`;

const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom Feed</title>
<link rel="alternate" href="https://atom.example.org/"/>
<entry><id>tag:atom.example.org,2026:1</id><title type="html">Atom &amp;amp; entry</title>
<link rel="alternate" href="https://atom.example.org/1"/><link rel="related" href="https://doi.org/10.7777/q.1"/>
<author><name>Cara Diaz</name></author><updated>2026-10-01T00:00:00Z</updated><summary>Short</summary></entry></feed>`;

const RDF = `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel rdf:about="https://rdf.example.org"><title>RDF Feed</title><link>https://rdf.example.org</link></channel>
<item rdf:about="https://rdf.example.org/x"><title>RDF item</title><link>https://rdf.example.org/x</link>
<dc:identifier>doi:10.4321/RDF.9</dc:identifier><dc:date>2025-02-03</dc:date><dc:creator>Eve Fox</dc:creator></item>
</rdf:RDF>`;

test('feeds: RSS 2.0, Atom and RDF parse, with DOIs from prism:doi, dc:identifier and links', () => {
  const r = parseFeed(RSS);
  assert.equal(r.format, 'rss');
  assert.equal(r.title, 'Test Journal & Letters');
  assert.equal(r.items.length, 3);
  assert.equal(r.items[0].title, 'Soil carbon flux');
  assert.equal(r.items[0].doi, '10.1234/abc.5');
  assert.deepEqual(r.items[0].authors, ['Ann Lee', 'Bo Kim']);
  assert.equal(r.items[0].published, '2026-11-03');
  assert.equal(r.items[0].summary, 'An abstract.');
  assert.equal(r.items[1].doi, '10.5555/xyz');
  assert.equal(r.items[2].doi, '');

  const a = parseFeed(ATOM);
  assert.equal(a.format, 'atom');
  assert.equal(a.items[0].link, 'https://atom.example.org/1');
  assert.equal(a.items[0].doi, '10.7777/q.1');
  assert.deepEqual(a.items[0].authors, ['Cara Diaz']);
  assert.equal(a.items[0].published, '2026-10-01');

  const d = parseFeed(RDF);
  assert.equal(d.format, 'rdf');
  assert.equal(d.items[0].doi.toLowerCase(), '10.4321/rdf.9');
  assert.equal(d.items[0].published, '2025-02-03');

  assert.throws(() => parseFeed('<html><body>hi</body></html>'), /web page/);
  assert.equal(doiFromIdentifier('not a doi'), '');
});

function sub(id: string, over: Partial<FeedSubscription> = {}): FeedSubscription {
  return { id, url: `https://${id}.example.org/feed`, title: '', addedAtMs: 0, lastFetchedAtMs: 0, lastError: '', refreshHours: 0, ...over };
}

test('feeds: merge keeps read state, mark all read, interval due, remove', () => {
  const st = emptyFeedState();
  st.feeds.push(sub('f1'), sub('f2', { refreshHours: 6 }));
  assert.equal(mergeFetchedItems(st, 'f1', parseFeed(RSS), 1000).added, 3);
  assert.equal(st.feeds[0].title, 'Test Journal & Letters');
  assert.equal(unreadCount(st), 3);
  const first = st.items.find((i) => i.key === 'urn:a1')!;
  setRead(st, [first], true);
  assert.ok(isRead(st, first));
  assert.equal(mergeFetchedItems(st, 'f1', parseFeed(RSS), 2000).added, 0);
  assert.equal(unreadCount(st, 'f1'), 2);
  setRead(st, st.items, true);
  assert.equal(unreadCount(st), 0);
  // Only feeds with an interval are ever due (auto refresh is off by default).
  assert.deepEqual(feedsDue(st, 7 * 3600_000).map((f) => f.id), ['f2']);
  removeFeed(st, 'f1');
  assert.equal(st.items.length, 0);
  assert.equal(st.read.length, 0);
  const norm = normalizeFeedState({ feeds: [sub('ok'), { id: 'bad', url: 'http://x' }], items: [{ feedId: 'gone', key: 'k', title: 't' }], read: [1, 'a'] });
  assert.deepEqual(norm.feeds.map((f) => f.id), ['ok']);
  assert.equal(norm.items.length, 0);
  assert.deepEqual(norm.read, ['a']);
});

test('feeds: addresses are https only; OPML round trip', () => {
  assert.deepEqual(normalizeFeedUrl('http://a.example.org/rss'), { url: 'https://a.example.org/rss', upgraded: true });
  assert.deepEqual(normalizeFeedUrl('feed://a.example.org/rss'), { url: 'https://a.example.org/rss', upgraded: false });
  assert.ok('error' in normalizeFeedUrl('ftp://a.example.org/rss'));
  assert.ok('error' in normalizeFeedUrl('https://u:p@a.example.org/rss'));
  assert.ok('error' in normalizeFeedUrl('https://a.example.org:8443/rss'));
  const opml = toOpml([sub('a', { title: 'A & B' }), sub('b')], new Date(0));
  assert.deepEqual(parseOpml(opml), [
    { url: 'https://a.example.org/feed', title: 'A & B' },
    { url: 'https://b.example.org/feed', title: 'https://b.example.org/feed' },
  ]);
  assert.throws(() => parseOpml('<rss/>'), /OPML/);
});

test('OpenURL: KEV pairs for an article and a chapter, resolver checks', () => {
  const article = {
    type: 'article-journal',
    title: 'Soil carbon',
    'container-title': 'Geoderma',
    volume: '12',
    issue: '3',
    page: '100-110',
    DOI: '10.1/x',
    ISSN: '0016-7061',
    issued: { 'date-parts': [[2021, 5]] },
    author: [{ family: 'Lee', given: 'Ann' }, { family: 'Kim', given: 'Bo' }],
  };
  const pairs = new Map<string, string[]>();
  for (const [k, v] of openUrlPairs(article)) pairs.set(k, [...(pairs.get(k) ?? []), v]);
  assert.deepEqual(pairs.get('url_ver'), ['Z39.88-2004']);
  assert.deepEqual(pairs.get('rft_val_fmt'), ['info:ofi/fmt:kev:mtx:journal']);
  assert.deepEqual(pairs.get('rft_id'), ['info:doi/10.1/x']);
  assert.deepEqual(pairs.get('rft.atitle'), ['Soil carbon']);
  assert.deepEqual(pairs.get('rft.jtitle'), ['Geoderma']);
  assert.deepEqual(pairs.get('rft.spage'), ['100']);
  assert.deepEqual(pairs.get('rft.epage'), ['110']);
  assert.deepEqual(pairs.get('rft.aulast'), ['Lee']);
  assert.deepEqual(pairs.get('rft.au'), ['Lee, Ann', 'Kim, Bo']);
  assert.ok(pairs.get('rft.date')?.[0].startsWith('2021'));

  const chapter = openUrlPairs({ type: 'chapter', title: 'Ch', 'container-title': 'Book', ISBN: '978-0-00 x' });
  assert.ok(chapter.some(([k, v]) => k === 'rft.genre' && v === 'bookitem'));
  assert.ok(chapter.some(([k, v]) => k === 'rft.btitle' && v === 'Book'));

  assert.equal(buildOpenUrl('', article), null);
  const url = buildOpenUrl('https://resolver.example.edu/openurl?inst=1', article)!;
  assert.ok(url.startsWith('https://resolver.example.edu/openurl?inst=1&url_ver=Z39.88-2004&'));
  assert.ok(url.includes('rft_id=info%3Adoi%2F10.1%2Fx'));
  assert.ok(buildOpenUrl('https://r.example.edu/sfx', article)!.startsWith('https://r.example.edu/sfx?url_ver='));
  assert.ok('error' in checkResolverUrl('javascript:alert(1)'));
  assert.ok('error' in checkResolverUrl('not a url'));
  assert.deepEqual(checkResolverUrl(''), { url: '' });
});

function doc(over: Partial<DocRecord>): DocRecord {
  return {
    id: 'd', doc_kind: 'pdf', title: '', authors_display: '', year: null, venue: '', reading_stage: '', rating: 0, is_favourite: false,
    page_or_spine_cnt: 0, citekey: '', doi: null, tags: [], auto_tags: [], abstract_text: '', excerpt_html: '', portals: [], ...over,
  };
}

function extra(over: Partial<DocExtraUserMeta> = {}): DocExtraUserMeta {
  return { bibType: 'article', volume: '', number: '', pages: '', publisher: '', comments: '', colour: '', dateAdded: '', dateLastRead: '', dateLastCited: '', boxAnnotations: [], highlights: [], ...over };
}

function apiData(): LocalApiData & { tagged: string[][]; notes: string[] } {
  const docs = [
    doc({ id: 'a', title: 'Graph networks for soil carbon', authors_display: 'Lee, Ann', year: 2021, tags: ['soil'], citekey: 'lee2021graph' }),
    doc({ id: 'b', title: 'Coffee survey', authors_display: 'Smith, Jo', year: 2018, tags: ['survey'], doc_kind: 'vanilla' }),
  ];
  const tagged: string[][] = [];
  const notes: string[] = [];
  return {
    tagged,
    notes,
    docs,
    getExtra: (d) => (d.id === 'a' ? extra({ highlights: [{ id: 'h1', page: 3, rects: [], color: 'yellow', semanticLabel: '', text: 'flux', comment: 'c', tags: [], createdAt: '' }] }) : extra()),
    collections: [{ id: 'c1', name: 'Soils', parent_id: null } as never],
    docIdsInCollection: (id) => new Set(id === 'c1' ? ['a'] : []),
    collectionIdsOfDoc: (id) => (id === 'a' ? ['c1'] : []),
    savedSearches: [],
    docsInSavedSearch: () => null,
    notesFor: () => [],
    fullText: async (q) => (q.includes('coffee') ? [{ docId: 'b', page: 2, where: 'page', score: 5, snippet: [{ text: 'hot ', hit: false }, { text: 'coffee', hit: true }] } as never] : []),
    renderBibliography: async (ds) => ({ style: 'apa', pieces: ds.map((d) => ({ text: d.title, html: `<i>${d.title}</i>` })) }),
    exportText: (ds, f) => `${f}:${ds.map((d) => d.id).join(',')}`,
    addTags: async (d, t) => {
      tagged.push(t);
      d.tags.push(...t);
      return true;
    },
    addNote: async (_d, md) => {
      notes.push(md);
      return true;
    },
  };
}

test('local API: search, item, annotations, full text, bibliography, export, writes', async () => {
  const data = apiData();
  const s = (await answerApiRequest({ kind: 'searchItems', q: 'soil', mode: 'all', limit: 10, collection: null, tag: null }, data)) as { status: number; body: { items: { id: string }[] } };
  assert.equal(s.status, 200);
  assert.deepEqual(s.body.items.map((i) => i.id), ['a']);
  const inCol = (await answerApiRequest({ kind: 'searchItems', q: '', mode: 'all', limit: 10, collection: 'soils', tag: null }, data)).body as { total: number };
  assert.equal(inCol.total, 1);
  assert.equal((await answerApiRequest({ kind: 'searchItems', q: '', mode: 'all', limit: 10, collection: 'nope', tag: null }, data)).status, 404);
  const every = (await answerApiRequest({ kind: 'searchItems', q: 'coffee hot', mode: 'everything', limit: 10, collection: null, tag: null }, data)).body as { items: { id: string; fullText?: { page: number } }[] };
  assert.equal(every.items[0].id, 'b');
  assert.equal(every.items[0].fullText?.page, 2);

  const item = await answerApiRequest({ kind: 'getItem', id: 'a' }, data);
  assert.equal(item.status, 200);
  assert.equal((item.body as { folio: { citekey: string } }).folio.citekey, 'lee2021graph');
  assert.equal((await answerApiRequest({ kind: 'getItem', id: 'zz' }, data)).status, 404);
  const ann = (await answerApiRequest({ kind: 'itemAnnotations', id: 'a' }, data)).body as { annotations: { page: number }[] };
  assert.equal(ann.annotations[0].page, 3);
  const ft = (await answerApiRequest({ kind: 'fulltext', q: 'coffee', item: null, limit: 5 }, data)).body as { passages: { text: string }[] };
  assert.equal(ft.passages[0].text, 'hot coffee');
  const bib = (await answerApiRequest({ kind: 'bibliography', items: ['a', 'b'], style: null, locale: null, format: 'html', mode: 'bibliography' }, data)).body as { entries: string[] };
  assert.equal(bib.entries[0], '<i>Graph networks for soil carbon</i>');
  assert.equal((await answerApiRequest({ kind: 'bibliography', items: ['x'], style: null, locale: null, format: 'text', mode: 'bibliography' }, data)).status, 404);
  const ex = (await answerApiRequest({ kind: 'export', format: 'bibtex', items: [], collection: null, tag: 'survey' }, data)).body as { text: string };
  assert.equal(ex.text, 'bibtex:b');

  const t = (await answerApiRequest({ kind: 'addTags', id: 'a', tags: ['soil', 'new'] }, data)).body as { added: string[] };
  assert.deepEqual(t.added, ['new']);
  assert.deepEqual(data.tagged, [['new']]);
  assert.equal((await answerApiRequest({ kind: 'addNote', id: 'a', text: 'Hello' }, data)).status, 200);
  assert.ok(data.notes[0].includes('[[@lee2021graph]]') && data.notes[0].includes('Hello'));
});

test('local API: full text for one item asks the index for that item only', async () => {
  const data = apiData();
  const asked: (string | undefined)[] = [];
  data.fullText = async (_q, _limit, docId) => {
    asked.push(docId);
    return [{ docId: 'a', page: 7, where: 'page', score: 1, snippet: [{ text: 'flux', mark: true }] }];
  };
  const res = (await answerApiRequest({ kind: 'fulltext', q: 'flux', item: 'a', limit: 5 }, data)).body as { passages: { id: string; page: number }[] };
  assert.deepEqual(asked, ['a']);
  assert.deepEqual(res.passages.map((p) => [p.id, p.page]), [['a', 7]]);
});
