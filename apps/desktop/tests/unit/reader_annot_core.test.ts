import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra.ts';
import type { DocRecord, NativeDocDetailPayload } from '../../src/bridge.ts';
import {
  addUserOutlineEntry,
  annotationDeepLink,
  annotationFacets,
  annotationsToNoteMarkdown,
  collectReaderAnnotations,
  countOutline,
  deleteAnnotationsByKey,
  emptyAnnotFilter,
  filterOutline,
  filterReaderAnnotations,
  indentUserOutlineEntry,
  normalizeUserOutline,
  removeUserOutlineEntry,
  toggleFacet,
  updateUserOutlineEntry,
  userOutlineTree,
  type OutlineNode,
} from '../../src/reader_annot_core.ts';
import { buildResearchSnapshot, parseProvenanceUrl } from '../../src/research_bus_core.ts';
import { epubHighlightRuns } from '../../src/epub_reader.ts';
import {
  canRetryHighlight, changeMarginNotes, mergeReportHighlights, nativeMarginNotes, readerHighlightRef, receiptRevision,
  stageAnnotationChange, updatedHighlightRefs,
} from '../../src/reader_annotation_changes.ts';

function sampleExtra(): DocExtraUserMeta {
  return {
    bibType: 'article', volume: '', number: '', pages: '', publisher: '', comments: '', colour: '',
    dateAdded: '', dateLastRead: '', dateLastCited: '',
    highlights: [
      { id: 'h1', page: 2, rects: [{ left: 0.1, top: 0.5, width: 0.3, height: 0.02 }], color: '#FFD400', semanticLabel: 'Key', text: 'Trust is a résumé of expectations', comment: 'central claim', tags: ['trust'], createdAt: '2026-01-01' },
      { id: 'h2', page: 1, rects: [{ left: 0.1, top: 0.2, width: 0.3, height: 0.02 }], color: '#2ea8e5', semanticLabel: 'Method', text: 'We ran a survey', comment: '', tags: ['method', 'trust'], createdAt: '', style: 'underline' },
      { id: 'e1', page: 3, cfi: '/6/2!', rects: [], color: '#ffd400', semanticLabel: '', text: 'epub', comment: '', tags: [], createdAt: '' },
    ],
    boxAnnotations: [{ id: 'b1', page: 1, left: 0.5, top: 0.6, width: 0.2, height: 0.1, color: '#5fb236', text: 'Figure 2 is key', tags: [] }],
    inkStrokes: { 2: [{ color: '#dc2626', width: 2, points: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.15 }] }, { color: '#000', points: [{ x: 0.3, y: 0.3 }] }] },
  };
}

test('EPUB ranges resolve the measured repeated phrase and all paragraphs of a selection', () => {
  const paragraphs = ['Early: same phrase was rejected.', 'Later: same phrase was accepted.', 'This is a new paragraph.'];
  const resolve = (text: string, cfi?: string) => epubHighlightRuns(paragraphs, 2, '/6/6!', { page: 3, text, cfi });
  assert.deepEqual(resolve('same phrase', 'epubcfi(/6/6!/4/4,/1:7,/1:18)'), [{ paragraph: 1, start: 7, end: 18 }]);
  assert.deepEqual(resolve('accepted. This is a', 'epubcfi(/6/6!/4,/4/1:23,/6/1:9)'), [
    { paragraph: 1, start: 23, end: 32 }, { paragraph: 2, start: 0, end: 9 },
  ]);
  assert.deepEqual(resolve('same phrase'), []);
  assert.deepEqual(resolve('accepted.'), [{ paragraph: 1, start: 23, end: 32 }]);
  assert.deepEqual(resolve('accepted.', 'epubcfi(/6/6!/4/2,/1:23,/1:32)'), []);
  assert.deepEqual(resolve('accepted.', 'epubcfi(/6/2!/4/4,/1:23,/1:32)'), []);
  assert.deepEqual(resolve('accepted.', 'epubcfi(/6/6!/4/4,/1:23,/1:500)'), []);
  assert.deepEqual(epubHighlightRuns(['aaaa'], 0, '', { page: 1, text: 'aa' }), []);
});

test('retry is scoped to rejected marks on the original file and research receives only confirmed annotations', () => {
  const mark = sampleExtra().highlights![0];
  mark.nativeDraft = { status: 'failed', libraryId: 'library', docId: 'book', contentBlake3: 'a' };
  const eligible = (library = 'library', doc = 'book', hash = 'a') => canRetryHighlight(mark, library, doc, hash);
  const snapshot = () => buildResearchSnapshot([{ id: 'book', citekey: 'study', tags: [], reading_stage: 'Unread' }],
    () => ({ highlights: [mark] })).book.highlights;
  assert.deepEqual(snapshot(), {});
  assert.equal(eligible(), true);
  assert.equal(eligible('other'), false);
  assert.equal(eligible('library', 'other'), false);
  assert.equal(eligible('library', 'book', 'replacement'), false);
  mark.nativeDraft.status = 'pending';
  assert.equal(eligible(), false);
  mark.nativeDraft.status = 'unknown';
  assert.equal(eligible(), false);
  mark.nativeDraft.status = 'failed';
  mark.nativeAnnotation = { id: 'saved', anchor_id: 'a', modified_at_ms: 1 };
  assert.equal(eligible(), false);
  delete mark.nativeDraft;
  assert.equal(snapshot().h1.text, mark.text);
});

const reportDoc = { id: 'paper', doc_kind: 'pdf', content_blake3: 'a'.repeat(64) } as DocRecord;
function nativeRow(id: string): NativeDocDetailPayload['annotations'][number] {
  return [
    { id, library_id: 'lib', anchor_id: 'anchor-' + id, modified_at_ms: 3,
      tags: ['peer'], body_md: 'Synced note', color_argb: 0xffee7722 },
    { id: 'anchor-' + id, library_id: 'lib', target_id: 'paper', quote: { exact: 'Same passage' },
      locator: { kind: 'pdf_region', page: 5, content_blake3: reportDoc.content_blake3 } },
  ];
}

test('report merges matching native IDs, preserving equal quotes, Reader details and differing comments', () => {
  const local = sampleExtra().highlights![0];
  local.nativeAnnotation = { id: 'one', anchor_id: 'anchor-one', modified_at_ms: 1 };
  const mixed = mergeReportHighlights('lib', reportDoc, [local, local], [nativeRow('one'), nativeRow('two'), nativeRow('two')]);
  assert.equal(mixed.length, 2);
  assert.deepEqual(mixed.map((row) => [row.nativeAnnotation?.id, row.text, row.page]),
    [['one', 'Same passage', 5], ['two', 'Same passage', 5]]);
  assert.deepEqual(mixed[0].tags, ['trust', 'peer']);
  assert.equal(mixed[0].comment, 'central claim');
  assert.equal(mixed[0].libraryComment, 'Synced note');
  assert.deepEqual(mixed[0].rects, local.rects);
  assert.equal(mixed[0].nativeAnnotation?.modified_at_ms, 3);
  assert.equal(mixed[1].comment, 'Synced note');
  assert.equal(mixed[1].color, '#ee7722');
  assert.equal(local.page, 2);
});

test('a live read excludes missing receipts while local-only data and a restored ID retain personal comments', () => {
  const [mark, imported] = sampleExtra().highlights!;
  mark.nativeAnnotation = { id: 'one', anchor_id: 'anchor-one', modified_at_ms: 3 };
  const before = structuredClone(mark);
  const rows = [mark, imported];
  assert.deepEqual(mergeReportHighlights('lib', reportDoc, rows), rows);
  assert.deepEqual(mergeReportHighlights('lib', reportDoc, rows, []), [imported]);
  assert.deepEqual(mergeReportHighlights('lib', reportDoc, rows, [nativeRow('peer')]).map((h) => h.id), ['h2', 'peer']);
  assert.deepEqual(mark, before);
  assert.deepEqual(mergeReportHighlights('lib', reportDoc, rows, [nativeRow('one')]).map((h) => h.comment), ['central claim', '']);
});

test('a newly confirmed insert invalidates the read that began before its receipt was available', () => {
  const mark = sampleExtra().highlights![0];
  mark.nativeDraft = { libraryId: 'lib', docId: 'paper', contentBlake3: 'a'.repeat(64), status: 'pending' };
  const pending = receiptRevision([mark]);
  mark.nativeDraft.status = 'unknown';
  const unknown = receiptRevision([mark]);
  assert.notEqual(pending, unknown);
  delete mark.nativeDraft;
  mark.nativeAnnotation = { id: 'one', anchor_id: 'anchor-one', modified_at_ms: 1 };
  assert.notEqual(receiptRevision([mark]), unknown);
  assert.notEqual(receiptRevision([mark]), pending);
});

test('unconfirmed writes do not hide or adopt matching vault rows and rejected pages are excluded', () => {
  const drafts = (['pending', 'failed', 'unknown'] as const).map((status) => ({
    ...sampleExtra().highlights![0], text: 'Same passage', page: 5,
    nativeDraft: { status, libraryId: 'lib', docId: 'paper', contentBlake3: 'a'.repeat(64) },
  }));
  const rows = mergeReportHighlights('lib', reportDoc, drafts, [nativeRow('saved')]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'saved');
  assert.deepEqual(rows[0].tags, ['peer']);
  assert.deepEqual(mergeReportHighlights('lib', reportDoc, drafts, []), []);
  assert.ok(drafts.every((mark) => mark.nativeDraft && !mark.nativeAnnotation));
});

test('wrong owner, wrong primary, tombstones and report suppression cannot leak through local overlays', () => {
  const local = sampleExtra().highlights![0];
  local.nativeAnnotation = { id: 'one', anchor_id: 'anchor-one', modified_at_ms: 3 };
  const [mark, anchor] = nativeRow('one');
  const invalid: NativeDocDetailPayload['annotations'] = [
    [{ ...mark, suppress_in_report: true }, anchor], [{ ...mark, deleted_hlc: 'dead' }, anchor],
    [{ ...mark, library_id: 'wrong' }, anchor], [{ ...mark, anchor_id: 'wrong' }, anchor],
    [mark, { ...anchor, library_id: 'wrong' }], [mark, { ...anchor, target_id: 'wrong' }],
    [mark, { ...anchor, deleted_hlc: 'dead' }],
    [mark, { ...anchor, locator: { ...anchor.locator, page: 0 } }],
    [mark, { ...anchor, locator: { ...anchor.locator, content_blake3: 'b'.repeat(64) } }],
  ];
  for (const row of invalid) assert.deepEqual(mergeReportHighlights('lib', reportDoc, [local], [row]), []);
});

test('native EPUB reports retain the CFI and convert the zero-based spine to a chapter', () => {
  const row = nativeRow('book');
  const cfi = 'epubcfi(/6/6!/4/4,/1:7,/1:18)';
  row[1].locator = { kind: 'epub_cfi', spine_idx: 2, cfi };
  assert.deepEqual(mergeReportHighlights('lib', reportDoc, [], [row]), []);
  const [book] = mergeReportHighlights('lib', { ...reportDoc, doc_kind: 'epub_reflow' }, [], [row]);
  assert.deepEqual([book.page, book.cfi, book.epubSpineIndex], [3, cfi, 2]);
});

test('staging a mixed erase or undo leaves live annotations intact until persistence succeeds', () => {
  const extra = sampleExtra(), before = structuredClone(extra);
  const keys = ['hl:h2', 'box:b1', 'ink:2:0'];
  const next = stageAnnotationChange(extra, keys)!;
  assert.deepEqual(extra, before);
  assert.equal(next.deletion.count, 3);
  assert.deepEqual(collectReaderAnnotations(next.staged).map((a) => a.key), ['hl:h1']);
  assert.equal(stageAnnotationChange(extra, [...keys, 'hl:missing']), undefined);
  assert.equal(stageAnnotationChange(extra, next.deletion), undefined);
  assert.deepEqual(extra, before);
  const undo = stageAnnotationChange(next.staged, next.deletion)!;
  assert.deepEqual(undo.staged, before);
  assert.deepEqual(collectReaderAnnotations(next.staged).map((a) => a.key), ['hl:h1']);
});

test('native receipts require the same IDs, anchors and a newer version of every selected highlight', () => {
  const first = { id: 'one', anchor_id: 'a', modified_at_ms: 5 }, second = { id: 'two', anchor_id: 'b', modified_at_ms: 4 };
  const prior = [first, second], a = { ...first, modified_at_ms: 6 }, b = { ...second, modified_at_ms: 6 };
  assert.deepEqual(readerHighlightRef({ ...first, body_md: 'ignored' }), first);
  assert.equal(readerHighlightRef({ ...first, modified_at_ms: null }), undefined);
  assert.equal(readerHighlightRef({ ...first, anchor_id: '' }), undefined);
  for (const invalid of [true, null, [], [a], [b, b], [a, a], [first, b], [a, { ...b, anchor_id: 'a' }]]) {
    assert.equal(updatedHighlightRefs(prior, invalid), undefined);
  }
  assert.deepEqual(updatedHighlightRefs(prior, [b, a])?.get(first.id), a);
});

test('deleting one of two identical quotes leaves the other margin note and unrelated personal text', () => {
  const first = { ...sampleExtra().highlights![0], nativeAnnotation: { id: 'one', anchor_id: 'a', modified_at_ms: 1 } };
  const second = { ...first, id: 'h2', nativeAnnotation: { id: 'two', anchor_id: 'b', modified_at_ms: 1 } };
  const notes = nativeMarginNotes([{ id: 'two', text: 'identical' }, { id: 'one', text: 'identical' }]);
  assert.deepEqual(changeMarginNotes(notes, [first], true), ['identical']);
  const live = changeMarginNotes(['my own note'], [first, second], false);
  const next = changeMarginNotes(live, [first], true);
  assert.deepEqual(next, ['my own note', live[2]]);
  assert.deepEqual(changeMarginNotes(next, [second], true), ['my own note']);
});

test('collects highlights, box notes and ink in page order and skips EPUB and one-point strokes', () => {
  const list = collectReaderAnnotations(sampleExtra());
  assert.deepEqual(list.map((a) => a.key), ['hl:h2', 'box:b1', 'ink:2:0', 'hl:h1']);
  assert.equal(list[0].kind, 'underline');
  assert.equal(list[3].color, '#ffd400', 'colours are lower-cased');
  assert.equal(list[1].kind, 'box');
});

test('filters by words (accent-insensitive), colour, tag and kind; facets count each', () => {
  const list = collectReaderAnnotations(sampleExtra());
  const f = emptyAnnotFilter();
  assert.equal(filterReaderAnnotations(list, f).length, 4);
  assert.deepEqual(filterReaderAnnotations(list, { ...f, query: 'resume central' }).map((a) => a.key), ['hl:h1']);
  assert.deepEqual(filterReaderAnnotations(list, { ...f, colors: ['#FFD400'] }).map((a) => a.key), ['hl:h1']);
  assert.deepEqual(filterReaderAnnotations(list, { ...f, tags: ['TRUST'] }).map((a) => a.key), ['hl:h2', 'hl:h1']);
  assert.deepEqual(filterReaderAnnotations(list, { ...f, kinds: ['ink', 'box'] }).map((a) => a.key), ['box:b1', 'ink:2:0']);
  assert.deepEqual(filterReaderAnnotations(list, { ...f, tags: ['trust'], kinds: ['underline'] }).map((a) => a.key), ['hl:h2']);
  const facets = annotationFacets(list);
  assert.deepEqual(facets.tags, [{ tag: 'trust', count: 2 }, { tag: 'method', count: 1 }]);
  assert.deepEqual(facets.kinds.map((k) => k.kind), ['highlight', 'underline', 'box', 'ink']);
  assert.deepEqual(toggleFacet(['a'], 'a'), []);
  assert.deepEqual(toggleFacet(['a'], 'b'), ['a', 'b']);
});

test('annotation links use the app provenance format and parse back', () => {
  const a = collectReaderAnnotations(sampleExtra()).find((x) => x.key === 'hl:h1')!;
  const url = annotationDeepLink('doc 1', a);
  const p = parseProvenanceUrl(url)!;
  assert.equal(p.docId, 'doc 1');
  assert.equal(p.page, 2);
  assert.equal(p.annotationId, 'h1');
  const browser = parseProvenanceUrl(annotationDeepLink('doc 1', a, 'my library', 'file-origin'));
  assert.equal(browser?.libraryId, 'my library');
  assert.equal(browser?.pdfId, 'file-origin');
  assert.deepEqual(p.rect, { x: 0.1, y: 0.5, w: 0.3, h: 0.02 });
});

test('note Markdown quotes the text with page, comment, tags and a link', () => {
  const list = collectReaderAnnotations(sampleExtra()).filter((a) => a.key === 'hl:h1' || a.key === 'ink:2:0');
  const md = annotationsToNoteMarkdown({ id: 'd1', citekey: 'kim2020', title: 'Trust' }, list);
  assert.match(md, /^## Annotations from \[\[@kim2020\]\] — Trust/);
  assert.match(md, /> Trust is a résumé of expectations\n> — \[Highlight, p\. 2\]\(folio:\/\/doc\/d1\?page=2/);
  assert.match(md, /central claim/);
  assert.match(md, /#trust/);
  assert.match(md, /- \[Ink, p\. 2\]\(folio:\/\/doc\/d1\?page=2&rect=/);
});

test('deleting by key removes highlights, boxes and ink strokes', () => {
  const ex = sampleExtra();
  assert.equal(deleteAnnotationsByKey(ex, ['hl:h1', 'box:b1', 'ink:2:1', 'missing']), 3);
  assert.deepEqual(ex.highlights!.map((h) => h.id), ['h2', 'e1']);
  assert.equal(ex.boxAnnotations.length, 0);
  assert.equal(ex.inkStrokes![2].length, 1);
});

test('user outline: insert in page order, edit, move, indent within one level, remove', () => {
  let o = normalizeUserOutline([{ id: 'x', title: '  ', page: 0, level: 3 }, { bad: true }]);
  assert.deepEqual(o, [{ id: 'x', title: 'Page 1', page: 1, level: 0 }]);
  o = addUserOutlineEntry(o, { id: 'c', title: 'Results', page: 9, level: 0 });
  o = addUserOutlineEntry(o, { id: 'b', title: 'Method', page: 4, level: 0 });
  assert.deepEqual(o.map((e) => e.id), ['x', 'b', 'c']);
  o = indentUserOutlineEntry(o, 'b', 1);
  o = indentUserOutlineEntry(o, 'b', 1);
  assert.equal(o[1].level, 1, 'at most one level deeper than the entry above');
  o = updateUserOutlineEntry(o, 'b', { title: 'Methods' });
  assert.equal(o[1].title, 'Methods');
  o = updateUserOutlineEntry(o, 'b', { page: 12 });
  assert.deepEqual(o.map((e) => e.id), ['x', 'c', 'b']);
  const tree = userOutlineTree([
    { id: '1', title: 'Intro', page: 1, level: 0 },
    { id: '2', title: 'Background', page: 2, level: 1 },
    { id: '3', title: 'Theory', page: 3, level: 0 },
  ]);
  assert.equal(tree.length, 2);
  assert.equal(tree[0].children[0].userId, '2');
  assert.deepEqual(removeUserOutlineEntry(o, 'c').map((e) => e.id), ['x', 'b']);
});

test('outline search keeps ancestors of matches and whole matching subtrees', () => {
  const t: OutlineNode[] = [
    { title: 'Introduction', page: 1, children: [] },
    { title: 'Methods', page: 3, children: [{ title: 'Survey design', page: 4, children: [] }, { title: 'Sample', page: 5, children: [] }] },
    { title: 'Résults', page: 7, children: [{ title: 'Table 2', page: 8, children: [] }] },
  ];
  const hit = filterOutline(t, 'survey');
  assert.equal(hit.length, 1);
  assert.equal(hit[0].title, 'Methods');
  assert.deepEqual(hit[0].children.map((c) => c.title), ['Survey design']);
  assert.equal(countOutline(filterOutline(t, 'results')), 2, 'accents fold; the subtree stays');
  assert.equal(filterOutline(t, ''), t);
});
