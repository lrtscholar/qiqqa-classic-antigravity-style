import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import type { DocRecord, WordDocumentModelDto } from '../../src/bridge.ts';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { createOrUpdateLiteratureNoteForDoc, hasLiteratureNoteForDoc } from '../../src/knowledge_actions.ts';
import { appendClipsToVault } from '../../src/knowledge_clip_targets.ts';
import { createResearchNote } from '../../src/knowledge_legacy_bridge.ts';
import { invalidateKnowledgeSuiteCache, loadSuiteState, STORAGE_KEY as NOTES } from '../../src/knowledge_state.ts';
import { editSavedLocalRecord, resetLocalStoreForTests } from '../../src/local_store.ts';
import { appendToWriterProManuscript } from '../../src/office_clip_target.ts';
import { buildWriterDocx } from '../../src/office_docx.ts';
import { chooseOfficeFile, getWriterProSnapshot, loadState, previousOfficeFile, saveState } from '../../src/office_state.ts';
import { wordFiles } from '../../src/office_word_state.ts';
import { renderRichScholarlyMarkdown } from '../../src/office_writer_core.ts';
import { readZip } from '../../src/ooxml_zip.ts';
import {
  citationStores, renameSuiteCitations, renameWordCitations, rewriteCitekeyAcrossPayloads, rewriteCitekeyInText,
} from '../../src/research_bus_core.ts';
import { evidenceMarkdown, markdownForNotes, writingCatalog } from '../../src/research_writing_core.ts';
import {
  applyBundleToStore, buildStudioBundle, collectSuiteEntries, isSyncableSuiteKey, LEGACY_OFFICE_KEY, LEGACY_WORD_KEY,
  MemoryKeyValueStore, officeLibraryKey, summarizeSuiteEntries, validateStudioBundle, wordLibraryKey,
} from '../../src/studio_vault_core.ts';

const first = 'default';
const second = '0bf6aba1-c56b-4db8-9e31-334e725a7db6';
const docA: DocRecord = { ...SEED_DOCUMENTS[0], id: 'paperA', citekey: 'Old', title: 'First manuscript source' };
const docB: DocRecord = { ...docA, id: 'paperB', title: 'Second manuscript source' };
const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let store: MemoryKeyValueStore;
beforeEach(() => {
  store = new MemoryKeyValueStore();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store });
  invalidateKnowledgeSuiteCache();
});
afterEach(() => {
  resetLocalStoreForTests();
  invalidateKnowledgeSuiteCache();
  if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

async function blank(doc: DocRecord, id: string) {
  const state = loadState([doc], id);
  state.sampleContent = false;
  Object.assign(state.writer, { bodyMarkdown: '', abstractText: '', title: 'Document ' + id,
    citationStyle: 'ieee', baselineSnapshot: '', trackedChanges: [], marginComments: [] });
  state.slides.slides = [];
  assert.equal(await saveState(state), true);
}

test('different libraries with one key never share a Writer draft, preview entry or exported Word bibliography', async () => {
  for (const [id, doc] of [[first, docA], [second, docB]] as const) {
    await blank(doc, id);
    await appendToWriterProManuscript([doc], 'From ' + id + ' [@Old] (p. 7)', id);
  }
  for (const [id, doc, other] of [[first, docA, docB], [second, docB, docA]] as const) {
    const state = loadState([doc], id);
    assert.equal(state.libraryId, id);
    assert.equal(state.writer.bodyMarkdown, 'From ' + id + ' [@Old] (p. 7)');
    const writer = state.writer;
    const rendered = renderRichScholarlyMarkdown(writer.bodyMarkdown, 'ieee', [doc], [], writer.abstractText);
    assert.deepEqual(rendered.orderedEntries.map((entry) => entry.docId), [doc.id]);
    const zip = await readZip(buildWriterDocx(writer, [doc]).bytes);
    const xml = new TextDecoder().decode(zip.get('word/document.xml'));
    assert.ok(xml.includes(doc.title));
    assert.ok(!xml.includes(other.title));
  }
  const stale = loadState([docA], first);
  await appendToWriterProManuscript([docA], 'Newer edit.', first);
  stale.writer.bodyMarkdown = 'A stale tab';
  assert.equal(await saveState(stale), false);
  assert.match(loadState([docA], first).writer.bodyMarkdown, /Newer edit\.$/);
  store.setItem(officeLibraryKey(second), store.getItem(officeLibraryKey(first))!);
  assert.throws(() => loadState([docB], second), /unreadable or belongs to another/);
  await assert.rejects(() => appendToWriterProManuscript([docB], 'Wrong library', second), /could not|Could not|unreadable or belongs/);
});

test('legacy Office is read-only until explicitly copied, cancellation or a changed source never destroys a draft', async () => {
  const raw = JSON.stringify({ version: 1, sampleContent: false, writer: {
    bodyMarkdown: 'Original [@Old]', title: 'Legacy', abstractText: 'Summary' }, calc: { cells: { 'A1': '371' } } });
  store.setItem(LEGACY_OFFICE_KEY, raw);
  assert.equal(previousOfficeFile(first)?.title, 'Legacy');
  assert.equal(getWriterProSnapshot([docA], first), null);
  assert.throws(() => loadState([docA], first), /Choose an Office file/);
  await assert.rejects(() => appendToWriterProManuscript([docA], 'Never silently append', first), /choose/);
  assert.equal(await chooseOfficeFile([docA], first, 'stale', true), false);
  assert.equal(store.getItem(officeLibraryKey(first)), null);
  assert.equal(await chooseOfficeFile([docA], first, raw, true), true);
  assert.equal(getWriterProSnapshot([docA], first)?.bodyMarkdown, 'Original [@Old]');
  assert.equal(loadState([docA], first).calc.cells.A1, '371');
  assert.equal(await chooseOfficeFile([docA], first, raw, false), false);
  assert.equal(previousOfficeFile(first), null);
  assert.equal(previousOfficeFile(second)?.title, 'Legacy');
  assert.equal(await chooseOfficeFile([docB], second, raw, false), true);
  assert.equal(getWriterProSnapshot([docB], second)?.isSample, true);
  assert.doesNotMatch(getWriterProSnapshot([docB], second)!.bodyMarkdown, /Original/);
  assert.equal(store.getItem(LEGACY_OFFICE_KEY), raw);
});

test('mutating the label on a live Office state cannot transfer its draft to an empty library', async () => {
  const draft = loadState([docA], first);
  draft.libraryId = second;
  assert.equal(await saveState(draft), false);
  assert.equal(store.getItem(officeLibraryKey(first)), null);
  assert.equal(store.getItem(officeLibraryKey(second)), null);
  draft.libraryId = undefined;
  assert.equal(await saveState(draft), false);
  assert.equal(store.getItem(LEGACY_OFFICE_KEY), null);
});

test('real Writer and Notes copies follow only their source library’s genuine citation tokens', async () => {
  await blank(docA, first);
  const catalog = writingCatalog([docA]);
  const quote = evidenceMarkdown({ id: 'capture', docId: docA.id, page: 7, kind: 'Highlight', claim: '',
    stance: 'context', interpretation: '', text: 'x@Old and @Old and `@Old` and [@Old] are quoted.' }, catalog);
  const markdown = [quote, 'Author [@old] then [@OLD].', '`[@Old]`', '```md', '[@Old]', '```',
    '    [@Old]', '> [@Old]', 'x@Old \\@Old https://example.test/@Old', '[$2](https://example.test/@Old)'].join('\n');
  const notes = markdownForNotes(markdown, catalog);
  await appendToWriterProManuscript([docA], markdown, first);
  assert.equal(createResearchNote('A title @Old', notes, first, 'draft'), true);
  assert.equal(createResearchNote('B title', notes, second, 'draft'), true);
  assert.equal(createResearchNote('Unassigned title', notes), true);
  const snapshot = collectSuiteEntries(store);
  const foreign = rewriteCitekeyAcrossPayloads(snapshot, 'Old', 'New', 'lib-unrelated', 'foreign');
  assert.equal(foreign.total, 0);
  assert.deepEqual(foreign.changed, {});
  const secondOnly = rewriteCitekeyAcrossPayloads(snapshot, 'Old', 'New', second, docB.id);
  assert.deepEqual(Object.keys(secondOnly.changed), [NOTES]);
  const changed = JSON.parse(secondOnly.changed[NOTES]).obsidian.notes;
  assert.equal(changed[0].body, notes);
  assert.equal(changed[2].body, notes);

  const stores = citationStores(first);
  for (const key of Object.values(stores)) {
    assert.equal(editSavedLocalRecord(key, 'test references', (record) =>
      renameSuiteCitations(record, key, first, { from: 'Old', to: 'New', docId: docA.id }) > 0), true);
  }
  invalidateKnowledgeSuiteCache();
  const [unassigned, foreignNote, local] = loadSuiteState().obsidian.notes;
  assert.equal(foreignNote.body, notes);
  assert.equal(unassigned.body, notes);
  assert.equal(local.title, 'A title @Old');
  const expected = markdown.replace('[@Old] (p. 7)', '[@New] (p. 7)').replace('[@old]', '[@New]').replace('[@OLD]', '[@New]');
  assert.equal(loadState([docA], first).writer.bodyMarkdown, expected);
  const expectedNotes = markdownForNotes(expected, writingCatalog([{ ...docA, citekey: 'New' }]));
  assert.equal(local.body, expectedNotes);
});

test('an evidence or idea snapshot is immutable even when exported from the same library as a draft', () => {
  assert.equal(createResearchNote('Snapshot', 'The source contains [@Old].', first), true);
  assert.equal(rewriteCitekeyAcrossPayloads(collectSuiteEntries(store), 'Old', 'New', first, docA.id).total, 0);
});

test('literature notes keep provenance across duplicate IDs and never rewrite copied abstracts or highlights', async () => {
  const paper = { ...docA, abstract_text: 'Original [@Old] abstract' };
  const hls = [{ page: 1, text: 'Captured @Old.' }];
  const one = (await createOrUpdateLiteratureNoteForDoc(paper, hls, { libraryId: first }))!;
  assert.equal(hasLiteratureNoteForDoc(paper, second), false);
  const two = (await createOrUpdateLiteratureNoteForDoc(paper, hls, { libraryId: second }))!;
  assert.notEqual(one.noteId, two.noteId);
  const raw = collectSuiteEntries(store);
  const local = rewriteCitekeyAcrossPayloads(raw, 'Old', 'New', first, paper.id);
  const records = JSON.parse(local.changed[NOTES]).obsidian.notes;
  const updated = records.find((note: { id: string }) => note.id === one.noteId);
  assert.equal(updated.frontmatter.citekey, 'New');
  assert.ok(updated.body.includes(`[[@folio://doc/${paper.id}?library=${first}|@New]]`));
  assert.ok(updated.body.includes(paper.abstract_text));
  assert.ok(updated.body.includes(hls[0].text));
  assert.equal(records.find((note: { id: string }) => note.id === two.noteId).frontmatter.citekey, 'Old');
  assert.equal(rewriteCitekeyAcrossPayloads(raw, 'Old', 'New', first, 'unrelated-doc').total, 0);
});

test('clipped passages go to the matching library note and survive a subsequent literature refresh', async () => {
  const papers = [{ docId: docA.id, citekey: docA.citekey, title: docA.title }];
  const id = (await createOrUpdateLiteratureNoteForDoc(docA, [], { libraryId: first }))!.noteId;
  assert.equal((await appendClipsToVault('Clipped [@Old] passage.', papers, 1, second))?.created, true);
  assert.equal((await appendClipsToVault('More notes.', papers, 1, second))?.created, false);
  const other = (await createOrUpdateLiteratureNoteForDoc(docA, [], { libraryId: second }))!;
  assert.notEqual(id, other.noteId);
  const notes = loadSuiteState().obsidian.notes;
  assert.ok(!notes.find((note) => note.id === id)!.body.includes('Clipped [@Old]'));
  const after = notes.find((note) => note.id === other.noteId)!.body;
  assert.ok(after.includes('Clipped [@Old]'));
  assert.ok(after.includes('More notes.'));
});

test('typed renames leave unknown stores, extracted cells, quotes, comments, title metadata and recovery files alone', () => {
  const { office, matrix } = citationStores(second);
  const payload = { libraryId: second, writer: { title: '[@Old]', bodyMarkdown: '[@old]', abstractText: '[@Old]',
    marginComments: [{ text: '[@Old]' }] }, calc: { cells: { A: '[@Old]' } },
    slides: { slides: [{ bullets: ['[@Old]'], rightColBullets: [], speakerNotes: '[@Old]', title: '[@Old]' }] } };
  const raw = JSON.stringify(payload);
  const entries = {
    [office]: raw, [office + '__unreadable_97']: raw, [LEGACY_OFFICE_KEY]: raw,
    [officeLibraryKey(first)]: raw, folio_unknown_v1: raw,
    [matrix]: JSON.stringify({ cells: { doc: {
      source: { value: '[@Old]', autoExtracted: true }, legacy: { value: '[@Old]', autoExtracted: false },
      manual: { value: '[@Old]', autoExtracted: false, citationLibraryId: second },
    } } }),
  };
  assert.equal(rewriteCitekeyAcrossPayloads(entries, 'Old', 'New', first).total, 0);
  const { changed, total } = rewriteCitekeyAcrossPayloads(entries, 'Old', 'New', second);
  assert.deepEqual(Object.keys(changed), [office, matrix]);
  assert.equal(total, 5);
  const after = JSON.parse(changed[office]);
  assert.equal(after.writer.title, '[@Old]');
  assert.deepEqual(after.writer.marginComments, payload.writer.marginComments);
  assert.deepEqual(after.calc, payload.calc);
  assert.deepEqual(after.slides.slides[0], { bullets: ['[@New]'], rightColBullets: [], speakerNotes: '[@New]', title: '[@Old]' });
  const cells = JSON.parse(changed[matrix]).cells.doc;
  assert.equal(cells.source.value, '[@Old]');
  assert.equal(cells.legacy.value, '[@Old]');
  assert.equal(cells.manual.value, '[@New]');
});

test('native libraries have private matrices and an extra ownership check for manual edits', () => {
  const other = '98446dbe-70d7-4a04-abbb-3af5c75089bd';
  const base = 'folio_synthesis_matrix_v7:' + second;
  assert.notEqual(citationStores(other).matrix, base);
  assert.equal(citationStores(second).matrix, base);
  const field = (id: string) => ({ value: '[@Old]', autoExtracted: false, citationLibraryId: id });
  const payloads = { [base]: JSON.stringify({ cells: { row: { left: field(second), right: field(other) } } }) };
  const { changed, total } = rewriteCitekeyAcrossPayloads(payloads, 'Old', 'New', second);
  assert.equal(total, 1);
  assert.deepEqual(JSON.parse(changed[base]).cells.row, { left: { ...field(second), value: '[@New]' }, right: field(other) });
  assert.equal(rewriteCitekeyAcrossPayloads(payloads, 'Old', 'New', first).total, 0);
});

test('Quick Word preserves the previous file and separates real documents, stale tabs, quotes and tables', async () => {
  const legacy: WordDocumentModelDto = { title: 'Legacy [@Old]', blocks: [
    { kind: 'paragraph', text: 'Author [@old]. x@Old \\@Old `@Old`' }, { kind: 'quote', text: '[@Old]' },
    { kind: 'table', rows: [['[@Old]']] },
  ] };
  store.setItem(LEGACY_WORD_KEY, JSON.stringify(legacy));
  const words = wordFiles();
  assert.equal(await words.previous(first, [docA])!.choose(true), true);
  const copy = structuredClone(words.open(first, [docA]).doc);
  assert.equal(renameWordCitations(copy, 'Old', 'New'), 1);
  assert.equal(await words.save(first, copy), true);
  assert.equal(words.previous(first, [docA]), null);
  const other = words.open(second, [docB]).doc;
  assert.notEqual(other.title, legacy.title);
  other.title = 'Another title';
  assert.equal(await words.save(second, other), true);
  const pending = words.previous(second, [docB])!;
  assert.equal(pending.append, true);
  assert.equal(await pending.choose(true), true);
  const after = words.open(second, [docB]).doc;
  assert.equal(after.title, 'Another title');
  assert.deepEqual(after.blocks.slice(-3), legacy.blocks);
  assert.equal(store.getItem(LEGACY_WORD_KEY), JSON.stringify(legacy));
  const saved = wordFiles().open(first, [docA]).doc;
  assert.deepEqual(saved, { ...legacy, blocks: [
    { kind: 'paragraph', text: 'Author [@New]. x@Old \\@Old `@Old`' }, ...legacy.blocks.slice(1),
  ] });
  assert.equal(rewriteCitekeyInText('Unverified example @Old.suffix', 'Old', 'New').count, 0);
  store.setItem(wordLibraryKey(first), 'changed-elsewhere');
  assert.equal(await words.save(first, copy), false);
  assert.equal(store.getItem(wordLibraryKey(first)), 'changed-elsewhere');
});

test('browser and native scoped Office and Word files have named inventory rows and round-trip through suite backups', async () => {
  const words = wordFiles();
  for (const lib of [first, second, 'lib-browser-1']) {
    await blank(docA, lib);
    assert.equal(await words.save(lib, words.open(lib, [docA]).doc), true);
  }
  const entries = collectSuiteEntries(store);
  assert.equal(Object.keys(entries).length, 6);
  const rows = summarizeSuiteEntries(entries);
  for (const row of rows) {
    assert.ok(isSyncableSuiteKey(row.key));
    assert.equal(row.group, 'Writing & Office');
    assert.ok(row.label.includes(row.key.split(':')[1]));
  }
  const bundle = await buildStudioBundle(entries);
  assert.equal((await validateStudioBundle(bundle)).ok, true);
  const restored = new MemoryKeyValueStore();
  assert.equal(applyBundleToStore(restored, bundle, 'replace').written, 6);
  assert.deepEqual(collectSuiteEntries(restored), entries);
  for (const invalid of ['', '../a', '__unreadable_bad', 'x'.repeat(97)]) {
    assert.throws(() => officeLibraryKey(invalid));
    assert.throws(() => wordLibraryKey(invalid));
  }
});
