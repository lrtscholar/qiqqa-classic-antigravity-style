// Split workspace note pane: Markdown note editor in a split pane.

import { type SplitPaneConfig, type SplitWorkspaceHostCtx } from './split_workspace_state';
import { html, setHtml } from './html_util';
import type { NoteRecord } from './bridge';
import { nativeSaveWarning } from './native_close';

// A route or layout switch can remount the pane while a save is waiting.
// Keep the exact displayed base until the locked write acknowledges it.
interface PaneDraft {
  base: NoteRecord;
  title: string;
  markdown: string;
  version: number;
  saving: boolean;
  failed: boolean;
  refresh: (draft: PaneDraft, discard?: boolean) => void;
}

const drafts = new Map<string, PaneDraft>();
const warn = nativeSaveWarning('Return to Split Studio to save or review your note draft before closing.', () => drafts.size > 0);
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', (event) => {
    if (!drafts.size) return;
    event.preventDefault();
    event.returnValue = true;
  });
}

export function mountNoteSplitPane(
  controlsEl: HTMLElement,
  bodyEl: HTMLElement,
  pane: SplitPaneConfig,
  ctx: SplitWorkspaceHostCtx
) {
  const key = JSON.stringify([ctx.libraryId, pane.id]);
  const pending = drafts.get(key);
  let activeNote = pending?.base ?? ctx.notes.find((n) => n.id === pane.noteId) ?? ctx.notes[0];
  if (!activeNote) {
    activeNote = { id: '', title: 'Side-by-Side Research Notes', markdown_cache: '# Reading Notes\n\n' };
  }

  setHtml(controlsEl, html`
    <select class="is-132d318 inline-select" data-nsel aria-label="Open note">
      ${ctx.notes
        .map(
          (n) =>
            html`<option value="${n.id}" ${n.id === activeNote.id ? 'selected' : ''}>${n.title.slice(0, 28)}</option>`
        )
        }
      <option value="__new__">+ New Note…</option>
    </select>
    <select class="is-2104f57 inline-select" data-ncite aria-label="Insert citation">
      <option value="">+ Cite @key</option>
      ${ctx.docs
        .map((d) => html`<option value="${d.citekey}">@${d.citekey}</option>`)
        }
    </select>
    <button class="btn btn-primary" data-nsave>Save note</button>
  `);

  setHtml(bodyEl, html`
    <div class="is-8b1cbe9">
      <input class="is-76b1b78 search-input" data-ntitle aria-label="Note title" value="${activeNote.title}" />
      <div data-ndraft hidden>
        <span role="status" data-nstatus></span>
        <button class="btn" type="button" data-ncopy hidden title="Save the draft separately without paper links">Save a copy</button>
        <button class="btn" type="button" data-ndiscard>Discard draft</button>
      </div>
      <textarea data-nbody aria-label="Note Markdown" class="is-141021c">${activeNote.markdown_cache}</textarea>
    </div>
  `);

  const titleEl = bodyEl.querySelector<HTMLInputElement>('[data-ntitle]')!;
  const textEl = bodyEl.querySelector<HTMLTextAreaElement>('[data-nbody]')!;
  const choose = controlsEl.querySelector<HTMLSelectElement>('[data-nsel]')!;
  const save = controlsEl.querySelector<HTMLButtonElement>('[data-nsave]')!;
  const discard = bodyEl.querySelector<HTMLButtonElement>('[data-ndiscard]')!;
  const copy = bodyEl.querySelector<HTMLButtonElement>('[data-ncopy]')!;
  const status = bodyEl.querySelector<HTMLElement>('[data-nstatus]')!;
  const banner = bodyEl.querySelector<HTMLElement>('[data-ndraft]')!;

  const show = (draft?: PaneDraft) => {
    if (draft) {
      activeNote = draft.base;
      draft.refresh = refresh;
    }
    const title = draft?.title ?? activeNote.title;
    const body = draft?.markdown ?? activeNote.markdown_cache;
    if (titleEl.value !== title) titleEl.value = title;
    if (textEl.value !== body) textEl.value = body;
    choose.disabled = !!draft;
    save.disabled = discard.disabled = !!draft?.saving;
    banner.hidden = !draft;
    copy.hidden = !draft?.failed || draft.saving;
    status.textContent = draft?.saving ? 'Saving…' : draft?.failed ? 'Not saved. Retry or save a copy.' : 'Unsaved changes';
  };
  function refresh(draft: PaneDraft, discarded = false) {
    activeNote = draft.base;
    if (drafts.get(key) === draft && !discarded) {
      warn();
      show(draft);
      return;
    }
    if (drafts.get(key) === draft) drafts.delete(key);
    warn();
    pane.noteId = activeNote.id;
    if (controlsEl.isConnected) mountNoteSplitPane(controlsEl, bodyEl, pane, ctx);
  }

  function stage(): PaneDraft {
    const prior = drafts.get(key);
    const draft = prior ?? {
      base: { ...activeNote }, title: '', markdown: '', saving: false, failed: false, version: 0, refresh,
    };
    draft.title = titleEl.value;
    draft.markdown = textEl.value;
    draft.version++;
    drafts.set(key, draft);
    refresh(draft);
    return draft;
  }

  choose.addEventListener('change', () => {
    if (drafts.has(key)) return;
    const selected = ctx.notes.find((n) => n.id === choose.value);
    activeNote = selected ?? { id: '', title: `Notes ${new Date().toLocaleTimeString()}`, markdown_cache: '# Reading Notes\n\n' };
    pane.noteId = activeNote.id;
    show();
  });
  for (const input of [titleEl, textEl]) input.addEventListener('input', stage);
  controlsEl.querySelector<HTMLSelectElement>('[data-ncite]')?.addEventListener('change', (e) => {
    const select = e.target as HTMLSelectElement;
    if (!select.value) return;
    textEl.value += `\n- Linked paper: [[${select.value}]] ([@${select.value}])`;
    select.value = '';
    stage();
  });
  discard.addEventListener('click', () => {
    const draft = drafts.get(key);
    if (draft && !draft.saving && window.confirm('Discard the unsaved changes to this note?')) refresh(draft, true);
  });

  async function commit(asCopy: boolean) {
    const draft = drafts.get(key) ?? stage();
    if (draft.saving) return;
    const { base, version, title, markdown } = draft;
    draft.saving = true;
    refresh(draft);
    try {
      const saved = await ctx.onSaveNote({
        id: asCopy ? '' : base.id, title: title.trim() || 'Untitled Note', markdown,
        base: asCopy ? undefined : { title: base.title, markdown: base.markdown_cache },
        displayed: asCopy ? undefined : base, unlinkedCopy: asCopy,
      });
      const idx = ctx.notes.findIndex((n) => n.id === saved.id);
      if (idx >= 0) ctx.notes[idx] = saved;
      else ctx.notes.unshift(saved);
      pane.noteId = saved.id;
      draft.saving = draft.failed = false;
      draft.base = { ...saved };
      if (draft.version === version) drafts.delete(key);
      else {
        // A title-only save can incorporate a peer's paragraph. If the user
        // kept typing meanwhile, they never saw that paragraph. Compare their
        // next save to the version they saw and offer a copy on conflict.
        if (draft.title === title) draft.title = saved.title;
        else if (saved.title !== title.trim()) draft.base.title = title;
        if (draft.markdown === markdown) draft.markdown = saved.markdown_cache;
        else if (saved.markdown_cache !== markdown) draft.base.markdown_cache = markdown;
      }
      draft.refresh(draft);
      ctx.onToast(draft.version === version ? `Saved "${saved.title}" in the vault.` : 'Earlier version saved. Newer edits are still in this pane.');
    } catch (err) {
      draft.saving = false;
      draft.failed = true;
      draft.refresh(draft);
      ctx.onToast(`Could not save the note: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  save.addEventListener('click', () => void commit(false));
  copy.addEventListener('click', () => void commit(true));
  show(pending);
}
