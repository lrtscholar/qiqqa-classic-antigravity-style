// Reads effect sizes that a researcher typed into the Synthesis Matrix ("g = 0.45, SE = 0.12",
// "r = .32, n = 120", "OR = 1.8, 95% CI [1.2, 2.7]") and converts them to a common scale for
// the meta-analysis. Nothing is guessed: a paper without a readable effect size is skipped.

export type EffectFamily = 'SMD' | 'Fisher z' | 'log OR';

export interface ParsedEffect {
  family: EffectFamily;
  yi: number;
  sei: number;
  /** How the standard error was obtained, shown with the imported row. */
  how: string;
  /** The text the numbers were read from. */
  match: string;
}

const NUM = '([-+−]?(?:\\d+\\.?\\d*|\\.\\d+))';
const num = (s: string) => Number(s.replace('−', '-'));
const Z95 = 1.959964;

function findNum(text: string, label: string): number | null {
  const m = new RegExp(`(?:^|[^A-Za-z])(?:${label})(?![A-Za-z0-9_])\\s*(?:=|:|is)?\\s*${NUM}`, 'i').exec(text);
  return m ? num(m[1]) : null;
}

function findCi(text: string): [number, number] | null {
  const m = new RegExp(`(?:95\\s*%\\s*)?CI\\s*[:=]?\\s*[[(]?\\s*${NUM}\\s*(?:,|;|to|–|-|—)\\s*${NUM}\\s*[\\])]?`, 'i').exec(text);
  if (!m) return null;
  const lo = num(m[1]);
  const hi = num(m[2]);
  return Number.isFinite(lo) && Number.isFinite(hi) && hi > lo ? [lo, hi] : null;
}

/** Parses one cell of free text; returns null when no complete effect size (estimate + precision) is present. */
export function parseEffectSizeText(text: string): ParsedEffect | null {
  const t = text.replace(/\s+/g, ' ');
  const se = findNum(t, 'SE|s\\.e\\.|standard error|sei');
  const ci = findCi(t);
  const n1 = findNum(t, 'n1|n_1|n\\(treatment\\)|n_t');
  const n2 = findNum(t, 'n2|n_2|n\\(control\\)|n_c');
  const nTotal = findNum(t, 'N|n');

  // Standardised mean differences.
  const d = findNum(t, "Hedges'?\\s*g|Cohen'?s?\\s*d|SMD|g|d");
  if (d !== null) {
    if (se !== null && se > 0) return { family: 'SMD', yi: d, sei: se, how: 'reported SE', match: t };
    if (ci) return { family: 'SMD', yi: d, sei: (ci[1] - ci[0]) / (2 * Z95), how: 'SE from 95% CI', match: t };
    if (n1 !== null && n2 !== null && n1 > 1 && n2 > 1) {
      return { family: 'SMD', yi: d, sei: Math.sqrt((n1 + n2) / (n1 * n2) + (d * d) / (2 * (n1 + n2))), how: 'SE from group sizes', match: t };
    }
  }
  // Correlations → Fisher z.
  const r = findNum(t, 'r');
  if (r !== null && Math.abs(r) < 1) {
    const z = Math.atanh(r);
    if (nTotal !== null && nTotal > 3) return { family: 'Fisher z', yi: z, sei: 1 / Math.sqrt(nTotal - 3), how: 'Fisher z, SE from n', match: t };
    if (ci && Math.abs(ci[0]) < 1 && Math.abs(ci[1]) < 1) {
      return { family: 'Fisher z', yi: z, sei: (Math.atanh(ci[1]) - Math.atanh(ci[0])) / (2 * Z95), how: 'Fisher z, SE from 95% CI', match: t };
    }
  }
  // Odds ratios → log OR.
  const lor = findNum(t, 'log\\s*OR|lnOR|log odds ratio');
  if (lor !== null && se !== null && se > 0) return { family: 'log OR', yi: lor, sei: se, how: 'reported SE', match: t };
  const or = findNum(t, 'OR|odds ratio');
  if (or !== null && or > 0 && ci && ci[0] > 0) {
    return { family: 'log OR', yi: Math.log(or), sei: (Math.log(ci[1]) - Math.log(ci[0])) / (2 * Z95), how: 'log OR, SE from 95% CI', match: t };
  }
  // Already on the analysis scale.
  const yi = findNum(t, 'yi');
  if (yi !== null && se !== null && se > 0) return { family: 'SMD', yi, sei: se, how: 'reported yi and SE', match: t };
  return null;
}

export interface MatrixPaper {
  docId: string;
  label: string;
  year: number | null;
  /** Cell texts, most relevant column first. */
  cells: { column: string; text: string }[];
}

export interface MatrixImportRow {
  docId: string;
  label: string;
  year: number | null;
  effect: ParsedEffect;
  column: string;
}

export interface MatrixImportPlan {
  family: EffectFamily | null;
  rows: MatrixImportRow[];
  /** Papers with no readable effect size. */
  missing: string[];
  /** Papers whose effect size is on a different scale from the majority. */
  otherScale: string[];
}

/** Finds an effect size for each matrix paper and keeps the scale most papers use. */
export function planMatrixImport(papers: MatrixPaper[]): MatrixImportPlan {
  const found: MatrixImportRow[] = [];
  const missing: string[] = [];
  for (const p of papers) {
    let hit: MatrixImportRow | null = null;
    for (const c of p.cells) {
      const e = parseEffectSizeText(c.text);
      if (e) {
        hit = { docId: p.docId, label: p.label, year: p.year, effect: e, column: c.column };
        break;
      }
    }
    if (hit) found.push(hit);
    else missing.push(p.label);
  }
  const counts = new Map<EffectFamily, number>();
  for (const f of found) counts.set(f.effect.family, (counts.get(f.effect.family) ?? 0) + 1);
  const family = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    family,
    rows: found.filter((f) => f.effect.family === family),
    missing,
    otherScale: found.filter((f) => f.effect.family !== family).map((f) => f.label),
  };
}

/** Orders matrix columns so effect-size-like columns are read first. */
export function rankMatrixColumns<T extends { label: string }>(cols: T[]): T[] {
  const score = (l: string) => (/effect|metric|finding|result|estimate/i.test(l) ? 0 : /sample|dataset|method/i.test(l) ? 1 : 2);
  return [...cols].sort((a, b) => score(a.label) - score(b.label));
}
