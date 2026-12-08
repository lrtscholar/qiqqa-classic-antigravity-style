import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assessJournalFit,
  assessReferenceHealth,
  classifyReference,
  firstSurname,
  matchJournal,
  normalizeDoi,
  shareLabel,
  type FitJournal,
  type PanelDoc,
} from '../../src/submission_desk_panels.ts';

const doc = (p: Partial<PanelDoc> & { id: string; citekey: string }): PanelDoc => ({
  doc_kind: 'pdf',
  title: `Title ${p.id}`,
  authors_display: 'Smith, Jane',
  year: 2020,
  venue: 'Academy of Management Review',
  doi: `10.1/${p.id}`,
  ...p,
});

const JOURNALS: FitJournal[] = [
  { title: 'Academy of Management Review', shortTitle: 'AMR', fieldId: 'abdc_mgmt', rank: 'ABDC A*' },
  { title: 'Strategic Management Journal', shortTitle: 'SMJ', fieldId: 'abdc_mgmt', rank: 'ABDC A*' },
  { title: 'The Journal of Finance', shortTitle: 'J. Finance', fieldId: 'abdc_fin', rank: 'ABDC A*' },
  { title: 'Nature', shortTitle: 'Nature', fieldId: 'nature_science', rank: 'Nature/Science' },
];

test('normalizeDoi strips resolver prefixes and case', () => {
  assert.equal(normalizeDoi('https://doi.org/10.1145/ABC'), '10.1145/abc');
  assert.equal(normalizeDoi('doi: 10.1/X'), '10.1/x');
  assert.equal(normalizeDoi(null), '');
});

test('firstSurname reads "Surname, Given" and "Given Surname" lists', () => {
  assert.equal(firstSurname('Ye, Jarrett; Su, Jingyong'), 'Ye');
  assert.equal(firstSurname('Edward R. Tufte'), 'Tufte');
  assert.equal(firstSurname(''), '');
});

test('classifyReference flags each missing field, reference-only records and duplicate DOIs', () => {
  const a = doc({ id: 'a', citekey: 'a2020', doi: '10.9/dup' });
  const b = doc({ id: 'b', citekey: 'b2020', doi: 'https://doi.org/10.9/DUP' });
  const bare = doc({ id: 'c', citekey: 'c', doi: null, year: null, venue: ' ', doc_kind: 'vanilla' });
  const byDoi = new Map([['10.9/dup', [a, b]]]);
  assert.deepEqual(classifyReference(a, byDoi), { doc: a, problems: ['duplicate_doi'], duplicates: ['b2020'] });
  assert.deepEqual(classifyReference(bare, byDoi).problems, ['no_doi', 'no_year', 'no_venue', 'no_full_text']);
  assert.deepEqual(classifyReference(doc({ id: 'd', citekey: 'd' }), byDoi).problems, []);
});

test('assessReferenceHealth resolves @citekeys and author–year citations against the library', () => {
  const docs = [
    doc({ id: '1', citekey: 'smith2020', authors_display: 'Smith, Jane', year: 2020 }),
    doc({ id: '2', citekey: 'lee2010', authors_display: 'Lee, Min', year: 2010, doi: null }),
    doc({ id: '3', citekey: 'park2024', authors_display: 'Park, Ana', year: 2024, doc_kind: 'vanilla' }),
    doc({ id: '4', citekey: 'unused', authors_display: 'Other, X', year: 2001 }),
  ];
  const ms = '# T\n\n## Introduction\nAs shown [@smith2020; @ghost2019], and (Lee, 2010) and Park (2024) and (Nobody, 1999).';
  const h = assessReferenceHealth(ms, docs, 2026);
  assert.equal(h.citedCount, 5);
  assert.deepEqual(h.resolved.map((d) => d.citekey).sort(), ['lee2010', 'park2024', 'smith2020']);
  assert.deepEqual(h.unknownCitekeys, ['ghost2019']);
  assert.deepEqual(h.unmatchedAuthorYear, ['Nobody (1999)']);
  assert.deepEqual(h.rows.map((r) => [r.doc.citekey, r.problems]), [
    ['lee2010', ['no_doi']],
    ['park2024', ['no_full_text']],
  ]);
  assert.equal(h.datedCount, 3);
  assert.equal(h.recentCount, 1); // only 2024 is within 2022–2026
});

test('assessReferenceHealth is empty for an empty manuscript or library', () => {
  const empty = assessReferenceHealth('', [], 2026);
  assert.equal(empty.citedCount, 0);
  assert.deepEqual(empty.resolved, []);
  const none = assessReferenceHealth('# Title\n\nText citing [@xkey].', [], 2026);
  assert.deepEqual(none.unknownCitekeys, ['xkey']);
  assert.deepEqual(none.rows, []);
});

test('matchJournal ignores case, punctuation, a leading "The" and parentheses', () => {
  assert.equal(matchJournal('academy of management review', JOURNALS)?.shortTitle, 'AMR');
  assert.equal(matchJournal('Journal of Finance', JOURNALS)?.shortTitle, 'J. Finance');
  assert.equal(matchJournal('Nature (Article)', JOURNALS)?.title, 'Nature');
  assert.equal(matchJournal('SMJ', JOURNALS)?.title, 'Strategic Management Journal');
  assert.equal(matchJournal('Nature Machine Intelligence', JOURNALS), null);
  assert.equal(matchJournal('', JOURNALS), null);
});

test('assessJournalFit counts the target journal, its field and tiers among cited records', () => {
  const cited = [
    doc({ id: '1', citekey: 'a', venue: 'Academy of Management Review' }),
    doc({ id: '2', citekey: 'b', venue: 'Strategic Management Journal' }),
    doc({ id: '3', citekey: 'c', venue: 'Journal of Finance' }),
    doc({ id: '4', citekey: 'd', venue: 'Self-published' }),
  ];
  const fit = assessJournalFit('Academy of Management Review', cited, JOURNALS);
  assert.equal(fit.target?.shortTitle, 'AMR');
  assert.equal(fit.citedCount, 4);
  assert.equal(fit.sameJournal, 1);
  assert.equal(fit.sameField, 2);
  assert.deepEqual(fit.byRank, { 'ABDC A*': 3 });
  const custom = assessJournalFit('Custom limits', cited, JOURNALS);
  assert.equal(custom.target, null);
  assert.equal(custom.sameJournal, 0);
  assert.equal(custom.sameField, 0);
});

test('shareLabel never divides by zero', () => {
  assert.equal(shareLabel(1, 4), '1 of 4 (25%)');
  assert.equal(shareLabel(0, 0), '0 of 0');
});
