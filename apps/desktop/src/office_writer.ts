// Academic Writer UI.
import { localYmdHm } from './date_local';
import { fitTextareaToLines } from './fit_textarea';
import { triggerBinaryDownload, triggerBlobDownload } from './office_download';
import { buildWriterDocx, readDocxFile } from './office_docx';
import { renderWriterBinder } from './office_writer_binder';
import { renderRrLetterStudio } from './office_writer_rr';
import { recordLiveEdit, resolveLiveChange } from './office_writer_track';
import { fmtNum } from './office_math';
import { SAMPLE_MARK_TEXT, isSampleContent, saveState } from './office_state';
import type {
  AcademicOfficeStatsCtx,
  CitationStyleId,
  OfficeStatsPersistedState,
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

/** Text the next margin comment is anchored on, captured when "+ Margin Comment" is pressed. */
let pendingCommentAnchor = '';
/** Last selection in the manuscript editor, kept across re-renders so comments can anchor on it. */
let lastEditorSelection = { start: 0, end: 0 };

function anchorFromSelection(body: string, ta: HTMLTextAreaElement | null): string {
  const start = ta ? ta.selectionStart : lastEditorSelection.start;
  const end = ta ? ta.selectionEnd : lastEditorSelection.end;
  if (end > start) return body.slice(start, end).trim().slice(0, 200);
  // No selection: anchor on the line at the cursor.
  const ls = body.lastIndexOf('\n', start - 1) + 1;
  const le = body.indexOf('\n', start);
  return body.slice(ls, le < 0 ? body.length : le).replace(/^#+\s*/, '').trim().slice(0, 200);
}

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
      <span style="flex:1"></span>
      <span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;"><label class="aos-muted" for="aos-w-tpl">Journal template:</label>
      <select class="aos-select" id="aos-w-tpl">
        ${WRITER_TEMPLATES.map((t) => html`<option value="${t.id}" ${t.id === w.templateId ? 'selected' : ''}>${t.label}</option>`)}
      </select>
      <button class="aos-btn aos-btn-sm" id="aos-w-apply-tpl" title="Insert the template's section headings">Load Scaffold</button></span>
      <span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;"><label class="aos-muted" for="aos-w-cstyle">Citation style:</label>
      <select class="aos-select" id="aos-w-cstyle" title="Built-in formatters for these seven styles. They follow each style's main rules but are not a CSL processor; for any .csl style use Publish → CSL bibliography preview.">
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
        <button class="aos-btn aos-btn-sm" id="aos-w-add-comment" title="Comment on the selected text (Ctrl+Alt+M)">+ Margin Comment</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center;">
        <span class="aos-muted">Export:</span>
        <button class="aos-btn aos-btn-sm" data-wexp="fodt">LibreOffice .fodt</button>
        <button class="aos-btn aos-btn-sm" data-wexp="docx" title="Word document with your open comments and pending tracked changes">Word .docx</button>
        <button class="aos-btn aos-btn-sm" data-wexp="tex">LaTeX .tex</button>
        <button class="aos-btn aos-btn-sm" data-wexp="typ">Typst .typ</button>
        <button class="aos-btn aos-btn-sm" data-wexp="md">Markdown .md</button>
        <label class="aos-btn aos-btn-sm" title="Add the text of a Word .docx file to the end of this manuscript">Import .docx<input type="file" id="aos-w-docx-in" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" style="display:none;" /></label>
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

  // Add margin comment: anchor on the selected text (or the line at the cursor) and type it in the composer.
  host.querySelector<HTMLButtonElement>('#aos-w-add-comment')?.addEventListener('click', () => {
    pendingCommentAnchor = anchorFromSelection(w.bodyMarkdown, host.querySelector<HTMLTextAreaElement>('#aos-w-body-ta'));
    if (w.mode !== 'manuscript') w.mode = 'manuscript';
    saveState(state);
    rerenderAll();
    requestAnimationFrame(() => {
      const box = document.querySelector<HTMLTextAreaElement>('#aos-w-mc-new');
      box?.scrollIntoView({ block: 'nearest' });
      box?.focus();
    });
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
      } else if (fmt === 'docx') {
        const out = buildWriterDocx(w, ctx.docs, isSample ? SAMPLE_MARK_TEXT : '');
        triggerBinaryDownload(`${slug}.docx`, out.bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        const extras = [
          out.comments ? `${out.comments} comment${out.comments === 1 ? '' : 's'}` : '',
          out.insertions + out.deletions ? `${out.insertions + out.deletions} tracked change${out.insertions + out.deletions === 1 ? '' : 's'}` : '',
        ].filter(Boolean).join(' and ');
        ctx.onToast(
          `Exported Word .docx${extras ? ` with ${extras}` : ''}.` +
            (out.unplaced ? ` ${out.unplaced} comment or change no longer matches the text, so it is attached to the title or left out.` : '')
        );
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

  host.querySelector<HTMLInputElement>('#aos-w-docx-in')?.addEventListener('change', async (ev) => {
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const imp = await readDocxFile(new Uint8Array(await f.arrayBuffer()));
      if (!imp.markdown.trim() && !imp.title) {
        ctx.onToast(`${f.name} has no text paragraphs to import.`);
        return;
      }
      const wasEmpty = !w.bodyMarkdown.trim();
      if (wasEmpty && imp.title) w.title = imp.title;
      const added = imp.title && !wasEmpty ? `# ${imp.title}\n\n${imp.markdown}` : imp.markdown;
      const next = wasEmpty ? added : `${w.bodyMarkdown.replace(/\s*$/, '')}\n\n${added}\n`;
      if (w.trackChangesEnabled) recordLiveEdit(w.trackedChanges, w.bodyMarkdown, next, w.currentAuthor, localYmdHm(), () => uid('tc'));
      w.bodyMarkdown = next;
      if (!w.trackChangesEnabled) w.baselineSnapshot = next;
      saveState(state);
      ctx.onToast(`Imported ${imp.paragraphs} paragraph${imp.paragraphs === 1 ? '' : 's'} from ${f.name}${wasEmpty ? '' : ' at the end of the manuscript'}.`);
      rerenderAll();
    } catch (err) {
      ctx.onToast(`Could not import ${f.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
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
    renderRrLetterStudio(stage, state, ctx, rerenderAll);
    return;
  }

  // --- Sub-view B: Live Typeset & Print Preview ---
  if (w.mode === 'preview') {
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
    return;
  }

  // --- Sub-view C: Main Scholarly Writer & Diagnostics Workbench ---
  const phraseCat = ACADEMIC_PHRASEBANK[w.selectedPhraseCategory] ?? ACADEMIC_PHRASEBANK[0];

  setHtml(stage, html`
    <div class="aos-grid-2">
      <div>
        <div id="aos-w-binder"></div>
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
          <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px;">
            <div class="aos-muted" id="aos-w-mc-anchor">${pendingCommentAnchor ? html`Commenting on: &ldquo;${pendingCommentAnchor.slice(0, 80)}${pendingCommentAnchor.length > 80 ? '…' : ''}&rdquo;` : 'Select text in the manuscript, then write your comment here.'}</div>
            <textarea class="aos-textarea" id="aos-w-mc-new" rows="2" style="width:100%;" placeholder="Write a comment…" aria-label="New margin comment"></textarea>
            <div style="display:flex;gap:4px;justify-content:flex-end;">
              <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-mc-post">Add comment</button>
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;max-height:240px;overflow-y:auto;">
            ${w.marginComments
              .map(
                (mc) => html`
              <div style="border:1px solid rgba(128,128,128,0.24);border-radius:6px;padding:7px 9px;opacity:${mc.resolved ? '0.62' : '1'};">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                  <strong>${mc.author}</strong>
                  <span style="display:flex;gap:4px;">
                    <button class="aos-btn aos-btn-sm" data-mc-toggle="${mc.id}">${mc.resolved ? 'Reopen' : 'Resolve'}</button>
                    <button class="aos-btn aos-btn-sm" data-mc-del="${mc.id}" aria-label="Delete this comment thread">Delete</button>
                  </span>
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

  // Wire manuscript inputs
  const bodyTa = stage.querySelector<HTMLTextAreaElement>('#aos-w-body-ta');
  /** Replaces the manuscript text, recording tracked changes when Track Changes is on. */
  const setBody = (next: string) => {
    if (w.trackChangesEnabled) {
      recordLiveEdit(w.trackedChanges, w.bodyMarkdown, next, w.currentAuthor, localYmdHm(), () => uid('tc'));
    }
    w.bodyMarkdown = next;
    saveState(state);
    rerenderAll();
  };
  const insertAtCursor = (snippet: string) => {
    const start = bodyTa ? bodyTa.selectionStart : w.bodyMarkdown.length;
    const end = bodyTa ? bodyTa.selectionEnd : start;
    lastEditorSelection = { start: start + snippet.length, end: start + snippet.length };
    setBody(w.bodyMarkdown.slice(0, start) + snippet + w.bodyMarkdown.slice(end));
  };

  bodyTa?.addEventListener('input', () => {
    if (w.trackChangesEnabled) {
      recordLiveEdit(w.trackedChanges, w.bodyMarkdown, bodyTa.value, w.currentAuthor, localYmdHm(), () => uid('tc'));
    }
    w.bodyMarkdown = bodyTa.value;
    saveState(state);
  });
  const rememberSelection = () => {
    if (bodyTa) lastEditorSelection = { start: bodyTa.selectionStart, end: bodyTa.selectionEnd };
  };
  bodyTa?.addEventListener('select', rememberSelection);
  bodyTa?.addEventListener('keyup', rememberSelection);
  bodyTa?.addEventListener('mouseup', rememberSelection);
  bodyTa?.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'm') {
      e.preventDefault();
      rememberSelection();
      host.querySelector<HTMLButtonElement>('#aos-w-add-comment')?.click();
    }
  });
  if (bodyTa) {
    bodyTa.setSelectionRange(lastEditorSelection.start, lastEditorSelection.end);
  }

  // Binder: outline with word counts, jump, and section moves.
  const binderHost = stage.querySelector<HTMLElement>('#aos-w-binder');
  if (binderHost) {
    renderWriterBinder(
      binderHost,
      {
        getBody: () => w.bodyMarkdown,
        setBody: (md, note) => {
          setBody(md);
          ctx.onToast(note);
        },
        jumpTo: (start, end) => {
          if (!bodyTa) return;
          bodyTa.focus();
          bodyTa.setSelectionRange(start, end);
          lastEditorSelection = { start, end };
          // Scroll the heading into view: measure the text above it with a hidden mirror line count.
          const linesAbove = w.bodyMarkdown.slice(0, start).split('\n').length - 1;
          const lh = parseFloat(getComputedStyle(bodyTa).lineHeight) || 20;
          bodyTa.scrollTop = Math.max(0, linesAbove * lh - lh * 2);
        },
      },
      w.targetWords
    );
  }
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
    if (tc.live) {
      w.bodyMarkdown = resolveLiveChange(w.trackedChanges, tc, decision, w.bodyMarkdown);
      w.baselineSnapshot = w.bodyMarkdown;
      return;
    }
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

  // New margin comment from the composer.
  const postComment = () => {
    const box = stage.querySelector<HTMLTextAreaElement>('#aos-w-mc-new');
    const text = box?.value.trim() ?? '';
    if (!text) {
      ctx.onToast('Write the comment first.');
      box?.focus();
      return;
    }
    const anchor = pendingCommentAnchor || anchorFromSelection(w.bodyMarkdown, null);
    w.marginComments.unshift({
      id: uid('mc'),
      anchorQuote: anchor.slice(0, 200) || w.title.slice(0, 80),
      author: w.currentAuthor,
      comment: text,
      createdAt: localYmdHm(),
      resolved: false,
      replies: [],
    });
    pendingCommentAnchor = '';
    saveState(state);
    ctx.onToast('Added the comment.');
    rerenderAll();
  };
  stage.querySelector<HTMLButtonElement>('#aos-w-mc-post')?.addEventListener('click', postComment);
  stage.querySelector<HTMLTextAreaElement>('#aos-w-mc-new')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      postComment();
    }
  });
  stage.querySelectorAll<HTMLButtonElement>('[data-mc-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = w.marginComments.findIndex((m) => m.id === btn.dataset.mcDel);
      if (i < 0) return;
      const [removed] = w.marginComments.splice(i, 1);
      saveState(state);
      rerenderAll();
      ctx.onToast(`Deleted the comment by ${removed.author}.`);
    });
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
