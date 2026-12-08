// Scholarly Clipboard Manager — persisted state, change listeners and undo.
//
// One store shared by the dockable pane, the Ctrl+Shift+V picker and the capture hooks. Every
// mutation goes through `commit`, which saves through local_store (failures reach the status bar)
// and notifies subscribers so open views re-render.

import {
  addClip,
  createClipStackState,
  diffClipChange,
  parseClipStackState,
  revertClipChange,
  type ClipChange,
  type AddClipResult,
  type ClipInput,
  type ClipStackState,
} from './clip_stack_core';
import { loadLocalJson, saveLocalJson } from './local_store';
import { newId } from './new_id';

export const CLIP_STACK_KEY = 'folio_clip_stack_v1';

let current: ClipStackState | null = null;
const listeners = new Set<(s: ClipStackState) => void>();
/** Destructive changes (clear, delete, merge, edit), newest last. Session only. */
const undoStack: { label: string; change: ClipChange }[] = [];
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
  // The stored stack was replaced wholesale: earlier undo entries no longer describe it.
  undoStack.length = 0;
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
    undoStack.push({ label: undoLabel, change: diffClipChange(prev, next) });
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

export interface UndoOutcome {
  label: string;
  /** Removed clips put back as separate clips. */
  restored: number;
  /** Merge results kept next to the restored originals because they were changed since. */
  keptMerged: number;
  /** Removed clips folded into a newer capture of the same passage instead of coming back twice. */
  folded: number;
  /** Edits whose text was kept because the edited passage was captured again since. */
  keptEditText: number;
  /** Oldest unpinned clips dropped to stay within the stack size limit. */
  evicted: number;
}

/**
 * Reverts the last destructive change, touching only the clips it affected (see
 * revertClipChange): pins, tags, order and captures made since are kept.
 */
export function undoClipStack(): UndoOutcome | null {
  const last = undoStack.pop();
  if (!last) return null;
  const res = revertClipChange(getClipStack(), last.change);
  commitClipStack(res.state);
  return { label: last.label, restored: res.restored, keptMerged: res.keptMerged, folded: res.folded, keptEditText: res.keptEditText, evicted: res.evicted };
}

export type CaptureOutcome = AddClipResult & { saved: boolean };

/** Adds one clip (from a copy, an explicit Ctrl+Shift+C or another module's event). */
export function captureClip(input: ClipInput, now = Date.now()): CaptureOutcome {
  const res = addClip(getClipStack(), input, now, newId('clip'));
  if (!res.clip) return { ...res, saved: true };
  const saved = commitClipStack(res.state);
  return { ...res, saved };
}
