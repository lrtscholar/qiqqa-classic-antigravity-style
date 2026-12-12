// ============================================================================
// Folio Studio — Unified Knowledge & Productivity Suites (100% Local-First)
// Shell for three research productivity suites, each in its own module:
//   1. knowledge_obsidian.ts — Zettelkasten vault, Dataview queries, graph and JSON Canvas
//   2. knowledge_notion.ts — relational research databases (6 views + formulas)
//   3. knowledge_anki.ts — FSRS-6 spaced repetition (occlusion, heatmap, AnkiConnect)
// Shared pieces: knowledge_types/state/seed/util/styles/markdown/db_engine/actions.
// ============================================================================

import { captureKnowledgeItem, getKnowledgeSuiteSummaryMetrics } from './knowledge_actions';
import { upsertVaultNotes as upsertNotes, showNotionDatabase as selectDatabase } from './knowledge_actions';
import * as legacy from './knowledge_legacy_bridge';
import { sendPaperBriefToNotion as sendBrief } from './knowledge_brief_notion';
import { createResearchNote as insertResearchNote, addCardsToStudio as insertCards } from './knowledge_legacy_bridge';
import { renderAnkiSubSuite } from './knowledge_anki';
import { renderNotionSubSuite } from './knowledge_notion';
import { renderObsidianSubSuite } from './knowledge_obsidian';
import {
  STORAGE_KEY,
  commitFieldEdit,
  failedFieldEdits,
  failedNoteEdits,
  invalidateKnowledgeSuiteCache,
  loadSuiteState,
  refreshActiveMountUnlessEditing,
  retryNoteEdit,
  persistSuiteView,
  setActiveMount,
  watchFieldRecovery,
  watchNoteRecovery,
  withKnowledgeWrite,
} from './knowledge_state';
import { html, setHtml } from './html_util';
import { withHomeKnowledgeWrite } from './knowledge_store_lock';
import { newId } from './new_id';
import { ensureKnowledgeSuiteStyles } from './knowledge_styles';
import type { KnowledgeSubSuite, KnowledgeSuiteCtx, PersistedKnowledgeSuitesState } from './knowledge_types';
import { escapeHtml, todayIsoDate, triggerTextDownload } from './knowledge_util';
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
import { saveLocalJson } from './local_store';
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

export function upsertVaultNotes(...args: Parameters<typeof upsertNotes>) {
  return withKnowledgeWrite(() => upsertNotes(...args), { added: 0, updated: 0, saved: false, conflicts: [] });
}

/** All public inserts share the same transaction as the local capture bar and Notes renames. */
export function createResearchNote(...args: Parameters<typeof insertResearchNote>): Promise<boolean> {
  return withKnowledgeWrite(() => insertResearchNote(...args), false);
}

export async function addCardsToStudio(...args: Parameters<typeof insertCards>): Promise<number> {
  const added = await withKnowledgeWrite(() => insertCards(...args), null);
  if (added === null) throw new Error('The flashcards could not be saved.');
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
let quickDraft = { text: '', kind: 'fleeting_note' as QuickKind };
let capturing = false;

function bindQuickCapture(container: HTMLElement, ctx: KnowledgeSuiteCtx): void {
  const input = container.querySelector<HTMLInputElement>('#fks-quick-input')!;
  const destination = container.querySelector<HTMLSelectElement>('#fks-quick-kind')!;
  const submit = container.querySelector<HTMLButtonElement>('#fks-quick-submit')!;
  input.value = quickDraft.text;
  destination.value = quickDraft.kind;
  submit.disabled = capturing;
  const remember = () => { quickDraft = { text: input.value, kind: destination.value as QuickKind }; };
  input.addEventListener('input', remember);
  destination.addEventListener('change', remember);

  const capture = async () => {
    if (capturing || !input.value.trim()) return;
    remember();
    const submitted = quickDraft;
    const { text, kind } = submitted;
    capturing = submit.disabled = true;
    try {
      if (!await captureKnowledgeItem(text, kind)) {
        ctx.onToast(kind === 'kanban_task'
          ? 'Task not saved. Check that a board is available, then retry.'
          : 'Quick Capture could not save. Your text is still in the input.');
        return;
      }
      if (quickDraft === submitted) {
        quickDraft = { text: '', kind };
        const current = document.querySelector<HTMLInputElement>('#fks-quick-input');
        if (current?.value === text) current.value = '';
      }
      ctx.onToast(kind === 'fleeting_note'
        ? 'Captured into 00 Inbox / Fleeting!'
        : kind === 'kanban_task' ? 'Added task to the active database.' : 'Created a flashcard in the Default deck.');
    } finally {
      capturing = false;
      const current = document.querySelector<HTMLButtonElement>('#fks-quick-submit');
      if (current) current.disabled = false;
    }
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
    setHtml(host, html`${edits.map(({ editor, status, reviewed, text }) => html`
      <section>
        <span role="status">${editor.dbId === null ? 'Note' : 'Board'} ${editor.field} · ${status === 'conflict'
          ? 'This field changed elsewhere. Review both versions.'
          : status === 'removed' ? 'This record is no longer available. Copy your draft before closing.'
            : 'Edit not saved. Check storage and retry.'}</span>
        <label>Your ${editor.field}<textarea readonly data-field-draft>${text}</textarea></label>
        ${status === 'conflict' ? html`
          <label>Saved ${editor.field}<textarea readonly data-field-saved>${reviewed}</textarea></label>
          <button class="fks-btn" data-field-choice="both">Keep both</button>
          <button class="fks-btn" data-field-choice="mine">Use my draft</button>
          <button class="fks-btn" data-field-choice="saved">Use saved version</button>` : html`
          <button class="fks-btn" data-field-choice="retry">Retry save</button>
          ${status === 'removed' && html`<button class="fks-btn" data-field-choice="discard">Discard draft</button>`}`}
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
    renderKnowledgeProductivitySuiteTab(container, ctx);
  };

  const metrics = getKnowledgeSuiteSummaryMetrics();

  container.innerHTML = `
    <div class="fks-root">
      <!-- Unified Cross-Suite Header & Quick Capture Bar -->
      <header class="fks-topbar">
        <div class="fks-suite-tabs">
          <button class="fks-suite-tab ${state.activeSubSuite === 'obsidian' ? 'is-active' : ''}" data-fks-suite="obsidian">
            <span>🔮 Obsidian Vault &amp; Dataview</span>
            <span class="fks-badge">${metrics.noteCount} notes · ${metrics.wikiLinkCount} links</span>
          </button>
          <button class="fks-suite-tab ${state.activeSubSuite === 'notion' ? 'is-active' : ''}" data-fks-suite="notion">
            <span>🗂️ Notion / AFFiNE Databases</span>
            <span class="fks-badge">${state.notion.databases.length} DBs · ${metrics.dbRowCount} rows</span>
          </button>
          <button class="fks-suite-tab ${state.activeSubSuite === 'anki' ? 'is-active' : ''}" data-fks-suite="anki">
            <span>🧠 Anki &amp; FSRS-6 Studio</span>
            <span class="fks-badge ${metrics.dueAnkiCount > 0 ? 'fks-badge-warn' : 'fks-badge-ok'}">${metrics.dueAnkiCount} due · 🔥${metrics.streakDays}d</span>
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
          <button class="fks-btn fks-btn-xs" id="fks-open-catalog" title="Inspect All Implemented Suite Features">✨ Feature guide</button>
          <button class="fks-btn fks-btn-xs" id="fks-backup-export" title="Export Complete Vault + DBs + FSRS Snapshot">⬇ Backup</button>
          <button class="fks-btn fks-btn-xs" id="fks-backup-restore" title="Restore Complete Vault + DBs + FSRS Snapshot">⬆ Restore</button>
        </div>
      </header>
      <aside id="fks-note-recovery" hidden></aside>
      <aside id="fks-field-recovery" hidden></aside>

      <!-- Active Sub-Suite Body -->
      <div class="fks-body" id="fks-subsuite-host"></div>
      <footer class="fks-affiliation-note">
        These are Folio Studio's own tools, compatible with Obsidian Markdown, Notion-style databases and Anki decks, and are not affiliated with or endorsed by Obsidian, Notion, AFFiNE or Anki.
      </footer>
    </div>
  `;

  // Wire Topbar Suite Tabs & Quick Capture
  container.querySelectorAll<HTMLElement>('[data-fks-suite]').forEach((tab) => {
    tab.addEventListener('click', async () => {
      const nextSuite = tab.dataset.fksSuite as KnowledgeSubSuite;
      state.activeSubSuite = nextSuite;
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });

  bindQuickCapture(container, ctx);
  bindNoteRecovery(container, ctx);
  bindFieldRecovery(container);

  container.querySelector('#fks-open-catalog')?.addEventListener('click', openFeatureCatalogModal);

  container.querySelector('#fks-backup-export')?.addEventListener('click', () => {
    triggerTextDownload(
      `folio-knowledge-suites-backup-${todayIsoDate()}.json`,
      JSON.stringify(state, null, 2),
      'application/json'
    );
    ctx.onToast('Exported complete Knowledge Suites JSON backup.');
  });

  container.querySelector('#fks-backup-restore')?.addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json';
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text()) as Partial<PersistedKnowledgeSuitesState>;
        if (parsed.obsidian && parsed.notion && parsed.anki) {
          const saved = await withHomeKnowledgeWrite(() => saveLocalJson(STORAGE_KEY, {
            ...state, ...parsed, version: 1, knowledgeRevision: newId('knowledge'), knowledgeReceipt: undefined,
          }, 'the restored Knowledge Suites snapshot'), false);
          if (!saved) return;
          invalidateKnowledgeSuiteCache();
          const restored = loadSuiteState();
          ctx.onMutateSrsCards?.([...restored.anki.cards]);
          ctx.onToast('Restored complete Knowledge Suites snapshot.');
          rerender();
        } else {
          ctx.onToast('Invalid Knowledge Suites backup JSON.');
        }
      } catch {
        ctx.onToast('Failed to parse backup JSON.');
      }
    });
    inp.click();
  });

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
