// v1.0.0 Pre-Downloaded ABDC (A* & A) + Nature & Science Local Article Pool & Crossref Batch Sync
// Downloads latest papers from ABDC A*, ABDC A, Nature, and Science journals into a persistent
// local article pool (`st.localPool`), so EVERY filter (Rank Tier, Field, Venue, Keyword/Boolean,
// Year, Citations, Starred, Unread, Author Watchlist) selects instantaneously (< 1ms, 0 network calls)
// among already-downloaded articles & references!

import type { DocRecord } from './bridge';
import { icon } from './icons';
import { copyTextReporting } from './copy_text';
import { escapeHtml } from './html_util';
import {
  ABDC_2025_ANNOUNCEMENT_URL,
  ABDC_EDITION_NOTE,
  FLAGSHIP_JOURNALS,
  type JournalRankTier,
  type JournalWorkItemDto,
  type PoolRankFilter,
  type PoolSortMode,
  type PoolStatusFilter,
  RESEARCH_FIELDS,
  type ResearchFieldId,
  type SavedJournalAlert,
} from './journal_catalog';
import {
  downloadTextFile,
  formatPoolAsBibtex,
  formatPoolAsCsv,
  formatPoolAsRis,
} from './journal_pool_export';
import { filterDownloadedPoolSync } from './journal_pool_filter';
import { enrichPoolItem, loadJournalAlertsState, saveJournalAlertsState } from './journal_pool_state';
import {
  describePoolSyncFailure,
  describePoolSyncSuccess,
  searchCrossrefJournalByTitle,
  syncAbdcAndNaturePoolInBackground,
} from './journal_pool_sync';
import { formatWeeklyDigestMarkdown, watchlistNewCounts, weeklyDigest } from './journal_radar';
import { enhanceJournalStream, visitBoundary } from './journal_triage';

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
export function renderJournalAlertsTab(container: HTMLElement, cb: JournalWatchCallbacks) {
  const st = loadJournalAlertsState();
  const selectedBatchDois = new Set<string>();
  let syncingNow = false;
  let draftAlertInput = '';
  let draftAuthorWatch = '';
  let dirSearch = '';

  const rankBadgeStyle = (rank?: JournalRankTier): string => {
    if (rank === 'Nature/Science') {
      return 'background:#7c2d12;color:#ffffff;border:1px solid #431407;';
    }
    if (rank === 'ABDC A*') {
      return 'background:#1e3a8a;color:#ffffff;border:1px solid #172554;';
    }
    return 'background:#065f46;color:#ffffff;border:1px solid #064e3b;';
  };

  const renderInstant = () => {
    const filtered = filterDownloadedPoolSync(st, cb.docs);
    const readSet = new Set(st.readDois.map((d) => d.toLowerCase()));
    const starSet = new Set(st.starredDois.map((d) => d.toLowerCase()));
    const watchedLower = st.watchedAuthors.map((w) => w.toLowerCase());

    const totalPool = st.localPool.length;
    const countNatSci = st.localPool.filter((x) => enrichPoolItem(x).rank === 'Nature/Science').length;
    const countAStar = st.localPool.filter((x) => enrichPoolItem(x).rank === 'ABDC A*').length;
    const countA = st.localPool.filter((x) => enrichPoolItem(x).rank === 'ABDC A').length;

    const fieldJournals =
      st.activeFieldId !== 'ALL_FIELDS' && st.activeFieldId !== 'saved_alerts'
        ? FLAGSHIP_JOURNALS.filter((j) => j.fieldId === st.activeFieldId)
        : [];

    const syncLabel =
      st.lastSyncSource === 'rust-live'
        ? `● Local Pool Synced via Rust (${totalPool} downloaded)`
        : st.lastSyncSource === 'crossref-live'
          ? `● Local Pool Synced via Crossref (${totalPool} downloaded)`
          : totalPool > 0
            ? `● Local Pool Ready (${totalPool} downloaded articles · offline filter)`
            : '○ Local pool empty: press Sync to download the latest articles from Crossref';

    container.innerHTML = `
      <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;background:var(--q-verylight);">
        <!-- Top Command Strip -->
        <div class="aug-toolbar-tray" style="justify-content:space-between;gap:8px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-weight:700;font-size:13px;display:inline-flex;align-items:center;gap:6px;">
              ${icon('journal', 17)} ABDC (A* &amp; A) + Nature &amp; Science Local Article Pool
            </span>
            <span class="q-semantic-pill jw-pool-status" id="jw-pool-status-badge" title="${escapeHtml(syncLabel)}" style="background:var(--q-light);color:var(--q-text);font-weight:700;">${syncLabel}</span>
            <div style="display:inline-flex;gap:3px;">
              <button class="aug-small-btn ${st.subView === 'stream' ? 'primary' : ''}" data-jw-subview="stream">📄 Article Pool (${filtered.length}/${totalPool})</button>
              <button class="aug-small-btn ${st.subView === 'directory' ? 'primary' : ''}" data-jw-subview="directory">🏛 ABDC &amp; Nature/Science Directory (${FLAGSHIP_JOURNALS.length})</button>
              <button class="aug-small-btn ${st.subView === 'digest' ? 'primary' : ''}" data-jw-subview="digest">📝 Weekly Digest</button>
            </div>
          </div>

          <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
            ${
              selectedBatchDois.size > 0
                ? `<button class="aug-small-btn primary" id="jw-batch-import">+ Import Selected (${selectedBatchDois.size}) to Library</button>`
                : ''
            }
            <button class="aug-small-btn" id="jw-export-bib" title="Export current filtered pool to BibTeX (.bib)">⬇ .bib</button>
            <button class="aug-small-btn" id="jw-export-ris" title="Export current filtered pool to RIS (.ris)">⬇ .ris</button>
            <button class="aug-small-btn" id="jw-export-csv" title="Export current filtered pool to CSV (.csv)">⬇ .csv</button>
            <button class="aug-small-btn" id="jw-mark-all-read">✓ Mark Filtered Read</button>
            <button class="aug-small-btn primary" id="jw-sync-pool" title="Download latest Crossref batch from ABDC A*, ABDC A, Nature &amp; Science into local pool">
              ${syncingNow ? '↻ Syncing Crossref Pool…' : '↻ Sync Latest Crossref Batch'}
            </button>
          </div>
        </div>
        <p class="jw-edition-note" style="margin:4px 0 0;padding:0 16px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(ABDC_EDITION_NOTE)} <a class="q-hyperlink" href="${ABDC_2025_ANNOUNCEMENT_URL}" target="_blank" rel="noopener noreferrer" style="color:var(--q-link);">ABDC 2025 review report (PDF) ↗</a></p>

        <!-- Instant Local Filter Bar (Selects strictly among already-downloaded articles in < 1ms!) -->
        <div style="padding:7px 12px;background:var(--q-surface);border-bottom:1px solid var(--q-verydark);display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <div style="display:inline-flex;align-items:center;gap:4px;" role="group" aria-label="Journal Tier Filter">
            <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);">Tier:</span>
            ${(
              [
                ['ALL', `All Downloaded (${totalPool})`],
                ['Nature/Science', `Nature & Science (${countNatSci})`],
                ['ABDC A*', `ABDC A* (${countAStar})`],
                ['ABDC A', `ABDC A (${countA})`],
              ] as const
            )
              .map(
                ([rk, lbl]) =>
                  `<button class="aug-small-btn ${st.rankFilter === rk ? 'primary' : ''}" data-jw-rank="${rk}">${escapeHtml(lbl)}</button>`
              )
              .join('')}
          </div>

          <input
            id="jw-instant-search" aria-label="Filter saved articles"
            type="search"
            value="${escapeHtml(st.searchQuery)}"
            placeholder="Instant local filter: title, author, abstract, DOI, -exclude, OR..."
            style="flex:1;min-width:210px;padding:4px 8px;border:1px solid var(--q-veryverydark);border-radius:4px;font-size:12px;background:var(--q-verylight);color:var(--q-text);"
          />

          <select id="jw-status-filter" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));background:var(--q-surface);color:var(--q-text);">
            <option value="all" ${st.statusFilter === 'all' ? 'selected' : ''}>Status: All Pool</option>
            <option value="unread" ${st.statusFilter === 'unread' ? 'selected' : ''}>Unread Only</option>
            <option value="starred" ${st.statusFilter === 'starred' ? 'selected' : ''}>★ Starred (${st.starredDois.length})</option>
            <option value="in_library" ${st.statusFilter === 'in_library' ? 'selected' : ''}>✓ Already in Library</option>
            <option value="watched_authors" ${st.statusFilter === 'watched_authors' ? 'selected' : ''}>👁 Watched Authors (${st.watchedAuthors.length})</option>
          </select>

          <select id="jw-year-filter" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));background:var(--q-surface);color:var(--q-text);">
            <option value="0" ${st.yearMinFilter === 0 ? 'selected' : ''}>Year: All</option>
            <option value="2026" ${st.yearMinFilter === 2026 ? 'selected' : ''}>2026 Only</option>
            <option value="2025" ${st.yearMinFilter === 2025 ? 'selected' : ''}>2025–2026</option>
          </select>

          <select id="jw-cite-filter" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));background:var(--q-surface);color:var(--q-text);">
            <option value="0" ${st.minCitationsFilter === 0 ? 'selected' : ''}>Citations: Any</option>
            <option value="25" ${st.minCitationsFilter === 25 ? 'selected' : ''}>25+ Citations</option>
            <option value="60" ${st.minCitationsFilter === 60 ? 'selected' : ''}>60+ Citations</option>
            <option value="100" ${st.minCitationsFilter === 100 ? 'selected' : ''}>100+ Citations</option>
          </select>

          <select id="jw-sort" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));background:var(--q-surface);color:var(--q-text);">
            <option value="published" ${st.sortBy === 'published' ? 'selected' : ''}>Sort: Newest</option>
            <option value="is-referenced-by-count" ${st.sortBy === 'is-referenced-by-count' ? 'selected' : ''}>Sort: Most Cited</option>
            <option value="rank" ${st.sortBy === 'rank' ? 'selected' : ''}>Sort: Tier (Nature/Sci → A* → A)</option>
            <option value="relevance" ${st.sortBy === 'relevance' ? 'selected' : ''}>Sort: Library Relevance</option>
          </select>

          ${
            st.rankFilter !== 'ALL' ||
            st.activeFieldId !== 'ALL_FIELDS' ||
            st.selectedJournalIssn ||
            st.searchQuery ||
            st.statusFilter !== 'all' ||
            st.yearMinFilter > 0 ||
            st.minCitationsFilter > 0
              ? `<button class="aug-small-btn" id="jw-reset-filters" title="Reset all local pool filters">↺ Clear Filters</button>`
              : ''
          }
        </div>

        <!-- Main Body: Left ABDC Field & Author Watch Rail + Right Instant View -->
        <div style="flex:1;min-height:0;display:flex;overflow:hidden;">
          <div style="width:clamp(272px, 16vw, 340px);border-right:1px solid var(--q-veryverydark);background:var(--q-base);padding:10px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;flex-shrink:0;">
            <div>
              <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;text-transform:uppercase;color:var(--q-muted);margin-bottom:5px;">ABDC Fields &amp; Nature/Science</div>
              <div style="display:flex;flex-direction:column;gap:3px;">
                <button
                  class="explorer-item ${st.activeFieldId === 'ALL_FIELDS' ? 'selected' : ''}"
                  data-jw-field="ALL_FIELDS"
                  style="padding:5px 7px;border-radius:4px;display:flex;justify-content:space-between;align-items:center;"
                >
                  <span style="font-weight:${st.activeFieldId === 'ALL_FIELDS' ? '700' : '600'};">All 10 Fields (Full Pool)</span>
                  <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));opacity:0.8;">${totalPool}</span>
                </button>
                ${RESEARCH_FIELDS.map((f) => {
                  const isSub = st.subscribedFieldIds.includes(f.id);
                  const isAct = st.activeFieldId === f.id;
                  const fCount = st.localPool.filter(
                    (it) => enrichPoolItem(it).fieldId === f.id
                  ).length;
                  return `
                    <div style="display:flex;align-items:center;gap:3px;">
                      <button
                        class="explorer-item ${isAct ? 'selected' : ''}"
                        data-jw-field="${f.id}"
                        style="flex:1;padding:4px 7px;border-radius:4px;display:flex;justify-content:space-between;align-items:center;min-width:0;"
                        title="${escapeHtml(f.label)} — ${escapeHtml(f.description)}"
                      >
                        <span style="font-weight:${isAct ? '700' : '500'};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(f.shortLabel)}</span>
                        <span style="font-size:max(11px, calc(10px * var(--q-fs, 1)));opacity:0.75;margin-left:4px;">${fCount}</span>
                      </button>
                      <button
                        class="aug-small-btn"
                        data-jw-sub="${f.id}"
                        aria-pressed="${isSub ? 'true' : 'false'}"
                        aria-label="Pin field to Home"
                        style="color:${isSub ? '#d97706' : 'var(--q-muted)'};padding:2px 5px;"
                        title="${isSub ? 'Pinned to Home Dashboard' : 'Pin field to Home Dashboard'}"
                      >${isSub ? '★' : '☆'}</button>
                    </div>`;
                }).join('')}
              </div>
            </div>

            <!-- Author Watchlist -->
            <div style="padding:8px;background:var(--q-surface);border:1px solid var(--q-verydark);border-radius:5px;display:flex;flex-direction:column;gap:5px;">
              <div style="font-weight:700;font-size:max(11px, calc(11px * var(--q-fs, 1)));">👁 Author Watchlist (${st.watchedAuthors.length})</div>
              <div style="display:flex;flex-wrap:wrap;gap:4px;">
                ${st.watchedAuthors
                  .map(
                    (au) =>
                      `<span style="display:inline-flex;align-items:center;gap:3px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));padding:1px 6px;border-radius:10px;background:var(--q-light);border:1px solid var(--q-verydark);">
                        <button data-jw-filter-author="${escapeHtml(au)}" style="border:none;background:none;color:var(--q-text);cursor:pointer;padding:0;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:600;">${escapeHtml(au)}</button>
                        <button data-jw-del-author="${escapeHtml(au)}" class="jw-del-author" style="border:none;background:none;color:var(--q-muted);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;min-width:24px;min-height:24px;padding:0 4px;font-size:max(12px, calc(12px * var(--q-fs, 1)));" aria-label="Remove author ${escapeHtml(au)}" title="Remove author ${escapeHtml(au)}">✕</button>
                      </span>`
                  )
                  .join('')}
              </div>
              <div style="display:flex;gap:4px;">
                <input id="jw-author-input" value="${escapeHtml(draftAuthorWatch)}" placeholder="Add surname (e.g. Teece)..." aria-label="Author surname to watch" style="flex:1;min-width:0;padding:3px 6px;font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
                <button class="aug-small-btn" id="jw-add-author" aria-label="Add author to watchlist" title="Add author to watchlist">+</button>
              </div>
            </div>

            <!-- Saved Filter Presets -->
            <div>
              <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;text-transform:uppercase;color:var(--q-muted);margin-bottom:5px;">Saved Pool Filters (${st.savedAlerts.length})</div>
              <div style="display:flex;flex-direction:column;gap:3px;margin-bottom:7px;">
                ${st.savedAlerts
                  .map(
                    (al) => `
                  <div style="display:flex;align-items:center;gap:3px;min-width:0;">
                    <button
                      class="explorer-item ${st.activeFieldId === 'saved_alerts' && st.activeAlertId === al.id ? 'selected' : ''}"
                      data-jw-alert="${escapeHtml(al.id)}"
                      style="flex:1;min-width:0;overflow:hidden;padding:4px 6px;border-radius:4px;text-align:left;"
                    >
                      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(al.label)}">🔖 ${escapeHtml(al.label)}</span>
                    </button>
                    <button aria-label="Remove saved filter" class="aug-small-btn" data-jw-del-alert="${escapeHtml(al.id)}" title="Remove saved filter" style="flex-shrink:0;padding:1px 5px;">✕</button>
                  </div>`
                  )
                  .join('')}
              </div>
              <div style="padding:8px;background:var(--q-surface);border:1px solid var(--q-verydark);border-radius:5px;display:flex;flex-direction:column;gap:5px;">
                <div style="font-weight:700;font-size:max(11px, calc(11px * var(--q-fs, 1)));">+ Save Filter or Custom ISSN</div>
                <input id="jw-new-input" value="${escapeHtml(draftAlertInput)}" placeholder="Topic or ISSN (0001-4273)..." aria-label="Topic or ISSN to watch" style="padding:4px 6px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" />
                <button class="aug-small-btn primary" id="jw-add-alert">+ Save Filter Preset</button>
              </div>
              ${
                st.dismissedDois.length > 0
                  ? `<button class="aug-small-btn" id="jw-restore-dismissed" style="width:100%;margin-top:6px;">↺ Restore ${st.dismissedDois.length} Hidden Articles</button>`
                  : ''
              }
            </div>
          </div>

          <!-- Right Viewport -->
          <div style="flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden;">
            ${
              st.subView === 'directory'
                ? renderDirectorySubView(dirSearch)
                : st.subView === 'digest'
                  ? renderDigestSubView(filtered)
                  : `
              ${
                fieldJournals.length > 0
                  ? `<div style="padding:7px 14px;background:var(--q-surface);border-bottom:1px solid var(--q-verydark);display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                      <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);">Field Venues:</span>
                      <button class="aug-small-btn ${!st.selectedJournalIssn ? 'primary' : ''}" data-jw-issn="">All (${fieldJournals.length})</button>
                      ${fieldJournals
                        .map(
                          (j) =>
                            `<button class="aug-small-btn ${st.selectedJournalIssn === j.issn ? 'primary' : ''}" data-jw-issn="${j.issn}" title="${escapeHtml(j.title)} (${j.rank} · ISSN ${j.issn})">${escapeHtml(j.shortTitle)} <span style="font-size:max(11px, calc(9.5px * var(--q-fs, 1)));opacity:0.8;">[${j.rank === 'Nature/Science' ? 'N/S' : j.rank.replace('ABDC ', '')}]</span></button>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }

              <div id="jw-pool-results-list" style="flex:1;overflow-y:auto;padding:12px 16px;display:flex;flex-direction:column;gap:9px;">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
                  <div style="display:flex;align-items:center;gap:8px;">
                    <label style="display:inline-flex;align-items:center;gap:5px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));cursor:pointer;">
                      <input type="checkbox" id="jw-select-all-vis" ${
                        filtered.length > 0 && filtered.every((it) => selectedBatchDois.has(it.doi))
                          ? 'checked'
                          : ''
                      } />
                      <span>Select All Visible</span>
                    </label>
                    <strong style="font-size:13.5px;">Showing ${filtered.length} of ${totalPool} Downloaded Articles</strong>
                  </div>
                  <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">Filters run on your saved copy, offline</span>
                </div>

                ${
                  filtered.length === 0
                    ? `<div style="padding:clamp(28px, 6vh, 72px) 28px;text-align:center;color:var(--q-text);background:var(--q-surface);border:1px dashed var(--q-verydark);border-radius:6px;font-size:max(13px, calc(14px * var(--q-fs, 1)));line-height:1.55;max-width:760px;margin:clamp(12px, 8vh, 120px) auto 0;">
                        ${
                          totalPool === 0
                            ? `<div style="font-weight:700;font-size:1.15em;margin-bottom:6px;">No articles downloaded yet</div>
                               <div style="color:var(--q-muted);margin-bottom:14px;">Sync once while online to download the latest Crossref records for these journals. After that, every filter here runs offline on your saved copy.</div>
                               <button class="aug-small-btn primary" id="jw-empty-sync" style="font-size:inherit;padding:6px 14px;">${syncingNow ? '↻ Syncing…' : '↻ Sync now'}</button>`
                            : `No downloaded articles match your current filter combination. Click <strong>↺ Clear Filters</strong> to view all ${totalPool} downloaded ABDC A*/A &amp; Nature/Science articles.`
                        }
                      </div>`
                    : filtered
                        .map((rawIt) => {
                          const it = enrichPoolItem(rawIt);
                          const doiLower = it.doi.toLowerCase();
                          const existingDoc = cb.docs.find(
                            (d) => d.doi && d.doi.toLowerCase() === doiLower
                          );
                          const isUnread = !existingDoc && !readSet.has(doiLower);
                          const isStarred = starSet.has(doiLower);
                          const isWatched = watchedLower.some((w) =>
                            it.authors_display.toLowerCase().includes(w)
                          );
                          const isChecked = selectedBatchDois.has(it.doi);
                          return `
                            <div class="q-journal-article-card ${isUnread ? 'unread' : ''}" data-jw-card-doi="${escapeHtml(it.doi)}" style="padding:11px 14px;background:var(--q-surface);border:1px solid var(--q-verydark);border-left:4px solid ${existingDoc ? 'var(--accent-success, #16a34a)' : isUnread ? 'var(--q-link)' : 'var(--q-verydark)'};border-radius:5px;">
                              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
                                <div style="display:flex;align-items:flex-start;gap:8px;min-width:0;">
                                  <input type="checkbox" data-jw-chk="${escapeHtml(it.doi)}" ${isChecked ? 'checked' : ''} style="margin-top:3px;" title="Select for batch import" />
                                  <div style="font-weight:700;font-size:13.5px;line-height:1.35;color:var(--q-text);">
                                    <span style="${rankBadgeStyle(it.rank)}font-size:max(11px, calc(9.5px * var(--q-fs, 1)));padding:1px 6px;border-radius:3px;margin-right:5px;vertical-align:middle;display:inline-block;">${escapeHtml(it.rank ?? 'ABDC A*')}</span>
                                    ${isUnread ? `<span style="background:var(--q-link);color:var(--q-on-link, #ffffff);font-size:max(11px, calc(9.5px * var(--q-fs, 1)));padding:1px 5px;border-radius:3px;margin-right:5px;vertical-align:middle;">NEW</span>` : ''}
                                    ${isWatched ? `<span style="background:#fef3c7;color:#92400e;border:1px solid #f59e0b;font-size:max(11px, calc(9.5px * var(--q-fs, 1)));padding:1px 5px;border-radius:3px;margin-right:5px;vertical-align:middle;">👁 Watched Author</span>` : ''}
                                    ${escapeHtml(it.title)}
                                  </div>
                                </div>
                                <div style="display:inline-flex;align-items:center;gap:5px;flex-shrink:0;">
                                  <button class="aug-small-btn" data-jw-star="${escapeHtml(it.doi)}" aria-pressed="${isStarred ? 'true' : 'false'}" aria-label="Star in local pool" title="Star / Bookmark in local pool" style="color:${isStarred ? 'var(--q-star)' : 'var(--q-muted)'};padding:1px 6px;">${isStarred ? '★' : '☆'}</button>
                                  <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);white-space:nowrap;">${escapeHtml(it.published_date || String(it.year ?? ''))}</span>
                                </div>
                              </div>
                              <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);margin-top:4px;padding-left:22px;">
                                ${escapeHtml(it.authors_display)} · <strong style="color:var(--q-text);font-style:italic;">${escapeHtml(it.venue || 'Journal Article')}</strong>
                                · <span title="Crossref citation count">Cited by <strong>${it.cited_by_count}</strong></span>
                              </div>
                              ${
                                it.abstract_text
                                  ? `<div style="font-size:12px;line-height:1.48;margin-top:6px;padding-left:22px;color:var(--q-text);">${escapeHtml(it.abstract_text.slice(0, 360))}${it.abstract_text.length > 360 ? '…' : ''}</div>`
                                  : ''
                              }
                              <div style="display:flex;align-items:center;gap:6px;margin-top:8px;padding-left:22px;flex-wrap:wrap;">
                                ${
                                  existingDoc
                                    ? `<button class="aug-small-btn" data-jw-open-doc="${escapeHtml(existingDoc.id)}" style="border-color:var(--accent-success, #16a34a);color:var(--accent-success, #16a34a);font-weight:700;">✓ In Library (@${escapeHtml(existingDoc.citekey)}) — Open</button>`
                                    : `<button class="aug-small-btn primary" data-jw-grab="${escapeHtml(it.doi)}">+ Add to Library (@${escapeHtml(it.citekey)})</button>`
                                }
                                <button class="aug-small-btn" data-jw-copy-bib="${escapeHtml(it.doi)}" title="Copy BibTeX entry">📋 BibTeX</button>
                                <button class="aug-small-btn" data-jw-doi="${escapeHtml(it.doi)}">Open DOI ↗</button>
                                <button class="aug-small-btn" data-jw-dismiss="${escapeHtml(it.doi)}" title="Hide from pool" style="margin-left:auto;opacity:0.75;">⊘ Hide</button>
                              </div>
                            </div>`;
                        })
                        .join('')
                }
              </div>`
            }
          </div>
        </div>
      </div>
    `;

    bindEvents(filtered);
    if (st.subView === 'stream') {
      const since = visitBoundary();
      enhanceJournalStream(container, {
        items: st.localPool,
        st,
        watchlistNew: watchlistNewCounts(
          st,
          (id) => filterDownloadedPoolSync({ ...st, activeAlertId: id }, cb.docs, { fieldId: 'saved_alerts' }),
          since
        ),
      });
    }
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

  const renderDigestSubView = (_filtered: JournalWorkItemDto[]): string => {
    const d = weeklyDigest(st.localPool);
    const md = formatWeeklyDigestMarkdown(d);
    const total = d.published.length + d.added.length;
    return `
      <div style="flex:1;overflow-y:auto;padding:14px 18px;display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div>
            <h2 style="margin:0;font-size:15px;">Weekly digest, ${escapeHtml(d.fromYmd)} to ${escapeHtml(d.toYmd)}</h2>
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">${total ? `${d.published.length} published this week and ${d.added.length} more that reached your pool this week, grouped by journal.` : 'Nothing was published or added in the last 7 days. Press Sync to fetch new articles.'}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="aug-small-btn primary" id="jw-copy-digest" ${total ? '' : 'disabled'}>📋 Copy Markdown</button>
            <button class="aug-small-btn" id="jw-dl-digest" ${total ? '' : 'disabled'}>⬇ Download .md</button>
            <button class="aug-small-btn" id="jw-dl-digest-bib" ${total ? '' : 'disabled'}>⬇ Download .bib</button>
          </div>
        </div>
        <textarea readonly aria-label="Weekly digest in Markdown" style="flex:1;min-height:360px;width:100%;padding:12px;font-family:monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.5;">${escapeHtml(md)}</textarea>
      </div>`;
  };

  const bindEvents = (filtered: JournalWorkItemDto[]) => {
    // Subviews
    container.querySelectorAll<HTMLButtonElement>('[data-jw-subview]').forEach((b) =>
      b.addEventListener('click', () => {
        st.subView = b.dataset.jwSubview as 'stream' | 'directory' | 'digest';
        saveJournalAlertsState(st);
        renderInstant();
      })
    );

    // Tier Rank pills (0ms local pool selection!)
    container.querySelectorAll<HTMLButtonElement>('[data-jw-rank]').forEach((b) =>
      b.addEventListener('click', () => {
        st.rankFilter = b.dataset.jwRank as PoolRankFilter;
        st.subView = 'stream';
        saveJournalAlertsState(st);
        renderInstant();
      })
    );

    // Search box (live instant in-memory filtering while preserving cursor focus!)
    const searchEl = container.querySelector<HTMLInputElement>('#jw-instant-search');
    searchEl?.addEventListener('input', () => {
      const pos = searchEl.selectionStart ?? searchEl.value.length;
      st.searchQuery = searchEl.value;
      saveJournalAlertsState(st);
      renderInstant();
      const nextEl = container.querySelector<HTMLInputElement>('#jw-instant-search');
      if (nextEl) {
        nextEl.focus();
        nextEl.setSelectionRange(pos, pos);
      }
    });

    container.querySelector<HTMLSelectElement>('#jw-status-filter')?.addEventListener('change', (e) => {
      st.statusFilter = (e.target as HTMLSelectElement).value as PoolStatusFilter;
      saveJournalAlertsState(st);
      renderInstant();
    });
    container.querySelector<HTMLSelectElement>('#jw-year-filter')?.addEventListener('change', (e) => {
      st.yearMinFilter = Number((e.target as HTMLSelectElement).value) || 0;
      saveJournalAlertsState(st);
      renderInstant();
    });
    container.querySelector<HTMLSelectElement>('#jw-cite-filter')?.addEventListener('change', (e) => {
      st.minCitationsFilter = Number((e.target as HTMLSelectElement).value) || 0;
      saveJournalAlertsState(st);
      renderInstant();
    });
    container.querySelector<HTMLSelectElement>('#jw-sort')?.addEventListener('change', (e) => {
      st.sortBy = (e.target as HTMLSelectElement).value as PoolSortMode;
      saveJournalAlertsState(st);
      renderInstant();
    });
    container.querySelector('#jw-reset-filters')?.addEventListener('click', () => {
      st.rankFilter = 'ALL';
      st.activeFieldId = 'ALL_FIELDS';
      st.selectedJournalIssn = '';
      st.searchQuery = '';
      st.statusFilter = 'all';
      st.yearMinFilter = 0;
      st.minCitationsFilter = 0;
      saveJournalAlertsState(st);
      renderInstant();
    });

    // Field & Venue filters (0ms local pool selection!)
    container.querySelectorAll<HTMLButtonElement>('[data-jw-field]').forEach((b) =>
      b.addEventListener('click', () => {
        st.activeFieldId = b.dataset.jwField as ResearchFieldId | 'ALL_FIELDS';
        st.selectedJournalIssn = '';
        st.subView = 'stream';
        saveJournalAlertsState(st);
        renderInstant();
      })
    );
    container.querySelectorAll<HTMLButtonElement>('[data-jw-issn]').forEach((b) =>
      b.addEventListener('click', () => {
        st.selectedJournalIssn = b.dataset.jwIssn ?? '';
        saveJournalAlertsState(st);
        renderInstant();
      })
    );
    container.querySelectorAll<HTMLButtonElement>('[data-jw-jump-venue]').forEach((b) =>
      b.addEventListener('click', () => {
        st.activeFieldId = b.dataset.jwJumpField as ResearchFieldId;
        st.selectedJournalIssn = b.dataset.jwJumpVenue ?? '';
        st.subView = 'stream';
        saveJournalAlertsState(st);
        renderInstant();
      })
    );

    const dirSearchEl = container.querySelector<HTMLInputElement>('#jw-dir-search');
    dirSearchEl?.addEventListener('input', () => {
      const pos = dirSearchEl.selectionStart ?? dirSearchEl.value.length;
      dirSearch = dirSearchEl.value;
      renderInstant();
      const nextDir = container.querySelector<HTMLInputElement>('#jw-dir-search');
      if (nextDir) {
        nextDir.focus();
        nextDir.setSelectionRange(pos, pos);
      }
    });

    // Subscribe stars
    container.querySelectorAll<HTMLButtonElement>('[data-jw-sub]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const fid = b.dataset.jwSub as ResearchFieldId;
        if (st.subscribedFieldIds.includes(fid)) {
          if (st.subscribedFieldIds.length > 1) {
            st.subscribedFieldIds = st.subscribedFieldIds.filter((x) => x !== fid);
          }
        } else {
          st.subscribedFieldIds.push(fid);
        }
        saveJournalAlertsState(st);
        cb.onBadgeChanged?.();
        renderInstant();
      })
    );

    // Author Watchlist
    const authIn = container.querySelector<HTMLInputElement>('#jw-author-input');
    authIn?.addEventListener('input', () => {
      draftAuthorWatch = authIn.value;
    });
    const addWatchedAuthor = () => {
      const v = (authIn?.value ?? draftAuthorWatch).trim();
      if (!v) return;
      if (!st.watchedAuthors.some((x) => x.toLowerCase() === v.toLowerCase())) {
        st.watchedAuthors.push(v);
      }
      draftAuthorWatch = '';
      saveJournalAlertsState(st);
      renderInstant();
    };
    container.querySelector('#jw-add-author')?.addEventListener('click', addWatchedAuthor);
    authIn?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') addWatchedAuthor();
    });
    container.querySelectorAll<HTMLButtonElement>('[data-jw-filter-author]').forEach((b) =>
      b.addEventListener('click', () => {
        st.searchQuery = b.dataset.jwFilterAuthor ?? '';
        st.subView = 'stream';
        saveJournalAlertsState(st);
        renderInstant();
      })
    );
    container.querySelectorAll<HTMLButtonElement>('[data-jw-del-author]').forEach((b) =>
      b.addEventListener('click', () => {
        const target = b.dataset.jwDelAuthor!;
        st.watchedAuthors = st.watchedAuthors.filter((x) => x !== target);
        saveJournalAlertsState(st);
        renderInstant();
      })
    );

    // Saved Filter Presets
    container.querySelectorAll<HTMLButtonElement>('[data-jw-alert]').forEach((b) =>
      b.addEventListener('click', () => {
        st.activeFieldId = 'saved_alerts';
        st.activeAlertId = b.dataset.jwAlert!;
        st.subView = 'stream';
        saveJournalAlertsState(st);
        renderInstant();
      })
    );
    container.querySelectorAll<HTMLButtonElement>('[data-jw-del-alert]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = b.dataset.jwDelAlert!;
        st.savedAlerts = st.savedAlerts.filter((a) => a.id !== id);
        if (st.activeFieldId === 'saved_alerts' && st.savedAlerts.length === 0) {
          st.activeFieldId = 'ALL_FIELDS';
        }
        saveJournalAlertsState(st);
        renderInstant();
      })
    );
    const newInputEl = container.querySelector<HTMLInputElement>('#jw-new-input');
    newInputEl?.addEventListener('input', () => {
      draftAlertInput = newInputEl.value;
    });
    const saveNewPreset = async () => {
      const raw = (newInputEl?.value ?? draftAlertInput).trim();
      if (!raw) return;
      draftAlertInput = '';
      const isIssn = /^\d{4}-\d{3}[\dXx]$/.test(raw);
      let newAlert: SavedJournalAlert;
      if (isIssn) {
        newAlert = {
          id: `al-${Date.now()}`,
          label: `ISSN ${raw.toUpperCase()}`,
          kind: 'journal',
          issns: [raw.toUpperCase()],
          createdAtMs: Date.now(),
        };
      } else {
        const hit = await searchCrossrefJournalByTitle(raw);
        newAlert = hit
          ? {
              id: `al-${Date.now()}`,
              label: `${hit.title} (${hit.issn})`,
              kind: 'journal',
              issns: [hit.issn],
              createdAtMs: Date.now(),
            }
          : {
              id: `al-${Date.now()}`,
              label: `Filter: ${raw}`,
              kind: 'keyword',
              issns: [],
              query: raw,
              createdAtMs: Date.now(),
            };
      }
      st.savedAlerts.unshift(newAlert);
      st.activeFieldId = 'saved_alerts';
      st.activeAlertId = newAlert.id;
      saveJournalAlertsState(st);
      cb.onToast(`Saved pool filter preset "${newAlert.label}"`);
      renderInstant();
    };
    container.querySelector('#jw-add-alert')?.addEventListener('click', () => void saveNewPreset());
    newInputEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void saveNewPreset();
    });

    container.querySelector('#jw-restore-dismissed')?.addEventListener('click', () => {
      st.dismissedDois = [];
      saveJournalAlertsState(st);
      renderInstant();
    });

    // Explicit Crossref Batch Sync button (the ONLY place network calls run when user requests fresh sync!)
    container.querySelector('#jw-empty-sync')?.addEventListener('click', () => {
      container.querySelector<HTMLButtonElement>('#jw-sync-pool')?.click();
    });
    container.querySelector('#jw-sync-pool')?.addEventListener('click', async () => {
      if (syncingNow) return;
      syncingNow = true;
      renderInstant();
      const targetIssns =
        st.selectedJournalIssn
          ? [st.selectedJournalIssn]
          : st.activeFieldId !== 'ALL_FIELDS' && st.activeFieldId !== 'saved_alerts'
            ? FLAGSHIP_JOURNALS.filter((j) => j.fieldId === st.activeFieldId).map((j) => j.issn)
            : undefined;
      const res = await syncAbdcAndNaturePoolInBackground(st, { force: true, targetIssns });
      syncingNow = false;
      cb.onBadgeChanged?.();
      cb.onToast(
        res.failed ? describePoolSyncFailure(res) : describePoolSyncSuccess(res)
      );
      if (container.isConnected) renderInstant();
    });

    // Batch selection & import
    container.querySelector<HTMLInputElement>('#jw-select-all-vis')?.addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      for (const it of filtered) {
        if (checked) selectedBatchDois.add(it.doi);
        else selectedBatchDois.delete(it.doi);
      }
      renderInstant();
    });
    container.querySelectorAll<HTMLInputElement>('[data-jw-chk]').forEach((chk) =>
      chk.addEventListener('change', () => {
        const doi = chk.dataset.jwChk!;
        if (chk.checked) selectedBatchDois.add(doi);
        else selectedBatchDois.delete(doi);
        renderInstant();
      })
    );
    container.querySelector('#jw-batch-import')?.addEventListener('click', () => {
      let imported = 0;
      for (const doi of Array.from(selectedBatchDois)) {
        const work = st.localPool.find((x) => x.doi === doi);
        if (work) {
          cb.onAddWorkToLibrary(work);
          if (!st.readDois.includes(doi.toLowerCase())) st.readDois.push(doi.toLowerCase());
          imported++;
        }
      }
      selectedBatchDois.clear();
      saveJournalAlertsState(st);
      cb.onBadgeChanged?.();
      cb.onToast(`Imported ${imported} selected ABDC / Nature / Science papers into Library`);
      renderInstant();
    });

    // Exports & Digest
    container.querySelector('#jw-export-bib')?.addEventListener('click', () => {
      downloadTextFile('abdc_nature_science_pool.bib', formatPoolAsBibtex(filtered), 'application/x-bibtex');
      cb.onToast(`Exported ${filtered.length} filtered references to BibTeX (.bib)`);
    });
    container.querySelector('#jw-export-ris')?.addEventListener('click', () => {
      downloadTextFile('abdc_nature_science_pool.ris', formatPoolAsRis(filtered), 'application/x-research-info-systems');
      cb.onToast(`Exported ${filtered.length} filtered references to RIS (.ris)`);
    });
    container.querySelector('#jw-export-csv')?.addEventListener('click', () => {
      downloadTextFile('abdc_nature_science_pool.csv', formatPoolAsCsv(filtered), 'text/csv;charset=utf-8');
      cb.onToast(`Exported ${filtered.length} filtered references to CSV (.csv)`);
    });
    container.querySelector('#jw-copy-digest')?.addEventListener('click', () => {
      const md = formatWeeklyDigestMarkdown(weeklyDigest(st.localPool));
      void copyTextReporting(md, 'Copied the weekly digest to the clipboard', cb.onToast);
    });
    container.querySelector('#jw-dl-digest')?.addEventListener('click', () => {
      const d = weeklyDigest(st.localPool);
      downloadTextFile(`journal_digest_${d.toYmd}.md`, formatWeeklyDigestMarkdown(d), 'text/markdown;charset=utf-8');
    });
    container.querySelector('#jw-dl-digest-bib')?.addEventListener('click', () => {
      const d = weeklyDigest(st.localPool);
      const items = [...d.published, ...d.added];
      downloadTextFile(`journal_digest_${d.toYmd}.bib`, formatPoolAsBibtex(items), 'application/x-bibtex');
      cb.onToast(`Downloaded ${items.length} BibTeX entries from this week's digest`);
    });

    container.querySelector('#jw-mark-all-read')?.addEventListener('click', () => {
      for (const it of filtered) {
        const dl = it.doi.toLowerCase();
        if (!st.readDois.includes(dl)) st.readDois.push(dl);
      }
      saveJournalAlertsState(st);
      cb.onBadgeChanged?.();
      renderInstant();
    });

    // Per-card actions
    container.querySelectorAll<HTMLButtonElement>('[data-jw-star]').forEach((b) =>
      b.addEventListener('click', () => {
        const dl = b.dataset.jwStar!.toLowerCase();
        if (st.starredDois.includes(dl)) {
          st.starredDois = st.starredDois.filter((x) => x !== dl);
        } else {
          st.starredDois.push(dl);
        }
        saveJournalAlertsState(st);
        renderInstant();
      })
    );
    container.querySelectorAll<HTMLButtonElement>('[data-jw-dismiss]').forEach((b) =>
      b.addEventListener('click', () => {
        const dl = b.dataset.jwDismiss!.toLowerCase();
        if (!st.dismissedDois.includes(dl)) st.dismissedDois.push(dl);
        saveJournalAlertsState(st);
        cb.onBadgeChanged?.();
        renderInstant();
      })
    );
    container.querySelectorAll<HTMLButtonElement>('[data-jw-copy-bib]').forEach((b) =>
      b.addEventListener('click', () => {
        const work = st.localPool.find((x) => x.doi === b.dataset.jwCopyBib);
        if (work) {
          void copyTextReporting(work.bibtex, `Copied BibTeX for @${work.citekey}`, cb.onToast);
        }
      })
    );
    container.querySelectorAll<HTMLButtonElement>('[data-jw-grab]').forEach((b) =>
      b.addEventListener('click', () => {
        const doi = b.dataset.jwGrab!;
        const work = st.localPool.find((x) => x.doi === doi);
        if (!work) return;
        if (!st.readDois.includes(doi.toLowerCase())) st.readDois.push(doi.toLowerCase());
        saveJournalAlertsState(st);
        cb.onAddWorkToLibrary(work);
        cb.onBadgeChanged?.();
        renderInstant();
      })
    );
    container.querySelectorAll<HTMLButtonElement>('[data-jw-open-doc]').forEach((b) =>
      b.addEventListener('click', () => {
        cb.onOpenExistingDoc(b.dataset.jwOpenDoc!);
      })
    );
    container.querySelectorAll<HTMLButtonElement>('[data-jw-doi]').forEach((b) =>
      b.addEventListener('click', () => {
        const doi = b.dataset.jwDoi!;
        if (!st.readDois.includes(doi.toLowerCase())) st.readDois.push(doi.toLowerCase());
        saveJournalAlertsState(st);
        cb.onBadgeChanged?.();
        const url = `${cb.ezProxyPrefix || ''}https://doi.org/${doi}`;
        window.open(url, '_blank', 'noopener,noreferrer');
        renderInstant();
      })
    );
  };

  // Render from the saved pool. The network is used only when the user presses Sync.
  renderInstant();
}

export * from './journal_catalog';
export * from './journal_pool_state';
export * from './journal_pool_filter';
export * from './journal_pool_sync';
export * from './journal_pool_export';
