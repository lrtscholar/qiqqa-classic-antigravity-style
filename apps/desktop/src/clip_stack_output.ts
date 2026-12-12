// Keep full copies in this window only. Peers can reconstruct the current
// queued output from the shared clip and a receipt, without clipboard reads.
import { formatClips, PASTE_FORMATS, queueCurrent, type Clip, type ClipStackState } from './clip_stack_core';
import { stableHash } from './import_merge_core';
import { newId } from './new_id';

export function stackOutput(clips: Clip[], state: ClipStackState, queued = false) {
  const { format, separator, queue } = state;
  return {
    text: formatClips(clips, format, separator),
    clips: clips.map((c) => ({ ...c, tags: [...c.tags], imageDataUrl: null })),
    format, separator,
    queue: queued && queue ? { ...queue, ids: [...queue.ids] } : null,
  };
}
export type StackOutput = ReturnType<typeof stackOutput>;

const lines = (s: string) => s.replace(/\r\n?/g, '\n');

function sourceDigest(state: ClipStackState, revision: string, format: string) {
  const clip = queueCurrent(state);
  return stableHash([revision, format, state.queue?.ids, state.queue?.index,
    { ...clip, pinned: undefined, recaptures: undefined, tags: undefined, imageDataUrl: undefined }]);
}

/** Start a new revision even when Next/Previous returns to identical text.
 * Only a successful clipboard write can confirm this revision. */
export function prepareQueue(state: ClipStackState, before?: ClipStackState): ClipStackState {
  const clip = queueCurrent(state);
  if (!clip || !state.queue) return state;
  const revision = newId('queue');
  const { format, separator } = state;
  const text = formatClips([clip], format, separator);
  const old = before?.queue?.receipt;
  const receipt = { revision, format, source: sourceDigest(state, revision, format),
    digest: stableHash([revision, lines(text)]), confirmed: false,
    ...(old && { prior: { revision: old.revision, digest: old.digest } }) };
  return { ...state, queue: { ...state.queue, receipt } };
}

export function sameQueueSource(state: ClipStackState) {
  const r = state.queue?.receipt;
  return !!r && r.source === sourceDigest(state, r.revision, r.format);
}

export function matchesQueueWrite(output: StackOutput, state: ClipStackState) {
  const r = state.queue?.receipt;
  return !!r && r.revision === output.queue?.receipt?.revision && r.format === output.format &&
    r.digest === stableHash([r.revision, lines(output.text)]) && sameHead(output, state) && sameQueueSource(state);
}

/** Both possible clipboard values must be protected before replacing either. */
export function reservedQueueCopy(output: StackOutput, state: ClipStackState) {
  const receipt = state.queue?.receipt;
  const expected = output.queue?.receipt;
  return !!receipt && !receipt.confirmed && receipt.prior?.revision === expected?.prior?.revision &&
    receipt.prior?.digest === expected?.prior?.digest && matchesQueueWrite(output, state);
}

function unverified(text: string, head: Clip, state: ClipStackState) {
  return stackOutput([{ ...head, text, sourceLibraryId: undefined }], { ...state, format: 'plain' });
}

function peerPaste(text: string, state: ClipStackState) {
  const head = queueCurrent(state);
  if (!head || !text) return;
  const r = state.queue?.receipt;
  if (r?.prior && r.prior.digest === stableHash([r.prior.revision, text])) return unverified(text, head, state);
  const sameText = r && r.digest === stableHash([r.revision, text]);
  if (r?.confirmed && sameText && sameQueueSource(state)) {
    const restored = stackOutput([head], { ...state, format: r.format }, true);
    // A digest alone must never authorize a link or an automatic step.
    if (lines(restored.text) === text) return restored;
  }
  // A legacy or pending queue is not proof of ownership. Protect its text
  // even after a format change or a head edit, without linking or stepping.
  if (sameText || PASTE_FORMATS.some(({ id }) => (!r?.confirmed || id === r.format) &&
    lines(formatClips([head], id, state.separator)) === text)) {
    return unverified(text, head, state);
  }
}

function sameHead(output: StackOutput, state: ClipStackState) {
  const { queue, clips } = output;
  if (!queue || !state.queue || queue.receipt?.revision !== state.queue.receipt?.revision ||
      queue.index !== state.queue.index || queue.ids.length !== state.queue.ids.length ||
      queue.ids.some((id, i) => id !== state.queue!.ids[i])) return false;
  const head = queueCurrent(state);
  if (!head || head.id !== clips[0]?.id) return false;
  // Pinning, tagging and recapture counts don't change what was copied.
  // Compare the passage and source, including any file-specific identity.
  const original = clips[0];
  const fields = new Set([...Object.keys(head), ...Object.keys(original)] as (keyof Clip)[]);
  for (const key of fields) {
    if (key === 'tags' || key === 'pinned' || key === 'recaptures' || key === 'imageDataUrl') continue;
    if (head[key] !== original[key]) return false;
  }
  return true;
}

export class StackOutputs {
  private current?: StackOutput;
  private eligible?: StackOutput;
  private generation = 0;
  private readonly recent = new Map<string, StackOutput>();

  /** Capture before the permission prompt and publish only after success.
   * A late write may still need protection, but cannot retake the queue. */
  begin(output: StackOutput) {
    const generation = ++this.generation;
    return () => {
      const key = lines(output.text);
      const latest = generation === this.generation;
      if (latest) {
        this.current = output;
        this.eligible = output.queue ? output : undefined;
      }
      if (!key || (!latest && this.recent.has(key))) return;
      this.recent.delete(key);
      this.recent.set(key, output);
      // A clipboard manager can replay an earlier write. Bound these
      // short-lived receipts by total text as well as by count.
      let size = 0, count = 0;
      for (const [text, value] of [...this.recent].reverse()) {
        size += text.length;
        if (++count > 16 || size > 1_000_000) {
          if (value !== this.current) this.recent.delete(text);
        }
      }
    };
  }

  /** Ordinary copy/cut invalidates automatic advancement without observing
   * the user's selection. Its text is never added to these receipts. */
  replaced() {
    ++this.generation;
    this.current = this.eligible = undefined;
  }

  observe(state: ClipStackState) {
    if (this.eligible && !sameHead(this.eligible, state)) this.eligible = undefined;
  }

  match(text: string, state?: ClipStackState, pending?: ClipStackState) {
    const normalized = lines(text);
    const local = this.recent.get(normalized);
    if (!state || !normalized) return local;
    const peer = peerPaste(normalized, state);
    // A pending UI edit can still show a different queue. It can restrict
    // attribution but only the committed queue may authorize a link or step.
    if (pending?.queue && pending !== state && (!pending.queue.receipt ||
        pending.queue.receipt.revision !== state.queue?.receipt?.revision)) {
      const preview = peerPaste(normalized, pending);
      if (preview) return unverified(normalized, preview.clips[0], pending);
    }
    if (local?.queue && sameHead(local, state)) return local;
    if (!peer?.queue) return peer ?? local;
    if (local) {
      // The same visible bytes can come from two different libraries. When
      // provenance conflicts, preserve the text without assigning a paper.
      const a = local.clips[0], b = peer.clips[0];
      if (local.clips.length !== 1 || a.sourceLibraryId !== b.sourceLibraryId ||
          a.sourceDocId !== b.sourceDocId || a.citekey !== b.citekey) {
        return unverified(normalized, b, state);
      }
      if (local === this.current && !local.queue) return local;
    }
    this.begin(peer)();
    return peer;
  }

  mayAdvance(output: StackOutput, state: ClipStackState) {
    if (this.eligible !== output) return false;
    this.observe(state);
    return this.eligible === output;
  }

  isCurrent(output: StackOutput) {
    return this.current === output;
  }
}
