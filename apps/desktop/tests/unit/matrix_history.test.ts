import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { authoredSpans, changedMatrixCell, matrixEditHistory } from '../../src/matrix_authorship.ts';
import { appendHighlight, appendSelection, matrixParts, retractHighlight } from '../../src/matrix_highlights.ts';
import type { MatrixCellData } from '../../src/matrix_store.ts';
import { savedMatrixCells } from '../../src/research_papers_core.ts';

const library = 'example';
const doc = SEED_DOCUMENTS[0];
const source: MatrixCellData = {
  value: '[p.3] Observation', verified: true, autoExtracted: false, sourceKind: 'Reader selection',
  sourcePage: 3, sourceQuote: 'Observation', sourcePdfId: 'file-a', authoredSpans: [],
};
const suggestion: MatrixCellData = {
  value: 'A possible answer', verified: false, autoExtracted: true, fillMethod: 'local-model', unverifiedModelAnswer: true,
};
const mark = { annotationId: 'mark', line: 'Independent line', quote: 'Independent line', page: 4, pdfId: 'file-b' };
const papers = (cell: MatrixCellData) => savedMatrixCells(doc, {
  title: 'Literature', columns: [{ id: 'metric', label: 'Metric', builtIn: true }], includedDocIds: [],
  cells: { [doc.id]: { metric: cell } }, filterQuery: '',
});

test('native undo and redo restore the actual group of input events and all source identities', () => {
  const edit = matrixEditHistory(library);
  const both = appendSelection(source, { ...source, sourcePdfId: 'file-b' }, library);
  const mixed = appendHighlight(both, mark, library);
  let next = edit(mixed, 'a' + mixed.value, 'insertText');
  next = edit(next, 'ab' + mixed.value, 'insertText');
  const revised = next;
  assert.equal(next.verified, false);
  assert.equal(next.entries, undefined);
  assert.deepEqual(next.contributors, mixed.contributors);
  assert.deepEqual(authoredSpans(next, library), [{ start: 0, end: 2 }]);
  next = edit(next, mixed.value, 'historyUndo');
  assert.deepEqual(next, mixed);
  assert.deepEqual(matrixParts(next).map((item) => item.sourcePage), [3, 3, 4]);
  next = edit(next, revised.value, 'historyRedo');
  assert.deepEqual(next, revised);
  next = edit(next, mixed.value, 'insertFromPaste');
  assert.equal(next.verified, false);
  assert.equal(next.entries, undefined, 'a paste does not restore verification');
});

test('unsupported answers stay blocked during revisions, cut and paste, reload, mark sync and undo', () => {
  const edit = matrixEditHistory(library);
  let next = edit(suggestion, suggestion.value + ' ', 'insertText');
  assert.equal(next.autoExtracted, false, 'a refill cannot overwrite a revised answer');
  assert.equal(next.verified, false);
  assert.equal(papers(next)[0].unsupported, true);
  next = edit(next, suggestion.value, 'historyUndo');
  assert.deepEqual(next, suggestion);
  next = edit(next, '', 'deleteByCut');
  next = changedMatrixCell(JSON.parse(JSON.stringify(next)), suggestion.value, library);
  assert.equal(papers(next)[0].unsupported, true);
  next = appendHighlight(next, mark, library);
  assert.deepEqual(papers(next).map((p) => [p.source.text, p.unsupported]), [[suggestion.value, true], [mark.line, false]]);
  next = retractHighlight(next, mark, library);
  assert.equal(papers(next)[0].unsupported, true);
  assert.equal(papers({ ...next, verified: true })[0].unsupported, false);
  assert.equal(papers(changedMatrixCell({ ...next, verified: true }, 'Changed again', library))[0].unsupported, true);
});

test('rewriting checked model text cannot inherit a quote and a cancelled composition restores the original', () => {
  const edit = matrixEditHistory(library);
  const checked: MatrixCellData = { ...source, value: 'Two cohorts', fillMethod: 'local-model', autoExtracted: true };
  let next = edit(checked, 'Three cohorts', 'insertText');
  assert.equal(papers(next)[0].unsupported, true);
  assert.equal(papers(next)[0].source.page, undefined);
  assert.equal(papers(next)[0].quote, undefined);
  next = edit(next, checked.value, 'historyUndo');
  assert.deepEqual(next, checked);
  next = edit(next, 'Two cohorts に', 'insertCompositionText', true);
  assert.equal(papers(next)[0].unsupported, true);
  next = edit(next, checked.value, 'insertCompositionText');
  assert.deepEqual(next, checked);
  next = edit(next, 'Two cohorts に', 'insertCompositionText', true);
  next = edit(next, 'Two cohorts 日本', 'insertCompositionText');
  assert.deepEqual(edit(next, checked.value, 'historyUndo'), checked);
});

test('switching the active cell or branching from undo cannot restore a stale quotation', () => {
  const edit = matrixEditHistory(library);
  const first = edit(source, 'Revision', 'insertText');
  const undone = edit(first, source.value, 'historyUndo');
  const second = edit(undone, 'Different revision', 'insertText');
  assert.equal(edit(second, first.value, 'historyRedo').verified, false);
  const replacement = { ...source, value: 'Replacement', sourcePdfId: 'other' };
  const stale = edit(replacement, source.value, 'historyUndo');
  assert.equal(stale.verified, false);
  assert.equal(stale.sourcePdfId, undefined);
  assert.equal(stale.entries, undefined);
});
