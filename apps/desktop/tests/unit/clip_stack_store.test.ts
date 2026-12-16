import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { resetLocalStoreForTests } from '../../src/local_store';
import {
  MAX_CLIPS,
  addClip,
  clipTimeFromEvent,
  isNoopClipEdit,
  clearUnpinned,
  diffClipChange,
  mergeClips,
  moveClipsTo,
  removeClips,
  revertClipChange,
  updateClip,
  createClipStackState,
  type ClipStackState,
} from '../../src/clip_stack_core';
import {
  canUndoClipStack,
  captureClip,
  commitClipStack,
  getClipStack,
  reloadClipStack,
  renameClipSources,
  undoClipStack,
} from '../../src/clip_stack_store';

class MemoryStorage {
  data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  clear() {
    this.data.clear();
  }
}

beforeEach(() => {
  resetLocalStoreForTests();
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  // Start each test from an empty stack with no undo history.
  reloadClipStack();
  while (undoClipStack()) {
    /* drain */
  }
  commitClipStack(createClipStackState());
});

test('a rename changes only the key on clips bound to this exact library and document', async () => {
  const clip = { text: 'Verbatim @old', note: 'Comment @old', page: 8, citekey: 'old', sourceLibraryId: 'A', sourceDocId: 'd' };
  const added = (data: typeof clip) => captureClip(data).clip!;
  const same = added(clip);
  const other = added({ ...clip, sourceLibraryId: 'B' });
  const different = added({ ...clip, sourceDocId: 'second' });
  const mismatch = added({ ...clip, citekey: 'earlier' });
  const change = [{ docId: 'd', from: 'old', to: 'new' }];
  assert.equal(await renameClipSources('A', change, () => false), 0);
  assert.equal(await renameClipSources('A', change, () => true), 1);
  reloadClipStack();
  const items = getClipStack().clips;
  assert.equal(items.length, 4);
  assert.deepEqual(items.find((c) => c.id === same.id), { ...same, citekey: 'new' });
  for (const item of [other, different, mismatch]) assert.deepEqual(items.find((c) => c.id === item.id), item);
});

test('conflicting source keys stay separate when captured again after delete and undo', () => {
  const clip = { text: 'One passage', sourceDocId: 'x', sourceLibraryId: 'lib', page: 2 };
  const first = captureClip({ ...clip, citekey: 'one' }).clip!;
  const before = getClipStack();
  const after = removeClips(before, [first.id]);
  const second = addClip(after, { ...clip, citekey: 'two' }, 45, 'second').state;
  const restored = revertClipChange(second, diffClipChange(before, after));
  assert.equal(restored.folded, 0);
  assert.deepEqual(restored.state.clips.map((x) => x.citekey).sort(), ['one', 'two']);
  const both = addClip(before, { ...clip, citekey: 'two' }, 45, 'other').state;
  assert.deepEqual(both.clips.map((x) => x.citekey).sort(), ['one', 'two']);
});

function seed(n: number): string[] {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const res = captureClip({ text: `Passage number ${i + 1} about routines.`, citekey: `k${i}`, page: i + 1 }, 1000 + i);
    assert.ok(res.clip);
    ids.push(res.clip.id);
  }
  return ids;
}

const ids = (s: ClipStackState) => s.clips.map((c) => c.id);

test('undo of a delete keeps pins, tags, order and captures made afterwards', () => {
  const [a, b, c, d] = seed(4);
  commitClipStack(removeClips(getClipStack(), [b]), 'delete clip');
  // Later, non-undoable changes: pin, tag, reorder, a new capture.
  commitClipStack(updateClip(getClipStack(), c, { pinned: true }));
  commitClipStack(updateClip(getClipStack(), d, { tags: ['method'] }));
  commitClipStack(moveClipsTo(getClipStack(), [d], 0));
  const late = captureClip({ text: 'A later passage on search.' }, 9000).clip!.id;

  assert.equal(undoClipStack()?.label, 'delete clip');
  const s = getClipStack();
  assert.deepEqual(ids(s), [d, a, b, c, late], 'b returns after its old neighbour a; the new order and capture stay');
  assert.equal(s.clips.find((x) => x.id === c)?.pinned, true, 'pin kept');
  assert.deepEqual(s.clips.find((x) => x.id === d)?.tags, ['method'], 'tags kept');
  assert.equal(canUndoClipStack(), null);
});

test('undo of a clear brings back only the cleared clips and keeps settings', () => {
  const [a, b, c] = seed(3);
  commitClipStack(updateClip(getClipStack(), b, { pinned: true }));
  commitClipStack(clearUnpinned(getClipStack()), 'clear 2 clips');
  commitClipStack({ ...getClipStack(), format: 'apa' });
  commitClipStack(updateClip(getClipStack(), b, { note: 'keep this' }));
  undoClipStack();
  const s = getClipStack();
  assert.deepEqual(ids(s), [a, b, c]);
  assert.equal(s.format, 'apa');
  assert.equal(s.clips.find((x) => x.id === b)?.note, 'keep this');
});

test('undo of a merge removes the merged clip and restores the originals in place', () => {
  const [a, b, c] = seed(3);
  const merged = mergeClips(getClipStack(), [a, b], 5000, 'merged-1', '\n\n');
  commitClipStack(merged, 'merge 2 clips');
  assert.ok(ids(getClipStack()).includes('merged-1'));
  undoClipStack();
  assert.deepEqual(ids(getClipStack()), [a, b, c]);
});

test('undo of an edit reverts only that clip text, note and tags, keeping a later pin', () => {
  const [a, b] = seed(2);
  commitClipStack(updateClip(getClipStack(), a, { text: 'Edited text', note: 'n', tags: ['x'] }), 'edit clip');
  commitClipStack(updateClip(getClipStack(), a, { pinned: true }));
  commitClipStack(updateClip(getClipStack(), b, { note: 'other note' }));
  undoClipStack();
  const s = getClipStack();
  const ca = s.clips.find((x) => x.id === a)!;
  assert.equal(ca.text, 'Passage number 1 about routines.');
  assert.equal(ca.note, '');
  assert.deepEqual(ca.tags, []);
  assert.equal(ca.pinned, true);
  assert.equal(s.clips.find((x) => x.id === b)?.note, 'other note');
});

test('undo after the user deleted a neighbour still restores at a sensible place', () => {
  const [a, b, c] = seed(3);
  commitClipStack(removeClips(getClipStack(), [b]), 'delete clip');
  commitClipStack(removeClips(getClipStack(), [a]));
  undoClipStack();
  assert.deepEqual(ids(getClipStack()), [b, c]);
});

test('a vault reload clears the undo history', () => {
  const [a] = seed(2);
  commitClipStack(removeClips(getClipStack(), [a]), 'delete clip');
  assert.equal(canUndoClipStack(), 'delete clip');
  reloadClipStack();
  assert.equal(canUndoClipStack(), null);
  assert.equal(undoClipStack(), null);
});

test('revertClipChange keeps the stack within MAX_CLIPS, trimming old unpinned clips first', () => {
  let s = createClipStackState();
  for (let i = 0; i < MAX_CLIPS; i++) s = addClip(s, { text: `clip ${i}` }, i, `c${i}`).state;
  const before = s;
  const after = removeClips(s, ['c10']);
  const change = diffClipChange(before, after);
  // Fill back up to the cap with new captures.
  const full = addClip(after, { text: 'new one' }, 99_999, 'n1').state;
  const { state, restored } = revertClipChange(full, change);
  assert.equal(restored, 1);
  assert.equal(state.clips.length, MAX_CLIPS);
  assert.ok(state.clips.some((c) => c.id === 'c10'), 'the restored clip is kept');
  assert.ok(state.clips.some((c) => c.id === 'n1'), 'the new capture is kept');
  assert.ok(!state.clips.some((c) => c.id === 'c0'), 'the oldest unpinned clip makes room');
});

test('undo of an edit keeps a tag added afterwards and reverts only the edited fields', () => {
  const [a] = seed(1);
  commitClipStack(updateClip(getClipStack(), a, { text: 'Edited text', tags: ['alpha'] }), 'edit clip');
  commitClipStack(updateClip(getClipStack(), a, { tags: ['alpha', 'later'] }));
  undoClipStack();
  const ca = getClipStack().clips.find((x) => x.id === a)!;
  assert.equal(ca.text, 'Passage number 1 about routines.');
  assert.deepEqual(ca.tags, ['later'], 'the tag the edit added goes; the later tag stays');
});

test('undo of an edit leaves a field the user changed again since', () => {
  const [a] = seed(1);
  commitClipStack(updateClip(getClipStack(), a, { note: 'first' }), 'edit clip');
  commitClipStack(updateClip(getClipStack(), a, { note: 'second' }));
  undoClipStack();
  assert.equal(getClipStack().clips.find((x) => x.id === a)?.note, 'second');
});

test('with Skip duplicates on, undo does not bring back a passage captured again', () => {
  const [, b] = seed(2);
  commitClipStack(removeClips(getClipStack(), [b]), 'delete clip');
  captureClip({ text: 'Passage number 2 about routines.', citekey: 'k1', page: 2 }, 5000);
  undoClipStack();
  const texts = getClipStack().clips.map((c) => c.text);
  assert.equal(texts.filter((t) => t === 'Passage number 2 about routines.').length, 1);
});

test('a re-captured duplicate keeps its page range', () => {
  const first = captureClip({ text: 'Span across pages.', page: 3, pageEnd: 4 }, 100).clip!;
  const again = captureClip({ text: 'Span across pages.' }, 200).clip!;
  assert.equal(again.id, first.id);
  assert.equal(again.pageEnd, 4);
});

test('undo of an edit keeps the text when the edited passage was captured again since', () => {
  const [a] = seed(1);
  commitClipStack(updateClip(getClipStack(), a, { text: 'Edited passage Y.' }), 'edit clip');
  const again = captureClip({ text: 'Edited passage Y.', citekey: 'k0', page: 1 }, 9000).clip!;
  assert.equal(again.id, a, 'Skip duplicates merged the capture into the edited clip');
  const res = undoClipStack();
  assert.equal(res?.keptEditText, 1);
  assert.equal(getClipStack().clips.find((x) => x.id === a)?.text, 'Edited passage Y.');
});

test('undo of an edit does not recreate a duplicate of a passage captured as a new clip', () => {
  const [a] = seed(1);
  commitClipStack(updateClip(getClipStack(), a, { text: 'Edited passage Y.' }), 'edit clip');
  captureClip({ text: 'Passage number 1 about routines.', citekey: 'k0', page: 1 }, 9000);
  undoClipStack();
  const texts = getClipStack().clips.map((c) => c.text);
  assert.equal(texts.filter((t) => t === 'Passage number 1 about routines.').length, 1);
});

test('undo of a delete folds the note and tags into a clip that re-captured the passage', () => {
  const [, b] = seed(2);
  commitClipStack(updateClip(getClipStack(), b, { note: 'key point', tags: ['method'] }));
  commitClipStack(removeClips(getClipStack(), [b]), 'delete clip');
  const again = captureClip({ text: 'Passage number 2 about routines.', citekey: 'k1', page: 2 }, 9000).clip!;
  const res = undoClipStack();
  assert.equal(res?.folded, 1);
  const twin = getClipStack().clips.find((x) => x.id === again.id)!;
  assert.equal(twin.note, 'key point');
  assert.deepEqual(twin.tags, ['method']);
});

test('an unchanged edit is a no-op; a changed note is not', () => {
  const [a] = seed(1);
  const clip = getClipStack().clips.find((x) => x.id === a)!;
  assert.equal(isNoopClipEdit(clip, { text: clip.text, note: '', tags: [' '] }), true);
  assert.equal(isNoopClipEdit(clip, { text: clip.text, note: 'x', tags: [] }), false);
});

test('folio:clip createdAt is used when valid and not in the future', () => {
  const now = Date.parse('2026-12-08T09:00:00Z');
  assert.equal(clipTimeFromEvent('2026-12-08T08:00:00Z', now), Date.parse('2026-12-08T08:00:00Z'));
  assert.equal(clipTimeFromEvent('2027-01-01T00:00:00Z', now), now);
  assert.equal(clipTimeFromEvent('not a date', now), now);
  assert.equal(clipTimeFromEvent(12345, now), now);
});

test('undo of a delete fills paper details into a plain re-capture of the passage', () => {
  captureClip({ text: 'Absorptive capacity matters.', citekey: 'smith2020', authors: 'Smith, Jane', year: 2020, page: 7 }, 100);
  const id = getClipStack().clips[0].id;
  commitClipStack(removeClips(getClipStack(), [id]), 'delete clip');
  const again = captureClip({ text: 'Absorptive capacity matters.' }, 200).clip!;
  undoClipStack();
  const c = getClipStack().clips.find((x) => x.id === again.id)!;
  assert.equal(getClipStack().clips.length, 1);
  assert.equal(c.citekey, 'smith2020');
  assert.equal(c.page, 7);
  assert.equal(c.year, 2020);
});

test('over the size limit, undo drops the oldest clips, not the newest captures', () => {
  let s = createClipStackState();
  for (let i = 0; i < MAX_CLIPS; i++) s = addClip(s, { text: `old clip ${i}` }, i, `c${i}`).state;
  commitClipStack(s);
  commitClipStack(clearUnpinned(getClipStack()), 'clear');
  const fresh: string[] = [];
  for (let i = 0; i < 10; i++) fresh.push(captureClip({ text: `new capture ${i}` }, 100_000 + i).clip!.id);
  const res = undoClipStack();
  assert.equal(res?.evicted, 10);
  const ids = new Set(getClipStack().clips.map((c) => c.id));
  assert.equal(ids.size, MAX_CLIPS);
  for (const id of fresh) assert.ok(ids.has(id), 'new captures survive');
  assert.ok(!ids.has('c0') && !ids.has('c9') && ids.has('c10'));
});

test('undo of a merge keeps a merged clip changed since, next to the restored originals', () => {
  const [a, b] = seed(2);
  commitClipStack(mergeClips(getClipStack(), [a, b], 5000, 'm1', '\n\n'), 'merge 2 clips');
  commitClipStack(updateClip(getClipStack(), 'm1', { pinned: true, note: 'merged note', tags: ['key'] }));
  const res = undoClipStack();
  assert.equal(res?.keptMerged, 1);
  assert.equal(res?.restored, 2);
  const s = getClipStack();
  const m = s.clips.find((c) => c.id === 'm1')!;
  assert.equal(m.pinned, true);
  assert.equal(m.note, 'merged note');
  const ca = s.clips.find((c) => c.id === a)!;
  assert.equal(ca.pinned, false);
  assert.equal(ca.note, '');
  assert.ok(s.clips.some((c) => c.id === b));
});

test('edit undo keeps re-captured text even when the capture carries an older time', () => {
  const [a] = seed(1);
  commitClipStack(updateClip(getClipStack(), a, { text: 'Edited passage Z.' }), 'edit clip');
  captureClip({ text: 'Edited passage Z.', citekey: 'k0', page: 1 }, 1); // older than the clip
  const res = undoClipStack();
  assert.equal(res?.keptEditText, 1);
  assert.equal(getClipStack().clips.find((x) => x.id === a)?.text, 'Edited passage Z.');
});

test('merge undo leaves the originals notes and tags as they were, with no copies', () => {
  const [a, b] = seed(2);
  commitClipStack(updateClip(getClipStack(), a, { note: 'na', tags: ['ta'] }));
  commitClipStack(updateClip(getClipStack(), b, { note: 'nb', tags: ['tb'] }));
  commitClipStack(mergeClips(getClipStack(), [a, b], 5000, 'm1', '\n\n'), 'merge 2 clips');
  const merged = getClipStack().clips.find((c) => c.id === 'm1')!;
  commitClipStack(updateClip(getClipStack(), 'm1', { note: `${merged.note}\nextra`, tags: [...merged.tags, 'new'] }));
  undoClipStack();
  const s = getClipStack();
  const ca = s.clips.find((c) => c.id === a)!;
  const cb = s.clips.find((c) => c.id === b)!;
  assert.equal(ca.note, 'na');
  assert.deepEqual(ca.tags, ['ta']);
  assert.equal(cb.note, 'nb');
  assert.deepEqual(cb.tags, ['tb']);
  assert.ok(s.clips.find((c) => c.id === 'm1')?.note.endsWith('extra'), 'the extended merged note survives');
});

test('merge undo with an unchanged merged clip removes it and reports the restored count', () => {
  const [a, b, c] = seed(3);
  commitClipStack(mergeClips(getClipStack(), [a, b], 5000, 'm1', '\n\n'), 'merge 2 clips');
  const res = undoClipStack();
  assert.equal(res?.keptMerged, 0);
  assert.equal(res?.restored, 2);
  assert.deepEqual(ids(getClipStack()), [a, b, c]);
});

test('merge undo keeps a merged clip whose text was captured again', () => {
  const [a, b] = seed(2);
  commitClipStack(mergeClips(getClipStack(), [a, b], 5000, 'm1', '\n\n'), 'merge 2 clips');
  const mergedText = getClipStack().clips.find((c) => c.id === 'm1')!.text;
  captureClip({ text: mergedText }, 9000);
  const res = undoClipStack();
  assert.equal(res?.keptMerged, 1);
  const s = getClipStack();
  assert.equal(s.clips.filter((c) => c.text === mergedText).length, 1);
  assert.ok(s.clips.some((c) => c.id === a) && s.clips.some((c) => c.id === b));
});

test('merge undo folds into re-captured originals and keeps a changed merged clip', () => {
  const [a, b] = seed(2);
  commitClipStack(mergeClips(getClipStack(), [a, b], 5000, 'm1', '\n\n'), 'merge 2 clips');
  commitClipStack(updateClip(getClipStack(), 'm1', { pinned: true, note: 'important' }));
  captureClip({ text: 'Passage number 1 about routines.', citekey: 'k0', page: 1 }, 9000);
  captureClip({ text: 'Passage number 2 about routines.', citekey: 'k1', page: 2 }, 9001);
  const res = undoClipStack();
  assert.equal(res?.folded, 2);
  assert.equal(res?.keptMerged, 1);
  const s = getClipStack();
  assert.equal(s.clips.find((c) => c.id === 'm1')?.note, 'important');
  assert.equal(s.clips.filter((c) => c.text === 'Passage number 1 about routines.').length, 1);
});

test('undoing a delete on a full stack keeps the restored clip', () => {
  let s = createClipStackState();
  for (let i = 0; i < MAX_CLIPS; i++) s = addClip(s, { text: `old clip ${i}` }, i, `c${i}`).state;
  commitClipStack(s);
  commitClipStack(removeClips(getClipStack(), ['c0']), 'delete clip');
  const fresh = captureClip({ text: 'a new capture' }, 100_000).clip!;
  const res = undoClipStack();
  assert.equal(res?.evicted, 1);
  const ids = new Set(getClipStack().clips.map((c) => c.id));
  assert.ok(ids.has('c0'), 'the restored clip stays');
  assert.ok(ids.has(fresh.id), 'the new capture stays');
  assert.ok(!ids.has('c1'), 'the oldest other clip makes room');
});

test('a stack full of pinned clips refuses a new clip instead of dropping it', () => {
  let s = createClipStackState();
  for (let i = 0; i < MAX_CLIPS; i++) s = addClip(s, { text: `pinned ${i}`, pinned: true }, i, `p${i}`).state;
  const res = addClip(s, { text: 'new one' }, 9999, 'new');
  assert.equal(res.full, true);
  assert.equal(res.clip, null);
  assert.equal(res.evicted, 0);
  assert.equal(res.state, s);
});

test('a new capture on a full stack drops the oldest capture, not the first in the list', () => {
  let s = createClipStackState();
  for (let i = 0; i < MAX_CLIPS; i++) s = addClip(s, { text: `clip ${i}` }, i, `c${i}`).state;
  s = moveClipsTo(s, [`c${MAX_CLIPS - 1}`], 0);
  const res = addClip(s, { text: 'one more' }, 100_000, 'new');
  assert.equal(res.evicted, 1);
  const kept = new Set(res.state.clips.map((c) => c.id));
  assert.ok(kept.has('new') && kept.has(`c${MAX_CLIPS - 1}`));
  assert.ok(!kept.has('c0'), 'the oldest capture makes room');
});
