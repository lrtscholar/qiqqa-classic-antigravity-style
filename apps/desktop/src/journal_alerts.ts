// v1.0.0 Pre-Downloaded ABDC (A* & A) + Nature & Science Local Article Pool & Crossref Batch Sync
// Downloads latest papers from ABDC A*, ABDC A, Nature, and Science journals into a persistent
// local article pool (`st.localPool`), so EVERY filter (Rank Tier, Field, Venue, Keyword/Boolean,
// Year, Citations, Starred, Unread, Author Watchlist) selects instantaneously (< 1ms, 0 network calls)
// among already-downloaded articles & references!

import type { DocRecord } from './bridge';
import { escapeHtml } from './html_util';
import { FLAGSHIP_JOURNALS, type JournalRankTier, type JournalWorkItemDto } from './journal_catalog';
import { formatPoolAsMarkdownDigest } from './journal_pool_export';
import { loadJournalAlertsState } from './journal_pool_state';
import { wireJournalAlerts } from './journal_alerts_wiring';
import { renderJournalAlertsView } from './journal_alerts_view';

export interface JournalWatchCallbacks {
  docs: DocRecord[];
  ezProxyPrefix?: string;
  onAddWorkToLibrary: (work: JournalWorkItemDto) => void;
  onOpenExistingDoc: (docId: string) => void;
  onToast: (msg: string) => void;
  onBadgeChanged?: () => void;
}

/**
 * Renders the full dockable `'journals'` ABDC (A* & A) + Nature & Science Pre-Downloaded Local Pool!
 * Filtering is 100% synchronous and instantaneous (< 1ms, 0 network calls) over `st.localPool`.
 */
/** Mutable UI state for one Journal Alerts render: sync in progress and unsaved input drafts. */
export interface JournalAlertsUiState {
  syncingNow: boolean;
  draftAlertInput: string;
  draftAuthorWatch: string;
  dirSearch: string;
}

export function renderJournalAlertsTab(container: HTMLElement, cb: JournalWatchCallbacks) {
  const st = loadJournalAlertsState();
  const selectedBatchDois = new Set<string>();
  // Per-render UI state shared by the markup and the event wiring.
  const ui: JournalAlertsUiState = { syncingNow: false, draftAlertInput: '', draftAuthorWatch: '', dirSearch: '' };

  const rankBadgeStyle = (rank?: JournalRankTier): string => {
    if (rank === 'Nature/Science') {
      return 'background:#7c2d12;color:#ffffff;border:1px solid #431407;';
    }
    if (rank === 'ABDC A*') {
      return 'background:#1e3a8a;color:#ffffff;border:1px solid #172554;';
    }
    return 'background:#065f46;color:#ffffff;border:1px solid #064e3b;';
  };

  const renderDirectorySubView = (q: string): string => {
    const ql = q.trim().toLowerCase();
    const venues = FLAGSHIP_JOURNALS.filter(
      (j) =>
        !ql ||
        j.title.toLowerCase().includes(ql) ||
        j.shortTitle.toLowerCase().includes(ql) ||
        j.issn.toLowerCase().includes(ql) ||
        j.rank.toLowerCase().includes(ql)
    );
    return `
      <div style="flex:1;overflow-y:auto;padding:14px 18px;display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div>
            <h2 style="margin:0;font-size:15px;">Verified ABDC (A* &amp; A) + Nature &amp; Science Journal Directory (${venues.length})</h2>
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Click any journal to instantaneously filter its downloaded articles in the local pool.</div>
          </div>
          <input id="jw-dir-search" value="${escapeHtml(q)}" placeholder="Filter directory by title, acronym, ISSN, or A*/A..." style="width:280px;padding:5px 8px;font-size:12px;" />
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:8px;">
          ${venues
            .map((j) => {
              const count = st.localPool.filter((it) =>
                it.issns.some((x) => x.toUpperCase() === j.issn.toUpperCase())
              ).length;
              return `
                <div style="padding:10px 12px;background:var(--q-surface);border:1px solid var(--q-verydark);border-radius:5px;display:flex;flex-direction:column;gap:5px;">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
                    <strong style="font-size:12.5px;line-height:1.3;">${escapeHtml(j.title)}</strong>
                    <span style="${rankBadgeStyle(j.rank)}font-size:max(11px, calc(9.5px * var(--q-fs, 1)));padding:1px 6px;border-radius:3px;white-space:nowrap;">${escapeHtml(j.rank)}</span>
                  </div>
                  <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(j.publisher)} · ISSN <code>${escapeHtml(j.issn)}</code> · <strong>${count}</strong> in pool</div>
                  <div style="display:flex;gap:5px;margin-top:3px;">
                    <button class="aug-small-btn primary" data-jw-jump-venue="${j.issn}" data-jw-jump-field="${j.fieldId}">Filter Pool (${count})</button>
                  </div>
                </div>`;
            })
            .join('')}
        </div>
      </div>`;
  };

  const renderDigestSubView = (filtered: JournalWorkItemDto[]): string => {
    const md = formatPoolAsMarkdownDigest(filtered.slice(0, 25), `${st.rankFilter} · ${filtered.length} papers`);
    return `
      <div style="flex:1;overflow-y:auto;padding:14px 18px;display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div>
            <h2 style="margin:0;font-size:15px;">Weekly Literature Digest Generator (Top ${Math.min(25, filtered.length)} Filtered Papers)</h2>
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Ready to paste into Obsidian Vault, Notion Research Database, or Academic Writer Pro.</div>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="aug-small-btn primary" id="jw-copy-digest">📋 Copy Markdown Digest</button>
            <button class="aug-small-btn" id="jw-dl-digest">⬇ Download .md</button>
          </div>
        </div>
        <textarea readonly style="flex:1;min-height:360px;width:100%;padding:12px;font-family:monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.5;">${escapeHtml(md)}</textarea>
      </div>`;
  };

  const renderInstant = () => {
    const filtered = renderJournalAlertsView({ cb, container, rankBadgeStyle, renderDigestSubView, renderDirectorySubView, selectedBatchDois, st, ui });

    bindEvents(filtered);
  };

  const bindEvents = (filtered: JournalWorkItemDto[]) => {
    wireJournalAlerts({ cb, container, filtered, renderInstant, selectedBatchDois, st, ui });
  };

  // Render from the saved pool. The network is used only when the user presses Sync.
  renderInstant();
}

export * from './journal_catalog';
export * from './journal_pool_state';
export * from './journal_pool_filter';
export * from './journal_pool_sync';
export * from './journal_pool_export';
