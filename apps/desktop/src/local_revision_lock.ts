// Web Locks serialize writers where available. An exclusive IndexedDB transaction
// also covers WebViews without those locks and guards delayed localStorage updates.
import { reportLocalStoreProblem } from './local_store';

export interface LocalRevisionLock {
  name: string;
  subject: string;
  /** A short identifier of the stored value, containing no document or draft text. */
  currentRevision: () => string | undefined;
  /** Revalidate external references after a queued writer gets its turn. */
  preflight?: () => Promise<boolean>;
}

const STORE = 'writers';

// Chrome can deliver a storage event after it has granted the next Web Lock.
// A receipt in the same exclusive transaction lets the next tab detect that
// its local view has not caught up. The receipt holds no library content.
interface Receipt { revision: string; at: number }
const behind = Symbol('waiting for previous save');

function underIdbLock<T>({ name, subject, currentRevision }: LocalRevisionLock, edit: () => T): Promise<T | typeof behind> {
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
        // material goes into this database. Perform the synchronous edit while
        // its sole request is active and never replay a callback on error.
        const transaction = db.transaction(STORE, 'readwrite');
        transaction.onabort = () => reject(transaction.error);
        const store = transaction.objectStore(STORE);
        const request = store.get('lock');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          try {
            const receipt = request.result as Receipt | undefined;
            const before = currentRevision();
            // An intentional vault restore reloads the app, superseding receipts
            // from older windows. Within a live window, refuse a stale snapshot.
            if (receipt && receipt.revision !== before && receipt.at >= performance.timeOrigin) {
              resolve(behind);
              return;
            }
            const value = edit();
            const revision = currentRevision();
            if (revision && revision !== before) store.put({ revision, at: Date.now() } satisfies Receipt, 'lock');
            transaction.oncomplete = () => resolve(value);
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
        const value = await underIdbLock(lock, commit);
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
