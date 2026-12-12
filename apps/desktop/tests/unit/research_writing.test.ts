import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge.ts';
import { renderWritingPreview } from '../../src/research_writing.ts';
import {
  analyzeDraft, argumentPlan, citationProblem, evidenceMarkdown, insertionText,
  keyCorrection, markdownForNotes, sourceInsertionPoint, writingBlocks, writingCatalog, writingCitation, type WritingEvidence,
} from '../../src/research_writing_core.ts';
import { countWords } from '../../src/submission_desk_core.ts';

function paper(id: string, citekey: string, title = id) {
  return { id, citekey, title } as DocRecord;
}

const first = paper('one (source)', 'Renewal2022');
const second = paper('two', 'Synthesis-1:2021');
const duplicate = paper('another', 'renewal2022');
const lib = writingCatalog([first, second]);
const evidence: WritingEvidence = {
  id: 'h1', docId: first.id, kind: 'Highlight', page: 6, text: 'A source passage.',
  claim: 'How the mechanisms differ', stance: 'supports', interpretation: 'Check the time scale.',
};

test('a historical excerpt keeps its locator but cannot cite a different PDF as its source', () => {
  const book = { ...first, browserStoredPdf: true, browserPdfId: 'updated' };
  const catalog = writingCatalog([book]);
  const entry = { ...evidence, pdfId: 'prior' };
  const history = evidenceMarkdown(entry, catalog);
  assert.match(history, /Original PDF unavailable .*p\. 6/);
  assert.doesNotMatch(history, /\[@Renewal2022\]/);
  assert.match(evidenceMarkdown(entry, writingCatalog([{ ...book, browserPdfId: 'prior' }])), /\[@Renewal2022\] \(p\. 6\)/);
});

test('source identity uses the active library and refuses ambiguous or unsupported Writer keys', () => {
  const noKey = paper('unkeyed', '');
  const dotted = paper('dotted', 'Renewal2022.v2');
  const unsafe = paper('unsafe', 'x] [@other');
  const all = writingCatalog([first, duplicate, second, noKey, dotted, unsafe]);
  assert.equal(citationProblem(first, all), 'Ambiguous citation key');
  assert.equal(citationProblem(undefined, all), 'Source unavailable in this library');
  assert.equal(citationProblem(noKey, all), 'Missing citation key');
  for (const doc of [first, duplicate, dotted, noKey, unsafe, undefined]) assert.equal(writingCitation(doc, all), '');
  assert.equal(writingCitation(second, all, 34), '[@Synthesis-1:2021] (p. 34)');
  for (const bad of [0, -2, 3.5, Infinity, NaN]) assert.equal(writingCitation(second, all, bad), '[@Synthesis-1:2021]');
  assert.equal(writingCitation(first, writingCatalog([first, first])), '[@Renewal2022]');
});

test('reverse outline preserves exact repeated-paragraph offsets with headings, CRLF and multiline prose', () => {
  const lines = ['# Purpose', '', 'Repeated lead. A first paragraph.', 'Continued here.', '', '## Results',
    'Repeated lead. A second paragraph.', '', 'Another lead [@Renewal2022] (p. 6). Closing sentence.'];
  for (const separator of ['\n', '\r\n']) {
    const md = lines.join(separator);
    const review = analyzeDraft(md, lib);
    assert.equal(review.words, countWords(md));
    assert.deepEqual(review.paragraphs.map((p) => p.heading), ['Purpose', 'Results', 'Results']);
    assert.deepEqual(review.paragraphs.map((p) => p.lead),
      ['Repeated lead.', 'Repeated lead.', 'Another lead [@Renewal2022] (p. 6).']);
    assert.deepEqual(review.paragraphs.map((p) => md.slice(p.start, p.end)),
      [[lines[2], lines[3]].join(separator), lines[6], lines[8]]);
    assert.deepEqual(review.paragraphs.map((p) => p.sources), [0, 0, 1]);
  }
});

test('separate list items, block quotes and headings stay navigable and code stays out of the outline', () => {
  const md = ['## Heading', '* First', '  continuation', '2. Second', '> Quoted', '> line', '~~~md',
    '[@sample]', '', 'inside', '~~~', 'Conclusion.'].join('\n');
  assert.deepEqual(writingBlocks(md).map((b) => b.kind),
    ['heading', 'item', 'item', 'quote', 'code', 'paragraph']);
  const review = analyzeDraft(md, lib);
  assert.equal(review.paragraphs.length, 4);
  assert.deepEqual(review.issues, []);
  assert.deepEqual(analyzeDraft('  \n\n  ', lib).paragraphs, []);
});

test('checks citekey clusters and bare keys without turning email, code or a link destination into citations', () => {
  const md = 'A [@Renewal2022; @Synthesis-1:2021] cluster. @renewal2022. Contact team@example.net.\n\n' +
    '`[@example]` and [link](https://example.com/@user) or @absent.\n\n```\n[@fenced]\n```';
  const review = analyzeDraft(md, lib);
  assert.deepEqual([...review.citedIds], [first.id, second.id]);
  assert.deepEqual(review.mentions.get(first.id)?.map((m) => md.slice(m.start, m.end)), ['@Renewal2022', '@renewal2022']);
  assert.deepEqual(review.mentions.get(second.id)?.map((m) => md.slice(m.start, m.end)), ['@Synthesis-1:2021']);
  assert.equal(review.paragraphs[0].sources, 2);
  assert.equal(review.issues.length, 1);
  const issue = review.issues[0];
  assert.equal(issue.issue, 'Unknown key');
  assert.equal(md.slice(issue.start, issue.end), '@absent');
});

test('ambiguous keys and unsupported dotted keys never resolve to the first or prefix paper', () => {
  const all = writingCatalog([first, duplicate, second]);
  const md = '# [@Renewal2022]\n\nEvidence [@Synthesis-1:2021.v2] and @unknown.';
  const review = analyzeDraft(md, all);
  assert.equal(review.citedIds.size, 0);
  assert.deepEqual(review.issues.map((it) => it.issue), ['Ambiguous key', 'Unsupported key', 'Unknown key']);
  assert.deepEqual(review.issues.map((it) => md.slice(it.start, it.end)),
    ['@Renewal2022', '@Synthesis-1:2021.v2', '@unknown']);
});

test('inserted highlights and notes preserve the captured kind and never invent source details', () => {
  for (const kind of ['Highlight', 'Abstract', 'Direct quote']) {
    assert.equal(evidenceMarkdown({ ...evidence, kind }, lib), '“A source passage.” [@Renewal2022] (p. 6)');
  }
  for (const kind of ['Reading note', 'Sample highlight', 'Matrix suggestion', 'Verified matrix']) {
    const saved = evidenceMarkdown({ ...evidence, kind, page: undefined }, lib);
    assert.equal(saved, `${kind} · A source passage. [@Renewal2022]`);
    assert.ok(!saved.includes('“'));
  }
  assert.match(evidenceMarkdown(evidence, writingCatalog([])), /\(Check source · p\. 6\)/);
  assert.match(evidenceMarkdown({ ...evidence, title: 'Original title' }, writingCatalog([])),
    /\(Check source · Original title · p\. 6\)/);
  assert.ok(!evidenceMarkdown(evidence, writingCatalog([first, duplicate])).includes('[@'));
  const injected = evidenceMarkdown({ ...evidence, text: 'Note\n\n# title ![image](target) <script>' }, lib);
  assert.ok(!injected.includes('\n#') && !injected.includes('![image]') && !injected.includes('<script>'));
});

test('captured text cannot insert a citation or make an unsupported key silently cite its prefix', () => {
  const captured = evidenceMarkdown({ ...evidence, text: 'Contact team@example.com. [@Synthesis-1:2021] or @other.' }, lib);
  assert.ok(captured.includes('team@example.com'));
  const review = analyzeDraft(captured, lib);
  assert.deepEqual(review.issues, []);
  assert.deepEqual([...review.citedIds], [first.id]);
  assert.equal(renderWritingPreview(captured, lib).toString().match(/data-rw-open=/g)?.length, 1);
  for (const suffix of ['.v2', '#3', '+1', 'ü', '/4', '%', '=x']) {
    const problem = analyzeDraft(`[@Renewal2022${suffix}]`, lib);
    assert.equal(problem.issues[0].issue, 'Unsupported key');
    assert.equal(problem.citedIds.size, 0);
  }
});

test('argument plan uses actual claims, contrasting evidence, interpretations and explicit open questions', () => {
  const counter: WritingEvidence = {
    ...evidence, id: 'h2', docId: second.id, page: 11, kind: 'Reading note', text: 'Different context.',
    interpretation: '', stance: 'challenges',
  };
  const plan = argumentPlan('What changes?', [evidence, counter, { ...counter, id: 'm', claim: '', stance: 'method' }], lib);
  assert.equal(plan.split('## How the mechanisms differ').length, 2);
  assert.ok(plan.includes('My interpretation · Check the time scale.'));
  assert.ok(plan.includes('Challenges · Reading note · Different context. [@Synthesis-1:2021] (p. 11)'));
  assert.ok(plan.includes('How does the counterevidence narrow this claim?'));
  assert.ok(plan.includes('## Unassigned evidence'));
  assert.ok(!plan.includes('undefined'));
  assert.equal(argumentPlan('What changes?', [], lib), '');
});

test('Notes handoff links only explicit citekey and page pairs to a unique record', () => {
  const text = '[@Renewal2022] (p. 6) and [@Synthesis-1:2021] (p. 11).';
  const linked = markdownForNotes(text, lib);
  assert.equal(linked, '[@Renewal2022] [p. 6](folio://doc/one%20%28source%29?page=6) and ' +
    '[@Synthesis-1:2021] [p. 11](folio://doc/two?page=11).');
  assert.equal(markdownForNotes(linked, lib), linked);
  assert.equal(markdownForNotes(text, writingCatalog([first, duplicate])), text);
  const unmatched = ['[@Renewal2022]', '[@Renewal2022] (p. 0)', '[@unknown] (p. 9)', '`[@Renewal2022] (p. 4)`',
    '[@Renewal2022; @Synthesis-1:2021] (p. 2)', '```', text, '```'].join('\n');
  assert.equal(markdownForNotes(unmatched, lib), unmatched);
});

test('preview keeps article HTML, code samples and external media inert, linking only known source buttons', () => {
  const raw = '# Title\n\n**Strong** *emphasis* [@Renewal2022] (p. 6) [@unknown]\n\n' +
    '<img src=x onerror=alert(1)> ![remote](https://example.com/track)\n\n```\n<script>alert(2)</script>\n```';
  const out = renderWritingPreview(raw, lib).toString();
  assert.ok(out.includes('<strong>Strong</strong>') && out.includes('<em>emphasis</em>'));
  assert.ok(out.includes('data-rw-page="6"'));
  assert.equal(out.match(/data-rw-open=/g)?.length, 1);
  assert.ok(out.includes('[@unknown]'));
  assert.ok(!/<(?:img|a |script)|\shref=/.test(out));
  assert.ok(out.includes('&lt;img') && out.includes('&lt;script&gt;'));
  const emphasis = renderWritingPreview('**[@Renewal2022] (p. 2)**', lib).toString();
  assert.ok(emphasis.includes('<strong><button') && emphasis.includes('data-rw-page="2"'));
});

test('insertion respects existing punctuation, keeps selected content and separates appended plans', () => {
  const draft = 'One finding. Another.';
  const at = draft.indexOf('.');
  const inserted = insertionText(draft, at, '[@key]');
  assert.equal(draft.slice(0, at) + inserted + draft.slice(at), 'One finding [@key]. Another.');
  assert.equal(insertionText('', 0, '[@key]'), '[@key]');
  assert.equal(insertionText('Word here', 5, '[@key]'), '[@key] ');
  assert.equal(insertionText('Line\n', 5, '## Plan', true), '\n## Plan');
  assert.equal(insertionText('Line\n\n', 6, '## Plan', true), '## Plan');
});

test('a source inserted from a highlighted key leaves the previous cluster and page intact', () => {
  const text = 'One [@entry; @another] (p. 33).';
  for (const cursor of [text.indexOf(';'), text.indexOf(']'), text.indexOf('@another'), text.indexOf(' (p.'), text.indexOf('33')]) {
    const at = sourceInsertionPoint(text, cursor);
    const extra = insertionText(text, at, '[@new]');
    assert.equal(text.slice(0, at) + extra + text.slice(at), 'One [@entry; @another] (p. 33) [@new].');
  }
  assert.equal(sourceInsertionPoint(text, 0), 0);
  assert.equal(sourceInsertionPoint(text, text.length), text.length);
  assert.equal(sourceInsertionPoint('[@incomplete', 4), 4);
  assert.equal(sourceInsertionPoint('[ordinary text]', 4), 4);
});

test('explicit repair only replaces one unresolved occurrence with a uniquely identified source', () => {
  const catalog = writingCatalog([first, second, duplicate]);
  const md = '[@Renewal2022] and [@unknown; @Renewal2022] (p. 15).';
  const review = analyzeDraft(md, catalog);
  const issue = review.issues[2];
  const replacement = keyCorrection(md, issue, second, catalog);
  assert.equal(md.slice(0, issue.start) + replacement + md.slice(issue.end),
    '[@Renewal2022] and [@unknown; @Synthesis-1:2021] (p. 15).');
  assert.equal(keyCorrection(md, issue, first, catalog), '');
  assert.equal(keyCorrection(md, issue, undefined, catalog), '');
  assert.equal(keyCorrection('Edited ' + md, issue, second, catalog), '');
  const resolved = analyzeDraft('[@Renewal2022]', lib).mentions.get(first.id)![0];
  assert.equal(keyCorrection('[@Renewal2022]', resolved, second, lib), '');
});
