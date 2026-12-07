import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runPoolCore } from '../../src/academic_office_and_stats_lab';
import { computeFsrs6PreviewAllRatings, fsrs6OptimalIntervalDays, fsrs6Retrievability } from '../../src/fsrs6_core';

const close = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≉ ${b}`);

// Reference values computed independently in Python from the DerSimonian & Laird (1986) formulas.
const studies = [0.1, 0.3, 0.5, 0.7].map((yi, i) => ({ id: `s${i}`, label: `S${i}`, subgroup: '', yi, sei: [0.1, 0.2, 0.15, 0.25][i] }));

test('DerSimonian–Laird random-effects pooling matches an independent calculation', () => {
  const r = runPoolCore(studies, 'random_dl', 0);
  close(r.qStat, 8.218094667465547);
  close(r.tau2, 0.044938080495356025);
  close(r.pooled, 0.3563334037053449);
  close(r.sePooled, 0.1359422405141854);
  close(r.i2Pct, 63.49518810148731);
  close(r.studies.reduce((a, s) => a + s.weightPct, 0), 100);
});

test('Fixed-effect pooling uses inverse-variance weights only', () => {
  const r = runPoolCore(studies, 'fixed_iv', 0);
  close(r.pooled, 0.27459556620730974);
});

test('Homogeneous studies give tau² = 0 and I² = 0', () => {
  const same = studies.map((s) => ({ ...s, yi: 0.4 }));
  const r = runPoolCore(same, 'random_dl', 0);
  assert.equal(r.tau2, 0);
  assert.equal(r.i2Pct, 0);
  close(r.pooled, 0.4);
});

test('FSRS-6: retrievability is 90% when elapsed time equals stability', () => {
  close(fsrs6Retrievability(10, 10), 0.9, 1e-9);
  close(fsrs6Retrievability(0, 10), 1, 1e-9);
  assert.ok(fsrs6Retrievability(30, 10) < fsrs6Retrievability(20, 10));
});

test('FSRS-6: the optimal interval at 90% desired retention equals stability', () => {
  assert.equal(fsrs6OptimalIntervalDays(12, 0.9), 12);
  assert.ok(fsrs6OptimalIntervalDays(12, 0.95) < 12);
  assert.ok(fsrs6OptimalIntervalDays(12, 0.8) > 12);
});

test('FSRS-6 schedule: a new card uses the initial stabilities; ratings order the intervals', () => {
  const fresh = computeFsrs6PreviewAllRatings({ reps: 0, stability: 0 }, undefined, 0.9);
  close(fresh[3].nextStability, 2.31, 0.01); // w2 = 2.3065
  assert.ok(fresh[1].intervalDays < 1, 'Again is relearned the same day');
  const seen = computeFsrs6PreviewAllRatings({ reps: 3, stability: 10, difficulty: 5, lapses: 0 }, { lastReviewMs: Date.now() - 10 * 86_400_000 }, 0.9);
  assert.ok(seen[2].intervalDays < seen[3].intervalDays && seen[3].intervalDays < seen[4].intervalDays);
  assert.ok(seen[1].nextStability < 10, 'a lapse lowers stability');
  assert.equal(seen[1].nextLapses, 1);
});
