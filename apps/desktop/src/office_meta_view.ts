// Meta-analysis tab of the PRISMA & Stats lab: study table, forest and funnel plots,
// subgroup analysis, leave-one-out, and import from the Synthesis Matrix.
import { downloadSvgAsPng, triggerBlobDownload } from './office_download';
import { pushFigureToSlides } from './office_figure_push';
import { fmtNum, fmtP } from './office_math';
import { computeMetaAnalysis, computeSubgroupAnalysis, isMetaStudyComplete, resolveHedgesGFromRaw } from './office_meta';
import { buildContourFunnelPlotSvg, buildForestPlotSvg } from './office_prisma_svg';
import { isSampleContent, markSampleSvg, saveState } from './office_state';
import type { AcademicOfficeStatsCtx, OfficeStatsPersistedState } from './office_types';
import { uid } from './office_util';
import { html, rawHtml, setHtml } from './html_util';
import { planMatrixImport, rankMatrixColumns } from './meta_import';

export function renderMetaAnalysisTab(
  stage: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const ps = state.prismaStats;
  const meta = computeMetaAnalysis(ps);
  const subgroups = computeSubgroupAnalysis(
    ps.metaStudies
      .filter((st) => st.included && isMetaStudyComplete(st))
      .map((st) => ({ id: st.id, label: st.studyLabel, subgroup: st.subgroup, ...resolveHedgesGFromRaw(st) })),
    ps.metaModel,
    ps.metaNullValue
  );
  const modelLabel = ps.metaModel === 'random_dl' ? 'DerSimonian–Laird Random-Effects' : 'Inverse-Variance Fixed-Effect';
  const metaIsSample = isSampleContent();
  const forestSvg = markSampleSvg(buildForestPlotSvg(meta, ps.metaMeasureLabel, ps.metaNullValue, modelLabel), metaIsSample);
  const funnelSvg = markSampleSvg(buildContourFunnelPlotSvg(meta), metaIsSample);

  setHtml(stage, html`
    <div class="aos-kpi-strip">
      <div class="aos-kpi"><div class="aos-muted">Pooled Effect [95% CI]</div><div class="aos-kpi-val">${fmtNum(meta.pooled, 3)} [${fmtNum(meta.ciLow, 3)}, ${fmtNum(meta.ciHigh, 3)}]</div></div>
      <div class="aos-kpi"><div class="aos-muted">z-Stat &amp; Two-Tailed p</div><div class="aos-kpi-val">z = ${fmtNum(meta.zStat, 2)}, p ${fmtP(meta.pValue)}</div></div>
      <div class="aos-kpi"><div class="aos-muted">Cochran’s Q &amp; I²%</div><div class="aos-kpi-val">Q = ${fmtNum(meta.qStat, 2)}, I² = ${fmtNum(meta.i2Pct, 1)}%</div></div>
      <div class="aos-kpi"><div class="aos-muted">Between-Study τ² (DL)</div><div class="aos-kpi-val">${fmtNum(meta.tau2, 4)}</div></div>
      <div class="aos-kpi"><div class="aos-muted">95% Prediction Interval</div><div class="aos-kpi-val">[${fmtNum(meta.predLow, 2)}, ${fmtNum(meta.predHigh, 2)}]</div></div>
      <div class="aos-kpi"><div class="aos-muted">Egger Funnel Asymmetry</div><div class="aos-kpi-val">t = ${fmtNum(meta.eggerT, 2)}, p ${fmtP(meta.eggerP)}</div></div>
    </div>

    <div class="aos-card">
      <div class="aos-card-title">
        <span>Meta-Analysis Study Matrix (Direct Effect/SE or Raw Two-Group Hedges’ g Calculator)</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <select class="aos-select" id="aos-m-model">
            <option value="random_dl" ${ps.metaModel === 'random_dl' ? 'selected' : ''}>DerSimonian–Laird Random-Effects</option>
            <option value="fixed_iv" ${ps.metaModel === 'fixed_iv' ? 'selected' : ''}>Inverse-Variance Fixed-Effect</option>
          </select>
          <button class="aos-btn aos-btn-sm" id="aos-m-import-vault" title="Read effect sizes you typed into the Synthesis Matrix (for example “g = 0.45, SE = 0.12” or “r = .32, n = 120”). Papers without one are skipped, never guessed.">+ Import from Synthesis Matrix</button>
          <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-m-add">+ Add Study</button>
        </div>
      </div>
      <div style="overflow-x:auto;">
        <table class="aos-table">
          <thead>
            <tr>
              <th>Use</th><th>Author</th><th>Year</th><th>Subgroup</th><th>Input Mode</th>
              <th>Direct yi / SE (or Raw M1,SD1,N1 vs M2,SD2,N2)</th>
              <th>Resolved yi (SE)</th><th>Del</th>
            </tr>
          </thead>
          <tbody>
            ${ps.metaStudies
              .map((st, idx) => {
                const res = resolveHedgesGFromRaw(st);
                return html`<tr>
                  <td><input type="checkbox" data-ms-inc="${idx}" ${st.included ? 'checked' : ''} aria-label="Use this study in the analysis"/></td>
                  <td><input class="aos-input" style="width:115px;padding:2px 5px;" data-ms-lbl="${idx}" value="${st.studyLabel}" placeholder="Author" aria-label="Study author" title="${st.source ?? ''}"/></td>
                  <td><input type="number" class="aos-input" style="width:64px;padding:2px 5px;" data-ms-yr="${idx}" value="${st.year}" aria-label="Study year"/></td>
                  <td><input class="aos-input" style="width:96px;padding:2px 5px;" data-ms-sub="${idx}" value="${st.subgroup}" placeholder="None" aria-label="Subgroup" list="aos-m-subgroups"/></td>
                  <td>
                    <select class="aos-select" style="padding:2px 4px;" data-ms-mode="${idx}">
                      <option value="direct" ${st.inputMode === 'direct' ? 'selected' : ''}>Direct (yi, SE)</option>
                      <option value="raw_means" ${st.inputMode === 'raw_means' ? 'selected' : ''}>Raw → Hedges’ g</option>
                    </select>
                  </td>
                  <td>
                    ${
                      st.inputMode === 'direct'
                        ? html`yi: <input type="number" step="0.01" class="aos-input" style="width:68px;padding:2px 4px;" data-ms-num="yi" data-ms-i="${idx}" value="${st.yi}"/>
                           SE: <input type="number" step="0.01" class="aos-input" style="width:68px;padding:2px 4px;" data-ms-num="sei" data-ms-i="${idx}" value="${st.sei}"/>`
                        : html`T(M,SD,N): <input type="number" step="0.1" class="aos-input" style="width:54px;padding:2px;" data-ms-num="m1" data-ms-i="${idx}" value="${st.m1}"/>
                           <input type="number" step="0.1" class="aos-input" style="width:50px;padding:2px;" data-ms-num="sd1" data-ms-i="${idx}" value="${st.sd1}"/>
                           <input type="number" class="aos-input" style="width:48px;padding:2px;" data-ms-num="n1" data-ms-i="${idx}" value="${st.n1}"/>
                           C: <input type="number" step="0.1" class="aos-input" style="width:54px;padding:2px;" data-ms-num="m2" data-ms-i="${idx}" value="${st.m2}"/>
                           <input type="number" step="0.1" class="aos-input" style="width:50px;padding:2px;" data-ms-num="sd2" data-ms-i="${idx}" value="${st.sd2}"/>
                           <input type="number" class="aos-input" style="width:48px;padding:2px;" data-ms-num="n2" data-ms-i="${idx}" value="${st.n2}"/>`
                    }
                  </td>
                  <td style="font-family:monospace;">${isMetaStudyComplete(st) ? html`<strong>${fmtNum(res.yi, 3)}</strong> (${fmtNum(res.sei, 3)})` : html`<span class="aos-muted">needs numbers</span>`}</td>
                  <td><button class="aos-btn aos-btn-sm" data-ms-del="${idx}" aria-label="Remove study" title="Remove study">×</button></td>
                </tr>`;
              })
              }
          </tbody>
        </table>
        <datalist id="aos-m-subgroups">${[...new Set(ps.metaStudies.map((m) => m.subgroup.trim()).filter(Boolean))].map((g) => html`<option value="${g}"></option>`)}</datalist>
      </div>
    </div>

    <div class="aos-grid-2">
      <div class="aos-card">
        <div class="aos-card-title">
          <span>Publication Forest Plot SVG</span>
          <div style="display:flex;gap:4px;">
            <button class="aos-btn aos-btn-sm" id="aos-m-dl-forest">Download .svg</button>
            <button class="aos-btn aos-btn-sm" id="aos-m-png-forest">2x .png</button>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-m-push-forest">Push to Slides</button>
          </div>
        </div>
        <div class="aos-svg-frame">${rawHtml(forestSvg)}</div>
      </div>

      <div class="aos-card">
        <div class="aos-card-title">
          <span>Contour-Enhanced Funnel Plot SVG</span>
          <div style="display:flex;gap:4px;">
            <button class="aos-btn aos-btn-sm" id="aos-m-dl-funnel">Download .svg</button>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-m-push-funnel">Push to Slides</button>
          </div>
        </div>
        <div class="aos-svg-frame">${rawHtml(funnelSvg)}</div>
      </div>
    </div>

    <div class="aos-card">
      <div class="aos-card-title"><span>Subgroup Analysis &amp; Test for Subgroup Differences</span></div>
      ${
        subgroups
          ? html`<table class="aos-table">
          <thead><tr><th>Subgroup</th><th>k</th><th>Pooled</th><th>95% CI</th><th>I²%</th><th>τ²</th></tr></thead>
          <tbody>${subgroups.groups.map((g) => html`<tr><td><strong>${g.name}</strong></td><td>${g.k}</td><td>${fmtNum(g.pooled, 3)}</td><td>[${fmtNum(g.ciLow, 3)}, ${fmtNum(g.ciHigh, 3)}]</td><td>${fmtNum(g.i2Pct, 1)}%</td><td>${fmtNum(g.tau2, 4)}</td></tr>`)}</tbody>
        </table>
        <div style="margin-top:6px;" id="aos-m-qbetween">Test for subgroup differences: Q<sub>between</sub> = ${fmtNum(subgroups.qBetween, 2)}, df = ${subgroups.dfBetween}, p ${fmtP(subgroups.pBetween)}, I² = ${fmtNum(subgroups.i2Between, 1)}%
          <span class="aos-muted">(${ps.metaModel === 'random_dl' ? 'random effects, separate τ² per subgroup' : 'fixed effect'})</span></div>`
          : html`<div class="aos-muted">Give studies a subgroup (for example a country or design) in the table above. With two or more subgroups, each subgroup's pooled estimate and Q<sub>between</sub> appear here.</div>`
      }
    </div>

    <div class="aos-card">
      <div class="aos-card-title"><span>Leave-One-Out Meta-Analytic Sensitivity Analysis</span></div>
      <table class="aos-table">
        <thead>
          <tr><th>Omitted Study</th><th>Pooled θ̂_(-j)</th><th>95% CI</th><th>Two-Tailed p</th><th>I²%</th><th>τ² (DL)</th></tr>
        </thead>
        <tbody>
          ${meta.leaveOneOut
            .map(
              (r) =>
                html`<tr><td><strong>${r.omittedLabel}</strong></td><td>${fmtNum(r.pooled, 3)}</td><td>[${fmtNum(r.ciLow, 3)}, ${fmtNum(r.ciHigh, 3)}]</td><td>${fmtP(r.pValue)}</td><td>${fmtNum(r.i2Pct, 1)}%</td><td>${fmtNum(r.tau2, 4)}</td></tr>`
            )
            }
        </tbody>
      </table>
    </div>
  `);

  stage.querySelector<HTMLSelectElement>('#aos-m-model')?.addEventListener('change', (e) => {
    ps.metaModel = (e.target as HTMLSelectElement).value as 'random_dl' | 'fixed_iv';
    saveState(state);
    rerenderAll();
  });
  stage.querySelector<HTMLButtonElement>('#aos-m-import-vault')?.addEventListener('click', () => {
    const matrix = ctx.getSynthesisMatrix?.();
    if (!matrix) {
      ctx.onToast('The Synthesis Matrix is not available here.');
      return;
    }
    const docs = matrix.includedDocIds.length > 0 ? ctx.docs.filter((d) => matrix.includedDocIds.includes(d.id)) : ctx.docs;
    const cols = rankMatrixColumns(matrix.columns);
    const papers = docs.map((d) => {
      const first = (d.authors_display.split(/[;,]/)[0] ?? '').trim() || d.citekey;
      const many = /[;,]|\band\b|&/.test(d.authors_display);
      return {
        docId: d.id,
        label: many ? `${first} et al.` : first,
        year: d.year,
        cells: cols.map((c) => ({ column: c.label, text: matrix.cells[d.id]?.[c.id]?.value ?? '' })).filter((c) => c.text.trim()),
      };
    });
    const plan = planMatrixImport(papers);
    const existing = new Set(ps.metaStudies.map((m) => m.source ?? '').filter(Boolean));
    let added = 0;
    for (const r of plan.rows) {
      const source = `Synthesis Matrix · ${r.column} (@${ctx.docs.find((d) => d.id === r.docId)?.citekey ?? r.docId}): “${r.effect.match.slice(0, 120)}” · ${r.effect.how}`;
      if (existing.has(source)) continue;
      ps.metaStudies.push({
        id: uid('ms'), studyLabel: r.label, year: r.year ?? new Date().getFullYear(), subgroup: '', included: true,
        inputMode: 'direct', yi: Number(r.effect.yi.toFixed(4)), sei: Number(r.effect.sei.toFixed(4)),
        m1: 0, sd1: 0, n1: 0, m2: 0, sd2: 0, n2: 0, source,
      });
      added++;
    }
    if (added > 0 && plan.family && ps.metaStudies.length === added) ps.metaMeasureLabel = plan.family === 'SMD' ? 'SMD (g)' : plan.family;
    saveState(state);
    rerenderAll();
    const parts = [`Imported ${added} stud${added === 1 ? 'y' : 'ies'}${plan.family ? ` (${plan.family})` : ''} from the Synthesis Matrix.`];
    if (plan.missing.length) parts.push(`${plan.missing.length} paper${plan.missing.length === 1 ? ' has' : 's have'} no effect size with an SE, CI or sample size in the matrix.`);
    if (plan.otherScale.length) parts.push(`${plan.otherScale.length} on another scale ${plan.otherScale.length === 1 ? 'was' : 'were'} left out: ${plan.otherScale.slice(0, 3).join(', ')}.`);
    ctx.onToast(parts.join(' '));
  });
  stage.querySelector<HTMLButtonElement>('#aos-m-add')?.addEventListener('click', () => {
    // A blank row stays out of the analysis until its numbers are filled in.
    ps.metaStudies.push({
      id: uid('ms'), studyLabel: '', year: new Date().getFullYear(), subgroup: '',
      included: false, inputMode: 'direct', yi: 0, sei: 0, m1: 0, sd1: 0, n1: 0, m2: 0, sd2: 0, n2: 0,
    });
    saveState(state);
    rerenderAll();
  });
  stage.querySelectorAll<HTMLInputElement>('[data-ms-sub]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const st = ps.metaStudies[Number(inp.dataset.msSub)];
      if (st) { st.subgroup = inp.value.trim(); saveState(state); rerenderAll(); }
    });
  });
  stage.querySelectorAll<HTMLInputElement>('[data-ms-inc]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const s = ps.metaStudies[Number(chk.dataset.msInc)];
      if (!s) return;
      s.included = chk.checked;
      saveState(state);
      rerenderAll();
      if (s.included && !isMetaStudyComplete(s)) {
        ctx.onToast(s.inputMode === 'direct' ? 'This study needs an SE above 0 before it counts in the analysis.' : 'This study needs both group sizes (2 or more) and SDs before it counts in the analysis.');
      }
    });
  });
  stage.querySelectorAll<HTMLInputElement>('[data-ms-lbl]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const s = ps.metaStudies[Number(inp.dataset.msLbl)];
      if (s) { s.studyLabel = inp.value; saveState(state); rerenderAll(); }
    });
  });
  stage.querySelectorAll<HTMLInputElement>('[data-ms-yr]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const s = ps.metaStudies[Number(inp.dataset.msYr)];
      if (s) { s.year = Number(inp.value) || 2025; saveState(state); rerenderAll(); }
    });
  });
  stage.querySelectorAll<HTMLSelectElement>('[data-ms-mode]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const s = ps.metaStudies[Number(sel.dataset.msMode)];
      if (s) { s.inputMode = sel.value as 'direct' | 'raw_means'; saveState(state); rerenderAll(); }
    });
  });
  stage.querySelectorAll<HTMLInputElement>('[data-ms-num]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const s = ps.metaStudies[Number(inp.dataset.msI)];
      const f = inp.dataset.msNum as 'yi' | 'sei' | 'm1' | 'sd1' | 'n1' | 'm2' | 'sd2' | 'n2';
      if (s && f) {
        s[f] = Number(inp.value) || 0;
        saveState(state);
        rerenderAll();
      }
    });
  });
  stage.querySelectorAll<HTMLButtonElement>('[data-ms-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ps.metaStudies.splice(Number(btn.dataset.msDel), 1);
      saveState(state);
      rerenderAll();
    });
  });

  stage.querySelector<HTMLButtonElement>('#aos-m-dl-forest')?.addEventListener('click', () => {
    triggerBlobDownload('meta_forest_plot.svg', forestSvg, 'image/svg+xml;charset=utf-8');
    ctx.onToast('Downloaded Forest Plot SVG');
  });
  stage.querySelector<HTMLButtonElement>('#aos-m-png-forest')?.addEventListener('click', () => {
    downloadSvgAsPng(forestSvg, 'meta_forest_plot.png', ctx.onToast);
  });
  stage.querySelector<HTMLButtonElement>('#aos-m-push-forest')?.addEventListener('click', () => {
    const n = pushFigureToSlides(state, {
      svg: forestSvg,
      title: 'Forest plot',
      caption: `Pooled ${ps.metaMeasureLabel} = ${fmtNum(meta.pooled, 2)} [95% CI ${fmtNum(meta.ciLow, 2)}, ${fmtNum(meta.ciHigh, 2)}], k = ${meta.k}, ${modelLabel}`,
    });
    saveState(state);
    ctx.onToast(`Added the forest plot to Impress as slide ${n} and to the poster.`);
  });
  stage.querySelector<HTMLButtonElement>('#aos-m-push-funnel')?.addEventListener('click', () => {
    const n = pushFigureToSlides(state, {
      svg: funnelSvg,
      title: 'Contour-enhanced funnel plot',
      caption: `Egger test: t = ${fmtNum(meta.eggerT, 2)}, p ${fmtP(meta.eggerP)}, k = ${meta.k}`,
    });
    saveState(state);
    ctx.onToast(`Added the funnel plot to Impress as slide ${n} and to the poster.`);
  });
  stage.querySelector<HTMLButtonElement>('#aos-m-dl-funnel')?.addEventListener('click', () => {
    triggerBlobDownload('contour_funnel_plot.svg', funnelSvg, 'image/svg+xml;charset=utf-8');
    ctx.onToast('Downloaded Contour-Enhanced Funnel Plot SVG');
  });
}
