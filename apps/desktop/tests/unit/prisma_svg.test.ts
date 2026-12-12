import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPrisma2020Svg } from '../../src/academic_office_and_stats_lab';

test('PRISMA flowchart keeps every exclusion reason whole (wrapped, never cut mid-word)', () => {
  const reasons = [
    { reason: 'Wrong population (non-SE statistical samples)', count: 4 },
    { reason: 'Not a primary research report', count: 3 },
    { reason: 'Conceptual commentary without empirical data', count: 2 },
  ];
  const svg = buildPrisma2020Svg({
    dbCount: 100, regCount: 5, otherSourceCount: 3, dupRemoved: 10, autoRemoved: 0, otherPreRemoved: 0,
    screenExcluded: 60, notRetrieved: 2, exclusionReasons: reasons as never, studiesIncluded: 20, reportsIncluded: 21,
  });
  const text = Array.from(svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)).map((m) => m[1].trim()).join(' ').replace(/\s+/g, ' ');
  for (const r of reasons) {
    assert.ok(text.includes(`${r.reason} (n = ${r.count})`), `missing full reason: ${r.reason}`);
  }
});

test('a full PRISMA exclusions box has room for each line and stays clear of the other-methods arrow', () => {
  const svg = buildPrisma2020Svg({
    dbCount: 100, regCount: 5, otherSourceCount: 3, dupRemoved: 10, autoRemoved: 0, otherPreRemoved: 0,
    screenExcluded: 60, notRetrieved: 2, studiesIncluded: 20, reportsIncluded: 21,
    exclusionReasons: Array.from({ length: 13 }, (_, i) => ({ reason: 'Exclusion ' + i, count: 1 })),
  });
  const lines = Array.from(svg.matchAll(/<text[^>]*y="(\d+)"[^>]*xml:space="preserve"/g), (m) => Number(m[1]));
  assert.equal(lines.length, 12); // Eleven reasons and the overflow notice.
  for (let i = 1; i < lines.length; i++) assert.ok(lines[i] - lines[i - 1] >= 18);
  const box = svg.match(/<rect x="472" y="346" width="290" height="(\d+)"/);
  assert.ok(box);
  const bottom = 346 + Number(box[1]);
  assert.ok(bottom > lines[lines.length - 1] + 8);
  const height = Number(svg.match(/<svg[^>]*height="(\d+)"/)?.[1]);
  assert.ok(height > bottom + 16);
});

test('PRISMA totals follow the 2020 flow and flag counts that do not add up', async () => {
  const { prismaTotals } = await import('../../src/academic_office_and_stats_lab');
  const base = {
    dbCount: 1840, regCount: 165, otherSourceCount: 42, dupRemoved: 512, autoRemoved: 98, otherPreRemoved: 27,
    otherNotRetrieved: 3, otherExcluded: 33,
    screenExcluded: 1152, notRetrieved: 14, studiesIncluded: 46, reportsIncluded: 54,
    exclusionReasons: [{ reason: 'a', count: 68 }, { reason: 'b', count: 44 }, { reason: 'c', count: 29 }, { reason: 'd', count: 13 }],
  };
  const t = prismaTotals(base as never);
  assert.equal(t.totalIdentified, 2005); // databases + registers; other methods have their own column
  assert.equal(t.otherSought, 42);
  assert.equal(t.otherAssessed, 39);
  assert.equal(t.totalPreRemoved, 637);
  assert.equal(t.recordsScreened, 1368);
  assert.equal(t.reportsSought, 216);
  assert.equal(t.reportsAssessed, 202);
  assert.equal(t.totalFullTextExcluded, 154);
  assert.deepEqual(t.problems, []);
  const bad = prismaTotals({ ...base, reportsIncluded: 50 } as never);
  assert.equal(bad.problems.length, 1);
  assert.match(bad.problems[0], /202 − 154.*39 − 33.*54.*50/);
  // Every derived total appears in the drawn diagram.
  const svg = buildPrisma2020Svg(base as never);
  for (const n of [2005, 637, 1368, 216, 202, 154, 54, 46, 42, 39, 33]) assert.ok(svg.includes(`${n}`), `diagram is missing ${n}`);
});

test('figures made from sample data carry a visible sample mark below the figure', async () => {
  const { markSampleSvg } = await import('../../src/academic_office_and_stats_lab');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><rect/></svg>';
  assert.equal(markSampleSvg(svg, false), svg);
  const marked = markSampleSvg(svg, true);
  assert.match(marked, /height="322"/);
  assert.match(marked, /viewBox="0 0 400 322"/);
  assert.match(marked, /Sample data: made-up example/);
});
