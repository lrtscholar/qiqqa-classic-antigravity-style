import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SEED_DOCUMENTS } from '../../src/data';
import { getOrBuildSyntheticPdfBytes } from '../../src/synthetic_pdf_core';

// Sample PDFs stand in for real papers; they must never put findings or claims in real authors' mouths.
test('sample PDFs contain no invented results or claims', () => {
  for (const doc of SEED_DOCUMENTS) {
    const text = new TextDecoder('latin1').decode(getOrBuildSyntheticPdfBytes(doc));
    for (const banned of [/demonstrated/i, /\bwe\b/i, /\bour\b/i, /consistent gains/i, /Recall@/i, /RMSE/, /outperform/i, /proposed method/i, /significantly/i, /\([^)]*\d%[^)]*\)/]) {
      assert.ok(!banned.test(text), `${doc.citekey}: ${banned}`);
    }
    assert.match(text, /not the published work/);
  }
});

test('seed abstracts are marked as summaries or fictional', async () => {
  const { SEED_SCREENING_POOL } = await import('../../src/data');
  for (const d of SEED_DOCUMENTS) {
    if (!d.abstract_text) continue;
    assert.match(d.abstract_text, /Summary written for this sample library|Sample reference/, d.citekey);
  }
  for (const r of SEED_SCREENING_POOL) assert.match(r.abstract_text, /^Fictional practice abstract/, r.id);
});
