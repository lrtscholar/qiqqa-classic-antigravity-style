import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addClip, createClipStackState, startQueue, stepQueue, type ClipStackState } from '../../src/clip_stack_core';
import { StackOutputs, stackOutput } from '../../src/clip_stack_output';

function queued(): ClipStackState {
  let state = createClipStackState();
  for (const id of ['a', 'b']) state = addClip(state, {
    text: 'Excerpt ' + id, sourceLibraryId: id === 'a' ? 'peer-B' : 'default',
    sourceDocId: 'same-id', citekey: 'same-key', page: 3, contentType: 'quote',
  }, 1, id).state;
  return startQueue({ ...state, format: 'obsidian' }, ['a', 'b']);
}

test('the exact written passage and library survive format, separator, pin and preference changes', () => {
  const s = queued();
  const output = stackOutput([s.clips[0]], s, true);
  const copies = new StackOutputs();
  copies.begin(output)();
  const current: ClipStackState = { ...s, separator: '---', format: 'plain', captureAll: false, dedupe: !s.dedupe,
    clips: s.clips.map((c) => ({ ...c, pinned: true })) };
  copies.observe(current);
  assert.equal(copies.match(output.text.replace(/\n/g, '\r\n')), output);
  assert.equal(copies.match(output.text + ' '), undefined);
  assert.equal(copies.match(s.clips[0].text), undefined);
  assert.equal(output.format, 'obsidian');
  assert.equal(output.clips[0].sourceLibraryId, 'peer-B');
  assert.equal(copies.mayAdvance(output, current), true);
  s.clips[0].sourceLibraryId = 'default';
  s.clips[0].text = 'replaced';
  assert.equal(output.clips[0].text, 'Excerpt a');
  assert.equal(output.clips[0].sourceLibraryId, 'peer-B');
});

test('stop, reorder, manual step, deletion, changed passage and rename retire advancement even after undo', () => {
  const s = queued();
  for (const state of [
    { ...s, queue: null }, startQueue(s, ['b', 'a']), stepQueue(s), { ...s, clips: s.clips.slice(1) },
    ...[{ text: 'edited' }, { citekey: 'other' }, { sourceLibraryId: 'default' }, { sourceDocId: 'other' }, { page: 5 }]
      .map((change) => ({ ...s, clips: [{ ...s.clips[0], ...change }, s.clips[1]] })),
  ]) {
    const copies = new StackOutputs();
    const output = stackOutput([s.clips[0]], s, true);
    copies.begin(output)();
    copies.observe(state);
    assert.equal(copies.match(output.text), output);
    assert.equal(copies.mayAdvance(output, s), false);
  }
});

test('a failed write leaves the last receipt alone and a copied selection cannot advance a queue', () => {
  const s = queued();
  const copies = new StackOutputs();
  const output = stackOutput([s.clips[0]], s, true);
  copies.begin(output)();
  const selection = stackOutput(s.clips, s);
  copies.begin(selection); // Rejected clipboard write, so no confirmation.
  assert.equal(copies.match(selection.text), undefined);
  assert.equal(copies.mayAdvance(output, s), true);
  copies.begin(selection)();
  assert.equal(copies.match(output.text), output);
  assert.equal(copies.mayAdvance(output, s), false);
  assert.equal(copies.mayAdvance(selection, s), false);
  const manual = stackOutput([s.clips[0]], s);
  copies.begin(manual)();
  assert.equal(copies.match(output.text), manual);
  assert.equal(copies.mayAdvance(manual, s), false);
});

test('out-of-order acknowledgements retain protection without reviving a superseded head', () => {
  const s = queued();
  const copies = new StackOutputs();
  const a = stackOutput([s.clips[0]], s, true);
  const b = stackOutput([s.clips[1]], stepQueue(s), true);
  const late = copies.begin(a);
  copies.begin(b)();
  late();
  assert.equal(copies.match(a.text), a);
  assert.equal(copies.mayAdvance(a, s), false);
  assert.equal(copies.mayAdvance(b, stepQueue(s)), true);
  copies.replaced();
  assert.equal(copies.mayAdvance(b, stepQueue(s)), false);
  assert.equal(copies.match(b.text), b);
});
