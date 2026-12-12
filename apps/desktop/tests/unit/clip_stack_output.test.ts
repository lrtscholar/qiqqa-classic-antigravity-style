import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addClip, createClipStackState, parseClipStackState, startQueue, stepQueue, type ClipStackState } from '../../src/clip_stack_core';
import { matchesQueueWrite, prepareQueue, StackOutputs, stackOutput } from '../../src/clip_stack_output';
import { advanceQueueCopy, CLIP_STACK_KEY, confirmQueueCopy, reloadClipStack } from '../../src/clip_stack_store';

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

test('shared confirmation restores the original queue format and source without a stored copy of the text', () => {
  const started = prepareQueue(queued());
  const first = stackOutput([started.clips[0]], started, true);
  const r = started.queue!.receipt!;
  assert.equal(r.confirmed, false);
  assert.doesNotMatch(JSON.stringify(r), /Excerpt|peer-B|same-key|same-id/);
  r.confirmed = true;
  const reloaded = parseClipStackState(JSON.parse(JSON.stringify({ ...started, format: 'plain' })))!;
  const peer = new StackOutputs();
  const output = peer.match(first.text.replace(/\n/g, '\r\n'), reloaded)!;
  assert.equal(output.format, 'obsidian');
  assert.equal(output.clips[0].sourceLibraryId, 'peer-B');
  assert.equal(matchesQueueWrite(output, reloaded), true);
  assert.equal(peer.mayAdvance(output, reloaded), true);
  assert.equal(peer.match(first.text + '!', reloaded), undefined);
  assert.equal(matchesQueueWrite(output, prepareQueue(queued())), false);
  assert.equal(peer.mayAdvance(output, prepareQueue(queued())), false);
});

test('missing, pending, malformed or changed receipts guard the passage without granting a paper link or a step', () => {
  const started = prepareQueue(queued());
  const text = stackOutput([started.clips[0]], started).text;
  const receipt = started.queue!.receipt!;
  for (const source of [
    {}, { receipt }, { receipt: { ...receipt, revision: 'bad', confirmed: true } },
    { receipt: { ...receipt, source: 'f'.repeat(16), confirmed: true } },
    { receipt: { ...receipt, digest: 'f'.repeat(16), confirmed: true } },
  ]) {
    const state = parseClipStackState({ ...started, format: 'plain', queue: { ids: ['a', 'b'], index: 0, ...source } })!;
    const window = new StackOutputs();
    const guarded = window.match(text, state)!;
    assert.equal(guarded.text, text);
    assert.equal(guarded.clips[0].sourceLibraryId, undefined);
    assert.equal(window.mayAdvance(guarded, state), false);
  }
  receipt.confirmed = true;
  started.clips[0].text = 'A different passage';
  const stale = new StackOutputs().match(text, started)!;
  assert.equal(stale.text, text);
  assert.equal(stale.clips[0].sourceLibraryId, undefined);
  assert.equal(stale.queue, null);
});

test('a local selection with identical bytes but a different library cannot authorize a peer queue', () => {
  const state = prepareQueue(queued());
  state.queue!.receipt!.confirmed = true;
  const copies = new StackOutputs();
  const local = stackOutput([{ ...state.clips[0], sourceLibraryId: 'default' }], state);
  copies.begin(local)();
  const matched = copies.match(local.text, state)!;
  assert.equal(matched.clips[0].sourceLibraryId, undefined);
  assert.equal(copies.mayAdvance(matched, state), false);
});

test('the Stack writer lets only one peer advance the same confirmed revision and refuses delayed confirmations', async () => {
  const state = prepareQueue(queued());
  const first = stackOutput([state.clips[0]], state, true);
  const data = new Map([[CLIP_STACK_KEY as string, JSON.stringify(state)]]);
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v),
  };
  reloadClipStack();
  assert.equal(await advanceQueueCopy(first), undefined);
  await confirmQueueCopy(first);
  const confirmed = reloadClipStack();
  const a = new StackOutputs().match(first.text, confirmed)!;
  const b = new StackOutputs().match(first.text, confirmed)!;
  assert.equal((await advanceQueueCopy(a))?.queue?.index, 1);
  assert.equal(await advanceQueueCopy(b), undefined);
  await confirmQueueCopy(first);
  assert.equal(reloadClipStack().queue?.receipt?.confirmed, false);
  const next = reloadClipStack();
  await confirmQueueCopy(stackOutput([next.clips[1]], next, true));
  assert.equal(reloadClipStack().queue?.receipt?.confirmed, true);
  await confirmQueueCopy();
  assert.equal(reloadClipStack().queue?.receipt?.confirmed, false);
});
