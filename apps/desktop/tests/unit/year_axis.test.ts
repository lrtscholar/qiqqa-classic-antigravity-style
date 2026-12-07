import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildYearAxis } from '../../src/year_axis';

test('distinct years get equal steps, so one old paper does not crowd the rest', () => {
  const axis = buildYearAxis([2001, 2019, 2021, 2022, 2022, 2025]);
  assert.deepEqual(axis.years, [2001, 2019, 2021, 2022, 2025]);
  assert.equal(axis.position(2001), 0);
  assert.equal(axis.position(2019), 0.25);
  assert.equal(axis.position(2025), 1);
  // A year between two known years sits between them.
  assert.ok(axis.position(2020) > 0.25 && axis.position(2020) < 0.5);
});

test('one year or none centres the papers; ticks keep both ends', () => {
  assert.equal(buildYearAxis([2020, 2020]).position(2020), 0.5);
  assert.equal(buildYearAxis([null, undefined]).position(null), 0.5);
  const many = buildYearAxis(Array.from({ length: 30 }, (_, i) => 1990 + i));
  const ticks = many.ticks(7);
  assert.equal(ticks[0], 1990);
  assert.equal(ticks[ticks.length - 1], 2019);
  assert.ok(ticks.length <= 7);
});
