import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import {
  estimateReadingMinutes,
  exportDocsAsCslJson,
  formatDocCitekeyByPattern,
  parseUniversalBibliographyText,
} from '../../src/library_pro';
import { extractAcronymsFromCorpus } from '../../src/reader_pro_inspector';

const doc = (over: Partial<DocRecord> = {}): DocRecord =>
  ({
    id: 'd1',
    title: 'The Dynamics of Trust Repair',
    authors_display: 'Kim, Peter and Dirks, Kurt',
    year: 2009,
    venue: 'Academy of Management Review',
    page_or_spine_cnt: 20,
    citekey: 'kim2009',
    doi: '10.5465/amr.2009.36982628',
    abstract_text: '',
    ...over,
  }) as DocRecord;

test('formatDocCitekeyByPattern builds keys per pattern and de-duplicates with letters', () => {
  const used = new Set<string>();
  assert.equal(formatDocCitekeyByPattern(doc(), 'auth_year', used), 'kim2009');
  assert.equal(formatDocCitekeyByPattern(doc(), 'auth_year', used), 'kim2009a');
  assert.equal(formatDocCitekeyByPattern(doc(), 'auth_year', used), 'kim2009b');
  assert.equal(formatDocCitekeyByPattern(doc(), 'auth_underscore_year_venue', new Set()), 'kim_2009_amr');
  assert.equal(formatDocCitekeyByPattern(doc(), 'upper_auth_year', new Set()), 'KIM2009dynamics');
});

test('estimateReadingMinutes scales with pages and has a floor', () => {
  assert.equal(estimateReadingMinutes(doc({ page_or_spine_cnt: 20 })), 46);
  assert.equal(estimateReadingMinutes(doc({ page_or_spine_cnt: 1 })), 3);
});

test('exportDocsAsCslJson splits "Family, Given" and "Given Family" names', () => {
  const [item] = JSON.parse(exportDocsAsCslJson([doc({ authors_display: 'Kim, Peter; Kurt T. Dirks' })]));
  assert.deepEqual(item.author, [
    { family: 'Kim', given: 'Peter' },
    { family: 'Dirks', given: 'Kurt T.' },
  ]);
  assert.deepEqual(item.issued, { 'date-parts': [[2009]] });
  assert.equal(item.DOI, '10.5465/amr.2009.36982628');
});

test('parseUniversalBibliographyText round-trips CSL-JSON', () => {
  const [rec] = parseUniversalBibliographyText(exportDocsAsCslJson([doc()]));
  assert.equal(rec.title, 'The Dynamics of Trust Repair');
  assert.deepEqual(rec.authors, ['Kim, Peter', 'Dirks, Kurt']);
  assert.equal(rec.year, 2009);
});

test('parseUniversalBibliographyText reads RIS and BibTeX', () => {
  const ris = 'TY  - JOUR\nTI  - Paper One\nAU  - Smith, J\nPY  - 2021\nJO  - AMJ\nER  - \nTY  - JOUR\nTI  - Paper Two\nER  - ';
  const r = parseUniversalBibliographyText(ris);
  assert.equal(r.length, 2);
  assert.deepEqual([r[0].title, r[0].authors, r[0].year, r[0].venue], ['Paper One', ['Smith, J'], 2021, 'AMJ']);
  assert.deepEqual(r[1].authors, ['Unknown']);
  const bib = '@article{a, title={Voice and Silence}, author={Morrison, E and Milliken, F}, year={2000}, journal={AMR}}';
  const [b] = parseUniversalBibliographyText(bib);
  assert.deepEqual([b.title, b.authors, b.year, b.venue], ['Voice and Silence', ['Morrison, E', 'Milliken, F'], 2000, 'AMR']);
  assert.deepEqual(parseUniversalBibliographyText('   '), []);
});

test('extractAcronymsFromCorpus finds defined acronyms and known ones, sorted', () => {
  const out = extractAcronymsFromCorpus('We apply Psychological Contract Breach (PCB) and report each DOI.');
  assert.deepEqual(out, [
    { acronym: 'DOI', expansion: 'Digital Object Identifier' },
    { acronym: 'PCB', expansion: 'Psychological Contract Breach' },
  ]);
});
