import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addClip, clearUnpinned, createClipStackState, diffClipChange, mergeClips,
  moveClip, removeClips, revertClipChange, startQueue, updateClip, type ClipStackState,
} from '../../src/clip_stack_core';
import { mergeClipEdits } from '../../src/clip_stack_merge';
import { stableHash } from '../../src/import_merge_core';
import { restoredRevisions } from '../../src/clip_stack_restore';

function add(s: ClipStackState, id: string) {
  return addClip(s, { text: 'Shared words', sourceDocId: 'same-id', sourceLibraryId: id }, 50, id).state;
}

const base = add(add(createClipStackState(), 'a'), 'b');
const ids = (s: ClipStackState) => s.clips.map((c) => c.id);

test('an edit preserves another library, the peer pin, settings, order and independent tags', () => {
  const edit = updateClip(base, 'a', { note: 'my note', tags: ['mine'] });
  const saved = moveClip(add(updateClip(base, 'a', { pinned: true, tags: ['theirs'] }), 'c'), 'b', 0);
  const result = mergeClipEdits(base, edit, { ...saved, format: 'apa' })!;
  assert.deepEqual(ids(result), ['b', 'a', 'c']);
  assert.equal(result.format, 'apa');
  assert.equal(result.clips[1].pinned, true);
  assert.equal(result.clips[1].note, 'my note');
  assert.deepEqual(result.clips[1].tags, ['theirs', 'mine']);
  assert.equal(saved.clips[1].note, '');
});

test('competing notes, stale deletes, merges, clear and edits on removed rows abort the entire change', () => {
  const draft = updateClip(base, 'b', { note: 'draft' });
  const peer = updateClip(base, 'b', { note: 'saved', pinned: true });
  for (const next of [draft, removeClips(base, ['b']), mergeClips(base, ['a', 'b'], 10, 'ab'), clearUnpinned(base)]) {
    assert.equal(mergeClipEdits(base, next, peer), undefined);
  }
  assert.equal(mergeClipEdits(base, draft, removeClips(peer, ['b'])), undefined);
  assert.equal(draft.clips[1].note, 'draft');
  assert.equal(peer.clips[1].note, 'saved');
});

test('a stale clear touches only the displayed clips, keeping new copies and the latest queue', () => {
  const saved = startQueue(add(base, 'c'), ['a', 'b', 'c']);
  const cleared = mergeClipEdits(base, clearUnpinned(base), saved)!;
  assert.deepEqual(ids(cleared), ['c']);
  assert.deepEqual(cleared.queue, { ids: ['c'], index: 0 });
  const undo = revertClipChange(updateClip(cleared, 'c', { pinned: true, note: 'later' }), diffClipChange(saved, cleared));
  assert.equal(undo.state.clips.length, 3);
  assert.equal(undo.state.clips.find((c) => c.id === 'c')?.note, 'later');
});

test('undo preserves changed merge text and both notes after a passage is recaptured', () => {
  const initial = updateClip(base, 'a', { note: 'prior' });
  const merged = mergeClips(initial, ['a', 'b'], 1, 'ab');
  const edited = updateClip(merged, 'ab', { text: 'a later change' });
  const restored = revertClipChange(edited, diffClipChange(initial, merged));
  assert.equal(restored.keptMerged, 1);
  assert.equal(restored.state.clips.find((c) => c.id === 'ab')?.text, 'a later change');
  const deleted = removeClips(initial, ['a']);
  const later = addClip(deleted, { ...initial.clips[0], note: 'peer' }, 100, 'again');
  const both = revertClipChange(later.state, diffClipChange(initial, deleted));
  assert.deepEqual(both.state.clips.map((c) => c.note).filter(Boolean).sort(), ['peer', 'prior']);
});

test('a restore gates the same clip writer, including deletion, without a receipt containing notes', () => {
  const raw = JSON.stringify(updateClip(base, 'b', { note: 'private' }));
  assert.deepEqual(restoredRevisions({ folio_clip_stack_v1: raw }, {}), [
    { name: 'folio-clip-stack', before: stableHash(raw), after: stableHash(null) },
  ]);
});
