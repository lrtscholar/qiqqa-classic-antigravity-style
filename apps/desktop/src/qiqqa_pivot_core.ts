// Pure pivot-report logic for the Classic Qiqqa LibraryPivotReportControl: axis values, cross-tab grid and export matrix.

import type { DocRecord } from './bridge';

export type PivotAxis =
  | 'ReadingStage'
  | 'Year'
  | 'Rating'
  | 'Tag'
  | 'AutoTag'
  | 'Author'
  | 'Publication'
  | 'Format';

export interface QiqqaPivotState {
  rowAxis: PivotAxis;
  colAxis: PivotAxis;
  identifier: 'Count' | 'CiteKey' | 'Title';
}

export function createDefaultPivotState(): QiqqaPivotState {
  return {
    rowAxis: 'ReadingStage',
    colAxis: 'Year',
    identifier: 'Count',
  };
}

export function axisValuesForDoc(d: DocRecord, axis: PivotAxis): string[] {
  switch (axis) {
    case 'ReadingStage':
      return [d.reading_stage || 'Unread'];
    case 'Year':
      return [d.year ? String(d.year) : 'n.d.'];
    case 'Rating':
      return [d.rating > 0 ? `${d.rating}★` : 'Unrated'];
    case 'Tag':
      return d.tags.length > 0 ? d.tags : ['(untagged)'];
    case 'AutoTag':
      return d.auto_tags.length > 0 ? d.auto_tags.slice(0, 3) : ['(none)'];
    case 'Author':
      return d.authors_display
        .split(/;| and /i)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 2);
    case 'Publication':
      return [d.venue || '(unknown)'];
    case 'Format':
      return [d.doc_kind.toUpperCase()];
  }
}

export interface PivotGrid {
  rowKeys: string[];
  colKeys: string[];
  grid: Map<string, DocRecord[]>;
}

/** Cross-tabulates documents by the row and column axes (at most 24 rows and 16 columns, sorted). */
export function buildPivotGrid(docs: DocRecord[], rowAxis: PivotAxis, colAxis: PivotAxis): PivotGrid {
  const rowSet = new Set<string>();
  const colSet = new Set<string>();
  const grid = new Map<string, DocRecord[]>();

  for (const d of docs) {
    const rVals = axisValuesForDoc(d, rowAxis);
    const cVals = axisValuesForDoc(d, colAxis);
    for (const rv of rVals) {
      rowSet.add(rv);
      for (const cv of cVals) {
        colSet.add(cv);
        const key = pivotCellKey(rv, cv);
        const arr = grid.get(key) ?? [];
        arr.push(d);
        grid.set(key, arr);
      }
    }
  }

  const rowKeys = Array.from(rowSet).sort().slice(0, 24);
  const colKeys = Array.from(colSet).sort().slice(0, 16);
  return { rowKeys, colKeys, grid };
}

export function pivotCellKey(rowKey: string, colKey: string): string {
  return `${rowKey}|||${colKey}`;
}

/** Count matrix for spreadsheet export: a header row, then one row of counts per row key. */
export function pivotCountMatrix(p: PivotGrid, rowAxis: PivotAxis, colAxis: PivotAxis): string[][] {
  const matrix: string[][] = [[`${rowAxis}\\${colAxis}`, ...p.colKeys]];
  for (const rk of p.rowKeys) {
    matrix.push([rk, ...p.colKeys.map((ck) => String((p.grid.get(pivotCellKey(rk, ck)) ?? []).length))]);
  }
  return matrix;
}
