// Browser selections and Markdown offsets use UTF-16. A stored offset alone
// never proves that we can restyle an author's text.
export interface TextRange { start: number; text: string }
export interface GeneratedReference extends TextRange {
  keys: string[];
  docIds?: string[];
  /** The author supplied pages, affixes, or a narrative form to keep during export. */
  keepLabel?: boolean;
}
export interface WritingOrigins {
  captured?: TextRange[];
  formatted?: GeneratedReference[];
}
export interface Replacement { start: number; end: number; replacement: string }

// The Clipboard Stack's picker inserts into a live text field. Pass the same
// source ranges as the explicit destination buttons through that input event.
const transfers = new WeakMap<Event, { edit: Replacement; captured: TextRange[] }>();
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

function includeTransfer(previous: TextRange[] | undefined, transfer: ReturnType<typeof transferAt>, next: string) {
  if (!transfer) return previous;
  const added = verifiedCaptures(transfer.edit.replacement, transfer.captured)
    .map((entry) => ({ start: transfer.edit.start + entry.start, text: entry.text }));
  const merged: TextRange[] = [];
  for (const entry of [...(previous ?? []), ...added].sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && last.start + last.text.length >= entry.start) {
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
    if (right > left) spans.push({ start: left - start, text: item.text.slice(left - item.start, right - item.start) });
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
    if (previous && previous.start + previous.text.length >= start) {
      previous.text = next.slice(previous.start, Math.max(previous.start + previous.text.length, stop));
    } else if (stop > start) output.push({ start, text: next.slice(start, stop) });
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

/** Extra protection for older user-entered quotes with no recorded ranges.
 * These spans can only suppress edits. They never authorize one. */
export function quotedText(body: string): TextRange[] {
  return Array.from(body.matchAll(/“[^”\n]*”|‘[^’\n]*’|"[^"\n]*"|(?<!\w)'[^'\n]+'(?!\w)/g),
    (m) => ({ start: m.index!, text: m[0] }));
}

export function setWordText(
  block: WritingOrigins & { text: string }, next: string, edits: Replacement[] = textEdit(block.text, next),
  rename?: { from: string; to: string }, event?: Event,
) {
  const prior = block.text;
  const transfer = transferAt(event, prior, next);
  if (transfer) edits = [transfer.edit];
  if (block.captured || transfer) block.captured = includeTransfer(moveCaptures(prior, next, block.captured, edits), transfer, next);
  if (block.formatted) {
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
      const keys = rename ? ref.keys.map((key) => key.toLowerCase() === rename.from.toLowerCase() ? rename.to : key) : ref.keys;
      moved.push({ ...ref, start, text: next.slice(start, start + length), keys });
    }
    block.formatted = moved;
  }
  block.text = next;
}

export function replaceWriterBody(
  writer: { bodyMarkdown: string; captured?: TextRange[] }, next: string, event?: Event,
) {
  const transfer = transferAt(event, writer.bodyMarkdown, next);
  if (writer.captured || transfer) {
    const moved = moveCaptures(writer.bodyMarkdown, next, writer.captured, transfer && [transfer.edit]);
    writer.captured = includeTransfer(moved, transfer, next);
  }
  writer.bodyMarkdown = next;
}

export function snapshotWriterBody(writer: {
  bodyMarkdown: string; captured?: TextRange[]; baselineSnapshot: string; baselineCaptured?: TextRange[];
}) {
  writer.baselineSnapshot = writer.bodyMarkdown;
  writer.baselineCaptured = writer.captured?.map((range) => ({ ...range }));
}
