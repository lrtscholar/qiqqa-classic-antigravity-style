// Scholarly Clipboard Manager — clip cards: rendering, keyboard, selection and drag-and-drop.
// Shared by the dockable pane and the Ctrl+Shift+V picker.

import {
  CLIP_DRAG_MIME,
  formatClips,
  paperLabel,
  rangeIds,
  type Clip,
  type ClipStackState,
  type PasteFormatId,
} from './clip_stack_core';
import { html, safeUrl, setHtml, type SafeHtml } from './html_util';

/** A draggable card owns a handle gesture. A selection inside the card
 * (including a Text target) or its editor is never a whole-card gesture. */
export function dragCard(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element) || !target.matches('.cs-card, .cs-grip')) return null;
  return target.closest<HTMLElement>('.cs-card[draggable="true"]');
}

/** A drop identifies an insertion point, never a replacement selection.
 * Legacy DOM ranges can position rich text but cannot address an input's
 * value. Append when the webview cannot resolve a point in this editor. */
export function clipDropCaret(editor: HTMLElement, { clientX: x, clientY: y }: Pick<DragEvent, 'clientX' | 'clientY'>) {
  const doc = editor.ownerDocument;
  const control = editor.matches('input, textarea');
  const limit = (node: Node) => control ? (editor as HTMLInputElement | HTMLTextAreaElement).value.length
    : node.nodeType === 3 ? node.textContent!.length : node.childNodes.length;
  try {
    const point = doc.caretPositionFromPoint?.(x, y);
    const range = !point && !control ? doc.caretRangeFromPoint?.(x, y) : null;
    const node = point?.offsetNode ?? range?.startContainer;
    const offset = point?.offset ?? range?.startOffset;
    if (node && (control ? node === editor : editor.contains(node)) && offset !== undefined &&
        Number.isSafeInteger(offset) && offset >= 0 && offset <= limit(node)) return { node, offset, fallback: false };
  } catch { /* Some webviews expose the caret API but reject the lookup. */ }
  return { node: editor, offset: limit(editor), fallback: true };
}

/** A webview can refuse a custom type while accepting plain text. Never
 * start a whole-card drag if the passage would travel without its source. */
export function setClipDragData(
  data: Pick<DataTransfer, 'types' | 'setData' | 'clearData'>, clips: Clip[], format: PasteFormatId, separator: string,
): boolean {
  try {
    data.setData(CLIP_DRAG_MIME, JSON.stringify(clips));
    if (data.types.includes(CLIP_DRAG_MIME)) {
      data.setData('text/plain', formatClips(clips, format, separator));
      if (data.types.includes(CLIP_DRAG_MIME) && data.types.includes('text/plain')) return true;
    }
  } catch { /* The caller cancels the gesture on either write failure. */ }
  try { data.clearData(); } catch { /* A read-only transfer can still be canceled. */ }
  return false;
}

/** What the clipboard views need from the app shell (built in main_clip_stack.ts). */
export interface ClipStackCtx {
  onToast(message: string): void;
  /** Opens the source paper at the clip's page. */
  onJump(clip: Clip): void;
  /** Writes text to the system clipboard; resolves true only if the clipboard accepted it. */
  copy(output: import('./clip_stack_output').StackOutput, success: string): Promise<boolean>;
  /** Inserts at the caret of the last text field used outside the clipboard views. */
  insertAtCursor(text: string, captured?: import('./writing_ranges').TextRange[], clips?: Clip[]): boolean | 'blocked';
  /** A short name for that field ("Notes editor"), or null when there is none. */
  cursorLabel(): string | null;
  /** Calls `cb` whenever the remembered caret field changes or is forgotten. Returns an unsubscribe. */
  onCursorChange?(cb: () => void): () => void;
  canJump(clip: Clip): boolean;
  /** Paste-all destinations beyond the system clipboard and the caret. */
  targets: ClipTarget[];
}

export interface ClipTarget {
  id: string;
  label: string;
  title: string;
  run(clips: Clip[], formatted: string, format: PasteFormatId): void | Promise<void>;
}

export const TYPE_BADGE: Record<Clip['contentType'], string> = {
  text: 'TXT',
  quote: 'QUOTE',
  citation: 'CITE',
  equation: 'EQ',
  table: 'TABLE',
  image: 'IMG',
};

function timeLabel(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function clipMetaLine(c: Clip): string {
  const bits: string[] = [];
  if (c.sourceDocId || c.citekey || c.authors) bits.push(paperLabel(c));
  if (c.page != null) bits.push(c.pageEnd != null && c.pageEnd > c.page ? `pp. ${c.page}–${c.pageEnd}` : `p. ${c.page}`);
  if (c.origin) bits.push(c.origin);
  const t = timeLabel(c.createdAt);
  if (t) bits.push(t);
  return bits.join(' · ');
}

export interface ClipListOptions {
  host: HTMLElement;
  ctx: ClipStackCtx;
  state: ClipStackState;
  visible: Clip[];
  selected: Set<string>;
  /** Clip ids in the current collection (highlighted). */
  collectionIds: Set<string>;
  editingId: string | null;
  /** Compact cards (picker): no edit form, no drag. */
  compact?: boolean;
  /** Ids → 1-based number shown for quick paste in the picker. */
  numbered?: boolean;
  onSelectionChange(next: Set<string>, anchor: string | null): void;
  anchorId: string | null;
  onCopyOne(c: Clip): void;
  onTogglePin?(c: Clip): void;
  onEdit?(id: string | null): void;
  onSaveEdit?(id: string, patch: { text: string; note: string; tags: string[] }): void;
  onDelete?(ids: string[]): void;
  onMove?(ids: string[], toIndexInAll: number): void;
  onMoveBy?(id: string, delta: -1 | 1): void;
  /** Format used for text/plain when clips are dragged out. */
  dragFormat: PasteFormatId;
  separator: string;
}

function cardHtml(c: Clip, i: number, o: ClipListOptions): SafeHtml {
  const sel = o.selected.has(c.id);
  const inCollection = o.collectionIds.has(c.id);
  const canJump = o.ctx.canJump(c);
  const editing = o.editingId === c.id && !o.compact;
  const swatch = c.highlightColor && /^#[0-9a-f]{3,8}$/i.test(c.highlightColor) ? c.highlightColor : '';
  return html`<li class="cs-card${sel ? ' is-selected' : ''}${inCollection ? ' in-collection' : ''}${c.pinned ? ' is-pinned' : ''}"
      tabindex="-1" data-clip-id="${c.id}"
      aria-keyshortcuts="Space Enter Delete P E O Alt+ArrowUp Alt+ArrowDown"
      draggable="${o.compact || editing ? 'false' : 'true'}">
    <div class="cs-card-row">
      ${o.compact
        ? html`<span class="cs-num" aria-hidden="true">${o.numbered && i < 9 ? String(i + 1) : ''}</span>`
        : html`<span class="cs-grip" aria-hidden="true" title="Drag to reorder, or drop onto Notes, Writer or the canvas">⋮⋮</span>`}
      <input type="checkbox" class="cs-check" data-act="check" ${sel ? 'checked' : ''} aria-label="Select clip ${i + 1}" />
      ${swatch ? html`<span class="cs-swatch" style="background:${swatch}" aria-hidden="true"></span>` : ''}
      <span class="cs-badge" data-type="${c.contentType}">${TYPE_BADGE[c.contentType]}</span>
      ${c.pinned ? html`<span class="cs-pin-flag" title="Pinned: kept when you clear the stack">📌<span class="cs-sr">Pinned</span></span>` : ''}
      ${inCollection ? html`<span class="cs-coll-flag" title="In the current collection">● <span class="cs-sr">In collection</span></span>` : ''}
      <span class="cs-meta" title="${clipMetaLine(c)}">${clipMetaLine(c)}</span>
      <span class="cs-card-actions">
        ${canJump ? html`<button class="cs-icon-btn" data-act="jump" title="Open the source page" aria-label="Open the source page">↗</button>` : ''}
        <button class="cs-icon-btn" data-act="copy" title="Copy this clip" aria-label="Copy this clip">⧉</button>
        ${o.compact
          ? ''
          : html`<button class="cs-icon-btn" data-act="pin" aria-pressed="${c.pinned ? 'true' : 'false'}" title="${c.pinned ? 'Unpin' : 'Pin (keep when clearing)'}" aria-label="${c.pinned ? 'Unpin clip' : 'Pin clip'}">📌</button>
              <button class="cs-icon-btn" data-act="edit" title="Edit text, note and tags" aria-label="Edit clip">✎</button>
              <button class="cs-icon-btn" data-act="delete" title="Delete clip (Del)" aria-label="Delete clip">✕</button>`}
      </span>
    </div>
    ${editing
      ? html`<div class="cs-edit">
          <label class="cs-sr" for="cs-edit-text-${c.id}">Clip text</label>
          <textarea id="cs-edit-text-${c.id}" class="cs-edit-text" rows="5">${c.text}</textarea>
          <div class="cs-edit-row">
            <label>Note <textarea class="cs-edit-note" rows="3" placeholder="Why this matters">${c.note}</textarea></label>
            <label>Tags <input class="cs-edit-tags" value="${c.tags.join(', ')}" placeholder="method, limitation" /></label>
          </div>
          <div class="cs-edit-row">
            <button class="aug-small-btn primary" data-act="save">Save</button>
            <button class="aug-small-btn" data-act="cancel">Cancel</button>
          </div>
        </div>`
      : html`${c.imageDataUrl ? html`<img class="cs-img" src="${safeUrl(c.imageDataUrl, true)}" alt="${c.page ? `Snapshot, p. ${c.page}` : 'Snapshot'}" />` : ''}
          <div class="cs-text${c.contentType === 'equation' || c.contentType === 'table' ? ' is-mono' : ''}">${c.text}</div>
          ${c.note ? html`<div class="cs-note">${c.note}</div>` : ''}
          ${c.tags.length ? html`<div class="cs-tags">${c.tags.map((t) => html`<span class="cs-tag">#${t}</span>`)}</div>` : ''}`}
  </li>`;
}

/** Renders the list and wires its events. Returns a function that focuses a clip by id. */
export function renderClipList(o: ClipListOptions): (id: string) => void {
  const order = o.visible.map((c) => c.id);
  if (o.visible.length === 0) {
    setHtml(o.host, html`<li class="cs-empty" role="presentation">No clips match. Copy text anywhere in Folio (Ctrl+C), or press Ctrl+Shift+C to add a selection.</li>`);
    return () => undefined;
  }
  setHtml(o.host, html`${o.visible.map((c, i) => cardHtml(c, i, o))}`);
  const cards = Array.from(o.host.querySelectorAll<HTMLElement>('.cs-card'));
  // Roving tabindex: one card (and only that card's own buttons) is in the Tab order, so Tab
  // leaves the list instead of walking every button of every clip. Arrow keys move between cards.
  const makeActive = (el: HTMLElement) => {
    for (const c of cards) {
      const on = c === el;
      c.tabIndex = on ? 0 : -1;
      for (const ctl of Array.from(c.querySelectorAll<HTMLElement>('button, input, textarea'))) {
        if (on) ctl.removeAttribute('tabindex');
        else ctl.tabIndex = -1;
      }
    }
  };
  const focusId = (id: string) => {
    const el = o.host.querySelector<HTMLElement>(`.cs-card[data-clip-id="${CSS.escape(id)}"]`);
    if (!el) return;
    makeActive(el);
    el.focus();
  };
  const first = cards.find((c) => o.editingId === c.dataset.clipId)
    ?? cards.find((c) => o.selected.has(c.dataset.clipId ?? '')) ?? cards[0];
  if (first) makeActive(first);
  // Focus landing on a card (or one of its buttons) by click or script makes that card active.
  for (const card of cards) {
    card.addEventListener('focusin', () => {
      if (card.tabIndex !== 0) makeActive(card);
    });
  }

  const byId = new Map(o.visible.map((c) => [c.id, c]));
  const toggle = (id: string, shift: boolean) => {
    const next = new Set(o.selected);
    if (shift && o.anchorId) {
      for (const x of rangeIds(order, o.anchorId, id)) next.add(x);
      o.onSelectionChange(next, o.anchorId);
      return;
    }
    if (next.has(id)) next.delete(id);
    else next.add(id);
    o.onSelectionChange(next, id);
  };

  o.host.onclick = (e) => {
    const t = e.target as HTMLElement;
    const card = t.closest<HTMLElement>('.cs-card');
    const id = card?.dataset.clipId;
    if (!card || !id) return;
    const clip = byId.get(id);
    if (!clip) return;
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    switch (act) {
      case 'check':
        e.preventDefault();
        toggle(id, (e as MouseEvent).shiftKey);
        return;
      case 'jump':
        o.ctx.onJump(clip);
        return;
      case 'copy':
        o.onCopyOne(clip);
        return;
      case 'pin':
        o.onTogglePin?.(clip);
        return;
      case 'edit':
        o.onEdit?.(id);
        return;
      case 'delete':
        o.onDelete?.([id]);
        return;
      case 'cancel':
        o.onEdit?.(null);
        return;
      case 'save': {
        const text = card.querySelector<HTMLTextAreaElement>('.cs-edit-text')?.value ?? clip.text;
        const note = card.querySelector<HTMLTextAreaElement>('.cs-edit-note')?.value ?? '';
        const tags = (card.querySelector<HTMLInputElement>('.cs-edit-tags')?.value ?? '').split(',');
        o.onSaveEdit?.(id, { text, note, tags });
        return;
      }
    }
    if (t.closest('.cs-edit')) return;
    // Clicking the card body: Shift extends a range, Ctrl toggles, plain click selects only this.
    const me = e as MouseEvent;
    if (me.shiftKey || me.ctrlKey || me.metaKey) toggle(id, me.shiftKey);
    else o.onSelectionChange(new Set([id]), id);
    focusId(id);
  };

  o.host.ondblclick = (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('.cs-card')?.dataset.clipId;
    const clip = id ? byId.get(id) : undefined;
    if (clip && !(e.target as HTMLElement).closest('.cs-edit, button, input')) o.onCopyOne(clip);
  };

  o.host.onkeydown = (e) => {
    const t = e.target as HTMLElement;
    const card = t.closest<HTMLElement>('.cs-card');
    if (!card) return;
    const editForm = t.closest('.cs-edit');
    if (editForm) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        o.onEdit?.(null);
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        editForm.querySelector<HTMLButtonElement>('[data-act="save"]')?.click();
      }
      return;
    }
    // Buttons and the checkbox inside a card keep their own Enter/Space behaviour.
    if (t !== card) return;
    const id = card.dataset.clipId ?? '';
    const idx = order.indexOf(id);
    const clip = byId.get(id);
    if (!clip) return;
    const go = (j: number) => {
      const target = order[Math.max(0, Math.min(order.length - 1, j))];
      if (!target) return;
      if (e.shiftKey && !e.altKey) {
        const next = new Set(o.selected);
        next.add(id);
        next.add(target);
        o.onSelectionChange(next, o.anchorId ?? id);
      }
      focusId(target);
    };
    switch (e.key) {
      case 'ArrowDown':
      case 'j':
        e.preventDefault();
        if (e.altKey && o.onMoveBy) o.onMoveBy(id, 1);
        else go(idx + 1);
        return;
      case 'ArrowUp':
      case 'k':
        e.preventDefault();
        if (e.altKey && o.onMoveBy) o.onMoveBy(id, -1);
        else go(idx - 1);
        return;
      case 'Home':
        e.preventDefault();
        go(0);
        return;
      case 'End':
        e.preventDefault();
        go(order.length - 1);
        return;
      case ' ':
        e.preventDefault();
        toggle(id, e.shiftKey);
        return;
      case 'Enter':
        e.preventDefault();
        o.onCopyOne(clip);
        return;
      case 'Delete':
      case 'Backspace':
        if (!o.onDelete) return;
        e.preventDefault();
        o.onDelete(o.selected.has(id) && o.selected.size > 1 ? [...o.selected] : [id]);
        return;
      case 'p':
      case 'P':
        if (!o.onTogglePin || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        o.onTogglePin(clip);
        return;
      case 'o':
      case 'g':
        if (e.ctrlKey || e.metaKey || !o.ctx.canJump(clip)) return;
        e.preventDefault();
        o.ctx.onJump(clip);
        return;
      case 'e':
      case 'F2':
        if (!o.onEdit || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        o.onEdit(id);
        return;
      case 'a':
        if (!(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        o.onSelectionChange(new Set(order), order[0] ?? null);
        return;
    }
  };

  if (!o.compact && o.onMove) {
    let dragIds: string[] = [];
    o.host.ondragstart = (e) => {
      if (e.defaultPrevented) return;
      const card = dragCard(e.target);
      const id = card?.dataset.clipId;
      if (!id || !e.dataTransfer) return;
      dragIds = o.selected.has(id) ? order.filter((x) => o.selected.has(x)) : [id];
      const clips = dragIds.map((x) => byId.get(x)).filter((c): c is Clip => Boolean(c));
      e.dataTransfer.effectAllowed = 'copyMove';
      if (!setClipDragData(e.dataTransfer, clips, o.dragFormat, o.separator)) {
        e.preventDefault();
        dragIds = [];
        o.ctx.onToast('Could not verify the drag. Use Copy in Clipboard Stack.');
        return;
      }
      card.classList.add('is-dragging');
    };
    o.host.ondragend = () => {
      dragIds = [];
      for (const c of cards) c.classList.remove('is-dragging', 'drop-before', 'drop-after');
    };
    o.host.ondragover = (e) => {
      if (dragIds.length === 0) return;
      const card = e.target instanceof Element ? e.target.closest<HTMLElement>('.cs-card') : null;
      if (!card) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const r = card.getBoundingClientRect();
      const after = e.clientY > r.top + r.height / 2;
      for (const c of cards) c.classList.remove('drop-before', 'drop-after');
      card.classList.add(after ? 'drop-after' : 'drop-before');
    };
    o.host.ondrop = (e) => {
      if (dragIds.length === 0) return;
      const card = e.target instanceof Element ? e.target.closest<HTMLElement>('.cs-card') : null;
      if (!card) return;
      e.preventDefault();
      const targetId = card.dataset.clipId ?? '';
      const after = card.classList.contains('drop-after');
      // Index among the clips that are not moving, in the full stack order.
      const rest = o.state.clips.filter((c) => !dragIds.includes(c.id));
      let to = rest.findIndex((c) => c.id === targetId);
      if (to < 0) return;
      if (after) to += 1;
      o.onMove?.(dragIds, to);
      dragIds = [];
    };
  }
  return focusId;
}
