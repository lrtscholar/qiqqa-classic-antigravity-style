import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import type { WordDocumentModelDto } from '../../src/bridge.ts';
import { addClip, clipCaptures, createClipStackState, formatClips, mergeClips, parseClipStackState } from '../../src/clip_stack_core.ts';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { discourseOutline } from '../../src/discourse_ledger.ts';
import { createOrUpdateLiteratureNoteForDoc } from '../../src/knowledge_actions.ts';
import { appendClipsToVault } from '../../src/knowledge_clip_targets.ts';
import { vaultNoteRecords } from '../../src/knowledge_legacy_bridge.ts';
import { invalidateKnowledgeSuiteCache, loadSuiteState, saveSuiteState } from '../../src/knowledge_state.ts';
import { renderObsidianMarkdownToHtml } from '../../src/knowledge_markdown.ts';
import { notesLinkedTo } from '../../src/local_api_core.ts';
import { resetLocalStoreForTests } from '../../src/local_store.ts';
import { notePaperIndex } from '../../src/note_sources.ts';
import { appendToWriterProManuscript } from '../../src/office_clip_target.ts';
import { buildWriterDocx, citationClustersOf } from '../../src/office_docx.ts';
import { createDefaultState, loadState, saveState } from '../../src/office_state.ts';
import { insertTextIntoWordModelAtCursor } from '../../src/office_word_pane.ts';
import { buildWriterLatex, renderRichScholarlyMarkdown, WRITER_TEMPLATES } from '../../src/office_writer_core.ts';
import { readZip } from '../../src/ooxml_zip.ts';
import { citationStores, renameSuiteCitations, renameWordCitations, rewriteCitekeyInText } from '../../src/research_bus_core.ts';
import { MemoryKeyValueStore } from '../../src/studio_vault_core.ts';
import { reformatWordReferences } from '../../src/word_citations.ts';
import { clipWordBlocks, writerToWord } from '../../src/word_transfer.ts';
import {
  clipInputEvent, literalMask, replaceWriterBody, setWordText, snapshotWriterBody, verifiedCaptures,
} from '../../src/writing_ranges.ts';

const library = 'default';
const paper = { ...SEED_DOCUMENTS[0], id: 'same', citekey: 'Old', title: 'Paper', authors_display: 'Doe, Ada', year: 2021 };
const second = { ...paper, id: 'other', citekey: 'Other', title: 'Second paper' };
const docs = [paper, second];
const keys = citationStores(library);
const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
beforeEach(() => {
  invalidateKnowledgeSuiteCache();
  Object.defineProperty(globalThis, 'localStorage', { value: new MemoryKeyValueStore(), configurable: true });
});
afterEach(() => {
  invalidateKnowledgeSuiteCache();
  resetLocalStoreForTests();
  if (before) Object.defineProperty(globalThis, 'localStorage', before);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});
const rename = { from: 'Old', to: 'Expanded2025', docId: paper.id };
const origin = { sourceDocId: paper.id, sourceLibraryId: library, citekey: paper.citekey, title: paper.title };
function clip(text: string, id = 'clip') {
  return addClip(createClipStackState(), { ...origin, text }, 10, id).clip!;
}

test('a literature update uses the recorded generated prefix and respects personal edits to every other field', async () => {
  const first = await createOrUpdateLiteratureNoteForDoc(paper, [], { libraryId: library });
  assert.ok(first);
  const state = loadSuiteState();
  const note = state.obsidian.notes.find((n) => n.id === first.noteId)!;
  const personal = 'My custom heading\n## Personal Synthesis\n\nA conclusion.\n\n## Personal Synthesis & Connections\n  ';
  note.body = note.body.slice(0, note.body.indexOf('## Personal Synthesis')) + personal;
  note.title = 'My title';
  note.folder = 'My evidence';
  note.frontmatter.tags = ['manual'];
  note.frontmatter.status = 'evergreen';
  note.frontmatter.aliases = ['Keep me'];
  assert.equal(saveSuiteState(state), true);
  await appendClipsToVault('## Personal Synthesis & Connections\nQuoted [@Old].', [
    { docId: paper.id, citekey: paper.citekey, title: paper.title },
  ], 1, library);
  const again = await createOrUpdateLiteratureNoteForDoc({ ...paper, reading_stage: 'Top priority', tags: ['New'] }, [
    { page: 3, text: '## Personal Synthesis & Connections' },
  ], { libraryId: library, silent: true });
  assert.equal(again?.needsReview, false);
  const updated = loadSuiteState().obsidian.notes.find((n) => n.id === first.noteId)!;
  assert.ok(updated.body.includes(personal));
  assert.ok(updated.body.includes('Top priority'));
  assert.ok(updated.body.includes('Quoted [@Old].'));
  assert.equal(updated.title, 'My title');
  assert.equal(updated.folder, 'My evidence');
  assert.deepEqual(updated.frontmatter.aliases, ['Keep me']);
  assert.deepEqual(updated.frontmatter.tags, ['manual']);
  assert.equal(updated.frontmatter.status, 'evergreen');
});

test('missing, edited and ambiguous generated regions remain byte-for-byte intact and get a review copy', async () => {
  const initial = await createOrUpdateLiteratureNoteForDoc(paper, [], { libraryId: library });
  assert.ok(initial);
  for (const legacy of [false, true]) {
    const state = loadSuiteState();
    const note = state.obsidian.notes.find((n) => n.id === initial.noteId)!;
    const revised = 'My independent preface\n> [!note] Bibliographic Provenance\n> **Citekey**: [[@Old]]\n\n' + note.body;
    note.body = revised;
    if (legacy) delete note.literatureSource;
    assert.equal(saveSuiteState(state), true);
    const again = await createOrUpdateLiteratureNoteForDoc({ ...paper, abstract_text: 'New source details.' }, [], { libraryId: library });
    assert.equal(again?.needsReview, true);
    const current = loadSuiteState();
    const after = current.obsidian.notes.find((n) => n.id === initial.noteId)!;
    assert.equal(after.body, revised);
    assert.ok(after.proposedSource?.includes('New source details.'));
    const copied = structuredClone(current);
    assert.equal(renameSuiteCitations(copied, keys.notes, library, rename), 1);
    assert.equal(copied.obsidian.notes.find((n) => n.id === initial.noteId)!.body, revised);
  }
});

test('each collection paper requires its own verified origin, even if another library has identical IDs and keys', async () => {
  const refs = docs.map((d) => ({ libraryId: library, docId: d.id, title: d.title, citekey: d.citekey }));
  assert.ok(await appendClipsToVault('Read [[@Old]] and [[@Other]].', refs, 2, library));
  const n = loadSuiteState().obsidian.notes[0];
  const moved = [{ ...paper, citekey: 'Moved' }, { ...second, citekey: 'Old' }];
  assert.equal(notePaperIndex(moved, library).resolve(n, '@Old'), moved[0]);
  assert.equal(notePaperIndex([moved[1]], library).resolve(n, '@Old'), undefined);
  assert.equal(notePaperIndex(docs, 'foreign').resolve(n, '@Old'), undefined);
  assert.doesNotMatch(renderObsidianMarkdownToHtml(n.body, [n], docs, 0, library, { libraryId: 'foreign', note: n }), /data-fks-open-doc/);
  const legacy = { ...n, citationLibraryId: undefined, capturedPapers: undefined };
  assert.equal(notePaperIndex(docs, library).resolve(legacy, '@Old'), undefined);
  const conflict = { ...n, capturedPapers: refs.map((p) => ({ ...p, citekey: 'Old' })) };
  assert.equal(notePaperIndex(docs, library).resolve(conflict, '@Old'), undefined);
  const wrong = { ...n, capturedPapers: [refs[0], { ...refs[1], libraryId: 'foreign' }] };
  assert.equal(notePaperIndex(docs, library).resolve(wrong, '@Old'), undefined);
  for (const d of docs) {
    assert.equal(notesLinkedTo(vaultNoteRecords(), d, docs, library).length, 1);
    assert.equal(notesLinkedTo(vaultNoteRecords(), d, docs, 'foreign').length, 0);
  }
});

test('clip links that occur inside a passage remain literal while the formatter adds a genuine source link', async () => {
  const clips = [clip('A token [@Old], [[@Other]] and [example](folio://doc/other?page=3).')];
  const text = formatClips(clips, 'obsidian');
  const refs = [{ libraryId: library, docId: paper.id, title: paper.title, citekey: paper.citekey }];
  assert.ok(await appendClipsToVault(text, refs, clips.length, library, clipCaptures(clips, 'obsidian', text)));
  const note = loadSuiteState().obsidian.notes[0];
  const output = renderObsidianMarkdownToHtml(note.body, [note], docs, 0, library, { libraryId: library, note });
  assert.match(note.body, /A token \[@Old\]/);
  assert.match(output, /data-fks-open-doc="same"/);
  assert.doesNotMatch(output, /data-folio-prov=|data-fks-open-doc="other"/);
});

test('dedupe, persistence and merge cannot silently bind identical cross-library clips to a single paper', () => {
  const a = addClip(createClipStackState(), { ...origin, text: 'Identical' }, 1, 'a');
  const b = addClip(a.state, { ...origin, sourceLibraryId: 'elsewhere', text: 'Identical' }, 2, 'b');
  assert.equal(b.state.clips.length, 2);
  const parsed = parseClipStackState(JSON.parse(JSON.stringify(b.state)))!;
  assert.deepEqual(parsed.clips.map((c) => c.sourceLibraryId), [library, 'elsewhere']);
  const combined = mergeClips(parsed, ['a', 'b'], 3, 'combined');
  const merged = combined.clips.find((c) => c.id === 'combined')!;
  assert.equal(merged.sourceDocId, null);
  assert.equal(merged.sourceLibraryId, undefined);
});

test('all clip formats protect literal citations and expose only tags emitted by the formatter', () => {
  const passage = 'The source repeated [@Old] and [@Other] as examples.';
  const clips = [clip(passage), clip('Second passage [@Old].', 'two')];
  for (const format of ['plain', 'bulleted', 'obsidian', 'outline', 'tsv', 'mdtable', 'apa', 'ieee', 'chicago'] as const) {
    const text = formatClips(clips, format);
    const frozen = clipCaptures(clips, format, text);
    assert.ok(frozen.length);
    const changed = rewriteCitekeyInText(text, 'Old', 'Expanded2025', undefined, frozen);
    assert.ok(changed.text.includes(passage), format);
    assert.ok(changed.text.includes('Second passage [@Old].'), format);
    assert.ok(!literalMask(text, frozen).includes('Other'), format);
    if (format === 'bulleted' || format === 'mdtable') assert.equal(changed.count, 2);
    if (format === 'outline') assert.equal(changed.count, 1);
    const altered = text + ' unexpected [@Old]';
    assert.equal(rewriteCitekeyInText(altered, 'Old', 'New', undefined, clipCaptures(clips, format, altered)).count, 0);
  }
});

test('Writer, Word, preview, LaTeX and DOCX preserve a literal source token while the generated same-key tag follows two renames', async () => {
  const first = loadState(docs, library);
  Object.assign(first.writer, { bodyMarkdown: 'Author [@Old].', abstractText: '', marginComments: [], trackedChanges: [], baselineSnapshot: '' });
  assert.equal(await saveState(first), true);
  const clips = [clip('Research used [@Other] and [@Old].')];
  const body = formatClips(clips, 'bulleted');
  const captures = clipCaptures(clips, 'bulleted', body);
  await appendToWriterProManuscript(docs, body, library, { captures });
  const writer = loadState(docs, library).writer;
  replaceWriterBody(writer, '📖 ' + writer.bodyMarkdown);
  snapshotWriterBody(writer);
  const record = { libraryId: library, writer };
  assert.equal(renameSuiteCitations(record, keys.office, library, rename), 4);
  assert.equal(renameSuiteCitations(record, keys.office, library, { ...rename, from: rename.to, to: 'K' }), 4);
  assert.ok(writer.bodyMarkdown.includes('Research used [@Other] and [@Old].'));
  assert.ok(writer.bodyMarkdown.endsWith('[@K]'));
  assert.equal(writer.baselineSnapshot, writer.bodyMarkdown);
  const available = [{ ...paper, citekey: 'K' }, second];
  const preview = renderRichScholarlyMarkdown(writer.bodyMarkdown, 'ieee', available, [], '', writer.captured);
  assert.deepEqual(preview.orderedEntries.map((e) => e.docId), [paper.id]);
  assert.ok(preview.bodyHtml.includes('Research used [@Other] and [@Old].'));
  assert.deepEqual(citationClustersOf(writer.bodyMarkdown, writer.captured), [['K'], ['K']]);
  assert.ok(buildWriterLatex(writer, available).includes('[@Other]'));
  const archive = await readZip(buildWriterDocx(writer, available).bytes);
  const xml = new TextDecoder().decode(archive.get('word/document.xml'));
  const text = [...xml.matchAll(/<w:t(?: [^>]*)?>(.*?)<\/w:t>/g)].map((m) => m[1]).join('');
  assert.ok(text.includes('Research used [@Other] and [@Old].'), text);
  const doc: WordDocumentModelDto = { title: 'Quick', blocks: [...writerToWord(writer), ...clipWordBlocks(body, 'bulleted', captures)] };
  assert.equal(renameWordCitations(doc, 'Old', 'Changed'), 1);
  assert.equal(renameWordCitations(doc, 'K', 'Changed'), 2);
  const bullets = doc.blocks.filter((b) => b.kind === 'bullet');
  assert.equal(bullets.length, 2);
  assert.ok(bullets.every((b) => b.text.includes('Research used [@Other] and [@Old].') && b.text.endsWith('[@Changed]')));
});

test('a caret transfer preserves only captured portions through typing and refuses a stale position', () => {
  const clips = [clip('Plain [@Old] data.')];
  const text = formatClips(clips, 'plain');
  const transfer = clipInputEvent({ start: 2, end: 2, replacement: text }, clipCaptures(clips, 'plain', text));
  const w = createDefaultState(docs).writer;
  w.bodyMarkdown = 'A  [@Old].';
  replaceWriterBody(w, 'A ' + text + ' [@Old].', transfer);
  replaceWriterBody(w, 'Start ' + w.bodyMarkdown);
  const result = rewriteCitekeyInText(w.bodyMarkdown, 'Old', 'New', undefined, w.captured);
  assert.equal(result.text, 'Start A Plain [@Old] data. [@New].');
  const stale = 'Prefix moved ' + w.bodyMarkdown;
  assert.deepEqual(verifiedCaptures(stale, w.captured), [{ start: 0, text: stale }]);
  assert.equal(rewriteCitekeyInText(stale, 'Old', 'New', undefined, w.captured).text, stale);
});

test('InCite formats only explicit placeholders and recorded references, preserving measurements, quotes and literal examples', () => {
  const raw = [
    'A benefit (n = 45) [@Old] and [23] [@Old]. Third (Ada, 2001) [@Old].',
    '> Author quote (n = 32) [@Old] {Old}.',
    '“An inline quotation {Old} [@Old]” `{Old}` and \\{Old} and $x_{Old}$.',
    '~~~', '{Old} [@Old]', '~~~',
  ].join('\n');
  const quote = 'An exact quotation {Old} [@Old].';
  const doc: WordDocumentModelDto = { title: 'Draft', blocks: [
    { kind: 'paragraph', text: raw + '\n{Old}' }, { kind: 'quote', text: quote }, { kind: 'table', rows: [['{Old}']] },
    { kind: 'bullet', text: 'Copied {Old}', captured: [{ start: 0, text: 'Copied {Old}' }] },
  ] };
  assert.equal(reformatWordReferences(doc, docs, 'ieee'), 1);
  const b = doc.blocks[0];
  assert.ok(b.kind === 'paragraph');
  assert.equal(b.text, raw + '\n[1] [@Old]');
  setWordText(b, 'Intro. ' + b.text);
  assert.equal(reformatWordReferences(doc, docs, 'apa7'), 1);
  assert.equal(b.text, 'Intro. ' + raw + '\n(Doe, 2021) [@Old]');
  assert.deepEqual(doc.blocks[1], { kind: 'quote', text: quote });
  assert.equal(reformatWordReferences(doc, [paper, { ...paper, id: 'other' }], 'ieee'), 0);
  assert.equal(reformatWordReferences(doc, [{ ...paper, id: 'unrelated' }], 'ieee'), 0);
  setWordText(b, b.text.replace('(Doe, 2021)', '(n = 42)'));
  assert.equal(reformatWordReferences(doc, docs, 'ieee'), 0);
  assert.ok(b.text.endsWith('(n = 42) [@Old]'));
});

test('real Quick Word insertion metadata survives a citekey expansion, a style change and displaced cursors', () => {
  const doc: WordDocumentModelDto = { title: 'Draft', blocks: [{ kind: 'paragraph', text: 'Data (n = 45).' }] };
  insertTextIntoWordModelAtCursor(doc, '(Doe, 2021) [@Old]', ['Old'], [paper.id]);
  assert.equal(renameWordCitations(doc, 'Old', 'Expanded2025'), 1);
  const b = doc.blocks[0];
  assert.ok(b.kind === 'paragraph');
  assert.equal(reformatWordReferences(doc, [{ ...paper, citekey: 'Expanded2025' }], 'ieee'), 1);
  assert.equal(b.text, 'Data (n = 45). [1] [@Expanded2025]');
  b.text = 'stale ' + b.text;
  assert.equal(reformatWordReferences(doc, [{ ...paper, citekey: 'Expanded2025' }], 'apa7'), 0);
});

test('Discourse preserves evidence with nested quotation marks, data and literal references across Word edits', () => {
  const quote = 'The "example" [@Old] and {Old} (n = 45) are literal.';
  const item = { id: 'evidence', sourceLibraryId: library, docId: paper.id, citekey: paper.citekey,
    pageOrLoc: 'p. 6', quote, intent: 'Supports' as const };
  const claims = [{ id: 'my-claim', sourceLibraryId: library, questionText: 'Question', claimText: 'My **wording** [@Old].', evidence: [item] }];
  for (const active of [library, 'foreign']) {
    const { blocks, citekeys } = discourseOutline(claims, docs, active);
    const model = { title: '', blocks };
    assert.deepEqual(citekeys, active === library ? ['Old'] : []);
    assert.equal(reformatWordReferences(model, docs, 'ieee'), 0);
    assert.equal(renameWordCitations(model, 'Old', 'New'), active === library ? 2 : 0);
    assert.equal(blocks[1].kind === 'paragraph' && blocks[1].text, active === library ? 'Claim: My **wording** [@New].' : 'Claim: My **wording** [@Old].');
    assert.equal(blocks[2].kind === 'bullet' && blocks[2].text,
      '[Supports] "' + quote + '" (p. 6) [@' + (active === library ? 'New' : 'Old') + ']');
  }
});

test('Discourse exports a replaced PDF as unlinked until the original file is primary again', () => {
  const item = { id: 'passage', sourceLibraryId: library, docId: paper.id, citekey: paper.citekey,
    pageOrLoc: 'p. 4', quote: 'Original text', intent: 'Supports' as const, pdfId: 'file-a' };
  const claims = [{ id: 'one', sourceLibraryId: library, questionText: 'Q', claimText: 'C', evidence: [item] }];
  for (const browserPdfId of ['file-a', 'file-b', 'file-a']) {
    const doc = { ...paper, browserStoredPdf: true, browserPdfId };
    const { blocks, citekeys } = discourseOutline(claims, [doc], library);
    assert.deepEqual(citekeys, browserPdfId === 'file-a' ? [paper.citekey] : []);
    assert.equal(renameWordCitations({ title: '', blocks }, paper.citekey, 'New'), browserPdfId === 'file-a' ? 1 : 0);
  }
});

test('scaffolds have only headings, and Word preserves consecutive, nested, terminal and fenced headings in order', () => {
  for (const template of WRITER_TEMPLATES) {
    assert.ok(template.headings.every((h) => /^#{1,6} [^\n]+$/.test(h) && !h.includes('@')));
  }
  const writer = createDefaultState(docs).writer;
  Object.assign(writer, { title: '', authors: '', affiliation: '', abstractText: '', bodyMarkdown:
    'Opening\n# Analysis\n## Method\n~~~\n# Example\n~~~\n###### Conclusions' });
  const blocks = writerToWord(writer);
  assert.deepEqual(blocks.filter((b) => b.kind === 'heading').map((b) => [b.level, b.text]), [
    [1, 'Analysis'], [2, 'Method'], [6, 'Conclusions'],
  ]);
  assert.deepEqual(blocks[0], { kind: 'paragraph', text: 'Opening' });
});
