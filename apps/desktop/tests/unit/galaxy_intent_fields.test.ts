import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edgeIntentFields, type PendingSuggestion } from '../../src/galaxy_view_intent';

const pending: PendingSuggestion = {
  srcDocId: 'a',
  dstDocId: 'b',
  relation: 'supports',
  suggestion: { intent: 'supporting', sentences: 1, supporting: 1, contrasting: 0, evidence: 'Consistent with B (2001), …', cues: ['consistent with'], mixed: false },
};

test('a link keeps "suggested" only when the user kept the suggested type for the same papers', () => {
  assert.deepEqual(edgeIntentFields(pending, 'a', 'b', 'supports'), { intentSource: 'suggested', evidence: 'Consistent with B (2001), …' });
  assert.deepEqual(edgeIntentFields(pending, 'a', 'b', 'contrasts'), { intentSource: 'user', evidence: 'Consistent with B (2001), …' });
  assert.deepEqual(edgeIntentFields(pending, 'a', 'c', 'supports'), {});
  assert.deepEqual(edgeIntentFields(null, 'a', 'b', 'supports'), {});
});
