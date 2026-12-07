// v0.7.0 Creative Scholarly Research Power Suite (100% CPU-Local, MIT/Apache-2.0):
// 1. Structured Literature Synthesis & Comparison Matrix Builder (`matrix` tab — 5-format export!)
// 2. Questions–Claims–Evidence (QCE) Discourse & CiTO Citation-Intent Ledger (`discourse` tab!)
// 3. JabRef 6-Style Deterministic Bibliography Integrity Linter & 1-Click Fixer (`openBibtexLinterModal`)
// 4. Smart "What Should I Read Next?" Explainable Priority Scorer (`computeSmartReadingQueue`)

import type { DocRecord } from './bridge';
import { icon } from './icons';
import type { DocExtraUserMeta } from './qiqqa_widgets';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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
  try {
    const raw = localStorage.getItem(MATRIX_STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<SynthesisMatrixPersistedState>;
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
  } catch {
    return def;
  }
}

export function saveSynthesisMatrixState(st: SynthesisMatrixPersistedState) {
  try {
    localStorage.setItem(MATRIX_STORAGE_KEY, JSON.stringify(st));
  } catch {
    // ignore
  }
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
  const pickByRegex = (rx: RegExp, fallbackIdx: number, defaultText: string): string => {
    const hit = sentences.find((s) => rx.test(s) && !usedSentences.has(s));
    if (hit) {
      usedSentences.add(hit);
      return hit.slice(0, 220);
    }
    const fb = fallbackIdx >= 0 ? sentences[fallbackIdx] : undefined;
    if (fb && !usedSentences.has(fb)) {
      usedSentences.add(fb);
      return fb.slice(0, 200);
    }
    return defaultText;
  };

  const objective = pickByRegex(
    /\b(propose|introduce|investigate|aim|examine|evaluate|present|optimize|boost|visualize|recover)\b/i,
    0,
    doc.title
  );

  const methodology = pickByRegex(
    /\b(algorithm|model|framework|using|via|method|active learning|stochastic|projection|network|svm|slip-box|three-component|mask)\b/i,
    1,
    doc.auto_tags.length > 0
      ? `Approach centered on ${doc.auto_tags.slice(0, 3).join(', ')}`
      : `${doc.venue || 'Empirical / Theoretical'} methodology`
  );

  const dataset = pickByRegex(
    /\b(\d[\d,]*\s*(million|k|participants|reviews|logs|papers|datasets|studies|cards|columns)|corpus|benchmark|simulation|collection)\b/i,
    2,
    `${doc.page_or_spine_cnt} pp (${doc.doc_kind.toUpperCase()}) · ${doc.venue || 'Scholarly corpus'}`
  );

  const metric = pickByRegex(
    /\b(\d+(\.\d+)?%|\brmse\b|\brecall\b|\bf1\b|\bauc\b|\bspeedup\b|\bretention\b|\boutperform|\breduc|\bgain|\bsignificant)\b/i,
    sentences.length - 1,
    extra.highlights?.[0]?.text?.slice(0, 180) ||
      `Stage: ${doc.reading_stage} · Rating: ${doc.rating}/5`
  );

  const limitations = pickByRegex(
    /\b(limitation|however|future work|restrict|constraint|offline|cpu|trade-off|assumption|hardcopy)\b/i,
    -1,
    extra.comments?.trim() || 'Local CPU / domain-specific scope; verify external generalizability.'
  );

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
            <button class="aug-small-btn" id="sm-reextract" title="Re-run deterministic CPU slot extractor on unverified cells">↻ Auto-Extract Unverified</button>
          </div>
          <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
            <button class="aug-small-btn primary" id="sm-exp-xlsx">${icon('sheet', 13)} Open in Calc sheet</button>
            <button class="aug-small-btn primary" id="sm-exp-docx">${icon('word', 13)} Insert into Word editor</button>
            <button class="aug-small-btn" id="sm-exp-md">Copy Markdown</button>
            <button class="aug-small-btn" id="sm-exp-tex">Copy LaTeX</button>
            <button class="aug-small-btn" id="sm-exp-typ">Copy Typst</button>
          </div>
        </div>

        <div style="flex:1;min-height:0;overflow:auto;padding:12px;">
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
                          ? `<button class="aug-small-btn" data-sm-rmcol="${escapeHtml(c.id)}" title="Remove custom column" style="padding:0 4px;">✕</button>`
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
                          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:3px;">
                            <span data-sm-status="1" style="font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">${cell.verified ? '✓ Verified by researcher' : '⚙ Auto-extracted'}</span>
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
        if (statusSpan) statusSpan.textContent = '✓ Verified by researcher';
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
      navigator.clipboard?.writeText(md).catch(() => {});
      cb.onToast(`Copied Markdown Synthesis Table (${rows.length} studies) to clipboard`);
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
      navigator.clipboard?.writeText(tex).catch(() => {});
      cb.onToast('Copied LaTeX tabularx table to clipboard');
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
      navigator.clipboard?.writeText(typ).catch(() => {});
      cb.onToast('Copied Typst #table(...) source to clipboard');
    });
  };

  render();
}

// ============================================================================
// 2. Questions–Claims–Evidence (QCE) Discourse & CiTO Citation-Intent Ledger
// ============================================================================

export type CitationIntentKind =
  | 'Supports'
  | 'Contrasts'
  | 'Extends'
  | 'UsesMethod'
  | 'UsesData'
  | 'Critiques';

export const CITO_URI_BY_INTENT: Record<CitationIntentKind, string> = {
  Supports: 'http://purl.org/spar/cito/supports',
  Contrasts: 'http://purl.org/spar/cito/disagreesWith',
  Extends: 'http://purl.org/spar/cito/extends',
  UsesMethod: 'http://purl.org/spar/cito/usesMethodIn',
  UsesData: 'http://purl.org/spar/cito/usesDataFrom',
  Critiques: 'http://purl.org/spar/cito/critiques',
};

export interface DiscourseEvidenceItem {
  id: string;
  docId: string;
  citekey: string;
  pageOrLoc: string;
  quote: string;
  intent: CitationIntentKind;
}

export interface DiscourseClaimItem {
  id: string;
  questionText: string;
  claimText: string;
  evidence: DiscourseEvidenceItem[];
}

const DISCOURSE_STORAGE_KEY = 'folio_discourse_qce_v7';

export function loadDiscourseClaims(docs: DocRecord[]): DiscourseClaimItem[] {
  try {
    const raw = localStorage.getItem(DISCOURSE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DiscourseClaimItem[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  const fsrs = docs.find((d) => d.id === 'doc-fsrs') ?? docs[0];
  const elas = docs.find((d) => d.id === 'doc-asreview') ?? docs[1] ?? docs[0];
  return [
    {
      id: 'clm-1',
      questionText: 'RQ1: How do adaptive memory models compare against static spaced-repetition intervals?',
      claimText:
        'Three-component memory scheduling (Difficulty, Stability, Retrievability) reduces review workload by 20–30% at equal 90% target retention compared to SM-2.',
      evidence: fsrs
        ? [
            {
              id: 'ev-1',
              docId: fsrs.id,
              citekey: fsrs.citekey,
              pageOrLoc: 'p.1',
              quote:
                'Empirically across 200 million review logs, FSRS reduces RMSE by 21-34% relative to SM-2 while cutting daily review volume by up to 28%.',
              intent: 'Supports',
            },
          ]
        : [],
    },
    {
      id: 'clm-2',
      questionText: 'RQ2: Can lightweight CPU classifiers replace cloud LLMs for systematic literature screening?',
      claimText:
        'TF-IDF + Linear SVM active learning achieves high recall locally with sub-millisecond re-ranking latency and full reproducibility.',
      evidence: elas
        ? [
            {
              id: 'ev-2',
              docId: elas.id,
              citekey: elas.citekey,
              pageOrLoc: 'p.2',
              quote:
                'Active learning pipelines prioritize relevant abstracts transparently on local CPU hardware without external API lock-in.',
              intent: 'UsesMethod',
            },
          ]
        : [],
    },
  ];
}

export function saveDiscourseClaims(claims: DiscourseClaimItem[]) {
  try {
    localStorage.setItem(DISCOURSE_STORAGE_KEY, JSON.stringify(claims));
  } catch {
    // ignore
  }
}

export function renderDiscourseLedgerTab(
  container: HTMLElement,
  opts: {
    docs: DocRecord[];
    getExtra: (d: DocRecord) => DocExtraUserMeta;
    onOpenDoc: (docId: string) => void;
    onSendOutlineToWord: (markdownOutline: string, citekeys: string[]) => void;
    onToast: (msg: string) => void;
  }
) {
  const claims = loadDiscourseClaims(opts.docs);

  const intentBadgeStyle = (intent: CitationIntentKind): string => {
    const isDark = document.documentElement.getAttribute('data-color-scheme') === 'dark';
    switch (intent) {
      case 'Supports':
        return isDark
          ? 'background:#14532d;color:#bbf7d0;border-color:#22c55e;'
          : 'background:#dcfce7;color:#166534;border-color:#86efac;';
      case 'Contrasts':
      case 'Critiques':
        return isDark
          ? 'background:#7f1d1d;color:#fecaca;border-color:#f87171;'
          : 'background:#fee2e2;color:#991b1b;border-color:#fca5a5;';
      case 'Extends':
        return isDark
          ? 'background:#1e3a8a;color:#bfdbfe;border-color:#60a5fa;'
          : 'background:#dbeafe;color:#1e40af;border-color:#93c5fd;';
      case 'UsesMethod':
      case 'UsesData':
        return isDark
          ? 'background:#78350f;color:#fde68a;border-color:#fbbf24;'
          : 'background:#fef3c7;color:#92400e;border-color:#fcd34d;';
    }
  };

  const render = () => {
    const isDark = document.documentElement.getAttribute('data-color-scheme') === 'dark';
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;background:var(--q-verylight);">
        <div class="aug-toolbar-tray" style="justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-weight:700;font-size:13px;display:inline-flex;align-items:center;gap:6px;">
              ${icon('discourse', 17)} Discourse QCE &amp; CiTO Citation-Intent Ledger
            </span>
            <button class="aug-small-btn primary" id="dl-add-claim">+ New Question / Claim</button>
            ${
              claims.length > 0
                ? `<select id="dl-harvest-target" title="Target Claim for Harvested Highlights" style="max-width:210px;padding:2px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11px * var(--q-fs, 1)));">
                    ${claims
                      .map(
                        (c, i) =>
                          `<option value="${escapeHtml(c.id)}">Claim ${i + 1}: ${escapeHtml(c.claimText.slice(0, 32))}...</option>`
                      )
                      .join('')}
                  </select>`
                : ''
            }
            <button class="aug-small-btn" id="dl-harvest-hl">✦ Harvest Paper Highlights</button>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="aug-small-btn primary" id="dl-send-word">${icon('word', 13)} Send Argument Outline to Word (.docx)</button>
            <button class="aug-small-btn" id="dl-copy-jsonld">Copy CiTO JSON-LD</button>
          </div>
        </div>

        <div style="flex:1;overflow-y:auto;padding:14px 18px;display:flex;flex-direction:column;gap:14px;">
          ${claims
            .map((clm) => {
              const supCnt = clm.evidence.filter((e) => e.intent === 'Supports' || e.intent === 'Extends').length;
              const conCnt = clm.evidence.filter((e) => e.intent === 'Contrasts' || e.intent === 'Critiques').length;
              const statusBadge =
                conCnt > 0 && supCnt > 0
                  ? `<span class="q-semantic-pill" style="${isDark ? 'background:#78350f;color:#fde68a;' : 'background:#fef3c7;color:#92400e;'}">⚡ Contested (${supCnt} Support · ${conCnt} Contrast)</span>`
                  : supCnt >= 1
                    ? `<span class="q-semantic-pill" style="${isDark ? 'background:#14532d;color:#bbf7d0;' : 'background:#dcfce7;color:#166534;'}">✓ Consensus (${supCnt} Supporting)</span>`
                    : `<span class="q-semantic-pill" style="background:var(--q-light);color:var(--q-muted);">Needs Evidence</span>`;

              return `
                <div style="background:var(--q-surface);border:1px solid var(--q-veryverydark);border-radius:6px;padding:12px 14px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                    <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;color:var(--q-link);text-transform:uppercase;">${escapeHtml(clm.questionText)}</span>
                    <div style="display:flex;align-items:center;gap:6px;">
                      ${statusBadge}
                      <button class="aug-small-btn" data-dl-del-clm="${escapeHtml(clm.id)}" title="Delete Claim">✕</button>
                    </div>
                  </div>
                  <div style="font-weight:700;font-size:14px;line-height:1.4;margin-bottom:10px;color:var(--q-text);">
                    Claim: ${escapeHtml(clm.claimText)}
                  </div>

                  <div style="display:flex;flex-direction:column;gap:7px;margin-bottom:10px;">
                    ${clm.evidence
                      .map(
                        (ev) => `
                      <div style="padding:8px 10px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
                        <div style="flex:1;">
                          <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;flex-wrap:wrap;">
                            <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;padding:1px 6px;border-radius:999px;border:1px solid;${intentBadgeStyle(ev.intent)}">cito:${escapeHtml(ev.intent)}</span>
                            <button class="q-hyperlink" data-dl-open="${escapeHtml(ev.docId)}" style="font-weight:700;">@${escapeHtml(ev.citekey)} (${escapeHtml(ev.pageOrLoc)})</button>
                          </div>
                          <div style="font-size:12px;font-style:italic;color:var(--q-text);">"${escapeHtml(ev.quote)}"</div>
                        </div>
                        <button class="aug-small-btn" data-dl-del-ev="${escapeHtml(clm.id)}::${escapeHtml(ev.id)}">✕</button>
                      </div>`
                      )
                      .join('')}
                  </div>

                  <!-- Inline Add Evidence Row -->
                  <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding-top:8px;border-top:1px dashed var(--q-verydark);">
                    <select data-dl-ev-doc="${escapeHtml(clm.id)}" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11px * var(--q-fs, 1)));">
                      ${opts.docs
                        .map(
                          (d) =>
                            `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 34))}</option>`
                        )
                        .join('')}
                    </select>
                    <select data-dl-ev-intent="${escapeHtml(clm.id)}" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11px * var(--q-fs, 1)));">
                      ${(['Supports', 'Contrasts', 'Extends', 'UsesMethod', 'UsesData', 'Critiques'] as CitationIntentKind[])
                        .map((k) => `<option value="${k}">${k}</option>`)
                        .join('')}
                    </select>
                    <input data-dl-ev-loc="${escapeHtml(clm.id)}" value="p.1" title="Page or Section Locator" style="width:62px;padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" />
                    <input data-dl-ev-quote="${escapeHtml(clm.id)}" placeholder="Grounded verbatim quote or finding..." style="flex:1;min-width:190px;padding:4px 7px;border:1px solid var(--q-veryverydark);border-radius:3px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" />
                    <button class="aug-small-btn primary" data-dl-add-ev="${escapeHtml(clm.id)}">+ Link Evidence</button>
                  </div>
                </div>`;
            })
            .join('')}
        </div>
      </div>
    `;

    container.querySelector('#dl-add-claim')?.addEventListener('click', () => {
      const rq = window.prompt('Research Question (RQ):', 'RQ3: What factors govern multi-column document reading comprehension?') || '';
      if (!rq.trim()) return;
      const clm = window.prompt('Testable Claim / Hypothesis:', 'Side-by-side reference splitting reduces context-switching latency during technical reading.') || '';
      if (!clm.trim()) return;
      claims.unshift({
        id: `clm-${Date.now()}`,
        questionText: rq.trim(),
        claimText: clm.trim(),
        evidence: [],
      });
      saveDiscourseClaims(claims);
      render();
    });

    container.querySelector('#dl-harvest-hl')?.addEventListener('click', () => {
      if (claims.length === 0) return;
      let added = 0;
      const targetId = container.querySelector<HTMLSelectElement>('#dl-harvest-target')?.value;
      const target = claims.find((c) => c.id === targetId) ?? claims[0];
      for (const d of opts.docs) {
        const ex = opts.getExtra(d);
        for (const hl of ex.highlights ?? []) {
          if (!target.evidence.some((e) => e.quote === hl.text)) {
            target.evidence.push({
              id: `ev-${Date.now()}-${added}`,
              docId: d.id,
              citekey: d.citekey,
              pageOrLoc: `p.${hl.page}`,
              quote: hl.text.slice(0, 220),
              intent: hl.semanticLabel?.toLowerCase().includes('critique') ? 'Contrasts' : 'Supports',
            });
            added++;
          }
        }
      }
      saveDiscourseClaims(claims);
      opts.onToast(added > 0 ? `Harvested ${added} highlighted passage(s) into Discourse Ledger` : 'All current highlights are already linked');
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-dl-del-clm]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = claims.findIndex((c) => c.id === b.dataset.dlDelClm);
        if (idx >= 0) claims.splice(idx, 1);
        saveDiscourseClaims(claims);
        render();
      })
    );

    container.querySelectorAll<HTMLButtonElement>('[data-dl-del-ev]').forEach((b) =>
      b.addEventListener('click', () => {
        const [cid, eid] = b.dataset.dlDelEv!.split('::');
        const clm = claims.find((c) => c.id === cid);
        if (clm) {
          clm.evidence = clm.evidence.filter((e) => e.id !== eid);
          saveDiscourseClaims(claims);
          render();
        }
      })
    );

    container.querySelectorAll<HTMLButtonElement>('[data-dl-add-ev]').forEach((b) =>
      b.addEventListener('click', () => {
        const cid = b.dataset.dlAddEv!;
        const clm = claims.find((c) => c.id === cid);
        if (!clm) return;
        const docId = (container.querySelector(`[data-dl-ev-doc="${cid}"]`) as HTMLSelectElement).value;
        const intent = (container.querySelector(`[data-dl-ev-intent="${cid}"]`) as HTMLSelectElement)
          .value as CitationIntentKind;
        const locVal =
          (container.querySelector(`[data-dl-ev-loc="${cid}"]`) as HTMLInputElement | null)?.value.trim() || 'p.1';
        const quote = (container.querySelector(`[data-dl-ev-quote="${cid}"]`) as HTMLInputElement).value.trim();
        const doc = opts.docs.find((d) => d.id === docId);
        if (!doc || !quote) return;
        clm.evidence.push({
          id: `ev-${Date.now()}`,
          docId: doc.id,
          citekey: doc.citekey,
          pageOrLoc: locVal,
          quote,
          intent,
        });
        saveDiscourseClaims(claims);
        render();
      })
    );

    container.querySelectorAll<HTMLButtonElement>('[data-dl-open]').forEach((b) =>
      b.addEventListener('click', () => opts.onOpenDoc(b.dataset.dlOpen!))
    );

    container.querySelector('#dl-send-word')?.addEventListener('click', () => {
      const cks = new Set<string>();
      const md = claims
        .map((c) => {
          const evLines = c.evidence
            .map((e) => {
              cks.add(e.citekey);
              return `- [${e.intent}] "${e.quote}" (${e.pageOrLoc}) [@${e.citekey}]`;
            })
            .join('\n');
          return `### ${c.questionText}\n**Claim:** ${c.claimText}\n${evLines}`;
        })
        .join('\n\n');
      opts.onSendOutlineToWord(md, Array.from(cks));
    });

    container.querySelector('#dl-copy-jsonld')?.addEventListener('click', () => {
      const graph = claims.flatMap((c) =>
        c.evidence.map((e) => ({
          '@type': 'ScholarlyCitation',
          claim: c.claimText,
          citationIntent: CITO_URI_BY_INTENT[e.intent],
          citedWork: `@${e.citekey}`,
          locator: e.pageOrLoc,
          verbatimQuote: e.quote,
        }))
      );
      navigator.clipboard?.writeText(JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2)).catch(() => {});
      opts.onToast('Copied CiTO-compatible JSON-LD citation intent graph to clipboard');
    });
  };

  render();
}

// ============================================================================
// 3. JabRef 6-Style Deterministic Bibliography Integrity Linter Modal
// ============================================================================

export interface DocBibLintFinding {
  docId: string;
  citekey: string;
  docTitle: string;
  code: string;
  message: string;
  canAutoFix: boolean;
  applyFix?: () => void;
}

export function scanLibraryBibtexIssues(
  docs: DocRecord[],
  getExtra: (d: DocRecord) => DocExtraUserMeta
): DocBibLintFinding[] {
  const findings: DocBibLintFinding[] = [];
  const keyCounts = new Map<string, number>();
  for (const d of docs) {
    const k = (d.citekey || '').trim().toLowerCase();
    if (k) keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
  }

  for (const d of docs) {
    const ex = getExtra(d);
    if (!d.doi || !d.doi.trim()) {
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'missing_doi',
        message: 'Missing canonical DOI — click Sniff to resolve via Crossref.',
        canAutoFix: false,
      });
    } else if (/^https?:\/\//i.test(d.doi.trim())) {
      const clean = d.doi
        .trim()
        .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'doi_url_prefix',
        message: `DOI contains URL prefix ("${d.doi}") → normalize to "${clean}"`,
        canAutoFix: true,
        applyFix: () => {
          d.doi = clean;
        },
      });
    }

    if (ex.pages && /^\d+\s*[-–]\s*\d+$/.test(ex.pages.trim()) && !ex.pages.includes('--')) {
      const fixedPages = ex.pages.trim().replace(/\s*[-–]\s*/, '--');
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'single_hyphen_pages',
        message: `Page range "${ex.pages}" uses single hyphen → convert to BibTeX "${fixedPages}"`,
        canAutoFix: true,
        applyFix: () => {
          ex.pages = fixedPages;
        },
      });
    }

    const hasBracedOverride = (ex.customBibFields ?? []).some(
      (f) => f.key === 'title_braced' && f.value.includes('{')
    );
    if (!d.title.includes('{') && !hasBracedOverride && /\b[A-Z]{2,}[0-9A-Z]*\b/.test(d.title)) {
      const braced = d.title.replace(/\b([A-Z]{2,}[0-9A-Z]*)\b/g, '{$1}');
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'unprotected_acronyms',
        message: 'Uppercase acronym(s) in title may lowercase in BibTeX without {Braces} protection.',
        canAutoFix: true,
        applyFix: () => {
          ex.rawBibtexOverride = undefined;
          // Store protected title inside customBibFields so UI display stays clean while BibTeX export is protected!
          ex.customBibFields = ex.customBibFields ?? [];
          const existingIdx = ex.customBibFields.findIndex((f) => f.key === 'title_braced');
          if (existingIdx >= 0) ex.customBibFields[existingIdx].value = braced;
          else ex.customBibFields.push({ key: 'title_braced', value: braced });
        },
      });
    }

    const k = (d.citekey || '').trim().toLowerCase();
    if (k && (keyCounts.get(k) ?? 0) > 1) {
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'duplicate_citekey',
        message: `Duplicate BibTeX key "@${d.citekey}" — disambiguate suffix.`,
        canAutoFix: true,
        applyFix: () => {
          d.citekey = `${d.citekey}b`;
        },
      });
    }

    if (/arxiv|preprint/i.test(d.venue || '')) {
      findings.push({
        docId: d.id,
        citekey: d.citekey,
        docTitle: d.title,
        code: 'preprint_upgrade',
        message: 'Preprint venue detected — check Crossref Sniffer for published journal upgrade.',
        canAutoFix: false,
      });
    }
  }
  return findings;
}

export function openBibtexLinterModal(opts: {
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  onMutateAll: () => void;
  onOpenSniffer: (doc: DocRecord) => void;
  onToast: (msg: string) => void;
}) {
  document.getElementById('qiqqa-bib-linter-modal')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-bib-linter-modal';
  wrap.className = 'qiqqa-modal-backdrop';

  const closeModal = () => {
    window.removeEventListener('keydown', onEsc, true);
    wrap.remove();
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    }
  };
  window.addEventListener('keydown', onEsc, true);

  const renderModal = () => {
    const findings = scanLibraryBibtexIssues(opts.docs, opts.getExtra);
    const fixable = findings.filter((f) => f.canAutoFix && f.applyFix);

    wrap.innerHTML = `
      <div class="qiqqa-modal-window" style="width:720px;max-height:82vh;display:flex;flex-direction:column;">
        <div class="qiqqa-modal-titlebar">
          <span>${icon('lint', 15)} Bibliography Integrity &amp; Consistency Linter (${findings.length} Diagnostic${findings.length === 1 ? '' : 's'})</span>
          <button class="aug-small-btn" id="blm-close">✕</button>
        </div>
        <div style="padding:12px 14px;background:var(--q-surface);color:var(--q-text);display:flex;flex-direction:column;gap:10px;min-height:0;flex:1;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:12px;color:var(--q-muted);">Audited <strong>${opts.docs.length}</strong> references for DOI hygiene, BibTeX page dashes, acronym bracing, duplicate keys &amp; preprints.</span>
            ${
              fixable.length > 0
                ? `<button class="aug-small-btn primary" id="blm-fix-all">✦ Auto-Fix All ${fixable.length} Deterministic Issue(s)</button>`
                : `<span style="color:var(--accent-success, #16a34a);font-weight:700;font-size:12px;">✓ Zero auto-fixable defects remaining!</span>`
            }
          </div>

          <div style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:6px;">
            ${
              findings.length === 0
                ? `<div style="padding:24px;text-align:center;color:var(--accent-success, #16a34a);font-weight:700;">All bibliography entries pass JabRef-6 integrity checks!</div>`
                : findings
                    .map(
                      (f, idx) => `
                    <div style="padding:8px 10px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;display:flex;justify-content:space-between;align-items:center;gap:10px;">
                      <div style="min-width:0;flex:1;">
                        <div style="font-weight:700;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                          <code style="color:var(--q-link);">@${escapeHtml(f.citekey || 'nokey')}</code> · ${escapeHtml(f.docTitle)}
                        </div>
                        <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);margin-top:2px;">${escapeHtml(f.message)}</div>
                      </div>
                      <div style="display:flex;gap:5px;flex-shrink:0;">
                        ${
                          f.canAutoFix
                            ? `<button class="aug-small-btn primary" data-blm-fix="${idx}">Auto-Fix</button>`
                            : `<button class="aug-small-btn" data-blm-sniff="${escapeHtml(f.docId)}">Sniff Crossref</button>`
                        }
                      </div>
                    </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    `;

    wrap.querySelector('#blm-close')?.addEventListener('click', closeModal);
    wrap.querySelector('#blm-fix-all')?.addEventListener('click', () => {
      for (const f of fixable) f.applyFix?.();
      opts.onMutateAll();
      opts.onToast(`Applied ${fixable.length} deterministic BibTeX fixup(s)`);
      renderModal();
    });
    wrap.querySelectorAll<HTMLButtonElement>('[data-blm-fix]').forEach((b) =>
      b.addEventListener('click', () => {
        const f = findings[Number(b.dataset.blmFix)];
        f?.applyFix?.();
        opts.onMutateAll();
        renderModal();
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-blm-sniff]').forEach((b) =>
      b.addEventListener('click', () => {
        const doc = opts.docs.find((d) => d.id === b.dataset.blmSniff);
        closeModal();
        if (doc) opts.onOpenSniffer(doc);
      })
    );
  };

  renderModal();
  wrap.addEventListener('click', (ev) => {
    if (ev.target === wrap) closeModal();
  });
  document.body.appendChild(wrap);
}

// ============================================================================
// 4. Smart "What Should I Read Next?" Explainable Priority Queue
// ============================================================================

export interface SmartNextReadItem {
  doc: DocRecord;
  score: number; // 0..99
  reasons: string[];
}

export function computeSmartReadingQueue(
  docs: DocRecord[],
  linkedTodoCitekeys: Set<string>
): SmartNextReadItem[] {
  return docs
    .map((d) => {
      let score = 40;
      const reasons: string[] = [];

      if (linkedTodoCitekeys.has(d.citekey.toLowerCase())) {
        score += 28;
        reasons.push('Linked to active To-Do');
      }
      const stg = (d.reading_stage || '').toLowerCase();
      if (stg.includes('top priority')) {
        score += 24;
        reasons.push('Top Priority');
      } else if (stg.includes('unread') || stg.includes('started') || stg.includes('interrupted')) {
        score += 18;
        reasons.push(d.reading_stage || 'Unread');
      } else if (stg.includes('read again')) {
        score += 15;
        reasons.push('Read Again');
      }
      if (d.is_favourite) {
        score += 10;
        reasons.push('★ Favourite');
      }
      if (d.rating >= 4) {
        score += d.rating * 2;
        reasons.push(`${d.rating}★ Relevance`);
      }
      if ((d.year ?? 0) >= 2024) {
        score += 6;
        reasons.push(`Recent (${d.year})`);
      }

      const clamped = Math.max(18, Math.min(99, score));
      if (reasons.length === 0) reasons.push('Core Vault Reference');
      return { doc: d, score: clamped, reasons };
    })
    .sort((a, b) => b.score - a.score);
}
