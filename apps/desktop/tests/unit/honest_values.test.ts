import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastSevenDaysActivity } from '../../src/weekly_activity';
import { extractFirstSurname } from '../../src/cpu_lab_extractors';
import { formatDocCitation } from '../../src/cpu_lab_copilot';
import { hexToRgba } from '../../src/html_util';
import type { DocRecord } from '../../src/bridge';

test('weekly activity shows only recorded points, oldest day first', () => {
  const now = new Date(2026, 11, 8, 15, 0); // Tue 8 Dec 2026, local time
  const week = lastSevenDaysActivity({ '2026-12-08': 3, '2026-12-02': 1, '2026-11-30': 9 }, now);
  assert.deepEqual(
    week.map((w) => [w.day, w.ymd, w.value]),
    [
      ['Wed', '2026-12-02', 1],
      ['Thu', '2026-12-03', 0],
      ['Fri', '2026-12-04', 0],
      ['Sat', '2026-12-05', 0],
      ['Sun', '2026-12-06', 0],
      ['Mon', '2026-12-07', 0],
      ['Tue', '2026-12-08', 3],
    ]
  );
  assert.ok(lastSevenDaysActivity({}, now).every((w) => w.value === 0));
});

test('hexToRgba keeps zero channels', () => {
  assert.equal(hexToRgba('#ff8000', 0.5), 'rgba(255, 128, 0, 0.5)');
  assert.equal(hexToRgba('#000000', 1), 'rgba(0, 0, 0, 1)');
  assert.equal(hexToRgba('not-a-colour', 0.2), 'rgba(56, 189, 248, 0.2)');
});

test('first surname handles inverted, natural and Vancouver name orders', () => {
  assert.equal(extractFirstSurname('Kim, Peter'), 'kim');
  assert.equal(extractFirstSurname('Peter Kim'), 'kim');
  assert.equal(extractFirstSurname('Peter Kim and Ann Lee'), 'kim');
  assert.equal(extractFirstSurname('Cohen, W. M., & Levinthal, D. A.'), 'cohen');
  assert.equal(extractFirstSurname('Smith J, Jones K, Lee M'), 'smith');
  assert.equal(extractFirstSurname('Teece et al.'), 'teece');
  assert.equal(extractFirstSurname(''), '');
});

function doc(authors_display: string): DocRecord {
  return { id: 'd1', citekey: 'kim2020x', authors_display, year: 2020 } as DocRecord;
}

test('CPU lab citations count authors instead of treating a comma as "et al."', () => {
  assert.equal(formatDocCitation(doc('Kim, Peter'), 'apa'), '(Kim, 2020)');
  assert.equal(formatDocCitation(doc('Peter Kim'), 'apa', true), 'Kim (2020)');
  assert.equal(formatDocCitation(doc('Kim, Peter; Lee, Ann'), 'apa'), '(Kim & Lee, 2020)');
  assert.equal(formatDocCitation(doc('Kim, P.; Lee, A.; Park, J.'), 'apa'), '(Kim et al., 2020)');
  assert.equal(formatDocCitation(doc('Kim et al.'), 'apa'), '(Kim et al., 2020)');
  assert.equal(formatDocCitation(doc(''), 'apa'), '(Author, 2020)');
});
