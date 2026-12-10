// Fix round 3 (judge J2r3 #2-#5): only exact CSL tags are markup; family-only names with spaces
// stay one name; case protection inside formatting is kept; the stored raw BibTeX keeps markup.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latexToRich, richToLatex, richToPlain } from '../../src/csl_latex.ts';
import { cslToBibtex, cslToRis, recordToCsl } from '../../src/csl_formats.ts';
import { parseBibtexRecords } from '../../src/bib_formats.ts';
import type { CslItem } from '../../src/csl_item.ts';

const NC = '<span class="nocase">';

test('text between < and > that is not an exact CSL tag stays literal', () => {
  for (const title of ['a < b > c', 'x<y and z>w', 'a < /i > b', '< span class="nocase" >x</span>']) {
    assert.equal(richToPlain(title), title, title);
    const latex = richToLatex(title);
    assert.ok(!latex.includes('\\textbf'), latex);
    assert.equal(latexToRich(latex, true), title, `via ${latex}`);
    const ris = cslToRis({ type: 'article-journal', title } as CslItem);
    assert.ok(ris.includes(`TI  - ${title}`), ris);
  }
  assert.equal(richToLatex('<b>x</b>'), '\\textbf{x}');
});

test('a family-only name with spaces is braced in BibTeX and one field in RIS', () => {
  const item = { type: 'report', title: 'R', author: [{ family: 'World Health Organization' }, { family: 'Plato' }] } as CslItem;
  const bib = cslToBibtex(item, 'who');
  assert.ok(bib.includes('author = {{World Health Organization} and Plato}'), bib);
  const ris = cslToRis(item);
  assert.ok(ris.split(/\r?\n/).includes('AU  - World Health Organization'), ris);
  assert.ok(ris.includes('AU  - Plato,'), ris);
  const back = recordToCsl(parseBibtexRecords(bib)[0]);
  assert.equal((back.author as unknown[]).length, 2);
  assert.deepEqual((back.author as Record<string, string>[])[0].literal, 'World Health Organization');
});

test('case protection inside formatting is kept on import', () => {
  assert.equal(latexToRich('\\emph{The {DNA} book}', true), `<i>The ${NC}DNA</span> book</i>`);
  assert.equal(latexToRich('{\\em a {B} c} \\textbf{\\textit{x {Y}}}', true), `<i>a ${NC}B</span> c</i> <b><i>x ${NC}Y</span></i></b>`);
  assert.equal(latexToRich('\\textit{a {B} c}', false), '<i>a B c</i>');
  assert.equal(latexToRich('\\mkbibquote{Quoted {RNA}} x', true), `“Quoted ${NC}RNA</span>” x`);
});

test('raw BibTeX stored on import keeps case protection and markup in every field', () => {
  const src = '@article{k, title = {The {DNA} of \\textit{E. coli}}, journal = {Annals of {RNA} \\emph{Studies}}, year = {2020}, abstract = {About \\textbf{bold} claims}}';
  const r = parseBibtexRecords(src)[0];
  const raw = cslToBibtex(recordToCsl(r), 'k', { keywords: r.keywords });
  assert.ok(raw.includes('title = {The {DNA} of \\textit{E. coli}}'), raw);
  assert.ok(/journal(title)? = \{Annals of \{RNA\} \\textit\{Studies\}\}/.test(raw), raw);
  assert.ok(raw.includes('\\textbf{bold}'), raw);
});

test('a stray < before or inside a real tag leaves the tag as markup', () => {
  const cases: [string, string, string][] = [
    ['1 < 2 <i>it</i>', '1 < 2 \\textit{it}', '1 < 2 it'],
    ['<i>a < b</i>', '\\textit{a < b}', 'a < b'],
    ['p < 0.05 in <i>E. coli</i>', 'p < 0.05 in \\textit{E. coli}', 'p < 0.05 in E. coli'],
  ];
  for (const [title, latex, plain] of cases) {
    assert.equal(richToLatex(title), latex, title);
    assert.equal(latexToRich(latex, true), title, `via ${latex}`);
    assert.equal(richToPlain(title), plain, title);
    const bib = cslToBibtex({ type: 'article-journal', title } as CslItem, 'k');
    assert.ok(bib.includes(`title = {${latex}}`), bib);
    const ris = cslToRis({ type: 'article-journal', title } as CslItem);
    assert.ok(ris.includes(`TI  - ${plain}\n`) || ris.includes(`TI  - ${plain}\r\n`), ris);
  }
});

test('an opening tag is markup only when its closing tag follows, and only in lower case', () => {
  assert.equal(richToLatex('use the <b> tag'), 'use the <b> tag');
  assert.equal(richToPlain('use the <b> tag'), 'use the <b> tag');
  assert.equal(richToLatex('<i>a</i> <i>open'), '\\textit{a} <i>open');
  assert.equal(richToLatex('Mixed <I>caps</I>'), 'Mixed <I>caps</I>');
  assert.equal(richToLatex('<i>x</em>'), '\\textit{x}');
  assert.equal(richToLatex(`${NC}a < b</span>`), '{a < b}');
});
