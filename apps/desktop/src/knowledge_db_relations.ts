// Relations between research databases and rollups over them (Notion's Relation and Rollup
// properties). A relation cell holds the ids of rows in another database; a two-way relation
// keeps the paired property on the other database in step. Pure, so it is unit-tested.
import type { DbPropertyDef, DbRollupFn, DbRowRecord, ResearchDatabase } from './knowledge_types';

/**
 * The databases relation and rollup cells resolve against. The Notion view sets this before it
 * renders; tests pass the list explicitly.
 */
let universe: ResearchDatabase[] = [];
export function setRelationUniverse(dbs: ResearchDatabase[]): void {
  universe = dbs;
}
export function relationUniverse(): ResearchDatabase[] {
  return universe;
}

export const ROLLUP_FNS: { fn: DbRollupFn; label: string }[] = [
  { fn: 'show', label: 'Show original' },
  { fn: 'count', label: 'Count all' },
  { fn: 'count_values', label: 'Count values' },
  { fn: 'sum', label: 'Sum' },
  { fn: 'avg', label: 'Average' },
  { fn: 'min', label: 'Min' },
  { fn: 'max', label: 'Max' },
  { fn: 'percent_checked', label: 'Percent checked' },
  { fn: 'earliest', label: 'Earliest date' },
  { fn: 'latest', label: 'Latest date' },
];

export function relationIds(row: DbRowRecord, prop: DbPropertyDef): string[] {
  const v = row.cells[prop.id];
  if (Array.isArray(v)) return v.filter((x) => typeof x === 'string' && x);
  return typeof v === 'string' && v ? [v] : [];
}

export function relationTargetDb(prop: DbPropertyDef, dbs: ResearchDatabase[] = universe): ResearchDatabase | undefined {
  return prop.relationDbId ? dbs.find((d) => d.id === prop.relationDbId) : undefined;
}

export function relatedRows(prop: DbPropertyDef, row: DbRowRecord, dbs: ResearchDatabase[] = universe): DbRowRecord[] {
  const target = relationTargetDb(prop, dbs);
  if (!target) return [];
  const byId = new Map(target.rows.map((r) => [r.id, r]));
  return relationIds(row, prop)
    .map((id) => byId.get(id))
    .filter((r): r is DbRowRecord => r !== undefined);
}

export function rowTitle(row: DbRowRecord): string {
  const t = row.cells.title;
  return typeof t === 'string' && t.trim() ? t.trim() : 'Untitled';
}

/** Links `row` to exactly `targetIds` in the related database, mirroring a two-way relation. */
export function setRelationLinks(
  db: ResearchDatabase,
  prop: DbPropertyDef,
  row: DbRowRecord,
  targetIds: string[],
  dbs: ResearchDatabase[] = universe
): void {
  const target = relationTargetDb(prop, dbs);
  const valid = target ? targetIds.filter((id) => target.rows.some((r) => r.id === id)) : [];
  const next = Array.from(new Set(valid));
  const before = new Set(relationIds(row, prop));
  row.cells[prop.id] = next;
  const reverse = target && prop.relationReversePropId ? target.properties.find((p) => p.id === prop.relationReversePropId) : undefined;
  if (!target || !reverse) return;
  for (const r of target.rows) {
    const has = relationIds(r, reverse);
    const shouldHave = next.includes(r.id);
    const doesHave = has.includes(row.id);
    if (shouldHave && !doesHave) r.cells[reverse.id] = [...has, row.id];
    else if (!shouldHave && doesHave && before.has(r.id)) r.cells[reverse.id] = has.filter((x) => x !== row.id);
  }
  void db;
}

/** Removes every link to a deleted row from relation cells in all databases. */
export function unlinkDeletedRow(dbId: string, rowId: string, dbs: ResearchDatabase[] = universe): void {
  for (const d of dbs) {
    for (const p of d.properties) {
      if (p.type !== 'relation' || p.relationDbId !== dbId) continue;
      for (const r of d.rows) {
        const ids = relationIds(r, p);
        if (ids.includes(rowId)) r.cells[p.id] = ids.filter((x) => x !== rowId);
      }
    }
  }
}

/** Removes a property; a relation also loses its pairing, and rollups over it are removed. */
export function removeDbProperty(db: ResearchDatabase, propId: string, dbs: ResearchDatabase[] = universe): void {
  const prop = db.properties.find((p) => p.id === propId);
  if (!prop || prop.id === 'title') return;
  db.properties = db.properties.filter((p) => p.id !== propId && !(p.type === 'rollup' && p.rollupRelationPropId === propId));
  for (const r of db.rows) delete r.cells[propId];
  db.filters = db.filters.filter((f) => f.propId !== propId);
  db.sorts = db.sorts.filter((s) => s.propId !== propId);
  if (prop.type === 'relation') {
    const target = relationTargetDb(prop, dbs);
    const reverse = target?.properties.find((p) => p.id === prop.relationReversePropId);
    if (reverse) reverse.relationReversePropId = undefined;
  }
  // Rollups elsewhere that read this property no longer have anything to read.
  for (const d of dbs) {
    for (const p of d.properties) {
      if (p.type !== 'rollup' || p.rollupTargetPropId !== propId) continue;
      const rel = d.properties.find((x) => x.id === p.rollupRelationPropId);
      if (rel?.relationDbId === db.id) p.rollupTargetPropId = 'title';
    }
  }
}

function plainValue(db: ResearchDatabase, row: DbRowRecord, prop: DbPropertyDef, dbs: ResearchDatabase[]): string | number | boolean | null {
  if (prop.type === 'relation') return relatedRows(prop, row, dbs).map(rowTitle).join(', ');
  if (prop.type === 'rollup') return computeRollup(db, row, prop, dbs).numeric ?? computeRollup(db, row, prop, dbs).display;
  const v = row.cells[prop.id];
  if (Array.isArray(v)) return v.join(', ');
  if (v === undefined) return null;
  return v;
}

export interface RollupResult {
  numeric: number | null;
  display: string;
}

/**
 * Follows the rollup's relation and summarises the target property over the related rows.
 * Formula targets are evaluated through `evalFormula` (passed in so this module stays free of
 * the formula engine and its imports).
 */
export function computeRollup(
  db: ResearchDatabase,
  row: DbRowRecord,
  prop: DbPropertyDef,
  dbs: ResearchDatabase[] = universe,
  evalFormula?: (db: ResearchDatabase, row: DbRowRecord, prop: DbPropertyDef) => number | null,
  depth = 0
): RollupResult {
  const rel = db.properties.find((p) => p.id === prop.rollupRelationPropId && p.type === 'relation');
  if (!rel) return { numeric: null, display: 'Choose a relation' };
  const targetDb = relationTargetDb(rel, dbs);
  if (!targetDb) return { numeric: null, display: 'Related database missing' };
  const rows = relatedRows(rel, row, dbs);
  const targetProp = targetDb.properties.find((p) => p.id === (prop.rollupTargetPropId || 'title')) ?? targetDb.properties[0];
  const fn = prop.rollupFn ?? 'count';
  if (fn === 'count') return { numeric: rows.length, display: String(rows.length) };

  const raw = rows.map((r) => {
    if (targetProp.type === 'formula') return evalFormula ? evalFormula(targetDb, r, targetProp) : null;
    if (targetProp.type === 'rollup') return depth < 2 ? computeRollup(targetDb, r, targetProp, dbs, evalFormula, depth + 1).numeric : null;
    return plainValue(targetDb, r, targetProp, dbs);
  });
  const present = raw.filter((v) => v !== null && v !== '' && !(Array.isArray(v) && v.length === 0));
  if (fn === 'count_values') return { numeric: present.length, display: String(present.length) };
  if (fn === 'percent_checked') {
    if (rows.length === 0) return { numeric: null, display: '—' };
    const pct = Math.round((raw.filter((v) => v === true).length / rows.length) * 100);
    return { numeric: pct, display: `${pct}%` };
  }
  if (fn === 'earliest' || fn === 'latest') {
    const dates = present.map(String).filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d)).sort();
    if (dates.length === 0) return { numeric: null, display: '—' };
    const d = fn === 'earliest' ? dates[0] : dates[dates.length - 1];
    return { numeric: null, display: d.slice(0, 10) };
  }
  if (fn === 'show') {
    const shown = present.map((v) => (typeof v === 'boolean' ? (v ? '✓' : '✗') : String(v)));
    return { numeric: null, display: shown.length ? shown.join(', ') : '—' };
  }
  const nums = present.map((v) => (typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : parseFloat(String(v)))).filter((n) => Number.isFinite(n));
  if (nums.length === 0) return { numeric: null, display: '—' };
  const sum = nums.reduce((a, b) => a + b, 0);
  const val = fn === 'sum' ? sum : fn === 'avg' ? sum / nums.length : fn === 'min' ? Math.min(...nums) : Math.max(...nums);
  const rounded = Math.round(val * 100) / 100;
  return { numeric: rounded, display: String(rounded) };
}
