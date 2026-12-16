import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { addClip, clipCaptures, createClipStackState, formatClips } from '../../src/clip_stack_core.ts';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { createOrUpdateLiteratureNoteForDoc } from '../../src/knowledge_actions.ts';
import { appendClipsToVault } from '../../src/knowledge_clip_targets.ts';
import { createResearchNote, vaultNoteRecords } from '../../src/knowledge_legacy_bridge.ts';
import { invalidateKnowledgeSuiteCache, loadSuiteState } from '../../src/knowledge_state.ts';
import { renderObsidianMarkdownToHtml } from '../../src/knowledge_markdown.ts';
import { notesLinkedTo } from '../../src/local_api_core.ts';
import { resetLocalStoreForTests } from '../../src/local_store.ts';
import { notePaperIndex, wikiTargets } from '../../src/note_sources.ts';
import { buildWriterDocx, citationClustersOf } from '../../src/office_docx.ts';
import { createDefaultState } from '../../src/office_state.ts';
import type { WriterState } from '../../src/office_types.ts';
import { buildWriterFodtXml, buildWriterLatex, buildWriterTypst, renderRichScholarlyMarkdown } from '../../src/office_writer_core.ts';
import { recordLiveEdit, resolveWriterChange } from '../../src/office_writer_track.ts';
import { readZip, xmlUnescape } from '../../src/ooxml_zip.ts';
import { citationStores, renameSuiteCitations, renameWordCitations } from '../../src/research_bus_core.ts';
import { addProject, activeProject, createResearchProject, patchProject, researchLibrary } from '../../src/research_project.ts';
import { renameProjectCitations } from '../../src/research_renames.ts';
import { renderWritingPreview } from '../../src/research_writing.ts';
import { analyzeDraft, draftForNotes, writingCatalog } from '../../src/research_writing_core.ts';
import { MemoryKeyValueStore } from '../../src/studio_vault_core.ts';
import { clipWordBlocks, writerToWord } from '../../src/word_transfer.ts';
import { changeRange } from '../../src/writing_changes.ts';
import { writingCitationGroups, writingInlineParts, writingLines } from '../../src/writing_citations.ts';
import { clipInputEvent, editCaptures, inputReplacement, portableMarkdown, replaceWriterBody, verifiedCaptures, watchWritingInput } from '../../src/writing_ranges.ts';
import { changedParts, writingProposal } from '../../src/writing_versions.ts';

const library = 'default';
const first = { ...SEED_DOCUMENTS[0], id: 'first/one_id#]', citekey: 'Old', title: 'A primary source' };
const second = { ...first, id: 'second', citekey: 'Other', title: 'Second paper' };
const docs = [first, second];
const keys = citationStores(library);
const change = { docId: first.id, from: 'Old', to: 'NewLonger2025' };
const renamed = [{ ...first, citekey: change.to }, { ...second, citekey: change.from }];
const example = '> 0.5 mg/kg. a * b * c. [@Old] costs $4 and $20.';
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
const source = { libraryId: library, docId: first.id, page: 3 };
function sourceClip(text: string) {
  return addClip(createClipStackState(), { text, sourceDocId: first.id, sourceLibraryId: library,
    page: 3, citekey: first.citekey, title: first.title }, 1, 'clip').clip!;
}
function writer(body: string, text: string, start = body.indexOf(text)): WriterState {
  return { ...createDefaultState(docs).writer, title: 'Manuscript', abstractText: '', bodyMarkdown: body,
    captured: [{ start, text, source }], trackedChanges: [], marginComments: [], baselineSnapshot: '' };
}

for (const existing of [true, false]) test(`a single source survives key retirement and reuse in ${existing ? 'an existing' : 'a new'} literature note`, async () => {
  if (existing) assert.ok(await createOrUpdateLiteratureNoteForDoc(first, [], { libraryId: library }));
  const clips = [sourceClip('Measurement > 0.5. An example [[@Other]] and [@Other].')];
  const text = formatClips(clips, 'obsidian');
  const paper = { libraryId: library, docId: first.id, title: first.title, citekey: first.citekey };
  const saved = await appendClipsToVault(text, [paper], 1, library, clipCaptures(clips, 'obsidian', text));
  assert.equal(saved?.created, !existing);
  const suite = loadSuiteState();
  assert.equal(renameSuiteCitations(suite, keys.notes, library, change), 1);
  const n = suite.obsidian.notes[0];
  assert.ok(n.captured?.every((span) => n.body.startsWith(span.text, span.start)));
  assert.equal(notesLinkedTo(vaultNoteRecords(), second, docs, library).length, 0);
  const links = wikiTargets(n.body);
  assert.equal(links.length, 2, n.body);
  for (const target of links) {
    assert.equal(notePaperIndex(renamed, library).resolve(n, target)?.id, first.id);
    assert.equal(notePaperIndex(renamed, 'elsewhere').resolve(n, target), undefined);
    assert.equal(notePaperIndex([renamed[1]], library).resolve(n, target), undefined);
  }
  const html = renderObsidianMarkdownToHtml(n.body, [n], renamed, 0, library, { libraryId: library, note: n });
  assert.equal((html.match(/data-fks-open-doc=/g) ?? []).length, 2);
  assert.doesNotMatch(html, /data-fks-open-doc="second"/);
});

test('the actual pasted location disambiguates identical authored and captured tokens and persists their paper identity', () => {
  const clips = [sourceClip('[@Old]')];
  const text = '[@Old]';
  const event = clipInputEvent({ start: 0, end: 0, replacement: text }, clipCaptures(clips, 'plain', text));
  const draft = text + text;
  const captured = editCaptures(text, draft, undefined, event);
  assert.deepEqual(captured, [{ start: 0, text, source }]);
  const p = { ...createResearchProject('Draft', '', 'draft'), draft, draftCaptured: captured };
  assert.ok(addProject(library, p));
  assert.equal(renameProjectCitations(library, [change]), 1);
  const active = activeProject(researchLibrary(library));
  assert.equal(active.draft, '[@Old][@NewLonger2025]');
  assert.deepEqual(active.draftCaptured, captured);
  assert.equal(patchProject(library, active, { draft: 'Draft ' + active.draft }).ok, true);
  assert.deepEqual(activeProject(researchLibrary(library)).draftCaptured, [{ start: 6, text, source }]);
});

test('project notes rebase source positions when adding an actual page link and skip literal citations in the passage', () => {
  const catalog = writingCatalog(docs);
  const intro = 'Author [@Other] (p. 4).\n\n';
  const body = intro + example;
  const capture = [{ start: intro.length, text: example, source }];
  assert.deepEqual([...analyzeDraft(body, catalog, capture).citedIds], [second.id]);
  const preview = renderWritingPreview(body, catalog, capture).toString();
  assert.match(preview, /&gt; 0\.5 mg\/kg\. a \* b \* c\. \[@Old\]/);
  assert.equal((preview.match(/data-rw-open=/g) ?? []).length, 1);
  const note = draftForNotes(body, catalog, library, capture);
  assert.ok(note.text.includes('folio://doc/second?page=4&library=default'));
  assert.equal(note.captures?.[0].start, note.text.indexOf(example));
  assert.ok(createResearchNote('New note', note.text, library, 'draft', note.captures));
  const vault = loadSuiteState();
  assert.equal(renameSuiteCitations(vault, keys.notes, library, change), 0);
  const n = vault.obsidian.notes[0];
  assert.ok(n.body.endsWith(example));
  const rendered = renderObsidianMarkdownToHtml(n.body, [n], docs, 0, library, { libraryId: library, note: n });
  assert.match(rendered, /&gt; 0\.5 mg\/kg\. a \* b \* c\. \[@Old\]/);
  assert.ok(notesLinkedTo(vaultNoteRecords(), first, docs, library).length);
  assert.equal(notesLinkedTo(vaultNoteRecords(), first, docs, 'foreign').length, 0);
});

function remove(w: WriterState, start: number, end: number) {
  const prior = w.bodyMarkdown, next = prior.slice(0, start) + prior.slice(end);
  const edit = { start, end, replacement: '' };
  recordLiveEdit(w.trackedChanges, prior, next, 'Scholar', 'now', () => 'change', w.captured, edit);
  replaceWriterBody(w, next, undefined, { edit, captured: [] });
}

for (const backward of [true, false]) test(`coalesced ${backward ? 'Backspace' : 'Delete'} restores the exact citation and its source metadata`, () => {
  const intro = '📄 Author [@Old].\n\n';
  const w = writer(intro + example, example);
  for (let i = 0; i < example.length; i++) {
    const start = backward ? w.bodyMarkdown.length - 1 : intro.length;
    remove(w, start, start + 1);
  }
  assert.equal(w.bodyMarkdown, intro);
  assert.equal(w.trackedChanges.length, 1);
  assert.equal(changeRange(w.trackedChanges[0], intro)?.start, intro.length);
  const reload = JSON.parse(JSON.stringify(w)) as WriterState;
  resolveWriterChange(reload, reload.trackedChanges[0], 'reject');
  assert.equal(reload.bodyMarkdown, intro + example);
  assert.equal(reload.captured?.map((part) => part.text).join(''), example);
  assert.ok(reload.captured?.every((part) => part.source?.docId === first.id));
  assert.equal(renameSuiteCitations({ libraryId: library, writer: reload }, keys.office, library, change), 1);
  assert.ok(reload.bodyMarkdown.endsWith(example));
});

test('rejection restores only the protected half of a mixed deletion and leaves an uncertain deletion pending', () => {
  const original = 'Opening.\n\n' + example + ' Author [@Old].\n\nEnding.';
  const w = writer(original, example);
  remove(w, original.indexOf(example), original.indexOf('\n\nEnding'));
  const error = structuredClone(w);
  error.bodyMarkdown = 'Entirely different text';
  resolveWriterChange(error, error.trackedChanges[0], 'reject');
  assert.equal(error.bodyMarkdown, 'Entirely different text');
  assert.equal(error.trackedChanges[0].status, 'pending');
  resolveWriterChange(w, w.trackedChanges[0], 'reject');
  assert.equal(w.bodyMarkdown, original);
  assert.equal(renameSuiteCitations({ libraryId: library, writer: w }, keys.office, library, change), 1);
  assert.ok(w.bodyMarkdown.includes(example + ' Author [@NewLonger2025].'));
});

test('a single combined manuscript and abstract preserve symbols in both XML and the other export paths', async () => {
  const lines = [example, '# Not a heading', '- 42', '```', '$$p$$', 'Literal: **two** [@Old].'];
  const passage = lines.join('\n');
  const body = passage + '\n\nAuthor [@Other].';
  const w = writer(body, passage);
  w.abstractText = example;
  w.abstractCaptured = [{ start: 0, text: example, source }];
  const rendered = renderRichScholarlyMarkdown(body, w.citationStyle, docs, [], w.abstractText, w.captured, w.abstractCaptured);
  assert.deepEqual(rendered.orderedEntries.map((entry) => entry.docId), [second.id]);
  assert.doesNotMatch(rendered.bodyHtml, /<blockquote>|<h2 |<em>|<strong>/);
  assert.match(rendered.abstractHtml.toString(), /a \* b \* c/);
  assert.deepEqual(citationClustersOf(body, w.captured), [['Other']]);
  const { bytes } = buildWriterDocx(w, docs, '', { citations: new Map([['Old', 'WRONG'], ['Other', 'FORMATTED']]), entries: ['One entry'] });
  const entries = await readZip(bytes);
  const xml = new TextDecoder().decode(entries.get('word/document.xml'));
  const joined = [...xml.matchAll(/<w:t(?: [^>]*)?>(.*?)<\/w:t>/g)].map((m) => xmlUnescape(m[1])).join('');
  for (const line of lines) assert.ok(joined.includes(line), line);
  assert.equal(joined.split(example).length, 3);
  assert.ok(!joined.includes('WRONG') && joined.includes('FORMATTED'));
  assert.ok(buildWriterFodtXml(w, docs).includes('# Not a heading'));
  assert.ok(buildWriterLatex(w, docs).includes('a * b * c.'));
  assert.ok(buildWriterTypst(w, docs).includes('a \\* b \\* c.'));
  const quick = { title: 'Quick Word', blocks: writerToWord(w) };
  assert.equal(renameWordCitations(quick, 'Old', 'Bad'), 0);
  assert.equal(renameWordCitations(quick, 'Other', 'New'), 1);
  for (const line of lines) assert.ok(quick.blocks.some((b) => b.kind === 'paragraph' && b.text === line));
});

test('only explicit formatters can create a quote or a bullet in Quick Word', () => {
  for (const content of ['> 0.5 mg/kg', '- 42', 'References', '# Heading']) {
    const clips = [sourceClip(content)];
    for (const format of ['plain', 'bulleted', 'obsidian'] as const) {
      const text = formatClips(clips, format);
      const spans = clipCaptures(clips, format, text);
      const blocks = clipWordBlocks(text, format, spans);
      assert.equal(blocks[0].kind, format === 'plain' ? 'paragraph' : format === 'bulleted' ? 'bullet' : 'quote');
      assert.ok(blocks[0].kind !== 'table' && blocks[0].text.includes(content));
      const mask = writingLines(text, spans)[0].syntax;
      if (format === 'plain') assert.ok(!/^[-#>]/.test(mask));
      else assert.ok(mask.startsWith(format === 'bulleted' ? '- ' : '> '));
    }
  }
});

test('a captured greater-than sign does not turn a following authored citation into a blockquote', () => {
  const draft = example + ' Author [@Old].';
  const project = { ...createResearchProject('Measured values', '', 'measure'), draft, draftCaptured: [{ start: 0, text: example, source }] };
  assert.ok(addProject(library, project));
  assert.equal(renameProjectCitations(library, [change]), 1);
  assert.equal(activeProject(researchLibrary(library)).draft, example + ' Author [@NewLonger2025].');
});

test('a replacement clip keeps its own paper ID and the following generated citation stays editable', () => {
  const prior = 'Previous passage';
  const clips = [sourceClip('New [@Old].')];
  const text = formatClips(clips, 'bulleted');
  const event = clipInputEvent({ start: 0, end: prior.length, replacement: text }, clipCaptures(clips, 'bulleted', text));
  const ranges = editCaptures(prior, text, [{ start: 0, text: prior, source: { ...source, docId: second.id } }], event);
  assert.ok(ranges?.length);
  assert.ok(ranges.every((entry) => entry.source?.docId === first.id));
  assert.equal(writingCitationGroups(text, ranges).length, 1);
});

test('a select-all input with unchanged headings tracks only the sentence the author appended', () => {
  const prior = '# First heading\n\n# Second heading';
  const value = prior + '\nA new sentence.';
  const field = Object.assign(new EventTarget(), { value: prior, selectionStart: 0, selectionEnd: prior.length });
  watchWritingInput(field as HTMLTextAreaElement);
  field.dispatchEvent(new Event('beforeinput'));
  const event = new Event('input');
  field.value = value;
  field.dispatchEvent(event);
  assert.deepEqual(inputReplacement(prior, value, event), { start: prior.length, end: prior.length, replacement: '\nA new sentence.' });
});

test('numbers, invalid ranges and a captured fence cannot consume an authored citation', () => {
  assert.equal(writingInlineParts('a * b * c')[0].text, 'a * b * c');
  const body = '```\n[@Old]';
  const spans = [{ start: 0, text: '```' }];
  assert.equal(writingCitationGroups(body, spans).length, 1);
  assert.equal(writingCitationGroups(body, [{ start: 3, text: 'misplaced' }]).length, 0);
  assert.equal(portableMarkdown(body, spans), '\\`\\`\\`\n[@Old]');
  const malformed = verifiedCaptures(example, [{ start: 20, text: 'bad' }]);
  assert.deepEqual(malformed, [{ start: 0, text: example }]);
});

test('version recovery keeps abstract protection together with its text and preserves the remote body', () => {
  const w = writer('Local prose.', 'Local');
  const base = JSON.stringify({ libraryId: library, writer: w });
  const local = { ...w, abstractText: example, abstractCaptured: [{ start: 0, text: example, source }] };
  const snapshot = JSON.stringify({ libraryId: library, writer: local });
  const changed = changedParts('office', base, snapshot);
  assert.deepEqual(new Set(changed), new Set(['abstractText', 'abstractCaptured', 'abstractBindings']));
  const remote = JSON.stringify({ libraryId: library, writer: { ...w, bodyMarkdown: 'Remote prose.' } });
  const proposal = writingProposal({ kind: 'office', libraryId: library, base, snapshot, changed }, remote);
  const merged = proposal?.file.writer as WriterState;
  assert.equal(merged.bodyMarkdown, 'Remote prose.');
  assert.deepEqual(merged.abstractCaptured, local.abstractCaptured);
  assert.equal(renameSuiteCitations(proposal!.file, keys.office, library, change), 0);
  assert.equal(merged.abstractText, example);
});
