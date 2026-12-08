// Pure statistics: special functions (Lanczos gamma, incomplete beta/gamma), distributions and tests.

// ============================================================================
// Pure Mathematical, Econometric & Exact Special-Function Engine
// ============================================================================

const LANCZOS_COEFFS: readonly number[] = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

function lnGamma(z: number): number {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  }
  const zm = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    x += LANCZOS_COEFFS[i] / (zm + i);
  }
  const t = zm + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

function erfcApprox(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? ans : 2 - ans;
}

export function normCdf(z: number): number {
  return 0.5 * erfcApprox(-z / Math.SQRT2);
}

export function normTwoTailedP(z: number): number {
  return Math.min(1, Math.max(0, erfcApprox(Math.abs(z) / Math.SQRT2)));
}

// Acklam's rational approximation for standard normal quantile
export function normInv(p: number): number {
  const pc = Math.min(1 - 1e-12, Math.max(1e-12, p));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (pc < pLow) {
    const q = Math.sqrt(-2 * Math.log(pc));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (pc <= pHigh) {
    const q = pc - 0.5;
    const r = q * q;
    return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - pc));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

// Regularized upper incomplete gamma Q(a, x) for exact Chi-Square p-values
function regUpperGammaQ(a: number, x: number): number {
  if (x <= 0 || a <= 0) return 1;
  const fpMin = 1e-30;
  const gln = lnGamma(a);
  if (x < a + 1) {
    let ap = a;
    let del = 1 / a;
    let sum = del;
    for (let n = 1; n <= 220; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 3e-14) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - gln);
    return Math.min(1, Math.max(0, 1 - p));
  }
  let b = x + 1 - a;
  let c = 1 / fpMin;
  let d = Math.abs(b) < fpMin ? 1 / fpMin : 1 / b;
  let h = d;
  for (let i = 1; i <= 220; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = b + an / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-14) break;
  }
  return Math.min(1, Math.max(0, Math.exp(-x + a * Math.log(x) - gln) * h));
}

export function chi2PValue(chi2: number, df: number): number {
  if (chi2 <= 0 || df <= 0) return 1;
  return regUpperGammaQ(df / 2, chi2 / 2);
}

function betacf(a: number, b: number, x: number): number {
  const fpMin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 220; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;

    aa = -((a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-14) break;
  }
  return h;
}

// Regularized incomplete beta I_x(a, b) via Lanczos + Lentz continued fraction
function regIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) {
    return Math.min(1, Math.max(0, (bt * betacf(a, b, x)) / a));
  }
  return Math.min(1, Math.max(0, 1 - (bt * betacf(b, a, 1 - x)) / b));
}

export function tDistTwoTailedP(tVal: number, df: number): number {
  if (df <= 0 || !Number.isFinite(tVal)) return 1;
  const x = df / (df + tVal * tVal);
  return regIncompleteBeta(x, df / 2, 0.5);
}

export function fDistPValue(fVal: number, df1: number, df2: number): number {
  if (fVal <= 0 || df1 <= 0 || df2 <= 0) return 1;
  const x = df2 / (df2 + df1 * fVal);
  return regIncompleteBeta(x, df2 / 2, df1 / 2);
}

export function correlTwoTailedP(r: number, df: number): number {
  if (df <= 0) return 1;
  const rc = Math.max(-0.9999999, Math.min(0.9999999, r));
  const t = (rc * Math.sqrt(df)) / Math.sqrt(1 - rc * rc);
  return tDistTwoTailedP(t, df);
}

export function tCritTwoTailed(alpha: number, df: number): number {
  if (df <= 0) return 1.959964;
  if (df > 5000) return Math.abs(normInv(1 - alpha / 2));
  const z = Math.abs(normInv(1 - alpha / 2));
  let t = z + (z * z * z + z) / (4 * df);
  for (let iter = 0; iter < 12; iter++) {
    const pCur = tDistTwoTailedP(t, df);
    const err = pCur - alpha;
    if (Math.abs(err) < 1e-11) break;
    // Two-tailed density: 2 * Gamma((df+1)/2) / (sqrt(df*pi)*Gamma(df/2)) * (1 + t^2/df)^(-(df+1)/2)
    const logPdf =
      Math.log(2) +
      lnGamma((df + 1) / 2) -
      0.5 * Math.log(df * Math.PI) -
      lnGamma(df / 2) -
      ((df + 1) / 2) * Math.log(1 + (t * t) / df);
    const pdf = Math.exp(logPdf);
    if (pdf <= 1e-20) break;
    t = Math.max(0.001, t + err / pdf);
  }
  return t;
}

export function fmtNum(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

export function fmtP(p: number): string {
  if (!Number.isFinite(p)) return '—';
  if (p < 0.0001) return '< .0001';
  if (p < 0.001) return '< .001';
  return p.toFixed(4).replace(/^0\./, '.');
}

export interface DescriptiveSummary {
  n: number;
  mean: number;
  sd: number;
  se: number;
  median: number;
  q1: number;
  q3: number;
  iqr: number;
  min: number;
  max: number;
  skew: number;
}

function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[Math.min(sorted.length - 1, base + 1)];
  return sorted[base] + rest * (next - sorted[base]);
}

export function computeDescriptives(vals: number[]): DescriptiveSummary {
  const clean = vals.filter((v) => Number.isFinite(v));
  const n = clean.length;
  if (n === 0) {
    return { n: 0, mean: 0, sd: 0, se: 0, median: 0, q1: 0, q3: 0, iqr: 0, min: 0, max: 0, skew: 0 };
  }
  const sorted = [...clean].sort((a, b) => a - b);
  const mean = clean.reduce((acc, v) => acc + v, 0) / n;
  const ss = clean.reduce((acc, v) => acc + (v - mean) * (v - mean), 0);
  const sd = n > 1 ? Math.sqrt(ss / (n - 1)) : 0;
  const se = n > 0 ? sd / Math.sqrt(n) : 0;
  const median = quantileSorted(sorted, 0.5);
  const q1 = quantileSorted(sorted, 0.25);
  const q3 = quantileSorted(sorted, 0.75);
  const m3 = clean.reduce((acc, v) => acc + Math.pow(v - mean, 3), 0) / n;
  const skew = sd > 1e-12 ? m3 / Math.pow(sd, 3) : 0;
  return {
    n,
    mean,
    sd,
    se,
    median,
    q1,
    q3,
    iqr: q3 - q1,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    skew,
  };
}

export interface OlsResult {
  n: number;
  alpha: number;
  beta: number;
  seAlpha: number;
  seBeta: number;
  tStat: number;
  pValue: number;
  r: number;
  r2: number;
  adjR2: number;
  fStat: number;
  sResid: number;
  meanX: number;
  sxx: number;
  df: number;
}

export function computeOlsRegression(xs: number[], ys: number[]): OlsResult | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const meanX = xs.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const meanY = ys.slice(0, n).reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx <= 1e-14) return null;
  const beta = sxy / sxx;
  const alpha = meanY - beta * meanX;
  let ssr = 0;
  for (let i = 0; i < n; i++) {
    const u = ys[i] - (alpha + beta * xs[i]);
    ssr += u * u;
  }
  const df = n - 2;
  const s2 = Math.max(0, ssr / df);
  const sResid = Math.sqrt(s2);
  const seBeta = Math.sqrt(s2 / sxx);
  const seAlpha = Math.sqrt(s2 * (1 / n + (meanX * meanX) / sxx));
  const tStat = seBeta > 1e-14 ? beta / seBeta : 0;
  const pValue = seBeta > 1e-14 ? tDistTwoTailedP(tStat, df) : 1;
  const r2 = syy > 1e-14 ? Math.max(0, Math.min(1, 1 - ssr / syy)) : 0;
  const r = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  const adjR2 = n > 2 ? 1 - ((1 - r2) * (n - 1)) / (n - 2) : r2;
  const fStat = tStat * tStat;
  return { n, alpha, beta, seAlpha, seBeta, tStat, pValue, r, r2, adjR2, fStat, sResid, meanX, sxx, df };
}

function welchTwoSampleTTestP(g1: number[], g2: number[]): { t: number; df: number; p: number } {
  const s1 = computeDescriptives(g1);
  const s2 = computeDescriptives(g2);
  if (s1.n < 2 || s2.n < 2) return { t: 0, df: 1, p: 1 };
  const v1 = (s1.sd * s1.sd) / s1.n;
  const v2 = (s2.sd * s2.sd) / s2.n;
  const denom = Math.sqrt(v1 + v2);
  if (denom <= 1e-14) return { t: 0, df: s1.n + s2.n - 2, p: 1 };
  const t = (s1.mean - s2.mean) / denom;
  const dfNum = (v1 + v2) * (v1 + v2);
  const dfDen = (v1 * v1) / (s1.n - 1) + (v2 * v2) / (s2.n - 1);
  const df = dfDen > 1e-14 ? dfNum / dfDen : s1.n + s2.n - 2;
  return { t, df, p: tDistTwoTailedP(t, df) };
}

/**
 * Spreadsheet T.TEST(array1, array2, tails, type): tails 1 or 2; type 1 = paired, 2 = equal variance, 3 = Welch.
 * Returns null when the arguments are invalid (the cell then shows #NUM!).
 */
export function spreadsheetTTest(g1: number[], g2: number[], tails: number, type: number): number | null {
  if (tails !== 1 && tails !== 2) return null;
  let t: number;
  let df: number;
  if (type === 1) {
    if (g1.length !== g2.length || g1.length < 2) return null;
    const d = computeDescriptives(g1.map((v, i) => v - g2[i]));
    if (d.sd <= 1e-14) return null;
    t = d.mean / (d.sd / Math.sqrt(d.n));
    df = d.n - 1;
  } else if (type === 2) {
    const a = computeDescriptives(g1);
    const b = computeDescriptives(g2);
    if (a.n < 2 || b.n < 2) return null;
    const sp2 = ((a.n - 1) * a.sd * a.sd + (b.n - 1) * b.sd * b.sd) / (a.n + b.n - 2);
    const se = Math.sqrt(sp2 * (1 / a.n + 1 / b.n));
    if (se <= 1e-14) return null;
    t = (a.mean - b.mean) / se;
    df = a.n + b.n - 2;
  } else if (type === 3) {
    const w = welchTwoSampleTTestP(g1, g2);
    t = w.t;
    df = w.df;
    if (g1.length < 2 || g2.length < 2) return null;
  } else {
    return null;
  }
  const two = tDistTwoTailedP(t, df);
  return tails === 2 ? two : two / 2;
}
