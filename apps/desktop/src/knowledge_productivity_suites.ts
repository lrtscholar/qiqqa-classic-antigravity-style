// ============================================================================
// Folio Studio — Unified Knowledge & Productivity Suites (100% Local-First)
// Shell for three research productivity suites, each in its own module:
//   1. knowledge_obsidian.ts — Zettelkasten vault, Dataview queries, graph and JSON Canvas
//   2. knowledge_notion.ts — relational research databases (6 views + formulas)
//   3. knowledge_anki.ts — FSRS-6 spaced repetition (occlusion, heatmap, AnkiConnect)
// Shared pieces: knowledge_types/state/seed/util/styles/markdown/db_engine/actions.
// ============================================================================

import { captureKnowledgeItem, getKnowledgeSuiteSummaryMetrics } from './knowledge_actions';
import { protectDraft } from './focus_draft_guard';
import { bindAdditionRecovery } from './knowledge_insert_drafts';
import { upsertVaultNotes as upsertNotes, showNotionDatabase as selectDatabase } from './knowledge_actions';
import * as legacy from './knowledge_legacy_bridge';
import { sendPaperBriefToNotion as sendBrief } from './knowledge_brief_notion';
import { createResearchNote as insertResearchNote, addCardsToStudio as insertCards } from './knowledge_legacy_bridge';
import { renderAnkiSubSuite } from './knowledge_anki';
import { renderNotionSubSuite } from './knowledge_notion';
import { renderObsidianSubSuite } from './knowledge_obsidian';
import {
  canCombineField,
  commitFieldEdit,
  failedFieldEdits,
  failedNoteEdits,
  loadSuiteState,
  refreshActiveMountUnlessEditing,
  refreshAfterEntry,
  retryNoteEdit,
  persistSuiteView,
  setActiveMount,
  watchFieldRecovery,
  watchNoteRecovery,
  withKnowledgeWrite,
} from './knowledge_state';
import { html, setHtml } from './html_util';
import { icon } from './icons';
import { bindKnowledgeBackup } from './knowledge_backup';
import { ensureKnowledgeSuiteStyles } from './knowledge_styles';
import type { KnowledgeSubSuite, KnowledgeSuiteCtx, PersistedKnowledgeSuitesState } from './knowledge_types';
import { escapeHtml } from './knowledge_util';
import { KNOWLEDGE_SUITE_FEATURE_CATALOG } from './suite_catalogs';

// FSRS-6 scheduling lives in fsrs6_core.ts (pure, unit-tested) and is shared with the main flashcard view.
export { fsrs6OptimalIntervalDays, fsrs6Retrievability } from './fsrs6_core';
export { invalidateKnowledgeSuiteCache, withKnowledgeWrite } from './knowledge_state';
export type { PaperBriefForNotion } from './knowledge_brief_notion';
export {
  captureKnowledgeItem as appendQuickCaptureToVault,
  autoGenerateAnkiDeckFromDocHighlights,
  createOrUpdateLiteratureNoteForDoc,
  getKnowledgeSuiteSummaryMetrics,
  hasLiteratureNoteForDoc,
  deleteNotionDatabase,
  readNotionDatabase,
  writeNotionDatabase,
} from './knowledge_actions';
export {
  BRAINSTORM_CANVAS_ID,
  appendToActiveVaultNote,
  pendingLegacyCardIds,
  loadBrainstormBoard,
  studioCards,
  vaultNoteRecords,
} from './knowledge_legacy_bridge';
export { addClipClozeCards, appendClipsToNotionRow, appendClipsToVault, listNotionRowTargets } from './knowledge_clip_targets';
export type { KnowledgeSubSuite, KnowledgeSuiteCtx, DocHighlightSnippet } from './knowledge_types';

/** These callers already use rejection to report an unsuccessful write. Keep
 * synchronous model helpers private to a fresh, mutually exclusive operation. */
function serialized<Args extends unknown[], R>(write: (...args: Args) => R) {
  return async (...args: Args): Promise<R> => {
    const result = await withKnowledgeWrite(() => {
      try {
        return { ok: true as const, value: write(...args) };
      } catch (error) {
        return { ok: false as const, error };
      }
    }, null);
    if (!result) throw new Error('Could not save the knowledge change. Check local storage and retry.');
    if (!result.ok) throw result.error;
    return result.value;
  };
}

export const adoptLegacyBrainstorm = serialized(legacy.adoptLegacyBrainstorm);
export const adoptLegacyCards = serialized(legacy.adoptLegacyCards);
export const adoptLegacyNotes = serialized(legacy.adoptLegacyNotes);
export const saveBrainstormBoard = serialized(legacy.saveBrainstormBoard);
export const saveVaultNoteRecord = serialized(legacy.saveVaultNoteRecord);
export const sendPaperBriefToNotion = serialized(sendBrief);

export function showNotionDatabase(id: string): Promise<void> {
  return withKnowledgeWrite(() => selectDatabase(id), undefined);
}

export function upsertVaultNotes(...args: [...Parameters<typeof upsertNotes>, stillCurrent?: () => boolean]) {
  const [notes, activeId, choices, stillCurrent] = args;
  const failure: ReturnType<typeof upsertNotes> = { added: 0, updated: 0, saved: false, conflicts: [] };
  // A child note can wait for another window's vault write. Validate its paper at commit time.
  return withKnowledgeWrite(() => stillCurrent && !stillCurrent() ? failure : upsertNotes(notes, activeId, choices), failure);
}

/** All public inserts share the same transaction as the local capture bar and Notes renames. */
export function createResearchNote(...args: [...Parameters<typeof insertResearchNote>, verify?: (commit: () => boolean) => Promise<boolean>]): Promise<boolean> {
  const [title, text, libraryId, source, captures, bindings, verify] = args;
  return withKnowledgeWrite(() => insertResearchNote(title, text, libraryId, source, captures, bindings), false, verify);
}

export async function addCardsToStudio(...args: [...Parameters<typeof insertCards>, verify?: (commit: () => boolean) => Promise<boolean>]): Promise<number> {
  const [cards, tags, verify] = args;
  const added = await withKnowledgeWrite(() => insertCards(cards, tags), null, verify);
  if (added === null) throw new Error(verify ? 'Check the latest evidence and source before trying again.' : 'The flashcards could not be saved.');
  return added;
}
// ============================================================================
// TOP-LEVEL SUITE SHELL & INTERACTIVE 108-FEATURE CATALOG MODAL
// ============================================================================

function openFeatureCatalogModal(): void {
  const backdrop = document.createElement('div');
  backdrop.className = 'fks-modal-backdrop';
  const categories = Array.from(
    new Set(KNOWLEDGE_SUITE_FEATURE_CATALOG.map((f) => f.category))
  );

  const renderCatalogList = (filterCat: string, query: string): string => {
    const q = query.trim().toLowerCase();
    const items = KNOWLEDGE_SUITE_FEATURE_CATALOG.filter((f) => {
      if (filterCat !== 'ALL' && f.category !== filterCat) return false;
      if (!q) return true;
      return f.title.toLowerCase().includes(q) || f.id.toLowerCase().includes(q);
    });
    return items
      .map(
        (f) => `<div class="is-ae8e239">
          <span><code>${escapeHtml(f.id)}</code> — ${escapeHtml(f.title)}</span>
          <span class="fks-badge">${escapeHtml(f.category)}</span>
        </div>`
      )
      .join('');
  };

  backdrop.innerHTML = `<div class="fks-modal">
    <div class="is-ba5de79">
      <h3 class="is-1169661">✨ Knowledge &amp; Productivity Suites — ${KNOWLEDGE_SUITE_FEATURE_CATALOG.length} Live Features</h3>
      <button class="fks-btn fks-btn-xs" id="fks-cat-close">Close ×</button>
    </div>
    <div class="is-d93b7ce">
      <input class="is-97445a8 fks-input" id="fks-cat-search" placeholder="Filter ${KNOWLEDGE_SUITE_FEATURE_CATALOG.length} features…" />
      <select class="fks-select" id="fks-cat-select">
        <option value="ALL">All Categories (${KNOWLEDGE_SUITE_FEATURE_CATALOG.length})</option>
        ${categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
      </select>
    </div>
    <div id="fks-cat-list" class="is-482c6ce">
      ${renderCatalogList('ALL', '')}
    </div>
  </div>`;
  document.body.appendChild(backdrop);

  const listEl = backdrop.querySelector<HTMLElement>('#fks-cat-list');
  const searchInp = backdrop.querySelector<HTMLInputElement>('#fks-cat-search');
  const catSel = backdrop.querySelector<HTMLSelectElement>('#fks-cat-select');
  const refresh = () => {
    if (listEl) {
      listEl.innerHTML = renderCatalogList(catSel?.value || 'ALL', searchInp?.value || '');
    }
  };
  searchInp?.addEventListener('input', refresh);
  catSel?.addEventListener('change', refresh);
  backdrop.querySelector('#fks-cat-close')?.addEventListener('click', () => backdrop.remove());
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) backdrop.remove();
  });
}

// A refreshed suite is a new DOM tree. Keep the uncommitted edit (including its
// destination) in this window and only clear the exact version that was saved.
type QuickKind = Parameters<typeof captureKnowledgeItem>[1];
type QuickBoard = { id: string; name: string };
interface QuickDraft {
  text: string;
  kind: QuickKind;
  board?: QuickBoard;
  failed?: boolean;
  reason?: string;
}
let quickDraft: QuickDraft = { text: '', kind: 'fleeting_note' };
let submitting: QuickDraft | undefined;
const retained: QuickDraft[] = [];
let paintQuick: (() => void) | undefined;

function updateQuickCapture() {
  // Typing may continue while the writer waits its turn. Keep both versions
  // protected, even when they have the same length or the view was replaced.
  const drafts = [quickDraft, submitting, ...retained].filter((d, i, all): d is QuickDraft =>
    !!d?.text && all.indexOf(d) === i);
  protectDraft('toolbar', drafts.length ? {
    text: drafts.map((d) => d.text).join('\n\n'),
    saving: !!submitting,
    discard: () => {
      retained.length = 0;
      quickDraft = { text: '', kind: quickDraft.kind };
      paintQuick?.();
    },
  } : undefined);
  paintQuick?.();
}

function bindQuickCapture(
  container: HTMLElement, ctx: KnowledgeSuiteCtx, notion: PersistedKnowledgeSuitesState['notion'],
): void {
  const input = container.querySelector<HTMLInputElement>('#fks-quick-input')!;
  const destination = container.querySelector<HTMLSelectElement>('#fks-quick-kind')!;
  const submit = container.querySelector<HTMLButtonElement>('#fks-quick-submit')!;
  const host = container.querySelector<HTMLElement>('#fks-quick-recovery')!;
  const visible = notion.databases.find((db) => db.id === notion.activeDbId) ?? notion.databases[0];
  // Freeze the visible board before a storage event advances the live suite.
  const displayed = visible ? { id: visible.id, name: visible.name } : { id: '', name: 'This board' };
  const remember = () => {
    const kind = destination.value as QuickKind;
    const board = kind === 'kanban_task' && input.value ? quickDraft.board ?? displayed : undefined;
    quickDraft = { text: input.value, kind, board };
    updateQuickCapture();
  };
  input.addEventListener('input', remember);
  destination.addEventListener('change', remember);

  paintQuick = () => {
    if (!container.isConnected) return;
    if (input.value !== quickDraft.text) input.value = quickDraft.text;
    destination.value = quickDraft.kind;
    const isTask = quickDraft.kind === 'kanban_task';
    const board = quickDraft.board ?? displayed;
    const boards = isTask ? loadSuiteState().notion.databases : [];
    const missing = isTask && !boards.some((db) => db.id === board.id);
    submit.disabled = !!submitting || missing;
    host.hidden = !isTask && !quickDraft.text && !retained.length && !submitting;
    if (host.hidden) return;
    const choosingBoard = host.querySelector('[data-quick-board]') === document.activeElement;
    setHtml(host, html`<section>
      ${isTask && html`<label>Task board
        <select class="fks-select" data-quick-board>
          ${missing && html`<option value="">Choose a board…</option>`}
          ${boards.map((db) => html`<option value="${db.id}">${db.name}</option>`)}
        </select>
      </label>`}
      ${missing ? html`<span role="status">${board.name} is unavailable. Choose another board to save.</span>`
        : submitting ? html`<span role="status">Saving capture…</span>`
          : quickDraft.failed && html`<span role="status">Capture not saved. ${quickDraft.reason || 'Retry or copy your text.'}</span>`}
      ${quickDraft.text && !submitting && html`<button class="fks-btn" data-quick-discard>Discard draft</button>`}
    </section>
    ${retained.map((item) => html`<section data-earlier-capture>
        <span role="status">Earlier ${item.board ? `task for ${item.board.name}` : item.kind === 'anki_card' ? 'flashcard' : 'note'} still unsaved.</span>
        <textarea readonly aria-label="Earlier capture">${item.text}</textarea>
        <button class="fks-btn" data-quick-restore>${quickDraft.text ? 'Swap drafts' : 'Restore earlier capture'}</button>
        <button class="fks-btn" data-quick-remove>Discard earlier capture</button>
      </section>`)}`);
    const picker = host.querySelector<HTMLSelectElement>('[data-quick-board]');
    if (picker) {
      picker.value = missing ? '' : board.id;
      // Wait for the missing target to be confirmed before asking the user
      // to retarget that exact draft. A choice during the rejected save would
      // otherwise leave two identical copies with different destinations.
      picker.disabled = missing && !!submitting;
      if (choosingBoard) picker.focus({ preventScroll: true });
      picker.addEventListener('change', () => {
        const selected = boards.find((db) => db.id === picker.value);
        if (!selected) return;
        quickDraft = { text: input.value, kind: 'kanban_task', board: { id: selected.id, name: selected.name } };
        updateQuickCapture();
      });
    }
    host.querySelector('[data-quick-discard]')?.addEventListener('click', () => {
      quickDraft = { text: '', kind: quickDraft.kind };
      updateQuickCapture();
      input.focus();
    });
    host.querySelectorAll('[data-earlier-capture]').forEach((row, index) => {
      const earlier = retained[index];
      row.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
        button.disabled = !!submitting;
        button.addEventListener('click', () => {
          if (submitting || retained[index] !== earlier) return;
          retained.splice(index, 1);
          if (button.hasAttribute('data-quick-restore')) {
            if (quickDraft.text) retained.splice(index, 0, quickDraft);
            quickDraft = earlier;
          }
          updateQuickCapture();
          input.focus();
        });
      });
    });
  };
  paintQuick();

  const capture = async () => {
    if (submit.disabled || !input.value.trim() || submitting) return;
    if (input.value !== quickDraft.text || destination.value !== quickDraft.kind) remember();
    const submitted = quickDraft;
    const { text, kind, board } = submitted;
    if (kind === 'kanban_task' && !loadSuiteState().notion.databases.some((db) => db.id === board?.id)) {
      // The displayed board was removed while focus stayed on this input.
      // Nothing to submit yet. The writer repeats this check under the lock.
      updateQuickCapture();
      return;
    }
    submitting = submitted;
    updateQuickCapture();
    try {
      let reason = '';
      const saved = await captureKnowledgeItem(text, kind, undefined, board?.id, (message) => { reason = message; });
      if (!saved) {
        if (quickDraft === submitted || !quickDraft.text) quickDraft = { ...submitted, failed: true, reason };
        else retained.unshift({ ...submitted, failed: true, reason });
        ctx.onToast(reason || (kind === 'kanban_task'
          ? 'Task not saved. Check the selected board and retry.'
          : 'Quick Capture could not save. Your text is still here.'));
        return;
      }
      if (quickDraft === submitted) quickDraft = { text: '', kind };
      ctx.onToast(kind === 'fleeting_note'
        ? 'Captured into 00 Inbox / Fleeting!'
        : kind === 'kanban_task' ? `Added task to ${board?.name}.` : 'Created a flashcard in the Default deck.');
    } finally {
      submitting = undefined;
      updateQuickCapture();
    }
    if (document.activeElement === input && !input.value) refreshAfterEntry(input);
  };
  submit.addEventListener('click', capture);
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.isComposing) {
      ev.preventDefault();
      void capture();
    }
  });
}

function bindNoteRecovery(container: HTMLElement, ctx: KnowledgeSuiteCtx): void {
  const host = container.querySelector<HTMLElement>('#fks-note-recovery')!;
  watchNoteRecovery(() => {
    const drafts = failedNoteEdits();
    host.hidden = drafts.length === 0;
    setHtml(host, html`${drafts.map(({ draft, status, text }) => html`
      <section>
        <span role="status">${draft.title} · ${status === 'conflict'
          ? 'This note changed elsewhere. Your draft is still here.'
          : 'Note not saved. Retry or copy your draft before closing.'}</span>
        <details><summary>Review draft</summary><textarea readonly aria-label="Unsaved Markdown">${text}</textarea></details>
        ${status !== 'conflict' && html`<button class="fks-btn" data-note-retry="${draft.id}">Retry save</button>`}
        <button class="fks-btn" data-note-copy="${draft.id}">Save as a new note</button>
      </section>`)}`);
    host.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
      button.addEventListener('click', async () => {
        const { noteRetry, noteCopy } = button.dataset;
        if (!await retryNoteEdit(noteRetry ?? noteCopy!, !!noteCopy)) return;
        ctx.onToast(noteCopy ? 'Saved the draft as a new note.' : 'Note saved.');
        refreshActiveMountUnlessEditing();
      });
    });
  });
}

function bindFieldRecovery(container: HTMLElement): void {
  const host = container.querySelector<HTMLElement>('#fks-field-recovery')!;
  watchFieldRecovery(() => {
    const edits = failedFieldEdits();
    host.hidden = edits.length === 0;
    setHtml(host, html`${edits.map(({ editor, status, reviewed, text, blocked }) => html`
      <section>
        <span role="status">${editor.dbId === null ? 'Note' : 'Board'} ${editor.property?.name ?? editor.field} · ${status === 'conflict'
          ? 'This field changed elsewhere. Review both versions.'
          : status === 'removed' ? 'This record is no longer available. Copy your draft before closing.'
            : blocked ?? 'Edit not saved. Check storage and retry.'}</span>
        <label>Your ${editor.property?.name ?? editor.field}<textarea readonly data-field-draft>${text}</textarea></label>
        ${status === 'conflict' ? html`
          <label>Saved ${editor.property?.name ?? editor.field}<textarea readonly data-field-saved>${reviewed}</textarea></label>
          ${canCombineField(editor) && html`<button class="fks-btn" data-field-choice="both">Keep both</button>`}
          <button class="fks-btn" data-field-choice="mine">Use my draft</button>
          <button class="fks-btn" data-field-choice="saved">Use saved version</button>` : html`
          <button class="fks-btn" data-field-choice="retry">Retry save</button>
          ${(status === 'removed' || status === 'blocked') && html`<button class="fks-btn" data-field-choice="discard">Discard draft</button>`}`}
      </section>`)}`);
    host.querySelectorAll('section').forEach((section, index) => {
      section.querySelectorAll<HTMLButtonElement>('[data-field-choice]').forEach((button) => {
        button.addEventListener('click', () => {
          const choice = button.dataset.fieldChoice as Parameters<typeof commitFieldEdit>[1];
          void commitFieldEdit(edits[index], choice);
        });
      });
    });
  });
}

export function renderKnowledgeProductivitySuiteTab(
  container: HTMLElement,
  ctx: KnowledgeSuiteCtx,
  initialSubSuite?: KnowledgeSubSuite
): void {
  ensureKnowledgeSuiteStyles();
  const state = loadSuiteState();
  setActiveMount(container, ctx, renderKnowledgeProductivitySuiteTab);

  // Apply initialSubSuite when explicitly passed on fresh navigation
  if (initialSubSuite && container.dataset.fksLastInitSuite !== initialSubSuite) {
    container.dataset.fksLastInitSuite = initialSubSuite;
    if (state.activeSubSuite !== initialSubSuite) {
      state.activeSubSuite = initialSubSuite;
      void persistSuiteView(state);
    }
  }

  const rerender = () => {
    if (!container.isConnected || (ctx.isCurrent && !ctx.isCurrent())) return;
    const active = document.activeElement;
    const view = active && container.contains(active) &&
      ['data-ank-view', 'data-not-view', 'data-obs-mode'].find((attr) => active.hasAttribute(attr));
    renderKnowledgeProductivitySuiteTab(container, ctx);
    if (view && document.activeElement === document.body) {
      container.querySelector<HTMLButtonElement>(`[${view}][aria-pressed=true]`)?.focus({ preventScroll: true });
    }
  };

  const metrics = getKnowledgeSuiteSummaryMetrics();

  setHtml(container, html`
    <div class="fks-root">
      <header class="fks-topbar">
        <div class="fks-suite-tabs" role="group" aria-label="Knowledge tools">
          <button class="fks-suite-tab ${state.activeSubSuite === 'obsidian' ? 'is-active' : ''}" data-fks-suite="obsidian"
              aria-pressed="${String(state.activeSubSuite === 'obsidian')}" title="Obsidian-compatible vault and Dataview">
            ${icon('notes')} <span>Markdown notes</span>
            <span class="fks-badge">${metrics.noteCount} notes · ${metrics.wikiLinkCount} links</span>
          </button>
          <button class="fks-suite-tab ${state.activeSubSuite === 'notion' ? 'is-active' : ''}" data-fks-suite="notion"
              aria-pressed="${String(state.activeSubSuite === 'notion')}" title="Notion-style research databases">
            ${icon('matrix')} <span>Databases</span>
            <span class="fks-badge">${state.notion.databases.length} DBs · ${metrics.dbRowCount} rows</span>
          </button>
          <button class="fks-suite-tab ${state.activeSubSuite === 'anki' ? 'is-active' : ''}" data-fks-suite="anki"
              aria-pressed="${String(state.activeSubSuite === 'anki')}" title="Anki decks and FSRS-6 review">
            ${icon('cards')} <span>Anki study</span>
            <span class="fks-badge ${metrics.dueAnkiCount > 0 ? 'fks-badge-warn' : 'fks-badge-ok'}">${metrics.dueAnkiCount} due · ${metrics.streakDays}d streak</span>
          </button>
        </div>

        <div class="fks-quickbar">
          <input class="is-4854a4d fks-input" id="fks-quick-input" aria-label="Quick capture" placeholder="Quick capture thought, task, or Front :: Back…" />
          <select class="fks-select" id="fks-quick-kind" aria-label="Quick capture destination">
            <option value="fleeting_note">→ Fleeting Note</option>
            <option value="kanban_task">→ Kanban Task</option>
            <option value="anki_card">→ Anki Card</option>
          </select>
          <button class="fks-btn fks-btn-primary" id="fks-quick-submit">Capture ⏎</button>
          <button class="fks-btn fks-btn-xs" id="fks-open-catalog" title="Explore Knowledge tools">${icon('help', 14)} Feature guide</button>
          <button class="fks-btn fks-btn-xs" id="fks-backup-export" title="Export notes, databases and study decks">${icon('export', 14)} Backup</button>
          <button class="fks-btn fks-btn-xs" id="fks-backup-restore" title="Restore notes, databases and study decks">${icon('import', 14)} Restore</button>
          <button class="fks-btn fks-btn-xs" id="fks-backup-recover" hidden>Before last restore</button>
        </div>
      </header>
      <aside id="fks-quick-recovery" hidden></aside>
      <aside id="fks-note-recovery" hidden></aside>
      <aside id="fks-field-recovery" hidden></aside>
      <aside id="fks-addition-recovery" aria-live="polite" hidden></aside>

      <!-- Active Sub-Suite Body -->
      <div class="fks-body" id="fks-subsuite-host"></div>
      <footer class="fks-affiliation-note">
        These are Folio Studio's own tools, compatible with Obsidian Markdown, Notion-style databases and Anki decks, and are not affiliated with or endorsed by Obsidian, Notion, AFFiNE or Anki.
      </footer>
    </div>
  `);

  // Wire Topbar Suite Tabs & Quick Capture
  container.querySelectorAll<HTMLElement>('[data-fks-suite]').forEach((tab) => {
    tab.addEventListener('click', async () => {
      const nextSuite = tab.dataset.fksSuite as KnowledgeSubSuite;
      state.activeSubSuite = nextSuite;
      if (!await persistSuiteView(state)) return;
      const refocus = document.activeElement === tab;
      rerender();
      if (refocus) container.querySelector<HTMLButtonElement>('.fks-suite-tab.is-active')?.focus();
    });
  });

  bindQuickCapture(container, ctx, state.notion);
  bindNoteRecovery(container, ctx);
  bindFieldRecovery(container);
  bindAdditionRecovery(container);

  container.querySelector('#fks-open-catalog')?.addEventListener('click', openFeatureCatalogModal);

  bindKnowledgeBackup(container, ctx, rerender);

  // Mount Active Sub-Suite
  const subHost = container.querySelector<HTMLElement>('#fks-subsuite-host');
  if (!subHost) return;

  // The live preview recreates its callouts on each input. Delegate once to the
  // stable suite host so an edited claim can be promoted without a full redraw.
  subHost.addEventListener('click', async (event) => {
    const btn = (event.target as Element).closest<HTMLButtonElement>('[data-fks-promote-anki]');
    const raw = btn?.dataset.fksPromoteAnki;
    if (!btn || !raw || btn.disabled) return;
    btn.disabled = true;
    try {
      const saved = await captureKnowledgeItem(raw, 'anki_card');
      ctx.onToast(saved ? 'Promoted callout to Anki Studio.' : 'Flashcard not saved. Retry when storage is available.');
    } finally {
      btn.disabled = false;
    }
  });

  if (state.activeSubSuite === 'obsidian') {
    renderObsidianSubSuite(subHost, state, ctx, rerender);
  } else if (state.activeSubSuite === 'notion') {
    renderNotionSubSuite(subHost, state, ctx, rerender);
  } else {
    renderAnkiSubSuite(subHost, state, ctx, rerender);
  }
}
