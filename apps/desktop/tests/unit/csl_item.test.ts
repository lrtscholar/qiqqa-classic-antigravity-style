import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ITEM_TYPES,
  applyItemToDoc,
  creatorsOf,
  displayFieldsOf,
  formatItemDate,
  itemOf,
  naturalCompare,
  parseItemDate,
  setCreators,
  withField,
  yearOfItemDate,
  type CslItem,
} from '../../src/csl_item.ts';
import { bibtexFieldsToCsl, cslToBibtex, cslToRis, recordToCsl, risTagsToCsl } from '../../src/csl_formats.ts';
import { parseBibtexRecords, parseCslJsonRecords, parseRisRecords } from '../../src/bib_formats.ts';
import type { DocRecord } from '../../src/bridge.ts';

const REQUIRED_TYPES = [
  'article-journal', 'article-magazine', 'article-newspaper', 'book', 'chapter', 'paper-conference', 'thesis', 'report',
  'webpage', 'dataset', 'software', 'patent', 'manuscript', 'article', 'legal_case', 'legislation', 'speech', 'interview',
  'motion_picture', 'map', 'entry-encyclopedia', 'entry-dictionary', 'review', 'personal_communication', 'standard',
  'broadcast', 'document',
];

function doc(over: Partial<DocRecord> = {}): DocRecord {
  return {
    id: 'd1', doc_kind: 'vanilla', title: 'Trust repair', authors_display: 'Kim, Peter; Dirks, Kurt', year: 2009, venue: 'AMR',
    reading_stage: 'Unread', rating: 0, is_favourite: false, page_or_spine_cnt: 0, citekey: 'kim2009', doi: '10.5465/x',
    tags: [], auto_tags: [], abstract_text: '', excerpt_html: '', portals: [], ...over,
  };
}

/** A rich item using every field of its type, two names per role, and a full date. */
function richItem(type: string): CslItem {
  const def = ITEM_TYPES.find((t) => t.id === type)!;
  let item: CslItem = { type };
  for (const f of def.fields) {
    if (f === 'issued') item.issued = { 'date-parts': [[2019, 4, 12]] };
    else if (f === 'accessed') item.accessed = { 'date-parts': [[2024, 1, 2]] };
    else if (f === 'page') item.page = '101-118';
    else if (f === 'ISSN') item.ISSN = '1234-567X';
    else if (f === 'ISBN') item.ISBN = '978-0-12-345678-9';
    else if (f === 'URL') item.URL = 'https://example.org/a?b=1';
    else if (f === 'DOI') item.DOI = '10.1000/xyz123';
    else if (f === 'note') item.note = 'First line\nSecond line';
    else item[f] = `${f} value ${type}`;
  }
  item = setCreators(item, [
    { family: 'Kim', given: 'Peter H.', role: 'author' },
    { family: '', given: '', literal: 'World Health Organization', role: 'author' },
    { family: 'Poe', given: 'Ed', role: 'editor' },
    { family: 'Lin', given: 'Mei', role: 'translator' },
    { family: 'Sato', given: 'Ken', role: 'collection-editor' },
    { family: 'Diaz', given: 'Ana', role: 'contributor' },
    { family: 'Obi', given: 'Chi', role: 'reviewed-author' },
  ]);
  return item;
}

test('the item type set covers every type the library offers', () => {
  const ids = ITEM_TYPES.map((t) => t.id);
  for (const t of REQUIRED_TYPES) assert.ok(ids.includes(t), t);
  for (const t of ITEM_TYPES) assert.ok(t.fields.includes('title') && t.fields.includes('issued') && t.fields.includes('note'));
});

test('EDTF-style dates read and write back; unknown text is kept raw', () => {
  for (const s of ['2019', '2019-04', '2019-04-12', '2019/2020', '2019-04~']) assert.equal(formatItemDate(parseItemDate(s)), s);
  assert.deepEqual(parseItemDate('2019-04-12'), { 'date-parts': [[2019, 4, 12]] });
  assert.deepEqual(parseItemDate('Spring 1850'), { raw: 'Spring 1850' });
  assert.deepEqual(parseItemDate('2019-13'), { raw: '2019-13' });
  assert.equal(yearOfItemDate(parseItemDate('Spring 1850')), 1850);
  assert.equal(parseItemDate('  '), undefined);
});

test('creators keep roles and order; display text and year follow the item', () => {
  const item = richItem('book');
  const cs = creatorsOf(item);
  assert.deepEqual(cs.map((c) => c.role), ['author', 'author', 'editor', 'translator', 'collection-editor', 'contributor', 'reviewed-author']);
  const d = displayFieldsOf(item);
  assert.equal(d.authors_display, 'Kim, Peter H.; World Health Organization');
  assert.equal(d.year, 2019);
  const edited = setCreators({ type: 'book', title: 'Edited' }, [{ family: 'Poe', given: 'Ed', role: 'editor' }]);
  assert.equal(displayFieldsOf(edited).authors_display, 'Poe, Ed');
});

test('a record without item data gets one from its fields; display edits elsewhere win', () => {
  const d = doc();
  const item = itemOf(d, { volume: '34', number: '1', pages: '1-20', publisher: '', bibType: 'article' } as never);
  assert.equal(item.type, 'article-journal');
  assert.equal(item['container-title'], 'AMR');
  assert.equal(item.volume, '34');
  assert.equal(creatorsOf(item).length, 2);
  applyItemToDoc(d, withField(item, 'issued', '2010-05'));
  assert.equal(d.year, 2010);
  d.authors_display = 'Lee, Ann';
  d.year = 2011;
  const again = itemOf(d);
  assert.deepEqual(creatorsOf(again).map((c) => c.family), ['Lee']);
  assert.equal(yearOfItemDate(again.issued), 2011);
});

test('every item type round-trips through BibTeX without loss', () => {
  for (const type of REQUIRED_TYPES) {
    const item = richItem(type);
    const bib = cslToBibtex(item, 'key1');
    const [rec] = parseBibtexRecords(bib);
    assert.ok(rec, `${type}: parsed`);
    const back = bibtexFieldsToCsl(rec.entryType!, rec.bibFields!);
    assert.deepEqual(back, item, `${type}\n${bib}`);
    assert.deepEqual(recordToCsl(rec), item);
  }
});

test('every item type round-trips through RIS without loss', () => {
  for (const type of REQUIRED_TYPES) {
    const item = richItem(type);
    const ris = cslToRis(item);
    const [rec] = parseRisRecords(ris);
    assert.ok(rec, `${type}: parsed`);
    assert.deepEqual(risTagsToCsl(rec.risTags!), item, `${type}\n${ris}`);
  }
});

test('CSL-JSON keeps the item as is', () => {
  const item = richItem('chapter');
  const [rec] = parseCslJsonRecords(JSON.stringify([{ ...item, id: 'x' }]));
  assert.deepEqual(recordToCsl(rec), item);
});

test('ordinary BibTeX and RIS files map to sensible items', () => {
  const [b] = parseBibtexRecords(`@phdthesis{k, title={A {DNA} study}, author={M{\\"u}ller, J{\\"o}rg and {ACME Lab}}, school={MIT}, year={2001}, month=mar}`);
  const bi = recordToCsl(b);
  assert.equal(bi.type, 'thesis');
  assert.equal(bi.publisher, 'MIT');
  assert.deepEqual(bi.issued, { 'date-parts': [[2001, 3]] });
  assert.deepEqual(creatorsOf(bi).map((c) => c.literal || c.family), ['Müller', 'ACME Lab']);
  const [r] = parseRisRecords('TY  - JOUR\nTI  - Paper\nAU  - Doe, Jane\nPY  - 2020\nSP  - 5\nEP  - 9\nSN  - 0001-4273\nN1  - A plain note\nER  - ');
  const ri = recordToCsl(r);
  assert.equal(ri.page, '5-9');
  assert.equal(ri.ISSN, '0001-4273');
  assert.equal(ri.note, 'A plain note');
});

test('natural sort puts 2 before 10', () => {
  assert.deepEqual(['Vol 10', 'vol 2', 'Vol 1'].sort(naturalCompare), ['Vol 1', 'vol 2', 'Vol 10']);
});
