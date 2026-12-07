import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ABDC_EDITION_NOTE, FLAGSHIP_JOURNALS } from '../../src/journal_alerts';

// Spot checks against the ABDC Journal Quality List 2022.
test('ABDC tiers match the 2022 list for spot-checked journals', () => {
  const rank = (t: string) => FLAGSHIP_JOURNALS.find((j) => j.title === t)?.rank;
  assert.equal(rank('The Economic Journal'), 'ABDC A*');
  assert.equal(rank('Journal of Economic Perspectives'), 'ABDC A*');
  assert.equal(rank('British Journal of Management'), 'ABDC A'); // A* only from the 2025 list
  assert.equal(rank('Academy of Management Review'), 'ABDC A*');
  assert.match(ABDC_EDITION_NOTE, /2022/);
  assert.match(ABDC_EDITION_NOTE, /2025/);
});
