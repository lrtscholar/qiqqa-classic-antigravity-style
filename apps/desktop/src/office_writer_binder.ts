// Scrivener-style binder for the Academic Writer: the manuscript's heading outline with word
// counts, jump-to-section, and moving whole sections (with their subsections) up, down or by drag.
import { writingLines } from './writing_citations';
import { anchorChange, changeRange, commentRange, markUnplaced } from './writing_changes';
import { sliceCaptures, verifiedCaptures, type TextRange } from './writing_ranges';
import type { WriterState } from './office_types';
import { html, setHtml } from './html_util';

export interface OutlineSection {
  /** 1–3 for # to ###. */
  level: number;
  title: string;
  /** Character range of the section in the markdown, heading line included, up to the next heading of any level. */
  start: number;
  end: number;
  /** Words in this section's own text, without subsections. */
  words: number;
  /** End of the section including its subsections. */
  blockEnd: number;
}

function countWords(s: string): number {
  const m = s.replace(/[#>*_$`]/g, ' ').match(/[A-Za-z0-9À-￿][\w'’À-￿-]*/g);
  return m ? m.length : 0;
}

export function parseOutline(md: string, captured?: TextRange[]): OutlineSection[] {
  const heads: { level: number; title: string; start: number; lineEnd: number }[] = [];
  for (const { syntax, raw, start, code } of writingLines(md, captured)) {
    const prefix = /^(#{1,3})[ \t]+/.exec(syntax);
    if (!code && prefix && raw.slice(prefix[0].length).trim()) {
      heads.push({ level: prefix[1].length, title: raw.slice(prefix[0].length).trim(), start, lineEnd: start + raw.length });
    }
  }
  return heads.map((h, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].start : md.length;
    let blockEnd = md.length;
    for (let j = i + 1; j < heads.length; j++) {
      if (heads[j].level <= h.level) {
        blockEnd = heads[j].start;
        break;
      }
    }
    return { level: h.level, title: h.title, start: h.start, end, words: countWords(md.slice(h.lineEnd, end)), blockEnd };
  });
}

/** Index of the sibling before (dir −1) or after (dir +1) section `idx`, or −1 when there is none. */
export function siblingIndex(outline: OutlineSection[], idx: number, dir: -1 | 1): number {
  const me = outline[idx];
  if (!me) return -1;
  for (let j = idx + dir; j >= 0 && j < outline.length; j += dir) {
    if (outline[j].level < me.level) return -1;
    if (outline[j].level === me.level) return j;
  }
  return -1;
}

interface Slice { start: number; end: number; offset: number }

/** Move exact, contiguous section bodies. Keep each separator (including
 * CRLF and the final newline) in its original slot. The returned permutation
 * is independent of heading text, duplicate phrases and section lengths. */
function reordered(md: string, outline: OutlineSection[], from: number, to: number) {
  if (!outline[from] || !outline[to] || from === to) return;
  const lo = Math.min(from, to), hi = Math.max(from, to);
  const siblings: { start: number; end: number; blockEnd: number }[] = [];
  for (let i = lo; ; i = siblingIndex(outline, i, 1)) {
    if (i < 0 || i > hi) return;
    const { start, blockEnd } = outline[i];
    let end = blockEnd;
    while (end > start && (md[end - 1] === '\n' || md[end - 1] === '\r')) end--;
    siblings.push({ start, end, blockEnd });
    if (i === hi) break;
  }
  const order = [...siblings];
  if (from === lo) order.push(order.shift()!);
  else order.unshift(order.pop()!);
  let text = '';
  const slices: Slice[] = [];
  function include(start: number, end: number) {
    if (start >= end) return;
    slices.push({ start, end, offset: text.length - start });
    text += md.slice(start, end);
  }
  include(0, outline[lo].start);
  for (const [index, body] of order.entries()) {
    include(body.start, body.end);
    include(siblings[index].end, siblings[index].blockEnd);
  }
  include(outline[hi].blockEnd, md.length);
  return { text, slices };
}

export function moveSection(md: string, idx: number, dir: -1 | 1): string {
  const outline = parseOutline(md);
  return reordered(md, outline, idx, siblingIndex(outline, idx, dir))?.text ?? md;
}

export function moveSectionTo(md: string, from: number, to: number): string {
  return reordered(md, parseOutline(md), from, to)?.text ?? md;
}

/** Dragging is a permutation, never an insertion of a new quoted section.
 * Anchor edits in the old text and move only ranges wholly inside one slice. */
export function moveWriterSection(w: WriterState, from: number, to: number) {
  const prior = w.bodyMarkdown;
  const move = reordered(prior, parseOutline(prior, w.captured), from, to);
  if (!move) return false;
  const { text, slices } = move;
  function moved(range?: { start: number; end: number }) {
    if (!range) return;
    const slice = slices.find((s) => range.start >= s.start && range.end <= s.end &&
      (range.start < s.end || s.end === prior.length || prior[range.start] === '\n' || prior[range.start] === '\r'));
    if (slice) return range.start + slice.offset;
  }
  const captures = verifiedCaptures(prior, w.captured);
  if (captures.length) w.captured = slices.flatMap(({ start, end, offset }) =>
    sliceCaptures(captures, start, end).map((s) => ({ ...s, start: s.start + start + offset })));
  if (w.bindings) w.bindings = w.bindings.map((b) => {
    const start = moved({ start: b.start, end: b.start + b.text.length });
    return start !== undefined ? { ...b, start } : { ...b, docId: null };
  }).sort((a, b) => a.start - b.start);
  for (const change of w.trackedChanges) {
    if (change.status !== 'pending') continue;
    const at = moved(changeRange(change, prior));
    if (at === undefined) markUnplaced(change);
    else anchorChange(change, text, at);
  }
  for (const thread of w.marginComments) {
    const at = moved(commentRange(thread, prior));
    if (at === undefined) thread.unplaced = true;
    else thread.offset = at;
  }
  w.bodyMarkdown = text;
  return true;
}

export interface BinderCallbacks {
  getBody: () => string;
  getCaptures: () => TextRange[] | undefined;
  move: (from: number, to: number, note: string) => void;
  setBody: (md: string, note: string) => void;
  jumpTo: (start: number, end: number) => void;
}

function binderSummary(outline: OutlineSection[]) {
  const total = outline.reduce((a, s) => a + s.words, 0);
  return `Binder · ${outline.length} section${outline.length === 1 ? '' : 's'} · ${total} words in sections`;
}

function wordShare(words: number, target: number) {
  return target > 0 ? `${Math.round((words / target) * 100)}% of the ${target}-word target` : '';
}

/** Renders the binder into `host` and wires its controls. */
export function renderWriterBinder(host: HTMLElement, cb: BinderCallbacks, targetWords: number) {
  let md: string | undefined, captured: TextRange[] | undefined;
  let outline: OutlineSection[] = [];
  function refresh() {
    const text = cb.getBody(), spans = cb.getCaptures();
    if (text === md && captured === spans) return true;
    const next = parseOutline(text, spans);
    const redraw = md === undefined || outline.length !== next.length || next.some((s, i) =>
      s.title !== outline[i].title || s.level !== outline[i].level);
    if (!redraw && next.some((s, i) => s.words !== outline[i].words)) {
      // Typing prose must not rebuild every heading and steal focus.
      host.querySelector('[data-binder-summary]')!.textContent = binderSummary(next);
      next.forEach((s, i) => {
        if (s.words === outline[i].words) return;
        const count = host.querySelector<HTMLElement>(`[data-binder-words="${i}"]`)!;
        count.textContent = `${s.words} w`;
        count.title = wordShare(s.words, targetWords);
      });
    }
    md = text;
    captured = spans;
    outline = next;
    if (redraw) drawBinder(host, cb, targetWords, next, refresh, (i) => outline[i]);
    return false;
  }
  refresh();
  return refresh;
}

function drawBinder(host: HTMLElement, cb: BinderCallbacks, targetWords: number, outline: OutlineSection[],
  refresh: () => boolean, latest: (index: number) => OutlineSection) {
  const open = host.querySelector('details')?.open ?? true;
  setHtml(host, html`
    <details class="aos-card aos-binder" open>
      <summary class="aos-card-title" style="cursor:pointer;">
        <span data-binder-summary>${binderSummary(outline)}</span>
        <button class="aos-btn aos-btn-sm" id="aos-binder-add" title="Add a top-level section at the end">+ Section</button>
      </summary>
      ${
        outline.length === 0
          ? html`<div class="aos-muted">No headings yet. Start a line with <code>#</code>, <code>##</code> or <code>###</code> to make a section.</div>`
          : html`<ol class="aos-binder-list" role="list" style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px;">
          ${outline.map(
            (s, i) => html`<li draggable="true" data-binder-idx="${i}" data-binder-level="${s.level}"
                style="display:flex;align-items:center;gap:6px;padding:2px 4px 2px ${4 + (s.level - 1) * 16}px;border-radius:4px;">
              <span aria-hidden="true" class="aos-muted" style="cursor:grab;">⠿</span>
              <button class="aos-btn aos-btn-sm" style="flex:1;min-width:0;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:none;background:none;font-weight:${s.level === 1 ? '700' : '500'};" data-binder-jump="${i}" title="Go to “${s.title}”">${s.title}</button>
              <span data-binder-words="${i}" class="aos-muted" style="font-variant-numeric:tabular-nums;white-space:nowrap;" title="${wordShare(s.words, targetWords)}">${s.words} w</span>
              <button class="aos-btn aos-btn-sm" data-binder-move="${i}:-1" aria-label="Move “${s.title}” up" ${siblingIndex(outline, i, -1) < 0 ? 'disabled' : ''}>↑</button>
              <button class="aos-btn aos-btn-sm" data-binder-move="${i}:1" aria-label="Move “${s.title}” down" ${siblingIndex(outline, i, 1) < 0 ? 'disabled' : ''}>↓</button>
            </li>`
          )}
        </ol>`
      }
    </details>
  `);

  const details = host.querySelector('details')!;
  details.open = open;
  // Capture the exact text and source boundaries shown by this generation
  // of controls. A queued button click or drag cannot target a newer outline.
  function current() {
    return details.isConnected && host.contains(details) && refresh();
  }
  host.querySelector<HTMLButtonElement>('#aos-binder-add')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (!current()) return;
    const cur = cb.getBody();
    cb.setBody(`${cur}\n\n# Untitled section\n\n`, 'Added a section at the end of the manuscript.');
  });
  host.querySelectorAll<HTMLButtonElement>('[data-binder-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!current()) return;
      const s = latest(Number(btn.dataset.binderJump));
      if (s) cb.jumpTo(s.start, s.start + cb.getBody().slice(s.start, s.end).split(/\r?\n/, 1)[0].length);
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-binder-move]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!current()) return;
      const [i, d] = (btn.dataset.binderMove ?? '0:1').split(':').map(Number);
      cb.move(i, siblingIndex(outline, i, d === -1 ? -1 : 1), `Moved “${outline[i]?.title ?? 'section'}” ${d === -1 ? 'up' : 'down'}.`);
    });
  });
  let dragFrom = -1;
  host.querySelectorAll<HTMLElement>('[data-binder-idx]').forEach((li) => {
    li.addEventListener('dragstart', (e) => {
      if (!current()) return e.preventDefault();
      dragFrom = Number(li.dataset.binderIdx);
      e.dataTransfer?.setData('text/plain', String(dragFrom));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    li.addEventListener('dragover', (e) => {
      const to = Number(li.dataset.binderIdx);
      if (dragFrom >= 0 && outline[to]?.level === outline[dragFrom]?.level) {
        e.preventDefault();
        li.style.outline = '2px dashed var(--q-link)';
      }
    });
    li.addEventListener('dragleave', () => {
      li.style.outline = '';
    });
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      li.style.outline = '';
      const to = Number(li.dataset.binderIdx);
      if (dragFrom < 0 || to === dragFrom || !current()) return;
      cb.move(dragFrom, to, `Moved “${outline[dragFrom]?.title ?? 'section'}”.`);
      dragFrom = -1;
    });
  });
}
