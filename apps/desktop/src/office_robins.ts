// ROBINS-I (Sterne et al., 2016) risk-of-bias table for non-randomised studies: seven domains
// judged Low / Moderate / Serious / Critical / No information. The overall judgement defaults to
// the domains as the tool's guidance says (robinsDomainOverall) and can only be set more severe by hand.
import { triggerBlobDownload } from './office_download';
import type { PrismaStatsState, RobinsIJudgment, RobinsIRow } from './office_types';
import { html, type SafeHtml } from './html_util';
import { csvCell } from './screening_core';

export const ROBINS_DOMAINS: { key: keyof RobinsIRow['domains']; label: string }[] = [
  { key: 'confounding', label: 'D1 Confounding' },
  { key: 'selection', label: 'D2 Selection of participants' },
  { key: 'classification', label: 'D3 Classification of interventions' },
  { key: 'deviations', label: 'D4 Deviations from intended interventions' },
  { key: 'missing', label: 'D5 Missing data' },
  { key: 'measurement', label: 'D6 Measurement of outcomes' },
  { key: 'reporting', label: 'D7 Selection of the reported result' },
];

const ORDER: RobinsIJudgment[] = ['NI', 'Low', 'Moderate', 'Serious', 'Critical'];
const SEVERITY: Record<RobinsIJudgment, number> = { NI: 0, Low: 1, Moderate: 2, Serious: 3, Critical: 4 };
const LABEL: Record<RobinsIJudgment, string> = { NI: 'No info', Low: 'Low', Moderate: 'Moderate', Serious: 'Serious', Critical: 'Critical' };

export function emptyRobinsRow(id: string): RobinsIRow {
  return { id, study: '', domains: { confounding: 'NI', selection: 'NI', classification: 'NI', deviations: 'NI', missing: 'NI', measurement: 'NI', reporting: 'NI' }, overallOverride: null };
}

/**
 * Overall judgement from the domains (Sterne et al., 2016): Critical or Serious when any domain
 * is; otherwise "No information" when any domain lacks information; otherwise the most severe of
 * Low / Moderate.
 */
export function robinsDomainOverall(r: RobinsIRow): RobinsIJudgment {
  const vals = Object.values(r.domains);
  const worst = vals.reduce<RobinsIJudgment>((a, b) => (SEVERITY[b] > SEVERITY[a] ? b : a), 'NI');
  if (worst === 'Serious' || worst === 'Critical') return worst;
  if (vals.includes('NI')) return 'NI';
  return worst;
}

/** Judgements a reviewer may raise the overall to: only more severe ones (from No information: Serious or Critical). */
export function robinsRaiseOptions(base: RobinsIJudgment): RobinsIJudgment[] {
  return base === 'NI' ? ['Serious', 'Critical'] : ORDER.filter((j) => j !== 'NI' && SEVERITY[j] > SEVERITY[base]);
}

/** The domain-based overall, or the reviewer's more severe judgement when one is set. */
export function robinsOverall(r: RobinsIRow): RobinsIJudgment {
  const base = robinsDomainOverall(r);
  return r.overallOverride && robinsRaiseOptions(base).includes(r.overallOverride) ? r.overallOverride : base;
}

export function robinsCsv(rows: RobinsIRow[]): string {
  const head = ['Study', ...ROBINS_DOMAINS.map((d) => d.label), 'Overall'].map(csvCell).join(',');
  return [head, ...rows.map((r) => [r.study, ...ROBINS_DOMAINS.map((d) => LABEL[r.domains[d.key]]), LABEL[robinsOverall(r)]].map(csvCell).join(','))].join('\n');
}

const badge = (j: RobinsIJudgment): string => (j === 'Low' ? 'aos-badge-ok' : j === 'Moderate' ? 'aos-badge-warn' : j === 'NI' ? '' : 'aos-badge-err');

export function renderRobinsCard(ps: PrismaStatsState): SafeHtml {
  const rows = ps.robinsRows ?? [];
  return html`<div class="aos-card" id="aos-robins">
    <div class="aos-card-title">
      <span>ROBINS-I Risk of Bias (Non-Randomised Studies; click a cell to cycle)</span>
      <div style="display:flex;gap:5px;">
        <button class="aos-btn aos-btn-sm" id="aos-robins-add">+ Study</button>
        <button class="aos-btn aos-btn-sm" id="aos-robins-csv" ${rows.length ? '' : 'disabled'}>Download .csv</button>
      </div>
    </div>
    ${
      rows.length === 0
        ? html`<div class="aos-muted">Add each non-randomised study and judge the seven ROBINS-I domains. The overall judgement follows the most severe domain.</div>`
        : html`<div style="overflow-x:auto;"><table class="aos-table">
      <thead><tr><th>Study</th>${ROBINS_DOMAINS.map((d) => html`<th title="${d.label}">${d.label.slice(0, 2)}</th>`)}<th>Overall</th><th><span class="sr-only">Delete</span></th></tr></thead>
      <tbody>${rows.map(
        (r, idx) => html`<tr>
          <td><input class="aos-input" style="width:140px;padding:2px 5px;" data-robins-name="${idx}" value="${r.study}" placeholder="Author (year)" aria-label="Study"/></td>
          ${ROBINS_DOMAINS.map((d) => html`<td><button class="aos-badge ${badge(r.domains[d.key])}" data-robins-idx="${idx}" data-robins-d="${d.key}" aria-label="${d.label}: ${LABEL[r.domains[d.key]]}">${LABEL[r.domains[d.key]]}</button></td>`)}
          <td><button class="aos-badge ${badge(robinsOverall(r))}" data-robins-overall="${idx}" title="Defaults to the most severe domain; click to rate it more severe" aria-label="Overall: ${LABEL[robinsOverall(r)]}"><strong>${LABEL[robinsOverall(r)]}</strong></button></td>
          <td><button class="aos-btn aos-btn-sm" data-robins-del="${idx}" aria-label="Remove study">×</button></td>
        </tr>`
      )}</tbody>
    </table></div>`
    }
  </div>`;
}

export function wireRobinsCard(stage: HTMLElement, ps: PrismaStatsState, save: () => void): void {
  const rows = (ps.robinsRows ??= []);
  stage.querySelector('#aos-robins-add')?.addEventListener('click', () => {
    rows.push(emptyRobinsRow(`robins-${Date.now().toString(36)}-${rows.length}`));
    save();
  });
  stage.querySelector('#aos-robins-csv')?.addEventListener('click', () => {
    triggerBlobDownload('robins_i.csv', robinsCsv(rows), 'text/csv;charset=utf-8');
  });
  stage.querySelectorAll<HTMLButtonElement>('[data-robins-d]').forEach((b) =>
    b.addEventListener('click', () => {
      const r = rows[Number(b.dataset.robinsIdx)];
      const key = b.dataset.robinsD as keyof RobinsIRow['domains'];
      if (!r || !(key in r.domains)) return;
      r.domains[key] = ORDER[(ORDER.indexOf(r.domains[key]) + 1) % ORDER.length];
      save();
    })
  );
  stage.querySelectorAll<HTMLButtonElement>('[data-robins-overall]').forEach((b) =>
    b.addEventListener('click', () => {
      const r = rows[Number(b.dataset.robinsOverall)];
      if (!r) return;
      // Cycle through the more severe judgements; after the last it returns to the domain-based one.
      const opts = robinsRaiseOptions(robinsDomainOverall(r));
      const cur = robinsOverall(r);
      const at = opts.indexOf(cur);
      r.overallOverride = opts[at + 1] ?? null;
      save();
    })
  );
  stage.querySelectorAll<HTMLInputElement>('[data-robins-name]').forEach((inp) =>
    inp.addEventListener('change', () => {
      const r = rows[Number(inp.dataset.robinsName)];
      if (r) {
        r.study = inp.value.slice(0, 120);
        save();
      }
    })
  );
  stage.querySelectorAll<HTMLButtonElement>('[data-robins-del]').forEach((b) =>
    b.addEventListener('click', () => {
      rows.splice(Number(b.dataset.robinsDel), 1);
      save();
    })
  );
}
