import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { isStoredDoc, mergeRestoredDocs, toStoredDoc } from '../../src/browser_library_store';
import { bookmarkletSource, CAPTURE_PREFIX, parseCaptureHash } from '../../src/web_capture';
import { recordSearchQuery, WEB_SEARCH_SITES } from '../../src/web_search_links';

function doc(id: string, extra: Partial<DocRecord> = {}): DocRecord {
  return {
    id,
    doc_kind: 'pdf',
    title: `Title ${id}`,
    authors_display: '',
    year: null,
    venue: '',
    reading_stage: 'Unread',
    rating: 0,
    is_favourite: false,
    page_or_spine_cnt: 1,
    citekey: id,
    doi: null,
    tags: [],
    auto_tags: [],
    abstract_text: '',
    excerpt_html: '',
    portals: [],
    ...extra,
  };
}

test('stored records drop PDF bytes and remember that the PDF is stored', () => {
  const d = doc('a', { localPdfBytes: new Uint8Array([37, 80, 68, 70]) });
  const s = toStoredDoc(d, true);
  assert.equal('localPdfBytes' in s, false);
  assert.equal(s.browserStoredPdf, true);
  assert.equal(toStoredDoc(doc('b'), false).browserStoredPdf, false);
  assert.ok(isStoredDoc(s));
  assert.equal(isStoredDoc({ id: 'x' }), false);
  assert.equal(isStoredDoc(null), false);
});

test('restored records come first and never duplicate one already open', () => {
  const merged = mergeRestoredDocs([doc('seed-1'), doc('a', { title: 'in memory' })], [doc('a', { title: 'stored' }), doc('b')]);
  assert.deepEqual(merged.map((d) => d.id), ['b', 'seed-1', 'a']);
  assert.equal(merged.find((d) => d.id === 'a')!.title, 'in memory');
});

test('bookmarklet captures parse safely and refuse junk', () => {
  const payload = { t: '  Dynamic   capabilities ', a: ['Teece, David J.', 7], y: '1997/08/01', v: 'Strategic Management Journal', d: 'https://doi.org/10.1002/(SICI)1097-0266(199708)18:7<509::AID-SMJ882>3.0.CO;2-Z', u: 'https://example.org/article', p: 'javascript:alert(1)', ab: 'x'.repeat(9000) };
  const c = parseCaptureHash(CAPTURE_PREFIX + encodeURIComponent(JSON.stringify(payload)))!;
  assert.equal(c.title, 'Dynamic capabilities');
  assert.deepEqual(c.authors, ['Teece, David J.']);
  assert.equal(c.year, 1997);
  assert.ok(c.doi.startsWith('10.1002/'));
  assert.equal(c.pdfUrl, '', 'script URLs are dropped');
  assert.equal(c.abstract.length, 4000);
  assert.equal(parseCaptureHash('#other'), null);
  assert.equal(parseCaptureHash(`${CAPTURE_PREFIX}%7Bbad`), null);
  assert.equal(parseCaptureHash(CAPTURE_PREFIX + encodeURIComponent('{"t":""}')), null);
  assert.equal(parseCaptureHash(CAPTURE_PREFIX + encodeURIComponent('{"t":"X","d":"not-a-doi"}'))!.doi, '');
});

test('bookmarklet source is valid JavaScript aimed at this app', () => {
  const src = bookmarkletSource('https://folio.example/app/#old');
  assert.doesNotThrow(() => new Function(src));
  assert.ok(src.includes('"https://folio.example/app/"'));
  assert.ok(!src.includes('#old'));
});

test('web search links encode the query and include Google Scholar', () => {
  const scholar = WEB_SEARCH_SITES.find((s) => s.id === 'scholar')!;
  assert.equal(scholar.url('a&b "c"'), 'https://scholar.google.com/scholar?q=a%26b%20%22c%22');
  assert.equal(recordSearchQuery('Absorptive "capacity"', 'Cohen, Wesley; Levinthal, Daniel'), '"Absorptive capacity" Cohen');
  assert.equal(recordSearchQuery('', 'x'), '');
});

test('a save from one tab deletes only records that tab knew', async () => {
  const { idsDeletedByThisTab } = await import('../../src/browser_library_store');
  // This tab loaded a, b, c and the user deleted b. Another tab meanwhile added d, which this tab never saw.
  const known = new Set(['a', 'b', 'c']);
  const current = new Set(['a', 'c']);
  assert.deepEqual(idsDeletedByThisTab(known, current), ['b']);
  // A record added elsewhere is not in `known`, so it is never in the delete list.
  assert.ok(!idsDeletedByThisTab(known, current).includes('d'));
  // Nothing known yet (the library is still loading): nothing can be deleted.
  assert.deepEqual(idsDeletedByThisTab(new Set(), current), []);
});

test('the bookmarklet survives a page address holding a stray "%"', () => {
  const src = bookmarkletSource('https://folio.example/app/');
  assert.ok(src.includes('const dc=s=>{try{return decodeURIComponent(s)}catch(e){return s}}'));
  assert.ok(!/decodeURIComponent\(location/.test(src));
});
