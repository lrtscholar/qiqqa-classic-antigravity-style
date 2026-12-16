import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCustomDatabase, buildDatabaseFromTemplate, buildStarterNotionState } from '../../src/knowledge_db_templates';
import { computeRollup, removeDbProperty, setRelationLinks, unlinkDeletedRow } from '../../src/knowledge_db_relations';
import { applyDbFiltersAndSorts, cellDisplayText, evaluateDbFormula, evaluateRollup } from '../../src/knowledge_db_engine';
import { setRelationUniverse } from '../../src/knowledge_db_relations';
import { setWipLimit, wipBlocks } from '../../src/knowledge_db_wip';
import type { DbRowRecord } from '../../src/knowledge_types';

const row = (id: string, cells: DbRowRecord['cells']): DbRowRecord => ({ id, cells, notesMd: '', checklist: [], createdAt: '' });

test('starter databases are empty templates, including an IRB protocol template', () => {
  const st = buildStarterNotionState();
  assert.ok(st.databases.length >= 6);
  for (const db of st.databases) assert.equal(db.rows.length, 0, `${db.name} ships no rows`);
  const custom = buildCustomDatabase('  My sources  ');
  assert.equal(custom.name, 'My sources');
  assert.ok(custom.properties.some((prop) => prop.type === 'title'));
  assert.deepEqual(custom.rows, []);
  const irb = st.databases.find((d) => /IRB/.test(d.name));
  assert.ok(irb, 'IRB template exists');
  assert.ok(irb!.properties.some((p) => p.id === 'expires' && p.type === 'date'));
  assert.ok(irb!.properties.some((p) => p.type === 'relation'), 'IRB protocols relate to interviews');
});

test('two-way relation mirrors links and rollups summarise the related rows', () => {
  const st = buildStarterNotionState();
  const pubs = st.databases.find((d) => d.id === 'db-publications')!;
  const exps = st.databases.find((d) => d.id === 'db-experiments')!;
  setRelationUniverse(st.databases);
  pubs.rows.push(row('p1', { title: 'Paper one' }));
  exps.rows.push(
    row('e1', { title: 'Run A', metric: 0.8, baseline: 0.5, repro: true }),
    row('e2', { title: 'Run B', metric: 0.7, baseline: 0.6, repro: false })
  );
  const forPaper = exps.properties.find((p) => p.id === 'rel_paper')!;
  setRelationLinks(forPaper, exps.rows[0], ['p1'], st.databases);
  setRelationLinks(forPaper, exps.rows[1], ['p1'], st.databases);
  assert.deepEqual(pubs.rows[0].cells.rel_experiments, ['e1', 'e2'], 'reverse side filled in');

  const runs = pubs.properties.find((p) => p.id === 'roll_runs')!;
  assert.equal(evaluateRollup(pubs, pubs.rows[0], runs).numeric, 2);
  const repro = pubs.properties.find((p) => p.id === 'roll_repro')!;
  assert.equal(evaluateRollup(pubs, pubs.rows[0], repro).display, '50%');
  // Rollup over a formula on the other side (Delta Pts = 30 and 10 → avg 20).
  const avgLift = { id: 'x', name: 'Avg lift', type: 'rollup' as const, rollupRelationPropId: 'rel_experiments', rollupTargetPropId: 'lift', rollupFn: 'avg' as const };
  assert.equal(computeRollup(pubs, pubs.rows[0], avgLift, st.databases, (d, r, p) => evaluateDbFormula(d, r, p).numeric).numeric, 20);
  assert.equal(cellDisplayText(pubs, pubs.rows[0], pubs.properties.find((p) => p.id === 'rel_experiments')!), 'Run A, Run B');

  // Formulas can use a relation (link count) and a rollup by name.
  pubs.properties.push({ id: 'f', name: 'Twice runs', type: 'formula', formulaExpr: 'Runs * 2' });
  assert.equal(evaluateDbFormula(pubs, pubs.rows[0], pubs.properties.at(-1)!).numeric, 4);

  // Filters see relation titles.
  pubs.filters = [{ id: 'f1', propId: 'rel_experiments', op: 'contains', value: 'run b' }];
  assert.equal(applyDbFiltersAndSorts(pubs).length, 1);

  // Unlinking from one side updates the other; deleting a row removes dangling links.
  setRelationLinks(forPaper, exps.rows[0], [], st.databases);
  assert.deepEqual(pubs.rows[0].cells.rel_experiments, ['e2']);
  exps.rows = exps.rows.filter((r) => r.id !== 'e2');
  unlinkDeletedRow(exps.id, 'e2', st.databases);
  assert.deepEqual(pubs.rows[0].cells.rel_experiments, []);
});

test('removing a relation drops its rollups and unpairs the other side', () => {
  const st = buildStarterNotionState();
  const pubs = st.databases.find((d) => d.id === 'db-publications')!;
  const exps = st.databases.find((d) => d.id === 'db-experiments')!;
  removeDbProperty(pubs, 'rel_experiments', st.databases);
  assert.ok(!pubs.properties.some((p) => p.id === 'roll_runs' || p.id === 'roll_repro'));
  assert.equal(exps.properties.find((p) => p.id === 'rel_paper')!.relationReversePropId, undefined);
  assert.equal(buildDatabaseFromTemplate('nope'), null);
});

test('WIP limits refuse a card that would overflow a column', () => {
  const db = buildDatabaseFromTemplate('reading')!;
  db.rows.push(row('a', { title: 'A', status: 'Reading' }), row('b', { title: 'B', status: 'To Read' }));
  setWipLimit(db, 'status', 'Reading', 1);
  assert.equal(wipBlocks(db, 'status', 'Reading', 'b').blocked, true);
  assert.equal(wipBlocks(db, 'status', 'Reading', 'a').blocked, false, 'a card already in the column can stay');
  assert.equal(wipBlocks(db, 'status', 'Reading').blocked, true, 'a new card is refused');
  setWipLimit(db, 'status', 'Reading', null);
  assert.equal(wipBlocks(db, 'status', 'Reading', 'b').blocked, false);
});
