// Calc sheet event wiring: formula bar, cell selection, data loading and paste, exports, chart options and pivot export.

import { markHorizontalOverflow } from './scroll_cue';
import { downloadSvgAsPng, triggerBinaryDownload, triggerBlobDownload } from './office_download';
import { figurePushMessage, pushFigureToSlides } from './office_figure_push';
import { buildCalcXlsx, readXlsxFile } from './office_xlsx';
import { fmtNum } from './office_math';
import { calcFilePrefix, createDefaultCalcCells, saveState } from './office_state';
import type { AcademicOfficeStatsCtx, CalcChartKind, ColorScaleId, OfficeStatsPersistedState } from './office_types';
import { copyText } from './copy_text';
import { buildCalcFodsXml, buildDelimitedFromCalc } from './office_calc_model';
import type { OlsResult } from './office_math';
import type { CalcState } from './office_types';
import type { DescriptiveSummary } from './office_math';

/** Wires the Calc sheet rendered by renderCalcSheet. */
export function wireCalcSheet({
  c,
  chartOut,
  ctx,
  evaluated,
  host,
  pivotRows,
  rerenderAll,
  state,
}: {
  c: CalcState;
  chartOut: { svg: string; olsSummary: OlsResult | null; };
  ctx: AcademicOfficeStatsCtx;
  evaluated: Record<string, string>;
  host: HTMLElement;
  pivotRows: { grp: string; d: DescriptiveSummary }[];
  rerenderAll: () => void;
  state: OfficeStatsPersistedState;
}) {
  // Wire formula bar & cells
  host.querySelectorAll<HTMLElement>('.aos-calc-wrap').forEach(markHorizontalOverflow);
  const fbar = host.querySelector<HTMLInputElement>('#aos-c-fbar');
  const commitFormulaBar = () => {
    if (!fbar) return;
    c.cells[`${c.selectedRow}:${c.selectedCol}`] = fbar.value;
    saveState(state);
    rerenderAll();
  };
  host.querySelector<HTMLButtonElement>('#aos-c-apply-cell')?.addEventListener('click', commitFormulaBar);
  fbar?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      commitFormulaBar();
    }
  });

  host.querySelectorAll<HTMLElement>('[data-cr]').forEach((cellEl) => {
    cellEl.addEventListener('click', () => {
      c.selectedRow = Number(cellEl.dataset.cr) || 1;
      c.selectedCol = Number(cellEl.dataset.cc) || 1;
      saveState(state);
      rerenderAll();
      setTimeout(() => host.querySelector<HTMLInputElement>('#aos-c-fbar')?.focus(), 0);
    });
  });

  host.querySelector<HTMLButtonElement>('#aos-c-add-row')?.addEventListener('click', () => {
    c.rowCount += 1;
    saveState(state);
    rerenderAll();
  });
  host.querySelector<HTMLButtonElement>('#aos-c-add-col')?.addEventListener('click', () => {
    c.colCount += 1;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLSelectElement>('#aos-c-scale')?.addEventListener('change', (e) => {
    c.colorScale = (e.target as HTMLSelectElement).value as ColorScaleId;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-c-load-panel')?.addEventListener('click', () => {
    c.cells = createDefaultCalcCells();
    c.rowCount = 18;
    c.colCount = 8;
    saveState(state);
    ctx.onToast('Loaded Firm R&D Productivity Panel dataset.');
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-c-load-vault')?.addEventListener('click', () => {
    if (ctx.docs.length === 0) {
      ctx.onToast('Vault has 0 documents; keeping sample empirical dataset.');
      return;
    }
    const nextCells: Record<string, string> = {
      '1:1': 'Stage',
      '1:2': 'Citekey',
      '1:3': 'Year',
      '1:4': 'Pages',
      '1:5': 'Rating',
      '1:6': 'Title_Len',
    };
    const slice = ctx.docs.slice(0, 20);
    slice.forEach((d, idx) => {
      const r = idx + 2;
      nextCells[`${r}:1`] = d.reading_stage || 'unread';
      nextCells[`${r}:2`] = `@${d.citekey}`;
      // Missing values stay blank so AVERAGE skips them instead of averaging made-up numbers.
      nextCells[`${r}:3`] = d.year ? String(d.year) : '';
      nextCells[`${r}:4`] = d.page_or_spine_cnt ? String(d.page_or_spine_cnt) : '';
      nextCells[`${r}:5`] = d.rating ? String(d.rating) : '';
      nextCells[`${r}:6`] = String(d.title.length);
    });
    const sr = slice.length + 2;
    nextCells[`${sr}:1`] = 'MEAN';
    nextCells[`${sr}:2`] = `=COUNT(C2:C${sr - 1})`;
    nextCells[`${sr}:3`] = `=AVERAGE(C2:C${sr - 1})`;
    nextCells[`${sr}:4`] = `=AVERAGE(D2:D${sr - 1})`;
    nextCells[`${sr}:5`] = `=AVERAGE(E2:E${sr - 1})`;
    nextCells[`${sr}:6`] = `=CORREL(D2:D${sr - 1}, E2:E${sr - 1})`;
    c.cells = nextCells;
    c.rowCount = sr + 1;
    c.colCount = 6;
    c.chartXCol = 4;
    c.chartYCol = 5;
    c.pivotGroupCol = 1;
    c.pivotValueCol = 4;
    saveState(state);
    ctx.onToast(`Populated spreadsheet from ${slice.length} vault documents.`);
    rerenderAll();
  });

  // CSV / TSV paste & file import
  const pasteDrawer = host.querySelector<HTMLElement>('#aos-c-paste-drawer');
  host.querySelector<HTMLButtonElement>('#aos-c-paste-btn')?.addEventListener('click', () => {
    if (pasteDrawer) pasteDrawer.style.display = pasteDrawer.style.display === 'none' ? 'block' : 'none';
  });

  const applyCsvText = (rawText: string) => {
    const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return;
    const sep = lines[0].includes('\t') ? '\t' : ',';
    const nextCells: Record<string, string> = {};
    let maxC = 1;
    lines.forEach((ln, rIdx) => {
      const cols = ln.split(sep).map((s) => s.trim().replace(/^"|"$/g, ''));
      maxC = Math.max(maxC, cols.length);
      cols.forEach((v, cIdx) => {
        nextCells[`${rIdx + 1}:${cIdx + 1}`] = v;
      });
    });
    c.cells = nextCells;
    c.rowCount = Math.max(12, lines.length + 2);
    c.colCount = Math.max(4, maxC);
    saveState(state);
    ctx.onToast(`Imported ${lines.length} rows × ${maxC} columns.`);
    rerenderAll();
  };

  host.querySelector<HTMLButtonElement>('#aos-c-paste-commit')?.addEventListener('click', () => {
    const txt = host.querySelector<HTMLTextAreaElement>('#aos-c-paste-ta')?.value ?? '';
    applyCsvText(txt);
  });

  host.querySelector<HTMLInputElement>('#aos-c-file-in')?.addEventListener('change', (ev) => {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => applyCsvText(String(reader.result ?? ''));
    reader.readAsText(f);
  });

  // Exports
  host.querySelector<HTMLButtonElement>('#aos-c-exp-xlsx')?.addEventListener('click', () => {
    const out = buildCalcXlsx(c, evaluated);
    triggerBinaryDownload(`${calcFilePrefix()}${c.sheetName}.xlsx`, out.bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    ctx.onToast(
      out.valueOnly > 0
        ? `Exported Excel .xlsx. ${out.valueOnly} formula${out.valueOnly === 1 ? ' uses a function' : 's use functions'} Excel lacks, so ${out.valueOnly === 1 ? 'it was' : 'they were'} saved as values.`
        : 'Exported Excel .xlsx with live formulas.'
    );
  });
  host.querySelector<HTMLInputElement>('#aos-c-xlsx-in')?.addEventListener('change', async (ev) => {
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const sheet = await readXlsxFile(new Uint8Array(await f.arrayBuffer()));
      if (sheet.rowCount === 0) {
        ctx.onToast(`The first worksheet of ${f.name} is empty.`);
        return;
      }
      c.cells = sheet.cells;
      c.sheetName = sheet.sheetName.slice(0, 40) || c.sheetName;
      c.rowCount = Math.max(12, sheet.rowCount + 2);
      c.colCount = Math.max(4, sheet.colCount);
      saveState(state);
      ctx.onToast(`Opened ${f.name}: ${sheet.rowCount} rows × ${sheet.colCount} columns from “${sheet.sheetName}”.`);
      rerenderAll();
    } catch (err) {
      ctx.onToast(`Could not open ${f.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
  host.querySelector<HTMLButtonElement>('#aos-c-exp-fods')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}.fods`, buildCalcFodsXml(c, evaluated), 'application/vnd.oasis.opendocument.spreadsheet+xml');
    ctx.onToast('Exported LibreOffice Calc (.fods) spreadsheet with live formulas');
  });
  host.querySelector<HTMLButtonElement>('#aos-c-exp-csv')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}.csv`, buildDelimitedFromCalc(c, evaluated, ','), 'text/csv;charset=utf-8');
    ctx.onToast('Exported .csv spreadsheet');
  });
  host.querySelector<HTMLButtonElement>('#aos-c-exp-tsv')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}.tsv`, buildDelimitedFromCalc(c, evaluated, '\t'), 'text/tab-separated-values;charset=utf-8');
    ctx.onToast('Exported .tsv spreadsheet');
  });

  // Chart & Pivot controls
  host.querySelector<HTMLSelectElement>('#aos-c-ckind')?.addEventListener('change', (e) => { c.chartKind = (e.target as HTMLSelectElement).value as CalcChartKind; saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-cx')?.addEventListener('change', (e) => { c.chartXCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-cy')?.addEventListener('change', (e) => { c.chartYCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-cg')?.addEventListener('change', (e) => { c.chartGroupCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-pgrp')?.addEventListener('change', (e) => { c.pivotGroupCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-pval')?.addEventListener('change', (e) => { c.pivotValueCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });

  host.querySelector<HTMLButtonElement>('#aos-c-dl-svg')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}_${c.chartKind}.svg`, chartOut.svg, 'image/svg+xml;charset=utf-8');
    ctx.onToast('Downloaded vector SVG chart');
  });
  host.querySelector<HTMLButtonElement>('#aos-c-dl-png')?.addEventListener('click', () => {
    downloadSvgAsPng(chartOut.svg, `${c.sheetName}_${c.chartKind}.png`, ctx.onToast);
  });
  host.querySelector<HTMLButtonElement>('#aos-c-push-slide')?.addEventListener('click', () => {
    const r = pushFigureToSlides(state, { svg: chartOut.svg, title: c.chartTitle || `${c.sheetName} chart`, caption: `Source: ${c.sheetName} (Calc)` });
    saveState(state);
    ctx.onToast(figurePushMessage('the chart', r));
  });

  host.querySelector<HTMLButtonElement>('#aos-c-pivot-tex')?.addEventListener('click', async () => {
    const texRows = pivotRows
      .map((r) => `${r.grp} & ${r.d.n} & ${fmtNum(r.d.mean, 2)} & ${fmtNum(r.d.sd, 2)} & ${fmtNum(r.d.median, 2)} \\\\`)
      .join('\n');
    const tex = `\\begin{tabular}{lrrrr}\n\\toprule\nGroup & $N$ & Mean & SD & Median \\\\\n\\midrule\n${texRows}\n\\bottomrule\n\\end{tabular}`;
    triggerBlobDownload(`${c.sheetName}_pivot.tex`, tex, 'application/x-tex');
    const copied = await copyText(tex);
    ctx.onToast(
      copied.ok
        ? 'Exported the LaTeX booktabs summary pivot table and copied it to the clipboard.'
        : `Exported the LaTeX booktabs summary pivot table. It was not copied to the clipboard: ${copied.error}`
    );
  });
}
