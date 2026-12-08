// Meta-analysis tab of the PRISMA & Stats lab: study table, forest and funnel plots,
// subgroup analysis, leave-one-out, and import from the Synthesis Matrix.
import { downloadSvgAsPng, triggerBlobDownload } from './office_download';
import { figurePushMessage, pushFigureToSlides } from './office_figure_push';
import { fmtNum, fmtP } from './office_math';
import { computeMetaAnalysis, computeSubgroupAnalysis, effectiveMeasureLabel, isMetaStudyComplete, META_SCALE_LABEL, metaRowScale, metaStudyLabel, resolveHedgesGFromRaw } from './office_meta';
import { buildContourFunnelPlotSvg, buildForestPlotSvg } from './office_prisma_svg';
import { isSampleContent, markSampleSvg, saveState } from './office_state';
import type { AcademicOfficeStatsCtx, MetaStudyRow, OfficeStatsPersistedState } from './office_types';
import { uid } from './office_util';
import { html, rawHtml, setHtml } from './html_util';
import { metaRegression, trimAndFill } from './office_meta_extra';
import { planMatrixImport, rankMatrixColumns, type EffectFamily } from './meta_import';

const MEASURE_LABEL: Record<EffectFamily, string> = META_SCALE_LABEL;

/** One of the built-in "Sample study A–H" rows (never a row the user typed or imported). */
function isSampleStudy(s: MetaStudyRow): boolean {
  return !s.source && /^Sample study [A-Z]$/.test(s.studyLabel.trim());
}

/** The scale the user's own rows are on, 'unknown' for direct rows under a label this app can't classify, or null when there are none. */
function ownRowsScale(rows: MetaStudyRow[], measureLabel: string): EffectFamily | 'unknown' | 'mixed' | null {
  const own = rows.filter((r) => !isSampleStudy(r) && isMetaStudyComplete(r));
  if (own.length === 0) return null;
  const scales = new Set(own.map((r) => metaRowScale(r, measureLabel)));
  if (scales.size > 1) return 'mixed';
  const only = [...scales][0];
  return only in META_SCALE_LABEL ? (only as EffectFamily) : 'unknown';
}

function yearOrZero(v: string): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1000 && n <= 2200 ? n : 0;
}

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
      .filter((st) => !meta.scaleConflict && st.included && isMetaStudyComplete(st))
      .map((st) => ({ id: st.id, label: metaStudyLabel(st), subgroup: st.subgroup, ...resolveHedgesGFromRaw(st) })),
    ps.metaModel,
    ps.metaNullValue,
    ps.metaCi ?? 'z'
  );
  const isRandom = ps.metaModel !== 'fixed_iv';
  const pooledRows = ps.metaStudies.filter((st) => !meta.scaleConflict && st.included && isMetaStudyComplete(st));
  const poolItems = pooledRows.map((st) => ({ id: st.id, label: metaStudyLabel(st), subgroup: st.subgroup, ...resolveHedgesGFromRaw(st) }));
  const tf = trimAndFill(poolItems, ps.metaModel, ps.metaNullValue, ps.metaCi ?? 'z');
  const modLabel = ps.metaModeratorLabel?.trim() || 'Moderator';
  const regItems = pooledRows
    .map((st, i) => ({ ...poolItems[i], x: st.moderator }))
    .filter((it): it is (typeof poolItems)[number] & { x: number } => typeof it.x === 'number' && Number.isFinite(it.x));
  const reg = metaRegression(regItems, ps.metaModel);
  const hk = isRandom && ps.metaCi === 'hk';
  const modelLabel = isRandom ? `${ps.metaModel === 'random_reml' ? 'REML' : 'DerSimonian–Laird'} Random-Effects${hk ? ', Knapp–Hartung CI' : ''}` : 'Inverse-Variance Fixed-Effect';
  const metaIsSample = isSampleContent();
  const hasSamples = metaIsSample && ps.metaStudies.some(isSampleStudy);
  const measureLabel = effectiveMeasureLabel(ps.metaStudies, ps.metaMeasureLabel);
  const forestSvg = markSampleSvg(buildForestPlotSvg(meta, measureLabel, ps.metaNullValue, modelLabel, isRandom), metaIsSample);
  const funnelSvg = markSampleSvg(buildContourFunnelPlotSvg(meta), metaIsSample);

  setHtml(stage, html`
    ${meta.scaleConflict ? html`<div class="aos-card" role="alert" id="aos-m-scale-conflict"><strong>Not pooled.</strong> ${meta.scaleConflict}</div>` : ''}
    <div class="aos-kpi-strip">
      <div class="aos-kpi"><div class="aos-muted">Pooled Effect [95% CI]</div><div class="aos-kpi-val">${fmtNum(meta.pooled, 3)} [${fmtNum(meta.ciLow, 3)}, ${fmtNum(meta.ciHigh, 3)}]</div></div>
      <div class="aos-kpi"><div class="aos-muted">${meta.testKind === 't' ? 'Knapp–Hartung t' : 'z-Stat'} &amp; Two-Tailed p</div><div class="aos-kpi-val">${meta.testKind === 't' ? `t(${meta.testDf})` : 'z'} = ${fmtNum(meta.zStat, 2)}, p ${fmtP(meta.pValue)}</div></div>
      <div class="aos-kpi"><div class="aos-muted">Cochran’s Q &amp; I²%</div><div class="aos-kpi-val">Q = ${fmtNum(meta.qStat, 2)}, I² = ${fmtNum(meta.i2Pct, 1)}%</div></div>
      <div class="aos-kpi"><div class="aos-muted">Between-Study τ² (${ps.metaModel === 'random_reml' ? 'REML' : 'DL'})</div><div class="aos-kpi-val">${fmtNum(meta.tau2, 4)}</div></div>
      ${isRandom ? html`<div class="aos-kpi"><div class="aos-muted">95% Prediction Interval</div><div class="aos-kpi-val">[${fmtNum(meta.predLow, 2)}, ${fmtNum(meta.predHigh, 2)}]</div></div>` : ''}
      <div class="aos-kpi"><div class="aos-muted">Egger Funnel Asymmetry</div><div class="aos-kpi-val">t = ${fmtNum(meta.eggerT, 2)}, p ${fmtP(meta.eggerP)}</div></div>
    </div>

    <div class="aos-card">
      <div class="aos-card-title">
        <span>Meta-Analysis Study Matrix (Direct Effect/SE, Two-Group Means → Hedges’ g, or 2×2 Events → log OR)</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <select class="aos-select" id="aos-m-model">
            <option value="random_dl" ${ps.metaModel === 'random_dl' ? 'selected' : ''}>DerSimonian–Laird Random-Effects</option>
            <option value="random_reml" ${ps.metaModel === 'random_reml' ? 'selected' : ''}>REML Random-Effects</option>
            <option value="fixed_iv" ${ps.metaModel === 'fixed_iv' ? 'selected' : ''}>Inverse-Variance Fixed-Effect</option>
          </select>
          <label class="aos-muted" style="display:flex;gap:4px;align-items:center;" title="The scale of rows entered as Direct (yi, SE). Two-group and 2×2 rows set their own scale.">Direct rows:
            <input class="aos-input" id="aos-m-label" style="width:130px;padding:2px 5px;" list="aos-m-labels" value="${ps.metaMeasureLabel}" aria-label="Measure for direct rows"/>
          </label>
          <datalist id="aos-m-labels">${Object.values(META_SCALE_LABEL).map((l) => html`<option value="${l}"></option>`)}</datalist>
          ${isRandom ? html`<select class="aos-select" id="aos-m-ci" aria-label="Confidence interval method">
            <option value="z" ${hk ? '' : 'selected'}>Wald z CI</option>
            <option value="hk" ${hk ? 'selected' : ''}>Knapp–Hartung t CI</option>
          </select>` : ''}
          <button class="aos-btn aos-btn-sm" id="aos-m-import-vault" title="Read effect sizes you typed into the Synthesis Matrix (for example “g = 0.45, SE = 0.12” or “r = .32, n = 120”). Papers without one are skipped, never guessed.${hasSamples ? ' The sample studies are removed first.' : ''}">${hasSamples ? 'Replace samples with Synthesis Matrix studies' : '+ Import from Synthesis Matrix'}</button>
          <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-m-add">+ Add Study</button>
        </div>
      </div>
      <div style="overflow-x:auto;">
        <table class="aos-table">
          <thead>
            <tr>
              <th>Use</th><th>Author</th><th>Year</th><th>Subgroup</th><th>Input Mode</th>
              <th>Direct yi / SE (or Raw M1,SD1,N1 vs M2,SD2,N2)</th>
              <th>Resolved yi (SE)</th><th><input class="aos-input" id="aos-m-modlabel" style="width:90px;padding:2px 4px;" value="${modLabel}" aria-label="Moderator name" title="Name of the meta-regression moderator"/></th><th>Del</th>
            </tr>
          </thead>
          <tbody>
            ${ps.metaStudies
              .map((st, idx) => {
                const res = resolveHedgesGFromRaw(st);
                return html`<tr>
                  <td><input type="checkbox" data-ms-inc="${idx}" ${st.included ? 'checked' : ''} aria-label="Use this study in the analysis"/></td>
                  <td><input class="aos-input" style="width:115px;padding:2px 5px;" data-ms-lbl="${idx}" value="${st.studyLabel}" placeholder="Author" aria-label="Study author" title="${st.source ?? ''}"/></td>
                  <td><input type="number" class="aos-input" style="width:64px;padding:2px 5px;" data-ms-yr="${idx}" value="${st.year > 0 ? String(st.year) : ''}" placeholder="n.d." aria-label="Study year (blank if unknown)"/></td>
                  <td><input class="aos-input" style="width:96px;padding:2px 5px;" data-ms-sub="${idx}" value="${st.subgroup}" placeholder="None" aria-label="Subgroup" list="aos-m-subgroups"/></td>
                  <td>
                    <select class="aos-select" style="padding:2px 4px;" data-ms-mode="${idx}">
                      <option value="direct" ${st.inputMode === 'direct' ? 'selected' : ''}>Direct (yi, SE)</option>
                      <option value="raw_means" ${st.inputMode === 'raw_means' ? 'selected' : ''}>Raw → Hedges’ g</option>
                      <option value="binary_2x2" ${st.inputMode === 'binary_2x2' ? 'selected' : ''}>2×2 events → log OR</option>
                    </select>
                  </td>
                  <td>
                    ${
                      st.inputMode === 'binary_2x2'
                        ? html`T events/total: <input type="number" min="0" step="1" class="aos-input" style="width:54px;padding:2px;" data-ms-num="e1" data-ms-i="${idx}" value="${st.e1 ?? 0}" aria-label="Treatment events"/>
                           / <input type="number" min="1" step="1" class="aos-input" style="width:54px;padding:2px;" data-ms-num="n1" data-ms-i="${idx}" value="${st.n1}" aria-label="Treatment total"/>
                           C: <input type="number" min="0" step="1" class="aos-input" style="width:54px;padding:2px;" data-ms-num="e2" data-ms-i="${idx}" value="${st.e2 ?? 0}" aria-label="Control events"/>
                           / <input type="number" min="1" step="1" class="aos-input" style="width:54px;padding:2px;" data-ms-num="n2" data-ms-i="${idx}" value="${st.n2}" aria-label="Control total"/>`
                        : st.inputMode === 'direct'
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
                  <td><input type="number" step="any" class="aos-input" style="width:70px;padding:2px 4px;" data-ms-mod="${idx}" value="${st.moderator ?? ''}" aria-label="${modLabel} for this study"/></td>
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
          <span class="aos-muted">(${isRandom ? 'random effects, separate τ² per subgroup' : 'fixed effect'})</span></div>`
          : html`<div class="aos-muted">Give studies a subgroup (for example a country or design) in the table above. With two or more subgroups, each subgroup's pooled estimate and Q<sub>between</sub> appear here.</div>`
      }
    </div>

    <div class="aos-grid-2">
      <div class="aos-card" id="aos-m-trimfill">
        <div class="aos-card-title"><span>Trim-and-Fill (Duval &amp; Tweedie, L0)</span></div>
        ${
          tf
            ? html`<div>Estimated missing studies: <strong>${tf.k0}</strong> on the ${tf.side} side.</div>
              <div>Adjusted pooled ${measureLabel}: ${fmtNum(tf.pooled, 3)} [${fmtNum(tf.ciLow, 3)}, ${fmtNum(tf.ciHigh, 3)}], p ${fmtP(tf.pValue)} (observed ${fmtNum(meta.pooled, 3)}).</div>
              <div class="aos-muted" style="font-size:12px;margin-top:4px;">A sensitivity check, not a corrected estimate: asymmetry can come from heterogeneity as well as from missing studies.</div>`
            : html`<div class="aos-muted">Needs 3 or more pooled studies.</div>`
        }
      </div>
      <div class="aos-card" id="aos-m-metareg">
        <div class="aos-card-title"><span>Meta-Regression on ${modLabel}</span></div>
        ${
          reg
            ? html`<div>Slope = <strong>${fmtNum(reg.slope, 4)}</strong> (SE ${fmtNum(reg.seSlope, 4)}), z = ${fmtNum(reg.zSlope, 2)}, p ${fmtP(reg.pSlope)}; intercept ${fmtNum(reg.intercept, 3)} (SE ${fmtNum(reg.seIntercept, 3)}).</div>
              <div>Residual heterogeneity: Q<sub>E</sub>(${reg.k - 2}) = ${fmtNum(reg.qE, 2)}, τ²<sub>res</sub> = ${fmtNum(reg.tau2Res, 4)}${isRandom ? html` (method of moments), R² = ${fmtNum(reg.r2Pct, 1)}% (τ² with and without the moderator, both method of moments on these ${reg.k} studies)` : ''}; k = ${reg.k}.</div>`
            : html`<div class="aos-muted">Type a ${modLabel} value for 3 or more pooled studies (with at least two different values) in the table above.</div>`
        }
      </div>
    </div>

    <div class="aos-card">
      <div class="aos-card-title"><span>Leave-One-Out Meta-Analytic Sensitivity Analysis</span></div>
      <table class="aos-table">
        <thead>
          <tr><th>Omitted Study</th><th>Pooled θ̂_(-j)</th><th>95% CI</th><th>Two-Tailed p</th><th>I²%</th><th>τ² (${ps.metaModel === 'random_reml' ? 'REML' : 'DL'})</th></tr>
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
    const v = (e.target as HTMLSelectElement).value;
    ps.metaModel = v === 'random_reml' || v === 'fixed_iv' ? v : 'random_dl';
    saveState(state);
    rerenderAll();
  });
  stage.querySelector<HTMLButtonElement>('#aos-m-import-vault')?.addEventListener('click', () => {
    const matrix = ctx.getSynthesisMatrix?.();
    const extracted = ctx.getExtractionEffects?.() ?? [];
    if (!matrix && extracted.length === 0) {
      ctx.onToast('Neither the Synthesis Matrix nor Review → Extraction is available here.');
      return;
    }
    const docs = !matrix ? [] : matrix.includedDocIds.length > 0 ? ctx.docs.filter((d) => matrix.includedDocIds.includes(d.id)) : ctx.docs;
    const cols = matrix ? rankMatrixColumns(matrix.columns) : [];
    const fromMatrix = docs.map((d) => {
      const first = (d.authors_display.split(/[;,]/)[0] ?? '').trim() || d.citekey;
      const many = /[;,]|\band\b|&/.test(d.authors_display);
      return {
        docId: d.id,
        label: many ? `${first} et al.` : first,
        year: d.year,
        cells: cols.map((c) => ({ column: c.label, text: matrix?.cells[d.id]?.[c.id]?.value ?? '' })).filter((c) => c.text.trim()),
      };
    });
    // Extraction-form effect sizes come first for a study that has both.
    const papers = [...extracted, ...fromMatrix.filter((p) => !extracted.some((e) => e.docId === p.docId))];
    const plan = planMatrixImport(papers);
    if (!plan.family || plan.rows.length === 0) {
      ctx.onToast(`No effect sizes with an SE, CI or sample size were found in the Synthesis Matrix or the extraction form${plan.missing.length ? ` (${plan.missing.length} paper${plan.missing.length === 1 ? '' : 's'} checked)` : ''}. Nothing was changed.`);
      return;
    }
    // Sample rows never mix with real studies: they are removed before anything is added.
    const removedSamples = hasSamples ? ps.metaStudies.filter(isSampleStudy).length : 0;
    const kept = hasSamples ? ps.metaStudies.filter((m) => !isSampleStudy(m)) : ps.metaStudies;
    const own = ownRowsScale(kept, ps.metaMeasureLabel);
    if (own && own !== 'unknown' && own !== plan.family) {
      ctx.onToast(`Not imported: your table holds ${own === 'mixed' ? 'rows on more than one scale' : `${own} rows`}, and the Synthesis Matrix studies are ${plan.family}. Pooling them would mix scales.`);
      return;
    }
    // Hand-typed direct rows have no known scale, so imported rows arrive unticked for the user to check.
    const tick = own !== 'unknown';
    const existing = new Set(kept.map((m) => m.source ?? '').filter(Boolean));
    const added: MetaStudyRow[] = [];
    for (const r of plan.rows) {
      const source = `${r.column.startsWith('Extraction · ') ? '' : 'Synthesis Matrix · '}${r.column} (@${ctx.docs.find((d) => d.id === r.docId)?.citekey ?? r.docId}): “${r.effect.match.slice(0, 120)}” · ${r.effect.how}`;
      if (existing.has(source)) continue;
      added.push({
        id: uid('ms'), studyLabel: r.label, year: r.year ?? 0, subgroup: '', included: tick,
        inputMode: 'direct', yi: Number(r.effect.yi.toFixed(4)), sei: Number(r.effect.sei.toFixed(4)),
        m1: 0, sd1: 0, n1: 0, m2: 0, sd2: 0, n2: 0, source,
      });
    }
    if (added.length === 0 && removedSamples === 0) {
      ctx.onToast('Every effect size in the Synthesis Matrix is already in the table.');
      return;
    }
    ps.metaStudies = [...kept, ...added];
    if (own !== 'unknown') {
      ps.metaMeasureLabel = MEASURE_LABEL[plan.family];
      ps.metaNullValue = 0;
    }
    saveState(state);
    rerenderAll();
    const parts = [`Imported ${added.length} stud${added.length === 1 ? 'y' : 'ies'} (${plan.family}) from the Synthesis Matrix.`];
    if (removedSamples) parts.push(`Removed the ${removedSamples} sample studies first.`);
    if (!tick) parts.push(`They are unticked because your own rows are on “${ps.metaMeasureLabel}”: tick each one once you have checked it is on the same scale.`);
    if (plan.missing.length) parts.push(`${plan.missing.length} paper${plan.missing.length === 1 ? ' has' : 's have'} no effect size with an SE, CI or sample size in the matrix.`);
    if (plan.otherScale.length) parts.push(`${plan.otherScale.length} on another scale ${plan.otherScale.length === 1 ? 'was' : 'were'} left out: ${plan.otherScale.slice(0, 3).join(', ')}.`);
    ctx.onToast(parts.join(' '));
  });
  stage.querySelector<HTMLInputElement>('#aos-m-label')?.addEventListener('change', (e) => {
    ps.metaMeasureLabel = (e.target as HTMLInputElement).value.trim() || ps.metaMeasureLabel;
    saveState(state);
    rerenderAll();
  });
  stage.querySelector<HTMLSelectElement>('#aos-m-ci')?.addEventListener('change', (e) => {
    ps.metaCi = (e.target as HTMLSelectElement).value === 'hk' ? 'hk' : 'z';
    saveState(state);
    rerenderAll();
  });
  stage.querySelector<HTMLButtonElement>('#aos-m-add')?.addEventListener('click', () => {
    // A blank row stays out of the analysis until its numbers are filled in.
    ps.metaStudies.push({
      id: uid('ms'), studyLabel: '', year: 0, subgroup: '',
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
        ctx.onToast(
          s.inputMode === 'direct'
            ? 'This study needs an SE above 0 before it counts in the analysis.'
            : s.inputMode === 'binary_2x2'
              ? 'This study needs whole-number events no larger than each arm’s total, with events in at least one arm (and non-events in at least one), before it counts.'
              : 'This study needs both group sizes (2 or more) and SDs before it counts in the analysis.'
        );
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
      if (s) { s.year = yearOrZero(inp.value); saveState(state); rerenderAll(); }
    });
  });
  stage.querySelectorAll<HTMLSelectElement>('[data-ms-mode]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const s = ps.metaStudies[Number(sel.dataset.msMode)];
      if (s) { s.inputMode = sel.value === 'raw_means' || sel.value === 'binary_2x2' ? sel.value : 'direct'; saveState(state); rerenderAll(); }
    });
  });
  stage.querySelectorAll<HTMLInputElement>('[data-ms-num]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const s = ps.metaStudies[Number(inp.dataset.msI)];
      const f = inp.dataset.msNum as 'yi' | 'sei' | 'm1' | 'sd1' | 'n1' | 'm2' | 'sd2' | 'n2' | 'e1' | 'e2';
      if (s && f) {
        s[f] = Number(inp.value) || 0;
        saveState(state);
        rerenderAll();
      }
    });
  });
  stage.querySelectorAll<HTMLInputElement>('[data-ms-mod]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const s = ps.metaStudies[Number(inp.dataset.msMod)];
      if (!s) return;
      const v = inp.value.trim() === '' ? NaN : Number(inp.value);
      if (Number.isFinite(v)) s.moderator = v;
      else delete s.moderator;
      saveState(state);
      rerenderAll();
    });
  });
  stage.querySelector<HTMLInputElement>('#aos-m-modlabel')?.addEventListener('change', (e) => {
    ps.metaModeratorLabel = (e.target as HTMLInputElement).value.trim().slice(0, 40);
    saveState(state);
    rerenderAll();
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
    const pushed = pushFigureToSlides(state, {
      svg: forestSvg,
      title: 'Forest plot',
      caption: `Pooled ${measureLabel} = ${fmtNum(meta.pooled, 2)} [95% CI ${fmtNum(meta.ciLow, 2)}, ${fmtNum(meta.ciHigh, 2)}], k = ${meta.k}, ${modelLabel}`,
    });
    saveState(state);
    ctx.onToast(figurePushMessage('the forest plot', pushed));
  });
  stage.querySelector<HTMLButtonElement>('#aos-m-push-funnel')?.addEventListener('click', () => {
    const pushed = pushFigureToSlides(state, {
      svg: funnelSvg,
      title: 'Contour-enhanced funnel plot',
      caption: `Egger test: t = ${fmtNum(meta.eggerT, 2)}, p ${fmtP(meta.eggerP)}, k = ${meta.k}`,
    });
    saveState(state);
    ctx.onToast(figurePushMessage('the funnel plot', pushed));
  });
  stage.querySelector<HTMLButtonElement>('#aos-m-dl-funnel')?.addEventListener('click', () => {
    triggerBlobDownload('contour_funnel_plot.svg', funnelSvg, 'image/svg+xml;charset=utf-8');
    ctx.onToast('Downloaded Contour-Enhanced Funnel Plot SVG');
  });
}
