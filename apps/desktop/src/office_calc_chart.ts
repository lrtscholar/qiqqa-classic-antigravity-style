// Calc publication chart studio: SVG chart rendering with OLS summaries.

import { niceTicks, tickDecimals } from './chart_ticks';
import { colIdxToLabel } from './office_calc_engine';
import { computeDescriptives, computeOlsRegression, fmtNum, fmtP, tCritTwoTailed } from './office_math';
import type { OlsResult } from './office_math';
import type { CalcState } from './office_types';
import { escapeXml } from './office_util';
import { detectDataEndRow } from './office_calc_model';

export function buildCalcChartSvg(c: CalcState, evaluated: Record<string, string>): { svg: string; olsSummary: OlsResult | null } {
  const w = 680;
  const h = 380;
  const padL = 62;
  const padR = 26;
  const padT = 48;
  const padB = 52;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const endRow = detectDataEndRow(c);

  const xHeader = evaluated[`1:${c.chartXCol}`] || colIdxToLabel(c.chartXCol);
  const yHeader = evaluated[`1:${c.chartYCol}`] || colIdxToLabel(c.chartYCol);
  const gHeader = evaluated[`1:${c.chartGroupCol}`] || colIdxToLabel(c.chartGroupCol);

  const pairs: { xNum: number; yNum: number; xCat: string; group: string }[] = [];
  for (let r = 2; r <= endRow; r++) {
    const xv = evaluated[`${r}:${c.chartXCol}`] ?? '';
    const yv = evaluated[`${r}:${c.chartYCol}`] ?? '';
    const gv = (evaluated[`${r}:${c.chartGroupCol}`] ?? '').trim() || 'All';
    const yn = Number(yv);
    if (yv !== '' && Number.isFinite(yn)) {
      pairs.push({ xNum: Number(xv), yNum: yn, xCat: xv || `R${r}`, group: gv });
    }
  }

  const svgHeader = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#1e293b;">`;

  if (pairs.length === 0) {
    return {
      olsSummary: null,
      svg: `${svgHeader}<text x="${w / 2}" y="${h / 2}" text-anchor="middle" fill="#64748b" font-size="14">Select numeric Y column with at least 2 observations.</text></svg>`,
    };
  }

  // 1. Scatter Plot + OLS Line + Curved 95% Confidence Band
  if (c.chartKind === 'scatter_ols') {
    const numPairs = pairs.filter((p) => Number.isFinite(p.xNum));
    const xs = numPairs.map((p) => p.xNum);
    const ys = numPairs.map((p) => p.yNum);
    const ols = computeOlsRegression(xs, ys);
    if (numPairs.length < 2) {
      return {
        olsSummary: null,
        svg: `${svgHeader}<text x="${w / 2}" y="${h / 2}" text-anchor="middle" fill="#64748b">Selected X column (${escapeXml(xHeader)}) needs numeric values for OLS Scatter.</text></svg>`,
      };
    }
    const xMinRaw = Math.min(...xs);
    const xMaxRaw = Math.max(...xs);
    const yMinRaw = Math.min(...ys);
    const yMaxRaw = Math.max(...ys);
    const xSpan = Math.max(1e-6, xMaxRaw - xMinRaw);
    const ySpan = Math.max(1e-6, yMaxRaw - yMinRaw);
    const xMin = xMinRaw - 0.08 * xSpan;
    const xMax = xMaxRaw + 0.08 * xSpan;
    const yMin = yMinRaw - 0.16 * ySpan;
    const yMax = yMaxRaw + 0.16 * ySpan;

    const sx = (v: number) => padL + ((v - xMin) / (xMax - xMin)) * plotW;
    const sy = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

    let bandMarkup = '';
    let lineMarkup = '';
    let subtitle = `${escapeXml(xHeader)} vs ${escapeXml(yHeader)} (N = ${numPairs.length})`;
    if (ols) {
      const tCrit = tCritTwoTailed(0.05, ols.df);
      const steps = 36;
      const upperPts: string[] = [];
      const lowerPts: string[] = [];
      for (let i = 0; i <= steps; i++) {
        const x0 = xMinRaw + (i / steps) * xSpan;
        const yHat = ols.alpha + ols.beta * x0;
        const seFit = ols.sResid * Math.sqrt(1 / ols.n + Math.pow(x0 - ols.meanX, 2) / ols.sxx);
        upperPts.push(`${sx(x0).toFixed(1)},${sy(yHat + tCrit * seFit).toFixed(1)}`);
        lowerPts.unshift(`${sx(x0).toFixed(1)},${sy(yHat - tCrit * seFit).toFixed(1)}`);
      }
      bandMarkup = `<polygon points="${[...upperPts, ...lowerPts].join(' ')}" fill="rgba(37,99,235,0.15)" stroke="none"/>`;
      const y1 = ols.alpha + ols.beta * xMinRaw;
      const y2 = ols.alpha + ols.beta * xMaxRaw;
      lineMarkup = `<line x1="${sx(xMinRaw).toFixed(1)}" y1="${sy(y1).toFixed(1)}" x2="${sx(xMaxRaw).toFixed(1)}" y2="${sy(y2).toFixed(1)}" stroke="#1d4ed8" stroke-width="2.3"/>`;
      subtitle = `OLS: Ŷ = ${fmtNum(ols.alpha, 2)} + ${fmtNum(ols.beta, 3)}·X | R² = ${fmtNum(ols.r2, 3)} | t(${ols.df}) = ${fmtNum(ols.tStat, 2)}, p ${fmtP(ols.pValue)}`;
    }

    const xTicks = niceTicks(xMin, xMax, 6);
    const yTicks = niceTicks(yMin, yMax, 6);
    const xDec = tickDecimals(xTicks);
    const yDec = tickDecimals(yTicks);
    const gridMarkup =
      xTicks
        .map(
          (xv) => `
          <line x1="${sx(xv).toFixed(1)}" y1="${padT}" x2="${sx(xv).toFixed(1)}" y2="${padT + plotH}" stroke="#e2e8f0" stroke-dasharray="3 3"/>
          <text x="${sx(xv).toFixed(1)}" y="${padT + plotH + 17}" text-anchor="middle" font-size="11" fill="#475569">${xv.toFixed(xDec)}</text>`
        )
        .join('') +
      yTicks
        .map(
          (yv) => `
          <line x1="${padL}" y1="${sy(yv).toFixed(1)}" x2="${padL + plotW}" y2="${sy(yv).toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3 3"/>
          <text x="${padL - 8}" y="${sy(yv).toFixed(1)}" dominant-baseline="middle" text-anchor="end" font-size="11" fill="#475569">${yv.toFixed(yDec)}</text>`
        )
        .join('');

    const dots = numPairs
      .map(
        (p) =>
          `<circle cx="${sx(p.xNum).toFixed(1)}" cy="${sy(p.yNum).toFixed(1)}" r="4.8" fill="#0f766e" fill-opacity="0.88" stroke="#ffffff" stroke-width="1.2"><title>${escapeXml(p.group)}: (${p.xNum}, ${p.yNum})</title></circle>`
      )
      .join('');

    return {
      olsSummary: ols,
      svg: `${svgHeader}
        <text x="${w / 2}" y="22" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0f172a" data-fit-width="${w - 24}">${escapeXml(c.chartTitle || `${xHeader} vs ${yHeader}`)}</text>
        <text x="${w / 2}" y="39" text-anchor="middle" font-size="11.5" fill="#334155" data-stack-below="" data-fit-width="${w - 24}">${escapeXml(subtitle)}</text>
        ${gridMarkup}
        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#94a3b8" stroke-width="1.2"/>
        ${bandMarkup}
        ${lineMarkup}
        ${dots}
        <text x="${padL + plotW / 2}" y="${h - 10}" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b">${escapeXml(xHeader)}</text>
        <text x="16" y="${padT + plotH / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b" transform="rotate(-90 16 ${padT + plotH / 2})">${escapeXml(yHeader)}</text>
      </svg>`,
    };
  }

  // 2. Grouped Bar Chart with ±1 SE Error Whiskers
  if (c.chartKind === 'grouped_bar') {
    const groups = new Map<string, number[]>();
    for (const p of pairs) {
      const key = p.group || p.xCat;
      const arr = groups.get(key) ?? [];
      arr.push(p.yNum);
      groups.set(key, arr);
    }
    const stats = Array.from(groups.entries()).map(([gName, vals]) => ({ gName, d: computeDescriptives(vals) }));
    const yMax = Math.max(1, ...stats.map((s) => s.d.mean + s.d.se)) * 1.18;
    const yMin = Math.min(0, ...stats.map((s) => s.d.mean - s.d.se));
    const sy = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
    const zeroY = sy(0);
    const slotW = plotW / Math.max(1, stats.length);
    const barW = Math.min(58, slotW * 0.56);
    const palette = ['#2563eb', '#0d9488', '#d97706', '#7c3aed', '#db2777', '#059669'];

    const bars = stats
      .map((st, idx) => {
        const cx = padL + idx * slotW + slotW / 2;
        const topY = Math.min(zeroY, sy(st.d.mean));
        const bh = Math.max(2, Math.abs(zeroY - sy(st.d.mean)));
        const hiY = sy(st.d.mean + st.d.se);
        const loY = sy(st.d.mean - st.d.se);
        const col = palette[idx % palette.length];
        return `
          <rect x="${(cx - barW / 2).toFixed(1)}" y="${topY.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${col}" fill-opacity="0.82" rx="3"/>
          <line x1="${cx.toFixed(1)}" y1="${hiY.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${loY.toFixed(1)}" stroke="#0f172a" stroke-width="1.8"/>
          <line x1="${(cx - 7).toFixed(1)}" y1="${hiY.toFixed(1)}" x2="${(cx + 7).toFixed(1)}" y2="${hiY.toFixed(1)}" stroke="#0f172a" stroke-width="1.8"/>
          <line x1="${(cx - 7).toFixed(1)}" y1="${loY.toFixed(1)}" x2="${(cx + 7).toFixed(1)}" y2="${loY.toFixed(1)}" stroke="#0f172a" stroke-width="1.8"/>
          <text x="${cx.toFixed(1)}" y="${(hiY - 6).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#1e293b">${fmtNum(st.d.mean, 2)} (±${fmtNum(st.d.se, 2)})</text>
          <text x="${cx.toFixed(1)}" y="${padT + plotH + 18}" text-anchor="middle" font-size="11" fill="#334155">${escapeXml(st.gName.slice(0, 14))} (n=${st.d.n})</text>
        `;
      })
      .join('');

    return {
      olsSummary: null,
      svg: `${svgHeader}
        <text x="${w / 2}" y="24" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0f172a">Group Means ± 1 SE: ${escapeXml(yHeader)} by ${escapeXml(gHeader)}</text>
        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#94a3b8"/>
        <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${padL + plotW}" y2="${zeroY.toFixed(1)}" stroke="#64748b"/>
        ${bars}
        <text x="16" y="${padT + plotH / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b" transform="rotate(-90 16 ${padT + plotH / 2})">${escapeXml(yHeader)}</text>
      </svg>`,
    };
  }

  // 3. Line Trend Chart
  if (c.chartKind === 'line_trend') {
    const ys = pairs.map((p) => p.yNum);
    const d = computeDescriptives(ys);
    const ySpan = Math.max(1e-6, d.max - d.min);
    const yMin = d.min - 0.12 * ySpan;
    const yMax = d.max + 0.12 * ySpan;
    const sx = (idx: number) => padL + (idx / Math.max(1, pairs.length - 1)) * plotW;
    const sy = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
    const pts = pairs.map((p, idx) => `${sx(idx).toFixed(1)},${sy(p.yNum).toFixed(1)}`).join(' ');
    const meanY = sy(d.mean);

    const markers = pairs
      .map(
        (p, idx) => `
        <circle cx="${sx(idx).toFixed(1)}" cy="${sy(p.yNum).toFixed(1)}" r="4" fill="#2563eb" stroke="#fff" stroke-width="1.2"/>
        <text x="${sx(idx).toFixed(1)}" y="${padT + plotH + 17}" text-anchor="middle" font-size="10" fill="#475569">${escapeXml(p.xCat.slice(0, 8))}</text>`
      )
      .join('');

    return {
      olsSummary: null,
      svg: `${svgHeader}
        <text x="${w / 2}" y="24" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0f172a">Series Trend: ${escapeXml(yHeader)} (Mean = ${fmtNum(d.mean, 2)})</text>
        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#94a3b8"/>
        <line x1="${padL}" y1="${meanY.toFixed(1)}" x2="${padL + plotW}" y2="${meanY.toFixed(1)}" stroke="#dc2626" stroke-dasharray="5 4"/>
        <polyline fill="none" stroke="#2563eb" stroke-width="2.4" points="${pts}"/>
        ${markers}
      </svg>`,
    };
  }

  // 4. Histogram + Fitted Normal Curve
  if (c.chartKind === 'histogram') {
    const ys = pairs.map((p) => p.yNum);
    const d = computeDescriptives(ys);
    const kBins = Math.max(3, Math.min(18, c.histBins || 6));
    const span = Math.max(1e-6, d.max - d.min);
    const binWidth = span / kBins;
    const counts = new Array<number>(kBins).fill(0);
    for (const v of ys) {
      const idx = Math.min(kBins - 1, Math.max(0, Math.floor((v - d.min) / binWidth)));
      counts[idx]++;
    }
    const maxCnt = Math.max(1, ...counts) * 1.2;
    const sx = (v: number) => padL + ((v - d.min) / span) * plotW;
    const sy = (cnt: number) => padT + plotH - (cnt / maxCnt) * plotH;

    const bars = counts
      .map((cnt, idx) => {
        const x0 = d.min + idx * binWidth;
        const bx = sx(x0);
        const bw = Math.max(4, plotW / kBins - 3);
        const by = sy(cnt);
        return `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${(padT + plotH - by).toFixed(1)}" fill="#0d9488" fill-opacity="0.72" stroke="#0f766e"/>
          <text x="${(bx + bw / 2).toFixed(1)}" y="${padT + plotH + 16}" text-anchor="middle" font-size="10" fill="#475569">${fmtNum(x0 + binWidth / 2, 1)}</text>`;
      })
      .join('');

    // Normal overlay scaled to count units: N * binWidth * normalPdf(x)
    let curvePts = '';
    if (d.sd > 1e-9) {
      const pts: string[] = [];
      for (let s = 0; s <= 48; s++) {
        const xv = d.min + (s / 48) * span;
        const pdf = (1 / (d.sd * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * Math.pow((xv - d.mean) / d.sd, 2));
        const expectedCnt = d.n * binWidth * pdf;
        pts.push(`${sx(xv).toFixed(1)},${sy(expectedCnt).toFixed(1)}`);
      }
      curvePts = `<polyline fill="none" stroke="#dc2626" stroke-width="2.2" points="${pts.join(' ')}"/>`;
    }

    return {
      olsSummary: null,
      svg: `${svgHeader}
        <text x="${w / 2}" y="24" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0f172a">Distribution &amp; Normal Fit: ${escapeXml(yHeader)} (μ = ${fmtNum(d.mean, 2)}, SD = ${fmtNum(d.sd, 2)}, Skew = ${fmtNum(d.skew, 2)})</text>
        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#94a3b8"/>
        ${bars}
        ${curvePts}
      </svg>`,
    };
  }

  // 5. Tukey Box-and-Whisker Plot (grouped by categorical Group column)
  const groups = new Map<string, number[]>();
  for (const p of pairs) {
    const arr = groups.get(p.group) ?? [];
    arr.push(p.yNum);
    groups.set(p.group, arr);
  }
  const allY = pairs.map((p) => p.yNum);
  const allDesc = computeDescriptives(allY);
  const span = Math.max(1e-6, allDesc.max - allDesc.min);
  const yMin = allDesc.min - 0.12 * span;
  const yMax = allDesc.max + 0.12 * span;
  const sy = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
  const entries = Array.from(groups.entries());
  const slotW = plotW / Math.max(1, entries.length);
  const boxW = Math.min(64, slotW * 0.48);

  const boxes = entries
    .map(([gName, vals], idx) => {
      const sorted = [...vals].sort((a, b) => a - b);
      const d = computeDescriptives(sorted);
      const lowFence = d.q1 - 1.5 * d.iqr;
      const highFence = d.q3 + 1.5 * d.iqr;
      const inliers = sorted.filter((v) => v >= lowFence && v <= highFence);
      const wLow = inliers.length > 0 ? inliers[0] : d.min;
      const wHigh = inliers.length > 0 ? inliers[inliers.length - 1] : d.max;
      const outliers = sorted.filter((v) => v < lowFence || v > highFence);
      const cx = padL + idx * slotW + slotW / 2;
      const q3Y = sy(d.q3);
      const q1Y = sy(d.q1);
      const medY = sy(d.median);

      const jitterDots = sorted
        .map((v, j) => {
          const jx = cx + (((j * 37) % 19) - 9) * 1.4;
          const isOut = outliers.includes(v);
          return `<circle cx="${jx.toFixed(1)}" cy="${sy(v).toFixed(1)}" r="${isOut ? 4.2 : 2.8}" fill="${isOut ? '#dc2626' : '#1e40af'}" fill-opacity="0.7"/>`;
        })
        .join('');

      return `
        <line x1="${cx.toFixed(1)}" y1="${sy(wHigh).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${q3Y.toFixed(1)}" stroke="#334155" stroke-width="1.6"/>
        <line x1="${cx.toFixed(1)}" y1="${q1Y.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${sy(wLow).toFixed(1)}" stroke="#334155" stroke-width="1.6"/>
        <line x1="${(cx - 10).toFixed(1)}" y1="${sy(wHigh).toFixed(1)}" x2="${(cx + 10).toFixed(1)}" y2="${sy(wHigh).toFixed(1)}" stroke="#334155" stroke-width="1.6"/>
        <line x1="${(cx - 10).toFixed(1)}" y1="${sy(wLow).toFixed(1)}" x2="${(cx + 10).toFixed(1)}" y2="${sy(wLow).toFixed(1)}" stroke="#334155" stroke-width="1.6"/>
        <rect x="${(cx - boxW / 2).toFixed(1)}" y="${q3Y.toFixed(1)}" width="${boxW.toFixed(1)}" height="${Math.max(2, q1Y - q3Y).toFixed(1)}" fill="rgba(59,130,246,0.22)" stroke="#1d4ed8" stroke-width="1.7"/>
        <line x1="${(cx - boxW / 2).toFixed(1)}" y1="${medY.toFixed(1)}" x2="${(cx + boxW / 2).toFixed(1)}" y2="${medY.toFixed(1)}" stroke="#0f172a" stroke-width="2.4"/>
        ${jitterDots}
        <text x="${cx.toFixed(1)}" y="${padT + plotH + 18}" text-anchor="middle" font-size="11" fill="#334155">${escapeXml(gName.slice(0, 14))}</text>
      `;
    })
    .join('');

  return {
    olsSummary: null,
    svg: `${svgHeader}
      <text x="${w / 2}" y="24" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0f172a">Tukey Box-and-Whisker Plot: ${escapeXml(yHeader)} by ${escapeXml(gHeader)}</text>
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#94a3b8"/>
      ${boxes}
      <text x="16" y="${padT + plotH / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b" transform="rotate(-90 16 ${padT + plotH / 2})">${escapeXml(yHeader)}</text>
    </svg>`,
  };
}
