// Open-Source Office Studio Panes (MIT OR Apache-2.0):
// 1. Rich Word Document (.docx) Editor with InCite [@citekey] insertion & Hayagriva CSL formatting
// 2. Pure-Rust IronCalc Excel (.xlsx / .csv) Spreadsheet Engine with 300+ Excel formulas

import {
  desktopStep,
  invokeDesktop,
  isTauriRuntime,
  pickNativeFiles,
  pickNativeSavePath,
  type DocRecord,
  type SpreadsheetCellDto,
  type SpreadsheetWorkbookDto,
  type WordBlockDto,
  type WordDocumentModelDto,
} from './bridge';

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function colIndexToLetters(col: number): string {
  let n = col;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || 'A';
}

export function createDefaultWordDocument(docs: DocRecord[]): WordDocumentModelDto {
  const firstCite = docs[0]?.citekey || 'citekey';
  return {
    title: 'Research Synthesis Manuscript',
    blocks: [
      { kind: 'heading', level: 1, text: 'Research Synthesis Manuscript' },
      {
        kind: 'paragraph',
        text: `Draft directly alongside your PDFs, EPUBs, and spreadsheets. Cite any paper in your vault using [@${firstCite}] — Folio Studio formats inline citations and builds a Hayagriva CSL 1.0.2 References section automatically when saving .docx.`,
      },
      { kind: 'heading', level: 2, text: '1. Your first section' },
      {
        kind: 'bullet',
        text: 'Use the "+ Cite @key" picker above to insert citations from your active library.',
      },
      {
        kind: 'table',
        rows: [
          ['Study', 'Method', 'Key result', 'Notes'],
          [`@${firstCite}`, '(fill in)', '(fill in)', ''],
        ],
      },
    ],
  };
}

export function createDefaultSpreadsheet(docs: DocRecord[], maxRows = 6): SpreadsheetWorkbookDto {
  const cells: SpreadsheetCellDto[] = [
    { row: 1, col: 1, input: 'Citekey', display: 'Citekey' },
    { row: 1, col: 2, input: 'Title', display: 'Title' },
    { row: 1, col: 3, input: 'Year', display: 'Year' },
    { row: 1, col: 4, input: 'Rating', display: 'Rating' },
    { row: 1, col: 5, input: 'Pages', display: 'Pages' },
    { row: 1, col: 6, input: 'Stage', display: 'Stage' },
  ];
  const sample = docs.slice(0, maxRows);
  sample.forEach((d, i) => {
    const r = i + 2;
    cells.push(
      { row: r, col: 1, input: `@${d.citekey}`, display: `@${d.citekey}` },
      { row: r, col: 2, input: d.title.slice(0, 44), display: d.title.slice(0, 44) },
      { row: r, col: 3, input: d.year ? String(d.year) : '', display: d.year ? String(d.year) : '' },
      { row: r, col: 4, input: d.rating ? String(d.rating) : '', display: d.rating ? String(d.rating) : '' },
      { row: r, col: 5, input: d.page_or_spine_cnt ? String(d.page_or_spine_cnt) : '', display: d.page_or_spine_cnt ? String(d.page_or_spine_cnt) : '' },
      { row: r, col: 6, input: d.reading_stage, display: d.reading_stage }
    );
  });
  const lastRow = Math.max(2, sample.length + 1);
  const sumRow = lastRow + 1;
  cells.push(
    { row: sumRow, col: 1, input: 'SUMMARY', display: 'SUMMARY' },
    {
      row: sumRow,
      col: 2,
      input: `=COUNTA(A2:A${lastRow})`,
      display: String(sample.length),
    },
    {
      row: sumRow,
      col: 4,
      input: `=AVERAGE(D2:D${lastRow})`,
      display: (() => {
        const rated = sample.filter((d) => d.rating);
        return rated.length
          ? (rated.reduce((a, d) => a + d.rating, 0) / rated.length).toFixed(2)
          : '';
      })(),
    },
    {
      row: sumRow,
      col: 5,
      input: `=SUM(E2:E${lastRow})`,
      display: String(sample.reduce((a, d) => a + (d.page_or_spine_cnt || 0), 0)),
    }
  );
  return {
    title: 'ResearchEvidenceMatrix.xlsx',
    sheets: [
      {
        name: 'EvidenceMatrix',
        rows: Math.max(14, sumRow + 4),
        cols: 8,
        cells,
      },
    ],
  };
}

/// Lightweight local fallback evaluator for browser preview mode when Tauri Rust IronCalc isn't mounted.
function evaluateWorkbookFallback(wb: SpreadsheetWorkbookDto): SpreadsheetWorkbookDto {
  return {
    ...wb,
    sheets: wb.sheets.map((sheet) => {
      const map = new Map<string, SpreadsheetCellDto>();
      for (const c of sheet.cells) {
        map.set(`${c.row}:${c.col}`, { ...c });
      }
      const parseRef = (ref: string): [number, number] | null => {
        const m = /^([A-Za-z]+)(\d+)$/.exec(ref.trim());
        if (!m) return null;
        let col = 0;
        for (const ch of m[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
        return [Number(m[2]), col];
      };
      const rangeValues = (expr: string): number[] => {
        const parts = expr.split(':');
        if (parts.length !== 2) {
          const single = parseRef(expr);
          if (!single) return [];
          const v = Number(map.get(`${single[0]}:${single[1]}`)?.display ?? '');
          return Number.isFinite(v) ? [v] : [];
        }
        const a = parseRef(parts[0]);
        const b = parseRef(parts[1]);
        if (!a || !b) return [];
        const nums: number[] = [];
        for (let r = Math.min(a[0], b[0]); r <= Math.max(a[0], b[0]); r++) {
          for (let c = Math.min(a[1], b[1]); c <= Math.max(a[1], b[1]); c++) {
            const raw = map.get(`${r}:${c}`)?.display || map.get(`${r}:${c}`)?.input || '';
            const n = Number(raw);
            if (raw.trim() !== '' && Number.isFinite(n)) nums.push(n);
          }
        }
        return nums;
      };
      const evaluated = sheet.cells.map((cell) => {
        const inp = cell.input.trim();
        if (!inp.startsWith('=')) return { ...cell, display: cell.input };
        const fn = /^=([A-Z]+)\((.+)\)$/i.exec(inp);
        if (!fn) return { ...cell, display: cell.input };
        const name = fn[1].toUpperCase();
        const arg = fn[2].trim();
        if (name === 'SUM') {
          const vals = rangeValues(arg);
          return { ...cell, display: String(Number(vals.reduce((a, b) => a + b, 0).toFixed(4))) };
        }
        if (name === 'AVERAGE' || name === 'AVG') {
          const vals = rangeValues(arg);
          return {
            ...cell,
            display: vals.length
              ? String(Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(4)))
              : '0',
          };
        }
        if (name === 'MIN') {
          const vals = rangeValues(arg);
          return { ...cell, display: vals.length ? String(Math.min(...vals)) : '0' };
        }
        if (name === 'MAX') {
          const vals = rangeValues(arg);
          return { ...cell, display: vals.length ? String(Math.max(...vals)) : '0' };
        }
        if (name === 'COUNT' || name === 'COUNTA') {
          const parts = arg.split(':');
          if (parts.length === 2) {
            const a = parseRef(parts[0]);
            const b = parseRef(parts[1]);
            if (a && b) {
              let cnt = 0;
              for (let r = Math.min(a[0], b[0]); r <= Math.max(a[0], b[0]); r++) {
                for (let c = Math.min(a[1], b[1]); c <= Math.max(a[1], b[1]); c++) {
                  const val = map.get(`${r}:${c}`)?.input ?? '';
                  if (name === 'COUNTA' ? val.trim() !== '' : val.trim() !== '' && Number.isFinite(Number(val))) {
                    cnt++;
                  }
                }
              }
              return { ...cell, display: String(cnt) };
            }
          }
        }
        return { ...cell, display: cell.display || inp };
      });
      return { ...sheet, cells: evaluated };
    }),
  };
}

export interface WordPaneContext {
  libraryId: string;
  docs: DocRecord[];
  docModel: WordDocumentModelDto;
  onChange: (next: WordDocumentModelDto) => void;
  onToast: (msg: string) => void;
}

export interface WordCursorState {
  blockIdx: number;
  selectionStart: number | null;
  selectionEnd: number | null;
  tableRow: number | null;
  tableCol: number | null;
}

const lastWordCursorState: WordCursorState = {
  blockIdx: 1,
  selectionStart: null,
  selectionEnd: null,
  tableRow: null,
  tableCol: null,
};

export function insertTextIntoWordModelAtCursor(
  docModel: WordDocumentModelDto,
  snippet: string
) {
  const idx = Math.max(0, Math.min(lastWordCursorState.blockIdx, docModel.blocks.length - 1));
  const target = docModel.blocks[idx];
  if (
    target &&
    target.kind === 'table' &&
    lastWordCursorState.tableRow !== null &&
    lastWordCursorState.tableCol !== null &&
    target.rows[lastWordCursorState.tableRow]?.[lastWordCursorState.tableCol] !== undefined
  ) {
    const cur = target.rows[lastWordCursorState.tableRow][lastWordCursorState.tableCol];
    const s =
      lastWordCursorState.selectionStart !== null
        ? Math.max(0, Math.min(lastWordCursorState.selectionStart, cur.length))
        : cur.length;
    const e =
      lastWordCursorState.selectionEnd !== null
        ? Math.max(s, Math.min(lastWordCursorState.selectionEnd, cur.length))
        : s;
    const before = cur.slice(0, s);
    const after = cur.slice(e);
    const padBefore = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
    const padAfter = after.length > 0 && !/^[\s.,;:!?)\]]/.test(after) ? ' ' : '';
    const inserted = `${padBefore}${snippet}${padAfter}`;
    target.rows[lastWordCursorState.tableRow][lastWordCursorState.tableCol] = `${before}${inserted}${after}`;
    const newCaret = before.length + inserted.length;
    lastWordCursorState.selectionStart = newCaret;
    lastWordCursorState.selectionEnd = newCaret;
    return;
  }
  if (target && target.kind !== 'table') {
    const cur = target.text;
    const s =
      lastWordCursorState.selectionStart !== null
        ? Math.max(0, Math.min(lastWordCursorState.selectionStart, cur.length))
        : cur.length;
    const e =
      lastWordCursorState.selectionEnd !== null
        ? Math.max(s, Math.min(lastWordCursorState.selectionEnd, cur.length))
        : s;
    const before = cur.slice(0, s);
    const after = cur.slice(e);
    const padBefore = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
    const padAfter = after.length > 0 && !/^[\s.,;:!?)\]]/.test(after) ? ' ' : '';
    const inserted = `${padBefore}${snippet}${padAfter}`;
    target.text = `${before}${inserted}${after}`;
    const newCaret = before.length + inserted.length;
    lastWordCursorState.selectionStart = newCaret;
    lastWordCursorState.selectionEnd = newCaret;
  } else {
    docModel.blocks.push({ kind: 'paragraph', text: snippet });
    lastWordCursorState.blockIdx = docModel.blocks.length - 1;
    lastWordCursorState.tableRow = null;
    lastWordCursorState.tableCol = null;
    lastWordCursorState.selectionStart = snippet.length;
    lastWordCursorState.selectionEnd = snippet.length;
  }
}

/// Mounts a full open-source WYSIWYG Word (.docx) document editor inside any host container.
export function mountWordEditorPane(host: HTMLElement, ctx: WordPaneContext) {
  let activeBlockIdx = Math.min(
    Math.max(0, lastWordCursorState.blockIdx),
    Math.max(0, ctx.docModel.blocks.length - 1)
  );
  let formatCslOnSave = true;
  let numericStyle = false;
  let cslPreviewLines: string[] = [];

  const render = () => {
    const model = ctx.docModel;
    host.innerHTML = `
      <div class="office-pane-shell">
        <div class="office-toolbar">
          <button class="btn" data-wact="add-h1">+ H1</button>
          <button class="btn" data-wact="add-h2">+ H2</button>
          <button class="btn" data-wact="add-p">+ Para</button>
          <button class="btn" data-wact="add-bullet">+ Bullet</button>
          <button class="btn" data-wact="add-quote">+ Quote</button>
          <button class="btn" data-wact="add-table">+ Table</button>
          <select class="inline-select" data-wact="cite-picker" style="max-width:170px;">
            <option value="">+ Cite @key…</option>
            ${ctx.docs
              .map(
                (d) =>
                  `<option value="${escapeHtml(d.citekey)}">@${escapeHtml(d.citekey)} · ${escapeHtml(d.title.slice(0, 26))}</option>`
              )
              .join('')}
          </select>
          <button class="btn" data-wact="csl-preview">CSL Preview</button>
          <button class="btn" data-wact="open-docx">Open .docx</button>
          <button class="btn btn-primary" data-wact="save-docx">Save .docx</button>
          <label style="display:flex;align-items:center;gap:4px;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);margin-left:auto;">
            <input type="checkbox" data-wact="toggle-csl" ${formatCslOnSave ? 'checked' : ''} /> Format Citations
          </label>
          <label style="display:flex;align-items:center;gap:4px;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);">
            <input type="checkbox" data-wact="toggle-num" ${numericStyle ? 'checked' : ''} /> Numeric
          </label>
        </div>

        <div class="word-paper-scroll">
          <div class="word-paper-page">
            <input class="word-doc-title-input" data-wact="doc-title" value="${escapeHtml(model.title)}" placeholder="Document Title" />
            <div class="word-blocks-list">
              ${model.blocks
                .map((b, idx) => renderWordBlock(b, idx, idx === activeBlockIdx, model.blocks.length))
                .join('')}
            </div>
            ${
              cslPreviewLines.length > 0
                ? `<div class="word-csl-bib-box">
                    <div class="word-csl-bib-title">References (Live Hayagriva CSL 1.0.2 Preview)</div>
                    ${cslPreviewLines.map((l) => `<div class="word-csl-bib-entry">${escapeHtml(l)}</div>`).join('')}
                   </div>`
                : ''
            }
          </div>
        </div>
      </div>
    `;

    const titleEl = host.querySelector<HTMLInputElement>('[data-wact="doc-title"]');
    titleEl?.addEventListener('input', () => {
      ctx.docModel.title = titleEl.value;
      ctx.onChange(ctx.docModel);
    });

    const addBlock = (block: WordBlockDto) => {
      ctx.docModel.blocks.splice(activeBlockIdx + 1, 0, block);
      activeBlockIdx += 1;
      lastWordCursorState.blockIdx = activeBlockIdx;
      lastWordCursorState.selectionStart = null;
      lastWordCursorState.selectionEnd = null;
      ctx.onChange(ctx.docModel);
      render();
    };

    host.querySelector('[data-wact="add-h1"]')?.addEventListener('click', () =>
      addBlock({ kind: 'heading', level: 1, text: 'Section Heading' })
    );
    host.querySelector('[data-wact="add-h2"]')?.addEventListener('click', () =>
      addBlock({ kind: 'heading', level: 2, text: 'Subsection Heading' })
    );
    host.querySelector('[data-wact="add-p"]')?.addEventListener('click', () =>
      addBlock({ kind: 'paragraph', text: '' })
    );
    host.querySelector('[data-wact="add-bullet"]')?.addEventListener('click', () =>
      addBlock({ kind: 'bullet', text: 'Key point...' })
    );
    host.querySelector('[data-wact="add-quote"]')?.addEventListener('click', () =>
      addBlock({ kind: 'quote', text: 'Excerpt quote...' })
    );
    host.querySelector('[data-wact="add-table"]')?.addEventListener('click', () =>
      addBlock({
        kind: 'table',
        rows: [
          ['Column A', 'Column B', 'Notes'],
          ['Value 1', 'Value 2', ''],
        ],
      })
    );

    const citePicker = host.querySelector<HTMLSelectElement>('[data-wact="cite-picker"]');
    citePicker?.addEventListener('change', () => {
      const key = citePicker.value;
      if (!key) return;
      lastWordCursorState.blockIdx = activeBlockIdx;
      insertTextIntoWordModelAtCursor(ctx.docModel, `[@${key}]`);
      activeBlockIdx = lastWordCursorState.blockIdx;
      ctx.onChange(ctx.docModel);
      ctx.onToast(`Inserted citation [@${key}] at cursor in Word document`);
      render();
      const restored = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `[data-wblock="${activeBlockIdx}"]`
      );
      if (restored && lastWordCursorState.selectionStart !== null) {
        restored.focus();
        try {
          restored.setSelectionRange(
            lastWordCursorState.selectionStart,
            lastWordCursorState.selectionEnd ?? lastWordCursorState.selectionStart
          );
        } catch {
          // ignore
        }
      }
    });

    host.querySelector<HTMLInputElement>('[data-wact="toggle-csl"]')?.addEventListener('change', (e) => {
      formatCslOnSave = (e.target as HTMLInputElement).checked;
    });
    host.querySelector<HTMLInputElement>('[data-wact="toggle-num"]')?.addEventListener('change', (e) => {
      numericStyle = (e.target as HTMLInputElement).checked;
    });

    host.querySelector('[data-wact="csl-preview"]')?.addEventListener('click', async () => {
      const keys = extractCitekeysFromWord(ctx.docModel);
      if (keys.length === 0) {
        ctx.onToast('Add at least one [@citekey] in the Word document first');
        return;
      }
      let desktopFailure = '';
      if (isTauriRuntime()) {
        const res = await desktopStep<[string[], string[]]>(
          'render_library_csl_preview',
          { libraryId: ctx.libraryId, citekeys: keys, numeric: numericStyle },
          'format the bibliography',
          () => {}
        );
        if (res.ok) {
          cslPreviewLines = res.value[1];
          ctx.onToast(`Formatted ${res.value[1].length} CSL bibliography entries via Rust Hayagriva`);
          render();
          return;
        }
        desktopFailure = res.error;
      }
      cslPreviewLines = keys.map((k, i) => {
        const d = ctx.docs.find((x) => x.citekey === k);
        return numericStyle
          ? `[${i + 1}] ${d ? `${d.authors_display} (${d.year}). ${d.title}. ${d.venue}.` : k}`
          : d
            ? `${d.authors_display} (${d.year}). ${d.title}. ${d.venue}.`
            : k;
      });
      ctx.onToast(
        desktopFailure
          ? `The CSL formatter failed (${desktopFailure}). Showing a plain preview of ${cslPreviewLines.length} citation(s) instead.`
          : `Previewed ${cslPreviewLines.length} citation(s) in plain form (the CSL formatter runs in the desktop app)`
      );
      render();
    });

    host.querySelector('[data-wact="open-docx"]')?.addEventListener('click', async () => {
      const paths = await pickNativeFiles({
        title: 'Open Microsoft Word Document (.docx)',
        multiple: false,
        extensions: ['docx'],
      });
      const path = paths?.[0];
      if (!path) return;
      const res = await desktopStep<WordDocumentModelDto>('import_word_docx_file', { filePath: path }, 'open the Word file', ctx.onToast);
      const loaded = res.ok ? res.value : null;
      if (loaded) {
        ctx.docModel = loaded;
        activeBlockIdx = 0;
        lastWordCursorState.blockIdx = 0;
        ctx.onChange(loaded);
        ctx.onToast(`Opened Word document: ${loaded.title} (${loaded.blocks.length} blocks)`);
        render();
      }
    });

    host.querySelector('[data-wact="save-docx"]')?.addEventListener('click', async () => {
      const safeName = (ctx.docModel.title || 'Manuscript').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const outPath = await pickNativeSavePath({
        title: 'Save Microsoft Word Document (.docx)',
        defaultPath: `${safeName}.docx`,
        extensions: ['docx'],
      });
      if (!outPath) return;
      const bytes = await desktopStep<number>('export_word_docx_file', {
        libraryId: ctx.libraryId,
        document: ctx.docModel,
        formatCsl: formatCslOnSave,
        numeric: numericStyle,
        outputPath: outPath,
      }, 'save the Word file', ctx.onToast);
      if (bytes.ok) {
        ctx.onToast(
          `Saved ${outPath} (${(bytes.value / 1024).toFixed(1)} KB${formatCslOnSave ? ' · CSL formatted' : ''})`
        );
      }
    });

    // Wire editable text blocks & track cursor position
    host.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('[data-wblock]').forEach((el) => {
      const idx = Number(el.dataset.wblock);
      const syncCaret = () => {
        activeBlockIdx = idx;
        lastWordCursorState.blockIdx = idx;
        lastWordCursorState.tableRow = null;
        lastWordCursorState.tableCol = null;
        lastWordCursorState.selectionStart = el.selectionStart;
        lastWordCursorState.selectionEnd = el.selectionEnd;
      };
      el.addEventListener('focus', syncCaret);
      el.addEventListener('click', syncCaret);
      el.addEventListener('mouseup', syncCaret);
      el.addEventListener('blur', syncCaret);
      el.addEventListener('keyup', syncCaret);
      el.addEventListener('select', syncCaret);
      el.addEventListener('input', () => {
        syncCaret();
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind !== 'table') {
          blk.text = el.value;
          ctx.onChange(ctx.docModel);
        }
      });
    });

    // Wire editable table cells & track table cell cursor
    host.querySelectorAll<HTMLInputElement>('[data-wtbl-block]').forEach((el) => {
      const bIdx = Number(el.dataset.wtblBlock);
      const rIdx = Number(el.dataset.wtblRow);
      const cIdx = Number(el.dataset.wtblCol);
      const syncTblCaret = () => {
        activeBlockIdx = bIdx;
        lastWordCursorState.blockIdx = bIdx;
        lastWordCursorState.tableRow = rIdx;
        lastWordCursorState.tableCol = cIdx;
        lastWordCursorState.selectionStart = el.selectionStart;
        lastWordCursorState.selectionEnd = el.selectionEnd;
      };
      el.addEventListener('focus', syncTblCaret);
      el.addEventListener('click', syncTblCaret);
      el.addEventListener('mouseup', syncTblCaret);
      el.addEventListener('blur', syncTblCaret);
      el.addEventListener('keyup', syncTblCaret);
      el.addEventListener('select', syncTblCaret);
      el.addEventListener('input', () => {
        syncTblCaret();
        const blk = ctx.docModel.blocks[bIdx];
        if (blk && blk.kind === 'table' && blk.rows[rIdx]) {
          blk.rows[rIdx][cIdx] = el.value;
          ctx.onChange(ctx.docModel);
        }
      });
    });

    // Wire block delete, reorder (↑/↓) & style toggles
    host.querySelectorAll<HTMLButtonElement>('[data-wmove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [idxStr, dirStr] = btn.dataset.wmove!.split(':');
        const idx = Number(idxStr);
        const targetIdx = idx + Number(dirStr);
        if (targetIdx < 0 || targetIdx >= ctx.docModel.blocks.length) return;
        const [moved] = ctx.docModel.blocks.splice(idx, 1);
        ctx.docModel.blocks.splice(targetIdx, 0, moved);
        activeBlockIdx = targetIdx;
        lastWordCursorState.blockIdx = targetIdx;
        ctx.onChange(ctx.docModel);
        render();
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-wdel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.wdel);
        if (ctx.docModel.blocks.length <= 1) return;
        ctx.docModel.blocks.splice(idx, 1);
        activeBlockIdx = Math.max(0, Math.min(activeBlockIdx, ctx.docModel.blocks.length - 1));
        lastWordCursorState.blockIdx = activeBlockIdx;
        ctx.onChange(ctx.docModel);
        render();
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-wbold]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.wbold);
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind === 'paragraph') {
          blk.bold = !blk.bold;
          ctx.onChange(ctx.docModel);
          render();
        }
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-witalic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.witalic);
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind === 'paragraph') {
          blk.italic = !blk.italic;
          ctx.onChange(ctx.docModel);
          render();
        }
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-waddrow]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.waddrow);
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind === 'table') {
          const cols = blk.rows[0]?.length || 3;
          blk.rows.push(Array(cols).fill(''));
          ctx.onChange(ctx.docModel);
          render();
        }
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-waddcol]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.waddcol);
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind === 'table') {
          blk.rows.forEach((r, ri) => r.push(ri === 0 ? `Column ${r.length + 1}` : ''));
          ctx.onChange(ctx.docModel);
          render();
        }
      });
    });
  };

  render();
}

function extractCitekeysFromWord(doc: WordDocumentModelDto): string[] {
  const keys = new Set<string>();
  const scan = (txt: string) => {
    const matches = txt.matchAll(/(?:^|[\[\(;\s])@([a-zA-Z0-9_:-]+)/g);
    for (const m of matches) keys.add(m[1]);
  };
  for (const b of doc.blocks) {
    if (b.kind === 'table') {
      b.rows.forEach((r) => r.forEach(scan));
    } else {
      scan(b.text);
    }
  }
  return Array.from(keys);
}

function renderWordBlock(b: WordBlockDto, idx: number, isActive: boolean, totalBlocks = 1): string {
  const activeCls = isActive ? ' active' : '';
  const moveBtns = `
    ${idx > 0 ? `<button class="word-mini-btn" data-wmove="${idx}:-1" title="Move block up">↑</button>` : ''}
    ${idx < totalBlocks - 1 ? `<button class="word-mini-btn" data-wmove="${idx}:1" title="Move block down">↓</button>` : ''}
  `;
  if (b.kind === 'heading') {
    const size = b.level === 1 ? '21px' : b.level === 2 ? '17px' : '15px';
    return `
      <div class="word-block-row${activeCls}">
        <span class="word-block-badge">H${b.level}</span>
        <input class="word-block-input" data-wblock="${idx}" style="font-family:var(--font-serif);font-size:${size};font-weight:700;" value="${escapeHtml(b.text)}" />
        <div class="word-block-actions">
          ${moveBtns}
          <button class="word-mini-btn" data-wdel="${idx}" title="Remove block">×</button>
        </div>
      </div>`;
  }
  if (b.kind === 'paragraph') {
    const weight = b.bold ? '700' : '400';
    const style = b.italic ? 'italic' : 'normal';
    return `
      <div class="word-block-row${activeCls}">
        <span class="word-block-badge">¶</span>
        <textarea class="word-block-textarea" data-wblock="${idx}" rows="3" style="font-weight:${weight};font-style:${style};">${escapeHtml(b.text)}</textarea>
        <div class="word-block-actions">
          ${moveBtns}
          <button class="word-mini-btn${b.bold ? ' on' : ''}" data-wbold="${idx}" title="Bold"><strong>B</strong></button>
          <button class="word-mini-btn${b.italic ? ' on' : ''}" data-witalic="${idx}" title="Italic"><em>I</em></button>
          <button class="word-mini-btn" data-wdel="${idx}" title="Remove">×</button>
        </div>
      </div>`;
  }
  if (b.kind === 'bullet') {
    return `
      <div class="word-block-row${activeCls}">
        <span class="word-block-badge">•</span>
        <input class="word-block-input" data-wblock="${idx}" value="${escapeHtml(b.text)}" />
        <div class="word-block-actions">
          ${moveBtns}
          <button class="word-mini-btn" data-wdel="${idx}" title="Remove">×</button>
        </div>
      </div>`;
  }
  if (b.kind === 'quote') {
    return `
      <div class="word-block-row quote${activeCls}">
        <span class="word-block-badge">“”</span>
        <textarea class="word-block-textarea" data-wblock="${idx}" rows="2" style="font-style:italic;border-left:3px solid var(--accent-primary);padding-left:10px;">${escapeHtml(b.text)}</textarea>
        <div class="word-block-actions">
          ${moveBtns}
          <button class="word-mini-btn" data-wdel="${idx}" title="Remove">×</button>
        </div>
      </div>`;
  }
  return `
    <div class="word-block-row table-block${activeCls}">
      <div style="flex:1;overflow-x:auto;">
        <table class="word-edit-table">
          ${b.rows
            .map(
              (row, rIdx) => `<tr>${row
                .map(
                  (cell, cIdx) =>
                    `<td><input class="word-tbl-input" data-wtbl-block="${idx}" data-wtbl-row="${rIdx}" data-wtbl-col="${cIdx}" style="${rIdx === 0 ? 'font-weight:600;' : ''}" value="${escapeHtml(cell)}" /></td>`
                )
                .join('')}</tr>`
            )
            .join('')}
        </table>
        <div style="display:flex;gap:6px;margin-top:4px;">
          <button class="btn" data-waddrow="${idx}" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:2px 8px;">+ Add Row</button>
          <button class="btn" data-waddcol="${idx}" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:2px 8px;">+ Add Column</button>
        </div>
      </div>
      <div class="word-block-actions">
        ${moveBtns}
        <button class="word-mini-btn" data-wdel="${idx}" title="Remove table">×</button>
      </div>
    </div>`;
}

export interface SpreadsheetPaneContext {
  libraryId: string;
  workbook: SpreadsheetWorkbookDto;
  onChange: (next: SpreadsheetWorkbookDto) => void;
  onToast: (msg: string) => void;
  /** Documents of the active library, used to fill the matrix when the desktop engine is absent. */
  getLibraryDocs?: () => DocRecord[];
}

/// Mounts a full pure-Rust IronCalc Excel (.xlsx / .csv) formula spreadsheet inside any host container.
export function mountSpreadsheetPane(host: HTMLElement, ctx: SpreadsheetPaneContext) {
  let activeSheetIdx = 0;
  let selRow = 1;
  let selCol = 1;
  let inlineEditing = false;

  const evalAndRender = async () => {
    if (isTauriRuntime()) {
      const evaluated = await invokeDesktop<SpreadsheetWorkbookDto>(
        'evaluate_spreadsheet_workbook',
        { workbook: ctx.workbook }
      );
      if (evaluated) {
        ctx.workbook = evaluated;
        ctx.onChange(evaluated);
        render();
        return;
      }
    }
    ctx.workbook = evaluateWorkbookFallback(ctx.workbook);
    ctx.onChange(ctx.workbook);
    render();
  };

  const setCellInput = async (r: number, c: number, val: string) => {
    const sheet = ctx.workbook.sheets[activeSheetIdx];
    if (!sheet) return;
    const existing = sheet.cells.find((x) => x.row === r && x.col === c);
    if (existing) {
      existing.input = val;
      existing.display = val;
    } else if (val !== '') {
      sheet.cells.push({ row: r, col: c, input: val, display: val });
    }
    if (r > sheet.rows) sheet.rows = r;
    if (c > sheet.cols) sheet.cols = c;
    await evalAndRender();
  };

  const render = () => {
    const sheet = ctx.workbook.sheets[activeSheetIdx] || ctx.workbook.sheets[0];
    if (!sheet) return;
    const cellMap = new Map<string, SpreadsheetCellDto>();
    let maxPopRow = sheet.rows;
    let maxPopCol = sheet.cols;
    for (const c of sheet.cells) {
      cellMap.set(`${c.row}:${c.col}`, c);
      if (c.row > maxPopRow) maxPopRow = c.row;
      if (c.col > maxPopCol) maxPopCol = c.col;
    }
    const activeCell = cellMap.get(`${selRow}:${selCol}`);
    const refLabel = `${colIndexToLetters(selCol)}${selRow}`;

    const rows = Math.max(12, Math.min(2000, maxPopRow));
    const cols = Math.max(6, Math.min(52, maxPopCol));

    host.innerHTML = `
      <div class="office-pane-shell" tabindex="0" id="sheet-focus-shell" style="outline:none;">
        <div class="office-toolbar">
          <button class="btn btn-primary" data-sact="fill-lib">Fill from Library</button>
          <button class="btn" data-sact="open-xlsx">Open .xlsx / .csv</button>
          <button class="btn" data-sact="save-xlsx">Save .xlsx</button>
          <button class="btn" data-sact="save-csv">Save .csv</button>
          <button class="btn" data-sact="add-row">+ Row</button>
          <button class="btn" data-sact="add-col">+ Col</button>
          <button class="btn" data-sact="add-sheet">+ Sheet</button>
          <span class="pill" style="margin-left:auto;">IronCalc Rust · 300+ Excel Formulas</span>
        </div>

        <div class="sheet-formula-bar">
          <span class="sheet-ref-badge">${escapeHtml(refLabel)}</span>
          <span style="font-family:var(--font-serif);font-style:italic;color:var(--ink-muted);font-weight:700;">fx</span>
          <input class="sheet-fx-input" data-sact="fx-input" value="${escapeHtml(activeCell?.input || '')}" placeholder="Type value or Excel formula, e.g. =SUM(D2:D8), =AVERAGE(D2:D8), =IF(D2>=4,&quot;High&quot;,&quot;Low&quot;)" />
          <button class="btn" data-sact="fx-apply">Apply</button>
        </div>

        <div class="sheet-grid-scroll">
          <table class="sheet-grid-table">
            <thead>
              <tr>
                <th class="sheet-row-hdr"></th>
                ${Array.from({ length: cols }, (_, i) => `<th>${colIndexToLetters(i + 1)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${Array.from({ length: rows }, (_, ri) => {
                const r = ri + 1;
                return `<tr>
                  <th class="sheet-row-hdr">${r}</th>
                  ${Array.from({ length: cols }, (_, ci) => {
                    const c = ci + 1;
                    const cell = cellMap.get(`${r}:${c}`);
                    const selected = r === selRow && c === selCol;
                    const isFormula = cell?.input.trim().startsWith('=');
                    const isHdr = r === 1;
                    if (selected && inlineEditing) {
                      return `<td class="sheet-cell selected${isHdr ? ' hdr' : ''}" data-sr="${r}" data-sc="${c}" style="padding:0;">
                        <input id="sheet-inline-editor" value="${escapeHtml(cell?.input || '')}" style="width:100%;height:100%;border:none;outline:2px solid var(--q-accent);padding:3px 6px;background:var(--q-surface);color:var(--q-text);font:inherit;" />
                      </td>`;
                    }
                    return `<td class="sheet-cell${selected ? ' selected' : ''}${isFormula ? ' formula' : ''}${isHdr ? ' hdr' : ''}" data-sr="${r}" data-sc="${c}">${escapeHtml(cell?.display || '')}</td>`;
                  }).join('')}
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div class="sheet-tabs-bar">
          ${ctx.workbook.sheets
            .map(
              (s, i) =>
                `<button class="sheet-tab-btn${i === activeSheetIdx ? ' active' : ''}" data-stab="${i}">${escapeHtml(s.name)}</button>`
            )
            .join('')}
        </div>
      </div>
    `;

    const fxInput = host.querySelector<HTMLInputElement>('[data-sact="fx-input"]');
    const commitFx = () => {
      if (!fxInput) return;
      inlineEditing = false;
      void setCellInput(selRow, selCol, fxInput.value);
    };
    host.querySelector('[data-sact="fx-apply"]')?.addEventListener('click', commitFx);
    fxInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const curR = selRow;
        const val = fxInput.value;
        selRow = Math.min(rows, selRow + 1);
        inlineEditing = false;
        void setCellInput(curR, selCol, val);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const val = fxInput.value;
        const curC = selCol;
        selCol = Math.max(1, Math.min(cols, selCol + (e.shiftKey ? -1 : 1)));
        inlineEditing = false;
        void setCellInput(selRow, curC, val);
      }
    });

    const inlineInp = host.querySelector<HTMLInputElement>('#sheet-inline-editor');
    if (inlineInp) {
      inlineInp.focus();
      inlineInp.select();
      let committed = false;
      const finishInline = (save: boolean, dr = 0, dc = 0) => {
        if (committed) return;
        committed = true;
        const targetR = selRow;
        const targetC = selCol;
        const val = inlineInp.value;
        inlineEditing = false;
        selRow = Math.max(1, Math.min(rows, selRow + dr));
        selCol = Math.max(1, Math.min(cols, selCol + dc));
        if (save) {
          void setCellInput(targetR, targetC, val).then(() => {
            host.querySelector<HTMLElement>('#sheet-focus-shell')?.focus({ preventScroll: true });
          });
        } else {
          render();
          host.querySelector<HTMLElement>('#sheet-focus-shell')?.focus({ preventScroll: true });
        }
      };
      inlineInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finishInline(true, 1, 0);
        } else if (e.key === 'Tab') {
          e.preventDefault();
          finishInline(true, 0, e.shiftKey ? -1 : 1);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finishInline(false);
        }
      });
      inlineInp.addEventListener('blur', () => finishInline(true));
    }

    host.querySelectorAll<HTMLTableCellElement>('.sheet-cell').forEach((td) => {
      td.addEventListener('click', (ev) => {
        if ((ev.target as HTMLElement).id === 'sheet-inline-editor') return;
        selRow = Number(td.dataset.sr);
        selCol = Number(td.dataset.sc);
        inlineEditing = false;
        render();
        host.querySelector<HTMLElement>('#sheet-focus-shell')?.focus({ preventScroll: true });
      });
      td.addEventListener('dblclick', () => {
        selRow = Number(td.dataset.sr);
        selCol = Number(td.dataset.sc);
        inlineEditing = true;
        render();
      });
    });

    const focusShell = host.querySelector<HTMLElement>('#sheet-focus-shell');
    focusShell?.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selRow = Math.min(rows, selRow + 1);
        render();
        host.querySelector<HTMLElement>('#sheet-focus-shell')?.focus({ preventScroll: true });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selRow = Math.max(1, selRow - 1);
        render();
        host.querySelector<HTMLElement>('#sheet-focus-shell')?.focus({ preventScroll: true });
      } else if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        selCol = Math.min(cols, selCol + 1);
        render();
        host.querySelector<HTMLElement>('#sheet-focus-shell')?.focus({ preventScroll: true });
      } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
        e.preventDefault();
        selCol = Math.max(1, selCol - 1);
        render();
        host.querySelector<HTMLElement>('#sheet-focus-shell')?.focus({ preventScroll: true });
      } else if (e.key === 'Enter' || e.key === 'F2') {
        e.preventDefault();
        inlineEditing = true;
        render();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        void setCellInput(selRow, selCol, '');
      }
    });

    host.querySelectorAll<HTMLButtonElement>('[data-stab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSheetIdx = Number(btn.dataset.stab);
        selRow = 1;
        selCol = 1;
        inlineEditing = false;
        render();
      });
    });

    host.querySelector('[data-sact="add-row"]')?.addEventListener('click', () => {
      sheet.rows += 4;
      render();
    });
    host.querySelector('[data-sact="add-col"]')?.addEventListener('click', () => {
      sheet.cols += 2;
      render();
    });
    host.querySelector('[data-sact="add-sheet"]')?.addEventListener('click', () => {
      const idx = ctx.workbook.sheets.length + 1;
      ctx.workbook.sheets.push({
        name: `Sheet${idx}`,
        rows: 14,
        cols: 8,
        cells: [],
      });
      activeSheetIdx = ctx.workbook.sheets.length - 1;
      ctx.onChange(ctx.workbook);
      render();
    });

    host.querySelector('[data-sact="fill-lib"]')?.addEventListener('click', async () => {
      if (isTauriRuntime()) {
        const step = await desktopStep<SpreadsheetWorkbookDto>(
          'build_library_evidence_workbook',
          { libraryId: ctx.libraryId },
          'fill the matrix from the library',
          ctx.onToast
        );
        if (!step.ok) return;
        ctx.workbook = step.value;
        activeSheetIdx = 0;
        ctx.onChange(step.value);
        const n = Math.max(0, (step.value.sheets[0]?.cells ?? []).filter((c) => c.col === 1).length - 2);
        ctx.onToast(`Filled the Evidence Matrix with ${n} document${n === 1 ? '' : 's'} from the library.`);
        render();
        return;
      }
      const docs = ctx.getLibraryDocs?.() ?? [];
      if (!docs.length) {
        ctx.onToast('The library has no documents to fill the matrix with.');
        return;
      }
      const rows = Math.min(docs.length, 250);
      ctx.workbook = createDefaultSpreadsheet(docs, rows);
      activeSheetIdx = 0;
      ctx.onToast(`Filled the Evidence Matrix with ${rows} document${rows === 1 ? '' : 's'} from the library.`);
      await evalAndRender();
    });

    host.querySelector('[data-sact="open-xlsx"]')?.addEventListener('click', async () => {
      const paths = await pickNativeFiles({
        title: 'Open Excel (.xlsx) or CSV (.csv) Spreadsheet',
        multiple: false,
        extensions: ['xlsx', 'csv'],
      });
      const path = paths?.[0];
      if (!path) return;
      const res = await desktopStep<SpreadsheetWorkbookDto>('import_spreadsheet_file', { filePath: path }, 'open the spreadsheet', ctx.onToast);
      const wb = res.ok ? res.value : null;
      if (wb) {
        ctx.workbook = wb;
        activeSheetIdx = 0;
        selRow = 1;
        selCol = 1;
        ctx.onChange(wb);
        ctx.onToast(`Opened ${wb.title} (${wb.sheets.length} sheet${wb.sheets.length === 1 ? '' : 's'}).`);
        render();
      }
    });

    host.querySelector('[data-sact="save-xlsx"]')?.addEventListener('click', async () => {
      const outPath = await pickNativeSavePath({
        title: 'Save Excel Workbook (.xlsx)',
        defaultPath: ctx.workbook.title.endsWith('.xlsx')
          ? ctx.workbook.title
          : `${ctx.workbook.title}.xlsx`,
        extensions: ['xlsx'],
      });
      if (!outPath) return;
      const bytes = await desktopStep<number>('export_spreadsheet_file', {
        workbook: ctx.workbook,
        outputPath: outPath,
      }, 'save the spreadsheet', ctx.onToast);
      if (bytes.ok) {
        ctx.onToast(`Saved the .xlsx file (${(bytes.value / 1024).toFixed(1)} KB)`);
      }
    });

    host.querySelector('[data-sact="save-csv"]')?.addEventListener('click', async () => {
      const outPath = await pickNativeSavePath({
        title: 'Export Active Sheet to CSV (.csv)',
        defaultPath: `${sheet.name}.csv`,
        extensions: ['csv'],
      });
      if (!outPath) return;
      const bytes = await desktopStep<number>('export_spreadsheet_file', {
        workbook: { ...ctx.workbook, sheets: [sheet] },
        outputPath: outPath,
      }, 'save the spreadsheet', ctx.onToast);
      if (bytes.ok) {
        ctx.onToast(`Saved CSV (${(bytes.value / 1024).toFixed(1)} KB)`);
      }
    });
  };

  render();
}
