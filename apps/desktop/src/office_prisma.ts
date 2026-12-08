// PRISMA 2020, meta-analysis and StatCheck lab UI.
import { downloadSvgAsPng, triggerBlobDownload } from './office_download';
import { fmtNum } from './office_math';
import {
  checkGrim,
  computeCohensKappa,
  convertEffectSizes,
  runStatCheckOnText,
  solveRequiredSampleSize,
} from './office_meta';
import {
  buildPowerCurveSvg,
  buildPrisma2020Svg,
  buildRob2TrafficLightSvg,
  prismaTotals,
} from './office_prisma_svg';
import { isSampleContent, markSampleSvg, saveState } from './office_state';
import type {
  AcademicOfficeStatsCtx,
  OfficeStatsPersistedState,
  PrismaCounts,
  ScreeningSummary,
  PrismaExclusionReason,
  PrismaStatsState,
  PrismaSubTab,
  ProtocolFrameworkId,
  RoB2StudyRow,
  RoBJudgment,
} from './office_types';
import { uid } from './office_util';
import { renderMetaAnalysisTab } from './office_meta_view';
import { renderGioiaCard } from './office_gioia';
import { renderRobinsCard, wireRobinsCard } from './office_robins';
import { html, rawHtml, setHtml } from './html_util';

/**
 * Copies title/abstract screening results into the PRISMA counts. Records screened stays
 * identified − removed; only the screening-excluded box changes. Returns a message for the user.
 */
export function syncPrismaFromScreening(pr: PrismaCounts, sum: ScreeningSummary): string {
  // Practice records are not the user's search, so they never reach the PRISMA diagram.
  if (sum.practice) return 'Not synced: the screening queue holds only the practice records. Screen records from your library first.';
  pr.screenExcluded = sum.excluded;
  const screenedBox = prismaTotals(pr).recordsScreened;
  const notes: string[] = [`Set “Title/Abs Excluded” to ${sum.excluded} from ${sum.records} records in screening.`];
  if (screenedBox !== sum.records) notes.push(`Records screened in the diagram is ${screenedBox} (identified − removed), but screening has ${sum.records}: check the identification boxes.`);
  if (sum.fullText) {
    const ft = sum.fullText;
    pr.notRetrieved = ft.notRetrieved;
    pr.exclusionReasons = ft.reasons.map((r) => ({ reason: r.reason, count: r.count }));
    pr.reportsIncluded = ft.included;
    pr.studiesIncluded = ft.included;
    notes.push(`Full text: ${ft.notRetrieved} not retrieved, ${ft.excluded} excluded with reasons, ${ft.included} included (studies = reports; edit “Studies included” if several reports describe one study).`);
    if (ft.pending > 0) notes.push(`${ft.pending} included record${ft.pending === 1 ? ' still needs' : 's still need'} a full-text decision.`);
  }
  if (sum.maybe + sum.unscreened > 0) notes.push(`${sum.maybe + sum.unscreened} record${sum.maybe + sum.unscreened === 1 ? ' is' : 's are'} still undecided (maybe or not screened).`);
  return notes.join(' ');
}

// ============================================================================
// Sub-Workbench 4 UI: PRISMA 2020, Meta-Analysis & StatCheck Lab
// ============================================================================

export function renderPrismaStatsSubSuite(
  host: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const ps = state.prismaStats;

  setHtml(host, html`
    <div class="aos-toolbar">
      <strong>Lab Module:</strong>
      <button class="aos-btn ${ps.subTab === 'prisma_flow' ? 'aos-btn-primary' : ''}" data-ptab="prisma_flow">1. PRISMA 2020 &amp; Protocol</button>
      <button class="aos-btn ${ps.subTab === 'screening_rob2' ? 'aos-btn-primary' : ''}" data-ptab="screening_rob2">2. Cohen’s κ &amp; Cochrane RoB 2</button>
      <button class="aos-btn ${ps.subTab === 'meta_analysis' ? 'aos-btn-primary' : ''}" data-ptab="meta_analysis">3. DerSimonian–Laird Meta-Analysis (Forest &amp; Funnel)</button>
      <button class="aos-btn ${ps.subTab === 'statcheck_power' ? 'aos-btn-primary' : ''}" data-ptab="statcheck_power">4. GRIM, StatCheck, Power &amp; Axial Coding</button>
    </div>
    <div id="aos-p-stage"></div>
  `);

  host.querySelectorAll<HTMLButtonElement>('[data-ptab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ps.subTab = btn.dataset.ptab as PrismaSubTab;
      saveState(state);
      rerenderAll();
    });
  });

  const stage = host.querySelector<HTMLElement>('#aos-p-stage');
  if (!stage) return;

  // --- 4A. PRISMA 2020 Flowchart & PICO / SPIDER / CIMO Protocol ---
  if (ps.subTab === 'prisma_flow') {
    const pr = ps.prisma;
    const prismaSvg = markSampleSvg(buildPrisma2020Svg(pr), isSampleContent());
    const fwKeys: { key: string; label: string }[] =
      ps.protocolFramework === 'PICO'
        ? [
            { key: 'P', label: 'P — Population / Problem' },
            { key: 'I', label: 'I — Intervention / Exposure' },
            { key: 'C', label: 'C — Comparator / Counterfactual' },
            { key: 'O', label: 'O — Outcomes' },
          ]
        : ps.protocolFramework === 'SPIDER'
          ? [
              { key: 'S', label: 'S — Sample' },
              { key: 'PI', label: 'PI — Phenomenon of Interest' },
              { key: 'D', label: 'D — Design' },
              { key: 'E', label: 'E — Evaluation' },
              { key: 'R', label: 'R — Research Type' },
            ]
          : [
              { key: 'Context', label: 'C — Organizational / Institutional Context' },
              { key: 'Intervention', label: 'I — Managerial / Policy Intervention' },
              { key: 'Mechanisms', label: 'M — Generative Causal Mechanisms' },
              { key: 'Outcomes', label: 'O — Intended & Unintended Outcomes' },
            ];

    const booleanQuery = fwKeys
      .map((fk) => {
        const words = (ps.protocolFields[fk.key] ?? '')
          .split(/[,;]+/)
          .map((w) => w.trim())
          .filter((w) => w.length > 2)
          .slice(0, 3)
          .map((w) => `"${w}"`);
        return words.length > 0 ? `(${words.join(' OR ')})` : '';
      })
      .filter(Boolean)
      .join(' AND ');

    setHtml(stage, html`
      <div class="aos-figure-wrap"><div class="aos-grid-2 aos-grid-figure">
        <div class="aos-card">
          <div class="aos-card-title">
            <span>PRISMA 2020 flow diagram</span>
            <div style="display:flex;gap:5px;">
              <button class="aos-btn aos-btn-sm" id="aos-pr-dl-svg">Download .svg</button>
              <button class="aos-btn aos-btn-sm" id="aos-pr-dl-png">Download 2x .png</button>
            </div>
          </div>
          <div class="aos-svg-frame aos-svg-figure" data-svg-fixed-text>${rawHtml(prismaSvg)}</div>
          <p class="aos-muted aos-fig-scroll-hint">The diagram is wider than this panel: scroll sideways, or use the PNG/SVG export for the full figure.</p>
        </div>

        <div>
          <div class="aos-card">
            <div class="aos-card-title"><span>Official PRISMA 2020 Box Counts</span>${
              ctx.getScreeningSummary
                ? html`<button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-pr-sync" title="Fill the screening boxes from your title/abstract decisions in Review → Screening">Sync from screening</button>`
                : ''
            }</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
              <label class="aos-muted">Databases (n)<br/><input type="number" class="aos-input" style="width:100%" data-prf="dbCount" value="${pr.dbCount}"/></label>
              <label class="aos-muted">Registers (n)<br/><input type="number" class="aos-input" style="width:100%" data-prf="regCount" value="${pr.regCount}"/></label>
              <label class="aos-muted">Other methods: identified (n)<br/><input type="number" class="aos-input" style="width:100%" data-prf="otherSourceCount" value="${pr.otherSourceCount}"/></label>
              <label class="aos-muted">Other methods: not retrieved<br/><input type="number" class="aos-input" style="width:100%" data-prf="otherNotRetrieved" value="${pr.otherNotRetrieved ?? 0}"/></label>
              <label class="aos-muted">Other methods: excluded<br/><input type="number" class="aos-input" style="width:100%" data-prf="otherExcluded" value="${pr.otherExcluded ?? 0}"/></label>
              <label class="aos-muted">Duplicates Removed<br/><input type="number" class="aos-input" style="width:100%" data-prf="dupRemoved" value="${pr.dupRemoved}"/></label>
              <label class="aos-muted">Automation Excluded<br/><input type="number" class="aos-input" style="width:100%" data-prf="autoRemoved" value="${pr.autoRemoved}"/></label>
              <label class="aos-muted">Removed for Other Reasons<br/><input type="number" class="aos-input" style="width:100%" data-prf="otherPreRemoved" value="${pr.otherPreRemoved}"/></label>
              <label class="aos-muted">Title/Abs Excluded<br/><input type="number" class="aos-input" style="width:100%" data-prf="screenExcluded" value="${pr.screenExcluded}"/></label>
              <label class="aos-muted">Reports Not Retrieved<br/><input type="number" class="aos-input" style="width:100%" data-prf="notRetrieved" value="${pr.notRetrieved}"/></label>
              <label class="aos-muted">Studies Included<br/><input type="number" class="aos-input" style="width:100%" data-prf="studiesIncluded" value="${pr.studiesIncluded}"/></label>
              <label class="aos-muted">Reports of Included Studies<br/><input type="number" class="aos-input" style="width:100%" data-prf="reportsIncluded" value="${pr.reportsIncluded}"/></label>
            </div>
            ${(() => {
              const probs = prismaTotals(pr).problems;
              return probs.length
                ? html`<div class="aos-prisma-warn" role="status"><strong>Counts do not add up:</strong><ul>${probs.map((x) => html`<li>${x}</li>`)}</ul></div>`
                : html`<div class="aos-prisma-ok" role="status">✓ The counts add up across every box.</div>`;
            })()}
            <div class="aos-muted" style="font-weight:700;margin-bottom:4px;">Full-Text Exclusion Reasons (Reason : Count per line):</div>
            <textarea class="aos-textarea" id="aos-pr-reasons" aria-label="Full-text exclusion reasons, one Reason : Count per line" rows="4" style="width:100%">${
              pr.exclusionReasons.map((r) => `${r.reason}: ${r.count}`).join('\n')
            }</textarea>
          </div>

          <div class="aos-card">
            <div class="aos-card-title">
              <span>PICO / SPIDER / CIMO Protocol Builder</span>
              <select class="aos-select" id="aos-pr-fw">
                <option value="CIMO" ${ps.protocolFramework === 'CIMO' ? 'selected' : ''}>CIMO (Management)</option>
                <option value="PICO" ${ps.protocolFramework === 'PICO' ? 'selected' : ''}>PICO (Clinical / RCT)</option>
                <option value="SPIDER" ${ps.protocolFramework === 'SPIDER' ? 'selected' : ''}>SPIDER (Qualitative)</option>
              </select>
            </div>
            <div style="display:grid;grid-template-columns:2fr 1fr;gap:6px;margin-bottom:6px;">
              <input class="aos-input" id="aos-pr-ptitle" value="${ps.protocolTitle}" placeholder="Protocol Title" aria-label="Protocol title"/>
              <input class="aos-input" id="aos-pr-pregid" value="${ps.protocolRegId}" placeholder="PROSPERO / OSF ID" aria-label="Protocol registration ID (PROSPERO or OSF)"/>
            </div>
            ${fwKeys
              .map(
                (fk) => html`<label class="aos-muted" style="display:block;margin-bottom:5px;">${fk.label}<br/>
                  <input class="aos-input" style="width:100%" data-pfw="${fk.key}" value="${ps.protocolFields[fk.key] ?? ''}"/>
                </label>`
              )
              }
            <div class="aos-muted" style="margin-top:6px;"><strong>Synthesized Boolean Search String:</strong></div>
            <div style="padding:6px 8px;background:var(--q-surface);border-radius:5px;font-family:monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin:4px 0 8px;">${booleanQuery}</div>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-pr-exp-proto">Export Pre-Registration Protocol (.md)</button>
          </div>
        </div>
      </div></div>
    `);

    stage.querySelectorAll<HTMLInputElement>('[data-prf]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const k = inp.dataset.prf as keyof Omit<PrismaCounts, 'exclusionReasons'>;
        pr[k] = Math.max(0, Number(inp.value) || 0);
        saveState(state);
        rerenderAll();
      });
    });

    stage.querySelector<HTMLTextAreaElement>('#aos-pr-reasons')?.addEventListener('change', (e) => {
      pr.exclusionReasons = (e.target as HTMLTextAreaElement).value
        .split('\n')
        .map((ln) => {
          const idx = ln.lastIndexOf(':');
          if (idx < 0) return null;
          return { reason: ln.slice(0, idx).trim(), count: Math.max(0, parseInt(ln.slice(idx + 1).trim(), 10) || 0) };
        })
        .filter((x): x is PrismaExclusionReason => x !== null && x.reason.length > 0);
      saveState(state);
      rerenderAll();
    });

    stage.querySelector<HTMLButtonElement>('#aos-pr-sync')?.addEventListener('click', () => {
      const sum = ctx.getScreeningSummary?.();
      if (!sum || sum.records === 0) {
        ctx.onToast('There are no screening decisions yet. Screen records in Review → Screening first.');
        return;
      }
      const msg = syncPrismaFromScreening(pr, sum);
      saveState(state);
      rerenderAll();
      ctx.onToast(msg);
    });
    stage.querySelector<HTMLButtonElement>('#aos-pr-dl-svg')?.addEventListener('click', () => {
      triggerBlobDownload('prisma_2020_flowchart.svg', prismaSvg, 'image/svg+xml;charset=utf-8');
      ctx.onToast('Downloaded official PRISMA 2020 SVG flowchart');
    });
    stage.querySelector<HTMLButtonElement>('#aos-pr-dl-png')?.addEventListener('click', () => {
      downloadSvgAsPng(prismaSvg, 'prisma_2020_flowchart.png', ctx.onToast);
    });

    stage.querySelector<HTMLSelectElement>('#aos-pr-fw')?.addEventListener('change', (e) => {
      ps.protocolFramework = (e.target as HTMLSelectElement).value as ProtocolFrameworkId;
      saveState(state);
      rerenderAll();
    });
    stage.querySelector<HTMLInputElement>('#aos-pr-ptitle')?.addEventListener('change', (e) => { ps.protocolTitle = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelector<HTMLInputElement>('#aos-pr-pregid')?.addEventListener('change', (e) => { ps.protocolRegId = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelectorAll<HTMLInputElement>('[data-pfw]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const key = inp.dataset.pfw ?? '';
        ps.protocolFields[key] = inp.value;
        saveState(state);
        rerenderAll();
      });
    });
    stage.querySelector<HTMLButtonElement>('#aos-pr-exp-proto')?.addEventListener('click', () => {
      const md = `# Systematic Review Protocol (${ps.protocolFramework})\n**Title:** ${ps.protocolTitle}  \n**Registration ID:** ${ps.protocolRegId}\n\n` +
        fwKeys.map((fk) => `- **${fk.label}:** ${ps.protocolFields[fk.key] ?? ''}`).join('\n') +
        `\n\n## Boolean Search Query\n\`${booleanQuery}\`\n`;
      triggerBlobDownload(`protocol_${ps.protocolFramework.toLowerCase()}.md`, md, 'text/markdown;charset=utf-8');
      ctx.onToast('Exported Systematic Review Protocol (.md)');
    });
    return;
  }

  // --- 4B. Dual-Reviewer Cohen's Kappa + PABAK & Cochrane RoB 2 ---
  if (ps.subTab === 'screening_rob2') {
    const kp = computeCohensKappa(ps.kappaA, ps.kappaB, ps.kappaC, ps.kappaD);
    const robSvg = buildRob2TrafficLightSvg(ps.rob2Rows);

    setHtml(stage, html`
      <div class="aos-grid-2">
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Cochrane RoB 2 Risk-of-Bias Matrix (Click Any Domain Cell to Cycle)</span>
            <div style="display:flex;gap:5px;">
              <button class="aos-btn aos-btn-sm" id="aos-rob-add">+ Study</button>
              <button class="aos-btn aos-btn-sm" id="aos-rob-dl">Download RoB 2 .svg</button>
            </div>
          </div>
          <table class="aos-table" style="margin-bottom:10px;">
            <thead>
              <tr><th>Study</th><th>D1</th><th>D2</th><th>D3</th><th>D4</th><th>D5</th><th>Overall</th></tr>
            </thead>
            <tbody>
              ${ps.rob2Rows
                .map((r, idx) => {
                  const cellBtn = (field: keyof RoB2StudyRow) => {
                    const v = r[field] as RoBJudgment;
                    const cls = v === 'Low' ? 'aos-badge-ok' : v === 'SomeConcerns' ? 'aos-badge-warn' : 'aos-badge-err';
                    const lbl = v === 'Low' ? 'Low (+)' : v === 'SomeConcerns' ? 'Some (!)' : 'High (X)';
                    return html`<td><button class="aos-badge ${cls}" style="cursor:pointer;" data-rob-idx="${idx}" data-rob-f="${field}">${lbl}</button></td>`;
                  };
                  return html`<tr>
                    <td><input class="aos-input" style="width:140px;padding:2px 5px;" data-rob-name="${idx}" value="${r.study}" placeholder="Author (year)" aria-label="Study"/></td>
                    ${cellBtn('d1Randomization')}
                    ${cellBtn('d2Deviations')}
                    ${cellBtn('d3MissingData')}
                    ${cellBtn('d4Measurement')}
                    ${cellBtn('d5Reporting')}
                    ${cellBtn('overall')}
                  </tr>`;
                })
                }
            </tbody>
          </table>
          <div class="aos-svg-frame">${rawHtml(robSvg)}</div>
        </div>

        <div class="aos-card">
          <div class="aos-card-title"><span>Dual-Reviewer Screening Agreement: Cohen’s κ &amp; PABAK (include vs exclude)</span></div>
          <p class="aos-muted" style="margin-top:0;">Enter 2×2 independent title/abstract screening counts across Reviewer 1 &amp; Reviewer 2, or fill them from the votes in Review → Screening (two reviewers). <button class="aos-btn aos-btn-sm" id="aos-kp-fill">Fill from dual screening</button></p>
          <table class="aos-table" style="margin-bottom:10px;">
            <thead><tr><th></th><th>Reviewer 2: Include</th><th>Reviewer 2: Exclude</th></tr></thead>
            <tbody>
              <tr>
                <th>Reviewer 1: Include</th>
                <td><input type="number" class="aos-input" id="aos-kp-a" value="${ps.kappaA}" style="width:90px;"/> (a)</td>
                <td><input type="number" class="aos-input" id="aos-kp-b" value="${ps.kappaB}" style="width:90px;"/> (b)</td>
              </tr>
              <tr>
                <th>Reviewer 1: Exclude</th>
                <td><input type="number" class="aos-input" id="aos-kp-c" value="${ps.kappaC}" style="width:90px;"/> (c)</td>
                <td><input type="number" class="aos-input" id="aos-kp-d" value="${ps.kappaD}" style="width:90px;"/> (d)</td>
              </tr>
            </tbody>
          </table>
          <div class="aos-kpi-strip">
            <div class="aos-kpi"><div class="aos-muted">Cohen’s κ [95% CI]</div><div class="aos-kpi-val">${fmtNum(kp.kappa, 3)} [${fmtNum(kp.ciLow, 2)}, ${fmtNum(kp.ciHigh, 2)}]</div></div>
            <div class="aos-kpi"><div class="aos-muted">PABAK (Prevalence-Adj.)</div><div class="aos-kpi-val">${fmtNum(kp.pabak, 3)}</div></div>
            <div class="aos-kpi"><div class="aos-muted">Observed P_o / Chance P_e</div><div class="aos-kpi-val">${fmtNum(kp.po * 100, 1)}% / ${fmtNum(kp.pe * 100, 1)}%</div></div>
            <div class="aos-kpi"><div class="aos-muted">Prevalence / Bias Index</div><div class="aos-kpi-val">${fmtNum(kp.prevalenceIdx, 2)} / ${fmtNum(kp.biasIdx, 2)}</div></div>
          </div>
          <div>Landis &amp; Koch Benchmark: <span class="aos-badge aos-badge-ok">${kp.benchmark}</span> (Total N = ${kp.total})</div>
        </div>
      </div>
      ${renderRobinsCard(ps)}
    `);

    const bindKp = (id: string, field: 'kappaA' | 'kappaB' | 'kappaC' | 'kappaD') => {
      stage.querySelector<HTMLInputElement>(id)?.addEventListener('change', (e) => {
        ps[field] = Math.max(0, parseInt((e.target as HTMLInputElement).value, 10) || 0);
        saveState(state);
        rerenderAll();
      });
    };
    bindKp('#aos-kp-a', 'kappaA');
    stage.querySelector<HTMLButtonElement>('#aos-kp-fill')?.addEventListener('click', () => {
      const dual = ctx.getScreeningSummary?.()?.dual;
      if (!dual) {
        ctx.onToast('No two-reviewer votes yet. Turn on “Two reviewers” in Review → Screening and screen as each reviewer.');
        return;
      }
      ps.kappaA = dual.a;
      ps.kappaB = dual.b;
      ps.kappaC = dual.c;
      ps.kappaD = dual.d;
      saveState(state);
      rerenderAll();
      ctx.onToast(`Filled the 2×2 from ${dual.a + dual.b + dual.c + dual.d} records both reviewers voted include or exclude on (Maybe votes are left out, so κ here is include vs exclude; the Review tab's κ also counts Maybe).`);
    });
    bindKp('#aos-kp-b', 'kappaB');
    bindKp('#aos-kp-c', 'kappaC');
    bindKp('#aos-kp-d', 'kappaD');

    stage.querySelectorAll<HTMLButtonElement>('[data-rob-f]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.robIdx);
        const f = btn.dataset.robF as keyof RoB2StudyRow;
        const row = ps.rob2Rows[idx];
        if (!row) return;
        const order: RoBJudgment[] = ['Low', 'SomeConcerns', 'High'];
        const next = order[(order.indexOf(row[f] as RoBJudgment) + 1) % order.length];
        (row[f] as RoBJudgment) = next;
        saveState(state);
        rerenderAll();
      });
    });

    stage.querySelectorAll<HTMLInputElement>('[data-rob-name]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const row = ps.rob2Rows[Number(inp.dataset.robName)];
        if (row) {
          row.study = inp.value;
          saveState(state);
          rerenderAll();
        }
      });
    });

    stage.querySelector<HTMLButtonElement>('#aos-rob-add')?.addEventListener('click', () => {
      ps.rob2Rows.push({
        id: uid('rob'), study: '',
        d1Randomization: 'Low', d2Deviations: 'Low', d3MissingData: 'Low', d4Measurement: 'Low', d5Reporting: 'Low', overall: 'Low',
      });
      saveState(state);
      rerenderAll();
    });

    stage.querySelector<HTMLButtonElement>('#aos-rob-dl')?.addEventListener('click', () => {
      triggerBlobDownload('cochrane_rob2_traffic_light.svg', robSvg, 'image/svg+xml;charset=utf-8');
      ctx.onToast('Downloaded Cochrane RoB 2 Traffic-Light & Summary SVG');
    });
    wireRobinsCard(stage, ps, () => {
      saveState(state);
      rerenderAll();
    });
    return;
  }

  // --- 4C. Meta-analysis (office_meta_view.ts) ---
  if (ps.subTab === 'meta_analysis') {
    renderMetaAnalysisTab(stage, state, ctx, rerenderAll);
    return;
  }

  // --- 4D. GRIM, StatCheck p-Value Auditor, Power Curve, Effect Converter & Axial Coding ---
  const grimSingle = checkGrim(ps.grimN, ps.grimItems, ps.grimMean);
  const statHits = runStatCheckOnText(ps.statCheckInput);
  const reqN = solveRequiredSampleSize(ps.powerTestKind, ps.powerEffect, ps.powerAlpha, ps.powerTarget, ps.powerPredictors);
  const powerSvg = buildPowerCurveSvg(ps.powerTestKind, ps.powerEffect, ps.powerAlpha, ps.powerTarget, ps.powerPredictors, reqN);
  const conv = convertEffectSizes(ps.convSourceKind, ps.convSourceVal, ps.convSampleN);

  setHtml(stage, html`
    <div class="aos-grid-2">
      <!-- StatCheck p-Value Consistency Auditor -->
      <div class="aos-card">
        <div class="aos-card-title">
          <span>StatCheck Exact p-Value Consistency Auditor (t, F, r, χ², z)</span>
          <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-sc-scan-vault">Scan Vault Abstracts (${ctx.docs.length})</button>
        </div>
        <textarea class="aos-textarea" id="aos-sc-in" rows="5" style="width:100%;margin-bottom:8px;">${ps.statCheckInput}</textarea>
        <table class="aos-table">
          <thead>
            <tr><th>Detected APA Stat</th><th>Exact Two-Tailed p</th><th>Rounding Interval</th><th>Verdict</th></tr>
          </thead>
          <tbody>
            ${
              statHits.length === 0
                ? html`<tr><td colspan="4" class="aos-muted">Paste results like t(48) = 2.41, p = .020 or F(2, 95) = 4.12, p = .019</td></tr>`
                : statHits
                    .map((h) => {
                      const cls = h.verdict === 'Consistent' ? 'aos-badge-ok' : h.verdict === 'Minor Discrepancy' ? 'aos-badge-warn' : 'aos-badge-err';
                      return html`<tr>
                        <td><code>${h.rawMatch}</code></td>
                        <td style="font-family:monospace;"><strong>${h.exactP.toFixed(4)}</strong></td>
                        <td style="font-family:monospace;">[${h.minBoundP.toFixed(4)}, ${h.maxBoundP.toFixed(4)}]</td>
                        <td><span class="aos-badge ${cls}">${h.verdict}</span></td>
                      </tr>`;
                    })
                    
            }
          </tbody>
        </table>
      </div>

      <!-- GRIM Granularity Checker -->
      <div class="aos-card">
        <div class="aos-card-title"><span>GRIM (Granularity-Related Inconsistency of Means) Auditor</span></div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:8px;">
          <label class="aos-muted">Sample Size N<br/><input type="number" class="aos-input" id="aos-grim-n" style="width:100%" value="${ps.grimN}"/></label>
          <label class="aos-muted">Scale Items L<br/><input type="number" class="aos-input" id="aos-grim-l" style="width:100%" value="${ps.grimItems}"/></label>
          <label class="aos-muted">Reported Mean<br/><input class="aos-input" id="aos-grim-m" style="width:100%" value="${ps.grimMean}"/></label>
        </div>
        <div style="padding:8px 10px;border-radius:6px;background:var(--q-surface);margin-bottom:8px;">
          Verdict:
          <span class="aos-badge ${grimSingle.consistent ? 'aos-badge-ok' : 'aos-badge-err'}">
            ${grimSingle.consistent ? html`GRIM CONSISTENT (Integer Sum = ${grimSingle.matchingSums.join(', ')})` : 'GRIM IMPOSSIBLE MEAN'}
          </span>
          ${!grimSingle.applicable ? html`<span class="aos-badge aos-badge-warn">Note: N·L > 10^d granularity ceiling</span>` : ''}
          <div class="aos-muted" style="margin-top:4px;">Nearest granular means for N=${ps.grimN}, L=${ps.grimItems}: <code>${grimSingle.nearestPossible.join(', ')}</code></div>
        </div>
        <div class="aos-muted"> Universal Effect-Size Converter (Bidirectional):</div>
        <div style="display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:6px;margin:5px 0 8px;">
          <select class="aos-select" id="aos-conv-kind">
            <option value="d" ${ps.convSourceKind === 'd' ? 'selected' : ''}>Cohen’s d</option>
            <option value="g" ${ps.convSourceKind === 'g' ? 'selected' : ''}>Hedges’ g</option>
            <option value="r" ${ps.convSourceKind === 'r' ? 'selected' : ''}>Correlation r</option>
            <option value="r2" ${ps.convSourceKind === 'r2' ? 'selected' : ''}>Variance R² / η²</option>
            <option value="or" ${ps.convSourceKind === 'or' ? 'selected' : ''}>Odds Ratio (OR)</option>
            <option value="logor" ${ps.convSourceKind === 'logor' ? 'selected' : ''}>Log-Odds (ln OR)</option>
          </select>
          <input type="number" step="0.02" class="aos-input" id="aos-conv-val" value="${ps.convSourceVal}"/>
          <input type="number" class="aos-input" id="aos-conv-n" value="${ps.convSampleN}" title="Total N for Hedges' g"/>
        </div>
        <div class="aos-pill-list">
          <span class="aos-badge">d = ${fmtNum(conv.d, 3)}</span>
          <span class="aos-badge">g = ${fmtNum(conv.g, 3)}</span>
          <span class="aos-badge">r = ${fmtNum(conv.r, 3)}</span>
          <span class="aos-badge">R² = ${fmtNum(conv.r2, 3)}</span>
          <span class="aos-badge">OR = ${fmtNum(conv.or, 2)}</span>
          <span class="aos-badge">ln(OR) = ${fmtNum(conv.logOr, 3)}</span>
          <span class="aos-badge">CLES = ${fmtNum(conv.cles * 100, 1)}%</span>
          <span class="aos-badge">NNT ≈ ${fmtNum(conv.nnt, 1)}</span>
        </div>
      </div>
    </div>

    <div class="aos-grid-2">
      <!-- A-Priori Sample Size & Power Curve SVG -->
      <div class="aos-card">
        <div class="aos-card-title">
          <span>A-Priori Sample Size &amp; Power Curve SVG</span>
          <button class="aos-btn aos-btn-sm" id="aos-pw-dl">Download Power .svg</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:8px;">
          <label class="aos-muted">Design<br/>
            <select class="aos-select" id="aos-pw-kind" style="width:100%">
              <option value="ttest2" ${ps.powerTestKind === 'ttest2' ? 'selected' : ''}>Two-Sample t (d)</option>
              <option value="correl" ${ps.powerTestKind === 'correl' ? 'selected' : ''}>Correlation (r)</option>
              <option value="mult_reg" ${ps.powerTestKind === 'mult_reg' ? 'selected' : ''}>Mult. Reg (f²)</option>
            </select>
          </label>
          <label class="aos-muted">Effect (${ps.powerTestKind === 'ttest2' ? 'd' : ps.powerTestKind === 'correl' ? 'r' : 'f²'})<br/>
            <input type="number" step="0.05" class="aos-input" id="aos-pw-eff" style="width:100%" value="${ps.powerEffect}"/>
          </label>
          <label class="aos-muted">Alpha α<br/>
            <select class="aos-select" id="aos-pw-alpha" style="width:100%">
              <option value="0.05" ${ps.powerAlpha === 0.05 ? 'selected' : ''}>0.05</option>
              <option value="0.01" ${ps.powerAlpha === 0.01 ? 'selected' : ''}>0.01</option>
              <option value="0.005" ${ps.powerAlpha === 0.005 ? 'selected' : ''}>0.005</option>
            </select>
          </label>
          <label class="aos-muted">Target Power<br/>
            <select class="aos-select" id="aos-pw-tgt" style="width:100%">
              <option value="0.8" ${ps.powerTarget === 0.8 ? 'selected' : ''}>0.80</option>
              <option value="0.9" ${ps.powerTarget === 0.9 ? 'selected' : ''}>0.90</option>
              <option value="0.95" ${ps.powerTarget === 0.95 ? 'selected' : ''}>0.95</option>
            </select>
          </label>
        </div>
        <div class="aos-svg-frame">${rawHtml(powerSvg)}</div>
      </div>

      <div id="aos-gioia-host"></div>
    </div>
  `);

  stage.querySelector<HTMLTextAreaElement>('#aos-sc-in')?.addEventListener('input', (e) => {
    ps.statCheckInput = (e.target as HTMLTextAreaElement).value;
    saveState(state);
  });
  stage.querySelector<HTMLTextAreaElement>('#aos-sc-in')?.addEventListener('blur', () => rerenderAll());

  stage.querySelector<HTMLButtonElement>('#aos-sc-scan-vault')?.addEventListener('click', () => {
    const corpus = ctx.docs.map((d) => `[${d.citekey}] ${d.abstract_text} ${d.excerpt_html}`).join('\n');
    const found = runStatCheckOnText(corpus);
    if (found.length === 0) {
      ctx.onToast(`Scanned ${ctx.docs.length} vault docs; no inline APA test strings found in abstracts.`);
    } else {
      ps.statCheckInput += '\n' + found.map((f) => f.rawMatch).join('\n');
      saveState(state);
      ctx.onToast(`Appended ${found.length} APA statistical statement(s) from Vault.`);
      rerenderAll();
    }
  });

  stage.querySelector<HTMLInputElement>('#aos-grim-n')?.addEventListener('change', (e) => { ps.grimN = Math.max(1, Number((e.target as HTMLInputElement).value) || 10); saveState(state); rerenderAll(); });
  stage.querySelector<HTMLInputElement>('#aos-grim-l')?.addEventListener('change', (e) => { ps.grimItems = Math.max(1, Number((e.target as HTMLInputElement).value) || 1); saveState(state); rerenderAll(); });
  stage.querySelector<HTMLInputElement>('#aos-grim-m')?.addEventListener('change', (e) => { ps.grimMean = (e.target as HTMLInputElement).value; saveState(state); rerenderAll(); });

  stage.querySelector<HTMLSelectElement>('#aos-conv-kind')?.addEventListener('change', (e) => { ps.convSourceKind = (e.target as HTMLSelectElement).value as PrismaStatsState['convSourceKind']; saveState(state); rerenderAll(); });
  stage.querySelector<HTMLInputElement>('#aos-conv-val')?.addEventListener('change', (e) => { ps.convSourceVal = Number((e.target as HTMLInputElement).value) || 0; saveState(state); rerenderAll(); });
  stage.querySelector<HTMLInputElement>('#aos-conv-n')?.addEventListener('change', (e) => { ps.convSampleN = Math.max(6, Number((e.target as HTMLInputElement).value) || 100); saveState(state); rerenderAll(); });

  stage.querySelector<HTMLSelectElement>('#aos-pw-kind')?.addEventListener('change', (e) => { ps.powerTestKind = (e.target as HTMLSelectElement).value as PrismaStatsState['powerTestKind']; saveState(state); rerenderAll(); });
  stage.querySelector<HTMLInputElement>('#aos-pw-eff')?.addEventListener('change', (e) => { ps.powerEffect = Math.max(0.02, Number((e.target as HTMLInputElement).value) || 0.3); saveState(state); rerenderAll(); });
  stage.querySelector<HTMLSelectElement>('#aos-pw-alpha')?.addEventListener('change', (e) => { ps.powerAlpha = Number((e.target as HTMLSelectElement).value) || 0.05; saveState(state); rerenderAll(); });
  stage.querySelector<HTMLSelectElement>('#aos-pw-tgt')?.addEventListener('change', (e) => { ps.powerTarget = Number((e.target as HTMLSelectElement).value) || 0.8; saveState(state); rerenderAll(); });
  stage.querySelector<HTMLButtonElement>('#aos-pw-dl')?.addEventListener('click', () => {
    triggerBlobDownload('power_curve.svg', powerSvg, 'image/svg+xml;charset=utf-8');
    ctx.onToast('Downloaded Statistical Power Curve SVG');
  });

  const gioiaHost = stage.querySelector<HTMLElement>('#aos-gioia-host');
  if (gioiaHost) renderGioiaCard(gioiaHost, state, ctx, rerenderAll);
}
