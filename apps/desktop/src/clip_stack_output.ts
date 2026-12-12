// Only Stack outputs that this window has written. Never poll the clipboard,
// persist a second history or retain image payloads for a plain-text paste.
import { formatClips, queueCurrent, type Clip, type ClipStackState } from './clip_stack_core';

export function stackOutput(clips: Clip[], state: ClipStackState, queued = false) {
  const { format, separator, queue } = state;
  return {
    text: formatClips(clips, format, separator),
    clips: clips.map((c) => ({ ...c, tags: [...c.tags], imageDataUrl: null })),
    format, separator,
    queue: queued && queue ? { ids: [...queue.ids], index: queue.index } : null,
  };
}
export type StackOutput = ReturnType<typeof stackOutput>;

const lines = (s: string) => s.replace(/\r\n?/g, '\n');

function sameHead(output: StackOutput, state: ClipStackState) {
  const { queue, clips } = output;
  if (!queue || !state.queue || queue.index !== state.queue.index || queue.ids.length !== state.queue.ids.length ||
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

  match(text: string) {
    return this.recent.get(lines(text));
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
