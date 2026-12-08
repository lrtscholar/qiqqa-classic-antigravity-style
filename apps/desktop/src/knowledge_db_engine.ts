// Notion-style database engine: safe formula evaluation, filters, sorts, aggregations, CSV and Markdown export.
import { escapeRegExp } from './knowledge_markdown';
import type { DbFilterRule, DbPropertyDef, DbRowRecord, ResearchDatabase } from './knowledge_types';
import { daysBetweenTodayAnd } from './knowledge_util';
import { computeRollup, relatedRows, relationIds, rowTitle } from './knowledge_db_relations';

/** A rollup cell, with formula targets evaluated by this engine. */
export function evaluateRollup(db: ResearchDatabase, row: DbRowRecord, prop: DbPropertyDef) {
  return computeRollup(db, row, prop, undefined, (d, r, p) => evaluateDbFormula(d, r, p).numeric);
}

/** The value a cell shows as text (relations as related row titles, rollups and formulas computed). */
export function cellDisplayText(db: ResearchDatabase, row: DbRowRecord, prop: DbPropertyDef): string {
  if (prop.type === 'formula') return evaluateDbFormula(db, row, prop).display;
  if (prop.type === 'rollup') return evaluateRollup(db, row, prop).display;
  if (prop.type === 'relation') return relatedRows(prop, row).map(rowTitle).join(', ');
  const v = row.cells[prop.id];
  return Array.isArray(v) ? v.join(', ') : String(v ?? '');
}

// ============================================================================
// SUB-SUITE 2: NOTION / AFFiNE RELATIONAL RESEARCH DATABASES (6 LIVE VIEWS)
// ============================================================================

// --- Deterministic Safe Tokenized Arithmetic & Formula Evaluator (Zero eval) ---

interface ArithToken {
  kind: 'num' | 'op' | 'lparen' | 'rparen' | 'comma' | 'ident';
  val: string;
}

function tokenizeArithmetic(expr: string): ArithToken[] {
  const tokens: ArithToken[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        num += expr[i++];
      }
      tokens.push({ kind: 'num', val: num });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        id += expr[i++];
      }
      tokens.push({ kind: 'ident', val: id.toLowerCase() });
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', val: ch });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', val: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', val: ch });
      i++;
      continue;
    }
    if ('+-*/><='.includes(ch)) {
      let op = ch;
      if (i + 1 < expr.length && expr[i + 1] === '=') {
        op += expr[++i];
      }
      tokens.push({ kind: 'op', val: op });
      i++;
      continue;
    }
    i++;
  }
  return tokens;
}

function evalSafeMathExpression(expr: string): number {
  const tokens = tokenizeArithmetic(expr);
  let pos = 0;

  const peek = (): ArithToken | undefined => tokens[pos];
  const consume = (): ArithToken | undefined => tokens[pos++];

  const parseComparison = (): number => {
    let left = parseAddSub();
    while (peek()?.kind === 'op' && ['>', '<', '>=', '<=', '==', '='].includes(peek()!.val)) {
      const op = consume()!.val;
      const right = parseAddSub();
      if (op === '>') left = left > right ? 1 : 0;
      else if (op === '<') left = left < right ? 1 : 0;
      else if (op === '>=') left = left >= right ? 1 : 0;
      else if (op === '<=') left = left <= right ? 1 : 0;
      else left = Math.abs(left - right) < 1e-9 ? 1 : 0;
    }
    return left;
  };

  const parseAddSub = (): number => {
    let left = parseMulDiv();
    while (peek()?.kind === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = consume()!.val;
      const right = parseMulDiv();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseMulDiv = (): number => {
    let left = parseUnary();
    while (peek()?.kind === 'op' && (peek()!.val === '*' || peek()!.val === '/')) {
      const op = consume()!.val;
      const right = parseUnary();
      left = op === '*' ? left * right : right === 0 ? 0 : left / right;
    }
    return left;
  };

  const parseUnary = (): number => {
    if (peek()?.kind === 'op' && peek()!.val === '-') {
      consume();
      return -parseUnary();
    }
    if (peek()?.kind === 'op' && peek()!.val === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) return 0;
    if (tok.kind === 'num') {
      consume();
      const v = parseFloat(tok.val);
      return Number.isFinite(v) ? v : 0;
    }
    if (tok.kind === 'ident') {
      const fnName = consume()!.val;
      if (peek()?.kind === 'lparen') {
        consume(); // '('
        const args: number[] = [];
        if (peek()?.kind !== 'rparen') {
          args.push(parseComparison());
          while (peek()?.kind === 'comma') {
            consume();
            args.push(parseComparison());
          }
        }
        if (peek()?.kind === 'rparen') consume();
        if (fnName === 'round') {
          const factor = Math.pow(10, Math.max(0, Math.min(6, Math.round(args[1] ?? 0))));
          return Math.round((args[0] ?? 0) * factor) / factor;
        }
        if (fnName === 'min') return Math.min(...(args.length ? args : [0]));
        if (fnName === 'max') return Math.max(...(args.length ? args : [0]));
        if (fnName === 'abs') return Math.abs(args[0] ?? 0);
        if (fnName === 'if') return (args[0] ?? 0) !== 0 ? (args[1] ?? 0) : (args[2] ?? 0);
      }
      return 0;
    }
    if (tok.kind === 'lparen') {
      consume();
      const val = parseComparison();
      if (peek()?.kind === 'rparen') consume();
      return val;
    }
    consume();
    return 0;
  };

  const res = parseComparison();
  return Number.isFinite(res) ? res : 0;
}

export function evaluateDbFormula(
  db: ResearchDatabase,
  row: DbRowRecord,
  prop: DbPropertyDef
): { numeric: number | null; display: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' } {
  const exprRaw = (prop.formulaExpr || '').trim();
  if (!exprRaw) return { numeric: null, display: '—', tone: 'neutral' };

  // Handle daysUntil(ColNameOrId)
  const daysMatch = /^daysUntil\(\s*([^)]+?)\s*\)$/i.exec(exprRaw);
  if (daysMatch) {
    const refName = daysMatch[1].trim().toLowerCase();
    const targetProp = db.properties.find(
      (p) => p.id.toLowerCase() === refName || p.name.toLowerCase() === refName
    );
    const iso = targetProp ? String(row.cells[targetProp.id] ?? '') : '';
    const days = daysBetweenTodayAnd(iso);
    if (days === null) return { numeric: null, display: 'No date', tone: 'neutral' };
    if (days < 0) return { numeric: days, display: `${Math.abs(days)}d overdue`, tone: 'danger' };
    if (days === 0) return { numeric: 0, display: 'Due today!', tone: 'warn' };
    if (days <= 7) return { numeric: days, display: `${days}d left`, tone: 'warn' };
    return { numeric: days, display: `${days}d left`, tone: 'ok' };
  }

  // Substitute column names/IDs (longest name first so names with spaces/parens match cleanly)
  const sortedProps = [...db.properties]
    .filter((p) => p.id !== prop.id && p.type !== 'formula')
    .sort((a, b) => b.name.length - a.name.length);
  const numericOf = (p: DbPropertyDef): number => {
    if (p.type === 'relation') return relationIds(row, p).length;
    if (p.type === 'rollup') return evaluateRollup(db, row, p).numeric ?? 0;
    const rawVal = row.cells[p.id];
    return typeof rawVal === 'number'
      ? rawVal
      : typeof rawVal === 'boolean'
        ? rawVal
          ? 1
          : 0
        : parseFloat(String(rawVal ?? '0')) || 0;
  };

  let substituted = exprRaw;
  for (const p of sortedProps) {
    const numVal = numericOf(p);

    if (p.name.length > 0) {
      substituted = substituted.split(p.name).join(`(${numVal})`);
    }
    if (p.id.length > 0) {
      const idRe = new RegExp(`\\b${escapeRegExp(p.id)}\\b`, 'g');
      substituted = substituted.replace(idRe, `(${numVal})`);
    }
  }

  const val = evalSafeMathExpression(substituted);
  return {
    numeric: val,
    display: Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.?0+$/, ''),
    tone: val > 0 ? 'ok' : val < 0 ? 'danger' : 'neutral',
  };
}

function getComparableRowValue(
  db: ResearchDatabase,
  row: DbRowRecord,
  prop: DbPropertyDef
): string | number {
  if (prop.type === 'formula') {
    const f = evaluateDbFormula(db, row, prop);
    return f.numeric ?? f.display;
  }
  if (prop.type === 'rollup') {
    const r = evaluateRollup(db, row, prop);
    return r.numeric ?? r.display;
  }
  if (prop.type === 'relation') return cellDisplayText(db, row, prop);
  const v = row.cells[prop.id];
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (Array.isArray(v)) return v.join(', ');
  return String(v ?? '');
}

function numericForFilter(db: ResearchDatabase, row: DbRowRecord, prop: DbPropertyDef, strVal: string): number {
  if (prop.type === 'formula') return evaluateDbFormula(db, row, prop).numeric ?? NaN;
  if (prop.type === 'rollup') return evaluateRollup(db, row, prop).numeric ?? NaN;
  if (prop.type === 'relation') return relationIds(row, prop).length;
  return parseFloat(strVal);
}

export function applyDbFiltersAndSorts(db: ResearchDatabase): DbRowRecord[] {
  const q = db.searchQuery.trim().toLowerCase();

  const matchesRule = (row: DbRowRecord, rule: DbFilterRule): boolean => {
    const prop = db.properties.find((p) => p.id === rule.propId);
    if (!prop) return true;
    const rawCell =
      prop.type === 'formula' || prop.type === 'rollup' || prop.type === 'relation'
        ? cellDisplayText(db, row, prop)
        : row.cells[prop.id];
    const strVal = Array.isArray(rawCell)
      ? rawCell.join(', ').toLowerCase()
      : String(rawCell ?? '').toLowerCase();
    const target = rule.value.trim().toLowerCase();

    switch (rule.op) {
      case 'is_checked':
        return Boolean(rawCell) === true;
      case 'is_unchecked':
        return Boolean(rawCell) === false;
      case 'is_empty':
        return strVal.length === 0;
      case 'contains':
        return strVal.includes(target);
      case 'equals':
        return strVal === target;
      case 'not_equals':
        return strVal !== target;
      case 'gt': {
        const n1 = numericForFilter(db, row, prop, strVal);
        const n2 = parseFloat(target);
        return !Number.isNaN(n1) && !Number.isNaN(n2) ? n1 > n2 : strVal > target;
      }
      case 'lt': {
        const n1 = numericForFilter(db, row, prop, strVal);
        const n2 = parseFloat(target);
        return !Number.isNaN(n1) && !Number.isNaN(n2) ? n1 < n2 : strVal < target;
      }
    }
  };

  let out = db.rows.filter((row) => {
    if (q) {
      const hay = [
        ...db.properties.map((p) => cellDisplayText(db, row, p)),
        row.notesMd,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (db.filters.length === 0) return true;
    if (db.filterCombine === 'or') {
      return db.filters.some((r) => matchesRule(row, r));
    }
    return db.filters.every((r) => matchesRule(row, r));
  });

  if (db.sorts.length > 0) {
    out = [...out].sort((a, b) => {
      for (const s of db.sorts) {
        const prop = db.properties.find((p) => p.id === s.propId);
        if (!prop) continue;
        const va = getComparableRowValue(db, a, prop);
        const vb = getComparableRowValue(db, b, prop);
        let cmp = 0;
        if (typeof va === 'number' && typeof vb === 'number') {
          cmp = va - vb;
        } else {
          cmp = String(va).localeCompare(String(vb));
        }
        if (cmp !== 0) return s.dir === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  }

  return out;
}

export function computeColumnAggregation(
  db: ResearchDatabase,
  rows: DbRowRecord[],
  prop: DbPropertyDef
): string {
  const agg = prop.aggregation || 'none';
  if (agg === 'none') return '';
  if (agg === 'count') return `Count: ${rows.length}`;
  if (agg === 'percent_done') {
    if (rows.length === 0) return '0% Done';
    let doneCount = 0;
    for (const r of rows) {
      if (prop.type === 'checkbox' && r.cells[prop.id] === true) doneCount++;
      else if (prop.type === 'status' && /accept|valid|done|publish|award|submit|axial/i.test(String(r.cells[prop.id] ?? ''))) {
        doneCount++;
      }
    }
    return `${Math.round((doneCount / rows.length) * 100)}% Done`;
  }

  // Numeric or date aggregations
  if (prop.type === 'date' && (agg === 'min' || agg === 'max')) {
    const dates = rows
      .map((r) => String(r.cells[prop.id] ?? '').trim())
      .filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d))
      .sort();
    if (!dates.length) return '—';
    return `${agg === 'min' ? 'Earliest' : 'Latest'}: ${agg === 'min' ? dates[0] : dates[dates.length - 1]}`;
  }

  const nums: number[] = [];
  for (const r of rows) {
    if (prop.type === 'formula') {
      const f = evaluateDbFormula(db, r, prop);
      if (f.numeric !== null && Number.isFinite(f.numeric)) nums.push(f.numeric);
    } else if (prop.type === 'rollup') {
      const v = evaluateRollup(db, r, prop).numeric;
      if (v !== null && Number.isFinite(v)) nums.push(v);
    } else if (prop.type === 'relation') {
      nums.push(relationIds(r, prop).length);
    } else {
      const v = Number(r.cells[prop.id]);
      if (r.cells[prop.id] !== null && r.cells[prop.id] !== '' && Number.isFinite(v)) {
        nums.push(v);
      }
    }
  }
  if (nums.length === 0) return '—';
  const sum = nums.reduce((acc, x) => acc + x, 0);
  if (agg === 'sum') return `Sum: ${sum.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (agg === 'avg') return `Avg: ${(sum / nums.length).toFixed(2)}`;
  if (agg === 'min') return `Min: ${Math.min(...nums).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (agg === 'max') return `Max: ${Math.max(...nums).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  return '';
}

// --- RFC-4180 CSV & Markdown Export / Import ---

export function parseRfc4180Csv(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"' && raw[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && raw[i + 1] === '\n') i++;
        row.push(cell);
        if (row.some((c) => c.trim().length > 0)) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim().length > 0)) rows.push(row);
  return rows;
}

export function exportDbToCsv(db: ResearchDatabase, rows: DbRowRecord[]): string {
  const escCsv = (val: string): string =>
    /[",\n\r]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
  const header = db.properties.map((p) => escCsv(p.name)).join(',');
  const lines = rows.map((r) =>
    db.properties
      .map((p) => {
        if (p.type === 'formula' || p.type === 'rollup' || p.type === 'relation') return escCsv(cellDisplayText(db, r, p));
        const v = r.cells[p.id];
        return escCsv(Array.isArray(v) ? v.join('; ') : String(v ?? ''));
      })
      .join(',')
  );
  return [header, ...lines].join('\n');
}

export function exportDbToMarkdownTable(db: ResearchDatabase, rows: DbRowRecord[]): string {
  const hdr = `| ${db.properties.map((p) => p.name).join(' | ')} |`;
  const sep = `| ${db.properties.map(() => '---').join(' | ')} |`;
  const body = rows.map(
    (r) =>
      `| ${db.properties
        .map((p) => {
          const val = cellDisplayText(db, r, p);
          return val.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
        })
        .join(' | ')} |`
  );
  return `# ${db.name}\n\n${[hdr, sep, ...body].join('\n')}\n`;
}
