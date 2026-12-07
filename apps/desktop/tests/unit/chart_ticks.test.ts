import assert from 'node:assert/strict';
import { test } from 'node:test';
import { niceTicks, tickDecimals } from '../../src/chart_ticks';

test('axis ticks are round numbers inside the range', () => {
  assert.deepEqual(niceTicks(2.7, 5.9), [3, 4, 5]);
  assert.deepEqual(niceTicks(0.31, 0.61), [0.4, 0.5, 0.6]);
  assert.deepEqual(niceTicks(-0.62, 1.31), [-0.5, 0, 0.5, 1]);
  assert.deepEqual(niceTicks(0, 100), [0, 20, 40, 60, 80, 100]);
  assert.equal(tickDecimals([3, 3.5, 4]), 1);
  assert.equal(tickDecimals([0, 20, 40]), 0);
});
