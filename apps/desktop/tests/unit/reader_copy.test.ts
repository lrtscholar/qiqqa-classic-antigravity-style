import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { clipCitationLabel } from '../../src/reader_clip_events';
import { makeReaderClip, quoteWithCitation } from '../../src/reader_copy';

const doc = { id: 'paper', authors_display: 'Smith, Jane; Jones, Alan', year: 2020, citekey: 'smith2020' } as DocRecord;

test('Copy with Citation and its confirmation include both ends of a PDF selection', () => {
  const clip = makeReaderClip(doc, false, 'First result. Second finding.', 1, 'quote', { pageEnd: 2 });
  assert.equal(quoteWithCitation(clip), '“First result. Second finding.” (Smith & Jones, 2020, pp. 1–2) [@smith2020]');
  assert.equal(clipCitationLabel(clip), 'Smith & Jones, 2020, pp. 1–2');
  for (const pageEnd of [undefined, 0, 1, 1.5, Infinity]) {
    assert.equal(clipCitationLabel({ ...clip, pageEnd }), 'Smith & Jones, 2020, p. 1');
  }
});

test('Copy with Citation labels an EPUB selection by chapter', () => {
  const clip = makeReaderClip(doc, true, 'A passage', 3, 'quote');
  assert.equal(quoteWithCitation(clip), '“A passage” (Smith & Jones, 2020, ch. 3) [@smith2020]');
});
