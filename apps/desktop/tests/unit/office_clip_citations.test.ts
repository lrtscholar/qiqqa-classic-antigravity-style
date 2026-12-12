import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WordDocumentModelDto } from '../../src/bridge';
import { addClip, createClipStackState, formatClips, type Clip, type PasteFormatId } from '../../src/clip_stack_core';
import { SEED_DOCUMENTS } from '../../src/data';
import { editWriterBody, officeParts, renameOfficeText } from '../../src/office_citations';
import { appendToWriterProManuscript } from '../../src/office_clip_target';
import { officeClipText } from '../../src/office_clip_text';
import { buildWriterDocx, citationClustersOf } from '../../src/office_docx';
import { createDefaultState, loadState, officeLabFile } from '../../src/office_state';
import { OFFICE_WRITERS } from '../../src/office_store_lock';
import { editWordBlock, editWordCell, renameWordSources, wordCitationPlan, writerWordBlocks } from '../../src/office_word_citations';
import { buildWriterFodtXml, buildWriterLatex, buildWriterTypst, renderRichScholarlyMarkdown, writerSource } from '../../src/office_writer_core';
import { readZip } from '../../src/ooxml_zip';

const paper = SEED_DOCUMENTS.find((d) => d.id === 'doc-fsrs')!;
const docs = [paper], key = paper.citekey, libraryId = 'default';
const rename = { docId: paper.id, from: key, to: 'study.2022' };
const verbatim = `jane@${key}.org @${key}.v2 and @${key} [@${key}, p. 3]`;
const quote = (label: string, source = libraryId): Clip => addClip(createClipStackState(), {
  text: label + ' ' + verbatim, sourceDocId: paper.id, sourceLibraryId: source, citekey: key,
  authors: source === libraryId ? paper.authors_display : 'Smith, Alex', year: source === libraryId ? 2022 : 2020,
  note: 'Note | [@' + key + ']', page: 3, contentType: 'quote',
}, 0, label).clip!;
const foreign = quote('Foreign', 'peer-B');
const local = quote('Owned');
const unknown = { ...quote('Unowned'), sourceLibraryId: undefined, sourceDocId: null };
const clips = [foreign, local, unknown];
const transfer = (items: Clip[], format: PasteFormatId = 'bulleted') => {
  const bodyMarkdown = formatClips(items, format);
  const { blocks, passages } = officeClipText(items, bodyMarkdown, format, docs, libraryId);
  const writer = { ...createDefaultState([]).writer, abstractText: '', trackedChanges: [], marginComments: [], bodyMarkdown, passages };
  return { writer, doc: { blocks, title: 'Study' } as WordDocumentModelDto };
};
const scope = (w: ReturnType<typeof transfer>['writer']) => ({ libraryId, passages: w.passages });
const text = (d: WordDocumentModelDto) => d.blocks.map((b) => b.kind === 'table' ? b.rows.flat().join(' ') : b.text).join('\n');
const preview = (w: ReturnType<typeof transfer>['writer']) =>
  renderRichScholarlyMarkdown(w.bodyMarkdown, 'apa7', docs, [], scope(w));
async function xml(w: ReturnType<typeof transfer>['writer']) {
  const archive = await readZip(buildWriterDocx(w, docs, '', undefined, libraryId).bytes);
  return new TextDecoder().decode(archive.get('word/document.xml'));
}

for (const format of ['bulleted', 'obsidian', 'outline', 'mdtable'] as const) {
  test(`${format}: mixed captures format and rename only the verified generated tag`, () => {
    const { writer, doc } = transfer(clips, format);
    assert.deepEqual(citationClustersOf(writer.bodyMarkdown, docs, scope(writer)), [[key]]);
    assert.deepEqual(preview(writer).orderedEntries.map((e) => e.docId), [paper.id]);
    const plan = wordCitationPlan(doc, docs, libraryId);
    assert.equal(plan.protectedText, true);
    assert.deepEqual(plan.keys, [key]);
    const formatted = text(plan.document(['(Ye et al., 2022)'], [paper.title]));
    assert.equal(formatted.match(/\(Ye et al\., 2022\)/g)?.length, 1);
    assert.ok(formatted.includes(paper.title));
    assert.ok(!text(doc).includes(paper.title));
    assert.equal(renameWordSources(doc, libraryId, rename), 1);
    const next = renameOfficeText(writer.bodyMarkdown, scope(writer), rename);
    assert.equal(next.count, 1);
    for (const value of [text(doc), next.text]) {
      assert.equal(value.split(rename.to).length, 2);
      for (const clip of clips) assert.ok(value.includes(clip.text), clip.text);
    }
    const changed = [{ ...paper, citekey: rename.to }];
    assert.deepEqual(wordCitationPlan(doc, changed, libraryId).keys, [rename.to]);
    assert.deepEqual(citationClustersOf(next.text, changed, { libraryId, passages: next.passages }), [[rename.to]]);
    assert.equal(renameWordSources(doc, libraryId, { ...rename, from: rename.to, to: key }), 1);
    assert.equal(renameOfficeText(next.text, { libraryId, passages: next.passages }, { ...rename, from: rename.to, to: key }).text, writer.bodyMarkdown);
  });
}

test('all source-language downloads, Word preview, FODT and DOCX ignore the unowned source', async () => {
  const { writer, doc } = transfer([foreign, unknown]);
  const view = preview(writer);
  assert.deepEqual(view.orderedEntries, []);
  assert.ok(view.bodyHtml.includes(foreign.text));
  assert.deepEqual(wordCitationPlan(doc, docs, libraryId).keys, []);
  assert.deepEqual(citationClustersOf(writer.bodyMarkdown, docs, scope(writer)), []);
  assert.equal(renameWordSources(doc, libraryId, rename), 0);
  assert.equal(renameOfficeText(writer.bodyMarkdown, scope(writer), rename).text, writer.bodyMarkdown);
  const docx = await xml(writer);
  for (const result of [docx, buildWriterFodtXml(writer, docs, libraryId), buildWriterLatex(writer, docs, libraryId),
    buildWriterTypst(writer, docs, libraryId), writerSource(writer, docs, libraryId, 'md').body]) {
    assert.ok(result.includes('jane@' + key + '.org'));
    assert.ok(result.includes('@' + key + '.v2'));
    assert.doesNotMatch(result, /Ye et al\.|Stochastic Shortest Path|\\cite\{|\\bibitem\{/i);
  }
  assert.ok(docx.includes('[@' + key + ', p. 3]'));
  assert.ok(!docx.includes('w:val="Bibliography"'));
});

test('preview and every export cite the one linked tag, preserving its page and all matching quoted tokens', async () => {
  const { writer } = transfer(clips);
  const view = preview(writer);
  assert.ok(view.bodyHtml.includes('(Ye et al., 2022) p. 3'));
  assert.ok(view.bodyHtml.includes(local.text));
  const docx = await xml(writer);
  assert.equal(docx.split('w:val="Bibliography"').length, 2);
  assert.ok(docx.includes('Ye et al., 2022'));
  assert.ok(docx.includes('p. 3'));
  assert.ok(docx.includes(local.text));
  assert.ok(buildWriterFodtXml(writer, docs, libraryId).includes(paper.title));
  const latex = buildWriterLatex(writer, docs, libraryId);
  assert.equal(latex.split('\\cite[p. 3]{' + key + '}').length, 2);
  assert.ok(latex.includes(local.text));
  assert.equal(buildWriterTypst(writer, docs, libraryId).split(paper.title).length, 2);
  assert.equal(writerSource(writer, docs, libraryId, 'md').body.split('[@' + key + ', p. 3]').length, 2);
});

test('a switched library, reused key, duplicate owner or damaged ranges cannot bind to another record', () => {
  const { doc, writer } = transfer([local]);
  const other = { ...paper, id: 'different' };
  for (const [records, active] of [[docs, 'peer-B'], [[other], libraryId], [[paper, other], libraryId], [[paper, paper], libraryId]] as const) {
    assert.deepEqual(wordCitationPlan(doc, [...records], active).keys, []);
    assert.deepEqual(citationClustersOf(writer.bodyMarkdown, [...records], { libraryId: active, passages: writer.passages }), []);
  }
  assert.equal(renameWordSources(doc, libraryId, { ...rename, docId: other.id }), 0);
  assert.equal(renameOfficeText(writer.bodyMarkdown, scope(writer), { ...rename, docId: other.id }).count, 0);
  assert.deepEqual(citationClustersOf('Edited elsewhere ' + writer.bodyMarkdown, docs, scope(writer)), []);
  writer.passages[0].tag!.at = -1;
  assert.deepEqual(preview(writer).orderedEntries, []);
});

test('typing before a passage, editing a table and copying Writer sections into Word preserve the correct offsets', () => {
  const { writer, doc } = transfer(clips);
  const prefix = '# Introduction\n\n🔍 Personal writing\n';
  editWriterBody(writer, prefix + writer.bodyMarkdown);
  editWriterBody(writer, writer.bodyMarkdown.replace('Owned ', 'Owned and annotated '));
  const copied = { title: writer.title, blocks: writerWordBlocks(writer) };
  assert.equal(renameWordSources(copied, libraryId, rename), 1);
  assert.ok(text(copied).includes('Owned and annotated ' + verbatim));
  assert.ok(text(copied).includes(foreign.text));
  const b = doc.blocks[1];
  assert.ok(b.kind === 'bullet');
  editWordBlock(b, 'Preface ' + b.text);
  assert.equal(renameWordSources(doc, libraryId, rename), 1);
  const table = transfer(clips, 'mdtable').doc;
  const t = table.blocks[0];
  assert.ok(t.kind === 'table');
  assert.equal(t.rows[1][3], foreign.note);
  editWordCell(t, 2, 0, 'Study ' + t.rows[2][0]);
  assert.equal(renameWordSources(table, libraryId, rename), 1);
  assert.ok(t.rows[2][0].endsWith('[@' + rename.to + ']'));
  assert.equal(t.rows[2][2], local.text);
});

test('editing the generated tag retires its former owner, keeping the new literal text', () => {
  const { writer } = transfer([local]);
  const next = writer.bodyMarkdown.slice(0, -1) + '0]';
  editWriterBody(writer, next);
  assert.deepEqual(preview(writer).orderedEntries, []);
  assert.equal(renameOfficeText(writer.bodyMarkdown, scope(writer), rename).text, next);
});

test('plain joined preserves quantitative text, whitespace, the word References and apparent markup in both editors', async () => {
  const value = '> 5 mg/L\n\n- 3.15\n\n\nReferences\n\n# 5\n\n  ' + verbatim;
  const { writer, doc } = transfer([{ ...local, text: value }], 'plain');
  assert.equal(text(doc), value);
  assert.equal(doc.blocks[0].kind, 'paragraph');
  assert.equal(renameWordSources(doc, libraryId, rename), 0);
  assert.ok(preview(writer).bodyHtml.includes('&gt; 5 mg/L'));
  const docx = await xml(writer);
  assert.ok(docx.includes('&gt; 5 mg/L'));
  assert.ok(docx.includes('- 3.15'));
  assert.doesNotMatch(docx, /w:val="(?:Quote|ListBullet|Bibliography)"/);
});

test('authored citations still work beside emails, qualified keys, math, quotes, code and captured passages', () => {
  const raw = `jane@${key}.org @${key}.v2 "[@${key}]" ‘@${key}’ \u0060@${key}\u0060 $@${key}$\n> @${key}\n`;
  const body = raw + `See @${key}. [@${key}; @other]`;
  const parts = officeParts(body, docs);
  assert.deepEqual(parts.flatMap((p) => p.keys ?? []), [key, key, 'other']);
  const next = renameOfficeText(body, { libraryId }, rename);
  assert.equal(next.text, raw + `See @${rename.to}. [@${rename.to}; @other]`);
  const printed = renderRichScholarlyMarkdown(body, 'apa7', docs, []);
  assert.ok(printed.bodyHtml.includes('jane@' + key + '.org @' + key + '.v2'));
  assert.equal(wordCitationPlan({ title: '', blocks: [{ kind: 'paragraph', text: 'jane@' + key + '.org' }] }, docs, libraryId).protectedText, true);
});

test('replacing an owned passage with identical foreign text retires its link even during a peer append', async () => {
  const saved = createDefaultState([]);
  const owned = transfer([local]).writer;
  const peer = transfer([{ ...local, sourceLibraryId: 'peer-B' }]).writer;
  assert.equal(peer.bodyMarkdown, owned.bodyMarkdown);
  saved.writer = owned;
  const store = new Map([[OFFICE_WRITERS.lab.key as string, JSON.stringify(saved)]]);
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value),
  };
  const editor = loadState(docs);
  assert.ok(await appendToWriterProManuscript(docs, 'An unverified @' + key));
  editWriterBody(editor.writer, peer.bodyMarkdown, { start: 0, end: owned.bodyMarkdown.length, passages: peer.passages });
  assert.ok(await officeLabFile.save(editor));
  const fresh = loadState(docs).writer;
  assert.equal(fresh.bodyMarkdown, peer.bodyMarkdown + '\n\nAn unverified @' + key + '\n');
  assert.deepEqual(citationClustersOf(fresh.bodyMarkdown, docs, { libraryId, passages: fresh.passages }), []);
});

test('a peer append and repeated saves rebase Writer origins with the exact text', async () => {
  const saved = createDefaultState([]);
  saved.writer.bodyMarkdown = 'My introduction';
  const store = new Map([[OFFICE_WRITERS.lab.key as string, JSON.stringify(saved)]]);
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value),
  };
  const editor = loadState(docs);
  const { writer } = transfer(clips, 'obsidian');
  assert.ok(await appendToWriterProManuscript(docs, writer.bodyMarkdown, writer.passages));
  for (const text of ['First revision', 'A much longer second revision']) {
    editWriterBody(editor.writer, text);
    assert.ok(await officeLabFile.save(editor));
    const fresh = loadState(docs).writer;
    assert.equal(fresh.bodyMarkdown, text + '\n\n' + writer.bodyMarkdown + '\n');
    assert.deepEqual(citationClustersOf(fresh.bodyMarkdown, docs, { libraryId, passages: fresh.passages }), [[key]]);
  }
});
