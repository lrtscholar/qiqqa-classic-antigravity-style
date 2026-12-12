// PRISMA 2020 flow diagram, forest, funnel, risk-of-bias and power-curve SVG builders.
import { niceTicks, tickDecimals } from './chart_ticks';
import { fmtNum, fmtP } from './office_math';
import { computePowerAtN } from './office_meta';
import type { MetaAnalysisOutput } from './office_meta';
import type { PrismaCounts, RoB2StudyRow, RoBJudgment } from './office_types';
import { escapeXml } from './office_util';

// ============================================================================
// Sub-Workbench 4: PRISMA 2020, Meta-Analysis & StatCheck SVG Generators
// ============================================================================

/** Derived PRISMA 2020 box totals, plus a plain-language warning when the user's counts do not add up. */
export function prismaTotals(p: PrismaCounts) {
  // Left column: databases and registers. Right column: other methods (PRISMA 2020 template for updated searches).
  const totalIdentified = p.dbCount + p.regCount;
  const totalPreRemoved = p.dupRemoved + p.autoRemoved + p.otherPreRemoved;
  const recordsScreened = Math.max(0, totalIdentified - totalPreRemoved);
  const reportsSought = Math.max(0, recordsScreened - p.screenExcluded);
  const reportsAssessed = Math.max(0, reportsSought - p.notRetrieved);
  const totalFullTextExcluded = p.exclusionReasons.reduce((acc, r) => acc + r.count, 0);
  const otherSought = p.otherSourceCount;
  const otherNotRetrieved = p.otherNotRetrieved ?? 0;
  const otherAssessed = Math.max(0, otherSought - otherNotRetrieved);
  const otherExcluded = p.otherExcluded ?? 0;
  const expectedReportsIncluded = reportsAssessed - totalFullTextExcluded + (otherAssessed - otherExcluded);
  const problems: string[] = [];
  if (totalPreRemoved > totalIdentified) problems.push(`More records removed before screening (${totalPreRemoved}) than identified in databases and registers (${totalIdentified}).`);
  if (p.screenExcluded > recordsScreened) problems.push(`More records excluded at screening (${p.screenExcluded}) than screened (${recordsScreened}).`);
  if (otherNotRetrieved > otherSought) problems.push(`Other methods: more reports not retrieved (${otherNotRetrieved}) than sought (${otherSought}).`);
  if (otherExcluded > otherAssessed) problems.push(`Other methods: more reports excluded (${otherExcluded}) than assessed (${otherAssessed}).`);
  if (expectedReportsIncluded !== p.reportsIncluded)
    problems.push(
      `Reports included from databases (${reportsAssessed} − ${totalFullTextExcluded}) plus other methods (${otherAssessed} − ${otherExcluded}) is ${expectedReportsIncluded}, but reports of included studies is ${p.reportsIncluded}.`
    );
  if (p.studiesIncluded > p.reportsIncluded) problems.push(`Studies included (${p.studiesIncluded}) is more than reports of included studies (${p.reportsIncluded}).`);
  return {
    totalIdentified, totalPreRemoved, recordsScreened, reportsSought, reportsAssessed, totalFullTextExcluded,
    otherSought, otherNotRetrieved, otherAssessed, otherExcluded, expectedReportsIncluded, problems,
  };
}

export function buildPrisma2020Svg(p: PrismaCounts): string {
  const { totalIdentified, totalPreRemoved, recordsScreened, reportsSought, reportsAssessed, totalFullTextExcluded, otherSought, otherNotRetrieved, otherAssessed, otherExcluded } =
    prismaTotals(p);

  const w = 1100;
  // Word-wrap every exclusion reason (never cut mid-word) and grow the box to fit.
  const wrapWords = (text: string, max: number): string[] => {
    const out: string[] = [];
    let line = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
      if (line && (line + ' ' + word).length > max) {
        out.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) out.push(line);
    return out;
  };
  const maxReasonLines = 11;
  const wrapped: string[] = [];
  let shownReasons = 0;
  for (const r of p.exclusionReasons) {
    const lines = wrapWords(`• ${r.reason} (n = ${r.count})`, 37);
    if (wrapped.length + lines.length > maxReasonLines) break;
    lines.forEach((l, i) => wrapped.push(i === 0 ? l : `   ${l}`));
    shownReasons++;
  }
  if (shownReasons < p.exclusionReasons.length) wrapped.push(`+ ${p.exclusionReasons.length - shownReasons} more reason(s) in the table`);
  // System UI fonts can occupy 18 units at 13px. Keep each line, the box and
  // the lower joining arrow in sync even with all eleven wrapped lines.
  const reasonLeading = 19;
  const reasonLines = wrapped
    .map((l, idx) => `<text x="488" y="${388 + idx * reasonLeading}" font-size="13" fill="#1e293b" xml:space="preserve">${escapeXml(l)}</text>`)
    .join('');
  const reasonBoxH = Math.max(114, 48 + wrapped.length * reasonLeading);
  // The other-methods arrow joins the included box from below, clear of the exclusion-reasons box.
  const joinY = Math.max(562, 346 + reasonBoxH + 16);
  const h = joinY + 14;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#0f172a;">
    <defs>
      <marker id="prisma-arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
        <path d="M0,0 L8,4 L0,8 Z" fill="#1e293b"/>
      </marker>
    </defs>
    <text x="${w / 2}" y="24" text-anchor="middle" font-size="15" font-weight="700" fill="#0f172a">PRISMA 2020 Systematic Review Flow Diagram</text>

    <!-- Phase Left Strip -->
    <rect x="14" y="42" width="28" height="122" rx="5" fill="#dbeafe" stroke="#3b82f6"/>
    <text x="28" y="103" text-anchor="middle" font-size="13" font-weight="700" fill="#1e3a8a" transform="rotate(-90 28 103)">IDENTIFICATION</text>

    <rect x="14" y="176" width="28" height="278" rx="5" fill="#fef3c7" stroke="#f59e0b"/>
    <text x="28" y="315" text-anchor="middle" font-size="13" font-weight="700" fill="#78350f" transform="rotate(-90 28 315)">SCREENING</text>

    <rect x="14" y="466" width="28" height="78" rx="5" fill="#dcfce7" stroke="#22c55e"/>
    <text x="28" y="505" text-anchor="middle" font-size="13" font-weight="700" fill="#14532d" transform="rotate(-90 28 505)">INCLUDED</text>

    <!-- Box 1L: Identified -->
    <rect x="60" y="46" width="310" height="108" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="74" y="68" font-size="13" font-weight="700">Records identified from (n = ${totalIdentified}):</text>
    <text x="80" y="92" font-size="13" fill="#1e293b">• Databases (n = ${p.dbCount})</text>
    <text x="80" y="112" font-size="13" fill="#1e293b">• Registers (n = ${p.regCount})</text>

    <!-- Box 1R: Removed before screening -->
    <rect x="472" y="46" width="290" height="108" rx="6" fill="#fff7ed" stroke="#ea580c" stroke-width="1.3"/>
    <text x="486" y="68" font-size="13" font-weight="700" fill="#7c2d12">Removed before screening (n = ${totalPreRemoved}):</text>
    <text x="490" y="88" font-size="13" fill="#1e293b">• Duplicate records (n = ${p.dupRemoved})</text>
    <text x="490" y="106" font-size="13" fill="#1e293b">• Automation ineligible (n = ${p.autoRemoved})</text>
    <text x="490" y="124" font-size="13" fill="#1e293b">• Other reasons (n = ${p.otherPreRemoved})</text>
    <line x1="370" y1="100" x2="469" y2="100" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>

    <!-- Box 2L: Screened -->
    <line x1="215" y1="154" x2="215" y2="178" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="60" y="182" width="310" height="62" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="74" y="208" font-size="13" font-weight="700">Records screened (title &amp; abstract)</text>
    <text x="74" y="227" font-size="13" fill="#1e3a8a" font-weight="600">(n = ${recordsScreened})</text>

    <!-- Box 2R: Excluded at title/abstract -->
    <rect x="472" y="182" width="290" height="62" rx="6" fill="#fef2f2" stroke="#dc2626" stroke-width="1.3"/>
    <text x="486" y="208" font-size="13" font-weight="700" fill="#7f1d1d">Records excluded at screening</text>
    <text x="486" y="227" font-size="13" fill="#1e293b">(n = ${p.screenExcluded})</text>
    <line x1="370" y1="213" x2="469" y2="213" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>

    <!-- Box 3L: Sought for retrieval -->
    <line x1="215" y1="244" x2="215" y2="268" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="60" y="272" width="310" height="58" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="74" y="297" font-size="13" font-weight="700">Reports sought for full-text retrieval</text>
    <text x="74" y="315" font-size="13" fill="#1e3a8a" font-weight="600">(n = ${reportsSought})</text>

    <!-- Box 3R: Not retrieved -->
    <rect x="472" y="272" width="290" height="58" rx="6" fill="#fef2f2" stroke="#dc2626" stroke-width="1.3"/>
    <text x="486" y="297" font-size="13" font-weight="700" fill="#7f1d1d">Reports not retrieved</text>
    <text x="486" y="315" font-size="13" fill="#1e293b">(n = ${p.notRetrieved})</text>
    <line x1="370" y1="301" x2="469" y2="301" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>

    <!-- Box 4L: Assessed for eligibility -->
    <line x1="215" y1="330" x2="215" y2="354" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="60" y="358" width="310" height="84" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="74" y="388" font-size="13" font-weight="700">Full-text reports assessed for eligibility</text>
    <text x="74" y="408" font-size="13" fill="#1e3a8a" font-weight="600">(n = ${reportsAssessed})</text>

    <!-- Box 4R: Excluded with categorized reasons -->
    <rect x="472" y="346" width="290" height="${reasonBoxH}" rx="6" fill="#fef2f2" stroke="#dc2626" stroke-width="1.3"/>
    <text x="486" y="366" font-size="13" font-weight="700" fill="#7f1d1d">Reports excluded (Total n = ${totalFullTextExcluded}):</text>
    ${reasonLines}
    <line x1="370" y1="400" x2="469" y2="400" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>

    <!-- Box 5L: Included -->
    <line x1="215" y1="442" x2="215" y2="468" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="60" y="472" width="310" height="70" rx="6" fill="#f0fdf4" stroke="#16a34a" stroke-width="1.8"/>
    <text x="74" y="497" font-size="13" font-weight="700" fill="#14532d">Studies included in review (n = ${p.studiesIncluded})</text>
    <text x="74" y="518" font-size="13" fill="#14532d">Reports of included studies (n = ${p.reportsIncluded})</text>

    <!-- Right column: identification via other methods -->
    <text x="935" y="38" text-anchor="middle" font-size="13" font-weight="700" fill="#475569">Other methods</text>
    <rect x="790" y="46" width="290" height="108" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="804" y="68" font-size="13" font-weight="700">Records identified from:</text>
    <text x="810" y="92" font-size="13" fill="#1e293b">websites, organisations and</text>
    <text x="810" y="110" font-size="13" fill="#1e293b">citation searching (n = ${otherSought})</text>
    <line x1="935" y1="154" x2="935" y2="178" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="790" y="182" width="290" height="62" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="804" y="208" font-size="13" font-weight="700">Reports sought for retrieval</text>
    <text x="804" y="227" font-size="13" fill="#1e3a8a" font-weight="600">(n = ${otherSought})</text>
    <line x1="935" y1="244" x2="935" y2="268" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="790" y="272" width="290" height="58" rx="6" fill="#fef2f2" stroke="#dc2626" stroke-width="1.3"/>
    <text x="804" y="297" font-size="13" font-weight="700" fill="#7f1d1d">Reports not retrieved</text>
    <text x="804" y="315" font-size="13" fill="#1e293b">(n = ${otherNotRetrieved})</text>
    <rect x="790" y="358" width="290" height="84" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="804" y="384" font-size="13" font-weight="700">Reports assessed for eligibility</text>
    <text x="804" y="402" font-size="13" fill="#1e3a8a" font-weight="600">(n = ${otherAssessed})</text>
    <text x="804" y="426" font-size="13" fill="#7f1d1d">Reports excluded (n = ${otherExcluded})</text>
    <line x1="935" y1="330" x2="935" y2="354" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <path d="M 935 442 L 935 ${joinY} L 215 ${joinY} L 215 546" fill="none" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
  </svg>`;
}

export function buildRob2TrafficLightSvg(rows: RoB2StudyRow[]): string {
  const domains: { key: keyof RoB2StudyRow; short: string }[] = [
    { key: 'd1Randomization', short: 'D1: Random.' },
    { key: 'd2Deviations', short: 'D2: Deviat.' },
    { key: 'd3MissingData', short: 'D3: Missing' },
    { key: 'd4Measurement', short: 'D4: Measure.' },
    { key: 'd5Reporting', short: 'D5: Report.' },
    { key: 'overall', short: 'Overall' },
  ];
  const rowH = 30;
  const topH = 48;
  const summaryH = 128;
  const w = 680;
  const h = topH + rows.length * rowH + summaryH;

  const colColor = (j: RoBJudgment) => (j === 'Low' ? '#16a34a' : j === 'SomeConcerns' ? '#eab308' : '#dc2626');
  const colSym = (j: RoBJudgment) => (j === 'Low' ? '+' : j === 'SomeConcerns' ? '!' : 'X');

  const hdrs = domains
    .map((d, idx) => `<text x="${220 + idx * 72}" y="34" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">${d.short}</text>`)
    .join('');

  const matrixMarkup = rows
    .map((r, rIdx) => {
      const cy = topH + rIdx * rowH + 14;
      const circles = domains
        .map((d, cIdx) => {
          const j = r[d.key] as RoBJudgment;
          const cx = 220 + cIdx * 72;
          return `<circle cx="${cx}" cy="${cy}" r="10.5" fill="${colColor(j)}"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#ffffff">${colSym(j)}</text>`;
        })
        .join('');
      return `<text x="16" y="${cy + 4}" font-size="11.5" fill="#1e293b">${escapeXml(r.study.slice(0, 26))}</text>${circles}`;
    })
    .join('');

  // Horizontal percentage summary bars at bottom
  const barStartY = topH + rows.length * rowH + 26;
  const n = Math.max(1, rows.length);
  const barsMarkup = domains
    .map((d, idx) => {
      const lowCnt = rows.filter((r) => r[d.key] === 'Low').length;
      const someCnt = rows.filter((r) => r[d.key] === 'SomeConcerns').length;
      const highCnt = rows.filter((r) => r[d.key] === 'High').length;
      const barW = 420;
      const wLow = (lowCnt / n) * barW;
      const wSome = (someCnt / n) * barW;
      const wHigh = (highCnt / n) * barW;
      const y = barStartY + idx * 15;
      return `
        <text x="195" y="${y + 9}" text-anchor="end" font-size="10" fill="#334155">${d.short}</text>
        <rect x="205" y="${y}" width="${wLow.toFixed(1)}" height="10" fill="#16a34a"/>
        <rect x="${(205 + wLow).toFixed(1)}" y="${y}" width="${wSome.toFixed(1)}" height="10" fill="#eab308"/>
        <rect x="${(205 + wLow + wSome).toFixed(1)}" y="${y}" width="${wHigh.toFixed(1)}" height="10" fill="#dc2626"/>
      `;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#0f172a;">
    <text x="16" y="20" font-size="13.5" font-weight="700">Cochrane RoB 2 Traffic-Light Matrix &amp; Domain Summary</text>
    ${hdrs}
    <line x1="12" y1="42" x2="${w - 12}" y2="42" stroke="#cbd5e1"/>
    ${matrixMarkup}
    ${barsMarkup}
  </svg>`;
}

export function buildForestPlotSvg(meta: MetaAnalysisOutput, measureLabel: string, nullValue: number, modelLabel: string, showPrediction = true): string {
  const rowH = 28;
  const topH = 54;
  const botH = 82;
  const w = 740;
  const h = topH + Math.max(1, meta.k) * rowH + botH;

  if (meta.k === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="140"><text x="370" y="70" text-anchor="middle" fill="#64748b">Include at least 1 study to render Forest Plot.</text></svg>`;
  }

  const allLows = [...meta.studies.map((s) => s.ciLow), ...(showPrediction ? [meta.predLow] : []), nullValue - 0.2];
  const allHighs = [...meta.studies.map((s) => s.ciHigh), ...(showPrediction ? [meta.predHigh] : []), nullValue + 0.2];
  const xMin = Math.min(...allLows) - 0.15;
  const xMax = Math.max(...allHighs) + 0.15;
  const plotL = 195;
  const plotR = 505;
  const plotW = plotR - plotL;
  const sx = (v: number) => plotL + ((v - xMin) / Math.max(1e-6, xMax - xMin)) * plotW;

  const nullX = sx(nullValue);
  const poolX = sx(meta.pooled);

  const studyRows = meta.studies
    .map((st, idx) => {
      const y = topH + idx * rowH + 14;
      const cx = sx(st.yi);
      const lx = sx(st.ciLow);
      const rx = sx(st.ciHigh);
      const sqSize = Math.max(5, Math.min(15, 4 + Math.sqrt(st.weightPct) * 2.2));
      return `
        <text x="14" y="${y + 4}" font-size="11.5" fill="#0f172a">${escapeXml(st.label.slice(0, 26))}</text>
        <line x1="${lx.toFixed(1)}" y1="${y}" x2="${rx.toFixed(1)}" y2="${y}" stroke="#1e293b" stroke-width="1.5"/>
        <rect x="${(cx - sqSize / 2).toFixed(1)}" y="${(y - sqSize / 2).toFixed(1)}" width="${sqSize.toFixed(1)}" height="${sqSize.toFixed(1)}" fill="#1d4ed8"/>
        <text x="520" y="${y + 4}" font-size="11" font-family="monospace" fill="#1e293b">${fmtNum(st.yi, 2)} [${fmtNum(st.ciLow, 2)}, ${fmtNum(st.ciHigh, 2)}]</text>
        <text x="724" y="${y + 4}" text-anchor="end" font-size="11" font-family="monospace" fill="#475569">${fmtNum(st.weightPct, 1)}%</text>
      `;
    })
    .join('');

  const sumY = topH + meta.k * rowH + 20;
  const dL = sx(meta.ciLow);
  const dR = sx(meta.ciHigh);
  const pL = sx(meta.predLow);
  const pR = sx(meta.predHigh);
  const diamondPts = `${dL.toFixed(1)},${sumY} ${poolX.toFixed(1)},${sumY - 7} ${dR.toFixed(1)},${sumY} ${poolX.toFixed(1)},${sumY + 7}`;

  const ticks = niceTicks(xMin, xMax, 5);
  const tickDec = tickDecimals(ticks);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#0f172a;">
    <text x="14" y="22" font-size="14" font-weight="700">Meta-Analysis Forest Plot — ${escapeXml(measureLabel)} (${escapeXml(modelLabel)})</text>
    <text x="14" y="42" font-size="11" font-weight="700" fill="#475569">Study (Year)</text>
    <text x="${(plotL + plotR) / 2}" y="42" text-anchor="middle" font-size="11" font-weight="700" fill="#475569">Effect &amp; 95% CI</text>
    <text x="520" y="42" font-size="11" font-weight="700" fill="#475569">Estimate [95% CI]</text>
    <text x="724" y="42" text-anchor="end" font-size="11" font-weight="700" fill="#475569">Weight</text>
    <line x1="12" y1="48" x2="${w - 12}" y2="48" stroke="#94a3b8"/>

    <!-- Reference Lines -->
    <line x1="${nullX.toFixed(1)}" y1="48" x2="${nullX.toFixed(1)}" y2="${sumY + 14}" stroke="#64748b" stroke-dasharray="3 3"/>
    <line x1="${poolX.toFixed(1)}" y1="48" x2="${poolX.toFixed(1)}" y2="${sumY}" stroke="#dc2626" stroke-dasharray="4 3" stroke-opacity="0.7"/>

    ${studyRows}

    <line x1="12" y1="${sumY - 12}" x2="${w - 12}" y2="${sumY - 12}" stroke="#cbd5e1"/>
    <!-- 95% Prediction Interval Whiskers + Pooled Diamond -->
    <line x1="${pL.toFixed(1)}" y1="${sumY}" x2="${pR.toFixed(1)}" y2="${sumY}" stroke="#dc2626" stroke-width="1.3" stroke-dasharray="2 2"${showPrediction ? '' : ' display="none"'}/>
    <polygon points="${diamondPts}" fill="#dc2626"/>
    <text x="14" y="${sumY + 4}" font-size="12" font-weight="700" fill="#991b1b">Pooled (k = ${meta.k})</text>
    <text x="520" y="${sumY + 4}" font-size="11.5" font-weight="700" font-family="monospace" fill="#991b1b">${fmtNum(meta.pooled, 2)} [${fmtNum(meta.ciLow, 2)}, ${fmtNum(meta.ciHigh, 2)}]</text>
    <text x="724" y="${sumY + 4}" text-anchor="end" font-size="11.5" font-weight="700" font-family="monospace">100%</text>

    <!-- X Axis & Heterogeneity Footer -->
    <line x1="${plotL}" y1="${sumY + 18}" x2="${plotR}" y2="${sumY + 18}" stroke="#475569"/>
    ${ticks.map((tk) => `<text x="${sx(tk).toFixed(1)}" y="${sumY + 32}" text-anchor="middle" font-size="11" fill="#475569">${tk.toFixed(tickDec)}</text>`).join('')}
    <text x="14" y="${h - 12}" font-size="11" fill="#334155">
      Heterogeneity: Q(${meta.qDf}) = ${fmtNum(meta.qStat, 2)} (p ${fmtP(meta.qPValue)}), I² = ${fmtNum(meta.i2Pct, 1)}%, τ² = ${fmtNum(meta.tau2, 4)} | Test of overall effect: ${meta.testKind === 't' ? `t(${meta.testDf})` : 'z'} = ${fmtNum(meta.zStat, 2)} (p ${fmtP(meta.pValue)})
    </text>
  </svg>`;
}

export function buildContourFunnelPlotSvg(meta: MetaAnalysisOutput): string {
  const w = 520;
  const h = 360;
  const padL = 56;
  const padR = 24;
  const padT = 44;
  const padB = 46;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  if (meta.k === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><text x="260" y="180" text-anchor="middle" fill="#64748b">No active studies</text></svg>`;
  }

  const maxSe = Math.max(0.25, ...meta.studies.map((s) => s.sei)) * 1.18;
  const spread = Math.max(0.8, maxSe * 2.7, ...meta.studies.map((s) => Math.abs(s.yi - meta.pooled) * 1.25));
  const xMin = Math.min(0 - spread * 0.7, meta.pooled - spread);
  const xMax = Math.max(0 + spread * 0.7, meta.pooled + spread);

  const sx = (v: number) => padL + ((v - xMin) / (xMax - xMin)) * plotW;
  const sy = (se: number) => padT + (se / maxSe) * plotH; // 0 at top, maxSe at bottom!

  const zeroX = sx(0);
  const botY = sy(maxSe);
  const topY = sy(0);

  // Contour triangles centered at 0: z = 1.645 (p=.10), z = 1.96 (p=.05), z = 2.576 (p=.01)
  const polyForZ = (zVal: number) => {
    const lx = Math.max(padL, sx(-zVal * maxSe));
    const rx = Math.min(padL + plotW, sx(zVal * maxSe));
    return `${zeroX.toFixed(1)},${topY.toFixed(1)} ${lx.toFixed(1)},${botY.toFixed(1)} ${rx.toFixed(1)},${botY.toFixed(1)}`;
  };

  // Pseudo 95% CI triangle centered at pooled estimate
  const poolX = sx(meta.pooled);
  const ciL = sx(meta.pooled - 1.96 * maxSe);
  const ciR = sx(meta.pooled + 1.96 * maxSe);

  const dots = meta.studies
    .map(
      (s) =>
        `<circle cx="${sx(s.yi).toFixed(1)}" cy="${sy(s.sei).toFixed(1)}" r="5" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.2"><title>${escapeXml(s.label)}: y=${fmtNum(s.yi, 2)}, SE=${fmtNum(s.sei, 2)}</title></circle>`
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#0f172a;">
    <text x="${w / 2}" y="20" text-anchor="middle" font-size="13.5" font-weight="700">Contour-Enhanced Funnel Plot</text>
    <text x="${w / 2}" y="36" text-anchor="middle" font-size="11" fill="#475569">Egger Asymmetry Intercept = ${fmtNum(meta.eggerIntercept, 2)} (t = ${fmtNum(meta.eggerT, 2)}, p ${fmtP(meta.eggerP)})</text>

    <!-- Background p < .01 region -->
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#dbeafe" stroke="#94a3b8"/>
    <!-- .01 < p < .05 -->
    <polygon points="${polyForZ(2.576)}" fill="#eff6ff"/>
    <!-- .05 < p < .10 -->
    <polygon points="${polyForZ(1.96)}" fill="#fef3c7"/>
    <!-- p > .10 (non-significant center) -->
    <polygon points="${polyForZ(1.645)}" fill="#ffffff"/>

    <!-- Pooled 95% pseudo-CI funnel -->
    <line x1="${poolX.toFixed(1)}" y1="${topY}" x2="${poolX.toFixed(1)}" y2="${botY}" stroke="#dc2626" stroke-width="1.5"/>
    <line x1="${poolX.toFixed(1)}" y1="${topY}" x2="${ciL.toFixed(1)}" y2="${botY}" stroke="#dc2626" stroke-dasharray="4 3"/>
    <line x1="${poolX.toFixed(1)}" y1="${topY}" x2="${ciR.toFixed(1)}" y2="${botY}" stroke="#dc2626" stroke-dasharray="4 3"/>

    ${dots}

    <!-- Y axis labels (Standard Error) -->
    <text x="${padL - 6}" y="${sy(0) + 4}" text-anchor="end" font-size="10.5" fill="#475569">0.00</text>
    <text x="${padL - 6}" y="${sy(maxSe / 2) + 4}" text-anchor="end" font-size="10.5" fill="#475569">${fmtNum(maxSe / 2, 2)}</text>
    <text x="${padL - 6}" y="${sy(maxSe) + 4}" text-anchor="end" font-size="10.5" fill="#475569">${fmtNum(maxSe, 2)}</text>
    <text x="15" y="${padT + plotH / 2}" text-anchor="middle" font-size="11.5" font-weight="600" transform="rotate(-90 15 ${padT + plotH / 2})">Standard Error (SE)</text>
    <text x="${padL + plotW / 2}" y="${h - 10}" text-anchor="middle" font-size="11.5" font-weight="600">Effect Size (White: p&gt;.10, Amber: .05–.10, Blue: p&lt;.05)</text>
  </svg>`;
}

export function buildPowerCurveSvg(
  kind: 'ttest2' | 'correl' | 'mult_reg',
  effect: number,
  alpha: number,
  targetPower: number,
  predictors: number,
  reqN: number
): string {
  const w = 540;
  const h = 250;
  const padL = 52;
  const padR = 22;
  const padT = 36;
  const padB = 40;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxN = Math.max(60, Math.min(2000, Math.round(reqN * 1.65)));
  const minN = kind === 'mult_reg' ? predictors + 6 : 8;
  const sx = (n: number) => padL + ((n - minN) / Math.max(1, maxN - minN)) * plotW;
  const sy = (pw: number) => padT + plotH - pw * plotH;

  const pts: string[] = [];
  const steps = 45;
  for (let i = 0; i <= steps; i++) {
    const nVal = Math.round(minN + (i / steps) * (maxN - minN));
    const pw = computePowerAtN(kind, nVal, effect, alpha, predictors);
    pts.push(`${sx(nVal).toFixed(1)},${sy(pw).toFixed(1)}`);
  }

  const reqX = sx(Math.min(maxN, reqN));
  const reqY = sy(targetPower);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#0f172a;">
    <text x="${w / 2}" y="20" text-anchor="middle" font-size="13" font-weight="700">A-Priori Statistical Power Curve — Required N* = ${reqN} (Power ≥ ${Math.round(targetPower * 100)}%)</text>
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#f8fafc" stroke="#94a3b8"/>
    <line x1="${padL}" y1="${sy(targetPower).toFixed(1)}" x2="${padL + plotW}" y2="${sy(targetPower).toFixed(1)}" stroke="#16a34a" stroke-dasharray="4 3"/>
    <line x1="${reqX.toFixed(1)}" y1="${padT}" x2="${reqX.toFixed(1)}" y2="${padT + plotH}" stroke="#dc2626" stroke-dasharray="4 3"/>
    <polyline fill="none" stroke="#2563eb" stroke-width="2.5" points="${pts.join(' ')}"/>
    <circle cx="${reqX.toFixed(1)}" cy="${reqY.toFixed(1)}" r="5" fill="#dc2626"/>
    <text x="${padL - 6}" y="${sy(1) + 4}" text-anchor="end" font-size="10">1.0</text>
    <text x="${padL - 6}" y="${sy(targetPower) + 4}" text-anchor="end" font-size="10" fill="#166534">${targetPower.toFixed(2)}</text>
    <text x="${padL - 6}" y="${sy(0) + 4}" text-anchor="end" font-size="10">0.0</text>
    <text x="${sx(minN).toFixed(1)}" y="${h - 12}" text-anchor="middle" font-size="10.5">N=${minN}</text>
    <text x="${reqX.toFixed(1)}" y="${h - 12}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#dc2626">N*=${reqN}</text>
    <text x="${sx(maxN).toFixed(1)}" y="${h - 12}" text-anchor="middle" font-size="10.5">N=${maxN}</text>
  </svg>`;
}
