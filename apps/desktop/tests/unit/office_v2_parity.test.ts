import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildZip, crc32, readZip } from '../../src/ooxml_zip';
import { buildWriterDocx, docxXmlToMarkdown, readDocxFile } from '../../src/office_docx';
import { buildWriterLatex, renderRichScholarlyMarkdown } from '../../src/office_writer_core';
import { buildCalcXlsx, parseXlsxSheetXml, readXlsxFile, toExcelFormula } from '../../src/office_xlsx';
import { diffSpan, recordLiveEdit, resolveLiveChange } from '../../src/office_writer_track';
import { moveSection, moveSectionTo, parseOutline } from '../../src/office_writer_binder';
import { parseEffectSizeText, planMatrixImport } from '../../src/meta_import';
import { computeMetaAnalysis, computeSubgroupAnalysis, isMetaStudyComplete, logOddsRatioFrom2x2, metaScaleConflict, metaStudyLabel, runPoolCore, effectiveMeasureLabel, labelScale, remlTau2 } from '../../src/office_meta';
import { csvCell, screeningCsv, screeningKeyAction, summarizeScreening } from '../../src/screening_core';
import { syncPrismaFromScreening } from '../../src/office_prisma';
import { buildGioiaMarkdown, countEvidenceByPaper, highlightCodedTo, linkTaggedHighlights } from '../../src/office_gioia';
import { pushFigureToSlides } from '../../src/office_figure_push';
import { createDefaultState } from '../../src/office_state';
import type { CalcState, MetaStudyRow, PrismaCounts, TrackedChangeItem, WriterState } from '../../src/office_types';
import { mapNativeDocToRecord, type NativeDocumentDto, type ScreeningDoc } from '../../src/bridge';

const close = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≉ ${b}`);

test('CRC-32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('ZIP writer output reads back entry for entry', async () => {
  const zip = buildZip([{ name: 'a.txt', data: 'hello' }, { name: 'dir/ü.xml', data: '<x/>' }]);
  const back = await readZip(zip);
  assert.equal(new TextDecoder().decode(back.get('a.txt')), 'hello');
  assert.equal(new TextDecoder().decode(back.get('dir/ü.xml')), '<x/>');
});

function writer(over: Partial<WriterState> = {}): WriterState {
  const w = structuredClone(createDefaultState([]).writer);
  return Object.assign(w, { trackedChanges: [], marginComments: [], ...over });
}

test('.docx export carries headings, comments and tracked changes, and imports back', async () => {
  const w = writer({
    title: 'Trust & Teams',
    bodyMarkdown: '# Introduction\n\nTeams **trust** leaders [@bloom2013management].\n\n## Method\n\nWe sampled firms.',
    marginComments: [{ id: 'c1', anchorQuote: 'We sampled firms', author: 'Ana Ruiz', comment: 'How many?', createdAt: '2026-12-08 09:00', resolved: false, replies: [] }],
    trackedChanges: [
      { id: 't1', kind: 'insert', text: 'leaders', beforeContext: '', author: 'Ana', createdAt: '2026-12-08 09:00', status: 'pending' },
      { id: 't2', kind: 'delete', text: 'many ', beforeContext: 'We sampled ', afterContext: 'firms.', author: 'Ana', createdAt: '2026-12-08 09:01', status: 'pending', live: true, offset: 0 },
    ],
  });
  const out = buildWriterDocx(w, []);
  assert.equal(out.comments, 1);
  assert.equal(out.insertions, 1);
  assert.equal(out.deletions, 1);
  assert.equal(out.unplaced, 0);
  const files = await readZip(out.bytes);
  const doc = new TextDecoder().decode(files.get('word/document.xml'));
  assert.match(doc, /<w:pStyle w:val="Heading1"\/>.*Introduction/);
  assert.match(doc, /<w:ins [^>]*w:author="Ana"[^>]*>.*leaders/);
  assert.match(doc, /<w:delText xml:space="preserve">many <\/w:delText>/);
  assert.match(doc, /<w:commentRangeStart w:id="0"\/>/);
  assert.match(doc, /Bloom et al\., 2013/);
  assert.match(new TextDecoder().decode(files.get('word/comments.xml')), /How many\?/);
  const imp = await readDocxFile(out.bytes);
  assert.equal(imp.title, 'Trust & Teams');
  assert.match(imp.markdown, /^# Abstract|# Introduction/m);
  assert.match(imp.markdown, /## Method/);
  assert.doesNotMatch(imp.markdown, /many/, 'deleted text is not imported');
});

test('the Writer and exported IEEE Word document number old and new keys as one source', async () => {
  const id = '019493ab-acde-7fac-aaaa-0123456789ab';
  const oldKey = '019493ab-acd';
  const native: NativeDocumentDto = {
    id, library_id: 'vault', doc_kind: 'vanilla', content_blake3: null, page_or_spine_cnt: 1,
    title: 'Archive methods', authors_display: 'Sato, Mira', year: 2020, venue: 'Methods Review',
    doi: null, arxiv_id: null, citekey: null, abstract_text: '', reading_stage: 'Unread', rating: 0, is_favourite: false,
  };
  const docs = [
    mapNativeDocToRecord(native, [], true),
    mapNativeDocToRecord({ ...native, id: 'another-record', title: 'Survey methods', citekey: 'second' }, [], true),
  ];
  const bodyMarkdown = `Former @${oldKey}, current @${id}, both [@${oldKey}; @${id}], distinct @second, and missing @gone.`;
  const w = writer({ title: 'A mixed manuscript', abstractText: '', bodyMarkdown, citationStyle: 'ieee' });

  const preview = renderRichScholarlyMarkdown(w.bodyMarkdown, 'ieee', docs, []);
  assert.match(preview.bodyHtml, /Former \[1\], current \[1\], both \[1\], distinct \[2\], and missing \[3\]/);
  assert.deepEqual(preview.orderedEntries.map((entry) => entry.docId), [id, 'another-record', null]);
  assert.equal((preview.referencesHtml.match(/Archive methods/g) ?? []).length, 1);
  assert.match(preview.referencesHtml, /\[2\].*Survey methods/);
  assert.match(preview.referencesHtml, /Reference not found in your library: @gone/);

  const files = await readZip(buildWriterDocx(w, docs).bytes);
  const xml = new TextDecoder().decode(files.get('word/document.xml'));
  assert.deepEqual([...xml.matchAll(/<w:t xml:space="preserve">(\[\d+\])<\/w:t>/g)].map((match) => match[1]),
    ['[1]', '[1]', '[1]', '[2]', '[3]']);
  assert.equal((xml.match(/Archive methods/g) ?? []).length, 1);
  assert.match(xml, /\[2\].*Survey methods/);
  assert.match(xml, /Reference not found in your library: @gone/);

  const latex = buildWriterLatex(w, docs);
  assert.ok(latex.includes(`\\cite{${oldKey}}`));
  assert.ok(latex.includes(`\\cite{${id}}`));
  assert.ok(latex.includes(`\\bibitem{${oldKey}}`));
  assert.ok(latex.includes(`\\bibitem{${id}}`));
});

test('docx import maps Word heading and quote styles to markdown', () => {
  const xml = '<w:body><w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Results</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Quote"/></w:pPr><w:r><w:t>A &amp; B</w:t></w:r></w:p><w:p/></w:body>';
  const r = docxXmlToMarkdown(xml);
  assert.equal(r.markdown, '## Results\n\n> A & B');
  assert.equal(r.paragraphs, 2);
});

function calc(cells: Record<string, string>): CalcState {
  return { ...structuredClone(createDefaultState([]).calc), cells, rowCount: 4, colCount: 3, sheetName: 'Data' };
}

test('.xlsx export keeps Excel formulas and values; Calc-only functions become values', async () => {
  const c = calc({ '1:1': 'Group', '1:2': 'X', '2:1': 'A', '2:2': '3', '3:1': 'B', '3:2': '5', '4:2': '=SUM(B2:B3)', '4:3': '=SE(B2:B3)' });
  const out = buildCalcXlsx(c, { '1:1': 'Group', '1:2': 'X', '2:1': 'A', '2:2': '3', '3:1': 'B', '3:2': '5', '4:2': '8', '4:3': '1' });
  assert.equal(out.valueOnly, 1);
  const back = await readXlsxFile(out.bytes);
  assert.equal(back.sheetName, 'Data');
  assert.equal(back.cells['1:1'], 'Group');
  assert.equal(back.cells['2:2'], '3');
  assert.equal(back.cells['4:2'], '=SUM(B2:B3)');
  assert.equal(back.cells['4:3'], '1');
  assert.equal(toExcelFormula('=MEAN(A1:A3)'), 'AVERAGE(A1:A3)');
  assert.equal(toExcelFormula('=SE(A1:A3)'), null);
});

test('xlsx sheet parser reads shared, inline, boolean and _xlfn formula cells', () => {
  const xml = '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>hi</t></is></c><c r="C1" t="b"><v>1</v></c></row><row r="2"><c r="AA2"><f>_xlfn.STDEV.S(A1:A2)</f><v>1</v></c></row></sheetData>';
  const r = parseXlsxSheetXml(xml, ['Name']);
  assert.deepEqual(r.cells, { '1:1': 'Name', '1:2': 'hi', '1:3': 'TRUE', '2:27': '=STDEV.S(A1:A2)' });
  assert.equal(r.colCount, 27);
});

function typeSeq(changes: TrackedChangeItem[], start: string, steps: string[]): string {
  let prev = start;
  let n = 0;
  for (const next of steps) {
    recordLiveEdit(changes, prev, next, 'Me', '2026-12-08 10:00', () => `id${n++}`);
    prev = next;
  }
  return prev;
}

test('live track changes: typing coalesces into one insertion; backspacing it shrinks it', () => {
  const ch: TrackedChangeItem[] = [];
  typeSeq(ch, 'Hello world', ['Hello, world', 'Hello,  world', 'Hello, b world', 'Hello, bi world', 'Hello, b world']);
  assert.equal(ch.length, 1);
  assert.equal(ch[0].kind, 'insert');
  assert.equal(ch[0].text, ', b');
  assert.equal(ch[0].offset, 5);
});

test('live track changes: deleting original text records one deletion that Reject restores', () => {
  const ch: TrackedChangeItem[] = [];
  const body = typeSeq(ch, 'The big red dog', ['The big red do', 'The big red d', 'The big red ', 'The big red']);
  assert.equal(ch.length, 1);
  assert.equal(ch[0].kind, 'delete');
  assert.equal(ch[0].text, ' dog');
  const restored = resolveLiveChange(ch, ch[0], 'reject', body);
  assert.equal(restored, 'The big red dog');
});

test('live track changes: Reject removes an insertion and keeps later offsets right', () => {
  const ch: TrackedChangeItem[] = [];
  const body = typeSeq(ch, 'ab cd', ['aXb cd', 'aXb cYd']);
  assert.equal(ch.length, 2);
  const x = ch.find((c) => c.text === 'X')!;
  const after = resolveLiveChange(ch, x, 'reject', body);
  assert.equal(after, 'ab cYd');
  const y = ch.find((c) => c.text === 'Y')!;
  assert.equal(after.slice(y.offset!, y.offset! + 1), 'Y');
  assert.deepEqual(diffSpan('abc', 'abc'), null);
});

test('binder outline counts words per section and moves sections with their subsections', () => {
  const md = '# A\none two\n## A1\nthree\n# B\nfour five six\n';
  const o = parseOutline(md);
  assert.deepEqual(o.map((s) => [s.level, s.title, s.words]), [[1, 'A', 2], [2, 'A1', 1], [1, 'B', 3]]);
  const moved = moveSection(md, 2, -1);
  assert.equal(moved, '# B\nfour five six\n# A\none two\n## A1\nthree\n');
  assert.equal(moveSection(md, 1, -1), md, 'a subsection has no earlier sibling');
  assert.equal(moveSectionTo('# A\n# B\n# C\n', 0, 2), '# B\n# C\n# A\n');
});

test('effect sizes are read from matrix text and converted; nothing is invented', () => {
  const g = parseEffectSizeText('Hedges g = 0.45, SE = 0.12');
  assert.equal(g?.family, 'SMD');
  close(g!.yi, 0.45);
  close(g!.sei, 0.12);
  const ci = parseEffectSizeText('d = .50 (95% CI [0.10, 0.90])');
  close(ci!.sei, 0.8 / (2 * 1.959964));
  const r = parseEffectSizeText('r = .30, N = 103');
  assert.equal(r?.family, 'Fisher z');
  close(r!.yi, Math.atanh(0.3));
  close(r!.sei, 0.1);
  const or = parseEffectSizeText('OR = 2.0, 95% CI 1.0–4.0');
  close(or!.yi, Math.log(2));
  const n12 = parseEffectSizeText("Cohen's d = 0.4, n1 = 20, n2 = 20");
  close(n12!.sei, Math.sqrt(40 / 400 + 0.16 / 80));
  assert.equal(parseEffectSizeText('Large positive effect on trust'), null);
  assert.equal(parseEffectSizeText('d = 0.4'), null, 'an estimate without precision is not enough');
  const plan = planMatrixImport([
    { docId: '1', label: 'Ana', year: 2020, cells: [{ column: 'Finding', text: 'g = 0.3, SE = 0.1' }] },
    { docId: '2', label: 'Bo', year: 2021, cells: [{ column: 'Finding', text: 'positive' }] },
    { docId: '3', label: 'Cy', year: 2022, cells: [{ column: 'Finding', text: 'r = .2, n = 50' }] },
  ]);
  assert.equal(plan.family, 'SMD');
  assert.deepEqual(plan.rows.map((x) => x.label), ['Ana']);
  assert.deepEqual(plan.missing, ['Bo']);
  assert.deepEqual(plan.otherScale, ['Cy']);
});

test('subgroup analysis matches an independent calculation of Q between', () => {
  const items = [
    { id: 'a', label: 'a', subgroup: 'A', yi: 0.1, sei: 0.1 },
    { id: 'b', label: 'b', subgroup: 'A', yi: 0.3, sei: 0.2 },
    { id: 'c', label: 'c', subgroup: 'B', yi: 0.5, sei: 0.15 },
    { id: 'd', label: 'd', subgroup: 'B', yi: 0.7, sei: 0.25 },
    { id: 'e', label: 'e', subgroup: 'B', yi: 0.2, sei: 0.3 },
  ];
  const r = computeSubgroupAnalysis(items, 'random_dl', 0)!;
  close(r.groups[0].pooled, 0.14);
  close(r.groups[1].pooled, 0.49813664596273294);
  close(r.qBetween, 5.836675807295414);
  assert.equal(r.dfBetween, 1);
  close(r.pBetween, 0.01569545263480741, 1e-5);
  assert.equal(computeSubgroupAnalysis(items.slice(0, 2), 'random_dl', 0), null);
});

test('a blank meta-analysis row does not count until it has numbers', () => {
  const blank: MetaStudyRow = { id: 'x', studyLabel: '', year: 2026, subgroup: '', included: true, inputMode: 'direct', yi: 0, sei: 0, m1: 0, sd1: 0, n1: 0, m2: 0, sd2: 0, n2: 0 };
  assert.equal(isMetaStudyComplete(blank), false);
  assert.equal(isMetaStudyComplete({ ...blank, sei: 0.1 }), true);
});

const doc = (id: string, decision: ScreeningDoc['decision'], reason = ''): ScreeningDoc => ({ id, title: `T${id}`, authors: '', year: 2020, venue: 'V', abstract_text: '', score: 0.5, decision, reason });

test('screening keys, tallies, CSV and PRISMA sync', () => {
  assert.deepEqual(screeningKeyAction('I'), { kind: 'decide', decision: 1 });
  assert.deepEqual(screeningKeyAction('m'), { kind: 'decide', decision: 2 });
  assert.deepEqual(screeningKeyAction('1'), { kind: 'decide', decision: -1, reason: 'Wrong population' });
  assert.deepEqual(screeningKeyAction('u'), { kind: 'undo' });
  assert.equal(screeningKeyAction('q'), null);
  const pool = [doc('a', 1), doc('b', -1, 'Wrong outcomes'), doc('c', -1, 'Wrong outcomes'), doc('d', 2), doc('e', 0)];
  const t = summarizeScreening(pool);
  assert.deepEqual([t.included, t.excluded, t.maybe, t.unscreened], [1, 2, 1, 1]);
  assert.deepEqual(t.reasons, [{ reason: 'Wrong outcomes', count: 2 }]);
  assert.equal(t.practice, false);
  assert.match(screeningCsv(pool), /"b","Tb",2020,"V",0.5000,exclude,"Wrong outcomes"/);
  const pr: PrismaCounts = { dbCount: 5, regCount: 0, otherSourceCount: 0, dupRemoved: 0, autoRemoved: 0, otherPreRemoved: 0, screenExcluded: 0, notRetrieved: 0, exclusionReasons: [], studiesIncluded: 0, reportsIncluded: 0 };
  const msg = syncPrismaFromScreening(pr, t);
  assert.equal(pr.screenExcluded, 2);
  assert.match(msg, /2 records are still undecided/);
  // Practice records never change the diagram.
  const pr2: PrismaCounts = { ...pr, screenExcluded: 9 };
  assert.match(syncPrismaFromScreening(pr2, { ...t, practice: true }), /Not synced/);
  assert.equal(pr2.screenExcluded, 9);
  // Cells that would run as spreadsheet formulas are neutralised.
  const evil = [{ ...pool[0], title: '=HYPERLINK("x")', reason: '+SUM(A1)' }];
  assert.match(screeningCsv(evil), /"'=HYPERLINK\(""x""\)"/);
  assert.match(screeningCsv(evil), /"'\+SUM\(A1\)"/);
  assert.equal(csvCell('-0.71'), '"-0.71"');
  assert.equal(csvCell('-cmd'), `"'-cmd"`);
  assert.doesNotMatch(msg, /check the identification boxes/);
});

test('Gioia codes link tagged highlights and count quotes per paper', () => {
  const hl = [
    { docId: 'd1', citekey: 'ana2020', id: 'h1', page: 3, text: 'We trusted them', tags: ['code:Felt trust'], comment: '', semanticLabel: '' },
    { docId: 'd2', citekey: 'bo2021', id: 'h2', page: 7, text: 'Trust grew', tags: ['felt trust'], comment: '', semanticLabel: '' },
    { docId: 'd2', citekey: 'bo2021', id: 'h3', page: 8, text: 'Other', tags: ['other'], comment: '', semanticLabel: '' },
  ];
  assert.equal(highlightCodedTo(hl[0], 'Felt  Trust'), true);
  const row = { id: 'r', firstOrderConcept: 'Felt trust', secondOrderTheme: 'Relational trust', aggregateDimension: 'Trust', caseHits: [0], evidence: [] };
  assert.equal(linkTaggedHighlights(row, hl), 2);
  assert.equal(linkTaggedHighlights(row, hl), 0, 'linking twice adds nothing');
  const c = countEvidenceByPaper([row]);
  assert.deepEqual(c.caseNames, ['ana2020', 'bo2021']);
  assert.deepEqual(c.hits, [[1, 1]]);
  const md = buildGioiaMarkdown([row]);
  assert.match(md, /## Trust\n\n### Relational trust\n\n- \*\*Felt trust\*\* \(count 0, 2 linked quotes\)\n  - “We trusted them” \(@ana2020, p\. 3\)/);
});

test('pushing a figure adds a new slide after the current one instead of overwriting', () => {
  const st = createDefaultState([]);
  const before = st.slides.slides.length;
  st.slides.activeSlideIndex = 0;
  st.slides.poster.embeddedSvg = '<svg id="mine"/>';
  const r = pushFigureToSlides(st, { svg: '<svg/>', title: 'Forest plot', caption: 'k = 3' });
  assert.equal(r.slide, 2);
  // The poster keeps the figure the user already placed.
  assert.equal(r.poster, false);
  assert.equal(st.slides.poster.embeddedSvg, '<svg id="mine"/>');
  assert.equal(st.slides.slides.length, before + 1);
  assert.equal(st.slides.slides[1].figureSvg, '<svg/>');
  assert.equal(st.slides.slides[1].speakerNotes, '');
  assert.equal(st.slides.activeSlideIndex, 1);
});

test('2×2 tables give the log odds ratio, with 0.5 added when a cell is empty', () => {
  const r = logOddsRatioFrom2x2(12, 100, 20, 100);
  assert.ok(Math.abs(r.yi - Math.log((12 * 80) / (88 * 20))) < 1e-12);
  assert.ok(Math.abs(r.sei - 0.396481) < 1e-5);
  const z = logOddsRatioFrom2x2(0, 10, 3, 10);
  assert.ok(Math.abs(z.yi - -2.282382) < 1e-5);
  assert.ok(Math.abs(z.sei - 1.585650) < 1e-5);
  const row = (e1: number, n1: number, e2: number, n2: number): MetaStudyRow => ({
    id: 'b', studyLabel: 'X', year: 0, subgroup: '', included: true, inputMode: 'binary_2x2',
    yi: 0, sei: 0, m1: 0, sd1: 0, n1, m2: 0, sd2: 0, n2, e1, e2,
  });
  assert.equal(isMetaStudyComplete(row(12, 100, 20, 100)), true);
  assert.equal(isMetaStudyComplete(row(0, 50, 0, 50)), false, 'double-zero studies carry no OR information');
  assert.equal(isMetaStudyComplete(row(60, 50, 3, 50)), false, 'events cannot exceed the arm total');
});

test('Knapp–Hartung matches a hand computation; fixed effect ignores it', () => {
  const items = [0.2, 0.5, 0.8, 0.1].map((yi, i) => ({ id: String(i), label: String(i), subgroup: '', yi, sei: [0.1, 0.15, 0.2, 0.12][i] }));
  const hk = runPoolCore(items, 'random_dl', 0, 'hk');
  assert.equal(hk.testKind, 't');
  assert.equal(hk.testDf, 3);
  assert.ok(Math.abs(hk.pooled - 0.363396) < 1e-5);
  assert.ok(Math.abs(hk.sePooled - 0.151148) < 1e-5);
  assert.ok(Math.abs(hk.ciLow - -0.117624) < 1e-4);
  assert.ok(Math.abs(hk.ciHigh - 0.844417) < 1e-4);
  assert.ok(Math.abs(hk.pValue - 0.09551) < 1e-3);
  const wald = runPoolCore(items, 'random_dl', 0, 'z');
  assert.equal(wald.testKind, 'z');
  assert.ok(hk.ciHigh - hk.ciLow > wald.ciHigh - wald.ciLow);
  assert.equal(runPoolCore(items, 'fixed_iv', 0, 'hk').testKind, 'z');
});

test('rows on different scales are not pooled, and unknown years print n.d.', () => {
  const st = createDefaultState([]).prismaStats;
  const base = { subgroup: '', included: true, yi: 0, sei: 0, m1: 0, sd1: 0, m2: 0, sd2: 0 };
  st.metaStudies = [
    { ...base, id: 'a', studyLabel: 'Lee', year: 0, inputMode: 'raw_means', m1: 5, sd1: 1, n1: 30, m2: 4, sd2: 1, n2: 30 },
    { ...base, id: 'b', studyLabel: 'Kim', year: 2019, inputMode: 'binary_2x2', n1: 40, n2: 40, e1: 10, e2: 18 },
  ];
  assert.match(metaScaleConflict(st.metaStudies, st.metaMeasureLabel) ?? '', /SMD and log OR/);
  const out = computeMetaAnalysis(st);
  assert.equal(out.k, 0);
  assert.ok(out.scaleConflict);
  st.metaStudies[1].included = false;
  const one = computeMetaAnalysis(st);
  assert.equal(one.k, 1);
  assert.equal(one.studies[0].label, 'Lee (n.d.)');
  assert.equal(metaStudyLabel({ studyLabel: 'Kim', year: 2019 }), 'Kim (2019)');
});

test('direct rows take the measure label’s scale, and the label follows the row types', () => {
  assert.equal(labelScale("Hedges' g (SMD)"), 'SMD');
  assert.equal(labelScale('log odds ratio'), 'log OR');
  assert.equal(labelScale('Fisher z (from r)'), 'Fisher z');
  assert.equal(labelScale('log risk ratio'), null);
  assert.equal(labelScale('OR'), null, 'a bare OR is not enough');
  assert.equal(labelScale('Mean difference (d)'), null, 'a raw mean difference is not an SMD');
  assert.equal(labelScale('Standardised mean difference'), 'SMD');
  assert.equal(labelScale('Outcome score'), null);
  const st = createDefaultState([]).prismaStats;
  const base = { subgroup: '', included: true, yi: 0, sei: 0, m1: 0, sd1: 0, m2: 0, sd2: 0 };
  const bin = (id: string, e1: number, e2: number): MetaStudyRow => ({ ...base, id, studyLabel: id, year: 2020, inputMode: 'binary_2x2', n1: 50, n2: 50, e1, e2 });
  // An imported SMD row (direct, label "SMD (g)") next to 2×2 rows is a scale clash, not k = 3.
  st.metaMeasureLabel = 'SMD (g)';
  st.metaStudies = [{ ...base, id: 'd', studyLabel: 'Imported', year: 2018, inputMode: 'direct', yi: 0.4, sei: 0.1, n1: 0, n2: 0 }, bin('a', 10, 18), bin('b', 7, 12)];
  const out = computeMetaAnalysis(st);
  assert.equal(out.k, 0);
  assert.match(out.scaleConflict ?? '', /log OR/);
  // A pure 2×2 analysis is labelled as log odds ratios whatever the direct-row label says.
  st.metaStudies[0].included = false;
  assert.equal(computeMetaAnalysis(st).k, 2);
  assert.equal(effectiveMeasureLabel(st.metaStudies, st.metaMeasureLabel), 'log odds ratio');
  // Direct rows labelled as log odds ratios pool with 2×2 rows.
  st.metaStudies[0].included = true;
  st.metaMeasureLabel = 'log odds ratio';
  assert.equal(computeMetaAnalysis(st).k, 3);
});

test('REML τ² and pooled estimate match metafor on the BCG vaccine trials', () => {
  // dat.bcg log risk ratios; metafor rma(yi, vi, method = "REML"): τ² = 0.3132, μ = −0.7145, SE = 0.1798.
  const D = [[4, 119, 11, 128], [6, 300, 29, 274], [3, 228, 11, 209], [62, 13536, 248, 12619], [33, 5036, 47, 5761], [180, 1361, 372, 1079], [8, 2537, 10, 619], [505, 87886, 499, 87892], [29, 7470, 45, 7232], [17, 1699, 65, 1600], [186, 50448, 141, 27197], [5, 2493, 3, 2338], [27, 16886, 29, 17825]];
  const items = D.map(([a, b, c, d], i) => ({
    id: String(i), label: String(i), subgroup: '',
    yi: Math.log((a / (a + b)) / (c / (c + d))),
    sei: Math.sqrt(1 / a - 1 / (a + b) + 1 / c - 1 / (c + d)),
  }));
  const reml = runPoolCore(items, 'random_reml', 0);
  assert.ok(Math.abs(reml.tau2 - 0.3132) < 1e-4);
  assert.ok(Math.abs(reml.pooled - -0.7145) < 1e-4);
  assert.ok(Math.abs(reml.sePooled - 0.1798) < 1e-4);
  const dl = runPoolCore(items, 'random_dl', 0);
  assert.ok(Math.abs(dl.tau2 - 0.3088) < 1e-4);
  assert.equal(remlTau2([{ yi: 0.1, sei: 0.2 }], 0), 0);
});

test('meta-regression matches metafor (DL) on the BCG trials with latitude', async () => {
  const { metaRegression, trimAndFill } = await import('../../src/office_meta_extra');
  const D = [[4, 119, 11, 128], [6, 300, 29, 274], [3, 228, 11, 209], [62, 13536, 248, 12619], [33, 5036, 47, 5761], [180, 1361, 372, 1079], [8, 2537, 10, 619], [505, 87886, 499, 87892], [29, 7470, 45, 7232], [17, 1699, 65, 1600], [186, 50448, 141, 27197], [5, 2493, 3, 2338], [27, 16886, 29, 17825]];
  const ablat = [44, 55, 42, 52, 13, 44, 19, 13, 27, 42, 18, 33, 33];
  const items = D.map(([a, b, c, d], i) => ({
    id: String(i), label: String(i), subgroup: '', x: ablat[i],
    yi: Math.log((a / (a + b)) / (c / (c + d))),
    sei: Math.sqrt(1 / a - 1 / (a + b) + 1 / c - 1 / (c + d)),
  }));
  // metafor: rma(yi, vi, mods = ~ ablat, method = "DL"): QE = 30.7331, τ² = 0.0633, b0 = 0.2595, b1 = −0.0292 (SE 0.0067).
  const reg = metaRegression(items, 'random_dl');
  assert.ok(reg);
  assert.ok(Math.abs(reg.qE - 30.7331) < 1e-3);
  assert.ok(Math.abs(reg.tau2Res - 0.0633) < 1e-4);
  assert.ok(Math.abs(reg.intercept - 0.2595) < 1e-4);
  assert.ok(Math.abs(reg.slope - -0.02923) < 1e-5);
  assert.ok(Math.abs(reg.seSlope - 0.006733) < 1e-5);
  assert.equal(metaRegression(items.map((it) => ({ ...it, x: 1 })), 'random_dl'), null);
  // R² compares τ² from the same estimator on the same studies: 1 − 0.0633/0.3088.
  assert.ok(Math.abs(reg.r2Pct - (1 - reg.tau2Res / runPoolCore(items, 'random_dl', 0).tau2) * 100) < 1e-9);
  // metafor: trimfill(rma(yi, vi, data = dat.bcg)) estimates 1 missing study on the right.
  const bcgTf = trimAndFill(items, 'random_reml', 0);
  assert.ok(bcgTf);
  assert.equal(bcgTf.side, 'right');
  assert.equal(bcgTf.k0, 1);

  // Trim-and-fill: a symmetric funnel needs nothing; removing the small negative studies is detected.
  const sym = [-0.2, 0.2, -0.1, 0.1, 0, -0.3, 0.3].map((yi, i) => ({ id: String(i), label: String(i), subgroup: '', yi, sei: [0.3, 0.3, 0.2, 0.2, 0.1, 0.4, 0.4][i] }));
  assert.equal(trimAndFill(sym, 'fixed_iv', 0)?.k0, 0);
  const skew = [0.05, 0.1, 0.0, 0.35, 0.5, 0.6, 0.75, 0.9].map((yi, i) => ({ id: String(i), label: String(i), subgroup: '', yi, sei: [0.05, 0.08, 0.07, 0.2, 0.25, 0.3, 0.35, 0.4][i] }));
  const tf = trimAndFill(skew, 'fixed_iv', 0);
  assert.ok(tf);
  assert.equal(tf.side, 'left');
  assert.ok(tf.k0 >= 1);
  assert.equal(tf.filled.length, tf.k0);
  assert.ok(tf.pooled < runPoolCore(skew, 'fixed_iv', 0).pooled);
  assert.equal(trimAndFill(skew.slice(0, 2), 'fixed_iv', 0), null);
});

test('ROBINS-I overall: Serious/Critical first, then No information, then the worst domain; reviewers can only raise it', async () => {
  const { emptyRobinsRow, robinsCsv, robinsOverall } = await import('../../src/office_robins');
  const r = emptyRobinsRow('r1');
  assert.equal(robinsOverall(r), 'NI');
  r.domains.confounding = 'Serious';
  r.domains.missing = 'Moderate';
  assert.equal(robinsOverall(r), 'Serious');
  r.overallOverride = 'Moderate';
  assert.equal(robinsOverall(r), 'Serious', 'an override below the worst domain is ignored');
  // No information in a domain makes the overall No information unless a domain is Serious or Critical.
  const lowNi = emptyRobinsRow('r2');
  for (const k of Object.keys(lowNi.domains) as (keyof typeof lowNi.domains)[]) lowNi.domains[k] = 'Low';
  assert.equal(robinsOverall(lowNi), 'Low');
  lowNi.domains.confounding = 'NI';
  assert.equal(robinsOverall(lowNi), 'NI');
  lowNi.domains.missing = 'Moderate';
  assert.equal(robinsOverall(lowNi), 'NI');
  lowNi.overallOverride = 'Low';
  assert.equal(robinsOverall(lowNi), 'NI', 'NI can only be raised to Serious or Critical');
  lowNi.overallOverride = 'Serious';
  assert.equal(robinsOverall(lowNi), 'Serious');
  r.overallOverride = 'Critical';
  assert.equal(robinsOverall(r), 'Critical');
  r.study = '=cmd';
  assert.match(robinsCsv([r]), /^"Study","D1 Confounding",.*\n"'=cmd","Serious","No info","No info","No info","Moderate","No info","No info","Critical"$/);
});

test('Count by paper says how many papers did not get a column', () => {
  const evidence = Array.from({ length: 10 }, (_, i) => ({ citekey: `p${i}`, page: 1, quote: 'q', highlightId: `h${i}` }));
  const row = { id: 'r', firstOrderConcept: 'a', secondOrderTheme: 'b', aggregateDimension: 'c', caseHits: [], evidence } as never;
  const c = countEvidenceByPaper([row]);
  assert.equal(c.caseNames.length, 8);
  assert.equal(c.papersLeftOut, 2);
  assert.equal(countEvidenceByPaper([row], 20).papersLeftOut, 0);
});

test('Undo count applies only to the same state with the counted columns and counts untouched, and maps rows by id', async () => {
  const { countUndoApplies, restoreCountedColumns } = await import('../../src/office_gioia');
  const row = (id: string, hits: number[]) => ({ id, firstOrderConcept: '', secondOrderTheme: '', aggregateDimension: '', caseHits: hits, evidence: [] }) as never;
  // r1 was deleted after the count; r3 was added after it (zeros).
  const fresh = () => ({ axialCaseNames: ['@a', '@b'], axialRows: [row('r2', [1, 0]), row('r3', [0, 0])] });
  const ps = fresh();
  const undo = { owner: ps, caseNames: ['Hand A'], hits: [[4], [5]], rowIds: ['r1', 'r2'], countedNames: ['@a', '@b'], countedHits: [[2, 3], [1, 0]] };
  assert.ok(countUndoApplies(undo, ps));
  assert.ok(!countUndoApplies(undo, { ...ps }), 'a restored or reloaded state is a different object');

  const renamed = fresh();
  renamed.axialCaseNames[1] = 'Renamed';
  assert.ok(!countUndoApplies({ ...undo, owner: renamed }, renamed), 'renamed columns block Undo');
  const typedOver = fresh();
  (typedOver.axialRows[0] as { caseHits: number[] }).caseHits[0] = 7;
  assert.ok(!countUndoApplies({ ...undo, owner: typedOver }, typedOver), 'a count typed over a counted cell blocks Undo');
  const typedNew = fresh();
  (typedNew.axialRows[1] as { caseHits: number[] }).caseHits[1] = 2;
  assert.ok(!countUndoApplies({ ...undo, owner: typedNew }, typedNew), 'a count typed into a code added since blocks Undo');

  restoreCountedColumns(ps, undo);
  assert.deepEqual(ps.axialCaseNames, ['Hand A']);
  assert.deepEqual((ps.axialRows as { caseHits: number[] }[]).map((r) => r.caseHits), [[5], [0]]);
});
