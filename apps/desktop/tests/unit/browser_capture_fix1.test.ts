// Browser extension, fix round 1: throttling backoff (429/503/403 with Retry-After), snapshots
// filed only on the page that was saved, duplicates without a file still get their PDF, and
// the minimum browser version. Pages and answers are synthetic.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { EXT_DIR, fakeFetch, loadExtension, makeEnv, parseHtml } from './ext_harness';

const FC = await loadExtension();

test('429, 503 and a 403 without a robot check are throttling, with Retry-After read', async () => {
  assert.ok(FC.isThrottle({ status: 429, url: 'https://x/', text: '' }));
  assert.ok(FC.isThrottle({ status: 503, url: 'https://x/', text: 'busy' }));
  assert.ok(FC.isThrottle({ status: 403, url: 'https://x/', text: 'Forbidden' }));
  assert.equal(FC.isThrottle({ status: 403, url: 'https://x/', text: '<div class="g-recaptcha"></div>' }), false, 'a robot check is not throttling');
  assert.equal(FC.isThrottle({ status: 404, url: 'https://x/', text: '' }), false);
  assert.equal(FC.retryAfterMs('120', 0), 120_000);
  assert.equal(FC.retryAfterMs('Wed, 21 Oct 2026 07:28:30 GMT', Date.parse('Wed, 21 Oct 2026 07:28:00 GMT')), 30_000);
  assert.equal(FC.retryAfterMs('soon', 0), 0);
  assert.equal(FC.retryAfterMs('', 0), 0);

  const ff = fakeFetch({
    'https://db.example/a': { status: 429, text: 'Too many', headers: { 'Retry-After': '30' } },
    'https://db.example/b': { status: 503, text: 'Busy' },
    'https://db.example/c': { status: 403, text: '<p>Access to this database is blocked</p>' },
  });
  const env = makeEnv(FC, ff.fn, null, 'https://db.example/');
  await assert.rejects(env.fetchText('https://db.example/a'), (e: { code: string; status: number; retryAfterMs: number }) => e.code === 'throttle' && e.status === 429 && e.retryAfterMs === 30_000);
  await assert.rejects(env.fetchOk('https://db.example/b'), (e: { code: string; status: number }) => e.code === 'throttle' && e.status === 503);
  await assert.rejects(env.fetchDoc('https://db.example/c'), (e: { code: string }) => e.code === 'throttle');
});

test('throttling backs off exponentially with jitter, honours Retry-After, and pauses after four in a row', () => {
  const J = FC.Job;
  const job = J.create({ id: 'j', items: [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }], pacing: { minMs: 1000, maxMs: 2000 } });
  // Waits: 5 s, 10 s, 20 s (upper end of the jitter range with rnd = 1), each before the next request.
  assert.equal(J.throttled(job, { status: 503 }, 0, 1), 5000);
  assert.equal(J.delayFor(job, 0, 0), 5000);
  assert.equal(J.throttled(job, { status: 503 }, 0, 1), 10_000);
  assert.equal(J.throttled(job, { status: 503 }, 0, 0), 10_000, 'jitter: half to all of 20 s');
  assert.equal(job.status, 'running');
  assert.deepEqual(J.nextAction(job), { type: 'record', index: 0 }, 'the item is not counted as a failed try');
  assert.equal(job.items[0].attempts, 0);
  assert.match(job.backoffNote, /HTTP 503/);
  J.throttled(job, { status: 503 }, 0, 0);
  assert.equal(job.status, 'paused');
  assert.match(job.pauseReason, /4 times in a row.*paused so your library access is not locked.*press Resume/);
  // Resume starts the backoff over.
  J.resume(job);
  assert.equal(job.throttles, 0);
  assert.equal(J.delayFor(job, 0, 0), 1000);
  // Retry-After is never cut short, and the 60 s cap applies to the doubling only.
  assert.equal(J.throttled(job, { status: 429, retryAfterMs: 45_000 }, 100, 0), 45_000);
  assert.equal(job.backoffUntil, 45_100);
  // A normal answer starts over.
  J.siteAnswered(job);
  assert.equal(J.throttled(job, { status: 429 }, 0, 1), 5000);
  // Doubling stops at 60 s.
  const many = J.create({ id: 'm', items: [{ key: 'x', title: 'X' }] });
  FC.THROTTLE.pauseAfter = 20;
  try {
    let last = 0;
    for (let i = 0; i < 8; i++) last = J.throttled(many, { status: 503 }, 0, 1);
    assert.equal(last, 60_000);
  } finally {
    FC.THROTTLE.pauseAfter = 4;
  }
  // A Retry-After longer than ten minutes pauses at once and says how long.
  const long = J.create({ id: 'l', items: [{ key: 'x', title: 'X' }] });
  assert.equal(J.throttled(long, { status: 429, retryAfterMs: 30 * 60_000 }, 0, 0), 0);
  assert.equal(long.status, 'paused');
  assert.match(long.pauseReason, /about 30 minutes/);
});

test('the worker and content script turn throttling answers into backoff, PDFs included', () => {
  const worker = readFileSync(join(EXT_DIR, 'background.js'), 'utf8');
  assert.match(worker, /if \(res\.throttle\) return backOff\(res\);/);
  assert.match(worker, /got\.kind === 'throttle'\) return backOff\(got\)/);
  assert.match(worker, /FC\.Job\.siteAnswered/);
  const content = readFileSync(join(EXT_DIR, 'content.js'), 'utf8');
  assert.match(content, /err\.code === 'throttle'\) return \{ error: err\.message, throttle: true/);
  assert.match(content, /resp\.status === 429 \|\| resp\.status === 503\) return \{ error: [^\n]*kind: 'throttle'/);
  // Adapters that catch errors let throttling through to the job.
  for (const f of ['adapters/ebsco.js', 'adapters/publishers.js', 'lib/generic.js']) {
    const src = readFileSync(join(EXT_DIR, f), 'utf8');
    assert.doesNotMatch(src, /err\.code === 'challenge'\) throw err/, f);
  }
});

test('a snapshot goes to the last save only for the same page, in the same tab, within 30 minutes', () => {
  const J = FC.Job;
  const job = J.create({ id: 's1', tabId: 3, pageUrl: 'https://pub.example/article/1#abstract', items: [{ key: 'k', title: 'A' }] });
  J.recordSaved(job, 0, { status: 'saved', docId: 'd' });
  assert.equal(J.snapshotTarget(job, 3, 'https://pub.example/article/1', 1000), null, 'the save is still running');
  J.finish(job, 1000);
  assert.deepEqual(J.snapshotTarget(job, 3, 'https://pub.example/article/1#refs', 2000), { sessionID: 's1', itemKey: 'k' });
  assert.equal(J.snapshotTarget(job, 3, 'https://pub.example/article/2', 2000), null, 'another page in the same tab');
  assert.equal(J.snapshotTarget(job, 4, 'https://pub.example/article/1', 2000), null, 'another tab');
  assert.equal(J.snapshotTarget(job, 3, 'https://pub.example/article/1', 1000 + 31 * 60_000), null, 'too long ago');
  const batch = J.create({ id: 's2', tabId: 3, pageUrl: 'https://pub.example/list', items: [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }] });
  J.finish(batch, 1000);
  assert.equal(J.snapshotTarget(batch, 3, 'https://pub.example/list', 2000), null, 'a batch has no single record');
  assert.equal(J.snapshotTarget(null, 3, 'https://x/', 0), null);
  const worker = readFileSync(join(EXT_DIR, 'background.js'), 'utf8');
  assert.match(worker, /FC\.Job\.snapshotTarget\(job, tabId, snap\.url, Date\.now\(\)\)/);
  assert.doesNotMatch(worker, /job\.items\.length === 1\) \{/);
});

test('a duplicate whose record has no file still gets its PDF; one with a file does not', () => {
  const J = FC.Job;
  const job = J.create({ id: 'd', items: [{ key: 'a', title: 'A', wantPdf: true }, { key: 'b', title: 'B', wantPdf: true }, { key: 'c', title: 'C', wantPdf: true }] });
  J.recordSaved(job, 0, { status: 'duplicate', docId: 'x', hasFile: false });
  J.recordSaved(job, 1, { status: 'duplicate', docId: 'y', hasFile: true });
  J.recordSaved(job, 2, { status: 'duplicate', docId: 'z' });
  assert.equal(job.items[0].state, 'saved');
  assert.equal(job.items[0].pdf, 'todo');
  assert.deepEqual(J.nextAction(job), { type: 'pdf', index: 0 });
  assert.equal(job.items[1].pdf, 'skipped');
  assert.equal(job.items[2].pdf, 'skipped', 'an older Folio Studio that does not say: skipped as before');
  J.pdfResult(job, 0, 'attached');
  assert.equal(J.summaryText(job), 'Saved 0 of 3 · 3 already in your library · 1 PDF attached');
});

test('the manifest asks for Chrome 121, the first to accept service_worker and scripts together', () => {
  const manifest = JSON.parse(readFileSync(join(EXT_DIR, 'manifest.json'), 'utf8'));
  assert.equal(manifest.minimum_chrome_version, '121');
  assert.ok(manifest.background.service_worker && manifest.background.scripts);
});

test('the next result page is found from rel=next, a "Next" link or the adapter, on the same site only', () => {
  const at = 'https://db.example/search?q=x&page=1';
  const parse = (h: string) => parseHtml(h);
  assert.equal(FC.nextPageUrl(parse('<html><head><link rel="next" href="?q=x&amp;page=2"></head><body></body></html>'), at), 'https://db.example/search?q=x&page=2');
  assert.equal(FC.nextPageUrl(parse('<html><body><nav><a href="/search?q=x&amp;page=1">1</a><a href="/search?q=x&amp;page=2"><b>Next</b></a></nav></body></html>'), at), 'https://db.example/search?q=x&page=2');
  assert.equal(FC.nextPageUrl(parse('<html><body><a aria-label="Next page" href="/search?q=x&amp;start=20">›</a></body></html>'), at), 'https://db.example/search?q=x&start=20');
  assert.equal(FC.nextPageUrl(parse('<html><body><a href="https://other.example/next">Next</a><a href="javascript:go()">Next</a><a class="disabled" href="/p3">Next</a><a href="#top">Next</a></body></html>'), at), '', 'other sites, scripts, disabled links and the same page do not count');
  assert.equal(FC.nextPageUrl(parse('<html><body><p>No pager</p></body></html>'), at), '');
  // PubMed's pager is a button with the address in a data attribute.
  const pubmed = FC.adapterById('pubmed');
  assert.equal(FC.nextPageUrl(parse('<html><body><button class="next-page-btn" data-next-page-url="/?term=sepsis&amp;page=2">Next</button></body></html>'), 'https://pubmed.ncbi.nlm.nih.gov/?term=sepsis', pubmed), 'https://pubmed.ncbi.nlm.nih.gov/?term=sepsis&page=2');
});

test('all pages: walks next links with paced waits, keeps new items only, and stops at the cap, the end, Stop or push-back', async () => {
  const pageOf = (n: number, per = 3) => ({ items: Array.from({ length: per }, (_, i) => ({ key: `p${n}-${i}`, title: `T${n}.${i}` })), next: n < 4 ? `https://db.example/r?page=${n + 1}` : '' });
  const loads: string[] = [];
  const waits: number[] = [];
  const load = async (url: string) => {
    loads.push(url);
    return pageOf(Number(/page=(\d+)/.exec(url)![1]));
  };
  const fresh = () => ({ pages: 1, next: 'https://db.example/r?page=2', items: [...pageOf(1).items, ...[]] });
  // One page.
  let st = fresh();
  let res = await FC.walkPages(st, { all: false, cap: 100, load, wait: async (ms: number) => void waits.push(ms), pacing: { minMs: 1500, maxMs: 3000 } });
  assert.equal(res.why, 'one');
  assert.equal(st.pages, 2);
  assert.equal(st.items.length, 6);
  assert.ok(waits[0] >= 1500 && waits[0] <= 3000);
  assert.equal(FC.walkStopText(res, st, 100), '2 pages, 6 results loaded.');
  // All pages, to the end.
  st = fresh();
  loads.length = 0;
  res = await FC.walkPages(st, { all: true, cap: 100, load, wait: async () => {} });
  assert.equal(res.why, 'end');
  assert.deepEqual(loads, ['https://db.example/r?page=2', 'https://db.example/r?page=3', 'https://db.example/r?page=4']);
  assert.equal(st.pages, 4);
  assert.equal(st.items.length, 12);
  assert.match(FC.walkStopText(res, st, 100), /^4 pages, 12 results loaded\. That was the last page\.$/);
  // The batch limit stops the walk.
  st = fresh();
  res = await FC.walkPages(st, { all: true, cap: 5, load, wait: async () => {} });
  assert.equal(res.why, 'cap');
  assert.equal(st.pages, 2);
  assert.match(FC.walkStopText(res, st, 5), /batch limit of 5 items/);
  // Stop pressed while waiting.
  st = fresh();
  let stop = false;
  res = await FC.walkPages(st, { all: true, cap: 100, load, wait: async () => void (stop = true), shouldStop: () => stop });
  assert.equal(res.why, 'stopped');
  assert.equal(st.pages, 1);
  // Throttling and robot checks stop it with the reason.
  st = fresh();
  res = await FC.walkPages(st, { all: true, cap: 100, wait: async () => {}, load: async () => { throw Object.assign(new Error('the site answered HTTP 429 (it is limiting requests)'), { code: 'throttle' }); } });
  assert.equal(res.why, 'throttle');
  assert.match(FC.walkStopText(res, st, 100), /limiting requests.*Try again in a few minutes/);
  st = fresh();
  res = await FC.walkPages(st, { all: true, cap: 100, wait: async () => {}, load: async () => { throw new FC.ChallengeError('https://db.example/'); } });
  assert.equal(res.why, 'challenge');
  // A page that only repeats known items (or that the site builds in the browser) ends the walk.
  st = fresh();
  res = await FC.walkPages(st, { all: true, cap: 100, wait: async () => {}, load: async () => ({ items: pageOf(1).items, next: 'https://db.example/r?page=9' }) });
  assert.equal(res.why, 'empty');
  assert.equal(st.items.length, 3);
  // The hard page limit.
  st = fresh();
  res = await FC.walkPages(st, { all: true, cap: 1000, maxPages: 3, wait: async () => {}, load: async (u: string) => ({ items: [{ key: u, title: u }], next: `${u}x` }) });
  assert.equal(res.why, 'limit');
  assert.equal(st.pages, 3);
});

test('the popup offers "Add next page" and "Add all pages" with a page count and Stop', () => {
  const html = readFileSync(join(EXT_DIR, 'popup.html'), 'utf8');
  for (const id of ['more-next', 'more-all', 'more-stop', 'pages-info']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /<script src="lib\/pages\.js"><\/script>\s*<script src="popup\.js">/);
  const popup = readFileSync(join(EXT_DIR, 'popup.js'), 'utf8');
  assert.match(popup, /FC\.walkPages\(walk, \{/);
  assert.match(popup, /type: 'FOLIO_LIST_PAGE'/);
  const content = readFileSync(join(EXT_DIR, 'content.js'), 'utf8');
  assert.match(content, /msg\.type === 'FOLIO_LIST_PAGE'/);
  assert.match(content, /nextPage = mode === 'multiple' \? FC\.nextPageUrl\(document, location\.href, hit\.adapter\)/);
});
