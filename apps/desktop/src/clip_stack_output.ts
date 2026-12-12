// Keep full copies in this window only. Peers reconstruct the current
// output from saved clips and a device receipt, without clipboard reads.
import { formatClips, PASTE_FORMATS, queueCurrent, type Clip, type ClipStackState, type PasteFormatId } from './clip_stack_core';
import { devicePaste } from './clip_stack_receipt';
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

/** A text selection is a manual copy, even inside the queued preview. Only
 * an exact, complete rendering can carry the original source positions. */
export function selectedOutput(text: string, preview?: StackOutput): StackOutput {
  if (preview && lines(preview.text) === lines(text)) return { ...preview, text, queue: null };
  return { text, clips: [], format: 'plain', separator: '', queue: null };
}

const reference = /@\S|\[\[|folio:\/\/doc\//iu;

/** An ordinary Markdown editor cannot remember which characters were
 * quoted. Only verified, formatter-generated tags are safe to pass through
 * as links. Never find a tag by searching a quote for matching text. */
export function canPasteInNote(
  text: string, clips: Clip[], format: PasteFormatId, owns: (clip: Clip) => boolean,
  left = '', right = '',
): boolean {
  // A partial selection can complete an existing @key or wiki link at the caret.
  const joins = (a: string, b: string) => (a.endsWith('[') && b.startsWith('[')) ||
    (/^[\p{L}\p{N}_:.-]/u.test(b) && /@[\p{L}\p{N}_:.-]*$/u.test(a));
  if (joins(left, text) || joins(text, right)) return false;
  if (!reference.test(text)) return true;
  if (!clips.length || !clips.every((c) => owns(c) && (!c.citekey || /^[A-Za-z0-9_:.-]*[A-Za-z0-9_]$/.test(c.citekey)))) return false;
  if (lines(formatClips(clips, format)) !== lines(text)) return false;
  // Re-render without the verified keys. This removes only generated tags
  // and fallback author labels. Grouping still uses the verified document
  // IDs. Identical tokens inside the passage, notes or title remain visible.
  const table = format === 'tsv' || format === 'mdtable';
  const literal = formatClips(clips.map((clip) => ({
    ...clip, citekey: '',
    // Avoid introducing a previously hidden title as the table label.
    title: table && clip.citekey ? '' : clip.title,
  })), format);
  return !reference.test(literal);
}

function sourceDigest(state: ClipStackState, revision: string, format: string) {
  const clip = queueCurrent(state);
  return stableHash([revision, format, state.queue?.ids, state.queue?.index,
    { ...clip, pinned: undefined, recaptures: undefined, tags: undefined, imageDataUrl: undefined }]);
}

/** Start a new revision even when Next/Previous returns to identical text.
 * Only a successful clipboard write can confirm this revision. */
export function prepareQueue(state: ClipStackState, before?: ClipStackState, format = state.format): ClipStackState {
  const clip = queueCurrent(state);
  if (!clip || !state.queue) return state;
  const revision = newId('queue');
  const text = formatClips([clip], format, state.separator);
  const previous = before?.queue?.receipt;
  const old = previous?.prior ?? previous;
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

function unverified(text: string, head: Clip | undefined, state: ClipStackState) {
  const clips = head ? [{ ...head, text, sourceDocId: null, sourceLibraryId: undefined, citekey: '' }] : [];
  return { ...stackOutput(clips, { ...state, format: 'plain' }), text };
}

function sameOwners(a: Clip[], b: Clip[]) {
  return a.length === b.length && a.every((c, i) => c.sourceLibraryId === b[i].sourceLibraryId &&
    c.sourceDocId === b[i].sourceDocId && c.citekey === b[i].citekey);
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

/** Compare what the user saw, even when its old confirmation is no longer
 * usable. Confirmation alone may have changed while a button was waiting. */
export function reviewedQueue(before: ClipStackState, saved: ClipStackState) {
  if (!before.queue || !saved.queue) return before.queue === saved.queue;
  const clip = queueCurrent(before);
  return !!clip && sameHead(stackOutput([clip], before, true), saved);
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
    const device = devicePaste(normalized, state);
    const unknown = () => unverified(normalized, peer?.clips[0] ?? local?.clips[0], state);
    if (device === 'unverified') return unknown();
    // A pending UI edit can still show a different queue. It can restrict
    // attribution but only the committed queue may authorize a link or step.
    if (pending?.queue && pending !== state && (!pending.queue.receipt ||
        pending.queue.receipt.revision !== state.queue?.receipt?.revision)) {
      const preview = peerPaste(normalized, pending);
      if (preview) return unverified(normalized, preview.clips[0], pending);
    }
    if (device === 'different') {
      // A restored or stale queue no longer describes the clipboard.
      if (peer) return unknown();
      return local?.queue ? { ...local, queue: null } : local;
    }
    if (device) {
      if (local && !sameOwners(local.clips, device.clips)) return unknown();
      if (device.revision !== state.queue?.receipt?.revision) {
        // Manual selections and finished queues have source evidence only.
        // They cannot authorize a step even if their text equals a queue head.
        return stackOutput(device.clips, { ...state, format: device.format });
      }
      if (!peer?.queue || !sameOwners(peer.clips, device.clips) || peer.format !== device.format) return unknown();
    }
    if (local?.queue && sameHead(local, state) && state.queue?.receipt?.confirmed) return local;
    if (!peer?.queue) return peer ?? local;
    if (local) {
      // The same visible bytes can come from two different libraries. When
      // provenance conflicts, preserve the text without assigning a paper.
      if (!sameOwners(local.clips, peer.clips)) return unknown();
      if (!device && local === this.current && !local.queue) return local;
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
