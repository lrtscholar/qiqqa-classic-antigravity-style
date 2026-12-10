import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  abbreviateJournal,
  cleanDoi,
  formatAbbreviationList,
  isCasingSignificant,
  normalizePageRange,
  parseAbbreviationList,
  splitProtected,
  toSentenceCaseProtected,
  toTitleCaseProtected,
} from '../../src/bib_lint_fixes_core.ts';
import { assignStableCitekeys, findCitekeyClashes, resolveCitekeyClashes } from '../../src/citekey_pattern.ts';

test('splitProtected keeps nested braces together', () => {
  assert.deepEqual(splitProtected('The {DNA {of}} Firms'), [
    { text: 'The ', protectedRun: false },
    { text: '{DNA {of}}', protectedRun: true },
    { text: ' Firms', protectedRun: false },
  ]);
  assert.deepEqual(splitProtected('Open {brace'), [{ text: 'Open {brace', protectedRun: false }]);
});

test('casing-significant words', () => {
  for (const w of ['CEO', 'CEOs', 'COVID-19', 'iPhone', 'ASReview', 'H2O', 'R&D', 'I', '(NASA),']) assert.ok(isCasingSignificant(w), w);
  for (const w of ['Trust', 'the', 'Self-Driving', 'A']) assert.ok(!isCasingSignificant(w), w);
});

test('sentence case keeps protected text, acronyms, the first word and the word after a colon', () => {
  assert.equal(
    toSentenceCaseProtected('The Effect of {Bayesian} Methods on CEO Hubris: A Study of iPhone Users in {New York}'),
    'The effect of {Bayesian} methods on CEO hubris: A study of iPhone users in {New York}'
  );
  assert.equal(toSentenceCaseProtected('Trust in German Firms', { keep: ['German'] }), 'Trust in German firms');
  assert.equal(toSentenceCaseProtected('A STUDY OF TRUST AND CONTROL'), 'A study of trust and control');
  assert.equal(toSentenceCaseProtected('{Absorptive} Capacity'), '{Absorptive} capacity');
});

test('title case capitalises major words and hyphenated parts but not minor words', () => {
  assert.equal(
    toTitleCaseProtected('the effect of trust on self-driving cars: a review of the {mRNA} literature in the EU'),
    'The Effect of Trust on Self-Driving Cars: A Review of the {mRNA} Literature in the EU'
  );
  assert.equal(toTitleCaseProtected('what firms are made of'), 'What Firms Are Made Of');
});

test('journal abbreviations come only from the user list', () => {
  const { entries, badLines } = parseAbbreviationList('# my list\nAcademy of Management Journal = Acad. Manag. J.\nbroken line\nThe Journal of Finance & Economics = J. Finance Econ.\n');
  assert.deepEqual(badLines, [3]);
  assert.equal(entries.length, 2);
  assert.equal(abbreviateJournal('academy of management journal', entries), 'Acad. Manag. J.');
  assert.equal(abbreviateJournal('Journal of Finance and Economics', entries), 'J. Finance Econ.');
  assert.equal(abbreviateJournal('Nature', entries), null);
  assert.equal(abbreviateJournal('Nature', []), null);
  assert.equal(formatAbbreviationList(entries).split('\n').length, 2);
});

test('page ranges get an en dash', () => {
  assert.equal(normalizePageRange('101-118'), '101–118');
  assert.equal(normalizePageRange('101 -- 118'), '101–118');
  assert.equal(normalizePageRange('S12—S19'), 'S12–S19');
  assert.equal(normalizePageRange('1-5, 7-9'), '1–5, 7–9');
  assert.equal(normalizePageRange('e0123'), 'e0123');
  assert.equal(normalizePageRange('101–118'), '101–118');
  assert.equal(normalizePageRange(''), '');
});

test('DOIs are cleaned or rejected', () => {
  assert.equal(cleanDoi('https://doi.org/10.1145/12345'), '10.1145/12345');
  assert.equal(cleanDoi('http://dx.doi.org/10.1145/12345.'), '10.1145/12345');
  assert.equal(cleanDoi('doi: 10.2307/2393553'), '10.2307/2393553');
  assert.equal(cleanDoi('DOI:10.1000/xyz;'), '10.1000/xyz');
  assert.equal(cleanDoi('https://doi.org/10.1002%2Fsmj.4250'), '10.1002/smj.4250');
  assert.equal(cleanDoi('10.1016/0006-2952(85)90001-2'), '10.1016/0006-2952(85)90001-2');
  assert.equal(cleanDoi('not a doi'), null);
  assert.equal(cleanDoi(''), null);
});

const f = (title: string) => ({ authors: 'Smith, Ann', year: 2020, title, venue: '' });

test('stable citekeys: pinned keys never change and new keys never take them', () => {
  const out = assignStableCitekeys(
    [
      { id: 'p', citekey: 'smith2020', pinned: true, fields: f('Other') },
      { id: 'a', citekey: 'old', pinned: false, fields: f('Trust') },
      { id: 'b', citekey: '', pinned: false, fields: f('Trust again') },
    ],
    ['smith2020a'],
    '[auth][year]'
  );
  assert.deepEqual(out.map((o) => [o.id, o.to, o.kept ?? '']), [
    ['p', 'smith2020', 'pinned'],
    ['a', 'smith2020b', ''],
    ['b', 'smith2020c', ''],
  ]);
  const again = assignStableCitekeys([{ id: 'a', citekey: 'smith2020b', pinned: false, fields: f('Trust') }], ['smith2020'], '[auth][year]');
  assert.deepEqual(again.map((o) => [o.to, o.kept]), [['smith2020b', 'unchanged']]);
  const missing = assignStableCitekeys([{ id: 'a', citekey: 'keep', pinned: false, fields: f('T') }], [], '[auth][year]', { onlyMissing: true });
  assert.equal(missing[0].to, 'keep');
});

test('citekey clashes keep the pinned holder and suffix the rest', () => {
  const docs = [
    { id: '1', citekey: 'lee2019', pinned: false },
    { id: '2', citekey: 'Lee2019', pinned: true },
    { id: '3', citekey: 'lee2019', pinned: false },
    { id: '4', citekey: 'lee2019a', pinned: false },
    { id: '5', citekey: 'x', pinned: true },
    { id: '6', citekey: 'x', pinned: true },
  ];
  assert.equal(findCitekeyClashes(docs).length, 2);
  const { renames, stuck } = resolveCitekeyClashes(docs);
  assert.deepEqual(renames, [
    { id: '1', from: 'lee2019', to: 'lee2019b' },
    { id: '3', from: 'lee2019', to: 'lee2019c' },
  ]);
  assert.deepEqual(stuck, ['x']);
});
