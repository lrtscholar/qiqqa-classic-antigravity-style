// Split workspace note pane: Markdown note editor in a split pane.

import { type SplitPaneConfig, type SplitWorkspaceHostCtx } from './split_workspace_state';
import { html, setHtml } from './html_util';

export function mountNoteSplitPane(
  controlsEl: HTMLElement,
  bodyEl: HTMLElement,
  pane: SplitPaneConfig,
  ctx: SplitWorkspaceHostCtx
) {
  let activeNote = ctx.notes.find((n) => n.id === pane.noteId) || ctx.notes[0];
  if (!activeNote) {
    activeNote = { id: '', title: 'Side-by-Side Research Notes', markdown_cache: '# Reading Notes\n\n' };
  }

  setHtml(controlsEl, html`
    <select class="is-132d318 inline-select" data-nsel>
      ${ctx.notes
        .map(
          (n) =>
            html`<option value="${n.id}" ${n.id === activeNote.id ? 'selected' : ''}>${n.title.slice(0, 28)}</option>`
        )
        }
      <option value="__new__">+ New Note…</option>
    </select>
    <select class="is-2104f57 inline-select" data-ncite>
      <option value="">+ Cite @key</option>
      ${ctx.docs
        .map((d) => html`<option value="${d.citekey}">@${d.citekey}</option>`)
        }
    </select>
    <button class="btn btn-primary" data-nsave>Save Note</button>
  `);

  setHtml(bodyEl, html`
    <div class="is-8b1cbe9">
      <input class="is-76b1b78 search-input" data-ntitle value="${activeNote.title}" />
      <textarea data-nbody class="is-141021c">${activeNote.markdown_cache}</textarea>
    </div>
  `);

  const titleEl = bodyEl.querySelector<HTMLInputElement>('[data-ntitle]');
  const textEl = bodyEl.querySelector<HTMLTextAreaElement>('[data-nbody]');

  controlsEl.querySelector<HTMLSelectElement>('[data-nsel]')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    if (val === '__new__') {
      pane.noteId = '';
      activeNote = { id: '', title: `Notes ${new Date().toLocaleTimeString()}`, markdown_cache: '# Reading Notes\n\n' };
      if (titleEl) titleEl.value = activeNote.title;
      if (textEl) textEl.value = activeNote.markdown_cache;
      return;
    }
    pane.noteId = val;
    const found = ctx.notes.find((n) => n.id === val);
    if (found) {
      activeNote = found;
      if (titleEl) titleEl.value = found.title;
      if (textEl) textEl.value = found.markdown_cache;
    }
  });

  controlsEl.querySelector<HTMLSelectElement>('[data-ncite]')?.addEventListener('change', (e) => {
    const key = (e.target as HTMLSelectElement).value;
    if (!key || !textEl) return;
    textEl.value += `\n- Linked paper: [[${key}]] ([@${key}])`;
    (e.target as HTMLSelectElement).value = '';
  });

  controlsEl.querySelector('[data-nsave]')?.addEventListener('click', async () => {
    const title = titleEl?.value.trim() || 'Untitled Note';
    const md = textEl?.value || '';
    try {
      const saved = await ctx.onSaveNote({ id: activeNote.id, title, markdown: md });
      activeNote = saved;
      pane.noteId = saved.id;
      const idx = ctx.notes.findIndex((n) => n.id === saved.id);
      if (idx >= 0) ctx.notes[idx] = saved;
      else ctx.notes.unshift(saved);
      ctx.onToast(`Saved "${saved.title}" in the vault.`);
    } catch (err) {
      ctx.onToast(`Could not save the note: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

// ── 3. Independent Touchscreen / Stylus Vector Ink Split Pane with Searchable Retrieval ──
