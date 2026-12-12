import { strict as assert } from 'node:assert';
import { afterEach, beforeEach, test } from 'node:test';
import { mapNativeDocToRecord, type DocRecord } from '../../src/bridge.ts';
import { mergeBrowserUpdate, selectBrowserPortals, storedVersion } from '../../src/browser_library_store.ts';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { resetLocalStoreForTests } from '../../src/local_store.ts';
import { authoredSpans, changedMatrixCell } from '../../src/matrix_authorship.ts';
import { appendHighlight, matrixParts, retractHighlight, withHighlightSource } from '../../src/matrix_highlights.ts';
import {
  addMatrixSelections, loadSynthesisMatrixState, saveMatrixCell, setSynthesisCellValue, syncMatrixHighlight, type MatrixCellData,
} from '../../src/matrix_store.ts';
import {
  activePdfId, measuredPdfPages, ORIGINAL_PDF, pdfPageWarning, pdfRevision, pdfSourceAvailable, recordPdfPages, selectPdf, stripPdfPasswords,
} from '../../src/pdf_file_details.ts';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra.ts';
import {
  clearPendingEvidence, discardSupersededEvidence, evidenceTarget, getPendingEvidence, setPendingEvidence,
} from '../../src/reader_evidence.ts';
import { buildResearchSnapshot, diffResearchSnapshots } from '../../src/research_bus_core.ts';
import { DEFAULT_BRIEF_EXPORT, projectMarkdown, reviewProject } from '../../src/research_brief_core.ts';
import { evidenceNote, evidenceRows } from '../../src/research_evidence.ts';
import { annotationSources, savedMatrixCells } from '../../src/research_papers_core.ts';
import { createResearchProject, type Evidence } from '../../src/research_project.ts';
import { evidenceMarkdown, writingCatalog } from '../../src/research_writing_core.ts';
import { MemoryKeyValueStore } from '../../src/studio_vault_core.ts';

const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const library = 'library-a';
const hashA = 'a'.repeat(64), hashB = 'b'.repeat(64);
const pdfA = 'blake3-' + hashA, pdfB = 'blake3-' + hashB;
const paper = (hash = hashA): DocRecord => ({
  ...SEED_DOCUMENTS[0], id: 'paper', doc_kind: 'pdf', browserStoredPdf: false, content_blake3: hash,
});
const mark = { annotationId: 'same-id', pdfId: pdfA };
const quote = 'Exact same sentence.';
const synced = { column: 'metric', page: 1, quote, line: quote + ' (p.1)' };
const matrix = () => loadSynthesisMatrixState(library);
const metric = () => matrix().cells.paper.metric;
const sync = (source = mark, next: typeof synced | undefined = undefined) =>
  syncMatrixHighlight(library, 'paper', source, next);

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new MemoryKeyValueStore() });
});
afterEach(() => {
  resetLocalStoreForTests();
  if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

test('native pages require the displayed hash, even after the same document opens in a different library', () => {
  const a = paper(), b = paper(hashB);
  assert.equal(activePdfId(a), pdfA);
  assert.equal(activePdfId(paper('not-a-content-hash')), undefined);
  assert.equal(activePdfId({ ...a, doc_kind: 'epub_reflow' }), undefined);
  assert.notEqual(pdfRevision(library, a), pdfRevision(library, b));
  assert.notEqual(pdfRevision(library, a), pdfRevision('other', a));
  assert.equal(pdfSourceAvailable(a, { page: 1, pdfId: pdfA }), true);
  assert.equal(pdfSourceAvailable(b, { page: 1, pdfId: pdfA }), false);
  assert.equal(pdfSourceAvailable(a, { page: 1 }), false);
  assert.equal(pdfSourceAvailable(a, {}), true);
  // Browser files saved before file IDs were introduced still have the original identity.
  assert.equal(pdfSourceAvailable({ ...a, browserStoredPdf: true }, { page: 1 }), true);
  assert.equal(pdfSourceAvailable({ ...a, browserStoredPdf: true, browserPdfId: 'revision' }, { page: 1 }), false);
});

test('a multipage native catalog row does not invent a figure before the saved targets load', () => {
  const row = mapNativeDocToRecord({
    id: 'native', library_id: library, doc_kind: 'pdf', content_blake3: hashA, page_or_spine_cnt: 3,
    title: 'A multi-page report', authors_display: '', year: null, venue: '', doi: null, arxiv_id: null,
    citekey: null, abstract_text: '', reading_stage: 'Unread', rating: 0, is_favourite: false,
  }, []);
  assert.deepEqual(row.portals, []);
});

test('a native file switch archives unverified marks, source names and credentials without relabelling them', () => {
  const legacy = {
    primaryFileName: 'older.pdf', pdfPassword: 'old password',
    highlights: [{ id: 'old', page: 3, text: 'Before file hashes' }],
    comments: 'Reference note',
  } as DocExtraUserMeta;
  const first = selectPdf(legacy, pdfA);
  assert.equal(first.highlights, undefined);
  assert.equal(first.pdfPassword, undefined);
  assert.equal(first.comments, legacy.comments);
  first.primaryFileName = 'first.pdf';
  first.pdfPassword = 'local';
  first.highlights = [{ ...legacy.highlights![0], text: quote }];
  const second = selectPdf(first, pdfB);
  assert.equal(second.highlights, undefined);
  const sources = annotationSources(paper(hashB), second).filter((source) => source.page);
  assert.deepEqual(sources.map(({ pdfId, pdfName }) => [pdfId, pdfName]), [[ORIGINAL_PDF, 'older.pdf'], [pdfA, 'first.pdf']]);
  assert.ok(sources.every((source) => !pdfSourceAvailable(paper(hashB), source)));
  const restored = selectPdf(second, pdfA);
  assert.equal(restored.highlights![0].text, quote);
  assert.equal(restored.pdfPassword, 'local');
  const backup = structuredClone(restored);
  stripPdfPasswords(backup as unknown as Record<string, unknown>);
  assert.equal(backup.pdfPassword, undefined);
  assert.equal(backup.otherPdfFiles![ORIGINAL_PDF].pdfPassword, undefined);
  assert.equal(restored.otherPdfFiles![ORIGINAL_PDF].pdfPassword, 'old password');
});

test('temporary quote paint and delayed clears stay on the original library, document and PDF', () => {
  const doc = paper();
  const first = evidenceTarget(library, doc);
  setPendingEvidence(first, 1, quote);
  doc.content_blake3 = hashB;
  const second = evidenceTarget(library, doc);
  assert.equal(getPendingEvidence(second), undefined);
  assert.equal(getPendingEvidence({ ...first, libraryId: 'other' }), undefined);
  assert.equal(getPendingEvidence({ ...first, docId: 'other' }), undefined);
  assert.equal(getPendingEvidence(first)?.quote, quote);
  discardSupersededEvidence(second);
  assert.equal(getPendingEvidence(first), undefined);
  setPendingEvidence(second, 1, quote);
  clearPendingEvidence(first);
  assert.equal(getPendingEvidence(second)?.pdfId, pdfB);
  clearPendingEvidence(second);
});

test('native replacements keep previous Matrix contributions while annotation edits retain the file ID', () => {
  const snapshot = (hash: string, page?: number) => buildResearchSnapshot([paper(hash)], () => ({
    highlights: page ? [{ id: 'same-id', page, text: quote, color: '#111', semanticLabel: 'Method', comment: '' }] : [],
  }));
  assert.deepEqual(diffResearchSnapshots(snapshot(hashA, 1), snapshot(hashB)), []);
  const edited = diffResearchSnapshots(snapshot(hashA, 1), snapshot(hashA, 3));
  assert.equal(edited.length, 1);
  assert.equal(edited[0].type, 'highlight.edited');
  assert.equal(edited[0].prov.pdfId, pdfA);
  assert.equal(edited[0].prov.page, 3);
});

test('saved Matrix lines count contributors across files and same-file duplicates, even when IDs collide', async () => {
  const second = { ...mark, pdfId: pdfB }, third = { ...mark, annotationId: 'different-id' };
  const writes = await Promise.all([mark, second, third, mark].map((owner) => sync(owner, synced)));
  assert.equal(writes.filter((result) => result === 'saved').length, 3);
  assert.equal(writes.filter((result) => result === 'unchanged').length, 1);
  assert.equal(metric().value, synced.line);
  assert.equal(metric().contributors?.length, 3);
  assert.equal(withHighlightSource(metric()).sourcePage, undefined);
  assert.equal(loadSynthesisMatrixState('library-b').cells.paper, undefined);
  assert.equal(await sync(second), 'saved');
  assert.equal(metric().contributors?.length, 2);
  const [saved] = savedMatrixCells(paper(hashB), matrix());
  assert.equal(saved.source.pdfId, pdfA);
  assert.equal(saved.quote?.text, quote);
  assert.equal(saved.quote?.page, 1);
  assert.equal(pdfSourceAvailable(paper(hashB), saved.source), false);
  assert.equal(pdfSourceAvailable(paper(hashA), saved.source), true);
  await sync(third);
  assert.equal(metric().value, synced.line);
  await sync(mark);
  assert.equal(metric().value, '');
  assert.equal(metric().contributors, undefined);
});

test('moving an annotation to a different column keeps other passages and authored text', async () => {
  await sync(mark, synced);
  const view = matrix();
  const note = '\nMy analysis @New';
  view.cells.paper.metric = changedMatrixCell(metric(), synced.line + note, library);
  assert.equal(await saveMatrixCell(view, 'paper', 'metric'), 'saved');
  assert.equal(await setSynthesisCellValue('paper', 'metric', 'Other passage', true, library), 'saved');
  assert.equal(await sync(mark, { ...synced, column: 'methodology' }), 'saved');
  assert.equal(metric().value, 'My analysis @New\n• Other passage');
  assert.deepEqual(authoredSpans(metric(), library), [{ start: 0, end: note.length - 1 }]);
  assert.equal(withHighlightSource(matrix().cells.paper.methodology).sourcePdfId, pdfA);
  await sync(mark);
  assert.equal(matrix().cells.paper.methodology.value, '');
  assert.equal(metric().value, 'My analysis @New\n• Other passage');
});

test('legacy, duplicate, malformed and manually rewritten material cannot become an automatic deletion', () => {
  const source = { ...synced, ...mark };
  const cell: MatrixCellData = { value: synced.line, verified: true, autoExtracted: false };
  const managed = appendHighlight(undefined, source, library);
  const modified = changedMatrixCell(managed, 'My revised ' + synced.line, library);
  for (const input of [cell, modified, { ...cell, citationLibraryId: library },
    { ...managed, value: synced.line + '\n• ' + synced.line },
    { ...managed, contributors: [{ ...source, pdfId: '__proto__' }] }]) {
    const after = retractHighlight(appendHighlight(input, source, library), mark, library);
    assert.equal(after.value, input.value);
  }
});

test('manual Reader captures retain the original PDF and never acquire a deletion owner', async () => {
  const text = '[p.1] ' + quote;
  const source = { page: 1, quote, pdfId: pdfA };
  assert.equal(await setSynthesisCellValue('paper', 'metric', text, true, library, source), 'saved');
  const displayed = savedMatrixCells(paper(hashB), matrix())[0];
  assert.equal(displayed.quote?.pdfId, pdfA);
  assert.equal(displayed.quote?.text, quote);
  assert.equal(pdfSourceAvailable(paper(hashB), displayed.source), false);
  assert.equal(await sync(mark), 'unchanged');
  assert.equal(metric().value, text);
  await setSynthesisCellValue('paper', 'metric', 'Another selection', true, library, { ...source, pdfId: pdfB });
  assert.equal(metric().sourcePage, undefined);
  assert.equal(metric().sourcePdfId, undefined);
});

test('a temporary highlight cannot change a model answer, the verification choice or its source', async () => {
  const view = matrix();
  const answer: MatrixCellData = {
    value: 'Two cohorts\nOne follow-up visit', verified: true, autoExtracted: true,
    fillMethod: 'local-model', sourceKind: 'page 2 text', sourceQuote: 'Both cohorts attended one follow-up.',
    sourcePage: 2, sourcePdfId: pdfA,
  };
  view.cells.paper = { metric: answer };
  assert.equal(await saveMatrixCell(view, 'paper', 'metric'), 'saved');
  assert.equal(await sync(mark, synced), 'saved');
  const mixed = savedMatrixCells(paper(), matrix());
  assert.equal(mixed.length, 2);
  assert.equal(mixed[0].source.kind, 'Verified matrix · Local model answer');
  assert.equal(mixed[0].quote?.text, answer.sourceQuote);
  assert.equal(mixed[0].quote?.page, 2);
  assert.equal(mixed[1].quote?.text, quote);
  assert.equal(mixed[1].source.page, 1);
  assert.equal(withHighlightSource(metric()).sourcePage, undefined);
  assert.equal(await sync(mark), 'saved');
  assert.deepEqual(matrixParts(metric()), [metric()]);
  for (const [key, value] of Object.entries(answer)) assert.equal(metric()[key as keyof MatrixCellData], value);
  assert.equal(metric().entries, undefined);
  assert.equal(savedMatrixCells(paper(), matrix())[0].quote?.pdfId, pdfA);
  const unsupported: MatrixCellData = { ...answer, verified: false, unverifiedModelAnswer: true, sourceQuote: undefined };
  const combined = appendHighlight(unsupported, { ...mark, ...synced }, library);
  assert.equal(combined.verified, false);
  const check = matrix();
  check.cells.paper.metric = combined;
  assert.deepEqual(savedMatrixCells(paper(), check).map((x) => [x.unsupported, x.source.kind]),
    [[true, 'Matrix suggestion · Local model answer'], [false, 'Verified matrix']]);
  const remaining = retractHighlight(combined, mark, library);
  assert.equal(remaining.verified, false);
  assert.equal(remaining.autoExtracted, true);
  assert.equal(remaining.unverifiedModelAnswer, true);
});

test('older unchecked synchronized marks keep their own review state after an edit or another mark', () => {
  const previous: MatrixCellData = {
    value: synced.line, verified: false, autoExtracted: false, contributors: [{ ...mark, ...synced }],
  };
  const later = { annotationId: 'second', pdfId: pdfB, page: 2, quote: 'Different', line: 'Different (p.2)' };
  const cell = appendHighlight(previous, later, library);
  assert.deepEqual(matrixParts(cell).map((part) => [part.sourcePage, part.verified]), [[1, false], [2, true]]);
  const edited = changedMatrixCell(cell, cell.value + '\nComment', library);
  assert.equal(edited.verified, false);
  assert.equal(matrixParts(edited)[0].verified, false);
  assert.equal(retractHighlight(cell, later, library).verified, false);
  assert.equal(retractHighlight(cell, mark, library).verified, true);
});

test('manual and synchronized captures can share a line without giving the eraser control of the manual source', async () => {
  const passage = { page: 1, quote, pdfId: pdfA };
  await sync(mark, synced);
  await setSynthesisCellValue('paper', 'metric', synced.line, true, library, passage);
  await sync(mark);
  assert.equal(metric().value, synced.line);
  assert.equal(metric().sourceKind, 'Reader selection');
  assert.equal(metric().sourceQuote, quote);
  await sync(mark, synced);
  await sync(mark);
  assert.equal(metric().sourcePdfId, pdfA);
  assert.equal(metric().sourcePage, 1);
  await sync(mark, { ...synced, line: 'Unrelated words (p.1)', quote: 'Unrelated words' });
  const view = matrix();
  view.cells.paper.metric = changedMatrixCell(metric(), metric().value + '\nMy interpretation', library);
  await saveMatrixCell(view, 'paper', 'metric');
  await sync(mark);
  assert.equal(metric().value, synced.line + '\nMy interpretation');
  assert.deepEqual(matrixParts(metric()).map((x) => [x.value, x.sourcePdfId]),
    [[synced.line, pdfA], ['My interpretation', undefined]]);
  const changed = changedMatrixCell(metric(), 'Edited words\nMy interpretation', library);
  assert.equal(matrixParts(changed).some((entry) => entry.sourceQuote), false);
});

test('the same selection on two pages and two files retains all locators after saves and reload', async () => {
  const selections = [[pdfA, 1], [pdfB, 1], [pdfB, 2], [pdfA, 1]] as const;
  const entries = selections.map(([pdfId, page]) => ({ text: quote, passage: { pdfId, quote, page } }));
  assert.equal(await addMatrixSelections('paper', 'metric', entries, true, library), 'saved');
  assert.equal(metric().value, quote);
  assert.equal(withHighlightSource(metric()).sourcePage, undefined);
  await sync(mark, synced);
  await sync(mark);
  const restored = savedMatrixCells(paper(hashB), matrix());
  assert.deepEqual(restored.map((entry) => [entry.source.pdfId, entry.source.page]), selections.slice(0, 3));
  assert.deepEqual(restored.map((entry) => pdfSourceAvailable(paper(hashB), entry.source)), [false, true, true]);
  assert.ok(restored.every((entry) => entry.quote?.text === quote));
});

test('the file exchange moves browser pins with the correct PDF and leaves the prior list intact for rollback', () => {
  const legacy = { id: 'pin', label: 'Figure 2', page: 2, target: 'Page 2', caption: 'Design' };
  const a = { ...paper(), browserStoredPdf: true, browserPdfId: 'a', portals: [legacy] };
  const b = { ...a, browserPdfId: 'b', ...selectBrowserPortals(a, 'b') };
  assert.deepEqual(b.portals, []);
  assert.deepEqual(a.portals, [legacy]);
  const newer = { ...legacy, id: 'pin-b', page: 3, target: 'Page 3' };
  b.portals = [newer];
  const restored = selectBrowserPortals(b, 'a');
  assert.deepEqual(restored.portals, [legacy]);
  assert.deepEqual(restored.browserPortalFiles?.b, [newer]);
  const draft = { ...a, title: 'My pending title' };
  const remote = { ...b, browserPdfRevision: 'revision-b' };
  const baseline = new Map([[a.id, storedVersion(a)]]);
  const merged = mergeBrowserUpdate([draft], [remote], baseline, new Set(), true);
  assert.equal(merged.docs[0].title, draft.title);
  assert.equal(merged.docs[0].browserPdfId, 'b');
  assert.deepEqual(merged.docs[0].portals, [newer]);
  assert.deepEqual(merged.docs[0].browserPortalFiles?.a, [legacy]);
  assert.equal(merged.baseline.get(a.id), storedVersion(a), 'a draft cannot silently overwrite the peer');
});

test('measured page limits belong to a single file and persisted printed locators survive cold reloads', () => {
  const doc = paper();
  const printed = { page: 19, pdfId: pdfA };
  assert.equal(measuredPdfPages(doc), undefined);
  assert.equal(pdfSourceAvailable(doc, printed), true, 'the initial catalog estimate is not a measurement');
  recordPdfPages(doc, 1);
  assert.match(pdfPageWarning(doc, printed)!, /1 page.*19.*printed locator/);
  assert.equal(pdfSourceAvailable(doc, printed), false);
  assert.equal(pdfSourceAvailable(doc, { ...printed, page: 1 }), true);
  assert.equal(pdfSourceAvailable(paper(), { ...printed, pdfPageCount: 1 }), false);
  doc.content_blake3 = hashB;
  assert.equal(measuredPdfPages(doc), undefined);
  assert.equal(pdfPageWarning(doc, printed), undefined, 'the previous file is unavailable, not a printed page in the replacement');
  recordPdfPages(doc, 20);
  assert.equal(pdfSourceAvailable(doc, { page: 19, pdfId: pdfB }), true);
});

test('Evidence, Writing and brief exports retain a checked printed page as text through reload', () => {
  const doc = { ...paper(), citekey: 'Study2020' };
  const project = createResearchProject('Evidence review');
  const note: Evidence = {
    id: 'observation', docId: doc.id, title: doc.title, text: 'A printed reference.', claim: 'Findings',
    kind: 'Reading note', page: 19, pdfId: pdfA, pdfPageCount: 1, checked: true,
    stance: 'supports', interpretation: '', createdAt: '2026-01-01',
  };
  project.evidence = [note];
  const byId = new Map([[doc.id, doc]]);
  const exportBrief = () => projectMarkdown(reviewProject(project, [doc], library),
    { ...DEFAULT_BRIEF_EXPORT, evidence: 'checked', links: true }, library).markdown;
  const noteText = () => evidenceNote(project, project.evidence, byId, library);
  const draft = () => evidenceMarkdown(note, writingCatalog([doc]));
  assert.equal(measuredPdfPages(doc), undefined);
  for (const output of [exportBrief(), noteText(), draft(), evidenceRows(project.evidence, byId)[1][4]]) {
    assert.match(output, /printed locator/i);
    assert.match(output, /p\. 19/);
    assert.doesNotMatch(output, /page=19|\[@Study2020\]|unavailable/i);
  }
  note.page = 1;
  assert.match(exportBrief(), /page=1\b/);
  assert.match(noteText(), /page=1\b/);
  assert.match(draft(), /\[@Study2020\] \(p\. 1\)/);
});

test('EPUB locators use the loaded spine and retain unresolved chapter numbers without creating a wrong jump', () => {
  const doc: DocRecord = { ...paper(), doc_kind: 'epub_reflow', citekey: 'Study2020', page_or_spine_cnt: 99 };
  const project = createResearchProject('Book review');
  const note: Evidence = {
    id: 'book-note', docId: doc.id, title: doc.title, text: 'Read chapter nineteen.', claim: 'Findings',
    kind: 'Reading note', page: 19, locator: 'chapter', checked: true,
    stance: 'supports', interpretation: '', createdAt: '2026-01-01',
  };
  project.evidence = [note];
  const byId = new Map([[doc.id, doc]]);
  const exportBrief = () => projectMarkdown(reviewProject(project, [doc], library),
    { ...DEFAULT_BRIEF_EXPORT, evidence: 'checked', links: true }, library).markdown;
  const noteText = () => evidenceNote(project, project.evidence, byId, library);
  const draft = () => evidenceMarkdown(note, writingCatalog([doc]));
  const chapters = Array.from({ length: 3 }, (_, spine_index) =>
    ({ spine_index, title: 'Chapter', href: '', plain_text: 'Excerpt', cfi_prefix: '' }));
  doc.epubChapters = chapters;
  assert.match(pdfPageWarning(doc, note)!, /3 chapters.*Chapter 19/);
  assert.equal(pdfSourceAvailable(doc, { ...note, page: 3 }), true);
  for (const cold of [false, true]) {
    if (cold) {
      note.epubChapterCount = 3;
      doc.epubChapters = [];
    }
    assert.equal(pdfSourceAvailable(doc, note), false);
    for (const output of [exportBrief(), noteText(), draft(), evidenceRows(project.evidence, byId)[1][4]]) {
      assert.match(output, /unresolved chapter/i);
      assert.match(output, /ch\. 19/);
      assert.doesNotMatch(output, /page=19|\[@Study2020\]|printed locator|PDF unavailable/i);
    }
  }
  doc.epubChapters = chapters;
  note.page = 3;
  assert.match(exportBrief(), /page=3\b/);
  assert.match(noteText(), /page=3\b/);
  assert.match(draft(), /\[@Study2020\] \(ch\. 3\)/);
});
