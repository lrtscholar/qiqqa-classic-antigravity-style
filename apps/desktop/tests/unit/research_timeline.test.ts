import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareTimeline, comparisonPrompt, periodOf, samePoint, timeline, UNKNOWN_DATE } from '../../src/research_timeline_core.ts';
import type { Evidence, Stance } from '../../src/research_project.ts';

function entry(id: string, docId: string, stance: Stance, claim = 'Scope', checked = true, createdAt = '2026-05-31T12:13:10Z'): Evidence {
  return { id, docId, title: 'Source ' + docId, claim, checked, stance, createdAt, kind: 'Reading note', text: 'Observation ' + id, interpretation: '' };
}
const docs = new Map([['one', { year: 1997 }], ['two', { year: 1999 }], ['three', { year: 2024 }]]);
const notes = [
  entry('a', 'one', 'supports'), entry('b', 'one', 'supports', ' Scope ', false),
  entry('c', 'one', 'challenges'), entry('d', 'two', 'challenges', 'scope', false),
  entry('e', 'three', 'context', ' '), entry('f', 'missing', 'method', ''),
];
test('timeline counts distinct source IDs in every cell and across roles', () => {
  const data = timeline(notes, docs, { clock: 'decade', status: 'all' });
  assert.deepEqual(data.dates, ['1990s', '2020s', UNKNOWN_DATE]);
  const group = data.cell({ date: '1990s', role: 'all' });
  assert.equal(group.checked, 2);
  assert.equal(group.items.length, 4);
  assert.equal(group.ids.size, 2);
  assert.equal(data.counts.get('all')!.size, 4);
  assert.equal(data.maximum, 2);
  const repeats = data.cell({ date: '1990s', role: 'supports' });
  assert.equal(repeats.ids.size, 1);
  assert.equal(repeats.checked, 1);
  assert.equal(repeats.items.length, 2);
  assert.equal(data.cell({ date: UNKNOWN_DATE, role: 'method' }).items[0].id, 'f');
});

test('timeline respects exact trimmed claims, absent claims, checked state and vanished selections', () => {
  const view = timeline(notes, docs, { clock: 'year', status: 'unchecked', claim: 'Scope' });
  assert.deepEqual(view.filtered.map((e) => e.id), ['b']);
  assert.deepEqual([...view.claims], ['Scope', 'scope', '']);
  const none = timeline(notes, docs, { clock: 'year', status: 'checked', claim: '' });
  assert.deepEqual(none.filtered.map((e) => e.id), ['e', 'f']);
  assert.equal(none.cell({ date: '1997', role: 'all' }).items.length, 0);
  const removed = timeline(notes, docs, { clock: 'month', status: 'all', claim: 'Removed claim' });
  assert.deepEqual(removed.dates, []);
  assert.equal(removed.maximum, 0);
  assert.equal(removed.cell({ date: '2026-05', role: 'method' }).items.length, 0);
});

test('periods use valid publication years, unknown dates stay separate and numeric order spans centuries', () => {
  const values = [2024, 0, 1000, null, 997, 1967, 7.5, -1, 1, 9999, 10000, NaN, Infinity];
  const data = timeline(values.map((_, i) => entry(String(i), String(i), 'context')),
    new Map(values.map((year, i) => [String(i), { year }])), { clock: 'year', status: 'all' });
  assert.deepEqual(data.dates, ['1', '997', '1000', '1967', '2024', '9999', UNKNOWN_DATE]);
  assert.equal(data.cell({ date: UNKNOWN_DATE, role: 'all' }).items.length, 7);
  assert.equal(periodOf(notes[0], undefined, 'year'), UNKNOWN_DATE);
});

test('month saved is grouped in UTC, with no implicit time zone or calendar rollover', () => {
  const month = (time: string) => periodOf({ ...notes[0], createdAt: time }, undefined, 'month');
  assert.equal(month('2024-02-29'), '2024-02');
  assert.equal(month('2026-05-01T00:10:14.345+02:00'), '2026-04');
  assert.equal(month('2026-12-31T23:20-02:00'), '2027-01');
  for (const bad of ['', '2024-02-30', '2023-02-29', '01/01/2026', '2025-01-01T01:00', '2026-12-01T25:00Z', '0000-02-15']) {
    assert.equal(month(bad), UNKNOWN_DATE, bad);
  }
});

test('a total and a subset cannot duplicate entries, while distinct passages remain inspectable on both sides', () => {
  const { cell } = timeline(notes, docs, { clock: 'decade', status: 'all' });
  const date = '1990s';
  const all = cell({ date, role: 'all' });
  const supporting = cell({ date, role: 'supports' });
  const challenges = cell({ date, role: 'challenges' });
  const combined = compareTimeline(all, supporting);
  assert.deepEqual(combined.groups.both.map((e) => e.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(combined.groups.shared.map((e) => e.id), ['a', 'b', 'c']);
  assert.deepEqual([...combined.shared], ['one']);
  assert.equal(compareTimeline(supporting, challenges).groups.shared.length, 3);
  assert.equal(compareTimeline(supporting, cell({ date: '2020s', role: 'all' })).groups.shared.length, 0);
  assert.ok(samePoint({ date, role: 'supports' }, supporting));
  assert.ok(!samePoint(challenges, supporting));
  assert.ok(!samePoint(undefined, undefined));
  const question = comparisonPrompt(supporting, challenges, { clock: 'decade', claim: 'Mechanism', status: 'unchecked' });
  for (const word of ['Mechanism', '1990s', 'Supports', 'Challenges', 'to check', '?']) assert.ok(question.includes(word));
});

test('saved months can overlap on one source across entries without merging their identities', () => {
  const entries = [entry('a', 'one', 'context'), entry('b', 'one', 'context', '', true, '2026-06-03T06:00:00Z')];
  const view = timeline(entries, docs, { clock: 'month', status: 'all' });
  assert.deepEqual(view.dates, ['2026-05', '2026-06']);
  assert.equal(view.counts.get('all')!.size, 1);
  const comparison = compareTimeline(view.cell({ date: '2026-05', role: 'all' }), view.cell({ date: '2026-06', role: 'all' }));
  assert.deepEqual(comparison.groups.shared, entries);
});
