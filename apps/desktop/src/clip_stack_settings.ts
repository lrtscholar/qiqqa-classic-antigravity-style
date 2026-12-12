// Revoking capture takes effect before an asynchronous writer can wait on
// another window. If the save fails, keep the opt-out in force until retry.
import { isLocalStoreLocked, readLocal, removeLocal, saveLocal } from './local_store';
import { newId } from './new_id';
import { setCollectionMode, type ClipStackState } from './clip_stack_core';
import { CLIP_STACK_KEY, commitClipStack, getClipStack, publishClipView } from './clip_stack_store';

type Option = 'captureAll' | 'collectionMode';
const prefix = 'folio_clip_paused/';
const pending = new Map<Option, { on: boolean }>();
const localPause = new Set<Option>();

function blocked(key: Option): boolean {
  const latch = prefix + key;
  return localPause.has(key) || readLocal(latch) !== null || isLocalStoreLocked(latch);
}

function savedOptions() {
  const raw = readLocal(CLIP_STACK_KEY);
  if (isLocalStoreLocked(CLIP_STACK_KEY)) return;
  if (raw === null) return { captureAll: true, collectionMode: false };
  try {
    const stored = JSON.parse(raw);
    if (!Array.isArray(stored?.clips)) return;
    return { captureAll: stored.captureAll !== false, collectionMode: stored.collectionMode === true };
  } catch {
    // Unreadable settings do not authorize an automatic copy.
    return;
  }
}

/** Both ordinary clipboard events and programmatic copies use this gate.
 * Read even when this window has pending edits or missed a storage event. */
export function automaticClipMode(): 'ordinary' | 'collection' | undefined {
  const saved = savedOptions();
  if (!saved) return;
  const enabled = (key: Option) => !blocked(key) && (pending.get(key)?.on ?? saved[key]);
  if (enabled('collectionMode')) return 'collection';
  if (enabled('captureAll')) return 'ordinary';
}

export function captureChoices(state: ClipStackState) {
  const held = (key: Option) => state[key] && blocked(key) && !pending.has(key);
  return {
    captureAll: pending.get('captureAll')?.on ?? (state.captureAll && !blocked('captureAll')),
    collectionMode: pending.get('collectionMode')?.on ?? (state.collectionMode && !blocked('collectionMode')),
    busy: pending.size > 0,
    retry: (['captureAll', 'collectionMode'] as const).filter(held),
  };
}

export async function changeClipCapture(key: Option, on: boolean): Promise<boolean> {
  const before = getClipStack();
  const latch = prefix + key;
  const request = { on };
  pending.set(key, request);
  const token = on ? readLocal(latch) : newId('pause');
  if (!on) {
    localPause.add(key);
    saveLocal(latch, token!, 'the local pause for clipboard capture');
  }
  const next = key === 'collectionMode' ? setCollectionMode(before, on, Date.now()) : { ...before, captureAll: on };
  const ok = await commitClipStack(next, undefined, before);
  if (pending.get(key) !== request) return false;
  pending.delete(key);
  if (ok) {
    localPause.delete(key);
    // A later opt-out from a peer must win over an earlier acknowledgement.
    if (token && readLocal(latch) === token) removeLocal(latch, 'the local pause for clipboard capture');
  }
  publishClipView();
  return ok && (!on || !blocked(key));
}

if (typeof window !== 'undefined') window.addEventListener('storage', (event) => {
  if (event.key?.startsWith(prefix)) publishClipView();
});
