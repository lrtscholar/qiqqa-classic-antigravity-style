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
import { formatWeeklyDigestMarkdown, weeklyDigest } from './journal_radar';
import { filterDownloadedPoolSync } from './journal_pool_filter';
import { enrichPoolItem } from './journal_pool_state';
import type { JournalAlertsUiState, JournalWatchCallbacks } from './journal_alerts';
import type { JournalAlertsPersistedState, SavedJournalAlert } from './journal_catalog';
import { openPresetId } from './journal_saved_views';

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
  const fieldIds = RESEARCH_FIELDS.map((f) => f.id);
  // One preset at most is marked open, even when two saved views are identical.
  const openId = openPresetId(st, fieldIds);
  const presetIsOpen = (al: SavedJournalAlert) => al.id === openId;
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
    <div class="is-bd1f82f">
      <!-- Top Command Strip -->
      <div class="is-4173603 aug-toolbar-tray">
        <div class="is-36764d1">
          <span class="is-96fee6f">
            ${icon('journal', 17)} ABDC (A* &amp; A) + Nature &amp; Science Local Article Pool
          </span>
          <span class="is-d275acf q-semantic-pill jw-pool-status" id="jw-pool-status-badge" title="${escapeHtml(syncLabel)}">${syncLabel}</span>
          <div class="is-5c61fea">
            <button class="aug-small-btn ${st.subView === 'stream' ? 'primary' : ''}" data-jw-subview="stream">📄 Article Pool (${filtered.length}/${totalPool})</button>
            <button class="aug-small-btn ${st.subView === 'directory' ? 'primary' : ''}" data-jw-subview="directory">🏛 ABDC &amp; Nature/Science Directory (${FLAGSHIP_JOURNALS.length})</button>
            <button class="aug-small-btn ${st.subView === 'digest' ? 'primary' : ''}" data-jw-subview="digest">📝 Weekly Digest</button>
            <button class="aug-small-btn ${st.subView === 'feeds' ? 'primary' : ''}" data-jw-subview="feeds">RSS and Atom feeds</button>
          </div>
        </div>

        <div class="is-b0877f3">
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
      <p class="is-9f9faf1 jw-edition-note">${escapeHtml(ABDC_EDITION_NOTE)} <a class="is-2c71f71 q-hyperlink" href="${ABDC_2025_ANNOUNCEMENT_URL}" target="_blank" rel="noopener noreferrer">ABDC 2025 review report (PDF) ↗</a></p>

      <!-- Instant Local Filter Bar (Selects strictly among already-downloaded articles in < 1ms!) -->
      <div class="is-37321cc">
        <div class="is-122b3a0" role="group" aria-label="Journal Tier Filter">
          <span class="is-7f8800b">Tier:</span>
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
          class="is-760c28d"
        />

        <select id="jw-status-filter" class="is-c45c07f">
          <option value="all" ${st.statusFilter === 'all' ? 'selected' : ''}>Status: All Pool</option>
          <option value="unread" ${st.statusFilter === 'unread' ? 'selected' : ''}>Unread Only</option>
          <option value="starred" ${st.statusFilter === 'starred' ? 'selected' : ''}>★ Starred (${st.starredDois.length})</option>
          <option value="in_library" ${st.statusFilter === 'in_library' ? 'selected' : ''}>✓ Already in Library</option>
          <option value="watched_authors" ${st.statusFilter === 'watched_authors' ? 'selected' : ''}>👁 Watched Authors (${st.watchedAuthors.length})</option>
        </select>

        <select id="jw-year-filter" class="is-c45c07f">
          <option value="0" ${st.yearMinFilter === 0 ? 'selected' : ''}>Year: All</option>
          <option value="2026" ${st.yearMinFilter === 2026 ? 'selected' : ''}>2026 Only</option>
          <option value="2025" ${st.yearMinFilter === 2025 ? 'selected' : ''}>2025–2026</option>
        </select>

        <select id="jw-cite-filter" class="is-c45c07f">
          <option value="0" ${st.minCitationsFilter === 0 ? 'selected' : ''}>Citations: Any</option>
          <option value="25" ${st.minCitationsFilter === 25 ? 'selected' : ''}>25+ Citations</option>
          <option value="60" ${st.minCitationsFilter === 60 ? 'selected' : ''}>60+ Citations</option>
          <option value="100" ${st.minCitationsFilter === 100 ? 'selected' : ''}>100+ Citations</option>
        </select>

        <select id="jw-sort" class="is-c45c07f">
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
      <div class="is-c1cd221">
        <div class="is-fcb992a">
          <div>
            <div class="is-7329daa">ABDC Fields &amp; Nature/Science</div>
            <div class="is-5db90ce">
              <button
                class="is-f3ff4fc explorer-item ${st.activeFieldId === 'ALL_FIELDS' ? 'selected' : ''}"
                data-jw-field="ALL_FIELDS"
               
              >
                <span style="font-weight:${st.activeFieldId === 'ALL_FIELDS' ? '700' : '600'};">All 10 Fields (Full Pool)</span>
                <span class="is-cc6a404">${totalPool}</span>
              </button>
              ${RESEARCH_FIELDS.map((f) => {
                const isSub = st.subscribedFieldIds.includes(f.id);
                const isAct = st.activeFieldId === f.id;
                const fCount = st.localPool.filter(
                  (it) => enrichPoolItem(it).fieldId === f.id
                ).length;
                return `
                  <div class="is-72e1151">
                    <button
                      class="is-35d13ac explorer-item ${isAct ? 'selected' : ''}"
                      data-jw-field="${f.id}"
                     
                      title="${escapeHtml(f.label)} — ${escapeHtml(f.description)}"
                    >
                      <span style="font-weight:${isAct ? '700' : '500'};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(f.shortLabel)}</span>
                      <span class="is-f980e68">${fCount}</span>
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
          <div class="is-4d87ca1">
            <div class="is-63a49c3">👁 Author Watchlist (${st.watchedAuthors.length})</div>
            <div class="is-7343f60">
              ${st.watchedAuthors
                .map(
                  (au) =>
                    `<span class="is-7a4edb5">
                      <button data-jw-filter-author="${escapeHtml(au)}" class="is-031303a">${escapeHtml(au)}</button>
                      <button data-jw-del-author="${escapeHtml(au)}" class="is-bfe238a jw-del-author" aria-label="Remove author ${escapeHtml(au)}" title="Remove author ${escapeHtml(au)}">✕</button>
                    </span>`
                )
                .join('')}
            </div>
            <div class="is-74cac98">
              <input id="jw-author-input" value="${escapeHtml(ui.draftAuthorWatch)}" placeholder="Add surname (e.g. Teece)..." aria-label="Author surname to watch" class="is-e78ea1b" />
              <button class="aug-small-btn" id="jw-add-author" aria-label="Add author to watchlist" title="Add author to watchlist">+</button>
            </div>
          </div>

          <!-- Saved Filter Presets -->
          <div>
            <div class="is-7329daa">Saved Pool Filters (${st.savedAlerts.length})</div>
            <div class="is-5bc1e52">
              ${st.savedAlerts
                .map(
                  (al) => `
                <div class="is-df0dcfa">
                  <button
                    class="is-6fa4650 explorer-item ${presetIsOpen(al) ? 'selected' : ''}"
                    ${presetIsOpen(al) ? 'aria-current="true"' : ''}
                    data-jw-alert="${escapeHtml(al.id)}"
                   
                  >
                    <span class="is-fb7680b" title="${escapeHtml(al.label)}">🔖 ${escapeHtml(al.label)}</span>
                  </button>
                  <button aria-label="Remove saved filter" class="is-a7a02ad aug-small-btn" data-jw-del-alert="${escapeHtml(al.id)}" title="Remove saved filter">✕</button>
                </div>`
                )
                .join('')}
            </div>
            <div class="is-4d87ca1">
              <div class="is-63a49c3">+ Save Filter or Custom ISSN</div>
              <input id="jw-new-input" value="${escapeHtml(ui.draftAlertInput)}" placeholder="Topic or ISSN (0001-4273)..." aria-label="Topic or ISSN to watch" class="is-e38dd82" />
              <button class="aug-small-btn primary" id="jw-add-alert">+ Save Filter Preset</button>
              <button class="aug-small-btn" id="jw-save-view" title="Save the current field or journal, search, rank, status, year, citation and sort settings as one preset">+ Save current view</button>
            </div>
            ${
              st.dismissedDois.length > 0
                ? `<button class="is-a42d247 aug-small-btn" id="jw-restore-dismissed">↺ Restore ${st.dismissedDois.length} Hidden Articles</button>`
                : ''
            }
          </div>
        </div>

        <!-- Right Viewport -->
        <div class="is-e70369a">
          ${
            st.subView === 'feeds'
              ? '<div id="jw-feeds-host" class="jw-feeds-host"></div>'
              : st.subView === 'directory'
              ? renderDirectorySubView(st, ui.dirSearch)
              : st.subView === 'digest'
                ? renderDigestSubView(st, filtered)
                : `
            ${
              fieldJournals.length > 0
                ? `<div class="is-ea4d842">
                    <span class="is-7f8800b">Field Venues:</span>
                    <button class="aug-small-btn ${!st.selectedJournalIssn ? 'primary' : ''}" data-jw-issn="">All (${fieldJournals.length})</button>
                    ${fieldJournals
                      .map(
                        (j) =>
                          `<button class="aug-small-btn ${st.selectedJournalIssn === j.issn ? 'primary' : ''}" data-jw-issn="${j.issn}" title="${escapeHtml(j.title)} (${j.rank} · ISSN ${j.issn})">${escapeHtml(j.shortTitle)} <span class="is-a5c4b66">[${j.rank === 'Nature/Science' ? 'N/S' : j.rank.replace('ABDC ', '')}]</span></button>`
                      )
                      .join('')}
                  </div>`
                : ''
            }

            <div id="jw-pool-results-list" class="is-a851762">
              <div class="is-49710b3">
                <div class="is-015a5e7">
                  <label class="is-e38db20">
                    <input type="checkbox" id="jw-select-all-vis" ${
                      filtered.length > 0 && filtered.every((it) => selectedBatchDois.has(it.doi))
                        ? 'checked'
                        : ''
                    } />
                    <span>Select All Visible</span>
                  </label>
                  <strong class="is-e785b9b">Showing ${filtered.length} of ${totalPool} Downloaded Articles</strong>
                </div>
                <span class="is-775ec20">Filters run on your saved copy, offline</span>
              </div>

              ${
                filtered.length === 0
                  ? `<div class="is-989ac9a">
                      ${
                        totalPool === 0
                          ? `<div class="is-efeec98">No articles downloaded yet</div>
                             <div class="is-ef3d8dd">Sync once while online to download the latest Crossref records for these journals. After that, every filter here runs offline on your saved copy.</div>
                             <button class="is-a5a8806 aug-small-btn primary" id="jw-empty-sync">${ui.syncingNow ? '↻ Syncing…' : '↻ Sync now'}</button>`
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
                            <div class="is-768a990">
                              <div class="is-463bf28">
                                <input type="checkbox" data-jw-chk="${escapeHtml(it.doi)}" ${isChecked ? 'checked' : ''} class="is-c00d391" title="Select for batch import" />
                                <div class="is-dad608c">
                                  <span style="${rankBadgeStyle(it.rank)}font-size:max(11px, calc(9.5px * var(--q-fs, 1)));padding:1px 6px;border-radius:3px;margin-right:5px;vertical-align:middle;display:inline-block;">${escapeHtml(it.rank ?? 'ABDC A*')}</span>
                                  ${isUnread ? `<span class="is-4d0737b">NEW</span>` : ''}
                                  ${isWatched ? `<span class="is-7427954">👁 Watched Author</span>` : ''}
                                  ${escapeHtml(it.title)}
                                </div>
                              </div>
                              <div class="is-cd770b2">
                                <button class="aug-small-btn" data-jw-star="${escapeHtml(it.doi)}" aria-pressed="${isStarred ? 'true' : 'false'}" aria-label="Star in local pool" title="Star / Bookmark in local pool" style="color:${isStarred ? 'var(--q-star)' : 'var(--q-muted)'};padding:1px 6px;">${isStarred ? '★' : '☆'}</button>
                                <span class="is-8c186b2">${escapeHtml(it.published_date || String(it.year ?? ''))}</span>
                              </div>
                            </div>
                            <div class="is-c91b1a4">
                              ${escapeHtml(it.authors_display)} · <strong class="is-d58fb5d">${escapeHtml(it.venue || 'Journal Article')}</strong>
                              · <span title="Crossref citation count">Cited by <strong>${it.cited_by_count}</strong></span>
                            </div>
                            ${
                              it.abstract_text
                                ? `<div class="is-c2fabc6">${escapeHtml(it.abstract_text.slice(0, 360))}${it.abstract_text.length > 360 ? '…' : ''}</div>`
                                : ''
                            }
                            <div class="is-2d8d821">
                              ${
                                existingDoc
                                  ? `<button class="is-7a66f40 aug-small-btn" data-jw-open-doc="${escapeHtml(existingDoc.id)}">✓ In Library (@${escapeHtml(existingDoc.citekey)}) — Open</button>`
                                  : `<button class="aug-small-btn primary" data-jw-grab="${escapeHtml(it.doi)}">+ Add to Library (@${escapeHtml(it.citekey)})</button>`
                              }
                              <button class="aug-small-btn" data-jw-copy-bib="${escapeHtml(it.doi)}" title="Copy BibTeX entry">📋 BibTeX</button>
                              <button class="aug-small-btn" data-jw-doi="${escapeHtml(it.doi)}">Open DOI ↗</button>
                              <button class="is-e5d5020 aug-small-btn" data-jw-dismiss="${escapeHtml(it.doi)}" title="Hide from pool">⊘ Hide</button>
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
    <div class="is-85924b6">
      <div class="is-7cac503">
        <div>
          <h2 class="is-62c1a69">Verified ABDC (A* &amp; A) + Nature &amp; Science Journal Directory (${venues.length})</h2>
          <div class="is-d85a8c0">Click any journal to instantaneously filter its downloaded articles in the local pool.</div>
        </div>
        <input id="jw-dir-search" value="${escapeHtml(q)}" placeholder="Filter directory by title, acronym, ISSN, or A*/A..." class="is-e5b7bb9" />
      </div>
      <div class="is-614406f">
        ${venues
          .map((j) => {
            const count = st.localPool.filter((it) =>
              it.issns.some((x) => x.toUpperCase() === j.issn.toUpperCase())
            ).length;
            return `
              <div class="is-a843b7a">
                <div class="is-78abdcf">
                  <strong class="is-016d668">${escapeHtml(j.title)}</strong>
                  <span style="${rankBadgeStyle(j.rank)}font-size:max(11px, calc(9.5px * var(--q-fs, 1)));padding:1px 6px;border-radius:3px;white-space:nowrap;">${escapeHtml(j.rank)}</span>
                </div>
                <div class="is-775ec20">${escapeHtml(j.publisher)} · ISSN <code>${escapeHtml(j.issn)}</code> · <strong>${count}</strong> in pool</div>
                <div class="is-708281b">
                  <button class="aug-small-btn primary" data-jw-jump-venue="${j.issn}" data-jw-jump-field="${j.fieldId}">Filter Pool (${count})</button>
                </div>
              </div>`;
          })
          .join('')}
      </div>
    </div>`;
}

/** Weekly digest sub-view: the last 7 days of the pool (published or newly added), as Markdown. */
export function renderDigestSubView(st: JournalAlertsPersistedState, _filtered: JournalWorkItemDto[]): string {
  const d = weeklyDigest(st.localPool);
  const md = formatWeeklyDigestMarkdown(d);
  const total = d.published.length + d.added.length;
  return `
    <div class="is-85924b6">
      <div class="is-e84fc1d jw-digest-head">
        <div>
          <h2 class="is-62c1a69">Weekly digest, ${escapeHtml(d.fromYmd)} to ${escapeHtml(d.toYmd)}</h2>
          <div class="is-d85a8c0">${total ? `${d.published.length} published this week and ${d.added.length} more that reached your pool this week, grouped by journal.` : 'Nothing was published or added in the last 7 days. Press Sync to fetch new articles.'}</div>
        </div>
        <div class="is-49cd092 jw-digest-actions">
          <button class="aug-small-btn primary" id="jw-copy-digest" ${total ? '' : 'disabled'}>📋 Copy Markdown</button>
          <button class="aug-small-btn" id="jw-dl-digest" ${total ? '' : 'disabled'}>⬇ Download .md</button>
          <button class="aug-small-btn" id="jw-dl-digest-bib" ${total ? '' : 'disabled'}>⬇ Download .bib</button>
        </div>
      </div>
      <textarea readonly aria-label="Weekly digest in Markdown" class="is-bf46328">${escapeHtml(md)}</textarea>
    </div>`;
}
