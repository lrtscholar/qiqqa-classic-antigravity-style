// RSS / Atom feeds: saved subscriptions and entries, downloads (desktop: Rust, approved hosts
// only; browser: a plain fetch, which most feed servers' CORS rules refuse), refresh and the
// optional interval refresh (off unless the user picks an interval for a feed).

import { invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import { describeDesktopError } from './desktop_step';
import { loadLocalJson, saveLocalJson } from './local_store';
import { newId } from './new_id';
import {
  emptyFeedState,
  feedHostOf,
  feedsDue,
  mergeFetchedItems,
  normalizeFeedState,
  parseFeed,
  type FeedState,
  type FeedSubscription,
} from './feed_core';

const FEEDS_KEY = 'folio_feeds_v1';

let cache: FeedState | null = null;
const listeners = new Set<() => void>();

export function loadFeedState(): FeedState {
  if (!cache) cache = loadLocalJson(FEEDS_KEY, 'the feeds', (v) => normalizeFeedState(v), emptyFeedState);
  return cache;
}

export function saveFeedState(st: FeedState): void {
  cache = st;
  saveLocalJson(FEEDS_KEY, st, 'the feeds');
  for (const cb of listeners) cb();
}

/** Called after any change (refreshes in the background included). */
export function onFeedsChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// ------------------------------------------------------------------------------------------
// Approved hosts (desktop)
// ------------------------------------------------------------------------------------------

/** Hosts the user approved for feed downloads (desktop); [] in the browser build. */
export async function approvedFeedHosts(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  return (await invokeDesktopOrThrow<string[]>('list_feed_hosts')) ?? [];
}

export async function approveFeedHost(host: string): Promise<string[]> {
  return invokeDesktopOrThrow<string[]>('approve_feed_host', { host });
}

export async function removeFeedHost(host: string): Promise<string[]> {
  return invokeDesktopOrThrow<string[]>('remove_feed_host', { host });
}

// ------------------------------------------------------------------------------------------
// Downloads
// ------------------------------------------------------------------------------------------

/** Downloads a feed document. Throws an Error whose message is fit to show. */
export async function fetchFeedText(url: string): Promise<string> {
  if (isTauriRuntime()) {
    try {
      return await invokeDesktopOrThrow<string>('fetch_feed_text', { url });
    } catch (e) {
      throw new Error(describeDesktopError(e));
    }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('you are offline');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (e) {
    if (ctl.signal.aborted) throw new Error('the feed did not answer in time');
    if (e instanceof Error && /^HTTP \d+/.test(e.message)) throw e;
    throw new Error('the browser could not read this feed (most feed servers do not allow web pages to read them; the desktop app can)');
  } finally {
    clearTimeout(t);
  }
}

/** Refreshes one feed. Returns how many entries are new; the feed's error is saved on failure. */
export async function refreshFeed(feedId: string): Promise<{ ok: true; added: number } | { ok: false; error: string }> {
  const feed = loadFeedState().feeds.find((f) => f.id === feedId);
  if (!feed) return { ok: false, error: 'the feed was removed' };
  try {
    const parsed = parseFeed(await fetchFeedText(feed.url));
    const st = loadFeedState();
    const { added } = mergeFetchedItems(st, feedId, parsed);
    saveFeedState(st);
    return { ok: true, added };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const st = loadFeedState();
    const f = st.feeds.find((x) => x.id === feedId);
    if (f) {
      f.lastError = error;
      // A failed attempt also waits for the next interval, so a dead feed is not retried in a loop.
      f.lastFetchedAtMs = Date.now();
    }
    saveFeedState(st);
    return { ok: false, error };
  }
}

/** Adds a subscription (the caller checked the address and, on desktop, approved its host) and downloads it. */
export async function subscribeFeed(url: string): Promise<{ feed: FeedSubscription; added: number } | { error: string }> {
  const st = loadFeedState();
  if (st.feeds.some((f) => f.url === url)) return { error: 'You already follow this feed.' };
  let parsed;
  try {
    parsed = parseFeed(await fetchFeedText(url));
  } catch (e) {
    return { error: `Could not add the feed: ${e instanceof Error ? e.message : String(e)}` };
  }
  const feed: FeedSubscription = { id: newId('feed'), url, title: parsed.title || feedHostOf(url), addedAtMs: Date.now(), lastFetchedAtMs: 0, lastError: '', refreshHours: 0 };
  const next = loadFeedState();
  next.feeds.push(feed);
  const { added } = mergeFetchedItems(next, feed.id, parsed);
  saveFeedState(next);
  return { feed, added };
}

// ------------------------------------------------------------------------------------------
// Interval refresh
// ------------------------------------------------------------------------------------------

let autoTimer: ReturnType<typeof setInterval> | null = null;
let autoRunning = false;

/** Checks every 10 minutes for feeds whose interval has passed (only feeds with an interval). */
export function startFeedAutoRefresh(): void {
  if (autoTimer) return;
  const tick = async () => {
    if (autoRunning) return;
    autoRunning = true;
    try {
      for (const f of feedsDue(loadFeedState())) await refreshFeed(f.id);
    } finally {
      autoRunning = false;
    }
  };
  autoTimer = setInterval(() => void tick(), 10 * 60_000);
  void tick();
}
