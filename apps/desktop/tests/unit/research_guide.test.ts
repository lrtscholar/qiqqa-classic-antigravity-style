import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DocRecord } from '../../src/bridge.ts';
import { createResearchProject, emptyBrief, type Evidence } from '../../src/research_project.ts';
import { reviewProject } from '../../src/research_brief_core.ts';
import { GOALS, projectSteps, type GuideGoal } from '../../src/research_guide_core.ts';

function project() {
  const p = createResearchProject('Attention and feedback', '', 'p');
  const doc = (id: string) => ({ id, title: id, citekey: id, tags: [], authors_display: '', venue: '' }) as DocRecord;
  return { p, docs: ['a', 'b'].map(doc) };
}

function entry(docId: string, stance: Evidence['stance'], checked = false, claim = 'Prediction'): Evidence {
  return { docId, title: docId, claim, id: 'e' + docId, kind: 'Note', text: 'Note', createdAt: '', interpretation: '', stance, checked };
}

test('a new library has useful steps without creating data or sending a user to unavailable actions', () => {
  const { p } = project();
  const snapshot = structuredClone(p);
  const view = reviewProject(p, [], 'lib');
  for (const [goal] of GOALS) {
    const steps = projectSteps(view, goal);
    assert.ok(steps.length >= 2);
    assert.ok(steps.some((s) => s.to === 'library'));
    assert.ok(!steps.some((s) => ['read', 'record', 'practice', 'map', 'topics', 'papers', 'unchecked'].includes(s.to)));
    assert.equal(new Set(steps.map((s) => s.to)).size, steps.length);
  }
  assert.deepEqual(p, snapshot);
});

test('suggestions distinguish sources, entries, contested claims and recall ratings', () => {
  const { p, docs } = project();
  p.paperIds = ['a', 'b', 'missing'];
  p.evidence = [entry('a', 'supports', true), entry('b', 'challenges')];
  p.brief = { ...emptyBrief(), context: 'Context', limits: '   ' };
  const view = reviewProject(p, docs, 'lib');
  const metric = (goal: GuideGoal, to: string) => projectSteps(view, goal).find((step) => step.to === to)?.metric;
  assert.equal(metric('read', 'papers'), '2 papers in project');
  assert.equal(metric('read', 'read'), '2 of 2 with evidence');
  assert.equal(metric('read', 'record'), '2 entries');
  assert.equal(metric('recall', 'practice'), '0 of 2 recalled');
  assert.equal(metric('decide', 'decision'), '1 of 5 answered');
  assert.equal(metric('decide', 'map'), '1 contested claim');
  assert.equal(metric('write', 'unchecked'), '1 to check');
  assert.ok(!projectSteps(view, 'write').some((s) => s.to === 'library'));
  assert.equal(p.brief.mode, 'research');
});

test('with no named claims the guide offers assignment before a claim map and adapts after a check', () => {
  const { p, docs } = project();
  p.evidence = [entry('a', 'context', false, '')];
  const steps = () => projectSteps(reviewProject(p, docs, 'lib'), 'compare').map((s) => s.to);
  assert.deepEqual(steps(), ['papers', 'unchecked', 'unassigned']);
  p.evidence[0].claim = 'Use case';
  p.evidence[0].checked = true;
  assert.deepEqual(steps(), ['papers', 'review', 'map']);
  p.evidence = [];
  assert.deepEqual(steps(), ['papers', 'record']);
});

test('completed checks leave one brief review per goal', () => {
  const { p, docs } = project();
  p.evidence = [entry('a', 'context', true), entry('b', 'supports', true)];
  for (const [goal] of GOALS) {
    const steps = projectSteps(reviewProject(p, docs, 'lib'), goal);
    assert.equal(new Set(steps.map((step) => step.to)).size, steps.length, goal);
    if (['write', 'decide', 'recall'].includes(goal)) {
      assert.equal(steps.filter((step) => step.to === 'review').length, 1);
    }
  }
});
