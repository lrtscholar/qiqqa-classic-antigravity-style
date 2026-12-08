// Calc sheet model helpers: colour scales, FODS/CSV/TSV export, pivot summaries and data-range detection.

import { computeDescriptives } from './office_math';
import type { CalcState, ColorScaleId } from './office_types';
import { escapeXml } from './office_util';

export function computeScaleColor(norm01: number, scale: ColorScaleId): { bg: string; fg: string } | null {
  if (scale === 'none' || !Number.isFinite(norm01)) return null;
  const t = Math.max(0, Math.min(1, norm01));
  if (scale === 'viridis') {
    // 5-stop Viridis interpolation (#440154 -> #3b528b -> #21918c -> #5ec962 -> #fde725)
    const stops: [number, number, number][] = [
      [68, 1, 84],
      [59, 82, 139],
      [33, 145, 140],
      [94, 201, 98],
      [253, 231, 37],
    ];
    const pos = t * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(pos));
    const f = pos - i;
    const r = Math.round(stops[i][0] + f * (stops[i + 1][0] - stops[i][0]));
    const g = Math.round(stops[i][1] + f * (stops[i + 1][1] - stops[i][1]));
    const b = Math.round(stops[i][2] + f * (stops[i + 1][2] - stops[i][2]));
    return { bg: `rgba(${r},${g},${b},0.34)`, fg: 'inherit' };
  }
  if (scale === 'coolwarm') {
    const r = Math.round(59 + t * (220 - 59));
    const g = Math.round(130 + (1 - Math.abs(t - 0.5) * 2) * 95 - t * 40);
    const b = Math.round(246 - t * (246 - 48));
    return { bg: `rgba(${r},${g},${b},0.30)`, fg: 'inherit' };
  }
  // Green-Yellow-Red
  const r = t < 0.5 ? Math.round(34 + t * 2 * (234 - 34)) : 234;
  const g = t < 0.5 ? 197 : Math.round(179 - (t - 0.5) * 2 * (179 - 55));
  const b = 65;
  return { bg: `rgba(${r},${g},${b},0.30)`, fg: 'inherit' };
}

export function buildCalcFodsXml(c: CalcState, evaluated: Record<string, string>): string {
  let rowsXml = '';
  for (let r = 1; r <= c.rowCount; r++) {
    let cellsXml = '';
    for (let col = 1; col <= c.colCount; col++) {
      const raw = c.cells[`${r}:${col}`] ?? '';
      const disp = evaluated[`${r}:${col}`] ?? '';
      const numVal = Number(disp);
      const isNum = disp !== '' && Number.isFinite(numVal);
      const formulaAttr = raw.startsWith('=') ? ` table:formula="of:${escapeXml(raw)}"` : '';
      const valAttr = isNum
        ? ` office:value-type="float" office:value="${numVal}"`
        : ` office:value-type="string"`;
      cellsXml += `<table:table-cell${valAttr}${formulaAttr}><text:p>${escapeXml(disp)}</text:p></table:table-cell>`;
    }
    rowsXml += `<table:table-row>${cellsXml}</table:table-row>\n        `;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2"
  office:version="1.3"
  office:mimetype="application/vnd.oasis.opendocument.spreadsheet">
  <office:body>
    <office:spreadsheet>
      <table:table table:name="${escapeXml(c.sheetName)}">
        ${rowsXml}
      </table:table>
    </office:spreadsheet>
  </office:body>
</office:document>`;
}

export function buildDelimitedFromCalc(c: CalcState, evaluated: Record<string, string>, sep: ',' | '\t'): string {
  const lines: string[] = [];
  for (let r = 1; r <= c.rowCount; r++) {
    const rowVals: string[] = [];
    let anyNonEmpty = false;
    for (let col = 1; col <= c.colCount; col++) {
      const v = evaluated[`${r}:${col}`] ?? '';
      if (v !== '') anyNonEmpty = true;
      rowVals.push(sep === ',' && (v.includes(',') || v.includes('"')) ? `"${v.replace(/"/g, '""')}"` : v);
    }
    if (anyNonEmpty) lines.push(rowVals.join(sep));
  }
  return lines.join('\n');
}

const SUMMARY_LABEL_RE = /^(?:(?:MEAN|MEDIAN|SD|STDEV|OLS|REGRESSION|SUMMARY|TOTAL|TESTS)\b|N \()/i;

/**
 * Last data row of the sheet. The data block ends at the first summary row: a row whose first cell is a
 * summary label, or whose remaining non-empty cells are all formulas.
 */
/** Groups the data rows by the pivot column and summarises the value column (summary rows are excluded). */
export function computeCalcPivot(
  c: Pick<CalcState, 'cells' | 'rowCount' | 'colCount' | 'pivotGroupCol' | 'pivotValueCol'>,
  evaluated: Record<string, string>
) {
  const endDataRow = detectDataEndRow(c);
  const pivotMap = new Map<string, number[]>();
  for (let r = 2; r <= endDataRow; r++) {
    const grp = (evaluated[`${r}:${c.pivotGroupCol}`] ?? '').trim() || '(Blank)';
    const valStr = evaluated[`${r}:${c.pivotValueCol}`] ?? '';
    const val = Number(valStr);
    if (valStr !== '' && Number.isFinite(val)) {
      const arr = pivotMap.get(grp) ?? [];
      arr.push(val);
      pivotMap.set(grp, arr);
    }
  }
  return Array.from(pivotMap.entries()).map(([grp, vals]) => ({ grp, d: computeDescriptives(vals) }));
}

export function detectDataEndRow(c: Pick<CalcState, 'cells' | 'rowCount' | 'colCount'>): number {
  let maxRow = 1;
  for (let r = 2; r <= c.rowCount; r++) {
    const col1 = (c.cells[`${r}:1`] ?? '').trim();
    if (SUMMARY_LABEL_RE.test(col1)) break;
    const rest: string[] = [];
    for (let col = 2; col <= c.colCount; col++) {
      const raw = (c.cells[`${r}:${col}`] ?? '').trim();
      if (raw !== '') rest.push(raw);
    }
    if (col1 !== '' && rest.length > 0 && rest.every((v) => v.startsWith('='))) break;
    let hasRawData = false;
    for (let col = 1; col <= c.colCount; col++) {
      const raw = (c.cells[`${r}:${col}`] ?? '').trim();
      if (raw !== '' && !raw.startsWith('=')) hasRawData = true;
    }
    if (hasRawData) maxRow = r;
  }
  return Math.max(2, maxRow);
}
