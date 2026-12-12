import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import {
  changedStoredDocs, hasStoredChanges, idsDeletedByThisTab, mergeBrowserUpdate, missingBackupRows, storedVersion, toStoredDoc,
} from '../../src/browser_library_store';

function paper(id: string, fields: Partial<DocRecord> = {}): DocRecord {
  return {
    id, title: `Test paper ${id}`, authors_display: '', year: null, venue: '', doc_kind: 'pdf',
    reading_stage: 'Unread', rating: 0, is_favourite: false, page_or_spine_cnt: 1, citekey: id,
    doi: null, tags: ['imported'], auto_tags: [], abstract_text: '', excerpt_html: '', portals: [],
    ...fields,
  };
}

const saved = (...docs: DocRecord[]) => new Map(docs.map((doc) => [doc.id, storedVersion(doc)]));

test('backup inserts are strictly additive and reject an ambiguous, trashed or deleted identifier', () => {
  const source = paper('same', { year: 1970, doi: 'backup-fixture' });
  const stored = { ...source, browserStoredPdf: true, rating: 4, tags: ['newer'] };
  const added = paper('new');
  assert.deepEqual(missingBackupRows([source, added], [stored]), [added]);
  assert.equal(stored.browserStoredPdf, true);
  assert.deepEqual(stored.tags, ['newer']);
  for (const fields of [{ title: 'Different title' }, { year: 2001 }, { doi: 'different-identifier' }]) {
    assert.throws(() => missingBackupRows([added, source], [{ ...stored, ...fields }]), /different paper/);
  }
  assert.throws(() => missingBackupRows([source], [{ ...stored, trashed_at_ms: 123 }]), /deleted/);
  assert.throws(() => missingBackupRows([source], [], new Set([source.id])), /deleted/);
  assert.throws(() => missingBackupRows([source, source], []), /repeats/);
});

test('a delayed startup import stays pending and its metadata is fixed at the start of the write', () => {
  const loaded = paper('loaded');
  const baseline = saved(loaded);
  const pending = paper('incoming', { localPdfBytes: new Uint8Array([37, 80, 68, 70]) });
  assert.equal(hasStoredChanges([loaded, pending], baseline), true);
  const delta = changedStoredDocs([pending, loaded], baseline);
  assert.equal(delta.length, 1);
  assert.equal(delta[0].localPdfBytes, pending.localPdfBytes);
  pending.tags.push('added-during-write');
  assert.deepEqual(delta[0].tags, ['imported']);
  pending.browserStoredPdf = true;
  baseline.set(pending.id, storedVersion(toStoredDoc(delta[0], true)));
  assert.equal(hasStoredChanges([loaded, pending], baseline), true);
  const following = changedStoredDocs([pending, loaded], baseline);
  assert.equal(following.length, 1);
  assert.equal(following[0].localPdfBytes, undefined);
  assert.deepEqual(following[0].tags, ['imported', 'added-during-write']);
  baseline.set(pending.id, storedVersion(following[0]));
  assert.equal(hasStoredChanges([loaded, pending], baseline), false);
});

test('notifications preserve unchanged records and cached PDF bytes while adopting a new tag', () => {
  const unchanged = paper('first');
  const updated = paper('second', {
    browserStoredPdf: true, content_blake3: 'fixture-hash', localPdfBytes: new Uint8Array([1, 2, 3]),
  });
  const samples = paper('sample');
  const baseline = saved(unchanged, updated);
  const fresh = { ...toStoredDoc(updated, true), tags: ['imported', 'added-in-peer'] };
  const merged = mergeBrowserUpdate(
    [unchanged, updated, samples], [toStoredDoc(unchanged, false), fresh], baseline, new Set(), true,
  );
  assert.equal(merged.docs[0], unchanged);
  assert.equal(merged.docs[2], samples);
  assert.deepEqual(merged.docs[1].tags, fresh.tags);
  assert.equal(merged.docs[1].localPdfBytes, updated.localPdfBytes);
  assert.equal(hasStoredChanges(merged.docs.slice(0, 2), merged.baseline), false);
  assert.equal(baseline.get(updated.id), storedVersion(updated));
  const noop = mergeBrowserUpdate(merged.docs, [unchanged, fresh], merged.baseline, new Set(), true);
  assert.ok(noop.docs.every((doc, i) => doc === merged.docs[i]));
  const changedFile = mergeBrowserUpdate(merged.docs, [unchanged, { ...fresh, content_blake3: 'other' }], merged.baseline, new Set(), true);
  assert.equal(changedFile.docs[1].localPdfBytes, undefined);
});

test('primary revisions invalidate cached bytes even with an equal length or unresolved metadata edit', () => {
  const paperA = paper('original', { browserStoredPdf: true, localPdfBytes: new Uint8Array([1, 2]), browserPdfRevision: 'one' });
  const updated = { ...toStoredDoc(paperA, true), browserPdfRevision: 'two', browserPdfName: 'new.pdf' };
  const baseline = saved(paperA);
  const merged = mergeBrowserUpdate([paperA], [updated], baseline, new Set(), true);
  assert.equal(merged.docs[0].localPdfBytes, undefined);
  assert.equal(merged.docs[0].browserPdfRevision, 'two');
  assert.equal(hasStoredChanges(merged.docs, merged.baseline), false);
  const edited = mergeBrowserUpdate([{ ...paperA, title: 'Pending' }], [updated], baseline, new Set(), true);
  assert.equal(edited.docs[0].title, 'Pending');
  assert.equal(edited.docs[0].localPdfBytes, undefined);
  assert.equal(edited.baseline.get(paperA.id), baseline.get(paperA.id));
  assert.equal(hasStoredChanges(edited.docs, edited.baseline), true);
});

test('a conflicting local edit keeps its original write precondition while other rows refresh', () => {
  const base = paper('a');
  const local = paper('a', { title: 'Unsaved local draft' });
  const peer = paper('a', { tags: ['imported', 'new'] });
  const untouched = paper('b');
  const pending = paper('pending');
  const merged = mergeBrowserUpdate(
    [local, untouched, pending], [peer, paper('b', { year: 2024 }), paper('added')],
    saved(base, untouched), new Set(), true,
  );
  assert.deepEqual(merged.docs.map((doc) => doc.id), ['added', 'a', 'b', 'pending']);
  assert.equal(merged.docs[1], local);
  assert.equal(merged.docs[2].year, 2024);
  assert.equal(merged.baseline.get('a'), storedVersion(base));
  assert.deepEqual(changedStoredDocs(merged.docs, merged.baseline).map((doc) => doc.id), ['a', 'pending']);
});

test('pending deletions stay pending, and a removal balanced by an addition is still visible', () => {
  const one = paper('one');
  const two = paper('two');
  const removed = paper('removed');
  const replacement = paper('replacement');
  const merged = mergeBrowserUpdate([one, removed], [one, two, replacement], saved(one, two, removed), new Set(['removed']), true);
  assert.deepEqual(merged.docs.map((d) => d.id), ['replacement', 'one']);
  assert.equal(merged.baseline.has('removed'), false);
  assert.deepEqual(idsDeletedByThisTab(merged.baseline.keys(), new Set(merged.docs.map((doc) => doc.id))), ['two']);
});

test('a partial read cannot imply deletion or cause a damaged row to be overwritten', () => {
  const a = paper('damaged');
  const b = paper('retired');
  const merged = mergeBrowserUpdate([a, b], [], saved(a, b), new Set(['retired']), false);
  assert.deepEqual(merged.docs, [a]);
  assert.equal(merged.baseline.get(a.id), storedVersion(a));
  assert.equal(merged.baseline.has(b.id), false);
  assert.deepEqual(changedStoredDocs(merged.docs, merged.baseline), []);
});

test('a peer trash move rebases only the location and a tombstone removes the stale paper', () => {
  const original = paper('a');
  const draft = paper('a', { rating: 3 });
  const trash = paper('a', { trashed_at_ms: 123 });
  const moved = mergeBrowserUpdate([draft], [trash], saved(original), new Set(), true);
  assert.equal(moved.docs[0].trashed_at_ms, 123);
  assert.equal(moved.docs[0].rating, 3);
  assert.equal(moved.baseline.get('a'), storedVersion(trash));
  const conflict = mergeBrowserUpdate([draft], [{ ...trash, title: 'New peer title' }], saved(original), new Set(), true);
  assert.equal(conflict.baseline.get('a'), storedVersion(original));
  const gone = mergeBrowserUpdate(moved.docs, [], moved.baseline, new Set(['a']), true);
  assert.deepEqual(gone.docs, []);
  assert.equal(gone.baseline.size, 0);
});
