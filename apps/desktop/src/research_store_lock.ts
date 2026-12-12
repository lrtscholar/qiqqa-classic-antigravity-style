// A read, per-field comparison and write must run as one operation across tabs.
// The lock is per store, since even two different libraries share the same JSON.
import { readLocal, reportLocalStoreProblem } from './local_store';
import { PROJECTS_KEY } from './research_project';

const LOCK = 'folio-research-projects';
const STORE = 'writers';

// Chrome can deliver a storage event after it has granted the next Web Lock.
// A receipt in the same exclusive transaction lets the next tab detect that
// its local view has not caught up. The receipt holds no library content.
interface Receipt { revision: string; at: number }
const behind = Symbol('waiting for previous project save');
function currentRevision(): string | undefined {
  const text = readLocal(PROJECTS_KEY);
  if (!text) return;
  try {
    const revision = JSON.parse(text)?.revision;
    return typeof revision === 'string' ? revision : undefined;
  } catch {
    // The validated loader handles damaged data and preserves recovery copies.
    return;
  }
}

function underIdbLock<T>(edit: () => T): Promise<T | typeof behind> {
  return new Promise<T | typeof behind>((resolve, reject) => {
    const open = indexedDB.open(LOCK, 1);
    let expired = false;
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onblocked = () => {
      expired = true;
      reject(new Error('Another window blocked the project lock.'));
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

/** One synchronous project mutation per acquisition. Never fall back to a
 * concurrent write when the browser refuses the lock. */
export async function projectWrite<T>(edit: () => T, failure: T): Promise<T> {
  try {
    const acquire = async () => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const value = await underIdbLock(edit);
        if (value !== behind) return value;
        await new Promise((resolve) => setTimeout(resolve, 4 * 2 ** attempt));
      }
      throw new Error('This window has an older copy. Reopen Folio to recover the latest edits.');
    };
    if (typeof navigator !== 'undefined' && navigator.locks?.request) {
      return await navigator.locks.request(LOCK, acquire);
    }
    return await acquire();
  } catch (error) {
    const details = error instanceof Error ? error.message : 'Storage unavailable';
    reportLocalStoreProblem(`Could not safely update your research projects. ${details}`);
    return failure;
  }
}
