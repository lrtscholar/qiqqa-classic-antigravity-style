// Fix round 2 (judge J2r2 #1, #2): BibTeX export escapes LaTeX's special characters and maps CSL
// rich text to LaTeX commands; import reads them back; RIS and plain text carry no markup.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeLatex, latexToPlain, latexToRich, parseRich, richToLatex, richToPlain } from '../../src/csl_latex.ts';
import { bibtexFieldsToCsl, cslToBibtex, cslToRis, recordToCsl } from '../../src/csl_formats.ts';
import { latexToText, parseBibtexRecords, recordToBibtex } from '../../src/bib_formats.ts';
import { stripNocase, type CslItem } from '../../src/csl_item.ts';

const SC = '<span style="font-variant:small-caps;">';
const NC = '<span class="nocase">';

test('rich text becomes escaped LaTeX with formatting commands', () => {
  assert.equal(
    richToLatex('Profit & loss: 50% of <i>E. coli</i> in $5 #1 a_b ~x^2 {y} \\z'),
    'Profit \\& loss: 50\\% of \\textit{E. coli} in \\$5 \\#1 a\\_b \\textasciitilde{}x\\textasciicircum{}2 \\{y\\} \\textbackslash{}z',
  );
  assert.equal(
    richToLatex(`${SC}Caps</span> ${NC}DNA & RNA</span> H<sub>2</sub>O x<sup>3</sup> <b>bold</b> <em>em</em>`),
    '\\textsc{Caps} {DNA \\& RNA} H\\textsubscript{2}O x\\textsuperscript{3} \\textbf{bold} \\textit{em}',
  );
  // Unknown tags and stray closing tags are literal text: they cannot unbalance braces.
  assert.equal(richToLatex('a </span> b <x>'), 'a </span> b <x>');
  assert.equal(escapeLatex('a--b ``c\'\''), "a-{}-b `{}`c'{}'");
});

test('plain text drops every tag through a parser', () => {
  assert.equal(richToPlain(`<i>E. coli</i> ${SC}Caps</span> ${NC}DNA</span> H<sub>2</sub>O`), 'E. coli Caps DNA H2O');
  assert.equal(richToPlain('a < b and c > d'), 'a < b and c > d');
  assert.equal(stripNocase(`${SC}Caps</span> <i>x</i>`), 'Caps x');
  assert.deepEqual(parseRich('<b>a <i>b</i></b>'), [{ kind: 'b', children: ['a ', { kind: 'i', children: ['b'] }] }]);
});

test('LaTeX reads back as rich text with Unicode accents', () => {
  assert.equal(
    latexToRich('Profit \\& loss: 50\\% of \\textit{E. coli} and {DNA} \\emph{x} {\\em y}', true),
    `Profit & loss: 50% of <i>E. coli</i> and ${NC}DNA</span> <i>x</i> <i>y</i>`,
  );
  assert.equal(
    latexToRich('Sch{\\"o}n \\\'etude \\v{S}koda {\\ss} \\o\\ \\c{c} \\~n \\^{} \\~{} \\textbackslash{} \\$ \\# \\_ \\\'{\\i}', true),
    'Schön étude Škoda ß ø ç ñ ^ ~ \\ $ # _ í',
  );
  assert.equal(
    latexToRich('\\textsc{Caps} H\\textsubscript{2}O x\\textsuperscript{3} $10^{-3}$ \\textbf{b}'),
    `${SC}Caps</span> H<sub>2</sub>O x<sup>3</sup> 10<sup>-3</sup> <b>b</b>`,
  );
  assert.equal(latexToPlain('A \\textbf{bold} {move}--on'), 'A bold move–on');
  assert.equal(latexToText("Caf\\'{e} \\& Co"), 'Café & Co');
});

test('hostile titles survive a BibTeX round trip', () => {
  for (const title of [
    'Profit & loss: 50% of <i>E. coli</i>',
    'a_b #1 $5 ~ ^ \\ {braces} }{',
    `${NC}DNA</span> and <b>bold <i>both</i></b>`,
    `${SC}Caps</span> H<sub>2</sub>O x<sup>3</sup>`,
    'Ünïcödé — “quotes” a--b ``c\'\' 1-2',
  ]) {
    const latex = richToLatex(title);
    assert.equal(latexToRich(latex, true), title, `via ${latex}`);
    const item: CslItem = { type: 'article-journal', title, author: [{ family: "O'Brien & Sons", given: 'A_B' }, { literal: 'R&D {Group}' }] };
    const bib = cslToBibtex(item, 'k');
    const [rec] = parseBibtexRecords(bib);
    const back = recordToCsl(rec);
    assert.equal(back.title, title, bib);
    assert.deepEqual(back.author, item.author, bib);
  }
});

test('BibTeX export escapes text fields and leaves URL and DOI verbatim', () => {
  const item: CslItem = {
    type: 'article-journal',
    title: `Profit & loss: 50% of <i>E. coli</i> ${SC}Caps</span> ${NC}DNA</span>`,
    'container-title': 'J. Stat. 100%',
    URL: 'https://x.org/a_b%20c#frag',
    DOI: '10.1000/a_b',
    note: 'Line & one\n<i>two</i> 5%',
  };
  const bib = cslToBibtex(item, 'k', { keywords: ['a&b'] });
  for (const want of [
    'title = {Profit \\& loss: 50\\% of \\textit{E. coli} \\textsc{Caps} {DNA}},',
    'journal = {J. Stat. 100\\%},',
    'url = {https://x.org/a_b%20c#frag},',
    'doi = {10.1000/a_b},',
    'keywords = {a\\&b},',
  ]) assert.ok(bib.includes(want), `${want} missing in\n${bib}`);
  assert.ok(!bib.includes('<span'), bib);
  const back = bibtexFieldsToCsl('article', { title: '\\textit{x}', url: 'https://x.org/a\\_b', doi: '10.1/a\\_b' });
  assert.equal(back.title, '<i>x</i>');
  assert.equal(back.URL, 'https://x.org/a_b');
  assert.equal(back.DOI, '10.1/a_b');
});

test('RIS strips every tag', () => {
  const ris = cslToRis({
    type: 'book',
    title: `<i>E. coli</i> ${SC}Caps</span> ${NC}DNA</span>`,
    genre: '<b>Bold</b> genre',
    author: [{ family: '<i>Lit</i>', given: 'A' }],
    director: [{ literal: `${SC}Studio</span>` }],
    'collection-number': '<sup>4</sup>',
  });
  assert.ok(ris.includes('TI  - E. coli Caps DNA'), ris);
  assert.ok(ris.includes('AU  - Lit, A'), ris);
  assert.ok(ris.includes('N1  - CSL: director: Studio'), ris);
  assert.ok(ris.includes('N1  - CSL: collection-number: 4'), ris);
  assert.ok(!/[<>]/.test(ris), ris);
});

test('plain-record BibTeX writer escapes parsed text', () => {
  const bib = recordToBibtex({ title: 'A & B 50%', authors: ['Doe_x, J.'], year: 2020, venue: 'J#', doi: '10.1/a_b', abstract_text: '', url: 'https://x.org/a_b' }, 'k');
  assert.ok(bib.includes('title = {A \\& B 50\\%}'), bib);
  assert.ok(bib.includes('author = {Doe\\_x, J.}'), bib);
  assert.ok(bib.includes('journal = {J\\#}'), bib);
  assert.ok(bib.includes('doi = {10.1/a_b}') && bib.includes('url = {https://x.org/a_b}'), bib);
  assert.equal(parseBibtexRecords(bib)[0].title, 'A & B 50%');
});
