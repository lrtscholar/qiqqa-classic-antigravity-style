import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bibliographyHtmlDocument, bibliographyRtf, stripTags } from '../../src/csl_render.ts';

test('stripTags turns renderer HTML into plain text', () => {
  assert.equal(stripTags('<i>Nature</i> &amp; <span class="csl-sc">Co</span> &lt;x&gt;'), 'Nature & Co <x>');
});

test('bibliographyRtf maps formatting and escapes RTF specials and non-ASCII', () => {
  const rtf = bibliographyRtf([{ html: 'Müller, A. <i>Trust {and} \\ teams</i>. <span class="csl-sc">Pub</span>', text: '' }], true);
  assert.ok(rtf.startsWith('{\\rtf1'));
  assert.ok(rtf.includes('M\\u252?ller'));
  assert.ok(rtf.includes('\\i Trust \\{and\\} \\\\ teams\\i0 '));
  assert.ok(rtf.includes('\\scaps Pub\\scaps0 '));
  assert.ok(rtf.includes('\\fi-720\\li720'));
  assert.ok(rtf.trimEnd().endsWith('}'));
});

test('bibliographyHtmlDocument escapes the title and keeps rendered entries', () => {
  const doc = bibliographyHtmlDocument('<Refs>', [{ html: '<i>A</i>', text: 'A' }], false);
  assert.ok(doc.includes('<title>&lt;Refs&gt;</title>'));
  assert.ok(doc.includes('<div class="csl-entry"><i>A</i></div>'));
  assert.ok(!doc.includes('text-indent'));
});
