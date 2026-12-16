// Scholarly Clipboard Manager — floating Ctrl+Shift+V picker (Raycast / Paste style).
//
// Type to filter, ↑/↓ to move, Enter pastes the focused clip at the caret (and copies it),
// Space marks clips, Ctrl+Enter pastes every marked clip at once, 1–9 paste by number.

import { PASTE_FORMATS, filterClips, clipCaptures, type Clip, type PasteFormatId } from './clip_stack_core';
import { renderClipList, type ClipStackCtx } from './clip_stack_list';
import { stackOutput } from './clip_stack_output';
import { commitClipStack, getClipStack, latestClipStack, subscribeClipStack } from './clip_stack_store';
import { html, setHtml } from './html_util';

const PICKER_ID = 'cs-picker';

export function isClipPickerOpen(): boolean {
  return Boolean(document.getElementById(PICKER_ID));
}

export function closeClipPicker(): void {
  document.getElementById(PICKER_ID)?.dispatchEvent(new CustomEvent('cs-close'));
}

export function openClipPicker(ctx: ClipStackCtx, opts: { onOpenPane: () => void }): void {
  if (isClipPickerOpen()) {
    closeClipPicker();
    return;
  }
  latestClipStack();
  const previouslyFocused = document.activeElement as HTMLElement | null;
  const cursorAtOpen = ctx.cursorLabel();
  const wrap = document.createElement('div');
  wrap.id = PICKER_ID;
  wrap.className = 'qiqqa-modal-backdrop cs-picker-backdrop';
  let query = '';
  let marked = new Set<string>();
  let anchor: string | null = null;
  let focusedId: string | null = null;

  const close = () => {
    unsub();
    window.removeEventListener('keydown', onKey, true);
    wrap.remove();
    previouslyFocused?.focus?.();
  };

  const paste = (clips: Clip[]) => {
    if (clips.length === 0) return;
    const s = getClipStack();
    const output = stackOutput(clips, s);
    const { text } = output;
    const plural = `${clips.length} clip${clips.length === 1 ? '' : 's'}`;
    close();
    // Insert at the original caret before an asynchronous clipboard prompt
    // can change focus, close the editor or switch libraries.
    const result = cursorAtOpen && ctx.insertAtCursor(text, clipCaptures(clips, s.format, text, s.separator), clips);
    void ctx.copy(output, cursorAtOpen ? '' : `Copied ${plural} to the clipboard. Paste with Ctrl+V.`).then((copied) => {
      if (result === 'blocked') return;
      if (result) {
        ctx.onToast(`Pasted ${plural} into ${cursorAtOpen}${copied ? ' (also on the clipboard)' : ''}.`);
      } else if (cursorAtOpen && copied) {
        ctx.onToast(`Copied ${plural} to the clipboard. Paste with Ctrl+V.`);
      }
    });
  };

  const visibleNow = () => filterClips(getClipStack().clips, { query }).slice().reverse();

  const render = () => {
    const s = getClipStack();
    const visible = visibleNow();
    const markedClips = s.clips.filter((c) => marked.has(c.id));
    const list = wrap.querySelector<HTMLElement>('.cs-picker-list');
    const status = wrap.querySelector<HTMLElement>('.cs-picker-status');
    const fmt = wrap.querySelector<HTMLSelectElement>('#cs-picker-format');
    if (!list || !status) return;
    if (fmt) fmt.value = s.format;
    setHtml(
      status,
      html`${visible.length} of ${s.clips.length} clips · ${marked.size} marked · ${cursorAtOpen ? `pastes into ${cursorAtOpen}` : 'copies to the clipboard'}`
    );
    const focusClip = renderClipList({
      host: list,
      ctx,
      state: s,
      visible,
      selected: marked,
      collectionIds: new Set(),
      editingId: null,
      compact: true,
      numbered: true,
      anchorId: anchor,
      dragFormat: s.format,
      separator: s.separator,
      onSelectionChange: (next, a) => {
        marked = next;
        anchor = a;
        render();
      },
      onCopyOne: (c) => paste(marked.size > 1 && marked.has(c.id) ? markedClips : [c]),
    });
    const target = focusedId && visible.some((c) => c.id === focusedId) ? focusedId : null;
    if (target && document.activeElement !== wrap.querySelector('#cs-picker-q')) focusClip(target);
  };

  setHtml(
    wrap,
    html`<div class="qiqqa-modal-window cs-picker" role="dialog" aria-modal="true" aria-labelledby="cs-picker-title">
      <div class="qiqqa-modal-titlebar">
        <span id="cs-picker-title">Paste from Clipboard Stack (Ctrl+Shift+V)</span>
        <button class="aug-small-btn" data-close aria-label="Close the clipboard picker">✕</button>
      </div>
      <div class="cs-picker-body">
        <div class="cs-picker-top">
          <label class="cs-sr" for="cs-picker-q">Filter clips</label>
          <input id="cs-picker-q" type="search" placeholder="Type to filter · ↑↓ move · Enter paste · Space mark · Ctrl+Enter paste marked · 1–9" autocomplete="off" />
          <label>Format <select id="cs-picker-format">${PASTE_FORMATS.map((f) => html`<option value="${f.id}">${f.label}</option>`)}</select></label>
        </div>
        <ul class="cs-list cs-picker-list" aria-label="Clips, newest first"></ul>
        <div class="cs-picker-foot">
          <span class="cs-picker-status" aria-live="polite"></span>
          <button class="aug-small-btn" data-open-pane>Open full Clipboard Stack</button>
          <button class="aug-small-btn primary" data-paste-marked>Paste marked</button>
        </div>
      </div>
    </div>`
  );

  const input = wrap.querySelector<HTMLInputElement>('#cs-picker-q')!;
  input.addEventListener('input', () => {
    query = input.value;
    focusedId = null;
    render();
  });
  wrap.querySelector<HTMLSelectElement>('#cs-picker-format')?.addEventListener('change', (e) => {
    commitClipStack({ ...getClipStack(), format: (e.target as HTMLSelectElement).value as PasteFormatId });
  });
  wrap.querySelector('[data-close]')?.addEventListener('click', close);
  wrap.querySelector('[data-open-pane]')?.addEventListener('click', () => {
    close();
    opts.onOpenPane();
  });
  wrap.querySelector('[data-paste-marked]')?.addEventListener('click', () => {
    const s = getClipStack();
    paste(s.clips.filter((c) => marked.has(c.id)));
  });
  wrap.addEventListener('mousedown', (e) => {
    if (e.target === wrap) close();
  });
  wrap.addEventListener('focusin', (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('.cs-card')?.dataset.clipId;
    if (id) focusedId = id;
  });
  wrap.addEventListener('cs-close', close);

  const onKey = (e: KeyboardEvent) => {
    if (!wrap.isConnected) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    const inInput = document.activeElement === input;
    const visible = visibleNow();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      const s = getClipStack();
      paste(marked.size ? s.clips.filter((c) => marked.has(c.id)) : visible.slice(0, 1));
      return;
    }
    if (inInput && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Enter') {
        paste(visible.slice(0, 1));
        return;
      }
      const first = wrap.querySelector<HTMLElement>('.cs-card');
      first?.focus();
      return;
    }
    const inList = Boolean((document.activeElement as HTMLElement | null)?.closest('.cs-picker-list'));
    if (inList && /^[1-9]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const c = visible[Number(e.key) - 1];
      if (c) {
        e.preventDefault();
        e.stopPropagation();
        paste([c]);
      }
      return;
    }
    if (!inInput && e.key === 'ArrowUp' && (document.activeElement as HTMLElement | null)?.closest('.cs-card') === wrap.querySelector('.cs-card')) {
      e.preventDefault();
      input.focus();
      return;
    }
    if (e.key === 'Tab') {
      const f = Array.from(wrap.querySelectorAll<HTMLElement>('input, select, button, [tabindex="0"]')).filter((el) => !el.hasAttribute('disabled') && el.getAttribute('tabindex') !== '-1');
      if (f.length === 0) return;
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && i === f.length - 1) {
        e.preventDefault();
        f[0].focus();
      }
    }
  };
  window.addEventListener('keydown', onKey, true);
  const unsub = subscribeClipStack(() => render());
  document.body.appendChild(wrap);
  render();
  input.focus();
}
