import { rebaseComments, type CommentAnchor } from './writing_changes';
import { citationLocator, quotedText, texCitationCalls, wordMarkerRanges, wordMarkerTokens, wordSpellings, type WordSpelling } from './writing_markers';
export { citationGroupPattern, citationKeyAt, quotedText, wordMarkerRanges, wordMarkerTokens, wordSpellings } from './writing_markers';

// Browser selections and Markdown offsets use UTF-16. A stored offset alone
// never proves that we can restyle an author's text.
export interface TextRange {
  start: number;
  text: string;
  /** Optional immutable origin. Never use a mutable citekey as a paper ID. */
  source?: { libraryId: string; docId: string; page?: number; pdfId?: string };
  /** True only for source material already escaped for storage in Notes. */
  markdownEscaped?: boolean;
  /** Only Word text may be unlocked by Match selected citations. */
  imported?: 'docx';
}
/** Each authored @key owns one immutable paper, independently of its
 * current spelling. Null means the key needs explicit review. */
export interface CitationBinding {
  start: number;
  text: string;
  libraryId: string;
  docId: string | null;
  page?: number;
  pdfId?: string;
}

export interface GeneratedReference extends TextRange {
  keys: string[];
  docIds?: string[];
  /** The author explicitly approved a possible quotation at this occurrence. */
  quoteApproved?: boolean;
  /** Original author syntax. Pin its identity without converting it into a generated label. */
  markerOnly?: boolean;
  /** Options supplied by InCite, independent of numbering and style. */
  cluster?: WordCluster;
  /** The author supplied pages, affixes, or a narrative form to keep during export. */
  keepLabel?: boolean;
  /** Part of a generated label or its separator was edited by hand. */
  damaged?: boolean;
  /** The marker survived a broader edit, but the display text may have moved. */
  checkExtent?: boolean;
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
export interface SourceTransfer { edit: Replacement; captured: TextRange[]; bindings?: CitationBinding[] }
const transfers = new WeakMap<Event, SourceTransfer & { formatted?: GeneratedReference[] }>();
export function registerWordPaste(event: Event, transfer: SourceTransfer, formatted: GeneratedReference[]) {
  transfers.set(event, { ...transfer, formatted });
}
export function clipInputEvent(edit: Replacement, captured: TextRange[], bindings?: CitationBinding[]) {
  const event = new Event('input', { bubbles: true });
  transfers.set(event, { edit, captured, bindings });
  return event;
}

export function transferAt(event: Event | undefined, prior: string, next: string) {
  const transfer = event && transfers.get(event);
  if (!transfer) return;
  const { start, end, replacement } = transfer.edit;
  if (next !== prior.slice(0, start) + replacement + prior.slice(end)) return;
  return transfer;
}

type Field = HTMLTextAreaElement | HTMLInputElement;
const selections = new WeakMap<EventTarget, { start: number; end: number; prior: string }>();

/** A diff alone cannot tell which occurrence of a repeated passage was
 * selected. Keep the actual location for this field's next input event. */
export function watchWritingInput(field: Field) {
  field.addEventListener('beforeinput', () => {
    selections.set(field, { start: field.selectionStart ?? 0, end: field.selectionEnd ?? 0, prior: field.value });
  });
}

export function inputReplacement(prior: string, next: string, event?: Event, ranges?: TextRange[]): Replacement | undefined {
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
  // A whole selected quote is replaced, even when the new sentence happens
  // to share an opening letter or a closing period with its source.
  if (Array.isArray(ranges) && ranges.some((r) => r?.start >= start && typeof r.text === 'string' && r.start + r.text.length <= end &&
    !next.startsWith(r.text, r.start) && !next.startsWith(r.text, r.start + diff))) {
    return { start, end, replacement: next.slice(start, end + diff) };
  }
  // Select-all replacement, dictation and IME input can include unchanged
  // text on both sides. Restrict the edit to the changed part *within* the
  // original selection so an unrelated tracked heading stays independent.
  while (start < end && start < end + diff && prior[start] === next[start]) start++;
  while (end > start && end + diff > start && prior[end - 1] === next[end + diff - 1]) end--;
  return { start, end, replacement: next.slice(start, end + diff) };
}

/** Move only surviving source text. Undo restores a complete state in
 * writing_history, before either a capture or a citation can be inferred. */
export function editCaptures(
  prior: string, next: string, ranges?: TextRange[], event?: Event, supplied?: SourceTransfer, bindings?: CitationBinding[],
): TextRange[] | undefined {
  const transfer = supplied ?? transferAt(event, prior, next);
  const edit = transfer?.edit ?? inputReplacement(prior, next, event, ranges);
  const field = event?.target;
  const selected = field && selections.get(field);
  if (field) selections.delete(field);
  if (transfer) {
    // A replacement has its own source. Never transfer the attribution of
    // a selected passage onto a different clip or its generated cite tag.
    const previous = verifiedCaptures(prior, ranges);
    const { start, end, replacement } = transfer.edit;
    const retained = [...sliceCaptures(previous, 0, start),
      ...sliceCaptures(previous, end, prior.length).map((entry) => ({ ...entry, start: start + replacement.length + entry.start }))];
    return includeTransfer(retained, transfer, next);
  }
  if (Array.isArray(ranges) && ranges.some((r) => r?.imported === 'docx')) {
    const changes = edit ? [edit] : textEdit(prior, next);
    let retained: Map<number, WordSpelling> | undefined;
    const locations = () => retained ??= survivingWordTokens(prior, next, Array.isArray(bindings) ? bindings : []);
    const markers = markerEdits(prior, next, changes, locations, selected);
    return moveWordCaptures(prior, next, ranges, markers, locations, changes, { importedOnly: true, pins: bindings });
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
    const sameSource = last?.imported === entry.imported && last?.markdownEscaped === entry.markdownEscaped && last?.source?.libraryId === entry.source?.libraryId &&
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
  // The verified spans are disjoint and ordered. Avoid rescanning all prior
  // paragraphs for every line in a long quotation-heavy manuscript.
  let low = 0, high = entries.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (entries[mid].start + entries[mid].text.length <= start) low = mid + 1;
    else high = mid;
  }
  for (let i = low; i < entries.length && entries[i].start < end; ++i) {
    const item = entries[i];
    const left = Math.max(item.start, start);
    const right = Math.min(item.start + item.text.length, end);
    if (right > left) spans.push({ ...item, start: left - start, text: item.text.slice(left - item.start, right - item.start) });
  }
  return spans;
}

/** Only a surviving slice of the original passage can carry its source.
 * The edit coordinates are in the original string. New prose between two
 * fragments is the author's, even if it begins with a Markdown citation. */
export function moveCaptures(
  prior: string, next: string, entries?: TextRange[], edits?: readonly Replacement[],
): TextRange[] | undefined {
  const checked = verifiedCaptures(prior, entries);
  if (!checked.length) return;
  const changes = edits ?? textEdit(prior, next);
  const last = checked[checked.length - 1];
  if (!changes.length || changes[0].start >= last.start + last.text.length) return checked;
  const output: TextRange[] = [];
  let index = 0, shift = 0;
  for (const span of checked) {
    const end = span.start + span.text.length;
    let from = span.start;
    const retain = (to: number) => {
      if (to > from) output.push({ ...span, start: from + shift, text: prior.slice(from, to) });
    };
    while (index < changes.length && changes[index].start < end) {
      const edit = changes[index];
      retain(edit.start);
      from = Math.max(from, edit.end);
      if (edit.end > end) break; // This replacement spans more than one capture.
      shift += edit.replacement.length - (edit.end - edit.start);
      index++;
    }
    retain(end);
  }
  if (output.length) return compactCaptures(next, output);
}

// A non-whitespace mask keeps authored text after a leading quotation out
// of indented code. Preserve UTF-16 offsets and retain every line break.
export function literalMask(body: string, entries?: TextRange[], fill: ' ' | '\uFFFC' = ' ') {
  let out = '', from = 0;
  for (const entry of verifiedCaptures(body, entries)) {
    out += body.slice(from, entry.start) + entry.text.replace(/[^\r\n]/g, fill);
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
  return exportPassages(body, ranges, (text) => text, (text) => {
    // Keep a simple email address intact. Escape every @ in a repeated
    // run together so a partial escape cannot look like a TeX command.
    const escaped = text.replace(/[\\`*_[\]{}<>$~#^|]|(?<![\p{L}\p{N}])@|@(?![\p{L}\p{N}.-]+(?:\s|$))/gu, (c) => '\\' + c)
      .replace(/(^|\n)([ \t]*)([-+])(?=[ \t])/g, '$1$2\\$3');
    // Without saved ranges an opening mark in one clip could pair with a
    // closing mark in another, hiding every real citation in between. Keep
    // the generated outer pair and contractions readable. A trailing URL
    // can swallow the outer closing mark, so encode both ends in that case.
    const wrapped = escaped.startsWith('“') && escaped.endsWith('”') && !/\b(?:https?:\/\/|mailto:)/.test(escaped);
    const word = /[\p{L}\p{N}]/u;
    return escaped.replace(/[“”‘’«»「」『』"']/g, (mark, at) => {
      if (wrapped && (at === 0 || at === escaped.length - 1)) return mark;
      if ((mark === "'" || mark === '’') && word.test(escaped[at - 1] ?? '') && word.test(escaped[at + 1] ?? '')) return mark;
      return '&#' + mark.charCodeAt(0) + ';';
    });
  });
}

type WordSnapshot = WritingOrigins & { text: string; selection?: { start: number; end: number } };
type WordRename = { from: string; to: string; docId?: string };
interface WordHistory {
  past: WordSnapshot[];
  future: WordSnapshot[];
  run?: { type: string; at: number; value: string };
}
const wordHistory = new WeakMap<EventTarget, WordHistory>();
const managedHistory = new WeakSet<Field>();

/** One text operation owns both its text and its source metadata. Browser
 * history may be cleared by renumbering, or group hundreds of keystrokes. */
export function useWordHistory(field: Field) {
  if (managedHistory.has(field)) return;
  managedHistory.add(field);
  const endRun = () => {
    const versions = wordHistory.get(field);
    if (versions) delete versions.run;
  };
  field.addEventListener('blur', endRun);
  field.addEventListener('pointerdown', endRun);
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
    if (/^(Arrow|Home|End|Page)/.test(key.key) || key.metaKey || key.ctrlKey) endRun();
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
function wordUndo(event: Event, block: WordSnapshot, next: string, edit?: Replacement) {
  const field = event.target;
  if (!field) return;
  const versions: WordHistory = wordHistory.get(field) ?? { past: [], future: [] };
  const at = selections.get(field);
  const prior: WordSnapshot = { text: block.text, captured: block.captured, formatted: block.formatted };
  if (at?.prior === block.text) prior.selection = { start: at.start, end: at.end };
  const type = (event as InputEvent).inputType;
  const redo = type === 'historyRedo';
  if (redo || type === 'historyUndo') {
    delete versions.run;
    const from = redo ? versions.future : versions.past;
    const to = redo ? versions.past : versions.future;
    const at = from.findIndex((item) => item.text === next);
    if (at >= 0) {
      to.unshift(...from.splice(0, at).reverse(), prior);
      return from.shift();
    }
    // If an OS or IME restoration bypasses our history, text alone cannot
    // tell an example from a citation. Keep the restored text verbatim.
    versions.past.length = versions.future.length = 0;
    return { text: next, captured: next ? [{ start: 0, text: next }] : [], unverified: true };
  }
  if (block.text !== next || transfers.has(event)) {
    versions.future.length = 0;
    const { run } = versions;
    const contiguous = edit && !transfers.has(event) && (type === 'insertText' ||
      type === 'deleteContentBackward' || type === 'deleteContentForward');
    const continuation = contiguous && run?.type === type && run.value === block.text &&
      at?.start === at?.end && at?.start === run.at;
    if (!continuation) {
      versions.past.unshift(prior);
      let size = 0;
      for (let i = 0; i < versions.past.length; ++i) {
        size += versions.past[i].text.length;
        if (i >= 80 || i >= 2 && size > 2_000_000) { versions.past.length = i; break; }
      }
    }
    versions.run = contiguous ? { type, at: edit.start + edit.replacement.length, value: next } : undefined;
    wordHistory.set(field, versions);
  }
}

// A select-all transformation can retain whole markers even when the
// minimal string diff trims a coincidentally identical part of a key.
function survivingWordTokens(before: string, after: string, pins: readonly (GeneratedReference | CitationBinding)[]) {
  function positions(body: string) {
    const byName = new Map<string, WordSpelling[]>();
    for (const m of wordSpellings(body)) {
      const name = m.key.toLowerCase();
      const offsets = byName.get(name) ?? [];
      offsets.push(m);
      byName.set(name, offsets);
    }
    return byName;
  }
  const locations = new Map<number, WordSpelling>();
  const current = positions(after);
  const embedded = after.indexOf(before);
  const unique = embedded >= 0 && embedded === after.lastIndexOf(before);
  // If every occurrence already carries the same identity and provenance,
  // regrouping them cannot change a source. An unbound example, even with
  // the same spelling, rules out this shortcut.
  function identities() {
    const ids = new Map<number, string>();
    for (const pin of pins) {
      if (!pin || typeof pin.text !== 'string' || !before.startsWith(pin.text, pin.start)) continue;
      if ('libraryId' in pin) ids.set(pin.start, JSON.stringify([pin.libraryId, pin.docId, pin.pdfId, pin.page]));
      else if (pin.markerOnly && !pin.damaged && !pin.cluster && Array.isArray(pin.keys)) {
        for (const token of wordMarkerTokens(pin)) ids.set(token.start, JSON.stringify([token.docIds, token.source, token.quoteApproved]));
      }
    }
    return ids;
  }
  // An ordinal is unsafe when two sentences trade places. An old pin may
  // have a literal twin in an example, or a different locator elsewhere.
  // Index the bounded surrounding prose once per occurrence. Leave ties
  // unmapped so the edit path records an unresolved owner for review.
  function passages(text: string, tokens: WordSpelling[], quotes: TextRange[], addedOrRemoved: boolean) {
    const found = new Map<string, WordSpelling | null>();
    const boundary = /[.!?\r\n“”‘’«»「」『』"'\x60$|]/;
    for (const token of tokens) {
      const end = token.start + token.text.length;
      const quoted = sliceCaptures(quotes, token.start, end).length !== 0;
      const left = text.slice(Math.max(0, token.start - 96), token.start).split(boundary).at(-1)!.trim();
      // A period in "p. 4" belongs to the locator. Include its value
      // and the following words when distinguishing repeated references.
      const suffix = text.slice(end, end + 96);
      const offset = text[token.start - 1] === '[' ? citationLocator(suffix)?.length ?? 0 : 0;
      const right = (suffix.slice(0, offset) + suffix.slice(offset).split(boundary, 1)[0]).trim();
      // Matching punctuation alone cannot tell a newly inserted bare
      // marker from an old one the author has just placed in quotes.
      if (addedOrRemoved && !/[\p{L}\p{N}]/u.test(left + right)) continue;
      const context = JSON.stringify([quoted, left, right]);
      found.set(context, found.has(context) ? null : token);
    }
    return found;
  }
  let oldQuotes: TextRange[] | undefined, newQuotes: TextRange[] | undefined, ids: Map<number, string> | undefined;
  for (const [name, prior] of positions(before)) {
    const next = current.get(name);
    if (unique) prior.forEach((m) => locations.set(m.start, { ...m, start: embedded + m.start }));
    else if (next?.length) {
      if (prior.length === 1 && next.length === 1) locations.set(prior[0].start, next[0]);
      else {
        const known = ids ??= identities();
        const first = known.get(prior[0].start);
        if (prior.length === next.length && first !== undefined && prior.every((token) => known.get(token.start) === first)) {
          prior.forEach((m, i) => locations.set(m.start, next[i]));
          continue;
        }
        // Inserting or deleting a third copy does not invalidate an intact,
        // uniquely identifiable passage on either side of the edit.
        const original = passages(before, prior, oldQuotes ??= quotedText(before), prior.length !== next.length);
        const revised = passages(after, next, newQuotes ??= quotedText(after), prior.length !== next.length);
        for (const [context, token] of original) {
          const match = revised.get(context);
          if (token && match) locations.set(token.start, match);
        }
      }
    }
  }
  return locations;
}

// A shared leading or trailing marker can hide the other half of a
// sentence swap in a minimal diff. Recheck both occurrences together,
// without widening the edit for captured prose or an explicit paste.
function markerEdits(
  before: string, after: string, edits: Replacement[], locations: () => Map<number, WordSpelling>,
  selected?: { start: number; end: number } | null,
) {
  if (edits.length !== 1) return edits;
  const keys = replacedKeys(before, edits);
  let { start, end } = edits[0];
  // A common sentence prefix can make replacing a paragraph look like
  // inserting or deleting only the words between two identical markers.
  if (!keys.size && (start === end || !edits[0].replacement)) {
    const changed = edits[0].replacement || before.slice(start, end);
    for (const token of wordSpellings(changed)) keys.add(token.key.toLowerCase());
  }
  if (!keys.size) return edits;
  for (const token of wordSpellings(before)) {
    const stop = token.start + token.text.length;
    if (selected && (selected.start > token.start || selected.end < stop)) continue;
    if (!keys.has(token.key.toLowerCase()) || token.start >= start && stop <= end) continue;
    const projected = token.start + (token.start >= end ? after.length - before.length : 0);
    if (locations().get(token.start)?.start === projected) continue;
    start = Math.min(start, token.start);
    end = Math.max(end, stop);
  }
  if (start === edits[0].start && end === edits[0].end) return edits;
  return [{ start, end, replacement: after.slice(start, end + after.length - before.length) }];
}

/** A reviewed literal or unmatched DOCX marker can travel with its sentence
 * through a single replacement. Reuse the same occurrence mapping as live
 * citations. A source excerpt still loses its attribution when replaced. */
function moveWordCaptures(
  before: string, after: string, entries: TextRange[], edits: Replacement[],
  locations: () => Map<number, WordSpelling>, proseEdits: Replacement[],
  { pins, importedOnly }: { pins?: GeneratedReference[] | CitationBinding[]; importedOnly?: boolean },
) {
  const spans = verifiedCaptures(before, entries);
  const edit = edits[0];
  if (edits.length !== 1 || edit.start === edit.end || !/[@{\\]/.test(edit.replacement)) {
    return moveCaptures(before, after, spans, proseEdits);
  }
  const until = edit.start + edit.replacement.length;
  const moved: TextRange[] = [];
  const ambiguous = new Map<string, TextRange['imported']>();
  const commands = new Map<string, TextRange['imported']>();
  const linked = Array.isArray(pins) ? pins.filter((pin) => typeof pin?.text === 'string') : [];
  function keepOriginal(span: TextRange) {
    let relocated = false;
    for (const token of wordSpellings(span.text)) {
      const old = span.start + token.start;
      if (old >= edit.end || old + token.text.length <= edit.start) continue;
      // Quoted Writer passages can also contain a temporarily hidden live
      // citation. Its own source has priority when the passage is edited.
      if (overlaps(linked, old, old + token.text.length)) continue;
      const found = locations().get(old);
      if (!found) {
        if (span.imported || /^[\[@{]/.test(span.text)) {
          ambiguous.set(token.key.toLowerCase(), span.imported);
          relocated = true;
        }
        continue;
      }
      if (found.start >= until || found.start + found.text.length <= edit.start) continue;
      const start = found.start - token.start;
      if (start >= 0 && after.startsWith(span.text, start)) {
        moved.push({ ...span, start });
        return false;
      }
      // Delimiters or a locator may have changed around an intact key.
      if (!span.imported && !/^[\[@{]/.test(span.text)) continue;
      moved.push({ ...span, start: found.start, text: found.text });
      relocated = true;
    }
    return !relocated;
  }
  const retained: TextRange[] = [];
  for (const span of spans) {
    if (span.source || span.markdownEscaped || importedOnly && !span.imported ||
        span.start >= edit.end || span.start + span.text.length <= edit.start) {
      retained.push(span);
      continue;
    }
    for (const call of texCitationCalls(span.text)) {
      const start = span.start + call.start;
      if (start < edit.end && start + call.text.length > edit.start) commands.set(call.text, span.imported);
    }
    if (!span.imported) {
      if (keepOriginal(span)) retained.push(span);
      continue;
    }
    // Writer captures entire imported paragraphs. Move individual markers
    // and use the original edit boundaries for all surrounding text.
    let from = 0;
    const keep = (to: number) => {
      if (to > from) retained.push({ ...span, start: span.start + from, text: span.text.slice(from, to) });
    };
    for (const marker of wordMarkerRanges(span.text, true)) {
      if (keepOriginal({ ...marker, start: span.start + marker.start, imported: span.imported })) continue;
      keep(marker.start);
      from = marker.start + marker.text.length;
    }
    keep(span.text.length);
  }
  if (commands.size) for (const { start, text } of texCitationCalls(after)) {
    if (start >= until || start + text.length <= edit.start || !commands.has(text)) continue;
    const imported = commands.get(text);
    moved.push({ start, text, ...(imported && { imported }) });
  }
  // An unidentified live citation and an unidentified literal may be
  // competing for the same copies. Leave those copies visible to the
  // unresolved-owner review below instead of silently hiding every source.
  if (ambiguous.size) for (const pin of linked) {
    const tokens = 'libraryId' in pin ? [pin] : Array.isArray(pin.keys) ? wordMarkerTokens(pin) : [];
    for (const token of tokens) {
      if (token.start >= edit.end || token.start + token.text.length <= edit.start || locations().has(token.start)) continue;
      const key = 'libraryId' in token ? token.text.slice(1) : token.keys[0];
      ambiguous.delete(key.toLowerCase());
    }
  }
  if (ambiguous.size) {
    // An ordinal is insufficient for duplicate examples. Protect every
    // uncertain copy in the replacement, leaving unedited citations alone.
    const known = new Set(Array.from(locations().values(), (t) => t.start));
    for (const range of wordMarkerRanges(after, true)) {
      if (range.start >= until || range.start + range.text.length <= edit.start) continue;
      for (const token of wordSpellings(range.text)) {
        const name = token.key.toLowerCase();
        if (!ambiguous.has(name) || known.has(range.start + token.start)) continue;
        const imported = ambiguous.get(name);
        moved.push(imported ? { ...range, imported } : { start: range.start + token.start, text: token.text });
      }
    }
  }
  const kept = moveCaptures(before, after, retained, proseEdits);
  if (!moved.length) return kept;
  return compactCaptures(after, [...(kept ?? []), ...moved].sort((a, b) => a.start - b.start));
}

// A minimal diff may trim an unchanged final marker from a whole-paragraph
// replacement. If a second copy was rewritten inside that replacement,
// retaining the final pin is insufficient to authorize the other copy.
function replacedKeys(before: string, edits: readonly Replacement[]) {
  const keys = new Set<string>();
  for (const edit of edits) {
    if (edit.end - edit.start < 2 || !/[@{]/.test(edit.replacement)) continue;
    for (const token of wordSpellings(before.slice(edit.start, edit.end))) keys.add(token.key.toLowerCase());
  }
  return keys;
}

function moveWordTokens(ref: GeneratedReference, after: string, edits: Replacement[], recover: (start: number, key: string) => WordSpelling | undefined) {
  const kept: GeneratedReference[] = [];
  for (const token of wordMarkerTokens(ref)) {
    const end = token.start + token.text.length;
    let start = token.start, spelling = token.text, key = token.keys[0];
    for (const e of edits) {
      if (e.start >= end) break;
      if (e.end <= token.start) { start += e.replacement.length - (e.end - e.start); continue; }
      const found = recover(token.start, key);
      start = found?.start ?? -1;
      if (found) { spelling = found.text; key = found.key; }
      break;
    }
    if (start >= 0 && after.startsWith(spelling, start)) {
      kept.push({ ...token, start, text: spelling, keys: [key] });
    }
  }
  return kept;
}

/** A partially edited generated label no longer authorizes a substitution.
 * Remember its remaining extent so a live marker cannot be formatted twice.
 * Deleting or replacing the complete cluster removes it normally. */
function damagedLabel(ref: GeneratedReference, after: string, edits: Replacement[]) {
  let start = ref.start, end = start + ref.text.length;
  for (const edit of [...edits].reverse()) {
    if (edit.start >= end) continue;
    const delta = edit.replacement.length - (edit.end - edit.start);
    if (edit.end <= start) {
      start += delta;
      end += delta;
    } else {
      if (edit.start <= start && edit.end >= end) return;
      if (edit.start < start) start = edit.start + edit.replacement.length;
      end = edit.end > end ? edit.start : end + delta;
    }
  }
  if (start < end) return { ...ref, start, text: after.slice(start, end), damaged: true };
}

/** A replacement spanning an entire label can retain one or more markers.
 * Suggest a review range from their new positions. This is never permission
 * to substitute the label. The author checks the exact text before repair. */
function reviewExtent(after: string, original: GeneratedReference, tokens: GeneratedReference[]) {
  const first = tokens[0], last = tokens.at(-1)!;
  let start = first.start, end = last.start + last.text.length;
  const left = /(?:\[|\{)[ \t]*$/.exec(after.slice(Math.max(0, start - 128), start));
  const right = /^[ \t]*(?:\]|\})/.exec(after.slice(end, end + 128));
  if (left && right && (left[0][0] === '[') === right[0].endsWith(']')) {
    start -= left[0].length;
    end += right[0].length;
  }
  const keys = tokens.map((token) => token.keys[0]);
  const markers = original.keys.map((key) => '[@' + key + ']').join(' ');
  const old = original.text.endsWith(' ' + markers) ? original.text.slice(0, -markers.length - 1) : '';
  let checkExtent = true;
  if (old) {
    let at = start;
    while (at && (after[at - 1] === ' ' || after[at - 1] === '\t')) --at;
    const before = after.slice(0, at);
    if (before.endsWith(old)) {
      start = before.length - old.length;
      checkExtent = false;
    } else {
      // Only vary a known numeric locator. A similar-looking parenthesis,
      // statistic or bracketed number could be unrelated author prose.
      const item = original.cluster?.items?.[0];
      if (item && keys.length === 1 && /^\d+(?:[–-]\d+)?$/.test(item.locatorValue)) {
        const type = item.locatorType === 'page' && old.startsWith('(') ? 'p.' : item.locatorType;
        const locator = ', ' + type + ' ' + item.locatorValue;
        const pos = old.indexOf(locator);
        const tail = old.slice(pos + locator.length);
        const stop = before.length - tail.length;
        const digits = /\d+(?:[–-]\d+)?$/.exec(before.slice(Math.max(0, stop - 48), stop));
        const head = old.slice(0, pos + locator.length - item.locatorValue.length);
        if (pos >= 0 && old.lastIndexOf(locator) === pos && digits && before.endsWith(head + digits[0] + tail)) {
          start = stop - digits[0].length - head.length;
          checkExtent = false;
        }
      }
    }
  }
  return { ...original, start, text: after.slice(start, end), keys, docIds: tokens.map((t) => t.docIds?.[0] ?? ''),
    damaged: true, checkExtent };
}

/** Splitting a cluster cannot transfer one paper's locator to another. */
function individualReference(ref: GeneratedReference, token: GeneratedReference) {
  const matches = ref.keys.flatMap((key, index) => key.toLowerCase() === token.keys[0].toLowerCase() &&
    ref.docIds?.[index] === token.docIds?.[0] ? [index] : []);
  const item = matches.length === 1 ? ref.cluster?.items[matches[0]] : undefined;
  return { ...token, markerOnly: false, damaged: true,
    ...(item && { cluster: { narrative: !!ref.cluster?.narrative, items: [item] } }) };
}

function displacedLabel(ref: GeneratedReference, after: string, survivors: GeneratedReference[]) {
  const contiguous = survivors.length === ref.keys.length && survivors.every((token, i) => {
    if (!i) return true;
    const prior = survivors[i - 1];
    const end = prior.start + prior.text.length;
    return end < token.start && /^[ \t,;\[\]]+$/.test(after.slice(end, token.start));
  });
  if (contiguous) return [reviewExtent(after, ref, survivors)];
  return survivors.map((token) => reviewExtent(after, individualReference(ref, token), [token]));
}

function renamedWordKeys(ref: GeneratedReference, edits: Replacement[], renames: readonly WordRename[]) {
  // A batch can change @X in one sentence while leaving a quoted @X in the
  // same block alone. Only a replacement of this exact key changes its pin.
  const tokens = ref.keys.map((key) => '[@' + key + ']').join(' ');
  const offset = ref.text.endsWith(tokens) ? ref.text.length - tokens.length : 0;
  const names = [...ref.text.slice(offset).matchAll(/@([A-Za-z0-9_:-]+)/g)];
  return ref.keys.map((key, index) => {
    const token = names[index];
    if (token?.[1] !== key) return key;
    const start = ref.start + offset + token.index! + 1;
    const change = renames.find((r) => key.toLowerCase() === r.from.toLowerCase() &&
      (!r.docId || !ref.docIds || r.docId === ref.docIds[index]));
    return change && edits.some((e) => e.start === start && e.end === start + key.length && e.replacement === change.to)
      ? change.to : key;
  });
}

export function setWordText(
  block: WritingOrigins & { text: string }, next: string, edits: Replacement[] = textEdit(block.text, next),
  rename?: WordRename | readonly WordRename[], event?: Event,
) {
  const prior = block.text;
  const transfer = transferAt(event, prior, next);
  const selectedRange = event?.target && selections.get(event.target);
  if (event) {
    const selected = inputReplacement(prior, next, event, block.captured);
    if (selected) edits = [selected];
    const restored = wordUndo(event, block, next, selected);
    if (event.target) selections.delete(event.target);
    if (restored) {
      block.text = restored.text;
      block.captured = restored.captured;
      block.formatted = 'formatted' in restored ? restored.formatted : undefined;
      return 'unverified' in restored ? 'unverified' : undefined;
    }
  }
  let retained: Map<number, WordSpelling> | undefined;
  const locations = () => retained ??= survivingWordTokens(prior, next, Array.isArray(block.formatted) ? block.formatted : []);
  const proseEdits = edits;
  if (!transfer && !rename && block.captured?.length) edits = markerEdits(prior, next, edits, locations, selectedRange);
  if (transfer) {
    if (event?.target && !(event as InputEvent).inputType && 'setRangeText' in event.target) useWordHistory(event.target as Field);
    block.captured = editCaptures(prior, next, block.captured, event, transfer);
  } else if (block.captured) block.captured = moveWordCaptures(prior, next, block.captured, edits, locations, proseEdits, { pins: block.formatted });
  if (block.formatted) {
    const renames: readonly WordRename[] = !rename ? [] : 'from' in rename ? [rename] : rename;
    const moved: GeneratedReference[] = [];
    const uncertain = new Set<string>();
    // Scanning a neighboring marker to follow a moved passage does not
    // mean the author replaced that marker with a new, ambiguous one.
    const replaced = !rename && !transfer && replacedKeys(prior, proseEdits);
    const ambiguousLabels = new Map<string, GeneratedReference[]>();
    const recover = (start: number, token?: string) => {
      if (transfer) return;
      const match = locations().get(start);
      if (match === undefined && token) uncertain.add(token.toLowerCase());
      return match;
    };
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
      if (!valid) {
        if (!ref.damaged && (ref.markerOnly || ref.text === ref.keys.map((key) => '[@' + key + ']').join(' '))) {
          moved.push(...moveWordTokens(ref, next, edits, recover));
        } else {
          // Wrapping an intact cluster (including its label) in punctuation
          // is not an edit to that label. Keep its immutable IDs and options.
          const marker = ref.text.lastIndexOf('[@') + 1;
          let at = marker ? (recover(ref.start + marker)?.start ?? -1) - marker : -1;
          if (at < 0 && !transfer && !ref.damaged && edits.some((e) => e.replacement.includes('@')) &&
              prior.indexOf(ref.text) === prior.lastIndexOf(ref.text)) {
            const first = next.indexOf(ref.text);
            if (first === next.lastIndexOf(ref.text)) at = first;
          }
          if (at >= 0 && next.startsWith(ref.text, at)) {
            moved.push({ ...ref, start: at });
            continue;
          }
          const damaged = damagedLabel(ref, next, edits);
          const across = edits.some((e) => e.start < end && e.end > ref.start &&
            (e.start <= ref.start || e.end >= end));
          if (across && !transfer) {
            const survivors = moveWordTokens(ref, next, edits, (start, key) => {
              const token = recover(start, key);
              if (!token) {
                const name = key.toLowerCase();
                const options = ambiguousLabels.get(name) ?? [];
                options.push(ref);
                ambiguousLabels.set(name, options);
              }
              return token;
            });
            if (survivors.length) {
              moved.push(...displacedLabel(ref, next, survivors));
              continue;
            }
            // A shared final bracket in unrelated replacement prose is
            // not a fragment of the old citation when it was all selected.
            if (selectedRange?.prior === prior && selectedRange.start <= ref.start && selectedRange.end >= end) continue;
          }
          if (damaged) moved.push(damaged);
        }
        continue;
      }
      const text = next.slice(start, start + length);
      const keys = rename && ref.text !== text ? renamedWordKeys(ref, edits, renames) : ref.keys;
      if (replaced && replaced.size) for (const key of keys) {
        if (typeof key === 'string' && replaced.has(key.toLowerCase())) uncertain.add(key.toLowerCase());
      }
      moved.push({ ...ref, start, text, keys });
    }
    // A bulk replacement can repeat a previously owned spelling a different
    // number of times. Never choose a new paper for an ambiguous occurrence.
    if (uncertain.size) {
      let shift = 0;
      const changes = edits.map((edit) => {
        const start = edit.start + shift;
        shift += edit.replacement.length - (edit.end - edit.start);
        return { start, end: start + edit.replacement.length };
      });
      // Scan the whole token, even if the minimal edit ended inside its key.
      for (const { start, key, text } of wordSpellings(next)) {
        const name = key.toLowerCase(), end = start + text.length;
        if (!uncertain.has(name) || overlaps(moved, start, end) || overlaps(block.captured ?? [], start, end) ||
            !changes.some((change) => change.start < end && change.end > start)) continue;
        const labels = ambiguousLabels.get(name);
        const token: GeneratedReference = { start, text, keys: [key], docIds: [''], markerOnly: true };
        if (!labels) { moved.push(token); continue; }
        const ids = new Set(labels.flatMap((label) => label.keys.flatMap((k, i) =>
          k.toLowerCase() === name ? [label.docIds?.[i] ?? ''] : [])));
        if (ids.size === 1) token.docIds = [...ids];
        const original = labels.length === 1 ? individualReference(labels[0], token) : { ...token, markerOnly: false };
        moved.push(reviewExtent(next, original, [token]));
      }
    }
    block.formatted = moved.sort((a, b) => a.start - b.start);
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

/** Preserve only tokens outside an edit. A verified rename changes the
 * spelling of a token, keeping its identity and the original file locator. */
export function moveBindings(
  before: string, after: string, bindings?: CitationBinding[], edits: readonly Replacement[] = textEdit(before, after), rename = false,
): CitationBinding[] | undefined {
  if (!Array.isArray(bindings) || !bindings.length) return;
  if (!edits.length && before === after) return bindings;
  const last = bindings.at(-1);
  if (last?.text && edits.length && edits[0].start >= last.start + last.text.length) return bindings;
  const next: CitationBinding[] = [];
  let shift = 0, i = 0;
  for (const b of bindings) {
    if (!Number.isSafeInteger(b?.start) || typeof b.text !== 'string' || !b.text) continue;
    const end = b.start + b.text.length;
    while (i < edits.length && edits[i].end <= b.start) {
      const e = edits[i++];
      shift += e.replacement.length - (e.end - e.start);
    }
    const edit = edits[i], start = b.start + shift;
    if (edit && edit.start < end) {
      if (rename && edit.start >= b.start && edit.end <= end) {
        const length = b.text.length + edit.replacement.length - (edit.end - edit.start);
        next.push({ ...b, start, text: after.slice(start, start + length) });
      }
    } else if (before.startsWith(b.text, b.start) && after.startsWith(b.text, start)) next.push(start === b.start ? b : { ...b, start });
  }
  return next.length ? next : undefined;
}

export function editBindings(
  before: string, after: string, bindings?: CitationBinding[], event?: Event, transfer?: SourceTransfer, ranges?: TextRange[],
) {
  transfer ??= transferAt(event, before, after);
  const edit = transfer?.edit ?? inputReplacement(before, after, event, ranges);
  if (!bindings?.length && !transfer?.bindings?.length) return;
  const proseEdits = edit ? [edit] : textEdit(before, after);
  let changes = proseEdits;
  let relocated: Map<number, WordSpelling> | undefined;
  const positions = () => relocated ??= survivingWordTokens(before, after, Array.isArray(bindings) ? bindings : []);
  if (!transfer && Array.isArray(ranges) && ranges.some((r) => r?.imported === 'docx')) {
    changes = markerEdits(before, after, changes, positions, event?.target && selections.get(event.target));
  }
  const kept = moveBindings(before, after, bindings, changes);
  // A whole-sentence revision in Writer or Project Writing can leave a
  // marker intact inside the replacement. Reuse its paper and PDF. A
  // transfer, by contrast, always supplies its own independent origins.
  if (!transfer && Array.isArray(bindings) && after.includes('@')) {
    const replaced = replacedKeys(before, proseEdits);
    if (!replaced.size && bindings.length === (kept?.length ?? 0)) return kept;
    const affected = bindings.filter((b) => typeof b?.text === 'string' && b.text.startsWith('@') && before.startsWith(b.text, b.start) &&
      changes.some((e) => e.start < b.start + b.text.length && e.end > b.start));
    if (affected.length || replaced.size) {
      const moved = affected.length ? positions() : new Map<number, WordSpelling>();
      const byStart = new Map(kept?.map((b) => [b.start, b]));
      const ambiguous = new Map<string, string>();
      if (replaced.size) for (const b of kept ?? []) {
        if (replaced.has(b.text.slice(1).toLowerCase())) ambiguous.set(b.text.toLowerCase(), b.libraryId);
      }
      for (const prior of affected) {
        const found = moved.get(prior.start);
        if (!found) ambiguous.set(prior.text.toLowerCase(), prior.libraryId);
        else if (found.text.startsWith('@') && !byStart.has(found.start)) {
          byStart.set(found.start, { ...prior, start: found.start, text: found.text });
        }
      }
      if (ambiguous.size) for (const { start, text } of wordSpellings(after)) {
        const libraryId = ambiguous.get(text.toLowerCase());
        if (libraryId && !byStart.has(start) && changes.some((e) => e.start < start + text.length &&
            e.start + e.replacement.length > start)) byStart.set(start, { start, text, libraryId, docId: null });
      }
      return byStart.size ? [...byStart.values()].sort((a, b) => a.start - b.start) : undefined;
    }
  }
  if (!transfer?.bindings?.length) return kept;
  const added = transfer.bindings.map((b) => ({ ...b, start: transfer.edit.start + b.start }))
    .filter((b) => b.start >= 0 && after.startsWith(b.text, b.start));
  return [...(kept ?? []), ...added].sort((a, b) => a.start - b.start);
}

export function replaceWriterBody(
  writer: { bodyMarkdown: string; captured?: TextRange[]; bindings?: CitationBinding[]; marginComments?: CommentAnchor[] }, next: string, event?: Event, transfer?: SourceTransfer,
) {
  const prior = writer.bodyMarkdown;
  const priorBindings = writer.bindings;
  const edit = transfer?.edit ?? inputReplacement(prior, next, event, writer.captured);
  rebaseComments(writer.marginComments, prior, next, edit ? [edit] : textEdit(prior, next));
  writer.bindings = editBindings(prior, next, writer.bindings, event, transfer, writer.captured);
  writer.captured = editCaptures(writer.bodyMarkdown, next, writer.captured, event, transfer, priorBindings);
  writer.bodyMarkdown = next;
}

export function snapshotWriterBody(writer: {
  bindings?: CitationBinding[]; baselineBindings?: CitationBinding[];
  bodyMarkdown: string; captured?: TextRange[]; baselineSnapshot: string; baselineCaptured?: TextRange[];
}) {
  writer.baselineBindings = writer.bindings?.map((b) => ({ ...b }));
  writer.baselineSnapshot = writer.bodyMarkdown;
  writer.baselineCaptured = writer.captured?.map((range) => ({ ...range }));
}
