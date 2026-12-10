// Marks the user puts on library records, kept in synced local storage:
// - "Not duplicates": groups of records the user says are different works even though the
//   duplicate check pairs them. The Duplicate items view, the duplicate audit and duplicate
//   checks when the browser extension saves respect them.
// - "My publications": records the user authored (Zotero's My Publications view).

import { asRecord, loadLocalJson, onLocalStoreChange, saveLocalJson } from './local_store';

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

onLocalStoreChange((key) => {
  if (key === NOT_DUP_KEY) notDup = null;
  if (key === MY_PUBS_KEY) myPubs = null;
});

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
  let n = 0;
  for (let i = 0; i < uniq.length; i++) {
    for (let j = i + 1; j < uniq.length; j++) {
      const k = pairKey(uniq[i], uniq[j]);
      if (!pairs.has(k)) {
        pairs.add(k);
        n++;
      }
    }
  }
  if (n && !saveNotDup(pairs)) return 0;
  return n;
}

/** Takes the "not duplicates" mark off the pair. */
export function unmarkNotDuplicates(a: string, b: string): boolean {
  const pairs = new Set(loadNotDup().pairs);
  if (!pairs.delete(pairKey(a, b))) return false;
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
