import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUTO_APPLY_THRESHOLD,
  confirmsPdf,
  titleAppearsInText,
  bestQueryTitle,
  displayNameToFamilyGiven,
  findArxivIdsInText,
  findDoisInText,
  isPlaceholder,
  MATCH_THRESHOLD,
  mergeWorks,
  normalizeDoi,
  parseCrossrefResponse,
  parseOpenAlexResponse,
  proposeChanges,
  rankCandidates,
  scoreCandidate,
  titleSimilarity,
  type CurrentDetails,
} from '../../src/metadata_resolve_core';
import { withPoliteParams, validateScholarlyApiSettings } from '../../src/scholarly_api_settings';

// Shapes follow the public Crossref /works and OpenAlex /works responses for a real article.
const crossrefOne = {
  status: 'ok',
  message: {
    DOI: '10.2307/2393553',
    title: ['Absorptive Capacity: A New Perspective on Learning and Innovation'],
    author: [
      { family: 'Cohen', given: 'Wesley M.' },
      { family: 'Levinthal', given: 'Daniel A.' },
    ],
    issued: { 'date-parts': [[1990, 3]] },
    'container-title': ['Administrative Science Quarterly'],
    publisher: 'JSTOR',
    type: 'journal-article',
    volume: '35',
    issue: '1',
    page: '128-152',
    URL: 'https://doi.org/10.2307/2393553',
    'is-referenced-by-count': 30000,
  },
};

const openAlexOne = {
  id: 'https://openalex.org/W0000000001',
  doi: 'https://doi.org/10.2307/2393553',
  title: 'Absorptive Capacity: A New Perspective on Learning and Innovation',
  publication_year: 1990,
  type: 'article',
  authorships: [{ author: { display_name: 'Wesley M. Cohen' } }, { author: { display_name: 'Daniel A. Levinthal' } }],
  primary_location: { source: { display_name: 'Administrative Science Quarterly', host_organization_name: 'SAGE Publishing' }, landing_page_url: 'https://doi.org/10.2307/2393553' },
  biblio: { volume: '35', issue: '1', first_page: '128', last_page: '128' },
  cited_by_count: 31000,
  abstract_inverted_index: { Firms: [0], learn: [1], 'externally.': [2] },
};

test('Crossref single-work and list responses parse; markup and dashes are cleaned', () => {
  const [w] = parseCrossrefResponse(crossrefOne);
  assert.equal(w.title, 'Absorptive Capacity: A New Perspective on Learning and Innovation');
  assert.deepEqual(w.authors, ['Cohen, Wesley M.', 'Levinthal, Daniel A.']);
  assert.equal(w.year, 1990);
  assert.equal(w.pages, '128–152');
  assert.equal(w.bibType, 'article');
  assert.equal(w.doi, '10.2307/2393553');
  const list = parseCrossrefResponse({ message: { items: [crossrefOne.message, { title: ['<i>Italic</i> title'], DOI: '10.1/X' }, { DOI: '10.1/notitle' }] } });
  assert.equal(list.length, 2);
  assert.equal(list[1].title, 'Italic title');
  assert.equal(list[1].year, null, 'no date: the year stays empty');
  assert.deepEqual(parseCrossrefResponse(null), []);
  assert.deepEqual(parseCrossrefResponse({ message: 'error' }), []);
});

test('OpenAlex works parse, with abstract rebuilt and names turned to Family, Given', () => {
  const [w] = parseOpenAlexResponse(openAlexOne);
  assert.equal(w.doi, '10.2307/2393553');
  assert.deepEqual(w.authors, ['Cohen, Wesley M.', 'Levinthal, Daniel A.']);
  assert.equal(w.abstract, 'Firms learn externally.');
  assert.equal(w.pages, '128', 'equal first and last page is one page');
  assert.equal(parseOpenAlexResponse({ results: [openAlexOne, { title: null }] }).length, 1);
  assert.equal(displayNameToFamilyGiven('Plato'), 'Plato');
  assert.equal(displayNameToFamilyGiven('Doe, Jane'), 'Doe, Jane');
});

test('DOIs and arXiv IDs are found in PDF text, including a DOI broken at a line end', () => {
  const text = 'Journal of X\nhttps://doi.org/10.1177/0001839219-\n832310 Received 2019\ndoi:10.1177/00018392198-32310 ignore\nSee also DOI 10.1002/smj.4250050207.';
  const found = findDoisInText(text);
  assert.ok(found.includes('10.1177/0001839219-832310'));
  assert.ok(found.includes('10.1002/smj.4250050207'), 'trailing full stop is not part of the DOI');
  assert.deepEqual(findArxivIdsInText('arXiv:2504.10258v2 [cs.CL]'), ['2504.10258']);
  assert.deepEqual(findDoisInText('no identifiers here'), []);
  assert.equal(normalizeDoi('https://dx.doi.org/10.1/ABC.'), '10.1/abc');
});

test('title similarity and scoring separate the right work from near misses', () => {
  assert.equal(titleSimilarity('Absorptive capacity: a new perspective', 'ABSORPTIVE CAPACITY — A New Perspective'), 1);
  assert.ok(titleSimilarity('Absorptive capacity: A new perspective on learning and innovation', 'Absorptive capacity: a review') < 0.5);
  const q = { title: 'Absorptive capacity a new perspective on learning and innovation', authors: 'Cohen, W.; Levinthal, D.', year: 1990 };
  const [right] = parseCrossrefResponse(crossrefOne);
  const wrong = { ...right, title: 'Absorptive capacity: a new perspective on learning and innovation revisited', authors: ['Zahra, Shaker'], year: 2002 };
  assert.ok(scoreCandidate(q, right) >= AUTO_APPLY_THRESHOLD);
  assert.ok(scoreCandidate(q, wrong) < MATCH_THRESHOLD, 'other authors and year pull a similar title below the threshold');
  assert.equal(rankCandidates(q, [wrong, right])[0].work, right);
});

test('merge prefers Crossref fields and fills gaps from OpenAlex', () => {
  const merged = mergeWorks([...parseOpenAlexResponse(openAlexOne), ...parseCrossrefResponse(crossrefOne)])!;
  assert.equal(merged.values.pages, '128–152');
  assert.equal(merged.from.pages, 'crossref');
  assert.equal(merged.values.abstract, 'Firms learn externally.');
  assert.equal(merged.from.abstract, 'openalex');
  assert.equal(merged.values.publisher, 'JSTOR');
  assert.equal(merged.citedBy, 31000);
  assert.equal(merged.url, 'https://doi.org/10.2307/2393553');
  assert.equal(mergeWorks([]), null);
});

test('proposed changes skip equal fields and tick only gaps and import placeholders', () => {
  const merged = mergeWorks(parseCrossrefResponse(crossrefOne))!;
  const current: CurrentDetails = {
    title: 'cohen levinthal 1990',
    authors: '',
    year: 1990,
    venue: 'Admin Sci Q',
    doi: 'https://doi.org/10.2307/2393553',
    abstract: 'Imported cohen_levinthal_1990.pdf (812 KB). Press Find in Properties to look up its details.',
    volume: '35',
    issue: '',
    pages: '',
    publisher: '',
  };
  const changes = proposeChanges(current, merged);
  const by = Object.fromEntries(changes.map((c) => [c.field, c]));
  assert.equal(by.doi, undefined, 'same DOI in another spelling is not a change');
  assert.equal(by.year, undefined);
  assert.equal(by.volume, undefined);
  assert.equal(by.authors.fillsGap, true);
  assert.equal(by.venue.fillsGap, false, 'a different non-empty value is proposed but not ticked');
  assert.equal(by.title.fillsGap, false);
  assert.ok(isPlaceholder('abstract', current.abstract));
  assert.ok(isPlaceholder('title', 'smith_2020_final.pdf'));
  assert.equal(bestQueryTitle('smith_2020_final', 'Dynamic capabilities and strategic management'), 'Dynamic capabilities and strategic management');
  assert.equal(bestQueryTitle('Dynamic capabilities and strategic management', 'Journal of Something'), 'Dynamic capabilities and strategic management');
});

test('polite parameters reach only the service they are for', () => {
  const s = validateScholarlyApiSettings({ contactEmail: 'lab@example.org', openAlexApiKey: 'abcDEF123456', lookupOnImport: true, extra: 1 })!;
  assert.equal(new URL(withPoliteParams('https://api.crossref.org/works?query=x', s)).searchParams.get('mailto'), 'lab@example.org');
  assert.equal(new URL(withPoliteParams('https://api.openalex.org/works?search=x', s)).searchParams.get('api_key'), 'abcDEF123456');
  assert.equal(withPoliteParams('https://api.semanticscholar.org/graph/v1/paper/search?query=x', s), 'https://api.semanticscholar.org/graph/v1/paper/search?query=x');
  assert.equal(new URL(withPoliteParams('https://api.openalex.org/works?search=x', s)).searchParams.get('mailto'), null);
  const bad = validateScholarlyApiSettings({ contactEmail: 'not an email', openAlexApiKey: 'x y', lookupOnImport: 'yes' })!;
  assert.deepEqual(bad, { contactEmail: '', openAlexApiKey: '', lookupOnImport: false });
  assert.equal(validateScholarlyApiSettings([]), null);
});

test('a DOI found in a PDF counts only when the work it names is this PDF', () => {
  const title = 'Absorptive Capacity: A New Perspective on Learning and Innovation';
  const own = 'ABSORPTIVE CAPACITY: A NEW PERSPECTIVE ON\nLEARNING AND INNOVATION\nWesley M. Cohen\nAbstract\nIn this paper we argue...';
  const cites = 'Knowledge Spillovers in Regional Clusters\nWe build on Cohen and Levinthal (1990), doi:10.2307/2393553';
  // A reply: page 1 prints the title and DOI of the paper it answers, right next to each other.
  const reply =
    'Comment on Absorptive Capacity: A New Perspective on Learning and Innovation (Cohen & Levinthal, 1990), ' +
    'https://doi.org/10.2307/2393553\nJane Roe\nAbstract\nWe question...';
  assert.ok(titleAppearsInText(title, own));
  // The PDF's own title or the record's real title confirms it.
  assert.equal(confirmsPdf(title, { title: 'scan_0001.pdf', pdfTitle: 'Absorptive capacity: a new perspective on learning and innovation' }), 'confirmed');
  assert.equal(confirmsPdf(title, { title: 'Absorptive capacity: a new perspective on learning and innovation' }), 'confirmed');
  // A PDF title that is another paper's: no, even when the cited title is printed on page 1.
  assert.equal(confirmsPdf(title, { title: 'spillovers_wp.pdf', pdfTitle: 'Knowledge Spillovers in Regional Clusters', pdfText: cites }), 'no');
  assert.equal(confirmsPdf(title, { title: 'reply_cl.pdf', pdfTitle: 'Comment on a classic', pdfText: reply }), 'no');
  // No PDF title and no real record title: the text alone is only enough for review, and
  // never when the title sits next to the DOI (a citation) or after the Abstract heading.
  assert.equal(confirmsPdf(title, { title: 'scan_0001.pdf', pdfText: own }), 'review');
  assert.equal(confirmsPdf(title, { title: 'reply_cl.pdf', pdfText: reply }), 'no');
  assert.equal(confirmsPdf(title, { title: 'x_y.pdf', pdfText: `Some other paper\nAbstract\nAs ${title} showed...` }), 'no');
  assert.equal(confirmsPdf('', { title: 'x', pdfText: own }), 'no');
  // Replies and comments carry the original's title inside their own (Dice >= 0.82): never confirmed.
  for (const replyTitle of [
    `Comment on ${title}`,
    `${title}: A Reply`,
    `Response to Smith: ${title}`,
    `Erratum: ${title}`,
    `Correction: ${title}`,
    `Addendum: ${title}`,
    `Retracted: ${title}`,
    `Expression of Concern: ${title}`,
    `Discussion of ${title}`,
    `${title} Revisited`,
    `${title}: Reconsidered`,
    `Revisiting ${title}`,
    `Reconsidering ${title}`,
    `Re-examining ${title}`,
    `Re-Examination of ${title}`,
    `Rebuttal: ${title}`,
    `Withdrawal: ${title}`,
    `Clarification: ${title}`,
    `Editorial: ${title}`,
    `Critique of ${title}`,
    `${title}: A Replication`,
    `Replication of ${title}`,
    `Update to: ${title}`,
    `A Note on ${title}`,
    `Publisher's Note: ${title}`,
  ]) {
    assert.equal(confirmsPdf(title, { title: 'reply.pdf', pdfTitle: replyTitle, pdfText: reply }), 'no', replyTitle);
    // A record title may be one the person typed: it never confirms, but it does not veto either.
    assert.notEqual(confirmsPdf(title, { title: replyTitle }), 'confirmed', replyTitle);
    assert.ok(scoreCandidate({ title: replyTitle, authors: '', year: null }, { title } as never) < MATCH_THRESHOLD, replyTitle);
  }
  // The PDF's own title confirms even if the person typed a notice-like record title.
  assert.equal(confirmsPdf(title, { title: `Revisiting ${title}`, pdfTitle: title }), 'confirmed');
  // Any extra word at all, even a harmless one, is only enough for review.
  assert.equal(confirmsPdf(title, { title: 'x.pdf', pdfTitle: `${title} Today` }), 'review');
  assert.equal(confirmsPdf(title, { title: 'x.pdf', pdfTitle: title.replace('Absorptive ', '') }), 'review');
  // A close but different title (two extra words) is only enough for review.
  assert.equal(confirmsPdf(title, { title: 'x.pdf', pdfTitle: `${title} in Small Firms` }), 'review');
  // A paper whose own title has the marker is still itself.
  const revisited = 'Organizational Routines Revisited: Stability and Change in Practice';
  assert.equal(confirmsPdf(revisited, { title: 'x.pdf', pdfTitle: revisited }), 'confirmed');
});

test('a title search never lets a reply, correction or notice stand in for the work it is about', () => {
  const original = { source: 'crossref' as const, title: 'Absorptive Capacity: A New Perspective on Learning and Innovation', authors: ['Cohen, Wesley M.'], year: 1990 };
  const work = (title: string) => ({ ...original, title }) as unknown as Parameters<typeof scoreCandidate>[1];
  for (const notice of ['Comment on Absorptive Capacity: A New Perspective on Learning and Innovation', 'Correction: Absorptive Capacity: A New Perspective on Learning and Innovation', 'Absorptive Capacity: A New Perspective on Learning and Innovation Revisited']) {
    // Searching for the reply finds the original, and the other way round: both stay below a match.
    assert.ok(scoreCandidate({ title: notice, authors: 'Cohen, W.', year: 1990 }, work(original.title)) < MATCH_THRESHOLD, notice);
    assert.ok(scoreCandidate({ title: original.title, authors: 'Cohen, W.', year: 1990 }, work(notice)) < MATCH_THRESHOLD, notice);
  }
  assert.ok(scoreCandidate({ title: original.title, authors: 'Cohen, W.', year: 1990 }, work(original.title)) >= AUTO_APPLY_THRESHOLD);
  // One extra word: still a match to offer, but below the bulk auto-fill line.
  const extra = scoreCandidate({ title: `${original.title} in Practice`, authors: 'Cohen, W.', year: 1990 }, work(original.title));
  assert.ok(extra >= MATCH_THRESHOLD && extra < AUTO_APPLY_THRESHOLD, String(extra));
});
