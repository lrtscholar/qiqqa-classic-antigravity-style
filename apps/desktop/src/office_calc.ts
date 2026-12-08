// Calc statistical sheet and publication chart studio UI.
import { colIdxToLabel, evaluateSpreadsheetGrid } from './office_calc_engine';
import type { AcademicOfficeStatsCtx, OfficeStatsPersistedState } from './office_types';
import { buildCalcChartSvg } from './office_calc_chart';
import { computeCalcPivot, detectDataEndRow } from './office_calc_model';
import { renderCalcSheet } from './office_calc_view';
import { wireCalcSheet } from './office_calc_wiring';

// ============================================================================
// Sub-Workbench 2: Calc Statistical Sheet & Publication SVG Chart Studio
// ============================================================================

export function renderCalcSubSuite(
  host: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const c = state.calc;
  const evaluated = evaluateSpreadsheetGrid(c);
  const endDataRow = detectDataEndRow(c);

  // Per-column min/max across data rows for conditional color scale
  const colMinMax = new Map<number, { min: number; max: number }>();
  for (let col = 1; col <= c.colCount; col++) {
    const nums: number[] = [];
    for (let r = 2; r <= endDataRow; r++) {
      const v = Number(evaluated[`${r}:${col}`]);
      if (evaluated[`${r}:${col}`] !== '' && Number.isFinite(v)) nums.push(v);
    }
    if (nums.length >= 2) {
      colMinMax.set(col, { min: Math.min(...nums), max: Math.max(...nums) });
    }
  }

  // Summary Pivot Grouping (data rows only)
  const pivotRows = computeCalcPivot(c, evaluated);

  // Chart SVG & OLS diagnostics
  const chartOut = buildCalcChartSvg(c, evaluated);

  const selAddr = `${colIdxToLabel(c.selectedCol)}${c.selectedRow}`;
  const selRaw = c.cells[`${c.selectedRow}:${c.selectedCol}`] ?? '';
  const selEval = evaluated[`${c.selectedRow}:${c.selectedCol}`] ?? '';
  renderCalcSheet({ c, chartOut, colMinMax, ctx, endDataRow, evaluated, host, pivotRows, selAddr, selEval, selRaw });
  wireCalcSheet({ c, chartOut, ctx, evaluated, host, pivotRows, rerenderAll, state });
}

export * from './office_calc_model';
export * from './office_calc_chart';
