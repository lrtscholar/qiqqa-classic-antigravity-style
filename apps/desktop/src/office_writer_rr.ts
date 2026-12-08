// Academic Writer: the Response-to-Reviewers (R&R) point-by-point letter studio.
import { triggerBlobDownload } from './office_download';
import { saveState } from './office_state';
import type { AcademicOfficeStatsCtx, OfficeStatsPersistedState, ReviewerResponseRow } from './office_types';
import { uid } from './office_util';
import { html, setHtml } from './html_util';
import { ACADEMIC_PHRASEBANK, buildRrResponseExports } from './office_writer_core';

export function renderRrLetterStudio(
  stage: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const w = state.writer;
  setHtml(stage, html`
    <div class="aos-card">
      <div class="aos-card-title">
        <span>Response-to-Reviewers (R&amp;R) Point-by-Point Letter Studio</span>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button class="aos-btn aos-btn-sm" id="aos-rr-add">+ Add Reviewer Point</button>
          <button class="aos-btn aos-btn-sm" data-rrexp="fodt">Export R&amp;R .fodt</button>
          <button class="aos-btn aos-btn-sm" data-rrexp="html">Export R&amp;R .html</button>
          <button class="aos-btn aos-btn-sm" data-rrexp="md">Export R&amp;R .md</button>
          <button class="aos-btn aos-btn-sm" data-rrexp="tex">Export R&amp;R .tex</button>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin-bottom:8px;">
        <label>Manuscript ID<br/><input class="aos-input" style="width:100%" id="aos-rr-msid" value="${w.rrManuscriptId}"/></label>
        <label>Journal<br/><input class="aos-input" style="width:100%" id="aos-rr-jnl" value="${w.rrJournalName}"/></label>
        <label>Action Editor<br/><input class="aos-input" style="width:100%" id="aos-rr-ed" value="${w.rrEditorName}"/></label>
        <label>Revision Round<br/><input class="aos-input" style="width:100%" id="aos-rr-rnd" value="${w.rrRound}"/></label>
      </div>
      <label>Opening Cover Note to Editor &amp; Reviewers<br/>
        <textarea class="aos-textarea" id="aos-rr-intro" rows="2" style="width:100%">${w.rrIntroNote}</textarea>
      </label>
    </div>

    <div style="display:flex;flex-direction:column;gap:10px;">
      ${w.rrRows
        .map(
          (r, idx) => html`
        <div class="aos-card" style="margin-bottom:0;">
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px;">
            <input class="aos-input" style="width:72px;font-weight:700;" data-rr-idx="${idx}" data-rr-field="code" value="${r.code}" />
            <select class="aos-select" data-rr-idx="${idx}" data-rr-field="reviewer">
              ${(['Editor', 'Reviewer #1', 'Reviewer #2', 'Reviewer #3'] as const)
                .map((rv) => html`<option value="${rv}" ${r.reviewer === rv ? 'selected' : ''}>${rv}</option>`)
                }
            </select>
            <select class="aos-select" data-rr-idx="${idx}" data-rr-field="priority">
              ${(['Critical', 'Major', 'Minor'] as const)
                .map((pr) => html`<option value="${pr}" ${r.priority === pr ? 'selected' : ''}>${pr}</option>`)
                }
            </select>
            <select class="aos-select" data-rr-idx="${idx}" data-rr-field="status">
              ${(['Addressed', 'Partial', 'Pending'] as const)
                .map((st) => html`<option value="${st}" ${r.status === st ? 'selected' : ''}>${st}</option>`)
                }
            </select>
            <input class="aos-input" style="width:170px;" placeholder="Location (e.g. Sec 3.2, p.14)" data-rr-idx="${idx}" data-rr-field="manuscriptLocation" value="${r.manuscriptLocation}" />
            <span class="aos-badge ${r.status === 'Addressed' ? 'aos-badge-ok' : r.status === 'Partial' ? 'aos-badge-warn' : 'aos-badge-err'}">${r.status}</span>
            <span style="flex:1"></span>
            <button class="aos-btn aos-btn-sm" data-rr-polite="${idx}" title="Insert diplomatic scholarly response stem">+ Diplomatic Stem</button>
            <button class="aos-btn aos-btn-sm" data-rr-del="${idx}">Remove</button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:8px;">
            <label class="aos-muted">Reviewer Comment<br/>
              <textarea class="aos-textarea" rows="3" style="width:100%" data-rr-idx="${idx}" data-rr-field="comment" placeholder="Paste the reviewer's comment">${r.comment}</textarea>
            </label>
            <label class="aos-muted">Author Diplomatic Response<br/>
              <textarea class="aos-textarea" rows="3" style="width:100%" data-rr-idx="${idx}" data-rr-field="response" placeholder="Your response">${r.response}</textarea>
            </label>
            <label class="aos-muted">Revised Manuscript Excerpt<br/>
              <textarea class="aos-textarea" rows="3" style="width:100%" data-rr-idx="${idx}" data-rr-field="revisedExcerpt" placeholder="Quote the revised text">${r.revisedExcerpt}</textarea>
            </label>
          </div>
        </div>`
        )
        }
    </div>
  `);

  stage.querySelector<HTMLInputElement>('#aos-rr-msid')?.addEventListener('change', (e) => { w.rrManuscriptId = (e.target as HTMLInputElement).value; saveState(state); });
  stage.querySelector<HTMLInputElement>('#aos-rr-jnl')?.addEventListener('change', (e) => { w.rrJournalName = (e.target as HTMLInputElement).value; saveState(state); });
  stage.querySelector<HTMLInputElement>('#aos-rr-ed')?.addEventListener('change', (e) => { w.rrEditorName = (e.target as HTMLInputElement).value; saveState(state); });
  stage.querySelector<HTMLInputElement>('#aos-rr-rnd')?.addEventListener('change', (e) => { w.rrRound = (e.target as HTMLInputElement).value; saveState(state); });
  stage.querySelector<HTMLTextAreaElement>('#aos-rr-intro')?.addEventListener('change', (e) => { w.rrIntroNote = (e.target as HTMLTextAreaElement).value; saveState(state); });

  stage.querySelector<HTMLButtonElement>('#aos-rr-add')?.addEventListener('click', () => {
    // Number the new point after the last one from the same reviewer (R1.1, R1.2, …).
    const last = w.rrRows[w.rrRows.length - 1];
    const reviewer = last?.reviewer ?? 'Reviewer #1';
    const prefix = reviewer === 'Editor' ? 'E' : `R${reviewer.replace(/\D/g, '') || '1'}`;
    const n = w.rrRows.filter((r) => r.reviewer === reviewer).length + 1;
    w.rrRows.push({
      id: uid('rr'),
      reviewer,
      code: `${prefix}.${n}`,
      priority: 'Major',
      comment: '',
      response: '',
      revisedExcerpt: '',
      manuscriptLocation: '',
      status: 'Pending',
    });
    saveState(state);
    rerenderAll();
  });

  stage.querySelectorAll<HTMLElement>('[data-rr-field]').forEach((el) => {
    el.addEventListener('change', () => {
      const idx = Number(el.dataset.rrIdx);
      const field = el.dataset.rrField as keyof ReviewerResponseRow | undefined;
      const row = w.rrRows[idx];
      if (!row || !field) return;
      const val = (el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
      if (field === 'reviewer') row.reviewer = val as ReviewerResponseRow['reviewer'];
      else if (field === 'priority') row.priority = val as ReviewerResponseRow['priority'];
      else if (field === 'status') {
        row.status = val as ReviewerResponseRow['status'];
        saveState(state);
        rerenderAll();
        return;
      } else if (field === 'code') row.code = val;
      else if (field === 'comment') row.comment = val;
      else if (field === 'response') row.response = val;
      else if (field === 'revisedExcerpt') row.revisedExcerpt = val;
      else if (field === 'manuscriptLocation') row.manuscriptLocation = val;
      saveState(state);
    });
  });

  stage.querySelectorAll<HTMLButtonElement>('[data-rr-polite]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.rrPolite);
      const row = w.rrRows[idx];
      if (!row) return;
      const phrases = ACADEMIC_PHRASEBANK[7].phrases;
      const pick = phrases[idx % phrases.length];
      row.response = `${pick} ${row.response}`.trim();
      saveState(state);
      rerenderAll();
    });
  });

  stage.querySelectorAll<HTMLButtonElement>('[data-rr-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.rrDel);
      w.rrRows.splice(idx, 1);
      saveState(state);
      rerenderAll();
    });
  });

  stage.querySelectorAll<HTMLButtonElement>('[data-rrexp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fmt = btn.dataset.rrexp as 'md' | 'html' | 'tex' | 'fodt';
      const out = buildRrResponseExports(w, fmt);
      triggerBlobDownload(`RR_${w.rrManuscriptId.replace(/[^A-Za-z0-9_-]/g, '_')}.${fmt}`, out);
      ctx.onToast(`Exported Point-by-Point R&R Letter (.${fmt})`);
    });
  });
}
