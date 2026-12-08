import assert from 'node:assert/strict';
import { test } from 'node:test';
import { syncWaitNote } from '../../src/sync_status_text';

test('sync wait note: nothing, one device, several devices, skipped changes', () => {
  assert.equal(syncWaitNote(0, 0), '');
  assert.equal(syncWaitNote(1, 0), "; some changes from another device wait for a paper that hasn't synced here yet and will apply when it arrives");
  assert.match(syncWaitNote(3, 0), /from 3 other devices wait/);
  assert.equal(syncWaitNote(0, 1), '; 1 change for a paper that never arrived was skipped');
  assert.equal(syncWaitNote(0, 4), '; 4 changes for a paper that never arrived were skipped');
  assert.match(syncWaitNote(2, 1), /^; some changes from 2 other devices .*; 1 change .* was skipped$/);
});
