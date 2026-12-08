import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  citingSentences,
  classifyCitationSentence,
  describeSuggestion,
  firstAuthorFamily,
  relationForIntent,
  splitSentences,
  suggestCitationIntent,
} from '../../src/citation_intent';

const intent = (s: string) => classifyCitationSentence(s).intent;

test('cue phrases in real-looking citing sentences', () => {
  const supporting = [
    'Consistent with Kim et al. (2009), we find that apologies repair trust more effectively after competence violations.',
    'This pattern is in line with prior work on absorptive capacity (Cohen & Levinthal, 1990).',
    'Our results corroborate the moderating role of status reported by Podolny (1993).',
    'Study 2 replicated the core effect documented in Ferrin, Kim, Cooper, and Dirks (2007) with a field sample.',
    'These estimates lend support to the attention-based view (Ocasio, 1997).',
  ];
  const contrasting = [
    'Contrary to Kim et al. (2009), denial was no less effective than apology in our setting.',
    'In contrast to Barney (1991), we argue that inimitability alone does not sustain advantage.',
    'Unlike Levinthal and March (1993), we observe no myopia in exploration when slack is high.',
    'We fail to replicate the priming effect reported by Bargh, Chen, and Burrows (1996).',
    'Our findings are not consistent with the predictions of Jensen and Meckling (1976).',
    'This result is inconsistent with Hambrick and Mason (1984).',
    'Recent evidence calls into question the generality of Staw (1976).',
    'The data do not support the curvilinear relationship proposed by Pierce and Aguinis (2013).',
  ];
  const mentioning = [
    'Trust repair has been studied extensively (e.g., Kim et al., 2009; Dirks et al., 2009).',
    'We follow Eisenhardt (1989) in selecting cases through theoretical sampling.',
    'Absorptive capacity was first defined by Cohen and Levinthal (1990).',
  ];
  for (const s of supporting) assert.equal(intent(s), 'supporting', s);
  for (const s of contrasting) assert.equal(intent(s), 'contrasting', s);
  for (const s of mentioning) assert.equal(intent(s), 'mentioning', s);
  assert.deepEqual(classifyCitationSentence(contrasting[0]).cues, ['contrary to']);
});

test('sentences split on full stops but not inside "et al." or "e.g."', () => {
  const text = 'Prior work (e.g., Kim et al., 2009) studied apologies. Unlike Kim et al.\n(2009), we study denials.';
  assert.deepEqual(splitSentences(text), ['Prior work (e.g., Kim et al., 2009) studied apologies.', 'Unlike Kim et al. (2009), we study denials.']);
  assert.equal(splitSentences('Consis-\ntent with Barney (1991), firms differ in resources.')[0], 'Consistent with Barney (1991), firms differ in resources.');
});

test('citing sentences are found by the first author and the year, in the forms papers use', () => {
  const cited = { authors: 'Kim, Peter H.; Dirks, Kurt T.; Cooper, Cecily D.', year: 2009 };
  assert.equal(firstAuthorFamily(cited.authors), 'Kim');
  assert.equal(firstAuthorFamily('Gerard George and Ajay Haas'), 'George');
  assert.equal(firstAuthorFamily('Müller, Jana'), 'Muller');
  const text = [
    'Apologies are central to trust repair (Kim, Dirks, & Cooper, 2009).',
    'Kim et al. (2009a) proposed a bilateral model.',
    'Kim and Dirks (2011) extended this to groups.',
    'An unrelated sentence mentions 2009 and nothing else.',
  ].join(' ');
  assert.deepEqual(citingSentences(text, cited), [
    'Apologies are central to trust repair (Kim, Dirks, & Cooper, 2009).',
    'Kim et al. (2009a) proposed a bilateral model.',
  ]);
  assert.equal(citingSentences('As Müller (2018) shows, firms adapt.', { authors: 'Muller, J.', year: 2018 }).length, 1);
  assert.equal(citingSentences('As van den Berg (2015) shows, firms adapt.', { authors: 'van den Berg, A.', year: 2015 }).length, 1);
  assert.deepEqual(citingSentences(text, { authors: '', year: 2009 }), []);
});

test('the suggestion weighs every citing sentence and says it is a guess', () => {
  const cited = { authors: 'Barney, Jay', year: 1991 };
  const pdf = [
    'Resource heterogeneity underpins advantage (Barney, 1991).',
    'In contrast to Barney (1991), we show that imitable resources can sustain advantage.',
    'Our model is at odds with the inimitability condition in Barney (1991).',
    'Consistent with Barney (1991), valuable resources raise performance.',
  ].join(' ');
  const s = suggestCitationIntent(pdf, cited)!;
  assert.equal(s.intent, 'contrasting');
  assert.equal(s.sentences, 4);
  assert.equal(s.contrasting, 2);
  assert.equal(s.supporting, 1);
  assert.match(s.evidence, /In contrast to Barney/);
  assert.equal(relationForIntent(s.intent), 'contrasts');
  assert.match(describeSuggestion(s), /^Suggested: contrasting .*A guess from wording; check the sentence/);

  const mixed = suggestCitationIntent('Consistent with Barney (1991), X. Contrary to Barney (1991), Y.', cited)!;
  assert.equal(mixed.intent, 'mentioning');
  assert.ok(mixed.mixed);
  assert.match(describeSuggestion(mixed), /point both ways/);

  // Numbered citations ("[12]") or no mention at all: no suggestion rather than a made-up one.
  assert.equal(suggestCitationIntent('Consistent with [12], valuable resources raise performance.', cited), null);
});
