import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { conflictReason, highlightImportHash, mergeImported, noteImportHash } from '../../src/import_merge_core';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra';
import {
  conflictHasNoFingerprint,
  importConflictLines,
  itemChoices,
  mergeImportedAnnotations,
  resolveAnnotationConflict,
  type ZoteroConflict,
  type ZoteroDocAnnotations,
} from '../../src/zotero_import_core';

function extra(): DocExtraUserMeta {
  return { bibType: '', volume: '', number: '', pages: '', publisher: '', comments: '', colour: '', dateAdded: '', dateLastRead: '', dateLastCited: '', boxAnnotations: [] };
}

const ANN: ZoteroDocAnnotations = {
  doc_id: 'd1',
  highlights: [{ id: 'zotero-A', page: 1, rects: [{ left: 0.1, top: 0.1, width: 0.2, height: 0.02 }], color: '#ffd400', semanticLabel: 'Zotero', text: 'x', comment: '', tags: [], createdAt: '2024-01-01T00:00:00Z' }],
  boxes: [{ id: 'zotero-B', page: 2, left: 0.1, top: 0.1, width: 0.05, height: 0.04, color: '#5fb236', text: 'note', tags: [] }],
  ink: [],
};

test('an edit made only in Folio is kept quietly, not reported on every import', () => {
  const imported = { title: 'Note', folder: 'Zotero', body: 'v1', frontmatter: { tags: ['zotero'] } };
  const h = noteImportHash(imported);
  assert.equal(mergeImported({ ...imported, body: 'mine' }, h, imported, noteImportHash), 'kept');
  assert.equal(mergeImported({ ...imported, body: 'mine' }, h, { ...imported, body: 'v2' }, noteImportHash), 'conflict');
  assert.equal(conflictReason(h), 'edited');
  assert.equal(conflictReason(undefined), 'no_fingerprint');

  const ex = extra();
  mergeImportedAnnotations(ex, ANN);
  ex.highlights![0].color = '#00ff00';
  assert.deepEqual(mergeImportedAnnotations(ex, ANN).conflicts, [], 'Zotero did not change it: nothing to report');
  assert.equal(ex.highlights![0].color, '#00ff00');
});

test('annotation conflicts carry their reason and record, and either version can be chosen', () => {
  const ex = extra();
  mergeImportedAnnotations(ex, ANN);
  ex.highlights![0].color = '#00ff00';
  const next: ZoteroDocAnnotations = { ...ANN, highlights: [{ ...ANN.highlights[0], comment: 'from Zotero' }] };
  const [c] = mergeImportedAnnotations(ex, next).conflicts;
  assert.equal(c.reason, 'edited');
  assert.equal(c.doc_id, 'd1');
  assert.equal(c.record_id, 'zotero-A');

  // "Keep Folio's": kept, and quiet until Zotero changes it again.
  assert.equal(resolveAnnotationConflict(ex, next, 'zotero-A', false), true);
  assert.equal(ex.highlights![0].color, '#00ff00');
  assert.equal(ex.highlights![0].zoteroHash, highlightImportHash(next.highlights[0]));
  assert.deepEqual(mergeImportedAnnotations(ex, next).conflicts, []);

  // "Use Zotero's version": replaced.
  const later: ZoteroDocAnnotations = { ...ANN, highlights: [{ ...ANN.highlights[0], comment: 'again' }] };
  assert.equal(mergeImportedAnnotations(ex, later).conflicts.length, 1);
  assert.equal(resolveAnnotationConflict(ex, later, 'zotero-A', true), true);
  assert.equal(ex.highlights![0].color, '#ffd400');
  assert.equal(ex.highlights![0].comment, 'again');
  assert.equal(resolveAnnotationConflict(ex, later, 'zotero-gone', true), false);

  // Imported before hashes were kept.
  const old = extra();
  old.highlights = [{ ...ANN.highlights[0] }];
  const [o] = mergeImportedAnnotations(old, next).conflicts;
  assert.equal(o.reason, 'no_fingerprint');
});

test('item conflicts become choices for the importer and say why they were kept', () => {
  const item: ZoteroConflict = {
    kind: 'item',
    key: 'ART10KEY',
    title: 'Sensemaking',
    fields: ['abstract', 'title'],
    library_id: 3,
    details: [
      { fields: ['abstract'], label: 'abstract', reason: 'edited' },
      { fields: ['title', 'csl.title'], label: 'title', reason: 'no_fingerprint' },
    ],
  };
  const note: ZoteroConflict = { kind: 'note', key: 'n1', title: 'N', fields: ['note text'], reason: 'no_fingerprint', record_id: 'n1' };
  assert.deepEqual(itemChoices([item, note], true), [
    { library_id: 3, key: 'ART10KEY', field: 'abstract', take_zotero: true },
    { library_id: 3, key: 'ART10KEY', field: 'title', take_zotero: true },
    { library_id: 3, key: 'ART10KEY', field: 'csl.title', take_zotero: true },
  ]);
  assert.equal(conflictHasNoFingerprint(item), false);
  assert.equal(conflictHasNoFingerprint(note), true);
  const [li, ln] = importConflictLines([item, note]);
  assert.match(li, /kept your Folio edits \(abstract\)/);
  assert.match(li, /imported before Folio kept import fingerprints: title/);
  assert.match(ln, /imported before Folio kept import fingerprints, so Folio cannot tell/);
  assert.doesNotMatch(ln, /you had edited|your Folio edits/);
});

test('the report offers both versions per conflict and for all, and one import runs at a time', () => {
  const ui = readFileSync(new URL('../../src/zotero_import_ui.ts', import.meta.url), 'utf8');
  for (const label of ["Use Zotero's version", "Keep Folio's", "Use Zotero's version for all", "Keep Folio's for all"]) {
    assert.ok(ui.includes(`>${label}</button>`), label);
  }
  const main = readFileSync(new URL('../../src/main_zotero_import.ts', import.meta.url), 'utf8');
  assert.match(main, /if \(importRunning\) \{\s*setToast\('A Zotero import is already running/);
  assert.match(main, /choices \}/, 'choices go to the importer');
});
