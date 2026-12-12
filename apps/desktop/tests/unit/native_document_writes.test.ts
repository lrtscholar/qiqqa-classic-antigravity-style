import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import {
  bibliographyWriteFields, readingWriteFields, reconcileNativeDocumentWrites,
  rememberNativeDocument, withNativeCatalogRead, writeNativeDocument,
} from '../../src/native_document_writes';

function paper(id: string): DocRecord {
  return {
    id, doc_kind: 'vanilla', title: 'Original title', authors_display: 'L. Reed', year: 2024,
    venue: 'Original venue', reading_stage: 'Unread', rating: 0, is_favourite: false,
    page_or_spine_cnt: 1, citekey: id, doi: null, tags: ['original'], auto_tags: [],
    abstract_text: '', excerpt_html: '', portals: [],
  };
}

test('native writes to a document run in order, including an explicit reversion', async () => {
  const live = paper('queued-native-paper');
  rememberNativeDocument(live);
  let finishFirst!: () => void;
  const firstPending = new Promise<void>((resolve) => { finishFirst = resolve; });
  const sent: string[] = [];
  live.title = 'A newer title';
  const first = writeNativeDocument(live, { fields: bibliographyWriteFields }, async (write) => {
    await firstPending;
    sent.push(write.values().title);
    write.confirm(bibliographyWriteFields);
  });
  live.title = 'Original title';
  const second = writeNativeDocument(live, { fields: bibliographyWriteFields }, async (write) => {
    sent.push(write.values().title);
    assert.equal(write.values().venue, 'A remote venue');
    write.confirm(bibliographyWriteFields);
  });
  await withNativeCatalogRead(async (writes) => {
    const fresh = { ...paper(live.id), venue: 'A remote venue' };
    reconcileNativeDocumentWrites(fresh, live, writes);
    Object.assign(live, fresh);
    assert.deepEqual(sent, []);
    assert.equal(live.title, 'Original title');
    finishFirst();
    await Promise.all([first, second]);
    const stale = paper(live.id);
    reconcileNativeDocumentWrites(stale, live, writes);
    assert.equal(stale.title, 'Original title');
  });
  assert.deepEqual(sent, ['A newer title', 'Original title']);
});

test('a partial failure releases uncommitted fields and preserves applied tag changes only for overlapping reads', async () => {
  const live = paper('partly-written-paper');
  rememberNativeDocument(live);
  live.title = 'Title whose save failed';
  live.tags.push('local');
  await withNativeCatalogRead(async (writes) => {
    const saved = await writeNativeDocument(live, {
      fields: [...readingWriteFields, ...bibliographyWriteFields], addTags: ['local'],
    }, async (write) => {
      write.confirm(readingWriteFields, true);
      return false;
    });
    assert.equal(saved, false);
    assert.equal(live.title, 'Original title');
    const stale = { ...paper(live.id), tags: ['original', 'remote'] };
    const owned = reconcileNativeDocumentWrites(stale, live, writes);
    assert.equal(owned.fields.has('title'), true);
    assert.equal(stale.title, 'Original title');
    assert.deepEqual(stale.tags, ['original', 'remote', 'local']);
  });
  await withNativeCatalogRead(async (writes) => {
    const fresh = { ...paper(live.id), tags: ['original', 'remote'] };
    reconcileNativeDocumentWrites(fresh, live, writes);
    assert.deepEqual(fresh.tags, ['original', 'remote']);
  });
});

test('a failed stage rolls back its own optimistic tags and leaves newer queued edits intact', async () => {
  const live = paper('rejected-native-write');
  rememberNativeDocument(live);
  live.title = 'First attempted edit';
  live.tags = ['rejected-tag'];
  const rejected = writeNativeDocument(live, {
    fields: bibliographyWriteFields, addTags: ['rejected-tag'], removeTags: ['original'],
  }, async () => false);
  live.title = 'A newer queued edit';
  const second = writeNativeDocument(live, { fields: bibliographyWriteFields }, async (write) => {
    assert.equal(live.title, 'A newer queued edit');
    assert.deepEqual(live.tags, ['original']);
    assert.equal(write.values().title, 'A newer queued edit');
    write.confirm(bibliographyWriteFields);
  });
  assert.equal(await rejected, false);
  await second;
});
