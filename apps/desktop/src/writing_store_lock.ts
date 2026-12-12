// Office and Matrix use different files for each library. Every writer to one
// file, including background citation edits, must use the same receipt and lock.
import { localRevisionWrite, recordRevision } from './local_revision_lock';
import { editSavedLocalRecord, readLocal } from './local_store';
import { nativeSaveWarning } from './native_close';
import { newId } from './new_id';

const pending = new Map<string, Promise<unknown>>();
const updateCloseGuard = nativeSaveWarning(
  'Folio is still saving your writing. Wait for the save to finish before closing.', () => pending.size > 0,
);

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
export function writingWrite<T>(key: string, subject: string, edit: () => T, failure: T,
  verify?: (commit: () => boolean) => Promise<boolean>,
): Promise<T> {
  // Headless tooling has neither shared browser windows nor an IndexedDB.
  // In a browser, a denied lock always fails closed.
  if (typeof window === 'undefined' && typeof indexedDB === 'undefined') {
    if (verify) {
      let value = failure;
      return verify(() => { value = edit(); return true; }).then(() => value, () => failure);
    }
    try { return Promise.resolve(edit()); } catch { return Promise.resolve(failure); }
  }
  const acquire = () => localRevisionWrite({
    name: 'folio-writing-' + key, subject, verify, currentRevision: () => recordRevision(readLocal(key)),
  }, edit, failure);
  const result = (pending.get(key) ?? Promise.resolve()).then(acquire);
  if (!pending.size && typeof window !== 'undefined') window.addEventListener('beforeunload', protectPending);
  pending.set(key, result);
  updateCloseGuard();
  void result.finally(() => {
    if (pending.get(key) === result) pending.delete(key);
    updateCloseGuard();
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
