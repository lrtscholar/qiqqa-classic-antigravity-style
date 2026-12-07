import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spreadsheetTTest } from '../../src/academic_office_and_stats_lab';

// Reference p-values from SciPy 1.x (scipy.stats.ttest_ind / ttest_rel).
const close = (a: number | null, b: number, tol = 2e-4) => assert.ok(a !== null && Math.abs(a - b) < tol, `${a} ≉ ${b}`);
const a = [1, 2, 3, 4, 5];
const b = [2, 4, 6, 9];

test('T.TEST type 3 (Welch), two-tailed', () => close(spreadsheetTTest(a, b, 2, 3), 0.2397195));
test('T.TEST type 2 (equal variance), two-tailed', () => close(spreadsheetTTest(a, b, 2, 2), 0.1866438));
test('T.TEST type 2, one-tailed halves the p-value', () => close(spreadsheetTTest(a, b, 1, 2), 0.0933219));
test('T.TEST type 1 (paired), two-tailed', () => close(spreadsheetTTest([1, 2, 3, 4], b, 2, 1), 0.0485669));
test('T.TEST rejects bad tails, bad type and unequal paired lengths', () => {
  assert.equal(spreadsheetTTest(a, b, 3, 2), null);
  assert.equal(spreadsheetTTest(a, b, 2, 4), null);
  assert.equal(spreadsheetTTest(a, b, 2, 1), null);
});
