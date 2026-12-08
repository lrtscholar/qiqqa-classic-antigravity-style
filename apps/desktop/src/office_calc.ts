// Calc statistical sheet and publication chart studio UI.
import { niceTicks, tickDecimals } from './chart_ticks';
import { markHorizontalOverflow } from './scroll_cue';
import { colIdxToLabel, evaluateSpreadsheetGrid } from './office_calc_engine';
import { downloadSvgAsPng, triggerBinaryDownload, triggerBlobDownload } from './office_download';
import { figurePushMessage, pushFigureToSlides } from './office_figure_push';
import { buildCalcXlsx, readXlsxFile } from './office_xlsx';
import { computeDescriptives, computeOlsRegression, fmtNum, fmtP, tCritTwoTailed } from './office_math';
import type { OlsResult } from './office_math';
import { calcFilePrefix, createDefaultCalcCells, saveState } from './office_state';
import type {
  AcademicOfficeStatsCtx,
  CalcChartKind,
  CalcState,
  ColorScaleId,
  OfficeStatsPersistedState,
} from './office_types';
import { escapeXml } from './office_util';
import { html, rawHtml, setHtml } from './html_util';
import { copyText } from './copy_text';

// ============================================================================
// Sub-Workbench 2: Calc Statistical Sheet & Publication SVG Chart Studio
// ============================================================================

function computeScaleColor(norm01: number, scale: ColorScaleId): { bg: string; fg: string } | null {
  if (scale === 'none' || !Number.isFinite(norm01)) return null;
  const t = Math.max(0, Math.min(1, norm01));
  if (scale === 'viridis') {
    // 5-stop Viridis interpolation (#440154 -> #3b528b -> #21918c -> #5ec962 -> #fde725)
    const stops: [number, number, number][] = [
      [68, 1, 84],
      [59, 82, 139],
      [33, 145, 140],
      [94, 201, 98],
      [253, 231, 37],
    ];
    const pos = t * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(pos));
    const f = pos - i;
    const r = Math.round(stops[i][0] + f * (stops[i + 1][0] - stops[i][0]));
    const g = Math.round(stops[i][1] + f * (stops[i + 1][1] - stops[i][1]));
    const b = Math.round(stops[i][2] + f * (stops[i + 1][2] - stops[i][2]));
    return { bg: `rgba(${r},${g},${b},0.34)`, fg: 'inherit' };
  }
  if (scale === 'coolwarm') {
    const r = Math.round(59 + t * (220 - 59));
    const g = Math.round(130 + (1 - Math.abs(t - 0.5) * 2) * 95 - t * 40);
    const b = Math.round(246 - t * (246 - 48));
    return { bg: `rgba(${r},${g},${b},0.30)`, fg: 'inherit' };
  }
  // Green-Yellow-Red
  const r = t < 0.5 ? Math.round(34 + t * 2 * (234 - 34)) : 234;
  const g = t < 0.5 ? 197 : Math.round(179 - (t - 0.5) * 2 * (179 - 55));
  const b = 65;
  return { bg: `rgba(${r},${g},${b},0.30)`, fg: 'inherit' };
}

function buildCalcFodsXml(c: CalcState, evaluated: Record<string, string>): string {
  let rowsXml = '';
  for (let r = 1; r <= c.rowCount; r++) {
    let cellsXml = '';
    for (let col = 1; col <= c.colCount; col++) {
      const raw = c.cells[`${r}:${col}`] ?? '';
      const disp = evaluated[`${r}:${col}`] ?? '';
      const numVal = Number(disp);
      const isNum = disp !== '' && Number.isFinite(numVal);
      const formulaAttr = raw.startsWith('=') ? ` table:formula="of:${escapeXml(raw)}"` : '';
      const valAttr = isNum
        ? ` office:value-type="float" office:value="${numVal}"`
        : ` office:value-type="string"`;
      cellsXml += `<table:table-cell${valAttr}${formulaAttr}><text:p>${escapeXml(disp)}</text:p></table:table-cell>`;
    }
    rowsXml += `<table:table-row>${cellsXml}</table:table-row>\n        `;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2"
  office:version="1.3"
  office:mimetype="application/vnd.oasis.opendocument.spreadsheet">
  <office:body>
    <office:spreadsheet>
      <table:table table:name="${escapeXml(c.sheetName)}">
        ${rowsXml}
      </table:table>
    </office:spreadsheet>
  </office:body>
</office:document>`;
}

function buildDelimitedFromCalc(c: CalcState, evaluated: Record<string, string>, sep: ',' | '\t'): string {
  const lines: string[] = [];
  for (let r = 1; r <= c.rowCount; r++) {
    const rowVals: string[] = [];
    let anyNonEmpty = false;
    for (let col = 1; col <= c.colCount; col++) {
      const v = evaluated[`${r}:${col}`] ?? '';
      if (v !== '') anyNonEmpty = true;
      rowVals.push(sep === ',' && (v.includes(',') || v.includes('"')) ? `"${v.replace(/"/g, '""')}"` : v);
    }
    if (anyNonEmpty) lines.push(rowVals.join(sep));
  }
  return lines.join('\n');
}

const SUMMARY_LABEL_RE = /^(?:(?:MEAN|MEDIAN|SD|STDEV|OLS|REGRESSION|SUMMARY|TOTAL|TESTS)\b|N \()/i;

/**
 * Last data row of the sheet. The data block ends at the first summary row: a row whose first cell is a
 * summary label, or whose remaining non-empty cells are all formulas.
 */
/** Groups the data rows by the pivot column and summarises the value column (summary rows are excluded). */
export function computeCalcPivot(
  c: Pick<CalcState, 'cells' | 'rowCount' | 'colCount' | 'pivotGroupCol' | 'pivotValueCol'>,
  evaluated: Record<string, string>
) {
  const endDataRow = detectDataEndRow(c);
  const pivotMap = new Map<string, number[]>();
  for (let r = 2; r <= endDataRow; r++) {
    const grp = (evaluated[`${r}:${c.pivotGroupCol}`] ?? '').trim() || '(Blank)';
    const valStr = evaluated[`${r}:${c.pivotValueCol}`] ?? '';
    const val = Number(valStr);
    if (valStr !== '' && Number.isFinite(val)) {
      const arr = pivotMap.get(grp) ?? [];
      arr.push(val);
      pivotMap.set(grp, arr);
    }
  }
  return Array.from(pivotMap.entries()).map(([grp, vals]) => ({ grp, d: computeDescriptives(vals) }));
}

export function detectDataEndRow(c: Pick<CalcState, 'cells' | 'rowCount' | 'colCount'>): number {
  let maxRow = 1;
  for (let r = 2; r <= c.rowCount; r++) {
    const col1 = (c.cells[`${r}:1`] ?? '').trim();
    if (SUMMARY_LABEL_RE.test(col1)) break;
    const rest: string[] = [];
    for (let col = 2; col <= c.colCount; col++) {
      const raw = (c.cells[`${r}:${col}`] ?? '').trim();
      if (raw !== '') rest.push(raw);
    }
    if (col1 !== '' && rest.length > 0 && rest.every((v) => v.startsWith('='))) break;
    let hasRawData = false;
    for (let col = 1; col <= c.colCount; col++) {
      const raw = (c.cells[`${r}:${col}`] ?? '').trim();
      if (raw !== '' && !raw.startsWith('=')) hasRawData = true;
    }
    if (hasRawData) maxRow = r;
  }
  return Math.max(2, maxRow);
}

function buildCalcChartSvg(c: CalcState, evaluated: Record<string, string>): { svg: string; olsSummary: OlsResult | null } {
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
        <text x="${w / 2}" y="22" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0f172a">${escapeXml(c.chartTitle || `${xHeader} vs ${yHeader}`)}</text>
        <text x="${w / 2}" y="39" text-anchor="middle" font-size="11.5" fill="#334155">${escapeXml(subtitle)}</text>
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

export function renderCalcSubSuite(
  host: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const c = state.calc;
  const evaluated = evaluateSpreadsheetGrid(c);
  const endDataRow = detectDataEndRow(c);

  // Per-column min/max across data rows for conditional color scale
  const colMinMax = new Map<number, { min: number; max: number }>();
  for (let col = 1; col <= c.colCount; col++) {
    const nums: number[] = [];
    for (let r = 2; r <= endDataRow; r++) {
      const v = Number(evaluated[`${r}:${col}`]);
      if (evaluated[`${r}:${col}`] !== '' && Number.isFinite(v)) nums.push(v);
    }
    if (nums.length >= 2) {
      colMinMax.set(col, { min: Math.min(...nums), max: Math.max(...nums) });
    }
  }

  // Summary Pivot Grouping (data rows only)
  const pivotRows = computeCalcPivot(c, evaluated);

  // Chart SVG & OLS diagnostics
  const chartOut = buildCalcChartSvg(c, evaluated);

  const selAddr = `${colIdxToLabel(c.selectedCol)}${c.selectedRow}`;
  const selRaw = c.cells[`${c.selectedRow}:${c.selectedCol}`] ?? '';
  const selEval = evaluated[`${c.selectedRow}:${c.selectedCol}`] ?? '';

  const colOptions = (selected: number) =>
    Array.from({ length: c.colCount }, (_, idx) => {
      const col = idx + 1;
      const hdr = evaluated[`1:${col}`] || colIdxToLabel(col);
      return html`<option value="${col}" ${col === selected ? 'selected' : ''}>${colIdxToLabel(col)}: ${hdr.slice(0, 18)}</option>`;
    });

  setHtml(host, html`
    <div class="aos-toolbar">
      <span class="aos-badge" style="font-family:monospace;font-size:12.5px;">${selAddr}</span>
      <input class="aos-input" id="aos-c-fbar" aria-label="Cell formula" style="flex:1;min-width:220px;font-family:monospace;" placeholder="Enter value or =SUM(C2:C13), =SLOPE(D2:D13, C2:C13), =T.TEST(A, B, 2, 3)" value="${selRaw}" />
      <span class="aos-muted">Value: <strong>${selEval}</strong></span>
      <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-c-apply-cell">Apply</button>
      <button class="aos-btn aos-btn-sm" id="aos-c-add-row">+ Row</button>
      <button class="aos-btn aos-btn-sm" id="aos-c-add-col">+ Col</button>
    </div>

    <div class="aos-toolbar" style="justify-content:space-between;">
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
        <label class="aos-muted">Color Scale:</label>
        <select class="aos-select" id="aos-c-scale">
          <option value="none" ${c.colorScale === 'none' ? 'selected' : ''}>None</option>
          <option value="viridis" ${c.colorScale === 'viridis' ? 'selected' : ''}>Viridis Perceptual</option>
          <option value="coolwarm" ${c.colorScale === 'coolwarm' ? 'selected' : ''}>Cool–Warm Diverging</option>
          <option value="gyr" ${c.colorScale === 'gyr' ? 'selected' : ''}>Green–Yellow–Red Heatmap</option>
        </select>
        <button class="aos-btn aos-btn-sm" id="aos-c-load-panel">Dataset: R&amp;D Panel</button>
        <button class="aos-btn aos-btn-sm" id="aos-c-load-vault">Populate from Vault Docs (${ctx.docs.length})</button>
        <button class="aos-btn aos-btn-sm" id="aos-c-paste-btn">Paste CSV/TSV</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center;">
        <button class="aos-btn aos-btn-sm" id="aos-c-exp-xlsx" title="Excel workbook with formulas and their values">Excel .xlsx</button>
        <label class="aos-btn aos-btn-sm" title="Replace this sheet with the first worksheet of an Excel .xlsx file">Open .xlsx<input type="file" id="aos-c-xlsx-in" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style="display:none;"/></label>
        <button class="aos-btn aos-btn-sm" id="aos-c-exp-fods">LibreOffice .fods</button>
        <button class="aos-btn aos-btn-sm" id="aos-c-exp-csv">Export .csv</button>
        <button class="aos-btn aos-btn-sm" id="aos-c-exp-tsv">Export .tsv</button>
      </div>
    </div>

    <div id="aos-c-paste-drawer" class="aos-card" style="display:none;">
      <div class="aos-card-title"><span>Paste CSV or Tab-Separated Data</span></div>
      <textarea class="aos-textarea" id="aos-c-paste-ta" rows="4" style="width:100%;font-family:monospace;" placeholder="Group,X,Y&#10;Control,10.2,4.1&#10;Treat,15.8,6.4"></textarea>
      <div style="margin-top:6px;display:flex;gap:6px;">
        <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-c-paste-commit">Import into Sheet</button>
        <label class="aos-btn aos-btn-sm">Load .csv/.tsv File <input type="file" id="aos-c-file-in" accept=".csv,.tsv,.txt" style="display:none;"/></label>
      </div>
    </div>

    <div class="aos-calc-wrap" style="margin-bottom:12px;">
      <table class="aos-calc-table">
        <thead>
          <tr>
            <th style="width:38px;">#</th>
            ${Array.from({ length: c.colCount }, (_, i) => html`<th>${colIdxToLabel(i + 1)}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${Array.from({ length: c.rowCount }, (_, rIdx) => {
            const r = rIdx + 1;
            const tds = Array.from({ length: c.colCount }, (__, cIdx) => {
              const col = cIdx + 1;
              const disp = evaluated[`${r}:${col}`] ?? '';
              const raw = c.cells[`${r}:${col}`] ?? '';
              const isSel = r === c.selectedRow && col === c.selectedCol;
              const isHeader = r === 1;
              const isFormula = raw.startsWith('=');
              let styleStr = isHeader ? 'font-weight:700;background:var(--q-light);' : isFormula ? 'font-weight:600;' : '';
              if (r >= 2 && r <= endDataRow && c.colorScale !== 'none' && (c.colorScaleCol === 0 || c.colorScaleCol === col)) {
                const mm = colMinMax.get(col);
                const nv = Number(disp);
                if (mm && disp !== '' && Number.isFinite(nv) && mm.max > mm.min) {
                  const tint = computeScaleColor((nv - mm.min) / (mm.max - mm.min), c.colorScale);
                  if (tint) styleStr += `background:${tint.bg};`;
                }
              }
              return html`<td><div class="aos-calc-cell ${isSel ? 'selected' : ''}" style="${styleStr}" data-cr="${r}" data-cc="${col}" title="${raw || disp}">${disp}</div></td>`;
            });
            return html`<tr><th style="width:38px;">${r}</th>${tds}</tr>`;
          })}
        </tbody>
      </table>
    </div>

    <div class="aos-grid-2">
      <!-- Publication SVG Chart Studio -->
      <div class="aos-card">
        <div class="aos-card-title">
          <span>Publication SVG Chart &amp; Econometric Fit Studio</span>
          <div style="display:flex;gap:5px;">
            <button class="aos-btn aos-btn-sm" id="aos-c-dl-svg">Download .svg</button>
            <button class="aos-btn aos-btn-sm" id="aos-c-dl-png">Download 2x .png</button>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-c-push-slide">Embed in Slide Deck</button>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;align-items:center;">
          <select class="aos-select" id="aos-c-ckind">
            <option value="scatter_ols" ${c.chartKind === 'scatter_ols' ? 'selected' : ''}>Scatter + OLS Line + 95% Band</option>
            <option value="grouped_bar" ${c.chartKind === 'grouped_bar' ? 'selected' : ''}>Grouped Bar ± 1 SE Whiskers</option>
            <option value="line_trend" ${c.chartKind === 'line_trend' ? 'selected' : ''}>Empirical Line Trend</option>
            <option value="histogram" ${c.chartKind === 'histogram' ? 'selected' : ''}>Histogram + Normal Curve</option>
            <option value="boxplot" ${c.chartKind === 'boxplot' ? 'selected' : ''}>Tukey Box-and-Whisker Plot</option>
          </select>
          <label class="aos-muted">X: <select class="aos-select" id="aos-c-cx">${colOptions(c.chartXCol)}</select></label>
          <label class="aos-muted">Y: <select class="aos-select" id="aos-c-cy">${colOptions(c.chartYCol)}</select></label>
          <label class="aos-muted">Group: <select class="aos-select" id="aos-c-cg">${colOptions(c.chartGroupCol)}</select></label>
        </div>
        <div class="aos-svg-frame">${rawHtml(chartOut.svg)}</div>
        ${
          chartOut.olsSummary
            ? html`<div class="aos-kpi-strip" style="margin-top:8px;margin-bottom:0;">
                <div class="aos-kpi"><div class="aos-muted">Slope β̂ (SE)</div><div class="aos-kpi-val">${fmtNum(chartOut.olsSummary.beta, 4)} (${fmtNum(chartOut.olsSummary.seBeta, 4)})</div></div>
                <div class="aos-kpi"><div class="aos-muted">Intercept α̂</div><div class="aos-kpi-val">${fmtNum(chartOut.olsSummary.alpha, 3)}</div></div>
                <div class="aos-kpi"><div class="aos-muted">R² / Adj. R²</div><div class="aos-kpi-val">${fmtNum(chartOut.olsSummary.r2, 3)} / ${fmtNum(chartOut.olsSummary.adjR2, 3)}</div></div>
                <div class="aos-kpi"><div class="aos-muted">t(${chartOut.olsSummary.df}) &amp; Exact p</div><div class="aos-kpi-val">${fmtNum(chartOut.olsSummary.tStat, 2)}, p ${fmtP(chartOut.olsSummary.pValue)}</div></div>
              </div>`
            : ''
        }
      </div>

      <!-- Summary Pivot Grouping -->
      <div class="aos-card">
        <div class="aos-card-title">
          <span>Summary Pivot Grouping</span>
          <button class="aos-btn aos-btn-sm" id="aos-c-pivot-tex">Copy LaTeX booktabs</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
          <label class="aos-muted">Group By:<br/><select class="aos-select" id="aos-c-pgrp">${colOptions(c.pivotGroupCol)}</select></label>
          <label class="aos-muted">Numeric Value:<br/><select class="aos-select" id="aos-c-pval">${colOptions(c.pivotValueCol)}</select></label>
        </div>
        <table class="aos-table">
          <thead>
            <tr><th>Category</th><th>N</th><th>Mean</th><th>SD</th><th>Median</th><th>SE</th></tr>
          </thead>
          <tbody>
            ${pivotRows
              .map(
                (pr) =>
                  html`<tr><td><strong>${pr.grp}</strong></td><td>${pr.d.n}</td><td>${fmtNum(pr.d.mean, 2)}</td><td>${fmtNum(pr.d.sd, 2)}</td><td>${fmtNum(pr.d.median, 2)}</td><td>${fmtNum(pr.d.se, 2)}</td></tr>`
              )
              }
          </tbody>
        </table>
        <div class="aos-muted" style="margin-top:8px;">
          Supported Formulas: <code>=SUM</code>, <code>=AVERAGE</code>, <code>=MEDIAN</code>, <code>=STDEV</code>, <code>=SE</code>, <code>=CORREL</code>, <code>=SLOPE</code>, <code>=INTERCEPT</code>, <code>=RSQ</code>, <code>=T.TEST</code>, <code>=MIN</code>, <code>=MAX</code>, <code>=IF</code>, <code>=NPV</code>.
        </div>
      </div>
    </div>
  `);

  // Wire formula bar & cells
  host.querySelectorAll<HTMLElement>('.aos-calc-wrap').forEach(markHorizontalOverflow);
  const fbar = host.querySelector<HTMLInputElement>('#aos-c-fbar');
  const commitFormulaBar = () => {
    if (!fbar) return;
    c.cells[`${c.selectedRow}:${c.selectedCol}`] = fbar.value;
    saveState(state);
    rerenderAll();
  };
  host.querySelector<HTMLButtonElement>('#aos-c-apply-cell')?.addEventListener('click', commitFormulaBar);
  fbar?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      commitFormulaBar();
    }
  });

  host.querySelectorAll<HTMLElement>('[data-cr]').forEach((cellEl) => {
    cellEl.addEventListener('click', () => {
      c.selectedRow = Number(cellEl.dataset.cr) || 1;
      c.selectedCol = Number(cellEl.dataset.cc) || 1;
      saveState(state);
      rerenderAll();
      setTimeout(() => host.querySelector<HTMLInputElement>('#aos-c-fbar')?.focus(), 0);
    });
  });

  host.querySelector<HTMLButtonElement>('#aos-c-add-row')?.addEventListener('click', () => {
    c.rowCount += 1;
    saveState(state);
    rerenderAll();
  });
  host.querySelector<HTMLButtonElement>('#aos-c-add-col')?.addEventListener('click', () => {
    c.colCount += 1;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLSelectElement>('#aos-c-scale')?.addEventListener('change', (e) => {
    c.colorScale = (e.target as HTMLSelectElement).value as ColorScaleId;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-c-load-panel')?.addEventListener('click', () => {
    c.cells = createDefaultCalcCells();
    c.rowCount = 18;
    c.colCount = 8;
    saveState(state);
    ctx.onToast('Loaded Firm R&D Productivity Panel dataset.');
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-c-load-vault')?.addEventListener('click', () => {
    if (ctx.docs.length === 0) {
      ctx.onToast('Vault has 0 documents; keeping sample empirical dataset.');
      return;
    }
    const nextCells: Record<string, string> = {
      '1:1': 'Stage',
      '1:2': 'Citekey',
      '1:3': 'Year',
      '1:4': 'Pages',
      '1:5': 'Rating',
      '1:6': 'Title_Len',
    };
    const slice = ctx.docs.slice(0, 20);
    slice.forEach((d, idx) => {
      const r = idx + 2;
      nextCells[`${r}:1`] = d.reading_stage || 'unread';
      nextCells[`${r}:2`] = `@${d.citekey}`;
      // Missing values stay blank so AVERAGE skips them instead of averaging made-up numbers.
      nextCells[`${r}:3`] = d.year ? String(d.year) : '';
      nextCells[`${r}:4`] = d.page_or_spine_cnt ? String(d.page_or_spine_cnt) : '';
      nextCells[`${r}:5`] = d.rating ? String(d.rating) : '';
      nextCells[`${r}:6`] = String(d.title.length);
    });
    const sr = slice.length + 2;
    nextCells[`${sr}:1`] = 'MEAN';
    nextCells[`${sr}:2`] = `=COUNT(C2:C${sr - 1})`;
    nextCells[`${sr}:3`] = `=AVERAGE(C2:C${sr - 1})`;
    nextCells[`${sr}:4`] = `=AVERAGE(D2:D${sr - 1})`;
    nextCells[`${sr}:5`] = `=AVERAGE(E2:E${sr - 1})`;
    nextCells[`${sr}:6`] = `=CORREL(D2:D${sr - 1}, E2:E${sr - 1})`;
    c.cells = nextCells;
    c.rowCount = sr + 1;
    c.colCount = 6;
    c.chartXCol = 4;
    c.chartYCol = 5;
    c.pivotGroupCol = 1;
    c.pivotValueCol = 4;
    saveState(state);
    ctx.onToast(`Populated spreadsheet from ${slice.length} vault documents.`);
    rerenderAll();
  });

  // CSV / TSV paste & file import
  const pasteDrawer = host.querySelector<HTMLElement>('#aos-c-paste-drawer');
  host.querySelector<HTMLButtonElement>('#aos-c-paste-btn')?.addEventListener('click', () => {
    if (pasteDrawer) pasteDrawer.style.display = pasteDrawer.style.display === 'none' ? 'block' : 'none';
  });

  const applyCsvText = (rawText: string) => {
    const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return;
    const sep = lines[0].includes('\t') ? '\t' : ',';
    const nextCells: Record<string, string> = {};
    let maxC = 1;
    lines.forEach((ln, rIdx) => {
      const cols = ln.split(sep).map((s) => s.trim().replace(/^"|"$/g, ''));
      maxC = Math.max(maxC, cols.length);
      cols.forEach((v, cIdx) => {
        nextCells[`${rIdx + 1}:${cIdx + 1}`] = v;
      });
    });
    c.cells = nextCells;
    c.rowCount = Math.max(12, lines.length + 2);
    c.colCount = Math.max(4, maxC);
    saveState(state);
    ctx.onToast(`Imported ${lines.length} rows × ${maxC} columns.`);
    rerenderAll();
  };

  host.querySelector<HTMLButtonElement>('#aos-c-paste-commit')?.addEventListener('click', () => {
    const txt = host.querySelector<HTMLTextAreaElement>('#aos-c-paste-ta')?.value ?? '';
    applyCsvText(txt);
  });

  host.querySelector<HTMLInputElement>('#aos-c-file-in')?.addEventListener('change', (ev) => {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => applyCsvText(String(reader.result ?? ''));
    reader.readAsText(f);
  });

  // Exports
  host.querySelector<HTMLButtonElement>('#aos-c-exp-xlsx')?.addEventListener('click', () => {
    const out = buildCalcXlsx(c, evaluated);
    triggerBinaryDownload(`${calcFilePrefix()}${c.sheetName}.xlsx`, out.bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    ctx.onToast(
      out.valueOnly > 0
        ? `Exported Excel .xlsx. ${out.valueOnly} formula${out.valueOnly === 1 ? ' uses a function' : 's use functions'} Excel lacks, so ${out.valueOnly === 1 ? 'it was' : 'they were'} saved as values.`
        : 'Exported Excel .xlsx with live formulas.'
    );
  });
  host.querySelector<HTMLInputElement>('#aos-c-xlsx-in')?.addEventListener('change', async (ev) => {
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const sheet = await readXlsxFile(new Uint8Array(await f.arrayBuffer()));
      if (sheet.rowCount === 0) {
        ctx.onToast(`The first worksheet of ${f.name} is empty.`);
        return;
      }
      c.cells = sheet.cells;
      c.sheetName = sheet.sheetName.slice(0, 40) || c.sheetName;
      c.rowCount = Math.max(12, sheet.rowCount + 2);
      c.colCount = Math.max(4, sheet.colCount);
      saveState(state);
      ctx.onToast(`Opened ${f.name}: ${sheet.rowCount} rows × ${sheet.colCount} columns from “${sheet.sheetName}”.`);
      rerenderAll();
    } catch (err) {
      ctx.onToast(`Could not open ${f.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
  host.querySelector<HTMLButtonElement>('#aos-c-exp-fods')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}.fods`, buildCalcFodsXml(c, evaluated), 'application/vnd.oasis.opendocument.spreadsheet+xml');
    ctx.onToast('Exported LibreOffice Calc (.fods) spreadsheet with live formulas');
  });
  host.querySelector<HTMLButtonElement>('#aos-c-exp-csv')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}.csv`, buildDelimitedFromCalc(c, evaluated, ','), 'text/csv;charset=utf-8');
    ctx.onToast('Exported .csv spreadsheet');
  });
  host.querySelector<HTMLButtonElement>('#aos-c-exp-tsv')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}.tsv`, buildDelimitedFromCalc(c, evaluated, '\t'), 'text/tab-separated-values;charset=utf-8');
    ctx.onToast('Exported .tsv spreadsheet');
  });

  // Chart & Pivot controls
  host.querySelector<HTMLSelectElement>('#aos-c-ckind')?.addEventListener('change', (e) => { c.chartKind = (e.target as HTMLSelectElement).value as CalcChartKind; saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-cx')?.addEventListener('change', (e) => { c.chartXCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-cy')?.addEventListener('change', (e) => { c.chartYCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-cg')?.addEventListener('change', (e) => { c.chartGroupCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-pgrp')?.addEventListener('change', (e) => { c.pivotGroupCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-pval')?.addEventListener('change', (e) => { c.pivotValueCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });

  host.querySelector<HTMLButtonElement>('#aos-c-dl-svg')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}_${c.chartKind}.svg`, chartOut.svg, 'image/svg+xml;charset=utf-8');
    ctx.onToast('Downloaded vector SVG chart');
  });
  host.querySelector<HTMLButtonElement>('#aos-c-dl-png')?.addEventListener('click', () => {
    downloadSvgAsPng(chartOut.svg, `${c.sheetName}_${c.chartKind}.png`, ctx.onToast);
  });
  host.querySelector<HTMLButtonElement>('#aos-c-push-slide')?.addEventListener('click', () => {
    const r = pushFigureToSlides(state, { svg: chartOut.svg, title: c.chartTitle || `${c.sheetName} chart`, caption: `Source: ${c.sheetName} (Calc)` });
    saveState(state);
    ctx.onToast(figurePushMessage('the chart', r));
  });

  host.querySelector<HTMLButtonElement>('#aos-c-pivot-tex')?.addEventListener('click', async () => {
    const texRows = pivotRows
      .map((r) => `${r.grp} & ${r.d.n} & ${fmtNum(r.d.mean, 2)} & ${fmtNum(r.d.sd, 2)} & ${fmtNum(r.d.median, 2)} \\\\`)
      .join('\n');
    const tex = `\\begin{tabular}{lrrrr}\n\\toprule\nGroup & $N$ & Mean & SD & Median \\\\\n\\midrule\n${texRows}\n\\bottomrule\n\\end{tabular}`;
    triggerBlobDownload(`${c.sheetName}_pivot.tex`, tex, 'application/x-tex');
    const copied = await copyText(tex);
    ctx.onToast(
      copied.ok
        ? 'Exported the LaTeX booktabs summary pivot table and copied it to the clipboard.'
        : `Exported the LaTeX booktabs summary pivot table. It was not copied to the clipboard: ${copied.error}`
    );
  });
}
