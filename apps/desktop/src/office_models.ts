// Office pane models: default Word document and spreadsheet, column letters and the formula fallback evaluator.

import type { DocRecord, SpreadsheetCellDto, SpreadsheetWorkbookDto, WordDocumentModelDto } from './bridge';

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
      { row: r, col: 1, input: `@${d.citekey}`, display: `@${d.citekey}`, literal: true },
      { row: r, col: 2, input: d.title.slice(0, 44), display: d.title.slice(0, 44), literal: true },
      { row: r, col: 3, input: d.year ? String(d.year) : '', display: d.year ? String(d.year) : '' },
      { row: r, col: 4, input: d.rating ? String(d.rating) : '', display: d.rating ? String(d.rating) : '' },
      { row: r, col: 5, input: d.page_or_spine_cnt ? String(d.page_or_spine_cnt) : '', display: d.page_or_spine_cnt ? String(d.page_or_spine_cnt) : '' },
      { row: r, col: 6, input: d.reading_stage, display: d.reading_stage, literal: true }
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
export function evaluateWorkbookFallback(wb: SpreadsheetWorkbookDto): SpreadsheetWorkbookDto {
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
          const cell = map.get(`${single[0]}:${single[1]}`);
          if (cell?.literal) return [];
          const v = Number(cell?.display || cell?.input || '');
          return Number.isFinite(v) ? [v] : [];
        }
        const a = parseRef(parts[0]);
        const b = parseRef(parts[1]);
        if (!a || !b) return [];
        const nums: number[] = [];
        for (let r = Math.min(a[0], b[0]); r <= Math.max(a[0], b[0]); r++) {
          for (let c = Math.min(a[1], b[1]); c <= Math.max(a[1], b[1]); c++) {
            const source = map.get(`${r}:${c}`);
            if (source?.literal) continue;
            const raw = source?.display || source?.input || '';
            const n = Number(raw);
            if (raw.trim() !== '' && Number.isFinite(n)) nums.push(n);
          }
        }
        return nums;
      };
      const evaluated = sheet.cells.map((cell) => {
        const inp = cell.input.trim();
        if (cell.literal || !inp.startsWith('=')) return { ...cell, display: cell.input };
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
                  const source = map.get(`${r}:${c}`);
                  const val = source?.input ?? '';
                  if (name === 'COUNTA' ? val !== '' : !source?.literal && val.trim() !== '' && Number.isFinite(Number(val))) {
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
