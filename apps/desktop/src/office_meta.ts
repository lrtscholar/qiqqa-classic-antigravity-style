// Meta-analysis (DerSimonian-Laird and fixed effect), Egger's test, GRIM, StatCheck, kappa, power and effect-size conversion.
import {
  chi2PValue,
  computeOlsRegression,
  correlTwoTailedP,
  fDistPValue,
  normCdf,
  normInv,
  normTwoTailedP,
  tCritTwoTailed,
  tDistTwoTailedP,
} from './office_math';
import type { MetaModel, MetaStudyRow, PrismaStatsState } from './office_types';

// ============================================================================
// Meta-Analysis (DerSimonian-Laird & Fixed), Egger, GRIM, StatCheck, Kappa & Power
// ============================================================================

interface ResolvedMetaStudy {
  id: string;
  label: string;
  subgroup: string;
  yi: number;
  sei: number;
  ciLow: number;
  ciHigh: number;
  weightPct: number;
}

export interface MetaAnalysisOutput {
  k: number;
  studies: ResolvedMetaStudy[];
  pooled: number;
  sePooled: number;
  ciLow: number;
  ciHigh: number;
  zStat: number;
  pValue: number;
  /** 'z' for the Wald test; 't' with testDf degrees of freedom for Knapp–Hartung. */
  testKind: 'z' | 't';
  testDf: number;
  qStat: number;
  qDf: number;
  qPValue: number;
  i2Pct: number;
  tau2: number;
  predLow: number;
  predHigh: number;
  eggerIntercept: number;
  eggerSe: number;
  eggerT: number;
  eggerP: number;
  leaveOneOut: { omittedLabel: string; pooled: number; ciLow: number; ciHigh: number; pValue: number; i2Pct: number; tau2: number }[];
  /** Set when the included rows are on different scales; nothing is pooled then. */
  scaleConflict?: string;
}

export type MetaScale = 'SMD' | 'log OR' | 'Fisher z';

/** Label shown for each known scale (forest plot title, slide caption). */
export const META_SCALE_LABEL: Record<MetaScale, string> = { SMD: 'SMD (g)', 'log OR': 'log odds ratio', 'Fisher z': 'Fisher z (from r)' };

/** The known scale a measure label names, or null for a label this app can't classify. */
export function labelScale(label: string): MetaScale | null {
  // Anchored patterns: a bare "OR", "r" or "d" inside other text is not enough to name a scale.
  const l = label.trim().toLowerCase();
  // A raw (unstandardised) mean difference is on the outcome's own units, never an SMD.
  if (/mean diff/.test(l) && !/standardi[sz]ed/.test(l)) return null;
  if (/\bodds ratio|^log[- ]?or$|^lor$|\(log or\)/.test(l)) return 'log OR';
  if (/fisher|correlation|^r$|^z$|\(r\)|from r\b|\(z\)/.test(l)) return 'Fisher z';
  if (/\bsmd\b|hedges|cohen|standardi[sz]ed mean|^g$|^d$|\(g\)|\(d\)/.test(l)) return 'SMD';
  return null;
}

/**
 * The scale a row is on. Two-group means and 2×2 rows fix their own scale; a direct row is on the
 * scale its measure label names, or on that label itself when the label is not one this app knows.
 */
export function metaRowScale(s: MetaStudyRow, measureLabel: string): string {
  if (s.inputMode === 'raw_means') return 'SMD';
  if (s.inputMode === 'binary_2x2') return 'log OR';
  return labelScale(measureLabel) ?? (measureLabel.trim() || 'unlabelled');
}

/**
 * Label for the pooled measure: when no direct row is included the row types fix it, otherwise
 * it is the label the user set for their direct rows.
 */
export function effectiveMeasureLabel(studies: MetaStudyRow[], measureLabel: string): string {
  const used = studies.filter((s) => s.included && isMetaStudyComplete(s));
  if (used.length > 0 && used.every((s) => s.inputMode !== 'direct')) {
    const sc = metaRowScale(used[0], measureLabel) as MetaScale;
    return META_SCALE_LABEL[sc] ?? measureLabel;
  }
  return measureLabel;
}

/** "Author (Year)", with "n.d." when the year is unknown. */
export function metaStudyLabel(s: Pick<MetaStudyRow, 'studyLabel' | 'year'>): string {
  return `${s.studyLabel.trim() || 'Unnamed study'} (${s.year > 0 ? s.year : 'n.d.'})`;
}

/** Explains why the included rows can't be pooled together, or returns null when they can. */
export function metaScaleConflict(studies: MetaStudyRow[], measureLabel: string): string | null {
  const scales = new Set<string>();
  for (const s of studies) {
    if (!s.included || !isMetaStudyComplete(s)) continue;
    scales.add(metaRowScale(s, measureLabel));
  }
  if (scales.size < 2) return null;
  return `The included studies mix ${[...scales].join(' and ')} rows (direct rows count as “${measureLabel}”). Pooling them would add numbers on different scales, so nothing is pooled until every included row uses one scale.`;
}

/** True when a row has the numbers its input mode needs (an SE above 0, or two groups of 2+ with SDs). */
export function isMetaStudyComplete(s: MetaStudyRow): boolean {
  if (s.inputMode === 'direct') return Number.isFinite(s.yi) && Number.isFinite(s.sei) && s.sei > 0;
  if (s.inputMode === 'binary_2x2') {
    const e1 = s.e1 ?? -1;
    const e2 = s.e2 ?? -1;
    const valid = Number.isInteger(e1) && Number.isInteger(e2) && s.n1 >= 1 && s.n2 >= 1 && e1 >= 0 && e2 >= 0 && e1 <= s.n1 && e2 <= s.n2;
    // Studies with no events (or only events) in both arms carry no information about the odds ratio.
    return valid && !(e1 === 0 && e2 === 0) && !(e1 === s.n1 && e2 === s.n2);
  }
  return s.n1 >= 2 && s.n2 >= 2 && s.sd1 > 0 && s.sd2 > 0 && Number.isFinite(s.m1) && Number.isFinite(s.m2);
}

export function resolveHedgesGFromRaw(s: MetaStudyRow): { yi: number; sei: number } {
  if (s.inputMode === 'direct') {
    return { yi: s.yi, sei: Math.max(0.001, s.sei) };
  }
  if (s.inputMode === 'binary_2x2') return logOddsRatioFrom2x2(s.e1 ?? 0, s.n1, s.e2 ?? 0, s.n2);
  const n1 = Math.max(2, s.n1);
  const n2 = Math.max(2, s.n2);
  const df = n1 + n2 - 2;
  const sp = Math.sqrt(((n1 - 1) * s.sd1 * s.sd1 + (n2 - 1) * s.sd2 * s.sd2) / df);
  if (sp <= 1e-12) return { yi: 0, sei: 0.2 };
  const d = (s.m1 - s.m2) / sp;
  const jCorr = 1 - 3 / (4 * df - 1);
  const g = jCorr * d;
  const varD = (n1 + n2) / (n1 * n2) + (d * d) / (2 * (n1 + n2));
  const seG = Math.sqrt(Math.max(1e-8, jCorr * jCorr * varD));
  return { yi: g, sei: seG };
}

/**
 * Log odds ratio and its SE from a 2×2 table (events/total per arm). When any cell is 0,
 * 0.5 is added to every cell (the usual continuity correction).
 */
export function logOddsRatioFrom2x2(e1: number, n1: number, e2: number, n2: number): { yi: number; sei: number } {
  let a = e1;
  let b = n1 - e1;
  let c = e2;
  let d = n2 - e2;
  if (a === 0 || b === 0 || c === 0 || d === 0) {
    a += 0.5; b += 0.5; c += 0.5; d += 0.5;
  }
  return { yi: Math.log((a * d) / (b * c)), sei: Math.sqrt(1 / a + 1 / b + 1 / c + 1 / d) };
}

/**
 * Restricted maximum-likelihood τ² by the fixed-point iteration
 * τ² ← Σw²[(y − μ)² − v] / Σw² + 1/Σw, w = 1/(v + τ²) (Viechtbauer, 2005), started at the
 * DerSimonian–Laird value and truncated at 0. Matches metafor's rma(method = "REML").
 */
export function remlTau2(items: { yi: number; sei: number }[], start: number): number {
  if (items.length < 2) return 0;
  const v = items.map((it) => it.sei * it.sei);
  let tau2 = Math.max(0, start);
  for (let iter = 0; iter < 500; iter++) {
    const w = v.map((vi) => 1 / (vi + tau2));
    const sw = w.reduce((a, b) => a + b, 0);
    const mu = items.reduce((acc, it, i) => acc + w[i] * it.yi, 0) / sw;
    const sw2 = w.reduce((a, b) => a + b * b, 0);
    const num = items.reduce((acc, it, i) => acc + w[i] * w[i] * ((it.yi - mu) ** 2 - v[i]), 0);
    const next = Math.max(0, num / sw2 + 1 / sw);
    if (Math.abs(next - tau2) < 1e-10) return next;
    tau2 = next;
  }
  return tau2;
}

export function runPoolCore(
  items: { id: string; label: string; subgroup: string; yi: number; sei: number }[],
  model: MetaModel,
  nullValue: number,
  ci: 'z' | 'hk' = 'z'
): Omit<MetaAnalysisOutput, 'eggerIntercept' | 'eggerSe' | 'eggerT' | 'eggerP' | 'leaveOneOut'> {
  const k = items.length;
  if (k === 0) {
    return {
      k: 0, studies: [], pooled: 0, sePooled: 0, ciLow: 0, ciHigh: 0, zStat: 0, pValue: 1, testKind: 'z', testDf: 0,
      qStat: 0, qDf: 0, qPValue: 1, i2Pct: 0, tau2: 0, predLow: 0, predHigh: 0,
    };
  }
  const zCrit = 1.959964;
  const wFixed = items.map((it) => 1 / (it.sei * it.sei));
  const sumWF = wFixed.reduce((a, b) => a + b, 0);
  const sumWF2 = wFixed.reduce((a, b) => a + b * b, 0);
  const thetaFE = items.reduce((acc, it, idx) => acc + wFixed[idx] * it.yi, 0) / sumWF;

  const qStat = items.reduce((acc, it, idx) => acc + wFixed[idx] * Math.pow(it.yi - thetaFE, 2), 0);
  const qDf = Math.max(0, k - 1);
  const qPValue = qDf > 0 ? chi2PValue(qStat, qDf) : 1;
  const i2Pct = qStat > qDf && qStat > 0 ? ((qStat - qDf) / qStat) * 100 : 0;
  const cConst = sumWF - sumWF2 / sumWF;
  const tau2DL = qDf > 0 && cConst > 1e-12 ? Math.max(0, (qStat - qDf) / cConst) : 0;

  const isRandom = model !== 'fixed_iv';
  const tau2Reml = model === 'random_reml' ? remlTau2(items, tau2DL) : tau2DL;
  const tau2Random = model === 'random_reml' ? tau2Reml : tau2DL;
  const tau2Used = isRandom ? tau2Random : 0;
  const wStar = items.map((it) => 1 / (it.sei * it.sei + tau2Used));
  const sumWStar = wStar.reduce((a, b) => a + b, 0);
  const pooled = items.reduce((acc, it, idx) => acc + wStar[idx] * it.yi, 0) / sumWStar;
  let sePooled = 1 / Math.sqrt(sumWStar);
  let crit = zCrit;
  let testKind: 'z' | 't' = 'z';
  let testDf = 0;
  if (ci === 'hk' && isRandom && k >= 2) {
    // Knapp–Hartung: rescale the variance by the weighted residual spread and use t(k − 1).
    const qStar = items.reduce((acc, it, idx) => acc + wStar[idx] * Math.pow(it.yi - pooled, 2), 0) / (k - 1);
    sePooled = Math.sqrt(qStar / sumWStar);
    testKind = 't';
    testDf = k - 1;
    crit = tCritTwoTailed(0.05, testDf);
  }
  const ciLow = pooled - crit * sePooled;
  const ciHigh = pooled + crit * sePooled;
  const zStat = sePooled > 0 ? (pooled - nullValue) / sePooled : 0;
  const pValue = testKind === 't' ? tDistTwoTailedP(zStat, testDf) : normTwoTailedP(zStat);

  // 95% prediction interval (Higgins, Thompson & Spiegelhalter, 2009): pooled ± t(k − 2) ×
  // √(SE² + τ²). It needs k ≥ 3; with fewer studies the z critical value is a stand-in.
  const tPred = k >= 3 ? tCritTwoTailed(0.05, k - 2) : zCrit;
  const sdPred = Math.sqrt(sePooled * sePooled + tau2Random);
  const predLow = pooled - tPred * sdPred;
  const predHigh = pooled + tPred * sdPred;

  const studies: ResolvedMetaStudy[] = items.map((it, idx) => ({
    id: it.id,
    label: it.label,
    subgroup: it.subgroup,
    yi: it.yi,
    sei: it.sei,
    ciLow: it.yi - zCrit * it.sei,
    ciHigh: it.yi + zCrit * it.sei,
    weightPct: (wStar[idx] / sumWStar) * 100,
  }));

  return {
    k, studies, pooled, sePooled, ciLow, ciHigh, zStat, pValue, testKind, testDf,
    qStat, qDf, qPValue, i2Pct, tau2: tau2Random, predLow, predHigh,
  };
}

export function computeMetaAnalysis(state: PrismaStatsState): MetaAnalysisOutput {
  const scaleConflict = metaScaleConflict(state.metaStudies, state.metaMeasureLabel);
  const active = state.metaStudies
    .filter((s) => !scaleConflict && s.included && isMetaStudyComplete(s))
    .map((s) => {
      const r = resolveHedgesGFromRaw(s);
      return {
        id: s.id,
        label: metaStudyLabel(s),
        subgroup: s.subgroup,
        yi: r.yi,
        sei: r.sei,
      };
    });

  const ci = state.metaCi ?? 'z';
  const core = runPoolCore(active, state.metaModel, state.metaNullValue, ci);

  // Egger's funnel asymmetry regression: SND_i = yi/sei regressed on Prec_i = 1/sei
  // Intercept alpha tests asymmetry!
  let eggerIntercept = 0;
  let eggerSe = 0;
  let eggerT = 0;
  let eggerP = 1;
  if (active.length >= 3) {
    const prec = active.map((it) => 1 / it.sei);
    const snd = active.map((it) => it.yi / it.sei);
    const ols = computeOlsRegression(prec, snd);
    if (ols) {
      eggerIntercept = ols.alpha;
      eggerSe = ols.seAlpha;
      eggerT = eggerSe > 1e-12 ? eggerIntercept / eggerSe : 0;
      eggerP = eggerSe > 1e-12 ? tDistTwoTailedP(eggerT, ols.df) : 1;
    }
  }

  // Leave-one-out sensitivity
  const leaveOneOut = active.length >= 2
    ? active.map((omitted, idx) => {
        const subset = active.filter((_, j) => j !== idx);
        const subRes = runPoolCore(subset, state.metaModel, state.metaNullValue, ci);
        return {
          omittedLabel: omitted.label,
          pooled: subRes.pooled,
          ciLow: subRes.ciLow,
          ciHigh: subRes.ciHigh,
          pValue: subRes.pValue,
          i2Pct: subRes.i2Pct,
          tau2: subRes.tau2,
        };
      })
    : [];

  return { ...core, eggerIntercept, eggerSe, eggerT, eggerP, leaveOneOut, ...(scaleConflict ? { scaleConflict } : {}) };
}

// --- Subgroup analysis: pooled estimate per subgroup and the test for subgroup differences ---
export interface SubgroupResult {
  name: string;
  k: number;
  pooled: number;
  sePooled: number;
  ciLow: number;
  ciHigh: number;
  i2Pct: number;
  tau2: number;
}

export interface SubgroupAnalysisOutput {
  groups: SubgroupResult[];
  /** Q_between = Σ w_g (θ_g − θ̄)², w_g = 1/SE_g² (RevMan "Test for subgroup differences"). */
  qBetween: number;
  dfBetween: number;
  pBetween: number;
  /** I² for subgroup differences, in percent. */
  i2Between: number;
}

/**
 * Pools each subgroup separately (its own τ² under random effects) and tests whether the
 * subgroup estimates differ. Needs at least two subgroups; returns null otherwise.
 */
export function computeSubgroupAnalysis(
  items: { id: string; label: string; subgroup: string; yi: number; sei: number }[],
  model: MetaModel,
  nullValue: number,
  ci: 'z' | 'hk' = 'z'
): SubgroupAnalysisOutput | null {
  const byName = new Map<string, typeof items>();
  for (const it of items) {
    const name = it.subgroup.trim() || 'Unassigned';
    const list = byName.get(name) ?? [];
    list.push(it);
    byName.set(name, list);
  }
  if (byName.size < 2) return null;
  const groups: SubgroupResult[] = [...byName.entries()].map(([name, list]) => {
    const r = runPoolCore(list, model, nullValue, ci);
    return { name, k: r.k, pooled: r.pooled, sePooled: r.sePooled, ciLow: r.ciLow, ciHigh: r.ciHigh, i2Pct: r.i2Pct, tau2: r.tau2 };
  });
  const w = groups.map((g) => 1 / (g.sePooled * g.sePooled));
  const sumW = w.reduce((a, b) => a + b, 0);
  const mean = groups.reduce((a, g, i) => a + w[i] * g.pooled, 0) / sumW;
  const qBetween = groups.reduce((a, g, i) => a + w[i] * (g.pooled - mean) ** 2, 0);
  const dfBetween = groups.length - 1;
  const pBetween = chi2PValue(qBetween, dfBetween);
  const i2Between = qBetween > dfBetween ? ((qBetween - dfBetween) / qBetween) * 100 : 0;
  return { groups, qBetween, dfBetween, pBetween, i2Between };
}

// --- GRIM Granularity Checker (Brown & Heathers 2017) ---
interface GrimAuditResult {
  n: number;
  items: number;
  reportedMean: string;
  decimals: number;
  applicable: boolean;
  consistent: boolean;
  matchingSums: number[];
  nearestPossible: string[];
}

export function checkGrim(n: number, items: number, meanStr: string): GrimAuditResult {
  const clean = meanStr.trim();
  const dotIdx = clean.indexOf('.');
  const decimals = dotIdx >= 0 ? clean.length - dotIdx - 1 : 0;
  const val = parseFloat(clean);
  const denom = Math.max(1, Math.round(n) * Math.max(1, Math.round(items)));
  const scale = Math.pow(10, decimals);
  const applicable = denom <= scale;
  if (!Number.isFinite(val) || n < 1) {
    return { n, items, reportedMean: clean, decimals, applicable: false, consistent: false, matchingSums: [], nearestPossible: [] };
  }
  const centerSum = Math.round(val * denom);
  const matchingSums: number[] = [];
  const nearestSet = new Set<string>();
  for (let s = Math.max(0, centerSum - 2); s <= centerSum + 2; s++) {
    const exactMean = s / denom;
    const roundedHalfUp = (Math.round((exactMean + 1e-12) * scale) / scale).toFixed(decimals);
    const roundedHalfDown = (Math.ceil(exactMean * scale - 0.5 - 1e-12) / scale).toFixed(decimals);
    nearestSet.add(roundedHalfUp);
    if (roundedHalfUp === val.toFixed(decimals) || roundedHalfDown === val.toFixed(decimals)) {
      matchingSums.push(s);
    }
  }
  return {
    n,
    items,
    reportedMean: val.toFixed(decimals),
    decimals,
    applicable,
    consistent: matchingSums.length > 0,
    matchingSums,
    nearestPossible: Array.from(nearestSet).slice(0, 4),
  };
}

// --- StatCheck Exact p-Value Consistency Auditor ---
interface StatCheckHit {
  rawMatch: string;
  testType: 't' | 'F' | 'r' | 'χ²' | 'z';
  dfLabel: string;
  statVal: number;
  reportedOp: '=' | '<' | '>';
  reportedP: number;
  exactP: number;
  minBoundP: number;
  maxBoundP: number;
  verdict: 'Consistent' | 'Minor Discrepancy' | 'GROSS DECISION ERROR';
}

function countDecimals(numStr: string): number {
  const clean = numStr.trim().replace(/^[+-]/, '');
  const idx = clean.indexOf('.');
  return idx >= 0 ? clean.length - idx - 1 : 0;
}

export function runStatCheckOnText(text: string): StatCheckHit[] {
  const hits: StatCheckHit[] = [];
  const alpha = 0.05;

  const evaluateHit = (
    rawMatch: string,
    testType: StatCheckHit['testType'],
    dfLabel: string,
    statStr: string,
    opStr: string,
    pStr: string,
    computeP: (statAbs: number) => number
  ) => {
    const statVal = parseFloat(statStr);
    const reportedP = parseFloat(pStr);
    if (!Number.isFinite(statVal) || !Number.isFinite(reportedP)) return;
    const dec = countDecimals(statStr);
    const halfUnit = 0.5 * Math.pow(10, -dec);
    const absS = Math.abs(statVal);
    const exactP = computeP(absS);
    const pLowStat = computeP(Math.max(0, absS - halfUnit));
    const pHighStat = computeP(absS + halfUnit);
    const minBoundP = Math.min(pLowStat, pHighStat);
    const maxBoundP = Math.max(pLowStat, pHighStat);

    const pDec = countDecimals(pStr);
    const pHalf = 0.5 * Math.pow(10, -pDec);
    const reportedOp: '=' | '<' | '>' = opStr === '<' ? '<' : opStr === '>' ? '>' : '=';

    let isConsistent = false;
    if (reportedOp === '=') {
      isConsistent = reportedP + pHalf >= minBoundP - 1e-6 && reportedP - pHalf <= maxBoundP + 1e-6;
    } else if (reportedOp === '<') {
      isConsistent = minBoundP < reportedP + 1e-6;
    } else {
      isConsistent = maxBoundP > reportedP - 1e-6;
    }

    const claimedSig =
      (reportedOp === '<' && reportedP <= alpha) ||
      (reportedOp === '=' && reportedP < alpha);
    const trulySig = exactP < alpha;
    const decisionFlip = !isConsistent && claimedSig !== trulySig;

    hits.push({
      rawMatch,
      testType,
      dfLabel,
      statVal,
      reportedOp,
      reportedP,
      exactP,
      minBoundP,
      maxBoundP,
      verdict: isConsistent ? 'Consistent' : decisionFlip ? 'GROSS DECISION ERROR' : 'Minor Discrepancy',
    });
  };

  // 1. t(df) = val, p [=< >] pval
  const tRe = /\bt\s*\(\s*(\d+(?:\.\d+)?)\s*\)\s*=\s*([+-]?\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(\d*\.?\d+)/gi;
  let m: RegExpExecArray | null;
  while ((m = tRe.exec(text)) !== null) {
    const df = parseFloat(m[1]);
    evaluateHit(m[0], 't', String(df), m[2], m[3], m[4], (s) => tDistTwoTailedP(s, df));
  }

  // 2. F(df1, df2) = val, p [=< >] pval
  const fRe = /\bF\s*\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)\s*=\s*(\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(\d*\.?\d+)/gi;
  while ((m = fRe.exec(text)) !== null) {
    const df1 = parseFloat(m[1]);
    const df2 = parseFloat(m[2]);
    evaluateHit(m[0], 'F', `${df1}, ${df2}`, m[3], m[4], m[5], (s) => fDistPValue(s, df1, df2));
  }

  // 3. r(df) = val, p [=< >] pval
  const rRe = /\br\s*\(\s*(\d+)\s*\)\s*=\s*([+-]?\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(\d*\.?\d+)/gi;
  while ((m = rRe.exec(text)) !== null) {
    const df = parseInt(m[1], 10);
    evaluateHit(m[0], 'r', String(df), m[2], m[3], m[4], (s) => correlTwoTailedP(Math.min(0.9999, s), df));
  }

  // 4. chi2 / χ²(df) = val, p [=< >] pval
  const chiRe = /(?:χ²|χ2|chi2|chi-square)\s*\(\s*(\d+)(?:\s*,\s*N\s*=\s*\d+)?\s*\)\s*=\s*(\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(\d*\.?\d+)/gi;
  while ((m = chiRe.exec(text)) !== null) {
    const df = parseInt(m[1], 10);
    evaluateHit(m[0], 'χ²', String(df), m[2], m[3], m[4], (s) => chi2PValue(s, df));
  }

  // 5. z = val, p [=< >] pval
  const zRe = /\bz\s*=\s*([+-]?\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(\d*\.?\d+)/gi;
  while ((m = zRe.exec(text)) !== null) {
    evaluateHit(m[0], 'z', '∞', m[1], m[2], m[3], (s) => normTwoTailedP(s));
  }

  return hits;
}

// --- Cohen's Kappa & PABAK ---
interface KappaStats {
  total: number;
  po: number;
  pe: number;
  kappa: number;
  seKappa: number;
  ciLow: number;
  ciHigh: number;
  pabak: number;
  prevalenceIdx: number;
  biasIdx: number;
  benchmark: string;
}

export function computeCohensKappa(a: number, b: number, c: number, d: number): KappaStats {
  const total = Math.max(1, a + b + c + d);
  const po = (a + d) / total;
  const pR1Inc = (a + b) / total;
  const pR2Inc = (a + c) / total;
  const pR1Exc = (c + d) / total;
  const pR2Exc = (b + d) / total;
  const pe = pR1Inc * pR2Inc + pR1Exc * pR2Exc;
  const denom = Math.max(1e-9, 1 - pe);
  const kappa = pe >= 0.999999 ? 1 : (po - pe) / denom;
  const seKappa = Math.sqrt(Math.max(0, (po * (1 - po)) / (total * denom * denom)));
  const ciLow = Math.max(-1, kappa - 1.959964 * seKappa);
  const ciHigh = Math.min(1, kappa + 1.959964 * seKappa);
  const pabak = 2 * po - 1;
  const prevalenceIdx = Math.abs(a - d) / total;
  const biasIdx = Math.abs(b - c) / total;
  const benchmark =
    kappa >= 0.81 ? 'Almost Perfect (0.81–1.00)' :
    kappa >= 0.61 ? 'Substantial (0.61–0.80)' :
    kappa >= 0.41 ? 'Moderate (0.41–0.60)' :
    kappa >= 0.21 ? 'Fair (0.21–0.40)' : 'Slight / Poor (< 0.21)';
  return { total, po, pe, kappa, seKappa, ciLow, ciHigh, pabak, prevalenceIdx, biasIdx, benchmark };
}

// --- Statistical Power & A-Priori Sample Size ---
export function computePowerAtN(
  kind: 'ttest2' | 'correl' | 'mult_reg',
  totalN: number,
  effect: number,
  alpha: number,
  predictors: number
): number {
  const eff = Math.max(0.01, Math.abs(effect));
  if (kind === 'ttest2') {
    const nPerGroup = totalN / 2;
    if (nPerGroup <= 2) return alpha;
    const df = Math.max(2, totalN - 2);
    const tCrit = tCritTwoTailed(alpha, df);
    const ncp = eff * Math.sqrt(nPerGroup / 2);
    return Math.min(0.9999, Math.max(alpha, 1 - normCdf(tCrit - ncp) + normCdf(-tCrit - ncp)));
  }
  if (kind === 'correl') {
    if (totalN <= 4) return alpha;
    const rc = Math.min(0.99, eff);
    const zr = 0.5 * Math.log((1 + rc) / (1 - rc));
    const zCrit = Math.abs(normInv(1 - alpha / 2));
    const ncp = zr * Math.sqrt(totalN - 3);
    return Math.min(0.9999, Math.max(alpha, 1 - normCdf(zCrit - ncp) + normCdf(-zCrit - ncp)));
  }
  // Multiple regression Cohen's f^2 with u predictors
  const u = Math.max(1, Math.round(predictors));
  const df2 = totalN - u - 1;
  if (df2 <= 2) return alpha;
  const lambda = eff * totalN;
  // Normal approximation to noncentral F(u, df2, lambda)
  const zCrit = Math.abs(normInv(1 - alpha));
  const meanApprox = Math.sqrt(Math.max(0, 2 * (u + lambda) - (u + 2 * lambda) / (u + lambda)));
  const critApprox = Math.sqrt(Math.max(0, 2 * u - 1)) + zCrit;
  return Math.min(0.9999, Math.max(alpha, normCdf(meanApprox - critApprox)));
}

export function solveRequiredSampleSize(
  kind: 'ttest2' | 'correl' | 'mult_reg',
  effect: number,
  alpha: number,
  targetPower: number,
  predictors: number
): number {
  const minN = kind === 'mult_reg' ? predictors + 6 : 8;
  for (let n = minN; n <= 5000; n += kind === 'ttest2' ? 2 : 1) {
    if (computePowerAtN(kind, n, effect, alpha, predictors) >= targetPower) {
      return n;
    }
  }
  return 5000;
}

// --- Universal Effect-Size Converter ---
interface ConvertedEffects {
  d: number;
  g: number;
  r: number;
  r2: number;
  or: number;
  logOr: number;
  cles: number;
  nnt: number;
}

export function convertEffectSizes(
  sourceKind: PrismaStatsState['convSourceKind'],
  val: number,
  sampleN: number
): ConvertedEffects {
  const n = Math.max(6, sampleN);
  const jCorr = 1 - 3 / (4 * (n - 2) - 1);
  const piOverRoot3 = Math.PI / Math.sqrt(3);
  let d = 0;
  switch (sourceKind) {
    case 'd':
      d = val;
      break;
    case 'g':
      d = val / jCorr;
      break;
    case 'r': {
      const rc = Math.max(-0.995, Math.min(0.995, val));
      d = (2 * rc) / Math.sqrt(1 - rc * rc);
      break;
    }
    case 'r2': {
      const r2c = Math.max(0, Math.min(0.99, val));
      const rPos = Math.sqrt(r2c);
      d = (2 * rPos) / Math.sqrt(1 - r2c);
      break;
    }
    case 'or': {
      const orc = Math.max(0.001, val);
      d = Math.log(orc) / piOverRoot3;
      break;
    }
    case 'logor':
      d = val / piOverRoot3;
      break;
  }
  const g = d * jCorr;
  const r = d / Math.sqrt(d * d + 4);
  const r2 = r * r;
  const logOr = d * piOverRoot3;
  const or = Math.exp(Math.max(-10, Math.min(10, logOr)));
  const cles = normCdf(d / Math.SQRT2);
  const cer = 0.2;
  const eer = normCdf(d + normInv(cer));
  const ard = Math.abs(eer - cer);
  const nnt = ard > 1e-5 ? 1 / ard : 999;
  return { d, g, r, r2, or, logOr, cles, nnt };
}
