// Academic Writer UI.
import { localYmdHm } from './date_local';
import { fitTextareaToLines } from './fit_textarea';
import { triggerBinaryDownload, triggerBlobDownload } from './office_download';
import { buildWriterDocx, citationClustersOf, matchImportedKeys, readDocxFile, type DocxCslOutput } from './office_docx';
import { AmbiguousCitationKeyError, cslStyleChoices, renderKeyClustersWithCsl } from './cite_csl_bridge';
import { cslEngineAvailable } from './csl_render';
import { bindWriter, bindDraftCitations, checkedWriter, citationScope } from './writing_bindings';
import { commentAnchor, commentRange, rebaseComments, type CommentAnchor } from './writing_changes';
import { moveWriterSection, renderWriterBinder } from './office_writer_binder';
import { writerToWord } from './word_transfer';
import { appendWriterMarkdown } from './office_clip_target';
import { editBindings, editCaptures, inputReplacement, portableMarkdown, replaceWriterBody, snapshotWriterBody, textEdit, type Replacement } from './writing_ranges';
import { insertWritingText, watchWritingHistory } from './writing_history';
import { renderRrLetterStudio } from './office_writer_rr';
import { followUntrackedEdit, recordLiveEdit, resolveWriterChange } from './office_writer_track';
import { fmtNum } from './office_math';
import { SAMPLE_MARK_TEXT, saveState } from './office_state';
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

// Editor selections belong to one manuscript only, including while rerendering.
const selections = new WeakMap<OfficeStatsPersistedState['writer'], {
  selection: { start: number; end: number }; pending?: CommentAnchor;
}>();

export function renderWriterSubSuite(
  host: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const isCurrent = () => state.libraryId === ctx.libraryId && ctx.isCurrent();
  if (!isCurrent()) return;
  const w = state.writer;
  const cursor = selections.get(w) ?? { selection: { start: 0, end: 0 } };
  selections.set(w, cursor);
  const pendingCommentAnchor = cursor.pending?.anchorQuote;
  const scope = citationScope(ctx.docs, ctx.libraryId);
  bindWriter(w, scope);
  const checked = () => checkedWriter(w, ctx.docs, ctx.libraryId);
  const { writer: view, issues } = checked();
  const tplMeta = WRITER_TEMPLATES.find((t) => t.id === w.templateId) ?? WRITER_TEMPLATES[0];
  const diag = analyzeAcademicProse(w.bodyMarkdown);
  const renderedPreview = renderRichScholarlyMarkdown(w.bodyMarkdown, w.citationStyle, ctx.docs, w.trackedChanges, w.abstractText, view.captured, view.abstractCaptured);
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
      <button class="aos-btn aos-btn-sm" id="aos-w-apply-tpl" title="Append the template’s section headings after your current manuscript">Append section headings</button></span>
      <span class="is-2772006"><label class="aos-muted" for="aos-w-cstyle">Citation style:</label>
      <select class="aos-select" id="aos-w-cstyle" title="Built-in formatters for these seven styles. They follow each style's main rules but are not a CSL processor; for any .csl style use Publish → CSL bibliography preview.">
        <option value="apa7" ${w.citationStyle === 'apa7' ? 'selected' : ''}>APA 7th</option>
        <option value="amj" ${w.citationStyle === 'amj' ? 'selected' : ''}>Academy of Management</option>
        <option value="chicago" ${w.citationStyle === 'chicago' ? 'selected' : ''}>Chicago Author-Date</option>
        <option value="harvard" ${w.citationStyle === 'harvard' ? 'selected' : ''}>Harvard</option>
        <option value="ieee" ${w.citationStyle === 'ieee' ? 'selected' : ''}>IEEE [1]</option>
        <option value="nature" ${w.citationStyle === 'nature' ? 'selected' : ''}>Nature Superscript</option>
        <option value="biblatex" ${w.citationStyle === 'biblatex' ? 'selected' : ''}>BibLaTeX \\autocite{}</option>
      </select></span>
      ${cslEngineAvailable()
        ? html`<span class="is-2772006"><label class="aos-muted" for="aos-w-docx-style">Word export style:</label>
      <select class="aos-select" id="aos-w-docx-style" title="Citations and references in the exported .docx: the built-in style above, or one of your installed CSL styles (rendered like Create Bibliography)">
        <option value="">Same as citation style</option>
        ${w.docxCslStyle ? html`<option value="${w.docxCslStyle}" selected>${w.docxCslStyle}</option>` : ''}
      </select></span>`
        : ''}
    </div>

    <div class="is-a562f4f aos-toolbar">
      <div class="is-8360799">
        <button class="aos-btn ${w.trackChangesEnabled ? 'aos-btn-primary' : ''}" id="aos-w-toggle-tc">
          Track Changes: ${w.trackChangesEnabled ? 'ON' : 'OFF'} (${pendingChanges.length} pending)
        </button>
        <input class="is-76829b4 aos-input" id="aos-w-author" value="${w.currentAuthor}" title="Reviewer / Co-Author Name" />
        <button class="aos-btn aos-btn-sm" id="aos-w-snap-diff" title="Compare edits against baseline snapshot & record tracked change">Detect Diff vs Snapshot</button>
        <button class="aos-btn aos-btn-sm" id="aos-w-add-comment" title="Comment on the selected text (Ctrl+Alt+M)">+ Margin Comment</button>
      </div>
      <div class="is-a3fa526">
        <span class="aos-muted">Export:</span>
        <button class="aos-btn aos-btn-sm" data-wexp="fodt">LibreOffice .fodt</button>
        <button class="aos-btn aos-btn-sm" data-wexp="docx" title="Word document with your open comments and pending tracked changes">Word .docx</button>
        <button class="aos-btn aos-btn-sm" data-wexp="tex">LaTeX .tex</button>
        <button class="aos-btn aos-btn-sm" data-wexp="typ">Typst .typ</button>
        <button class="aos-btn aos-btn-sm" data-wexp="md">Markdown .md</button>
        <label class="aos-btn aos-btn-sm" title="Add the text of a Word .docx file to the end of this manuscript">Import .docx<input class="is-6b99de8" type="file" id="aos-w-docx-in" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" /></label>
        ${Array.isArray(w.captured) && w.captured.some((span) => span?.imported === 'docx') && w.mode === 'manuscript' && html`<button class="aos-btn aos-btn-sm" id="aos-w-match-docx" title="Select imported @keys to link them to unique library papers">Match selected Word citations</button>`}
        ${ctx.onExportToMainWord ? html`<button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-push-word" title="Copy this manuscript into the Word (.docx) editor tab">Copy to Word editor</button>` : ''}
      </div>
    </div>

    ${issues > 0 && html`<p role="alert">Check ${issues} citation key${issues === 1 ? '' : 's'} before exporting. Unverified keys stay as text. Retype the intended key or insert the paper again.</p>`}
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
    const next = appendWriterMarkdown(w.bodyMarkdown, tplMeta.headings.join('\n\n'));
    const at = w.bodyMarkdown.length;
    // Keep this insertion separate, so rejecting it cannot reject a preceding
    // sentence typed by the same author moments earlier.
    followUntrackedEdit(w.trackedChanges, w.bodyMarkdown, next);
    if (w.trackChangesEnabled) w.trackedChanges.unshift({
      id: uid('tc'), status: 'pending', sectionHeadings: true, kind: 'insert', offset: at,
      text: next.slice(at), beforeContext: w.bodyMarkdown.slice(-40), afterContext: '',
      author: w.currentAuthor, createdAt: localYmdHm(),
    });
    replaceWriterBody(w, next);
    cursor.selection = { start: at, end: at };
    saveState(state);
    ctx.onToast(`Appended ${tplMeta.headings.length} section headings.${w.trackChangesEnabled ? ' Reject the insertion to undo.' : ''}`);
    rerenderAll();
  });

  host.querySelector<HTMLSelectElement>('#aos-w-cstyle')?.addEventListener('change', (ev) => {
    w.citationStyle = (ev.target as HTMLSelectElement).value as CitationStyleId;
    saveState(state);
    rerenderAll();
  });

  const docxStyleSel = host.querySelector<HTMLSelectElement>('#aos-w-docx-style');
  if (docxStyleSel) {
    void cslStyleChoices()
      .then((r) => {
        if (!r) return;
        const opts = [new Option('Same as citation style', '', false, !w.docxCslStyle)];
        for (const c of r.choices) opts.push(new Option(c.title, c.key, false, c.key === w.docxCslStyle));
        docxStyleSel.replaceChildren(...opts);
      })
      .catch((e) => ctx.onToast(`Installed CSL styles could not be read: ${e instanceof Error ? e.message : String(e)}`));
    docxStyleSel.addEventListener('change', () => {
      w.docxCslStyle = docxStyleSel.value || undefined;
      saveState(state);
    });
  }

  host.querySelector<HTMLButtonElement>('#aos-w-toggle-tc')?.addEventListener('click', () => {
    w.trackChangesEnabled = !w.trackChangesEnabled;
    if (w.trackChangesEnabled) snapshotWriterBody(w);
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
          text: nl,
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
          text: ol,
          beforeContext: 'Removed paragraph/sentence',
          author: w.currentAuthor,
          createdAt: nowStr,
          status: 'pending',
        });
        added++;
      }
    }
    snapshotWriterBody(w);
    saveState(state);
    ctx.onToast(added > 0 ? `Recorded ${added} tracked redline change(s).` : 'No paragraph diffs since last baseline snapshot.');
    rerenderAll();
  });

  // Add margin comment: anchor on the selected text (or the line at the cursor) and type it in the composer.
  host.querySelector<HTMLButtonElement>('#aos-w-add-comment')?.addEventListener('click', () => {
    const input = host.querySelector<HTMLTextAreaElement>('#aos-w-body-ta');
    cursor.pending = commentAnchor(w.bodyMarkdown, input?.selectionStart ?? cursor.selection.start, input?.selectionEnd ?? cursor.selection.end);
    if (w.mode !== 'manuscript') w.mode = 'manuscript';
    saveState(state);
    rerenderAll();
    requestAnimationFrame(() => {
      const box = document.querySelector<HTMLTextAreaElement>('#aos-w-mc-new');
      box?.scrollIntoView({ block: 'nearest' });
      box?.focus();
    });
  });

  // Word export: with an installed CSL style when one is chosen (desktop), else the built-in style.
  async function exportDocx(slug: string, isSample: boolean): Promise<void> {
    const snapshot = JSON.stringify(w);
    const { writer: safe, issues } = checked();
    const verified = JSON.stringify([safe.captured, safe.abstractCaptured]);
    let csl: DocxCslOutput | undefined;
    let via = '';
    if (w.docxCslStyle && cslEngineAvailable()) {
      try {
        const clusters = [...citationClustersOf(w.abstractText, safe.abstractCaptured), ...citationClustersOf(w.bodyMarkdown, safe.captured)];
        const r = await renderKeyClustersWithCsl(clusters, ctx.docs, ctx.getExtra ?? (() => null), w.docxCslStyle, true);
        const citations = new Map<string, string>();
        clusters.forEach((c, i) => {
          const t = r.citations[i]?.text.trim();
          if (t) citations.set(c.join(';'), t);
        });
        csl = { citations, entries: r.entries.map((e) => e.text.trim()).filter(Boolean) };
        via = ` in ${r.styleTitle}${r.unknownKeys.length ? ` (${r.unknownKeys.length} citekey${r.unknownKeys.length === 1 ? '' : 's'} not in the library left as written)` : ''}`;
      } catch (e) {
        if (e instanceof AmbiguousCitationKeyError) {
          ctx.onToast(e.message);
          return;
        }
        via = ` with the built-in ${w.citationStyle.toUpperCase()} style, because the CSL style could not render (${e instanceof Error ? e.message : String(e)})`;
      }
    }
    if (!isCurrent()) return;
    if (JSON.stringify(w) !== snapshot) return ctx.onToast('The manuscript changed while formatting. Export the new version again.');
    const current = checked().writer;
    if (JSON.stringify([current.captured, current.abstractCaptured]) !== verified) {
      return ctx.onToast('The sources changed while formatting. Review the keys and export again.');
    }
    const out = buildWriterDocx(safe, ctx.docs, isSample ? SAMPLE_MARK_TEXT : '', csl);
    triggerBinaryDownload(`${slug}.docx`, out.bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const extras = [
      out.comments ? `${out.comments} comment${out.comments === 1 ? '' : 's'}` : '',
      out.insertions + out.deletions ? `${out.insertions + out.deletions} tracked change${out.insertions + out.deletions === 1 ? '' : 's'}` : '',
    ].filter(Boolean).join(' and ');
    ctx.onToast(
      `Exported Word .docx${via}${extras ? ` with ${extras}` : ''}.` +
        (issues ? ' Unverified keys were saved as plain text.' : '') +
        (out.unplaced ? ` ${out.unplaced} comment or change could not be placed unambiguously and remains in Writer only.` : '')
    );
  }

  // Manuscript exporters
  host.querySelectorAll<HTMLButtonElement>('[data-wexp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fmt = btn.dataset.wexp;
      if (!isCurrent()) return;
      const { writer: safe, issues } = checked();
      if (issues) ctx.onToast('Unverified keys will stay as text. Review them before sharing your document.');
      const isSample = state.sampleContent;
      const slug = `${isSample ? 'SAMPLE_' : ''}${w.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 36) || 'manuscript'}`;
      if (fmt === 'fodt') {
        triggerBlobDownload(`${slug}.fodt`, buildWriterFodtXml(safe, ctx.docs), 'application/vnd.oasis.opendocument.text+xml');
        ctx.onToast('Exported LibreOffice Writer Flat OpenDocument (.fodt)');
      } else if (fmt === 'docx') {
        void exportDocx(slug, isSample);
      } else if (fmt === 'tex') {
        triggerBlobDownload(`${slug}.tex`, `${isSample ? `% ${SAMPLE_MARK_TEXT}\n` : ''}${buildWriterLatex(safe, ctx.docs)}`, 'application/x-tex');
        ctx.onToast('Exported journal-formatted LaTeX (.tex)');
      } else if (fmt === 'typ') {
        triggerBlobDownload(`${slug}.typ`, `${isSample ? `// ${SAMPLE_MARK_TEXT}\n` : ''}${buildWriterTypst(safe, ctx.docs)}`, 'text/plain;charset=utf-8');
        ctx.onToast('Exported Typst (.typ) manuscript');
      } else if (fmt === 'md') {
        const mdOut = `${isSample ? `> **${SAMPLE_MARK_TEXT}**\n\n` : ''}# ${w.title}\n\n**${w.authors}**  \n*${w.affiliation}*\n\n## Abstract\n${portableMarkdown(w.abstractText, safe.abstractCaptured)}\n\n**Keywords:** ${w.keywords}\n\n${portableMarkdown(w.bodyMarkdown, safe.captured)}\n`;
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
      if (f.size > 64 * 1024 * 1024) throw new Error('the Word file exceeds 64 MB');
      const imp = await readDocxFile(new Uint8Array(await f.arrayBuffer()));
      if (!isCurrent()) return;
      if (!imp.markdown.trim() && !imp.title) {
        ctx.onToast(`${f.name} has no text paragraphs to import.`);
        return;
      }
      const wasEmpty = !w.bodyMarkdown.trim();
      if (wasEmpty && imp.title) w.title = imp.title;
      const heading = imp.title && !wasEmpty ? `# ${imp.title}\n\n` : '';
      const added = heading + imp.markdown;
      const next = appendWriterMarkdown(w.bodyMarkdown, added);
      const at = w.bodyMarkdown.length;
      const padding = next.length - added.length - at;
      const edit = { start: at, end: at, replacement: next.slice(at) };
      const captured = imp.captured.map((span) => ({ ...span, start: span.start + padding + heading.length }));
      if (heading) captured.unshift({ start: padding + 2, text: imp.title, imported: 'docx' });
      if (w.trackChangesEnabled) recordLiveEdit(w.trackedChanges, w.bodyMarkdown, next, w.currentAuthor, localYmdHm(), () => uid('tc'), w.captured, edit, w.bindings);
      else followUntrackedEdit(w.trackedChanges, w.bodyMarkdown, next, edit);
      replaceWriterBody(w, next, undefined, { edit, captured });
      if (!w.trackChangesEnabled) snapshotWriterBody(w);
      const saved = await saveState(state);
      if (!saved || !isCurrent()) return;
      ctx.onToast(`Imported ${imp.paragraphs} paragraph${imp.paragraphs === 1 ? '' : 's'} from ${f.name}${wasEmpty ? '' : ' at the end of the manuscript'}. Select imported @keys to match them explicitly.`);
      rerenderAll();
    } catch (err) {
      ctx.onToast(`Could not import ${f.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  host.querySelector<HTMLButtonElement>('#aos-w-push-word')?.addEventListener('click', () => {
    if (!ctx.onExportToMainWord || !isCurrent()) return;
    const result = checked();
    if (result.issues) ctx.onToast('Unverified citation keys will stay as text in Word.');
    ctx.onExportToMainWord(writerToWord(result.writer));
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
        <div class="is-4fc8983">
          <div class="is-4e420af aos-badge">${tplMeta.label} • ${w.citationStyle.toUpperCase()}</div>
          <h1 class="is-b675689">${w.title}</h1>
          <div class="is-013b566">${w.subtitle}</div>
          <div class="is-38b958d">${w.authors}</div>
          <div class="aos-muted">${w.affiliation}</div>
        </div>
        <div class="is-c0987a3">
          <strong>Abstract.</strong> ${renderedPreview.abstractHtml}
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
        <div id="aos-w-binder"></div>
        <div class="aos-card">
          <div class="is-2a51d0f">
            <label class="is-4ddcfbe">Manuscript Title<br/>
              <input class="is-2100fad aos-input" id="aos-w-title" value="${w.title}" />
            </label>
            <label>Authors<br/><input class="is-0466783 aos-input" id="aos-w-authors" value="${w.authors}" /></label>
            <label>Affiliation &amp; Grant Note<br/><input class="is-0466783 aos-input" id="aos-w-affil" value="${w.affiliation}" /></label>
            <label class="is-4ddcfbe">Structured Abstract<br/>
              <textarea class="is-fdf3e31 aos-textarea" id="aos-w-abs" aria-label="Structured abstract" rows="2"></textarea>
            </label>
          </div>
          <div class="is-2e00326 aos-muted">${tplMeta.summary}</div>
          <textarea class="aos-ms-editor" id="aos-w-body-ta" aria-label="Manuscript body (Markdown)" spellcheck="true"></textarea>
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
                    ${tc.unplaced && html`<div class="aos-muted">Location changed. Check the manuscript before resolving this edit.</div>`}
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
          <div class="is-7fc479a">
            <div class="aos-muted" id="aos-w-mc-anchor">${pendingCommentAnchor ? html`Commenting on: &ldquo;${pendingCommentAnchor.slice(0, 80)}${pendingCommentAnchor.length > 80 ? '…' : ''}&rdquo;` : 'Select text in the manuscript, then write your comment here.'}</div>
            <textarea class="is-0466783 aos-textarea" id="aos-w-mc-new" rows="2" placeholder="Write a comment…" aria-label="New margin comment"></textarea>
            <div style="display:flex;gap:4px;justify-content:flex-end;">
              <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-mc-post">Add comment</button>
            </div>
          </div>
          <div class="is-56a7c5d">
            ${w.marginComments
              .map(
                (mc) => html`
              <div style="border:1px solid rgba(128,128,128,0.24);border-radius:6px;padding:7px 9px;opacity:${mc.resolved ? '0.62' : '1'};">
                <div class="is-f480a3d">
                  <strong>${mc.author}</strong>
                  <span class="is-74cac98">
                    <button class="aos-btn aos-btn-sm" data-mc-toggle="${mc.id}">${mc.resolved ? 'Reopen' : 'Resolve'}</button>
                    <button class="aos-btn aos-btn-sm" data-mc-del="${mc.id}" aria-label="Delete this comment thread">Delete</button>
                  </span>
                </div>
                <div class="is-0f2aa62 aos-muted">&ldquo;${mc.anchorQuote}&rdquo;</div>
                ${!commentRange(mc, w.bodyMarkdown) && html`<div role="status">This selection changed or is ambiguous. Word export will omit this thread.</div>`}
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
  host.querySelector('#aos-w-match-docx')?.addEventListener('click', async () => {
    if (!bodyTa || !isCurrent()) return;
    const count = matchImportedKeys(w, ctx.docs, bodyTa.selectionStart, bodyTa.selectionEnd, (passage, papers) =>
      window.confirm('This marker may belong to a quotation. Link this citation to the library?\n\n' +
        passage + '\n\n' + papers + '\n\nChoose Cancel to keep the marker as literal text.'));
    if (!count) return ctx.onToast('Select complete, unambiguous citation keys in the imported Word text.');
    bindWriter(w, scope, true);
    if (await saveState(state) && isCurrent()) {
      rerenderAll();
      ctx.onToast(`Matched ${count} imported citation${count === 1 ? '' : 's'}.`);
    }
  });
  /** Replaces the manuscript text, recording tracked changes when Track Changes is on. */
  const applyBody = (next: string, edit?: Replacement, event?: Event) => {
    if (w.trackChangesEnabled) {
      recordLiveEdit(w.trackedChanges, w.bodyMarkdown, next, w.currentAuthor, localYmdHm(), () => uid('tc'), w.captured, edit, w.bindings);
    } else followUntrackedEdit(w.trackedChanges, w.bodyMarkdown, next, edit);
    if (cursor.pending) rebaseComments([cursor.pending], w.bodyMarkdown, next, edit ? [edit] : textEdit(w.bodyMarkdown, next));
    replaceWriterBody(w, next, event, edit && !event ? { edit, captured: [] } : undefined);
    w.bindings = bindDraftCitations(w.bodyMarkdown, w.captured, w.bindings, scope, true);
    saveState(state);
    if (!event) rerenderAll();
  };
  const insertAtCursor = (snippet: string) => {
    if (!bodyTa || !snippet) return;
    const edit = { start: bodyTa.selectionStart, end: bodyTa.selectionEnd, replacement: snippet };
    insertWritingText(bodyTa, { edit, captured: [] });
  };

  const rememberSelection = () => {
    if (bodyTa) cursor.selection = { start: bodyTa.selectionStart, end: bodyTa.selectionEnd };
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
    // Initial newlines are significant to the source spans and are stripped by HTML parsing.
    bodyTa.value = w.bodyMarkdown;
    const history = watchWritingHistory(bodyTa, () => ({
      captured: w.captured, bindings: w.bindings,
      review: structuredClone({ trackedChanges: w.trackedChanges, marginComments: w.marginComments, pending: cursor.pending }),
    }), ctx.onToast);
    bodyTa.addEventListener('input', (event) => {
      const restored = history.restored(event);
      if (restored) {
        if (restored.review) {
          w.trackedChanges = restored.review.trackedChanges;
          w.marginComments = restored.review.marginComments;
          cursor.pending = restored.review.pending;
        } else {
          followUntrackedEdit(w.trackedChanges, w.bodyMarkdown, bodyTa.value);
          rebaseComments(w.marginComments, w.bodyMarkdown, bodyTa.value, textEdit(w.bodyMarkdown, bodyTa.value));
        }
        w.bodyMarkdown = bodyTa.value;
        w.bindings = restored.bindings;
        w.captured = restored.captured;
        saveState(state);
      } else applyBody(bodyTa.value, inputReplacement(w.bodyMarkdown, bodyTa.value, event, w.captured), event);
      rememberSelection();
      refreshBinder?.();
    });
    bodyTa.setSelectionRange(cursor.selection.start, cursor.selection.end);
  }

  // Binder: outline with word counts, jump, and section moves.
  const binderHost = stage.querySelector<HTMLElement>('#aos-w-binder');
  let refreshBinder: (() => void) | undefined;
  if (binderHost) {
    refreshBinder = renderWriterBinder(
      binderHost,
      {
        getBody: () => w.bodyMarkdown, getCaptures: () => w.captured,
        move: (from, to, note) => {
          if (!isCurrent() || !moveWriterSection(w, from, to)) return ctx.onToast('Choose two sibling sections in the same chapter.');
          cursor.pending = undefined;
          saveState(state);
          rerenderAll();
          ctx.onToast(note);
        },
        setBody: (md, note) => {
          applyBody(md);
          ctx.onToast(note);
        },
        jumpTo: (start, end) => {
          if (!bodyTa) return;
          bodyTa.focus();
          bodyTa.setSelectionRange(start, end);
          cursor.selection = { start, end };
          // Scroll the heading into view: measure the text above it with a hidden mirror line count.
          const linesAbove = w.bodyMarkdown.slice(0, start).split('\n').length - 1;
          const lh = parseFloat(getComputedStyle(bodyTa).lineHeight) || 20;
          bodyTa.scrollTop = Math.max(0, linesAbove * lh - lh * 2);
        },
      },
      w.targetWords
    );
  }
  bodyTa?.addEventListener('blur', (event) => {
    // A pointer click moves focus before it fires. Rebuilding the toolbar
    // during that transition swallows Retry, Discard and other commands.
    if (document.getElementById('cs-picker') || (event.relatedTarget instanceof Element &&
      event.relatedTarget.closest('.aos-root button, [data-unsaved-file], .cs-pane, .cs-picker, #aos-w-abs, #aos-w-binder'))) return;
    rerenderAll();
  });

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
    absTa.value = w.abstractText;
    // Grow the abstract box to whole lines of its text (up to 10), so no line is ever cut in half.
    fitTextareaToLines(absTa, 2, 10);
    const history = watchWritingHistory(absTa, () => ({ captured: w.abstractCaptured, bindings: w.abstractBindings }), ctx.onToast);
    absTa.addEventListener('input', (event) => {
      const restored = history.restored(event);
      const bindings = restored ? restored.bindings : editBindings(w.abstractText, absTa.value, w.abstractBindings, event, undefined, w.abstractCaptured);
      w.abstractCaptured = restored ? restored.captured : editCaptures(w.abstractText, absTa.value, w.abstractCaptured, event);
      w.abstractText = absTa.value;
      w.abstractBindings = restored ? bindings : bindDraftCitations(w.abstractText, w.abstractCaptured, bindings, scope, true);
      fitTextareaToLines(absTa, 2, 10);
      saveState(state);
    });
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
    resolveWriterChange(w, tc, decision, citationScope(ctx.docs, ctx.libraryId));
    if (tc.status !== 'pending' && !tc.sectionHeadings) snapshotWriterBody(w);
  };
  const uncertain = 'Could not verify every edit or its citation source. Unresolved changes remain pending for review.';

  stage.querySelectorAll<HTMLButtonElement>('[data-tc-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.tcId;
      const act = btn.dataset.tcAct as 'accept' | 'reject';
      const item = w.trackedChanges.find((c) => c.id === id);
      if (item) {
        applyTcDecision(item, act);
        if (item.status === 'pending') ctx.onToast(uncertain);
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
    ctx.onToast(w.trackedChanges.some((c) => c.status === 'pending') ? uncertain : 'Accepted all pending tracked changes.');
    rerenderAll();
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-reject-all')?.addEventListener('click', () => {
    for (const tc of w.trackedChanges) {
      if (tc.status === 'pending') applyTcDecision(tc, 'reject');
    }
    saveState(state);
    ctx.onToast(w.trackedChanges.some((c) => c.status === 'pending') ? uncertain : 'Rejected and reverted all pending tracked changes.');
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
      offset: w.bodyMarkdown.indexOf(txt, bodyTa.selectionStart),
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
      offset: w.bodyMarkdown.indexOf(txt, bodyTa.selectionStart),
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
    const anchor = cursor.pending ?? commentAnchor(w.bodyMarkdown, cursor.selection.start, cursor.selection.end);
    if (!commentRange(anchor, w.bodyMarkdown)) {
      cursor.pending = undefined;
      ctx.onToast('Select a passage in this manuscript before adding the comment.');
      return;
    }
    w.marginComments.unshift({
      id: uid('mc'),
      ...anchor,
      author: w.currentAuthor,
      comment: text,
      createdAt: localYmdHm(),
      resolved: false,
      replies: [],
    });
    cursor.pending = undefined;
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
