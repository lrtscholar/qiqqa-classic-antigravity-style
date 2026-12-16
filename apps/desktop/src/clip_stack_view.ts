// Scholarly Clipboard Manager — dockable pane (tab "Clipboard Stack").
//
// Multi-select clips (all, by paper, by tag, Shift+Click ranges), reorder by drag or Alt+↑/↓,
// pick a paste format and paste the whole selection at once into the system clipboard, the
// caret of the last text field, the vault, Writer Pro, Word, a Notion row, Calc or Anki.

import {
  CLIP_CONTENT_TYPES,
  PASTE_FORMATS,
  allTags,
  clearUnpinned,
  clipPaperKey,
  clipCaptures,
  collectionClips,
  filterClips,
  formatClips,
  mergeClips,
  moveClip,
  moveClipsTo,
  paperGroups,
  queueCurrent,
  removeClips,
  startQueue,
  stepQueue,
  isNoopClipEdit,
  updateClip,
  type Clip,
  type ClipContentType,
  type ClipFilter,
  type ClipStackState,
  type PasteFormatId,
} from './clip_stack_core';
import { captureChoices, changeClipCapture } from './clip_stack_settings';
import { TYPE_BADGE, renderClipList, type ClipStackCtx } from './clip_stack_list';
import { sameQueueSource, selectedOutput, stackOutput, type StackOutput } from './clip_stack_output';
import { deviceQueueMatches, withOutputWriter } from './clip_stack_receipt';
import { canUndoClipStack, commitClipStack, discardUnsavedClip, getClipStack, latestClipStack,
  retryUnsavedClip, saveReviewedQueue, subscribeClipStack, undoClipStack, unsavedClips } from './clip_stack_store';
import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { newId } from './new_id';
import { keepClipOriginals } from './clip_stack_capture';
import { nativeSaveWarning } from './native_close';

const SEPARATORS: { id: string; label: string; value: string }[] = [
  { id: 'blank', label: 'Blank line', value: '\n\n' },
  { id: 'line', label: 'New line', value: '\n' },
  { id: 'rule', label: '--- rule', value: '\n\n---\n\n' },
  { id: 'dash', label: ' — ', value: ' — ' },
  { id: 'space', label: 'Space', value: ' ' },
];

interface PaneUi {
  filter: ClipFilter;
  selected: Set<string>;
  anchor: string | null;
  edit?: { base: ClipStackState; clip: Clip; text: string; note: string; tags: string; busy?: boolean; error?: string };
  showPreview: boolean;
  tagDraft: string;
}

const ui: PaneUi = { filter: {}, selected: new Set(), anchor: null, showPreview: true, tagDraft: '' };

// Associate each rendered preview with its source snapshot. A stale pane
// must never borrow the latest selection, format or queue from another pane.
const previews = new WeakMap<Element, () => StackOutput>();
export const STACK_UI = '.cs-pane, #cs-picker, .cs-notion-form';

export function stackTextSelection(selection: Selection | null): StackOutput | undefined {
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const anchor = range.startContainer;
  const element = anchor instanceof Element ? anchor : anchor.parentElement;
  const preview = element?.closest('.cs-preview-text');
  if (preview && previews.has(preview) && selection.rangeCount === 1 && preview.contains(range.endContainer)) {
    return selectedOutput(selection.toString(), previews.get(preview)!());
  }
  // Card text, pending excerpts and selections spanning multiple previews
  // have no single verified formatting. Keep only their literal selection.
  for (const panel of document.querySelectorAll(STACK_UI)) {
    for (let i = 0; i < selection.rangeCount; i++) {
      if (selection.getRangeAt(i).intersectsNode(panel)) return selectedOutput(selection.toString());
    }
  }
}

const protectEdit = nativeSaveWarning('Save the open clip or cancel the edit in Clipboard Stack before closing.', () => !!ui.edit);
function guardEdit(event: BeforeUnloadEvent) {
  if (!ui.edit) return;
  event.preventDefault();
  event.returnValue = true;
}

/** Clips the paste actions use: the selection in collection order, else the collection, else none. */
export function pasteSet(state: ClipStackState, selected: Set<string>): { clips: Clip[]; source: 'selection' | 'collection' | 'none' } {
  if (selected.size > 0) return { clips: state.clips.filter((c) => selected.has(c.id)), source: 'selection' };
  const coll = collectionClips(state);
  if (coll.length > 0) return { clips: coll, source: 'collection' };
  return { clips: [], source: 'none' };
}

// Serialize the user gesture through confirmation, including a slow permission
// prompt. Do not hold the Stack writer while waiting on the clipboard.
export function queueAction(ctx: ClipStackCtx, run: () => Promise<void>) {
  void withOutputWriter(run).catch(() => ctx.onToast('Could not verify this queue action. Check Clipboard Stack and try again.'));
}

export async function copyQueueHead(ctx: ClipStackCtx, state: ClipStackState): Promise<void> {
  const head = queueCurrent(state);
  if (!head || !state.queue) return;
  await ctx.copy(
    stackOutput([head], { ...state, format: state.queue.receipt?.format ?? state.format }, true),
    `Paste queue: clip ${state.queue.index + 1} of ${state.queue.ids.length} is on the clipboard`
  );
}

function updateCursorButton(root: HTMLElement, ctx: ClipStackCtx): void {
  const btn = root.querySelector<HTMLButtonElement>('#cs-to-cursor');
  if (!btn) return;
  const cursor = ctx.cursorLabel();
  const hasClips = btn.dataset.hasClips === '1';
  btn.disabled = !(hasClips && cursor);
  btn.title = cursor ? `Insert at the caret in ${cursor}` : 'Click into a text field first (Notes, Writer, a Notion memo…)';
  setHtml(btn, cursor ? html`↳ Insert at caret <span class="cs-hint">(${cursor})</span>` : html`↳ Insert at caret`);
}

function sepId(value: string): string {
  return SEPARATORS.find((s) => s.value === value)?.id ?? 'blank';
}

export function renderClipStackPane(container: HTMLElement, ctx: ClipStackCtx): void {
  latestClipStack();
  container.classList.add('cs-pane-host');
  const root = document.createElement('section');
  root.className = 'cs-pane';
  root.setAttribute('aria-label', 'Clipboard Stack');
  container.replaceChildren(root);
  let unsub: (() => void) | null = null;
  let unsubCursor: (() => void) | null = null;

  const render = () => {
    if (!root.isConnected) {
      unsub?.();
      unsubCursor?.();
      return;
    }
    const s = getClipStack();
    const known = new Set(s.clips.map((c) => c.id));
    for (const id of [...ui.selected]) if (!known.has(id)) ui.selected.delete(id);
    const visible = filterClips(s.clips, ui.filter);
    const keep = ui.selected.size > 1 && keepClipOriginals(s.clips.filter((c) => ui.selected.has(c.id)));
    // Keep a competing deletion from closing the form or replacing its draft.
    const edit = ui.edit;
    if (edit && !visible.some((c) => c.id === edit.clip.id)) visible.push(edit.clip);
    const groups = paperGroups(s.clips);
    const tags = allTags(s.clips);
    const choices = captureChoices(s);
    const coll = collectionClips(s);
    const { clips: toPaste, source } = pasteSet(s, ui.selected);
    const formatted = formatClips(toPaste, s.format, s.separator);
    const undoLabel = canUndoClipStack();
    const cursor = ctx.cursorLabel();
    const head = queueCurrent(s);
    const ready = s.queue?.receipt?.confirmed && sameQueueSource(s) && deviceQueueMatches(s);
    const retryFormat = s.queue?.receipt?.format ?? s.format;
    const prevFocus = (document.activeElement as HTMLElement | null)?.closest?.('.cs-pane') === root ? (document.activeElement as HTMLElement) : null;
    const focusKey = prevFocus?.id || (prevFocus?.closest('.cs-card') as HTMLElement | null)?.dataset.clipId || '';
    const sourceLabel =
      source === 'selection' ? `${toPaste.length} selected` : source === 'collection' ? `collection of ${toPaste.length}` : 'nothing selected';

    setHtml(
      root,
      html`<header class="cs-head">
          <h2 class="cs-title">Clipboard Stack <span class="cs-count">${s.clips.length} clip${s.clips.length === 1 ? '' : 's'}</span></h2>
          <div class="cs-switches" role="group" aria-label="Capture settings">
            <label class="cs-switch" title="Every copy adds to one collection; Ctrl+V anywhere pastes the whole collection in the chosen format">
              <input type="checkbox" id="cs-collection" ${choices.collectionMode ? 'checked' : ''} aria-busy="${String(choices.busy)}" /> Collection Mode${choices.collectionMode ? html` <b>(${coll.length})</b>` : ''}
            </label>
            <label class="cs-switch" title="Record ordinary Ctrl+C copies made inside Folio">
              <input type="checkbox" id="cs-capture" ${choices.captureAll ? 'checked' : ''} aria-busy="${String(choices.busy)}" /> Capture in-app copies
            </label>
            <label class="cs-switch" title="Copying the same passage again moves the existing clip instead of adding a duplicate">
              <input type="checkbox" id="cs-dedupe" ${s.dedupe ? 'checked' : ''} /> Skip duplicates
            </label>
          </div>
          <div class="cs-head-actions">
            <button class="aug-small-btn" id="cs-undo" ${undoLabel ? '' : 'disabled'} title="${undoLabel ? `Undo: ${undoLabel}` : 'Nothing to undo'}">↶ Undo${undoLabel ? html` <span class="cs-sr">${undoLabel}</span>` : ''}</button>
            <button class="aug-small-btn" id="cs-clear" ${s.clips.some((c) => !c.pinned) ? '' : 'disabled'} title="Remove every clip except pinned ones (undoable)">Clear unpinned</button>
          </div>
        </header>
        ${choices.busy && html`<div class="cs-queue" role="status">Saving capture settings…</div>`}
        ${choices.retry.map((key) => html`<div class="cs-queue" role="alert">
          <span>${key === 'captureAll' ? 'In-app capture' : 'Collection mode'} paused here. Check other windows until this is saved.</span>
          <button class="aug-small-btn" data-cs-retry-setting="${key}">Retry saving</button>
        </div>`)}
        ${unsavedClips().map((clip) => html`<div class="cs-queue" role="alert">
          <div class="cs-recovery"><b>Pending clip</b> <span class="cs-text">${clip.text}</span>${clip.note ? html`<div>${clip.note}</div>` : ''}</div>
          <button class="aug-small-btn" data-cs-retry="${clip.id}">Retry save</button>
          <button class="aug-small-btn" data-cs-discard="${clip.id}">Discard unsaved clip</button>
        </div>`)}
        ${s.queue && head
          ? html`<div class="cs-queue" role="status">
              <span><b>Paste queue</b> · clip ${s.queue.index + 1} of ${s.queue.ids.length}. ${ready
                ? 'Pasting the queued copy in Folio advances it. For other apps press Next after each paste.'
                : 'Copy not confirmed. Review this clip before retrying.'}</span>
              ${!ready && html`<details class="cs-recovery">
                <summary>Review clip in ${PASTE_FORMATS.find((f) => f.id === retryFormat)?.label}</summary>
                <pre class="cs-preview-text" tabindex="0" aria-label="Queued clip">${formatClips([head], retryFormat, s.separator)}</pre>
              </details><button class="aug-small-btn" id="cs-q-retry">Retry copy</button>`}
              <button class="aug-small-btn" id="cs-q-prev" ${s.queue.index === 0 ? 'disabled' : ''}>◀ Previous</button>
              <button class="aug-small-btn primary" id="cs-q-next">${s.queue.index + 1 >= s.queue.ids.length ? 'Finish' : 'Next ▶'}</button>
              <button class="aug-small-btn" id="cs-q-stop">Stop</button>
            </div>`
          : ''}
        <div class="cs-filters" role="search">
          <label class="cs-sr" for="cs-search">Search clips</label>
          <input id="cs-search" type="search" placeholder="Search text, notes, citekeys, tags…" value="${ui.filter.query ?? ''}" />
          <label>Paper
            <select id="cs-f-paper"><option value="">All papers</option>${groups.filter((g) => g.docId).map((g) => html`<option value="${g.key}" ${ui.filter.paperKey === g.key ? 'selected' : ''}>${g.label} (${g.count})</option>`)}</select>
          </label>
          <label>Type
            <select id="cs-f-type"><option value="">All types</option>${CLIP_CONTENT_TYPES.map((t) => html`<option value="${t}" ${ui.filter.type === t ? 'selected' : ''}>${TYPE_BADGE[t]}</option>`)}</select>
          </label>
          <label>Tag
            <select id="cs-f-tag"><option value="">All tags</option>${tags.map((t) => html`<option value="${t}" ${ui.filter.tag === t ? 'selected' : ''}>#${t}</option>`)}</select>
          </label>
          <label class="cs-switch"><input type="checkbox" id="cs-f-pinned" ${ui.filter.pinnedOnly ? 'checked' : ''} /> Pinned only</label>
        </div>
        <div class="cs-select-bar" role="toolbar" aria-label="Selection">
          <span class="cs-selcount" aria-live="polite">${ui.selected.size} selected</span>
          <button class="aug-small-btn" id="cs-sel-all" title="Select every clip shown (Ctrl+A in the list)">Select all</button>
          <button class="aug-small-btn" id="cs-sel-none" ${ui.selected.size ? '' : 'disabled'}>Select none</button>
          ${s.collectionMode && coll.length ? html`<button class="aug-small-btn" id="cs-sel-coll">Select collection</button>` : ''}
          <label>By paper <select id="cs-sel-paper"><option value="">Choose…</option>${groups.map((g) => html`<option value="${g.key}">${g.label} (${g.count})</option>`)}</select></label>
          <label>By tag <select id="cs-sel-tag"><option value="">Choose…</option>${tags.map((t) => html`<option value="${t}">#${t}</option>`)}</select></label>
          <span class="cs-sep" aria-hidden="true"></span>
          <button class="aug-small-btn" id="cs-merge" ${ui.selected.size >= 2 ? '' : 'disabled'} title="${keep ? 'Create a text clip and keep each original' : 'Join the selected clips into one (undoable)'}">${keep ? 'Join text' : 'Merge'}</button>
          <button class="aug-small-btn" id="cs-pin-sel" ${ui.selected.size ? '' : 'disabled'}>Pin</button>
          <label class="cs-sr" for="cs-tag-input">Tag to add to the selection</label>
          <input id="cs-tag-input" class="cs-tag-input" placeholder="tag" value="${ui.tagDraft}" ${ui.selected.size ? '' : 'disabled'} />
          <button class="aug-small-btn" id="cs-tag-sel" ${ui.selected.size ? '' : 'disabled'}>Add tag</button>
          <button class="aug-small-btn" id="cs-del-sel" ${ui.selected.size ? '' : 'disabled'} title="Delete the selected clips (undoable)">Delete</button>
        </div>
        <div class="cs-body">
          <ul class="cs-list" aria-label="Clips (${visible.length} shown)" id="cs-list"></ul>
          <aside class="cs-paste" aria-label="Paste selected all at once">
            <h3>Paste ${sourceLabel}</h3>
            <label>Format
              <select id="cs-format">${PASTE_FORMATS.map((f) => html`<option value="${f.id}" ${s.format === f.id ? 'selected' : ''} title="${f.hint}">${f.label}</option>`)}</select>
            </label>
            <label>Separator
              <select id="cs-sep">${SEPARATORS.map((x) => html`<option value="${x.id}" ${sepId(s.separator) === x.id ? 'selected' : ''}>${x.label}</option>`)}</select>
            </label>
            <div class="cs-paste-btns">
              <button class="aug-small-btn primary" id="cs-to-system" ${toPaste.length ? '' : 'disabled'} title="Copy all to the system clipboard, ready for Word, email or a browser">⧉ Copy all to clipboard</button>
              <button class="aug-small-btn" id="cs-to-cursor" data-has-clips="${toPaste.length ? '1' : '0'}" ${toPaste.length && cursor ? '' : 'disabled'} title="${cursor ? `Insert at the caret in ${cursor}` : 'Click into a text field first (Notes, Writer, a Notion memo…)'}">↳ Insert at caret${cursor ? html` <span class="cs-hint">(${cursor})</span>` : ''}</button>
              ${ctx.targets.map(
                (t) => html`<button class="aug-small-btn" data-target="${t.id}" ${toPaste.length ? '' : 'disabled'} title="${t.title}">${t.label}</button>`
              )}
              <button class="aug-small-btn" id="cs-queue" ${toPaste.length >= 2 ? '' : 'disabled'} title="Put clip 1 on the clipboard, then clip 2 after you paste, and so on">▶ Start FIFO paste queue</button>
            </div>
            <details class="cs-preview" ${ui.showPreview ? 'open' : ''}>
              <summary>Preview</summary>
              <pre class="cs-preview-text" tabindex="0" aria-label="Formatted preview">${formatted || 'Select clips (or turn on Collection Mode) to preview the paste.'}</pre>
            </details>
          </aside>
        </div>`
    );

    const preview = root.querySelector('.cs-preview .cs-preview-text');
    if (preview && toPaste.length) previews.set(preview, () => stackOutput(toPaste, s));
    const review = root.querySelector('.cs-queue .cs-preview-text');
    if (review && head) previews.set(review, () => stackOutput([head], { ...s, format: retryFormat }));
    const list = root.querySelector<HTMLElement>('#cs-list')!;
    const focusClip = renderClipList({
      host: list,
      ctx,
      state: s,
      visible,
      selected: ui.selected,
      collectionIds: new Set(coll.map((c) => c.id)),
      editingId: edit?.clip.id ?? null,
      anchorId: ui.anchor,
      dragFormat: s.format,
      separator: s.separator,
      onSelectionChange: (next, anchor) => {
        ui.selected = next;
        ui.anchor = anchor;
        render();
      },
      onCopyOne: (c) => void ctx.copy(stackOutput([c], s), 'Copied the clip'),
      onTogglePin: (c) => commitClipStack(updateClip(s, c.id, { pinned: !c.pinned }), undefined, s),
      onEdit: (id) => {
        if (ui.edit?.busy) return;
        if (id && ui.edit) return ctx.onToast('Save or cancel the open clip first.');
        const clip = s.clips.find((c) => c.id === id);
        if (!clip) return endEdit();
        ui.edit = { base: s, clip, text: clip.text, note: clip.note, tags: clip.tags.join(', ') };
        window.addEventListener('beforeunload', guardEdit);
        protectEdit();
        render();
        root.querySelector<HTMLTextAreaElement>('.cs-edit-text')?.focus();
      },
      onSaveEdit: async (id, patch) => {
        if (!edit || edit.busy || ui.edit !== edit) return;
        // Textareas expose LF even for a stored CRLF annotation. Editing tags
        // alone must leave the original passage and note byte for byte intact.
        if (patch.note === edit.clip.note.replace(/\r\n?/g, '\n')) patch.note = edit.clip.note;
        if (isNoopClipEdit(edit.clip, patch)) return endEdit();
        edit.busy = true;
        const form = root.querySelector<HTMLElement>('.cs-edit');
        form?.querySelectorAll<HTMLInputElement>('input,textarea,button').forEach((el) => el.disabled = true);
        const ok = await commitClipStack(updateClip(edit.base, id, patch), 'edit clip', edit.base);
        edit.busy = false;
        if (ok) return endEdit();
        edit.error = 'Could not save this clip. Copy your draft before canceling. Check for changes in another window or retry the save.';
        render();
        root.querySelector<HTMLTextAreaElement>('.cs-edit-text')?.focus();
      },
      onDelete: async (ids) => {
        if (edit && ids.includes(edit.clip.id)) return ctx.onToast('Save or cancel the open clip first.');
        for (const id of ids) ui.selected.delete(id);
        if (!await commitClipStack(removeClips(s, ids), ids.length === 1 ? 'delete clip' : `delete ${ids.length} clips`, s)) return;
        ctx.onToast(`Deleted ${ids.length} clip${ids.length === 1 ? '' : 's'}. Undo is in the Clipboard Stack.`);
      },
      onMove: (ids, to) => commitClipStack(moveClipsTo(getClipStack(), ids, to)),
      onMoveBy: (id, delta) => {
        const cur = getClipStack();
        const idx = cur.clips.findIndex((c) => c.id === id);
        commitClipStack(moveClip(cur, id, idx + delta));
        root.querySelector<HTMLElement>(`.cs-card[data-clip-id="${CSS.escape(id)}"]`)?.focus();
      },
    });
    if (edit) {
      const form = root.querySelector<HTMLElement>('.cs-edit')!;
      const text = form.querySelector<HTMLTextAreaElement>('.cs-edit-text')!;
      const note = form.querySelector<HTMLTextAreaElement>('.cs-edit-note')!;
      const tags = form.querySelector<HTMLInputElement>('.cs-edit-tags')!;
      text.value = edit.text;
      note.value = edit.note;
      tags.value = edit.tags;
      form.addEventListener('input', () => Object.assign(edit, { text: text.value, note: note.value, tags: tags.value }));
      if (edit.busy) form.querySelectorAll<HTMLInputElement>('input,textarea,button').forEach((el) => el.disabled = true);
      if (edit.error) {
        const warning = document.createElement('div');
        warning.setAttribute('role', 'alert');
        warning.textContent = edit.error;
        form.prepend(warning);
      }
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-cs-retry]')) {
      button.onclick = async () => {
        button.disabled = true;
        if (await retryUnsavedClip(button.dataset.csRetry!)) ctx.onToast('Clip saved.');
        else button.disabled = false;
      };
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-cs-discard]')) {
      button.onclick = () => {
        const id = button.dataset.csDiscard!;
        openStudioModal({
          id: 'cs-forget-recovery', title: 'Discard this unsaved clip?', width: '420px',
          render: (body, handle) => {
            setHtml(body, html`
              <p>This removes the recovery copy from this device, including other windows. You cannot undo this.</p>
              <button type="button" class="aug-small-btn" data-cs-keep>Keep clip</button>
              <button type="button" class="aug-small-btn" data-cs-forget>Discard clip</button>`);
            body.querySelector('[data-cs-keep]')!.addEventListener('click', handle.close);
            body.querySelector('[data-cs-forget]')!.addEventListener('click', () => {
              handle.close();
              discardUnsavedClip(id);
              root.querySelector<HTMLElement>('[data-cs-retry], #cs-collection')?.focus();
            });
          },
        });
      };
    }
    if (focusKey) {
      const byId = root.querySelector<HTMLElement>(`#${CSS.escape(focusKey)}`);
      if (byId) byId.focus();
      else if (focusKey === 'cs-q-retry') root.querySelector<HTMLElement>('#cs-q-next')?.focus();
      else if (focusKey.startsWith('cs-q-')) root.querySelector<HTMLElement>('#cs-sel-all')?.focus();
      else focusClip(focusKey);
    }
    wire(root, ctx, s, toPaste, formatted, visible, render);
  };

  function endEdit() {
    ui.edit = undefined;
    window.removeEventListener('beforeunload', guardEdit);
    protectEdit();
    render();
  }
  unsub = subscribeClipStack(() => {
    if (!ui.edit || !root.isConnected) render();
  });
  // Keep "Insert at caret" honest when the caret field changes without a stack change.
  unsubCursor = ctx.onCursorChange?.(() => {
    if (!root.isConnected) {
      unsub?.();
      unsubCursor?.();
      return;
    }
    updateCursorButton(root, ctx);
  }) ?? null;
  // The remembered field can disappear without any focus event (an editor closed by Escape):
  // re-check it whenever the pointer or focus comes back to the pane.
  root.addEventListener('pointerenter', () => updateCursorButton(root, ctx));
  root.addEventListener('focusin', () => updateCursorButton(root, ctx));
  render();
}

function wire(
  root: HTMLElement,
  ctx: ClipStackCtx,
  s: ClipStackState,
  toPaste: Clip[],
  formatted: string,
  visible: Clip[],
  render: () => void
): void {
  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`);
  const onChange = (id: string, fn: (el: HTMLInputElement & HTMLSelectElement) => void) =>
    $(id)?.addEventListener('change', (e) => fn(e.target as HTMLInputElement & HTMLSelectElement));

  onChange('cs-collection', (el) => {
    const on = el.checked;
    void changeClipCapture('collectionMode', on).then((saved) => {
      if (saved) ctx.onToast(on ? 'Collection Mode on. Every copy joins one collection, and Ctrl+V pastes all of it.' : 'Collection Mode off.');
    });
  });
  onChange('cs-capture', (el) => void changeClipCapture('captureAll', el.checked));
  for (const retry of root.querySelectorAll<HTMLButtonElement>('[data-cs-retry-setting]')) {
    retry.onclick = () => void changeClipCapture(retry.dataset.csRetrySetting === 'collectionMode' ? 'collectionMode' : 'captureAll', false);
  }
  onChange('cs-dedupe', (el) => commitClipStack({ ...getClipStack(), dedupe: el.checked }));
  $('cs-undo')?.addEventListener('click', async () => {
    const res = undoClipStack();
    if (!res || !await res.saved) return;
    const parts = [`Undid: ${res.label}.`];
    if (res.restored) parts.push(`${res.restored === 1 ? '1 clip is' : `${res.restored} clips are`} back.`);
    if (res.keptMerged) parts.push('The merged clip was changed since, so it stays next to the originals.');
    if (res.folded) {
      parts.push(
        res.folded === 1
          ? 'That passage was captured again since, so its note, tags and paper details went to the newer clip.'
          : `${res.folded} passages were captured again since, so their notes, tags and paper details went to the newer clips.`
      );
    }
    if (res.keptEditText) parts.push('The edited text was captured again since, so it was kept; note and tags were reverted.');
    if (res.evicted) parts.push(`The stack is full, so the ${res.evicted === 1 ? 'oldest unpinned clip was' : `${res.evicted} oldest unpinned clips were`} removed.`);
    ctx.onToast(parts.join(' '));
  });
  $('cs-clear')?.addEventListener('click', async () => {
    if (ui.edit) return ctx.onToast('Save or cancel the open clip first.');
    const n = s.clips.filter((c) => !c.pinned).length;
    ui.selected.clear();
    if (!await commitClipStack(clearUnpinned(s), `clear ${n} clips`, s)) return;
    ctx.onToast(`Cleared ${n} clip${n === 1 ? '' : 's'}. Pinned clips stay. Press Undo to bring them back.`);
  });

  const search = $<HTMLInputElement>('cs-search');
  search?.addEventListener('input', () => {
    ui.filter.query = search.value;
    render();
    const again = root.querySelector<HTMLInputElement>('#cs-search');
    again?.focus();
    again?.setSelectionRange(again.value.length, again.value.length);
  });
  onChange('cs-f-paper', (el) => {
    ui.filter.paperKey = el.value || undefined;
    render();
  });
  onChange('cs-f-type', (el) => {
    ui.filter.type = (el.value || '') as ClipContentType | '';
    render();
  });
  onChange('cs-f-tag', (el) => {
    ui.filter.tag = el.value || undefined;
    render();
  });
  onChange('cs-f-pinned', (el) => {
    ui.filter.pinnedOnly = el.checked;
    render();
  });

  $('cs-sel-all')?.addEventListener('click', () => {
    ui.selected = new Set(visible.map((c) => c.id));
    render();
  });
  $('cs-sel-none')?.addEventListener('click', () => {
    ui.selected.clear();
    render();
  });
  $('cs-sel-coll')?.addEventListener('click', () => {
    ui.selected = new Set(collectionClips(getClipStack()).map((c) => c.id));
    render();
  });
  onChange('cs-sel-paper', (el) => {
    const key = el.value;
    ui.selected = new Set(s.clips.filter((c) => clipPaperKey(c) === key).map((c) => c.id));
    render();
  });
  onChange('cs-sel-tag', (el) => {
    ui.selected = new Set(s.clips.filter((c) => c.tags.includes(el.value)).map((c) => c.id));
    render();
  });
  $('cs-merge')?.addEventListener('click', async () => {
    if (ui.edit) return ctx.onToast('Save or cancel the open clip first.');
    const ids = s.clips.filter((c) => ui.selected.has(c.id)).map((c) => c.id);
    const id = newId('clip');
    const next = mergeClips(s, ids, Date.now(), id, s.separator === ' ' ? ' ' : '\n\n');
    if (next === s) return ctx.onToast('No room for a joined text clip. Free a slot or copy the selection. All clips kept.');
    if (!await commitClipStack(next, `merge ${ids.length} clips`, s)) return;
    ui.selected = new Set([id]);
    ui.anchor = id;
    render();
    ctx.onToast(next.clips.length > s.clips.length ? 'Created a joined text clip. All originals kept.' : `Merged ${ids.length} clips into one.`);
  });
  $('cs-pin-sel')?.addEventListener('click', () => {
    let next = getClipStack();
    const allPinned = s.clips.filter((c) => ui.selected.has(c.id)).every((c) => c.pinned);
    for (const id of ui.selected) next = updateClip(next, id, { pinned: !allPinned });
    commitClipStack(next);
  });
  const tagInput = $<HTMLInputElement>('cs-tag-input');
  tagInput?.addEventListener('input', () => (ui.tagDraft = tagInput.value));
  const addTag = async () => {
    const tag = (tagInput?.value ?? '').replace(/^#/, '').trim();
    if (!tag) {
      tagInput?.focus();
      return;
    }
    let next = getClipStack();
    for (const c of next.clips) if (ui.selected.has(c.id)) next = updateClip(next, c.id, { tags: [...c.tags, tag] });
    if (!await commitClipStack(next)) return;
    if (ui.tagDraft === tagInput?.value) {
      ui.tagDraft = '';
      render();
    }
    ctx.onToast(`Tagged ${ui.selected.size} clip${ui.selected.size === 1 ? '' : 's'} #${tag}.`);
  };
  $('cs-tag-sel')?.addEventListener('click', addTag);
  tagInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addTag();
  });
  $('cs-del-sel')?.addEventListener('click', async () => {
    if (ui.edit) return ctx.onToast('Save or cancel the open clip first.');
    const ids = [...ui.selected];
    ui.selected.clear();
    if (!await commitClipStack(removeClips(s, ids), `delete ${ids.length} clips`, s)) return;
    ctx.onToast(`Deleted ${ids.length} clip${ids.length === 1 ? '' : 's'}. Press Undo to restore.`);
  });

  onChange('cs-format', (el) => commitClipStack({ ...getClipStack(), format: el.value as PasteFormatId }));
  onChange('cs-sep', (el) => {
    const value = SEPARATORS.find((x) => x.id === el.value)?.value ?? '\n\n';
    commitClipStack({ ...getClipStack(), separator: value });
  });
  root.querySelector('.cs-preview')?.addEventListener('toggle', (e) => {
    ui.showPreview = (e.target as HTMLDetailsElement).open;
  });

  const n = toPaste.length;
  const plural = `${n} clip${n === 1 ? '' : 's'}`;
  $('cs-to-system')?.addEventListener('click', () => {
    void ctx.copy(stackOutput(toPaste, s), `Copied ${plural} to the system clipboard. Paste with Ctrl+V in Word, Notepad, email or a browser.`);
  });
  $('cs-to-cursor')?.addEventListener('click', () => {
    const where = ctx.cursorLabel();
    const result = ctx.insertAtCursor(formatted, clipCaptures(toPaste, s.format, formatted, s.separator), toPaste);
    if (result === 'blocked') return;
    if (result) ctx.onToast(`Inserted ${plural} at the caret in ${where ?? 'the text field'}.`);
    else ctx.onToast('Could not insert: the text field is gone. Click into it again, then retry.');
  });
  for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-target]')) {
    btn.addEventListener('click', async () => {
      const t = ctx.targets.find((x) => x.id === btn.dataset.target);
      if (!t || btn.disabled) return;
      btn.disabled = true;
      try {
        await t.run(toPaste, formatted, s.format);
      } catch (error) {
        ctx.onToast(`Could not confirm the transfer. Check the destination before retrying. ${String(error)}`);
      } finally {
        btn.disabled = false;
      }
    });
  }
  const changeQueue = (draft: ClipStackState, action?: 'stop' | 'retry') => queueAction(ctx, async () => {
    if (ui.edit) return ctx.onToast('Save or cancel the open clip first.');
    const next = await saveReviewedQueue(s, draft, action === 'retry');
    if (!next) {
      return ctx.onToast('Could not save the queue. The clipboard is unchanged. Review the latest clips and check storage before retrying.');
    }
    if (next.queue) await copyQueueHead(ctx, next);
    else ctx.onToast(action === 'stop' ? 'Paste queue stopped.' : 'Paste queue finished.');
  });
  $('cs-queue')?.addEventListener('click', () => changeQueue(startQueue(s, toPaste.map((c) => c.id))));
  $('cs-q-next')?.addEventListener('click', () => changeQueue(stepQueue(s, 1)));
  $('cs-q-prev')?.addEventListener('click', () => changeQueue(stepQueue(s, -1)));
  $('cs-q-retry')?.addEventListener('click', () => changeQueue(s, 'retry'));
  $('cs-q-stop')?.addEventListener('click', () => changeQueue({ ...s, queue: null }, 'stop'));
}
