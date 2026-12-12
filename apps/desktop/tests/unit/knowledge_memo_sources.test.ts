import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendMemoSources, memoSources } from '../../src/knowledge_memo_sources';
import type { DbRowRecord } from '../../src/knowledge_types';

function row(notesMd = ''): DbRowRecord {
  return { id: 'row', cells: { title: 'Topic' }, createdAt: '', notesMd, checklist: [] };
}

const a = { libraryId: 'A', docId: 'doc', citekey: 'key' };

test('a memo accumulates distinct verified papers and suppresses every link on a mixed row', () => {
  const r = row('Notes');
  assert.equal(memoSources(r), undefined);
  appendMemoSources(r, [a, a]);
  appendMemoSources(r, [{ ...a, docId: 'second', citekey: 'other' }]);
  assert.equal(memoSources(r)?.citationLibraryId, 'A');
  assert.deepEqual(memoSources(r)?.capturedPapers?.map((p) => p.docId), ['doc', 'second']);
  appendMemoSources(r, [{ ...a, libraryId: 'B' }]);
  assert.deepEqual(memoSources(r)?.capturedPapers, []);
  r.notesMd = 'A rewritten title';
  appendMemoSources(r, [a]);
  assert.deepEqual(memoSources(r)?.capturedPapers, []);
  assert.equal(memoSources(r)?.citationLibraryId, undefined);
});

test('unattributed, legacy and malformed clip sources cannot later claim a paper', () => {
  const legacy = row('Some prose\n### Clipped excerpts — 2026-12-10\n\n[[@key]]');
  const missing = row();
  const invalid = { ...row(), memoPapers: [null] } as unknown as DbRowRecord;
  appendMemoSources(missing, [{ ...a, docId: null }]);
  for (const candidate of [legacy, missing, invalid]) {
    assert.deepEqual(memoSources(candidate)?.capturedPapers, []);
    appendMemoSources(candidate, [a]);
    assert.deepEqual(memoSources(candidate)?.capturedPapers, []);
  }
  const local = row();
  appendMemoSources(local, [a]);
  appendMemoSources(local, []);
  assert.equal(memoSources(local)?.citationLibraryId, undefined);
});
