// Clipboard exports, the editors, imports and backup restores share one writer.
// Only a digest enters IndexedDB, including for older profiles without a revision.
import { stableHash } from './import_merge_core';
import { localRevisionWrite } from './local_revision_lock';
import { readLocal } from './local_store';
import { nativeSaveWarning } from './native_close';

export const KNOWLEDGE_KEY = 'folio_knowledge_suites_v1';
export const KNOWLEDGE_LOCK = 'folio-home-knowledge-writes';

export function knowledgeRevision(raw = readLocal(KNOWLEDGE_KEY, undefined, 'the knowledge suite')): string {
  return stableHash(raw);
}

let tail = Promise.resolve();
let pending = 0;
const closeGuard = nativeSaveWarning('A Knowledge save is still in progress. Wait for it to finish before closing.', () => pending > 0);

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', (event) => {
    if (!pending) return;
    event.preventDefault();
    event.returnValue = true;
  });
}

/** Keep input order within this window, even without Web Locks. Across windows
 * the IndexedDB receipt prevents a delayed storage update from winning. */
export function withKnowledgeLock<T>(edit: () => T, failure: T): Promise<T> {
  if (typeof window === 'undefined' && typeof indexedDB === 'undefined') return Promise.resolve(edit());
  pending++;
  closeGuard();
  const run = tail.then(() => localRevisionWrite({
    name: KNOWLEDGE_LOCK, subject: 'the knowledge suite', currentRevision: knowledgeRevision,
  }, edit, failure));
  tail = run.then(finish, finish);
  return run;
}

function finish(): void {
  pending--;
  closeGuard();
}
