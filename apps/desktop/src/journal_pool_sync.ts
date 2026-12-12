// Journal Watch background batch sync from Crossref and the Home Hub feed helpers.

import { fetchScholarlyJson } from './scholarly_fetch';
import { openAlexPoolUrl, parseOpenAlexPoolWorks } from './journal_radar';
import { warmPoolIndex } from './journal_pool_index';
import { presetInUse } from './journal_saved_views';
import { libraryFacts, type LibraryFacts } from './journal_pool_filter';
import { localYmd } from './date_local';
import { desktopStep, isTauriRuntime, type DocRecord } from './bridge';
import { describeDesktopError } from './desktop_step';
import {
  FLAGSHIP_JOURNALS,
  type JournalAlertsPersistedState,
  type JournalWorkItemDto,
} from './journal_catalog';
import {
  enrichPoolItem,
  journalSavedGeneration,
  mergeWorksIntoLocalPool,
  OFFLINE_FLAGSHIP_JOURNAL_SEED,
  parseCrossrefWebviewPayload,
  peekJournalAlertsState,
  editJournal,
  journalSaveFailure,
  journalStateForEditing,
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

/** Network requests finish before the short, exclusive local write. A rejected save
 * retains the downloaded rows for Retry, without sending another request. */
async function saveDownload(
  crossref: JournalWorkItemDto[], alex: JournalWorkItemDto[], desktop: boolean,
  crossrefError?: string, openAlexError?: string,
): Promise<PoolSyncResult> {
  const before = journalStateForEditing();
  const previous = { addedCount: 0, totalPool: before.localPool.length, source: before.lastSyncSource };
  if (crossrefError && openAlexError) {
    return { ...previous, failed: true, error: `${crossrefError}. OpenAlex also failed (${openAlexError})` };
  }
  const source = crossrefError ? 'openalex-live' : desktop ? 'rust-live' : 'crossref-live';
  const time = Date.now();
  const result: PoolSyncResult = { ...previous, source, crossrefError, openAlexError };
  const saved = await editJournal('the downloaded articles', (fresh) => {
    const existing = new Set(fresh.localPool.map((it) => it.doi.toLowerCase()));
    const first = mergeWorksIntoLocalPool(fresh.localPool, crossref, source).merged;
    const next = mergeWorksIntoLocalPool(first, alex, 'openalex-live').merged;
    const added = next.filter((it) => !existing.has(it.doi.toLowerCase()));
    fresh.localPool = next;
    fresh.lastPoolSyncMs = Math.max(time, fresh.lastPoolSyncMs || 0);
    fresh.lastSyncSource = source;
    fresh.lastSyncAddedCount = result.addedCount = added.length;
    result.totalPool = next.length;
    result.openAlexAdded = added.filter((it) => it.syncSource === 'openalex-live').length;
  });
  if (!saved) return { ...previous, failed: true, error: journalSaveFailure() ?? 'Could not save the download' };
  return result;
}

/** The toast after a successful sync. */
export function describePoolSyncSuccess(res: PoolSyncResult): string {
  const oa = res.openAlexError
    ? ` OpenAlex was not reachable (${res.openAlexError}), so abstracts may be missing.`
    : res.crossrefError
      ? ` Crossref failed (${res.crossrefError}), so these came from OpenAlex only.`
      : '';
  return res.addedCount > 0
    ? `Added ${res.addedCount} new article${res.addedCount === 1 ? '' : 's'} (${res.totalPool} in your pool).${oa}`
    : `Your pool is up to date (${res.totalPool} articles saved).${oa}`;
}

let activeSync: { scope: string; promise: Promise<PoolSyncResult> } | null = null;

/** Match the local venue choices. Never send search terms to either provider.
 * Reject damaged or oversized scopes before making a request. */
export function journalSyncIssns(st: JournalAlertsPersistedState): string[] | undefined {
  const preset = presetInUse(st);
  const ids = preset ? preset.issns
    : st.selectedJournalIssn ? [st.selectedJournalIssn]
    : st.withinIssns?.length ? st.withinIssns
    : st.activeFieldId !== 'ALL_FIELDS' && st.activeFieldId !== 'saved_alerts'
      ? FLAGSHIP_JOURNALS.filter((j) => j.fieldId === st.activeFieldId).map((j) => j.issn) : [];
  if (!ids.length && preset?.kind !== 'journal') return undefined;
  const unique = [...new Set(ids.map((x) => x.trim().toUpperCase()))];
  if (!unique.length || unique.some((id) => !/^\d{4}-\d{3}[\dX]$/.test(id))) {
    throw new Error('This watch has an invalid ISSN. Select a journal or correct the saved filter.');
  }
  if (unique.length > 50) throw new Error('Select up to 50 journals to sync at once.');
  return unique;
}

/** Toast text for a finished journal sync: names the real error instead of guessing at one. */
export function describePoolSyncFailure(res: PoolSyncResult): string {
  return `Sync failed: ${res.error ?? 'Crossref could not be reached'}. Your saved ${res.totalPool} article(s) are still available.`;
}

export async function syncAbdcAndNaturePoolInBackground(
  st: JournalAlertsPersistedState,
  opts?: { force?: boolean }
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
  let target: string[] | undefined;
  const failure = (error: string): PoolSyncResult =>
    ({ addedCount: 0, totalPool: st.localPool.length, source: st.lastSyncSource, failed: true, error });
  try { target = journalSyncIssns(st); }
  catch (err) { return failure(describeDesktopError(err)); }
  const scope = target?.join('|') ?? '';
  if (activeSync) return activeSync.scope === scope ? activeSync.promise
    : failure('A different journal sync is in progress. Try again when it finishes');

  const promise = (async () => {
    try {
      const untilPubDate = localYmd(new Date(Date.now() + 30 * 86400000));
      const fromPubDate = poolSyncFromDate(journalStateForEditing().lastPoolSyncMs);
      // Default selection when the user has not chosen a venue or research field.
      const batchIssns = target ?? [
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

      const desktop = isTauriRuntime();
      let crossref: JournalWorkItemDto[] = [];
      let alex: JournalWorkItemDto[] = [];
      let crossrefError: string | undefined;
      let openAlexError: string | undefined;
      try {
        if (desktop) {
          const rust = await desktopStep<JournalWorkItemDto[]>('fetch_journal_latest_works', {
            request: {
              issns: batchIssns, query: null, container_title: null, from_pub_date: fromPubDate,
              until_pub_date: untilPubDate, sort: 'published', rows: 50,
            },
          }, 'fetch the latest articles', () => {});
          if (!rust.ok) crossrefError = rust.error;
          else crossref = rust.value;
        } else {
          const sel =
            'DOI,title,author,published,published-online,published-print,issued,container-title,volume,issue,page,abstract,URL,type,is-referenced-by-count,ISSN';
          const issnFilter = batchIssns.map((i) => `issn:${i}`).join(',');
          const url = `https://api.crossref.org/works?filter=${issnFilter},type:journal-article,from-pub-date:${fromPubDate},until-pub-date:${untilPubDate}&sort=published&order=desc&rows=50&select=${sel}`;
          crossref = parseCrossrefWebviewPayload(await fetchScholarlyJson(url, { timeoutMs: 7500 }));
        }
      } catch (error) {
        crossrefError = describeDesktopError(error);
      }
      try {
        alex = parseOpenAlexPoolWorks(await fetchScholarlyJson(openAlexPoolUrl(batchIssns, fromPubDate)));
      } catch (error) {
        openAlexError = describeDesktopError(error);
      }
      return await saveDownload(crossref, alex, desktop, crossrefError, openAlexError);
    } catch (err) {
      // Offline or timed out: keep whatever real records earlier syncs downloaded, and tell the caller why.
      const error = err instanceof DOMException && err.name === 'AbortError' ? 'Crossref did not answer in time' : describeDesktopError(err);
      return failure(error);
    }
  })().finally(() => {
    activeSync = null;
    // The pool changed: rebuild its search index now rather than on the next keystroke.
    const latest = journalStateForEditing();
    Object.assign(st, latest);
    warmPoolIndex(latest.localPool);
  });

  activeSync = { scope, promise };
  return promise;
}

// Read-only compatibility helper for Home. Only a user's Sync button starts a download.
export async function fetchJournalFeedSmart(
  st: JournalAlertsPersistedState,
  req: {
    cacheKey: string;
    issns: string[];
    query?: string;
    sort?: 'published' | 'is-referenced-by-count';
    rows?: number;
  }
): Promise<{
  source: 'live-rust' | 'live-crossref' | 'offline-seed';
  fetchedAtMs: number;
  items: JournalWorkItemDto[];
}> {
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
  const subPool = subSet.size > 0 ? pool.filter((it) => {
    const field = enrichPoolItem(it).fieldId;
    return field && subSet.has(field);
  }) : pool;
  const unread = subPool.filter(
    (it) => !readSet.has(it.doi.toLowerCase()) && !libDois.has(it.doi.toLowerCase())
  );
  return {
    unreadCount: unread.length,
    totalPoolCount: pool.length,
    items: (unread.length > 0 ? unread : subPool).slice(0, 8),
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
