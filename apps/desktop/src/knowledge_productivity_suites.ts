// ============================================================================
// Folio Studio — Unified Knowledge & Productivity Suites (100% Local-First)
// Shell for three research productivity suites, each in its own module:
//   1. knowledge_obsidian.ts — Zettelkasten vault, Dataview queries, graph and JSON Canvas
//   2. knowledge_notion.ts — relational research databases (6 views + formulas)
//   3. knowledge_anki.ts — FSRS-6 spaced repetition (occlusion, heatmap, AnkiConnect)
// Shared pieces: knowledge_types/state/seed/util/styles/markdown/db_engine/actions.
// ============================================================================

import { appendQuickCaptureToVault, getKnowledgeSuiteSummaryMetrics } from './knowledge_actions';
import { renderAnkiSubSuite } from './knowledge_anki';
import { renderNotionSubSuite } from './knowledge_notion';
import { renderObsidianSubSuite } from './knowledge_obsidian';
import {
  STORAGE_KEY,
  invalidateKnowledgeSuiteCache,
  loadSuiteState,
  saveSuiteState,
  setActiveMount,
} from './knowledge_state';
import { ensureKnowledgeSuiteStyles } from './knowledge_styles';
import type { KnowledgeSubSuite, KnowledgeSuiteCtx, PersistedKnowledgeSuitesState } from './knowledge_types';
import { escapeHtml, todayIsoDate, triggerTextDownload } from './knowledge_util';
import { KNOWLEDGE_SUITE_FEATURE_CATALOG } from './suite_catalogs';

// FSRS-6 scheduling lives in fsrs6_core.ts (pure, unit-tested) and is shared with the main flashcard view.
export { fsrs6OptimalIntervalDays, fsrs6Retrievability } from './fsrs6_core';
export { invalidateKnowledgeSuiteCache } from './knowledge_state';
export { sendPaperBriefToNotion } from './knowledge_brief_notion';
export type { PaperBriefForNotion } from './knowledge_brief_notion';
export {
  appendQuickCaptureToVault,
  autoGenerateAnkiDeckFromDocHighlights,
  createOrUpdateLiteratureNoteForDoc,
  getKnowledgeSuiteSummaryMetrics,
  hasLiteratureNoteForDoc,
  deleteNotionDatabase,
  readNotionDatabase,
  showNotionDatabase,
  writeNotionDatabase,
} from './knowledge_actions';
export { addClipClozeCards, appendClipsToNotionRow, appendClipsToVault, listNotionRowTargets } from './knowledge_clip_targets';
import { saveLocalJson } from './local_store';
export type { KnowledgeSubSuite, KnowledgeSuiteCtx, DocHighlightSnippet } from './knowledge_types';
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
        (f) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 8px;border-bottom:1px solid color-mix(in srgb,var(--q-veryverydark) 12%,transparent);font-size:12px;">
          <span><code>${escapeHtml(f.id)}</code> — ${escapeHtml(f.title)}</span>
          <span class="fks-badge">${escapeHtml(f.category)}</span>
        </div>`
      )
      .join('');
  };

  backdrop.innerHTML = `<div class="fks-modal">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <h3 style="margin:0;">✨ Knowledge &amp; Productivity Suites — ${KNOWLEDGE_SUITE_FEATURE_CATALOG.length} Live Features</h3>
      <button class="fks-btn fks-btn-xs" id="fks-cat-close">Close ×</button>
    </div>
    <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;">
      <input class="fks-input" id="fks-cat-search" placeholder="Filter ${KNOWLEDGE_SUITE_FEATURE_CATALOG.length} features…" style="flex:1;" />
      <select class="fks-select" id="fks-cat-select">
        <option value="ALL">All Categories (${KNOWLEDGE_SUITE_FEATURE_CATALOG.length})</option>
        ${categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
      </select>
    </div>
    <div id="fks-cat-list" style="max-height:56vh;overflow-y:auto;border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);border-radius:6px;">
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
    state.activeSubSuite = initialSubSuite;
    container.dataset.fksLastInitSuite = initialSubSuite;
    saveSuiteState(state);
  }

  // Merge any external bridge ctx.srsCards into state.anki.cards idempotently
  if (Array.isArray(ctx.srsCards) && ctx.srsCards.length > 0) {
    const knownIds = new Set(state.anki.cards.map((c) => c.id));
    let mergedAny = false;
    for (const extCard of ctx.srsCards) {
      if (!knownIds.has(extCard.id)) {
        state.anki.cards.push({ ...extCard });
        if (extCard.deck_id && !state.anki.decks.includes(extCard.deck_id)) {
          state.anki.decks.push(extCard.deck_id);
        }
        state.anki.cardMeta[extCard.id] = {
          tags: ['bridge-sync'],
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          createdAtMs: Date.now(),
        };
        knownIds.add(extCard.id);
        mergedAny = true;
      }
    }
    if (mergedAny) saveSuiteState(state);
  }

  const rerender = () => {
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
          <input class="fks-input" id="fks-quick-input" aria-label="Quick capture" placeholder="Quick capture thought, task, or Front :: Back…" style="width:210px;" />
          <select class="fks-select" id="fks-quick-kind">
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

      <!-- Active Sub-Suite Body -->
      <div class="fks-body" id="fks-subsuite-host"></div>
      <footer class="fks-affiliation-note">
        <strong>Sample data:</strong> the starting notes, database rows and cards are made-up examples; edit or delete them. These are Folio Studio's own tools, compatible with Obsidian Markdown, Notion-style databases and Anki decks, and are not affiliated with or endorsed by Obsidian, Notion, AFFiNE or Anki.
      </footer>
    </div>
  `;

  // Wire Topbar Suite Tabs & Quick Capture
  container.querySelectorAll<HTMLElement>('[data-fks-suite]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const nextSuite = tab.dataset.fksSuite as KnowledgeSubSuite;
      state.activeSubSuite = nextSuite;
      saveSuiteState(state);
      rerender();
    });
  });

  const submitQuickCapture = () => {
    const qInp = container.querySelector<HTMLInputElement>('#fks-quick-input');
    const qKind = container.querySelector<HTMLSelectElement>('#fks-quick-kind');
    if (!qInp || !qInp.value.trim()) return;
    const kind = (qKind?.value || 'fleeting_note') as 'fleeting_note' | 'kanban_task' | 'anki_card';
    appendQuickCaptureToVault(qInp.value, kind);
    ctx.onToast(
      kind === 'fleeting_note'
        ? 'Captured into 00 Inbox / Fleeting!'
        : kind === 'kanban_task'
          ? 'Added task into active Relational Database!'
          : 'Created FSRS-6 flashcard in Research::Core Claims!'
    );
  };

  container.querySelector('#fks-quick-submit')?.addEventListener('click', submitQuickCapture);
  container.querySelector<HTMLInputElement>('#fks-quick-input')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      submitQuickCapture();
    }
  });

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
          if (!saveLocalJson(STORAGE_KEY, { ...state, ...parsed, version: 1 }, 'the restored Knowledge Suites snapshot')) return;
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

  if (state.activeSubSuite === 'obsidian') {
    renderObsidianSubSuite(subHost, state, ctx, rerender);
  } else if (state.activeSubSuite === 'notion') {
    renderNotionSubSuite(subHost, state, ctx, rerender);
  } else {
    renderAnkiSubSuite(subHost, state, ctx, rerender);
  }
}
