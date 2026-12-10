import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge.ts';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra.ts';
import {
  BUILTIN_STYLES,
  dependentsOf,
  effectiveLocale,
  localeDownloadUrl,
  parseCitePrefs,
  parseQuickCopy,
  readCslLocaleLang,
  readCslStyleMeta,
  resolveRenderableStyle,
  sortStyles,
  styleKeyFromId,
  type InstalledStyle,
} from '../../src/csl_style_core.ts';
import { citeIdOf, docToBibtexEntry, docToCslItem, exportDocs } from '../../src/csl_items_core.ts';
import { caywCurlExamples, formatCayw, locatorText } from '../../src/cayw_core.ts';
import {
  detectManuscriptKind,
  matchKeysToLibrary,
  parseAuxKeys,
  parseLatexKeys,
  parseMarkdownKeys,
  scanManuscriptKeys,
  citedTagName,
} from '../../src/manuscript_scan_core.ts';
import {
  autoExportPathProblem,
  exportsForChange,
  needsWrite,
  parseAutoExports,
  suggestedExportFileName,
  textHash,
  withRunResult,
  type AutoExport,
} from '../../src/auto_export_core.ts';

const doc = (over: Partial<DocRecord> = {}): DocRecord =>
  ({
    id: 'd1',
    doc_kind: 'pdf',
    title: 'Absorptive capacity: A new perspective',
    authors_display: 'Cohen, Wesley M.; Levinthal, Daniel A.',
    year: 1990,
    venue: 'Administrative Science Quarterly',
    citekey: 'cohen1990absorptive',
    doi: '10.2307/2393553',
    tags: ['innovation'],
    abstract_text: '',
    ...over,
  }) as DocRecord;

const extra = (over: Partial<DocExtraUserMeta> = {}): DocExtraUserMeta =>
  ({ bibType: 'article', volume: '35', number: '1', pages: '128-152', publisher: '', customBibFields: [], ...over }) as DocExtraUserMeta;

const DEP = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0" default-locale="en-GB">
  <info>
    <title>Journal of Tests &amp; Trials</title>
    <id>http://www.zotero.org/styles/journal-of-tests</id>
    <link href="http://www.zotero.org/styles/journal-of-tests" rel="self"/>
    <link href="http://www.zotero.org/styles/folio-author-year" rel="independent-parent"/>
  </info>
</style>`;

test('CSL style metadata: independent, dependent and broken files', () => {
  const [ay, num] = BUILTIN_STYLES;
  assert.equal(ay.key, 'folio-author-year');
  assert.equal(ay.meta.styleClass, 'in-text');
  assert.equal(ay.meta.hasBibliography, true);
  assert.equal(num.key, 'folio-numeric');
  const dep = readCslStyleMeta(DEP);
  assert.equal(dep.title, 'Journal of Tests & Trials');
  assert.equal(dep.isDependent, true);
  assert.equal(dep.parentId, 'http://www.zotero.org/styles/folio-author-year');
  assert.equal(dep.defaultLocale, 'en-GB');
  assert.throws(() => readCslStyleMeta(''), /empty/);
  assert.throws(() => readCslStyleMeta('<html></html>'), /not a CSL style/);
  assert.throws(() => readCslStyleMeta(ay.xml.slice(0, 200)), /cut off|info/);
  assert.equal(readCslLocaleLang('<locale xmlns="http://purl.org/net/xbiblio/csl" version="1.0" xml:lang="de-DE"></locale>'), 'de-DE');
  assert.throws(() => readCslLocaleLang('<style/>'));
});

test('style keys, dependent resolution, sorting and locales', () => {
  assert.equal(styleKeyFromId('http://www.zotero.org/styles/apa'), 'apa');
  assert.equal(styleKeyFromId('https://example.org/My Style.csl'), 'my-style');
  assert.equal(styleKeyFromId(''), 'style');
  const dep: InstalledStyle = { key: 'journal-of-tests', xml: DEP, meta: readCslStyleMeta(DEP) };
  const styles = [dep, ...BUILTIN_STYLES];
  assert.equal(resolveRenderableStyle(styles, 'journal-of-tests')?.key, 'folio-author-year');
  assert.equal(resolveRenderableStyle([dep], 'journal-of-tests'), null);
  assert.equal(resolveRenderableStyle(styles, 'nope'), null);
  assert.deepEqual(dependentsOf(styles, 'folio-author-year').map((s) => s.key), ['journal-of-tests']);
  assert.deepEqual(sortStyles(styles).map((s) => s.key), ['folio-author-year', 'folio-numeric', 'journal-of-tests']);
  assert.equal(effectiveLocale('', dep, BUILTIN_STYLES[0]), 'en-GB');
  assert.equal(effectiveLocale('fr-FR', dep, null), 'fr-FR');
  assert.equal(effectiveLocale('', null, null), 'en-US');
  assert.equal(localeDownloadUrl('de-DE'), 'https://raw.githubusercontent.com/citation-style-language/locales/master/locales-de-DE.xml');
  assert.equal(localeDownloadUrl('../x'), null);
});

test('cite preferences fall back to defaults and Quick Copy parses', () => {
  const p = parseCitePrefs({ defaultStyle: 'apa', quickCopy: 'export:ris', browserStyle: 'nope', copyAsHtml: false });
  assert.equal(p.defaultStyle, 'apa');
  assert.equal(p.browserStyle, 'apa7');
  assert.equal(p.copyAsHtml, false);
  assert.deepEqual(parseQuickCopy(p.quickCopy), { kind: 'export', format: 'ris' });
  assert.equal(parseCitePrefs({ quickCopy: 'javascript:alert(1)' }).quickCopy, 'style:folio-author-year');
  assert.deepEqual(parseQuickCopy('style:apa'), { kind: 'style', key: 'apa' });
  assert.equal(parseCitePrefs(null).defaultStyle, 'folio-author-year');
});

test('records become CSL-JSON items without invented fields', () => {
  const it = docToCslItem(doc(), extra());
  assert.equal(it.id, 'cohen1990absorptive');
  assert.equal(it.type, 'article-journal');
  assert.deepEqual(it.author, [
    { family: 'Cohen', given: 'Wesley M.' },
    { family: 'Levinthal', given: 'Daniel A.' },
  ]);
  assert.deepEqual(it.issued, { 'date-parts': [[1990]] });
  assert.equal(it['container-title'], 'Administrative Science Quarterly');
  assert.equal(it.page, '128-152');
  assert.equal(it.DOI, '10.2307/2393553');
  assert.equal('URL' in it, false);
  const book = docToCslItem(doc({ venue: 'MIT Press', citekey: '' }), extra({ bibType: 'book', volume: '', number: '', pages: '' }));
  assert.equal(book.type, 'book');
  assert.equal(book.publisher, 'MIT Press');
  assert.equal(book.id, 'd1');
  const pre = docToCslItem(doc({ venue: 'arXiv preprint' }), extra({ bibType: 'misc' }));
  assert.equal(pre.type, 'article');
  assert.equal(citeIdOf(doc({ citekey: '  ' })), 'd1');
});

test('exports: BibTeX, BibLaTeX, CSL-JSON and RIS', () => {
  const bib = docToBibtexEntry(doc(), extra());
  assert.match(bib, /^@article\{cohen1990absorptive,/);
  assert.match(bib, /author = \{Cohen, Wesley M\. and Levinthal, Daniel A\.\}/);
  assert.match(bib, /pages = \{128--152\}/);
  assert.match(bib, /journal = \{Administrative Science Quarterly\}/);
  const blx = docToBibtexEntry(doc(), extra(), 'biblatex');
  assert.match(blx, /journaltitle = \{Administrative/);
  assert.match(blx, /date = \{1990\}/);
  assert.equal(docToBibtexEntry(doc(), extra({ rawBibtexOverride: '@misc{x, title={Raw}}' })), '@misc{x, title={Raw}}');
  const items = [{ doc: doc(), extra: extra() }];
  const json = JSON.parse(exportDocs(items, 'csljson'));
  assert.equal(json[0].id, 'cohen1990absorptive');
  const ris = exportDocs(items, 'ris');
  assert.match(ris, /^TY {2}- JOUR\r\n/);
  assert.match(ris, /AU {2}- Cohen, Wesley M\./);
  assert.match(ris, /SP {2}- 128\r\nEP {2}- 152/);
  assert.match(ris, /KW {2}- innovation/);
  assert.match(ris, /ER {2}- \r\n$/);
  assert.equal(exportDocs([], 'bibtex'), '');
});

test('cite-as-you-write formats', () => {
  const a = { citekey: 'smith2020', shortAuthor: 'Smith', year: '2020' };
  const b = { citekey: 'lee2019', shortAuthor: 'Lee & Kim', year: '2019', locator: '12-14' };
  assert.equal(locatorText('12-14'), 'pp. 12–14');
  assert.equal(locatorText('3', 'chapter'), 'chap. 3');
  assert.equal(formatCayw([a, b], 'pandoc'), '[@smith2020; @lee2019, pp. 12–14]');
  assert.equal(formatCayw([a], 'pandoc', { brackets: false }), '@smith2020');
  assert.equal(formatCayw([{ ...a, suppressAuthor: true, prefix: 'see' }], 'pandoc'), '[see -@smith2020]');
  assert.equal(formatCayw([a, { ...b, locator: '' }], 'latex'), '\\cite{smith2020,lee2019}');
  assert.equal(formatCayw([a], 'latex', { command: 'citet' }), '\\citet{smith2020}');
  assert.equal(formatCayw([b], 'natbib'), '\\citep[pp.~12–14]{lee2019}');
  assert.equal(formatCayw([a], 'biblatex'), '\\autocite{smith2020}');
  assert.equal(formatCayw([{ ...a, prefix: 'see' }, b], 'biblatex'), '\\autocites[see][]{smith2020}[][pp.~12–14]{lee2019}');
  assert.equal(formatCayw([a, b], 'typst'), '@smith2020 @lee2019[pp. 12–14]');
  assert.equal(formatCayw([{ citekey: 'odd.key.' }], 'typst'), '#cite(label("odd.key."))');
  assert.equal(formatCayw([a, b], 'mmd'), '[][#smith2020][pp. 12–14][#lee2019]');
  assert.equal(formatCayw([a], 'scannable-cite'), '{  | Smith, 2020 |  |  |folio:smith2020}');
  assert.equal(formatCayw([], 'pandoc'), '');
  assert.equal(formatCayw([a], 'latex', { command: 'cite}\\input' }), '\\citeinput{smith2020}');
  assert.ok(caywCurlExamples('tok').every((l) => l.includes('tok') && l.includes('127.0.0.1:23119')));
});

test('manuscript scanning: .aux, LaTeX and Pandoc Markdown', () => {
  const aux = '\\relax\n\\citation{smith2020,lee2019}\n\\citation{smith2020}\n\\abx@aux@cite{0}{kim2021}\n\\bibcite{smith2020}{1}\n\\citation{*}';
  assert.deepEqual(parseAuxKeys(aux), [
    { key: 'smith2020', count: 2 },
    { key: 'lee2019', count: 1 },
    { key: 'kim2021', count: 1 },
  ]);
  const tex = 'As shown \\citep[p.~3]{smith2020} and \\textcite{lee2019, kim2021}. % \\cite{commented}\n\\autocites[see][]{a1}[][4]{b2}\\nocite{c3}';
  assert.deepEqual(parseLatexKeys(tex).map((k) => k.key).sort(), ['a1', 'b2', 'c3', 'kim2021', 'lee2019', 'smith2020']);
  const md = 'Trust matters [@smith2020; see @lee2019, p. 4]. @kim2021 argues -@doe2018.\nMail me at bob@example.com or <a@b.org>.\n```\n@notacite\n```\nInline `@code` and [link](mailto:x@y.z) and @{weird:key}.';
  assert.deepEqual(parseMarkdownKeys(md).map((k) => k.key), ['smith2020', 'lee2019', 'kim2021', 'doe2018', 'weird:key']);
  assert.equal(detectManuscriptKind('paper.aux', ''), 'aux');
  assert.equal(detectManuscriptKind('x', '\\documentclass{article}'), 'latex');
  assert.equal(scanManuscriptKeys('[@a]', 'notes.md').kind, 'markdown');
  const m = matchKeysToLibrary(
    [{ key: 'smith2020', count: 1 }, { key: 'Lee2019', count: 1 }, { key: 'gone', count: 1 }],
    [{ id: 'x', citekey: 'smith2020' }, { id: 'y', citekey: 'lee2019' }]
  );
  assert.deepEqual(m, [
    { key: 'smith2020', docId: 'x', caseMismatch: false },
    { key: 'Lee2019', docId: 'y', caseMismatch: true },
    { key: 'gone', docId: null, caseMismatch: false },
  ]);
  assert.equal(citedTagName('/home/a/thesis.aux'), 'cited: thesis.aux');
});

test('manuscript scans resolve older citekeys and leave ambiguous keys untagged', () => {
  const docs = [
    ...Array.from({ length: 500 }, (_, i) => ({ id: `new-${i}`, citekey: `new${i}` })),
    { id: 'older', citekey: 'older2020' },
    { id: 'duplicate-a', citekey: 'duplicate' },
    { id: 'duplicate-b', citekey: 'duplicate' },
    { id: 'exact-case', citekey: 'Case' },
    { id: 'lower-case', citekey: 'case' },
    { id: 'native-id-no-key', citekey: '' },
  ];
  const scanned = scanManuscriptKeys('[@older2020; @duplicate; @Case; @CASE; @native-id-no-key; @absent]').keys;
  assert.deepEqual(matchKeysToLibrary(scanned, docs), [
    { key: 'older2020', docId: 'older', caseMismatch: false },
    { key: 'duplicate', docId: null, caseMismatch: false, ambiguous: true },
    { key: 'Case', docId: 'exact-case', caseMismatch: false },
    { key: 'CASE', docId: null, caseMismatch: false, ambiguous: true },
    { key: 'native-id-no-key', docId: 'native-id-no-key', caseMismatch: false },
    { key: 'absent', docId: null, caseMismatch: false },
  ]);
});

test('auto-export: validation, parsing and change detection', () => {
  assert.equal(autoExportPathProblem('/home/me/refs.bib', 'bibtex'), null);
  assert.equal(autoExportPathProblem('C:\\Users\\me\\refs.json', 'csljson'), null);
  assert.match(autoExportPathProblem('refs.bib', 'bibtex')!, /full path/);
  assert.match(autoExportPathProblem('/x/refs.txt', 'ris')!, /\.ris/);
  assert.match(autoExportPathProblem('', 'ris')!, /Choose/);
  const list = parseAutoExports([
    { id: 'a', library: { id: 'vault:one', title: 'One' }, scope: { kind: 'library' }, format: 'bibtex', path: '/x/a.bib' },
    { id: 'b', scope: { kind: 'tag', tag: 'ml' }, format: 'ris', path: '/x/b.ris', trigger: 'manual' },
    { id: 'c', scope: { kind: 'smart' }, format: 'bibtex', path: '/x' },
    { id: 'd', scope: { kind: 'library' }, format: 'docx', path: '/x' },
    'junk',
  ]);
  assert.deepEqual(list.map((a) => a.id), ['a', 'b']);
  assert.deepEqual(exportsForChange(list, 'vault:one').map((a) => a.id), ['a']);
  assert.deepEqual(exportsForChange(list, 'vault:two'), []);
  assert.equal(list[1].library, null);
  const ae: AutoExport = list[0];
  assert.equal(needsWrite(ae, 'x', false), true);
  const done = withRunResult(ae, { ok: true, text: 'x', count: 1, at: 5 });
  assert.equal(done.lastHash, textHash('x'));
  assert.equal(needsWrite(done, 'x', false), false);
  assert.equal(needsWrite(done, 'x', true), true);
  assert.equal(needsWrite(done, 'y', false), true);
  const failed = withRunResult(done, { ok: false, error: 'disk full', at: 6 });
  assert.equal(failed.lastError, 'disk full');
  assert.equal(needsWrite(failed, 'x', false), true);
  assert.notEqual(textHash('a'), textHash('b'));
  assert.equal(suggestedExportFileName({ kind: 'smart', id: 's', name: 'My Thesis!' }, 'biblatex'), 'my-thesis.bib');
  assert.equal(suggestedExportFileName({ kind: 'library' }, 'csljson'), 'library.json');
});

test('CSL items and exports come from the record item data (chapter with editor)', () => {
  const chapter = doc({
    citekey: 'smith2001chapter',
    title: 'A chapter',
    authors_display: 'Smith, Jane',
    year: 2001,
    venue: 'The Big Handbook',
    csl: {
      type: 'chapter',
      title: 'A chapter',
      author: [{ family: 'Smith', given: 'Jane' }],
      editor: [{ family: 'Editor', given: 'Ed' }],
      translator: [{ family: 'Trans', given: 'Tia' }],
      'container-title': 'The Big Handbook',
      publisher: 'Oxford University Press',
      'publisher-place': 'Oxford',
      page: '10-20',
      issued: { 'date-parts': [[2001, 5, 3]] },
    },
  });
  const ex = extra({ bibType: 'article', volume: '', number: '', pages: '' });
  const it = docToCslItem(chapter, ex);
  assert.equal(it.id, 'smith2001chapter');
  assert.equal(it.type, 'chapter');
  assert.deepEqual(it.editor, [{ family: 'Editor', given: 'Ed' }]);
  assert.deepEqual(it.translator, [{ family: 'Trans', given: 'Tia' }]);
  assert.equal(it.publisher, 'Oxford University Press');
  assert.equal(it.page, '10-20');
  assert.deepEqual(it.issued, { 'date-parts': [[2001, 5, 3]] });
  const bib = exportDocs([{ doc: chapter, extra: ex }], 'bibtex');
  assert.match(bib, /^@incollection\{smith2001chapter,/);
  assert.match(bib, /booktitle = \{The Big Handbook\}/);
  assert.match(bib, /editor = \{Editor, Ed\}/);
  assert.match(bib, /translator = \{Trans, Tia\}/);
  assert.match(bib, /publisher = \{Oxford University Press\}/);
  assert.match(bib, /pages = \{10--20\}/);
  assert.doesNotMatch(bib, /journal = /);
  const blx = exportDocs([{ doc: chapter, extra: ex }], 'biblatex');
  assert.match(blx, /location = \{Oxford\}/);
  const ris = exportDocs([{ doc: chapter, extra: ex }], 'ris');
  assert.match(ris, /^TY {2}- CHAP\r\nID {2}- smith2001chapter\r\n/);
  assert.match(ris, /A2 {2}- Editor, Ed/);
  assert.match(ris, /PB {2}- Oxford University Press/);
  assert.match(ris, /DA {2}- 2001-05-03/);
  const json = JSON.parse(exportDocs([{ doc: chapter, extra: ex }], 'csljson'));
  assert.equal(json[0].type, 'chapter');
  assert.equal(json[0].id, 'smith2001chapter');
});

test('every item type gets a BibTeX entry type when applied to a record', async () => {
  const { applyItemToDoc, ITEM_TYPES } = await import('../../src/csl_item.ts');
  for (const def of ITEM_TYPES) {
    const d = doc();
    const ex = extra();
    applyItemToDoc(d, { type: def.id, title: 'T' }, ex);
    assert.ok(ex.bibType, def.id);
    if (!['speech', 'interview', 'map', 'broadcast', 'document', 'article'].includes(def.id)) assert.notEqual(ex.bibType, 'misc', def.id);
  }
});
