// Structured literature synthesis and comparison matrix builder (matrix tab) with export.

import { autoFitTextareas } from './fit_textarea';
import type { DocRecord } from './bridge';
import { icon } from './icons';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { copyTextReporting } from './copy_text';
import { asRecord, loadLocalJson, saveLocalJson } from './local_store';
import { escapeHtml } from './html_util';
import { markHorizontalOverflow } from './scroll_cue';

// ============================================================================
// 1. Deterministic Literature Synthesis & Comparison Matrix Builder
// ============================================================================

export interface MatrixColumnDef {
  id: string;
  label: string;
  builtIn: boolean;
}

export interface MatrixCellData {
  value: string;
  verified: boolean;
  autoExtracted: boolean;
}

export interface SynthesisMatrixPersistedState {
  title: string;
  includedDocIds: string[]; // empty means all library docs
  columns: MatrixColumnDef[];
  cells: Record<string, Record<string, MatrixCellData>>; // docId -> colId -> cell
  filterQuery: string;
}

const MATRIX_STORAGE_KEY = 'folio_synthesis_matrix_v7';

const DEFAULT_MATRIX_COLUMNS: MatrixColumnDef[] = [
  { id: 'objective', label: 'Objective / Research Question', builtIn: true },
  { id: 'methodology', label: 'Methodology & Model', builtIn: true },
  { id: 'dataset', label: 'Dataset / Sample', builtIn: true },
  { id: 'metric', label: 'Key Metric & Finding', builtIn: true },
  { id: 'limitations', label: 'Limitations / Scope', builtIn: true },
  { id: 'artifacts', label: 'Code / Artifacts / Tags', builtIn: true },
];

export function loadSynthesisMatrixState(): SynthesisMatrixPersistedState {
  const def: SynthesisMatrixPersistedState = {
    title: 'Literature Synthesis & Evidence Matrix',
    includedDocIds: [],
    columns: [...DEFAULT_MATRIX_COLUMNS],
    cells: {},
    filterQuery: '',
  };
  return loadLocalJson(
    MATRIX_STORAGE_KEY,
    'synthesis matrix',
    (v) => {
      const parsed = asRecord(v) as Partial<SynthesisMatrixPersistedState> | null;
      if (!parsed) return null;
      return {
        ...def,
        ...parsed,
        columns:
          Array.isArray(parsed.columns) && parsed.columns.length > 0
            ? parsed.columns
            : [...DEFAULT_MATRIX_COLUMNS],
        cells: parsed.cells ?? {},
        includedDocIds: Array.isArray(parsed.includedDocIds) ? parsed.includedDocIds : [],
      };
    },
    () => def
  );
}

export function saveSynthesisMatrixState(st: SynthesisMatrixPersistedState) {
  saveLocalJson(MATRIX_STORAGE_KEY, st, 'the synthesis matrix');
}

export function setSynthesisCellValue(
  docId: string,
  colId: string,
  text: string,
  verified = true
) {
  const clean = text.trim();
  if (!clean) return;
  const st = loadSynthesisMatrixState();
  if (!st.cells[docId]) st.cells[docId] = {};
  const existing = st.cells[docId][colId];
  const nextVal =
    existing && existing.verified && !existing.autoExtracted && existing.value.trim() && !existing.value.includes(clean)
      ? `${existing.value.trim()}\n• ${clean}`
      : clean;
  st.cells[docId][colId] = {
    value: nextVal,
    verified,
    autoExtracted: false,
  };
  saveSynthesisMatrixState(st);
}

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

export interface SynthesisMatrixCallbacks {
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  onOpenDoc: (docId: string) => void;
  onSplitDocBesideMatrix: (docId: string) => void;
  onSendToIronCalc: (title: string, rows: string[][]) => void;
  onInsertIntoWord: (title: string, headers: string[], rows: string[][], citekeys: string[]) => void;
  onToast: (msg: string) => void;
}

export function renderSynthesisMatrixTab(
  container: HTMLElement,
  cb: SynthesisMatrixCallbacks
) {
  const st = loadSynthesisMatrixState();

  const ensurePopulated = (forceOverwrite = false) => {
    for (const d of cb.docs) {
      if (!st.cells[d.id]) st.cells[d.id] = {};
      const auto = extractDeterministicSlotsForDoc(d, cb.getExtra(d));
      for (const col of st.columns) {
        const cur = st.cells[d.id][col.id];
        if (!cur || (forceOverwrite && !cur.verified)) {
          st.cells[d.id][col.id] = {
            value: auto[col.id] ?? '',
            verified: false,
            autoExtracted: true,
          };
        }
      }
    }
    saveSynthesisMatrixState(st);
  };
  ensurePopulated(false);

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
        ...st.columns.map((c) => st.cells[d.id]?.[c.id]?.value ?? ''),
      ]);
      return { headers, rows };
    };

    container.innerHTML = `
      <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;background:var(--q-verylight);">
        <div class="aug-toolbar-tray" style="justify-content:space-between;gap:8px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-weight:700;font-size:13px;display:inline-flex;align-items:center;gap:6px;">
              ${icon('matrix', 17)} Literature Synthesis &amp; Comparison Matrix
            </span>
            <input
              id="sm-filter" aria-label="Filter matrix rows"
              value="${escapeHtml(st.filterQuery)}"
              placeholder="Filter matrix rows or concepts..."
              style="width:200px;padding:3px 8px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"
            />
            <button class="aug-small-btn" id="sm-add-col">+ Add Custom Column (e.g. Theory / PICO)</button>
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
                    (c) => `
                  <th style="min-width:215px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                      <span>${escapeHtml(c.label)}</span>
                      ${
                        !c.builtIn
                          ? `<button aria-label="Remove custom column" class="aug-small-btn" data-sm-rmcol="${escapeHtml(c.id)}" title="Remove custom column" style="padding:0 4px;">✕</button>`
                          : ''
                      }
                    </div>
                  </th>`
                  )
                  .join('')}
              </tr>
            </thead>
            <tbody>
              ${activeDocs
                .map(
                  (d) => `
                <tr>
                  <td style="position:sticky;left:0;z-index:2;background:var(--q-surface);vertical-align:top;border-right:2px solid var(--q-veryverydark);">
                    <div style="font-weight:700;font-size:12px;line-height:1.35;color:var(--q-text);">${escapeHtml(d.title)}</div>
                    <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);margin-top:2px;">${escapeHtml(d.authors_display)} (${d.year ?? 'n.d.'})</div>
                    <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-family:monospace;color:var(--q-link);margin-top:2px;">@${escapeHtml(d.citekey)}</div>
                    <div style="display:flex;gap:4px;margin-top:6px;flex-wrap:wrap;">
                      <button class="aug-small-btn" data-sm-open="${escapeHtml(d.id)}">Open</button>
                      <button class="aug-small-btn primary" data-sm-split="${escapeHtml(d.id)}" title="Open PDF beside Synthesis Matrix!">Split PDF | Matrix</button>
                    </div>
                  </td>
                  ${st.columns
                    .map((col) => {
                      const cell = st.cells[d.id]?.[col.id] ?? {
                        value: '',
                        verified: false,
                        autoExtracted: false,
                      };
                      return `
                        <td style="vertical-align:top;padding:6px;">
                          <textarea
                            class="q-matrix-cell-ta"
                            data-sm-doc="${escapeHtml(d.id)}"
                            data-sm-col="${escapeHtml(col.id)}"
                            rows="4"
                            placeholder="Enter ${escapeHtml(col.label)}..." aria-label="${escapeHtml(col.label)} for this paper"
                          >${escapeHtml(cell.value)}</textarea>
                          <div class="sm-cell-foot" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 8px;margin-top:3px;">
                            <span data-sm-status="1" style="font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">${cell.verified ? '✓ Checked by you' : cell.value.trim() ? 'Suggested by keyword match, check it' : 'No matching sentence found'}</span>
                            <button
                              class="aug-small-btn ${cell.verified ? 'primary' : ''}"
                              data-sm-ver-doc="${escapeHtml(d.id)}"
                              data-sm-ver-col="${escapeHtml(col.id)}"
                              style="padding:0 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));"
                            >${cell.verified ? '✓ Verified' : 'Verify'}</button>
                          </div>
                        </td>`;
                    })
                    .join('')}
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    container.querySelectorAll<HTMLElement>('.sm-table-scroll').forEach(markHorizontalOverflow);
    container.querySelector<HTMLInputElement>('#sm-filter')?.addEventListener('input', (e) => {
      if ((e as InputEvent).isComposing) return;
      const src = e.target as HTMLInputElement;
      const selStart = src.selectionStart ?? src.value.length;
      const selEnd = src.selectionEnd ?? src.value.length;
      st.filterQuery = src.value;
      saveSynthesisMatrixState(st);
      render();
      const inp = container.querySelector<HTMLInputElement>('#sm-filter');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(selStart, selEnd);
      }
    });

    container.querySelector('#sm-add-col')?.addEventListener('click', () => {
      const name = window.prompt('Custom comparison column header (e.g., Theoretical Lens, PICO Intervention, Sample Country):', 'Theoretical Lens');
      if (!name || !name.trim()) return;
      const id = `col_${Date.now()}`;
      st.columns.push({ id, label: name.trim(), builtIn: false });
      saveSynthesisMatrixState(st);
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-sm-rmcol]').forEach((b) =>
      b.addEventListener('click', () => {
        st.columns = st.columns.filter((c) => c.id !== b.dataset.smRmcol);
        saveSynthesisMatrixState(st);
        render();
      })
    );

    container.querySelector('#sm-reextract')?.addEventListener('click', () => {
      ensurePopulated(true);
      cb.onToast('Re-extracted unverified synthesis slots across library');
      render();
    });

    // Cells show whole lines of their text (4 to 8), never a line cut in half.
    autoFitTextareas(container, '.q-matrix-cell-ta', 4, 8);
    container.querySelectorAll<HTMLTextAreaElement>('.q-matrix-cell-ta').forEach((ta) =>
      ta.addEventListener('input', () => {
        const dId = ta.dataset.smDoc!;
        const cId = ta.dataset.smCol!;
        if (!st.cells[dId]) st.cells[dId] = {};
        st.cells[dId][cId] = {
          value: ta.value,
          verified: true,
          autoExtracted: false,
        };
        saveSynthesisMatrixState(st);
        const statusSpan = ta.parentElement?.querySelector<HTMLElement>('[data-sm-status]');
        if (statusSpan) statusSpan.textContent = '✓ Checked by you';
        const verBtn = ta.parentElement?.querySelector<HTMLButtonElement>('[data-sm-ver-doc]');
        if (verBtn) {
          verBtn.textContent = '✓ Verified';
          verBtn.classList.add('primary');
        }
      })
    );

    container.querySelectorAll<HTMLButtonElement>('[data-sm-ver-doc]').forEach((b) =>
      b.addEventListener('click', () => {
        const dId = b.dataset.smVerDoc!;
        const cId = b.dataset.smVerCol!;
        if (!st.cells[dId]) st.cells[dId] = {};
        const prev = st.cells[dId][cId] ?? { value: '', verified: false, autoExtracted: true };
        st.cells[dId][cId] = { ...prev, verified: !prev.verified };
        saveSynthesisMatrixState(st);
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
