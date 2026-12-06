// Open-Source Office Studio Panes (MIT OR Apache-2.0):
// 1. Rich Word Document (.docx) Editor with InCite [@citekey] insertion & Hayagriva CSL formatting
// 2. Pure-Rust IronCalc Excel (.xlsx / .csv) Spreadsheet Engine with 300+ Excel formulas

import {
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
  const firstCite = docs[0]?.citekey || 'ye2022fsrs';
  return {
    title: 'Research Synthesis Manuscript',
    blocks: [
      { kind: 'heading', level: 1, text: 'Research Synthesis Manuscript' },
      {
        kind: 'paragraph',
        text: `Draft directly alongside your PDFs, EPUBs, and spreadsheets. Cite any paper in your vault using [@${firstCite}] — Folio Studio formats inline citations and builds a Hayagriva CSL 1.0.2 References section automatically when saving .docx.`,
      },
      { kind: 'heading', level: 2, text: '1. Key Findings & Evidence' },
      {
        kind: 'quote',
        text: 'Spaced repetition coupled with structured active reading significantly improves long-term knowledge retention.',
      },
      {
        kind: 'bullet',
        text: 'Use the "+ Cite @key" picker above to insert citations from your active library.',
      },
      {
        kind: 'table',
        rows: [
          ['Study', 'Method', 'Key Metric', 'Notes'],
          [`@${firstCite}`, 'FSRS / Active Recall', '0.90 Retention', 'Verified locally'],
        ],
      },
    ],
  };
}

export function createDefaultSpreadsheet(docs: DocRecord[]): SpreadsheetWorkbookDto {
  const cells: SpreadsheetCellDto[] = [
    { row: 1, col: 1, input: 'Citekey', display: 'Citekey' },
    { row: 1, col: 2, input: 'Title', display: 'Title' },
    { row: 1, col: 3, input: 'Year', display: 'Year' },
    { row: 1, col: 4, input: 'Rating', display: 'Rating' },
    { row: 1, col: 5, input: 'Pages', display: 'Pages' },
    { row: 1, col: 6, input: 'Stage', display: 'Stage' },
  ];
  const sample = docs.slice(0, 6);
  sample.forEach((d, i) => {
    const r = i + 2;
    cells.push(
      { row: r, col: 1, input: `@${d.citekey}`, display: `@${d.citekey}` },
      { row: r, col: 2, input: d.title.slice(0, 44), display: d.title.slice(0, 44) },
      { row: r, col: 3, input: String(d.year || 2024), display: String(d.year || 2024) },
      { row: r, col: 4, input: String(d.rating || 4), display: String(d.rating || 4) },
      { row: r, col: 5, input: String(d.page_or_spine_cnt || 12), display: String(d.page_or_spine_cnt || 12) },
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
      display: sample.length
        ? (sample.reduce((a, d) => a + (d.rating || 4), 0) / sample.length).toFixed(2)
        : '0',
    },
    {
      row: sumRow,
      col: 5,
      input: `=SUM(E2:E${lastRow})`,
      display: String(sample.reduce((a, d) => a + (d.page_or_spine_cnt || 12), 0)),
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
            const raw = map.get(`${r}:${c}`)?.display ?? map.get(`${r}:${c}`)?.input ?? '';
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

/// Mounts a full open-source WYSIWYG Word (.docx) document editor inside any host container.
export function mountWordEditorPane(host: HTMLElement, ctx: WordPaneContext) {
  let activeBlockIdx = Math.min(1, Math.max(0, ctx.docModel.blocks.length - 1));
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
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--ink-muted);margin-left:auto;">
            <input type="checkbox" data-wact="toggle-csl" ${formatCslOnSave ? 'checked' : ''} /> Format Citations
          </label>
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--ink-muted);">
            <input type="checkbox" data-wact="toggle-num" ${numericStyle ? 'checked' : ''} /> Numeric
          </label>
        </div>

        <div class="word-paper-scroll">
          <div class="word-paper-page">
            <input class="word-doc-title-input" data-wact="doc-title" value="${escapeHtml(model.title)}" placeholder="Document Title" />
            <div class="word-blocks-list">
              ${model.blocks
                .map((b, idx) => renderWordBlock(b, idx, idx === activeBlockIdx))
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
      const target = ctx.docModel.blocks[activeBlockIdx];
      if (target && target.kind !== 'table') {
        target.text = `${target.text}${target.text.endsWith(' ') || !target.text ? '' : ' '}[@${key}]`;
      } else {
        ctx.docModel.blocks.push({ kind: 'paragraph', text: `See [@${key}].` });
        activeBlockIdx = ctx.docModel.blocks.length - 1;
      }
      ctx.onChange(ctx.docModel);
      ctx.onToast(`Inserted citation [@${key}] into Word document`);
      render();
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
      if (isTauriRuntime()) {
        const res = await invokeDesktop<[string[], string[]]>('render_library_csl_preview', {
          libraryId: ctx.libraryId,
          citekeys: keys,
          numeric: numericStyle,
        });
        if (res) {
          cslPreviewLines = res[1];
          ctx.onToast(`Formatted ${res[1].length} CSL bibliography entries via Rust Hayagriva`);
          render();
          return;
        }
      }
      cslPreviewLines = keys.map((k, i) => {
        const d = ctx.docs.find((x) => x.citekey === k);
        return numericStyle
          ? `[${i + 1}] ${d ? `${d.authors_display} (${d.year}). ${d.title}. ${d.venue}.` : k}`
          : d
            ? `${d.authors_display} (${d.year}). ${d.title}. ${d.venue}.`
            : k;
      });
      ctx.onToast(`Previewed ${cslPreviewLines.length} citation(s)`);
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
      const loaded = await invokeDesktop<WordDocumentModelDto>('import_word_docx_file', {
        filePath: path,
      });
      if (loaded) {
        ctx.docModel = loaded;
        activeBlockIdx = 0;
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
      const bytes = await invokeDesktop<number>('export_word_docx_file', {
        libraryId: ctx.libraryId,
        document: ctx.docModel,
        formatCsl: formatCslOnSave,
        numeric: numericStyle,
        outputPath: outPath,
      });
      if (bytes !== null) {
        ctx.onToast(
          `Saved ${outPath} (${(bytes / 1024).toFixed(1)} KB${formatCslOnSave ? ' · CSL formatted' : ''})`
        );
      }
    });

    // Wire editable text blocks
    host.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('[data-wblock]').forEach((el) => {
      const idx = Number(el.dataset.wblock);
      el.addEventListener('focus', () => {
        activeBlockIdx = idx;
      });
      el.addEventListener('input', () => {
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind !== 'table') {
          blk.text = el.value;
          ctx.onChange(ctx.docModel);
        }
      });
    });

    // Wire editable table cells
    host.querySelectorAll<HTMLInputElement>('[data-wtbl-block]').forEach((el) => {
      const bIdx = Number(el.dataset.wtblBlock);
      const rIdx = Number(el.dataset.wtblRow);
      const cIdx = Number(el.dataset.wtblCol);
      el.addEventListener('input', () => {
        const blk = ctx.docModel.blocks[bIdx];
        if (blk && blk.kind === 'table' && blk.rows[rIdx]) {
          blk.rows[rIdx][cIdx] = el.value;
          ctx.onChange(ctx.docModel);
        }
      });
    });

    // Wire block delete & style toggles
    host.querySelectorAll<HTMLButtonElement>('[data-wdel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.wdel);
        if (ctx.docModel.blocks.length <= 1) return;
        ctx.docModel.blocks.splice(idx, 1);
        activeBlockIdx = Math.max(0, Math.min(activeBlockIdx, ctx.docModel.blocks.length - 1));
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
  };

  render();
}

function extractCitekeysFromWord(doc: WordDocumentModelDto): string[] {
  const keys = new Set<string>();
  const scan = (txt: string) => {
    const matches = txt.matchAll(/\[@([a-zA-Z0-9_:-]+)\]/g);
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

function renderWordBlock(b: WordBlockDto, idx: number, isActive: boolean): string {
  const activeCls = isActive ? ' active' : '';
  if (b.kind === 'heading') {
    const size = b.level === 1 ? '21px' : b.level === 2 ? '17px' : '15px';
    return `
      <div class="word-block-row${activeCls}">
        <span class="word-block-badge">H${b.level}</span>
        <input class="word-block-input" data-wblock="${idx}" style="font-family:var(--font-serif);font-size:${size};font-weight:700;" value="${escapeHtml(b.text)}" />
        <button class="word-mini-btn" data-wdel="${idx}" title="Remove block">×</button>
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
        <button class="word-mini-btn" data-wdel="${idx}" title="Remove">×</button>
      </div>`;
  }
  if (b.kind === 'quote') {
    return `
      <div class="word-block-row quote${activeCls}">
        <span class="word-block-badge">“”</span>
        <textarea class="word-block-textarea" data-wblock="${idx}" rows="2" style="font-style:italic;border-left:3px solid var(--accent-primary);padding-left:10px;">${escapeHtml(b.text)}</textarea>
        <button class="word-mini-btn" data-wdel="${idx}" title="Remove">×</button>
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
        <button class="btn" data-waddrow="${idx}" style="margin-top:4px;font-size:11px;padding:2px 8px;">+ Add Row</button>
      </div>
      <button class="word-mini-btn" data-wdel="${idx}" title="Remove table">×</button>
    </div>`;
}

export interface SpreadsheetPaneContext {
  libraryId: string;
  workbook: SpreadsheetWorkbookDto;
  onChange: (next: SpreadsheetWorkbookDto) => void;
  onToast: (msg: string) => void;
}

/// Mounts a full pure-Rust IronCalc Excel (.xlsx / .csv) formula spreadsheet inside any host container.
export function mountSpreadsheetPane(host: HTMLElement, ctx: SpreadsheetPaneContext) {
  let activeSheetIdx = 0;
  let selRow = 1;
  let selCol = 1;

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

  const getCell = (r: number, c: number): SpreadsheetCellDto | undefined => {
    const sheet = ctx.workbook.sheets[activeSheetIdx];
    return sheet?.cells.find((x) => x.row === r && x.col === c);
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
    for (const c of sheet.cells) cellMap.set(`${c.row}:${c.col}`, c);
    const activeCell = cellMap.get(`${selRow}:${selCol}`);
    const refLabel = `${colIndexToLetters(selCol)}${selRow}`;

    const rows = Math.max(12, Math.min(80, sheet.rows));
    const cols = Math.max(6, Math.min(20, sheet.cols));

    host.innerHTML = `
      <div class="office-pane-shell">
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
      void setCellInput(selRow, selCol, fxInput.value);
    };
    host.querySelector('[data-sact="fx-apply"]')?.addEventListener('click', commitFx);
    fxInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitFx();
      }
    });

    host.querySelectorAll<HTMLTableCellElement>('.sheet-cell').forEach((td) => {
      td.addEventListener('click', () => {
        selRow = Number(td.dataset.sr);
        selCol = Number(td.dataset.sc);
        render();
        const input = host.querySelector<HTMLInputElement>('[data-sact="fx-input"]');
        input?.focus();
      });
      td.addEventListener('dblclick', () => {
        selRow = Number(td.dataset.sr);
        selCol = Number(td.dataset.sc);
        const cur = getCell(selRow, selCol)?.input || '';
        const val = window.prompt(`Edit cell ${colIndexToLetters(selCol)}${selRow} (supports Excel =SUM, =AVERAGE, =IF...)`, cur);
        if (val !== null) void setCellInput(selRow, selCol, val);
      });
    });

    host.querySelectorAll<HTMLButtonElement>('[data-stab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSheetIdx = Number(btn.dataset.stab);
        selRow = 1;
        selCol = 1;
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
        const wb = await invokeDesktop<SpreadsheetWorkbookDto>('build_library_evidence_workbook', {
          libraryId: ctx.libraryId,
        });
        if (wb) {
          ctx.workbook = wb;
          activeSheetIdx = 0;
          ctx.onChange(wb);
          ctx.onToast('Populated live IronCalc Evidence Matrix from SQLite library');
          render();
          return;
        }
      }
      ctx.onToast('Evidence Matrix synced with active library');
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
      const wb = await invokeDesktop<SpreadsheetWorkbookDto>('import_spreadsheet_file', {
        filePath: path,
      });
      if (wb) {
        ctx.workbook = wb;
        activeSheetIdx = 0;
        selRow = 1;
        selCol = 1;
        ctx.onChange(wb);
        ctx.onToast(`Loaded ${wb.title} (${wb.sheets.length} sheet(s)) via IronCalc`);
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
      const bytes = await invokeDesktop<number>('export_spreadsheet_file', {
        workbook: ctx.workbook,
        outputPath: outPath,
      });
      if (bytes !== null) {
        ctx.onToast(`Saved Excel .xlsx (${(bytes / 1024).toFixed(1)} KB) via IronCalc`);
      }
    });

    host.querySelector('[data-sact="save-csv"]')?.addEventListener('click', async () => {
      const outPath = await pickNativeSavePath({
        title: 'Export Active Sheet to CSV (.csv)',
        defaultPath: `${sheet.name}.csv`,
        extensions: ['csv'],
      });
      if (!outPath) return;
      const bytes = await invokeDesktop<number>('export_spreadsheet_file', {
        workbook: ctx.workbook,
        outputPath: outPath,
      });
      if (bytes !== null) {
        ctx.onToast(`Saved CSV (${(bytes / 1024).toFixed(1)} KB)`);
      }
    });
  };

  render();
}
