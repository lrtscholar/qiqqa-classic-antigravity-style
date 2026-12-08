import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffTypedAnswer, expectedAnswerText, typedAnswerIsCorrect } from '../../src/knowledge_type_answer';

test('expected answer is the plain first line of the back', () => {
  assert.equal(expectedAnswerText('**Transaction costs**\nWilliamson (1985)'), 'Transaction costs');
  assert.equal(expectedAnswerText('<b>bounded</b>  rationality'), 'bounded rationality');
  assert.equal(expectedAnswerText('- `LATE`'), 'LATE');
});

test('typed answers compare case- and space-insensitively', () => {
  assert.ok(typedAnswerIsCorrect('  transaction   COSTS ', 'Transaction costs'));
  assert.ok(!typedAnswerIsCorrect('transaction cost', 'Transaction costs'));
});

test('diff marks matching, wrong and missing characters', () => {
  const parts = diffTypedAnswer('agensy', 'agency');
  assert.deepEqual(parts, [
    { kind: 'ok', text: 'agen' },
    { kind: 'wrong', text: 's' },
    { kind: 'missing', text: 'c' },
    { kind: 'ok', text: 'y' },
  ]);
  assert.deepEqual(diffTypedAnswer('', 'abc'), [{ kind: 'missing', text: 'abc' }]);
  assert.equal(diffTypedAnswer('ABC', 'abc').map((p) => p.text).join(''), 'abc', 'shows the answer casing');
});
