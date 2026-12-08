// Scrivener-style binder for the Academic Writer: the manuscript's heading outline with word
// counts, jump-to-section, and moving whole sections (with their subsections) up, down or by drag.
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

export function parseOutline(md: string): OutlineSection[] {
  const heads: { level: number; title: string; start: number; lineEnd: number }[] = [];
  const re = /^(#{1,3})\s+(.+)$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md)) !== null) heads.push({ level: m[1].length, title: m[2].trim(), start: m.index, lineEnd: m.index + m[0].length });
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

function withNewline(s: string): string {
  return s.endsWith('\n') ? s : `${s}\n`;
}

/** Swaps section `idx` (with its subsections) with its previous or next sibling. */
export function moveSection(md: string, idx: number, dir: -1 | 1): string {
  const outline = parseOutline(md);
  const sib = siblingIndex(outline, idx, dir);
  if (sib < 0) return md;
  const [first, second] = dir === -1 ? [outline[sib], outline[idx]] : [outline[idx], outline[sib]];
  const a = md.slice(first.start, first.blockEnd);
  const b = md.slice(second.start, second.blockEnd);
  const tail = md.slice(second.blockEnd);
  // Keep the text between the blocks; make each block end with a newline so headings stay on their own line.
  return md.slice(0, first.start) + withNewline(b) + (tail || !a.endsWith('\n') ? withNewline(a) : a) + tail;
}

/** Moves section `from` to the position of sibling `to` (drag and drop), one swap at a time. */
export function moveSectionTo(md: string, from: number, to: number): string {
  let cur = md;
  let idx = from;
  const dir: -1 | 1 = to < from ? -1 : 1;
  for (let guard = 0; guard < 200; guard++) {
    const outline = parseOutline(cur);
    const target = outline[to];
    const me = outline[idx];
    if (!me || !target || idx === to) break;
    const sib = siblingIndex(outline, idx, dir);
    if (sib < 0) break;
    const reached = dir === -1 ? sib <= to : sib >= to;
    const next = moveSection(cur, idx, dir);
    if (next === cur) break;
    cur = next;
    const after = parseOutline(cur);
    // Find our section again by title and level near its new spot.
    const found = after.findIndex((s, i) => s.title === me.title && s.level === me.level && (dir === -1 ? i <= idx : i >= idx));
    if (found < 0) break;
    idx = found;
    if (reached) break;
  }
  return cur;
}

export interface BinderCallbacks {
  getBody: () => string;
  setBody: (md: string, note: string) => void;
  jumpTo: (start: number, end: number) => void;
}

/** Renders the binder into `host` and wires its controls. */
export function renderWriterBinder(host: HTMLElement, cb: BinderCallbacks, targetWords: number): void {
  const md = cb.getBody();
  const outline = parseOutline(md);
  const total = outline.reduce((a, s) => a + s.words, 0);
  setHtml(host, html`
    <details class="aos-card aos-binder" open>
      <summary class="aos-card-title" style="cursor:pointer;">
        <span>Binder · ${outline.length} section${outline.length === 1 ? '' : 's'} · ${total} words in sections</span>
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
              <span class="aos-muted" style="font-variant-numeric:tabular-nums;white-space:nowrap;" title="${targetWords > 0 ? `${Math.round((s.words / targetWords) * 100)}% of the ${targetWords}-word target` : ''}">${s.words} w</span>
              <button class="aos-btn aos-btn-sm" data-binder-move="${i}:-1" aria-label="Move “${s.title}” up" ${siblingIndex(outline, i, -1) < 0 ? 'disabled' : ''}>↑</button>
              <button class="aos-btn aos-btn-sm" data-binder-move="${i}:1" aria-label="Move “${s.title}” down" ${siblingIndex(outline, i, 1) < 0 ? 'disabled' : ''}>↓</button>
            </li>`
          )}
        </ol>`
      }
    </details>
  `);

  host.querySelector<HTMLButtonElement>('#aos-binder-add')?.addEventListener('click', (e) => {
    e.preventDefault();
    const cur = cb.getBody();
    cb.setBody(`${cur.replace(/\s*$/, '')}\n\n# Untitled section\n\n`, 'Added a section at the end of the manuscript.');
  });
  host.querySelectorAll<HTMLButtonElement>('[data-binder-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const s = outline[Number(btn.dataset.binderJump)];
      if (s) cb.jumpTo(s.start, s.start + s.title.length + s.level + 1);
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-binder-move]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [i, d] = (btn.dataset.binderMove ?? '0:1').split(':').map(Number);
      const next = moveSection(cb.getBody(), i, d === -1 ? -1 : 1);
      if (next !== cb.getBody()) cb.setBody(next, `Moved “${outline[i]?.title ?? 'section'}” ${d === -1 ? 'up' : 'down'}.`);
    });
  });
  let dragFrom = -1;
  host.querySelectorAll<HTMLElement>('[data-binder-idx]').forEach((li) => {
    li.addEventListener('dragstart', (e) => {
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
      if (dragFrom < 0 || to === dragFrom) return;
      const next = moveSectionTo(cb.getBody(), dragFrom, to);
      if (next !== cb.getBody()) cb.setBody(next, `Moved “${outline[dragFrom]?.title ?? 'section'}”.`);
      dragFrom = -1;
    });
  });
}
