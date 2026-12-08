import assert from 'node:assert/strict';
import { test } from 'node:test';
import { docKindLabel, formatPomoClock, renderLibraryStageChartHtml } from '../../src/qiqqa_start_format';
import type { DocRecord } from '../../src/bridge';

test('document kinds get reader-facing labels, never raw storage values', () => {
  assert.equal(docKindLabel('pdf'), 'PDF');
  assert.equal(docKindLabel('epub3'), 'EPUB');
  assert.equal(docKindLabel('epub2'), 'EPUB');
  assert.equal(docKindLabel('vanilla_reference'), 'Reference only');
});

test('Focus Sprint clock is zero-padded mm:ss and never negative', () => {
  assert.equal(formatPomoClock(25 * 60), '25:00');
  assert.equal(formatPomoClock(61), '01:01');
  assert.equal(formatPomoClock(0), '00:00');
  assert.equal(formatPomoClock(-30), '00:00');
  assert.equal(formatPomoClock(100 * 60 + 5), '100:05');
});

test('library stage chart counts each reading stage and escapes stage names', () => {
  const docs = [
    { reading_stage: 'Skimmed' },
    { reading_stage: 'Skimmed' },
    { reading_stage: '' },
    { reading_stage: '<b>Odd</b>' },
  ] as unknown as DocRecord[];
  const html = renderLibraryStageChartHtml(docs);
  assert.match(html, /Skimmed/);
  assert.match(html, /Unread/);
  assert.ok(!html.includes('<b>Odd</b>'), 'stage names must be escaped');
  assert.match(html, /&lt;b&gt;Odd&lt;\/b&gt;/);
});
