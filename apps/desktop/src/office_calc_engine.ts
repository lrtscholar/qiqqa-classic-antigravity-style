// Spreadsheet formula engine for the Calc sheet.
import { computeDescriptives, computeOlsRegression, fmtNum, spreadsheetTTest } from './office_math';
import type { CalcState } from './office_types';

// ============================================================================
// Calc Spreadsheet Formula Engine
// ============================================================================

export function colIdxToLabel(col: number): string {
  let n = col;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s || 'A';
}

function labelToColIdx(lbl: string): number {
  let col = 0;
  const up = lbl.toUpperCase().trim();
  for (let i = 0; i < up.length; i++) {
    col = col * 26 + (up.charCodeAt(i) - 64);
  }
  return col;
}

function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  return { col: labelToColIdx(m[1]), row: parseInt(m[2], 10) };
}

function splitTopLevelArgs(argStr: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inQuotes = false;
  let cur = '';
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === '"') inQuotes = !inQuotes;
    if (!inQuotes) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if ((ch === ',' || ch === ';') && depth === 0) {
        out.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim().length > 0) out.push(cur.trim());
  return out;
}

export function evaluateSpreadsheetGrid(state: CalcState): Record<string, string> {
  const memo: Record<string, string> = {};
  const visiting = new Set<string>();

  const evalCell = (r: number, c: number): string => {
    const key = `${r}:${c}`;
    if (key in memo) return memo[key];
    if (visiting.has(key)) return '#CYCLE!';
    const raw = (state.cells[key] ?? '').trim();
    if (!raw.startsWith('=')) {
      memo[key] = raw;
      return raw;
    }
    visiting.add(key);
    const res = evalExpr(raw.slice(1).trim());
    visiting.delete(key);
    memo[key] = res;
    return res;
  };

  const expandNumericRange = (token: string): number[] => {
    const parts = token.split(':');
    if (parts.length === 2) {
      const a = parseCellRef(parts[0]);
      const b = parseCellRef(parts[1]);
      if (a && b) {
        const r1 = Math.min(a.row, b.row);
        const r2 = Math.max(a.row, b.row);
        const c1 = Math.min(a.col, b.col);
        const c2 = Math.max(a.col, b.col);
        const nums: number[] = [];
        for (let rr = r1; rr <= r2; rr++) {
          for (let cc = c1; cc <= c2; cc++) {
            const v = Number(evalCell(rr, cc));
            if (Number.isFinite(v) && evalCell(rr, cc) !== '') nums.push(v);
          }
        }
        return nums;
      }
    }
    const single = parseCellRef(token);
    if (single) {
      const sv = evalCell(single.row, single.col);
      const nv = Number(sv);
      return sv !== '' && Number.isFinite(nv) ? [nv] : [];
    }
    const val = Number(evalExpr(token));
    return Number.isFinite(val) ? [val] : [];
  };

  const evalArith = (expr: string): number => {
    // Replace cell references with their evaluated numeric values
    const substituted = expr.replace(/\$?[A-Za-z]+\$?\d+/g, (match) => {
      const ref = parseCellRef(match);
      if (!ref) return '0';
      const v = Number(evalCell(ref.row, ref.col));
      return Number.isFinite(v) ? String(v) : '0';
    });
    // Safe recursive-descent arithmetic parser (+, -, *, /, ^, parentheses)
    let pos = 0;
    const s = substituted.replace(/\s+/g, '');
    const parseAddSub = (): number => {
      let left = parseMulDiv();
      while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
        const op = s[pos++];
        const right = parseMulDiv();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };
    const parseMulDiv = (): number => {
      let left = parsePow();
      while (pos < s.length && (s[pos] === '*' || s[pos] === '/')) {
        const op = s[pos++];
        const right = parsePow();
        left = op === '*' ? left * right : Math.abs(right) > 1e-15 ? left / right : NaN;
      }
      return left;
    };
    const parsePow = (): number => {
      let base = parseUnary();
      if (pos < s.length && s[pos] === '^') {
        pos++;
        const exp = parsePow();
        base = Math.pow(base, exp);
      }
      return base;
    };
    const parseUnary = (): number => {
      if (s[pos] === '+') {
        pos++;
        return parseUnary();
      }
      if (s[pos] === '-') {
        pos++;
        return -parseUnary();
      }
      if (s[pos] === '(') {
        pos++;
        const val = parseAddSub();
        if (s[pos] === ')') pos++;
        return val;
      }
      const start = pos;
      while (pos < s.length && /[0-9.eE]/.test(s[pos])) {
        pos++;
        if ((s[pos - 1] === 'e' || s[pos - 1] === 'E') && (s[pos] === '+' || s[pos] === '-')) pos++;
      }
      return parseFloat(s.slice(start, pos));
    };
    return parseAddSub();
  };

  const evalCondition = (cond: string): boolean => {
    const ops = ['>=', '<=', '<>', '!=', '=', '>', '<'];
    for (const op of ops) {
      const idx = cond.indexOf(op);
      if (idx > 0) {
        const lhsRaw = evalExpr(cond.slice(0, idx).trim());
        const rhsRaw = evalExpr(cond.slice(idx + op.length).trim());
        const ln = Number(lhsRaw);
        const rn = Number(rhsRaw);
        const bothNum = lhsRaw !== '' && rhsRaw !== '' && Number.isFinite(ln) && Number.isFinite(rn);
        switch (op) {
          case '>=': return bothNum ? ln >= rn : lhsRaw >= rhsRaw;
          case '<=': return bothNum ? ln <= rn : lhsRaw <= rhsRaw;
          case '<>':
          case '!=': return bothNum ? Math.abs(ln - rn) > 1e-12 : lhsRaw !== rhsRaw;
          case '=': return bothNum ? Math.abs(ln - rn) <= 1e-12 : lhsRaw === rhsRaw;
          case '>': return bothNum ? ln > rn : lhsRaw > rhsRaw;
          case '<': return bothNum ? ln < rn : lhsRaw < rhsRaw;
          default: return false;
        }
      }
    }
    return Boolean(Number(evalExpr(cond)));
  };

  const evalExpr = (expr: string): string => {
    const trimmed = expr.trim();
    if (/^".*"$/.test(trimmed)) return trimmed.slice(1, -1);

    // Check top-level function call FUNC(...)
    const fnMatch = /^([A-Za-z][A-Za-z0-9._]*)\(([\s\S]*)\)$/.exec(trimmed);
    if (fnMatch) {
      // Verify parentheses balance to end
      const body = fnMatch[2];
      let depth = 0;
      let balanced = true;
      for (let i = 0; i < body.length; i++) {
        if (body[i] === '(') depth++;
        else if (body[i] === ')') {
          depth--;
          if (depth < 0) {
            balanced = false;
            break;
          }
        }
      }
      if (balanced && depth === 0) {
        const fn = fnMatch[1].toUpperCase();
        const args = splitTopLevelArgs(body);
        const allNums = () => args.flatMap((a) => expandNumericRange(a));

        switch (fn) {
          case 'SUM': {
            const ns = allNums();
            const total = ns.reduce((a, b) => a + b, 0);
            return Number.isInteger(total) ? String(total) : fmtNum(total, 3);
          }
          case 'COUNT':
          case 'COUNTA': {
            return String(allNums().length);
          }
          case 'AVERAGE':
          case 'MEAN': {
            const d = computeDescriptives(allNums());
            return d.n > 0 ? fmtNum(d.mean, 3) : '#DIV/0!';
          }
          case 'MEDIAN': {
            const d = computeDescriptives(allNums());
            return d.n > 0 ? fmtNum(d.median, 3) : '#N/A';
          }
          case 'STDEV':
          case 'STDEV.S': {
            const d = computeDescriptives(allNums());
            return d.n > 1 ? fmtNum(d.sd, 3) : '#DIV/0!';
          }
          case 'SE': {
            const d = computeDescriptives(allNums());
            return d.n > 1 ? fmtNum(d.se, 3) : '#DIV/0!';
          }
          case 'MIN': {
            const d = computeDescriptives(allNums());
            return d.n > 0 ? fmtNum(d.min, 3) : '#N/A';
          }
          case 'MAX': {
            const d = computeDescriptives(allNums());
            return d.n > 0 ? fmtNum(d.max, 3) : '#N/A';
          }
          case 'CORREL': {
            if (args.length < 2) return '#ARG!';
            const xs = expandNumericRange(args[0]);
            const ys = expandNumericRange(args[1]);
            const ols = computeOlsRegression(xs, ys);
            return ols ? fmtNum(ols.r, 4) : '#N/A';
          }
          case 'SLOPE': {
            if (args.length < 2) return '#ARG!';
            // Excel/Calc syntax: SLOPE(known_y's, known_x's)
            const ys = expandNumericRange(args[0]);
            const xs = expandNumericRange(args[1]);
            const ols = computeOlsRegression(xs, ys);
            return ols ? fmtNum(ols.beta, 4) : '#N/A';
          }
          case 'INTERCEPT': {
            if (args.length < 2) return '#ARG!';
            const ys = expandNumericRange(args[0]);
            const xs = expandNumericRange(args[1]);
            const ols = computeOlsRegression(xs, ys);
            return ols ? fmtNum(ols.alpha, 4) : '#N/A';
          }
          case 'RSQ': {
            if (args.length < 2) return '#ARG!';
            const xs = expandNumericRange(args[0]);
            const ys = expandNumericRange(args[1]);
            const ols = computeOlsRegression(xs, ys);
            return ols ? fmtNum(ols.r2, 4) : '#N/A';
          }
          case 'T.TEST':
          case 'TTEST': {
            // Same signature as Excel and LibreOffice: T.TEST(array1, array2, tails, type).
            if (args.length !== 4) return '#ARG!';
            const g1 = expandNumericRange(args[0]);
            const g2 = expandNumericRange(args[1]);
            const p = spreadsheetTTest(g1, g2, Number(evalExpr(args[2])), Number(evalExpr(args[3])));
            return p === null ? '#NUM!' : fmtNum(p, 4);
          }
          case 'NPV': {
            if (args.length < 2) return '#ARG!';
            const rate = Number(evalExpr(args[0]));
            const cfs = args.slice(1).flatMap((a) => expandNumericRange(a));
            if (!Number.isFinite(rate) || rate <= -1) return '#VALUE!';
            let npv = 0;
            for (let t = 0; t < cfs.length; t++) {
              npv += cfs[t] / Math.pow(1 + rate, t + 1);
            }
            return fmtNum(npv, 2);
          }
          case 'IF': {
            if (args.length < 2) return '#ARG!';
            const ok = evalCondition(args[0]);
            const branch = ok ? args[1] : args[2] ?? '""';
            return evalExpr(branch);
          }
          default:
            return `#NAME?(${fn})`;
        }
      }
    }

    const singleRef = parseCellRef(trimmed);
    if (singleRef) return evalCell(singleRef.row, singleRef.col);

    const numVal = evalArith(trimmed);
    return Number.isFinite(numVal) ? fmtNum(numVal, 3).replace(/\.?0+$/, '') || '0' : '#ERR!';
  };

  for (let r = 1; r <= state.rowCount; r++) {
    for (let c = 1; c <= state.colCount; c++) {
      evalCell(r, c);
    }
  }
  return memo;
}
