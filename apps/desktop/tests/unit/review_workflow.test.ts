import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ScreeningDoc } from '../../src/bridge';
import { syncPrismaFromScreening } from '../../src/office_prisma';
import type { PrismaCounts } from '../../src/office_types';
import {
  conflictsIn,
  dualAgreement,
  emptyWorkflow,
  extractionCsv,
  extractionEffectPapers,
  extractionProblem,
  fullTextTally,
  parseWorkflow,
  queueFor,
  reviewSummaryExtras,
  voteOutcome,
  type ReviewVote,
} from '../../src/review_workflow';
import { summarizeScreening } from '../../src/screening_core';

const doc = (id: string, decision: ScreeningDoc['decision'], score = 0.5): ScreeningDoc => ({
  id, title: `T${id}`, authors: 'Lee, A.; Kim, B.', year: 2021, venue: 'V', abstract_text: '', score, decision,
});
const v = (decision: 1 | -1 | 2, reason = ''): ReviewVote => ({ decision, reason, at: 1 });

test('two votes: wait, agree (reasons merged) or conflict', () => {
  assert.deepEqual(voteOutcome([v(1), null]), { kind: 'waiting' });
  assert.deepEqual(voteOutcome([v(-1, 'Wrong population'), v(-1, 'Wrong setting')]), { kind: 'agree', decision: -1, reason: 'Wrong population; Wrong setting' });
  assert.deepEqual(voteOutcome([v(1), v(-1)]), { kind: 'conflict' });
});

test('each reviewer has their own queue; conflicts list only undecided disagreements', () => {
  const w = emptyWorkflow();
  w.dual.on = true;
  const pool = [doc('a', 0, 0.9), doc('b', 0, 0.8), doc('c', 1, 0.7)];
  w.votes.a = [v(1), null];
  w.votes.b = [v(1), v(-1)];
  w.votes.d = [null, null];
  pool.push(doc('d', 0, 0.95));
  assert.deepEqual(queueFor(w, pool).map((d) => d.id), ['d']);
  w.dual.active = 1;
  assert.deepEqual(queueFor(w, pool).map((d) => d.id), ['d', 'a']);
  assert.deepEqual(conflictsIn(w, pool).map((d) => d.id), ['b']);
});

test("Cohen's kappa comes from the votes", () => {
  const w = emptyWorkflow();
  // 2×2: a=20 both include, b=5, c=10, d=15 → po = .70, pe = .25·.6… computed by hand: κ = 0.4
  let i = 0;
  const add = (n: number, x: 1 | -1, y: 1 | -1) => {
    for (let k = 0; k < n; k++) w.votes[`r${i++}`] = [v(x), v(y)];
  };
  add(20, 1, 1);
  add(5, 1, -1);
  add(10, -1, 1);
  add(15, -1, -1);
  const ag = dualAgreement(w);
  assert.deepEqual([ag.n, ag.agree, ag.a, ag.b, ag.c, ag.d], [50, 35, 20, 5, 10, 15]);
  // po = 0.7; pe = 0.5·0.6 + 0.5·0.4 = 0.5; κ = 0.4
  assert.ok(Math.abs((ag.kappa ?? 0) - 0.4) < 1e-12);
  assert.equal(dualAgreement(emptyWorkflow()).kappa, null);
});

test('full-text stage feeds the PRISMA boxes', () => {
  const w = emptyWorkflow();
  const pool = [doc('a', 1), doc('b', 1), doc('c', 1), doc('d', 1), doc('e', -1)];
  w.fullText.a = { status: 'include', reason: '', note: '' };
  w.fullText.b = { status: 'exclude', reason: 'Wrong outcomes', note: '' };
  w.fullText.c = { status: 'not_retrieved', reason: '', note: '' };
  const t = fullTextTally(w, pool);
  assert.deepEqual([t.sought, t.notRetrieved, t.assessed, t.included, t.excluded, t.pending], [4, 1, 2, 1, 1, 1]);
  assert.deepEqual(t.reasons, [{ reason: 'Wrong outcomes', count: 1 }]);
  const sum = { ...summarizeScreening(pool), ...reviewSummaryExtras(pool, w) };
  const pr: PrismaCounts = { dbCount: 5, regCount: 0, otherSourceCount: 0, dupRemoved: 0, autoRemoved: 0, otherPreRemoved: 0, screenExcluded: 0, notRetrieved: 0, exclusionReasons: [], studiesIncluded: 0, reportsIncluded: 0 };
  const msg = syncPrismaFromScreening(pr, sum);
  assert.equal(pr.notRetrieved, 1);
  assert.deepEqual(pr.exclusionReasons, [{ reason: 'Wrong outcomes', count: 1 }]);
  assert.equal(pr.studiesIncluded, 1);
  assert.match(msg, /1 included record still needs a full-text decision/);
});

test('extraction: CSV, value checks, effect sizes for the meta-analysis', () => {
  const w = emptyWorkflow();
  const pool = [doc('a', 1), doc('b', 1)];
  w.fullText.a = { status: 'include', reason: '', note: '' };
  w.form = [
    { id: 'f1', label: 'Country', kind: 'choice', choices: ['US', 'UK'] },
    { id: 'f2', label: 'N', kind: 'number', choices: [] },
    { id: 'f3', label: 'Effect', kind: 'effect', choices: [] },
  ];
  w.extraction.a = { f1: 'UK', f2: '120', f3: 'g = 0.40, SE = 0.10' };
  assert.equal(extractionCsv(w, [pool[0]]), '"id","title","year","Country","N","Effect"\n"a","Ta","2021","UK","120","g = 0.40, SE = 0.10"');
  assert.match(extractionProblem(w.form[1], 'many') ?? '', /needs a number/);
  assert.match(extractionProblem(w.form[0], 'FR') ?? '', /one of/);
  assert.equal(extractionProblem(w.form[1], ''), null);
  const papers = extractionEffectPapers(pool, w);
  assert.deepEqual(papers, [{ docId: 'a', label: 'Lee et al.', year: 2021, cells: [{ column: 'Extraction · Effect', text: 'g = 0.40, SE = 0.10' }] }]);
});

test('stored workflow is validated, junk falls back', () => {
  assert.equal(parseWorkflow('x'), null);
  const w = parseWorkflow({ dual: { on: true, reviewers: ['Ana'], active: 1 }, votes: { a: [{ decision: 7 }, { decision: 1, reason: 'r' }] }, fullText: { a: { status: 'bogus' } }, stage: 'extract' });
  assert.ok(w);
  assert.deepEqual(w.dual, { on: true, reviewers: ['Ana', 'Reviewer 2'], active: 1, blind: true });
  assert.deepEqual(w.votes.a, [null, { decision: 1, reason: 'r', at: 0 }]);
  assert.deepEqual(w.fullText, {});
  assert.equal(w.stage, 'extract');
});
