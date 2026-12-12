// Word and the browser both address UTF-16 positions in the original Markdown.
// A replacement must carry those positions with it, even when tracking is off.
import type { MarginCommentThread, TrackedChangeItem } from './office_types';

export interface TextEdit { start: number; end: number; replacement: string }
type Range = { start: number; end: number };

function uniquePosition(body: string, needle: string) {
  if (!needle) return;
  const found = body.indexOf(needle);
  if (found >= 0 && body.indexOf(needle, found + 1) === -1) return found;
}

export type CommentAnchor = Pick<MarginCommentThread, 'anchorQuote' | 'offset' | 'unplaced'>;

export function commentAnchor(body: string, start: number, end: number): CommentAnchor {
  if (end <= start) {
    end = body.indexOf('\n', start);
    if (end < 0) end = body.length;
    start = start ? body.lastIndexOf('\n', start - 1) + 1 : 0;
    start += body.slice(start, end).match(/^#+[ \t]*/)?.[0].length ?? 0;
  }
  const selected = body.slice(start, end);
  const anchorQuote = selected.trim();
  return { anchorQuote, offset: start + selected.indexOf(anchorQuote) };
}

/** Text-only legacy comments require a unique match. A thread whose original
 * range was deleted must never migrate to a different occurrence. */
export function commentRange(comment: CommentAnchor, body: string): Range | undefined {
  if (comment.unplaced || !comment.anchorQuote) return;
  const start = comment.offset ?? uniquePosition(body, comment.anchorQuote);
  if (start === undefined || !Number.isSafeInteger(start) || start < 0 || !body.startsWith(comment.anchorQuote, start)) return;
  return { start, end: start + comment.anchorQuote.length };
}

export function rebaseComments(
  threads: readonly CommentAnchor[] | undefined, before: string, after: string, edits: readonly TextEdit[], rename = false,
) {
  for (const comment of threads ?? []) {
    if (!comment?.anchorQuote) continue;
    const range = commentRange(comment, before);
    if (!range) { comment.unplaced = true; continue; }
    let { start, end } = range;
    for (const edit of edits) {
      if (edit.start >= range.end) break;
      const delta = edit.replacement.length - (edit.end - edit.start);
      if (edit.end <= range.start) { start += delta; end += delta; }
      else if (rename && edit.start >= range.start && edit.end <= range.end) end += delta;
      else { comment.unplaced = true; break; }
    }
    if (!comment.unplaced) {
      comment.offset = start;
      comment.anchorQuote = after.slice(start, end);
    }
  }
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
