import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { appendClipsToVault } from '../../src/knowledge_clip_targets.ts';
import { invalidateKnowledgeSuiteCache, loadSuiteState } from '../../src/knowledge_state.ts';
import { resetLocalStoreForTests } from '../../src/local_store.ts';
import { notePaperIndex, wikiTargets } from '../../src/note_sources.ts';
import { appendToWriterProManuscript } from '../../src/office_clip_target.ts';
import { buildWriterDocx, matchImportedKeys, readDocxFile } from '../../src/office_docx.ts';
import { createDefaultState, getWriterProSnapshot } from '../../src/office_state.ts';
import type { WriterState } from '../../src/office_types.ts';
import { moveWriterSection, parseOutline } from '../../src/office_writer_binder.ts';
import { recordLiveEdit, resolveWriterChange } from '../../src/office_writer_track.ts';
import { readZip, xmlUnescape } from '../../src/ooxml_zip.ts';
import { citationStores, renameSuiteCitations, renameWordBatch, rewriteCitationBatch } from '../../src/research_bus_core.ts';
import { activeProject, addProject, createResearchProject, patchProject, researchLibrary, savedProjectMatches } from '../../src/research_project.ts';
import { renameProjectCitations, unambiguousChanges } from '../../src/research_renames.ts';
import { renderWritingPreview } from '../../src/research_writing.ts';
import { analyzeDraft, draftForNotes, evidenceMarkdown, writingCatalog } from '../../src/research_writing_core.ts';
import { MemoryKeyValueStore } from '../../src/studio_vault_core.ts';
import { wordCitationPlan } from '../../src/word_citation_plan.ts';
import { writerToWord } from '../../src/word_transfer.ts';
import { bindCitations, bindWriter, checkedWriter, citationScope } from '../../src/writing_bindings.ts';
import { changeRange, commentAnchor, commentRange } from '../../src/writing_changes.ts';
import { editCaptures, moveCaptures, replaceWriterBody, watchWritingInput } from '../../src/writing_ranges.ts';

const libraryId = 'default', keys = citationStores(libraryId);
const first = { ...SEED_DOCUMENTS.find((d) => d.id === 'doc-fsrs')!, citekey: 'Old' };
const second = { ...SEED_DOCUMENTS.find((d) => d.id === 'doc-asreview')!, citekey: 'Other' };
const docs = [first, second];
const renamed = [{ ...first, citekey: 'Changed2025' }, { ...second, citekey: 'Old' }];
const changes = docs.map((doc, i) => ({ docId: doc.id, from: doc.citekey, to: renamed[i].citekey }));
const scope = citationScope(docs, libraryId);
const priorStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
beforeEach(() => {
  invalidateKnowledgeSuiteCache();
  Object.defineProperty(globalThis, 'localStorage', { value: new MemoryKeyValueStore(), configurable: true });
});
afterEach(() => {
  invalidateKnowledgeSuiteCache();
  resetLocalStoreForTests();
  if (priorStorage) Object.defineProperty(globalThis, 'localStorage', priorStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

function manuscript(bodyMarkdown: string, extras: Partial<WriterState> = {}): WriterState {
  const w: WriterState = { ...createDefaultState(docs).writer, bodyMarkdown, title: 'Dissertation', abstractText: '',
    authors: '', affiliation: '', subtitle: '', keywords: '', baselineSnapshot: '', trackedChanges: [], marginComments: [], ...extras };
  bindWriter(w, scope);
  return w;
}
async function xml(w: WriterState, papers = docs) {
  const zip = await readZip(buildWriterDocx(w, papers).bytes);
  return xmlUnescape(new TextDecoder().decode(zip.get('word/document.xml')));
}
function noteFor(w: WriterState, at: number, len: number) {
  w.marginComments.push({ id: 'comment', author: 'Researcher', comment: 'Verify', createdAt: '2026-10-01',
    resolved: false, replies: [], ...commentAnchor(w.bodyMarkdown, at, at + len) });
}

test('a complete simultaneous chain maps each original citation to one paper in every saved destination', () => {
  const verified = unambiguousChanges(docs, renamed, [...changes].reverse());
  assert.equal(verified.length, 2);
  assert.equal(unambiguousChanges(docs, renamed, changes.slice(0, 1)).length, 0);
  const draft = '[@old; @Other] then @Old. `[@Old]`';
  const result = '[@Changed2025; @Old] then @Changed2025. `[@Old]`';
  const w = manuscript(draft);
  const target = { libraryId, writer: w };
  const note = { citationLibraryId: libraryId, citationSource: 'draft', body: draft, bindings: structuredClone(w.bindings) };
  const word = { title: '', blocks: [{ kind: 'paragraph' as const, text: draft }] };
  assert.ok(addProject(libraryId, { ...createResearchProject('Draft'), draft, draftBindings: w.bindings }));
  assert.equal(renameProjectCitations(libraryId, verified), 1);
  assert.equal(activeProject(researchLibrary(libraryId)).draft, result);
  assert.equal(renameSuiteCitations(target, keys.office, libraryId, verified), 3);
  assert.equal(renameSuiteCitations({ obsidian: { notes: [note] } }, keys.notes, libraryId, verified), 3);
  assert.equal(renameWordBatch(word, verified), 3);
  assert.deepEqual([w.bodyMarkdown, note.body, word.blocks[0].text], [result, result, result]);
  assert.deepEqual(w.bindings?.map((b) => b.docId), [first.id, second.id, first.id]);
  assert.equal(renameSuiteCitations(target, keys.office, libraryId, verified), 0, 'a repeated event cannot take another paper’s link');
  assert.equal(checkedWriter(w, renamed, libraryId).issues, 0);
});

test('Quick Word receives precise group offsets, author syntax, source IDs and the original file', () => {
  const body = '# Findings [@Old; @Other]\n\n- See [@Old] (p. 2)\n\nCaptured [@Old]';
  const w = manuscript(body, {
    abstractText: 'Abstract [@Other]', captured: [{ start: body.indexOf('Captured'), text: 'Captured [@Old]' }],
  });
  w.bindings!.at(-1)!.pdfId = 'file-a';
  const word = { title: '', blocks: writerToWord(w) };
  const [, abstract, heading, bullet, example] = word.blocks;
  assert.equal(abstract.formatted![0].start, 'Abstract: Abstract '.length);
  assert.deepEqual(heading.formatted![0], {
    start: 'Findings '.length, text: '[@Old; @Other]', markerOnly: true,
    docIds: [first.id, second.id], keys: ['Old', 'Other'],
  });
  assert.deepEqual(bullet.formatted![0].source, { docId: first.id, libraryId, page: 2, pdfId: 'file-a' });
  assert.equal(example.formatted, undefined);
  const plan = wordCitationPlan(word, docs);
  assert.equal(plan.spans.length, 3);
  assert.ok(plan.spans.every((s) => s.kind === 'author'), 'a source ID does not turn prose into a generated label');
  assert.ok(wordCitationPlan(word, renamed).issues.includes('Old'), 'reused keys stay unverified until the matching rename');
  assert.equal(renameWordBatch(word, changes), 4);
  assert.equal(heading.formatted![0].text, '[@Changed2025; @Old]');
  assert.deepEqual(heading.formatted![0].keys, ['Changed2025', 'Old']);
  assert.equal(renameWordBatch(word, changes), 0);
});

test('a complete swap is simultaneous, preserving numbers, copied prose, examples and punctuation', () => {
  const swap = [{ ...changes[0], to: second.citekey }, changes[1]];
  const after = [{ ...first, citekey: 'Other' }, renamed[1]];
  const verified = unambiguousChanges(docs, after, swap);
  const text = '[@Old] and [@Other]. Example `@Old`. > 0.5 [@Old]';
  assert.equal(rewriteCitationBatch(text, verified, [], [{ start: text.lastIndexOf('>'), text: '> 0.5 [@Old]' }]).text,
    '[@Other] and [@Old]. Example `@Old`. > 0.5 [@Old]');
});

test('a legacy draft and manuscript acquire owner IDs on a verified swap, even if another tab replays it', () => {
  const swap = [{ ...changes[0], to: second.citekey }, changes[1]];
  const draft = '[@Old] and [@Other].';
  const next = '[@Other] and [@Old].';
  const w = manuscript(draft);
  delete w.bindings;
  assert.ok(addProject(libraryId, { ...createResearchProject('Draft'), draft }));
  for (const expected of [1, 0]) {
    assert.equal(renameProjectCitations(libraryId, swap), expected);
    assert.equal(renameSuiteCitations({ libraryId, writer: w }, keys.office, libraryId, swap), expected * 2);
    const project = activeProject(researchLibrary(libraryId));
    assert.equal(project.draft, next);
    assert.equal(w.bodyMarkdown, next);
    assert.deepEqual(project.draftBindings, w.bindings);
    assert.deepEqual(project.draftBindings?.map((b) => b.docId), [first.id, second.id]);
  }
});

test('deleting and re-adding a clip may reorder optional fields without invalidating a fresh handoff', () => {
  const draft = 'Example. See [@Old].';
  const draftCaptured = [{ start: 0, text: 'Example.' }];
  const draftBindings = bindCitations(draft, draftCaptured, undefined, scope);
  const project = { ...createResearchProject('Author draft'), draft };
  assert.ok(addProject(libraryId, { ...project, draftBindings, draftCaptured }));
  const { updatedAt } = activeProject(researchLibrary(libraryId));
  const shown = { ...project, updatedAt, draftCaptured, draftBindings };
  assert.notEqual(JSON.stringify(shown), JSON.stringify(activeProject(researchLibrary(libraryId))));
  assert.equal(savedProjectMatches(libraryId, shown), true);
  assert.equal(savedProjectMatches(libraryId, { ...shown, draftCaptured: undefined }), false);
});

test('a stale source or assigned key refuses an otherwise valid append under the destination lock', async () => {
  const draft = 'See [@Old].';
  const bindings = bindCitations(draft, undefined, undefined, scope);
  assert.ok(addProject(libraryId, { ...createResearchProject('Source draft'), draft, draftBindings: bindings }));
  const expected = activeProject(researchLibrary(libraryId));
  const snapshot = getWriterProSnapshot(docs, libraryId)!;
  assert.ok(patchProject(libraryId, expected, { draft: 'Changed draft.' }).ok);
  await assert.rejects(appendToWriterProManuscript(docs, draft, libraryId, {
    expected: snapshot, bindings, verify: async (commit) => savedProjectMatches(libraryId, expected) && commit(),
  }), /project or its sources changed/);
  await assert.rejects(appendToWriterProManuscript(renamed, draft, libraryId, { bindings }), /citation changed/);
  assert.deepEqual(getWriterProSnapshot(docs, libraryId), snapshot);
});

test('reject after two renames restores the paper ID as well as the current key and literal example', async () => {
  const literal = '> 0.5 mg/kg [@Other]';
  const body = 'A [@Old]. ' + literal;
  const w = manuscript(body, { captured: [{ start: body.indexOf(literal), text: literal }] });
  const edit = { start: 2, end: body.length, replacement: '' };
  recordLiveEdit(w.trackedChanges, body, 'A ', 'Reviewer', 'today', () => 'tc', w.captured, edit, w.bindings);
  replaceWriterBody(w, 'A ', undefined, { edit, captured: [] });
  assert.equal(w.trackedChanges[0].removedBindings?.[0].docId, first.id);
  for (const c of changes) renameSuiteCitations({ libraryId, writer: w }, keys.office, libraryId, c);
  const restored = structuredClone(w);
  resolveWriterChange(restored, restored.trackedChanges[0], 'reject', citationScope(renamed, libraryId));
  assert.equal(restored.bodyMarkdown, 'A [@Changed2025]. ' + literal);
  assert.equal(restored.bindings?.[0].docId, first.id);
  assert.equal(restored.captured?.[0].text, literal);
  const doc = await xml(restored, renamed);
  assert.ok(doc.includes('10.1145/3534678.3539081'));
  assert.ok(!doc.includes('10.1038/s42256-020-00287-7'));
});

test('a stale key with a different owner cannot be formatted or rejected into a manuscript', async () => {
  const w = manuscript('[@Old]');
  const stale = citationScope(renamed, libraryId);
  assert.equal(checkedWriter(w, renamed).issues, 1);
  assert.equal(analyzeDraft(w.bodyMarkdown, stale, w.captured, w.bindings).issues[0].issue, 'Source changed');
  assert.doesNotMatch(renderWritingPreview(w.bodyMarkdown, stale, w.captured, w.bindings).toString(), /data-rw-open/);
  assert.ok(!(await xml(w, renamed)).includes(second.doi!));
  recordLiveEdit(w.trackedChanges, w.bodyMarkdown, '', 'Author', 'now', () => 'id', w.captured, undefined, w.bindings);
  replaceWriterBody(w, '');
  resolveWriterChange(w, w.trackedChanges[0], 'reject', stale);
  assert.equal(w.bodyMarkdown, '');
  assert.equal(w.trackedChanges[0].status, 'pending');
});

test('reject preserves a partially deleted token, while unverified legacy citations remain pending', () => {
  const w = manuscript('A [@Old].');
  const prior = w.bodyMarkdown;
  const edit = { start: prior.indexOf('d'), end: prior.indexOf('d') + 1, replacement: '' };
  const next = 'A [@Ol].';
  recordLiveEdit(w.trackedChanges, prior, next, 'Reviewer', 'today', () => 'change', [], edit, w.bindings);
  replaceWriterBody(w, next, undefined, { edit, captured: [] });
  bindWriter(w, scope);
  assert.equal(w.trackedChanges[0].removedBindings![0].start, -3);
  const restored = structuredClone(w);
  resolveWriterChange(restored, restored.trackedChanges[0], 'reject', scope);
  assert.equal(restored.bodyMarkdown, prior);
  assert.equal(restored.bindings![0].docId, first.id);
  delete w.trackedChanges[0].removedBindings;
  resolveWriterChange(w, w.trackedChanges[0], 'reject', citationScope(renamed, libraryId));
  assert.equal(w.trackedChanges[0].status, 'pending');
  assert.equal(w.bodyMarkdown, next);
});

test('a manually prefaced literature note leaves the generated header and attribution tied to their source', async () => {
  const paper = { docId: first.id, title: first.title, citekey: first.citekey, libraryId };
  await appendClipsToVault('[[@Old]]', [paper], 1, libraryId, []);
  const vault = loadSuiteState();
  const n = vault.obsidian.notes[0];
  n.body = 'My summary.\n\n' + n.body;
  const saved = n.body;
  renameSuiteCitations(vault, keys.notes, libraryId, changes);
  assert.equal(n.body, saved);
  assert.ok(n.proposedSource);
  const links = wikiTargets(n.body);
  assert.equal(links.length, 2);
  for (const target of links) {
    assert.ok(target.includes(first.id));
    assert.equal(notePaperIndex(renamed, libraryId).resolve(n, target)?.id, first.id);
    assert.equal(notePaperIndex(renamed.slice(1), libraryId).resolve(n, target), undefined);
  }
});

test('an evidence locator retains the original file across a key change, promotion, Notes and Writer', async () => {
  const paper = { ...first, browserStoredPdf: true, browserPdfId: 'file-a' };
  const catalog = writingCatalog([paper], libraryId);
  const draft = evidenceMarkdown({ docId: first.id, id: 'item', kind: 'Highlight', stance: 'context', text: 'A passage',
    interpretation: '', claim: '', page: 2, pdfId: paper.browserPdfId }, catalog);
  const bindings = bindCitations(draft, undefined, undefined, catalog, true);
  assert.equal(bindings?.[0].pdfId, 'file-a');
  assert.match(renderWritingPreview(draft, catalog, undefined, bindings).toString(), /data-rw-pdf="file-a"/);
  assert.ok(draftForNotes(draft, catalog, libraryId, undefined, bindings).text.includes('page=2&library=default&pdf=file-a'));
  const next = writingCatalog([{ ...paper, browserPdfId: 'file-b' }], libraryId);
  const stale = renderWritingPreview(draft, next, undefined, bindings).toString();
  assert.match(stale, /Original PDF unavailable/);
  assert.doesNotMatch(stale, /data-rw-open/);
  await appendToWriterProManuscript([paper], draft, libraryId, { bindings });
  const writer = getWriterProSnapshot([paper], libraryId)!;
  assert.equal(writer.bindings?.at(-1)?.pdfId, 'file-a');
  assert.equal(writer.bindings?.at(-1)?.start, writer.bodyMarkdown.lastIndexOf('@Old'));
});

test('binder moves exact slices around duplicate headings, retaining changes, captures, comments and citations', async () => {
  const literal = '# Measurement\r\n> 0.5 mg/kg [@Other]';
  const a = '# Results\r\nDiscussion [@Old].';
  const b = '# Results\r\n' + literal;
  const body = a + '\r\n\r\n' + b;
  const w = manuscript(body, { captured: [{ start: body.indexOf(literal), text: literal }] });
  assert.equal(parseOutline(body, w.captured).length, 2);
  noteFor(w, body.indexOf('mg/kg'), 5);
  w.trackedChanges.push({ id: 'change', text: 'Discussion', kind: 'insert', author: 'Reviewer', live: true, beforeContext: '',
    offset: body.indexOf('Discussion'), createdAt: 'today', status: 'pending' });
  assert.ok(moveWriterSection(w, 1, 0));
  assert.equal(w.bodyMarkdown, b + '\r\n\r\n' + a);
  assert.equal(w.bindings?.[0].start, w.bodyMarkdown.indexOf('@Old'));
  assert.equal(w.captured?.[0].start, b.indexOf(literal));
  assert.equal(commentRange(w.marginComments[0], w.bodyMarkdown)?.start, b.indexOf('mg/kg'));
  assert.equal(changeRange(w.trackedChanges[0], w.bodyMarkdown)?.start, w.bodyMarkdown.indexOf('Discussion'));
  assert.equal(writerToWord(w).filter((block) => block.kind === 'heading' && block.text === 'Results').length, 2);
  assert.ok((await xml(w)).includes(first.doi!));
  assert.ok(moveWriterSection(w, 0, 1));
  assert.equal(w.bodyMarkdown, body);
});

test('selecting the whole clip drops its origin even with shared punctuation, and partial edits retain only original fragments', () => {
  const old = 'A quote.', after = 'A new sentence [@Old].';
  const source = { libraryId, docId: second.id, page: 2 };
  const captured = [{ start: 0, text: old, source }];
  const input = Object.assign(new EventTarget(), { value: old, selectionStart: 0, selectionEnd: old.length });
  watchWritingInput(input as unknown as HTMLTextAreaElement);
  input.dispatchEvent(new Event('beforeinput'));
  input.value = after;
  const event = new Event('input');
  input.dispatchEvent(event);
  assert.equal(editCaptures(old, after, captured, event), undefined);
  assert.deepEqual(moveCaptures(old, 'A [@Old].', captured), [{ start: 0, text: 'A ', source }, { start: 8, text: '.', source }]);
  assert.deepEqual(moveCaptures('left right', 'l [@Old] t', [{ start: 0, text: 'left' }, { start: 5, text: 'right' }]),
    [{ start: 0, text: 'l' }, { start: 9, text: 't' }]);
});

test('Word import treats repeated examples and measurements literally until the writer selects a real citation', async () => {
  const body = '> 0.5 mg/kg * a * b [@Old]\n\nStudy [@Old]';
  const w = manuscript(body, { captured: [{ start: 0, text: body }] });
  const imported = await readDocxFile(buildWriterDocx(w, docs).bytes);
  assert.equal(imported.markdown, body);
  const copy = manuscript(imported.markdown, { captured: imported.captured });
  assert.equal(copy.bindings, undefined);
  const literal = await xml(copy);
  assert.ok(literal.includes('> 0.5 mg/kg * a * b [@Old]'));
  assert.ok(!literal.includes(first.doi!));
  assert.equal(matchImportedKeys(copy, docs, body.lastIndexOf('@Old'), body.length - 1), 1);
  bindWriter(copy, scope);
  assert.equal(copy.bindings?.[0].start, body.lastIndexOf('@Old'));
  const result = await xml(copy);
  assert.ok(result.includes('> 0.5 mg/kg * a * b [@Old]'));
  assert.ok(result.includes(first.doi!));
});

test('Word comments stay on the exact occurrence after prepending and renaming, including styled runs', async () => {
  const body = '# Methods\nrepeat\n\n# Results\n[@Old] repeat then **repeat**.';
  const w = manuscript(body);
  noteFor(w, body.lastIndexOf('repeat'), 6);
  replaceWriterBody(w, 'An introduction.\n' + body);
  const record = { libraryId, writer: w };
  renameSuiteCitations(record, keys.office, libraryId, changes);
  const out = await xml(w, renamed);
  const start = out.indexOf('w:commentRangeStart');
  const end = out.indexOf('w:commentRangeEnd');
  assert.ok(start > out.indexOf('repeat then'));
  assert.match(out.slice(start, end), /<w:b\/>.*>repeat<\/w:t>/);
  assert.equal(buildWriterDocx(w, renamed).unplaced, 0);
  const cut = w.bodyMarkdown.lastIndexOf('repeat');
  replaceWriterBody(w, w.bodyMarkdown.slice(0, cut) + w.bodyMarkdown.slice(cut + 6));
  assert.equal(buildWriterDocx(w, renamed).unplaced, 1);
  assert.doesNotMatch(await xml(w, renamed), /w:commentRangeStart/);
});

test('Word comments cover the selected heading and formatted citation without depending on raw syntax', async () => {
  const w = manuscript('# Heading\nBody [@Old].');
  noteFor(w, 0, '# Heading'.length);
  noteFor(w, w.bodyMarkdown.indexOf('@Old'), 4);
  const result = buildWriterDocx(w, docs);
  assert.equal(result.comments, 2);
  assert.equal(result.unplaced, 0);
  assert.match(await xml(w), /<w:commentRangeStart w:id="0"\/>.*>Heading<.*<w:commentRangeEnd w:id="0"\/>/);
});

test('ambiguous legacy comments stay in Writer for review instead of attaching to the first occurrence', () => {
  const w = manuscript('repeat then repeat');
  noteFor(w, 12, 6);
  delete w.marginComments[0].offset;
  const doc = buildWriterDocx(w, docs);
  assert.equal(doc.unplaced, 1);
  assert.equal(doc.comments, 0);
  assert.equal(w.marginComments.length, 1);
});
