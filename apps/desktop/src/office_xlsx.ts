// Calc ↔ Excel: writes a real .xlsx workbook (formulas with cached values) and reads the first
// worksheet of an .xlsx file back into Calc cells.
import type { CalcState } from './office_types';
import type { DocRecord } from './bridge';
import { html, type SafeHtml } from './html_util';
import { buildZip, readZip, xmlText, xmlUnescape } from './ooxml_zip';
import { colIdxToLabel } from './office_calc_engine';

/** Calc functions Excel also has, with Calc-only aliases mapped to their Excel names. */
const EXCEL_FUNCTIONS = new Set(['AVERAGE', 'CORREL', 'COUNT', 'COUNTA', 'IF', 'INTERCEPT', 'MAX', 'MEDIAN', 'MIN', 'NPV', 'RSQ', 'SLOPE', 'STDEV', 'STDEV.S', 'SUM', 'T.TEST', 'TTEST']);

/**
 * Converts a Calc formula to Excel syntax, or returns null when it uses a function Excel lacks
 * (the cell is then written as its computed value only).
 */
export function toExcelFormula(raw: string): string | null {
  const body = raw.replace(/^=/, '').replace(/\bMEAN\s*\(/gi, 'AVERAGE(');
  for (const m of body.matchAll(/([A-Za-z][A-Za-z.0-9]*)\s*\(/g)) {
    if (!EXCEL_FUNCTIONS.has(m[1].toUpperCase())) return null;
  }
  return body;
}

/** Converts an Excel formula to Calc syntax (Calc formulas keep their leading "="). */
function fromExcelFormula(f: string): string {
  return `=${f.replace(/^_xlfn\./i, '').replace(/_xlfn\./gi, '')}`;
}

/** Library fields are literal text, even if a captured title begins with "=". */
export function buildEvidenceXlsx(docs: DocRecord[], sample: boolean): Uint8Array {
  const fields = ['Citekey', 'Title', 'Authors', 'Year', 'Venue', 'DOI', 'Rating', 'Pages', 'Stage'];
  const cells: Record<string, string> = {};
  const add = (row: number, values: unknown[]) => {
    values.forEach((value, col) => { cells[`${row}:${col + 1}`] = String(value ?? ''); });
  };
  add(1, fields);
  docs.forEach((d, index) => add(index + 2, [
    d.citekey, d.title, d.authors_display, d.year, d.venue, d.doi, d.rating, d.page_or_spine_cnt, d.reading_stage,
  ]));
  return buildCalcXlsx({
    rowCount: docs.length + 1, colCount: fields.length, cells, sheetName: sample ? 'Sample library' : 'Evidence matrix',
  }, {}, true).bytes;
}

export function buildCalcXlsx(
  c: Pick<CalcState, 'sheetName' | 'rowCount' | 'colCount' | 'cells'>,
  evaluated: Record<string, string>, literal = false,
): { bytes: Uint8Array; valueOnly: number } {
  const shared: string[] = [];
  const sharedIdx = new Map<string, number>();
  const sst = (s: string) => {
    let i = sharedIdx.get(s);
    if (i === undefined) {
      i = shared.length;
      shared.push(s);
      sharedIdx.set(s, i);
    }
    return i;
  };
  let valueOnly = 0;
  // XML is built with the escaping html`` template (XML and HTML share the same entities).
  const rows: SafeHtml[] = [];
  for (let r = 1; r <= c.rowCount; r++) {
    const cells: SafeHtml[] = [];
    for (let col = 1; col <= c.colCount; col++) {
      const input = c.cells[`${r}:${col}`] ?? '';
      const raw = literal ? input : input.trim();
      if (!raw) continue;
      const ref = `${colIdxToLabel(col)}${r}`;
      const s = r === 1 ? 1 : 0;
      const disp = evaluated[`${r}:${col}`] ?? '';
      const num = Number(disp);
      const isNum = disp !== '' && Number.isFinite(num);
      if (!literal && raw.startsWith('=')) {
        const f = toExcelFormula(raw);
        if (f === null) valueOnly++;
        const fXml = f === null ? html`` : html`<f>${xmlText(f)}</f>`;
        if (isNum) cells.push(html`<c r="${ref}" s="${s}">${fXml}<v>${num}</v></c>`);
        else if (disp.startsWith('#')) cells.push(html`<c r="${ref}" t="e" s="${s}">${fXml}<v>${disp === '#CYCLE!' ? '#REF!' : '#VALUE!'}</v></c>`);
        else cells.push(html`<c r="${ref}" t="str" s="${s}">${fXml}<v>${xmlText(disp)}</v></c>`);
      } else if (isNum && /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(raw)) {
        cells.push(html`<c r="${ref}" s="${s}"><v>${num}</v></c>`);
      } else {
        cells.push(html`<c r="${ref}" t="s" s="${s}"><v>${sst(raw)}</v></c>`);
      }
    }
    if (cells.length) rows.push(html`<row r="${r}">${cells}</row>`);
  }
  const sheetName = xmlText((c.sheetName || 'Sheet1').replace(/[\\/?*[\]:]/g, '_').slice(0, 31));
  const part = (name: string, xml: SafeHtml) => ({ name, data: xml.toString() });
  const files = [
    part('[Content_Types].xml', html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`),
    part('_rels/.rels', html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    part('xl/workbook.xml', html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>`),
    part('xl/_rels/workbook.xml.rels', html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`),
    part('xl/styles.xml', html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
    part('xl/sharedStrings.xml', html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">${shared.map((t) => html`<si><t xml:space="preserve">${xmlText(t)}</t></si>`)}</sst>`),
    part('xl/worksheets/sheet1.xml', html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${rows}</sheetData></worksheet>`),
  ];
  return { bytes: buildZip(files), valueOnly };
}

function colLabelToIdx(label: string): number {
  let n = 0;
  for (const ch of label.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

export interface XlsxSheetImport {
  sheetName: string;
  cells: Record<string, string>;
  rowCount: number;
  colCount: number;
}

/** Parses one worksheet's XML (with the workbook's shared strings) into Calc cells. */
export function parseXlsxSheetXml(sheetXml: string, sharedStrings: string[], sheetName = 'Sheet1'): XlsxSheetImport {
  const cells: Record<string, string> = {};
  let rowCount = 0;
  let colCount = 0;
  const cellRe = /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  for (const m of sheetXml.matchAll(cellRe)) {
    const attrs = m[1];
    const inner = m[2] ?? '';
    const ref = /\br="([A-Z]+)(\d+)"/.exec(attrs);
    if (!ref) continue;
    const col = colLabelToIdx(ref[1]);
    const row = Number(ref[2]);
    const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? 'n';
    const f = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(inner)?.[1];
    const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
    let value = '';
    if (f) value = fromExcelFormula(xmlUnescape(f));
    else if (type === 's' && v !== undefined) value = sharedStrings[Number(v)] ?? '';
    else if (type === 'inlineStr') value = Array.from(inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)).map((t) => xmlUnescape(t[1])).join('');
    else if (type === 'b' && v !== undefined) value = v === '1' ? 'TRUE' : 'FALSE';
    else if (v !== undefined) value = xmlUnescape(v);
    if (value === '') continue;
    cells[`${row}:${col}`] = value;
    rowCount = Math.max(rowCount, row);
    colCount = Math.max(colCount, col);
  }
  return { sheetName, cells, rowCount, colCount };
}

/** Reads the first worksheet of an .xlsx file. */
export async function readXlsxFile(bytes: Uint8Array): Promise<XlsxSheetImport> {
  const zip = await readZip(bytes);
  const dec = new TextDecoder();
  const text = (name: string) => {
    const b = zip.get(name);
    return b ? dec.decode(b) : '';
  };
  const sharedStrings = Array.from(text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)).map((si) =>
    Array.from(si[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)).map((t) => xmlUnescape(t[1])).join('')
  );
  const workbook = text('xl/workbook.xml');
  const firstSheet = /<sheet\s[^>]*name="([^"]*)"[^>]*r:id="([^"]+)"/.exec(workbook);
  let sheetPath = 'xl/worksheets/sheet1.xml';
  if (firstSheet) {
    const rels = text('xl/_rels/workbook.xml.rels');
    const rid = firstSheet[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const target = new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"|Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels);
    const t = target?.[1] ?? target?.[2];
    if (t) sheetPath = t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`;
  }
  const sheetXml = text(sheetPath);
  if (!sheetXml) throw new Error('the workbook has no readable first worksheet');
  return parseXlsxSheetXml(sheetXml, sharedStrings, xmlUnescape(firstSheet?.[1] ?? 'Sheet1'));
}
