import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDefaultCalcCells, detectDataEndRow } from '../../src/academic_office_and_stats_lab';

test('Calc data range stops before the summary rows, so pivots and colour scales use only data', () => {
  const cells = createDefaultCalcCells();
  assert.equal(detectDataEndRow({ cells, rowCount: 30, colCount: 8 }), 13);
});

test('a relabelled summary row made only of formulas still ends the data range', () => {
  const cells: Record<string, string> = { '1:1': 'Group', '1:2': 'Value', '2:1': 'A', '2:2': '3', '3:1': 'B', '3:2': '5', '4:1': 'Average of B', '4:2': '=AVERAGE(B2:B3)' };
  assert.equal(detectDataEndRow({ cells, rowCount: 10, colCount: 2 }), 3);
});

test('rows below a gap that hold raw data still count as data', () => {
  const cells: Record<string, string> = { '1:1': 'Group', '1:2': 'Value', '2:1': 'A', '2:2': '3', '4:1': 'C', '4:2': '7' };
  assert.equal(detectDataEndRow({ cells, rowCount: 10, colCount: 2 }), 4);
});
