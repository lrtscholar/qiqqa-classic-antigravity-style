// Publication-bias and moderator analyses on top of the pooled model: Duval & Tweedie
// trim-and-fill (L0 estimator) and a one-moderator mixed-effects meta-regression.
import { normTwoTailedP } from './office_math';
import { runPoolCore } from './office_meta';
import type { MetaModel } from './office_types';

export interface PoolItem {
  id: string;
  label: string;
  subgroup: string;
  yi: number;
  sei: number;
}

export interface TrimFillResult {
  /** Estimated number of missing studies. */
  k0: number;
  side: 'left' | 'right';
  /** Mirror-image studies added to the funnel plot. */
  filled: { yi: number; sei: number }[];
  pooled: number;
  ciLow: number;
  ciHigh: number;
  pValue: number;
}

/** Weighted (1/SE²) slope of the effect on its SE: positive means small studies show larger effects. */
function smallStudySlope(items: PoolItem[]): number {
  const w = items.map((it) => 1 / (it.sei * it.sei));
  const sw = w.reduce((a, b) => a + b, 0);
  const mx = items.reduce((a, it, i) => a + w[i] * it.sei, 0) / sw;
  const my = items.reduce((a, it, i) => a + w[i] * it.yi, 0) / sw;
  let sxy = 0;
  let sxx = 0;
  items.forEach((it, i) => {
    sxy += w[i] * (it.sei - mx) * (it.yi - my);
    sxx += w[i] * (it.sei - mx) ** 2;
  });
  return sxx > 0 ? sxy / sxx : 0;
}

/**
 * Trim-and-fill (Duval & Tweedie, 2000) with the L0 estimator, following metafor's trimfill():
 * the side is the one the small-study slope points away from; the k0 most extreme studies are
 * trimmed, the centre re-estimated, and k0 recomputed from signed ranks until it settles; the
 * trimmed studies' mirror images are then added and the model refitted. Needs k ≥ 3.
 */
export function trimAndFill(items: PoolItem[], model: MetaModel, nullValue: number, side?: 'left' | 'right'): TrimFillResult | null {
  const k = items.length;
  if (k < 3) return null;
  const s = side ?? (smallStudySlope(items) < 0 ? 'right' : 'left');
  const sign = s === 'right' ? -1 : 1;
  // Work with missing studies on the left: flip when they are missing on the right.
  const sorted = items.map((it) => ({ ...it, yi: sign * it.yi })).sort((a, b) => a.yi - b.yi);
  let k0 = 0;
  let prev = -1;
  let centre = 0;
  for (let iter = 0; iter < 100 && k0 !== prev; iter++) {
    prev = k0;
    centre = runPoolCore(sorted.slice(0, k - k0), model, 0).pooled;
    const dev = sorted.map((it) => it.yi - centre);
    const order = dev.map((d, i) => ({ a: Math.abs(d), i })).sort((x, y) => x.a - y.a || x.i - y.i);
    const rank = new Array<number>(k);
    order.forEach((o, r) => {
      rank[o.i] = r + 1;
    });
    const sr = dev.reduce((acc, d, i) => acc + (d > 0 ? rank[i] : 0), 0);
    k0 = Math.max(0, Math.round((4 * sr - k * (k + 1)) / (2 * k - 1)));
    k0 = Math.min(k0, k - 1);
  }
  const filledFlipped = sorted.slice(k - k0).map((it) => ({ ...it, id: `${it.id}-fill`, label: `${it.label} (filled)`, yi: 2 * centre - it.yi }));
  const filled = filledFlipped.map((f) => ({ yi: sign * f.yi, sei: f.sei }));
  const all = [...items, ...filledFlipped.map((f) => ({ ...f, yi: sign * f.yi }))];
  const res = runPoolCore(all, model, nullValue);
  return { k0, side: s, filled, pooled: res.pooled, ciLow: res.ciLow, ciHigh: res.ciHigh, pValue: res.pValue };
}

export interface MetaRegressionResult {
  k: number;
  intercept: number;
  slope: number;
  seIntercept: number;
  seSlope: number;
  zSlope: number;
  pSlope: number;
  /** Residual heterogeneity τ² (method of moments) after the moderator; 0 under fixed effect. */
  tau2Res: number;
  /** Residual heterogeneity Q_E with k − 2 df. */
  qE: number;
  /** Share of τ² the moderator explains, in percent (0 when there is no heterogeneity). */
  r2Pct: number;
}

/**
 * Weighted regression of the effect on one moderator. Under random effects the residual τ² is the
 * method-of-moments estimate (DerSimonian & Laird generalised to regression), and weights are
 * 1/(SE² + τ²_res); slope SE from (X'WX)⁻¹ with a z test. Needs 3 or more studies with distinct moderator values.
 */
export function metaRegression(items: (PoolItem & { x: number })[], model: MetaModel, tau2Total: number): MetaRegressionResult | null {
  const k = items.length;
  if (k < 3 || new Set(items.map((it) => it.x)).size < 2) return null;
  const fit = (w: number[]) => {
    const sw = w.reduce((a, b) => a + b, 0);
    const swx = items.reduce((a, it, i) => a + w[i] * it.x, 0);
    const swxx = items.reduce((a, it, i) => a + w[i] * it.x * it.x, 0);
    const swy = items.reduce((a, it, i) => a + w[i] * it.yi, 0);
    const swxy = items.reduce((a, it, i) => a + w[i] * it.x * it.yi, 0);
    const det = sw * swxx - swx * swx;
    const b1 = (sw * swxy - swx * swy) / det;
    const b0 = (swy - b1 * swx) / sw;
    // (X'WX)^-1 = 1/det · [[swxx, -swx], [-swx, sw]]
    return { b0, b1, v00: swxx / det, v11: sw / det, v01: -swx / det };
  };
  const wFe = items.map((it) => 1 / (it.sei * it.sei));
  const fe = fit(wFe);
  const qE = items.reduce((a, it, i) => a + wFe[i] * (it.yi - fe.b0 - fe.b1 * it.x) ** 2, 0);
  let tau2Res = 0;
  if (model !== 'fixed_iv') {
    // tr(P) with P = W − WX(X'WX)⁻¹X'W.
    const sw = wFe.reduce((a, b) => a + b, 0);
    let trHat = 0;
    items.forEach((it, i) => {
      const h = fe.v00 + 2 * fe.v01 * it.x + fe.v11 * it.x * it.x;
      trHat += wFe[i] * wFe[i] * h;
    });
    const trP = sw - trHat;
    tau2Res = trP > 0 ? Math.max(0, (qE - (k - 2)) / trP) : 0;
  }
  const w = items.map((it) => 1 / (it.sei * it.sei + tau2Res));
  const re = fit(w);
  const seSlope = Math.sqrt(re.v11);
  const zSlope = re.b1 / seSlope;
  return {
    k,
    intercept: re.b0,
    slope: re.b1,
    seIntercept: Math.sqrt(re.v00),
    seSlope,
    zSlope,
    pSlope: normTwoTailedP(zSlope),
    tau2Res,
    qE,
    r2Pct: tau2Total > 0 ? Math.max(0, Math.min(100, ((tau2Total - tau2Res) / tau2Total) * 100)) : 0,
  };
}
