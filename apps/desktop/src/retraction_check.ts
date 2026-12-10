// Retraction check: asks Crossref about each item's DOI and records retractions, withdrawals and
// expressions of concern. Crossref's REST API carries the openly published Retraction Watch data
// and publishers' own update notices as "updated-by" entries on the original work
// (api.crossref.org/works/{doi}); an item that is itself a notice carries "update-to".
//
// Runs only when the user asks ("Check for retractions") or, if turned on, once a week. Results
// are cached under folio_retractions_v1 so the flag, the Retracted view and the item banner work
// offline. Requests go through scholarly_fetch.ts (the desktop's allow-listed proxy).

import { fetchScholarlyJson, isNotFound } from './scholarly_fetch';
import { asRecord, loadLocalJson, saveLocalJson } from './local_store';

export type RetractionKind = 'retraction' | 'partial_retraction' | 'withdrawal' | 'removal' | 'expression_of_concern';

export interface RetractionNotice {
  kind: RetractionKind;
  /** DOI of the notice, when Crossref gives one. */
  noticeDoi: string;
  /** "YYYY-MM-DD" (or shorter) when Crossref gives a date. */
  date: string;
  /** Who recorded it, e.g. "retraction-watch" or "publisher". */
  source: string;
  label: string;
}

export interface RetractionRecord {
  checkedAt: number;
  /** false when Crossref does not know the DOI (for example a DataCite DOI): not checked. */
  inCrossref: boolean;
  notices: RetractionNotice[];
  /** The item is itself a notice about another work (its "update-to" kinds). */
  isNoticeFor: string[];
}

export type RetractionStatus = 'retracted' | 'concern' | 'clear' | 'unchecked';

const KEY = 'folio_retractions_v1';
const FLAG_KINDS = new Set<RetractionKind>(['retraction', 'partial_retraction', 'withdrawal', 'removal', 'expression_of_concern']);

export function normalizeDoiKey(doi: string | null | undefined): string {
  return (doi ?? '').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').toLowerCase();
}

function kindOf(type: unknown): RetractionKind | null {
  const t = String(type ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return FLAG_KINDS.has(t as RetractionKind) ? (t as RetractionKind) : null;
}

function dateOf(v: unknown): string {
  const parts = (asRecord(v)?.['date-parts'] as unknown[] | undefined)?.[0];
  if (!Array.isArray(parts) || !parts.length) return '';
  return parts.map((p, i) => (i === 0 ? String(p) : String(p).padStart(2, '0'))).join('-');
}

/** Reads the notices out of a Crossref /works/{doi} answer. */
export function parseCrossrefUpdates(json: unknown): { notices: RetractionNotice[]; isNoticeFor: string[] } {
  const msg = asRecord(asRecord(json)?.message) ?? {};
  const notices: RetractionNotice[] = [];
  for (const u of Array.isArray(msg['updated-by']) ? msg['updated-by'] : []) {
    const o = asRecord(u);
    const kind = o ? kindOf(o.type) : null;
    if (!o || !kind) continue;
    notices.push({
      kind,
      noticeDoi: typeof o.DOI === 'string' ? o.DOI : '',
      date: dateOf(o.updated),
      source: typeof o.source === 'string' ? o.source : '',
      label: typeof o.label === 'string' ? o.label : '',
    });
  }
  const isNoticeFor: string[] = [];
  for (const u of Array.isArray(msg['update-to']) ? msg['update-to'] : []) {
    const kind = kindOf(asRecord(u)?.type);
    if (kind && !isNoticeFor.includes(kind)) isNoticeFor.push(kind);
  }
  return { notices, isNoticeFor };
}

/** Status of a cached record: retracted (or withdrawn/removed), under an expression of concern, clear, or unchecked. */
export function statusOf(rec: RetractionRecord | undefined): RetractionStatus {
  if (!rec || !rec.inCrossref) return 'unchecked';
  if (rec.notices.some((n) => n.kind !== 'expression_of_concern')) return 'retracted';
  if (rec.notices.length) return 'concern';
  return 'clear';
}

function normalizeCache(v: unknown): Record<string, RetractionRecord> | null {
  const o = asRecord(v);
  if (!o) return null;
  const out: Record<string, RetractionRecord> = {};
  for (const [k, r] of Object.entries(o)) {
    const rec = asRecord(r);
    if (!rec || !Array.isArray(rec.notices)) continue;
    out[k] = {
      checkedAt: Number(rec.checkedAt) || 0,
      inCrossref: rec.inCrossref !== false,
      notices: rec.notices.filter((n): n is RetractionNotice => !!asRecord(n) && kindOf((n as RetractionNotice).kind) !== null),
      isNoticeFor: Array.isArray(rec.isNoticeFor) ? rec.isNoticeFor.filter((x): x is string => typeof x === 'string') : [],
    };
  }
  return out;
}

let cache: Record<string, RetractionRecord> | null = null;

function loadCache(): Record<string, RetractionRecord> {
  cache ??= loadLocalJson(KEY, 'the retraction check results', normalizeCache, () => ({}));
  return cache;
}

export function retractionRecord(doi: string | null | undefined): RetractionRecord | undefined {
  const k = normalizeDoiKey(doi);
  return k ? loadCache()[k] : undefined;
}

export function retractionStatus(doi: string | null | undefined): RetractionStatus {
  return statusOf(retractionRecord(doi));
}

/** Test hook. */
export function resetRetractionCacheForTests(next: Record<string, RetractionRecord> | null = null): void {
  cache = next;
}

export interface RetractionCheckResult {
  checked: number;
  flagged: { doi: string; status: RetractionStatus }[];
  notInCrossref: string[];
  failed: { doi: string; error: string }[];
  skippedNoDoi: number;
}

/**
 * Checks DOIs against Crossref, a few at a time, and caches each answer. Items without a DOI are
 * counted as skipped. A failed request leaves any earlier answer in place.
 */
export async function checkRetractions(
  dois: (string | null | undefined)[],
  opts: { onProgress?: (done: number, total: number) => void; fetchJson?: (url: string) => Promise<unknown>; concurrency?: number; now?: () => number } = {}
): Promise<RetractionCheckResult> {
  const fetchJson = opts.fetchJson ?? ((url: string) => fetchScholarlyJson(url));
  const now = opts.now ?? Date.now;
  const keys = [...new Set(dois.map(normalizeDoiKey).filter((k) => /^10\.\d{4,9}\//.test(k)))];
  const res: RetractionCheckResult = { checked: 0, flagged: [], notInCrossref: [], failed: [], skippedNoDoi: dois.length - dois.filter((d) => /^10\.\d{4,9}\//.test(normalizeDoiKey(d))).length };
  const store = loadCache();
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < keys.length) {
      const doi = keys[next++];
      try {
        const json = await fetchJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
        const { notices, isNoticeFor } = parseCrossrefUpdates(json);
        store[doi] = { checkedAt: now(), inCrossref: true, notices, isNoticeFor };
        res.checked++;
        const st = statusOf(store[doi]);
        if (st === 'retracted' || st === 'concern') res.flagged.push({ doi, status: st });
      } catch (err) {
        if (isNotFound(err)) {
          store[doi] = { checkedAt: now(), inCrossref: false, notices: [], isNoticeFor: [] };
          res.notInCrossref.push(doi);
        } else res.failed.push({ doi, error: err instanceof Error ? err.message : String(err) });
      }
      done++;
      opts.onProgress?.(done, keys.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 3, keys.length) }, worker));
  saveLocalJson(KEY, store, 'the retraction check results');
  return res;
}

const WEEK_MS = 7 * 86_400_000;

/** True when the optional weekly check is on and a week has passed since the last one. */
export function weeklyCheckDue(enabled: boolean, lastMs: number, now = Date.now()): boolean {
  return enabled && now - lastMs >= WEEK_MS;
}

const KIND_LABEL: Record<RetractionKind, string> = {
  retraction: 'Retracted',
  partial_retraction: 'Partly retracted',
  withdrawal: 'Withdrawn',
  removal: 'Removed',
  expression_of_concern: 'Expression of concern',
};

export function retractionKindLabel(kind: RetractionKind): string {
  return KIND_LABEL[kind];
}

/** One-line summary for the banner, e.g. "Retracted on 2023-05-01 (Retraction Watch)". */
export function describeNotice(n: RetractionNotice): string {
  const src = n.source === 'retraction-watch' ? 'Retraction Watch' : n.source === 'publisher' ? 'the publisher' : n.source;
  return `${KIND_LABEL[n.kind]}${n.date ? ` on ${n.date}` : ''}${src ? ` (data from ${src})` : ''}`;
}
