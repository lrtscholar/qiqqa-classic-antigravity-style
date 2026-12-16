import { strict as assert } from 'node:assert';
import { afterEach, beforeEach, test } from 'node:test';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { createOrUpdateLiteratureNoteForDoc } from '../../src/knowledge_actions.ts';
import { invalidateKnowledgeSuiteCache, loadSuiteState } from '../../src/knowledge_state.ts';
import { renderObsidianMarkdownToHtml } from '../../src/knowledge_markdown.ts';
import { resetLocalStoreForTests } from '../../src/local_store.ts';
import { authoredSpans, changedMatrixCell } from '../../src/matrix_authorship.ts';
import {
  acceptMatrixBase, discardMatrixDraft, earlierMatrixCells, loadSynthesisMatrixState, saveMatrixCell,
  saveSynthesisMatrixState, setSynthesisCellValue, unresolvedMatrixCells, writeMatrixCell, type MatrixCellData,
} from '../../src/matrix_store.ts';
import { appendToWriterProManuscript } from '../../src/office_clip_target.ts';
import { getWriterProSnapshot, loadState, saveState } from '../../src/office_state.ts';
import { wordFiles } from '../../src/office_word_state.ts';
import { noteSourceUrl } from '../../src/reader_clip_events.ts';
import { parseProvenanceUrl, provenanceUrl, renameSuiteCitations } from '../../src/research_bus_core.ts';
import { evidenceNote } from '../../src/research_evidence.ts';
import { createResearchProject } from '../../src/research_project.ts';
import { sourceLink } from '../../src/research_shared.ts';
import { markdownForNotes, writingCatalog } from '../../src/research_writing_core.ts';
import {
  BASE_MATRIX_KEY, collectSuiteEntries, isSyncableSuiteKey, matrixLibraryKey, MemoryKeyValueStore,
  officeLibraryKey, summarizeSuiteEntries, wordLibraryKey,
} from '../../src/studio_vault_core.ts';
import { editWritingRecord } from '../../src/writing_store_lock.ts';

const library = '1456ad6b-4216-4dfd-9693-4df4ab03e8ab';
const other = '0bf6aba1-c56b-4db8-9e31-334e725a7db6';
const doc = { ...SEED_DOCUMENTS[0], id: 'shared.id', title: 'Article [A] > 2', citekey: 'Old' };
const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let store: MemoryKeyValueStore;

beforeEach(() => {
  store = new MemoryKeyValueStore();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store });
});
afterEach(() => {
  invalidateKnowledgeSuiteCache();
  for (const id of [library, other]) {
    for (const item of unresolvedMatrixCells(id)) discardMatrixDraft(id, item.doc, item.col);
  }
  resetLocalStoreForTests();
  if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

const manual = (value: string, citationLibraryId?: string): MatrixCellData =>
  ({ value, verified: false, autoExtracted: false, citationLibraryId });
const auto = (value: string): MatrixCellData => ({ value, verified: false, autoExtracted: true });
const matrix = () => loadSynthesisMatrixState(library);
const rename = (key: string) => editWritingRecord(key, 'a citation', (record) =>
  renameSuiteCitations(record, key, library, { from: 'Old', to: 'New', docId: doc.id }) > 0);

test('a single confirmation authorizes one append and fails closed across a library switch', async () => {
  const editor = loadState([doc], library);
  editor.sampleContent = false;
  editor.writer.bodyMarkdown = 'Original paragraph.';
  assert.equal(await saveState(editor), true);
  const expected = getWriterProSnapshot([doc], library)!;
  await assert.rejects(appendToWriterProManuscript([doc], 'Wrong place.', library,
    { expected, isCurrent: () => false }), /library changed/i);
  const inserts = await Promise.allSettled(['A.', 'B.'].map((text) =>
    appendToWriterProManuscript([doc], text, library, { expected })));
  assert.equal(inserts.filter((result) => result.status === 'fulfilled').length, 1);
  const rejected = inserts.find((result) => result.status === 'rejected');
  assert.match(String(rejected?.reason), /manuscript changed/i);
  assert.match(getWriterProSnapshot([doc], library)!.bodyMarkdown, /^Original paragraph\.\n\n[AB]\.$/);
  assert.equal(store.getItem(officeLibraryKey(other)), null);
});

test('Writer and Matrix edits respect a citation rename committed since the editor was opened', async () => {
  const writer = loadState([doc], library);
  writer.sampleContent = false;
  writer.writer.bodyMarkdown = 'Chapter [@Old].';
  assert.equal(await saveState(writer), true);
  const expected = getWriterProSnapshot([doc], library)!;
  assert.equal(await rename(officeLibraryKey(library)), true);
  await assert.rejects(appendToWriterProManuscript([doc], 'Stale', library, { expected }), /manuscript changed/i);
  writer.writer.bodyMarkdown += ' Overwrite';
  assert.equal(await saveState(writer), false);
  assert.equal(loadState([doc], library).writer.bodyMarkdown, 'Chapter [@New].');

  const view = matrix();
  view.cells[doc.id] = { objective: manual('Reason [@Old].', library) };
  assert.equal(await saveSynthesisMatrixState(view), 'saved');
  assert.equal(await rename(matrixLibraryKey(library)), true);
  view.cells[doc.id].dataset = manual('Separate cell.', library);
  assert.equal(await saveMatrixCell(view, doc.id, 'dataset'), 'saved');
  view.cells[doc.id].objective = manual('Old editor value.', library);
  assert.equal(await saveMatrixCell(view, doc.id, 'objective'), 'conflict');
  assert.equal(matrix().cells[doc.id].objective.value, 'Reason [@New].');
  assert.equal(matrix().cells[doc.id].dataset.value, 'Separate cell.');
  assert.equal(unresolvedMatrixCells(library)[0].value.value, 'Old editor value.');
  assert.deepEqual(unresolvedMatrixCells(other), []);
});

test('Reader appends preserve authored Matrix citations without turning quotations into editable citations', async () => {
  const key = matrixLibraryKey(library);
  const view = matrix();
  const methods = 'Methods match [@Old].';
  const copy = '[p. 1] Reader text [@Old] and [@New].';
  view.cells[doc.id] = { methodology: changedMatrixCell(undefined, methods, library) };
  assert.equal(await saveMatrixCell(view, doc.id, 'methodology'), 'saved');
  assert.equal(await setSynthesisCellValue(doc.id, 'methodology', copy, true, library), 'saved');
  assert.equal(await rename(key), true);
  const current = matrix();
  const cell = current.cells[doc.id].methodology;
  assert.equal(cell.value, 'Methods match [@New].\n• ' + copy);
  assert.deepEqual(authoredSpans(cell, library), [{ start: 0, end: methods.length }]);
  assert.deepEqual(authoredSpans(cell, other), []);
  const extra = '\nSecond comparison [@New].';
  current.cells[doc.id].methodology = changedMatrixCell(cell, cell.value + extra, library);
  assert.equal(await saveMatrixCell(current, doc.id, 'methodology'), 'saved');
  assert.equal(await setSynthesisCellValue(doc.id, 'methodology', 'Other [@New].', true, library), 'saved');
  assert.equal(await editWritingRecord(key, 'a citation', (record) =>
    renameSuiteCitations(record, key, library, { from: 'New', to: 'Expanded2025', docId: doc.id }) === 2), true);
  const stored = matrix().cells[doc.id].methodology;
  assert.equal(stored.value, 'Methods match [@Expanded2025].\n• ' + copy + '\nSecond comparison [@Expanded2025].\n• Other [@New].');
  assert.deepEqual(authoredSpans(stored, library).map((s) => stored.value.slice(s.start, s.end)),
    ['Methods match [@Expanded2025].', '\nSecond comparison [@Expanded2025].']);
});

test('Matrix source deletions and malformed ranges never give ownership of reader prose to the editor', () => {
  const copy = 'Copied [@Old].';
  const typed = 'Typed [@Old].';
  const original = { ...manual(typed + '\n• ' + copy, library), authoredSpans: [{ start: 0, end: typed.length }] };
  const stripped = changedMatrixCell(original, typed, library, false);
  assert.deepEqual(authoredSpans(stripped, library), original.authoredSpans);
  const rebuilt = changedMatrixCell({ ...auto(copy), verified: true }, copy + '\n' + typed, library);
  assert.deepEqual(authoredSpans(rebuilt, library), [{ start: copy.length, end: rebuilt.value.length }]);
  for (const spans of [[{ start: 0, end: 500 }], [{ start: 0, end: 5 }, { start: 4, end: 7 }], [{ start: -1, end: 7 }]]) {
    const broken = { ...original, authoredSpans: spans };
    assert.deepEqual(authoredSpans(broken, library), []);
  }
});

test('Quick Word rejects a stale replacement, keeps the current library document and binds revisions to durable edits', async () => {
  const one = wordFiles(), two = wordFiles();
  const a = one.open(library, [doc]).doc;
  const b = two.open(library, [doc]).doc;
  a.title = 'Current title';
  b.title = 'Stale title';
  assert.equal(await one.save(library, a), true);
  assert.equal(await two.save(library, b), false);
  const key = wordLibraryKey(library);
  const original = store.getItem(key)!;
  assert.equal(typeof JSON.parse(original).revision, 'string');
  assert.equal(await one.save(library, { ...a, title: 'Inactive' }, () => false), false);
  assert.equal(store.getItem(key), original);
  assert.equal(one.open(library, [doc]).doc.title, 'Current title');
  assert.equal(two.open(library, [doc]).doc.title, 'Stale title');
});

test('a Matrix filter, a second column and stale automatic fills preserve another pane’s manual work', async () => {
  const first = matrix(), second = matrix();
  first.cells[doc.id] = { objective: manual('User text.', library) };
  assert.equal(await saveSynthesisMatrixState(first), 'saved');
  second.cells[doc.id] = { objective: auto('Extracted.'), dataset: manual('User data.', library) };
  second.filterQuery = 'user';
  assert.equal(await saveSynthesisMatrixState(second), 'saved');
  assert.equal(await writeMatrixCell(doc.id, 'objective', auto('AI answer.'), library), 'checked');
  const stored = matrix();
  assert.equal(stored.filterQuery, 'user');
  assert.equal(stored.cells[doc.id].objective.value, 'User text.');
  assert.equal(stored.cells[doc.id].dataset.value, 'User data.');
  assert.equal(await setSynthesisCellValue(doc.id, 'objective', 'Additional finding.', true, library), 'saved');
  assert.equal(matrix().cells[doc.id].objective.value, 'User text.\n• Additional finding.');
});

test('same-cell conflicts keep a recoverable edit and require re-review after another intervening change', async () => {
  const first = matrix(), second = matrix();
  first.cells[doc.id] = { objective: manual('First', library) };
  second.cells[doc.id] = { objective: manual('Second', library) };
  assert.equal(await saveMatrixCell(first, doc.id, 'objective'), 'saved');
  assert.equal(await saveMatrixCell(second, doc.id, 'objective'), 'conflict');
  const reviewed = matrix().cells[doc.id].objective;
  first.cells[doc.id].objective = manual('Updated again', library);
  assert.equal(await saveMatrixCell(first, doc.id, 'objective'), 'saved');
  acceptMatrixBase(second, doc.id, 'objective', reviewed);
  assert.equal(await saveMatrixCell(second, doc.id, 'objective'), 'conflict');
  assert.equal(matrix().cells[doc.id].objective.value, 'Updated again');
  assert.equal(unresolvedMatrixCells(library)[0].value.value, 'Second');
  acceptMatrixBase(second, doc.id, 'objective', matrix().cells[doc.id].objective);
  assert.equal(await saveMatrixCell(second, doc.id, 'objective'), 'saved');
  assert.deepEqual(unresolvedMatrixCells(library), []);
  assert.equal(matrix().cells[doc.id].objective.value, 'Second');
});

test('an explicit undo to a suggestion remains a visible conflict when a peer changed the cell', async () => {
  const first = matrix();
  const suggestion: MatrixCellData = { ...auto('Needs review'), fillMethod: 'local-model', unverifiedModelAnswer: true };
  first.cells[doc.id] = { objective: suggestion };
  assert.equal(await saveSynthesisMatrixState(first), 'saved');
  first.cells[doc.id].objective = manual('Correction', library);
  assert.equal(await saveMatrixCell(first, doc.id, 'objective'), 'saved');
  const peer = matrix();
  peer.cells[doc.id].objective = manual('Peer text', library);
  assert.equal(await saveMatrixCell(peer, doc.id, 'objective'), 'saved');
  first.cells[doc.id].objective = suggestion;
  assert.equal(await saveMatrixCell(first, doc.id, 'objective'), 'conflict');
  assert.equal(matrix().cells[doc.id].objective.value, 'Peer text');
  assert.deepEqual(unresolvedMatrixCells(library)[0].value, suggestion);
});

test('native Matrix migration copies proven owners only, offers unassigned user entries for review, keeps custom columns and the original', async () => {
  const columns = [...matrix().columns, { id: 'custom', label: 'My question', builtIn: false }];
  const old = JSON.stringify({ columns, cells: { [doc.id]: {
    custom: manual('Owned here', library), dataset: manual('Owned elsewhere', other),
    objective: manual('Needs review'), metric: auto('Machine fill'),
  }, unrelated: { objective: manual('Other paper') } } });
  store.setItem(BASE_MATRIX_KEY, old);
  assert.equal(matrix().cells[doc.id].custom.value, 'Owned here');
  assert.equal(matrix().columns.at(-1)?.label, 'My question');
  assert.deepEqual(Object.keys(matrix().cells[doc.id]), ['custom']);
  assert.deepEqual(Object.keys(loadSynthesisMatrixState(other).cells[doc.id]), ['dataset']);
  assert.deepEqual(earlierMatrixCells(library, new Set([doc.id])).map((item) => item.cell.value), ['Needs review']);
  assert.equal(await saveSynthesisMatrixState(matrix()), 'saved');
  assert.equal(await saveSynthesisMatrixState(loadSynthesisMatrixState(other)), 'saved');
  assert.equal(store.getItem(BASE_MATRIX_KEY), old);
  const labels = summarizeSuiteEntries(collectSuiteEntries(store));
  for (const id of [library, other]) {
    const key = matrixLibraryKey(id);
    assert.equal(isSyncableSuiteKey(key), true);
    assert.ok(labels.find((item) => item.key === key)?.label.includes(id));
  }
  store.setItem(matrixLibraryKey(library), store.getItem(matrixLibraryKey(other))!);
  assert.deepEqual(Object.keys(matrix().cells), []);
  assert.equal(await setSynthesisCellValue(doc.id, 'objective', 'Wrong library.', false, library), 'failed');
  assert.equal(store.getItem(matrixLibraryKey(library)), store.getItem(matrixLibraryKey(other)));
});

test('Reader cells stored under earlier column IDs become visible without replacing a manual value', async () => {
  const original = JSON.stringify({ cells: { [doc.id]: {
    methodology: manual('Current methodology', library), col_method: manual('Earlier selection', library),
    metric: auto('Automatic finding'), col_findings: manual('Reader finding', library),
    col_objective: manual('Reader objective', library), col_code: manual('Reader code', library),
    col_limits: manual('Reader limits', library), col_dataset: manual('Reader sample', library),
  } } });
  store.setItem(BASE_MATRIX_KEY, original);
  const recovered = matrix();
  const row = recovered.cells[doc.id];
  assert.equal(row.methodology.value, 'Current methodology');
  assert.equal(row.col_method.value, 'Earlier selection');
  assert.ok(recovered.columns.find((column) => column.id === 'col_method')?.label.includes('earlier selection'));
  assert.equal(row.metric.value, 'Reader finding');
  assert.equal(row.objective.value, 'Reader objective');
  assert.equal(row.artifacts.value, 'Reader code');
  assert.equal(row.limitations.value, 'Reader limits');
  assert.equal(row.dataset.value, 'Reader sample');
  assert.equal(await saveSynthesisMatrixState(recovered), 'saved');
  assert.equal(store.getItem(BASE_MATRIX_KEY), original);
  assert.equal(await setSynthesisCellValue(doc.id, 'missing-column', 'Unplaced', true, library), 'conflict');
  assert.equal(matrix().cells[doc.id]['missing-column'], undefined);
});

test('a switched library cancels queued literature notes and a title or excerpt cannot inject a new outgoing route', async () => {
  const article = { ...doc, title: 'A study of [[@Other]] links', abstract_text: '[[example]]' };
  const unrelated = { ...doc, id: 'other', citekey: 'Other' };
  assert.equal(await createOrUpdateLiteratureNoteForDoc(article, [], { libraryId: library, isCurrent: () => false }), null);
  assert.ok(!loadSuiteState().obsidian.notes.some((n) => n.frontmatter.docId === article.id));
  const created = await createOrUpdateLiteratureNoteForDoc(article, [
    { text: 'See [[@Other]] or [Other](folio://doc/other).', page: 2 },
  ], { libraryId: library });
  const n = loadSuiteState().obsidian.notes.find((item) => item.id === created?.noteId)!;
  const html = renderObsidianMarkdownToHtml(n.body, [n], [article, unrelated], 0, library, { libraryId: library, note: n });
  assert.ok(html.includes('data-fks-open-doc="shared.id"'));
  assert.doesNotMatch(html, /data-fks-open-doc="other"|data-folio-prov="folio:\/\/doc\/other"/);
  assert.match(html, /A study of \[\[@Other\]\] links/);
});

test('a literature note links its highlight callout title, with a chapter for an EPUB and owner for earlier links', async () => {
  const book = { ...doc, doc_kind: 'epub_reflow' as const };
  const { noteId } = (await createOrUpdateLiteratureNoteForDoc(book, [
    { text: 'A passage', page: 3 }, { text: 'Another', page: 4, provUrl: noteSourceUrl(book.id, 4) },
  ], { libraryId: library }))!;
  const note = loadSuiteState().obsidian.notes.find((entry) => entry.id === noteId)!;
  const html = renderObsidianMarkdownToHtml(note.body, [note], [book], 0, note.citationLibraryId);
  assert.equal(html.split('data-folio-prov=').length - 1, 2);
  assert.ok(html.includes('page=3&amp;library=' + library));
  assert.ok(html.includes('data-folio-owner="' + library + '"'));
  assert.ok(html.includes('ch. 3 ↗'));
  assert.ok(html.includes('ch. 4 ↗'));
});

test('source links preserve the library, page and reserved characters across drafting, evidence notes and older links', () => {
  const paper = { ...doc, id: 'paper (2)/3?#' };
  const url = noteSourceUrl(paper.id, 2, library);
  assert.match(url, /paper%20%282%29%2F3%3F%23\?page=2&library=/);
  assert.equal(provenanceUrl({ docId: paper.id, page: 2, citekey: '', libraryId: library }), url);
  assert.equal(parseProvenanceUrl(url, other)?.docId, paper.id);
  assert.equal(parseProvenanceUrl(url, other)?.libraryId, library);
  assert.equal(parseProvenanceUrl(noteSourceUrl(paper.id, 2), library)?.libraryId, library);
  assert.equal(parseProvenanceUrl(url + '&library=other'), null);
  assert.equal(parseProvenanceUrl('folio://doc/paper?library='), null);
  assert.equal(parseProvenanceUrl('folio://doc/%F1'), null);
  const evidence = evidenceNote(createResearchProject('Project'), [{
    id: 'item', docId: paper.id, title: paper.title, text: 'Selection', claim: 'Observation',
    page: 2, kind: 'Highlight', interpretation: '', stance: 'context', checked: false, createdAt: '',
  }], new Map([[paper.id, paper]]), library);
  assert.ok(evidence.includes(url));
  assert.ok(markdownForNotes('[@Old] (p. 2)', writingCatalog([paper]), library).includes(url));
  assert.ok(sourceLink(paper, undefined, library).includes(noteSourceUrl(paper.id, undefined, library)));
  const html = renderObsidianMarkdownToHtml(evidence, [], [paper]);
  assert.ok(html.includes('Article [A] &gt; 2'));
  assert.ok(html.includes('data-folio-prov='));
});

test('paired escaped and plain currency preserve both anchors, real math and literal code in Notes', () => {
  for (const price of ['$', '\\$']) {
    const line = `Price ${price}10. [First](folio://doc/a?page=2) Price ${price}20. [Second](folio://doc/b?page=3)`;
    const html = renderObsidianMarkdownToHtml(line, [], [], 0, library);
    assert.equal(html.split('data-folio-prov=').length - 1, 2);
    assert.equal(html.split(`data-folio-owner="${library}"`).length - 1, 2);
    assert.match(html, /Price \$10/);
    assert.match(html, /Price \$20/);
    assert.doesNotMatch(html, /katex/);
  }
  assert.match(renderObsidianMarkdownToHtml('$x^2$', [], []), /katex/);
  assert.doesNotMatch(renderObsidianMarkdownToHtml('`[sample](folio://doc/a)`', [], []), /data-folio-prov/);
});
