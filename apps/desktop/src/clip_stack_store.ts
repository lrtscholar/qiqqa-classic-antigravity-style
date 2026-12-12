// Every edit is replayed against the saved stack under the same writer that
// protects vault restores. Only captures need synchronous preview for Ctrl+C.
import {
  addClip, createClipStackState, diffClipChange, parseClipStackState, revertClipChange,
  type Clip, type ClipChange, type AddClipResult, type ClipInput, type ClipStackState,
} from './clip_stack_core';
import { mergeClipEdits } from './clip_stack_merge';
import { isLocalStoreLocked, loadLocalJson, readLocal, removeLocal, reportLocalStoreProblem, saveLocalJson } from './local_store';
import { localRevisionWrite } from './local_revision_lock';
import { stableHash } from './import_merge_core';
import { newId } from './new_id';

export const CLIP_STACK_KEY = 'folio_clip_stack_v1';
const SUBJECT = 'the clipboard stack';
const recoveryKey = 'folio_clip_pending';
const listeners = new Set<(s: ClipStackState) => void>();
const undoStack: { label: string; change: ClipChange }[] = [];
let current: ClipStackState | undefined;
let pending = 0;
let tail = Promise.resolve(false);
let undoPending = false;

function notify() {
  for (const cb of listeners) cb(getClipStack());
}

function parse(value: unknown): ClipStackState | null {
  const parsed = parseClipStackState(value);
  // The lenient parser can render a damaged legacy row. Never rewrite the
  // good part over the original or modify ambiguous IDs.
  if (!parsed || parsed.clips.length !== (value as ClipStackState).clips.length ||
      new Set(parsed.clips.map((c) => c.id)).size !== parsed.clips.length) return null;
  return parsed;
}

function read() {
  return loadLocalJson(CLIP_STACK_KEY, SUBJECT, parse, createClipStackState);
}

export function getClipStack(): ClipStackState {
  return current ??= read();
}

/** Reconcile on open even when the browser has suppressed storage events. */
export function latestClipStack(): ClipStackState {
  if (!pending) current = read();
  return getClipStack();
}

export function reloadClipStack(): ClipStackState {
  undoStack.length = 0;
  latestClipStack();
  notify();
  return getClipStack();
}

export function subscribeClipStack(cb: (s: ClipStackState) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// Copy handlers have to acknowledge an event before the browser releases
// it. Stage the actual capture in this tab first. Keep rejected copies for
// explicit retry, never replay them automatically across a restore.
function session() {
  try { return typeof window === 'undefined' ? null : window.sessionStorage; }
  catch { return null; }
}

const staged = new Map<string, Clip>();
const saving = new Set<string>();
if (typeof window !== 'undefined') {
  const storage = session();
  if (storage) {
    const saved = loadLocalJson(recoveryKey, 'pending clips', parse, createClipStackState, storage);
    for (const clip of saved.clips) staged.set(clip.id, clip);
  }
  window.addEventListener('storage', (event) => {
    if (pending || (event.key !== CLIP_STACK_KEY && event.key !== null)) return;
    latestClipStack();
    notify();
  });
  window.addEventListener('beforeunload', (event) => {
    if (!pending && !staged.size) return;
    event.preventDefault();
    event.returnValue = true;
  });
}

function saveStaged() {
  return staged.size
    ? saveLocalJson(recoveryKey, { ...createClipStackState(), clips: [...staged.values()] }, 'pending clips', session())
    : removeLocal(recoveryKey, 'pending clips', session());
}

export function pendingClipWork(): boolean {
  return !!pending || !!staged.size;
}

export function unsavedClips(): Clip[] {
  return [...staged.values()].filter((clip) => !saving.has(clip.id));
}

export function discardUnsavedClip(id: string) {
  if (!saving.has(id) && staged.delete(id)) {
    saveStaged();
    notify();
  }
}

type Edit = (saved: ClipStackState) => ClipStackState | undefined;

function write(edit: Edit, label?: string): Promise<boolean> {
  const raw = () => readLocal(CLIP_STACK_KEY, undefined, SUBJECT);
  const commit = () => {
    const previous = raw();
    if (isLocalStoreLocked(CLIP_STACK_KEY)) return false;
    let saved: ClipStackState | null;
    try { saved = previous ? parse(JSON.parse(previous)) : createClipStackState(); }
    catch { saved = null; }
    if (!saved) {
      reportLocalStoreProblem('Could not read all the saved clips. The clipboard stack was left unchanged.');
      return false;
    }
    const next = edit(saved);
    if (!next) {
      reportLocalStoreProblem('Another window changed the same clips. Review the saved stack before retrying.');
      return false;
    }
    if (!saveLocalJson(CLIP_STACK_KEY, next, SUBJECT)) return false;
    if (label) {
      undoStack.push({ label, change: diffClipChange(saved, next) });
      if (undoStack.length > 20) undoStack.shift();
    }
    return true;
  };
  // Non-window hosts have one synchronous in-memory store.
  if (typeof window === 'undefined') {
    const ok = commit();
    latestClipStack();
    notify();
    return Promise.resolve(ok);
  }
  pending++;
  notify();
  const run = () => localRevisionWrite({
    name: 'folio-clip-stack', subject: SUBJECT, currentRevision: () => stableHash(raw()),
  }, commit, false);
  tail = tail.then(run, run).finally(() => {
    if (!--pending) {
      latestClipStack();
      notify();
    }
  });
  return tail;
}

/** The snapshot that produced the action is the edit baseline, including
 * when another window saved between opening the form and pressing Save. */
export function commitClipStack(next: ClipStackState, undoLabel?: string, before = getClipStack()): Promise<boolean> {
  return write((saved) => mergeClipEdits(before, next, saved), undoLabel);
}

export function canUndoClipStack(): string | null {
  return !pending && !undoPending && undoStack.length ? undoStack[undoStack.length - 1].label : null;
}

export interface UndoOutcome {
  label: string;
  restored: number;
  keptMerged: number;
  folded: number;
  keptEditText: number;
  evicted: number;
  saved: Promise<boolean>;
}

export function undoClipStack(): UndoOutcome | null {
  if (!canUndoClipStack()) return null;
  const last = undoStack.pop()!;
  const outcome: UndoOutcome = {
    label: last.label, restored: 0, keptMerged: 0, folded: 0, keptEditText: 0, evicted: 0, saved: Promise.resolve(false),
  };
  undoPending = typeof window !== 'undefined';
  outcome.saved = write((saved) => {
    const { state, ...counts } = revertClipChange(saved, last.change);
    Object.assign(outcome, counts);
    return state;
  }).then((ok) => {
    if (!ok) undoStack.push(last);
    undoPending = false;
    notify();
    return ok;
  });
  return outcome;
}

export type CaptureOutcome = AddClipResult & { accepted: boolean; saved: Promise<boolean> };

function submitCapture(clip: Clip, input: ClipInput, now: number, id: string) {
  saving.add(id);
  return write((saved) => {
    if (saved.clips.some((c) => c.id === id)) return saved;
    // Re-run deduplication and eviction after acquiring the lock. A recently
    // pinned clip must never be discarded by a stale capacity calculation.
    const result = addClip(saved, input, now, id);
    if (result.full) reportLocalStoreProblem('The clipboard stack is full. Unpin or delete a clip before retrying.');
    return result.clip ? result.state : undefined;
  }).then((ok) => {
    saving.delete(id);
    if (ok && staged.delete(clip.id)) saveStaged();
    notify();
    return ok;
  });
}

export function retryUnsavedClip(id: string): Promise<boolean> {
  const clip = staged.get(id);
  if (!clip || saving.has(id)) return Promise.resolve(false);
  return submitCapture(clip, clip, clip.createdAt, id);
}

export function captureClip(input: ClipInput, now = Date.now()): CaptureOutcome {
  const id = newId('clip');
  const res = addClip(latestClipStack(), input, now, id);
  if (!res.clip) return { ...res, accepted: false, saved: Promise.resolve(false) };
  const clip = addClip(createClipStackState(), input, now, id).clip!;
  if (typeof window !== 'undefined') {
    staged.set(id, clip);
    if (!saveStaged()) {
      notify();
      return { ...res, accepted: false, saved: Promise.resolve(false) };
    }
  }
  current = res.state;
  const saved = submitCapture(clip, input, now, id);
  notify();
  return { ...res, accepted: true, saved };
}
