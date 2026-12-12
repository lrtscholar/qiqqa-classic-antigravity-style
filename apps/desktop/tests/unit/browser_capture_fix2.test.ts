// Browser extension, fix round 2. These tests run the real service worker (background.js in a
// vm with a fake chrome API) and the real adapters (FolioCapture.pageRequest, which content.js
// runs in the results tab) over a fake fetch:
// - a lasting 403 fails its item after the item's tries, and the batch goes on; 429/503 keep
//   the throttling backoff; a 403 export link falls through to the next source;
// - "Add all pages" runs in the worker, kept in storage after every page, resumes after a
//   restart, stops on Stop, and never grows the list past the batch limit;
// - new results follow the "tick results from new pages" choice, earlier ticks stay.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeFetch, loadExtension, makeEnv } from './ext_harness';
import { startWorker } from './ext_worker_harness';

const FC = await loadExtension();

const WILEY = 'https://onlinelibrary.wiley.com/action/doSearch?AllField=x';
const RIS = (t: string) => `TY  - JOUR\nTI  - ${t}\nER  - `;

/** The results tab: the content script's own request handler over `routes`. */
function tabOver(routes: Parameters<typeof fakeFetch>[0], pageUrl = WILEY) {
  const ff = fakeFetch(routes);
  const tab = (msg: unknown) => FC.pageRequest(msg, () => makeEnv(FC, ff.fn, null, pageUrl));
  return { tab, calls: ff.calls };
}

function jobFor(items: { key: string; title: string; meta?: object; wantPdf?: boolean }[], adapterId = 'atypon', pageUrl = WILEY) {
  return FC.Job.create({ id: 'job1', tabId: 7, adapterId, pageUrl, pacing: { minMs: 10, maxMs: 20 }, items });
}

/** A job the worker does not run by itself, for driving one step directly. */
function heldJob(...args: Parameters<typeof jobFor>) {
  return { ...jobFor(...args), status: 'paused', pauseReason: 'held for the test' };
}

test('a record that keeps answering 403 fails after its tries, and the next item is saved', async () => {
  // Atypon: the POST export and its GET fallback both refuse 10.1/a; 10.1/b exports fine.
  const { tab, calls } = tabOver((url, init) => {
    const doi = init.method === 'POST' ? new URLSearchParams(String(init.body)).get('doi') : new URL(url).searchParams.get('doi');
    if (doi === '10.1/a') return { status: 403, text: '<p>You do not have access to this content.</p>' };
    return RIS(`Paper ${doi}`);
  });
  const w = startWorker({ tab, storage: { folioToken: 't', folioJob: jobFor([{ key: '10.1/a', title: 'A', meta: { base: WILEY } }, { key: '10.1/b', title: 'B', meta: { base: WILEY } }]) } });
  // A stored running job is picked up by the worker as it starts (as after a restart).
  await w.until((s) => s.folioJob.status !== 'running', 'the job to stop running');
  const job = w.store.folioJob;
  assert.equal(job.status, 'done', 'the batch did not stall on the refused record');
  assert.equal(job.items[0].state, 'failed');
  assert.equal(job.items[0].attempts, FC.MAX_ATTEMPTS);
  assert.match(job.items[0].error, /refused this record \(HTTP 403\) 2 times; you may have no access/);
  assert.equal(job.items[1].docStatus, 'saved');
  assert.deepEqual(w.desktopCalls.filter((c) => c.path === 'saveItems').map((c) => c.body.items[0].key), ['10.1/b']);
  // Each try of the refused record asked POST, then the GET form (403 falls through to it).
  assert.deepEqual(calls.slice(0, 2).map((c) => c.method), ['POST', 'GET']);
  // A backoff wait (5 s or more) came after each refusal, before the next request.
  assert.ok(w.sleeps.filter((ms) => ms >= 2500).length >= 2, `sleeps ${w.sleeps.join(',')}`);
});

test('429 keeps the backoff: the item is not counted as a try, and the job pauses after four in a row', async () => {
  const { tab } = tabOver(() => ({ status: 429, text: 'Too many requests', headers: { 'Retry-After': '7' } }));
  const w = startWorker({ tab, storage: { folioToken: 't', folioJob: jobFor([{ key: '10.1/a', title: 'A', meta: { base: WILEY } }]) } });
  // A stored running job is picked up by the worker as it starts (as after a restart).
  await w.until((s) => s.folioJob.status !== 'running', 'the job to stop running');
  let job = w.store.folioJob;
  assert.equal(job.status, 'paused');
  assert.equal(job.items[0].state, 'queued');
  assert.equal(job.items[0].attempts, 0);
  assert.match(job.pauseReason, /HTTP 429\) 4 times in a row/);
  // The first wait is the site's Retry-After (7 s, less the few ms the step took).
  assert.ok(w.sleeps.some((ms) => ms > 6000 && ms <= 7000), 'Retry-After was respected');
  // Resume starts the backoff over and the item is tried again.
  const r = await w.send({ type: 'FOLIO_JOB_CONTROL', action: 'resume' });
  assert.equal(r.ok, true);
  await w.until((s) => s.folioJob.status !== 'running', 'the job to pause again');
  job = w.store.folioJob;
  assert.equal(job.status, 'paused');
  assert.equal(job.items[0].attempts, 0);
});

test('a 403 on the Atypon POST export falls back to the GET export', async () => {
  const { tab, calls } = tabOver((url, init) => (init.method === 'POST' ? { status: 403, text: 'Forbidden' } : url.includes('downloadCitation?') ? RIS('Got by GET') : undefined));
  const w = startWorker({ tab, storage: { folioToken: 't', folioJob: heldJob([{ key: '10.1/a', title: 'A', meta: { base: WILEY } }]) } });
  await w.ctx.stepRecord(w.store.folioJob, 0);
  assert.equal(w.store.folioJob.items[0].docStatus, 'saved');
  assert.equal(w.store.folioJob.items[0].attempts, 0);
  assert.equal(w.store.folioJob.throttles, 0);
  assert.deepEqual(calls.map((c) => c.method), ['POST', 'GET']);
  const saved = w.desktopCalls.find((c) => c.path === 'saveItems')!;
  assert.match(saved.body.items[0].raw.text, /TI {2}- Got by GET/);
});

test('a generic export link that answers 403 falls back to the page\'s embedded record', async () => {
  const page = 'https://journals.example.org/article/882';
  const { tab, calls } = tabOver({ 'https://journals.example.org/cite.ris': { status: 403, text: 'Forbidden' } }, page);
  const meta = { exportLinks: [{ href: 'https://journals.example.org/cite.ris', kind: 'ris' }], csl: { type: 'article-journal', title: 'Embedded title', DOI: '10.5555/882' } };
  const w = startWorker({ tab, storage: { folioToken: 't', folioJob: heldJob([{ key: page, title: 'Embedded title', meta }], 'generic', page) } });
  await w.ctx.stepRecord(w.store.folioJob, 0);
  assert.equal(calls.length, 1);
  const saved = w.desktopCalls.find((c) => c.path === 'saveItems')!;
  assert.equal(saved.body.items[0].raw.format, 'csl-json');
  assert.equal(JSON.parse(saved.body.items[0].raw.text)[0].title, 'Embedded title');
  assert.equal(w.store.folioJob.items[0].docStatus, 'saved');
  assert.equal(w.store.folioJob.throttles, 0, 'a fallen-through 403 is not throttling');
});

test('a 403 while looking up a PDF fails only that PDF after its tries', async () => {
  const job = jobFor([{ key: '10.1/a', title: 'A', meta: { base: WILEY }, wantPdf: true }]);
  FC.Job.recordSaved(job, 0, { status: 'saved', docId: 'd' });
  const w = startWorker({ tab: () => ({ error: 'the site answered HTTP 403 (it is limiting requests)', throttle: true, status: 403 }), storage: { folioToken: 't', folioJob: job } });
  // A stored running job is picked up by the worker as it starts (as after a restart).
  await w.until((s) => s.folioJob.status !== 'running', 'the job to stop running');
  const it = w.store.folioJob.items[0];
  assert.equal(w.store.folioJob.status, 'done');
  assert.equal(it.pdf, 'failed');
  assert.match(it.error, /refused this PDF link \(HTTP 403\) 2 times/);
  assert.equal(it.docStatus, 'saved', 'the record itself stays saved');
});

// ------------------------------------------------------------------------ result pages

const pageOf = (n: number, per = 3) => ({ items: Array.from({ length: per }, (_, i) => ({ key: `p${n}-${i}`, title: `Title ${n}.${i}`, meta: {} })), next: n < 4 ? `https://db.example/r?page=${n + 1}` : '' });
const listTab = (onLoad?: (n: number) => void) => (msg: { type: string; url: string }) => {
  assert.equal(msg.type, 'FOLIO_LIST_PAGE');
  const n = Number(/page=(\d+)/.exec(msg.url)![1]);
  onLoad?.(n);
  return pageOf(n);
};
const walkSpec = (all: boolean) => ({ tabId: 7, adapterId: 'generic', label: 'Results', pageUrl: 'https://db.example/r?page=1', pacing: { minMs: 1000, maxMs: 2000 }, pages: 1, next: 'https://db.example/r?page=2', items: pageOf(1).items, all });

test('"Add all pages" runs in the worker without the popup and keeps the list after every page', async () => {
  const seen: number[][] = [];
  const w = startWorker({ tab: listTab(() => seen.push((w.store.folioWalk?.items ?? []).length ? [w.store.folioWalk.pages, w.store.folioWalk.items.length] : [])), storage: { folioBatchCap: 100 } });
  const r = await w.send({ type: 'FOLIO_WALK_START', walk: walkSpec(true) });
  assert.equal(r.ok, true);
  await w.until((s) => s.folioWalk?.status === 'done', 'the walk to finish');
  const walk = w.store.folioWalk;
  assert.equal(walk.why, 'end');
  assert.equal(walk.pages, 4);
  assert.equal(walk.items.length, 12);
  assert.match(walk.text, /4 pages, 12 results loaded\. That was the last page\./);
  // Before each page was read, the pages so far were already in storage.
  assert.deepEqual(seen, [[1, 3], [2, 6], [3, 9]]);
  // A paced 1–2 s gap before every page.
  assert.equal(w.sleeps.filter((ms) => ms >= 1000 && ms <= 2000).length, 3);
});

test('the walk stops exactly at the batch limit, taking only what fits from the last page', async () => {
  const w = startWorker({ tab: listTab(), storage: { folioBatchCap: 5 } });
  await w.send({ type: 'FOLIO_WALK_START', walk: walkSpec(true) });
  await w.until((s) => s.folioWalk?.status === 'done', 'the walk to finish');
  assert.equal(w.store.folioWalk.why, 'cap');
  assert.deepEqual(w.store.folioWalk.items.map((i: { key: string }) => i.key), ['p1-0', 'p1-1', 'p1-2', 'p2-0', 'p2-1']);
  assert.match(w.store.folioWalk.text, /batch limit of 5 items/);
});

test('Stop ends the walk after the page being read, and a restarted worker carries on a running walk', async () => {
  let w: ReturnType<typeof startWorker>;
  w = startWorker({ tab: listTab((n) => (n === 2 ? void w.send({ type: 'FOLIO_WALK_STOP' }) : undefined)) });
  await w.send({ type: 'FOLIO_WALK_START', walk: walkSpec(true) });
  await w.until((s) => s.folioWalk?.status === 'done', 'the walk to stop');
  assert.equal(w.store.folioWalk.why, 'stopped');
  assert.equal(w.store.folioWalk.pages, 2);
  assert.equal(w.store.folioWalk.items.length, 6);

  // Chrome stopped the worker after page 2: the new worker reads pages 3 and 4 only.
  const loads: number[] = [];
  const stored = { id: 'fw-1', tabId: 7, adapterId: 'generic', label: 'Results', pageUrl: 'https://db.example/r?page=1', pacing: null, cap: 100, all: true, pages: 2, next: 'https://db.example/r?page=3', items: [...pageOf(1).items, ...pageOf(2).items], status: 'running', stop: false, why: '', text: '' };
  const w2 = startWorker({ tab: listTab((n) => loads.push(n)), storage: { folioWalk: stored } });
  await w2.until((s) => s.folioWalk?.status === 'done', 'the resumed walk to finish');
  assert.deepEqual(loads, [3, 4]);
  assert.equal(w2.store.folioWalk.items.length, 12);
  assert.equal(w2.store.folioWalk.why, 'end');
});

test('a walk is refused while a save runs, and starting a save ends the walk', async () => {
  const w = startWorker({ tab: listTab(), storage: { folioToken: 't', folioJob: { ...jobFor([{ key: 'k', title: 'K' }]), status: 'paused' } } });
  const refused = await w.send({ type: 'FOLIO_WALK_START', walk: walkSpec(true) });
  assert.match(refused.error, /A save is running or paused/);
  const w2 = startWorker({ tab: () => null, storage: { folioToken: 't', folioWalk: { id: 'fw', status: 'done', items: [] }, folioWalkPicks: { walkId: 'fw', picks: {} } } });
  await w2.send({ type: 'FOLIO_START_JOB', job: { tabId: 7, adapterId: 'generic', pageUrl: 'https://db.example/r', items: [{ key: 'k', title: 'K' }] } });
  assert.equal(w2.store.folioWalk, undefined);
  assert.equal(w2.store.folioWalkPicks, undefined);
});

test('new results follow the "tick results from new pages" choice; earlier ticks are kept', () => {
  const picks = new Map<string, { on: boolean; pdf: boolean }>([
    ['p1-0', { on: false, pdf: true }],
    ['p1-1', { on: true, pdf: false }],
  ]);
  const items = [...pageOf(1, 2).items, ...pageOf(2, 2).items];
  assert.equal(FC.pickNewItems(items, picks, false), 2);
  assert.deepEqual([...picks], [
    ['p1-0', { on: false, pdf: true }],
    ['p1-1', { on: true, pdf: false }],
    ['p2-0', { on: false, pdf: true }],
    ['p2-1', { on: false, pdf: true }],
  ]);
  const more = [...items, ...pageOf(3, 1).items];
  assert.equal(FC.pickNewItems(more, picks, true), 1);
  assert.deepEqual(picks.get('p3-0'), { on: true, pdf: true });
  assert.deepEqual(picks.get('p2-0'), { on: false, pdf: true }, 'items seen before keep their tick');
});
