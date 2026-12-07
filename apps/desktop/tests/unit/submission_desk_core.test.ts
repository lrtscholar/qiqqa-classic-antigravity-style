import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  analyzeWritingLog,
  backPlanMilestones,
  countWords,
  crossCheckCitations,
  extractInTextCitations,
  JOURNAL_PROFILES,
  readingToWritingNudge,
  recordWordCount,
  runComplianceCheck,
  splitManuscript,
} from '../../src/submission_desk_core.ts';

const MS = `# Relational Slack and Strategic Renewal

## Abstract
We theorize how relational slack shapes renewal. ${'word '.repeat(230)}

Keywords: slack; renewal; routines

## Introduction
Prior work (Smith, 2020; Lee & Park, 2019a) suggests renewal is costly. Garcia et al. (2021) disagree.
In our previous work we showed that slack matters (Doe, 2018). Contact jane.doe@uni.edu for data.
Code: https://github.com/janedoe/slack. This was funded by grant no. NSF-1234567.

## Acknowledgements
We thank the editor.

## References
Smith, J. (2020). Renewal. Academy of Management Review, 45, 1–20.

Lee, K., & Park, S. (2019a). Slack. Strategic Management Journal, 40, 3–9.

Unused, A. (2015). Never cited. Organization Science, 1, 1–2.
`;

test('splits title, abstract, keywords, body, references and acknowledgements', () => {
  const s = splitManuscript(MS);
  assert.equal(s.title, 'Relational Slack and Strategic Renewal');
  assert.deepEqual(s.keywords, ['slack', 'renewal', 'routines']);
  assert.equal(s.references.length, 3);
  assert.match(s.acknowledgements, /thank the editor/);
  assert.ok(countWords(s.abstract) > 190);
  assert.ok(!s.body.includes('Smith, J. (2020). Renewal.'));
});

test('extracts parenthetical and narrative author-year citations', () => {
  const c = extractInTextCitations('As (Smith, 2020; e.g., Lee & Park, 2019a) and Garcia et al. (2021, p. 3) argue; see also Brown (1999).');
  assert.deepEqual(Array.from(c.values()).map((x) => `${x.surname}${x.year}`).sort(), ['Brown1999', 'Garcia2021', 'Lee2019a', 'Smith2020']);
});

test('cross-check finds missing and uncited references', () => {
  const r = crossCheckCitations(splitManuscript(MS));
  assert.deepEqual(r.citedNotInReferences.map((c) => c.surname).sort(), ['Doe', 'Garcia']);
  assert.equal(r.referencesNotCited.length, 1);
  assert.match(r.referencesNotCited[0], /Unused/);
});

test('AMR compliance flags long abstract and every double-blind leak', () => {
  const amr = JOURNAL_PROFILES.find((p) => p.id === 'amr')!;
  const rep = runComplianceCheck(MS, amr, { authorNames: ['Jane Doe'], affiliations: ['Uni of Somewhere'] });
  assert.equal(rep.checks.find((c) => c.id === 'abstract')!.status, 'fail');
  const kinds = new Set(rep.anonymization.map((f) => f.kind));
  for (const k of ['self-citation', 'acknowledgement', 'contact', 'grant', 'identity-link']) assert.ok(kinds.has(k as never), k);
  assert.equal(rep.checks.find((c) => c.id === 'blind')!.status, 'fail');
  assert.ok(rep.score < 70);
});

test('a clean manuscript passes', () => {
  const clean = `# T\n\n## Abstract\nShort abstract here.\n\n## Body\nAs Smith (2020) argued.\n\n## References\nSmith, J. (2020). A. B, 1.\n`;
  const rep = runComplianceCheck(clean, JOURNAL_PROFILES.find((p) => p.id === 'amr')!, { authorNames: ['Jane Doe'], affiliations: [] });
  assert.equal(rep.anonymization.length, 0);
  assert.equal(rep.score, 100);
});

test('numbered citation gaps are reported for numeric journals', () => {
  const ms = `# T\n\n## Abstract\nA.\n\n## Main\nResults [1], [2-3] and [5].\n\n## References\n[1] A\n[2] B\n[3] C\n[4] D\n[5] E\n`;
  const rep = runComplianceCheck(ms, JOURNAL_PROFILES.find((p) => p.id === 'nature')!, { authorNames: [], affiliations: [] });
  assert.deepEqual(rep.citations.numericGaps, [4]);
});

test('milestones back-plan from the deadline in order and end on it', () => {
  const plan = backPlanMilestones('2026-12-07', '2027-03-01');
  assert.equal(plan[plan.length - 1].due, '2027-03-01');
  for (let i = 1; i < plan.length; i++) assert.ok(plan[i].due >= plan[i - 1].due);
});

test('writing analytics compute net words, streaks and projection', () => {
  let log: { date: string; manuscriptId: string; words: number }[] = [];
  const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05', '2026-12-06', '2026-12-07'];
  let w = 1000;
  for (const d of days) {
    w += 300;
    log = recordWordCount(log, { date: d, manuscriptId: 'm1', words: w });
  }
  log = recordWordCount(log, { date: '2026-12-07', manuscriptId: 'm1', words: w + 100 });
  const a = analyzeWritingLog(log, '2026-12-07', 5000);
  assert.equal(a.currentStreak, 3);
  assert.equal(a.longestStreak, 3);
  assert.equal(a.netWordsByDay.find((d) => d.date === '2026-12-07')!.words, 400);
  assert.ok(a.avgDailyVelocity7 > 0);
  assert.ok(a.projectedFinishDate && a.projectedFinishDate > '2026-12-07');
});

test('reading-to-writing nudges', () => {
  assert.match(readingToWritingNudge(10, 200).message, /reading far more/);
  assert.match(readingToWritingNudge(3, 1500).message, /balance/);
});

test('word count matches Writer Pro: [@citekey] groups and math are not words', () => {
  assert.equal(countWords('Results hold [@ye2022stochastic; @ahrens2022] here.'), 3);
  assert.equal(countWords('We estimate $\\beta$ via $$y = X\\beta + e$$ now.'), 6);
});

test('an uncited, reference-free draft is "not checked", never a false pass', () => {
  const amr = JOURNAL_PROFILES.find((p) => p.id === 'amr')!;
  const rep = runComplianceCheck('# T\n\n## Abstract\nShort.\n\n## Intro\nPlain prose only.', amr, { authorNames: ['Jane Doe'], affiliations: [] });
  const cites = rep.checks.find((c) => c.id === 'cites')!;
  assert.equal(cites.status, 'info');
  assert.equal(rep.checks.some((c) => c.id === 'uncited'), false);
});

test('pandoc @citekeys are verified against the library', () => {
  const amr = JOURNAL_PROFILES.find((p) => p.id === 'amr')!;
  const text = '# T\n\n## Abstract\nShort.\n\n## Intro\nAs shown [@known2020; @ghost2021].';
  const rep = runComplianceCheck(text, amr, { authorNames: ['Jane Doe'], affiliations: [] }, new Set(['known2020']));
  const ck = rep.checks.find((c) => c.id === 'citekeys')!;
  assert.equal(ck.status, 'fail');
  assert.match(ck.detail, /@ghost2021/);
  const ok = runComplianceCheck(text, amr, { authorNames: ['Jane Doe'], affiliations: [] }, new Set(['known2020', 'ghost2021']));
  assert.equal(ok.checks.find((c) => c.id === 'citekeys')!.status, 'pass');
});

test('anonymization without author names is a warning, not a pass', () => {
  const amr = JOURNAL_PROFILES.find((p) => p.id === 'amr')!;
  const rep = runComplianceCheck('# T\n\n## Abstract\nShort.\n\n## Intro\nProse.', amr, { authorNames: [], affiliations: [] });
  assert.equal(rep.checks.find((c) => c.id === 'blind')!.status, 'warn');
});
