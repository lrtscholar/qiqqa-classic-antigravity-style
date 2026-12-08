// Academic Writer UI.
import { localYmdHm } from './date_local';
import { fitTextareaToLines } from './fit_textarea';
import { triggerBlobDownload } from './office_download';
import { fmtNum } from './office_math';
import { SAMPLE_MARK_TEXT, isSampleContent, saveState } from './office_state';
import type {
  AcademicOfficeStatsCtx,
  CitationStyleId,
  OfficeStatsPersistedState,
  ReviewerResponseRow,
  TrackedChangeItem,
  WriterModeTab,
  WriterTemplateId,
} from './office_types';
import { escapeHtml, uid } from './office_util';
import {
  ACADEMIC_PHRASEBANK,
  FALLBACK_SCHOLARLY_REFS,
  KATEX_PALETTE_GROUPS,
  WRITER_TEMPLATES,
  analyzeAcademicProse,
  buildRrResponseExports,
  buildWriterFodtXml,
  buildWriterLatex,
  buildWriterTypst,
  renderRichScholarlyMarkdown,
  renderSentenceSparklineSvg,
  renderTargetRingSvg,
  safeRenderKatex,
} from './office_writer_core';

// ============================================================================
// Sub-Workbench 1 UI: Academic Writer Pro
// ============================================================================

export function renderWriterSubSuite(
  host: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const w = state.writer;
  const tplMeta = WRITER_TEMPLATES.find((t) => t.id === w.templateId) ?? WRITER_TEMPLATES[0];
  const diag = analyzeAcademicProse(w.bodyMarkdown);
  const renderedPreview = renderRichScholarlyMarkdown(w.bodyMarkdown, w.citationStyle, ctx.docs, w.trackedChanges);
  const pendingChanges = w.trackedChanges.filter((c) => c.status === 'pending');
  const openComments = w.marginComments.filter((c) => !c.resolved);
  const addressedRr = w.rrRows.filter((r) => r.status === 'Addressed').length;

  const vaultDocsList: { id: string | null; citekey: string; label: string }[] =
    ctx.docs.length > 0
      ? ctx.docs.slice(0, 24).map((d) => ({
          id: d.id,
          citekey: d.citekey,
          label: `@${d.citekey} — ${d.title} (${d.year ?? 'n.d.'})`,
        }))
      : Object.entries(FALLBACK_SCHOLARLY_REFS).map(([k, v]) => ({
          id: null,
          citekey: k,
          label: `@${k} — ${v.title} (${v.year})`,
        }));

  host.innerHTML = `
    <div class="aos-toolbar">
      <strong>Mode:</strong>
      <button class="aos-btn ${w.mode === 'manuscript' ? 'aos-btn-primary' : ''}" data-wmode="manuscript">Manuscript &amp; Redlines</button>
      <button class="aos-btn ${w.mode === 'rr_letter' ? 'aos-btn-primary' : ''}" data-wmode="rr_letter">R&amp;R Point-by-Point (${addressedRr}/${w.rrRows.length})</button>
      <button class="aos-btn ${w.mode === 'preview' ? 'aos-btn-primary' : ''}" data-wmode="preview">Typeset &amp; Print Preview</button>
      <span style="flex:1"></span>
      <span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;"><label class="aos-muted" for="aos-w-tpl">Journal template:</label>
      <select class="aos-select" id="aos-w-tpl">
        ${WRITER_TEMPLATES.map((t) => `<option value="${t.id}" ${t.id === w.templateId ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
      </select>
      <button class="aos-btn aos-btn-sm" id="aos-w-apply-tpl" title="Insert the template's section headings">Load Scaffold</button></span>
      <span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;"><label class="aos-muted" for="aos-w-cstyle">Citation style:</label>
      <select class="aos-select" id="aos-w-cstyle">
        <option value="apa7" ${w.citationStyle === 'apa7' ? 'selected' : ''}>APA 7th</option>
        <option value="amj" ${w.citationStyle === 'amj' ? 'selected' : ''}>Academy of Management</option>
        <option value="chicago" ${w.citationStyle === 'chicago' ? 'selected' : ''}>Chicago Author-Date</option>
        <option value="harvard" ${w.citationStyle === 'harvard' ? 'selected' : ''}>Harvard</option>
        <option value="ieee" ${w.citationStyle === 'ieee' ? 'selected' : ''}>IEEE [1]</option>
        <option value="nature" ${w.citationStyle === 'nature' ? 'selected' : ''}>Nature Superscript</option>
        <option value="biblatex" ${w.citationStyle === 'biblatex' ? 'selected' : ''}>BibLaTeX \\autocite{}</option>
      </select></span>
    </div>

    <div class="aos-toolbar" style="justify-content:space-between;">
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
        <button class="aos-btn ${w.trackChangesEnabled ? 'aos-btn-primary' : ''}" id="aos-w-toggle-tc">
          Track Changes: ${w.trackChangesEnabled ? 'ON' : 'OFF'} (${pendingChanges.length} pending)
        </button>
        <input class="aos-input" id="aos-w-author" value="${escapeHtml(w.currentAuthor)}" style="width:145px;" title="Reviewer / Co-Author Name" />
        <button class="aos-btn aos-btn-sm" id="aos-w-snap-diff" title="Compare edits against baseline snapshot & record tracked change">Detect Diff vs Snapshot</button>
        <button class="aos-btn aos-btn-sm" id="aos-w-add-comment">+ Margin Comment</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center;">
        <span class="aos-muted">Export:</span>
        <button class="aos-btn aos-btn-sm" data-wexp="fodt">LibreOffice .fodt</button>
        <button class="aos-btn aos-btn-sm" data-wexp="doc">Word .doc</button>
        <button class="aos-btn aos-btn-sm" data-wexp="tex">LaTeX .tex</button>
        <button class="aos-btn aos-btn-sm" data-wexp="typ">Typst .typ</button>
        <button class="aos-btn aos-btn-sm" data-wexp="md">Markdown .md</button>
        ${ctx.onExportToMainWord ? '<button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-push-word" title="Copy this manuscript into the Word (.docx) editor tab">Copy to Word editor</button>' : ''}
      </div>
    </div>

    <div id="aos-w-stage"></div>
  `;

  const stage = host.querySelector<HTMLElement>('#aos-w-stage');
  if (!stage) return;

  // Mode buttons
  host.querySelectorAll<HTMLButtonElement>('[data-wmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.wmode as WriterModeTab | undefined;
      if (m) {
        w.mode = m;
        saveState(state);
        rerenderAll();
      }
    });
  });

  // Template & Citation style selectors
  host.querySelector<HTMLSelectElement>('#aos-w-tpl')?.addEventListener('change', (ev) => {
    const val = (ev.target as HTMLSelectElement).value as WriterTemplateId;
    w.templateId = val;
    const found = WRITER_TEMPLATES.find((t) => t.id === val);
    if (found) {
      w.targetWords = found.defaultTargetWords;
      w.citationStyle = found.defaultCiteStyle;
    }
    saveState(state);
    ctx.onToast(`Switched layout & citation profile to ${found?.label ?? val}`);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-w-apply-tpl')?.addEventListener('click', () => {
    const c1 = ctx.docs[0]?.citekey || 'bloom2013management';
    const c2 = ctx.docs[1]?.citekey || 'angrist2009mostly';
    w.bodyMarkdown = tplMeta.starterSections(c1, c2);
    w.baselineSnapshot = w.bodyMarkdown;
    saveState(state);
    ctx.onToast(`Loaded ${tplMeta.label} manuscript structure`);
    rerenderAll();
  });

  host.querySelector<HTMLSelectElement>('#aos-w-cstyle')?.addEventListener('change', (ev) => {
    w.citationStyle = (ev.target as HTMLSelectElement).value as CitationStyleId;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-w-toggle-tc')?.addEventListener('click', () => {
    w.trackChangesEnabled = !w.trackChangesEnabled;
    if (w.trackChangesEnabled) w.baselineSnapshot = w.bodyMarkdown;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLInputElement>('#aos-w-author')?.addEventListener('change', (ev) => {
    w.currentAuthor = (ev.target as HTMLInputElement).value.trim() || 'Author';
    saveState(state);
  });

  // Snapshot diff detector
  host.querySelector<HTMLButtonElement>('#aos-w-snap-diff')?.addEventListener('click', () => {
    const oldLines = new Set(w.baselineSnapshot.split('\n').map((s) => s.trim()).filter(Boolean));
    const newLines = new Set(w.bodyMarkdown.split('\n').map((s) => s.trim()).filter(Boolean));
    let added = 0;
    const nowStr = localYmdHm();
    for (const nl of newLines) {
      if (!oldLines.has(nl)) {
        w.trackedChanges.unshift({
          id: uid('tc'),
          kind: 'insert',
          text: nl.slice(0, 120),
          beforeContext: 'Manuscript diff',
          author: w.currentAuthor,
          createdAt: nowStr,
          status: 'pending',
        });
        added++;
      }
    }
    for (const ol of oldLines) {
      if (!newLines.has(ol)) {
        w.trackedChanges.unshift({
          id: uid('tc'),
          kind: 'delete',
          text: ol.slice(0, 120),
          beforeContext: 'Removed paragraph/sentence',
          author: w.currentAuthor,
          createdAt: nowStr,
          status: 'pending',
        });
        added++;
      }
    }
    w.baselineSnapshot = w.bodyMarkdown;
    saveState(state);
    ctx.onToast(added > 0 ? `Recorded ${added} tracked redline change(s).` : 'No paragraph diffs since last baseline snapshot.');
    rerenderAll();
  });

  // Add margin comment from current selection
  host.querySelector<HTMLButtonElement>('#aos-w-add-comment')?.addEventListener('click', () => {
    const ta = host.querySelector<HTMLTextAreaElement>('#aos-w-body-ta');
    const selected = ta && ta.selectionStart !== ta.selectionEnd
      ? w.bodyMarkdown.slice(ta.selectionStart, ta.selectionEnd).trim()
      : w.title.slice(0, 52);
    w.marginComments.unshift({
      id: uid('mc'),
      anchorQuote: selected.slice(0, 80) || 'General Manuscript Note',
      author: w.currentAuthor,
      comment: 'Verify construct validity and cross-check table numbers prior to submission.',
      createdAt: localYmdHm(),
      resolved: false,
      replies: [],
    });
    saveState(state);
    ctx.onToast('Anchored new reviewer margin comment thread.');
    rerenderAll();
  });

  // Manuscript exporters
  host.querySelectorAll<HTMLButtonElement>('[data-wexp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fmt = btn.dataset.wexp;
      const isSample = isSampleContent();
      const slug = `${isSample ? 'SAMPLE_' : ''}${w.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 36) || 'manuscript'}`;
      if (fmt === 'fodt') {
        triggerBlobDownload(`${slug}.fodt`, buildWriterFodtXml(w, ctx.docs), 'application/vnd.oasis.opendocument.text+xml');
        ctx.onToast('Exported LibreOffice Writer Flat OpenDocument (.fodt)');
      } else if (fmt === 'doc') {
        const htmlDoc = `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${escapeHtml(w.title)}</title></head><body style="font-family:Georgia,serif;line-height:1.8;max-width:760px;margin:32px auto;">${isSample ? `<p style="color:#b91c1c;font-weight:700;">${SAMPLE_MARK_TEXT}</p>` : ''}<h1>${escapeHtml(w.title)}</h1><p><strong>${escapeHtml(w.authors)}</strong><br/><em>${escapeHtml(w.affiliation)}</em></p><h3>Abstract</h3><p>${escapeHtml(w.abstractText)}</p><hr/>${renderedPreview.bodyHtml}<h2>References</h2>${renderedPreview.referencesHtml}</body></html>`;
        triggerBlobDownload(`${slug}.doc`, htmlDoc, 'application/msword');
        ctx.onToast('Exported Word-compatible .doc manuscript');
      } else if (fmt === 'tex') {
        triggerBlobDownload(`${slug}.tex`, `${isSample ? `% ${SAMPLE_MARK_TEXT}\n` : ''}${buildWriterLatex(w, ctx.docs)}`, 'application/x-tex');
        ctx.onToast('Exported journal-formatted LaTeX (.tex)');
      } else if (fmt === 'typ') {
        triggerBlobDownload(`${slug}.typ`, `${isSample ? `// ${SAMPLE_MARK_TEXT}\n` : ''}${buildWriterTypst(w, ctx.docs)}`, 'text/plain;charset=utf-8');
        ctx.onToast('Exported Typst (.typ) manuscript');
      } else if (fmt === 'md') {
        const mdOut = `${isSample ? `> **${SAMPLE_MARK_TEXT}**\n\n` : ''}# ${w.title}\n\n**${w.authors}**  \n*${w.affiliation}*\n\n## Abstract\n${w.abstractText}\n\n**Keywords:** ${w.keywords}\n\n${w.bodyMarkdown}\n`;
        triggerBlobDownload(`${slug}.md`, mdOut, 'text/markdown;charset=utf-8');
        ctx.onToast('Exported Markdown (.md) manuscript');
      }
    });
  });

  host.querySelector<HTMLButtonElement>('#aos-w-push-word')?.addEventListener('click', () => {
    if (!ctx.onExportToMainWord) return;
    const blocks: { heading?: string; body: string }[] = [
      { heading: w.title, body: `${w.authors} (${w.affiliation})\n\nAbstract: ${w.abstractText}` },
    ];
    let curHeading: string | undefined = 'Introduction';
    let curLines: string[] = [];
    for (const line of w.bodyMarkdown.split('\n')) {
      if (line.startsWith('#')) {
        if (curLines.length > 0) {
          blocks.push({ heading: curHeading, body: curLines.join('\n').trim() });
          curLines = [];
        }
        curHeading = line.replace(/^#+\s*/, '').trim();
      } else {
        curLines.push(line);
      }
    }
    if (curLines.length > 0) blocks.push({ heading: curHeading, body: curLines.join('\n').trim() });
    ctx.onExportToMainWord(blocks);
    ctx.onToast('Sent manuscript sections to Main Folio Word Studio.');
  });

  // --- Sub-view A: R&R Point-by-Point Letter Builder ---
  if (w.mode === 'rr_letter') {
    stage.innerHTML = `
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
          <label>Manuscript ID<br/><input class="aos-input" style="width:100%" id="aos-rr-msid" value="${escapeHtml(w.rrManuscriptId)}"/></label>
          <label>Journal<br/><input class="aos-input" style="width:100%" id="aos-rr-jnl" value="${escapeHtml(w.rrJournalName)}"/></label>
          <label>Action Editor<br/><input class="aos-input" style="width:100%" id="aos-rr-ed" value="${escapeHtml(w.rrEditorName)}"/></label>
          <label>Revision Round<br/><input class="aos-input" style="width:100%" id="aos-rr-rnd" value="${escapeHtml(w.rrRound)}"/></label>
        </div>
        <label>Opening Cover Note to Editor &amp; Reviewers<br/>
          <textarea class="aos-textarea" id="aos-rr-intro" rows="2" style="width:100%">${escapeHtml(w.rrIntroNote)}</textarea>
        </label>
      </div>

      <div style="display:flex;flex-direction:column;gap:10px;">
        ${w.rrRows
          .map(
            (r, idx) => `
          <div class="aos-card" style="margin-bottom:0;">
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px;">
              <input class="aos-input" style="width:72px;font-weight:700;" data-rr-idx="${idx}" data-rr-field="code" value="${escapeHtml(r.code)}" />
              <select class="aos-select" data-rr-idx="${idx}" data-rr-field="reviewer">
                ${(['Editor', 'Reviewer #1', 'Reviewer #2', 'Reviewer #3'] as const)
                  .map((rv) => `<option value="${rv}" ${r.reviewer === rv ? 'selected' : ''}>${rv}</option>`)
                  .join('')}
              </select>
              <select class="aos-select" data-rr-idx="${idx}" data-rr-field="priority">
                ${(['Critical', 'Major', 'Minor'] as const)
                  .map((pr) => `<option value="${pr}" ${r.priority === pr ? 'selected' : ''}>${pr}</option>`)
                  .join('')}
              </select>
              <select class="aos-select" data-rr-idx="${idx}" data-rr-field="status">
                ${(['Addressed', 'Partial', 'Pending'] as const)
                  .map((st) => `<option value="${st}" ${r.status === st ? 'selected' : ''}>${st}</option>`)
                  .join('')}
              </select>
              <input class="aos-input" style="width:170px;" placeholder="Location (e.g. Sec 3.2, p.14)" data-rr-idx="${idx}" data-rr-field="manuscriptLocation" value="${escapeHtml(r.manuscriptLocation)}" />
              <span class="aos-badge ${r.status === 'Addressed' ? 'aos-badge-ok' : r.status === 'Partial' ? 'aos-badge-warn' : 'aos-badge-err'}">${r.status}</span>
              <span style="flex:1"></span>
              <button class="aos-btn aos-btn-sm" data-rr-polite="${idx}" title="Insert diplomatic scholarly response stem">+ Diplomatic Stem</button>
              <button class="aos-btn aos-btn-sm" data-rr-del="${idx}">Remove</button>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:8px;">
              <label class="aos-muted">Reviewer Comment<br/>
                <textarea class="aos-textarea" rows="3" style="width:100%" data-rr-idx="${idx}" data-rr-field="comment">${escapeHtml(r.comment)}</textarea>
              </label>
              <label class="aos-muted">Author Diplomatic Response<br/>
                <textarea class="aos-textarea" rows="3" style="width:100%" data-rr-idx="${idx}" data-rr-field="response">${escapeHtml(r.response)}</textarea>
              </label>
              <label class="aos-muted">Revised Manuscript Excerpt<br/>
                <textarea class="aos-textarea" rows="3" style="width:100%" data-rr-idx="${idx}" data-rr-field="revisedExcerpt">${escapeHtml(r.revisedExcerpt)}</textarea>
              </label>
            </div>
          </div>`
          )
          .join('')}
      </div>
    `;

    stage.querySelector<HTMLInputElement>('#aos-rr-msid')?.addEventListener('change', (e) => { w.rrManuscriptId = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelector<HTMLInputElement>('#aos-rr-jnl')?.addEventListener('change', (e) => { w.rrJournalName = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelector<HTMLInputElement>('#aos-rr-ed')?.addEventListener('change', (e) => { w.rrEditorName = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelector<HTMLInputElement>('#aos-rr-rnd')?.addEventListener('change', (e) => { w.rrRound = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelector<HTMLTextAreaElement>('#aos-rr-intro')?.addEventListener('change', (e) => { w.rrIntroNote = (e.target as HTMLTextAreaElement).value; saveState(state); });

    stage.querySelector<HTMLButtonElement>('#aos-rr-add')?.addEventListener('click', () => {
      const n = w.rrRows.length + 1;
      w.rrRows.push({
        id: uid('rr'),
        reviewer: 'Reviewer #3',
        code: `R3.${n}`,
        priority: 'Major',
        comment: 'Clarify subgroup robustness and potential attrition.',
        response: 'We thank Reviewer #3 for this suggestion and have added Subgroup Table A4.',
        revisedExcerpt: 'Across all industry subsamples, estimates remain statistically significant (p < .01).',
        manuscriptLocation: 'Appendix A4, p. 31',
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
    return;
  }

  // --- Sub-view B: Live Typeset & Print Preview ---
  if (w.mode === 'preview') {
    stage.innerHTML = `
      <div class="aos-paper-preview tpl-${w.templateId}">
        <div style="text-align:center;margin-bottom:20px;">
          <div class="aos-badge" style="margin-bottom:6px;">${escapeHtml(tplMeta.label)} • ${w.citationStyle.toUpperCase()}</div>
          <h1 style="margin:4px 0 6px;font-size:22px;">${escapeHtml(w.title)}</h1>
          <div style="font-size:14px;opacity:0.88;">${escapeHtml(w.subtitle)}</div>
          <div style="margin-top:8px;font-weight:600;">${escapeHtml(w.authors)}</div>
          <div class="aos-muted">${escapeHtml(w.affiliation)}</div>
        </div>
        <div style="border:1px solid rgba(128,128,128,0.28);padding:12px 16px;border-radius:6px;margin-bottom:18px;">
          <strong>Abstract.</strong> ${escapeHtml(w.abstractText)}
          <div style="margin-top:6px;font-size:12px;"><strong>Keywords:</strong> <em>${escapeHtml(w.keywords)}</em></div>
        </div>
        <div class="aos-paper-columns">
          ${renderedPreview.bodyHtml}
          <h2 style="margin:20px 0 8px;border-bottom:1px solid rgba(128,128,128,0.25);">References</h2>
          ${renderedPreview.referencesHtml}
        </div>
      </div>
    `;
    return;
  }

  // --- Sub-view C: Main Scholarly Writer & Diagnostics Workbench ---
  const phraseCat = ACADEMIC_PHRASEBANK[w.selectedPhraseCategory] ?? ACADEMIC_PHRASEBANK[0];

  stage.innerHTML = `
    <div class="aos-grid-2">
      <div>
        <div class="aos-card">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
            <label style="grid-column:1 / -1;">Manuscript Title<br/>
              <input class="aos-input" id="aos-w-title" style="width:100%;font-weight:700;font-size:14px;" value="${escapeHtml(w.title)}" />
            </label>
            <label>Authors<br/><input class="aos-input" id="aos-w-authors" style="width:100%" value="${escapeHtml(w.authors)}" /></label>
            <label>Affiliation &amp; Grant Note<br/><input class="aos-input" id="aos-w-affil" style="width:100%" value="${escapeHtml(w.affiliation)}" /></label>
            <label style="grid-column:1 / -1;">Structured Abstract<br/>
              <textarea class="aos-textarea" id="aos-w-abs" rows="2" style="width:100%;resize:vertical;line-height:1.45;">${escapeHtml(w.abstractText)}</textarea>
            </label>
          </div>
          <div class="aos-muted" style="margin-bottom:5px;">${escapeHtml(tplMeta.summary)}</div>
          <textarea class="aos-ms-editor" id="aos-w-body-ta" spellcheck="true">${escapeHtml(w.bodyMarkdown)}</textarea>
        </div>

        <!-- Visual KaTeX Equation Builder Palette -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Visual KaTeX Equation Builder Palette</span>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-ins-eq">Insert $$Equation$$ at Cursor</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
            ${KATEX_PALETTE_GROUPS.map((grp) =>
              grp.items
                .map(
                  (it) =>
                    `<button class="aos-btn aos-btn-sm" data-ktex="${escapeHtml(it.tex)}" title="${escapeHtml(grp.group)}">${escapeHtml(it.label)}</button>`
                )
                .join('')
            ).join('')}
          </div>
          <input class="aos-input" id="aos-w-ktex-in" aria-label="LaTeX equation source" style="width:100%;font-family:monospace;margin-bottom:8px;" value="${escapeHtml(w.katexDraft)}" />
          <div id="aos-w-ktex-prev" style="padding:8px;background:var(--q-surface);border-radius:6px;text-align:center;overflow-x:auto;">
            ${safeRenderKatex(w.katexDraft, true)}
          </div>
        </div>

        <!-- Live Formatted References from Vault -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Auto-Formatted References (${renderedPreview.orderedEntries.length} cited • ${w.citationStyle.toUpperCase()})</span>
          </div>
          ${renderedPreview.referencesHtml}
        </div>
      </div>

      <!-- Right Scholarly Tools Column -->
      <div>
        <!-- Style, Readability, Passive & Hedging Diagnostics -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Academic Style, Readability &amp; Rhythm</span>
            <label class="aos-muted">Target:
              <input type="number" class="aos-input" id="aos-w-target" value="${w.targetWords}" style="width:74px;padding:2px 5px;" /> w
            </label>
          </div>
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">
            ${renderTargetRingSvg(diag.words, w.targetWords)}
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;font-size:12px;flex:1;">
              <div><strong>${diag.words}</strong> words</div>
              <div><strong>~${diag.pagesEst}</strong> pages</div>
              <div>Flesch Ease: <strong>${fmtNum(diag.fleschEase, 1)}</strong></div>
              <div>FK Grade: <strong>${fmtNum(diag.fkGrade, 1)}</strong></div>
              <div>Passive: <strong>${diag.passiveSentences.length}</strong> sent.</div>
              <div>Hedges: <strong>${diag.hedgingHits.reduce((a, b) => a + b.count, 0)}</strong> flags</div>
            </div>
          </div>
          <div class="aos-muted" style="margin-bottom:3px;">Sentence-Length Rhythm Sparkline (blue &lt;12w, green 12–30w, amber &gt;30w):</div>
          ${renderSentenceSparklineSvg(diag.sentenceWordCounts)}
          ${
            diag.passiveSentences.length > 0
              ? `<div style="margin-top:7px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"><strong>Passive-Voice Highlights:</strong>
                  <ul style="margin:3px 0 0 16px;padding:0;">
                    ${diag.passiveSentences.slice(0, 3).map((raw) => raw.replace(/[*_`#>]+/g, '').replace(/\[@[^\]]+\]/g, '').replace(/\s+/g, ' ').trim()).map((s) => `<li>${escapeHtml(s.slice(0, 95))}${s.length > 95 ? '…' : ''}</li>`).join('')}
                  </ul></div>`
              : ''
          }
          ${
            diag.hedgingHits.length > 0
              ? `<div style="margin-top:7px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"><strong>Weasel / Over-Hedging Detector:</strong>
                  ${diag.hedgingHits.map((h) => `<div class="aos-muted">• <span class="aos-badge aos-badge-warn">${escapeHtml(h.term)} ×${h.count}</span> ${escapeHtml(h.advice)}</div>`).join('')}
                </div>`
              : '<div class="aos-muted" style="margin-top:6px;">Zero over-hedging or weasel expressions detected.</div>'
          }
        </div>

        <!-- Live Citation Cluster Picker -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Live Citation Cluster Picker</span>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-ins-cite">Insert Cluster [@...]</button>
          </div>
          <div data-snap-rows="5" style="max-height:140px;overflow-y:auto;margin-bottom:6px;display:flex;flex-direction:column;gap:4px;">
            ${vaultDocsList
              .map(
                (d, idx) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                <label style="display:flex;align-items:center;gap:5px;cursor:pointer;min-width:0;flex:1;" title="${escapeHtml(d.label)}">
                  <input type="checkbox" class="aos-cite-chk" value="${escapeHtml(d.citekey)}" ${idx === 0 ? 'checked' : ''} />
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;">${escapeHtml(d.label)}</span>
                </label>
                ${d.id ? `<button class="aos-btn aos-btn-sm" data-open-doc="${escapeHtml(d.id)}" title="Open PDF in Reader">PDF</button>` : ''}
              </div>`
              )
              .join('')}
          </div>
        </div>

        <!-- 8-Category Academic Phrasebank -->
        <div class="aos-card">
          <div class="aos-card-title"><span>Academic Phrasebank (8 Categories)</span></div>
          <select class="aos-select" id="aos-w-phrase-cat" style="width:100%;margin-bottom:7px;">
            ${ACADEMIC_PHRASEBANK.map((c, idx) => `<option value="${idx}" ${idx === w.selectedPhraseCategory ? 'selected' : ''}>${escapeHtml(c.category)}</option>`).join('')}
          </select>
          <div style="display:flex;flex-direction:column;gap:5px;max-height:165px;overflow-y:auto;">
            ${phraseCat.phrases
              .map(
                (p) =>
                  `<button class="aos-btn aos-phrase-btn" style="text-align:left;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.35;" data-phrase="${escapeHtml(p)}">+ ${escapeHtml(p)}</button>`
              )
              .join('')}
          </div>
        </div>

        <!-- Track Changes Redline Queue -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Track Changes (${pendingChanges.length} pending)</span>
            <div style="display:flex;gap:4px;">
              <button class="aos-btn aos-btn-sm" id="aos-tc-accept-all">Accept All</button>
              <button class="aos-btn aos-btn-sm" id="aos-tc-reject-all">Reject All</button>
            </div>
          </div>
          <div style="display:flex;gap:4px;margin-bottom:7px;">
            <button class="aos-btn aos-btn-sm" id="aos-tc-rec-ins" title="Mark selected manuscript text as tracked insertion">+ Mark Selection Insert</button>
            <button class="aos-btn aos-btn-sm" id="aos-tc-rec-del" title="Mark selected manuscript text as tracked deletion">− Mark Selection Delete</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;max-height:185px;overflow-y:auto;">
            ${
              pendingChanges.length === 0
                ? '<div class="aos-muted">All tracked changes resolved.</div>'
                : pendingChanges
                    .map(
                      (tc) => `
                  <div style="border:1px solid rgba(128,128,128,0.22);border-radius:5px;padding:6px 8px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                    <div style="display:flex;justify-content:space-between;gap:4px;">
                      <strong>${tc.kind === 'insert' ? 'INSERT' : 'DELETE'} • ${escapeHtml(tc.author)}</strong>
                      <span class="aos-muted">${escapeHtml(tc.createdAt)}</span>
                    </div>
                    <div class="${tc.kind === 'insert' ? 'aos-ins' : 'aos-del'}" style="margin:4px 0;">${escapeHtml(tc.text)}</div>
                    <div style="display:flex;gap:5px;">
                      <button class="aos-btn aos-btn-sm" data-tc-act="accept" data-tc-id="${tc.id}">Accept</button>
                      <button class="aos-btn aos-btn-sm" data-tc-act="reject" data-tc-id="${tc.id}">Reject</button>
                    </div>
                  </div>`
                    )
                    .join('')
            }
          </div>
        </div>

        <!-- Anchored Margin Comment Threads -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Reviewer Margin Comments (${openComments.length} open)</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;max-height:240px;overflow-y:auto;">
            ${w.marginComments
              .map(
                (mc) => `
              <div style="border:1px solid rgba(128,128,128,0.24);border-radius:6px;padding:7px 9px;opacity:${mc.resolved ? '0.62' : '1'};">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                  <strong>${escapeHtml(mc.author)}</strong>
                  <button class="aos-btn aos-btn-sm" data-mc-toggle="${mc.id}">${mc.resolved ? 'Reopen' : 'Resolve'}</button>
                </div>
                <div class="aos-muted" style="font-style:italic;margin:3px 0;">&ldquo;${escapeHtml(mc.anchorQuote)}&rdquo;</div>
                <div style="margin-bottom:5px;">${escapeHtml(mc.comment)}</div>
                ${mc.replies
                  .map(
                    (rp) =>
                      `<div style="padding-left:8px;border-left:2px solid var(--q-link);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:4px;"><strong>${escapeHtml(rp.author)}:</strong> ${escapeHtml(rp.text)}</div>`
                  )
                  .join('')}
                <div style="display:flex;gap:4px;margin-top:4px;">
                  <input class="aos-input" style="flex:1;padding:3px 6px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" placeholder="Reply to thread…" aria-label="Reply to this comment thread" data-mc-reply-in="${mc.id}" />
                  <button class="aos-btn aos-btn-sm" data-mc-reply-btn="${mc.id}">Reply</button>
                </div>
              </div>`
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  // Wire manuscript inputs
  const bodyTa = stage.querySelector<HTMLTextAreaElement>('#aos-w-body-ta');
  const insertAtCursor = (snippet: string) => {
    if (!bodyTa) {
      w.bodyMarkdown += `\n${snippet}`;
    } else {
      const start = bodyTa.selectionStart ?? w.bodyMarkdown.length;
      const end = bodyTa.selectionEnd ?? start;
      w.bodyMarkdown = w.bodyMarkdown.slice(0, start) + snippet + w.bodyMarkdown.slice(end);
    }
    if (w.trackChangesEnabled) {
      w.trackedChanges.unshift({
        id: uid('tc'),
        kind: 'insert',
        text: snippet.trim().slice(0, 100),
        beforeContext: 'Inserted in editor',
        author: w.currentAuthor,
        createdAt: localYmdHm(),
        status: 'pending',
      });
    }
    saveState(state);
    rerenderAll();
  };

  bodyTa?.addEventListener('input', () => {
    w.bodyMarkdown = bodyTa.value;
    saveState(state);
  });
  bodyTa?.addEventListener('blur', () => rerenderAll());

  stage.querySelector<HTMLInputElement>('#aos-w-title')?.addEventListener('change', (e) => { w.title = (e.target as HTMLInputElement).value; saveState(state); });
  stage.querySelector<HTMLInputElement>('#aos-w-authors')?.addEventListener('change', (e) => { w.authors = (e.target as HTMLInputElement).value; saveState(state); });
  stage.querySelector<HTMLInputElement>('#aos-w-affil')?.addEventListener('change', (e) => { w.affiliation = (e.target as HTMLInputElement).value; saveState(state); });
  // Scrolling lists show a whole number of rows, never a row cut in half.
  stage.querySelectorAll<HTMLElement>('[data-snap-rows]').forEach((list) => {
    const rows = Array.from(list.children) as HTMLElement[];
    const want = Number(list.dataset.snapRows) || 5;
    if (rows.length <= want) {
      list.style.maxHeight = 'none';
      return;
    }
    const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
    const top = rows[0].offsetTop;
    list.style.maxHeight = `${Math.ceil(rows[want - 1].offsetTop + rows[want - 1].offsetHeight - top + gap / 2)}px`;
  });
  const absTa = stage.querySelector<HTMLTextAreaElement>('#aos-w-abs');
  if (absTa) {
    // Grow the abstract box to whole lines of its text (up to 10), so no line is ever cut in half.
    fitTextareaToLines(absTa, 2, 10);
    absTa.addEventListener('input', () => fitTextareaToLines(absTa, 2, 10));
    absTa.addEventListener('change', () => { w.abstractText = absTa.value; saveState(state); });
  }
  stage.querySelector<HTMLInputElement>('#aos-w-target')?.addEventListener('change', (e) => {
    w.targetWords = Math.max(250, Number((e.target as HTMLInputElement).value) || 8000);
    saveState(state);
    rerenderAll();
  });

  // KaTeX palette
  const ktexIn = stage.querySelector<HTMLInputElement>('#aos-w-ktex-in');
  const ktexPrev = stage.querySelector<HTMLElement>('#aos-w-ktex-prev');
  stage.querySelectorAll<HTMLButtonElement>('[data-ktex]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tex = btn.dataset.ktex ?? '';
      w.katexDraft = tex;
      if (ktexIn) ktexIn.value = tex;
      if (ktexPrev) ktexPrev.innerHTML = safeRenderKatex(tex, true);
      saveState(state);
    });
  });
  ktexIn?.addEventListener('input', () => {
    w.katexDraft = ktexIn.value;
    if (ktexPrev) ktexPrev.innerHTML = safeRenderKatex(w.katexDraft, true);
    saveState(state);
  });
  stage.querySelector<HTMLButtonElement>('#aos-w-ins-eq')?.addEventListener('click', () => {
    insertAtCursor(`\n\n$$${w.katexDraft}$$\n\n`);
    ctx.onToast('Inserted KaTeX display equation into manuscript');
  });

  // Citation cluster insert & Open PDF
  stage.querySelector<HTMLButtonElement>('#aos-w-ins-cite')?.addEventListener('click', () => {
    const checked = Array.from(stage.querySelectorAll<HTMLInputElement>('.aos-cite-chk:checked')).map((c) => `@${c.value}`);
    if (checked.length === 0) {
      ctx.onToast('Select at least one paper in the Citation Cluster Picker.');
      return;
    }
    insertAtCursor(` [${checked.join('; ')}]`);
    ctx.onToast(`Inserted citation cluster [${checked.join('; ')}]`);
  });
  stage.querySelectorAll<HTMLButtonElement>('[data-open-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.openDoc;
      if (id) ctx.onOpenDoc(id, 1);
    });
  });

  // Phrasebank
  stage.querySelector<HTMLSelectElement>('#aos-w-phrase-cat')?.addEventListener('change', (e) => {
    w.selectedPhraseCategory = Number((e.target as HTMLSelectElement).value) || 0;
    saveState(state);
    rerenderAll();
  });
  stage.querySelectorAll<HTMLButtonElement>('[data-phrase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.phrase ?? '';
      insertAtCursor(p);
      ctx.onToast('Inserted scholarly phrase at cursor');
    });
  });

  // Track changes actions
  const applyTcDecision = (tc: TrackedChangeItem, decision: 'accept' | 'reject') => {
    tc.status = decision === 'accept' ? 'accepted' : 'rejected';
    if (tc.kind === 'insert' && decision === 'reject') {
      w.bodyMarkdown = w.bodyMarkdown.replace(tc.text, '');
    } else if (tc.kind === 'delete' && decision === 'accept') {
      w.bodyMarkdown = w.bodyMarkdown.replace(tc.text, '');
    } else if (tc.kind === 'delete' && decision === 'reject' && !w.bodyMarkdown.includes(tc.text)) {
      w.bodyMarkdown += `\n${tc.text}`;
    }
    w.baselineSnapshot = w.bodyMarkdown;
  };

  stage.querySelectorAll<HTMLButtonElement>('[data-tc-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.tcId;
      const act = btn.dataset.tcAct as 'accept' | 'reject';
      const item = w.trackedChanges.find((c) => c.id === id);
      if (item) {
        applyTcDecision(item, act);
        saveState(state);
        rerenderAll();
      }
    });
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-accept-all')?.addEventListener('click', () => {
    for (const tc of w.trackedChanges) {
      if (tc.status === 'pending') applyTcDecision(tc, 'accept');
    }
    saveState(state);
    ctx.onToast('Accepted all pending tracked changes.');
    rerenderAll();
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-reject-all')?.addEventListener('click', () => {
    for (const tc of w.trackedChanges) {
      if (tc.status === 'pending') applyTcDecision(tc, 'reject');
    }
    saveState(state);
    ctx.onToast('Rejected and reverted all pending tracked changes.');
    rerenderAll();
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-rec-ins')?.addEventListener('click', () => {
    if (!bodyTa || bodyTa.selectionStart === bodyTa.selectionEnd) {
      ctx.onToast('Select text in the manuscript editor first.');
      return;
    }
    const txt = w.bodyMarkdown.slice(bodyTa.selectionStart, bodyTa.selectionEnd).trim();
    w.trackedChanges.unshift({
      id: uid('tc'), kind: 'insert', text: txt, beforeContext: 'Manual selection',
      author: w.currentAuthor, createdAt: localYmdHm(), status: 'pending',
    });
    saveState(state);
    rerenderAll();
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-rec-del')?.addEventListener('click', () => {
    if (!bodyTa || bodyTa.selectionStart === bodyTa.selectionEnd) {
      ctx.onToast('Select text in the manuscript editor to mark for deletion.');
      return;
    }
    const txt = w.bodyMarkdown.slice(bodyTa.selectionStart, bodyTa.selectionEnd).trim();
    w.trackedChanges.unshift({
      id: uid('tc'), kind: 'delete', text: txt, beforeContext: 'Marked deletion',
      author: w.currentAuthor, createdAt: localYmdHm(), status: 'pending',
    });
    saveState(state);
    rerenderAll();
  });

  // Margin comments resolve & reply
  stage.querySelectorAll<HTMLButtonElement>('[data-mc-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mc = w.marginComments.find((m) => m.id === btn.dataset.mcToggle);
      if (mc) {
        mc.resolved = !mc.resolved;
        saveState(state);
        rerenderAll();
      }
    });
  });

  stage.querySelectorAll<HTMLButtonElement>('[data-mc-reply-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.mcReplyBtn ?? '';
      const inp = stage.querySelector<HTMLInputElement>(`[data-mc-reply-in="${id}"]`);
      const text = inp?.value.trim() ?? '';
      const mc = w.marginComments.find((m) => m.id === id);
      if (mc && text) {
        mc.replies.push({
          id: uid('mcr'),
          author: w.currentAuthor,
          text,
          createdAt: localYmdHm(),
        });
        saveState(state);
        rerenderAll();
      }
    });
  });
}
