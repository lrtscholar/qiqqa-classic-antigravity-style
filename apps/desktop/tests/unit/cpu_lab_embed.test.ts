import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computePaperMatryoshkaEmbedding,
  dotCosine,
  formatEmbeddingGemmaTaskPrefix,
  tokenizeContentWords,
} from '../../src/cpu_lab_embed';

test('tokenizeContentWords drops stopwords and splits hyphenated words into extra stems', () => {
  const { rawTokens, stems } = tokenizeContentWords('The trust-repair process, in teams!');
  assert.ok(!rawTokens.includes('the'));
  assert.ok(rawTokens.includes('trust-repair'));
  assert.ok(stems.length > rawTokens.length, 'hyphen parts add stems');
});

test('embeddings are deterministic, unit length and truncate to the requested dimension', () => {
  const a = computePaperMatryoshkaEmbedding('psychological contract breach and employee voice', 256);
  const b = computePaperMatryoshkaEmbedding('psychological contract breach and employee voice', 256);
  assert.equal(a.length, 256);
  assert.deepEqual(Array.from(a), Array.from(b));
  const norm = Math.sqrt(a.reduce((s, x) => s + x * x, 0));
  assert.ok(Math.abs(norm - 1) < 1e-4, `norm ${norm}`);
  assert.equal(computePaperMatryoshkaEmbedding('x y z', 128).length, 128);
});

test('related texts score higher than unrelated texts', () => {
  const q = computePaperMatryoshkaEmbedding('trust repair after violations in organizations', 512);
  const near = computePaperMatryoshkaEmbedding('repairing organizational trust after a violation', 512);
  const far = computePaperMatryoshkaEmbedding('protein folding kinetics in yeast cells', 512);
  assert.ok(dotCosine(q, near) > dotCosine(q, far));
});

test('dotCosine clamps to [0, 1] and ignores non-finite sums', () => {
  assert.equal(dotCosine(new Float32Array([1, 0]), new Float32Array([-1, 0])), 0);
  assert.equal(dotCosine(new Float32Array([2]), new Float32Array([2])), 1);
  assert.equal(dotCosine(new Float32Array([Number.NaN]), new Float32Array([1])), 0);
});

test('task prefixes follow the EmbeddingGemma prompt format', () => {
  assert.equal(formatEmbeddingGemmaTaskPrefix('qa'), 'task: question answering | query: ');
  assert.equal(formatEmbeddingGemmaTaskPrefix('fact_check'), 'task: fact verification | query: ');
});
