// Journal Alerts markup: pool counts, sync bar, watched authors and topics, directory/digest views and the article list.

import { icon } from './icons';
import { escapeHtml } from './html_util';
import {
  ABDC_2025_ANNOUNCEMENT_URL,
  ABDC_EDITION_NOTE,
  FLAGSHIP_JOURNALS,
  type JournalRankTier,
  type JournalWorkItemDto,
  RESEARCH_FIELDS,
} from './journal_catalog';
import { filterDownloadedPoolSync } from './journal_pool_filter';
import { enrichPoolItem } from './journal_pool_state';
import type { JournalAlertsUiState, JournalWatchCallbacks } from './journal_alerts';
import type { JournalAlertsPersistedState } from './journal_catalog';
import { formatPoolAsMarkdownDigest } from './journal_pool_export';

/** Renders the Journal Alerts tab into container and returns the filtered article list it shows. */
export function renderJournalAlertsView({
  cb,
  container,
  selectedBatchDois,
  st,
  ui,
}: {
  cb: JournalWatchCallbacks;
  container: HTMLElement;
  selectedBatchDois: Set<string>;
  st: JournalAlertsPersistedState;
  ui: JournalAlertsUiState;
}): JournalWorkItemDto[] {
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
            <button class="aug-small-btn ${st.subView === 'digest' ? 'primary' : ''}" data-jw-subview="digest">📝 Weekly Digest Preview</button>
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
            ${ui.syncingNow ? '↻ Syncing Crossref Pool…' : '↻ Sync Latest Crossref Batch'}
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
              <input id="jw-author-input" value="${escapeHtml(ui.draftAuthorWatch)}" placeholder="Add surname (e.g. Teece)..." aria-label="Author surname to watch" style="flex:1;min-width:0;padding:3px 6px;font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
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
              <input id="jw-new-input" value="${escapeHtml(ui.draftAlertInput)}" placeholder="Topic or ISSN (0001-4273)..." aria-label="Topic or ISSN to watch" style="padding:4px 6px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" />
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
              ? renderDirectorySubView(st, ui.dirSearch)
              : st.subView === 'digest'
                ? renderDigestSubView(st, filtered)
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
                             <button class="aug-small-btn primary" id="jw-empty-sync" style="font-size:inherit;padding:6px 14px;">${ui.syncingNow ? '↻ Syncing…' : '↻ Sync now'}</button>`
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
  return filtered;
}

/** Inline badge colours for a journal rank tier. */
export function rankBadgeStyle(rank?: JournalRankTier): string {
  if (rank === 'Nature/Science') {
    return 'background:#7c2d12;color:#ffffff;border:1px solid #431407;';
  }
  if (rank === 'ABDC A*') {
    return 'background:#1e3a8a;color:#ffffff;border:1px solid #172554;';
  }
  return 'background:#065f46;color:#ffffff;border:1px solid #064e3b;';
}

/** Journal directory sub-view: every flagship journal with its pool count. */
export function renderDirectorySubView(st: JournalAlertsPersistedState, q: string): string {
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
}

/** Weekly digest sub-view: the filtered papers as copyable Markdown. */
export function renderDigestSubView(st: JournalAlertsPersistedState, filtered: JournalWorkItemDto[]): string {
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
}
