// Browser selections and Markdown offsets use UTF-16. A stored offset alone
// never proves that we can restyle an author's text.
export interface TextRange {
  start: number;
  text: string;
  /** Optional immutable origin. Never use a mutable citekey as a paper ID. */
  source?: { libraryId: string; docId: string; page?: number; pdfId?: string };
  /** True only for source material already escaped for storage in Notes. */
  markdownEscaped?: boolean;
}
export interface GeneratedReference extends TextRange {
  keys: string[];
  docIds?: string[];
  /** Original author syntax. Pin its identity without converting it into a generated label. */
  markerOnly?: boolean;
  /** Options supplied by InCite, independent of numbering and style. */
  cluster?: WordCluster;
  /** The author supplied pages, affixes, or a narrative form to keep during export. */
  keepLabel?: boolean;
}
export interface WordCluster {
  narrative: boolean;
  items: { locatorType: string; locatorValue: string; prefix: string; suffix: string; suppressAuthor: boolean }[];
}
export interface WritingOrigins {
  captured?: TextRange[];
  formatted?: GeneratedReference[];
}
export interface Replacement { start: number; end: number; replacement: string }

// The Clipboard Stack's picker inserts into a live text field. Pass the same
// source ranges as the explicit destination buttons through that input event.
export interface SourceTransfer { edit: Replacement; captured: TextRange[] }
const transfers = new WeakMap<Event, SourceTransfer & { formatted?: GeneratedReference[] }>();
export function registerWordPaste(event: Event, transfer: SourceTransfer, formatted: GeneratedReference[]) {
  transfers.set(event, { ...transfer, formatted });
}
export function clipInputEvent(edit: Replacement, captured: TextRange[]) {
  const event = new Event('input', { bubbles: true });
  transfers.set(event, { edit, captured });
  return event;
}

function transferAt(event: Event | undefined, prior: string, next: string) {
  const transfer = event && transfers.get(event);
  if (!transfer) return;
  const { start, end, replacement } = transfer.edit;
  if (next !== prior.slice(0, start) + replacement + prior.slice(end)) return;
  return transfer;
}

type Field = HTMLTextAreaElement | HTMLInputElement;
const selections = new WeakMap<EventTarget, { start: number; end: number; prior: string }>();
const history = new WeakMap<EventTarget, Array<{ text: string; ranges: TextRange[] }>>();

/** A diff alone cannot tell which occurrence of a repeated passage was
 * selected. Keep the actual location for this field's next input event. */
export function watchWritingInput(field: Field) {
  field.addEventListener('beforeinput', () => {
    selections.set(field, { start: field.selectionStart ?? 0, end: field.selectionEnd ?? 0, prior: field.value });
  });
}

export function inputReplacement(prior: string, next: string, event?: Event): Replacement | undefined {
  const transfer = transferAt(event, prior, next);
  if (transfer) return transfer.edit;
  const field = event?.target;
  const selected = field && selections.get(field);
  if (!selected || selected.prior !== prior) return;
  let { start, end } = selected;
  const diff = next.length - prior.length;
  if (start === end && diff < 0) {
    if ((event as InputEvent).inputType?.endsWith('Backward')) start += diff;
    else end -= diff;
  }
  if (start < 0 || end > prior.length || start > end + diff ||
      !next.startsWith(prior.slice(0, start)) || !next.endsWith(prior.slice(end))) return;
  // Select-all replacement, dictation and IME input can include unchanged
  // text on both sides. Restrict the edit to the changed part *within* the
  // original selection so an unrelated tracked heading stays independent.
  while (start < end && start < end + diff && prior[start] === next[start]) start++;
  while (end > start && end + diff > start && prior[end - 1] === next[end + diff - 1]) end--;
  return { start, end, replacement: next.slice(start, end + diff) };
}

/** Quotes survive ordinary typing, a paste, a tracked restoration, and
 * browser undo. Keep only recent versions belonging to this live field. */
export function editCaptures(
  prior: string, next: string, ranges?: TextRange[], event?: Event, supplied?: SourceTransfer,
): TextRange[] | undefined {
  const transfer = supplied ?? transferAt(event, prior, next);
  const edit = transfer?.edit ?? inputReplacement(prior, next, event);
  const field = event?.target;
  const versions = field ? history.get(field) ?? [] : [];
  const undo = /^history(?:Undo|Redo)$/.test((event as InputEvent | undefined)?.inputType ?? '');
  const restored = undo && versions.find((version) => version.text === next);
  if (field) {
    selections.delete(field);
    if ((ranges?.length || versions.length || transfer) && prior !== next) {
      versions.unshift({ text: prior, ranges: verifiedCaptures(prior, ranges) });
      versions.splice(Math.max(2, Math.min(80, Math.floor(2_000_000 / Math.max(1, prior.length)))));
      history.set(field, versions);
    }
  }
  if (restored) return restored.ranges.length ? restored.ranges : undefined;
  if (transfer) {
    // A replacement has its own source. Never transfer the attribution of
    // a selected passage onto a different clip or its generated cite tag.
    const previous = verifiedCaptures(prior, ranges);
    const { start, end, replacement } = transfer.edit;
    const retained = [...sliceCaptures(previous, 0, start),
      ...sliceCaptures(previous, end, prior.length).map((entry) => ({ ...entry, start: start + replacement.length + entry.start }))];
    return includeTransfer(retained, transfer, next);
  }
  if (ranges) return moveCaptures(prior, next, ranges, edit && [edit]);
}

function includeTransfer(previous: TextRange[], transfer: SourceTransfer, next: string) {
  const added = verifiedCaptures(transfer.edit.replacement, transfer.captured)
    .map((entry) => ({ ...entry, start: transfer.edit.start + entry.start }));
  return compactCaptures(next, [...previous, ...added].sort((a, b) => a.start - b.start));
}

/** Consecutive Backspace/Delete runs can remove one character at a time. */
export function compactCaptures(next: string, items: TextRange[]) {
  const merged: TextRange[] = [];
  for (const entry of items) {
    const last = merged[merged.length - 1];
    const sameSource = last?.markdownEscaped === entry.markdownEscaped && last?.source?.libraryId === entry.source?.libraryId &&
      last?.source?.docId === entry.source?.docId && last?.source?.page === entry.source?.page &&
      last?.source?.pdfId === entry.source?.pdfId;
    if (last && (last.start + last.text.length > entry.start || last.start + last.text.length === entry.start && sameSource)) {
      if (!sameSource) delete last.source;
      last.text = next.slice(last.start, Math.max(last.start + last.text.length, entry.start + entry.text.length));
    } else merged.push({ ...entry });
  }
  return merged;
}

export function textEdit(before: string, after: string): Replacement[] {
  if (before === after) return [];
  let left = 0, right = 0;
  const max = Math.min(before.length, after.length);
  while (left < max && before[left] === after[left]) left++;
  while (right < max - left && before[before.length - 1 - right] === after[after.length - 1 - right]) right++;
  return [{ start: left, end: before.length - right, replacement: after.slice(left, after.length - right) }];
}

export function verifiedCaptures(body: string, entries?: TextRange[]): TextRange[] {
  if (entries === undefined) return [];
  const all = () => [{ start: 0, text: body }];
  if (!Array.isArray(entries)) return all();
  let last = 0;
  for (const item of entries) {
    if (!Number.isSafeInteger(item?.start) || item.start < last || typeof item.text !== 'string' ||
        !item.text || !body.startsWith(item.text, item.start)) return all();
    last = item.start + item.text.length;
  }
  return entries;
}

export function overlaps(entries: readonly TextRange[], start: number, end: number) {
  return entries.some((item) => item.start < end && item.start + item.text.length > start);
}

/** Build the complement of generated citation tags. The renderer emits these
 * exact positions as it writes, including when source and citation are identical. */
export function protectExcept(body: string, tags: TextRange[]): TextRange[] {
  const spans: TextRange[] = [];
  let cursor = 0;
  for (const tag of tags) {
    if (tag.start < cursor || !body.startsWith(tag.text, tag.start)) return [{ start: 0, text: body }];
    if (tag.start > cursor) spans.push({ start: cursor, text: body.slice(cursor, tag.start) });
    cursor = tag.start + tag.text.length;
  }
  if (cursor < body.length) spans.push({ start: cursor, text: body.slice(cursor) });
  return spans;
}

export function sliceCaptures(entries: readonly TextRange[], start: number, end: number) {
  const spans: TextRange[] = [];
  for (const item of entries) {
    const left = Math.max(item.start, start);
    const right = Math.min(item.start + item.text.length, end);
    if (right > left) spans.push({ ...item, start: left - start, text: item.text.slice(left - item.start, right - item.start) });
  }
  return spans;
}

/** A normal edit may cut a passage. Surviving text stays literal. Ambiguous
 * multi-range replacements protect the replacement too, never less. */
export function moveCaptures(
  prior: string, next: string, entries?: TextRange[], edits?: readonly Replacement[],
): TextRange[] | undefined {
  const checked = verifiedCaptures(prior, entries);
  if (!checked.length) return;
  const changes = edits ?? textEdit(prior, next);
  const output: TextRange[] = [];
  for (const span of checked) {
    const end = span.start + span.text.length;
    let start = span.start, stop = end, shift = 0;
    for (const edit of changes) {
      if (edit.start >= end) break;
      const diff = edit.replacement.length - (edit.end - edit.start);
      if (edit.end <= span.start) start += diff;
      else if (edit.start <= span.start) start = edit.start + shift;
      stop = edit.end > end ? edit.start + shift + edit.replacement.length : stop + diff;
      shift += diff;
    }
    const previous = output[output.length - 1];
    if (previous && previous.start + previous.text.length > start) {
      if (previous.source !== span.source) delete previous.source;
      previous.text = next.slice(previous.start, Math.max(previous.start + previous.text.length, stop));
    } else if (stop > start) output.push({ ...span, start, text: next.slice(start, stop) });
  }
  return output.length ? output : undefined;
}

export function literalMask(body: string, entries?: TextRange[]) {
  let out = '', from = 0;
  for (const entry of verifiedCaptures(body, entries)) {
    out += body.slice(from, entry.start) + entry.text.replace(/[^\r\n]/g, ' ');
    from = entry.start + entry.text.length;
  }
  return out + body.slice(from);
}

/** Exporters receive authored Markdown and copied source text separately. */
export function exportPassages(
  body: string, ranges: TextRange[] | undefined, prose: (text: string) => string, literal: (text: string) => string,
) {
  let out = '', from = 0;
  for (const span of verifiedCaptures(body, ranges)) {
    out += prose(body.slice(from, span.start)) + literal(span.text);
    from = span.start + span.text.length;
  }
  return out + prose(body.slice(from));
}

export function portableMarkdown(body: string, ranges?: TextRange[]) {
  return exportPassages(body, ranges, (text) => text, (text) =>
    text.replace(/[\\`*_[\]<>$~#@^|]/g, (c) => '\\' + c).replace(/(^|\n)([ \t]*)([-+])(?=[ \t])/g, '$1$2\\$3'));
}

/** Extra protection for older user-entered quotes with no recorded ranges.
 * These spans can only suppress edits. They never authorize one. */
export function quotedText(body: string): TextRange[] {
  return Array.from(body.matchAll(/“[^”\n]*”|‘[^’\n]*’|"[^"\n]*"|(?<!\w)'[^'\n]+'(?!\w)/g),
    (m) => ({ start: m.index!, text: m[0] }));
}

type WordSnapshot = WritingOrigins & { text: string; selection?: { start: number; end: number } };
type WordRename = { from: string; to: string; docId?: string };
const wordHistory = new WeakMap<EventTarget, { past: WordSnapshot[]; future: WordSnapshot[] }>();
const managedHistory = new WeakSet<Field>();

/** setRangeText clears Chromium's native undo stack. Only take over for
 * fields where the editor rewrote a generated label or inserted a clip.
 * Restorations follow the same input/save path as a browser undo. */
export function useWordHistory(field: Field) {
  if (managedHistory.has(field)) return;
  managedHistory.add(field);
  const restore = (event: Event, redo: boolean) => {
    event.preventDefault();
    const version = wordHistory.get(field)?.[redo ? 'future' : 'past'][0];
    if (!version) return;
    selections.set(field, { start: field.selectionStart ?? 0, end: field.selectionEnd ?? 0, prior: field.value });
    field.value = version.text;
    if (version.selection) field.setSelectionRange(version.selection.start, version.selection.end);
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: redo ? 'historyRedo' : 'historyUndo' }));
  };
  field.addEventListener('keydown', (event) => {
    const key = event as KeyboardEvent;
    if (key.isComposing || key.altKey || !(key.metaKey || key.ctrlKey)) return;
    const name = key.key.toLowerCase();
    if (name === 'z' || name === 'y') restore(event, name === 'y' || key.shiftKey);
  });
  field.addEventListener('beforeinput', (event) => {
    const type = (event as InputEvent).inputType;
    if (event.cancelable && (type === 'historyUndo' || type === 'historyRedo')) restore(event, type === 'historyRedo');
  });
}

/** Browser undo can combine keystrokes. Walk only the requested direction and
 * restore the closest matching version, including the exact source ids and
 * InCite options. New input discards the redo branch. */
function wordUndo(event: Event, block: WordSnapshot, next: string) {
  const field = event.target;
  if (!field) return;
  const versions = wordHistory.get(field) ?? { past: [], future: [] };
  const at = selections.get(field);
  const prior: WordSnapshot = { text: block.text, captured: block.captured, formatted: block.formatted };
  if (at?.prior === block.text) prior.selection = { start: at.start, end: at.end };
  const type = (event as InputEvent).inputType;
  const redo = type === 'historyRedo';
  if (redo || type === 'historyUndo') {
    const from = redo ? versions.future : versions.past;
    const to = redo ? versions.past : versions.future;
    const at = from.findIndex((item) => item.text === next);
    if (at >= 0) {
      to.unshift(...from.splice(0, at).reverse(), prior);
      return from.shift();
    }
  }
  if (block.text !== next || transfers.has(event)) {
    versions.future.length = 0;
    versions.past.unshift(prior);
    versions.past.splice(Math.max(2, Math.min(80, Math.floor(2_000_000 / Math.max(1, block.text.length)))));
    wordHistory.set(field, versions);
  }
}

export function setWordText(
  block: WritingOrigins & { text: string }, next: string, edits: Replacement[] = textEdit(block.text, next),
  rename?: WordRename | readonly WordRename[], event?: Event,
) {
  const prior = block.text;
  const transfer = transferAt(event, prior, next);
  if (event) {
    const selected = inputReplacement(prior, next, event);
    if (selected) edits = [selected];
    const restored = wordUndo(event, block, next);
    if (event.target) selections.delete(event.target);
    if (restored) {
      block.text = restored.text;
      block.captured = restored.captured;
      block.formatted = restored.formatted;
      return;
    }
  }
  if (transfer) {
    if (event?.target && !(event as InputEvent).inputType && 'setRangeText' in event.target) useWordHistory(event.target as Field);
    block.captured = editCaptures(prior, next, block.captured, event, transfer);
  } else if (block.captured) block.captured = moveCaptures(prior, next, block.captured, edits);
  if (block.formatted) {
    const renames: readonly WordRename[] = !rename ? [] : 'from' in rename ? [rename] : rename;
    const moved: GeneratedReference[] = [];
    if (Array.isArray(block.formatted)) for (const ref of block.formatted) {
      if (!Number.isSafeInteger(ref?.start) || ref.start < 0 || !ref.text || !Array.isArray(ref.keys) ||
          !prior.startsWith(ref.text, ref.start)) continue;
      let start = ref.start, length = ref.text.length, valid = true;
      const end = ref.start + length;
      for (const edit of edits) {
        if (edit.start >= end) break;
        const delta = edit.replacement.length - (edit.end - edit.start);
        if (edit.end <= ref.start) start += delta;
        else if (rename && edit.start >= ref.start && edit.end <= end) length += delta;
        else { valid = false; break; }
      }
      if (!valid) continue;
      const keys = rename ? ref.keys.map((key, index) => renames.find((r) =>
        key.toLowerCase() === r.from.toLowerCase() && (!r.docId || !ref.docIds || r.docId === ref.docIds[index]))?.to ?? key) : ref.keys;
      moved.push({ ...ref, start, text: next.slice(start, start + length), keys });
    }
    block.formatted = moved;
  }
  if (transfer?.formatted?.length) {
    const { start, replacement } = transfer.edit;
    for (const item of transfer.formatted) {
      if (item.start < 0 || !replacement.startsWith(item.text, item.start)) continue;
      (block.formatted ??= []).push({ ...item, start: start + item.start });
    }
    block.formatted?.sort((a, b) => a.start - b.start);
  }
  block.text = next;
}

export function replaceWriterBody(
  writer: { bodyMarkdown: string; captured?: TextRange[] }, next: string, event?: Event, transfer?: SourceTransfer,
) {
  writer.captured = editCaptures(writer.bodyMarkdown, next, writer.captured, event, transfer);
  writer.bodyMarkdown = next;
}

export function snapshotWriterBody(writer: {
  bodyMarkdown: string; captured?: TextRange[]; baselineSnapshot: string; baselineCaptured?: TextRange[];
}) {
  writer.baselineSnapshot = writer.bodyMarkdown;
  writer.baselineCaptured = writer.captured?.map((range) => ({ ...range }));
}
