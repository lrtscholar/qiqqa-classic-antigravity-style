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

test('PRISMA totals follow the 2020 flow and flag counts that do not add up', async () => {
  const { prismaTotals } = await import('../../src/academic_office_and_stats_lab');
  const base = {
    dbCount: 1840, regCount: 165, otherSourceCount: 42, dupRemoved: 512, autoRemoved: 98, otherPreRemoved: 27,
    screenExcluded: 1194, notRetrieved: 14, studiesIncluded: 42, reportsIncluded: 48,
    exclusionReasons: [{ reason: 'a', count: 68 }, { reason: 'b', count: 44 }, { reason: 'c', count: 29 }, { reason: 'd', count: 13 }],
  };
  const t = prismaTotals(base as never);
  assert.equal(t.totalIdentified, 2047);
  assert.equal(t.totalPreRemoved, 637);
  assert.equal(t.recordsScreened, 1410);
  assert.equal(t.reportsSought, 216);
  assert.equal(t.reportsAssessed, 202);
  assert.equal(t.totalFullTextExcluded, 154);
  assert.deepEqual(t.problems, []);
  const bad = prismaTotals({ ...base, reportsIncluded: 50 } as never);
  assert.equal(bad.problems.length, 1);
  assert.match(bad.problems[0], /202.*154.*48.*50/);
  // Every derived total appears in the drawn diagram.
  const svg = buildPrisma2020Svg(base as never);
  for (const n of [2047, 637, 1410, 216, 202, 154, 48, 42]) assert.ok(svg.includes(`${n}`), `diagram is missing ${n}`);
});
