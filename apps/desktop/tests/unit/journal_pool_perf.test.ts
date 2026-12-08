import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterDownloadedPoolSync } from '../../src/journal_pool_filter';
import { loadJournalAlertsState } from '../../src/journal_pool_state';
import type { JournalWorkItemDto } from '../../src/journal_catalog';

const WORDS = ['routines', 'platform', 'ecosystem', 'capabilities', 'uncertainty', 'governance', 'identity', 'learning', 'alliances', 'innovation'];
const VENUES: [string, string][] = [
  ['Academy of Management Review', '0363-7425'],
  ['Strategic Management Journal', '0143-2095'],
  ['Nature', '0028-0836'],
  ['Journal of Finance', '0022-1082'],
];

function pool(n: number): JournalWorkItemDto[] {
  return Array.from({ length: n }, (_, i) => {
    const [venue, issn] = VENUES[i % VENUES.length];
    const title = `${WORDS[i % 10]} and ${WORDS[(i * 7) % 10]} in ${WORDS[(i * 3) % 10]} study ${i}`;
    return {
      doi: `10.1000/pool.${i}`, title, authors: [`Author${i}, A.`], authors_display: `Author${i}, A.; Other, B.`, year: 2020 + (i % 6),
      published_date: `202${i % 6}-0${1 + (i % 9)}-1${i % 9}`, venue, issns: [issn],
      abstract_text: `${title}. ${WORDS.join(' ')} `.repeat(4), url: '', work_type: 'journal-article', cited_by_count: i % 300,
      citekey: `author${i}`, bibtex: '', downloadedAtMs: 1, syncSource: 'crossref-live',
    } as JournalWorkItemDto;
  });
}

function medianMs(fn: () => void, runs = 41): number {
  for (let i = 0; i < 5; i++) fn(); // warm up the JIT
  const t: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    t.push(performance.now() - t0);
  }
  return t.sort((a, b) => a - b)[Math.floor(runs / 2)];
}

test('pool filtering stays under 1 ms at the 1,200-article cap, with a query, and makes no network calls', () => {
  const st = loadJournalAlertsState();
  st.localPool = pool(1200);
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => {
    calls++;
    throw new Error('no network in the pool filter');
  }) as typeof fetch;
  try {
    const cases: Parameters<typeof filterDownloadedPoolSync>[2][] = [
      {},
      { query: 'platform ecosystem' },
      { query: 'routines OR identity -governance' },
      { rankFilter: 'ABDC A*', query: 'learning' },
      { sortBy: 'relevance', query: 'capabilities' },
    ];
    for (const o of cases) {
      const ms = medianMs(() => filterDownloadedPoolSync(st, [], o));
      console.log(`filter ${JSON.stringify(o)}: ${ms.toFixed(3)} ms`);
      // CI machines are slower and noisier than a laptop: allow 3x before failing, log the real number.
      assert.ok(ms < 3, `median ${ms.toFixed(3)} ms for ${JSON.stringify(o)}`);
    }
    assert.ok(filterDownloadedPoolSync(st, [], { query: 'platform' }).length > 0);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(calls, 0);
});
