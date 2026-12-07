import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkModelCitations } from '../../src/llm_citation_check';

const passages = [{ citekey: 'ye2022stochastic', page: 3, snippet: 'Spaced repetition intervals are scheduled by a stochastic shortest path algorithm.' }];

test('model sentences are checked against the passages they cite', () => {
  const r = checkModelCitations(
    'Intervals are scheduled with a stochastic shortest path algorithm [@ye2022stochastic, p.3]. ' +
      'This method doubles exam scores [@ye2022stochastic, p.3]. ' +
      'It is widely used [@smith2020fake, p.1]. ' +
      'Nobody cites this.',
    passages
  );
  assert.deepEqual(r.map((x) => x.status), ['supported', 'weak', 'unknown-source', 'no-citation']);
});

test('a citation to the right paper but the wrong page is not accepted', () => {
  const r = checkModelCitations('Intervals use a stochastic shortest path algorithm [@ye2022stochastic, p.9].', passages);
  assert.equal(r[0].status, 'unknown-source');
});

test('a sentence that negates its cited passage is not marked as matching', () => {
  const r = checkModelCitations('Intervals are not scheduled with a stochastic shortest path algorithm [@ye2022stochastic, p.3].', passages);
  assert.equal(r[0].status, 'weak');
});
