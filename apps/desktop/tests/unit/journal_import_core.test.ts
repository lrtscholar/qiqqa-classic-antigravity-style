import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeBatch, emptyOutcome, makeInFlightGuard, runInTurn, workKey, type JournalAddOutcome } from '../../src/main_journal_import_core';

const tick = () => new Promise((r) => setTimeout(r, 5));

test('a second add of the same article while the first runs answers busy and adds nothing', async () => {
  const guard = makeInFlightGuard();
  let adds = 0;
  const add = async () => {
    adds++;
    await tick();
    return 'added';
  };
  const key = workKey({ doi: ' 10.5465/AMR.2020.1 ', title: 'X' });
  assert.equal(key, 'doi:10.5465/amr.2020.1');
  assert.equal(workKey({ doi: '', title: ' Some Title ' }), 'title:some title');
  const [a, b] = await Promise.all([guard.run(key, add, () => 'busy'), guard.run(key, add, () => 'busy')]);
  assert.deepEqual([a, b], ['added', 'busy']);
  assert.equal(adds, 1);
  // Released afterwards, also when the add throws.
  assert.equal(guard.has(key), false);
  await assert.rejects(guard.run(key, async () => Promise.reject(new Error('boom')), () => 'busy'));
  assert.equal(guard.has(key), false);
  assert.equal(await guard.run(key, add, () => 'busy'), 'added');
});

test('batch adds run strictly one at a time, in order', async () => {
  let running = 0;
  let maxRunning = 0;
  const order: string[] = [];
  const progress: number[] = [];
  const out = await runInTurn(
    ['a', 'b', 'c'],
    async (w) => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      order.push(`start ${w}`);
      await tick();
      order.push(`end ${w}`);
      running--;
      return w.toUpperCase();
    },
    () => 'ERR',
    (i) => progress.push(i)
  );
  assert.equal(maxRunning, 1);
  assert.deepEqual(order, ['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  assert.deepEqual(progress, [0, 1, 2]);
  assert.deepEqual(out, ['A', 'B', 'C']);
});

test('the batch summary counts every outcome and gives the first PDF reason', () => {
  const o = (p: Partial<JournalAddOutcome>): JournalAddOutcome => ({ ...emptyOutcome(), ...p });
  const line = describeBatch([
    o({ added: true, pdf: 'attached' }),
    o({ added: true, pdf: 'failed', reason: 'the link gave a web page, not a PDF' }),
    o({ added: true }),
    o({ added: true, existed: true }),
    o({ busy: true }),
    o({ reason: 'the library is read-only' }),
  ]);
  assert.match(line, /^Added 3 articles to the library/);
  assert.match(line, /1 already there/);
  assert.match(line, /1 still being added by an earlier click/);
  assert.match(line, /1 could NOT be added \(the library is read-only\)/);
  assert.match(line, /open-access PDFs: 1 of 2 attached; 1 not attached \(first reason: the link gave a web page, not a PDF\), their links are kept/);
  assert.equal(describeBatch([o({ added: true })]), 'Added 1 article to the library.');
});

test('one failing item does not end the batch', async () => {
  const out = await runInTurn(
    ['a', 'b', 'c'],
    async (w) => {
      if (w === 'b') throw new Error('disk full');
      return w;
    },
    (w, err) => `${w}: ${(err as Error).message}`
  );
  assert.deepEqual(out, ['a', 'b: disk full', 'c']);
});

test('the summary says when records or PDFs were not saved in this browser', () => {
  const o = (p: Partial<JournalAddOutcome>): JournalAddOutcome => ({ ...emptyOutcome(), ...p });
  const line = describeBatch([
    o({ added: true, recordNotSaved: 'storage is full', pdf: 'not-saved', reason: 'storage is full' }),
    o({ added: true, pdf: 'failed', reason: 'a file was attached meanwhile; the open-access PDF was not attached' }),
    o({ added: true, pdf: 'attached' }),
  ]);
  assert.match(line, /Added 3 articles to the library; 1 of them NOT saved in this browser \(storage is full\); they will be gone when this tab closes/);
  assert.match(line, /open-access PDFs: 1 of 3 attached; 1 downloaded but NOT saved in this browser; 1 not attached \(first reason: a file was attached meanwhile/);
});
