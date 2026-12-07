import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkGrim,
  computeCalcPivot,
  computeCohensKappa,
  computeOlsRegression,
  createDefaultCalcCells,
  evaluateSpreadsheetGrid,
} from '../../src/academic_office_and_stats_lab';

// Reference values computed independently with Python's statistics module.
const close = (a: number, b: number, tol = 1e-3) => assert.ok(Math.abs(a - b) < tol, `${a} ≉ ${b}`);

function defaultSheet() {
  return {
    sheetName: 'Sheet1', rowCount: 30, colCount: 8, cells: createDefaultCalcCells(), selectedRow: 1, selectedCol: 1,
    colorScale: 'none', colorScaleCol: 0, pivotGroupCol: 1, pivotValueCol: 3,
  } as unknown as Parameters<typeof evaluateSpreadsheetGrid>[0];
}

test('Calc summary formulas match independently computed statistics', () => {
  const ev = evaluateSpreadsheetGrid(defaultSheet());
  assert.equal(Number(ev['19:2']), 12, 'COUNT of data rows');
  assert.equal(ev['18:7'], '8', 'a SUM of whole numbers shows no decimals');
  close(Number(ev['14:3']), 14.016667); // AVERAGE(RD_Intensity)
  close(Number(ev['15:3']), 4.394177); // sample STDEV
  close(Number(ev['16:3']), 13.75); // MEDIAN
  close(Number(ev['17:3']), 0.980868); // CORREL(RD, Log_Patents)
});

test('Calc pivot groups only data rows and summarises each group correctly', () => {
  const sheet = defaultSheet();
  const rows = computeCalcPivot(sheet, evaluateSpreadsheetGrid(sheet));
  const groups = rows.map((r) => r.grp).sort();
  assert.deepEqual(groups, ['Biotech', 'CleanTech', 'EnterpriseSaaS', 'IndustrialAI', 'Semiconductors']);
  const semi = rows.find((r) => r.grp === 'Semiconductors')!;
  assert.equal(semi.d.n, 3);
  close(semi.d.mean, 16.333333);
  assert.equal(rows.reduce((s, r) => s + r.d.n, 0), 12, 'every data row counted once, no summary rows');
});

test('OLS recovers an exact line', () => {
  const r = computeOlsRegression([1, 2, 3, 4, 5], [3, 5, 7, 9, 11])!;
  close(r.beta, 2);
  close(r.alpha, 1);
  close(r.r2, 1);
});

test("Cohen's kappa matches the textbook value", () => {
  // po = 0.70, pe = 0.50, so kappa = 0.40
  close(computeCohensKappa(20, 5, 10, 15).kappa, 0.4);
});

test('GRIM flags impossible means and accepts possible ones', () => {
  assert.equal(checkGrim(20, 1, '3.47').consistent, false); // 69.4 is not a whole-number sum
  assert.equal(checkGrim(20, 1, '3.45').consistent, true); // 69 / 20
});
