// Journal Watch local article pool: persisted state, merging fetched works and parsing Crossref payloads.

import {
  isLocalStoreLocked, onLocalStoreChange, preserveUnreadable, readLocal, reportLocalStoreProblem, saveLocal, saveLocalJson,
} from './local_store';
import { localRevisionWrite, recordRevision } from './local_revision_lock';
import { newId } from './new_id';
import {
  type JournalAlertsPersistedState,
  type JournalWorkItemDto,
  lookupCatalogJournal,
  RESEARCH_FIELDS,
  type ResearchFieldId,
} from './journal_catalog';
import { doiUrl } from './doi_url';
import { applyView, presetInUse, sanitizeSavedAlerts, sanitizeView } from './journal_saved_views';

/**
 * v1.1.0: the pool starts empty and is filled only with real records from Crossref (desktop: the
 * Rust fetcher; browser: the polite REST batch). Earlier builds shipped illustrative seed articles
 * with invented DOIs; those are purged from saved state on load (see `isSyntheticSeedItem`).
 */
export const OFFLINE_FLAGSHIP_JOURNAL_SEED: JournalWorkItemDto[] = [];

function isSyntheticSeedItem(it: JournalWorkItemDto): boolean {
  return (it as { syncSource?: string }).syncSource === 'seed-pool';
}

/** Rolling sync target. A larger restored pool keeps its capacity (packed positions are 16-bit). */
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
  if (Object.hasOwn(LEGACY_FIELD_MAP, fid)) return LEGACY_FIELD_MAP[fid];
  if (RESEARCH_FIELDS.some((f) => f.id === fid)) return fid as ResearchFieldId;
  return 'ALL_FIELDS';
}

/**
 * Fills rank, field, download time and source from the catalog. Returns the same object when
 * nothing was missing, so a sync keeps unchanged articles (and their cached search text).
 */
export function enrichPoolItem(it: JournalWorkItemDto): JournalWorkItemDto {
  if (it.rank && it.fieldId && it.downloadedAtMs != null) return it;
  const matched = lookupCatalogJournal(it.issns ?? [], it.venue);
  return {
    ...it,
    rank: it.rank ?? matched?.rank ?? 'ABDC A*',
    fieldId: it.fieldId ?? matched?.fieldId ?? 'abdc_mgmt',
    downloadedAtMs: it.downloadedAtMs ?? Date.now(),
    // A missing source in an old file is not proof of an illustrative seed.
    syncSource: it.syncSource,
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
  const limit = Math.max(MAX_POOL_ITEMS, existingPool.length);
  if (merged.length <= limit) return { merged, addedCount };
  // Report only arrivals retained in the rolling window.
  const kept = merged.slice(0, limit);
  const existing = new Set(existingPool.map((it) => it.doi.trim().toLowerCase()));
  return { merged: kept, addedCount: kept.filter((it) => !existing.has(it.doi.trim().toLowerCase())).length };
}

function cleanList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && !!v) : [];
}

function loadSavedJournalState(current: string | null): JournalAlertsPersistedState {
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
        withinQuery: parsed.withinQuery,
        withinIssns: parsed.withinIssns,
        rankFilter: parsed.rankFilter,
        statusFilter: parsed.statusFilter,
        yearMinFilter: parsed.yearMinFilter,
        minCitationsFilter: parsed.minCitationsFilter,
        sortBy: parsed.sortBy,
      },
      []
    );
    const st: JournalAlertsPersistedState = {
      ...def,
      ...parsed,
      // An older build could keep a venue under a preset, where it narrowed the list unseen.
      selectedJournalIssn: normalizeFieldId(parsed.activeFieldId as string | undefined) === 'saved_alerts' ? '' : f.issn,
      searchQuery: f.query,
      withinQuery: f.withinQuery,
      withinIssns: f.withinIssns,
      queryVersion: typeof parsed.queryVersion === 'string' ? parsed.queryVersion : undefined,
      rankFilter: f.rankFilter,
      statusFilter: f.statusFilter,
      yearMinFilter: f.yearMinFilter,
      minCitationsFilter: f.minCitationsFilter,
      sortBy: f.sortBy,
      activeFieldId: normalizeFieldId(parsed.activeFieldId as string | undefined),
      subscribedFieldIds: subIds.length > 0 ? Array.from(new Set(subIds)) : def.subscribedFieldIds,
      savedAlerts: sanitizeSavedAlerts(parsed.savedAlerts, RESEARCH_FIELDS.map((f) => f.id)) ?? def.savedAlerts,
      watchedAuthors: cleanList(parsed.watchedAuthors),
      readDois: cleanList(parsed.readDois),
      starredDois: cleanList(parsed.starredDois),
      dismissedDois: cleanList(parsed.dismissedDois),
      localPool: merged,
      cachedFeeds: parsed.cachedFeeds ?? {},
    };
    // A legacy stale preset id can resolve to a saved view. Apply the entire view
    // before marking it current, instead of silently treating it as an empty keyword.
    const preset = presetInUse(st);
    if (preset?.kind === 'view' && preset.view) {
      applyView(st, preset.view, RESEARCH_FIELDS.map((f) => f.id));
      st.activeAlertId = preset.id;
      st.queryVersion = st.revision ?? preset.id;
    }
    return st;
  } catch {
    // Keep the unreadable watch list and saved articles before the defaults can be saved over them.
    preserveUnreadable(sourceKey, 'journal watch list and saved articles');
    return def;
  }
}

/** Search text is tiny device-local state. A preset or reset writes a new queryVersion
 * with the main record. An older typing timer can then never reopen the old query,
 * and a failed main write cannot publish half the filter state on the other key. */
const JOURNAL_QUERY_KEY = 'folio_journal_query_v1';
type Query = { q: string; version?: string };
let typing: { query: Query; timer: ReturnType<typeof setTimeout> } | null = null;
let draft: Query | null = null;

function savedQuery(st: JournalAlertsPersistedState): string {
  const raw = readLocal(JOURNAL_QUERY_KEY);
  if (raw !== null) {
    try {
      const value = JSON.parse(raw) as Query;
      if (typeof value?.q === 'string' && value.version === st.queryVersion) return value.q;
    } catch {
      // An unreadable device-local query falls back to the full record.
    }
  }
  return st.searchQuery;
}

let savedGeneration = 0;
let record: { raw: string | null; state: JournalAlertsPersistedState; revision?: string } | null = null;
let peeked: { generation: number; state: JournalAlertsPersistedState } | null = null;

/** Always compare the actual saved bytes inside the lock, even before a storage event arrives.
 * Equal bytes let filters and Home keep the warmed article array across edits. */
function readRecord() {
  const raw = readLocal(JOURNAL_STORAGE_KEY);
  if (!record || record.raw !== raw || raw === null) {
    record = { raw, state: loadSavedJournalState(raw), revision: recordRevision(raw) };
  }
  return record;
}

export function journalSavedGeneration(): number {
  return savedGeneration;
}

/** Read-only. No parsing or duplicate pool when Home repeatedly checks its counters. */
export function peekJournalAlertsState(): Readonly<JournalAlertsPersistedState> {
  if (!peeked || peeked.generation !== savedGeneration) {
    const st = readRecord().state;
    peeked = { generation: savedGeneration, state: { ...st, searchQuery: savedQuery(st) } };
  }
  return peeked.state;
}

/** Article objects and preset definitions are immutable. Edits get private lists. */
export function loadJournalAlertsState(): JournalAlertsPersistedState {
  const st = readRecord().state;
  return {
    ...st,
    searchQuery: savedQuery(st),
    subscribedFieldIds: [...st.subscribedFieldIds],
    savedAlerts: [...st.savedAlerts],
    watchedAuthors: [...st.watchedAuthors],
    readDois: [...st.readDois],
    starredDois: [...st.starredDois],
    dismissedDois: [...st.dismissedDois],
    cachedFeeds: { ...st.cachedFeeds },
  };
}

export function journalStateForEditing(): JournalAlertsPersistedState {
  const st = loadJournalAlertsState();
  if (draft && draft.version === st.queryVersion) st.searchQuery = draft.q;
  return st;
}

type Update = 'articles' | 'query' | 'retry';
const watchers = new Set<(kind: Update) => void>();

/** Mounted panels reload after a durable edit, including in another window. */
export function onJournalUpdate(fn: (kind: Update) => void): () => void {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

function publish(kind: Update): void {
  for (const fn of watchers) {
    try { fn(kind); }
    catch (error) { reportLocalStoreProblem(`Could not refresh Journal Radar. ${String(error)}`); }
  }
}

function invalidate(key: string | null) {
  if (key === null || key === JOURNAL_STORAGE_KEY || key === LEGACY_JOURNAL_STORAGE_KEY) {
    savedGeneration++;
    if (key !== JOURNAL_STORAGE_KEY) record = null;
    return 'articles';
  }
  if (key === JOURNAL_QUERY_KEY) {
    peeked = null;
    return 'query';
  }
}
onLocalStoreChange(invalidate);

export type JournalEdit = (fresh: JournalAlertsPersistedState) => void;
type Operation =
  | { query: Query }
  | { edit: JournalEdit; replaceQuery: boolean; label: string; typed?: Query };

const failed: Operation[] = [];
let writer: Promise<boolean> | null = null;

export function journalSaveFailure(): string | null {
  const first = failed[0];
  if (!first) return null;
  const what = 'edit' in first ? first.label : 'the search text';
  return `Could not save ${what}. Keep this window open and retry after freeing space or allowing storage.`;
}

function commit(op: Operation): boolean {
  const st = loadJournalAlertsState();
  if (isLocalStoreLocked(JOURNAL_STORAGE_KEY) ||
      (record?.raw === null && isLocalStoreLocked(LEGACY_JOURNAL_STORAGE_KEY))) return false;
  if ('query' in op) {
    const { query } = op;
    if (query.version === st.queryVersion &&
        !saveLocalJson(JOURNAL_QUERY_KEY, query, 'the journal search text')) return false;
    if (draft === query) draft = null;
    return true;
  }
  // A full save shortly after typing must survive an immediate reload, even if
  // the device-only timer has not fired. Never fold text from an older scope.
  const folded = op.typed && op.typed.version === st.queryVersion ? op.typed : null;
  if (folded) st.searchQuery = folded.q;
  const previousQuery = st.searchQuery;
  const previousPreset = st.activeFieldId === 'saved_alerts' ? st.activeAlertId : '';
  op.edit(st);
  st.revision = newId('journal');
  const reset = op.replaceQuery || st.searchQuery !== previousQuery ||
    (st.activeFieldId === 'saved_alerts' && st.activeAlertId !== previousPreset);
  if (reset || folded) st.queryVersion = st.revision;
  const raw = JSON.stringify(st);
  if (!saveLocal(JOURNAL_STORAGE_KEY, raw, 'the journal watch list and saved articles')) return false;
  record = { raw, state: st, revision: st.revision };
  if (draft && folded && !reset && draft !== folded && draft.version === folded.version) {
    // More text arrived while waiting for the writer. Keep its newer timer.
    draft.version = st.queryVersion;
  } else if (draft && draft.version !== st.queryVersion) {
    if (typing) clearTimeout(typing.timer);
    typing = null;
    draft = null;
  }
  return true;
}

/** Same writer for Home, the docked tab, sync responses and delayed searches.
 * No network or UI side effects inside the callback, so a rejected edit can be retried. */
async function write(op: Operation): Promise<boolean> {
  try {
    // Node's storage fixture has no other windows. A browser without IndexedDB fails closed.
    if (typeof window === 'undefined' && typeof indexedDB === 'undefined') return commit(op);
    return await localRevisionWrite({
      name: 'folio-journal-pool', subject: 'Journal Radar',
      currentRevision: () => readRecord().revision,
    }, () => commit(op), false);
  } catch (error) {
    reportLocalStoreProblem(`Could not save Journal Radar. ${String(error)}`);
    return false;
  }
}

function protectEdits(event: BeforeUnloadEvent) {
  if (!writer && !failed.length) return;
  event.preventDefault();
  event.returnValue = true;
}

/** Preserve click order even in WebViews without Web Locks. Stop at the first failed operation.
 * A retry replays only the remaining intentions, each on the latest durable state. */
function enqueue(op?: Operation): Promise<boolean> {
  const start = async (): Promise<boolean> => {
    if (op) {
      if (failed.length || !await write(op)) {
        // Repeated typing while storage is blocked needs just the latest text.
        const previous = failed.at(-1);
        if ('query' in op && previous && 'query' in previous) failed.pop();
        failed.push(op);
        publish('retry');
        return false;
      }
      if ('edit' in op) publish('articles');
      return true;
    }
    while (failed.length) {
      if (!await write(failed[0])) {
        publish('retry');
        return false;
      }
      failed.shift();
    }
    publish('articles');
    return true;
  };
  if (!writer && typeof window !== 'undefined') window.addEventListener('beforeunload', protectEdits);
  const next = writer ? writer.then(start) : start();
  writer = next;
  void next.finally(() => {
    if (writer !== next) return;
    writer = null;
    if (!failed.length && typeof window !== 'undefined') window.removeEventListener('beforeunload', protectEdits);
  });
  return next;
}

export function editJournal(label: string, edit: JournalEdit, replaceQuery = false): Promise<boolean> {
  return enqueue({ label, edit, replaceQuery, typed: typing?.query });
}

export function retryJournalSave(): Promise<boolean> {
  return enqueue();
}

/** Save the search after typing pauses without serializing the pool. */
export function saveJournalQuerySoon(st: JournalAlertsPersistedState, delayMs = 600): void {
  if (typing) clearTimeout(typing.timer);
  draft = { q: st.searchQuery, version: st.queryVersion };
  typing = { query: draft, timer: setTimeout(() => void flushJournalAlertsSave(), delayMs) };
}

export function flushJournalAlertsSave(): Promise<boolean> {
  if (!typing) return writer ?? Promise.resolve(!failed.length);
  clearTimeout(typing.timer);
  const { query } = typing;
  typing = null;
  return enqueue({ query });
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => void flushJournalAlertsSave());
  window.addEventListener('storage', (e) => {
    const kind = invalidate(e.key);
    if (kind) publish(kind);
  });
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushJournalAlertsSave();
  });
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
