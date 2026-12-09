// Evidence-span location for "jump to the evidence" and the Elicit-style matrix column fill.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillColumnFromSources, parseColumnFillReply, rankSentences } from '../../src/matrix_column_fill';
import { locateEvidenceSpan, normalizeForMatch } from '../../src/reader_evidence';

const page =
  'Introduction  We study trust repair after integrity violations. Our sample com- prises 412 employees in Ger- many. ' +
  'Results show that apologies were more effective than denials when the violation concerned competence.';

test('exact quotes are found despite line-break hyphens, ligatures and spacing', () => {
  const span = locateEvidenceSpan(page, 'Our sample comprises 412 employees in Germany.');
  assert.ok(span);
  assert.equal(span?.kind, 'exact');
  assert.match(page.slice(span!.start, span!.end), /^Our sample com- prises 412 employees in Ger- many/);
  assert.equal(normalizeForMatch('eﬃcient').text, 'efficient');
});

test('slightly different wording gives an approximate span, unrelated text gives none', () => {
  const span = locateEvidenceSpan(page, 'Results show that apologies were clearly more effective than denials when the violation concerned competence.');
  assert.ok(span);
  assert.equal(span?.kind, 'approximate');
  assert.match(page.slice(span!.start, span!.end), /^Results show that apologies.*competence$/);
  assert.equal(locateEvidenceSpan(page, 'Birds migrate south in the winter months every year.'), null);
  assert.equal(locateEvidenceSpan(page, 'rust repair'), null, 'matches whole words only');
  assert.equal(locateEvidenceSpan(page, 'trust repair before'), null, 'fewer than four words never produce a guessed mark');
  assert.equal(
    locateEvidenceSpan('the results of the study were', 'in all of the results of the other countries we saw'),
    null,
    'a partial run needs two content words'
  );
});

test('a quote only partly on the page marks the matching run', () => {
  const span = locateEvidenceSpan(page, 'We study trust repair after integrity violations across twelve different national cultures.');
  assert.ok(span);
  assert.notEqual(span?.kind, 'exact');
  assert.match(page.slice(span!.start, span!.end), /trust repair after integrity violations/);
});

const sources = [
  { text: 'We study trust repair. The sample comprises 412 employees in Germany.', page: 1, kind: 'abstract' },
  { text: 'Apologies outperformed denials.', page: 6, kind: 'highlight p. 6' },
];

test('custom column fill picks the sentence answering the question and keeps its page', () => {
  const r = fillColumnFromSources('Which country is the sample of employees from?', sources);
  assert.ok(r);
  assert.equal(r?.value, 'The sample comprises 412 employees in Germany.');
  assert.equal(r?.page, 1);
  assert.equal(r?.sourceKind, 'abstract');
  assert.equal(fillColumnFromSources('What is the funding agency budget?', sources), null);
  assert.equal(rankSentences('', sources).length, 0);
});

test('local-model fills are kept only with a quote found in the paper', () => {
  const good = parseColumnFillReply('ANSWER: Germany\nQUOTE: "The sample comprises 412 employees in Germany."', sources);
  assert.equal(good.kind, 'answer');
  if (good.kind === 'answer') {
    assert.equal(good.result.value, 'Germany');
    assert.equal(good.result.page, 1);
  }
  assert.equal(parseColumnFillReply('NOT FOUND', sources).kind, 'not_found');
  const made = parseColumnFillReply('ANSWER: France\nQUOTE: The sample comes from France.', sources);
  assert.equal(made.kind, 'unverified');
  assert.equal(parseColumnFillReply('ANSWER: Germany\nQUOTE: in Germany', sources).kind, 'unverified', 'a fragment is not a supporting sentence');
  assert.equal(
    parseColumnFillReply('ANSWER: Apologies help\nQUOTE: The sample comprises 412 employees in Germany.', sources).kind,
    'unverified',
    'a real sentence that shares no word with the answer does not back it'
  );
});
