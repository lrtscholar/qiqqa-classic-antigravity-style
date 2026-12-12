import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra';
import { expandKeyPattern, familyNames, uniqueKey, unknownPatternTokens } from '../../src/citekey_pattern';
import {
  applyMergeChoices,
  buildMergeRows,
  classifyIdentifier,
  lookupRequest,
  normalizeIsbn,
  parseLookupReply,
  recordToMergeValues,
} from '../../src/identifier_core';
import { applyDuplicateMerge, findLocalDuplicatePairs, pickDefaultKeep, planDuplicateMerge, sameWorkWithoutDoi, titleSimilarity } from '../../src/library_dupes_core';

const doc = (over: Partial<DocRecord> = {}): DocRecord =>
  ({
    id: 'd1',
    doc_kind: 'pdf',
    title: 'The Dynamics of Trust Repair',
    authors_display: 'Kim, Peter; Dirks, Kurt; Cooper, Cecily',
    year: 2009,
    venue: 'Academy of Management Review',
    reading_stage: 'Unread',
    rating: 0,
    is_favourite: false,
    page_or_spine_cnt: 20,
    citekey: 'kim2009',
    doi: null,
    tags: [],
    auto_tags: [],
    abstract_text: '',
    excerpt_html: '',
    portals: [],
    ...over,
  }) as DocRecord;

const extra = (over: Partial<DocExtraUserMeta> = {}): DocExtraUserMeta => ({
  bibType: 'article', volume: '', number: '', pages: '', publisher: '', comments: '', colour: '',
  dateAdded: '', dateLastRead: '', dateLastCited: '', boxAnnotations: [], highlights: [], customBibFields: [],
  ...over,
});

test('key patterns: JabRef tokens, modifiers and file names', () => {
  const f = { authors: 'Kim, Peter; Dirks, Kurt; Cooper, Cecily', year: 2009, title: 'The Dynamics of Trust Repair', venue: 'Academy of Management Review', pages: '401–422' };
  assert.equal(expandKeyPattern('[auth][year][shorttitle]', f), 'kim2009DynamicsTrustRepair');
  assert.equal(expandKeyPattern('[auth][year][veryshorttitle]', f), 'kim2009Dynamics');
  assert.equal(expandKeyPattern('[auth:upper]_[year]_[venue:lower]', f), 'KIM_2009_amr');
  assert.equal(expandKeyPattern('[authEtAl][shortyear]', f), 'kimetal09');
  assert.equal(expandKeyPattern('[authors2][year]', f), 'kimdirksetal2009');
  assert.equal(expandKeyPattern('[auth][firstpage]', f), 'kim401');
  assert.equal(expandKeyPattern('[auth:capitalize] - [year] - [title]', f, { forFileName: true }), 'Kim - 2009 - The Dynamics of Trust Repair');
  assert.equal(expandKeyPattern('[title]', { ...f, title: 'A/B: tests?' }, { forFileName: true }), 'A B tests');
  assert.deepEqual(unknownPatternTokens('[auth][yeer]'), ['[yeer]']);
  assert.deepEqual(familyNames('Ada Lovelace, Alan Turing'), ['Lovelace', 'Turing']);
  assert.deepEqual(familyNames('Ludwig van Beethoven and Jörg Müller'), ['vanBeethoven', 'Muller']);
  const used = new Set<string>(['kim2009']);
  assert.equal(uniqueKey('kim2009', used), 'kim2009a');
  assert.equal(uniqueKey('kim2009', used), 'kim2009b');
});

test('identifiers: DOI, arXiv, PMID and ISBN with check digits', () => {
  assert.deepEqual(classifyIdentifier('https://doi.org/10.1145/3534678.3539081.'), { kind: 'doi', value: '10.1145/3534678.3539081' });
  assert.deepEqual(classifyIdentifier('arXiv:2504.10258v2'), { kind: 'arxiv', value: '2504.10258v2' });
  assert.deepEqual(classifyIdentifier('https://arxiv.org/abs/hep-th/9901001'), { kind: 'arxiv', value: 'hep-th/9901001' });
  assert.deepEqual(classifyIdentifier('10.48550/arXiv.2101.00001'), { kind: 'arxiv', value: '2101.00001' });
  assert.deepEqual(classifyIdentifier('PMID: 31452104'), { kind: 'pmid', value: '31452104' });
  assert.deepEqual(classifyIdentifier('31452104'), { kind: 'pmid', value: '31452104' });
  assert.deepEqual(classifyIdentifier('pmid:42'), { kind: 'pmid', value: '42' });
  assert.equal(classifyIdentifier('2009'), null);
  assert.equal(classifyIdentifier('12345'), null);
  assert.deepEqual(classifyIdentifier('978-0-262-03384-8'), { kind: 'isbn', value: '9780262033848' });
  assert.equal(normalizeIsbn('0-262-03384-4'), '0262033844');
  assert.equal(normalizeIsbn('978-0-262-03384-9'), null);
  assert.equal(classifyIdentifier('hello world'), null);
  assert.match(lookupRequest({ kind: 'isbn', value: '9780262033848' }).url, /^https:\/\/openlibrary\.org\/api\/books\?bibkeys=ISBN:9780262033848/);
  assert.equal(lookupRequest({ kind: 'doi', value: '10.1/x' }).accept, 'application/vnd.citationstyles.csl+json');
});

test('lookup replies normalise to records; empty replies give null', () => {
  const csl = parseLookupReply({ kind: 'doi', value: '10.1/x' }, JSON.stringify({ title: 'T', author: [{ family: 'A', given: 'B' }], issued: { 'date-parts': [[2020]] }, 'container-title': 'J', volume: '2', page: '3-4' }));
  assert.equal(csl?.venue, 'J');
  assert.equal(csl?.doi, '10.1/x');
  const pm = parseLookupReply(
    { kind: 'pmid', value: '1' },
    JSON.stringify({ result: { uids: ['1'], '1': { title: 'Sleep.', authors: [{ name: 'Walker MP', authtype: 'Author' }], pubdate: '2004 Jan', fulljournalname: 'Neuron', volume: '44', pages: '121-33', articleids: [{ idtype: 'doi', value: '10.1/n' }] } } })
  );
  assert.equal(pm?.title, 'Sleep');
  assert.equal(pm?.doi, '10.1/n');
  const ol = parseLookupReply({ kind: 'isbn', value: '9780262033848' }, JSON.stringify({ 'ISBN:9780262033848': { title: 'Introduction to Algorithms', authors: [{ name: 'Thomas H. Cormen' }], publish_date: '2009', publishers: [{ name: 'MIT Press' }] } }));
  assert.equal(ol?.publisher, 'MIT Press');
  assert.equal(ol?.year, 2009);
  assert.equal(parseLookupReply({ kind: 'isbn', value: '1' }, '{}'), null);
  const ax = parseLookupReply(
    { kind: 'arxiv', value: '2504.10258' },
    '<feed><entry><id>http://arxiv.org/abs/2504.10258v1</id><published>2025-04-14T00:00:00Z</published><title>Paper &amp; X</title><summary> Abs </summary><author><name>Jane Roe</name></author><category term="cs.CL"/></entry></feed>'
  );
  assert.equal(ax?.title, 'Paper & X');
  assert.equal(ax?.doi, '10.48550/arXiv.2504.10258');
});

test('merge rows: same values detected, blanks filled by default, empty found never erases', () => {
  const cur = recordToMergeValues({ title: 'trust repair', authors: [], year: 2009, venue: '', doi: '', abstract_text: 'mine' });
  const found = recordToMergeValues({ title: 'Trust Repair', authors: ['Kim, P'], year: 2010, venue: 'AMR', doi: '10.1/x', abstract_text: '' });
  const rows = buildMergeRows(cur, found);
  const by = Object.fromEntries(rows.map((r) => [r.field, r]));
  assert.equal(by.title.same, true);
  assert.equal(by.authors.useFound, true);
  assert.equal(by.year.useFound, false);
  assert.equal(by.abstract.useFound, false);
  by.year.useFound = true;
  by.abstract.useFound = true;
  const out = applyMergeChoices(rows, cur);
  assert.equal(out.year, '2010');
  assert.equal(out.abstract, 'mine');
  assert.equal(out.venue, 'AMR');
});

test('duplicates: DOI and near-identical titles; merge fills blanks, unions tags, keeps aliases', () => {
  const a = doc({ id: 'a', doi: '10.1/x', tags: ['trust'], citekey: 'kim2009' });
  const b = doc({ id: 'b', doi: '10.1/X', tags: ['repair'], citekey: 'kim2009a', venue: '', rating: 4, content_blake3: 'h2' });
  const c = doc({ id: 'c', title: 'The dynamics of trust repair.', doi: null, citekey: 'kimTrust', abstract_text: 'abs', doc_kind: 'vanilla' });
  const d = doc({ id: 'd', title: 'Something else entirely', doi: null });
  assert.ok(titleSimilarity(a.title, c.title) > 0.95);
  const pairs = findLocalDuplicatePairs([a, b, c, d]);
  assert.ok(pairs.some((p) => p.primary_id === 'a' && p.duplicate_id === 'b' && /DOI/.test(p.reason)));
  assert.ok(pairs.some((p) => p.duplicate_id === 'c'));
  assert.ok(!pairs.some((p) => p.duplicate_id === 'd' || p.primary_id === 'd'));

  const extras: Record<string, DocExtraUserMeta> = {
    a: extra(),
    b: extra({ volume: '34', highlights: [{ id: 'h', page: 2, text: 'quote', color: 'yellow' } as never] }),
    c: extra(),
  };
  const get = (x: DocRecord) => extras[x.id];
  const keep = doc({ id: 'a', venue: '', doi: '10.1/x', tags: ['trust'], citekey: 'kim2009', content_blake3: 'h1' });
  const plan = planDuplicateMerge(keep, [b, c], get);
  assert.deepEqual(plan.tags.sort(), ['repair', 'trust']);
  assert.equal(plan.rating, 4);
  assert.deepEqual(plan.aliases, ['kim2009a', 'kimTrust']);
  assert.equal(plan.fill.abstract_text, 'abs');
  assert.equal(plan.extraFill.volume, '34');
  const res = applyDuplicateMerge(plan, [b, c], get);
  assert.equal(extras.a.customBibFields?.find((f) => f.key === 'ids')?.value, 'kim2009a, kimTrust');
  assert.equal(extras.a.volume, '34');
  // b has a different file (no matching hash), so its highlight is kept as text, not re-anchored.
  assert.equal(res.movedAnnotations, 0);
  assert.equal(res.notedAnnotations, 1);
  assert.match(extras.a.comments, /\[p\.2\] quote/);
});

test('merge: the default keeps the copy with a file and the most annotations', () => {
  const ref = doc({ id: 'ref', doc_kind: 'vanilla' });
  const bare = doc({ id: 'bare', content_blake3: 'h1' });
  const read = doc({ id: 'read', content_blake3: 'h2' });
  const extras: Record<string, DocExtraUserMeta> = {
    ref: extra({ highlights: [{ id: 'x', page: 1, text: 'q' } as never, { id: 'y', page: 1, text: 'r' } as never] }),
    bare: extra(),
    read: extra({ inkStrokes: { 3: [{ color: 'red', points: [] }] } }),
  };
  assert.equal(pickDefaultKeep([ref, bare, read], (d) => extras[d.id])?.id, 'read');
  assert.equal(pickDefaultKeep([ref], (d) => extras[d.id])?.id, 'ref');
});

test('merge: a kept record without a file takes the file, highlights, boxes and ink', () => {
  const keep = doc({ id: 'k', doc_kind: 'vanilla', citekey: 'kim2009' });
  const withFile = doc({ id: 'f', content_blake3: 'h1', page_or_spine_cnt: 22, citekey: 'kim2009a' });
  const extras: Record<string, DocExtraUserMeta> = {
    k: extra({ highlights: [{ id: 'own', page: 1, text: 'mine' } as never] }),
    f: extra({
      highlights: [{ id: 'h', page: 2, text: 'quote' } as never],
      boxAnnotations: [{ id: 'b', page: 4, text: 'figure 2' } as never],
      inkStrokes: { 5: [{ color: 'red', points: [{ x: 0, y: 0 }] }] },
    }),
  };
  const get = (d: DocRecord) => extras[d.id];
  const plan = planDuplicateMerge(keep, [withFile], get);
  assert.equal(plan.fileFromId, 'f');
  assert.deepEqual(plan.differentFileIds, []);
  assert.equal(plan.annotationsMoved, 3);
  const res = applyDuplicateMerge(plan, [withFile], get);
  assert.equal(res.fileMoved, true);
  assert.equal(keep.doc_kind, 'pdf');
  assert.equal(keep.content_blake3, 'h1');
  assert.equal(keep.page_or_spine_cnt, 22);
  assert.equal(res.movedAnnotations, 3);
  assert.equal(extras.k.highlights?.length, 2);
  assert.equal(extras.k.boxAnnotations.length, 1);
  assert.equal(extras.k.inkStrokes?.[5]?.length, 1);
});

test('merge: same file moves ink; a different file keeps highlight and box text in comments', () => {
  const keep = doc({ id: 'k', content_blake3: 'h1' });
  const same = doc({ id: 's', content_blake3: 'h1', citekey: 'same' });
  const other = doc({ id: 'o', content_blake3: 'h9', citekey: 'preprint' });
  const extras: Record<string, DocExtraUserMeta> = {
    k: extra({ inkStrokes: { 1: [{ color: 'blue', points: [] }] } }),
    s: extra({ inkStrokes: { 1: [{ color: 'red', points: [] }], 2: [{ color: 'red', points: [] }] } }),
    o: extra({
      highlights: [{ id: 'h', page: 3, text: 'only here', comment: 'why?' } as never],
      boxAnnotations: [{ id: 'b', page: 6, text: 'table 1 note' } as never],
      inkStrokes: { 2: [{ color: 'green', points: [] }] },
    }),
  };
  const get = (d: DocRecord) => extras[d.id];
  const plan = planDuplicateMerge(keep, [same, other], get);
  assert.equal(plan.fileFromId, null);
  assert.deepEqual(plan.differentFileIds, ['o']);
  assert.equal(plan.annotationsMoved, 2);
  assert.equal(plan.annotationsAsText, 3);
  const res = applyDuplicateMerge(plan, [same, other], get);
  assert.equal(res.fileMoved, false);
  assert.equal(res.movedAnnotations, 2);
  assert.equal(extras.k.inkStrokes?.[1]?.length, 2);
  assert.equal(extras.k.inkStrokes?.[2]?.length, 1);
  assert.equal(res.notedAnnotations, 2);
  assert.equal(res.inkLeftBehind, 1);
  assert.match(extras.k.comments, /@preprint \(a different file\)/);
  assert.match(extras.k.comments, /\[p\.3\] only here \(why\?\)/);
  assert.match(extras.k.comments, /\[p\.6, box\] table 1 note/);
});

test('merge: browser copies compare file bytes when there is no hash', () => {
  const bytes = new Uint8Array([37, 80, 68, 70, 1, 2, 3]);
  const keep = doc({ id: 'k', content_blake3: null, localPdfBytes: bytes });
  const same = doc({ id: 's', content_blake3: null, localPdfBytes: new Uint8Array(bytes) });
  const differs = doc({ id: 'd', content_blake3: null, localPdfBytes: new Uint8Array([37, 80, 68, 70, 9]) });
  const plan = planDuplicateMerge(keep, [same, differs], () => extra());
  assert.deepEqual(plan.differentFileIds, ['d']);
});

test('import: a title match without a DOI also needs the year and first author to agree', () => {
  const have = { title: 'Introduction', year: 2009, authors_display: 'Kim, Peter; Dirks, Kurt' };
  assert.equal(sameWorkWithoutDoi(have, { title: 'introduction.', year: 2009, authors: ['Kim, P.'] }), true);
  assert.equal(sameWorkWithoutDoi(have, { title: 'Introduction', year: 2015, authors: ['Kim, P.'] }), false);
  assert.equal(sameWorkWithoutDoi(have, { title: 'Introduction', year: 2009, authors: ['Weick, Karl'] }), false);
  assert.equal(sameWorkWithoutDoi(have, { title: 'Introduction', year: null, authors: [] }), false);
  assert.equal(sameWorkWithoutDoi(have, { title: 'Introduction', year: 2009, authors: [] }), false);
  assert.equal(sameWorkWithoutDoi({ ...have, year: null }, { title: 'Introduction', year: 2009, authors: ['Kim, P.'] }), false);
  assert.equal(sameWorkWithoutDoi(have, { title: 'Conclusion', year: 2009, authors: ['Kim, P.'] }), false);
});

test('table view: touch targets and virtual spacers share a row height across densities', async () => {
  const { libraryRowHeight, windowStartForScroll } = await import('../../src/library_table_view');
  const densities = ['compact', 'comfortable', 'spacious'] as const;
  assert.deepEqual(densities.map(density => libraryRowHeight(density, false)), [24, 28, 40]);
  for (const density of densities) {
    const height = libraryRowHeight(density, true);
    assert.equal(height, 46);
    const offset = 76000 * height;
    const start = windowStartForScroll(offset, 15, height, { start: 0, end: 240 }, 100_000);
    assert.ok(start !== null && start <= 76000 && start + 240 >= 76015);
  }
});

test('table view: large libraries render a window that follows the selection and the scroll', async () => {
  const { tableWindow, windowStartForScroll, TABLE_WINDOW_ROWS } = await import('../../src/library_table_view');
  assert.deepEqual(tableWindow(100, 50, null), { start: 0, end: 100 });
  const w = tableWindow(100_000, 50_000, null);
  assert.equal(w.end - w.start, TABLE_WINDOW_ROWS);
  assert.ok(w.start <= 50_000 && 50_000 < w.end);
  assert.deepEqual(tableWindow(100_000, 99_999, null), { start: 100_000 - TABLE_WINDOW_ROWS, end: 100_000 });
  assert.equal(tableWindow(100_000, 5, 70_000).start, 70_000);
  // Scrolling inside the window keeps it; scrolling near its edge moves it around the viewport.
  const cur = { start: 1000, end: 1000 + TABLE_WINDOW_ROWS };
  assert.equal(windowStartForScroll(1100 * 28, 20, 28, cur, 100_000), null);
  const next = windowStartForScroll(5000 * 28, 20, 28, cur, 100_000);
  assert.ok(next !== null && next <= 5000 && 5020 <= next + TABLE_WINDOW_ROWS);
  assert.equal(windowStartForScroll(0, 20, 28, { start: 0, end: 100 }, 100), null);
});
