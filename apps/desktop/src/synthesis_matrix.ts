// Structured literature synthesis and comparison matrix builder (matrix tab) with export.

import { autoFitTextareas } from './fit_textarea';
import type { DocRecord } from './bridge';
import { activePdfId, pdfPageWarning, pdfSourceAvailable } from './pdf_file_details';
import {
  acceptMatrixBase, discardMatrixDraft, earlierMatrixCells, loadSynthesisMatrixState, saveMatrixCell,
  saveSynthesisMatrixState, unresolvedMatrixCells, writeMatrixCell,
  type MatrixCellData, type MatrixColumnDef, type MatrixResult,
} from './matrix_store';
import { newId } from './new_id';
import { matrixParts } from './matrix_highlights';
import { isChapterSource } from './source_metadata';
import { matrixEditHistory } from './matrix_authorship';
import { openStudioModal } from './ui_modal';
import { icon } from './icons';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { copyTextReporting } from './copy_text';
import { html, setHtml } from './html_util';
import { markHorizontalOverflow } from './scroll_cue';
import { buildColumnFillPrompt, fillColumnFromSources, parseColumnFillReply, type FillSource } from './matrix_column_fill';
import { generateLocalCpuLlmText } from './cpu_lab_model';
import { loadLabState } from './cpu_lab_state';

/** Each paper's own text the custom-column fill may quote: abstract, highlights, boxes, OCR, notes. */
export function fillSourcesForDoc(doc: DocRecord, extra: DocExtraUserMeta): FillSource[] {
  const out: FillSource[] = [];
  if (doc.abstract_text?.trim()) out.push({ text: doc.abstract_text, page: 1, kind: 'abstract' });
  for (const h of extra.highlights ?? []) if (h.text?.trim()) out.push({ text: h.text, page: h.page || 1, kind: `highlight p. ${h.page || 1}` });
  for (const b of extra.boxAnnotations ?? []) {
    const t = `${b.text ?? ''} ${b.extractedText ?? ''}`.trim();
    if (t) out.push({ text: t, page: b.page || 1, kind: `box p. ${b.page || 1}` });
  }
  for (const [pg, data] of Object.entries(extra.ocrPages ?? {})) {
    if (data?.text?.trim()) out.push({ text: data.text, page: Number(pg) || 1, kind: `page ${pg} text` });
  }
  if (extra.comments?.trim()) out.push({ text: extra.comments, page: 1, kind: 'your notes' });
  return out;
}

function sentenceFillCell(col: MatrixColumnDef, doc: DocRecord, extra: DocExtraUserMeta): MatrixCellData {
  const hit = fillColumnFromSources(col.question?.trim() || col.label, fillSourcesForDoc(doc, extra));
  return hit
    ? { value: hit.value, verified: false, autoExtracted: true, sourceQuote: hit.quote, sourcePage: hit.page,
      sourcePdfId: activePdfId(doc), sourceKind: hit.sourceKind, fillMethod: 'sentence-match' }
    : { value: '', verified: false, autoExtracted: true, fillMethod: 'sentence-match' };
}

// ============================================================================
// 1. Deterministic Literature Synthesis & Comparison Matrix Builder
// ============================================================================

export {
  addMatrixSelections, loadSynthesisMatrixState, saveSynthesisMatrixState, setSynthesisCellValue, writeMatrixCell,
  type MatrixColumnDef, type MatrixCellData, type SynthesisMatrixPersistedState,
} from './matrix_store';

function extractDeterministicSlotsForDoc(
  doc: DocRecord,
  extra: DocExtraUserMeta
): Record<string, string> {
  const corpus = [
    doc.abstract_text || '',
    ...(extra.highlights ?? []).map((h) => h.text),
    ...(extra.boxAnnotations ?? []).map((b) => `${b.text} ${b.extractedText ?? ''}`),
  ]
    .join('. ')
    .replace(/\s+/g, ' ')
    .trim();

  const sentences = corpus
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);

  const usedSentences = new Set<string>();
  // Only fill a cell when a sentence actually matches; otherwise leave it empty for the reader to complete.
  const pickByRegex = (rx: RegExp): string => {
    const hit = sentences.find((s) => rx.test(s) && !usedSentences.has(s));
    if (!hit) return '';
    usedSentences.add(hit);
    return hit.slice(0, 220);
  };

  const objective = pickByRegex(/\b(propose|introduce|investigate|aim|examine|evaluate|present|we study|this (paper|article|study))\b/i);

  const methodology = pickByRegex(
    /\b(algorithm|model|framework|method|methodology|approach|design|survey|interview|experiment|regression|simulation|case study)\b/i
  );

  const dataset = pickByRegex(
    /\b(\d[\d,]*\s*(million|thousand|participants|respondents|firms|reviews|logs|papers|articles|datasets|studies|records|interviews|cases)|corpus|benchmark|sample of|data set|dataset)\b/i
  );

  const metric = pickByRegex(
    /\b(\d+(\.\d+)?%|\brmse\b|\brecall\b|\bf1\b|\bauc\b|\bp\s*[<=]|\beffect size\b|\boutperform|\breduc|\bincreas|\bsignificant)\b/i
  );

  const limitations = pickByRegex(/\b(limitation|limited|future work|future research|caveat|assum)\b/i) || extra.comments?.trim() || '';

  const urlMatch = corpus.match(
    /https?:\/\/(github\.com|gitlab\.com|zenodo\.org|huggingface\.co|osf\.io)[^\s)>]+/i
  );
  const artifacts = [
    urlMatch ? urlMatch[0] : '',
    doc.doi ? `doi:${doc.doi}` : '',
    ...doc.tags.slice(0, 3).map((t) => `#${t}`),
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    objective,
    methodology,
    dataset,
    metric,
    limitations,
    artifacts: artifacts || `@${doc.citekey}`,
  };
}

/** The one local-model column fill allowed at a time (survives re-renders of the matrix tab). */
let activeModelFill: { colId: string; ctrl: AbortController } | null = null;



function cellStatusText(cell: MatrixCellData): string {
  if (cell.revisedModelAnswer && cell.value.trim()) {
    return cell.verified ? '✓ Checked by you · Edited model answer' : 'Edited model answer. Verify it before capture.';
  }
  if (cell.entries?.length) {
    const parts = matrixParts(cell);
    if (parts.length === 1) return cellStatusText(parts[0]);
    return cell.verified ? '✓ Checked by you' : 'Some entries need checking';
  }
  if (cell.verified) return cell.fillMethod === 'local-model' ? '✓ Checked by you · Local model answer' : '✓ Checked by you';
  if (!cell.value.trim()) return 'No matching sentence found';
  if (cell.fillMethod === 'local-model') {
    return cell.unverifiedModelAnswer ? '⚠ Local model answer, quote not found in the paper' : 'Local model answer with a quote from the paper, check it';
  }
  if (cell.fillMethod === 'sentence-match') return `Best-matching sentence${cell.sourceKind ? ` (${cell.sourceKind})` : ''}, check it`;
  if (!cell.autoExtracted) return 'Needs checking';
  return 'Suggested by keyword match, check it';
}

function matrixSourceLinks(doc: DocRecord, cell: MatrixCellData) {
  const parts = matrixParts(cell);
  return html`${parts.map((entry, i) => {
    const { sourcePage: page, sourceQuote: quote, sourcePdfId: pdfId, sourceKind: kind } = entry;
    const label = isChapterSource(doc) ? 'Chapter' : 'p.';
    const model = entry.fillMethod === 'local-model';
    const link = typeof quote === 'string' && quote.trim() && typeof page === 'number' && Number.isSafeInteger(page)
      && page > 0 && page <= 10_000_000 && !entry.unverifiedModelAnswer && !/^(abstract|your notes)$/i.test(kind ?? '');
    if (!link && !model) return '';
    return html`<span>
      ${parts.length > 1 && html`<span>Source ${i + 1} · ${model ? 'Local model answer' : kind ?? 'Saved text'} · ${entry.verified ? 'Checked' : 'Needs checking'} </span>`}
      ${link && (pdfSourceAvailable(doc, { page, pdfId })
        ? html`<button class="aug-small-btn" data-sm-src-doc="${doc.id}" data-sm-src-page="${page}" data-sm-src-file="${pdfId}" data-sm-src-quote="${quote}" title="${`Source (${kind ?? 'paper'}): “${quote}”`}">${label} ${page}</button>`
        : html`<span data-sm-src-unavailable>${label} ${page} · ${pdfPageWarning(doc, { page, pdfId }) ?? 'Original PDF unavailable'}</span>`)}
    </span>`;
  })}`;
}

export interface SynthesisMatrixCallbacks {
  libraryId: string;
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  onOpenDoc: (docId: string) => void;
  /** Opens the page and marks the sentence a cell was filled from. */
  onOpenDocAtEvidence?: (docId: string, page: number, quote: string, pdfId?: string) => void;
  onSplitDocBesideMatrix: (docId: string) => void;
  onSendToIronCalc: (title: string, rows: string[][]) => void;
  onInsertIntoWord: (title: string, headers: string[], rows: string[][], citekeys: string[]) => void;
  onToast: (msg: string) => void;
}

export function renderSynthesisMatrixTab(
  container: HTMLElement,
  cb: SynthesisMatrixCallbacks
) {
  const st = loadSynthesisMatrixState(cb.libraryId);
  const earlier = earlierMatrixCells(cb.libraryId, new Set(cb.docs.map((doc) => doc.id)));
  const priorAvailable = () => earlier.filter(({ doc, column }) => {
    const current = st.cells[doc]?.[column.id];
    return !current || current.autoExtracted && !current.verified;
  });
  const editing = new Set<string>();

  function showSaveStatus() {
    const status = container.querySelector<HTMLElement>('[data-sm-save]');
    if (!status || !container.isConnected) return;
    const failed = unresolvedMatrixCells(cb.libraryId);
    setHtml(status, failed.length ? html`<button type="button" class="aug-small-btn" data-sm-review>
      Review unsaved edits (${failed.length})</button>` : html`${editing.size ? 'Saving…' : ''}`);
    status.querySelector('[data-sm-review]')?.addEventListener('click', () => reviewConflict());
  }

  function problem(result: MatrixResult) {
    if (result === 'saved') return;
    cb.onToast(result === 'failed' ? 'Matrix could not save your edit. Keep this window open and retry.'
      : 'Matrix changed in another window. Your edit has not replaced the saved text. Review unsaved edits.');
  }

  function saveCell(doc: string, col: string) {
    const value = st.cells[doc][col];
    const key = JSON.stringify([doc, col]);
    editing.add(key);
    showSaveStatus();
    void saveMatrixCell(st, doc, col).then((result) => {
      if (st.cells[doc]?.[col] === value) {
        editing.delete(key);
        problem(result);
      }
      showSaveStatus();
    });
  }

  function reviewConflict() {
    const draft = unresolvedMatrixCells(cb.libraryId)[0];
    if (!draft) return showSaveStatus();
    const { doc, col, value } = draft;
    const latest = loadSynthesisMatrixState(cb.libraryId);
    const saved = latest.cells[doc]?.[col];
    const column = latest.columns.find((item) => item.id === col);
    openStudioModal({
      id: 'sm-unsaved', title: 'Review unsaved Matrix edit', width: '520px',
      render: (body, dialog) => {
        setHtml(body, html`<p>${cb.docs.find((d) => d.id === doc)?.title} · ${column?.label ?? 'Column removed'}</p>
          <strong>Saved text</strong><p>${saved?.value || 'Empty'}</p>
          <strong>Your edit</strong><p>${value.value || 'Empty'}</p>
          <div class="aug-toolbar-tray">
            ${column && html`<button type="button" class="btn btn-primary" data-sm-retry>Save my edit</button>`}
            <button type="button" class="btn" data-sm-copy>Copy my text</button>
            <button type="button" class="btn" data-sm-discard>Discard my edit</button>
          </div>`);
        const restore = (keep: boolean) => {
          if (!container.isConnected || unresolvedMatrixCells(cb.libraryId)[0] !== draft) return dialog.close();
          acceptMatrixBase(st, doc, col, saved);
          if (!st.cells[doc]) st.cells[doc] = Object.create(null);
          if (keep) {
            st.cells[doc][col] = { ...value };
            saveCell(doc, col);
          } else {
            discardMatrixDraft(cb.libraryId, doc, col);
            if (saved) st.cells[doc][col] = saved;
            else delete st.cells[doc][col];
          }
          dialog.close();
          render();
        };
        body.querySelector('[data-sm-copy]')!.addEventListener('click', () => void copyTextReporting(value.value, 'Copied your Matrix edit.', cb.onToast));
        body.querySelector('[data-sm-retry]')?.addEventListener('click', () => restore(true));
        body.querySelector('[data-sm-discard]')!.addEventListener('click', () => restore(false));
      },
    });
  }

  function reviewEarlier() {
    const items = priorAvailable();
    openStudioModal({
      id: 'sm-earlier', title: 'Review previous Matrix entries', width: '560px',
      render: (body, dialog) => {
        setHtml(body, html`<p>These older entries have no library label. Copy an entry only if its paper belongs here.
          The original stays intact.</p>
          ${items.map(({ doc, column, cell }, i) => html`<section>
            <strong>${cb.docs.find((d) => d.id === doc)?.title} · ${column.label}</strong>
            <p>${cell.value}</p>
            <button type="button" class="btn" data-sm-recover="${i}">Copy this entry</button>
          </section>`)}`);
        body.querySelectorAll<HTMLButtonElement>('[data-sm-recover]').forEach((button) => button.addEventListener('click', async () => {
          const item = items[Number(button.dataset.smRecover)];
          if (!container.isConnected || !priorAvailable().includes(item)) return;
          button.disabled = true;
          const { doc, column, cell } = item;
          if (!st.columns.some((c) => c.id === column.id)) st.columns.push(column);
          st.cells[doc][column.id] = { ...cell, citationLibraryId: cb.libraryId };
          const result = await saveSynthesisMatrixState(st);
          dialog.close();
          problem(result);
          if (container.isConnected) render();
        }));
      },
    });
  }

  const ensurePopulated = (forceOverwrite = false) => {
    for (const d of cb.docs) {
      if (!st.cells[d.id]) st.cells[d.id] = Object.create(null);
      const auto = extractDeterministicSlotsForDoc(d, cb.getExtra(d));
      for (const col of st.columns) {
        const cur = st.cells[d.id][col.id];
        if (!cur || (forceOverwrite && !cur.verified && cur.autoExtracted)) {
          st.cells[d.id][col.id] = col.builtIn
            ? { value: auto[col.id] ?? '', verified: false, autoExtracted: true }
            : sentenceFillCell(col, d, cb.getExtra(d));
        }
      }
    }
    return saveSynthesisMatrixState(st);
  };
  void ensurePopulated(false).then(problem);

  /** The column's fill button as currently drawn (renders replace it while a fill runs). */
  const fillButton = (colId: string): HTMLButtonElement | null =>
    [...container.querySelectorAll<HTMLButtonElement>('[data-sm-llmcol]')].find((b) => b.dataset.smLlmcol === colId) ?? null;

  const fillColumnWithModel = async (colId: string, docs: DocRecord[]): Promise<void> => {
    if (activeModelFill) {
      if (activeModelFill.colId === colId) activeModelFill.ctrl.abort();
      else cb.onToast('A local-model fill is already running in another column; stop it first.');
      return;
    }
    const col = st.columns.find((c) => c.id === colId);
    if (!col) return;
    const conn = loadLabState().connector;
    if (!conn.enabled) {
      cb.onToast('Connect a local model first: CPU AI Lab → Local model connection → "Use the local model".');
      return;
    }
    const targets = docs.filter((d) => !st.cells[d.id]?.[col.id]?.verified);
    if (targets.length === 0) {
      cb.onToast(`Every shown cell in "${col.label}" is checked by you; nothing to fill.`);
      return;
    }
    const ctrl = new AbortController();
    activeModelFill = { colId, ctrl };
    // Re-query each time: typing in the filter, ticking ✓ or adding a column re-renders the matrix.
    const showStep = (label: string, msg: string): void => {
      const b = fillButton(colId);
      if (b) {
        b.textContent = label;
        b.title = 'Stop the local model; cells already filled are kept';
      }
      const progress = container.querySelector<HTMLElement>('#sm-fill-status');
      if (progress) progress.textContent = msg;
    };
    // Leaving the matrix (pane closed) cancels the request that is running, not just the next one.
    const watchLeave = window.setInterval(() => {
      if (!container.isConnected) ctrl.abort();
    }, 1000);
    let answered = 0;
    let notFound = 0;
    let unverified = 0;
    let failed = '';
    try {
      for (let i = 0; i < targets.length; i++) {
        if (!container.isConnected) ctrl.abort();
        if (ctrl.signal.aborted) break;
        const d = targets[i];
        showStep(`Stop (${i + 1} of ${targets.length})`, `Asking ${conn.chatModel} about @${d.citekey} (${i + 1} of ${targets.length})…`);
        const sourcePdfId = activePdfId(d);
        const sources = fillSourcesForDoc(d, cb.getExtra(d));
        if (sources.length === 0) {
          notFound++;
          continue;
        }
        const prompt = buildColumnFillPrompt(col.label, col.question ?? '', sources);
        const out = await generateLocalCpuLlmText(conn, prompt.system, prompt.user, { signal: ctrl.signal });
        if (out.stopped || ctrl.signal.aborted) break;
        if (!out.ok) {
          failed = out.error ?? 'no answer';
          break;
        }
        const parsed = parseColumnFillReply(out.text, sources);
        let cell: MatrixCellData | null = null;
        if (parsed.kind === 'answer') {
          const r = parsed.result;
          cell = { value: r.value, verified: false, autoExtracted: true, sourceQuote: r.quote, sourcePage: r.page, sourcePdfId, sourceKind: r.sourceKind, fillMethod: 'local-model' };
          answered++;
        } else if (parsed.kind === 'unverified') {
          unverified++;
          // Keep a sentence-backed cell rather than replace it with an answer the model could not back up.
          const cur = loadSynthesisMatrixState(cb.libraryId).cells[d.id]?.[col.id];
          if (!cur?.sourceQuote) cell = { value: parsed.answer, verified: false, autoExtracted: true, fillMethod: 'local-model', unverifiedModelAnswer: true };
        } else {
          notFound++;
        }
        if (cell) {
          // Write only this cell into freshly loaded state, so edits made elsewhere meanwhile survive.
          const res = await writeMatrixCell(d.id, col.id, cell, cb.libraryId);
          if (res === 'failed') {
            failed = 'the Matrix cell could not be saved';
            break;
          }
          if (res === 'column-gone') {
            failed = 'the column was removed';
            break;
          }
          if (res === 'checked') continue;
          if (!st.cells[d.id]) st.cells[d.id] = {};
          if (!st.cells[d.id][col.id]?.verified) {
            st.cells[d.id][col.id] = cell;
            acceptMatrixBase(st, d.id, col.id, cell);
          }
        }
      }
    } finally {
      window.clearInterval(watchLeave);
      activeModelFill = null;
    }
    const stopped = ctrl.signal.aborted;
    const summary = `${conn.chatModel} answered ${answered} with a quote found in the paper${unverified ? `, ${unverified} without a quote it could back up` : ''}${notFound ? `, ${notFound} not found` : ''}.${stopped ? ' Stopped.' : ''}${failed ? ` Stopped early: ${failed}.` : ''}`;
    cb.onToast(summary);
    if (!container.isConnected) return;
    render();
    const after = container.querySelector<HTMLElement>('#sm-fill-status');
    if (after) after.textContent = summary;
  };

  const render = () => {
    const activeDocs = cb.docs.filter((d) => {
      if (st.includedDocIds.length > 0 && !st.includedDocIds.includes(d.id)) return false;
      if (st.filterQuery.trim()) {
        const q = st.filterQuery.toLowerCase();
        const rowTxt = Object.values(st.cells[d.id] ?? {})
          .map((c) => c.value)
          .join(' ');
        return `${d.title} ${d.authors_display} ${d.citekey} ${d.tags.join(' ')} ${rowTxt}`
          .toLowerCase()
          .includes(q);
      }
      return true;
    });

    const buildExportGrid = (): { headers: string[]; rows: string[][] } => {
      const headers = ['Paper (@citekey)', 'Year', ...st.columns.map((c) => c.label)];
      const rows = activeDocs.map((d) => [
        `${d.authors_display.split(';')[0]} (@${d.citekey})`,
        String(d.year ?? ''),
        ...st.columns.map((c) => {
          const cell = st.cells[d.id]?.[c.id];
          if (!cell) return '';
          const unsupported = matrixParts(cell).some((part) => !part.verified && (part.unverifiedModelAnswer ||
            (part.fillMethod === 'local-model' && !part.sourceQuote)));
          return unsupported && cell.value ? `${cell.value} [unverified model answer]` : cell.value;
        }),
      ]);
      return { headers, rows };
    };

    setHtml(container, html`
      <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;background:var(--q-verylight);">
        <div class="aug-toolbar-tray" style="justify-content:space-between;gap:8px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-weight:700;font-size:13px;display:inline-flex;align-items:center;gap:6px;">
              ${icon('matrix', 17)} Literature Synthesis &amp; Comparison Matrix
            </span>
            <span role="status" data-sm-save></span>
            ${priorAvailable().length > 0 && html`<button type="button" class="aug-small-btn" data-sm-earlier>Previous entries</button>`}
            <input
              id="sm-filter" aria-label="Filter matrix rows"
              value="${st.filterQuery}"
              placeholder="Filter matrix rows or concepts..."
              style="width:200px;padding:3px 8px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"
            />
            <span id="sm-fill-status" role="status" aria-live="polite" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);"></span>
            <details class="sm-add-col-box">
              <summary class="aug-small-btn" id="sm-add-col">+ Add extraction column</summary>
              <div class="sm-add-col-form" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px;">
                <input id="sm-new-col-label" aria-label="Column name" placeholder="Column name, e.g. Sample country" style="width:190px;padding:3px 8px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);" />
                <input id="sm-new-col-q" aria-label="Question to answer from each paper" placeholder="Question for each paper, e.g. Which country is the sample from?" style="width:320px;padding:3px 8px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);" />
                <button class="aug-small-btn primary" id="sm-new-col-add" title="Adds the column and fills every paper with its best-matching sentence (no AI); you can then ask your local model">Add and fill</button>
              </div>
            </details>
            <button class="aug-small-btn" id="sm-reextract" title="Fill unchecked cells again with sentences from each paper's abstract, excerpt and notes that match the column (keyword rules, no AI)">↻ Refill unchecked cells</button>
          </div>
          <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
            <button class="aug-small-btn primary" id="sm-exp-xlsx">${icon('sheet', 13)} Open in Calc sheet</button>
            <button class="aug-small-btn primary" id="sm-exp-docx">${icon('word', 13)} Insert into Word editor</button>
            <button class="aug-small-btn" id="sm-exp-md">Copy Markdown</button>
            <button class="aug-small-btn" id="sm-exp-tex">Copy LaTeX</button>
            <button class="aug-small-btn" id="sm-exp-typ">Copy Typst</button>
          </div>
        </div>

        <div class="sm-table-scroll" style="flex:1;min-height:0;overflow:auto;padding:12px;">
          <table class="q-synthesis-table">
            <thead>
              <tr>
                <th style="min-width:210px;position:sticky;left:0;z-index:3;background:var(--q-base);">Study &amp; Source Jump (${activeDocs.length})</th>
                ${st.columns
                  .map(
                    (c) => html`
                  <th style="min-width:215px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                      <span title="${c.question ? html`Question: ${c.question}` : c.label}">${c.label}</span>
                      ${
                        !c.builtIn
                          ? html`<span style="display:inline-flex;gap:3px;">
                              <button class="aug-small-btn" data-sm-llmcol="${c.id}" title="${activeModelFill?.colId === c.id ? 'Stop the local model; cells already filled are kept' : 'Ask your local model (CPU AI Lab connection) to answer this column for every unchecked shown cell; answers are kept only with a quote found in the paper'}">${activeModelFill?.colId === c.id ? 'Stop' : 'Ask local model'}</button>
                              <button class="aug-small-btn" data-sm-rmcol="${c.id}" title="Remove custom column" aria-label="Remove column ${c.label}" style="padding:0 4px;">✕</button>
                            </span>`
                          : ''
                      }
                    </div>
                    ${c.question ? html`<div style="font-weight:400;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${c.question}</div>` : ''}
                  </th>`
                  )}
              </tr>
            </thead>
            <tbody>
              ${activeDocs
                .map(
                  (d) => html`
                <tr>
                  <td style="position:sticky;left:0;z-index:2;background:var(--q-surface);vertical-align:top;border-right:2px solid var(--q-veryverydark);">
                    <div style="font-weight:700;font-size:12px;line-height:1.35;color:var(--q-text);">${d.title}</div>
                    <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);margin-top:2px;">${d.authors_display} (${d.year ?? 'n.d.'})</div>
                    <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-family:monospace;color:var(--q-link);margin-top:2px;">@${d.citekey}</div>
                    <div style="display:flex;gap:4px;margin-top:6px;flex-wrap:wrap;">
                      <button class="aug-small-btn" data-sm-open="${d.id}">Open</button>
                      <button class="aug-small-btn primary" data-sm-split="${d.id}" title="Open PDF beside Synthesis Matrix!">Split PDF | Matrix</button>
                    </div>
                  </td>
                  ${st.columns
                    .map((col) => {
                      const cell = st.cells[d.id]?.[col.id] ?? {
                        value: '',
                        verified: false,
                        autoExtracted: false,
                      };
                      return html`
                        <td style="vertical-align:top;padding:6px;">
                          <textarea
                            class="q-matrix-cell-ta"
                            data-sm-doc="${d.id}"
                            data-sm-col="${col.id}"
                            rows="4"
                            placeholder="Enter ${col.label}..." aria-label="${col.label} for this paper"
                          >${cell.value}</textarea>
                          <div class="sm-cell-foot" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 8px;margin-top:3px;">
                            <span data-sm-status="1" style="font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">${cellStatusText(cell)}</span>
                            <span data-sm-sources>${matrixSourceLinks(d, cell)}</span>
                            <button
                              class="aug-small-btn ${cell.verified ? 'primary' : ''}"
                              data-sm-ver-doc="${d.id}"
                              data-sm-ver-col="${col.id}"
                              style="padding:0 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));"
                            >${cell.verified ? '✓ Verified' : 'Verify'}</button>
                          </div>
                        </td>`;
                    })}
                </tr>`
                )}
            </tbody>
          </table>
        </div>
      </div>
    `);

    container.querySelectorAll<HTMLElement>('.sm-table-scroll').forEach(markHorizontalOverflow);
    container.querySelector('[data-sm-earlier]')?.addEventListener('click', reviewEarlier);
    showSaveStatus();
    container.querySelector<HTMLInputElement>('#sm-filter')?.addEventListener('input', (e) => {
      if ((e as InputEvent).isComposing) return;
      const src = e.target as HTMLInputElement;
      const selStart = src.selectionStart ?? src.value.length;
      const selEnd = src.selectionEnd ?? src.value.length;
      st.filterQuery = src.value;
      void saveSynthesisMatrixState(st).then(problem);
      render();
      const inp = container.querySelector<HTMLInputElement>('#sm-filter');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(selStart, selEnd);
      }
    });

    const addColumn = async (): Promise<void> => {
      const label = container.querySelector<HTMLInputElement>('#sm-new-col-label')?.value.trim() ?? '';
      const question = container.querySelector<HTMLInputElement>('#sm-new-col-q')?.value.trim() ?? '';
      if (!label && !question) {
        cb.onToast('Type a column name or a question first.');
        container.querySelector<HTMLInputElement>('#sm-new-col-label')?.focus();
        return;
      }
      const col: MatrixColumnDef = { id: newId('col'), label: label || question.slice(0, 40), builtIn: false, question: question || undefined };
      st.columns.push(col);
      let filled = 0;
      for (const d of cb.docs) {
        if (!st.cells[d.id]) st.cells[d.id] = {};
        const cell = sentenceFillCell(col, d, cb.getExtra(d));
        st.cells[d.id][col.id] = cell;
        if (cell.value) filled++;
      }
      const result = await saveSynthesisMatrixState(st);
      if (result !== 'saved') return problem(result);
      if (!container.isConnected) return;
      cb.onToast(
        `Added "${col.label}". ${filled} of ${cb.docs.length} papers have a matching sentence${filled < cb.docs.length ? '; the others are left empty for you' : ''}. Check each cell before you rely on it.`
      );
      render();
    };
    container.querySelector('#sm-new-col-add')?.addEventListener('click', addColumn);
    ['#sm-new-col-label', '#sm-new-col-q'].forEach((sel) =>
      container.querySelector<HTMLInputElement>(sel)?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') addColumn();
      })
    );
    container.querySelectorAll<HTMLElement>('[data-sm-sources]').forEach((links) =>
      links.addEventListener('click', (event) => {
        const b = (event.target as Element).closest<HTMLButtonElement>('[data-sm-src-doc]');
        if (!b) return;
        const docId = b.dataset.smSrcDoc!;
        const page = Number(b.dataset.smSrcPage) || 1;
        const quote = b.dataset.smSrcQuote ?? '';
        if (cb.onOpenDocAtEvidence) cb.onOpenDocAtEvidence(docId, page, quote, b.dataset.smSrcFile || undefined);
        else cb.onOpenDoc(docId);
      })
    );
    container.querySelectorAll<HTMLButtonElement>('[data-sm-llmcol]').forEach((b) =>
      b.addEventListener('click', () => void fillColumnWithModel(b.dataset.smLlmcol!, activeDocs))
    );

    container.querySelectorAll<HTMLButtonElement>('[data-sm-rmcol]').forEach((b) =>
      b.addEventListener('click', () => {
        st.columns = st.columns.filter((c) => c.id !== b.dataset.smRmcol);
        void saveSynthesisMatrixState(st).then(problem);
        render();
      })
    );

    container.querySelector('#sm-reextract')?.addEventListener('click', async () => {
      const result = await ensurePopulated(true);
      if (result !== 'saved') return problem(result);
      if (!container.isConnected) return;
      cb.onToast('Re-extracted unverified synthesis slots across library');
      render();
    });

    // Cells show whole lines of their text (4 to 8), never a line cut in half.
    autoFitTextareas(container, '.q-matrix-cell-ta', 4, 8);
    container.querySelectorAll<HTMLTextAreaElement>('.q-matrix-cell-ta').forEach((ta) => {
      const dId = ta.dataset.smDoc!;
      const cId = ta.dataset.smCol!;
      let edit: ReturnType<typeof matrixEditHistory> | undefined;
      const record = (inputType: string, composing = false) => {
        edit ??= matrixEditHistory(cb.libraryId);
        const previous = st.cells[dId][cId];
        const updated = edit(previous, ta.value, inputType, composing);
        if (previous === updated) return;
        st.cells[dId][cId] = updated;
        saveCell(dId, cId);
        const links = ta.parentElement?.querySelector<HTMLElement>('[data-sm-sources]');
        const doc = cb.docs.find((d) => d.id === dId);
        if (links && doc) setHtml(links, matrixSourceLinks(doc, updated));
        const statusSpan = ta.parentElement?.querySelector<HTMLElement>('[data-sm-status]');
        if (statusSpan) statusSpan.textContent = cellStatusText(updated);
        const verBtn = ta.parentElement?.querySelector<HTMLButtonElement>('[data-sm-ver-doc]');
        if (verBtn) {
          verBtn.textContent = updated.verified ? '✓ Verified' : 'Verify';
          verBtn.classList.toggle('primary', updated.verified);
        }
      };
      ta.addEventListener('input', (event) => record((event as InputEvent).inputType, (event as InputEvent).isComposing));
      ta.addEventListener('compositionend', () => record('insertCompositionText'));
    });

    container.querySelectorAll<HTMLButtonElement>('[data-sm-ver-doc]').forEach((b) =>
      b.addEventListener('click', () => {
        const dId = b.dataset.smVerDoc!;
        const cId = b.dataset.smVerCol!;
        if (!st.cells[dId]) st.cells[dId] = {};
        const prev = st.cells[dId][cId] ?? { value: '', verified: false, autoExtracted: true };
        const verified = !prev.verified;
        st.cells[dId][cId] = { ...prev, verified,
          ...(Array.isArray(prev.entries) && { entries: prev.entries.map((entry) => ({ ...entry, verified })) }),
          ...(Array.isArray(prev.contributors) && { contributors: prev.contributors.map((member) => ({ ...member, verified })) }),
        };
        saveCell(dId, cId);
        render();
      })
    );

    container.querySelectorAll<HTMLButtonElement>('[data-sm-open]').forEach((b) =>
      b.addEventListener('click', () => cb.onOpenDoc(b.dataset.smOpen!))
    );
    container.querySelectorAll<HTMLButtonElement>('[data-sm-split]').forEach((b) =>
      b.addEventListener('click', () => cb.onSplitDocBesideMatrix(b.dataset.smSplit!))
    );

    // 5-Format Exporters!
    container.querySelector('#sm-exp-xlsx')?.addEventListener('click', () => {
      const { headers, rows } = buildExportGrid();
      cb.onSendToIronCalc(st.title, [headers, ...rows]);
    });
    container.querySelector('#sm-exp-docx')?.addEventListener('click', () => {
      const { headers, rows } = buildExportGrid();
      cb.onInsertIntoWord(
        st.title,
        headers,
        rows,
        activeDocs.map((d) => d.citekey)
      );
    });
    container.querySelector('#sm-exp-md')?.addEventListener('click', () => {
      const { headers, rows } = buildExportGrid();
      const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\n+/g, ' ');
      const md = [
        `## ${st.title}`,
        `| ${headers.map(esc).join(' | ')} |`,
        `| ${headers.map(() => '---').join(' | ')} |`,
        ...rows.map((r) => `| ${r.map(esc).join(' | ')} |`),
      ].join('\n');
      void copyTextReporting(md, `Copied Markdown Synthesis Table (${rows.length} studies) to clipboard`, cb.onToast);
    });
    container.querySelector('#sm-exp-tex')?.addEventListener('click', () => {
      const { headers, rows } = buildExportGrid();
      const esc = (s: string) => s.replace(/[&%$#_{}]/g, '\\$&').replace(/\n+/g, ' ');
      const colSpec = headers.map(() => 'X').join(' ');
      const tex = [
        `\\begin{tabularx}{\\textwidth}{${colSpec}}`,
        `\\toprule`,
        `${headers.map(esc).join(' & ')} \\\\`,
        `\\midrule`,
        ...rows.map((r) => `${r.map(esc).join(' & ')} \\\\`),
        `\\bottomrule`,
        `\\end{tabularx}`,
      ].join('\n');
      void copyTextReporting(tex, 'Copied LaTeX tabularx table to clipboard', cb.onToast);
    });
    container.querySelector('#sm-exp-typ')?.addEventListener('click', () => {
      const { headers, rows } = buildExportGrid();
      const esc = (s: string) => `[${s.replace(/[\[\]]/g, '').replace(/\n+/g, ' ')}]`;
      const typ = [
        `#table(`,
        `  columns: ${headers.length},`,
        `  ${headers.map((h) => `[*${h.replace(/[\[\]]/g, '')}*]`).join(', ')},`,
        ...rows.map((r) => `  ${r.map(esc).join(', ')},`),
        `)`,
      ].join('\n');
      void copyTextReporting(typ, 'Copied Typst #table(...) source to clipboard', cb.onToast);
    });
  };

  render();
}
