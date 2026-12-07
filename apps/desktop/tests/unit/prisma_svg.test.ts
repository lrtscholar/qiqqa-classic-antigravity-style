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
