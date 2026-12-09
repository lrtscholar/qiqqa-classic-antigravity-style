import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SpreadsheetCellDto, SpreadsheetWorkbookDto } from '../../src/bridge';
import { colIndexToLetters, evaluateWorkbookFallback } from '../../src/office_models';

test('colIndexToLetters converts 1-based columns to spreadsheet letters', () => {
  assert.deepEqual([1, 26, 27, 52, 703, 0].map(colIndexToLetters), ['A', 'Z', 'AA', 'AZ', 'AAA', 'A']);
});

const cell = (row: number, col: number, input: string): SpreadsheetCellDto => ({ row, col, input, display: '' });
const display = (wb: SpreadsheetWorkbookDto, row: number, col: number) =>
  wb.sheets[0].cells.find((c) => c.row === row && c.col === col)?.display;

test('evaluateWorkbookFallback computes SUM, AVERAGE, MIN, MAX, COUNT and COUNTA over ranges', () => {
  const wb: SpreadsheetWorkbookDto = {
    title: 't',
    sheets: [
      {
        name: 'S',
        rows: 10,
        cols: 3,
        cells: [
          cell(1, 1, '2'),
          cell(2, 1, '4'),
          cell(3, 1, 'n/a'),
          cell(4, 1, '9'),
          cell(1, 2, '=SUM(A1:A4)'),
          cell(2, 2, '=average(A1:A4)'),
          cell(3, 2, '=MIN(A1:A4)'),
          cell(4, 2, '=MAX(A1:A4)'),
          cell(5, 2, '=COUNT(A1:A4)'),
          cell(6, 2, '=COUNTA(A1:A4)'),
          cell(7, 2, '=AVERAGE(C1:C2)'),
          cell(8, 2, 'plain'),
        ],
      },
    ],
  };
  const out = evaluateWorkbookFallback(wb);
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8].map((r) => display(out, r, 2)),
    ['15', '5', '2', '9', '3', '4', '0', 'plain']
  );
  assert.equal(wb.sheets[0].cells[4].display, '', 'the input workbook is not mutated');
});
