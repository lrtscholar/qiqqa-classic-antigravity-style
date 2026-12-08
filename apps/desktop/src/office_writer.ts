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
import { uid } from './office_util';
import { html, rawHtml, setHtml } from './html_util';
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

  setHtml(host, html`
    <div class="aos-toolbar">
      <strong>Mode:</strong>
      <button class="aos-btn ${w.mode === 'manuscript' ? 'aos-btn-primary' : ''}" data-wmode="manuscript">Manuscript &amp; Redlines</button>
      <button class="aos-btn ${w.mode === 'rr_letter' ? 'aos-btn-primary' : ''}" data-wmode="rr_letter">R&amp;R Point-by-Point (${addressedRr}/${w.rrRows.length})</button>
      <button class="aos-btn ${w.mode === 'preview' ? 'aos-btn-primary' : ''}" data-wmode="preview">Typeset &amp; Print Preview</button>
      <span class="is-97445a8"></span>
      <span class="is-2772006"><label class="aos-muted" for="aos-w-tpl">Journal template:</label>
      <select class="aos-select" id="aos-w-tpl">
        ${WRITER_TEMPLATES.map((t) => html`<option value="${t.id}" ${t.id === w.templateId ? 'selected' : ''}>${t.label}</option>`)}
      </select>
      <button class="aos-btn aos-btn-sm" id="aos-w-apply-tpl" title="Insert the template's section headings">Load Scaffold</button></span>
      <span class="is-2772006"><label class="aos-muted" for="aos-w-cstyle">Citation style:</label>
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

    <div class="is-a562f4f aos-toolbar">
      <div class="is-8360799">
        <button class="aos-btn ${w.trackChangesEnabled ? 'aos-btn-primary' : ''}" id="aos-w-toggle-tc">
          Track Changes: ${w.trackChangesEnabled ? 'ON' : 'OFF'} (${pendingChanges.length} pending)
        </button>
        <input class="is-76829b4 aos-input" id="aos-w-author" value="${w.currentAuthor}" title="Reviewer / Co-Author Name" />
        <button class="aos-btn aos-btn-sm" id="aos-w-snap-diff" title="Compare edits against baseline snapshot & record tracked change">Detect Diff vs Snapshot</button>
        <button class="aos-btn aos-btn-sm" id="aos-w-add-comment">+ Margin Comment</button>
      </div>
      <div class="is-a3fa526">
        <span class="aos-muted">Export:</span>
        <button class="aos-btn aos-btn-sm" data-wexp="fodt">LibreOffice .fodt</button>
        <button class="aos-btn aos-btn-sm" data-wexp="doc">Word .doc</button>
        <button class="aos-btn aos-btn-sm" data-wexp="tex">LaTeX .tex</button>
        <button class="aos-btn aos-btn-sm" data-wexp="typ">Typst .typ</button>
        <button class="aos-btn aos-btn-sm" data-wexp="md">Markdown .md</button>
        ${ctx.onExportToMainWord ? html`<button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-push-word" title="Copy this manuscript into the Word (.docx) editor tab">Copy to Word editor</button>` : ''}
      </div>
    </div>

    <div id="aos-w-stage"></div>
  `);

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
        const htmlDoc = html`<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${w.title}</title></head><body style="font-family:Georgia,serif;line-height:1.8;max-width:760px;margin:32px auto;">${isSample ? html`<p style="color:#b91c1c;font-weight:700;">${SAMPLE_MARK_TEXT}</p>` : ''}<h1>${w.title}</h1><p><strong>${w.authors}</strong><br/><em>${w.affiliation}</em></p><h3>Abstract</h3><p>${w.abstractText}</p><hr/>${rawHtml(renderedPreview.bodyHtml)}<h2>References</h2>${rawHtml(renderedPreview.referencesHtml)}</body></html>`.toString();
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
    setHtml(stage, html`
      <div class="aos-card">
        <div class="aos-card-title">
          <span>Response-to-Reviewers (R&amp;R) Point-by-Point Letter Studio</span>
          <div class="is-19c3646">
            <button class="aos-btn aos-btn-sm" id="aos-rr-add">+ Add Reviewer Point</button>
            <button class="aos-btn aos-btn-sm" data-rrexp="fodt">Export R&amp;R .fodt</button>
            <button class="aos-btn aos-btn-sm" data-rrexp="html">Export R&amp;R .html</button>
            <button class="aos-btn aos-btn-sm" data-rrexp="md">Export R&amp;R .md</button>
            <button class="aos-btn aos-btn-sm" data-rrexp="tex">Export R&amp;R .tex</button>
          </div>
        </div>
        <div class="is-c202682">
          <label>Manuscript ID<br/><input class="is-0466783 aos-input" id="aos-rr-msid" value="${w.rrManuscriptId}"/></label>
          <label>Journal<br/><input class="is-0466783 aos-input" id="aos-rr-jnl" value="${w.rrJournalName}"/></label>
          <label>Action Editor<br/><input class="is-0466783 aos-input" id="aos-rr-ed" value="${w.rrEditorName}"/></label>
          <label>Revision Round<br/><input class="is-0466783 aos-input" id="aos-rr-rnd" value="${w.rrRound}"/></label>
        </div>
        <label>Opening Cover Note to Editor &amp; Reviewers<br/>
          <textarea class="is-0466783 aos-textarea" id="aos-rr-intro" rows="2">${w.rrIntroNote}</textarea>
        </label>
      </div>

      <div class="is-a56c85e">
        ${w.rrRows
          .map(
            (r, idx) => html`
          <div class="is-ef0b7a1 aos-card">
            <div class="is-b6fa728">
              <input class="is-997a4a1 aos-input" data-rr-idx="${idx}" data-rr-field="code" value="${r.code}" />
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
              <input class="is-d52ddd0 aos-input" placeholder="Location (e.g. Sec 3.2, p.14)" data-rr-idx="${idx}" data-rr-field="manuscriptLocation" value="${r.manuscriptLocation}" />
              <span class="aos-badge ${r.status === 'Addressed' ? 'aos-badge-ok' : r.status === 'Partial' ? 'aos-badge-warn' : 'aos-badge-err'}">${r.status}</span>
              <span class="is-97445a8"></span>
              <button class="aos-btn aos-btn-sm" data-rr-polite="${idx}" title="Insert diplomatic scholarly response stem">+ Diplomatic Stem</button>
              <button class="aos-btn aos-btn-sm" data-rr-del="${idx}">Remove</button>
            </div>
            <div class="is-dd94d59">
              <label class="aos-muted">Reviewer Comment<br/>
                <textarea class="is-0466783 aos-textarea" rows="3" data-rr-idx="${idx}" data-rr-field="comment">${r.comment}</textarea>
              </label>
              <label class="aos-muted">Author Diplomatic Response<br/>
                <textarea class="is-0466783 aos-textarea" rows="3" data-rr-idx="${idx}" data-rr-field="response">${r.response}</textarea>
              </label>
              <label class="aos-muted">Revised Manuscript Excerpt<br/>
                <textarea class="is-0466783 aos-textarea" rows="3" data-rr-idx="${idx}" data-rr-field="revisedExcerpt">${r.revisedExcerpt}</textarea>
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
    setHtml(stage, html`
      <div class="aos-paper-preview tpl-${w.templateId}">
        <div class="is-4fc8983">
          <div class="is-4e420af aos-badge">${tplMeta.label} • ${w.citationStyle.toUpperCase()}</div>
          <h1 class="is-b675689">${w.title}</h1>
          <div class="is-013b566">${w.subtitle}</div>
          <div class="is-38b958d">${w.authors}</div>
          <div class="aos-muted">${w.affiliation}</div>
        </div>
        <div class="is-c0987a3">
          <strong>Abstract.</strong> ${w.abstractText}
          <div class="is-b2a9e0c"><strong>Keywords:</strong> <em>${w.keywords}</em></div>
        </div>
        <div class="aos-paper-columns">
          ${rawHtml(renderedPreview.bodyHtml)}
          <h2 class="is-a5153ec">References</h2>
          ${rawHtml(renderedPreview.referencesHtml)}
        </div>
      </div>
    `);
    return;
  }

  // --- Sub-view C: Main Scholarly Writer & Diagnostics Workbench ---
  const phraseCat = ACADEMIC_PHRASEBANK[w.selectedPhraseCategory] ?? ACADEMIC_PHRASEBANK[0];

  setHtml(stage, html`
    <div class="aos-grid-2">
      <div>
        <div class="aos-card">
          <div class="is-2a51d0f">
            <label class="is-4ddcfbe">Manuscript Title<br/>
              <input class="is-2100fad aos-input" id="aos-w-title" value="${w.title}" />
            </label>
            <label>Authors<br/><input class="is-0466783 aos-input" id="aos-w-authors" value="${w.authors}" /></label>
            <label>Affiliation &amp; Grant Note<br/><input class="is-0466783 aos-input" id="aos-w-affil" value="${w.affiliation}" /></label>
            <label class="is-4ddcfbe">Structured Abstract<br/>
              <textarea class="is-fdf3e31 aos-textarea" id="aos-w-abs" rows="2">${w.abstractText}</textarea>
            </label>
          </div>
          <div class="is-2e00326 aos-muted">${tplMeta.summary}</div>
          <textarea class="aos-ms-editor" id="aos-w-body-ta" aria-label="Manuscript body (Markdown)" spellcheck="true">${w.bodyMarkdown}</textarea>
        </div>

        <!-- Visual KaTeX Equation Builder Palette -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Visual KaTeX Equation Builder Palette</span>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-ins-eq">Insert $$Equation$$ at Cursor</button>
          </div>
          <div class="is-63bf048">
            ${KATEX_PALETTE_GROUPS.map((grp) =>
              grp.items
                .map(
                  (it) =>
                    html`<button class="aos-btn aos-btn-sm" data-ktex="${it.tex}" title="${grp.group}">${it.label}</button>`
                )
                
            )}
          </div>
          <input class="is-1b1ea6d aos-input" id="aos-w-ktex-in" aria-label="LaTeX equation source" value="${w.katexDraft}" />
          <div id="aos-w-ktex-prev" class="is-d24383e">
            ${safeRenderKatex(w.katexDraft, true)}
          </div>
        </div>

        <!-- Live Formatted References from Vault -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Auto-Formatted References (${renderedPreview.orderedEntries.length} cited • ${w.citationStyle.toUpperCase()})</span>
          </div>
          ${rawHtml(renderedPreview.referencesHtml)}
        </div>
      </div>

      <!-- Right Scholarly Tools Column -->
      <div>
        <!-- Style, Readability, Passive & Hedging Diagnostics -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Academic Style, Readability &amp; Rhythm</span>
            <label class="aos-muted">Target:
              <input type="number" class="is-97016f2 aos-input" id="aos-w-target" value="${w.targetWords}" /> w
            </label>
          </div>
          <div class="is-d4f38df">
            ${rawHtml(renderTargetRingSvg(diag.words, w.targetWords))}
            <div class="is-4c9887d">
              <div><strong>${diag.words}</strong> words</div>
              <div><strong>~${diag.pagesEst}</strong> pages</div>
              <div>Flesch Ease: <strong>${fmtNum(diag.fleschEase, 1)}</strong></div>
              <div>FK Grade: <strong>${fmtNum(diag.fkGrade, 1)}</strong></div>
              <div>Passive: <strong>${diag.passiveSentences.length}</strong> sent.</div>
              <div>Hedges: <strong>${diag.hedgingHits.reduce((a, b) => a + b.count, 0)}</strong> flags</div>
            </div>
          </div>
          <div class="is-d44f6d7 aos-muted">Sentence-Length Rhythm Sparkline (blue &lt;12w, green 12–30w, amber &gt;30w):</div>
          ${rawHtml(renderSentenceSparklineSvg(diag.sentenceWordCounts))}
          ${
            diag.passiveSentences.length > 0
              ? html`<div class="is-cc6b3a8"><strong>Passive-Voice Highlights:</strong>
                  <ul class="is-fa781a4">
                    ${diag.passiveSentences.slice(0, 3).map((raw) => raw.replace(/[*_\x60#>]+/g, '').replace(/\[@[^\]]+\]/g, '').replace(/\s+/g, ' ').trim()).map((s) => html`<li>${s.slice(0, 95)}${s.length > 95 ? '…' : ''}</li>`)}
                  </ul></div>`
              : ''
          }
          ${
            diag.hedgingHits.length > 0
              ? html`<div class="is-cc6b3a8"><strong>Weasel / Over-Hedging Detector:</strong>
                  ${diag.hedgingHits.map((h) => html`<div class="aos-muted">• <span class="aos-badge aos-badge-warn">${h.term} ×${h.count}</span> ${h.advice}</div>`)}
                </div>`
              : html`<div class="is-fe7b497 aos-muted">Zero over-hedging or weasel expressions detected.</div>`
          }
        </div>

        <!-- Live Citation Cluster Picker -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Live Citation Cluster Picker</span>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-ins-cite">Insert Cluster [@...]</button>
          </div>
          <div data-snap-rows="5" class="is-bf28563">
            ${vaultDocsList
              .map(
                (d, idx) => html`
              <div class="is-5adf054">
                <label class="is-b7c4550" title="${d.label}">
                  <input type="checkbox" class="aos-cite-chk" value="${d.citekey}" ${idx === 0 ? 'checked' : ''} />
                  <span class="is-0c8216f">${d.label}</span>
                </label>
                ${d.id ? html`<button class="aos-btn aos-btn-sm" data-open-doc="${d.id}" title="Open PDF in Reader">PDF</button>` : ''}
              </div>`
              )
              }
          </div>
        </div>

        <!-- 8-Category Academic Phrasebank -->
        <div class="aos-card">
          <div class="aos-card-title"><span>Academic Phrasebank (8 Categories)</span></div>
          <select class="is-ebaf775 aos-select" id="aos-w-phrase-cat">
            ${ACADEMIC_PHRASEBANK.map((c, idx) => html`<option value="${idx}" ${idx === w.selectedPhraseCategory ? 'selected' : ''}>${c.category}</option>`)}
          </select>
          <div class="is-cdc71f5">
            ${phraseCat.phrases
              .map(
                (p) =>
                  html`<button class="is-7b510f2 aos-btn aos-phrase-btn" data-phrase="${p}">+ ${p}</button>`
              )
              }
          </div>
        </div>

        <!-- Track Changes Redline Queue -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Track Changes (${pendingChanges.length} pending)</span>
            <div class="is-74cac98">
              <button class="aos-btn aos-btn-sm" id="aos-tc-accept-all">Accept All</button>
              <button class="aos-btn aos-btn-sm" id="aos-tc-reject-all">Reject All</button>
            </div>
          </div>
          <div class="is-43a1ae0">
            <button class="aos-btn aos-btn-sm" id="aos-tc-rec-ins" title="Mark selected manuscript text as tracked insertion">+ Mark Selection Insert</button>
            <button class="aos-btn aos-btn-sm" id="aos-tc-rec-del" title="Mark selected manuscript text as tracked deletion">− Mark Selection Delete</button>
          </div>
          <div class="is-11770fe">
            ${
              pendingChanges.length === 0
                ? html`<div class="aos-muted">All tracked changes resolved.</div>`
                : pendingChanges
                    .map(
                      (tc) => html`
                  <div class="is-8716be6">
                    <div class="is-82c0773">
                      <strong>${tc.kind === 'insert' ? 'INSERT' : 'DELETE'} • ${tc.author}</strong>
                      <span class="aos-muted">${tc.createdAt}</span>
                    </div>
                    <div class="is-557d84c ${tc.kind === 'insert' ? 'aos-ins' : 'aos-del'}">${tc.text}</div>
                    <div class="is-31a824a">
                      <button class="aos-btn aos-btn-sm" data-tc-act="accept" data-tc-id="${tc.id}">Accept</button>
                      <button class="aos-btn aos-btn-sm" data-tc-act="reject" data-tc-id="${tc.id}">Reject</button>
                    </div>
                  </div>`
                    )
                    
            }
          </div>
        </div>

        <!-- Anchored Margin Comment Threads -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Reviewer Margin Comments (${openComments.length} open)</span>
          </div>
          <div class="is-56a7c5d">
            ${w.marginComments
              .map(
                (mc) => html`
              <div style="border:1px solid rgba(128,128,128,0.24);border-radius:6px;padding:7px 9px;opacity:${mc.resolved ? '0.62' : '1'};">
                <div class="is-f480a3d">
                  <strong>${mc.author}</strong>
                  <button class="aos-btn aos-btn-sm" data-mc-toggle="${mc.id}">${mc.resolved ? 'Reopen' : 'Resolve'}</button>
                </div>
                <div class="is-0f2aa62 aos-muted">&ldquo;${mc.anchorQuote}&rdquo;</div>
                <div class="is-2e00326">${mc.comment}</div>
                ${mc.replies
                  .map(
                    (rp) =>
                      html`<div class="is-c663b05"><strong>${rp.author}:</strong> ${rp.text}</div>`
                  )
                  }
                <div class="is-18c18b3">
                  <input class="is-d3d5258 aos-input" placeholder="Reply to thread…" aria-label="Reply to this comment thread" data-mc-reply-in="${mc.id}" />
                  <button class="aos-btn aos-btn-sm" data-mc-reply-btn="${mc.id}">Reply</button>
                </div>
              </div>`
              )
              }
          </div>
        </div>
      </div>
    </div>
  `);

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
      if (ktexPrev) setHtml(ktexPrev, safeRenderKatex(tex, true));
      saveState(state);
    });
  });
  ktexIn?.addEventListener('input', () => {
    w.katexDraft = ktexIn.value;
    if (ktexPrev) setHtml(ktexPrev, safeRenderKatex(w.katexDraft, true));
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
