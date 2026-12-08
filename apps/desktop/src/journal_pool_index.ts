// Word index for the downloaded journal pool, so a search over 1,200 articles stays under 1 ms
// per keystroke. It holds only text structures (word postings, word counts); the filter reads
// every other field (citations, rank, dates, open-access link) from the live pool objects, so a
// sync that updates them can never leave the index answering with old values.
//
// Matching is by word prefix ("platf" finds "platform"). A term holding punctuation (a DOI, a
// citekey with a dot) falls back to a substring test over the item's text.

import type { JournalWorkItemDto } from './journal_catalog';
import { peekJournalAlertsState } from './journal_pool_state';

export interface PoolIndex {
  /** Content signature of the searchable text, position by position. */
  signature: string;
  size: number;
  /** Lower-cased searchable text per item, for the substring fallback. */
  hay: string[];
  /** word -> items whose title + abstract use it, with how often (relevance sort). */
  counts: Map<string, { idx: Uint32Array; n: Uint16Array }>;
  /** word -> positions of the items holding it */
  postings: Map<string, Uint32Array>;
  /** All words, sorted, for prefix ranges. */
  vocab: string[];
  /** Each item's distinct words, sorted (to narrow a longer prefix from a shorter one's matches). */
  itemWords: string[][];
  /** Matches for every one- and two-letter prefix, built with the index (the costliest prefixes). */
  shortPrefixes: Map<string, Uint8Array>;
  /** term -> 1 per matching position (a query is typed one letter at a time). */
  termCache: Map<string, Uint8Array>;
}

const WORD = /[a-z0-9]+/g;

/** The text the search looks at; the index must be rebuilt whenever any of it changes. */
export function searchableText(it: JournalWorkItemDto): string {
  return `${it.title} ${it.authors_display} ${it.venue} ${it.abstract_text} ${it.citekey} ${it.doi}`.toLowerCase();
}

/**
 * Hash of every searchable field, in pool order, abstracts included in full (fields the filter
 * reads live, like citations and links, are left out). Computed at most once per pool array:
 * arrays are never changed in place, so a changed item always arrives in a new array.
 */
const signatures = new WeakMap<JournalWorkItemDto[], string>();

export function poolSignature(pool: JournalWorkItemDto[]): string {
  const known = signatures.get(pool);
  if (known) return known;
  let h = 2166136261;
  const mix = (s: string | null | undefined) => {
    s ??= ''; // older saved items may lack a field
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    h = Math.imul(h ^ 31, 16777619); // field separator
  };
  for (const it of pool) {
    mix(it.doi);
    mix(it.title);
    mix(it.authors_display);
    mix(it.venue);
    mix(it.citekey);
    mix(it.abstract_text);
  }
  const sig = `${pool.length}:${(h >>> 0).toString(36)}`;
  signatures.set(pool, sig);
  return sig;
}

/**
 * Searchable text per item for the substring scan used before the index is ready, built once per
 * pool array (rebuilding it on every keystroke cost several milliseconds).
 */
const scanText = new WeakMap<JournalWorkItemDto[], string[]>();

/** Lower-cased text per item object: a sync keeps unchanged items, so their text is reused. */
const itemText = new WeakMap<JournalWorkItemDto, string>();

function textOf(it: JournalWorkItemDto): string {
  let t = itemText.get(it);
  if (t === undefined) itemText.set(it, (t = searchableText(it)));
  return t;
}

export function poolScanText(pool: JournalWorkItemDto[]): string[] {
  let hay = scanText.get(pool);
  if (!hay) scanText.set(pool, (hay = pool.map(textOf)));
  return hay;
}

/** Scan results per pool array and term, so the next letter typed only re-checks the last matches. */
const scanTerms = new WeakMap<JournalWorkItemDto[], Map<string, Uint8Array>>();

/** 1 at every position whose text contains the (lower-case) term, by substring scan. */
export function scanMatches(pool: JournalWorkItemDto[], term: string): Uint8Array {
  const hay = poolScanText(pool);
  let cache = scanTerms.get(pool);
  if (!cache) scanTerms.set(pool, (cache = new Map()));
  const hit = cache.get(term);
  if (hit) return hit;
  // Text containing "plat" also contains "pla": start from the longest cached prefix's matches.
  let from: Uint8Array | null = null;
  for (let k = term.length - 1; k > 0 && !from; k--) from = cache.get(term.slice(0, k)) ?? null;
  const out = new Uint8Array(pool.length);
  for (let i = 0; i < pool.length; i++) if ((!from || from[i] === 1) && hay[i].includes(term)) out[i] = 1;
  if (cache.size > 256) cache.clear();
  cache.set(term, out);
  return out;
}

let current: PoolIndex | null = null;
/**
 * Arrays already checked against `current`. Pool arrays are never changed in place (every merge
 * builds a new array; tests/unit/journal_pool_perf.test.ts checks for in-place writes), so an
 * array checked once stays valid while `current` is the same index.
 */
const checked = new WeakMap<JournalWorkItemDto[], PoolIndex>();

/** Builds an index item by item, so idle-time builds can stop and resume between slices. */
class IndexBuilder {
  private hay: string[] = [];
  private countLists = new Map<string, { idx: number[]; n: number[] }>();
  private lists = new Map<string, number[]>();
  private itemWords: string[][] = [];
  private shortPrefixes = new Map<string, Uint8Array>();
  next = 0;

  readonly pool: JournalWorkItemDto[];
  readonly signature: string;

  constructor(pool: JournalWorkItemDto[], signature: string) {
    this.pool = pool;
    this.signature = signature;
  }

  get done(): boolean {
    return this.next >= this.pool.length;
  }

  private mark(prefix: string, idx: number): void {
    let bits = this.shortPrefixes.get(prefix);
    if (!bits) this.shortPrefixes.set(prefix, (bits = new Uint8Array(this.pool.length)));
    bits[idx] = 1;
  }

  addNext(): void {
    const idx = this.next++;
    const it = this.pool[idx];
    const h = textOf(it);
    this.hay.push(h);
    const counts = new Map<string, number>();
    for (const w of `${it.title} ${it.abstract_text}`.toLowerCase().match(WORD) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1);
    for (const [w, n] of counts) {
      const l = this.countLists.get(w);
      if (l) {
        l.idx.push(idx);
        l.n.push(n);
      } else this.countLists.set(w, { idx: [idx], n: [n] });
    }
    const distinct = [...new Set(h.match(WORD) ?? [])].sort();
    this.itemWords.push(distinct);
    let last1 = '';
    let last2 = '';
    for (const w of distinct) {
      const list = this.lists.get(w);
      if (list) list.push(idx);
      else this.lists.set(w, [idx]);
      // Sorted words: each one- and two-letter prefix is marked once per item.
      if (w[0] !== last1) this.mark((last1 = w[0]), idx);
      const p2 = w.slice(0, 2);
      if (p2.length === 2 && p2 !== last2) this.mark((last2 = p2), idx);
    }
  }

  finish(): PoolIndex {
    const postings = new Map<string, Uint32Array>();
    for (const [w, l] of this.lists) postings.set(w, Uint32Array.from(l));
    const counts = new Map<string, { idx: Uint32Array; n: Uint16Array }>();
    for (const [w, l] of this.countLists) counts.set(w, { idx: Uint32Array.from(l.idx), n: Uint16Array.from(l.n, (x) => Math.min(x, 65535)) });
    return {
      signature: this.signature,
      size: this.pool.length,
      hay: this.hay,
      counts,
      postings,
      vocab: [...postings.keys()].sort(),
      itemWords: this.itemWords,
      shortPrefixes: this.shortPrefixes,
      termCache: new Map(),
    };
  }
}

export function buildPoolIndex(pool: JournalWorkItemDto[], signature = poolSignature(pool)): PoolIndex {
  const b = new IndexBuilder(pool, signature);
  while (!b.done) b.addNext();
  return b.finish();
}

/** The index for this pool if one is built for exactly its contents, else null (and a build is queued). */
export function readyPoolIndex(pool: JournalWorkItemDto[]): PoolIndex | null {
  const ready = readyPoolIndexNoWarm(pool);
  if (!ready) warmPoolIndex(pool);
  return ready;
}

/** Builds (or reuses) the index for this pool now. */
export function poolIndexFor(pool: JournalWorkItemDto[]): PoolIndex {
  const ready = readyPoolIndexNoWarm(pool);
  if (ready) return ready;
  current = buildPoolIndex(pool);
  checked.set(pool, current);
  return current;
}

function readyPoolIndexNoWarm(pool: JournalWorkItemDto[]): PoolIndex | null {
  const seen = checked.get(pool);
  if (seen && seen === current && seen.size === pool.length) return seen;
  // This pool's index is being built: answer from the scan text, without hashing on a keystroke.
  if (building && building.pool === pool) return null;
  if (current && current.size === pool.length && current.signature === poolSignature(pool)) {
    checked.set(pool, current);
    return current;
  }
  return null;
}

type IdleDeadline = { timeRemaining: () => number };
type IdleFn = (cb: (d?: IdleDeadline) => void, o?: { timeout: number }) => number;

let building: IndexBuilder | null = null;

/**
 * Builds the index in idle-time slices of a few milliseconds (at start-up, after a sync, or when
 * a search starts early), so neither typing nor scrolling waits for it.
 */
export function warmPoolIndex(pool: JournalWorkItemDto[]): void {
  if (readyPoolIndexNoWarm(pool)) return;
  if (building && building.pool === pool) return;
  building = new IndexBuilder(pool, poolSignature(pool));
  const ric = (globalThis as { requestIdleCallback?: IdleFn }).requestIdleCallback;
  const schedule = (fn: (d?: IdleDeadline) => void) => (ric ? ric(fn, { timeout: 1000 }) : setTimeout(fn, 0));
  const slice = (d?: IdleDeadline) => {
    const b = building;
    if (!b || b.pool !== pool) return; // a newer pool took over
    const until = performance.now() + Math.min(8, Math.max(2, d?.timeRemaining() ?? 4));
    while (!b.done && performance.now() < until) b.addNext();
    if (!b.done) {
      schedule(slice);
      return;
    }
    building = null;
    current = b.finish();
    checked.set(pool, current);
  };
  schedule(slice);
}

/** At start-up: read the saved pool and index it when the browser is idle. */
export function warmSavedPoolWhenIdle(): void {
  const ric = (globalThis as { requestIdleCallback?: IdleFn }).requestIdleCallback;
  const run = () => warmPoolIndex(peekJournalAlertsState().localPool);
  if (ric) ric(run, { timeout: 5000 });
  else setTimeout(run, 1000);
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

/** Adds `weight` × (occurrences of `word` in title + abstract) to each item's score. */
export function addWordScores(index: PoolIndex, word: string, weight: number, scores: Float64Array): void {
  const c = index.counts.get(word);
  if (!c) return;
  for (let k = 0; k < c.idx.length; k++) scores[c.idx[k]] += weight * c.n[k];
}

/** Above this many vocabulary words in a prefix's range, narrowing from a shorter prefix is cheaper. */
const UNION_LIMIT = 48;

/** 1 at every pool position whose text matches the (lower-case) term. */
export function itemsMatching(index: PoolIndex, term: string): Uint8Array {
  const hit = index.termCache.get(term);
  if (hit) return hit;
  let out: Uint8Array;
  if (/^[a-z0-9]+$/.test(term)) {
    if (term.length <= 2) return index.shortPrefixes.get(term) ?? new Uint8Array(index.size);
    const lo = lowerBound(index.vocab, term);
    let hi = lo;
    while (hi < index.vocab.length && hi - lo <= UNION_LIMIT && index.vocab[hi].startsWith(term)) hi++;
    if (hi - lo <= UNION_LIMIT) {
      // Few words carry this prefix: union their item lists.
      out = new Uint8Array(index.size);
      for (let v = lo; v < hi; v++) {
        const list = index.postings.get(index.vocab[v])!;
        for (let k = 0; k < list.length; k++) out[list[k]] = 1;
      }
    } else {
      // Many words: only items matching a shorter prefix can match; check each one's sorted words.
      const base = shorterPrefixBits(index, term);
      out = new Uint8Array(index.size);
      for (let i = 0; i < index.size; i++) {
        if (base[i] !== 1) continue;
        const ws = index.itemWords[i];
        const at = lowerBound(ws, term);
        if (at < ws.length && ws[at].startsWith(term)) out[i] = 1;
      }
    }
  } else {
    out = new Uint8Array(index.size);
    for (let i = 0; i < index.size; i++) if (index.hay[i].includes(term)) out[i] = 1;
  }
  if (index.termCache.size > 300) index.termCache.clear();
  index.termCache.set(term, out);
  return out;
}

function shorterPrefixBits(index: PoolIndex, term: string): Uint8Array {
  for (let n = term.length - 1; n >= 3; n--) {
    const hit = index.termCache.get(term.slice(0, n));
    if (hit) return hit;
  }
  return index.shortPrefixes.get(term.slice(0, 2)) ?? new Uint8Array(index.size);
}

/** Test hook. */
export function resetPoolIndexForTests(): void {
  current = null;
  building = null;
}
