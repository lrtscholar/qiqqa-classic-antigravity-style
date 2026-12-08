// Discovery radar for the journal pool (pure, unit-tested): OpenAlex harvest parsing, what is
// new since the last visit, per-watchlist new counts, and the true 7-day digest window.

import { doiUrl } from './doi_url';
import type { JournalAlertsPersistedState, JournalWorkItemDto } from './journal_catalog';
import { lookupCatalogJournal } from './journal_catalog';
import { parseOpenAlexItem } from './metadata_resolve_core';
import { poolBibtex } from './journal_pool_state';

interface OpenAlexPoolRaw {
  id?: string;
  publication_date?: string | null;
  type?: string | null;
  primary_location?: { source?: { issn?: string[] | null; issn_l?: string | null } | null } | null;
}

/** OpenAlex `/works?filter=primary_location.source.issn:…` results as pool items (journal articles with a DOI). */
export function parseOpenAlexPoolWorks(json: unknown, now = Date.now()): JournalWorkItemDto[] {
  const results = (json as { results?: unknown[] } | null)?.results ?? [];
  const used = new Set<string>();
  const out: JournalWorkItemDto[] = [];
  for (const raw of results) {
    const w = parseOpenAlexItem(raw);
    const r = raw as OpenAlexPoolRaw;
    if (!w || !w.doi) continue;
    if (r.type && !['article', 'review', 'letter'].includes(r.type)) continue;
    const src = r.primary_location?.source;
    const issns = [...new Set([...(src?.issn ?? []), ...(src?.issn_l ? [src.issn_l] : [])])].map(String);
    const matched = lookupCatalogJournal(issns, w.venue);
    const fam = (w.authors[0] ?? '').split(',')[0].replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const word = w.title.split(/[^a-zA-Z0-9]+/).find((x) => x.length > 3)?.toLowerCase() ?? 'paper';
    let citekey = `${fam || 'ref'}${w.year ?? 'nd'}${word}`;
    for (let n = 0; used.has(citekey); n++) citekey = `${fam || 'ref'}${w.year ?? 'nd'}${word}${String.fromCharCode(97 + (n % 26))}`;
    used.add(citekey);
    out.push({
      doi: w.doi,
      title: w.title,
      authors: w.authors,
      authors_display: w.authors.join('; '),
      year: w.year,
      published_date: /^\d{4}-\d{2}-\d{2}$/.test(r.publication_date ?? '') ? r.publication_date! : w.year ? String(w.year) : '',
      venue: w.venue || matched?.title || '',
      issns: issns.length ? issns : matched ? [matched.issn] : [],
      volume: w.volume || null,
      issue: w.issue || null,
      pages: w.pages || null,
      abstract_text: w.abstract,
      url: doiUrl(w.doi),
      work_type: 'journal-article',
      cited_by_count: w.citedBy ?? 0,
      citekey,
      bibtex: poolBibtex(citekey, w.title, w.authors, w.year, w.venue || matched?.title || '', w.doi),
      rank: matched?.rank,
      fieldId: matched?.fieldId,
      downloadedAtMs: now,
      syncSource: 'openalex-live',
      oa_url: w.oaPdfUrl || undefined,
    });
  }
  return out;
}

/** OpenAlex query for the newest articles in the given journals. */
export function openAlexPoolUrl(issns: string[], fromDate: string): string {
  const list = issns.filter((i) => /^\d{4}-\d{3}[\dX]$/i.test(i)).slice(0, 50).join('|');
  return `https://api.openalex.org/works?filter=primary_location.source.issn:${list},from_publication_date:${fromDate}&sort=publication_date:desc&per-page=50`;
}

/** DOIs added to the pool after `sinceMs` (0 = first visit, when nothing counts as new). */
export function newSince(items: JournalWorkItemDto[], sinceMs: number): Set<string> {
  const out = new Set<string>();
  if (!sinceMs) return out;
  for (const it of items) if ((it.downloadedAtMs ?? 0) > sinceMs) out.add(it.doi.toLowerCase());
  return out;
}

const DAY = 864e5;

function publishedMs(it: JournalWorkItemDto): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(it.published_date)) return null;
  const t = Date.parse(`${it.published_date}T00:00:00Z`);
  return Number.isFinite(t) ? t : null;
}

export interface WeeklyDigest {
  /** Published in the 7 days up to now. */
  published: JournalWorkItemDto[];
  /** Not dated to the day (or older) but first downloaded into the pool in the last 7 days. */
  added: JournalWorkItemDto[];
  fromYmd: string;
  toYmd: string;
}

/** The real 7-day window: articles published in it, plus ones that reached the pool in it. */
export function weeklyDigest(items: JournalWorkItemDto[], now = Date.now()): WeeklyDigest {
  const from = now - 7 * DAY;
  const published: JournalWorkItemDto[] = [];
  const added: JournalWorkItemDto[] = [];
  for (const it of items) {
    const p = publishedMs(it);
    if (p !== null && p >= from - DAY / 2 && p <= now + DAY) published.push(it);
    else if ((it.downloadedAtMs ?? 0) >= from && it.syncSource !== 'seed-pool') added.push(it);
  }
  const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { published, added, fromYmd: ymd(from), toYmd: ymd(now) };
}

/** Markdown for a weekly digest, grouped by journal. */
export function formatWeeklyDigestMarkdown(d: WeeklyDigest): string {
  const lines = [`# Journal digest, ${d.fromYmd} to ${d.toYmd}`, ''];
  const section = (title: string, items: JournalWorkItemDto[]) => {
    lines.push(`## ${title} (${items.length})`, '');
    if (!items.length) lines.push('_None._', '');
    const byVenue = new Map<string, JournalWorkItemDto[]>();
    for (const it of items) {
      const v = it.venue || 'Journal not given';
      if (!byVenue.has(v)) byVenue.set(v, []);
      byVenue.get(v)!.push(it);
    }
    for (const [venue, list] of [...byVenue.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      lines.push(`### ${venue}`);
      for (const it of list) {
        lines.push(`- **${it.title}** (\`@${it.citekey}\`). ${it.authors_display || 'Authors not given'}${it.published_date ? `, ${it.published_date}` : ''}. ${doiUrl(it.doi)}${it.oa_url ? ` · [open-access PDF](${it.oa_url})` : ''}`);
      }
      lines.push('');
    }
  };
  section('Published this week', d.published);
  section('New in your pool this week (published earlier or date not given)', d.added);
  return lines.join('\n');
}

/** For each saved watchlist, how many of its matches arrived after `sinceMs`. */
export function watchlistNewCounts(
  st: JournalAlertsPersistedState,
  matchesFor: (alertId: string) => JournalWorkItemDto[],
  sinceMs: number
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const al of st.savedAlerts) out[al.id] = sinceMs ? matchesFor(al.id).filter((it) => (it.downloadedAtMs ?? 0) > sinceMs).length : 0;
  return out;
}
