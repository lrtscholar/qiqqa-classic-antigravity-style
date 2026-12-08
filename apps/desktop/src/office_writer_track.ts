// Keystroke-level track changes for the Academic Writer (Word "Track Changes" semantics):
// typing records insertions, deleting records deletions, deleting your own pending insertion
// just shrinks it, and Reject puts deleted text back where it was.
import type { TrackedChangeItem } from './office_types';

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
  return changes.filter((c) => c.live && c.status === 'pending' && typeof c.offset === 'number');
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
  newId: () => string
): number {
  const span = diffSpan(prev, next);
  if (!span) return 0;
  let { at, removed, added } = span;
  const live = livePending(changes);
  // A pure insertion or deletion next to identical characters ("a" + "a") could sit at several
  // places; prefer the one that continues the author's current run, as a caret would.
  if ((added === '') !== (removed === '')) {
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
    const outside = Array.from(removed).filter((_, i) => !covered[i]).join('');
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
      const run = backRun ?? fwdRun;
      if (run) {
        run.text = run === backRun ? outside + run.text : run.text + outside;
        run.beforeContext = lineBefore(next, at);
        run.afterContext = lineAfter(next, at);
      } else {
        changes.unshift({
          id: newId(),
          kind: 'delete',
          text: outside,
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
  return touched;
}

/**
 * Applies Accept or Reject to one live change and returns the new text. Rejecting an insertion
 * removes it; rejecting a deletion restores it; accepting either keeps the current text.
 */
export function resolveLiveChange(changes: TrackedChangeItem[], tc: TrackedChangeItem, decision: 'accept' | 'reject', body: string): string {
  tc.status = decision === 'accept' ? 'accepted' : 'rejected';
  if (decision === 'accept') return body;
  const others = livePending(changes).filter((c) => c !== tc);
  if (tc.kind === 'insert') {
    let o = tc.offset ?? -1;
    if (!(o >= 0 && body.slice(o, o + tc.text.length) === tc.text)) o = body.indexOf(tc.text);
    if (o < 0) return body;
    const L = tc.text.length;
    for (const c of others) if (c.offset! >= o + L) c.offset = c.offset! - L;
    else if (c.offset! > o) c.offset = o;
    return body.slice(0, o) + body.slice(o + L);
  }
  let o = tc.offset ?? -1;
  const ctx = `${tc.beforeContext}${tc.afterContext ?? ''}`;
  if (!(o >= 0 && o <= body.length && body.slice(Math.max(0, o - tc.beforeContext.length), o) === tc.beforeContext)) {
    const found = ctx ? body.indexOf(ctx) : -1;
    o = found >= 0 ? found + tc.beforeContext.length : Math.min(Math.max(0, o), body.length);
  }
  const L = tc.text.length;
  for (const c of others) if (c.offset! >= o) c.offset = c.offset! + L;
  return body.slice(0, o) + tc.text + body.slice(o);
}
