// Word index for the downloaded journal pool, so a search over 1,200 articles stays under 1 ms
// per keystroke. It holds only text structures (word postings, word counts); the filter reads
// every other field (citations, rank, dates, open-access link) from the live pool objects, so a
// sync that updates them can never leave the index answering with old values.
//
// Matching is by word prefix ("platf" finds "platform"). A term holding punctuation (a DOI, a
// citekey with a dot) falls back to a substring test over the item's text.

import type { JournalRankTier, JournalWorkItemDto } from './journal_catalog';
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

/** FNV-1a over the searchable fields, one item at a time (so idle slices can stop between items). */
class SignatureHasher {
  private h = 2166136261;

  private mix(s: string | null | undefined): void {
    s ??= ''; // older saved items may lack a field
    let h = this.h;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    this.h = Math.imul(h ^ 31, 16777619); // field separator
  }

  add(it: JournalWorkItemDto): void {
    this.mix(it.doi);
    this.mix(it.title);
    this.mix(it.authors_display);
    this.mix(it.venue);
    this.mix(it.citekey);
    this.mix(it.abstract_text);
  }

  result(n: number): string {
    return `${n}:${(this.h >>> 0).toString(36)}`;
  }
}

export function poolSignature(pool: JournalWorkItemDto[]): string {
  const known = signatures.get(pool);
  if (known) return known;
  const hasher = new SignatureHasher();
  for (const it of pool) hasher.add(it);
  const sig = hasher.result(pool.length);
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

// Keep the location of the first match as well as the matching articles.
// A longer word cannot start before that location, even if the remaining
// letters force a later occurrence. Limit the temporary cache per pool.
interface ScanResult { bits: Uint8Array; starts?: Int32Array }
const scanTerms = new WeakMap<JournalWorkItemDto[], Map<string, ScanResult>>();

const isWord = (term: string) => /^[a-z0-9]+$/.test(term);

/** Use exactly the same word boundaries as WORD. In particular, a query
 * for "risk" never switches its answer for "brisk" when the build finishes. */
function firstPrefix(text: string, term: string, start: number): number {
  if (text.startsWith(term, start)) return start;
  let at = text.indexOf(term, start + 1);
  while (at > 0) {
    const c = text.charCodeAt(at - 1);
    if ((c < 97 || c > 122) && (c < 48 || c > 57)) break;
    at = text.indexOf(term, at + 1);
  }
  return at;
}

/** Match word prefixes or literal punctuation-bearing terms during the build. */
export function scanMatches(pool: JournalWorkItemDto[], term: string): Uint8Array {
  const hay = poolScanText(pool);
  let cache = scanTerms.get(pool);
  if (!cache) scanTerms.set(pool, (cache = new Map()));
  const hit = cache.get(term);
  if (hit) return hit.bits;
  const prefix = isWord(term);
  // Don't narrow a substring search such as "10." by the word prefix "10".
  // "ab10.1" must appear even if the preceding keystrokes ruled it out.
  let from: ScanResult | undefined;
  if (prefix) {
    for (let k = term.length - 1; k > 0 && !from; k--) from = cache.get(term.slice(0, k));
  }
  const bits = new Uint8Array(pool.length);
  const starts = prefix ? new Int32Array(pool.length) : undefined;
  for (let i = 0; i < pool.length; i++) {
    if (from && !from.bits[i]) continue;
    if (starts) {
      const first = firstPrefix(hay[i], term, from?.starts?.[i] ?? 0);
      if (first < 0) continue;
      starts[i] = first;
    } else if (!hay[i].includes(term)) continue;
    bits[i] = 1;
  }
  if (cache.size >= 256) cache.clear();
  cache.set(term, { bits, starts });
  return bits;
}

let current: PoolIndex | null = null;
/**
 * Arrays already checked against `current`. Pool arrays are never changed in place (every merge
 * builds a new array; tests/unit/journal_pool_perf.test.ts checks for in-place writes), so an
 * array checked once stays valid while `current` is the same index.
 */
const checked = new WeakMap<JournalWorkItemDto[], PoolIndex>();

// Text is immutable for an article object. A sync that adds a few articles
// should not split and sort every unchanged abstract again. The weak cache
// retains only the word list already used in the index and compact counts.
const itemTerms = new WeakMap<JournalWorkItemDto, { words: string[]; weights: Uint16Array }>();

function termsOf(it: JournalWorkItemDto) {
  const cached = itemTerms.get(it);
  if (cached) return cached;
  const counts = new Map<string, number>();
  for (const w of `${it.title} ${it.abstract_text}`.toLowerCase().match(WORD) ?? []) {
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  // Author, venue and identifiers are searchable but don't carry relevance weight.
  for (const w of `${it.authors_display} ${it.venue} ${it.citekey} ${it.doi}`.toLowerCase().match(WORD) ?? []) {
    if (!counts.has(w)) counts.set(w, 0);
  }
  const words = [...counts.keys()].sort();
  const weights = new Uint16Array(words.length);
  for (let i = 0; i < words.length; i++) weights[i] = Math.min(65535, counts.get(words[i])!);
  const terms = { words, weights };
  itemTerms.set(it, terms);
  return terms;
}

/** Builds an index item by item, so idle-time builds can stop and resume between slices. */
class IndexBuilder {
  private hay: string[] = [];
  private countLists = new Map<string, { idx: number[]; n: number[] }>();
  private lists = new Map<string, number[]>();
  private itemWords: string[][] = [];
  private shortPrefixes = new Map<string, Uint8Array>();
  next = 0;

  readonly pool: JournalWorkItemDto[];

  constructor(pool: JournalWorkItemDto[]) {
    this.pool = pool;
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
    this.hay.push(textOf(it));
    const { words, weights } = termsOf(it);
    this.itemWords.push(words);
    let last1 = '';
    let last2 = '';
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (weights[i]) {
        const l = this.countLists.get(w);
        if (l) {
          l.idx.push(idx);
          l.n.push(weights[i]);
        } else this.countLists.set(w, { idx: [idx], n: [weights[i]] });
      }
      const list = this.lists.get(w);
      if (list) list.push(idx);
      else this.lists.set(w, [idx]);
      // Sorted words: each one- and two-letter prefix is marked once per item.
      if (w[0] !== last1) this.mark((last1 = w[0]), idx);
      const p2 = w.slice(0, 2);
      if (p2.length === 2 && p2 !== last2) this.mark((last2 = p2), idx);
    }
  }

  /** Assembles the index in small steps (yield = a place an idle slice may stop). */
  *finishSteps(signature: string): Generator<void, PoolIndex> {
    const postings = new Map<string, Uint32Array>();
    let n = 0;
    for (const [w, l] of this.lists) {
      postings.set(w, Uint32Array.from(l));
      if (++n % 64 === 0) yield;
    }
    const counts = new Map<string, { idx: Uint32Array; n: Uint16Array }>();
    for (const [w, l] of this.countLists) {
      counts.set(w, { idx: Uint32Array.from(l.idx), n: Uint16Array.from(l.n) });
      if (++n % 64 === 0) yield;
    }
    const vocab = yield* sortedInSteps([...postings.keys()]);
    return {
      signature,
      size: this.pool.length,
      hay: this.hay,
      counts,
      postings,
      vocab,
      itemWords: this.itemWords,
      shortPrefixes: this.shortPrefixes,
      termCache: new Map(),
    };
  }
}

/** Sorts strings in runs of 512 and merges the runs, yielding between pieces of work. */
function* sortedInSteps(words: string[]): Generator<void, string[]> {
  const RUN = 512;
  let runs: string[][] = [];
  for (let i = 0; i < words.length; i += RUN) {
    runs.push(words.slice(i, i + RUN).sort());
    yield;
  }
  while (runs.length > 1) {
    const next: string[][] = [];
    for (let r = 0; r < runs.length; r += 2) {
      const a = runs[r];
      const b = runs[r + 1];
      if (!b) {
        next.push(a);
        continue;
      }
      const out = new Array<string>(a.length + b.length);
      let i = 0;
      let j = 0;
      let k = 0;
      while (i < a.length && j < b.length) {
        out[k++] = a[i] <= b[j] ? a[i++] : b[j++];
        if ((k & 1023) === 0) yield;
      }
      while (i < a.length) out[k++] = a[i++];
      while (j < b.length) out[k++] = b[j++];
      next.push(out);
      yield;
    }
    runs = next;
  }
  return runs[0] ?? [];
}

/** Runs a step generator to the end at once (tests, and explicit synchronous builds). */
function runAll<T>(g: Generator<void, T>): T {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}

export function buildPoolIndex(pool: JournalWorkItemDto[], signature = poolSignature(pool)): PoolIndex {
  const b = new IndexBuilder(pool);
  while (!b.done) b.addNext();
  return runAll(b.finishSteps(signature));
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
  const sig = poolSignature(pool);
  if (current && current.size === pool.length && current.signature === sig) {
    checked.set(pool, current);
    return current;
  }
  current = buildPoolIndex(pool, sig);
  checked.set(pool, current);
  return current;
}

function readyPoolIndexNoWarm(pool: JournalWorkItemDto[]): PoolIndex | null {
  const seen = checked.get(pool);
  if (seen && seen === current && seen.size === pool.length) return seen;
  // This pool's index is being built: answer from the scan text, without hashing on a keystroke.
  if (building && building.pool === pool) return null;
  // Compare contents only when the hash is already known: hashing is idle-time work, never a keystroke's.
  const sig = signatures.get(pool);
  if (sig && current && current.size === pool.length && current.signature === sig) {
    checked.set(pool, current);
    return current;
  }
  return null;
}

type IdleDeadline = { timeRemaining: () => number };
type IdleFn = (cb: (d?: IdleDeadline) => void, o?: { timeout: number }) => number;

const rankWeight = (r?: JournalRankTier): number => (r === 'Nature/Science' ? 3 : r === 'ABDC A*' ? 2 : r === 'ABDC A' ? 1 : 0);

/** Packs a relevance score with the position as tie-breaker (ascending key = best first). */
export function relevanceKey(score: number, i: number): number {
  // Positions must stay below 65,536; the pool is capped far below that (MAX_POOL_ITEMS).
  return -Math.round(score * 1000) * 65536 + i;
}

export interface PoolOrders {
  /** Positions sorted newest first, most cited first, and by rank then citations. */
  date: Uint32Array;
  cites: Uint32Array;
  rank: Uint32Array;
  /** Relevance base per position: rank weight and citations. */
  base: Float64Array;
  /** Positions by relevance base (no library words): built here, in idle time, not on the first keystroke. */
  relevance: Uint32Array;
  /** Each position's packed relevance key (see relevanceKey). */
  relevanceKey: Float64Array;
}

/**
 * Sort orders per pool array, computed once. Pool arrays and their items are never changed in
 * place (a sync builds a new array, see journal_pool_perf.test.ts), so the orders stay valid.
 */
const orderCache = new WeakMap<JournalWorkItemDto[], PoolOrders>();

/** "2024-05-17" -> 20240517, "2024" -> 20240000 (so a bare year sorts before its dated articles). */
function dateNumber(it: JournalWorkItemDto): number {
  const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(it.published_date || String(it.year ?? ''));
  return m ? Number(m[1]) * 10000 + Number(m[2] ?? 0) * 100 + Number(m[3] ?? 0) : 0;
}

/** Positions sorted by `key` descending, ties by position: keys packed with the position, sorted natively. */
function orderBy(n: number, key: (i: number) => number): Uint32Array {
  const packed = new Float64Array(n);
  for (let i = 0; i < n; i++) packed[i] = -key(i) * 65536 + i;
  packed.sort();
  const out = new Uint32Array(n);
  for (let k = 0; k < n; k++) out[k] = ((packed[k] % 65536) + 65536) % 65536;
  return out;
}

export function poolOrders(pool: JournalWorkItemDto[]): PoolOrders {
  let o = orderCache.get(pool);
  if (!o) {
    const n = pool.length; // below 65,536 (MAX_POOL_ITEMS), as the packing needs
    const dates = Float64Array.from(pool, dateNumber);
    const cites = Float64Array.from(pool, (it) => Math.max(0, Math.min(it.cited_by_count || 0, 1e7)));
    const rw = Float64Array.from(pool, (it) => rankWeight(it.rank));
    o = {
      date: orderBy(n, (i) => dates[i]),
      cites: orderBy(n, (i) => cites[i]),
      rank: orderBy(n, (i) => rw[i] * (1e7 + 1) + cites[i]),
      base: Float64Array.from(rw, (w, i) => w * 4 + Math.min(15, Math.log1p(cites[i]) * 3)),
      relevance: new Uint32Array(0),
      relevanceKey: new Float64Array(0),
    };
    const key = Float64Array.from(o.base, (b, i) => relevanceKey(b, i));
    o.relevanceKey = key;
    const sorted = Float64Array.from(key).sort();
    o.relevance = Uint32Array.from(sorted, (k) => ((k % 65536) + 65536) % 65536);
    orderCache.set(pool, o);
  }
  return o;
}

/** Slice counts and durations, for the perf test. */
export const warmStats = { slices: 0, longestSliceMs: 0, sliceMs: [] as number[] };

/** The idle-time job for one pool array: hash, search text, word lists, then assembly. */
let building: { pool: JournalWorkItemDto[]; steps: Generator<void, void> } | null = null;

function* warmSteps(pool: JournalWorkItemDto[]): Generator<void, void> {
  // 1. Content hash, so an unchanged pool (a reload, the journal view's own copy) reuses the index.
  let signature = signatures.get(pool);
  if (!signature) {
    const hasher = new SignatureHasher();
    for (let i = 0; i < pool.length; i++) {
      hasher.add(pool[i]);
      if ((i & 15) === 15) yield;
    }
    signatures.set(pool, (signature = hasher.result(pool.length)));
  }
  // Sort orders for the filter (three sorts of the pool), so the first keystroke does not pay for them.
  poolOrders(pool);
  yield;
  if (current && current.size === pool.length && current.signature === signature) {
    checked.set(pool, current);
    return;
  }
  // 2. Search text for the substring scan, so a search typed during the build costs no set-up.
  if (!scanText.has(pool)) {
    const hay: string[] = [];
    for (let i = 0; i < pool.length; i++) {
      hay.push(textOf(pool[i]));
      if ((i & 15) === 15) yield;
    }
    scanText.set(pool, hay);
  }
  yield;
  // 3. Word lists, item by item; 4. assembly in small steps.
  const b = new IndexBuilder(pool);
  while (!b.done) {
    b.addNext();
    yield;
  }
  const index = yield* b.finishSteps(signature);
  current = index;
  checked.set(pool, index);
}

/**
 * Builds the index in idle-time slices of 2–5 ms (at start-up, when the journal view opens, after
 * a sync, or when a search starts early), so neither typing nor scrolling waits for it.
 */
export function warmPoolIndex(pool: JournalWorkItemDto[]): void {
  const seen = checked.get(pool);
  if (seen && seen === current) return;
  if (building && building.pool === pool) return;
  const job = { pool, steps: warmSteps(pool) };
  building = job;
  const ric = (globalThis as { requestIdleCallback?: IdleFn }).requestIdleCallback;
  const schedule = (fn: (d?: IdleDeadline) => void) => (ric ? ric(fn, { timeout: 1000 }) : setTimeout(fn, 0));
  const slice = (d?: IdleDeadline) => {
    if (building !== job) return; // a newer pool took over
    const start = performance.now();
    // Reserve a little headroom for rendering and the last complete item.
    const until = start + (d ? Math.min(5, Math.max(2, d.timeRemaining() - 1)) : 3);
    let finished = false;
    while (performance.now() < until) {
      if (job.steps.next().done) {
        finished = true;
        break;
      }
    }
    const took = performance.now() - start;
    warmStats.slices++;
    warmStats.longestSliceMs = Math.max(warmStats.longestSliceMs, took);
    if (warmStats.sliceMs.length < 2000) warmStats.sliceMs.push(took);
    if (finished) {
      if (building === job) building = null;
      return;
    }
    schedule(slice);
  };
  schedule(slice);
}

/** At start-up: read the saved pool and index it as soon as the browser is idle (within 0.5 s). */
export function warmSavedPoolWhenIdle(): void {
  const ric = (globalThis as { requestIdleCallback?: IdleFn }).requestIdleCallback;
  const run = () => warmPoolIndex(peekJournalAlertsState().localPool);
  if (ric) ric(run, { timeout: 500 });
  else setTimeout(run, 200);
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
  if (isWord(term)) {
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
