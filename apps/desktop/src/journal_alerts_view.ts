// Journal Radar frame. The search box and the filters stay mounted while results change.
import { html, setHtml } from './html_util';
import { icon } from './icons';
import {
  ABDC_2025_ANNOUNCEMENT_URL, ABDC_EDITION_NOTE, FLAGSHIP_JOURNALS, RESEARCH_FIELDS,
  type JournalAlertsPersistedState,
} from './journal_catalog';
import type { JournalPanel } from './journal_alerts';
import { journalSaveFailure } from './journal_pool_state';
import { formatWeeklyDigestMarkdown, weeklyDigest } from './journal_radar';
import { openPresetId, presetInUse } from './journal_saved_views';

function rail({ st, draftAlertInput, draftAuthorWatch }: JournalPanel, counts: Record<string, number>) {
  const current = openPresetId(st, RESEARCH_FIELDS.map((f) => f.id));
  const totals = new Map<string, number>();
  for (const it of st.localPool) {
    for (const key of [it.fieldId, it.rank ?? 'Unranked']) if (key) totals.set(key, (totals.get(key) ?? 0) + 1);
  }
  return html`<aside id="jw-rail" class="jw-rail" aria-label="Watchlists and filters">
    <section>
      <h3>Saved filters</h3>
      <button class="aug-small-btn" id="jw-save-view"
        title="Save the field, journal, search, tier, status, year, citations and sort order">+ Save current view</button>
      ${st.savedAlerts.map((al) => html`<div class="jw-rail-row">
        <button class="jw-choice" data-jw-alert="${al.id}" ${al.id === current ? html`aria-current="true"` : ''}
          title="${al.label}"><span>${al.label}</span>
          ${counts[al.id] > 0 && html`<span class="jw-new-count"
            title="Matching articles since your last visit">${counts[al.id]} new</span>`}
        </button>
        <button class="jw-symbol" data-jw-del-alert="${al.id}" aria-label="Remove saved filter ${al.label}"
          title="Remove saved filter">×</button>
      </div>`)}
      <div class="jw-rail-row jw-entry">
        <input type="text" id="jw-new-input" value="${draftAlertInput}" placeholder="Topic or ISSN"
          aria-label="Topic or ISSN to watch" aria-describedby="jw-watch-help" />
        <button class="aug-small-btn" id="jw-add-alert" aria-label="Save filter preset" title="Save filter preset">Save</button>
      </div>
      <p id="jw-watch-help">Topics filter saved articles. Enter an ISSN like 0363-7425 to sync one journal.</p>
    </section>
    <section>
      <h3>Watched authors</h3>
      ${st.watchedAuthors.map((author) => html`<div class="jw-rail-row">
        <button class="jw-choice" title="Filter by ${author}" data-jw-filter-author="${author}"><span>${author}</span></button>
        <button class="jw-symbol" data-jw-del-author="${author}" aria-label="Remove author ${author}"
          title="Remove author ${author}">×</button>
      </div>`)}
      <div class="jw-rail-row jw-entry">
        <input id="jw-author-input" value="${draftAuthorWatch}" placeholder="Author surname" aria-label="Author surname to watch" />
        <button class="aug-small-btn" id="jw-add-author" aria-label="Add author to watchlist" title="Add author to watchlist">Add</button>
      </div>
    </section>
    ${st.dismissedDois.length > 0 && html`<button class="aug-small-btn" id="jw-restore-dismissed">
      Restore hidden articles (${st.dismissedDois.length})</button>`}
    <section role="group" aria-label="Journal tier">
      <h3>Journal tier</h3>
      ${(['ALL', 'Nature/Science', 'ABDC A*', 'ABDC A', 'Unranked'] as const).map((rank) => html`
        <button class="jw-choice" data-jw-rank="${rank}" aria-pressed="${String(rank === st.rankFilter)}">
          <span>${rank === 'ALL' ? 'All tiers' : rank === 'Nature/Science' ? 'Nature & Science' : rank}</span>
          <span>${rank === 'ALL' ? st.localPool.length : totals.get(rank) ?? 0}</span>
        </button>`)}
      <details id="jw-tier-details"><summary id="jw-tier-note">About the 2022 ABDC tiers</summary>
        <p>${ABDC_EDITION_NOTE} <a class="q-hyperlink" href="${ABDC_2025_ANNOUNCEMENT_URL}" target="_blank"
          rel="noopener noreferrer">ABDC 2025 review report (PDF) ↗</a></p>
      </details>
    </section>
    <section role="group" aria-label="Research field">
      <h3>Research field</h3>
      <button class="jw-choice" data-jw-field="ALL_FIELDS" aria-pressed="${String(st.activeFieldId === 'ALL_FIELDS')}">
        <span>All fields</span><span>${st.localPool.length}</span>
      </button>
      ${RESEARCH_FIELDS.map((f) => {
        const subscribed = st.subscribedFieldIds.includes(f.id);
        return html`<div class="jw-rail-row">
          <button class="jw-choice" data-jw-field="${f.id}" aria-pressed="${String(st.activeFieldId === f.id)}"
            title="${f.label} — ${f.description}">
            <span title="${f.shortLabel}">${f.shortLabel}</span><span>${totals.get(f.id) ?? 0}</span>
          </button>
          <button class="jw-symbol" data-jw-sub="${f.id}" aria-pressed="${String(subscribed)}"
            aria-label="Pin ${f.shortLabel} to Home" title="${subscribed ? 'Unpin from Home' : 'Pin to Home'}">${subscribed ? '★' : '☆'}</button>
        </div>`;
      })}
    </section>
  </aside>`;
}

function filters(st: JournalAlertsPersistedState) {
  const currentYear = new Date().getFullYear();
  const years = [...new Set([currentYear, currentYear - 1, 2026, 2025, st.yearMinFilter])].filter(Boolean).sort((a, b) => b - a);
  const citations = [...new Set([25, 60, 100, st.minCitationsFilter])].filter(Boolean).sort((a, b) => a - b);
  const scope = presetInUse(st)?.label ?? [
    st.withinQuery ? `“${st.withinQuery}”` : '',
    st.withinIssns?.join(', '),
    st.activeFieldId === 'ALL_FIELDS' && st.selectedJournalIssn ? `ISSN ${st.selectedJournalIssn}` : '',
  ].filter(Boolean).join(' · ');
  const field = RESEARCH_FIELDS.find((f) => f.id === st.activeFieldId);
  const venues = field ? FLAGSHIP_JOURNALS.filter((j) => j.fieldId === field.id) : [];
  return html`<div class="jw-filters">
    ${scope && html`<div class="jw-scope" id="jw-scope">Searching within <strong>${scope}</strong></div>`}
    <div class="jw-line">
      <input id="jw-instant-search" type="search" value="${st.searchQuery}" aria-label="Filter saved articles"
        aria-controls="jw-pool-results-list" ${scope ? html`aria-describedby="jw-scope"` : ''}
        placeholder="Search titles, authors, abstracts or DOIs" title="Combine terms with OR or exclude a term with a minus sign" />
      <button class="aug-small-btn" id="jw-reset-filters">Clear filters</button>
    </div>
    <div class="jw-line jw-selects">
      <select id="jw-status-filter" aria-label="Status">
        <option value="all">All statuses</option>
        <option value="unread">Unread</option>
        <option value="starred">Starred (${st.starredDois.length})</option>
        <option value="in_library">In library</option>
        <option value="watched_authors">Watched authors</option>
      </select>
      <select id="jw-year-filter" aria-label="Year">
        <option value="0">Any year</option>
        ${years.map((n) => html`<option value="${n}">${n} or later</option>`)}
      </select>
      <select id="jw-cite-filter" aria-label="Citations">
        <option value="0">Any citations</option>
        ${citations.map((n) => html`<option value="${n}">${n}+ citations</option>`)}
      </select>
      <select id="jw-sort" aria-label="Sort">
        <option value="published">Newest first</option>
        <option value="is-referenced-by-count">Most cited</option>
        <option value="rank">Journal tier</option>
        <option value="relevance">Library relevance</option>
      </select>
      ${field && html`<select id="jw-venue" aria-label="Journal in ${field.shortLabel}">
        <option value="">All ${field.shortLabel} journals</option>
        ${venues.map((j) => html`<option value="${j.issn}">${j.title} (${j.issn})</option>`)}
      </select>`}
    </div>
  </div>`;
}

function stream(panel: JournalPanel, counts: Record<string, number>) {
  const { st } = panel;
  return html`<div class="jw-content">
    ${rail(panel, counts)}
    <section class="jw-stream" aria-label="Article results">
      ${filters(st)}
      <div class="jw-line jw-tools">
        <label class="jw-check"><input type="checkbox" id="jw-select-all-vis" /> Select all matches</label>
        <button class="aug-small-btn primary" id="jw-batch-import" hidden>Import selected</button>
        <button class="aug-small-btn" id="jw-mark-all-read">Mark matches read</button>
        <div class="jw-exports" role="group" aria-label="Export all matches">
          ${['bib', 'ris', 'csv'].map((type) => html`<button class="aug-small-btn" id="jw-export-${type}"
            aria-label="Export all matches as ${type === 'bib' ? 'BibTeX' : type.toUpperCase()}"
            title="Export all matches as .${type}">.${type}</button>`)}
        </div>
        <details id="jw-key-details"><summary id="jw-keys">Shortcuts</summary>
          <p class="jw-triage-hint" id="jw-key-help">Focus an article. J/K next or previous · S star · I add to library · X hide · C copy BibTeX · O open DOI</p>
        </details>
      </div>
      <div class="jw-line jw-navigation">
        <strong id="jw-result-count" role="status" aria-atomic="true"></strong>
        <nav id="jw-page-nav" aria-label="Results pages" hidden>
          <button class="aug-small-btn" id="jw-prev" aria-label="Previous page" title="Previous page">‹</button>
          <select id="jw-page" aria-label="Results page"></select>
          <button class="aug-small-btn" id="jw-next" aria-label="Next page" title="Next page">›</button>
        </nav>
      </div>
      <div id="jw-pool-results-list"></div>
    </section>
  </div>`;
}

export function renderJournalAlertsView(panel: JournalPanel, counts: Record<string, number>) {
  const { st, root, syncingNow } = panel;
  const status = st.localPool.length ? `${st.localPool.length.toLocaleString()} saved offline` : 'No articles downloaded';
  const failed = journalSaveFailure();
  const tabs = [['stream', 'Articles'], ['directory', 'Directory'], ['digest', 'Weekly digest'], ['feeds', 'RSS and Atom feeds']];
  setHtml(root, html`
    <div class="jw-heading jw-line">
      <h2>${icon('journal', 18)} Journal Radar</h2>
      ${st.subView === 'stream' && html`<button id="jw-show-rail" class="aug-small-btn"
        aria-controls="jw-rail" aria-expanded="${String(root.classList.contains('jw-rail-open'))}">Watchlists and filters</button>`}
      <span class="jw-offline">${status}</span>
      <div class="jw-tabs" role="group" aria-label="Journal sections">
        ${tabs.map(([id, label]) => html`<button data-jw-subview="${id}" aria-pressed="${String(st.subView === id)}">
          ${label}${id === 'stream' && html`<span id="jw-tab-count"> (${panel.filtered.length})</span>`}
        </button>`)}
      </div>
      <button class="aug-small-btn primary" id="jw-sync-pool" aria-disabled="${String(syncingNow)}"
        title="Download recent articles from Crossref and OpenAlex">${syncingNow ? 'Syncing…' : 'Sync articles'}</button>
    </div>
    ${failed && html`<div class="jw-save-error jw-line">
      <span role="alert">${failed}</span><button class="aug-small-btn" id="jw-retry">Retry save</button>
    </div>`}
    ${st.subView === 'feeds' ? html`<div id="jw-feeds-host" class="jw-feeds-host"></div>`
      : st.subView === 'directory' ? html`<section class="jw-subview">
        <div class="jw-line">
          <h2 id="jw-dir-count" role="status">Journal directory</h2>
          <input id="jw-dir-search" type="search" value="${panel.dirSearch}" aria-label="Filter journal directory"
            placeholder="Journal, abbreviation, ISSN or tier" />
        </div>
        <p>${ABDC_EDITION_NOTE} <a href="${ABDC_2025_ANNOUNCEMENT_URL}" target="_blank" rel="noopener noreferrer">ABDC review (PDF) ↗</a></p>
        <div id="jw-directory"></div>
      </section>` : st.subView === 'digest' ? digest(st) : stream(panel, counts)}`);
  if (st.subView === 'directory') updateDirectory(panel);
  if (st.subView === 'stream') {
    for (const [id, value] of [
      ['jw-status-filter', st.statusFilter], ['jw-year-filter', st.yearMinFilter],
      ['jw-cite-filter', st.minCitationsFilter], ['jw-sort', st.sortBy], ['jw-venue', st.selectedJournalIssn],
    ] as const) {
      const control = root.querySelector<HTMLSelectElement>(`#${id}`);
      if (control) control.value = String(value);
    }
  }
}

export function updateDirectory({ root, st, dirSearch }: JournalPanel): void {
  const query = dirSearch.trim().toLowerCase();
  const journals = FLAGSHIP_JOURNALS.filter((j) =>
    [j.title, j.shortTitle, j.issn, j.rank].some((part) => part.toLowerCase().includes(query)));
  const counts = new Map<string, number>();
  for (const article of st.localPool) {
    for (const issn of new Set((article.issns ?? []).map((v) => v.toUpperCase()))) counts.set(issn, (counts.get(issn) ?? 0) + 1);
  }
  root.querySelector('#jw-dir-count')!.textContent = `Journal directory (${journals.length})`;
  setHtml(root.querySelector('#jw-directory')!, html`${journals.map((j) => html`
    <section class="jw-venue">
      <strong>${j.title}</strong>
      <div>${j.publisher} · ISSN ${j.issn} · ${j.rank}</div>
      <button class="aug-small-btn" data-jw-jump-venue="${j.issn}" data-jw-jump-field="${j.fieldId}">
        Show articles (${counts.get(j.issn) ?? 0})
      </button>
    </section>`)}
    ${!journals.length && html`<p>No journals match this search.</p>`}`);
}

function digest(st: JournalAlertsPersistedState) {
  const d = weeklyDigest(st.localPool);
  const total = d.published.length + d.added.length;
  return html`<section class="jw-subview">
    <div class="jw-line">
      <h2>Weekly digest, ${d.fromYmd} to ${d.toYmd}</h2>
      <button class="aug-small-btn primary" id="jw-copy-digest" ${total ? '' : 'disabled'}>Copy Markdown</button>
      <button class="aug-small-btn" id="jw-dl-digest" ${total ? '' : 'disabled'}>Download .md</button>
      <button class="aug-small-btn" id="jw-dl-digest-bib" ${total ? '' : 'disabled'}>Download .bib</button>
    </div>
    <p>${total ? `${d.published.length} published this week and ${d.added.length} more added to your pool.`
      : 'Nothing was published or added in the last seven days. Sync articles to check for updates.'}</p>
    <textarea readonly aria-label="Weekly digest in Markdown">${formatWeeklyDigestMarkdown(d)}</textarea>
  </section>`;
}
