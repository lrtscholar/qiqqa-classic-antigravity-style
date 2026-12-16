import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidenceMap, mapCell, mapQuestion, matrixRows, rowMatches } from '../../src/research_map_core.ts';
import type { Evidence, Stance } from '../../src/research_project.ts';
import { bundleMatches, parseBundle, shareBundle } from '../../src/bundle_archive.ts';
import type { DocRecord } from '../../src/bridge.ts';
import { isChapterSource } from '../../src/source_metadata.ts';
import { writingLocation, writingLocator } from '../../src/research_writing_core.ts';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra.ts';

function entry(docId: string, claim: string, stance: Stance, checked = true) {
  return { docId, claim, title: 'Title ' + docId, stance, checked } as Evidence;
}

test('one paper can play different roles in one claim without looking like two independent studies', () => {
  const mixed = [entry('a', 'Claim', 'supports'), entry('a', ' Claim ', 'challenges', false)];
  const { rows, paperIds, unassigned } = evidenceMap([...mixed, entry('d', ' ', 'method')], ['a', 'b', 'c']);
  assert.deepEqual(paperIds, ['a', 'b', 'c']);
  assert.equal(rows.length, 1);
  assert.equal(unassigned.length, 1);
  const row = rows[0];
  assert.equal(row.byPaper.size, 1);
  assert.deepEqual(row.byPaper.get('a'), mixed);
  for (const lens of ['all', 'single', 'opposing', 'unverified'] as const) assert.ok(rowMatches(row, lens));
  assert.equal(rowMatches(row, 'noChallenge'), false);
  assert.match(mapQuestion(row), /other source/);
  assert.deepEqual(mapCell(mixed), {
    total: 2, checked: 1, kind: 'mixed', label: 'Supports 1, Challenges 1. 1 of 2 checked', short: '≡',
  });
  assert.equal(mapCell([]).kind, 'empty');
});

test('source roles count user classifications, distinguish context from disagreement and preserve missing titles', () => {
  const { rows, paperIds, sourceTitles } = evidenceMap([
    entry('lost', '=Risk', 'context'), entry('b', '=Risk', 'method'), entry('c', 'Second', 'supports'),
    entry('b', 'Second', 'challenges'), entry('b', 'Second', 'challenges'),
  ], ['c', 'b', 'd']);
  assert.deepEqual(paperIds, ['lost', 'b', 'c', 'd']);
  assert.equal(sourceTitles.get('lost'), 'Title lost');
  assert.equal(rowMatches(rows[0], 'opposing'), false);
  assert.equal(rowMatches(rows[0], 'noChallenge'), true);
  assert.equal(rowMatches(rows[1], 'unverified'), false);
  assert.match(mapQuestion(rows[1]), /methods, samples/);
  const table = matrixRows(rows, paperIds, (id) => '@' + id);
  assert.equal(table[0][2], '1. @lost');
  assert.equal(table[1][0], "'=Risk");
  assert.equal(table[1][1], '2');
  assert.equal(table[1][2], 'Context 1. 1 of 1 checked');
  assert.equal(table[2][1], '2');
  assert.equal(table[2][3], 'Challenges 2. 2 of 2 checked');
  assert.equal(table[2][5], 'No entries');
});

test('wide maps remain sparse and export only the selected display page', () => {
  const paperIds = Array.from({ length: 10_000 }, (_, i) => String(i));
  const map = evidenceMap(paperIds.map((id) => entry(id, `Topic ${id}`, 'supports')), paperIds);
  assert.equal(map.rows.length, 10_000);
  assert.equal(map.rows.reduce((sum, row) => sum + row.byPaper.size, 0), 10_000);
  const subset = matrixRows(map.rows.slice(0, 7), paperIds.slice(0, 5), (id) => id);
  assert.equal(subset.length, 8);
  assert.equal(subset[0].length, 7);
});

test('shareable archives never contain passwords, watch paths, PDFs, inactive documents or built-in samples', () => {
  const doc = { id: 'a', title: 'A study', doc_kind: 'pdf', browserStoredPdf: true, localPdfBytes: new Uint8Array([4, 5]) } as DocRecord;
  const lib = { id: 'l', title: 'Research', watch_folders: [{ path: 'private-path' }] };
  const extra = { comments: 'Reading note', pdfPassword: 'Secret', primaryFileName: 'private.pdf' } as DocExtraUserMeta;
  const bundle = shareBundle(lib, [doc, { ...doc, id: 'doc-fsrs' }], {
    a: extra, b: { comments: 'Other library' } as DocExtraUserMeta,
  });
  const raw = JSON.stringify(bundle);
  assert.doesNotMatch(raw, /Secret|private|Other library|localPdfBytes|browserStoredPdf|doc-fsrs/);
  assert.equal(extra.pdfPassword, 'Secret');
  assert.equal(bundle.docs.length, 1);
  const copy = parseBundle(JSON.parse(raw), 'Snapshot');
  assert.equal(copy.docs[0].doc_kind, 'vanilla');
  assert.equal(copy.extras.a.comments, 'Reading note');
});

test('opened and unopened books share the same reference and chapter locations without a copy of the work', () => {
  const doc = {
    id: 'book', title: 'Analytical frameworks', doc_kind: 'epub_reflow', page_or_spine_cnt: 8,
    content_blake3: 'sensitive', abstract_text: 'Stored in local BLAKE3 CAS and indexed in Tantivy BM25F + SQLite WAL.',
    csl: { type: 'book', title: 'Analytical frameworks', author: [{ family: 'Lo', given: 'J', custom: 'sensitive' }],
      file: 'sensitive', issued: { 'date-parts': [[2025]], attachment: 'sensitive' }, URL: 'file:///sensitive' },
  } as unknown as DocRecord;
  const extra = {
    rawBibtexOverride: 'sensitive', lastEvent: 'sensitive', pdfPassword: 'sensitive',
    highlights: [{ page: 3, id: 'important', text: 'Retained passage', screenshot: 'sensitive' }],
    boxAnnotations: [{ page: 4, id: 'box', text: 'Annotation', imageDataUrl: 'sensitive' }],
    ocrPages: { '1': { text: 'sensitive' } }, deepOcrPages: { '1': { markdown: 'sensitive' } },
  } as unknown as DocExtraUserMeta;
  const library = { id: 'l', title: 'Studies' };
  const cold = shareBundle(library, [doc], { book: extra });
  const hot = shareBundle(library, [{ ...doc, epubChapters: [
    { spine_index: 0, title: 'Chapter', cfi_prefix: '', href: 'private', plain_text: 'sensitive' },
  ], excerpt_html: 'private' }], { book: extra });
  assert.deepEqual(hot.docs, cold.docs);
  assert.doesNotMatch(JSON.stringify(hot), /sensitive|private|BLAKE3|epubChapters|ocrPages|deepOcrPages/);
  const restored = parseBundle(cold, 'Archive');
  assert.equal(restored.docs[0].doc_kind, 'vanilla');
  assert.ok(isChapterSource(restored.docs[0]));
  assert.equal(restored.extras.book.highlights?.[0].text, 'Retained passage');
  assert.equal(restored.extras.book.boxAnnotations[0].text, 'Annotation');
  assert.deepEqual(restored.docs[0].csl?.author, [{ family: 'Lo', given: 'J' }]);
  assert.deepEqual(restored.docs[0].csl?.issued, { 'date-parts': [[2025]] });
  assert.equal(writingLocation(restored.docs[0], 3), 'ch. 3');
  assert.equal(writingLocator(' (ch. 3)', restored.docs[0])?.page, 3);
  const onward = parseBundle(shareBundle(library, restored.docs, restored.extras), 'Forwarded');
  assert.ok(isChapterSource(onward.docs[0]));
  assert.ok(!isChapterSource({ doc_kind: 'pdf', referenceUnit: 'chapter' }));
});

test('archive imports are isolated from desktop files and control keys, and search sees notes and passages', () => {
  const doc = {
    id: 'a', title: 'First document', authors_display: 'Chen', doc_kind: 'pdf',
    content_blake3: 'untrusted', excerpt_html: '<script>untrusted</script>', tags: ['First', 1, null],
  };
  const extras = { a: { highlights: [{ id: 'h1', page: 3, text: 'Written passage', color: 'untrusted' }],
    pdfPassword: 'untrusted', comments: 'Desk', boxAnnotations: [{ id: 'b1', page: 2, text: 'Counterexample' }] } };
  const bundle = parseBundle({ docs: [doc], docExtras: extras }, 'Local file');
  assert.doesNotMatch(JSON.stringify(bundle), /untrusted/);
  assert.deepEqual(bundle.docs[0].tags, ['First']);
  assert.equal(bundleMatches(bundle, 'Chen desk passage counterexample').length, 1);
  assert.equal(bundleMatches(bundle, 'missing').length, 0);
  assert.throws(() => parseBundle({ docs: [doc, doc] }, 'Test'), /repeats/);
  for (const id of ['__proto__', 'constructor', '', null]) {
    assert.throws(() => parseBundle({ docs: [{ ...doc, id }] }, 'Test'), /unreadable/);
  }
  assert.throws(() => parseBundle({ format: 'other', docs: [] }, 'Test'), /bundle library/);
});
