// A synchronized Matrix line can have several sources. A page number and a
// quotation describe a line but do not identify the annotation that owns it.
import { authoredSpans, changedMatrixCell } from './matrix_authorship';
import type { MatrixCellData } from './matrix_store';
import { validPdfId } from './pdf_file_details';

export interface MatrixContributor {
  annotationId: string;
  pdfId?: string;
  page: number;
  quote: string;
  line: string;
}

export type MarkId = Pick<MatrixContributor, 'annotationId' | 'pdfId'>;

function sameMark(a: MarkId, b: MarkId) {
  return a.annotationId === b.annotationId && a.pdfId === b.pdfId;
}

function matches(line: string, text: string) {
  return line === text || line === '• ' + text;
}

/** A manually edited, repeated or unrecognized line isn't safe to retract. */
function lineIndex(cell: MatrixCellData, line: string, libraryId: string) {
  const protectedText = authoredSpans(cell, libraryId);
  let offset = 0;
  let match = -1;
  for (const [index, part] of cell.value.split('\n').entries()) {
    if (matches(part, line)) {
      if (match !== -1 || protectedText.some((span) => span.start < offset + part.length && span.end > offset)) return -1;
      match = index;
    }
    offset += part.length + 1;
  }
  return match;
}

export function contributorsOf(cell?: MatrixCellData): MatrixContributor[] {
  const list = cell?.contributors;
  if (!Array.isArray(list) || !list.every((source) => source && typeof source.annotationId === 'string' && source.annotationId &&
      (source.pdfId === undefined || validPdfId(source.pdfId)) && Number.isSafeInteger(source.page) && source.page > 0 &&
      typeof source.line === 'string' && source.line && typeof source.quote === 'string' && source.quote)) return [];
  return list;
}

export function appendHighlight(cell: MatrixCellData | undefined, source: MatrixContributor, libraryId: string): MatrixCellData {
  const saved = cell && (!cell.autoExtracted || cell.verified) ? cell : undefined;
  const members = contributorsOf(saved);
  if (saved && saved.value.split('\n').some((s) => matches(s, source.line))) {
    // Never acquire deletion rights over a matching legacy line, manual
    // comment or independently captured passage.
    if (!members.some((s) => s.line === source.line) || members.some((s) => sameMark(s, source)) ||
        lineIndex(saved, source.line, libraryId) < 0) return saved;
    return { ...saved, contributors: [...members, source] };
  }
  const spans = authoredSpans(saved, libraryId);
  return {
    value: saved?.value ? saved.value + '\n• ' + source.line : source.line,
    verified: true, autoExtracted: false, authoredSpans: spans,
    ...(spans.length && { citationLibraryId: libraryId }),
    contributors: [...members, source],
  };
}

export function retractHighlight(cell: MatrixCellData, mark: MarkId, libraryId: string): MatrixCellData {
  const members = contributorsOf(cell);
  const previous = members.find((item) => sameMark(item, mark));
  if (!previous) return cell;
  const retained = members.filter((item) => !sameMark(item, mark));
  const index = lineIndex(cell, previous.line, libraryId);
  let next = { ...cell };
  if (index >= 0 && !retained.some((item) => item.line === previous.line)) {
    const lines = cell.value.split('\n');
    lines.splice(index, 1);
    // Drop only the separator belonging to the next managed line.
    if (index === 0 && lines.length && retained.some((item) => lines[0] === '• ' + item.line)) {
      lines[0] = lines[0].slice(2);
    }
    next = changedMatrixCell(cell, lines.join('\n'), libraryId, false);
  }
  if (retained.length) next.contributors = retained;
  else delete next.contributors;
  return next;
}

/** A whole-cell jump is justified only for one unambiguous passage. Do not
 * present a mixed note or material from several PDFs as a single quotation. */
export function withHighlightSource(cell: MatrixCellData): MatrixCellData {
  if (cell.sourceQuote) return cell;
  const members = contributorsOf(cell);
  const first = members[0];
  if (!first || !matches(cell.value, first.line) || members.some((item) => item.line !== first.line ||
      item.quote !== first.quote || item.pdfId !== first.pdfId || item.page !== first.page)) return cell;
  return { ...cell, sourcePage: first.page, sourceQuote: first.quote, sourcePdfId: first.pdfId, sourceKind: 'highlight p. ' + first.page };
}
