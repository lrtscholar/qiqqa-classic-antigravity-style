import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WordDocumentModelDto } from '../../src/bridge.ts';
import { addClip, clipCaptures, createClipStackState, formatClips } from '../../src/clip_stack_core.ts';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { createDefaultState } from '../../src/office_state.ts';
import { buildWriterDocx } from '../../src/office_docx.ts';
import { buildWriterLatex, renderRichScholarlyMarkdown } from '../../src/office_writer_core.ts';
import { readZip } from '../../src/ooxml_zip.ts';
import { renameWordBatch, rewriteCitationBatch } from '../../src/research_bus_core.ts';
import { renderWritingPreview } from '../../src/research_writing.ts';
import { writingCatalog } from '../../src/research_writing_core.ts';
import { buildQuickWordFile } from '../../src/word_browser.ts';
import { pinWordReferences, wordCitationPlan } from '../../src/word_citation_plan.ts';
import { reformatWordReferences } from '../../src/word_citations.ts';
import { importedWordDraft } from '../../src/word_import.ts';
import { reviewedWord } from '../../src/word_review.ts';
import { clipWordBlocks, wordPasteReferences, writerToWord } from '../../src/word_transfer.ts';
import { bindCitations } from '../../src/writing_bindings.ts';
import { writingCitations } from '../../src/writing_citations.ts';
import { registerWordPaste, setWordText } from '../../src/writing_ranges.ts';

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

test('quoted generated fields stay active, surrounding quotes stay literal, and failed reviews leave text intact', async () => {
  for (const options of [cluster('see “Results”'), cluster('“', '”'), cluster('see `method` @personal', ' «and others»')]) {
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
