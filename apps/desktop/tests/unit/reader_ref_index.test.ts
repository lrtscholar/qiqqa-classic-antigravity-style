import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildReferenceList,
  findCaptionTarget,
  findTokens,
  groupItemsIntoLines,
  matchLibraryDoc,
  resolveCitation,
  tokenAt,
  type PageTextModel,
} from '../../src/reader_ref_index';

const line = (page: number, text: string, top = 0.1) => ({ page, text, top, height: 0.02 });

test('findTokens finds numeric, author-year and cross-reference tokens', () => {
  const t = findTokens('As shown in [3, 5-7] and by Smith et al. (2020), see (Lee & Park, 2019; Chen, 2021a). Figure 2 and Table IV, Eq. (4), Section 3.2.');
  const kinds = t.map((x) => x.kind);
  assert.deepEqual(kinds, ['cite-num', 'cite-ay', 'cite-ay', 'cite-ay', 'figure', 'table', 'equation', 'section']);
  assert.deepEqual((t[0] as { nums: number[] }).nums, [3, 5, 6, 7]);
  assert.equal((t[1] as { author: string }).author, 'Smith');
  assert.equal((t[2] as { author: string; year: string }).year, '2019');
  assert.equal((t[3] as { author: string; year: string }).year, '2021a');
  assert.equal((t[6] as { id: string }).id, '4');
  assert.equal((t[7] as { id: string }).id, '3.2');
});

test('findTokens ignores implausible numeric ranges and plain years', () => {
  assert.deepEqual(findTokens('[1-90] in 2020 (n = 40)'), []);
});

test('tokenAt returns the token under an offset', () => {
  const s = 'Prior work [12] shows';
  assert.equal(tokenAt(s, s.indexOf('12'))?.kind, 'cite-num');
  assert.equal(tokenAt(s, 2), null);
});

test('groupItemsIntoLines merges items on one baseline in x order', () => {
  const lines = groupItemsIntoLines(
    1,
    [
      { str: 'world', x: 140, y: 700, w: 30, h: 10 },
      { str: 'Hello', x: 100, y: 700, w: 30, h: 10 },
      { str: 'Next line', x: 100, y: 680, w: 60, h: 10 },
    ],
    792
  );
  assert.deepEqual(lines.map((l) => l.text), ['Hello world', 'Next line']);
  assert.ok(lines[0].top < lines[1].top);
  assert.ok(Math.abs(lines[0].top - (792 - 710) / 792) < 1e-9);
});

const pages: PageTextModel[] = [
  { page: 1, lines: [line(1, 'Intro cites [1] and Ye et al. (2022).'), line(1, 'Figure 1. Learning curve', 0.5), line(1, 'x = y + 1 (3)', 0.7)] },
  { page: 2, lines: [line(2, '2. Method', 0.08), line(2, 'Table 2: Results', 0.3)] },
  {
    page: 3,
    lines: [
      line(3, 'References', 0.05),
      line(3, '[1] Ye, J., Su, J., & Cao, Y. (2022). A Stochastic Shortest Path Algorithm for', 0.1),
      line(3, 'Optimizing Spaced Repetition Scheduling. doi:10.1145/3534678.3539081', 0.12),
      line(3, '[2] Ahrens, S. (2017). How to Take Smart Notes.', 0.15),
    ],
  },
];

test('buildReferenceList splits numbered entries and joins continuation lines', () => {
  const refs = buildReferenceList(pages);
  assert.equal(refs.length, 2);
  assert.equal(refs[0].num, 1);
  assert.equal(refs[0].firstAuthor, 'Ye');
  assert.equal(refs[0].year, '2022');
  assert.match(refs[0].text, /Spaced Repetition Scheduling/);
  assert.equal(refs[1].page, 3);
});

test('buildReferenceList handles author-year lists', () => {
  const refs = buildReferenceList([
    {
      page: 9,
      lines: [
        line(9, 'Bibliography'),
        line(9, 'Barney, J. (1991). Firm resources and sustained competitive'),
        line(9, 'advantage. Journal of Management, 17(1), 99-120.'),
        line(9, 'van de Schoot, R., de Bruin, J. (2021). An open source framework.'),
      ],
    },
  ]);
  assert.deepEqual(refs.map((r) => [r.firstAuthor, r.year]), [['Barney', '1991'], ['Schoot', '2021']]);
});

test('resolveCitation maps numeric and author-year tokens to entries', () => {
  const refs = buildReferenceList(pages);
  const [num, ay] = findTokens('Intro cites [1] and Ye et al. (2022).');
  assert.equal(resolveCitation(num, refs)[0].num, 1);
  assert.equal(resolveCitation(ay, refs)[0].num, 1);
  assert.deepEqual(resolveCitation(findTokens('(Nobody, 2001)')[0], refs), []);
});

test('findCaptionTarget locates figure, table, equation and section lines', () => {
  const [fig] = findTokens('see Fig. 1');
  assert.deepEqual(findCaptionTarget(fig as never, pages), { page: 1, top: 0.5, height: 0.02, text: 'Figure 1. Learning curve' });
  assert.equal(findCaptionTarget(findTokens('Table 2')[0] as never, pages)?.page, 2);
  assert.equal(findCaptionTarget(findTokens('Eq. (3)')[0] as never, pages)?.text, 'x = y + 1 (3)');
  assert.equal(findCaptionTarget(findTokens('Section 2')[0] as never, pages)?.text, '2. Method');
  assert.equal(findCaptionTarget(findTokens('Figure 9')[0] as never, pages), null);
});

test('matchLibraryDoc prefers DOI, then title words and year', () => {
  const refs = buildReferenceList(pages);
  const docs = [
    { id: 'a', title: 'Unrelated paper about birds', doi: null, year: 2022 },
    { id: 'b', title: 'Something', doi: 'https://doi.org/10.1145/3534678.3539081', year: 2022 },
    { id: 'c', title: 'How to Take Smart Notes', doi: null, year: 2017 },
  ];
  assert.equal(matchLibraryDoc(refs[0], docs)?.id, 'b');
  assert.equal(matchLibraryDoc(refs[1], docs)?.id, 'c');
  assert.equal(matchLibraryDoc(refs[1], [{ id: 'd', title: 'How to Take Smart Notes', year: 2005 }]), null);
});

test('figureSideOfCaption picks the side with the larger text-free gap', async () => {
  const { figureSideOfCaption } = await import('../../src/reader_ref_index.ts');
  const body = (t: number) => ({ top: t, height: 0.015 });
  // Caption on top of a drawing: body text ends 0.04 above, drawing leaves 0.15 blank below.
  const capTop = [body(0.3), body(0.32), body(0.34), body(0.6), body(0.62)];
  assert.equal(figureSideOfCaption(0.395, 0.015, capTop), 'below');
  // Caption under a drawing: blank region above, running text right below.
  const capBottom = [body(0.2), body(0.6), body(0.62), body(0.64)];
  assert.equal(figureSideOfCaption(0.57, 0.015, capBottom), 'above');
});
