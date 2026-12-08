import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { lookupReferenceDetails } from '../../src/metadata_resolve';
import { MATCH_THRESHOLD } from '../../src/metadata_resolve_core';

// lookupReferenceDetails tries, in order: what the user typed, the record's DOI, a DOI printed in
// the PDF (only if the work it names is this PDF), an arXiv id, then the title. These tests answer
// Crossref and OpenAlex from memory and check which requests were made.

const TITLE = 'Absorptive Capacity: A New Perspective on Learning and Innovation';
const crossrefWork = {
  DOI: '10.2307/2393553',
  title: [TITLE],
  author: [{ family: 'Cohen', given: 'Wesley M.' }, { family: 'Levinthal', given: 'Daniel A.' }],
  issued: { 'date-parts': [[1990]] },
  'container-title': ['Administrative Science Quarterly'],
  type: 'journal-article',
};
const otherWork = { ...crossrefWork, DOI: '10.1000/other', title: ['Knowledge Spillovers in Regional Clusters'], author: [{ family: 'Roe', given: 'Jane' }] };

const realFetch = globalThis.fetch;
let calls: string[] = [];

function serve(): void {
  calls = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('api.crossref.org/works/10.2307%2F2393553')) return json({ status: 'ok', message: crossrefWork });
    if (url.includes('api.crossref.org/works/10.1000%2Fother')) return json({ status: 'ok', message: otherWork });
    if (url.includes('api.crossref.org/works?')) return json({ status: 'ok', message: { items: [otherWork] } });
    if (url.includes('api.openalex.org/works?')) return json({ results: [] });
    return json({}, 404);
  }) as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

const kind = (u: string) =>
  u.includes('/works?') ? 'search' : u.includes('2393553') ? 'doi:cohen' : u.includes('10.1000') ? 'doi:other' : u;

test('a DOI the user typed wins over everything else', async () => {
  serve();
  const r = await lookupReferenceDetails({ title: 'Some title here', authors: '', year: null, doi: '10.1000/other', manual: '10.2307/2393553' });
  assert.equal(r.status, 'matched');
  assert.equal(r.via, 'the DOI you entered');
  assert.deepEqual([...new Set(calls.map(kind))], ['doi:cohen']);
});

test("the record's DOI comes before the PDF and the title", async () => {
  serve();
  const r = await lookupReferenceDetails({ title: TITLE, authors: '', year: null, doi: '10.2307/2393553', pdfText: 'doi:10.1000/other' });
  assert.equal(r.via, "the record's DOI");
  assert.deepEqual([...new Set(calls.map(kind))], ['doi:cohen']);
});

test("a DOI printed in the PDF is used when the work is this PDF, and no title search follows", async () => {
  serve();
  const r = await lookupReferenceDetails({ title: 'scan_0001.pdf', authors: '', year: null, doi: null, pdfTitle: TITLE, pdfText: `${TITLE}\ndoi:10.2307/2393553` });
  assert.equal(r.status, 'matched');
  assert.equal(r.via, 'the DOI printed in the PDF');
  assert.ok(!calls.some((u) => kind(u) === 'search'));
});

test('a reply that prints the cited paper’s DOI goes to the title search and never matches that DOI', async () => {
  serve();
  const r = await lookupReferenceDetails({
    title: 'reply_cl.pdf',
    authors: '',
    year: null,
    doi: null,
    pdfTitle: 'A Comment on Absorptive Capacity Research',
    pdfText: `A Comment on Absorptive Capacity Research\nWe answer ${TITLE} (Cohen & Levinthal), doi:10.2307/2393553`,
  });
  assert.notEqual(r.status, 'matched');
  assert.equal(r.merged, null);
  assert.ok(calls.some((u) => kind(u) === 'doi:cohen'), 'the PDF DOI was checked first');
  assert.ok(calls.some((u) => kind(u) === 'search'), 'then the title was searched');
  assert.ok(r.candidates.some((c) => c.work.doi === '10.2307/2393553'), 'the cited work is offered for review only');
});

test('with no DOI anywhere, the title is searched', async () => {
  serve();
  const r = await lookupReferenceDetails({ title: 'Knowledge Spillovers in Regional Clusters', authors: 'Roe, Jane', year: null, doi: null });
  assert.equal(r.via, 'the title');
  assert.ok(calls.every((u) => kind(u) === 'search' || kind(u) === 'doi:other'));
});

test('a reply whose PDF DOI was refused is not auto-filled with the original through the title search', async () => {
  calls = [];
  const replyTitle = `${TITLE}: A Reply`;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('api.crossref.org/works/10.2307%2F2393553')) return json({ status: 'ok', message: crossrefWork });
    // The title search finds only the original paper, whose title is nearly the reply's.
    if (url.includes('api.crossref.org/works?')) return json({ status: 'ok', message: { items: [crossrefWork] } });
    if (url.includes('api.openalex.org/works?')) return json({ results: [] });
    return json({}, 404);
  }) as typeof fetch;
  const r = await lookupReferenceDetails({
    title: 'reply.pdf',
    authors: 'Cohen, Wesley M.',
    year: 1990,
    doi: null,
    pdfTitle: replyTitle,
    pdfText: `${replyTitle}\nWe answer the critics of doi:10.2307/2393553`,
  });
  assert.ok(calls.some((u) => kind(u) === 'search'), 'the title was searched');
  assert.equal(r.status, 'choose', 'the person chooses; nothing is filled in');
  assert.equal(r.merged, null);
  assert.ok(r.score < MATCH_THRESHOLD, `score ${r.score}`);
});
