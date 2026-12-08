import test from 'node:test';
import assert from 'node:assert/strict';
import { newId } from '../../src/new_id.ts';

test('newId gives distinct ids in a tight loop', () => {
  const ids = new Set(Array.from({ length: 5000 }, () => newId('hl')));
  assert.equal(ids.size, 5000);
  for (const id of ids) assert.match(id, /^hl-[0-9a-f-]{32,36}$/);
});

test('newId keeps a custom separator', () => {
  assert.match(newId('wp', '_'), /^wp_[0-9a-f-]{32,36}$/);
});
