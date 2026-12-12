import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  detectBibFormat,
  latexToText,
  parseBibliographyText,
  parseBibtexRecords,
  parseEndnoteXmlRecords,
  parseNbibRecords,
  parseRisRecords,
  balanceBraces,
  recordToBibtex,
  recordsToEndnoteXml,
  splitBibtexNames,
} from '../../src/bib_formats';

const BIB = String.raw`
@string{amr = "Academy of Management Review"}
@comment{ignored}
@article{kim2009,
  title = {The {Dynamics} of Trust Repair: {A} Study},
  author = {Kim, Peter H. and Dirks, Kurt T. and Cooper, Cecily D.},
  journal = amr,
  year = 2009,
  volume = {34}, number = {3},
  pages = {401--422},
  doi = {https://doi.org/10.5465/AMR.2009.40631887},
  keywords = {trust; repair, apology},
}
@inproceedings{m\"uller2020,
  title = "M{\"u}ller's {GPU} paper",
  author = {M{\"u}ller, J{\"o}rg and {World Health Organization}},
  booktitle = {Proc. ICML},
  date = {2020-07-01},
}
`;

test('BibTeX: nested braces, @string macros, accents, multiple fields', () => {
  const recs = parseBibtexRecords(BIB);
  assert.equal(recs.length, 2);
  const [a, b] = recs;
  assert.equal(a.title, 'The Dynamics of Trust Repair: A Study');
  assert.deepEqual(a.authors, ['Kim, Peter H.', 'Dirks, Kurt T.', 'Cooper, Cecily D.']);
  assert.equal(a.venue, 'Academy of Management Review');
  assert.equal(a.year, 2009);
  assert.equal(a.volume, '34');
  assert.equal(a.issue, '3');
  assert.equal(a.pages, '401–422');
  assert.equal(a.doi, '10.5465/AMR.2009.40631887');
  assert.deepEqual(a.keywords, ['trust', 'repair', 'apology']);
  assert.equal(a.citekey, 'kim2009');
  assert.equal(b.title, "Müller's GPU paper");
  assert.deepEqual(b.authors, ['Müller, Jörg', 'World Health Organization']);
  assert.equal(b.year, 2020);
  assert.equal(b.entryType, 'inproceedings');
});

test('splitBibtexNames keeps "and" inside braces', () => {
  assert.deepEqual(splitBibtexNames('{Smith and Sons Ltd} and Doe, Jane and others'), ['Smith and Sons Ltd', 'Doe, Jane']);
  assert.equal(latexToText('Caf\\\'{e} \\& Co'), 'Café & Co');
});

test('RIS: SP/EP pages, keywords, continuation lines and TY mapping', () => {
  const ris = [
    'TY  - BOOK',
    'TI  - Organizations',
    'AU  - March, James G.',
    'AU  - Simon, Herbert A.',
    'PY  - 1958///',
    'PB  - Wiley',
    'KW  - decision making',
    'ER  - ',
    'TY  - JOUR',
    'T1  - A behavioral model',
    'A1  - Simon, Herbert A.',
    'JO  - Quarterly Journal of Economics',
    'SP  - 99',
    'EP  - 118',
    'AB  - First line',
    '      continues here',
    'DO  - 10.2307/1884852',
    'ER  - ',
  ].join('\n');
  const recs = parseRisRecords(ris);
  assert.equal(recs.length, 2);
  assert.equal(recs[0].entryType, 'book');
  assert.equal(recs[0].publisher, 'Wiley');
  assert.equal(recs[0].year, 1958);
  assert.deepEqual(recs[0].keywords, ['decision making']);
  assert.equal(recs[1].pages, '99–118');
  assert.equal(recs[1].abstract_text, 'First line continues here');
  assert.equal(recs[1].doi, '10.2307/1884852');
});

test('PubMed .nbib: FAU authors, DOI from LID, MeSH keywords, wrapped abstract', () => {
  const nbib = [
    'PMID- 12345678',
    'TI  - Effects of sleep on memory consolidation: a randomized',
    '      controlled trial.',
    'AB  - Background text',
    '      more text.',
    'FAU - Walker, Matthew P',
    'AU  - Walker MP',
    'FAU - Stickgold, Robert',
    'AU  - Stickgold R',
    'DP  - 2004 Jan',
    'JT  - Neuron',
    'TA  - Neuron',
    'VI  - 44',
    'IP  - 1',
    'PG  - 121-33',
    'LID - 10.1016/j.neuron.2004.08.031 [doi]',
    'MH  - *Memory/physiology',
    'OT  - sleep',
    '',
    'PMID- 87654321',
    'TI  - Second record.',
    'DP  - 2010',
    'JT  - Science',
  ].join('\n');
  const recs = parseNbibRecords(nbib);
  assert.equal(recs.length, 2);
  const r = recs[0];
  assert.equal(r.title, 'Effects of sleep on memory consolidation: a randomized controlled trial');
  assert.deepEqual(r.authors, ['Walker, Matthew P', 'Stickgold, Robert']);
  assert.equal(r.year, 2004);
  assert.equal(r.venue, 'Neuron');
  assert.equal(r.doi, '10.1016/j.neuron.2004.08.031');
  assert.equal(r.pmid, '12345678');
  assert.equal(r.pages, '121–33');
  assert.deepEqual(r.keywords, ['sleep', 'Memory']);
  assert.equal(recs[1].venue, 'Science');
  assert.equal(detectBibFormat(nbib), 'nbib');
});

test('EndNote XML: style wrappers, entities, ref-type and DOI', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?><xml><records><record>
    <ref-type name="Journal Article">17</ref-type>
    <contributors><authors><author><style face="normal" font="default" size="100%">Weick, Karl E.</style></author>
    <author>Sutcliffe, Kathleen M.</author></authors></contributors>
    <titles><title><style face="normal">Organizing &amp; the process of sensemaking</style></title>
    <secondary-title>Organization Science</secondary-title></titles>
    <volume>16</volume><number>4</number><pages>409-421</pages>
    <dates><year>2005</year></dates>
    <electronic-resource-num>10.1287/orsc.1050.0133</electronic-resource-num>
    <keywords><keyword>sensemaking</keyword></keywords>
    <urls><related-urls><url>https://example.org/x</url></related-urls></urls>
  </record><record><titles><title>Second</title></titles><ref-type name="Book">6</ref-type></record></records></xml>`;
  assert.equal(detectBibFormat(xml, 'export.xml'), 'endnote-xml');
  const recs = parseEndnoteXmlRecords(xml);
  assert.equal(recs.length, 2);
  assert.equal(recs[0].title, 'Organizing & the process of sensemaking');
  assert.deepEqual(recs[0].authors, ['Weick, Karl E.', 'Sutcliffe, Kathleen M.']);
  assert.equal(recs[0].venue, 'Organization Science');
  assert.equal(recs[0].pages, '409–421');
  assert.equal(recs[0].doi, '10.1287/orsc.1050.0133');
  assert.equal(recs[0].url, 'https://example.org/x');
  assert.equal(recs[1].entryType, 'book');
});

test('quoted parentheses in a parenthesized BibTeX entry keep all fields and later entries', () => {
  const bib = [
    '@book(k, title="A study of ) and ( in sequence", publisher="An {imprint )} name", year=2021)',
    '@article{next, title={The next study}, year={2024}}',
    '@comment(This comment has an unmatched " quote)',
    '@misc(third, title={Quotes " inside a braced value}, year=2025)',
  ].join('\n');
  const { records } = parseBibliographyText(bib, 'sample.bib');
  assert.deepEqual(records.map((record) => [record.title, record.publisher, record.year]), [
    ['A study of ) and ( in sequence', 'An imprint ) name', 2021],
    ['The next study', undefined, 2024],
    ['Quotes " inside a braced value', undefined, 2025],
  ]);
});

test('CSL-JSON via parseBibliographyText (single object and array)', () => {
  const one = parseBibliographyText(
    JSON.stringify({ title: 'X', author: [{ family: 'Doe', given: 'J' }], issued: { 'date-parts': [[2021]] }, page: '1-9', volume: 3 }),
    'item.json'
  );
  assert.equal(one.format, 'csl-json');
  assert.equal(one.records[0].authors[0], 'Doe, J');
  assert.equal(one.records[0].pages, '1–9');
  assert.equal(one.records[0].volume, '3');
  assert.equal(parseBibliographyText('not a bibliography').format, null);
});

test('recordToBibtex keeps the fields a file carried', () => {
  const [r] = parseBibtexRecords(BIB);
  const out = recordToBibtex(r, 'kim2009trust');
  assert.match(out, /^@article\{kim2009trust,/);
  assert.match(out, /pages = \{401--422\}/);
  assert.match(out, /volume = \{34\}/);
  const round = parseBibtexRecords(out)[0];
  assert.equal(round.title, r.title);
  assert.deepEqual(round.authors, r.authors);
});

test('EndNote XML export round-trips through the importer, escaping markup', () => {
  const rec = {
    title: 'Trust & <Repair>',
    authors: ['Kim, Peter H.', 'Dirks, Kurt T.'],
    year: 2009,
    venue: 'Academy of Management Review',
    doi: '10.5465/amr.2009.0001',
    abstract_text: 'We argue "blame" matters.',
    entryType: 'article',
    volume: '34',
    issue: '3',
    pages: '401–422',
    publisher: 'AOM',
    isbn: undefined,
    url: 'https://example.org/a?b=1&c=2',
    keywords: ['trust', 'repair'],
    citekey: 'kim2009',
  };
  const xml = recordsToEndnoteXml([rec]);
  assert.match(xml, /Trust &amp; &lt;Repair&gt;/);
  assert.equal(detectBibFormat(xml, 'x.xml'), 'endnote-xml');
  const [back] = parseEndnoteXmlRecords(xml);
  assert.equal(back.title, rec.title);
  assert.deepEqual(back.authors, rec.authors);
  assert.equal(back.year, 2009);
  assert.equal(back.venue, rec.venue);
  assert.equal(back.doi, rec.doi);
  assert.equal(back.volume, '34');
  assert.equal(back.issue, '3');
  assert.equal(back.pages, '401–422');
  assert.equal(back.url, rec.url);
  assert.deepEqual(back.keywords, ['trust', 'repair']);
  assert.equal(back.citekey, 'kim2009');
  assert.equal(back.abstract_text, rec.abstract_text);
});

test('BibTeX writer keeps balanced case-protecting braces; EndNote XML drops forbidden control characters', () => {
  assert.equal(balanceBraces('The {DNA} of {Trust}'), 'The {DNA} of {Trust}');
  assert.equal(balanceBraces('Broken } and { open'), 'Broken  and  open');
  assert.equal(balanceBraces('{{nested}} ok'), '{{nested}} ok');
  assert.equal(balanceBraces('Set \\{x\\} and {Y}'), 'Set \\{x\\} and {Y}');
  assert.equal(balanceBraces('Lone \\} stays'), 'Lone \\} stays');
  assert.equal(balanceBraces('ends with \\'), 'ends with ');
  // Parsed record fields are plain text (the parser already read the braces), so a brace left
  // in one is a literal character and is escaped (fix round 2): the entry stays balanced.
  const bib = recordToBibtex({ title: 'The {DNA} of trust}', authors: [], year: 2020, venue: '', doi: '', abstract_text: '' }, 'k');
  assert.match(bib, /title = \{The \\\{DNA\\\} of trust\\\}\},/);
  const xml = recordsToEndnoteXml([{ title: 'Bad\u0001 char\u000b here', authors: [], year: null, venue: '', doi: '', abstract_text: 'tab\tand\nnewline' }]);
  assert.ok(!/[\u0001\u000b]/.test(xml));
  assert.match(xml, /Bad char here/);
  assert.match(xml, /tab\tand\nnewline/);
});
