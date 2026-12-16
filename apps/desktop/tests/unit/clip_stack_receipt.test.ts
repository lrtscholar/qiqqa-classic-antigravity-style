import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  addClip, createClipStackState, formatClips, MAX_CLIPS, PASTE_FORMATS, queueCurrent, removeClips, startQueue, stepQueue,
  updateClip, type ClipStackState,
} from '../../src/clip_stack_core';
import { prepareQueue, reservedQueueCopy, selectedOutput, StackOutputs, stackOutput } from '../../src/clip_stack_output';
import {
  devicePaste, deviceQueueMatches, OUTPUT_PREFIX, protectOlderQueue, reserveOutput,
} from '../../src/clip_stack_receipt';
import {
  advanceQueueCopy, CLIP_STACK_KEY, commitClipStack, confirmQueueCopy, reloadClipStack, saveReviewedQueue,
} from '../../src/clip_stack_store';
import { resetLocalStoreForTests } from '../../src/local_store';
import { isSyncableSuiteKey } from '../../src/studio_vault_core';

const host = globalThis as { localStorage?: unknown };
afterEach(() => {
  delete host.localStorage;
  resetLocalStoreForTests();
});

function library(sameText = false) {
  let s = createClipStackState();
  for (const id of ['foreign', 'local']) {
    s = addClip(s, {
      text: 'Evidence ' + (sameText ? 'shared' : id), sourceDocId: 'doc-fsrs', citekey: 'ye2022stochastic',
      sourceLibraryId: id === 'foreign' ? 'peer-B' : 'default', contentType: 'quote', page: 3, note: 'Private margin',
    }, 1, id).state;
  }
  s.format = 'obsidian';
  const data = new Map<string, string>([[CLIP_STACK_KEY, JSON.stringify(s)]]);
  const fault = { writes: '', reads: false, enumeration: false };
  host.localStorage = {
    get length() { return data.size; },
    key: (i: number) => {
      if (fault.enumeration) throw new Error('Blocked');
      return [...data.keys()][i] ?? null;
    },
    getItem: (k: string) => {
      if (k.startsWith(OUTPUT_PREFIX) && fault.reads) throw new Error('Blocked');
      return data.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (k.startsWith(OUTPUT_PREFIX)) {
        if (fault.writes === 'silent') return;
        if (fault.writes === 'quota') throw new DOMException('Full', 'QuotaExceededError');
        if (fault.writes === 'confirmation' && JSON.parse(v).status === 'confirmed') return;
      }
      data.set(k, v);
    },
    removeItem: (k: string) => { if (fault.writes !== 'remove') data.delete(k); },
  };
  const receipts = () => [...data].filter(([k]) => k.startsWith(OUTPUT_PREFIX));
  return { initial: reloadClipStack(), fault, receipts, data };
}

function queued(s: ClipStackState) {
  return stackOutput([queueCurrent(s)!], { ...s, format: s.queue!.receipt!.format }, true);
}

async function first(s: ClipStackState) {
  const pending = (await saveReviewedQueue(s, startQueue(s, ['foreign', 'local'])))!;
  const output = queued(pending);
  assert.equal(reservedQueueCopy(output, pending), true);
  const device = reserveOutput(output)!;
  assert.equal(devicePaste(output.text, pending), 'unverified');
  assert.equal(device.confirm(), true);
  assert.equal(await confirmQueueCopy(output), true);
  const saved = reloadClipStack();
  assert.equal(saved.queue!.receipt!.confirmed, true);
  return { output, saved };
}

function unlinked(text: string, s: ClipStackState) {
  const peer = new StackOutputs();
  const safe = peer.match(text.replace(/\n/g, '\r\n'), s)!;
  assert.equal(safe.text, text);
  assert.ok(!safe.clips.some((clip) => clip.sourceLibraryId || clip.sourceDocId || clip.citekey));
  assert.equal(safe.queue, null);
  assert.equal(peer.mayAdvance(safe, s), false);
}

test('a manual selection keeps its ordered owners across windows without saving a second copy of any content', () => {
  const { initial, receipts } = library();
  const output = stackOutput(initial.clips.slice().reverse(), initial);
  assert.equal(reserveOutput(output)!.confirm(), true);
  assert.equal(receipts().length, 1);
  assert.equal(isSyncableSuiteKey(receipts()[0][0]), false);
  assert.doesNotMatch(JSON.stringify(receipts()), /foreign|local|Evidence|Private|peer-B|default|doc-fsrs|ye2022stochastic/);
  const peer = new StackOutputs();
  const saved = { ...initial, format: 'plain' as const, separator: ' ' };
  const match = peer.match(output.text.replace(/\n/g, '\r\n'), saved)!;
  assert.equal(match.format, 'obsidian');
  assert.deepEqual(match.clips.map((clip) => clip.sourceLibraryId), ['default', 'peer-B']);
  assert.equal(peer.mayAdvance(match, saved), false);
  assert.equal(peer.match('Ordinary paste', saved), undefined);
  unlinked(output.text, removeClips(saved, ['foreign']));
  unlinked(output.text, removeClips(saved, ['foreign', 'local']));
  unlinked(output.text, updateClip(saved, 'foreign', { sourceLibraryId: 'default' }));
});

test('selecting the current preview verbatim never republishes a queue step, even before invalidation saves', async () => {
  const { initial, receipts } = library();
  const { output, saved } = await first(initial);
  const manual = selectedOutput(output.text.replace(/\n/g, '\r\n'), output);
  assert.equal(manual.queue, null);
  assert.deepEqual(manual.clips, output.clips);
  assert.equal(reserveOutput(manual, true)!.confirm(), true);
  assert.equal(await advanceQueueCopy(output), undefined);
  assert.equal(deviceQueueMatches(saved), false);
  const peer = new StackOutputs();
  const match = peer.match(manual.text, reloadClipStack())!;
  assert.equal(match.clips[0].sourceLibraryId, 'peer-B');
  assert.equal(match.queue, null);
  assert.equal(peer.mayAdvance(match, saved), false);
  assert.equal(receipts().length, 1);
  assert.equal(await confirmQueueCopy(manual, saved.queue!.receipt), true);
  assert.equal(reloadClipStack().queue!.receipt!.confirmed, false);
});

test('a partial tag uses only a vetoing fingerprint through peer restart, deletion and quota failure', () => {
  const { initial, receipts, fault } = library();
  const preview = stackOutput([initial.clips[0]], initial);
  const part = selectedOutput('[[@ye2022stochastic]]', preview);
  assert.equal(reserveOutput(part), undefined);
  assert.equal(reserveOutput(part, true)!.confirm(), true);
  assert.equal(receipts().length, 1);
  const snapshot = receipts();
  assert.doesNotMatch(JSON.stringify(snapshot), /ye2022stochastic|peer-B|doc-fsrs|Evidence|Private/);
  assert.deepEqual(JSON.parse(snapshot[0][1]).sources, []);
  const reopened = reloadClipStack();
  unlinked(part.text, reopened);
  unlinked(part.text, removeClips(reopened, ['foreign', 'local']));
  assert.deepEqual(new StackOutputs().match(part.text, reopened)?.clips, []);
  for (const mode of ['silent', 'quota']) {
    fault.writes = mode;
    assert.equal(reserveOutput(preview, true), undefined);
    assert.deepEqual(receipts(), snapshot);
    unlinked(part.text, reloadClipStack());
  }
});

test('a draft cut cannot authorize its literal reference or advance a queue before or after native deletion', async () => {
  const { initial, receipts } = library();
  const { output, saved } = await first(initial);
  const cut = selectedOutput('Unpublished draft [@ye2022stochastic]');
  const native = reserveOutput(cut, true)!;
  assert.equal(receipts().length, 2);
  for (const candidate of [output.text, cut.text]) unlinked(candidate, reloadClipStack());
  assert.equal(await advanceQueueCopy(output), undefined);
  assert.equal(deviceQueueMatches(saved), false);
  assert.doesNotMatch(JSON.stringify(receipts()), /Unpublished|ye2022stochastic|peer-B/);
  assert.equal(native.confirm(), true);
  assert.equal(await confirmQueueCopy(cut, saved.queue!.receipt), true);
  assert.equal(receipts().length, 1);
  const after = reloadClipStack();
  assert.equal(after.queue?.index, 0);
  assert.equal(after.queue?.receipt?.confirmed, false);
  unlinked(cut.text, after);
  assert.equal(await advanceQueueCopy(output), undefined);
});

test('a refused draft cut leaves the confirmed value and its queue permission intact', async () => {
  const { initial, receipts, fault } = library();
  const { output, saved } = await first(initial);
  const previous = receipts();
  for (const mode of ['silent', 'quota']) {
    fault.writes = mode;
    assert.equal(reserveOutput(selectedOutput('New draft'), true), undefined);
    assert.deepEqual(receipts(), previous);
    assert.equal(deviceQueueMatches(saved), true);
    const match = new StackOutputs().match(output.text, reloadClipStack())!;
    assert.equal(match.clips[0].sourceLibraryId, 'peer-B');
    assert.equal(match.queue?.receipt?.revision, output.queue?.receipt?.revision);
  }
});

test('Copy can recover after ten interrupted native events without dropping any possible earlier output', () => {
  const { initial, receipts } = library();
  const interrupted = Array.from({ length: 10 }, (_, i) => 'Draft ' + i + ' [@ye2022stochastic]');
  for (const text of interrupted) assert.ok(reserveOutput(selectedOutput(text), true));
  assert.equal(reserveOutput(selectedOutput('Another selection'), true), undefined);
  const prior = receipts();
  const verified = stackOutput([initial.clips.find((c) => c.id === 'local')!], initial);
  assert.equal(reserveOutput(verified)!.reject(), true);
  assert.deepEqual(receipts(), prior);
  for (const text of interrupted) unlinked(text, reloadClipStack());
  assert.equal(reserveOutput(verified)!.confirm(), true);
  assert.equal(receipts().length, 1);
  assert.doesNotMatch(JSON.stringify(receipts()), /Draft|ye2022stochastic|doc-fsrs/);
  const peer = reloadClipStack();
  for (const text of interrupted) unlinked(text, peer);
  const match = new StackOutputs().match(verified.text, peer)!;
  assert.equal(match.clips[0].sourceLibraryId, 'default');
  assert.equal(match.queue, null);
  assert.equal(reserveOutput(selectedOutput('Another selection'), true)!.confirm(), true);
  unlinked('Another selection', reloadClipStack());
});

test('a manual replacement with identical text cannot grant the peer queue a link or a step', async () => {
  const { initial } = library(true);
  const { output, saved } = await first(initial);
  const oldPeer = new StackOutputs();
  const accepted = oldPeer.match(output.text, saved)!;
  assert.equal(oldPeer.mayAdvance(accepted, saved), true);
  const manual = stackOutput([saved.clips[1]], saved);
  assert.equal(manual.text, output.text);
  const replacement = reserveOutput(manual)!;
  unlinked(output.text, saved);
  assert.equal(await advanceQueueCopy(accepted), undefined);
  assert.equal(replacement.confirm(), true);
  assert.equal(deviceQueueMatches(saved), false);
  assert.equal(await advanceQueueCopy(accepted), undefined);
  assert.equal(oldPeer.match(output.text, saved)?.clips[0].sourceLibraryId, undefined);
  const fresh = new StackOutputs().match(output.text, saved)!;
  assert.equal(fresh.clips[0].sourceLibraryId, 'default');
  assert.equal(fresh.queue, null);
});

test('denied replacement then Stop and automatic Finish preserve the actual output after the queue is gone', async () => {
  const { initial, receipts } = library();
  const { output } = await first(initial);
  const pending = (await advanceQueueCopy(output))!;
  const next = queued(pending);
  const replacement = reserveOutput(next)!;
  for (const text of [output.text, next.text]) unlinked(text, pending);
  assert.equal(replacement.reject(), true);
  const stopped = (await saveReviewedQueue(pending, { ...pending, queue: null }))!;
  assert.equal(stopped.queue, null);
  assert.equal(receipts().length, 1);
  const old = new StackOutputs().match(output.text, reloadClipStack())!;
  assert.equal(old.clips[0].sourceLibraryId, 'peer-B');
  assert.equal(old.queue, null);
  const reversed = (await saveReviewedQueue(stopped, startQueue(stopped, ['local', 'foreign'])))!;
  const last = (await saveReviewedQueue(reversed, stepQueue(reversed)))!;
  const final = queued(last);
  assert.equal(reserveOutput(final)!.confirm(), true);
  assert.equal(await confirmQueueCopy(final), true);
  assert.equal((await advanceQueueCopy(final))!.queue, null);
  assert.equal(new StackOutputs().match(final.text, reloadClipStack())!.clips[0].sourceLibraryId, 'peer-B');
  assert.equal(receipts().length, 1);
});

test('reviewed Retry refreshes an edited head in its original format and rejects a second intervening edit', async () => {
  const { initial, receipts } = library();
  const { output } = await first(initial);
  const denied = (await advanceQueueCopy(output))!;
  assert.equal(reserveOutput(queued(denied))!.reject(), true);
  const edit = { ...updateClip(denied, 'local', { note: 'Reviewed note' }), format: 'plain' as const };
  assert.equal(await commitClipStack(edit, undefined, denied), true);
  const shown = reloadClipStack();
  const pending = updateClip(shown, 'local', { note: 'Peer edit' });
  assert.equal(await commitClipStack(pending, undefined, shown), true);
  assert.equal(await saveReviewedQueue(shown, shown, true), undefined);
  const current = reloadClipStack();
  assert.equal(queueCurrent(current)!.note, 'Peer edit');
  const retry = (await saveReviewedQueue(current, current, true))!;
  assert.notEqual(retry.queue!.receipt!.revision, denied.queue!.receipt!.revision);
  assert.deepEqual(retry.queue!.receipt!.prior, denied.queue!.receipt!.prior);
  assert.equal(retry.format, 'plain');
  assert.equal(retry.queue!.receipt!.format, 'obsidian');
  const revised = queued(retry);
  assert.match(revised.text, /Peer edit/);
  assert.equal(reservedQueueCopy(revised, retry), true);
  const copy = reserveOutput(revised)!;
  unlinked(output.text, retry);
  assert.equal(copy.confirm(), true);
  assert.equal(await confirmQueueCopy(revised), true);
  assert.equal(receipts().length, 1);
  assert.equal(reloadClipStack().queue?.receipt?.confirmed, true);
  assert.equal(new StackOutputs().match(output.text, reloadClipStack()), undefined);
});

test('removing the tail leaves a retryable first clip and never revives old proof', async () => {
  const { initial } = library();
  const { output, saved } = await first(initial);
  assert.equal(await commitClipStack(removeClips(saved, ['local']), undefined, saved), true);
  const smaller = reloadClipStack();
  assert.equal(smaller.queue?.receipt?.confirmed, false);
  assert.equal(await advanceQueueCopy(output), undefined);
  const retry = (await saveReviewedQueue(smaller, smaller, true))!;
  const revised = queued(retry);
  assert.equal(output.text, revised.text);
  assert.equal(reserveOutput(revised)!.confirm(), true);
  assert.equal(await confirmQueueCopy(revised), true);
  assert.equal(await advanceQueueCopy(output), undefined);
  assert.equal((await advanceQueueCopy(revised))!.queue, null);
});

test('evicting an earlier clip at capacity preserves the reviewed queue position for a fresh Retry', async () => {
  const { initial, data } = library();
  const full = { ...initial, dedupe: false, clips: [
    ...initial.clips,
    ...Array.from({ length: MAX_CLIPS - 2 }, (_, index) => ({
      ...initial.clips[0], id: 'extra-' + index, createdAt: 2 + index,
    })),
  ] };
  const prior = prepareQueue(stepQueue(startQueue(full, ['foreign', 'local'])));
  prior.queue!.receipt!.confirmed = true;
  data.set(CLIP_STACK_KEY, JSON.stringify(prior));
  const copied = queued(prior);
  assert.equal(reserveOutput(copied)!.confirm(), true);
  const next = addClip(prior, { text: 'New evidence' }, MAX_CLIPS + 2, 'last');
  assert.equal(next.evicted, 1);
  assert.deepEqual(next.state.queue?.ids, ['local']);
  assert.equal(next.state.queue?.index, 0);
  assert.equal(await commitClipStack(next.state, undefined, prior), true);
  const saved = reloadClipStack();
  assert.equal(saved.queue!.receipt!.confirmed, false);
  assert.equal(new StackOutputs().match(copied.text, saved)?.queue, null);
  const retry = (await saveReviewedQueue(saved, saved, true))!;
  const revised = queued(retry);
  assert.equal(revised.text, copied.text);
  assert.equal(reserveOutput(revised)!.confirm(), true);
  assert.equal(await confirmQueueCopy(revised), true);
  assert.equal(reloadClipStack().queue!.receipt!.confirmed, true);
});

test('failed reservation, confirmation and retirement protect every possible current value until a successful replacement', () => {
  const { initial, fault, receipts } = library();
  const a = stackOutput([initial.clips[0]], initial);
  const b = stackOutput([initial.clips[1]], initial);
  assert.equal(reserveOutput(a)!.confirm(), true);
  for (const refusal of ['quota', 'silent']) {
    fault.writes = refusal;
    assert.equal(reserveOutput(b), undefined);
    assert.equal(receipts().length, 1);
    assert.equal(new StackOutputs().match(a.text, initial)?.clips[0].sourceLibraryId, 'peer-B');
  }
  for (const refusal of ['confirmation', 'remove']) {
    fault.writes = refusal;
    assert.equal(reserveOutput(b)!.confirm(), false);
    for (const text of [a.text, b.text]) unlinked(text, initial);
  }
  fault.writes = '';
  assert.equal(reserveOutput(b)!.confirm(), true);
  assert.equal(receipts().length, 1);
  assert.equal(devicePaste(a.text, initial), 'different');
  for (const prop of ['enumeration', 'reads'] as const) {
    fault[prop] = true;
    unlinked(b.text, initial);
    assert.equal(reserveOutput(a), undefined);
    fault[prop] = false;
  }
});

test('a native collection overlapping a permission prompt cannot be erased by a late confirmation', () => {
  const { initial, receipts } = library();
  const a = stackOutput([initial.clips[0]], initial);
  const b = stackOutput(initial.clips, initial);
  const late = reserveOutput(a)!;
  const native = reserveOutput(b, true)!;
  assert.equal(native.confirm(), true);
  assert.equal(late.confirm(), true);
  for (const text of [a.text, b.text]) unlinked(text, initial);
  assert.equal(receipts().length, 2);
  assert.equal(reserveOutput(a)!.confirm(), true);
  assert.equal(receipts().length, 1);
});

test('upgrade safeguards the legacy head in any format or both sides of an unresolved queue in one verified save', () => {
  const { initial, receipts } = library();
  const legacy = startQueue(initial, ['foreign', 'local']);
  assert.equal(protectOlderQueue(legacy), true);
  assert.equal(receipts().length, 1);
  for (const { id } of PASTE_FORMATS) unlinked(formatClips([initial.clips[0]], id), initial);
  const next = library();
  const firstHead = prepareQueue(legacy);
  const other = prepareQueue(stepQueue(firstHead), firstHead);
  assert.equal(protectOlderQueue(other), true);
  for (const state of [firstHead, other]) unlinked(queued(state).text, next.initial);
  assert.equal(next.receipts().length, 1);
  assert.doesNotMatch(JSON.stringify(next.receipts()), /foreign|local|Evidence|Private|peer-B|doc-fsrs|ye2022stochastic/);
});
