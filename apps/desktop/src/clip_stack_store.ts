// Scholarly Clipboard Manager — persisted state, change listeners and undo.
//
// One store shared by the dockable pane, the Ctrl+Shift+V picker and the capture hooks. Every
// mutation goes through `commit`, which saves through local_store (failures reach the status bar)
// and notifies subscribers so open views re-render.

import {
  addClip,
  createClipStackState,
  parseClipStackState,
  type AddClipResult,
  type ClipInput,
  type ClipStackState,
} from './clip_stack_core';
import { loadLocalJson, saveLocalJson } from './local_store';
import { newId } from './new_id';

export const CLIP_STACK_KEY = 'folio_clip_stack_v1';

let current: ClipStackState | null = null;
const listeners = new Set<(s: ClipStackState) => void>();
/** States before destructive changes (clear, delete, merge), newest last. */
const undoStack: { label: string; state: ClipStackState }[] = [];
const MAX_UNDO = 20;

export function getClipStack(): ClipStackState {
  if (!current) {
    current = loadLocalJson(CLIP_STACK_KEY, 'the clipboard stack', parseClipStackState, createClipStackState);
  }
  return current;
}

/** Re-reads the stored stack (after a vault restore replaced it). */
export function reloadClipStack(): ClipStackState {
  current = null;
  const s = getClipStack();
  for (const cb of listeners) cb(s);
  return s;
}

export function subscribeClipStack(cb: (s: ClipStackState) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/**
 * Replaces the state, saves it and notifies views. Pass `undoLabel` for destructive changes so
 * the previous state can be restored with undoClipStack(). Returns false when the save failed
 * (the change still applies for this session and the failure is reported by local_store).
 */
export function commitClipStack(next: ClipStackState, undoLabel?: string): boolean {
  const prev = getClipStack();
  if (undoLabel) {
    undoStack.push({ label: undoLabel, state: prev });
    if (undoStack.length > MAX_UNDO) undoStack.shift();
  }
  current = next;
  const ok = saveLocalJson(CLIP_STACK_KEY, next, 'the clipboard stack');
  for (const cb of listeners) cb(next);
  return ok;
}

export function canUndoClipStack(): string | null {
  return undoStack.length ? undoStack[undoStack.length - 1].label : null;
}

/** Restores the state before the last destructive change. Returns its label, or null. */
export function undoClipStack(): string | null {
  const last = undoStack.pop();
  if (!last) return null;
  // Keep clips captured since then: they were added after the undo point.
  const now = getClipStack();
  const known = new Set(last.state.clips.map((c) => c.id));
  const lateIds = new Set(now.clips.filter((c) => !known.has(c.id) && c.createdAt > Math.max(0, ...last.state.clips.map((x) => x.createdAt))).map((c) => c.id));
  const late = now.clips.filter((c) => lateIds.has(c.id));
  commitClipStack({ ...last.state, clips: [...last.state.clips, ...late] });
  return last.label;
}

export type CaptureOutcome = AddClipResult & { saved: boolean };

/** Adds one clip (from a copy, an explicit Ctrl+Shift+C or another module's event). */
export function captureClip(input: ClipInput, now = Date.now()): CaptureOutcome {
  const res = addClip(getClipStack(), input, now, newId('clip'));
  if (!res.clip) return { ...res, saved: true };
  const saved = commitClipStack(res.state);
  return { ...res, saved };
}
