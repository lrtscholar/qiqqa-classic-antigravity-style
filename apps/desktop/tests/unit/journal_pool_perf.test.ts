import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterDownloadedPoolSync } from '../../src/journal_pool_filter';
import { loadJournalAlertsState } from '../../src/journal_pool_state';
import { poolIndexFor, resetPoolIndexForTests } from '../../src/journal_pool_index';
import type { JournalWorkItemDto } from '../../src/journal_catalog';

const WORDS = ['routines', 'platform', 'ecosystem', 'capabilities', 'uncertainty', 'governance', 'identity', 'learning', 'alliances', 'innovation'];
// A pool of distinct words so abstracts look like real ones (about 220 words, a large vocabulary).
const VOCAB = Array.from({ length: 6000 }, (_, i) => `w${(i * 2654435761 >>> 0).toString(36)}`);
function abstractFor(i: number): string {
  const out: string[] = [];
  for (let k = 0; k < 220; k++) out.push(k % 23 === 0 ? WORDS[(i + k) % 10] : VOCAB[(i * 131 + k * 17) % VOCAB.length]);
  return out.join(' ');
}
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
      abstract_text: abstractFor(i), url: '', work_type: 'journal-article', cited_by_count: i % 300,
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
  resetPoolIndexForTests();
  const st = loadJournalAlertsState();
  st.localPool = pool(1200);
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => {
    calls++;
    throw new Error('no network in the pool filter');
  }) as typeof fetch;
  try {
    // Built at load or sync time (or in idle time), not on the first keystroke.
    const t0 = performance.now();
    poolIndexFor(st.localPool);
    console.log(`index build: ${(performance.now() - t0).toFixed(1)} ms`);
    // A pool loaded again from storage has new objects but the same contents: the index is reused.
    const again = structuredClone(st.localPool);
    const t1 = performance.now();
    poolIndexFor(again);
    const reuseMs = performance.now() - t1;
    console.log(`index reuse after reload: ${reuseMs.toFixed(2)} ms`);
    assert.ok(reuseMs < 5, 'a reloaded pool with the same contents reuses its index');

    const filterOnly: Parameters<typeof filterDownloadedPoolSync>[2][] = [
      {},
      { query: 'platform ecosystem' },
      { query: 'platf' },
      { query: 'routines OR identity -governance' },
      { rankFilter: 'ABDC A*', query: 'learning' },
      { sortBy: 'is-referenced-by-count', query: 'capabilities' },
    ];
    for (const o of filterOnly) {
      let typed = '';
      // Typed one letter at a time, as in the search box: every keystroke is a fresh filter.
      for (const ch of o?.query ?? '') {
        typed += ch;
        filterDownloadedPoolSync(st, [], { ...o, query: typed });
      }
      const ms = medianMs(() => filterDownloadedPoolSync(st, [], o));
      console.log(`filter ${JSON.stringify(o)}: ${ms.toFixed(3)} ms`);
      assert.ok(ms < 1, `median ${ms.toFixed(3)} ms for ${JSON.stringify(o)} (guardrail: under 1 ms)`);
    }
    // Relevance ranking scores every match, and stays under the bar too.
    const rel = medianMs(() => filterDownloadedPoolSync(st, [], { sortBy: 'relevance', query: 'capabilities' }));
    console.log(`relevance sort: ${rel.toFixed(3)} ms`);
    assert.ok(rel < 1, `relevance sort median ${rel.toFixed(3)} ms`);
    assert.ok(filterDownloadedPoolSync(st, [], { query: 'platf' }).length > 0, 'word prefixes match');
    assert.ok(filterDownloadedPoolSync(st, [], { query: '10.1000/pool.7' }).some((x) => x.doi === '10.1000/pool.7'), 'a DOI matches as text');
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(calls, 0);
});
