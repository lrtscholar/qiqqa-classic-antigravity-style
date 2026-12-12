// Marks the user puts on library records, kept in synced local storage:
// - "Not duplicates": groups of records the user says are different works even though the
//   duplicate check pairs them. The Duplicate items view, the duplicate audit and duplicate
//   checks when the browser extension saves respect them.
// - "My publications": records the user authored (Zotero's My Publications view).
//
// Desktop vault library: each mark is its own synced op (last writer wins per record or pair,
// so marks made on two devices at once all survive); the in-memory copy is loaded with the
// library model (library_collections.ts). Browser build and the sample library: kept in local
// storage under the keys below. Marks an older build kept in local storage move into a vault
// library once, and only those whose records are in that library.

import { desktopStep } from './bridge';
import { asRecord, loadLocalJson, onLocalStoreChange, removeLocal, saveLocalJson } from './local_store';

const NOT_DUP_KEY = 'folio_not_duplicates_v1';
export const NOT_DUPLICATES_KEY = NOT_DUP_KEY;
const MY_PUBS_KEY = 'folio_my_publications_v1';

interface NotDupStore {
  /** Sorted "a|b" id pairs. */
  pairs: string[];
}

interface MyPubsStore {
  ids: string[];
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

let notDup: { pairs: Set<string>; ids: Set<string> } | null = null;
let myPubs: Set<string> | null = null;

/** Mark names in the vault (folio-model LIBRARY_MARK_*). */
export const MARK_MY_PUBLICATION = 'my-publication';
export const MARK_NOT_DUPLICATE = 'not-duplicate';

/** The vault library whose marks are loaded (null: marks live in local storage). */
let native: { libraryId: string; pairs: Set<string>; pubs: Set<string>; report: (m: string) => void } | null = null;
const markListeners = new Set<() => void>();

/** Called after any change to the marks (here, from a vault reload or from local storage). */
export function onLibraryMarksChange(cb: () => void): () => void {
  markListeners.add(cb);
  return () => markListeners.delete(cb);
}

function marksChanged(): void {
  for (const cb of markListeners) cb();
}

onLocalStoreChange((key) => {
  if (key === NOT_DUP_KEY) notDup = null;
  if (key === MY_PUBS_KEY) myPubs = null;
  if (!native && (key === NOT_DUP_KEY || key === MY_PUBS_KEY)) marksChanged();
});

/**
 * Makes the marks of a vault library current (`libraryId` null: back to local storage). Marks
 * this window still holds in local storage from older builds name records of any library: only
 * those whose records are in this library move into its vault (and leave local storage); the
 * rest stay there until the library they belong to opens.
 */
export async function adoptNativeMarks(libraryId: string | null, marks: [string, string][], report: (m: string) => void): Promise<void> {
  notDup = null;
  myPubs = null;
  if (libraryId === null) {
    native = null;
    marksChanged();
    return;
  }
  const pairs = new Set(marks.filter(([m]) => m === MARK_NOT_DUPLICATE).map(([, k]) => k));
  const pubs = new Set(marks.filter(([m]) => m === MARK_MY_PUBLICATION).map(([, k]) => k));
  native = { libraryId, pairs, pubs, report };
  await moveLocalMarks(native);
  marksChanged();
}

/** Moves the local-storage marks whose records belong to the vault library `n` into it. */
async function moveLocalMarks(n: NonNullable<typeof native>): Promise<void> {
  const localP = localPairs();
  const localU = localPubs();
  if (!localP.length && !localU.length) return;
  const ids = [...new Set([...localU, ...localP.flatMap((p) => p.split('|'))])];
  const r = await desktopStep<string[]>('library_records_present', { libraryId: n.libraryId, ids }, 'check which marked records are in this library', n.report);
  if (!r.ok || native !== n) return; // Kept locally for the next try.
  const here = new Set(r.value);
  const movePairs = localP.filter((p) => p.split('|').every((id) => here.has(id)));
  const movePubs = localU.filter((id) => here.has(id));
  const sendP = movePairs.filter((k) => !n.pairs.has(k));
  const sendU = movePubs.filter((k) => !n.pubs.has(k));
  if (sendP.length && !(await sendMarks(MARK_NOT_DUPLICATE, sendP, true))) return;
  if (sendU.length && !(await sendMarks(MARK_MY_PUBLICATION, sendU, true))) return;
  // Moved: the vault holds them now (so a later removal is not undone); the rest stay here.
  const restP = localP.filter((p) => !movePairs.includes(p));
  const restU = localU.filter((id) => !movePubs.includes(id));
  if (movePairs.length) {
    if (restP.length) saveLocalJson(NOT_DUP_KEY, { pairs: restP }, 'the "not duplicates" list');
    else removeLocal(NOT_DUP_KEY, 'the "not duplicates" list');
  }
  if (movePubs.length) {
    if (restU.length) saveLocalJson(MY_PUBS_KEY, { ids: restU }, 'the My publications list');
    else removeLocal(MY_PUBS_KEY, 'the My publications list');
  }
}

function localPairs(): string[] {
  return loadLocalJson(NOT_DUP_KEY, 'the "not duplicates" list', validateNotDup, () => ({ pairs: [] })).pairs;
}

function localPubs(): string[] {
  return loadLocalJson(MY_PUBS_KEY, 'the My publications list', validateMyPubs, () => ({ ids: [] })).ids;
}

/** Applies a change to the vault copy now and sends it; a failure is reported and undone here. */
async function sendMarks(mark: string, keys: string[], present: boolean): Promise<boolean> {
  const n = native;
  if (!n || !keys.length) return true;
  const set = mark === MARK_NOT_DUPLICATE ? n.pairs : n.pubs;
  const before = keys.map((k) => set.has(k));
  for (const k of keys) {
    if (present) set.add(k);
    else set.delete(k);
  }
  const r = await desktopStep<number>('set_library_marks', { libraryId: n.libraryId, mark, keys, present }, present ? 'save the mark' : 'remove the mark', n.report);
  if (!r.ok && native === n) {
    keys.forEach((k, i) => (before[i] ? set.add(k) : set.delete(k)));
    marksChanged();
  }
  return r.ok;
}

function validateNotDup(v: unknown): NotDupStore | null {
  const o = asRecord(v);
  if (!o || !Array.isArray(o.pairs)) return null;
  return { pairs: o.pairs.filter((p): p is string => typeof p === 'string' && /^[^|]+\|[^|]+$/.test(p)) };
}

function validateMyPubs(v: unknown): MyPubsStore | null {
  const o = asRecord(v);
  if (!o || !Array.isArray(o.ids)) return null;
  return { ids: o.ids.filter((p): p is string => typeof p === 'string' && p.length > 0) };
}

function loadNotDup(): { pairs: Set<string>; ids: Set<string> } {
  if (native) {
    const ids = new Set<string>();
    for (const p of native.pairs) for (const id of p.split('|')) ids.add(id);
    return { pairs: native.pairs, ids };
  }
  if (!notDup) {
    const s = loadLocalJson(NOT_DUP_KEY, 'the "not duplicates" list', validateNotDup, () => ({ pairs: [] }));
    const pairs = new Set(s.pairs);
    const ids = new Set<string>();
    for (const p of pairs) for (const id of p.split('|')) ids.add(id);
    notDup = { pairs, ids };
  }
  return notDup;
}

function saveNotDup(pairs: Set<string>): boolean {
  notDup = null;
  return saveLocalJson(NOT_DUP_KEY, { pairs: [...pairs].sort() }, 'the "not duplicates" list');
}

/** True when the user said `a` and `b` are different works. */
export function isNotDuplicatePair(a: string, b: string): boolean {
  return a !== b && loadNotDup().pairs.has(pairKey(a, b));
}

/** Every record that is in at least one "not duplicates" pair. */
export function notDuplicateIds(): Set<string> {
  return new Set(loadNotDup().ids);
}

/** Records the user marked as not duplicates of `id`. */
export function notDuplicatesOf(id: string): string[] {
  const out: string[] = [];
  for (const p of loadNotDup().pairs) {
    const [a, b] = p.split('|');
    if (a === id) out.push(b);
    else if (b === id) out.push(a);
  }
  return out;
}

/** Marks every pair in the group as "not duplicates". Returns how many pairs were new. */
export function markNotDuplicates(ids: string[]): number {
  const uniq = [...new Set(ids.filter(Boolean))];
  const pairs = new Set(loadNotDup().pairs);
  const added: string[] = [];
  for (let i = 0; i < uniq.length; i++) {
    for (let j = i + 1; j < uniq.length; j++) {
      const k = pairKey(uniq[i], uniq[j]);
      if (!pairs.has(k)) {
        pairs.add(k);
        added.push(k);
      }
    }
  }
  if (!added.length) return 0;
  if (native) {
    void sendMarks(MARK_NOT_DUPLICATE, added, true);
    marksChanged();
    return added.length;
  }
  if (!saveNotDup(pairs)) return 0;
  return added.length;
}

/** Takes the "not duplicates" mark off the pair. */
export function unmarkNotDuplicates(a: string, b: string): boolean {
  const pairs = new Set(loadNotDup().pairs);
  if (!pairs.delete(pairKey(a, b))) return false;
  if (native) {
    void sendMarks(MARK_NOT_DUPLICATE, [pairKey(a, b)], false);
    marksChanged();
    return true;
  }
  return saveNotDup(pairs);
}

/** Drops pairs the user marked as not duplicates (works for audit clusters and local pairs). */
export function withoutNotDuplicates<P extends { primary_id: string; duplicate_id: string }>(pairs: P[]): P[] {
  const marked = loadNotDup().pairs;
  if (!marked.size) return pairs;
  return pairs.filter((p) => !marked.has(pairKey(p.primary_id, p.duplicate_id)));
}

// ---------------------------------------------------------------------------- my publications

function loadMyPubs(): Set<string> {
  if (native) return native.pubs;
  myPubs ??= new Set(loadLocalJson(MY_PUBS_KEY, 'the My publications list', validateMyPubs, () => ({ ids: [] })).ids);
  return myPubs;
}

export function isMyPublication(id: string): boolean {
  return loadMyPubs().has(id);
}

export function myPublicationIds(): Set<string> {
  return new Set(loadMyPubs());
}

/** Adds the records to (or removes them from) My publications. Returns false when not saved. */
export function setMyPublication(ids: string[], on: boolean): boolean {
  if (native) {
    const cur = native.pubs;
    const keys = [...new Set(ids.filter(Boolean))].filter((id) => cur.has(id) !== on);
    if (keys.length) {
      void sendMarks(MARK_MY_PUBLICATION, keys, on);
      marksChanged();
    }
    return true;
  }
  const next = new Set(loadMyPubs());
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  myPubs = null;
  return saveLocalJson(MY_PUBS_KEY, { ids: [...next].sort() }, 'the My publications list');
}

/** Test hook. */
export function resetLibraryMarksForTests(): void {
  notDup = null;
  myPubs = null;
  native = null;
}

// ---------------------------------------------------------------------------- recently read

/** Days a record stays in Recently read after it was last opened. */
export const RECENTLY_READ_DAYS = 30;

/** True when `lastReadYmd` ("YYYY-MM-DD") is within the last RECENTLY_READ_DAYS days of `now`. */
export function isRecentlyRead(lastReadYmd: string | undefined, now = Date.now()): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(lastReadYmd ?? '');
  if (!m) return false;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  return now - t <= RECENTLY_READ_DAYS * 86_400_000 && t <= now + 86_400_000;
}
