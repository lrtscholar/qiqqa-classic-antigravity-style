import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatWeeklyDigestMarkdown,
  newSince,
  openAlexPoolUrl,
  parseOpenAlexPoolWorks,
  watchlistNewCounts,
  weeklyDigest,
} from '../../src/journal_radar';
import type { JournalAlertsPersistedState, JournalWorkItemDto } from '../../src/journal_catalog';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const DAY = 864e5;

function item(doi: string, published: string, downloadedAtMs: number, venue = 'Journal of Tests'): JournalWorkItemDto {
  return {
    doi, title: `Title ${doi}`, authors: ['Doe, Jane'], authors_display: 'Doe, Jane', year: 2026, published_date: published,
    venue, issns: [], volume: null, issue: null, pages: null, abstract_text: '', url: `https://doi.org/${doi}`,
    work_type: 'journal-article', cited_by_count: 0, citekey: `doe2026${doi.slice(-1)}`, bibtex: '', downloadedAtMs,
    syncSource: 'openalex-live',
  } as JournalWorkItemDto;
}

test('OpenAlex pool results become pool items with no invented year, venue or DOI', () => {
  const json = {
    results: [
      {
        id: 'https://openalex.org/W1', doi: 'https://doi.org/10.1000/ABC', title: 'Routines and Change', type: 'article',
        publication_year: 2026, publication_date: '2026-12-01',
        authorships: [{ author: { display_name: 'Jane Doe' } }],
        primary_location: { source: { display_name: 'Journal of Tests', issn: ['1234-5678'], issn_l: '1234-5678' } },
        best_oa_location: { pdf_url: 'https://example.org/a.pdf' },
      },
      { id: 'https://openalex.org/W2', title: 'No DOI here', type: 'article' },
      { id: 'https://openalex.org/W3', doi: 'https://doi.org/10.1000/xyz', title: 'A dataset', type: 'dataset' },
      { id: 'https://openalex.org/W4', doi: 'https://doi.org/10.1000/nodate', title: 'Undated work', type: 'article' },
    ],
  };
  const items = parseOpenAlexPoolWorks(json, NOW);
  assert.equal(items.length, 2);
  const [a, b] = items;
  assert.equal(a.doi, '10.1000/abc');
  assert.equal(a.published_date, '2026-12-01');
  assert.equal(a.syncSource, 'openalex-live');
  assert.equal(a.downloadedAtMs, NOW);
  assert.deepEqual(a.issns, ['1234-5678']);
  assert.ok(a.bibtex.includes('doi = {10.1000/abc}'));
  assert.equal(b.year ?? null, null);
  assert.equal(b.published_date, '');
  assert.equal(b.venue, '');
  assert.ok(!/year\s*=/.test(b.bibtex), 'a missing year stays missing');
  assert.ok(b.citekey.includes('nd'));
});

test('the OpenAlex pool query keeps only valid ISSNs', () => {
  const url = openAlexPoolUrl(['1234-5678', 'junk', '0001-842X'], '2026-11-01');
  assert.ok(url.startsWith('https://api.openalex.org/works?filter=primary_location.source.issn:1234-5678|0001-842X,'));
  assert.ok(url.includes('from_publication_date:2026-11-01'));
});

test('nothing is new on a first visit; later, only items downloaded after the visit', () => {
  const items = [item('10.1000/a', '2026-12-01', NOW - 3 * DAY), item('10.1000/b', '2026-12-01', NOW - DAY)];
  assert.equal(newSince(items, 0).size, 0);
  assert.deepEqual([...newSince(items, NOW - 2 * DAY)], ['10.1000/b']);
});

test('the weekly digest covers exactly the last 7 days', () => {
  const items = [
    item('10.1000/a', '2026-12-05', NOW - 30 * DAY),
    item('10.1000/b', '2026-11-20', NOW - 30 * DAY),
    item('10.1000/c', '2026', NOW - 2 * DAY),
    item('10.1000/d', '2026-10-01', NOW - 10 * DAY),
  ];
  const d = weeklyDigest(items, NOW);
  assert.deepEqual(d.published.map((x) => x.doi), ['10.1000/a']);
  assert.deepEqual(d.added.map((x) => x.doi), ['10.1000/c']);
  assert.equal(d.fromYmd, '2026-12-01');
  assert.equal(d.toYmd, '2026-12-08');
  const md = formatWeeklyDigestMarkdown(d);
  assert.ok(md.startsWith('# Journal digest, 2026-12-01 to 2026-12-08'));
  assert.ok(md.includes('### Journal of Tests'));
  assert.ok(md.includes('https://doi.org/10.1000/a'));
  assert.ok(!md.includes('10.1000/b'));
});

test('watchlist new counts use the visit boundary', () => {
  const st = { savedAlerts: [{ id: 'w1' }, { id: 'w2' }] } as unknown as JournalAlertsPersistedState;
  const matches: Record<string, JournalWorkItemDto[]> = {
    w1: [item('10.1000/a', '', NOW - DAY), item('10.1000/b', '', NOW - 5 * DAY)],
    w2: [],
  };
  assert.deepEqual(watchlistNewCounts(st, (id) => matches[id], NOW - 2 * DAY), { w1: 1, w2: 0 });
  assert.deepEqual(watchlistNewCounts(st, (id) => matches[id], 0), { w1: 0, w2: 0 });
});

test('sync asks for a rolling window, not a fixed start date', async () => {
  const { poolSyncFromDate } = await import('../../src/journal_pool_sync');
  const now = Date.parse('2026-12-08T12:00:00Z');
  assert.equal(poolSyncFromDate(0, now), '2025-12-08');
  assert.equal(poolSyncFromDate(Date.parse('2026-12-01T12:00:00Z'), now), '2026-11-17');
  assert.equal(poolSyncFromDate(Date.parse('2020-01-01T00:00:00Z'), now), '2025-12-08');
});
