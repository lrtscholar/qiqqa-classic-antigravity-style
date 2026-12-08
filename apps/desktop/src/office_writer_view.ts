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
}
