// Web Locks serialize writers where available. An exclusive IndexedDB transaction
// also covers WebViews without those locks and guards delayed localStorage updates.
import { reportLocalStoreProblem } from './local_store';
import { stableHash } from './import_merge_core';
import { newId } from './new_id';

export interface LocalRevisionLock {
  name: string;
  subject: string;
  /** A short identifier of the stored value, containing no document or draft text. */
  currentRevision: () => string | undefined;
  /** Revalidate external references after a queued writer gets its turn. */
  preflight?: () => Promise<boolean>;
  /** A handoff can require a catalog read transaction around the synchronous
   * commit while the destination's revision lock is still held. */
  verify?: (commit: () => boolean) => Promise<boolean>;
}

const STORE = 'writers';

// Chrome can deliver a storage event after it has granted the next Web Lock.
// A receipt in the same exclusive transaction lets the next tab detect that
// its local view has not caught up. The receipt holds no library content.
interface Receipt { revision: string | null; at: number; restore?: string; hashed?: boolean }
const behind = Symbol('waiting for previous save');

/** A revision-less legacy file must remain distinguishable from an absent one. */
export function recordRevision(raw: string | null): string | undefined {
  if (raw === null) return;
  try {
    const revision = JSON.parse(raw)?.revision;
    if (typeof revision === 'string' && revision) return revision;
  } catch {
    // The validated loader handles corrupt data. The receipt never includes its contents.
  }
  return 'legacy-' + stableHash(raw);
}

function olderCopy(receipt: Receipt | undefined, revision: string | undefined): boolean {
  if (!receipt || receipt.at < performance.timeOrigin) return false;
  return receipt.revision !== (receipt.hashed ? stableHash(revision ?? null) : revision ?? null);
}

function underIdbLock<T>({ name, subject, currentRevision, verify }: LocalRevisionLock, edit: () => T, failure: T): Promise<T | typeof behind> {
  return new Promise<T | typeof behind>((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    let expired = false;
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onblocked = () => {
      expired = true;
      reject(new Error(`Another window blocked access to ${subject}.`));
    };
    open.onsuccess = () => {
      const db = open.result;
      try {
        if (expired) return;
        // A readwrite transaction has exclusive access to the store. No private
        // material goes into this database. Keep it open through the
        // synchronous edit and never replay a callback on error.
        const transaction = db.transaction(STORE, 'readwrite');
        let active = true;
        transaction.onabort = () => { active = false; reject(transaction.error); };
        const store = transaction.objectStore(STORE);
        const request = store.get('lock');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          try {
            const receipt = request.result as Receipt | undefined;
            const before = currentRevision();
            // A peer may have committed an edit or a restore before this
            // window's localStorage cache received the matching value.
            if (olderCopy(receipt, before)) {
              resolve(behind);
              return;
            }
            const finish = (value: T) => {
              const revision = currentRevision();
              if (revision !== before) store.put({ revision: revision ?? null, at: Date.now() } satisfies Receipt, 'lock');
              transaction.oncomplete = () => { active = false; resolve(value); };
            };
            if (!verify) return finish(edit());
            // IndexedDB transactions are active only in their own callbacks.
            // Keep a key-only request queued until verification completes and
            // stamp the receipt in that callback, even without Web Locks.
            let value = failure, done = false, committed = false;
            const hold = () => {
              if (!active) return;
              try {
                if (done) return finish(value);
                store.getKey('lock').onsuccess = hold;
              } catch (error) {
                active = false;
                reject(error);
              }
            };
            hold();
            void Promise.resolve().then(() => verify(() => {
              if (!active || done || committed || before !== currentRevision()) return false;
              committed = true;
              value = edit();
              return true;
            })).then(() => { done = true; }, (reason) => { done = true; reject(reason); });
          } catch (error) { reject(error); }
        };
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export interface RestoreRevision {
  name: string;
  before: string | undefined;
  after: string | undefined;
  /** Imported user-controlled revision fields are hashed before storage. */
  hash?: boolean;
}

/** Reserve the same IndexedDB writer used by ordinary edits. The staged receipt
 * is never visible during the restore. Closing the window releases the transaction
 * and aborts its writes without leaving a persistent reservation or timeout lease. */
function reserveRevision<T>(
  change: RestoreRevision, token: string, signal: AbortSignal, run: () => Promise<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open(change.name, 1);
    let expired = false;
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onblocked = () => {
      expired = true;
      reject(new Error('A window blocked access to the saved revisions. Reopen it and try again.'));
    };
    open.onsuccess = () => {
      const db = open.result;
      try {
        if (expired) return;
        signal.throwIfAborted();
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        const read = store.get('lock');
        let result: T;
        let complete = false;
        let failure: unknown;
        let failed = false;
        const stop = (reason: unknown) => {
          failure = reason;
          tx.abort();
        };
        tx.onabort = () => reject(failure ?? tx.error ?? new Error('The browser could not save the restored revision.'));
        tx.oncomplete = () => complete ? resolve(result) : reject(new Error('The revision lock ended before the restore finished.'));
        read.onsuccess = () => {
          try {
            if (olderCopy(read.result, change.before)) throw new Error('Another window has newer work. Reload before restoring.');
            const stage = store.put({
              revision: change.hash ? stableHash(change.after ?? null) : change.after ?? null,
              hashed: change.hash, restore: token, at: Date.now(),
            } satisfies Receipt, 'lock');
            stage.onsuccess = () => {
              // IndexedDB closes a transaction when its request queue runs dry.
              // Keep one key-only request outstanding until the catalog commits
              // or rolls back. There is no timer and no content in this store.
              const hold = () => {
                if (complete) return;
                if (failed || signal.aborted) return stop(failure ?? signal.reason);
                try {
                  store.getKey('lock').onsuccess = hold;
                  return true;
                }
                catch (error) { stop(error); }
              };
              if (!hold()) return;
              void run().then((value) => { result = value; complete = true; }, (error) => {
                failed = true;
                failure = error ?? new Error('Restore failed.');
              });
            };
          } catch (error) { stop(error); }
        };
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
}

/** Acquire locks in one order. Do not wait for a pending user edit while
 * holding another Web Lock. The IndexedDB gate works without Web Locks too. */
export async function withRestoreRevisions<T>(
  changes: RestoreRevision[], commit: (check: () => void) => Promise<T>,
): Promise<T> {
  const ordered = [...changes].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const token = newId('restore');
  const controller = new AbortController();
  const check = () => controller.signal.throwIfAborted();
  const reserve = async (at: number): Promise<T> => {
    check();
    if (at === ordered.length) return commit(check);
    return reserveRevision(ordered[at], token, controller.signal, () => reserve(at + 1));
  };
  const acquire = async (at: number): Promise<T> => {
    if (at === ordered.length || !navigator.locks?.request) return reserve(0);
    return navigator.locks.request(ordered[at].name, { ifAvailable: true }, (lock) => {
      if (!lock) throw new Error('Another edit is being saved. Finish it before restoring.');
      return acquire(at + 1);
    });
  };
  try { return await acquire(0); }
  catch (error) {
    controller.abort(error);
    throw error;
  }
}

/** One synchronous mutation per acquisition. Never fall back to a
 * concurrent write when the browser refuses the lock. */
export async function localRevisionWrite<T>(lock: LocalRevisionLock, edit: () => T, failure: T): Promise<T> {
  // IndexedDB protects the edit but the data itself lives in localStorage.
  // A receipt failure after the callback returned cannot undo a saved record.
  let completed = false;
  let result = failure;
  const commit = () => {
    result = edit();
    completed = true;
    return result;
  };
  try {
    const acquire = async () => {
      for (let attempt = 0; attempt < 8; attempt++) {
        if (lock.preflight && !await lock.preflight()) return failure;
        const value = await underIdbLock(lock, commit, failure);
        if (value !== behind) return value;
        await new Promise((resolve) => setTimeout(resolve, 4 * 2 ** attempt));
      }
      throw new Error('This window has an older copy. Reopen Folio to recover the latest edits.');
    };
    if (typeof navigator !== 'undefined' && navigator.locks?.request) {
      return await navigator.locks.request(lock.name, acquire);
    }
    return await acquire();
  } catch (error) {
    const details = error instanceof Error ? error.message : 'Storage unavailable';
    if (completed) {
      reportLocalStoreProblem(`Could not synchronize the latest change to ${lock.subject} across windows. Reopen Folio before editing in another window. ${details}`);
      return result;
    }
    reportLocalStoreProblem(`Could not safely update ${lock.subject}. ${details}`);
    return failure;
  }
}
