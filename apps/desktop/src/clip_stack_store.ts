// Every edit is replayed against the saved stack under the same writer that
// protects vault restores. Only captures need synchronous preview for Ctrl+C.
import {
  addClip, createClipStackState, diffClipChange, parseClipStackState, queueCurrent, revertClipChange, stepQueue,
  type Clip, type ClipChange, type AddClipResult, type ClipInput, type ClipStackState,
} from './clip_stack_core';
import { mergeClipEdits } from './clip_stack_merge';
import { matchesQueueWrite, prepareQueue, reviewedQueue, sameQueueSource, stackOutput, type StackOutput } from './clip_stack_output';
import { deviceQueueMatches, OUTPUT_PREFIX, protectOlderQueue } from './clip_stack_receipt';
import { isLocalStoreLocked, loadLocalJson, localKeysWithPrefix, readLocal, removeLocal, reportLocalStoreProblem, saveLocalJson } from './local_store';
import { localRevisionWrite } from './local_revision_lock';
import { stableHash } from './import_merge_core';
import { newId } from './new_id';

export const CLIP_STACK_KEY = 'folio_clip_stack_v1';
const SUBJECT = 'the clipboard stack';
// The slash deliberately excludes these single-use, device-local records from
// suite backup and sync. Never replay a private excerpt into a restored vault.
export const PENDING_CLIP_PREFIX = 'folio_clip_pending/';
const recoveryKey = (id: string) => PENDING_CLIP_PREFIX + id;
const listeners = new Set<(s: ClipStackState) => void>();
const undoStack: { label: string; change: ClipChange }[] = [];
let current: ClipStackState | undefined;
let pending = 0;
let tail = Promise.resolve(false);
let undoPending = false;

export function publishClipView() {
  notify();
}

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

/** Paste safety must see the shared receipt even while this window has an
 * optimistic edit waiting for the writer. Do not replace the UI draft. */
export function committedClipStack(): ClipStackState {
  return pending ? read() : latestClipStack();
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

// The cancelable copy event is synchronous. Persist the complete passage
// under a fresh ID before acknowledging it. A crash while the shared writer
// waits leaves a recoverable copy even after that tab is closed. Separate keys
// prevent concurrent senders from replacing one another's pending material.
const staged = new Map<string, Clip>();
const volatile = new Set<string>();
const saving = new Set<string>();

function recover(key: string): boolean {
  const id = key.slice(PENDING_CLIP_PREFIX.length);
  if (!/^clip-[0-9a-f-]{32,36}$/i.test(id) || saving.has(id) || volatile.has(id)) return false;
  const raw = readLocal(key, undefined, 'a pending clip');
  if (raw === null) return !isLocalStoreLocked(key) && staged.delete(id);
  try {
    const clip = parse({ ...createClipStackState(), clips: [JSON.parse(raw)] })?.clips[0];
    if (clip?.id === id && !staged.has(id)) {
      staged.set(id, clip);
      return true;
    }
    if (clip?.id === id) return false;
  } catch { /* Preserve damaged recovery data in place. */ }
  reportLocalStoreProblem('A pending clip could not be read. The recovery copy is unchanged.');
  return false;
}

export function pendingClipWork(): boolean {
  return !!pending || !!staged.size;
}

export function clipClosePending(): boolean {
  return !!pending || !!volatile.size;
}

if (typeof window !== 'undefined') {
  for (const key of localKeysWithPrefix(PENDING_CLIP_PREFIX)) recover(key);
  window.addEventListener('storage', (event) => {
    const key = event.key;
    if (key?.startsWith(PENDING_CLIP_PREFIX)) {
      // Give the writing tab time to finish. A normal save removes the
      // recovery key before any other window needs to show it.
      if (event.newValue === null) {
        if (recover(key)) notify();
      } else window.setTimeout(() => { if (recover(key)) notify(); }, 2500);
      return;
    }
    if (key === null) for (const id of staged.keys()) recover(recoveryKey(id));
    if (!pending && key?.startsWith(OUTPUT_PREFIX) && current?.queue?.receipt?.confirmed) notify();
    if (pending || (key !== CLIP_STACK_KEY && key !== null)) return;
    latestClipStack();
    notify();
  });
  window.addEventListener('beforeunload', (event) => {
    if (!clipClosePending()) return;
    event.preventDefault();
    event.returnValue = true;
  });
}

export function unsavedClips(): Clip[] {
  return [...staged.values()].filter((clip) => !saving.has(clip.id));
}

function forget(id: string): boolean {
  if (!volatile.has(id) && !removeLocal(recoveryKey(id), 'the pending clip')) return false;
  volatile.delete(id);
  staged.delete(id);
  return true;
}

export function discardUnsavedClip(id: string) {
  if (!saving.has(id) && staged.has(id) && forget(id)) notify();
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
    if (next === saved) return true;
    // An undo may restore the old bytes, never permission to step an edited head.
    if (next.queue?.receipt?.confirmed && !sameQueueSource(next)) {
      next.queue = { ...next.queue, receipt: { ...next.queue.receipt, confirmed: false } };
    }
    if (typeof window !== 'undefined' && saved.queue && (!next.queue || saved.queue.receipt?.revision !== next.queue.receipt?.revision) &&
        !protectOlderQueue(saved)) return false;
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

/** Update only the owning document's key. Excerpts, annotations and captured
 * links are historical evidence, even if their text contains the old key. */
export async function renameClipSources(
  libraryId: string, changes: readonly { docId: string; from: string; to: string }[], isCurrent: () => boolean,
): Promise<number | null> {
  if (!libraryId || !changes.length) return 0;
  const byId = new Map(changes.map((c) => [c.docId, c]));
  let count = 0;
  const ok = await write((saved) => {
    if (!isCurrent()) return saved;
    const clips = saved.clips.map((clip) => {
      const change = clip.sourceLibraryId === libraryId && clip.sourceDocId && byId.get(clip.sourceDocId);
      if (!change || !change.from || !change.to || clip.citekey !== change.from || change.from === change.to) return clip;
      count++;
      return { ...clip, citekey: change.to };
    });
    return count ? { ...saved, clips } : saved;
  });
  return ok ? count : null;
}

/** A late clipboard promise cannot confirm a newer queue or a different source.
 * Ordinary in-app copies withdraw the receipt without sharing their contents. */
export function confirmQueueCopy(output?: StackOutput, receipt = output?.queue?.receipt ?? committedClipStack().queue?.receipt) {
  if (!receipt) return;
  const confirmed = !!output?.queue;
  return write((saved) => {
    const queue = saved.queue;
    if (!queue?.receipt || queue.receipt.revision !== receipt.revision || queue.receipt.confirmed === confirmed ||
        (confirmed && (!matchesQueueWrite(output!, saved) || !deviceQueueMatches(saved)))) return saved;
    const next = { ...queue.receipt, confirmed };
    if (confirmed) delete next.prior;
    return { ...saved, queue: { ...queue, receipt: next } };
  });
}

/** Retry reserves a fresh revision for the reviewed clip. Compare both
 * the previous position and proposed head under the writer before changing
 * anything. Preserve the saved format preference when retrying an old format. */
export async function saveReviewedQueue(before: ClipStackState, draft: ClipStackState, retry = false) {
  const format = retry ? before.queue?.receipt?.format ?? before.format : draft.format;
  const prepared = prepareQueue(draft, before, format);
  const head = queueCurrent(prepared);
  const output = head && stackOutput([head], { ...prepared, format }, true);
  let result: ClipStackState | undefined;
  const ok = await write((saved) => {
    if (!reviewedQueue(before, saved)) return;
    if (retry && saved.queue?.receipt?.confirmed && sameQueueSource(saved) && deviceQueueMatches(saved)) return;
    const next = { ...saved, queue: prepared.queue };
    if (next.queue) {
      const ids = new Set(saved.clips.map((clip) => clip.id));
      if (!output || !matchesQueueWrite(output, next) || next.queue.ids.some((id) => !ids.has(id))) return;
    }
    result = next;
    return next;
  });
  return ok ? result : undefined;
}

/** Compare and step under the shared writer. Only the winning window may
 * publish the next clipboard write, even when two pastes arrive together. */
export async function advanceQueueCopy(output: StackOutput) {
  let advanced: ClipStackState | undefined;
  const saved = await write((state) => {
    if (!state.queue?.receipt?.confirmed || !matchesQueueWrite(output, state) || !deviceQueueMatches(state)) return state;
    advanced = prepareQueue(stepQueue(state, 1), state);
    return advanced;
  });
  return saved ? advanced : undefined;
}

/** The snapshot that produced the action is the edit baseline, including
 * when another window saved between opening the form and pressing Save. */
export function commitClipStack(next: ClipStackState, undoLabel?: string, before = getClipStack()): Promise<boolean> {
  // Copy and paste events can arrive before the first transaction commits.
  // Show a queued control change immediately without publishing stale clips.
  if (next.clips === before.clips) {
    const view = { ...getClipStack() };
    for (const key of ['captureAll', 'collectionMode', 'collectionSince', 'queue', 'format', 'separator', 'dedupe'] as const) {
      if (next[key] !== before[key]) Object.assign(view, { [key]: next[key] });
    }
    current = view;
  }
  return write((saved) => {
    // A manual Next or Stop can race the clipboard acknowledgement.
    const r = before.queue?.receipt;
    const baseline = r && next.queue !== before.queue && saved.queue?.receipt?.revision === r.revision &&
      sameQueueSource(saved) ? { ...before, queue: saved.queue } : before;
    return mergeClipEdits(baseline, next, saved);
  }, undoLabel);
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

function submitCapture(input: ClipInput, now: number, id: string) {
  saving.add(id);
  return write((saved) => {
    if (saved.clips.some((c) => c.id === id)) return saved;
    if (typeof window !== 'undefined' && !volatile.has(id) && !readLocal(recoveryKey(id))) {
      // A different window has saved or explicitly discarded the same copy.
      return;
    }
    // Re-run deduplication and eviction after acquiring the lock. A recently
    // pinned clip must never be discarded by a stale capacity calculation.
    const result = addClip(saved, input, now, id);
    if (result.full) reportLocalStoreProblem('The clipboard stack is full. Unpin or delete a clip before retrying.');
    return result.clip ? result.state : undefined;
  }).then((ok) => {
    saving.delete(id);
    if (ok && staged.has(id)) forget(id);
    else if (!ok && staged.has(id)) recover(recoveryKey(id));
    notify();
    return ok;
  });
}

export function retryUnsavedClip(id: string): Promise<boolean> {
  const clip = staged.get(id);
  if (!clip || saving.has(id)) return Promise.resolve(false);
  return submitCapture(clip, clip.createdAt, id);
}

export function captureClip(input: ClipInput, now = Date.now()): CaptureOutcome {
  const id = newId('clip');
  const res = addClip(latestClipStack(), input, now, id);
  if (!res.clip) return { ...res, accepted: false, saved: Promise.resolve(false) };
  const clip = addClip(createClipStackState(), input, now, id).clip!;
  if (typeof window !== 'undefined') {
    staged.set(id, clip);
    if (!saveLocalJson(recoveryKey(id), clip, 'a pending clip')) {
      volatile.add(id);
      notify();
      return { ...res, accepted: false, saved: Promise.resolve(false) };
    }
  }
  current = res.state;
  const saved = submitCapture(clip, now, id);
  notify();
  return { ...res, accepted: true, saved };
}
