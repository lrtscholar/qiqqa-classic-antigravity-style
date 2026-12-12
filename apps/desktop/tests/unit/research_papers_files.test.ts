import { strict as assert } from 'node:assert';
import { afterEach, beforeEach, test } from 'node:test';
import type { DocRecord } from '../../src/bridge.ts';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { resetLocalStoreForTests } from '../../src/local_store.ts';
import { authoredSpans, changedMatrixCell } from '../../src/matrix_authorship.ts';
import { appendHighlight, retractHighlight, withHighlightSource } from '../../src/matrix_highlights.ts';
import {
  loadSynthesisMatrixState, saveMatrixCell, setSynthesisCellValue, syncMatrixHighlight, type MatrixCellData,
} from '../../src/matrix_store.ts';
import {
  activePdfId, ORIGINAL_PDF, pdfRevision, pdfSourceAvailable, selectPdf, stripPdfPasswords,
} from '../../src/pdf_file_details.ts';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra.ts';
import {
  clearPendingEvidence, discardSupersededEvidence, evidenceTarget, getPendingEvidence, setPendingEvidence,
} from '../../src/reader_evidence.ts';
import { buildResearchSnapshot, diffResearchSnapshots } from '../../src/research_bus_core.ts';
import { annotationSources, savedMatrixCells } from '../../src/research_papers_core.ts';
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
