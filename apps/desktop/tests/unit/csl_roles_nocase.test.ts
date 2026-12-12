// Fix round 1 (judge J2 #4, #9, #10): every CSL creator role survives BibTeX and RIS, RIS note
// lines of the user's own stay notes, and BibTeX case protection survives a round trip.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CREATOR_ROLES, creatorsOf, displayFieldsOf, itemOf, setCreators, stripNocase, type Creator, type CslItem } from '../../src/csl_item.ts';
import { bibTitleToCsl, bibtexFieldsToCsl, cslToBibtex, cslToRis, recordToCsl, risTagsToCsl } from '../../src/csl_formats.ts';
import { parseBibtexRecords, parseRisRecords } from '../../src/bib_formats.ts';
import type { DocRecord } from '../../src/bridge.ts';

const everyRole = (): CslItem =>
  setCreators(
    { type: 'book', title: 'All the roles' },
    CREATOR_ROLES.flatMap(({ id }, i): Creator[] => [
      { family: `Fam${i}`, given: `Giv${i}`, role: id },
      ...(i % 5 === 0 ? [{ family: '', given: '', literal: `Org ${i}`, role: id }] : []),
    ])
  );

test('the role list is the CSL 1.0.2 name variables', () => {
  const ids = CREATOR_ROLES.map((r) => r.id);
  for (const r of ['container-author', 'director', 'interviewer', 'recipient', 'composer', 'illustrator', 'editorial-director', 'original-author', 'script-writer', 'executive-producer', 'series-creator', 'editor-translator', 'chair', 'compiler', 'curator', 'organizer', 'host', 'guest', 'narrator', 'performer', 'producer']) {
    assert.ok(ids.includes(r as never), r);
  }
  assert.equal(new Set(ids).size, ids.length);
});

test('every creator role round-trips through BibTeX', () => {
  const item = everyRole();
  const bib = cslToBibtex(item, 'k');
  assert.match(bib, /bookauthor = \{Fam1, Giv1\}/);
  assert.match(bib, /editoratype = \{collectioneditor\}/);
  const [rec] = parseBibtexRecords(bib);
  const back = bibtexFieldsToCsl(rec.entryType!, rec.bibFields!);
  assert.deepEqual(creatorsOf(back), creatorsOf(item), bib);
});

test('every creator role round-trips through RIS', () => {
  const item = everyRole();
  const ris = cslToRis(item);
  assert.match(ris, /N1 {2}- CSL: director: Fam\d+ \|\| Giv\d+/);
  const [rec] = parseRisRecords(ris);
  assert.deepEqual(creatorsOf(risTagsToCsl(rec.risTags!)), creatorsOf(item), ris);
});

test('a BibLaTeX editortype the app does not write still reads as a role', () => {
  const it = bibtexFieldsToCsl('book', { title: 'T', editora: 'Lee, Ann', editoratype: 'director', editorb: 'Kim, Bo', editorbtype: 'collaborator', bookauthor: 'Roe, Al' });
  assert.deepEqual(creatorsOf(it).map((c) => c.role), ['container-author', 'contributor', 'director']);
});

test("a RIS note of the user's own is kept as a note, not read as a field", () => {
  const [r] = parseRisRecords('TY  - JOUR\nTI  - Paper\nN1  - volume: 99\nN1  - CSL: archive: Box 4\nER  - ');
  const it = recordToCsl(r);
  assert.equal(it.volume, undefined);
  assert.equal(it.archive, 'Box 4');
  assert.equal(it.note, 'volume: 99');
  // Exported notes keep the user's text and prefix only generated lines.
  const ris = cslToRis({ type: 'interview', title: 'I', note: 'volume: 99', archive: 'Box 4', genre: 'Radio' });
  assert.match(ris, /N1 {2}- volume: 99/);
  assert.match(ris, /N1 {2}- CSL: archive: Box 4/);
  assert.match(ris, /N1 {2}- CSL: genre: Radio/);
  const back = risTagsToCsl(parseRisRecords(ris)[0].risTags!);
  assert.equal(back.note, 'volume: 99');
  assert.equal(back.genre, 'Radio');
});

test('BibTeX case protection survives import and export', () => {
  assert.equal(bibTitleToCsl('The {DNA} of {B}ayes'), 'The <span class="nocase">DNA</span> of <span class="nocase">B</span>ayes');
  // Fix round 2: \emph is read as CSL italics, not dropped.
  assert.equal(bibTitleToCsl('M{\\"u}ller and \\emph{Nature}'), 'Müller and <i>Nature</i>');
  assert.equal(bibTitleToCsl('{Whole title kept}'), '<span class="nocase">Whole title kept</span>');
  const [rec] = parseBibtexRecords('@article{k, title={A {DNA} study}, journal={{IEEE} Transactions}, year={2001}}');
  const it = recordToCsl(rec);
  assert.equal(it.title, 'A <span class="nocase">DNA</span> study');
  assert.equal(it['container-title'], '<span class="nocase">IEEE</span> Transactions');
  const bib = cslToBibtex(it, 'k');
  assert.match(bib, /title = \{A \{DNA\} study\}/);
  assert.match(bib, /journal = \{\{IEEE\} Transactions\}/);
  assert.match(cslToRis(it), /TI {2}- A DNA study/);
  // The library shows plain text, and the plain title does not wipe the protection.
  assert.equal(stripNocase(String(it.title)), 'A DNA study');
  assert.equal(displayFieldsOf(it).title, 'A DNA study');
  const doc = { id: 'd', title: 'A DNA study', authors_display: '', year: 2001, venue: '', doi: null, csl: it } as unknown as DocRecord;
  assert.equal(itemOf(doc).title, 'A <span class="nocase">DNA</span> study');
});
