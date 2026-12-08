// Review tab panels for the Covidence-style workflow: stage tabs, the two-reviewer bar, conflict
// resolution, the full-text stage and data extraction forms. Rules live in review_workflow.ts.
import type { ScreeningDoc } from './bridge';
import { html, type SafeHtml } from './html_util';
import {
  conflictsIn,
  dualAgreement,
  extractionCsv,
  extractionProblem,
  FULL_TEXT_REASONS,
  fullTextTally,
  includedStudies,
  queueFor,
  type ExtractionFieldKind,
  type FullTextStatus,
  type ReviewStage,
  type ReviewVote,
  type ReviewWorkflow,
} from './review_workflow';

export interface ReviewPanelCtx {
  w: ReviewWorkflow;
  pool: ScreeningDoc[];
  /** Saves the workflow and re-renders. */
  commit: () => void;
  /** Writes a final title/abstract decision (the one PRISMA and the ranker use). */
  decideFinal: (doc: ScreeningDoc, decision: 1 | -1 | 2, reason: string) => Promise<boolean>;
  openDoc: (id: string) => void;
  download: (name: string, text: string, mime: string) => void;
  toast: (msg: string) => void;
  newId: () => string;
}

const voteText = (v: ReviewVote | null): string =>
  !v ? 'no vote yet' : v.decision === 1 ? 'Include' : v.decision === 2 ? 'Maybe' : `Exclude${v.reason ? ` (${v.reason})` : ''}`;

const fmtKappa = (k: number | null): string => (k === null ? 'n/a' : k.toFixed(2));

/** Stage tabs above the screening card. */
export function renderStageTabs(w: ReviewWorkflow, pool: ScreeningDoc[]): SafeHtml {
  const ft = fullTextTally(w, pool);
  const conflicts = w.dual.on ? conflictsIn(w, pool).length : 0;
  const tab = (id: ReviewStage, label: string) =>
    html`<button class="btn ${w.stage === id ? 'active-toggle' : ''}" data-review-stage="${id}" role="tab" aria-selected="${w.stage === id ? 'true' : 'false'}">${label}</button>`;
  return html`<div class="review-stage-tabs" role="tablist" aria-label="Review stage" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
    ${tab('ta', 'Title/abstract')}
    ${w.dual.on ? tab('conflicts', `Conflicts (${conflicts})`) : ''}
    ${tab('fulltext', `Full text (${ft.pending} to assess)`)}
    ${tab('extract', `Extraction (${includedStudies(w, pool).length})`)}
  </div>`;
}

/** Two-reviewer settings and agreement, shown in the side pane. */
export function renderDualBar(w: ReviewWorkflow, pool: ScreeningDoc[]): SafeHtml {
  const ag = dualAgreement(w);
  const votedBy = (r: 0 | 1) => Object.values(w.votes).filter((p) => p[r]).length;
  return html`<div class="inspector-section" id="review-dual">
    <h4>Dual Screening</h4>
    <label style="display:flex;gap:6px;align-items:center;"><input type="checkbox" id="review-dual-on" ${w.dual.on ? 'checked' : ''}/> Two reviewers screen every record</label>
    ${
      w.dual.on
        ? html`<div style="display:grid;gap:6px;margin-top:8px;font-size:12px;">
        <label>Reviewer 1 <input class="select-ctrl" data-reviewer-name="0" value="${w.dual.reviewers[0]}" aria-label="Reviewer 1 name"/></label>
        <label>Reviewer 2 <input class="select-ctrl" data-reviewer-name="1" value="${w.dual.reviewers[1]}" aria-label="Reviewer 2 name"/></label>
        <label>Screening as
          <select class="select-ctrl" id="review-active">
            <option value="0" ${w.dual.active === 0 ? 'selected' : ''}>${w.dual.reviewers[0]}</option>
            <option value="1" ${w.dual.active === 1 ? 'selected' : ''}>${w.dual.reviewers[1]}</option>
          </select>
        </label>
        <label style="display:flex;gap:6px;align-items:center;"><input type="checkbox" id="review-blind" ${w.dual.blind ? 'checked' : ''}/> Blind: hide the other reviewer's votes until both have voted</label>
        <div>Votes: ${w.dual.reviewers[0]} ${votedBy(0)} · ${w.dual.reviewers[1]} ${votedBy(1)} · to screen as ${w.dual.reviewers[w.dual.active]}: ${queueFor(w, pool).length}</div>
        <div id="review-kappa">Agreement on ${ag.n} record${ag.n === 1 ? '' : 's'} both screened: ${ag.n ? `${Math.round((ag.agree / ag.n) * 100)}%` : 'n/a'}, Cohen's κ (include / exclude / maybe) = ${fmtKappa(ag.kappa)}</div>
      </div>`
        : html`<div class="aos-muted" style="font-size:12px;margin-top:6px;">With two reviewers each vote is recorded separately; agreed records are decided, disagreements go to Conflicts.</div>`
    }
  </div>`;
}

/** Line under the card saying whose vote this is (and the other vote when not blinded). */
export function renderDualCardNote(w: ReviewWorkflow, doc: ScreeningDoc): SafeHtml {
  const me = w.dual.active;
  const other = (1 - me) as 0 | 1;
  const theirs = w.votes[doc.id]?.[other] ?? null;
  return html`<div class="aos-muted" id="review-vote-note" style="margin:0 0 8px;font-size:12px;">Voting as <strong>${w.dual.reviewers[me]}</strong>. ${w.dual.reviewers[other]}: ${
    w.dual.blind ? (theirs ? 'has voted (hidden while blind)' : 'has not voted yet') : voteText(theirs)
  }.</div>`;
}

export function renderConflicts(w: ReviewWorkflow, pool: ScreeningDoc[]): SafeHtml {
  const list = conflictsIn(w, pool);
  if (list.length === 0) return html`<div class="srs-card-box"><h2 style="margin-top:0;">No conflicts</h2><p>Records where the two reviewers vote differently appear here to resolve.</p></div>`;
  return html`<div class="srs-card-box" id="review-conflicts">
    <h2 style="margin-top:0;">Conflicts (${list.length})</h2>
    ${list.map((d) => {
      const [a, b] = w.votes[d.id] ?? [null, null];
      return html`<div style="padding:10px 0;border-bottom:1px solid var(--border-hairline);">
        <div style="font-weight:600;">${d.title}</div>
        <div style="font-size:12px;color:var(--ink-muted);">${w.dual.reviewers[0]}: ${voteText(a)} · ${w.dual.reviewers[1]}: ${voteText(b)}</div>
        <div style="display:flex;gap:6px;margin-top:6px;">
          <button class="btn btn-sm" data-resolve="${d.id}" data-resolve-dec="1">Include</button>
          <button class="btn btn-sm" data-resolve="${d.id}" data-resolve-dec="2">Maybe</button>
          <button class="btn btn-sm" data-resolve="${d.id}" data-resolve-dec="-1">Exclude</button>
        </div>
      </div>`;
    })}
  </div>`;
}

export function renderFullText(w: ReviewWorkflow, pool: ScreeningDoc[]): SafeHtml {
  const sought = pool.filter((d) => d.decision === 1);
  const t = fullTextTally(w, pool);
  if (sought.length === 0) return html`<div class="srs-card-box"><h2 style="margin-top:0;">Full-text screening</h2><p>Records you include at title/abstract come here for full-text assessment.</p></div>`;
  return html`<div class="srs-card-box" id="review-fulltext">
    <h2 style="margin-top:0;">Full-text screening</h2>
    <p style="font-size:12px;">Sought ${t.sought} · not retrieved ${t.notRetrieved} · assessed ${t.assessed} (included ${t.included}, excluded ${t.excluded}) · ${t.pending} to assess. PRISMA → “Sync from screening” fills the full-text boxes from these.</p>
    <table class="aos-table" style="width:100%;">
      <thead><tr><th>Record</th><th>Full-text decision</th><th>Reason (if excluded)</th><th>Note</th><th><span class="sr-only">Open</span></th></tr></thead>
      <tbody>
        ${sought.map((d) => {
          const r = w.fullText[d.id] ?? { status: 'pending', reason: '', note: '' };
          const opt = (v: FullTextStatus, label: string) => html`<option value="${v}" ${r.status === v ? 'selected' : ''}>${label}</option>`;
          return html`<tr>
            <td style="max-width:280px;">${d.title} <span class="aos-muted">(${d.year || 'n.d.'})</span></td>
            <td><select class="select-ctrl" data-ft-status="${d.id}" aria-label="Full-text decision">${opt('pending', 'To assess')}${opt('not_retrieved', 'Not retrieved')}${opt('include', 'Include')}${opt('exclude', 'Exclude')}</select></td>
            <td>${
              r.status === 'exclude'
                ? html`<select class="select-ctrl" data-ft-reason="${d.id}" aria-label="Full-text exclusion reason">
                    <option value="" ${r.reason ? '' : 'selected'}>Choose a reason…</option>
                    ${FULL_TEXT_REASONS.map((x) => html`<option value="${x}" ${r.reason === x ? 'selected' : ''}>${x}</option>`)}
                  </select>`
                : ''
            }</td>
            <td><input class="select-ctrl" data-ft-note="${d.id}" value="${r.note}" placeholder="Page, quote…" aria-label="Full-text note"/></td>
            <td>${d.id.startsWith('scr-') ? '' : html`<button class="btn btn-sm" data-ft-open="${d.id}">Open PDF</button>`}</td>
          </tr>`;
        })}
      </tbody>
    </table>
  </div>`;
}

export function renderExtraction(w: ReviewWorkflow, pool: ScreeningDoc[]): SafeHtml {
  const studies = includedStudies(w, pool);
  const kinds: [ExtractionFieldKind, string][] = [['text', 'Text'], ['number', 'Number'], ['choice', 'Choice'], ['effect', 'Effect size (e.g. g = 0.4, SE = 0.1)']];
  return html`<div class="srs-card-box" id="review-extraction">
    <h2 style="margin-top:0;">Data extraction</h2>
    <h3 style="font-size:13px;margin:8px 0 4px;">Form</h3>
    ${w.form.length === 0 ? html`<p class="aos-muted" style="font-size:12px;">Add the fields you extract from every included study (country, design, sample size, effect size…).</p>` : ''}
    <ul style="padding-left:18px;font-size:12px;">${w.form.map(
      (f) => html`<li>${f.label} <span class="aos-muted">(${f.kind}${f.kind === 'choice' && f.choices.length ? `: ${f.choices.join(', ')}` : ''})</span> <button class="btn btn-sm" data-ex-del="${f.id}" aria-label="Remove field ${f.label}">×</button></li>`
    )}</ul>
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
      <input class="select-ctrl" id="ex-new-label" placeholder="Field name" aria-label="New field name"/>
      <select class="select-ctrl" id="ex-new-kind" aria-label="New field type">${kinds.map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select>
      <input class="select-ctrl" id="ex-new-choices" placeholder="Choices, comma-separated" aria-label="Choices for a choice field"/>
      <button class="btn btn-sm" id="ex-add">Add field</button>
    </div>
    <h3 style="font-size:13px;margin:14px 0 4px;">Included studies (${studies.length})</h3>
    ${
      studies.length === 0
        ? html`<p class="aos-muted" style="font-size:12px;">Studies you include at full text appear here.</p>`
        : w.form.length === 0
          ? html`<p class="aos-muted" style="font-size:12px;">Add a field to start extracting.</p>`
          : html`<div style="overflow-x:auto;"><table class="aos-table">
          <thead><tr><th>Study</th>${w.form.map((f) => html`<th>${f.label}</th>`)}</tr></thead>
          <tbody>${studies.map(
            (s) => html`<tr><td style="max-width:220px;">${s.title.slice(0, 80)}</td>${w.form.map((f) => {
              const v = w.extraction[s.id]?.[f.id] ?? '';
              const problem = extractionProblem(f, v);
              return html`<td>${
                f.kind === 'choice' && f.choices.length
                  ? html`<select class="select-ctrl" data-ex-cell="${s.id}" data-ex-field="${f.id}" aria-label="${f.label}"><option value=""></option>${f.choices.map((c) => html`<option value="${c}" ${v === c ? 'selected' : ''}>${c}</option>`)}</select>`
                  : html`<input class="select-ctrl" data-ex-cell="${s.id}" data-ex-field="${f.id}" value="${v}" aria-label="${f.label}" ${problem ? html`aria-invalid="true" title="${problem}"` : ''} inputmode="${f.kind === 'number' ? 'decimal' : 'text'}"/>`
              }</td>`;
            })}</tr>`
          )}</tbody>
        </table></div>
        <div style="margin-top:8px;"><button class="btn btn-sm" id="ex-export">Export extraction CSV</button> <span class="aos-muted" style="font-size:12px;">Effect-size fields feed PRISMA &amp; Stats → Meta-analysis → Import.</span></div>`
    }
  </div>`;
}

/** Wires every panel's controls; each change saves the workflow and re-renders. */
export function wireReviewPanels(root: ParentNode, c: ReviewPanelCtx): void {
  const { w } = c;
  root.querySelectorAll<HTMLButtonElement>('[data-review-stage]').forEach((b) =>
    b.addEventListener('click', () => {
      w.stage = (b.dataset.reviewStage as ReviewStage) ?? 'ta';
      c.commit();
    })
  );
  root.querySelector<HTMLInputElement>('#review-dual-on')?.addEventListener('change', (e) => {
    w.dual.on = (e.target as HTMLInputElement).checked;
    if (!w.dual.on && w.stage === 'conflicts') w.stage = 'ta';
    c.commit();
  });
  root.querySelectorAll<HTMLInputElement>('[data-reviewer-name]').forEach((inp) =>
    inp.addEventListener('change', () => {
      const i = inp.dataset.reviewerName === '1' ? 1 : 0;
      w.dual.reviewers[i] = inp.value.trim().slice(0, 40) || `Reviewer ${i + 1}`;
      c.commit();
    })
  );
  root.querySelector<HTMLSelectElement>('#review-active')?.addEventListener('change', (e) => {
    w.dual.active = (e.target as HTMLSelectElement).value === '1' ? 1 : 0;
    c.commit();
  });
  root.querySelector<HTMLInputElement>('#review-blind')?.addEventListener('change', (e) => {
    w.dual.blind = (e.target as HTMLInputElement).checked;
    c.commit();
  });
  root.querySelectorAll<HTMLButtonElement>('[data-resolve]').forEach((b) =>
    b.addEventListener('click', async () => {
      const doc = c.pool.find((d) => d.id === b.dataset.resolve);
      if (!doc) return;
      const dec = Number(b.dataset.resolveDec) === 1 ? 1 : Number(b.dataset.resolveDec) === 2 ? 2 : -1;
      const votes = w.votes[doc.id] ?? [null, null];
      const reason = dec === -1 ? [...new Set(votes.filter((v) => v?.decision === -1).map((v) => v?.reason ?? '').filter(Boolean))].join('; ') : '';
      if (await c.decideFinal(doc, dec, reason)) c.toast(`Resolved: ${dec === 1 ? 'included' : dec === 2 ? 'maybe' : 'excluded'} “${doc.title.slice(0, 40)}”.`);
    })
  );
  const ft = (id: string) => (w.fullText[id] ??= { status: 'pending', reason: '', note: '' });
  root.querySelectorAll<HTMLSelectElement>('[data-ft-status]').forEach((s) =>
    s.addEventListener('change', () => {
      const r = ft(s.dataset.ftStatus ?? '');
      r.status = (s.value as FullTextStatus) || 'pending';
      if (r.status !== 'exclude') r.reason = '';
      c.commit();
    })
  );
  root.querySelectorAll<HTMLSelectElement>('[data-ft-reason]').forEach((s) =>
    s.addEventListener('change', () => {
      ft(s.dataset.ftReason ?? '').reason = s.value;
      c.commit();
    })
  );
  root.querySelectorAll<HTMLInputElement>('[data-ft-note]').forEach((inp) =>
    inp.addEventListener('change', () => {
      ft(inp.dataset.ftNote ?? '').note = inp.value.slice(0, 500);
      c.commit();
    })
  );
  root.querySelectorAll<HTMLButtonElement>('[data-ft-open]').forEach((b) => b.addEventListener('click', () => c.openDoc(b.dataset.ftOpen ?? '')));
  root.querySelector<HTMLButtonElement>('#ex-add')?.addEventListener('click', () => {
    const label = (root.querySelector<HTMLInputElement>('#ex-new-label')?.value ?? '').trim();
    if (!label) {
      c.toast('Give the field a name first.');
      return;
    }
    const kind = (root.querySelector<HTMLSelectElement>('#ex-new-kind')?.value ?? 'text') as ExtractionFieldKind;
    const choices = (root.querySelector<HTMLInputElement>('#ex-new-choices')?.value ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (kind === 'choice' && choices.length < 2) {
      c.toast('A choice field needs at least two choices, separated by commas.');
      return;
    }
    w.form.push({ id: c.newId(), label: label.slice(0, 60), kind, choices: kind === 'choice' ? choices : [] });
    c.commit();
  });
  root.querySelectorAll<HTMLButtonElement>('[data-ex-del]').forEach((b) =>
    b.addEventListener('click', () => {
      w.form = w.form.filter((f) => f.id !== b.dataset.exDel);
      c.commit();
    })
  );
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-ex-cell]').forEach((inp) =>
    inp.addEventListener('change', () => {
      const id = inp.dataset.exCell ?? '';
      const fid = inp.dataset.exField ?? '';
      const field = w.form.find((f) => f.id === fid);
      (w.extraction[id] ??= {})[fid] = inp.value.trim().slice(0, 500);
      const problem = field ? extractionProblem(field, inp.value) : null;
      c.commit();
      if (problem) c.toast(problem);
    })
  );
  root.querySelector<HTMLButtonElement>('#ex-export')?.addEventListener('click', () => {
    c.download('extraction.csv', extractionCsv(w, includedStudies(w, c.pool)), 'text/csv');
  });
}
