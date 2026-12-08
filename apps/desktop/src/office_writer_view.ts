// Academic Writer markup: the suite shell, the live typeset preview and the writing workbench.

import { fmtNum } from './office_math';
import type { AcademicOfficeStatsCtx, TrackedChangeItem } from './office_types';
import { html, rawHtml, setHtml } from './html_util';
import {
  ACADEMIC_PHRASEBANK,
  KATEX_PALETTE_GROUPS,
  WRITER_TEMPLATES,
  renderSentenceSparklineSvg,
  renderTargetRingSvg,
  safeRenderKatex,
} from './office_writer_core';
import type { MarginCommentThread, WriterState } from './office_types';
import type { ProseDiagnostics, ResolvedBibEntry, WriterTemplateMeta } from './office_writer_core';

/** Renders the Writer shell (mode tabs, template, citation style, tracked-changes and export toolbar) into host. */
export function renderWriterShell({
  addressedRr,
  ctx,
  host,
  pendingChanges,
  w,
}: {
  addressedRr: number;
  ctx: AcademicOfficeStatsCtx;
  host: HTMLElement;
  pendingChanges: TrackedChangeItem[];
  w: WriterState;
}) {
  setHtml(host, html`
    <div class="aos-toolbar">
      <strong>Mode:</strong>
      <button class="aos-btn ${w.mode === 'manuscript' ? 'aos-btn-primary' : ''}" data-wmode="manuscript">Manuscript &amp; Redlines</button>
      <button class="aos-btn ${w.mode === 'rr_letter' ? 'aos-btn-primary' : ''}" data-wmode="rr_letter">R&amp;R Point-by-Point (${addressedRr}/${w.rrRows.length})</button>
      <button class="aos-btn ${w.mode === 'preview' ? 'aos-btn-primary' : ''}" data-wmode="preview">Typeset &amp; Print Preview</button>
      <span style="flex:1"></span>
      <span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;"><label class="aos-muted" for="aos-w-tpl">Journal template:</label>
      <select class="aos-select" id="aos-w-tpl">
        ${WRITER_TEMPLATES.map((t) => html`<option value="${t.id}" ${t.id === w.templateId ? 'selected' : ''}>${t.label}</option>`)}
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
        <input class="aos-input" id="aos-w-author" value="${w.currentAuthor}" style="width:145px;" title="Reviewer / Co-Author Name" />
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
        ${ctx.onExportToMainWord ? html`<button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-push-word" title="Copy this manuscript into the Word (.docx) editor tab">Copy to Word editor</button>` : ''}
      </div>
    </div>

    <div id="aos-w-stage"></div>
  `);
}

/** Renders the main writing workbench (editor, front matter, KaTeX, citations, phrasebank, tracked changes and comments) into stage. */
export function renderWriterWorkbench({
  diag,
  openComments,
  pendingChanges,
  renderedPreview,
  stage,
  tplMeta,
  vaultDocsList,
  w,
}: {
  diag: ProseDiagnostics;
  openComments: MarginCommentThread[];
  pendingChanges: TrackedChangeItem[];
  renderedPreview: { bodyHtml: string; referencesHtml: string; orderedEntries: ResolvedBibEntry[]; };
  stage: HTMLElement;
  tplMeta: WriterTemplateMeta;
  vaultDocsList: { id: string | null; citekey: string; label: string; }[];
  w: WriterState;
}) {
  // --- Sub-view C: Main Scholarly Writer & Diagnostics Workbench ---
  const phraseCat = ACADEMIC_PHRASEBANK[w.selectedPhraseCategory] ?? ACADEMIC_PHRASEBANK[0];

  setHtml(stage, html`
    <div class="aos-grid-2">
      <div>
        <div class="aos-card">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
            <label style="grid-column:1 / -1;">Manuscript Title<br/>
              <input class="aos-input" id="aos-w-title" style="width:100%;font-weight:700;font-size:14px;" value="${w.title}" />
            </label>
            <label>Authors<br/><input class="aos-input" id="aos-w-authors" style="width:100%" value="${w.authors}" /></label>
            <label>Affiliation &amp; Grant Note<br/><input class="aos-input" id="aos-w-affil" style="width:100%" value="${w.affiliation}" /></label>
            <label style="grid-column:1 / -1;">Structured Abstract<br/>
              <textarea class="aos-textarea" id="aos-w-abs" rows="2" style="width:100%;resize:vertical;line-height:1.45;">${w.abstractText}</textarea>
            </label>
          </div>
          <div class="aos-muted" style="margin-bottom:5px;">${tplMeta.summary}</div>
          <textarea class="aos-ms-editor" id="aos-w-body-ta" aria-label="Manuscript body (Markdown)" spellcheck="true">${w.bodyMarkdown}</textarea>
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
                    html`<button class="aos-btn aos-btn-sm" data-ktex="${it.tex}" title="${grp.group}">${it.label}</button>`
                )
                
            )}
          </div>
          <input class="aos-input" id="aos-w-ktex-in" aria-label="LaTeX equation source" style="width:100%;font-family:monospace;margin-bottom:8px;" value="${w.katexDraft}" />
          <div id="aos-w-ktex-prev" style="padding:8px;background:var(--q-surface);border-radius:6px;text-align:center;overflow-x:auto;">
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
              <input type="number" class="aos-input" id="aos-w-target" value="${w.targetWords}" style="width:74px;padding:2px 5px;" /> w
            </label>
          </div>
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">
            ${rawHtml(renderTargetRingSvg(diag.words, w.targetWords))}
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
          ${rawHtml(renderSentenceSparklineSvg(diag.sentenceWordCounts))}
          ${
            diag.passiveSentences.length > 0
              ? html`<div style="margin-top:7px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"><strong>Passive-Voice Highlights:</strong>
                  <ul style="margin:3px 0 0 16px;padding:0;">
                    ${diag.passiveSentences.slice(0, 3).map((raw) => raw.replace(/[*_\x60#>]+/g, '').replace(/\[@[^\]]+\]/g, '').replace(/\s+/g, ' ').trim()).map((s) => html`<li>${s.slice(0, 95)}${s.length > 95 ? '…' : ''}</li>`)}
                  </ul></div>`
              : ''
          }
          ${
            diag.hedgingHits.length > 0
              ? html`<div style="margin-top:7px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"><strong>Weasel / Over-Hedging Detector:</strong>
                  ${diag.hedgingHits.map((h) => html`<div class="aos-muted">• <span class="aos-badge aos-badge-warn">${h.term} ×${h.count}</span> ${h.advice}</div>`)}
                </div>`
              : html`<div class="aos-muted" style="margin-top:6px;">Zero over-hedging or weasel expressions detected.</div>`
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
                (d, idx) => html`
              <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                <label style="display:flex;align-items:center;gap:5px;cursor:pointer;min-width:0;flex:1;" title="${d.label}">
                  <input type="checkbox" class="aos-cite-chk" value="${d.citekey}" ${idx === 0 ? 'checked' : ''} />
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;">${d.label}</span>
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
          <select class="aos-select" id="aos-w-phrase-cat" style="width:100%;margin-bottom:7px;">
            ${ACADEMIC_PHRASEBANK.map((c, idx) => html`<option value="${idx}" ${idx === w.selectedPhraseCategory ? 'selected' : ''}>${c.category}</option>`)}
          </select>
          <div style="display:flex;flex-direction:column;gap:5px;max-height:165px;overflow-y:auto;">
            ${phraseCat.phrases
              .map(
                (p) =>
                  html`<button class="aos-btn aos-phrase-btn" style="text-align:left;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.35;" data-phrase="${p}">+ ${p}</button>`
              )
              }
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
                ? html`<div class="aos-muted">All tracked changes resolved.</div>`
                : pendingChanges
                    .map(
                      (tc) => html`
                  <div style="border:1px solid rgba(128,128,128,0.22);border-radius:5px;padding:6px 8px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                    <div style="display:flex;justify-content:space-between;gap:4px;">
                      <strong>${tc.kind === 'insert' ? 'INSERT' : 'DELETE'} • ${tc.author}</strong>
                      <span class="aos-muted">${tc.createdAt}</span>
                    </div>
                    <div class="${tc.kind === 'insert' ? 'aos-ins' : 'aos-del'}" style="margin:4px 0;">${tc.text}</div>
                    <div style="display:flex;gap:5px;">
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
          <div style="display:flex;flex-direction:column;gap:8px;max-height:240px;overflow-y:auto;">
            ${w.marginComments
              .map(
                (mc) => html`
              <div style="border:1px solid rgba(128,128,128,0.24);border-radius:6px;padding:7px 9px;opacity:${mc.resolved ? '0.62' : '1'};">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                  <strong>${mc.author}</strong>
                  <button class="aos-btn aos-btn-sm" data-mc-toggle="${mc.id}">${mc.resolved ? 'Reopen' : 'Resolve'}</button>
                </div>
                <div class="aos-muted" style="font-style:italic;margin:3px 0;">&ldquo;${mc.anchorQuote}&rdquo;</div>
                <div style="margin-bottom:5px;">${mc.comment}</div>
                ${mc.replies
                  .map(
                    (rp) =>
                      html`<div style="padding-left:8px;border-left:2px solid var(--q-link);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:4px;"><strong>${rp.author}:</strong> ${rp.text}</div>`
                  )
                  }
                <div style="display:flex;gap:4px;margin-top:4px;">
                  <input class="aos-input" style="flex:1;padding:3px 6px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" placeholder="Reply to thread…" aria-label="Reply to this comment thread" data-mc-reply-in="${mc.id}" />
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
}

/** Renders the live typeset and print preview into stage. */
export function renderWriterPreview({
  renderedPreview,
  stage,
  tplMeta,
  w,
}: {
  renderedPreview: { bodyHtml: string; referencesHtml: string; orderedEntries: ResolvedBibEntry[]; };
  stage: HTMLElement;
  tplMeta: WriterTemplateMeta;
  w: WriterState;
}) {
  setHtml(stage, html`
    <div class="aos-paper-preview tpl-${w.templateId}">
      <div style="text-align:center;margin-bottom:20px;">
        <div class="aos-badge" style="margin-bottom:6px;">${tplMeta.label} • ${w.citationStyle.toUpperCase()}</div>
        <h1 style="margin:4px 0 6px;font-size:22px;">${w.title}</h1>
        <div style="font-size:14px;opacity:0.88;">${w.subtitle}</div>
        <div style="margin-top:8px;font-weight:600;">${w.authors}</div>
        <div class="aos-muted">${w.affiliation}</div>
      </div>
      <div style="border:1px solid rgba(128,128,128,0.28);padding:12px 16px;border-radius:6px;margin-bottom:18px;">
        <strong>Abstract.</strong> ${w.abstractText}
        <div style="margin-top:6px;font-size:12px;"><strong>Keywords:</strong> <em>${w.keywords}</em></div>
      </div>
      <div class="aos-paper-columns">
        ${rawHtml(renderedPreview.bodyHtml)}
        <h2 style="margin:20px 0 8px;border-bottom:1px solid rgba(128,128,128,0.25);">References</h2>
        ${rawHtml(renderedPreview.referencesHtml)}
      </div>
    </div>
  `);
}
