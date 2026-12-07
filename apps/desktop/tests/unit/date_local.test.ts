import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localYmd, localYmdHm } from '../../src/date_local';

test('local date stamps use the local calendar day and clock, not UTC', () => {
  const d = new Date(2026, 11, 31, 23, 45); // 31 Dec 2026, 23:45 local time
  assert.equal(localYmd(d), '2026-12-31');
  assert.equal(localYmdHm(d), '2026-12-31 23:45');
  assert.equal(localYmd(new Date(2027, 0, 1, 0, 5)), '2027-01-01');
});
