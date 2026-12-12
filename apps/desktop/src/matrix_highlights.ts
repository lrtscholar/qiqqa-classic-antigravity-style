// A synchronized Matrix line can have several sources. A page number and a
// quotation describe a line but do not identify the annotation that owns it.
import { authoredSpans, changedMatrixCell, entrySpan, fixedEntries } from './matrix_authorship';
import type { MatrixCellData, MatrixEntry } from './matrix_store';
import { validPdfId } from './pdf_file_details';

export interface MatrixContributor {
  annotationId: string;
  pdfId?: string;
  page: number;
  quote: string;
  line: string;
  /** Separate from the original entry's review status in a mixed cell. */
  verified?: boolean;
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
  // Prior synchronized cells stored one whole-cell review decision. Carry
  // that decision with these marks before appending any other source.
  return list.map((item) => item.verified === undefined
    ? { ...item, verified: cell?.entries?.length ? true : cell?.verified === true } : item);
}

function combined(
  cell: MatrixCellData | undefined, value: string, entries: MatrixEntry[], members: MatrixContributor[], libraryId: string,
): MatrixCellData {
  const spans = authoredSpans(cell, libraryId);
  return {
    value, verified: (!cell?.value || cell.verified) && entries.every((e) => e.verified) && members.every((m) => m.verified !== false),
    autoExtracted: false, authoredSpans: spans,
    ...(cell?.revisedModelAnswer && { revisedModelAnswer: true }),
    ...(spans.length && { citationLibraryId: libraryId }),
    ...(entries.length && { entries }),
    ...(members.length && { contributors: members }),
  };
}

function appendLine(cell: MatrixCellData | undefined, line: string) {
  return cell?.value ? cell.value + '\n• ' + line : line;
}

export function appendSelection(cell: MatrixCellData | undefined, entry: MatrixEntry, libraryId: string): MatrixCellData {
  if (!cell?.value) return { ...entry, authoredSpans: [] };
  const entries = fixedEntries(cell);
  const members = contributorsOf(cell);
  // Identical words can occur on a different page or in a corrected PDF.
  // A deliberate capture is independent of any temporary underline.
  if (entries.some((e) => e.value === entry.value && e.sourcePdfId === entry.sourcePdfId &&
      e.sourcePage === entry.sourcePage && e.sourceKind === entry.sourceKind && e.sourceQuote === entry.sourceQuote)) return cell;
  const sameLine = entrySpan(cell.value, entry.value);
  if (sameLine && !entry.sourceQuote && !members.some((m) => m.line === entry.value)) return cell;
  const value = sameLine ? cell.value : appendLine(cell, entry.value);
  return combined(cell, value, [...entries, entry], members, libraryId);
}

export function appendHighlight(cell: MatrixCellData | undefined, source: MatrixContributor, libraryId: string): MatrixCellData {
  const members = contributorsOf(cell);
  const entries = fixedEntries(cell);
  source = { verified: true, ...source };
  if (cell && cell.value.split('\n').some((s) => matches(s, source.line))) {
    // Never acquire deletion rights over a matching legacy line, manual
    // comment or independently captured passage.
    if ((!members.some((s) => s.line === source.line) && !entries.some((e) => e.value === source.line)) ||
        members.some((s) => sameMark(s, source)) || lineIndex(cell, source.line, libraryId) < 0) return cell;
    return combined(cell, cell.value, entries, [...members, source], libraryId);
  }
  return combined(cell, appendLine(cell, source.line), entries, [...members, source], libraryId);
}

export function retractHighlight(cell: MatrixCellData, mark: MarkId, libraryId: string): MatrixCellData {
  const members = contributorsOf(cell);
  const previous = members.find((item) => sameMark(item, mark));
  if (!previous) return cell;
  const retained = members.filter((item) => !sameMark(item, mark));
  const index = lineIndex(cell, previous.line, libraryId);
  const entries = fixedEntries(cell);
  let next = { ...cell };
  if (index >= 0 && !retained.some((item) => item.line === previous.line) && !entries.some((e) => e.value === previous.line)) {
    const lines = cell.value.split('\n');
    lines.splice(index, 1);
    // Drop only the separator belonging to the next managed line.
    if (index === 0 && lines.length && (retained.some((item) => lines[0] === '• ' + item.line) ||
        entries.some((e) => lines[0] === '• ' + e.value.split('\n')[0]))) {
      lines[0] = lines[0].slice(2);
    }
    next = changedMatrixCell(cell, lines.join('\n'), libraryId, false);
  }
  if (retained.length) next.contributors = retained;
  else delete next.contributors;
  if (!retained.length && entries.length === 1 && next.value === entries[0].value) {
    delete next.entries;
    delete next.revisedModelAnswer;
    Object.assign(next, entries[0]);
  } else if (retained.length || entries.length) {
    next.verified = matrixParts(next).every((part) => part.verified);
  }
  return next;
}

/** Show independently attributable entries, including distinct files behind
 * a deduplicated line. Any remaining prose has no inferred page or origin. */
export function matrixParts(cell: MatrixCellData): MatrixEntry[] {
  const members = contributorsOf(cell);
  const proseEntry = (value: string): MatrixEntry => cell.revisedModelAnswer
    ? { value, verified: cell.verified, autoExtracted: true, fillMethod: 'local-model', unverifiedModelAnswer: true }
    : { value, verified: cell.verified, autoExtracted: false };
  if (!cell.entries && !members.length) return [cell.revisedModelAnswer ? proseEntry(cell.value) : cell];
  const parts: { start: number; end: number; entry: MatrixEntry }[] = [];
  const add = (entry: MatrixEntry) => {
    const span = entrySpan(cell.value, entry.value);
    if (span) parts.push({ ...span, entry });
  };
  fixedEntries(cell).forEach(add);
  const seen = new Set<string>();
  for (const member of members) {
    const key = JSON.stringify([member.line, member.pdfId, member.page, member.quote]);
    if (seen.has(key)) continue;
    seen.add(key);
    add({ value: member.line, verified: member.verified === true, autoExtracted: false, sourcePage: member.page,
      sourceQuote: member.quote, sourcePdfId: member.pdfId, sourceKind: 'highlight p. ' + member.page });
  }
  parts.sort((a, b) => a.start - b.start);
  const result: MatrixEntry[] = [];
  let cursor = 0;
  const prose = (end: number) => {
    const value = cell.value.slice(cursor, end).replace(/^\n|\n$/g, '');
    if (value.trim()) result.push(proseEntry(value));
  };
  for (const { start, end, entry } of parts) {
    // The list marker introduced by appendLine belongs to the following
    // source. It isn't prose and must never become its own capture.
    if (cursor < start) prose(start >= 2 && cell.value.slice(start - 2, start) === '• ' ? start - 2 : start);
    result.push(entry);
    cursor = Math.max(cursor, end);
  }
  prose(cell.value.length);
  return result;
}

/** A whole-cell jump is justified only for one unambiguous passage. Do not
 * present a mixed note or material from several PDFs as a single quotation. */
export function withHighlightSource(cell: MatrixCellData): MatrixCellData {
  const parts = matrixParts(cell);
  return parts.length === 1 && matches(cell.value, parts[0].value) ? { ...cell, ...parts[0], value: cell.value } : cell;
}
