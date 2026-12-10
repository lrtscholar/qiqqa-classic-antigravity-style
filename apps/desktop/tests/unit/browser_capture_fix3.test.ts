// Browser extension, fix round 3: records the user has no access to (HTTP 403) fail one by one
// and the batch goes on; it pauses only after several different records in a row were refused.
// Runs the real service worker (background.js in a vm) and the real Atypon adapter.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeFetch, loadExtension, makeEnv } from './ext_harness';
import { startWorker } from './ext_worker_harness';

const FC = await loadExtension();

const WILEY = 'https://onlinelibrary.wiley.com/action/doSearch?AllField=x';
const RIS = (t: string) => `TY  - JOUR\nTI  - ${t}\nER  - `;

/** Atypon results tab where the DOIs in `refused` answer 403 to both export forms. */
function tabRefusing(refused: string[]) {
  const ff = fakeFetch((url, init) => {
    const doi = init.method === 'POST' ? new URLSearchParams(String(init.body)).get('doi') : new URL(url).searchParams.get('doi');
    if (doi && refused.includes(doi)) return { status: 403, text: '<p>You do not have access to this content.</p>' };
    return RIS(`Paper ${doi}`);
  });
  return (msg: unknown) => FC.pageRequest(msg, () => makeEnv(FC, ff.fn, null, WILEY));
}

function jobOf(keys: string[]) {
  return FC.Job.create({
    id: 'job1',
    tabId: 7,
    adapterId: 'atypon',
    pageUrl: WILEY,
    pacing: { minMs: 10, maxMs: 20 },
    items: keys.map((k) => ({ key: k, title: k, meta: { base: WILEY } })),
  });
}

test('two refused records in a row do not pause the batch; the records after them are saved', async () => {
  const keys = ['10.1/a', '10.1/b', '10.1/c', '10.1/d', '10.1/e', '10.1/f'];
  const w = startWorker({ tab: tabRefusing(['10.1/a', '10.1/b', '10.1/d', '10.1/e']), storage: { folioToken: 't', folioJob: jobOf(keys) } });
  await w.until((s) => s.folioJob.status !== 'running', 'the job to stop running');
  const job = w.store.folioJob;
  assert.equal(job.status, 'done', job.pauseReason);
  assert.deepEqual(
    job.items.map((i: { state: string }) => i.state),
    ['failed', 'failed', 'done', 'failed', 'failed', 'done']
  );
  assert.deepEqual(w.desktopCalls.filter((c) => c.path === 'saveItems').map((c) => c.body.items[0].key), ['10.1/c', '10.1/f']);
  // No wait grew past the first backoff step: a refused record's 403s do not add up.
  assert.ok(Math.max(...w.sleeps) <= 10_000, `sleeps ${w.sleeps.join(',')}`);
});

test('three refused records in a row pause the batch with a per-record message; the rest stays queued', async () => {
  const keys = ['10.1/a', '10.1/b', '10.1/c', '10.1/d'];
  const w = startWorker({ tab: tabRefusing(['10.1/a', '10.1/b', '10.1/c']), storage: { folioToken: 't', folioJob: jobOf(keys) } });
  await w.until((s) => s.folioJob.status !== 'running', 'the job to stop running');
  let job = w.store.folioJob;
  assert.equal(job.status, 'paused');
  assert.match(job.pauseReason, /refused 3 records in a row \(HTTP 403\)/);
  assert.doesNotMatch(job.pauseReason, /times in a row/);
  assert.deepEqual(
    job.items.map((i: { state: string }) => i.state),
    ['failed', 'failed', 'failed', 'queued']
  );
  // Resume goes on with the next record.
  const r = await w.send({ type: 'FOLIO_JOB_CONTROL', action: 'resume' });
  assert.equal(r.ok, true);
  await w.until((s) => s.folioJob.status !== 'running', 'the job to finish');
  job = w.store.folioJob;
  assert.equal(job.status, 'done');
  assert.equal(job.items[3].docStatus, 'saved');
});

test('Job.throttled: a 403 that fails its record takes that record\'s 403s off the throttling count', () => {
  const job = jobOf(['x', 'y']);
  FC.Job.throttled(job, { status: 429 }, 0, () => 0.5);
  assert.equal(job.throttles, 1);
  FC.Job.throttled(job, { status: 403 }, 0, () => 0.5, { type: 'record', index: 0 });
  assert.equal(job.throttles, 2);
  const wait = FC.Job.throttled(job, { status: 403 }, 0, () => 0.5, { type: 'record', index: 0 });
  assert.equal(job.items[0].state, 'failed');
  assert.equal(job.throttles, 1, 'the 429 still counts');
  assert.equal(job.refusedInRow, 1);
  assert.ok(wait >= 2500 && wait <= 5000);
  FC.Job.siteAnswered(job);
  assert.equal(job.refusedInRow, 0);
});
