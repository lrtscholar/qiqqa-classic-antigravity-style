// Office and Matrix use different files for each library. Every writer to one
// file, including background citation edits, must use the same receipt and lock.
import { localRevisionWrite } from './local_revision_lock';
import { editSavedLocalRecord, readLocal } from './local_store';
import { newId } from './new_id';

function currentRevision(key: string): string | undefined {
  const raw = readLocal(key);
  if (!raw) return;
  try {
    const revision = JSON.parse(raw)?.revision;
    return typeof revision === 'string' ? revision : undefined;
  } catch {
    // Each loader handles corrupt records and preserves the original.
    return;
  }
}

const pending = new Map<string, Promise<unknown>>();

export function writingInProgress(key: string): boolean {
  return pending.has(key);
}

function protectPending(event: BeforeUnloadEvent) {
  if (!pending.size) return;
  event.preventDefault();
  event.returnValue = true;
}

/** Keep the order of one tab's rapid input events, even without Web Locks.
 * The caller reads fresh data and validates ownership inside the callback. */
export function writingWrite<T>(key: string, subject: string, edit: () => T, failure: T): Promise<T> {
  // Headless tooling has neither shared browser windows nor an IndexedDB.
  // In a browser, a denied lock always fails closed.
  if (typeof window === 'undefined' && typeof indexedDB === 'undefined') {
    try { return Promise.resolve(edit()); } catch { return Promise.resolve(failure); }
  }
  const acquire = () => localRevisionWrite({
    name: 'folio-writing-' + key, subject, currentRevision: () => currentRevision(key),
  }, edit, failure);
  const result = (pending.get(key) ?? Promise.resolve()).then(acquire);
  if (!pending.size && typeof window !== 'undefined') window.addEventListener('beforeunload', protectPending);
  pending.set(key, result);
  void result.finally(() => {
    if (pending.get(key) === result) pending.delete(key);
    if (!pending.size && typeof window !== 'undefined') window.removeEventListener('beforeunload', protectPending);
  });
  return result;
}

/** Unlike regular edits, renames never create a missing file. */
export function editWritingRecord(key: string, subject: string, edit: (raw: Record<string, unknown>) => boolean): Promise<boolean> {
  return writingWrite(key, subject, () => editSavedLocalRecord(key, subject, (raw) => {
    if (!edit(raw)) return false;
    raw.revision = newId('change');
    return true;
  }), false);
}
