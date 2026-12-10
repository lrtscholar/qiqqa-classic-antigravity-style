// Browser extension, fix round 4: refused PDF links are named as such in the pause message, and
// a record's own 403s are not taken off the throttling count again when its PDF link is refused.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadExtension } from './ext_harness';

const FC = await loadExtension();

function jobOf(keys: string[]) {
  return FC.Job.create({
    id: 'job1',
    tabId: 7,
    adapterId: 'atypon',
    pageUrl: 'https://onlinelibrary.wiley.com/action/doSearch?AllField=x',
    pacing: { minMs: 10, maxMs: 20 },
    items: keys.map((k) => ({ key: k, title: k, meta: {} })),
  });
}

const rnd = () => 0.5;

/** Refuses item `index`'s record or PDF link until it is settled as failed. */
function refuse(job: ReturnType<typeof jobOf>, type: 'record' | 'pdf', index: number) {
  for (let i = 0; i < FC.MAX_ATTEMPTS; i++) FC.Job.throttled(job, { status: 403 }, 0, rnd, { type, index });
}

test('three refused PDF links in a row pause with "3 PDF links", not "records"', () => {
  const job = jobOf(['a', 'b', 'c', 'd']);
  for (const i of [0, 1, 2]) {
    FC.Job.recordSaved(job, i, { status: 'saved', docId: `d${i}` });
    job.items[i].pdf = 'todo';
    job.items[i].state = 'saved';
  }
  refuse(job, 'pdf', 0);
  refuse(job, 'pdf', 1);
  assert.equal(job.status, 'running');
  refuse(job, 'pdf', 2);
  assert.equal(job.status, 'paused');
  assert.match(job.pauseReason, /refused 3 PDF links in a row \(HTTP 403\)/);
  assert.doesNotMatch(job.pauseReason, /records/);
});

test('a mix of refused records and PDF links is named as both', () => {
  const job = jobOf(['a', 'b', 'c']);
  refuse(job, 'record', 0);
  refuse(job, 'record', 1);
  job.items[2].state = 'saved';
  refuse(job, 'pdf', 2);
  assert.equal(job.status, 'paused');
  assert.match(job.pauseReason, /refused 2 records and 1 PDF link in a row/);
  FC.Job.resume(job);
  assert.equal(job.refusedInRow, 0);
  assert.equal(job.refusedPdfsInRow, 0);
});

test('a record refused once and then fetched does not take extra 403s off when its PDF link is refused', () => {
  const job = jobOf(['a']);
  // The record is refused once, then its retry works.
  FC.Job.throttled(job, { status: 403 }, 0, rnd, { type: 'record', index: 0 });
  FC.Job.recordSaved(job, 0, { status: 'saved', docId: 'd0' });
  assert.equal(job.items[0].refusals, 0);
  // Two 429s from the site, then the PDF link is refused until it fails.
  FC.Job.throttled(job, { status: 429 }, 0, rnd);
  FC.Job.throttled(job, { status: 429 }, 0, rnd);
  const before = job.throttles; // the record 403 plus the two 429s
  refuse(job, 'pdf', 0);
  assert.equal(job.items[0].pdf, 'failed');
  // Only the PDF link's own 403s come off: the earlier answers still count.
  assert.equal(job.throttles, before);
  assert.equal(job.items[0].pdfRefusals, 0);
});

test('record and PDF-link refusals are counted apart on one item', () => {
  const job = jobOf(['a']);
  FC.Job.throttled(job, { status: 403 }, 0, rnd, { type: 'record', index: 0 });
  job.items[0].state = 'saved';
  FC.Job.throttled(job, { status: 403 }, 0, rnd, { type: 'pdf', index: 0 });
  assert.equal(job.items[0].refusals, 1);
  assert.equal(job.items[0].pdfRefusals, 1);
});
