import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WordDocumentModelDto } from '../../src/bridge.ts';
import { addClip, clipCaptures, createClipStackState, formatClips } from '../../src/clip_stack_core.ts';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { createDefaultState } from '../../src/office_state.ts';
import { buildWriterDocx } from '../../src/office_docx.ts';
import { insertTextIntoWordModelAtCursor } from '../../src/office_word_pane.ts';
import { buildWriterLatex, renderRichScholarlyMarkdown } from '../../src/office_writer_core.ts';
import { readZip } from '../../src/ooxml_zip.ts';
import { renameWordBatch, rewriteCitationBatch } from '../../src/research_bus_core.ts';
import { renderWritingPreview } from '../../src/research_writing.ts';
import { analyzeDraft, writingCatalog } from '../../src/research_writing_core.ts';
import { buildQuickWordFile } from '../../src/word_browser.ts';
import { pinWordReferences, wordCitationPlan } from '../../src/word_citation_plan.ts';
import { reformatWordReferences } from '../../src/word_citations.ts';
import { importedWordDraft } from '../../src/word_import.ts';
import { reviewedWord } from '../../src/word_review.ts';
import { clipWordBlocks, wordPasteReferences, writerToWord } from '../../src/word_transfer.ts';
import { bindCitations, bindDraftCitations, bindWriter, checkedWriter } from '../../src/writing_bindings.ts';
import { writingCitations } from '../../src/writing_citations.ts';
import { editBindings, registerWordPaste, replaceWriterBody, setWordText } from '../../src/writing_ranges.ts';

const first = { ...SEED_DOCUMENTS.find((d) => d.id === 'doc-fsrs')!, browserStoredPdf: true, browserPdfId: 'file-a' };
const second = SEED_DOCUMENTS.find((d) => d.id === 'doc-epub-book')!;
const docs = [first, second];
const key = first.citekey;
const marker = '[@' + key + ']';
const other = '[@' + second.citekey + ']';
const catalog = writingCatalog(docs, 'default');
const model = (...texts: string[]): WordDocumentModelDto => ({
  title: '', blocks: texts.map((text) => ({ kind: 'paragraph', text })),
});
const xml = async (bytes: Uint8Array) => new TextDecoder().decode((await readZip(bytes)).get('word/document.xml'));
const rename = [{ from: key, to: 'Changed2025', docId: first.id }];
const reassigned = [{ ...first, citekey: 'Changed2025' }, second,
  { ...SEED_DOCUMENTS.find((d) => d.id === 'doc-asreview')!, citekey: key }];
const page = { locatorType: 'page', locatorValue: '7', prefix: '', suffix: '', suppressAuthor: false };
const cluster = (prefix: string, suffix = '') => ({ narrative: false, items: [{ ...page, prefix, suffix }] });

function generated() {
  const doc = model('Before. ' + marker);
  pinWordReferences(doc, docs);
  return reviewedWord(doc, wordCitationPlan(doc, docs).spans[0], docs, 'original', true, cluster(''))!;
}

test('a Writer or Project revision retains an earlier source through temporary quotes and transfer', async () => {
  const prior = 'Before. ' + marker + ' (p. 7)';
  const initial = bindCitations(prior, undefined, undefined, catalog, true);
  const updated = writingCatalog(reassigned, 'default');
  const after = 'After. ' + marker + ' (p. 8) revised.';
  for (const text of ['“' + prior + '”', 'Example “Before.\n' + marker + ' (p. 7)”']) {
    const hidden = bindDraftCitations(text, undefined, editBindings(prior, text, initial), catalog, true);
    assert.deepEqual(hidden?.map((b) => [b.docId, b.pdfId]), [[first.id, 'file-a']]);
    assert.equal(writingCitations(text).length, 0);
    assert.equal(rewriteCitationBatch(text, rename, [], undefined, hidden, 'default').text, text);
    assert.equal(bindCitations(text, undefined, hidden, updated), undefined);
    const writer = { ...createDefaultState(docs).writer, bodyMarkdown: text, bindings: hidden, title: '',
      abstractText: '', authors: '', affiliation: '', marginComments: [], trackedChanges: [] };
    bindWriter(writer, updated, true);
    assert.equal(checkedWriter(writer, reassigned, 'default').issues, 0);
    const copy = { title: '', blocks: writerToWord(writer) };
    assert.equal(wordCitationPlan(copy, reassigned).cited.length, 0);
    const block = copy.blocks[0];
    if (block.kind === 'paragraph' && copy.blocks.length === 1) {
      setWordText(block, after);
      pinWordReferences(copy, reassigned);
      assert.deepEqual(wordCitationPlan(copy, reassigned).issues, [key]);
    }
    replaceWriterBody(writer, after);
    bindWriter(writer, updated, true);
    assert.deepEqual(writer.bindings?.map((b) => [b.docId, b.pdfId, b.page]), [[first.id, 'file-a', 8]]);
    assert.equal(analyzeDraft(after, updated, undefined, writer.bindings).issues.length, 1);
    const checked = checkedWriter(writer, reassigned, 'default');
    assert.equal(checked.issues, 1);
    assert.equal(wordCitationPlan({ title: '', blocks: writerToWord(checked.writer) }, reassigned).cited.length, 0);
    const output = await xml(buildWriterDocx(checked.writer, reassigned).bytes);
    assert.ok(output.includes('@' + key) && !output.includes('Machine Learning Framework'));
  }
});

test('a whole paragraph edit preserves the old identity and demands review of its altered locator', async () => {
  for (const revised of ['Revised. [1, page 8] ' + marker + ' next.', 'Revised. [1, page 8] ' + marker,
    '📝 Revised. [1, page 8]' + marker + ' next.', 'Before. [1, page 8] ' + marker + ' next.']) {
    const doc = generated();
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    setWordText(block, '“' + block.text + '”');
    assert.equal(renameWordBatch(doc, rename), 0);
    setWordText(block, block.text.slice(1));
    assert.deepEqual(wordCitationPlan(doc, reassigned).issues, [key]);
    setWordText(block, revised);
    pinWordReferences(doc, reassigned);
    assert.deepEqual(block.formatted?.map((r) => r.docIds), [[first.id]]);
    for (const library of [docs, reassigned]) {
      const plan = wordCitationPlan(doc, library);
      assert.equal(plan.spans.length, 0);
      assert.equal(plan.unresolved.length, 1);
      assert.equal(plan.unresolved[0].damaged, true);
      assert.equal(plan.unresolved[0].cluster?.items[0].locatorValue, '7');
      assert.throws(() => buildQuickWordFile(doc, plan, true));
    }
    const site = wordCitationPlan(doc, reassigned).unresolved[0];
    const fixed = reviewedWord(doc, site, reassigned, 'original', true, { narrative: false, items: [{ ...page, locatorValue: '8' }] })!;
    assert.ok(fixed, JSON.stringify(site));
    const output = await xml(buildQuickWordFile(fixed, wordCitationPlan(fixed, reassigned), true));
    assert.ok(output.includes(revised.replace(/\s*\[@ye2022stochastic\]/, '')));
    assert.ok(output.includes('Stochastic Shortest Path'));
    assert.ok(!output.includes('Machine Learning Framework') && !output.includes('[1, page 8] [1]'));
    assert.equal(block.text, revised);
  }
});

test('a shared prefix or suffix of the paragraph does not admit new prose into a damaged citation', () => {
  for (const [left, right] of [['Before. Extra ', ''], ['Before. ', ' next.'], ['Before. New ', ' next.']]) {
    const doc = generated();
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    const changed = '[1, page 8] ' + marker;
    setWordText(block, left + changed + right);
    pinWordReferences(doc, reassigned);
    const issue = wordCitationPlan(doc, reassigned).unresolved[0];
    assert.equal(issue.text, changed);
    const fixed = reviewedWord(doc, issue, reassigned, 'original', true, cluster(''))!;
    assert.equal((fixed.blocks[0] as { text: string }).text, left + '[1, page 7] [@Changed2025]' + right);
  }
});

test('editing a damaged label again cannot lose the original source behind a prefix containing @', () => {
  const plain = model('Before. ' + marker);
  pinWordReferences(plain, docs);
  const doc = reviewedWord(plain, wordCitationPlan(plain, docs).spans[0], docs, 'original', true, cluster('see @editor'))!;
  const block = doc.blocks[0];
  assert.ok(block.kind === 'paragraph');
  setWordText(block, block.text.slice(0, -1));
  setWordText(block, 'Revised. [1, page 8] ' + marker + ' next.');
  pinWordReferences(doc, reassigned);
  assert.deepEqual(wordCitationPlan(doc, reassigned).unresolved[0]?.docIds, [first.id]);
  assert.deepEqual(wordCitationPlan(doc, reassigned).cited, []);
});

test('uncertain label boundaries require a specific selection and cannot consume a neighboring citation', () => {
  const doc = generated();
  const block = doc.blocks[0];
  assert.ok(block.kind === 'paragraph');
  const changed = 'New ' + other + ' prose (edited by hand) ' + marker + ' ending.';
  setWordText(block, changed);
  pinWordReferences(doc, reassigned);
  const plan = wordCitationPlan(doc, reassigned);
  const issue = plan.unresolved[0];
  assert.ok(issue.checkExtent);
  assert.deepEqual(plan.cited, [second]);
  assert.deepEqual(issue.docIds, [first.id]);
  const end = issue.start + issue.text.length;
  assert.equal(reviewedWord(doc, issue, reassigned, 'original', true, cluster('')), undefined);
  assert.equal(reviewedWord(doc, issue, reassigned, 'original', true, cluster(''), { start: 0, end }), undefined);
  const fixed = reviewedWord(doc, issue, reassigned, 'original', true, cluster(''), { start: changed.indexOf('('), end })!;
  assert.equal((fixed.blocks[0] as { text: string }).text, 'New ' + other + ' prose [2, page 7] [@Changed2025] ending.');
  const literal = reviewedWord(doc, issue, reassigned, 'literal', true)!;
  assert.equal((literal.blocks[0] as { text: string }).text, changed);
  assert.deepEqual(wordCitationPlan(literal, reassigned).cited, [second]);
});

test('bulk duplication, splitting and regrouping cannot assign a surviving generated marker to another paper', () => {
  for (const text of ['After. ' + marker + ' and ' + marker + '.', 'After. {' + key + '}.', 'After. @' + key + '.']) {
    const doc = generated();
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    setWordText(block, text);
    pinWordReferences(doc, reassigned);
    const plan = wordCitationPlan(doc, reassigned, true);
    assert.equal(plan.spans.length, 0);
    assert.ok(plan.unresolved.every((s) => s.damaged && s.docIds?.[0] === first.id));
    assert.equal(plan.unresolved.length, text.split(key).length - 1);
  }
  const doc = model('Before. [@' + key + '; @' + second.citekey + ']');
  pinWordReferences(doc, docs);
  const pair = reviewedWord(doc, wordCitationPlan(doc, docs).spans[0], docs, 'original', true,
    { narrative: false, items: [page, { ...page, locatorValue: '13' }] })!;
  const block = pair.blocks[0];
  assert.ok(block.kind === 'paragraph');
  setWordText(block, 'After. ' + other + ' and ' + marker + ' separately.');
  pinWordReferences(pair, reassigned);
  const plan = wordCitationPlan(pair, reassigned);
  assert.equal(plan.spans.length, 0);
  assert.deepEqual(plan.unresolved.map((r) => [r.docIds?.[0], r.cluster?.items[0].locatorValue]), [[second.id, '13'], [first.id, '7']]);
});

test('matched standalone placeholders acquire an immutable identity before Reformat, even through a bulk edit', () => {
  for (const spelling of ['{' + key + '}', '{@' + key + '}']) {
    for (const append of [true, false]) {
      const incoming = model('Compare ' + spelling + '.');
      const doc = importedWordDraft(model('Before.'), incoming, append, true);
      const block = doc.blocks.at(-1)!;
      assert.ok(block.kind === 'paragraph');
      pinWordReferences(doc, docs);
      pinWordReferences(doc, docs);
      assert.equal(block.formatted?.length, 1);
      assert.deepEqual(block.formatted?.[0].docIds, [first.id]);
      assert.equal(wordCitationPlan(doc, docs).cited.length, 0);
      assert.equal(wordCitationPlan(doc, docs, true).cited[0].id, first.id);
      const current = structuredClone(doc);
      assert.equal(reformatWordReferences(current, docs, 'ieee'), 1);
      assert.ok(wordCitationPlan(current, docs).spans[0].text.includes(marker));
      setWordText(block, 'Now ' + spelling + ' in this passage.');
      pinWordReferences(doc, reassigned);
      assert.deepEqual(block.formatted?.[0].docIds, [first.id]);
      for (const placeholders of [false, true]) {
        const plan = wordCitationPlan(doc, reassigned, placeholders);
        assert.deepEqual(plan.issues, [key]);
        assert.deepEqual(plan.cited, []);
        assert.deepEqual(plan.unresolved[0].owners, [first.id]);
      }
      assert.equal(reformatWordReferences(doc, reassigned, 'ieee'), 0);
      const repaired = reviewedWord(doc, wordCitationPlan(doc, reassigned).unresolved[0], reassigned, 'original', true)!;
      assert.deepEqual(wordCitationPlan(repaired, reassigned).cited, [reassigned[0]]);
      const literal = importedWordDraft(model('Before.'), incoming, append, false);
      pinWordReferences(literal, docs);
      assert.equal(reformatWordReferences(literal, reassigned, 'ieee'), 0);
      assert.equal(literal.blocks.at(-1)?.formatted, undefined);
    }
  }
  const ambiguous = model('Compare {' + key + '}.');
  pinWordReferences(ambiguous, [...docs, reassigned[2]]);
  assert.deepEqual(wordCitationPlan(ambiguous, docs, true).issues, [key]);
  assert.equal(reformatWordReferences(ambiguous, docs, 'ieee'), 0);
});

test('whitespace, soft breaks, comments, nested options and later TeX arguments are never placeholders', () => {
  const tag = '{' + key + '}';
  const calls = [
    '\\texttt\n' + tag, '\\href{https://example.org} ' + tag, '\\href \r\n {https://example.org}\n' + tag,
    '\\custom*[one {]} two]\n{first {nested}} \t ' + tag, '\\textit % explain\n ' + tag,
    '\\cmd{first}\n[second] \n ' + tag, '\\texttt{soft\nbreak ' + tag + '}', '\\' + tag,
    'inline' + tag, tag + 'suffix', '{{' + key + '}}', '“' + tag + '”', '\x60' + tag + '\x60',
  ].join(', ');
  const doc = model(calls + ' then ' + tag + '.');
  pinWordReferences(doc, docs);
  assert.equal(doc.blocks[0].formatted?.length, 1);
  assert.equal(reformatWordReferences(doc, docs, 'ieee'), 1);
  assert.equal((doc.blocks[0] as { text: string }).text, calls + ' then [1] ' + marker + '.');
  const writer = { ...createDefaultState(docs).writer, bodyMarkdown: '\\texttt\n' + tag + ' then ' + tag + '.',
    abstractText: '', title: '', authors: '', affiliation: '' };
  const copy = { title: '', blocks: writerToWord(writer) };
  assert.equal(reformatWordReferences(copy, docs, 'ieee'), 1);
  assert.equal((copy.blocks[1] as { text: string }).text, tag + ' then [1] ' + marker + '.');
});

test('TeX examples never rename or cite their arguments while unrelated prose still renders', async () => {
  const command = '\\texttt\n{Example ' + marker + '} and \\href{https://example.org} {see ' + marker + '}.';
  const body = command + ' Then ' + other + '.';
  assert.equal(rewriteCitationBatch(body, rename).count, 0);
  const explicit = '\\texttt{\\cite{' + key + '}} and \\cite{' + key + '}';
  assert.equal(rewriteCitationBatch(explicit, rename).text, '\\texttt{\\cite{' + key + '}} and \\cite{Changed2025}');
  assert.deepEqual(writingCitations(body).map((c) => c.key), [second.citekey]);
  assert.equal(renderWritingPreview(body, catalog).toString().match(/data-rw-open=/g)?.length, 1);
  const writer = { ...createDefaultState(docs).writer, bodyMarkdown: body, title: '', abstractText: '',
    authors: '', affiliation: '', marginComments: [], trackedChanges: [] };
  for (const doc of [model(body), { title: '', blocks: writerToWord(writer) }]) {
    assert.equal(renameWordBatch(doc, rename), 0);
    const plan = wordCitationPlan(doc, docs);
    assert.deepEqual(plan.cited.map((p) => p.id), [second.id]);
    assert.equal((await xml(buildQuickWordFile(doc, plan, true))).split(marker).length, 3);
  }
  assert.equal((await xml(buildWriterDocx(writer, docs).bytes)).split(marker).length, 3);
});

test('a command name in pasted evidence, code or a quotation cannot hide the next standalone citation', () => {
  const literal = '\\texttt';
  const tag = '{' + key + '}';
  const body = literal + ' ' + tag + '. \x60\\texttt\x60 ' + tag + '. “\\texttt” ' + tag +
    '.\n\x60\x60\x60\n\\texttt\n\x60\x60\x60\n' + tag + '. \\broken{unclosed\n\n' + tag;
  const doc = model(body);
  doc.blocks[0].captured = [{ start: 0, text: literal }];
  pinWordReferences(doc, docs);
  assert.equal(reformatWordReferences(doc, docs, 'ieee'), 5);
  assert.equal((doc.blocks[0] as { text: string }).text, body.replaceAll(tag, '[1] ' + marker));
});

test('delimited TeX examples and comments keep literal placeholders without hiding neighboring prose', () => {
  const tag = '{' + key + '}';
  for (const example of ['\\verb|' + tag + '|', '\\verb*+' + tag + '+', '\\verb%' + tag + '%', '\\lstinline[language=TeX]!' + tag + '!',
    '\\mintinline{tex}|' + tag + '|', '\\begin{verbatim}\nExample ' + tag + '\n\\end{verbatim}',
    '\\texttt{result % the closing brace is a comment }\n' + tag + '\n}']) {
    const doc = model(example + ' then ' + tag);
    pinWordReferences(doc, docs);
    assert.equal(doc.blocks[0].formatted?.length, 1, example);
    assert.equal(reformatWordReferences(doc, docs, 'ieee'), 1);
    assert.equal((doc.blocks[0] as { text: string }).text, example + ' then [1] ' + marker);
  }
});

for (const pageEnd of [2, 5]) test('a page-two clip keeps one editable locator in all Word handoffs, end=' + pageEnd, async () => {
  const clip = addClip(createClipStackState(), {
    text: 'Compare ' + marker + ' as printed.', sourceDocId: first.id, sourceLibraryId: 'default',
    sourcePdfId: 'file-a', page: 2, pageEnd, citekey: key,
  }, 1, 'excerpt').clip!;
  const body = formatClips([clip], 'bulleted');
  const captures = clipCaptures([clip], 'bulleted', body);
  const bindings = bindCitations(body, captures, undefined, catalog, true);
  const source = { libraryId: 'default', docId: first.id, page: 2, pdfId: 'file-a' };
  const writer = { ...createDefaultState(docs).writer, title: '', authors: '', affiliation: '', abstractText: '',
    bodyMarkdown: body, captured: captures, bindings, citationStyle: 'ieee' as const, marginComments: [], trackedChanges: [] };
  const value = pageEnd === 2 ? '2' : '2–5';
  const pageLabel = (pageEnd === 2 ? 'p. ' : 'pp. ') + value;
  const tag = '[@' + key + ', ' + pageLabel + ']';
  const preview = renderRichScholarlyMarkdown(body, 'ieee', docs, [], '', captures);
  for (const text of [preview.bodyHtml, await xml(buildWriterDocx(writer, docs).bytes)]) {
    assert.ok(text.includes('[1, ' + pageLabel + ']'));
    assert.ok(!text.includes('[[1]'));
  }
  const pasted = model('Intro. ');
  const event = new Event('input');
  const edit = { start: 7, end: 7, replacement: body };
  registerWordPaste(event, { edit, captured: captures, bindings }, wordPasteReferences(body, captures, bindings));
  const paragraph = pasted.blocks[0];
  assert.ok(paragraph.kind === 'paragraph');
  setWordText(paragraph, 'Intro. ' + body, undefined, undefined, event);
  const direct = { title: '', blocks: clipWordBlocks(body, 'bulleted', captures, bindings) };
  for (const doc of [direct, pasted, { title: '', blocks: writerToWord(writer) }]) {
    pinWordReferences(doc, docs);
    const plan = wordCitationPlan(doc, docs);
    assert.equal(plan.spans.length, 1);
    const site = plan.spans[0];
    assert.equal(site.text, tag);
    assert.deepEqual(site.source, source);
    assert.equal(site.cluster?.items[0].locatorValue, value);
    const original = await xml(buildQuickWordFile(doc, plan, true));
    assert.ok(original.includes('[1, page ' + value + ']'));
    assert.ok(original.includes(marker + ' as printed.'));
    const detached = structuredClone(doc);
    assert.equal(reformatWordReferences(detached, docs, 'ieee', 'export'), 1);
    const prepared = wordCitationPlan(detached, docs);
    assert.equal(prepared.spans.length, 1);
    assert.equal(prepared.spans[0].keepLabel, '[1, page ' + value + ']');
    assert.equal(prepared.spans[0].text, prepared.spans[0].keepLabel + ' ' + marker);
    assert.equal(await xml(buildQuickWordFile(detached, prepared, true)), original);
    const result = reviewedWord(doc, site, docs, 'original', true, { narrative: false, items: [{ ...page, locatorValue: '8' }] })!;
    const updated = wordCitationPlan(result, docs);
    assert.deepEqual(updated.spans[0].source, { ...source, page: 8 });
    const output = await xml(buildQuickWordFile(result, updated, true));
    assert.ok(output.includes('[1, page 8]'));
    assert.ok(!output.includes(pageLabel));
    assert.ok(!output.includes('[[1'));
    assert.equal(result.blocks[0].captured?.[0].source?.page, 2);
    assert.equal(doc.blocks[0].formatted?.[0].source?.page, 2);
  }
});

test('only complete editable page and chapter locators are consumed with the marker', () => {
  const loc = marker + ' (p. 12)';
  const chapter = other + ' (ch. 3)';
  const doc = model(loc + ' ' + chapter + ' ' + loc);
  const block = doc.blocks[0];
  assert.ok(block.kind === 'paragraph');
  block.captured = [{ start: block.text.length - ' (p. 12)'.length, text: ' (p. 12)' }];
  block.formatted = [{ start: 0, text: marker, keys: [key], docIds: [first.id] }];
  pinWordReferences(doc, docs);
  const plan = wordCitationPlan(doc, docs);
  assert.deepEqual(plan.spans.map((s) => s.text), [loc, chapter, marker]);
  assert.deepEqual(plan.spans.map((s) => s.cluster?.items[0].locatorType), ['page', 'chapter', undefined]);
  assert.equal(wordCitationPlan(model('[@' + key + ', pp. 12–2]'), docs).spans.length, 0);
});

test('multi-line examples survive renames, preview, Writer and Quick Word exports without adding a source', async () => {
  for (const pair of ['“”', '‘’', '""', "''", '«»', '「」', '『』']) {
    const before = '📝 Instructions said ' + pair[0] + 'Use the abbreviation';
    const after = marker + ' in the text.' + pair[1] + ' Then cite ' + other + '.';
    const body = before + '\r\n' + after;
    assert.deepEqual(writingCitations(body).map((t) => t.start), [body.lastIndexOf('@')]);
    assert.equal(rewriteCitationBatch(body, rename).count, 0);
    const preview = renderWritingPreview(body, catalog).toString();
    assert.ok(preview.includes(marker));
    assert.equal(preview.match(/data-rw-open=/g)?.length, 1);
    const rich = renderRichScholarlyMarkdown(body, 'ieee', docs, []);
    assert.ok(rich.bodyHtml.includes(marker));
    assert.deepEqual(rich.orderedEntries.map((e) => e.docId), [second.id]);
    const writer = { ...createDefaultState(docs).writer, bodyMarkdown: body, abstractText: body,
      title: '', authors: '', affiliation: '', marginComments: [], trackedChanges: [],
      bindings: bindCitations(body, undefined, undefined, catalog, true) };
    assert.equal((await xml(buildWriterDocx(writer, docs).bytes)).split(marker).length, 3);
    assert.equal(buildWriterLatex(writer, docs).split(marker).length, 3);
    for (const doc of [model(body), model(before, after), { title: '', blocks: writerToWord(writer) }]) {
      pinWordReferences(doc, docs);
      assert.equal(renameWordBatch(doc, rename), 0);
      const plan = wordCitationPlan(doc, docs);
      assert.deepEqual(plan.cited.map((d) => d.id), [second.id]);
      const output = await xml(buildQuickWordFile(doc, plan, true));
      assert.ok(output.includes(marker));
      assert.ok(output.includes('Then cite [1].'));
      assert.ok(!output.includes('Stochastic Shortest Path'));
    }
  }
});

test('captured quote marks, inline and fenced code cannot open or close an author quotation', () => {
  const captured = '” inside a source';
  const body = '“Read ' + captured + '\n```\n”\n```\n' + marker + '” then `“`\n' + other + ' `”`';
  const spans = [{ start: body.indexOf(captured), text: captured, source: { libraryId: 'default', docId: first.id } }];
  const draft = model(body);
  draft.blocks[0].captured = spans;
  assert.deepEqual(wordCitationPlan(draft, docs).cited, [second]);
  assert.deepEqual(writingCitations(body, spans).map((c) => c.key), [second.citekey]);
  const writer = { ...createDefaultState(docs).writer, bodyMarkdown: body, abstractText: '', captured: spans };
  assert.ok(buildWriterLatex(writer, docs).includes(marker));
  const word = { title: '', blocks: writerToWord(writer) };
  assert.ok(word.blocks.some((b) => b.captured?.some((s) => s.source?.docId === first.id && s.text === captured)));
  assert.deepEqual(wordCitationPlan(word, docs).cited, [second]);
});

test('initial InCite insertion and restored drafts enforce the native display label constraints', () => {
  for (const prefix of ['@editor [@other]', '@editor\n[1]', '@editor\r[1]']) {
    const doc = model('Before.');
    const original = structuredClone(doc);
    const snippet = prefix + ' [1, page 7] ' + marker;
    assert.equal(insertTextIntoWordModelAtCursor(doc, snippet, [key], [first.id], cluster(prefix)), false);
    assert.deepEqual(doc, original);
    const prior = model(snippet);
    prior.blocks[0].formatted = [{ start: 0, text: snippet, keys: [key], docIds: [first.id], keepLabel: true, cluster: cluster(prefix) }];
    assert.ok(wordCitationPlan(prior, docs).unresolved[0]?.damaged);
    assert.deepEqual(wordCitationPlan(prior, docs).cited, []);
  }
  const doc = model('Before.');
  const prefix = '@editor “Results”';
  assert.ok(insertTextIntoWordModelAtCursor(doc, prefix + ' [1, page 7] ' + marker, [key], [first.id], cluster(prefix)));
  assert.deepEqual(wordCitationPlan(doc, docs).cited, [first]);
});

test('quoted generated fields stay active, surrounding quotes stay literal, and failed reviews leave text intact', async () => {
  for (const options of [cluster('see “Results”'), cluster('“', '”'), cluster('see `method` @personal', ' «and others»'),
    cluster('@editor “Results”')]) {
    const doc = model('First ' + marker + ' then ' + other + '.');
    pinWordReferences(doc, docs);
    const initial = structuredClone(doc);
    const site = wordCitationPlan(doc, docs).spans[0];
    const next = reviewedWord(doc, site, docs, 'original', true, options)!;
    assert.ok(next);
    const plan = wordCitationPlan(next, docs);
    assert.deepEqual(plan.cited, docs);
    const output = await xml(buildQuickWordFile(next, plan, true));
    assert.ok(output.includes('[1, page 7]'));
    assert.ok(!output.includes(marker));
    assert.ok(output.includes('References'));
    assert.equal(reformatWordReferences(next, docs, 'apa', true), 1);
    assert.equal(renameWordBatch(next, rename), 1);
    const block = next.blocks[0];
    assert.ok(block.kind === 'paragraph');
    assert.ok(block.text.includes('[@Changed2025]'));
    const wrapped = '“' + block.text + '”';
    setWordText(block, wrapped);
    assert.deepEqual(wordCitationPlan(next, docs).spans, []);
    assert.equal(renameWordBatch(next, [{ from: 'Changed2025', to: 'Later', docId: first.id }]), 0);
    assert.equal(reviewedWord(doc, site, docs, 'original', true, cluster('bad ' + other)), undefined);
    assert.deepEqual(doc, initial);
  }
});
