import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra';
import {
  attachmentsSidecarJson,
  importConflictLines,
  importProgressText,
  importReportLines,
  importReportWarnings,
  mergeImportedAnnotations,
  mergeSmartCollections,
  mergeTagColors,
  vaultNotesFromImport,
  ZOTERO_NOTES_FOLDER,
  type ZoteroDocAnnotations,
  type ZoteroImportReport,
} from '../../src/zotero_import_core';

function extra(): DocExtraUserMeta {
  return { bibType: '', volume: '', number: '', pages: '', publisher: '', comments: '', colour: '', dateAdded: '', dateLastRead: '', dateLastCited: '', boxAnnotations: [] };
}

const ANN: ZoteroDocAnnotations = {
  doc_id: 'd1',
  highlights: [{ id: 'zotero-A', page: 1, rects: [{ left: 0.1, top: 0.1, width: 0.2, height: 0.02 }], color: '#ffd400', semanticLabel: 'Zotero', text: 'x', comment: '', tags: [], createdAt: '2024-01-01T00:00:00Z' }],
  boxes: [{ id: 'zotero-B', page: 2, left: 0.1, top: 0.1, width: 0.05, height: 0.04, color: '#5fb236', text: 'note', tags: [] }],
  ink: [{ key: 'zotero:C', page: 1, strokes: [{ color: '#000000', width: 2, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }] }],
};

test('annotations merge by id and ink by key, so a re-import adds nothing twice', () => {
  const ex = extra();
  ex.highlights = [{ ...ANN.highlights[0], id: 'mine', text: 'my own' }];
  assert.deepEqual(mergeImportedAnnotations(ex, ANN), { added: 3, updated: 0, conflicts: [] });
  assert.equal(ex.highlights!.length, 2);
  assert.equal(ex.boxAnnotations.length, 1);
  assert.equal(ex.inkStrokes![1].length, 1);
  assert.deepEqual(ex.importedPdfAnnots, ['zotero:C']);
  const changed: ZoteroDocAnnotations = { ...ANN, highlights: [{ ...ANN.highlights[0], comment: 'edited in Zotero' }] };
  assert.deepEqual(mergeImportedAnnotations(ex, changed), { added: 0, updated: 1, conflicts: [] }, 'the unchanged box is not counted');
  assert.equal(ex.highlights!.length, 2);
  assert.equal(ex.highlights!.find((h) => h.id === 'zotero-A')!.comment, 'edited in Zotero');
  assert.equal(ex.inkStrokes![1].length, 1);
});

test('notes become vault notes linked to their paper', () => {
  const notes = vaultNotesFromImport(
    [
      { id: 'zotero-note-1-N1', doc_id: 'd1', zotero_key: 'N1', title: 'Reading notes', markdown: 'Key idea', tags: ['t'], created_at: '2020-01-01T00:00:00Z', updated_at: '2020-01-02T00:00:00Z' },
      { id: 'zotero-note-1-N2', doc_id: null, zotero_key: 'N2', title: 'Standalone', markdown: '# Standalone', tags: [], created_at: '', updated_at: '' },
    ],
    (id) => (id === 'd1' ? 'A paper' : undefined),
    () => 'weick2005'
  );
  assert.equal(notes[0].folder, ZOTERO_NOTES_FOLDER);
  assert.equal(notes[0].frontmatter.docId, 'd1');
  assert.equal(notes[0].frontmatter.citekey, 'weick2005');
  assert.deepEqual(notes[0].frontmatter.tags, ['zotero', 't']);
  assert.match(notes[0].body, /Zotero note on A paper/);
  assert.equal(notes[1].frontmatter.docId, undefined);
  assert.equal(notes[1].body, '# Standalone');
});

test('tag colours: existing ones win, at most nine', () => {
  const existing = Array.from({ length: 8 }, (_, i) => ({ name: `t${i}`, color: '#000000' }));
  const r = mergeTagColors(existing, [
    { name: 'T0', color: '#ff0000' },
    { name: 'new', color: '#FF6666' },
    { name: 'tenth', color: '#00ff00' },
  ]);
  assert.equal(r.added, 1);
  assert.equal(r.list.length, 9);
  assert.deepEqual(r.list[8], { name: 'new', color: '#d93025' }, 'mapped to the nearest palette colour');
});

test('smart collections are added or replaced by id and named as from Zotero', () => {
  const mine = { id: 'sc-1', name: 'Mine', query: '' };
  const once = mergeSmartCollections([mine], [{ id: 'zotero-search-1-S', name: 'Weick', query: '+author:Weick' }]);
  assert.equal(once.length, 2);
  assert.equal(once[1].name, 'Zotero: Weick');
  const twice = mergeSmartCollections(once, [{ id: 'zotero-search-1-S', name: 'Weick', query: '+author:March' }]);
  assert.equal(twice.length, 2);
  assert.equal(twice[1].query, '+author:March');
  assert.equal(twice[1].name, 'Zotero: Weick');
});

test('report lines and warnings', () => {
  const r: ZoteroImportReport = {
    documents_imported: 3, documents_updated: 1, attachments_linked: 2, extra_attachments: 4, unresolved_linked_files: 1, tags_applied: 5, automatic_tags: 1,
    coloured_tags: 2, citation_keys: 3, collections_created: 2, collections_updated: 0, collection_memberships: 3, saved_searches_imported: 1,
    saved_searches_skipped: [{ name: 'x', reason: 'y' }], notes_imported: 1, annotations_imported: 6, annotations_skipped: 1, relations_linked: 1, items_trashed: 1, skipped: [], skipped_items: 0,
  };
  const lines = importReportLines(r);
  assert.equal(lines[0], '3 new items, 1 item updated');
  assert.ok(lines.includes('6 PDF annotations added to the reader'));
  assert.ok(lines.some((l) => l.startsWith('1 item moved to the trash')));
  const w = importReportWarnings(r);
  assert.ok(w[0].startsWith('4 extra attachments not imported yet'));
  assert.ok(w.some((l) => l.includes('base directory')));
  const json = JSON.parse(attachmentsSidecarJson({ extra_attachments: [], linked_base_dir: '/b' }));
  assert.equal(json.source, 'zotero');
  assert.equal(json.linked_base_dir, '/b');
});

test('a re-import keeps annotations edited in Folio and reports them', () => {
  const ex = extra();
  mergeImportedAnnotations(ex, ANN);
  assert.ok(ex.highlights![0].zoteroHash, 'the imported values are remembered');
  // The user recolours the highlight and rewrites the box note in Folio.
  ex.highlights![0].color = '#00ff00';
  ex.boxAnnotations[0].text = 'my words';
  // Zotero changed the comment of both.
  const next: ZoteroDocAnnotations = {
    ...ANN,
    highlights: [{ ...ANN.highlights[0], comment: 'from Zotero' }],
    boxes: [{ ...ANN.boxes[0], text: 'Zotero text' }],
  };
  const r = mergeImportedAnnotations(ex, next);
  assert.equal(r.updated, 0);
  assert.equal(r.conflicts.length, 2);
  assert.deepEqual(r.conflicts.map((c) => c.key), ['A', 'B']);
  assert.equal(ex.highlights![0].color, '#00ff00');
  assert.equal(ex.highlights![0].comment, '');
  assert.equal(ex.boxAnnotations[0].text, 'my words');
  // Untouched in Folio, changed in Zotero: follows Zotero.
  const ex2 = extra();
  mergeImportedAnnotations(ex2, ANN);
  assert.equal(mergeImportedAnnotations(ex2, next).updated, 2);
  assert.equal(ex2.boxAnnotations[0].text, 'Zotero text');
  // Marks imported before hashes were kept: a difference is a conflict, never an overwrite.
  const old = extra();
  old.highlights = [{ ...ANN.highlights[0] }];
  assert.equal(mergeImportedAnnotations(old, next).conflicts.length, 1);
  assert.equal(old.highlights[0].comment, '');
  const lines = importConflictLines(r.conflicts);
  assert.match(lines[0], /^Annotation "x": kept your Folio edits/);
});

test('imported notes carry the hash of what was imported', () => {
  const [n] = vaultNotesFromImport(
    [{ id: 'zotero-note-1-N1', doc_id: null, zotero_key: 'N1', title: 'T', markdown: 'Body', tags: [], created_at: '', updated_at: '' }],
    () => undefined,
    () => ''
  );
  assert.match(n.importHash, /^[0-9a-f]{16}$/);
});

test('import progress lines', () => {
  assert.match(importProgressText({ phase: 'reading', done: 0, total: 1 }), /copy of Zotero's database/);
  assert.equal(importProgressText({ phase: 'files', done: 20, total: 300 }), 'Importing from Zotero: copying PDFs and EPUBs (20 of 300)…');
  assert.equal(importProgressText({ phase: 'items', done: 400, total: 300 }), 'Importing from Zotero: saving items (300 of 300)…');
});
