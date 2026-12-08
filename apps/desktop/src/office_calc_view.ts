// Calc sheet markup: formula bar, grid with colour scales, data loaders, exports, chart studio and pivot panel.

import { colIdxToLabel } from './office_calc_engine';
import { fmtNum, fmtP } from './office_math';
import type { AcademicOfficeStatsCtx } from './office_types';
import { html, rawHtml, setHtml } from './html_util';
import { computeScaleColor } from './office_calc_model';
import type { OlsResult } from './office_math';
import type { CalcState } from './office_types';
import type { DescriptiveSummary } from './office_math';

/** Renders the Calc sheet and its side panels into host. */
export function renderCalcSheet({
  c,
  chartOut,
  colMinMax,
  ctx,
  endDataRow,
  evaluated,
  host,
  pivotRows,
  selAddr,
  selEval,
  selRaw,
}: {
  c: CalcState;
  chartOut: { svg: string; olsSummary: OlsResult | null; };
  colMinMax: Map<number, { min: number; max: number; }>;
  ctx: AcademicOfficeStatsCtx;
  endDataRow: number;
  evaluated: Record<string, string>;
  host: HTMLElement;
  pivotRows: { grp: string; d: DescriptiveSummary; }[];
  selAddr: string;
  selEval: string;
  selRaw: string;
}) {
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
}
