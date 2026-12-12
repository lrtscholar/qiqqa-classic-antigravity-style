import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ResolvedWork } from '../../src/metadata_resolve_core.ts';
import { doiInText, libraryMatch, rowsFromOpenAlex, rowsFromPdf } from '../../src/reader_refs_core.ts';
import { localModelProblem, translationPrompt } from '../../src/reader_translate.ts';

const work = (title: string, doi: string, year: number | null, authors: string[]): ResolvedWork => ({
  source: 'openalex', title, authors, year, venue: 'AMR', doi, volume: '', issue: '', pages: '', publisher: '', bibType: 'article', abstract: '', url: '', oaPdfUrl: '', citedBy: null,
});

const library = [
  { id: 'd1', title: 'An Integrative Model of Organizational Trust', doi: 'https://doi.org/10.5465/AMR.1995.9508080335', year: 1995 },
  { id: 'd2', title: 'Absorptive capacity: a new perspective on learning and innovation', doi: null, year: 1990 },
];

test('OpenAlex rows keep the paper’s reference order and skip works OpenAlex did not return', () => {
  const works = new Map([
    ['W2', work('Second', '10.1/two', 2001, ['Kim, Peter', 'Dirks, Kurt', 'Cooper, C.'])],
    ['W1', work('First', '', null, ['Ann Smith'])],
  ]);
  const rows = rowsFromOpenAlex(['W1', 'W3', 'W2'], works);
  assert.deepEqual(rows.map((r) => r.key), ['oa:W1', 'oa:W2']);
  assert.equal(rows[1].authors, 'Kim et al.');
  assert.equal(rows[0].authors, 'Smith');
});

test('PDF rows pick up a DOI written in the entry', () => {
  assert.equal(doiInText('Mayer, R. (1995). Trust. AMR, 20, 709–734. https://doi.org/10.5465/AMR.1995.9508080335.'), '10.5465/amr.1995.9508080335');
  assert.equal(doiInText('No identifier here'), '');
  const rows = rowsFromPdf([{ num: 1, text: 'Cohen, W. (1990). Absorptive capacity: A new perspective on learning and innovation. ASQ.', page: 12, top: 0.4, firstAuthor: 'Cohen', year: '1990a' }]);
  assert.equal(rows[0].year, 1990);
  assert.equal(rows[0].doi, '');
  assert.equal(rows[0].page, 12);
});

test('library matching: DOI first, then title (with year check), then title words inside raw text', () => {
  const [byDoi] = rowsFromOpenAlex(['W1'], new Map([['W1', work('Different title', '10.5465/amr.1995.9508080335', 1995, [])]]));
  assert.equal(libraryMatch(byDoi, library)?.id, 'd1');
  const [byTitle] = rowsFromOpenAlex(['W1'], new Map([['W1', work('Absorptive Capacity: A New Perspective on Learning and Innovation', '', 1990, [])]]));
  assert.equal(libraryMatch(byTitle, library)?.id, 'd2');
  const [wrongYear] = rowsFromOpenAlex(['W1'], new Map([['W1', work('Absorptive capacity: a new perspective on learning and innovation', '', 2005, [])]]));
  assert.equal(libraryMatch(wrongYear, library), null);
  const [raw] = rowsFromPdf([{ num: null, text: 'Cohen, W. M., & Levinthal, D. A. (1990). Absorptive capacity: A new perspective on learning and innovation. ASQ, 35, 128.', page: 9, top: 0.2, firstAuthor: 'Cohen', year: '1990' }]);
  assert.equal(libraryMatch(raw, library)?.id, 'd2');
  const [other] = rowsFromPdf([{ num: null, text: 'Someone (2001). Something else entirely.', page: 9, top: 0.2, firstAuthor: 'Someone', year: '2001' }]);
  assert.equal(libraryMatch(other, library), null);
});

test('translate explains a missing local model instead of pretending to work', () => {
  assert.match(localModelProblem({ enabled: false, chatModel: 'qwen', endpointUrl: 'http://127.0.0.1:11434' })!, /turned off/);
  assert.match(localModelProblem({ enabled: true, chatModel: ' ', endpointUrl: 'http://127.0.0.1:11434' })!, /No chat model/);
  assert.equal(localModelProblem({ enabled: true, chatModel: 'qwen2.5:7b', endpointUrl: 'http://127.0.0.1:11434' }), null);
  const p = translationPrompt('German');
  assert.match(p, /into German/);
  assert.match(p, /citations/);
});
