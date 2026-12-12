// Keystroke-level track changes for the Academic Writer (Word "Track Changes" semantics):
// typing records insertions, deleting records deletions, deleting your own pending insertion
// just shrinks it, and Reject puts deleted text back where it was.
import type { TrackedChangeItem } from './office_types';
import { anchorChange, changeRange, markUnplaced, rebaseTrackedChanges } from './writing_changes';
import { writingCitations } from './writing_citations';
import { bindDraftCitations, matchesBinding, type citationScope } from './writing_bindings';
import { type CitationBinding, compactCaptures, moveCaptures, replaceWriterBody, sliceCaptures, verifiedCaptures, type Replacement, type TextRange } from './writing_ranges';

const CONTEXT = 40;

function lineBefore(text: string, pos: number): string {
  const ls = text.lastIndexOf('\n', pos - 1) + 1;
  return text.slice(Math.max(ls, pos - CONTEXT), pos);
}

function lineAfter(text: string, pos: number): string {
  const le = text.indexOf('\n', pos);
  return text.slice(pos, Math.min(le < 0 ? text.length : le, pos + CONTEXT));
}

/** The single edited span between two texts: common prefix and suffix removed. */
export function diffSpan(prev: string, next: string): { at: number; removed: string; added: string } | null {
  if (prev === next) return null;
  let p = 0;
  const max = Math.min(prev.length, next.length);
  while (p < max && prev[p] === next[p]) p++;
  let s = 0;
  while (s < max - p && prev[prev.length - 1 - s] === next[next.length - 1 - s]) s++;
  return { at: p, removed: prev.slice(p, prev.length - s), added: next.slice(p, next.length - s) };
}

function livePending(changes: TrackedChangeItem[]): TrackedChangeItem[] {
  return changes.filter((c) => c.live && !c.unplaced && c.status === 'pending' && typeof c.offset === 'number');
}

/**
 * Records one edit (prev → next) into `changes`. Returns the number of change entries created or
 * updated. Offsets of pending live changes are kept in step with the text.
 */
export function recordLiveEdit(
  changes: TrackedChangeItem[],
  prev: string,
  next: string,
  author: string,
  now: string,
  newId: () => string,
  captured?: TextRange[],
  precise?: Replacement,
  bindings?: CitationBinding[],
): number {
  if (prev === next) return 0;
  const span = precise
    ? { at: precise.start, removed: prev.slice(precise.start, precise.end), added: precise.replacement }
    : diffSpan(prev, next);
  if (!span) return 0;
  let { at, removed, added } = span;
  for (const c of livePending(changes)) {
    const range = changeRange(c, prev);
    if (!range) markUnplaced(c);
    else c.offset = range.start;
  }
  const live = livePending(changes);
  // A pure insertion or deletion next to identical characters ("a" + "a") could sit at several
  // places; prefer the one that continues the author's current run, as a caret would.
  if (!precise && (added === '') !== (removed === '')) {
    let t = added || removed;
    let a = at;
    const own = live.filter((c) => c.author === author);
    const continues = (pos: number, txt: string) =>
      added
        ? own.some((c) => c.kind === 'insert' && pos >= c.offset! && pos <= c.offset! + c.text.length)
        : own.some((c) => (c.kind === 'delete' && (c.offset === pos || c.offset === pos + txt.length)) || (c.kind === 'insert' && pos >= c.offset! && pos + txt.length <= c.offset! + c.text.length));
    while (!continues(a, t) && a > 0 && prev[a - 1] === t[t.length - 1]) {
      t = prev[a - 1] + t.slice(0, -1);
      a--;
    }
    if (continues(a, t)) {
      at = a;
      if (added) added = t;
      else removed = t;
    }
  }
  let touched = 0;

  // 1. Removal [at, at + R): own pending insertions shrink; the rest becomes a deletion.
  if (removed.length > 0) {
    const R = removed.length;
    const covered = new Array<boolean>(R).fill(false);
    for (const ins of live.filter((c) => c.kind === 'insert' && c.author === author)) {
      const o = ins.offset!;
      const a = Math.max(o, at);
      const b = Math.min(o + ins.text.length, at + R);
      if (b > a) {
        for (let i = a; i < b; i++) covered[i - at] = true;
        ins.text = ins.text.slice(0, a - o) + ins.text.slice(b - o);
        touched++;
      }
    }
    const outside = removed.split('').filter((_, i) => !covered[i]).join('');
    // A deletion that ends where this one starts was made with Backspace; one at the same
    // place was made with Delete. Both runs merge into one change, like Word.
    const ownDeletes = live.filter((c) => c.kind === 'delete' && c.author === author);
    const backRun = ownDeletes.find((c) => c.offset === at + R);
    const fwdRun = ownDeletes.find((c) => c.offset === at);
    // Shift offsets after the removed span.
    for (const c of live) {
      const o = c.offset!;
      if (o >= at + R) c.offset = o - R;
      else if (o > at) c.offset = at;
    }
    if (outside.length > 0) {
      const spans = sliceCaptures(verifiedCaptures(prev, captured), at, at + R);
      const shrink: Replacement[] = [];
      for (let i = 0; (spans.length || bindings?.length) && i < R; i++) {
        if (!covered[i]) continue;
        const start = i;
        while (i + 1 < R && covered[i + 1]) i++;
        shrink.push({ start, end: i + 1, replacement: '' });
      }
      const deleted = moveCaptures(removed, outside, spans, shrink) ?? [];
      // Keep even a partially cut token: successive Backspace/Delete events
      // may finish removing it. Its original start can precede this splice.
      const removedBindings: CitationBinding[] = [];
      let cut = 0, removedCount = 0;
      for (const b of bindings ?? []) {
        if (b.start >= at + R) break;
        const relative = b.start - at;
        if (relative + b.text.length <= 0 || !prev.startsWith(b.text, b.start)) continue;
        while (cut < shrink.length && shrink[cut].end <= relative) {
          removedCount += shrink[cut].end - shrink[cut].start;
          cut++;
        }
        if (cut < shrink.length && shrink[cut].start < relative + b.text.length) continue;
        removedBindings.push({ ...b, start: relative - removedCount });
      }
      const run = backRun ?? fwdRun;
      if (run) {
        const previous = verifiedCaptures(run.text, run.removedCaptures);
        const shifted = (spans: TextRange[], by: number) => spans.map((r) => ({ ...r, start: r.start + by }));
        if (deleted.length || previous.length) run.removedCaptures = run === backRun
          ? [...deleted, ...shifted(previous, outside.length)] : [...previous, ...shifted(deleted, run.text.length)];
        const combined = [
          ...(run.removedBindings ?? []).map((b) => ({ ...b, start: b.start + (run === backRun ? outside.length : 0) })),
          ...removedBindings.map((b) => ({ ...b, start: b.start + (run === backRun ? 0 : run.text.length) })),
        ];
        if (combined.length) {
          const seen = new Set<number>();
          run.removedBindings = combined.filter((b) => !seen.has(b.start) && seen.add(b.start)).sort((a, b) => a.start - b.start);
        }
        run.text = run === backRun ? outside + run.text : run.text + outside;
        if (run.removedCaptures) run.removedCaptures = compactCaptures(run.text, run.removedCaptures);
        run.beforeContext = lineBefore(next, at);
        run.afterContext = lineAfter(next, at);
      } else {
        changes.unshift({
          id: newId(),
          kind: 'delete',
          text: outside,
          ...(deleted.length && { removedCaptures: deleted }),
          ...(removedBindings.length && { removedBindings }),
          beforeContext: lineBefore(next, at),
          afterContext: lineAfter(next, at),
          author,
          createdAt: now,
          status: 'pending',
          live: true,
          offset: at,
        });
      }
      touched++;
    }
    for (let i = changes.length - 1; i >= 0; i--) {
      const c = changes[i];
      if (c.live && c.kind === 'insert' && c.status === 'pending' && c.text.length === 0) changes.splice(i, 1);
    }
  }

  // 2. Addition at `at`: extend an adjacent own insertion or start a new one.
  if (added.length > 0) {
    const A = added.length;
    const host = livePending(changes).find(
      (c) => c.kind === 'insert' && c.author === author && at >= c.offset! && at <= c.offset! + c.text.length
    );
    for (const c of livePending(changes)) {
      if (c === host) continue;
      if (c.offset! > at || (c.kind === 'insert' && c.offset === at)) c.offset = c.offset! + A;
    }
    if (host) {
      const k = at - host.offset!;
      host.text = host.text.slice(0, k) + added + host.text.slice(k);
    } else {
      changes.unshift({
        id: newId(),
        kind: 'insert',
        text: added,
        beforeContext: lineBefore(next, at),
        afterContext: lineAfter(next, at + A),
        author,
        createdAt: now,
        status: 'pending',
        live: true,
        offset: at,
      });
    }
    touched++;
  }
  for (const c of livePending(changes)) anchorChange(c, next, c.offset!);
  rebaseTrackedChanges(changes.filter((c) => !c.live), prev, next,
    [{ start: at, end: at + removed.length, replacement: added }]);
  return touched;
}

/** A non-tracked edit still moves earlier pending changes. */
export function followUntrackedEdit(changes: TrackedChangeItem[], previous: string, next: string, precise?: Replacement): void {
  if (precise) return rebaseTrackedChanges(changes, previous, next, [precise]);
  const edit = diffSpan(previous, next);
  if (edit) rebaseTrackedChanges(changes, previous, next, [
    { start: edit.at, end: edit.at + edit.removed.length, replacement: edit.added },
  ]);
}

/** Resolve a live or explicitly marked change. A stale range remains pending
 * until the author can decide on it without changing unrelated text. */
export function resolveLiveChange(changes: TrackedChangeItem[], tc: TrackedChangeItem, decision: 'accept' | 'reject', body: string): string {
  if (tc.status !== 'pending') return body;
  const remove = tc.kind === 'insert' ? decision === 'reject' : !tc.live && decision === 'accept';
  const restore = tc.live && tc.kind === 'delete' && decision === 'reject';
  const status = decision === 'accept' ? 'accepted' : 'rejected';
  if (!remove && !restore) {
    // Legacy snapshot deletions may refer to absent text. Do not append them
    // to the end or insert them at a guessed position.
    if (!tc.live && tc.kind === 'delete' && !changeRange(tc, body)) return body;
    tc.status = status;
    return body;
  }
  const range = changeRange(tc, body);
  if (!range) {
    if (!tc.live && tc.kind === 'delete' && tc.offset === undefined && !tc.unplaced && !body.includes(tc.text)) tc.status = status;
    else markUnplaced(tc);
    return body;
  }
  tc.status = status;
  const replacement = restore ? tc.text : '';
  const next = body.slice(0, range.start) + replacement + body.slice(range.end);
  rebaseTrackedChanges(changes, body, next, [{ ...range, replacement }]);
  return next;
}

/** A rejection restores exactly the provenance removed at the same position.
 * Use that position even if the manuscript contains the same text elsewhere. */
export function resolveWriterChange(
  writer: { bodyMarkdown: string; captured?: TextRange[]; bindings?: CitationBinding[]; trackedChanges: TrackedChangeItem[] },
  tc: TrackedChangeItem, decision: 'accept' | 'reject', scope?: ReturnType<typeof citationScope>,
) {
  const range = changeRange(tc, writer.bodyMarkdown);
  const restore = tc.live && tc.kind === 'delete' && decision === 'reject';
  if (restore && range && scope) {
    const candidate = writer.bodyMarkdown.slice(0, range.start) + tc.text + writer.bodyMarkdown.slice(range.end);
    // A stale or retired identity needs review. Leave the change pending
    // instead of inserting another paper's key or altering the quoted text.
    const removed = new Map((tc.removedBindings ?? []).map((b) => [b.start, b]));
    for (const b of removed.values()) {
      const key = b.text.slice(1);
      const at = range.start + b.start;
      if (at < 0 || !candidate.startsWith(b.text, at) ||
          b.docId && !matchesBinding(b, key, scope.resolve(key), scope.libraryId)) return;
    }
    // Legacy changes with no identity cannot authorize a new citation. A
    // quoted example or inline code is still safe to restore verbatim.
    const proposed = { bodyMarkdown: writer.bodyMarkdown, captured: writer.captured };
    replaceWriterBody(proposed, candidate, undefined, {
      edit: { ...range, replacement: tc.text }, captured: verifiedCaptures(tc.text, tc.removedCaptures),
    });
    for (const c of writingCitations(candidate, proposed.captured)) {
      if (!c.supported || c.start >= range.start + tc.text.length || c.end <= range.start) continue;
      if (removed.get(c.start - range.start)?.text !== '@' + c.key) return;
    }
  }
  const next = resolveLiveChange(writer.trackedChanges, tc, decision, writer.bodyMarkdown);
  if (!range || next === writer.bodyMarkdown) return;
  replaceWriterBody(writer, next, undefined, {
    edit: { ...range, replacement: restore ? tc.text : '' },
    captured: restore ? verifiedCaptures(tc.text, tc.removedCaptures) : [],
    bindings: restore ? tc.removedBindings : undefined,
  });
  if (scope) writer.bindings = bindDraftCitations(next, writer.captured, writer.bindings, scope);
}
