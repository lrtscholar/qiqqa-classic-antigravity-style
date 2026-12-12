// IronCalc spreadsheet (.xlsx/.csv) editor pane.

import {
  desktopStep,
  invokeDesktop,
  isTauriRuntime,
  pickNativeFiles,
  pickNativeSavePath,
  type DocRecord,
  type SpreadsheetCellDto,
  type SpreadsheetWorkbookDto,
} from './bridge';
import { escapeHtml } from './html_util';
import { mountOfficeRecovery } from './office_file';
import { OFFICE_WRITERS } from './office_store_lock';
import { colIndexToLetters, createDefaultSpreadsheet, evaluateWorkbookFallback } from './office_models';

export interface SpreadsheetPaneContext {
  libraryId: string;
  workbook: SpreadsheetWorkbookDto;
  onChange: (next: SpreadsheetWorkbookDto, previous: SpreadsheetWorkbookDto) => void;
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

  // A split pane has its own comparison copy. An evaluation or import may
  // replace that object, so pass the old identity to the guarded writer.
  const save = (next = ctx.workbook) => {
    const previous = ctx.workbook;
    ctx.workbook = next;
    ctx.onChange(next, previous);
  };

  const currentPane = () => {
    const before = JSON.stringify(ctx.workbook);
    const pane = host.querySelector('.office-pane-shell');
    return () => pane?.isConnected && before === JSON.stringify(ctx.workbook);
  };

  const evalAndRender = async () => {
    if (isTauriRuntime()) {
      // A native evaluation can return after a new sheet has opened or
      // another cell has changed. Save the input before waiting for Rust.
      save();
      const current = currentPane();
      const evaluated = await invokeDesktop<SpreadsheetWorkbookDto>(
        'evaluate_spreadsheet_workbook',
        { workbook: ctx.workbook }
      );
      if (!current()) return;
      if (evaluated) {
        save(evaluated);
        render();
        return;
      }
    }
    save(evaluateWorkbookFallback(ctx.workbook));
    render();
  };

  const editCell = (r: number, c: number, val: string) => {
    const sheet = ctx.workbook.sheets[activeSheetIdx];
    if (!sheet) return;
    const existing = sheet.cells.find((x) => x.row === r && x.col === c);
    const mode = host.querySelector<HTMLSelectElement>('[data-sact="cell-mode"]');
    const literal = mode?.value === 'text';
    if (existing) {
      existing.literal = val !== '' && literal;
      existing.input = val;
      existing.display = val;
    } else if (val !== '') {
      sheet.cells.push({ row: r, col: c, input: val, display: val, literal });
    }
    if (r > sheet.rows) sheet.rows = r;
    if (c > sheet.cols) sheet.cols = c;
  };

  const setCellInput = async (r: number, c: number, val: string) => {
    editCell(r, c, val);
    await evalAndRender();
  };

  const render = () => {
    if (!ctx.workbook.sheets[activeSheetIdx]) activeSheetIdx = 0;
    const sheet = ctx.workbook.sheets[activeSheetIdx];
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
      <div class="is-f9b4dcd office-pane-shell" tabindex="0" id="sheet-focus-shell">
        <div class="office-toolbar">
          <button class="btn btn-primary" data-sact="fill-lib">Fill from Library</button>
          <button class="btn" data-sact="open-xlsx">Open .xlsx / .csv</button>
          <button class="btn" data-sact="save-xlsx">Save .xlsx</button>
          <button class="btn" data-sact="save-csv">Save .csv</button>
          <button class="btn" data-sact="add-row">+ Row</button>
          <button class="btn" data-sact="add-col">+ Col</button>
          <button class="btn" data-sact="add-sheet">+ Sheet</button>
          <span class="is-6d00061 pill">IronCalc Rust · 300+ Excel Formulas</span>
        </div>

        <div class="sheet-formula-bar">
          <span class="sheet-ref-badge">${escapeHtml(refLabel)}</span>
          <span class="is-9ed4715">fx</span>
          <select data-sact="cell-mode" aria-label="Cell format" title="Text preserves quotes. Auto calculates formulas and recognizes numbers.">
            <option value="auto">Auto</option>
            <option value="text">Text</option>
          </select>
          <textarea rows="1" class="sheet-fx-input" data-sact="fx-input" aria-label="Cell ${escapeHtml(refLabel)} value or formula" placeholder="Value or formula · Shift+Enter for a new line"></textarea>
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
                    const isFormula = !cell?.literal && cell?.input.trim().startsWith('=');
                    const isHdr = r === 1;
                    if (selected && inlineEditing) {
                      return `<td class="is-41d7d7e sheet-cell selected${isHdr ? ' hdr' : ''}" data-sr="${r}" data-sc="${c}">
                        <textarea id="sheet-inline-editor" aria-label="Edit ${escapeHtml(refLabel)}" rows="1" class="is-d7f7e98"></textarea>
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

    mountOfficeRecovery(host.querySelector<HTMLElement>('.office-pane-shell')!, OFFICE_WRITERS.workbook, render);
    const fxInput = host.querySelector<HTMLTextAreaElement>('[data-sact="fx-input"]');
    // Set the property after mounting. HTML drops an initial line break in a textarea.
    if (fxInput) fxInput.value = activeCell?.input ?? '';
    const mode = host.querySelector<HTMLSelectElement>('[data-sact="cell-mode"]');
    if (mode) {
      mode.value = activeCell?.literal ? 'text' : 'auto';
      mode.addEventListener('change', () => {
        if (fxInput && (activeCell || fxInput.value)) {
          void setCellInput(selRow, selCol, fxInput.value).then(() => {
            host.querySelector<HTMLSelectElement>('[data-sact="cell-mode"]')?.focus({ preventScroll: true });
          });
        }
      });
    }
    // The toolbar or the Clipboard shortcut can remount this pane before
    // Apply. Save the exact text now and leave recalculation to Apply.
    fxInput?.addEventListener('input', () => {
      editCell(selRow, selCol, fxInput.value);
      save();
    });
    const commitFx = () => {
      if (!fxInput) return;
      inlineEditing = false;
      void setCellInput(selRow, selCol, fxInput.value);
    };
    host.querySelector('[data-sact="fx-apply"]')?.addEventListener('click', commitFx);
    fxInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.shiftKey) return;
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

    const inlineInp = host.querySelector<HTMLTextAreaElement>('#sheet-inline-editor');
    if (inlineInp) {
      inlineInp.value = activeCell?.input ?? '';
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
        if (e.key === 'Enter' && e.shiftKey) return;
        if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'v') {
          finishInline(true);
        } else if (e.key === 'Enter') {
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
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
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
      save();
      render();
    });
    host.querySelector('[data-sact="add-col"]')?.addEventListener('click', () => {
      sheet.cols += 2;
      save();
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
      save();
      render();
    });

    host.querySelector('[data-sact="fill-lib"]')?.addEventListener('click', async () => {
      if (isTauriRuntime()) {
        const current = currentPane();
        const step = await desktopStep<SpreadsheetWorkbookDto>(
          'build_library_evidence_workbook',
          { libraryId: ctx.libraryId },
          'fill the matrix from the library',
          ctx.onToast
        );
        if (!step.ok || !current()) return;
        activeSheetIdx = 0;
        save(step.value);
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
      save(evaluateWorkbookFallback(createDefaultSpreadsheet(docs, rows)));
      activeSheetIdx = 0;
      ctx.onToast(`Filled the Evidence Matrix with ${rows} document${rows === 1 ? '' : 's'} from the library.`);
      render();
    });

    host.querySelector('[data-sact="open-xlsx"]')?.addEventListener('click', async () => {
      const current = currentPane();
      const paths = await pickNativeFiles({
        title: 'Open Excel (.xlsx) or CSV (.csv) Spreadsheet',
        multiple: false,
        extensions: ['xlsx', 'csv'],
      });
      const path = paths?.[0];
      if (!path || !current()) return;
      const res = await desktopStep<SpreadsheetWorkbookDto>('import_spreadsheet_file', { filePath: path }, 'open the spreadsheet', ctx.onToast);
      const wb = res.ok ? res.value : null;
      if (wb && current()) {
        activeSheetIdx = 0;
        selRow = 1;
        selCol = 1;
        save(wb);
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
