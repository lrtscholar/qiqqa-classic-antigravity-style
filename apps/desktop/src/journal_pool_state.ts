// Journal Watch local article pool: persisted state, merging fetched works and parsing Crossref payloads.

import { onLocalStoreChange, preserveUnreadable, readLocal, saveLocalJson } from './local_store';
import {
  type JournalAlertsPersistedState,
  type JournalWorkItemDto,
  lookupCatalogJournal,
  RESEARCH_FIELDS,
  type ResearchFieldId,
} from './journal_catalog';
import { doiUrl } from './doi_url';
import { sanitizeSavedAlerts, sanitizeView } from './journal_saved_views';

/**
 * v1.1.0: the pool starts empty and is filled only with real records from Crossref (desktop: the
 * Rust fetcher; browser: the polite REST batch). Earlier builds shipped illustrative seed articles
 * with invented DOIs; those are purged from saved state on load (see `isSyntheticSeedItem`).
 */
export const OFFLINE_FLAGSHIP_JOURNAL_SEED: JournalWorkItemDto[] = [];

function isSyntheticSeedItem(it: JournalWorkItemDto): boolean {
  return (it as { syncSource?: string }).syncSource === 'seed-pool';
}

/** Most articles kept in the local pool (the relevance sort packs positions below 65,536). */
export const MAX_POOL_ITEMS = 1200;

const JOURNAL_STORAGE_KEY = 'folio_journal_alerts_v10';
const LEGACY_JOURNAL_STORAGE_KEY = 'folio_journal_alerts_v7';

const LEGACY_FIELD_MAP: Record<string, ResearchFieldId> = {
  cs_ai: 'abdc_is',
  med_bio: 'nature_science',
  psych_edu: 'abdc_obhr',
  econ_fin: 'abdc_fin',
  phys_chem: 'nature_science',
  soc_law: 'abdc_mgmt',
  info_bib: 'abdc_ent_ib',
};

export function normalizeFieldId(fid: string | undefined): ResearchFieldId | 'ALL_FIELDS' | 'saved_alerts' {
  if (!fid || fid === 'ALL_FIELDS') return 'ALL_FIELDS';
  if (fid === 'saved_alerts') return 'saved_alerts';
  if (LEGACY_FIELD_MAP[fid]) return LEGACY_FIELD_MAP[fid];
  if (RESEARCH_FIELDS.some((f) => f.id === fid)) return fid as ResearchFieldId;
  return 'ALL_FIELDS';
}

/**
 * Fills rank, field, download time and source from the catalog. Returns the same object when
 * nothing was missing, so a sync keeps unchanged articles (and their cached search text).
 */
export function enrichPoolItem(it: JournalWorkItemDto): JournalWorkItemDto {
  if (it.rank && it.fieldId && it.downloadedAtMs != null && it.syncSource) return it;
  const matched = lookupCatalogJournal(it.issns ?? [], it.venue);
  return {
    ...it,
    rank: it.rank ?? matched?.rank ?? 'ABDC A*',
    fieldId: it.fieldId ?? matched?.fieldId ?? 'abdc_mgmt',
    downloadedAtMs: it.downloadedAtMs ?? Date.now(),
    syncSource: it.syncSource ?? 'seed-pool',
  };
}

export function mergeWorksIntoLocalPool(
  existingPool: JournalWorkItemDto[],
  incoming: JournalWorkItemDto[],
  source: 'seed-pool' | 'crossref-live' | 'rust-live' | 'openalex-live'
): { merged: JournalWorkItemDto[]; addedCount: number } {
  const byDoi = new Map<string, JournalWorkItemDto>();
  for (const item of existingPool) {
    if (!item?.doi) continue;
    byDoi.set(item.doi.trim().toLowerCase(), enrichPoolItem(item));
  }
  let addedCount = 0;
  for (const raw of incoming) {
    if (!raw?.doi) continue;
    const key = raw.doi.trim().toLowerCase();
    const enriched = enrichPoolItem({
      ...raw,
      syncSource: source,
      downloadedAtMs: raw.downloadedAtMs ?? Date.now(),
    });
    if (!byDoi.has(key)) {
      addedCount++;
      byDoi.set(key, enriched);
    } else {
      const prev = byDoi.get(key)!;
      const next = {
        cited_by_count: Math.max(prev.cited_by_count || 0, enriched.cited_by_count || 0),
        abstract_text: prev.abstract_text || enriched.abstract_text,
        oa_url: prev.oa_url || enriched.oa_url,
        volume: prev.volume || enriched.volume,
        issue: prev.issue || enriched.issue,
        pages: prev.pages || enriched.pages,
      };
      // Keep the same object when the update changes nothing (most of a re-sync).
      // (Empty, missing and zero count as the same value, as the merge treats them.)
      const changed = (Object.keys(next) as (keyof typeof next)[]).some((k) => (prev[k] || undefined) !== (next[k] || undefined));
      if (changed) byDoi.set(key, { ...prev, ...next });
    }
  }
  const merged = Array.from(byDoi.values()).sort((a, b) =>
    (b.published_date || String(b.year ?? '')).localeCompare(
      a.published_date || String(a.year ?? '')
    )
  );
  return { merged: merged.slice(0, MAX_POOL_ITEMS), addedCount };
}

function loadSavedJournalState(): JournalAlertsPersistedState {
  const def: JournalAlertsPersistedState = {
    activeFieldId: 'ALL_FIELDS',
    selectedJournalIssn: '',
    activeAlertId: '',
    rankFilter: 'ALL',
    statusFilter: 'all',
    yearMinFilter: 0,
    minCitationsFilter: 0,
    searchQuery: '',
    sortBy: 'published',
    subView: 'stream',
    subscribedFieldIds: ['nature_science', 'abdc_mgmt', 'abdc_fin', 'abdc_econ', 'abdc_is'],
    savedAlerts: [],
    watchedAuthors: [],
    readDois: [],
    starredDois: [],
    dismissedDois: [],
    localPool: [],
    lastPoolSyncMs: 0,
    lastSyncAddedCount: 0,
    lastSyncSource: 'seed-pool',
    cachedFeeds: {},
  };

  const current = readLocal(JOURNAL_STORAGE_KEY);
  const sourceKey = current !== null ? JOURNAL_STORAGE_KEY : LEGACY_JOURNAL_STORAGE_KEY;
  try {
    const raw = current ?? readLocal(LEGACY_JOURNAL_STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<JournalAlertsPersistedState>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a saved journal state');
    const legacyFeedItems: JournalWorkItemDto[] = [];
    if (parsed.cachedFeeds) {
      for (const entry of Object.values(parsed.cachedFeeds)) {
        if (Array.isArray(entry?.items)) legacyFeedItems.push(...entry.items);
      }
    }
    const basePool = (Array.isArray(parsed.localPool) ? parsed.localPool : []).filter((it) => !isSyntheticSeedItem(it));
    const { merged } = mergeWorksIntoLocalPool(
      basePool,
      legacyFeedItems.filter((it) => !isSyntheticSeedItem(it)),
      parsed.lastSyncSource ?? 'seed-pool'
    );
    const subIds = Array.isArray(parsed.subscribedFieldIds)
      ? parsed.subscribedFieldIds
          .map((id) => normalizeFieldId(id))
          .filter((x): x is ResearchFieldId => x !== 'ALL_FIELDS' && x !== 'saved_alerts')
      : def.subscribedFieldIds;

    // The filters themselves are checked like a saved view, so a damaged value cannot throw while filtering.
    const f = sanitizeView(
      {
        issn: parsed.selectedJournalIssn,
        query: parsed.searchQuery,
        rankFilter: parsed.rankFilter,
        statusFilter: parsed.statusFilter,
        yearMinFilter: parsed.yearMinFilter,
        minCitationsFilter: parsed.minCitationsFilter,
        sortBy: parsed.sortBy,
      },
      []
    );
    return {
      ...def,
      ...parsed,
      // An older build could keep a venue under a preset, where it narrowed the list unseen.
      selectedJournalIssn: normalizeFieldId(parsed.activeFieldId as string | undefined) === 'saved_alerts' ? '' : f.issn,
      searchQuery: f.query,
      rankFilter: f.rankFilter,
      statusFilter: f.statusFilter,
      yearMinFilter: f.yearMinFilter,
      minCitationsFilter: f.minCitationsFilter,
      sortBy: f.sortBy,
      activeFieldId: normalizeFieldId(parsed.activeFieldId as string | undefined),
      subscribedFieldIds: subIds.length > 0 ? Array.from(new Set(subIds)) : def.subscribedFieldIds,
      savedAlerts: sanitizeSavedAlerts(parsed.savedAlerts, RESEARCH_FIELDS.map((f) => f.id)) ?? def.savedAlerts,
      watchedAuthors: Array.isArray(parsed.watchedAuthors)
        ? parsed.watchedAuthors
        : def.watchedAuthors,
      readDois: Array.isArray(parsed.readDois) ? parsed.readDois.slice(-3000) : [],
      starredDois: Array.isArray(parsed.starredDois) ? parsed.starredDois.slice(-1000) : [],
      dismissedDois: Array.isArray(parsed.dismissedDois) ? parsed.dismissedDois.slice(-1000) : [],
      localPool: merged,
      cachedFeeds: parsed.cachedFeeds ?? {},
    };
  } catch {
    // Keep the unreadable watch list and saved articles before the defaults can be saved over them.
    preserveUnreadable(sourceKey, 'journal watch list and saved articles');
    return def;
  }
}

/** The search box's text, saved on its own: tiny, so typing never rewrites the ~2.7 MB pool. */
const JOURNAL_QUERY_KEY = 'folio_journal_query_v1';

/** The query saved after the last typing pause, or null when none was saved on its own. */
function savedQuery(): string | null {
  const raw = readLocal(JOURNAL_QUERY_KEY);
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw) as { q?: unknown };
    return typeof v?.q === 'string' ? v.q : null;
  } catch {
    return null; // an unreadable query only loses the search text; the full state still has one
  }
}

function saveQueryNow(query: string): void {
  saveLocalJson(JOURNAL_QUERY_KEY, { q: query }, 'the journal search text');
}

export function loadJournalAlertsState(): JournalAlertsPersistedState {
  const st = loadSavedJournalState();
  const q = savedQuery();
  if (q !== null) st.searchQuery = q;
  return st;
}

let pendingQuery: { query: string; timer: ReturnType<typeof setTimeout> } | null = null;

export function saveJournalAlertsState(st: JournalAlertsPersistedState) {
  if (pendingQuery) {
    clearTimeout(pendingQuery.timer);
    pendingQuery = null;
  }
  saveLocalJson(JOURNAL_STORAGE_KEY, st, 'the journal watch list and saved articles');
  saveQueryNow(st.searchQuery);
}

/**
 * Saves the search text after typing pauses, on its own key (a few bytes, not the whole pool).
 * A later full save, `flushJournalAlertsSave`, leaving the page or hiding the tab writes it at once.
 */
export function saveJournalQuerySoon(st: JournalAlertsPersistedState, delayMs = 600): void {
  if (pendingQuery) clearTimeout(pendingQuery.timer);
  pendingQuery = { query: st.searchQuery, timer: setTimeout(() => flushJournalAlertsSave(), delayMs) };
}

export function flushJournalAlertsSave(): void {
  if (!pendingQuery) return;
  clearTimeout(pendingQuery.timer);
  const { query } = pendingQuery;
  pendingQuery = null;
  saveQueryNow(query);
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', flushJournalAlertsSave);
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  // A hidden tab may be closed or discarded without a pagehide; save what was typed first.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushJournalAlertsSave();
  });
}

/** Bumped whenever the saved journal state changes, in this tab or another. */
let savedGeneration = 0;
let peeked: { generation: number; state: JournalAlertsPersistedState } | null = null;

onLocalStoreChange((key) => {
  if (key === JOURNAL_STORAGE_KEY || key === LEGACY_JOURNAL_STORAGE_KEY) savedGeneration++;
});
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === JOURNAL_STORAGE_KEY || e.key === LEGACY_JOURNAL_STORAGE_KEY) savedGeneration++;
  });
}

/** Changes whenever the saved journal state changes; lets read-only views cache what they derive from it. */
export function journalSavedGeneration(): number {
  return savedGeneration;
}

/**
 * The saved journal state, parsed once per change. Read-only: views that edit the state (the
 * journal view) must call `loadJournalAlertsState` for their own copy.
 */
export function peekJournalAlertsState(): Readonly<JournalAlertsPersistedState> {
  if (!peeked || peeked.generation !== savedGeneration) {
    peeked = { generation: savedGeneration, state: loadJournalAlertsState() };
  }
  return peeked.state;
}

function cleanCrossrefTextTs(raw: string, stripAbstractPrefix = false): string {
  if (!raw) return '';
  let txt = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#8211;|&#x2013;/gi, '–')
    .replace(/&#8212;|&#x2014;/gi, '—')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripAbstractPrefix && /^abstract[:\s]/i.test(txt)) {
    txt = txt.replace(/^abstract[:\s]+/i, '').trim();
  }
  return txt;
}

export function parseCrossrefWebviewPayload(json: unknown): JournalWorkItemDto[] {
  const msg = (json as { message?: { items?: Record<string, unknown>[] } })?.message;
  if (!msg || !Array.isArray(msg.items)) return [];
  const out: JournalWorkItemDto[] = [];
  const used = new Set<string>();

  for (const it of msg.items) {
    const titleArr = Array.isArray(it.title) ? it.title : [];
    const title = cleanCrossrefTextTs(String(titleArr[0] ?? ''));
    const lower = title.toLowerCase();
    if (
      !title ||
      [
        'issue information',
        'front matter',
        'back matter',
        'masthead',
        'table of contents',
        'editorial board',
        'contents',
        'erratum',
        'corrigendum',
      ].includes(lower)
    ) {
      continue;
    }
    const doi = String(it.DOI ?? '').trim();
    if (!doi) continue;

    const rawAuthors = Array.isArray(it.author) ? (it.author as Record<string, unknown>[]) : [];
    const authors = rawAuthors
      .map((a) => {
        const fam = String(a.family ?? '').trim();
        const giv = String(a.given ?? '').trim();
        return fam && giv ? `${fam}, ${giv}` : fam || String(a.name ?? '').trim();
      })
      .filter(Boolean);
    const authors_display = authors.length > 0 ? authors.join('; ') : 'Unknown authors';

    let year: number | null = null;
    let published_date = '';
    for (const k of ['published', 'published-online', 'published-print', 'issued']) {
      const dp = (it[k] as { 'date-parts'?: number[][] } | undefined)?.['date-parts'];
      if (Array.isArray(dp) && Array.isArray(dp[0]) && typeof dp[0][0] === 'number') {
        year = dp[0][0];
        const m = String(dp[0][1] ?? 1).padStart(2, '0');
        const d = String(dp[0][2] ?? 1).padStart(2, '0');
        published_date = dp[0].length >= 3 ? `${year}-${m}-${d}` : `${year}-${m}`;
        break;
      }
    }

    const ctArr = Array.isArray(it['container-title']) ? it['container-title'] : [];
    const venue = cleanCrossrefTextTs(String(ctArr[0] ?? ''));
    const issns = Array.isArray(it.ISSN) ? it.ISSN.map(String) : [];
    const abstract_text = cleanCrossrefTextTs(String(it.abstract ?? ''), true);
    const cited_by_count = Number(it['is-referenced-by-count'] ?? 0) || 0;

    const firstFam = (authors[0] ?? 'author')
      .split(',')[0]
      .replace(/[^a-zA-Z0-9]/g, '')
      .toLowerCase();
    const firstWord =
      title
        .split(/[^a-zA-Z0-9]+/)
        .find((w) => w.length > 3)
        ?.toLowerCase() ?? 'paper';
    let citekey = `${firstFam || 'ref'}${year ?? 'nd'}${firstWord}`;
    let suffix = 98;
    while (used.has(citekey)) {
      citekey = `${firstFam}${year ?? 'nd'}${firstWord}${String.fromCharCode(suffix++)}`;
    }
    used.add(citekey);

    const matched = lookupCatalogJournal(issns, venue);
    const bibtex = poolBibtex(citekey, title, authors, year, venue || matched?.title || '', doi);

    out.push({
      doi,
      title,
      authors,
      authors_display,
      year,
      published_date,
      venue: venue || matched?.title || 'Journal Article',
      issns: issns.length > 0 ? issns : matched ? [matched.issn] : [],
      abstract_text,
      url: String(it.URL ?? doiUrl(doi)),
      work_type: String(it.type ?? 'journal-article'),
      cited_by_count,
      citekey,
      bibtex,
      rank: matched?.rank ?? 'ABDC A*',
      fieldId: matched?.fieldId ?? 'abdc_mgmt',
      downloadedAtMs: Date.now(),
      syncSource: 'crossref-live',
    });
  }
  return out;
}

/** BibTeX for a pool item; a missing year or journal is left out rather than invented. */
export function poolBibtex(citekey: string, title: string, authors: string[], year: number | null, journal: string, doi: string): string {
  const fields = [
    `  title = {${title}}`,
    authors.length ? `  author = {${authors.join(' and ')}}` : '',
    year ? `  year = {${year}}` : '',
    journal ? `  journal = {${journal}}` : '',
    `  doi = {${doi}}`,
  ].filter(Boolean);
  return `@article{${citekey},\n${fields.join(',\n')}\n}`;
}

/**
 * A copy of the cached saved state that a view may change and save. Lists are copied; the article
 * pool is shared because nothing changes it in place (journal_pool_perf.test.ts scans for that).
 */
export function journalStateForEditing(): JournalAlertsPersistedState {
  const st = peekJournalAlertsState();
  return {
    ...st,
    searchQuery: savedQuery() ?? st.searchQuery,
    subscribedFieldIds: [...st.subscribedFieldIds],
    savedAlerts: [...st.savedAlerts],
    watchedAuthors: [...st.watchedAuthors],
    readDois: [...st.readDois],
    starredDois: [...st.starredDois],
    dismissedDois: [...st.dismissedDois],
    cachedFeeds: { ...st.cachedFeeds },
  };
}
