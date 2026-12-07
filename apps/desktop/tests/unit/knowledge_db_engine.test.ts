import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyDbFiltersAndSorts,
  evaluateDbFormula,
  exportDbToCsv,
  parseRfc4180Csv,
} from '../../src/knowledge_db_engine';
import type { DbPropertyDef, DbRowRecord, ResearchDatabase } from '../../src/knowledge_types';

function row(id: string, cells: DbRowRecord['cells']): DbRowRecord {
  return { id, cells, notesMd: '', checklist: [], createdAt: '2026-01-01' };
}

function db(rows: DbRowRecord[], extra: Partial<ResearchDatabase> = {}): ResearchDatabase {
  const properties: DbPropertyDef[] = [
    { id: 'title', name: 'Title', type: 'title' },
    { id: 'n', name: 'Sample Size', type: 'number' },
    { id: 'done', name: 'Done', type: 'checkbox' },
    { id: 'score', name: 'Score', type: 'formula', formulaExpr: 'Sample Size * 2 + 1' },
  ];
  return {
    id: 'db', name: 'Test', icon: '', description: '', properties, rows,
    activeView: 'table', groupByPropId: '', calendarDatePropId: '', ganttStartPropId: '', ganttEndPropId: '',
    ganttScale: 'months', calendarMonthIso: '2026-01', filterCombine: 'and', filters: [], sorts: [], searchQuery: '',
    ...extra,
  };
}

test('formulas substitute column names and evaluate without eval', () => {
  const d = db([row('a', { title: 'A', n: 20, done: false })]);
  const res = evaluateDbFormula(d, d.rows[0], d.properties[3]);
  assert.equal(res.numeric, 41);
  assert.equal(res.display, '41');
});

test('formulas reject code: anything that is not arithmetic evaluates to a number, never runs', () => {
  const d = db([row('a', { title: 'A', n: 3, done: false })]);
  const evil: DbPropertyDef = { id: 'x', name: 'X', type: 'formula', formulaExpr: 'alert(1)' };
  const res = evaluateDbFormula(d, d.rows[0], evil);
  assert.equal(typeof res.numeric, 'number');
  assert.ok(Number.isFinite(res.numeric));
});

test('filters and sorts combine as configured', () => {
  const rows = [
    row('a', { title: 'Alpha', n: 30, done: true }),
    row('b', { title: 'Beta', n: 10, done: false }),
    row('c', { title: 'Gamma', n: 20, done: true }),
  ];
  const d = db(rows, {
    filters: [{ id: 'f', propId: 'done', op: 'is_checked', value: '' }],
    sorts: [{ id: 's', propId: 'n', dir: 'asc' }],
  });
  assert.deepEqual(applyDbFiltersAndSorts(d).map((r) => r.id), ['c', 'a']);
  const searched = db(rows, { searchQuery: 'bet' });
  assert.deepEqual(applyDbFiltersAndSorts(searched).map((r) => r.id), ['b']);
});

test('CSV export round-trips quotes, commas and line breaks', () => {
  const d = db([row('a', { title: 'He said "hi", then\nleft', n: 5, done: true })]);
  const csv = exportDbToCsv(d, d.rows);
  const parsed = parseRfc4180Csv(csv);
  assert.equal(parsed[0][0], 'Title');
  assert.equal(parsed[1][0], 'He said "hi", then\nleft');
});
