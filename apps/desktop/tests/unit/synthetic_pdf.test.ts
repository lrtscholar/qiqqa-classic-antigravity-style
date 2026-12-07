import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SEED_DOCUMENTS } from '../../src/data';
import { getOrBuildSyntheticPdfBytes } from '../../src/synthetic_pdf_core';

// Sample PDFs stand in for real papers; they must never put findings or claims in real authors' mouths.
test('sample PDFs contain no invented results or claims', () => {
  for (const doc of SEED_DOCUMENTS) {
    const text = new TextDecoder('latin1').decode(getOrBuildSyntheticPdfBytes(doc));
    for (const banned of [/demonstrated/i, /we evaluate/i, /consistent gains/i, /Recall@/i, /RMSE/, /outperform/i, /proposed method/i]) {
      assert.ok(!banned.test(text), `${doc.citekey}: ${banned}`);
    }
    assert.match(text, /not the published work/);
  }
});
