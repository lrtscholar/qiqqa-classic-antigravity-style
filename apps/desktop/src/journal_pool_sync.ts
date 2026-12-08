// Journal Watch background batch sync from Crossref and the Home Hub feed helpers.

import { fetchScholarlyJson } from './scholarly_fetch';
import { openAlexPoolUrl, parseOpenAlexPoolWorks } from './journal_radar';
import { warmPoolIndex } from './journal_pool_index';
import { libraryFacts, type LibraryFacts } from './journal_pool_filter';
import { localYmd } from './date_local';
import { desktopStep, isTauriRuntime, type DocRecord } from './bridge';
import { describeDesktopError } from './desktop_step';
import {
  FLAGSHIP_JOURNALS,
  type JournalAlertsPersistedState,
  type JournalWorkItemDto,
  type ResearchFieldId,
} from './journal_catalog';
import {
  enrichPoolItem,
  journalSavedGeneration,
  mergeWorksIntoLocalPool,
  OFFLINE_FLAGSHIP_JOURNAL_SEED,
  parseCrossrefWebviewPayload,
  peekJournalAlertsState,
  saveJournalAlertsState,
} from './journal_pool_state';

// ============================================================================
// Background Batch Downloader for ABDC A* / A + Nature & Science Journals
// ============================================================================

export type PoolSyncResult = {
  addedCount: number;
  totalPool: number;
  source: string;
  failed?: boolean;
  error?: string;
  /** Articles OpenAlex added that Crossref did not have (abstracts and open-access links are merged too). */
  openAlexAdded?: number;
  openAlexError?: string;
  /** Crossref failed but OpenAlex still synced: the sync succeeded with this note. */
  crossrefError?: string;
};

const DAY_MS = 864e5;

/** Rolling sync window: two weeks before the last sync (late-indexed articles), at most a year back. */
export function poolSyncFromDate(lastSyncMs: number, now = Date.now()): string {
  const yearAgo = now - 365 * DAY_MS;
  const from = lastSyncMs > 0 ? Math.max(yearAgo, lastSyncMs - 14 * DAY_MS) : yearAgo;
  return localYmd(new Date(from));
}

/**
 * Second step of a sync: the same journals from OpenAlex, which often has the abstracts and
 * open-access links Crossref lacks. Its failure never fails the sync; it is reported beside it.
 */
async function withOpenAlex(st: JournalAlertsPersistedState, issns: string[], fromDate: string, res: PoolSyncResult): Promise<PoolSyncResult> {
  try {
    const items = parseOpenAlexPoolWorks(await fetchScholarlyJson(openAlexPoolUrl(issns, fromDate)));
    const { merged, addedCount } = mergeWorksIntoLocalPool(st.localPool, items, 'openalex-live');
    st.localPool = merged;
    saveJournalAlertsState(st);
    return { ...res, addedCount: res.addedCount + addedCount, totalPool: merged.length, openAlexAdded: addedCount };
  } catch (err) {
    return { ...res, openAlexError: err instanceof Error ? err.message : String(err) };
  }
}

/** Crossref failed: OpenAlex alone can still bring the new articles in. */
async function openAlexOnly(st: JournalAlertsPersistedState, issns: string[], fromDate: string, crossrefError: string): Promise<PoolSyncResult> {
  const res = await withOpenAlex(st, issns, fromDate, { addedCount: 0, totalPool: st.localPool.length, source: 'openalex-live' });
  if (res.openAlexError !== undefined) {
    return { ...res, source: st.lastSyncSource, failed: true, error: `${crossrefError}; OpenAlex: ${res.openAlexError}` };
  }
  st.lastPoolSyncMs = Date.now();
  st.lastSyncAddedCount = res.addedCount;
  saveJournalAlertsState(st);
  return { ...res, crossrefError };
}

/** The toast after a successful sync. */
export function describePoolSyncSuccess(res: PoolSyncResult): string {
  const oa = res.openAlexError
    ? ` OpenAlex was not reachable (${res.openAlexError}), so abstracts may be missing.`
    : res.crossrefError
      ? ` Crossref failed (${res.crossrefError}), so these came from OpenAlex only.`
      : '';
  return res.addedCount > 0
    ? `Added ${res.addedCount} new article${res.addedCount === 1 ? '' : 's'} from Crossref and OpenAlex (${res.totalPool} in your pool).${oa}`
    : `Your pool is up to date (${res.totalPool} articles saved).${oa}`;
}

let activePoolSyncPromise: Promise<PoolSyncResult> | null = null;

/** Toast text for a finished journal sync: names the real error instead of guessing at one. */
export function describePoolSyncFailure(res: PoolSyncResult): string {
  return `Sync failed: ${res.error ?? 'Crossref could not be reached'}. Your saved ${res.totalPool} article(s) are still available.`;
}

export async function syncAbdcAndNaturePoolInBackground(
  st: JournalAlertsPersistedState,
  opts?: { force?: boolean; targetIssns?: string[] }
): Promise<PoolSyncResult> {
  if (
    !opts?.force &&
    st.localPool.length >= OFFLINE_FLAGSHIP_JOURNAL_SEED.length &&
    Date.now() - st.lastPoolSyncMs < 45 * 60 * 1000 &&
    st.lastSyncSource !== 'seed-pool'
  ) {
    return {
      addedCount: 0,
      totalPool: st.localPool.length,
      source: st.lastSyncSource,
    };
  }
  if (activePoolSyncPromise) return activePoolSyncPromise;

  activePoolSyncPromise = (async () => {
    try {
      const untilPubDate = localYmd(new Date(Date.now() + 30 * 86400000));
      const fromPubDate = poolSyncFromDate(st.lastPoolSyncMs);
      // Representative high-velocity batch across Nature, Science, ABDC A* & ABDC A flagships
      const batchIssns =
        opts?.targetIssns && opts.targetIssns.length > 0
          ? opts.targetIssns.slice(0, 24)
          : [
              '0028-0836', // Nature
              '0036-8075', // Science
              '2375-2548', // Science Advances
              '2397-3374', // Nature Human Behaviour
              '0001-4273', // AMJ (A*)
              '0143-2095', // SMJ (A*)
              '0025-1909', // Management Science (A*)
              '0022-1082', // Journal of Finance (A*)
              '0304-405X', // JFE (A*)
              '0001-4826', // Accounting Review (A*)
              '0002-8282', // AER (A*)
              '0033-5533', // QJE (A*)
              '0022-2429', // Journal of Marketing (A*)
              '0276-7783', // MISQ (A*)
              '1047-7047', // ISR (A*)
              '0030-364X', // Operations Research (A*)
              '0021-9010', // JAP (A*)
              '0048-7333', // Research Policy (A*)
              '0024-6301', // Long Range Planning (A)
              '0148-2963', // Journal of Business Research (A)
            ];

      // 1. Desktop: the Rust command is the only route (the webview CSP blocks direct Crossref calls),
      // so its error is the one the user needs to see.
      if (isTauriRuntime()) {
        const rust = await desktopStep<JournalWorkItemDto[]>('fetch_journal_latest_works', {
          request: {
            issns: batchIssns,
            query: null,
            container_title: null,
            from_pub_date: fromPubDate,
            until_pub_date: untilPubDate,
            sort: 'published',
            rows: 50,
          },
        }, 'fetch the latest articles', () => {});
        if (!rust.ok) return openAlexOnly(st, batchIssns, fromPubDate, rust.error);
        const { merged, addedCount } = mergeWorksIntoLocalPool(st.localPool, rust.value, 'rust-live');
        st.localPool = merged;
        st.lastPoolSyncMs = Date.now();
        st.lastSyncAddedCount = addedCount;
        st.lastSyncSource = 'rust-live';
        saveJournalAlertsState(st);
        return withOpenAlex(st, batchIssns, fromPubDate, { addedCount, totalPool: st.localPool.length, source: 'rust-live' });
      }

      // 2. Try Direct Crossref Multi-ISSN Batch REST API
      const sel =
        'DOI,title,author,published,published-online,published-print,issued,container-title,volume,issue,page,abstract,URL,type,is-referenced-by-count,ISSN';
      const issnFilter = batchIssns.map((i) => `issn:${i}`).join(',');
      const url = `https://api.crossref.org/works?filter=${issnFilter},type:journal-article,from-pub-date:${fromPubDate},until-pub-date:${untilPubDate}&sort=published&order=desc&rows=50&select=${sel}`;

      let data: unknown;
      try {
        data = await fetchScholarlyJson(url, { timeoutMs: 7500 });
      } catch (err) {
        return openAlexOnly(st, batchIssns, fromPubDate, `Crossref: ${err instanceof Error ? err.message : String(err)}`);
      }
      const parsed = parseCrossrefWebviewPayload(data);
      if (parsed.length > 0) {
        const { merged, addedCount } = mergeWorksIntoLocalPool(
          st.localPool,
          parsed,
          'crossref-live'
        );
        st.localPool = merged;
        st.lastPoolSyncMs = Date.now();
        st.lastSyncAddedCount = addedCount;
        st.lastSyncSource = 'crossref-live';
        saveJournalAlertsState(st);
        return withOpenAlex(st, batchIssns, fromPubDate, { addedCount, totalPool: st.localPool.length, source: 'crossref-live' });
      }
      // Crossref answered with nothing new in the window: OpenAlex may still have articles.
      return withOpenAlex(st, batchIssns, fromPubDate, { addedCount: 0, totalPool: st.localPool.length, source: 'crossref-live' });
    } catch (err) {
      // Offline or timed out: keep whatever real records earlier syncs downloaded, and tell the caller why.
      const error = err instanceof DOMException && err.name === 'AbortError' ? 'Crossref did not answer in time' : describeDesktopError(err);
      return { addedCount: 0, totalPool: st.localPool.length, source: st.lastSyncSource, failed: true, error };
    }
    return { addedCount: 0, totalPool: st.localPool.length, source: st.lastSyncSource };
  })().finally(() => {
    activePoolSyncPromise = null;
    // The pool changed: rebuild its search index now rather than on the next keystroke.
    warmPoolIndex(st.localPool);
  });

  return activePoolSyncPromise;
}

export async function searchCrossrefJournalByTitle(
  query: string
): Promise<{ title: string; issn: string } | null> {
  const q = query.trim();
  if (!q || q.length < 3) return null;
  const localHit = FLAGSHIP_JOURNALS.find(
    (j) =>
      j.title.toLowerCase().includes(q.toLowerCase()) ||
      j.shortTitle.toLowerCase() === q.toLowerCase()
  );
  if (localHit) return { title: localHit.title, issn: localHit.issn };
  return null;
}

// Preserved compatibility helper for Home Hub (`qiqqa_start.ts`):
// Unless `forceRefresh` is explicitly clicked, returns instantaneously from the pre-downloaded `st.localPool`!
export async function fetchJournalFeedSmart(
  st: JournalAlertsPersistedState,
  req: {
    cacheKey: string;
    issns: string[];
    query?: string;
    sort?: 'published' | 'is-referenced-by-count';
    rows?: number;
    forceRefresh?: boolean;
  }
): Promise<{
  source: 'live-rust' | 'live-crossref' | 'offline-seed';
  fetchedAtMs: number;
  items: JournalWorkItemDto[];
}> {
  if (req.forceRefresh) {
    await syncAbdcAndNaturePoolInBackground(st, { force: true, targetIssns: req.issns });
  }
  const issnSet = new Set(req.issns.map((x) => x.toUpperCase()));
  let items = st.localPool.filter((it) => {
    if (issnSet.size > 0 && !it.issns.some((i) => issnSet.has(i.toUpperCase()))) return false;
    if (req.query) {
      const q = req.query.toLowerCase();
      if (!`${it.title} ${it.abstract_text} ${it.venue}`.toLowerCase().includes(q.split(' ')[0])) {
        return false;
      }
    }
    return true;
  });
  if (items.length === 0) items = st.localPool.slice(0, req.rows ?? 16);
  if (req.sort === 'is-referenced-by-count') {
    items = [...items].sort((a, b) => (b.cited_by_count || 0) - (a.cited_by_count || 0));
  }
  const mappedSource =
    st.lastSyncSource === 'rust-live'
      ? 'live-rust'
      : st.lastSyncSource === 'crossref-live'
        ? 'live-crossref'
        : 'offline-seed';
  return {
    source: mappedSource,
    fetchedAtMs: st.lastPoolSyncMs || Date.now(),
    items: items.slice(0, req.rows ?? 24),
  };
}

export function getSubscribedPreviewItems(
  st: JournalAlertsPersistedState,
  docs: DocRecord[]
): { unreadCount: number; items: JournalWorkItemDto[]; totalPoolCount: number } {
  const readSet = new Set(st.readDois.map((d) => d.toLowerCase()));
  const dismissedSet = new Set(st.dismissedDois.map((d) => d.toLowerCase()));
  const libDois = new Set(docs.map((d) => (d.doi ?? '').toLowerCase()).filter(Boolean));
  const subSet = new Set(st.subscribedFieldIds);

  const pool = st.localPool.filter((it) => !dismissedSet.has(it.doi.toLowerCase()));
  const subPool =
    subSet.size > 0
      ? pool.filter((it) => subSet.has((enrichPoolItem(it).fieldId ?? 'abdc_mgmt') as ResearchFieldId))
      : pool;
  const unread = (subPool.length > 0 ? subPool : pool).filter(
    (it) => !readSet.has(it.doi.toLowerCase()) && !libDois.has(it.doi.toLowerCase())
  );
  return {
    unreadCount: unread.length,
    totalPoolCount: pool.length,
    items: (unread.length > 0 ? unread : pool).slice(0, 8),
  };
}

let homePreview: {
  generation: number;
  library: LibraryFacts;
  result: ReturnType<typeof getSubscribedPreviewItems>;
} | null = null;

/**
 * Home's journal preview, worked out once per change to the saved journal state or the library.
 * Home re-renders often; parsing and filtering the whole pool each time made it slow. The library
 * is compared by its DOIs (libraryFacts), since records are added to the same array in place.
 */
export function homeJournalPreview(docs: DocRecord[]): ReturnType<typeof getSubscribedPreviewItems> {
  const generation = journalSavedGeneration();
  const library = libraryFacts(docs);
  if (!homePreview || homePreview.generation !== generation || homePreview.library !== library) {
    homePreview = { generation, library, result: getSubscribedPreviewItems(peekJournalAlertsState(), docs) };
  }
  return homePreview.result;
}
