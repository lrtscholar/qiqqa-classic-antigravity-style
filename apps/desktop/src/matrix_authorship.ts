// A Matrix cell may combine the author's analysis with one or more
// unedited Reader passages. Only text authored here follows a key rename.
import type { MatrixCellData, MatrixEntry } from './matrix_store';
import { validPdfId } from './pdf_file_details';
import type { TextEdit } from './writing_changes';

export interface AuthoredSpan { start: number; end: number }

/** Keep the original single-entry format readable, including older model
 * answers without a matched quote. A mixed row never supplies a default page. */
export function fixedEntries(cell: MatrixCellData | undefined): MatrixEntry[] {
  if (!cell?.value) return [];
  if (Array.isArray(cell.entries)) return cell.entries.filter((e) =>
    e && typeof e.value === 'string' && e.value && typeof e.verified === 'boolean' &&
    typeof e.autoExtracted === 'boolean' && (e.sourcePdfId === undefined || validPdfId(e.sourcePdfId)));
  if (!cell.sourceQuote && !cell.sourceKind && !cell.sourcePage && !cell.fillMethod && !cell.unverifiedModelAnswer && !cell.autoExtracted) return [];
  const { contributors, entries, citationLibraryId, authoredSpans, revisedModelAnswer, ...original } = cell;
  return [original];
}

/** Locate a unique complete entry. It can span more than one line. */
export function entrySpan(text: string, entry: string): AuthoredSpan | undefined {
  let found: AuthoredSpan | undefined;
  for (let start = 0; start < text.length;) {
    const offset = text.startsWith(entry, start) ? start : text.startsWith('• ' + entry, start) ? start + 2 : -1;
    if (offset >= 0) {
      const end = offset + entry.length;
      if (end === text.length || text[end] === '\n') {
        if (found) return;
        found = { start, end };
      }
    }
    const next = text.indexOf('\n', start);
    if (next === -1) break;
    start = next + 1;
  }
  return found;
}

export function authoredSpans(cell: MatrixCellData | undefined, libraryId: string): AuthoredSpan[] {
  if (!cell || typeof cell.value !== 'string' || cell.citationLibraryId !== libraryId ||
      cell.autoExtracted !== false || cell.sourceQuote) return [];
  if (cell.authoredSpans === undefined) return [{ start: 0, end: cell.value.length }];
  if (!Array.isArray(cell.authoredSpans)) return [];
  let last = 0;
  for (const span of cell.authoredSpans) {
    if (!Number.isInteger(span?.start) || !Number.isInteger(span?.end) ||
        span.start < last || span.end <= span.start || span.end > cell.value.length) return [];
    last = span.end;
  }
  return cell.authoredSpans;
}

function append(spans: AuthoredSpan[], start: number, end: number) {
  if (end <= start) return;
  const prev = spans[spans.length - 1];
  if (prev?.end === start) prev.end = end;
  else spans.push({ start, end });
}

function editBounds(original: string, value: string) {
  const max = Math.min(original.length, value.length);
  let left = 0, right = 0;
  while (left < max && original[left] === value[left]) left++;
  while (right < max - left && original[original.length - right - 1] === value[value.length - right - 1]) right++;
  return { left, right };
}

/** A normal text edit owns inserted characters, never the adjacent untouched
 * passage. A source removal only preserves the remaining authorship. */
export function changedMatrixCell(
  cell: MatrixCellData | undefined, value: string, libraryId: string, manual = true,
  { left, right } = editBounds(cell?.value ?? '', value),
): MatrixCellData {
  if (manual && cell?.value === value) return cell;
  const original = cell?.value ?? '';
  const existing = authoredSpans(cell, libraryId);
  const delta = value.length - original.length;
  const spans: AuthoredSpan[] = [];
  for (const { start, end } of existing) append(spans, start, Math.min(left, end));
  if (manual) append(spans, left, value.length - right);
  for (const { start, end } of existing) append(spans, Math.max(start + delta, value.length - right), end + delta);
  const result: MatrixCellData = manual
    ? { value, verified: false, autoExtracted: false, citationLibraryId: libraryId }
    : { ...cell!, value };
  if (spans.length === 1 && spans[0].start === 0 && spans[0].end === value.length) delete result.authoredSpans;
  else result.authoredSpans = spans;
  if (manual) {
    const prior = fixedEntries(cell);
    const entries = prior.filter((source) => {
      const block = entrySpan(value, source.value);
      return block && !spans.some((span) => span.start < block.end && span.end > block.start);
    });
    if (entries.length) result.entries = entries;
    // Even a previously checked answer needs a new decision after a
    // rewrite. Keep the gate through a cut, a later paste and a reload.
    if (cell?.revisedModelAnswer || prior.some((entry) =>
      (entry.fillMethod === 'local-model' || entry.unverifiedModelAnswer) && !entries.includes(entry))) {
      result.revisedModelAnswer = true;
    }
  }
  if (manual && Array.isArray(cell?.contributors)) {
    // Keep attribution only for unique, untouched whole lines. Deleting or
    // rewriting the quotation transfers control of that text to the author.
    const lines = value.split('\n');
    const kept = cell.contributors.filter((source) => {
      if (!source || typeof source.line !== 'string') return false;
      const found = lines.filter((line) => line === source.line || line === '• ' + source.line);
      if (found.length !== 1) return false;
      const start = lines.slice(0, lines.indexOf(found[0])).reduce((n, line) => n + line.length + 1, 0);
      const end = start + found[0].length;
      return !spans.some((span) => span.start < end && span.end > start);
    });
    if (kept.length) {
      result.contributors = kept.map((source) => source.verified === undefined
        ? { ...source, verified: cell.entries?.length ? true : cell.verified } : source);
    }
  }
  return result;
}

/** The textarea owns undo grouping, caret movement and IME behavior. Follow
 * its actual history events, including undo of many inputs at once. Never
 * give a normal paste the identity of a previously checked answer. Keep
 * text deltas so a long selection isn't copied on every keystroke. */
export function matrixEditHistory(libraryId: string) {
  type Step = { left: number; removed: string; inserted: string; before: MatrixCellData; after: MatrixCellData };
  const steps: Step[] = [];
  let index = 0;
  let active: MatrixCellData | undefined;
  let composition: MatrixCellData | undefined;
  return (cell: MatrixCellData, value: string, inputType: string, composing = false): MatrixCellData => {
    if (active !== cell) {
      // A new fill or conflict resolution invalidates this editor's history.
      steps.length = index = 0;
      composition = undefined;
    }
    if (composing) {
      composition ??= cell;
      return active = changedMatrixCell(composition, value, libraryId);
    }
    const base = composition ?? cell;
    composition = undefined;
    if (base.value === value) return active = base;
    if (inputType === 'historyUndo' || inputType === 'historyRedo') {
      const undo = inputType === 'historyUndo';
      let text = base.value;
      for (let i = index; undo ? i > 0 : i < steps.length;) {
        const step = steps[undo ? --i : i++];
        const remove = undo ? step.inserted : step.removed;
        const insert = undo ? step.removed : step.inserted;
        text = text.slice(0, step.left) + insert + text.slice(step.left + remove.length);
        if (text === value || (text.includes('\r') && text.replace(/\r\n?/g, '\n') === value)) {
          index = i;
          return active = { ...(undo ? step.before : step.after), value: text };
        }
      }
    }
    const bounds = editBounds(base.value, value);
    const next = changedMatrixCell(base, value, libraryId, true, bounds);
    const { left, right } = bounds;
    steps.length = index;
    steps.push({
      left, removed: base.value.slice(left, base.value.length - right), inserted: value.slice(left, value.length - right),
      before: { ...base, value: '' }, after: { ...next, value: '' },
    });
    index++;
    return active = next;
  };
}

/** The parser sees the whole document so quoted lines and code retain their
 * semantics. Apply only edits wholly contained in an authored span. */
export function applyMatrixCitationEdits(cell: MatrixCellData, libraryId: string, edits: TextEdit[]): number {
  const spans = authoredSpans(cell, libraryId);
  if (!spans.length || !edits.length) return 0;
  const output: AuthoredSpan[] = [];
  let text = '', cursor = 0, shift = 0, count = 0;
  for (const range of spans) {
    const start = range.start + shift;
    for (const edit of edits) {
      const tokenStart = edit.start - Number(cell.value[edit.start - 1] === '@');
      if (tokenStart < range.start || edit.end > range.end) continue;
      text += cell.value.slice(cursor, edit.start) + edit.replacement;
      cursor = edit.end;
      shift += edit.replacement.length - (edit.end - edit.start);
      count++;
    }
    output.push({ start, end: range.end + shift });
  }
  if (count) {
    cell.value = text + cell.value.slice(cursor);
    if (cell.authoredSpans) cell.authoredSpans = output;
  }
  return count;
}
