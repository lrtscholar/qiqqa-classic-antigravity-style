// Clipboard, editors, citekey changes and Vault restores must all agree on
// the identity of a writer. Use the whole saved value, even for legacy files.
import { stableHash } from './import_merge_core';
import { localRevisionWrite } from './local_revision_lock';
import { isLocalStoreLocked, readLocal, reportLocalStoreProblem, saveLocal } from './local_store';
import { nativeSaveWarning } from './native_close';

export const OFFICE_WRITERS = {
  word: { key: 'folio_word_doc_v8', name: 'folio-word-document', subject: 'the Word document' },
  workbook: { key: 'folio_workbook_v8', name: 'folio-workbook', subject: 'the spreadsheet' },
  lab: { key: 'folio_office_stats_lab_v1', name: 'folio-office-lab', subject: 'Writer, Calc, Slides and PRISMA' },
} as const;

export type OfficeWriter = typeof OFFICE_WRITERS[keyof typeof OFFICE_WRITERS];
const tails = new Map<string, Promise<void>>();
const drafts = new Map<object, string>();

export function pendingOfficeWork(key: string): boolean {
  return tails.has(key) || [...drafts.values()].includes(key);
}

export function setOfficeDraftPending(store: OfficeWriter, editor: object, pending: boolean): void {
  if (pending) drafts.set(editor, store.key);
  else drafts.delete(editor);
}

const protect = nativeSaveWarning('Wait for the Office save to finish before closing.', () => tails.size > 0);
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', (event) => {
    if (!tails.size && !drafts.size) return;
    event.preventDefault();
    event.returnValue = true;
  });
}

/** Keep input order within each window. The IndexedDB receipt covers windows
 * which don't have Web Locks or haven't received the latest storage event. */
export function withOfficeLock<T>(store: OfficeWriter, edit: () => T, failure: T): Promise<T> {
  const { key, subject, name } = store;
  const commit = () => isLocalStoreLocked(key) ? failure : edit();
  const run = (tails.get(key) ?? Promise.resolve()).then(() => {
    if (typeof window === 'undefined' && typeof indexedDB === 'undefined') return commit();
    return localRevisionWrite({
      name, subject, currentRevision: () => stableHash(readLocal(key, undefined, subject)),
    }, commit, failure);
  });
  const finish = () => {
    if (tails.get(key) === tail) tails.delete(key);
    protect();
  };
  const tail = run.then(finish, finish);
  tails.set(key, tail);
  protect();
  return run;
}

/** Called synchronously inside withOfficeLock. A denied or silently dropped
 * write must never make the receiving editor look as though it saved. */
export function writeOfficeRaw({ key, subject }: OfficeWriter, raw: string): boolean {
  if (!saveLocal(key, raw, subject)) return false;
  if (readLocal(key, undefined, subject) === raw) return true;
  reportLocalStoreProblem(`Could not verify the saved copy of ${subject}. Check storage before trying again.`);
  return false;
}
