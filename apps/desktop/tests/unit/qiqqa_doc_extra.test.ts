import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { ensureDocExtraNormalized, formatDocBibtex, type DocExtraUserMeta } from '../../src/qiqqa_doc_extra';
import { getQiqqaTopicColour, hexToRgba } from '../../src/qiqqa_widgets_core';

const doc = (over: Partial<DocRecord> = {}) =>
  ({ citekey: 'smith2020', title: 'A Title', authors_display: 'Smith, J.', year: 2020, venue: 'AMR', doi: '', ...over }) as unknown as DocRecord;

test('ensureDocExtraNormalized fills every missing collection without replacing existing data', () => {
  const ex = { highlights: [{ id: 'h1' }] } as unknown as DocExtraUserMeta;
  const out = ensureDocExtraNormalized(ex);
  assert.equal(out, ex, 'normalises in place');
  assert.deepEqual(out.boxAnnotations, []);
  assert.deepEqual(out.customBibFields, []);
  assert.deepEqual(out.inkStrokes, {});
  assert.deepEqual(out.ocrPages, {});
  assert.equal(out.highlights?.length, 1);
});

test('formatDocBibtex builds an article entry with optional fields and custom fields', () => {
  const extra = { volume: '45', pages: '1-20', customBibFields: [{ key: 'note field', value: ' x ' }, { key: ' ', value: 'skip' }] } as unknown as DocExtraUserMeta;
  const bib = formatDocBibtex(doc({ doi: '10.1/abc' }), extra);
  assert.equal(
    bib,
    [
      '@article{smith2020,',
      '  title = {A Title},',
      '  author = {Smith, J.},',
      '  year = {2020},',
      '  journal = {AMR},',
      '  volume = {45},',
      '  pages = {1-20},',
      '  doi = {10.1/abc},',
      '  note_field = {x},',
      '}',
    ].join('\n')
  );
});

test('formatDocBibtex uses booktitle for proceedings, honours a raw override, and is empty without key or title', () => {
  assert.match(formatDocBibtex(doc(), { bibType: 'inproceedings' } as unknown as DocExtraUserMeta), /booktitle = \{AMR\}/);
  assert.equal(formatDocBibtex(doc(), { rawBibtexOverride: '@misc{x}' } as unknown as DocExtraUserMeta), '@misc{x}');
  assert.equal(formatDocBibtex(doc({ citekey: '', title: '' }), {} as DocExtraUserMeta), '');
  assert.match(formatDocBibtex(doc({ citekey: '' }), {} as DocExtraUserMeta), /^@article\{unknown,/);
});

test('hexToRgba converts 6-digit hex (non-zero channels) and falls back to sky blue for malformed input', () => {
  assert.equal(hexToRgba('#ff8010', 0.5), 'rgba(255, 128, 16, 0.5)');
  assert.equal(hexToRgba('abc', 1), 'rgba(56, 189, 248, 1)');
});

test('topic colours are valid hex and distinct across a palette', () => {
  const cols = Array.from({ length: 8 }, (_, i) => getQiqqaTopicColour(i, 8));
  for (const c of cols) assert.match(c, /^#[0-9a-f]{6}$/);
  assert.equal(new Set(cols).size, cols.length);
  assert.match(getQiqqaTopicColour(0, 0), /^#[0-9a-f]{6}$/, 'zero topics still yields a colour');
});
