import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addClip, clearUnpinned, createClipStackState, diffClipChange, mergeClips,
  moveClip, removeClips, revertClipChange, startQueue, updateClip, type ClipStackState,
} from '../../src/clip_stack_core';
import { clipLocator } from '../../src/clip_stack_capture';
import { filterClips, formatClips, paperGroups, parseClipStackState } from '../../src/clip_stack_core';
import { mergeClipEdits } from '../../src/clip_stack_merge';
import { isSyncableSuiteKey } from '../../src/studio_vault_core';
import { PENDING_CLIP_PREFIX, CLIP_STACK_KEY } from '../../src/clip_stack_store';
import { stableHash } from '../../src/import_merge_core';
import { OFFICE_WRITERS } from '../../src/office_store_lock';
import { restoredRevisions } from '../../src/clip_stack_restore';

test('a recovery copy stays on this device while the saved clip stack belongs to the vault', () => {
  assert.equal(isSyncableSuiteKey(CLIP_STACK_KEY), true);
  assert.equal(isSyncableSuiteKey(PENDING_CLIP_PREFIX + 'clip-d886076c-78c3-4469-ad04-5d5f04682abc'), false);
});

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

test('restoring and clearing Office data reserves each editor revision without storing the text', () => {
  for (const { key, name } of Object.values(OFFICE_WRITERS)) {
    const raw = JSON.stringify({ title: 'private writing' });
    assert.deepEqual(restoredRevisions({}, { [key]: raw }), [{ name, before: stableHash(null), after: stableHash(raw) }]);
    assert.deepEqual(restoredRevisions({ [key]: raw }, {}), [{ name, before: stableHash(raw), after: stableHash(null) }]);
    assert.deepEqual(restoredRevisions({ [key]: raw }, { [key]: raw }), []);
  }
});

test('a restore gates the same clip writer, including deletion, without a receipt containing notes', () => {
  const raw = JSON.stringify(updateClip(base, 'b', { note: 'private' }));
  assert.deepEqual(restoredRevisions({ folio_clip_stack_v1: raw }, {}), [
    { name: 'folio-clip-stack', before: stableHash(raw), after: stableHash(null) },
  ]);
});

test('a recapture fills a missing comment and keeps distinct notes, crops and pages through undo', () => {
  const passage = { text: 'Paired words', sourceDocId: 'same', page: 7 };
  const plain = addClip(createClipStackState(), passage, 0, 'a').state;
  const note = { ...passage, note: 'method', imageDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgEGkCAACuAJdPlKPaAAAAAElFTkSuQmCC' };
  const noted = addClip(plain, note, 1, 'b');
  assert.equal(noted.duplicate, true);
  assert.equal(noted.clip?.id, 'a');
  assert.equal(noted.clip?.note, 'method');
  assert.equal(noted.clip?.imageDataUrl, note.imageDataUrl);
  const empty = removeClips(noted.state, ['a']);
  for (const other of [{ note: 'result' }, { page: 8 }, { pageEnd: 8 }, { imageDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNg2NkEAAH4ATyYaS2jAAAAAElFTkSuQmCC' }]) {
    const input = { ...note, ...other };
    assert.equal(addClip(noted.state, input, 2, 'c').duplicate, false);
    const recaptured = addClip(empty, input, 2, 'c').state;
    const undone = revertClipChange(recaptured, diffClipChange(noted.state, empty));
    assert.equal(undone.state.clips.length, 2);
    assert.deepEqual(ids(undone.state).sort(), ['a', 'c']);
  }
});

const firstLink = 'folio://doc/one?page=2&rect=0.1%2C0.2%2C0.3%2C0.1&ann=first';
const secondLink = firstLink.replace('0.2', '0.5').replace('first', 'second');

test('the same passage can refer to separate colors and annotation rectangles', () => {
  const original = { sourceDocId: 'one', page: 2, text: 'Same quote', note: 'sample note', highlightColor: '#cc0000', provenanceUrl: firstLink };
  const first = addClip(createClipStackState(), original, 1, 'a').state;
  assert.equal(first.clips[0].provenanceUrl, firstLink);
  const deleted = removeClips(first, ['a']);
  for (const diff of [{ provenanceUrl: secondLink }, { highlightColor: '#009900' }]) {
    const other = { ...original, ...diff };
    const changed = addClip(first, other, 2, 'b');
    assert.equal(changed.duplicate, false);
    const recapture = addClip(deleted, other, 2, 'b').state;
    const restored = revertClipChange(recapture, diffClipChange(first, deleted));
    assert.equal(restored.folded, 0);
    assert.deepEqual(ids(restored.state).sort(), ['a', 'b']);
    const complete = parseClipStackState(JSON.parse(JSON.stringify(changed.state)))!;
    assert.equal(complete.clips[1].provenanceUrl, other.provenanceUrl);
    assert.equal(complete.clips[1].highlightColor, other.highlightColor);
    assert.equal(mergeClips(complete, ['a', 'b'], 3, 'c').clips[0].provenanceUrl,
      other.provenanceUrl === firstLink ? firstLink : undefined);
  }
});

test('unsafe, ambiguous and unrelated deep links never become annotation jumps', () => {
  const origin = { sourceDocId: 'one', page: 2 };
  assert.equal(clipLocator(firstLink, origin), firstLink);
  for (const url of [
    'https://example.org/x', 'folio://doc/%ZZ?page=2', firstLink + '&page=2', firstLink + '&library=other',
    firstLink + '&ann=second', firstLink + '#x', firstLink.replace('one?', 'two?'),
    firstLink.replace('0.2', '-1'), firstLink.replace('0.1', 'NaN'), firstLink.replace('page=2', 'page=3'),
  ]) assert.equal(clipLocator(url, origin), undefined, url);
});

test('undo recovers an original passage on its own page even after a second copy elsewhere', () => {
  const input = { sourceDocId: 'paper', page: 22, text: 'Text A' };
  const first = addClip(createClipStackState(), input, 1, 'a').state;
  const edited = updateClip(first, 'a', { text: 'Text B' });
  const later = addClip(edited, { ...input, page: 34 }, 2, 'b').state;
  const outcome = revertClipChange(later, diffClipChange(first, edited));
  assert.equal(outcome.keptEditText, 0);
  assert.deepEqual(outcome.state.clips.map((c) => [c.page, c.text]), [[22, 'Text A'], [34, 'Text A']]);
});

test('identical document IDs from two libraries stay independently selectable and cited', () => {
  const paired = updateClip(updateClip(base, 'a', { authors: 'Anna Allen', year: 2017, title: 'First work' }),
    'b', { authors: 'Bob Becker', year: 2020, title: 'Second work' });
  const groups = paperGroups(paired.clips);
  assert.equal(groups.length, 2);
  for (const [i, group] of groups.entries()) {
    assert.deepEqual(filterClips(paired.clips, { paperKey: group.key }).map((c) => c.id), [paired.clips[i].id]);
  }
  for (const format of ['ieee', 'apa', 'chicago'] as const) {
    const text = formatClips(paired.clips, format);
    assert.match(text, /Allen/);
    assert.match(text, /Becker/);
    if (format === 'ieee') assert.match(text, /\[2\]/);
  }
});
