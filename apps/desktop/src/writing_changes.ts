// Word and the browser both address UTF-16 positions in the original Markdown.
// A replacement must carry those positions with it, even when tracking is off.
import type { TrackedChangeItem } from './office_types';

export interface TextEdit { start: number; end: number; replacement: string }
type Range = { start: number; end: number };

function uniquePosition(body: string, needle: string) {
  if (!needle) return;
  const found = body.indexOf(needle);
  if (found >= 0 && body.indexOf(needle, found + 1) === -1) return found;
}

export function changeRange(tc: TrackedChangeItem, body: string): Range | undefined {
  if (tc.unplaced || !tc.text) return;
  const value = tc.live && tc.kind === 'delete' ? '' : tc.text;
  const before = tc.live ? tc.beforeContext ?? '' : '';
  const after = tc.live ? tc.afterContext ?? '' : '';
  const at = tc.offset;
  if (at !== undefined && Number.isSafeInteger(at) && at >= 0 && at <= body.length &&
      body.startsWith(value, at) && body.startsWith(after, at + value.length) &&
      at >= before.length && body.startsWith(before, at - before.length) &&
      (value || before || after || !body)) {
    return { start: at, end: at + value.length };
  }
  // Old snapshots sometimes carry a stale offset. A complete, unique context
  // can still locate the edit. Never relocate a stale insertion by text alone.
  if ((tc.live || at !== undefined) && !before && !after) return;
  const found = uniquePosition(body, before + value + after);
  if (found !== undefined) return { start: found + before.length, end: found + before.length + value.length };
}

export function markUnplaced(tc: TrackedChangeItem) {
  tc.unplaced = true;
  delete tc.offset;
}

export function anchorChange(tc: TrackedChangeItem, body: string, at: number) {
  const end = at + (tc.live && tc.kind === 'delete' ? 0 : tc.text.length);
  if (!Number.isSafeInteger(at) || at < 0 || end > body.length ||
      (end > at && body.slice(at, end) !== tc.text)) return markUnplaced(tc);
  tc.offset = at;
  if (!tc.live) return;
  if (tc.kind === 'delete') {
    // A whole paragraph can leave two blank lines, or just a trailing
    // newline. Include the neighbors instead of discarding both anchors.
    tc.beforeContext = body.slice(Math.max(0, at - 40), at);
    tc.afterContext = body.slice(end, end + 40);
    return;
  }
  const lineStart = at === 0 ? 0 : body.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = body.indexOf('\n', end);
  tc.beforeContext = body.slice(Math.max(lineStart, at - 40), at);
  tc.afterContext = body.slice(end, Math.min(lineEnd < 0 ? body.length : lineEnd, end + 40));
}

/** Edits are ordered, non-overlapping ranges in the pre-edit text. Citation
 * maintenance may update the text of a whole pending insertion. Other edits
 * that cross a revision boundary deliberately leave it for manual review. */
export function rebaseTrackedChanges(
  changes: readonly TrackedChangeItem[], previous: string, next: string, edits: readonly TextEdit[], citations = false,
): void {
  for (const tc of changes) {
    if (!tc || tc.status !== 'pending' || tc.unplaced) continue;
    const range = changeRange(tc, previous);
    if (!range) { markUnplaced(tc); continue; }
    let start = range.start;
    let end = range.end;
    let update = false;
    for (const edit of edits) {
      const diff = edit.replacement.length - (edit.end - edit.start);
      if (edit.start >= range.end && (range.end !== range.start || edit.start !== edit.end)) break;
      if (edit.end <= range.start) {
        start += diff;
        end += diff;
      } else if (citations && edit.start >= range.start && edit.end <= range.end) {
        end += diff;
        update = true;
      } else {
        markUnplaced(tc);
        break;
      }
    }
    if (tc.unplaced) continue;
    if (update) tc.text = next.slice(start, end);
    anchorChange(tc, next, start);
  }
}
