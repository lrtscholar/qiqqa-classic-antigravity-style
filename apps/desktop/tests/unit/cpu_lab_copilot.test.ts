import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { formatDocCitation } from '../../src/cpu_lab_related_work';
import { critiqueManuscriptReviewer2 } from '../../src/cpu_lab_reviewer2';

const doc = (over: Partial<DocRecord>): DocRecord =>
  ({ id: 'd', title: 'T', citekey: 'kim2009', authors_display: 'Kim, Peter', year: 2009, ...over }) as DocRecord;

test('formatDocCitation renders APA, Pandoc and LaTeX forms', () => {
  // Known quirks kept by this refactor: "Kim, Peter" reads as several authors (any comma), and
  // "Peter Kim" yields "Peter" as the surname. A bare surname is the case that renders correctly.
  const single = doc({ authors_display: 'Kim' });
  const multi = doc({ authors_display: 'Kim, P and Dirks, K' });
  assert.equal(formatDocCitation(single, 'apa'), '(Kim, 2009)');
  assert.equal(formatDocCitation(multi, 'apa', true), 'Kim et al. (2009)');
  assert.equal(formatDocCitation(single, 'author_year'), '[@kim2009]');
  assert.equal(formatDocCitation(multi, 'latex', true), 'Kim et al.~\\cite{kim2009}');
  assert.equal(formatDocCitation(doc({ authors_display: 'Kim', year: undefined as unknown as number }), 'apa'), '(Kim, n.d.)');
});

test('critiqueManuscriptReviewer2 asks for text when the draft is empty', () => {
  const r = critiqueManuscriptReviewer2('   ', 'abstract', [], 256);
  assert.equal(r.overallScore, 0);
  assert.deepEqual(r.axes, []);
});

test('critiqueManuscriptReviewer2 flags boosters, unguarded causal claims and undefined acronyms', () => {
  const draft =
    'Our method clearly proves that XYZ eliminates bias. It dramatically outperforms every baseline. ' +
    'The results are undoubtedly revolutionary for all teams.';
  const r = critiqueManuscriptReviewer2(draft, 'abstract', [], 256);
  assert.ok(r.boosterCount >= 4, `boosters: ${r.boosterCount}`);
  assert.equal(r.hedgeCount, 0);
  assert.ok(r.causalWarnings.some((s) => s.includes('eliminates')));
  assert.ok(r.undefinedAcronyms.includes('XYZ'));
  assert.ok(r.overallScore > 0 && r.overallScore <= 100);
});

test('critiqueManuscriptReviewer2 accepts acronyms defined in the text', () => {
  const draft = 'We study Psychological Contract Breach (PCB) in teams. PCB may plausibly reduce voice in this sample.';
  const r = critiqueManuscriptReviewer2(draft, 'introduction', [], 256);
  assert.ok(!r.undefinedAcronyms.includes('PCB'));
  assert.ok(r.hedgeCount >= 2);
});
