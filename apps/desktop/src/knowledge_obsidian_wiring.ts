// Obsidian sub-suite event wiring: vault sidebar, note frontmatter, live editor, export and graph/canvas controls.

import {
  applyRawYamlFrontmatterToNote,
  buildVaultGraphModel,
  buildObsidianNoteFromTemplate,
  linkUnlinkedMentionInNote,
  renderObsidianMarkdownToHtml,
  serializeNoteToMarkdownWithYaml,
} from './knowledge_markdown';
import { createOrUpdateLiteratureNoteForDoc } from './knowledge_actions';
import {
  bindKnowledgeField, displayedNote, hasPendingNote, loadSuiteState, openNoteEditor, refreshActiveMountUnlessEditing,
  saveLiveNote, persistSuiteView, saveSuiteState, withKnowledgeWrite,
} from './knowledge_state';
import type {
  KnowledgeSuiteCtx,
  ObsidianVaultState,
  ObsidianWorkspaceMode,
  PersistedKnowledgeSuitesState,
  VaultNote,
  ZettelStatus,
} from './knowledge_types';
import { todayIsoDate, triggerTextDownload } from './knowledge_util';
import { newId } from './new_id';
import { NOTE_ID_MIME } from './knowledge_canvas_drop';
import { renderNoteGraph, wireNoteGraph } from './knowledge_graph_view';
import { blockCandidates, ensureBlockId } from './knowledge_block_refs';
import { copyTextReporting } from './copy_text';
import { wireNotePropsGrid } from './knowledge_note_props';
import { inNoteLibrary, notePaperIndex, noteProse } from './note_sources';
import { bindCitations, citationScope } from './writing_bindings';
import { editBindings, editCaptures, sliceCaptures, transferAt, verifiedCaptures, type SourceTransfer } from './writing_ranges';
import { insertWritingText, watchWritingHistory } from './writing_history';

const sourceHandlers = new WeakMap<HTMLElement, AbortController>();

/** Block id to scroll to after the next render (set by a block link or ((ref)) click). */
let pendingBlockScroll: string | null = null;
import type { UnlinkedMentionHit } from './knowledge_markdown';
import { html, setHtml } from './html_util';

/** A file chooser or a focused Markdown pane can outlive another writer.
 * Reopen the vault and change only the requested notes, selection and mode. */
export async function selectVaultView(
  ctx: KnowledgeSuiteCtx,
  rerender: () => void,
  options: { add?: VaultNote[]; noteId?: string; mode?: ObsidianWorkspaceMode; message?: string },
): Promise<void> {
  const saved = await withKnowledgeWrite(() => {
    if (ctx.isCurrent && !ctx.isCurrent()) return false;
    const current = loadSuiteState();
    const vault = current.obsidian;
    if (options.noteId && !vault.notes.some((note) => note.id === options.noteId)) return false;
    if (options.noteId) vault.activeNoteId = options.noteId;
    for (const note of options.add ?? []) {
      const existing = note.id.startsWith('note-daily-')
        ? vault.notes.find((n) => n.id === note.id || n.title === note.title)
        : undefined;
      if (!existing) {
        if (vault.notes.some((n) => n.id === note.id)) return false;
        vault.notes.unshift(note);
        if (!vault.folders.includes(note.folder)) vault.folders.push(note.folder);
      }
      vault.activeNoteId = existing?.id ?? note.id;
    }
    current.activeSubSuite = 'obsidian';
    if (options.mode) vault.workspaceMode = options.mode;
    return saveSuiteState(current);
  }, false);
  if (ctx.isCurrent && !ctx.isCurrent()) return;
  if (!saved) return ctx.onToast(options.add ? 'Note not saved. Check storage and retry.' : 'View not saved. Check the note and retry.');
  if (options.message) ctx.onToast(options.message);
  rerender();
}

export function wireObsidianVaultControls({
  activeNote,
  calMonth,
  calYear,
  ctx,
  host,
  obs,
  rerender,
  state,
  unlinkedHits,
}: {
  activeNote: VaultNote;
  calMonth: number;
  calYear: number;
  ctx: KnowledgeSuiteCtx;
  host: HTMLElement;
  obs: ObsidianVaultState;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
  unlinkedHits: UnlinkedMentionHit[];
}) {
  // --- Wire Obsidian Event Listeners ---

  const openOrCreateDailyLog = (isoDate: string) => {
    const log = buildObsidianNoteFromTemplate('daily', ctx.docs, isoDate);
    void selectVaultView(ctx, rerender, {
      add: [log], mode: ['graph', 'canvas'].includes(obs.workspaceMode) ? 'split' : undefined,
    });
  };

  // Search input (preserve focus)
  const searchEl = host.querySelector<HTMLInputElement>('#obs-vault-search');
  searchEl?.addEventListener('input', async () => {
    obs.searchQuery = searchEl.value;
    if (!await persistSuiteView(state)) return;
    const pos = searchEl.selectionStart ?? searchEl.value.length;
    rerender();
    const nextSearch = host.querySelector<HTMLInputElement>('#obs-vault-search');
    if (nextSearch) {
      nextSearch.focus();
      nextSearch.setSelectionRange(pos, pos);
    }
  });

  host.querySelector('#obs-new-zettel')?.addEventListener('click', () => {
    const n = buildObsidianNoteFromTemplate('zettel', ctx.docs);
    void selectVaultView(ctx, rerender, { add: [n], mode: 'split' });
  });

  const tplSelect = host.querySelector<HTMLSelectElement>('#obs-template-select');
  tplSelect?.addEventListener('change', () => {
    const val = tplSelect.value as 'zettel' | 'lit' | 'moc' | 'protocol' | 'daily' | '';
    if (!val) return;
    if (val === 'daily') {
      openOrCreateDailyLog(todayIsoDate());
      return;
    }
    const created = buildObsidianNoteFromTemplate(val, ctx.docs);
    tplSelect.value = '';
    void selectVaultView(ctx, rerender, { add: [created], mode: 'split', message: `Created "${created.title}"` });
  });

  host.querySelector('#obs-today-log-btn')?.addEventListener('click', () => {
    openOrCreateDailyLog(todayIsoDate());
  });

  const litDocPicker = host.querySelector<HTMLSelectElement>('#obs-lit-doc-picker');
  litDocPicker?.addEventListener('change', async () => {
    const doc = ctx.docs.find((d) => d.id === litDocPicker.value);
    if (!doc) return;
    const hls = ctx.getDocHighlights ? ctx.getDocHighlights(doc.id) : undefined;
    const res = await createOrUpdateLiteratureNoteForDoc(doc, hls, { libraryId: ctx.libraryId, isCurrent: ctx.isCurrent });
    if (ctx.isCurrent && !ctx.isCurrent()) return;
    if (!res) {
      litDocPicker.value = '';
      return ctx.onToast('Could not save the literature note. Choose the paper again to retry.');
    }
    ctx.onToast(res.needsReview ? 'Review the proposed source update. Your note was preserved.' : `Synced Literature Note: ${res.title}`);
  });

  // Mini-calendar controls
  host.querySelector('#obs-cal-prev')?.addEventListener('click', async () => {
    const d = new Date(calYear, calMonth - 1, 1);
    obs.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!await persistSuiteView(state)) return;
    rerender();
  });
  host.querySelector('#obs-cal-next')?.addEventListener('click', async () => {
    const d = new Date(calYear, calMonth + 1, 1);
    obs.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!await persistSuiteView(state)) return;
    rerender();
  });
  host.querySelectorAll<HTMLElement>('[data-obs-cal-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const iso = btn.dataset.obsCalDay;
      if (iso) openOrCreateDailyLog(iso);
    });
  });

  // Folder & Tag filters
  const statusFilterEl = host.querySelector<HTMLSelectElement>('#obs-status-filter');
  statusFilterEl?.addEventListener('change', async () => {
    obs.activeStatusFilter = statusFilterEl.value;
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  host.querySelector('#obs-new-folder')?.addEventListener('click', async () => {
    const folderName = window.prompt('New Vault Folder Name (e.g. "50 Referee Rebuttals"):', '50 Empirical Memos');
    if (folderName && folderName.trim()) {
      const clean = folderName.trim();
      if (!obs.folders.includes(clean)) {
        obs.folders.push(clean);
        if (!await persistSuiteView(state)) return;
        ctx.onToast(`Added folder "${clean}"`);
        rerender();
      }
    }
  });

  host.querySelector('#obs-clear-tag')?.addEventListener('click', async () => {
    obs.activeTagFilter = '';
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  host.querySelectorAll<HTMLElement>('[data-fks-tag-chip]').forEach((chip) => {
    chip.addEventListener('click', async () => {
      const tag = chip.dataset.fksTagChip || '';
      obs.activeTagFilter = obs.activeTagFilter === tag ? '' : tag;
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });

  // Select note from tree
  host.querySelectorAll<HTMLElement>('[data-obs-select-note]').forEach((el) => {
    // Notes drag onto a canvas board as note cards (Obsidian: drag a file from the explorer).
    el.draggable = true;
    el.addEventListener('dragstart', (ev) => {
      const id = el.dataset.obsSelectNote ?? '';
      const note = obs.notes.find((n) => n.id === id);
      if (!ev.dataTransfer || !note) return;
      ev.dataTransfer.setData(NOTE_ID_MIME, id);
      ev.dataTransfer.setData('text/plain', `[[${note.title}]]`);
      ev.dataTransfer.effectAllowed = 'copy';
    });
    el.addEventListener('click', () => {
      const id = el.dataset.obsSelectNote;
      if (id) {
        void selectVaultView(ctx, rerender, { noteId: id, mode: obs.workspaceMode === 'canvas' ? 'split' : undefined });
      }
    });
  });

  // Workspace mode buttons
  host.querySelectorAll<HTMLElement>('[data-obs-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.obsMode as ObsidianWorkspaceMode;
      void selectVaultView(ctx, rerender, { noteId: activeNote.id, mode });
    });
  });

  // The live preview reuses its host and replaces the link elements as the
  // author types. Bind once per mount and check the origin again at click time.
  sourceHandlers.get(host)?.abort();
  const links = new AbortController();
  sourceHandlers.set(host, links);
  host.addEventListener('click', (ev) => {
    const el = ev.target instanceof Element
      ? ev.target.closest<HTMLElement>('[data-fks-open-note],[data-fks-create-note],[data-fks-open-doc]') : null;
    if (!el || !host.contains(el)) return;
    ev.preventDefault();
    if (ctx.isCurrent && !ctx.isCurrent()) return;
    const { fksOpenNote: targetId, fksOpenDoc: docId, fksOwner: owner } = el.dataset;
    if (docId) {
      if (owner && owner !== ctx.libraryId) return ctx.onToast('Open the original library to follow this paper link.');
      const current = notePaperIndex(ctx.docs, ctx.libraryId).byId(docId);
      if (!current) return ctx.onToast('This paper is missing or ambiguous in this library.');
      const page = Number(el.dataset.fksDocPage);
      ctx.onOpenDoc(current.id, Number.isSafeInteger(page) && page > 0 ? page : undefined);
      return;
    }
    if (targetId) {
      if (obs.notes.filter((n) => n.id === targetId).length !== 1) return;
      pendingBlockScroll = el.dataset.fksBlock ?? null;
      void selectVaultView(ctx, rerender, {
        noteId: targetId, mode: ['graph', 'canvas'].includes(obs.workspaceMode) ? 'split' : undefined,
      });
      return;
    }
    const newTitle = (el.dataset.fksCreateNote || '').trim();
    if (!newTitle) return;
    const created = buildObsidianNoteFromTemplate('zettel', ctx.docs);
    created.title = newTitle;
    created.body = `# ${newTitle}\n\nLinked from [[${activeNote.title}]].\n`;
    void selectVaultView(ctx, rerender, { add: [created], message: `Created linked note "${newTitle}"` });
  }, { signal: links.signal });

  // 1-Click [Link] on Unlinked Mentions
  host.querySelectorAll<HTMLElement>('[data-obs-link-hit]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = parseInt(btn.dataset.obsLinkHit || '-1', 10);
      const hit = unlinkedHits[idx];
      if (!hit) return;
      const targetNote = obs.notes.find((n) => n.id === hit.sourceNoteId);
      if (targetNote && linkUnlinkedMentionInNote(targetNote, hit.matchedTerm, hit.replacementLink)) {
        if (!await persistSuiteView(state)) return;
        ctx.onToast(`Linked "${hit.matchedTerm}" → ${hit.replacementLink}`);
        rerender();
      }
    });
  });

  // Typed custom properties grid
  wireNotePropsGrid(
    host,
    activeNote,
    async () => {
      if (!await persistSuiteView(state)) return;
      rerender();
    },
    ctx.onToast
  );

  // Frontmatter & Live Editor bindings
  const titleInput = host.querySelector<HTMLInputElement>('#obs-note-title');
  if (titleInput) bindKnowledgeField(titleInput, null, activeNote.id, 'title');

  const folderSelect = host.querySelector<HTMLSelectElement>('#obs-note-folder');
  folderSelect?.addEventListener('change', async () => {
    activeNote.folder = folderSelect.value;
    activeNote.updatedAt = new Date().toISOString();
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  const statusSelect = host.querySelector<HTMLSelectElement>('#obs-note-status');
  statusSelect?.addEventListener('change', async () => {
    activeNote.frontmatter.status = statusSelect.value as ZettelStatus;
    activeNote.updatedAt = new Date().toISOString();
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  const pin = host.querySelector<HTMLButtonElement>('#obs-note-pin');
  pin?.addEventListener('click', async () => {
    if (pin.disabled) return;
    pin.disabled = true;
    const desired = !activeNote.pinned;
    const saved = await withKnowledgeWrite(() => {
      const current = loadSuiteState();
      const target = current.obsidian.notes.find((n) => n.id === activeNote.id);
      if (!target) return false;
      if (target.pinned === desired) return true;
      target.pinned = desired;
      return saveSuiteState(current);
    }, false);
    pin.disabled = false;
    if (!saved) return ctx.onToast('Pin change not saved. Your note draft is still available.');
    refreshActiveMountUnlessEditing();
  });

  host.querySelector('#obs-toggle-yaml')?.addEventListener('click', async () => {
    if (hasPendingNote(activeNote.id)) return ctx.onToast('Finish saving this draft before changing the editor format.');
    obs.showRawYaml = !obs.showRawYaml;
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  host.querySelector('#obs-delete-note')?.addEventListener('click', async () => {
    if (hasPendingNote(activeNote.id)) return ctx.onToast('Resolve the unsaved draft before deleting this note.');
    if (obs.notes.length <= 1) {
      ctx.onToast('Vault must retain at least one note.');
      return;
    }
    obs.notes = obs.notes.filter((n) => n.id !== activeNote.id);
    obs.activeNoteId = obs.notes[0].id;
    if (!await persistSuiteView(state)) return;
    ctx.onToast(`Deleted "${activeNote.title}"`);
    rerender();
  });

  const addTagInput = host.querySelector<HTMLInputElement>('#obs-add-tag-input');
  addTagInput?.addEventListener('keydown', async (ev) => {
    if (ev.key === 'Enter' && addTagInput.value.trim()) {
      ev.preventDefault();
      const clean = addTagInput.value.trim().replace(/^#/, '');
      if (clean && !activeNote.frontmatter.tags.includes(clean)) {
        activeNote.frontmatter.tags.push(clean);
        activeNote.updatedAt = new Date().toISOString();
        if (!await persistSuiteView(state)) return;
        rerender();
      }
    }
  });

  host.querySelectorAll<HTMLElement>('[data-obs-rm-tag]').forEach((el) => {
    el.addEventListener('click', async () => {
      const rm = el.dataset.obsRmTag;
      activeNote.frontmatter.tags = activeNote.frontmatter.tags.filter((t) => t !== rm);
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });

  const aliasesInput = host.querySelector<HTMLInputElement>('#obs-aliases-input');
  aliasesInput?.addEventListener('change', async () => {
    activeNote.frontmatter.aliases = aliasesInput.value
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  const citekeyInput = host.querySelector<HTMLInputElement>('#obs-citekey-input');
  citekeyInput?.addEventListener('change', async () => {
    activeNote.frontmatter.citekey = citekeyInput.value.trim().replace(/^@/, '');
    if (!await persistSuiteView(state)) return;
    rerender();
  });
}

export function wireObsidianLiveEditor({
  activeNote,
  ctx,
  host,
  obs,
  state,
}: {
  activeNote: VaultNote;
  ctx: KnowledgeSuiteCtx;
  host: HTMLElement;
  obs: ObsidianVaultState;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}) {
  // Live Editor + Slash Commands + [[WikiLink]] / [[@citekey]] Autocomplete
  const mdTextarea = host.querySelector<HTMLTextAreaElement>('#obs-md-textarea');
  const popoverEl = host.querySelector<HTMLElement>('#obs-editor-popover');
  const previewContainer = host.querySelector<HTMLElement>('#obs-live-preview');
  const { editor, pending } = openNoteEditor(state, activeNote, obs.showRawYaml);
  // Parsing textarea HTML discards the first newline and shifts every source range.
  if (mdTextarea) mdTextarea.value = pending?.text ?? (editor.yaml ? serializeNoteToMarkdownWithYaml(activeNote) : activeNote.body);
  let previousText = mdTextarea?.value ?? '';
  const history = mdTextarea && watchWritingHistory(mdTextarea, () => {
    const { captured, bindings } = displayedNote(activeNote);
    return { captured, bindings };
  }, ctx.onToast);
  const saveEdit = (draft: VaultNote, text: string, event?: Event) => {
    const prior = displayedNote(activeNote);
    if (!event) history?.recordControlChange();
    const restored = history?.restored(event);
    if (restored) {
      draft.captured = restored.captured;
      draft.bindings = restored.bindings;
    } else {
      let transfer = transferAt(event, previousText, text);
      if (transfer && editor.yaml) {
        // Select-all spans the frontmatter too. Convert both old and new
        // coordinates to body offsets before applying the clip's source.
        const offset = previousText.length - prior.body.length;
        const { start, end, replacement } = transfer.edit;
        const skip = Math.max(0, text.length - draft.body.length - start);
        const edit = { start: Math.max(0, start - offset), end: Math.max(0, end - offset), replacement: replacement.slice(skip) };
        transfer = draft.body === prior.body.slice(0, edit.start) + edit.replacement + prior.body.slice(edit.end)
          ? { edit, captured: sliceCaptures(transfer.captured, skip, replacement.length),
            bindings: transfer.bindings?.filter((b) => b.start >= skip).map((b) => ({ ...b, start: b.start - skip })) }
          : undefined;
      }
      const input = editor.yaml ? undefined : event;
      const bindings = editBindings(prior.body, draft.body, prior.bindings, input, transfer, prior.captured);
      draft.captured = editCaptures(prior.body, draft.body, prior.captured, input, transfer);
      draft.bindings = draft.citationSource === 'draft' && ctx.libraryId && ctx.libraryId === draft.citationLibraryId
        ? bindCitations(draft.body, draft.captured, bindings, citationScope(ctx.docs, ctx.libraryId), true) : bindings;
    }
    previousText = text;
    draft.updatedAt = new Date().toISOString();
    return saveLiveNote(state, activeNote, draft, text, editor.yaml, editor);
  };

  const wirePreviewCheckboxes = () => {
    if (!previewContainer) return;
    previewContainer.querySelectorAll<HTMLInputElement>('[data-fks-md-line]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const lineIdx = parseInt(chk.dataset.fksMdLine || '-1', 10);
        const draft = structuredClone(displayedNote(activeNote));
        const lines = draft.body.split(/\r?\n/);
        if (lineIdx >= 0 && lineIdx < lines.length) {
          lines[lineIdx] = chk.checked
            ? lines[lineIdx].replace(/\[\s\]/, '[x]')
            : lines[lineIdx].replace(/\[[xX]\]/, '[ ]');
          draft.body = lines.join('\n');
          const text = editor.yaml ? serializeNoteToMarkdownWithYaml(draft) : draft.body;
          if (mdTextarea) mdTextarea.value = text;
          void saveEdit(draft, text);
        }
      });
    });
  };
  if (!pending) wirePreviewCheckboxes();

  // Arriving through a block link or ((ref)): bring the block into view and flash it.
  if (pendingBlockScroll && previewContainer) {
    const anchor = previewContainer.querySelector<HTMLElement>(`#fks-blk-${CSS.escape(pendingBlockScroll)}`);
    const target = anchor?.closest<HTMLElement>('p, li, h1, h2, h3, h4, blockquote') ?? anchor?.parentElement;
    if (target) {
      target.scrollIntoView({ block: 'center' });
      target.classList.add('fks-block-flash');
      window.setTimeout(() => target.classList.remove('fks-block-flash'), 1600);
    }
    pendingBlockScroll = null;
  }

  /** Line index of the textarea caret in the note body (the raw-YAML view adds frontmatter lines). */
  const caretBodyLine = (): number => {
    if (!mdTextarea) return -1;
    const before = mdTextarea.value.slice(0, mdTextarea.selectionStart);
    let line = before.split('\n').length - 1;
    if (editor.yaml) {
      const m = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n){0,2}/.exec(mdTextarea.value);
      if (m) line -= m[0].split('\n').length - 1;
    }
    return line;
  };

  host.querySelector('#obs-copy-blockref')?.addEventListener('click', async () => {
    const line = caretBodyLine();
    const draft = structuredClone(displayedNote(activeNote));
    const id = line >= 0 ? ensureBlockId(draft, line, obs.notes) : undefined;
    if (!id) {
      ctx.onToast('Put the cursor on a line of text first; that line becomes the referenced block.');
      return;
    }
    const text = editor.yaml ? serializeNoteToMarkdownWithYaml(draft) : draft.body;
    if (mdTextarea) mdTextarea.value = text;
    refreshPreview(draft);
    if (!await saveEdit(draft, text)) return;
    void copyTextReporting(
      `((${id}))`,
      `Copied ((${id})). Paste it in any note; [[${activeNote.title}#^${id}]] links to the block and ![[${activeNote.title}#^${id}]] embeds it.`,
      ctx.onToast
    );
  });

  const insertSnippetAtCursor = (snippet: string, replaceBackChars = 0, wrappedAt?: number) => {
    if (!mdTextarea) return;
    const start = Math.max(0, mdTextarea.selectionStart - replaceBackChars);
    const end = mdTextarea.selectionEnd;
    const transfer: SourceTransfer = { edit: { start, end, replacement: snippet }, captured: [] };
    // A formatting control wraps the selection. Keep its exact source and
    // citation ranges, even if the same words appear elsewhere in the note.
    const note = displayedNote(activeNote);
    const offset = mdTextarea.value.length - note.body.length;
    if (wrappedAt !== undefined && start < end && start >= offset &&
      snippet.startsWith(note.body.slice(start - offset, end - offset), wrappedAt)) {
      transfer.captured = sliceCaptures(verifiedCaptures(note.body, note.captured), start - offset, end - offset)
        .map((c) => ({ ...c, start: wrappedAt + c.start }));
      transfer.bindings = note.bindings?.filter((b) => b.start + offset >= start && b.start + offset + b.text.length <= end)
        .map((b) => ({ ...b, start: wrappedAt + b.start + offset - start }));
    }
    if (popoverEl) popoverEl.style.display = 'none';
    insertWritingText(mdTextarea, transfer);
  };

  const showSlashCommandPopover = (replaceSlashChar: boolean) => {
    if (!popoverEl) return;
    const commands: { label: string; desc: string; snippet: string; trigger?: string }[] = [
      {
        label: '/callout — Scholarly Claim Callout',
        desc: 'Insert > [!claim] block',
        snippet: `> [!claim] Core Proposition\n> State the falsifiable claim and supporting mechanism.\n`,
      },
      {
        label: '/dataview — Live Vault Dataview TABLE',
        desc: 'Query notes by folder, status & tags',
        snippet: '```dataview\nTABLE folder AS "Folder", status AS "Status", citekey AS "Citekey"\nFROM ""\nSORT updatedAt DESC\nLIMIT 10\n```\n',
      },
      {
        label: '/dataview-papers — Query Library @Papers',
        desc: 'Run live Dataview over ctx.docs PDFs',
        snippet: '```dataview\nTABLE authors AS "Authors", year AS "Year", venue AS "Venue", rating AS "Rating"\nFROM @papers\nSORT year DESC\nLIMIT 8\n```\n',
      },
      {
        label: '/math — Display KaTeX Equation',
        desc: 'Insert $$...$$ equation block',
        snippet: `$$\n\\hat{\\beta}_{IV} = (Z^T X)^{-1} Z^T y\n$$\n`,
      },
      {
        label: '/cite — Cite Library @Paper',
        desc: 'Search the library and insert [[@citekey]]',
        snippet: '',
        trigger: '[[@',
      },
      {
        label: '/block — Reference a Block',
        desc: 'Search blocks in other notes and insert ((ref))',
        snippet: '',
        trigger: '((',
      },
      {
        label: '/table — Markdown Comparison Matrix',
        desc: 'Insert 3-column academic table',
        snippet: `| Study | Identification / Model | Primary Finding |\n| --- | --- | --- |\n| Baseline | OLS / Cross-Section | Biased under confounding |\n| Proposed | Cohort-Weighted ATT | Unbiased dynamic trajectory |\n`,
      },
      {
        label: '/transclude — Block Transclusion ![[Note]]',
        desc: 'Embed another vault zettel inline',
        snippet: `![[${obs.notes.find((n) => n.id !== activeNote.id)?.title ?? activeNote.title}]]\n`,
      },
    ];

    setHtml(popoverEl, html`<div class="is-8f81366">Slash Commands</div>
      ${commands
        .map(
          (c, i) => html`<button class="fks-popover-item" data-slash-idx="${i}">
            <strong>${c.label}</strong>
            <span class="is-bffffa7">${c.desc}</span>
          </button>`
        )
        }`);
    popoverEl.style.display = 'block';
    popoverEl.querySelectorAll<HTMLElement>('[data-slash-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.slashIdx || '0', 10);
        const cmd = commands[idx];
        if (!cmd) return;
        insertSnippetAtCursor(cmd.trigger ?? cmd.snippet, replaceSlashChar ? 1 : 0);
      });
    });
  };

  host.querySelector('#obs-slash-btn')?.addEventListener('click', () => {
    showSlashCommandPopover(false);
  });

  // Formatting buttons
  host.querySelectorAll<HTMLElement>('[data-obs-fmt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.obsFmt;
      if (!mdTextarea) return;
      const sel = mdTextarea.value.slice(mdTextarea.selectionStart, mdTextarea.selectionEnd) || 'text';
      if (kind === 'bold') insertSnippetAtCursor(`**${sel}**`, 0, 2);
      else if (kind === 'italic') insertSnippetAtCursor(`*${sel}*`, 0, 1);
      else if (kind === 'highlight') insertSnippetAtCursor(`==${sel}==`, 0, 2);
      else if (kind === 'wikilink') insertSnippetAtCursor(`[[${mdTextarea.selectionStart === mdTextarea.selectionEnd ? obs.notes[0]?.title || 'Note' : sel}]]`, 0, 2);
      else if (kind === 'blockref' || kind === 'cite') {
        // Type the trigger and let the autocomplete popover offer blocks or library papers.
        const trigger = kind === 'blockref' ? '((' : '[[@';
        insertSnippetAtCursor(trigger);
        return;
      } else if (kind === 'transclude') {
        const other = obs.notes.find((n) => n.id !== activeNote.id) ?? activeNote;
        insertSnippetAtCursor(`\n![[${other.title}]]\n`);
      } else if (kind === 'callout-claim') {
        const prefix = '\n> [!claim] Key Claim\n> ';
        insertSnippetAtCursor(prefix + sel + '\n', 0, prefix.length);
      } else if (kind === 'callout-evidence') {
        const prefix = '\n> [!evidence] Empirical Evidence\n> ';
        insertSnippetAtCursor(prefix + sel + '\n', 0, prefix.length);
      } else if (kind === 'math') {
        insertSnippetAtCursor(`\n$$\n\\sum_{i=1}^{n} w_i (Y_i - \\hat{\\mu}(X_i)) = 0\n$$\n`);
      } else if (kind === 'dataview') {
        insertSnippetAtCursor(
          '\n```dataview\nTABLE status, folder, citekey\nFROM ""\nSORT updatedAt DESC\nLIMIT 8\n```\n'
        );
      }
    });
  });

  const refreshPreview = (draft: VaultNote) => {
    if (previewContainer) {
      previewContainer.innerHTML = renderObsidianMarkdownToHtml(
        draft.body,
        obs.notes,
        ctx.docs,
        0,
        draft.citationLibraryId, { libraryId: ctx.libraryId, note: draft }
      );
      wirePreviewCheckboxes();
    }
  };
  if (pending) refreshPreview(pending.draft);

  mdTextarea?.addEventListener('input', (event) => {
    const draft = structuredClone(displayedNote(activeNote));
    if (editor.yaml) applyRawYamlFrontmatterToNote(draft, mdTextarea.value);
    else draft.body = mdTextarea.value;
    void saveEdit(draft, mdTextarea.value, event);
    refreshPreview(draft);

    // Check for `[[` WikiLink / @Citekey autocomplete or `/` slash command trigger
    const cursor = mdTextarea.selectionStart;
    const before = mdTextarea.value.slice(0, cursor);

    // `((` block reference search across the vault (Logseq/Roam): picking a line anchors it.
    const blockTrigger = /\(\(([^()\n]{0,40})$/.exec(before);
    if (blockTrigger && popoverEl) {
      const hits = blockCandidates(obs.notes, blockTrigger[1], activeNote.id);
      if (hits.length > 0) {
        setHtml(
          popoverEl,
          html`<div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);padding:2px 6px;">Reference a block</div>
          ${hits.map(
            (h, idx) => html`<button class="fks-popover-item" data-blk-idx="${idx}">
                <strong>${h.text.slice(0, 90)}</strong>
                <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${h.noteTitle}${h.id ? ` · ^${h.id}` : ''}</span>
              </button>`
          )}`
        );
        popoverEl.style.display = 'block';
        popoverEl.querySelectorAll<HTMLElement>('[data-blk-idx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const h = hits[parseInt(btn.dataset.blkIdx || '0', 10)];
            const src = h ? obs.notes.find((n) => n.id === h.noteId) : undefined;
            if (!src || !h) return;
            const oldText = mdTextarea.value;
            const id = h.id ?? await withKnowledgeWrite(() => {
              const latest = loadSuiteState();
              const source = latest.obsidian.notes.find((n) => n.id === src.id);
              if (!source || source.body !== src.body) return;
              const key = ensureBlockId(source, h.line, latest.obsidian.notes);
              source.updatedAt = new Date().toISOString();
              return key && saveSuiteState(latest) ? key : undefined;
            }, undefined);
            if (!id) return ctx.onToast('Could not save the block reference. Check the source and retry.');
            if (!mdTextarea.isConnected || mdTextarea.value !== oldText || mdTextarea.selectionStart !== cursor) return;
            insertSnippetAtCursor(`((${id}))`, blockTrigger[0].length);
          });
        });
        return;
      }
    }
    const wikiTrigger = before.includes('[[') ? /\[\[([^\][\n]{0,36})$/.exec(noteProse(before)) : null;
    if (wikiTrigger && popoverEl) {
      const query = wikiTrigger[1].toLowerCase();
      const replaceLen = wikiTrigger[0].length;
      const candidates: { display: string; sub: string; insert: string }[] = [];

      if (!query.startsWith('@')) {
        for (const n of obs.notes) {
          if (!query || n.title.toLowerCase().includes(query) || n.frontmatter.aliases.some((a) => a.toLowerCase().includes(query))) {
            candidates.push({
              display: `📄 ${n.title}`,
              sub: n.folder,
              insert: `[[${n.title}]]`,
            });
          }
        }
      }
      const cleanQ = query.replace(/^@/, '');
      const papers = notePaperIndex(ctx.docs, ctx.libraryId);
      for (const d of inNoteLibrary(activeNote, ctx.libraryId) ? ctx.docs : []) {
        const ck = d.citekey || d.id.slice(0, 8);
        if (papers.resolve(activeNote, ck) !== d) continue;
        if (!cleanQ || ck.toLowerCase().includes(cleanQ) || d.title.toLowerCase().includes(cleanQ)) {
          candidates.push({
            display: `📚 @${ck}`,
            sub: `${d.title} (${d.year ?? 'n.d.'})`,
            insert: `[[@${ck}]]`,
          });
        }
      }

      if (candidates.length > 0) {
        setHtml(popoverEl, html`<div class="is-8f81366">Link Note or @Paper</div>
          ${candidates
            .slice(0, 10)
            .map(
              (c, idx) => html`<button class="fks-popover-item" data-wiki-idx="${idx}">
                <strong>${c.display}</strong>
                <span class="is-bffffa7">${c.sub}</span>
              </button>`
            )
            }`);
        popoverEl.style.display = 'block';
        popoverEl.querySelectorAll<HTMLElement>('[data-wiki-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = parseInt(btn.dataset.wikiIdx || '0', 10);
            const chosen = candidates[idx];
            if (chosen) insertSnippetAtCursor(chosen.insert, replaceLen);
          });
        });
        return;
      }
    }

    if (/(?:^|\n|\s)\/$/.test(before)) {
      showSlashCommandPopover(true);
      return;
    }

    if (popoverEl) popoverEl.style.display = 'none';
  });
}

export function wireObsidianExportImport({
  activeNote,
  ctx,
  host,
  obs,
  rerender,
}: {
  activeNote: VaultNote;
  ctx: KnowledgeSuiteCtx;
  host: HTMLElement;
  obs: ObsidianVaultState;
  rerender: () => void;
}) {
  // Markdown single-note & bundle export/import
  host.querySelector('#obs-export-md')?.addEventListener('click', () => {
    const safeName = activeNote.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
    triggerTextDownload(`${safeName}.md`, serializeNoteToMarkdownWithYaml(activeNote), 'text/markdown');
    ctx.onToast(`Exported ${safeName}.md`);
  });

  host.querySelector('#obs-export-bundle')?.addEventListener('click', () => {
    const bundle = obs.notes
      .map((n) => `<!-- FOLIO_NOTE_FOLDER: ${n.folder} -->\n${serializeNoteToMarkdownWithYaml(n)}`)
      .join('\n\n<!-- === FOLIO_VAULT_DIVIDER === -->\n\n');
    triggerTextDownload(`folio-obsidian-vault-${todayIsoDate()}.md`, bundle, 'text/markdown');
    ctx.onToast(`Exported ${obs.notes.length} notes as Markdown Vault Bundle.`);
  });

  host.querySelector('#obs-import-bundle')?.addEventListener('click', () => {
    pickAndImportMarkdown(ctx, rerender);
  });
}

/** Lets the user pick Markdown files or a vault bundle and adds every note in them to the vault. */
export function pickAndImportMarkdown(ctx: KnowledgeSuiteCtx, rerender: () => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = '.md,.markdown,.txt';
  input.addEventListener('change', async () => {
    const files = Array.from(input.files ?? []);
    if (files.length === 0) return;
    const notes: VaultNote[] = [];
    for (const file of files) {
      let raw: string;
      try {
        raw = await file.text();
      } catch {
        return ctx.onToast(`Could not read ${file.name}. No notes imported.`);
      }
      const chunks = raw.split(/<!-- === FOLIO_VAULT_DIVIDER === -->/g);
      for (const chunk of chunks) {
        const trimmedChunk = chunk.trim();
        if (!trimmedChunk) continue;
        const folderMatch = /^<!-- FOLIO_NOTE_FOLDER:\s*(.+?)\s*-->\r?\n([\s\S]*)$/.exec(trimmedChunk);
        const folder = folderMatch ? folderMatch[1].trim() : '00 Inbox / Fleeting';
        const mdContent = folderMatch ? folderMatch[2] : trimmedChunk;
        const note = buildObsidianNoteFromTemplate('zettel', ctx.docs);
        note.id = newId('note');
        note.folder = folder;
        note.title = file.name.replace(/\.(md|markdown|txt)$/i, '');
        note.frontmatter = { tags: [], aliases: [], status: 'seedling', citekey: '' };
        applyRawYamlFrontmatterToNote(note, mdContent);
        notes.push(note);
      }
    }
    if (!notes.length) return ctx.onToast('No Markdown notes found in these files.');
    await selectVaultView(ctx, rerender, {
      add: notes,
      message: `Imported ${notes.length} Markdown note${notes.length === 1 ? '' : 's'} into the vault.`,
    });
  });
  input.click();
}

export function wireObsidianGraphControls({
  ctx,
  host,
  obs,
  rerender,
  state,
}: {
  ctx: KnowledgeSuiteCtx;
  host: HTMLElement;
  obs: ObsidianVaultState;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}) {
  const graph = host.querySelector<HTMLElement>('.fks-note-graph');
  if (!graph || obs.workspaceMode !== 'graph') return;
  const owner = host.closest('.fks-root')?.parentElement;
  const current = () => graph.isConnected && (!ctx.isCurrent || ctx.isCurrent()) &&
    graph.dataset.graphLibrary === (ctx.libraryId ?? '');

  // A suite redraw also replaces the host. Keep the chosen representation,
  // search and keyboard focus on this graph, without touching other windows.
  // A pin can supersede a filter's write. The newest successful write
  // must also redraw the filtered model, even when that write was a pin.
  let pendingControl: HTMLElement | undefined;
  async function refresh(changed?: HTMLElement) {
    if (changed) pendingControl = changed;
    if (!await persistSuiteView(state) || !current() || !pendingControl) return;
    const control = pendingControl;
    pendingControl = undefined;
    redraw(control);
  }
  function redraw(control?: HTMLElement, catalog = false) {
    const refocus = control && document.activeElement === control;
    const range = control instanceof HTMLInputElement && control.type === 'search'
      ? [control.selectionStart, control.selectionEnd] as const : undefined;
    const list = graph!.querySelector('#obs-graph-list-mode')?.getAttribute('aria-pressed') === 'true' ||
      graph!.dataset.resumeList === 'true';
    const search = graph!.querySelector<HTMLInputElement>('#obs-graph-find')?.value ?? graph!.dataset.resumeSearch;
    if (catalog) {
      // Rebuild the diagram alone. A note capture or another docked editor
      // can still hold unsaved text when the catalog finishes loading.
      const activeNoteId = graph!.dataset.graphActive ?? '';
      const view = { ...obs, activeNoteId, graphHops: activeNoteId ? obs.graphHops : 'all' as const };
      const model = buildVaultGraphModel(view, ctx.docs, ctx.libraryId);
      const hostElement = document.createElement('div');
      setHtml(hostElement, renderNoteGraph(model, view, ctx, notePaperIndex(ctx.docs, ctx.libraryId)));
      graph!.replaceWith(hostElement.firstElementChild!);
      wireObsidianGraphControls({ ctx, host, obs, rerender, state });
    } else rerender();
    const next = owner?.querySelector<HTMLElement>('.fks-note-graph');
    if (!next) return;
    const listButton = next.querySelector<HTMLButtonElement>('#obs-graph-list-mode');
    // An empty view has no switch or input. Keep its settings on this
    // pane alone until the next nonempty graph replaces it.
    if (!listButton) {
      next.dataset.resumeList = String(list);
      next.dataset.resumeSearch = search ?? '';
    } else {
      if (list) listButton.click();
      const field = next.querySelector<HTMLInputElement>('#obs-graph-find');
      if (field && search) {
        field.value = search;
        field.dispatchEvent(new Event('input'));
      }
    }
    if (refocus && document.activeElement === document.body) {
      const target = (control.id ? next.querySelector<HTMLElement>(`#${CSS.escape(control.id)}:not(:disabled)`) :
        [...next.querySelectorAll<HTMLElement>('[data-gnode-id], [data-graph-open]')].find(el =>
          el.dataset.gnodeId && el.dataset.gnodeId === control.dataset.gnodeId ||
          el.dataset.graphOpen && el.dataset.graphOpen === control.dataset.graphOpen)) ??
        next.querySelector<HTMLElement>('#obs-graph-map-mode');
      target?.focus({ preventScroll: true });
      if (range && target instanceof HTMLInputElement) target.setSelectionRange(...range);
    }
  }
  graph.addEventListener('folio:catalog-ready', () => {
    if (!current() || pendingControl) return;
    const active = document.activeElement;
    redraw(graph.contains(active) ? active as HTMLElement : undefined, true);
  }, { once: true });
  graph.addEventListener('change', ev => {
    if (!current()) return;
    const field = ev.target;
    if (field instanceof HTMLSelectElement && field.id === 'obs-graph-hops') {
      obs.graphHops = field.value as ObsidianVaultState['graphHops'];
    } else if (field instanceof HTMLInputElement) {
      if (field.id === 'obs-graph-papers') obs.graphShowPapers = field.checked;
      else if (field.id === 'obs-graph-tags') obs.graphShowTags = field.checked;
      else if (field.id === 'obs-graph-orphans') obs.graphOrphansOnly = field.checked;
      else return;
    } else return;
    void refresh(field);
  });
  const reset = graph.querySelector<HTMLButtonElement>('#obs-graph-relayout');
  reset?.addEventListener('click', () => {
    if (!current() || !Object.keys(obs.graphPositions).length) return;
    obs.graphPositions = {};
    void refresh(reset);
  });

  wireNoteGraph(graph, {
    open(id) {
      if (!current()) return;
      if (id.startsWith('paper:')) {
        const doc = notePaperIndex(ctx.docs, ctx.libraryId).byId(id.slice(6));
        if (!doc) return ctx.onToast('This paper is missing or ambiguous in this library.');
        ctx.onOpenDoc(doc.id);
      } else if (id.startsWith('note:')) {
        const noteId = id.slice(5);
        if (obs.notes.filter(note => note.id === noteId).length !== 1) return ctx.onToast('Check this note in the vault.');
        void selectVaultView(ctx, rerender, { noteId, mode: 'split' });
      } else if (id.startsWith('tag:')) {
        const tag = obs.notes.flatMap(note => note.frontmatter.tags).find(t => t.toLowerCase() === id.slice(4));
        if (!tag) return;
        obs.activeTagFilter = tag;
        obs.workspaceMode = 'split';
        void persistSuiteView(state).then(saved => { if (saved && current()) rerender(); });
      }
    },
    pin(id, point) {
      if (!current()) return;
      obs.graphPositions[id] = point;
      // Pin-only writes leave the map in place.
      void refresh();
    },
  });
}
