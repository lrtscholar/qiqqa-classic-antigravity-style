// Rebase the edit the reader actually made. A passive window cannot restore
// a removed clip by submitting an old snapshot or clear newly arrived clips.
import { MAX_CLIPS, removeClips, type Clip, type ClipStackState } from './clip_stack_core';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const index = (s: ClipStackState) => new Map(s.clips.map((c) => [c.id, c]));
const sameClip = (a: Clip, b: Clip) => (Object.keys({ ...a, ...b }) as (keyof Clip)[]).every((k) => same(a[k], b[k]));

function editClip(before: Clip, draft: Clip, saved: Clip): Clip | undefined {
  const next = { ...saved };
  for (const key of Object.keys({ ...before, ...draft }) as (keyof Clip)[]) {
    if (same(before[key], draft[key]) || same(saved[key], draft[key])) continue;
    if (key === 'tags') {
      const added = draft.tags.filter((tag) => !before.tags.includes(tag));
      const keep = saved.tags.filter((tag) => !before.tags.includes(tag) || draft.tags.includes(tag));
      next.tags = [...new Set([...keep, ...added])];
    } else {
      if (!same(before[key], saved[key])) return;
      Object.assign(next, { [key]: draft[key] });
    }
  }
  return next;
}

/** Undefined means the proposed edit conflicts. Never partially apply a
 * destructive change (in particular a merge that would destroy a new note). */
export function mergeClipEdits(before: ClipStackState, draft: ClipStackState, saved: ClipStackState): ClipStackState | undefined {
  const base = index(before);
  const local = index(draft);
  const next = index(saved);
  if (base.size !== before.clips.length || local.size !== draft.clips.length || next.size !== saved.clips.length) return;
  for (const [id, old] of base) {
    const proposed = local.get(id);
    const stored = next.get(id);
    if (proposed === old || (proposed && sameClip(old, proposed))) continue;
    if (!proposed) {
      if (!stored || !sameClip(stored, old)) return;
      next.delete(id);
    } else {
      if (!stored) return;
      const merged = editClip(old, proposed, stored);
      if (!merged) return;
      next.set(id, merged);
    }
  }

  const order = [...next.keys()];
  const original = [...base.keys()].filter((id) => next.has(id));
  const desired = [...local.keys()].filter((id) => base.has(id) && next.has(id));
  if (!same(original, desired)) {
    const peer = order.filter((id) => base.has(id));
    if (!same(peer, original) && !same(peer, desired)) return;
    let i = 0;
    for (const [j, id] of order.entries()) if (base.has(id)) order[j] = desired[i++];
  }
  // Insert a merged clip at its local anchor, keeping peer-only IDs in order.
  let anchor: string | undefined;
  for (let i = draft.clips.length - 1; i >= 0; i--) {
    const clip = draft.clips[i];
    if (!base.has(clip.id)) {
      if (next.has(clip.id)) return;
      next.set(clip.id, clip);
      order.splice(anchor === undefined ? order.length : order.indexOf(anchor), 0, clip.id);
    }
    if (next.has(clip.id)) anchor = clip.id;
  }
  if (order.length > MAX_CLIPS && order.length > saved.clips.length) return;
  const result = { ...saved, clips: order.map((id) => next.get(id)!) };
  for (const key of ['captureAll', 'collectionMode', 'collectionSince', 'dedupe', 'format', 'separator', 'queue'] as const) {
    if (same(before[key], draft[key]) || same(draft[key], saved[key])) continue;
    if (!same(before[key], saved[key])) return;
    Object.assign(result, { [key]: draft[key] });
  }
  return result.queue ? removeClips(result, []) : result;
}
