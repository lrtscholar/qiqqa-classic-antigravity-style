// Search index for the downloaded journal pool, built once per pool (at load or sync time, or
// in idle time after start-up) so that filtering on each keystroke stays under 1 ms.
//
// Matching is by word prefix: "platf" finds "platform". A term holding punctuation (a DOI, a
// citekey with a dot) falls back to a substring test over that item's text.

import type { JournalWorkItemDto } from './journal_catalog';
import { enrichPoolItem, loadJournalAlertsState } from './journal_pool_state';

export interface PreparedPoolItem {
  it: JournalWorkItemDto;
  doi: string;
  /** Lower-cased searchable text, for the rare substring fallback. */
  hay: string;
  /** Word counts of title + abstract (relevance sort). */
  words: Map<string, number>;
  authors: string;
  /** Sort key for newest first. */
  dateKey: string;
}

export interface PoolIndex {
  signature: string;
  items: PreparedPoolItem[];
  /** word -> indices of the items holding it */
  postings: Map<string, number[]>;
  /** All words, sorted, for prefix lookups. */
  vocab: string[];
  /** term -> matching item indices (a query is typed one letter at a time). */
  termCache: Map<string, Set<number>>;
}

const WORD = /[a-z0-9]+/g;

function words(text: string): string[] {
  return text.toLowerCase().match(WORD) ?? [];
}

/** Cheap identity of a pool's contents: its size and a hash of its DOIs and titles. */
export function poolSignature(pool: JournalWorkItemDto[]): string {
  let h = 2166136261;
  for (const it of pool) {
    const s = `${it.doi}\u0001${it.title}\u0001${it.abstract_text?.length ?? 0}`;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return `${pool.length}:${(h >>> 0).toString(36)}`;
}

let current: PoolIndex | null = null;
const byArray = new WeakMap<JournalWorkItemDto[], PoolIndex>();

export function buildPoolIndex(pool: JournalWorkItemDto[], signature = poolSignature(pool)): PoolIndex {
  const items: PreparedPoolItem[] = [];
  const postings = new Map<string, number[]>();
  pool.forEach((raw, idx) => {
    const it = enrichPoolItem(raw);
    const hay = `${it.title} ${it.authors_display} ${it.venue} ${it.abstract_text} ${it.citekey} ${it.doi}`.toLowerCase();
    const counts = new Map<string, number>();
    for (const w of words(`${it.title} ${it.abstract_text}`)) counts.set(w, (counts.get(w) ?? 0) + 1);
    for (const w of new Set(hay.match(WORD) ?? [])) {
      const list = postings.get(w);
      if (list) list.push(idx);
      else postings.set(w, [idx]);
    }
    items.push({ it, doi: it.doi.toLowerCase(), hay, words: counts, authors: it.authors_display.toLowerCase(), dateKey: it.published_date || String(it.year ?? '') });
  });
  return { signature, items, postings, vocab: [...postings.keys()].sort(), termCache: new Map() };
}

/** The index for this pool, reusing the last one while the pool's contents are unchanged. */
export function poolIndexFor(pool: JournalWorkItemDto[]): PoolIndex {
  // Same array, same length: nothing was merged in (syncs replace the array). Skip hashing.
  const seen = byArray.get(pool);
  if (seen && seen.items.length === pool.length && seen === current) return seen;
  const sig = poolSignature(pool);
  if (!current || current.signature !== sig) current = buildPoolIndex(pool, sig);
  byArray.set(pool, current);
  return current;
}

/** Builds the index when the browser is idle, so the first filter after opening the pool is fast too. */
export function warmPoolIndex(pool: JournalWorkItemDto[]): void {
  const run = () => void poolIndexFor(pool);
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(run, { timeout: 2000 });
  else setTimeout(run, 0);
}

function lowerBound(arr: string[], key: string): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Indices of the items matching one query term (lower-case). */
export function itemsMatching(index: PoolIndex, term: string): Set<number> {
  const hit = index.termCache.get(term);
  if (hit) return hit;
  const out = new Set<number>();
  if (/^[a-z0-9]+$/.test(term)) {
    for (let i = lowerBound(index.vocab, term); i < index.vocab.length && index.vocab[i].startsWith(term); i++) {
      for (const idx of index.postings.get(index.vocab[i])!) out.add(idx);
    }
  } else {
    index.items.forEach((p, idx) => {
      if (p.hay.includes(term)) out.add(idx);
    });
  }
  if (index.termCache.size > 200) index.termCache.clear();
  index.termCache.set(term, out);
  return out;
}

/** At start-up: read the saved pool and index it when the browser is idle. */
export function warmSavedPoolWhenIdle(): void {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const run = () => void poolIndexFor(loadJournalAlertsState().localPool);
  if (ric) ric(run, { timeout: 5000 });
  else setTimeout(run, 1000);
}

/** Test hook. */
export function resetPoolIndexForTests(): void {
  current = null;
}
