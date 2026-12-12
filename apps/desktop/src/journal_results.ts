// Bounded results window. Keep controls and unchanged article rows mounted while typing.
import { html, safeUrl, setHtml } from './html_util';
import type { JournalPanel } from './journal_alerts';
import type { JournalWorkItemDto } from './journal_catalog';
import { RESEARCH_FIELDS } from './journal_catalog';
import { journalList, libraryFacts } from './journal_pool_filter';
import { openPresetId } from './journal_saved_views';
import { PAGE_SIZE, visitBoundary } from './journal_triage';

function articles({ st, cb, selected }: JournalPanel, rows: JournalWorkItemDto[], start: number) {
  const read = journalList(st.readDois).keys;
  const stars = journalList(st.starredDois).keys;
  const watched = journalList(st.watchedAuthors).lower;
  const since = visitBoundary();
  const library = libraryFacts(cb.docs).byDoi;
  return html`${rows.map((it, i) => {
    const doi = it.doi.toLowerCase();
    const docIndex = library.get(doi);
    const doc = docIndex === undefined ? undefined : cb.docs[docIndex];
    const isUnread = !doc && !read.has(doi);
    const isNew = since > 0 && (it.downloadedAtMs ?? 0) > since;
    const starred = stars.has(doi);
    const authors = (it.authors_display ?? '').toLowerCase();
    const oa = safeUrl(it.oa_url);
    return html`<article class="q-journal-article-card ${isUnread ? 'unread' : ''}" tabindex="0"
        data-jw-card-doi="${it.doi}" data-jw-index="${start + i}" aria-label="${it.title}"
        aria-keyshortcuts="J K S I X C O" aria-describedby="jw-key-help">
      <div class="jw-line jw-card-meta">
        <label class="jw-pick" title="Select for batch import">
          <input type="checkbox" data-jw-chk="${it.doi}" aria-label="Select ${it.title}" ${selected.has(it.doi) ? 'checked' : ''} />
        </label>
        <span class="jw-tier">${it.rank ?? 'Unranked'}</span>
        ${isNew && html`<span class="jw-new-badge" title="Arrived since your last visit">New</span>`}
        ${isUnread && html`<span class="jw-unread">Unread</span>`}
        ${watched.some((w) => authors.includes(w)) && html`<span>Watched author</span>`}
        <span>${it.published_date || it.year}</span>
        <span>Cited by ${it.cited_by_count ?? 0}</span>
        <button class="jw-symbol" data-jw-star="${it.doi}" aria-pressed="${String(starred)}"
          aria-label="Star in local pool" title="Star this article (S)">${starred ? '★' : '☆'}</button>
      </div>
      <h3>${it.title}</h3>
      <div class="jw-byline">${it.authors_display || 'Authors not given'} · <strong>${it.venue || 'Journal not given'}</strong></div>
      ${it.abstract_text && html`<p>${it.abstract_text.slice(0, 360)}${it.abstract_text.length > 360 ? '…' : ''}</p>`}
      <div class="jw-line jw-actions">
        ${doc ? html`<button class="aug-small-btn" data-jw-open-doc="${doc.id}" title="Open @${doc.citekey}">Open in library</button>`
          : html`<button class="aug-small-btn primary" data-jw-grab="${it.doi}" title="Add @${it.citekey} to your library (I)">Add to library</button>`}
        <button class="aug-small-btn" data-jw-copy-bib="${it.doi}" title="Copy BibTeX (C)">Copy BibTeX</button>
        <button class="aug-small-btn" data-jw-doi="${it.doi}" title="Open ${it.doi} (O)">Open DOI ↗</button>
        ${/^https?:\/\//i.test(oa) && html`<a class="aug-small-btn" data-jw-oa="${it.doi}"
          href="${safeUrl(oa)}" target="_blank" rel="noopener noreferrer">Open-access PDF ↗</a>`}
        <button class="aug-small-btn" data-jw-dismiss="${it.doi}" title="Hide from the pool (X)">Hide</button>
      </div>
    </article>`;
  })}`;
}

export function updateSelection({ root, selected, filtered }: JournalPanel): void {
  const all = root.querySelector<HTMLInputElement>('#jw-select-all-vis')!;
  const n = selected.size ? filtered.reduce((v, it) => v + Number(selected.has(it.doi)), 0) : 0;
  all.disabled = !filtered.length;
  all.checked = n > 0 && n === filtered.length;
  all.indeterminate = n > 0 && n < filtered.length;
  const button = root.querySelector<HTMLButtonElement>('#jw-batch-import')!;
  button.hidden = !selected.size;
  button.textContent = `Import selected (${selected.size})`;
  for (const box of root.querySelectorAll<HTMLInputElement>('[data-jw-chk]')) {
    box.checked = selected.has(box.dataset.jwChk!);
  }
}

const fields = RESEARCH_FIELDS.map((f) => f.id);
function updateCurrentPreset({ root, st }: JournalPanel) {
  const current = openPresetId(st, fields);
  const marked = root.querySelector<HTMLElement>('[data-jw-alert][aria-current]');
  if ((marked?.dataset.jwAlert ?? null) === current) return;
  marked?.removeAttribute('aria-current');
  if (current) root.querySelector(`[data-jw-alert="${CSS.escape(current)}"]`)?.setAttribute('aria-current', 'true');
}

export function updateJournalResults(panel: JournalPanel, fresh: boolean): void {
  const { root, st, filtered, page, syncingNow } = panel;
  const list = root.querySelector<HTMLElement>('#jw-pool-results-list');
  if (!list) return;
  // A scroll write after replacing twenty cards forces layout on the input event.
  if (!fresh && list.scrollTop) list.scrollTop = 0;
  const start = page * PAGE_SIZE;
  const rows = filtered.slice(start, start + PAGE_SIZE);
  const n = filtered.length;
  const pages = Math.ceil(n / PAGE_SIZE);
  const count = root.querySelector('#jw-result-count')!;
  const label = n > PAGE_SIZE ? `${start + 1}–${start + rows.length} of ${n.toLocaleString()} matches`
    : n === 1 ? '1 match' : `${n} matches`;
  if (count.textContent !== label) count.textContent = label;
  const tab = root.querySelector('#jw-tab-count')!;
  if (tab.textContent !== ` (${n})`) tab.textContent = ` (${n})`;
  const nav = root.querySelector<HTMLElement>('#jw-page-nav')!;
  nav.hidden = pages <= 1;
  if (pages > 1) {
    const select = root.querySelector<HTMLSelectElement>('#jw-page')!;
    if (pages !== select.options.length) {
      setHtml(select, html`${Array.from({ length: pages }, (_, i) => html`<option value="${i}">Page ${i + 1} of ${pages}</option>`)}`);
    }
    select.value = String(page);
    root.querySelector('#jw-prev')!.setAttribute('aria-disabled', String(page === 0));
    root.querySelector('#jw-next')!.setAttribute('aria-disabled', String(page === pages - 1));
  }
  for (const el of root.querySelectorAll<HTMLButtonElement>('#jw-mark-all-read, .jw-exports button')) el.disabled = !n;
  updateCurrentPreset(panel);
  // The first page often doesn't change between useful prefixes. Preserve those nodes
  // unless the same rows moved to another offset and need new keyboard indices.
  if (fresh || panel.rowOffset !== start || panel.rows.length !== rows.length || rows.some((it, i) => it !== panel.rows[i])) {
    setHtml(list, rows.length ? articles(panel, rows, start) : html`<div class="jw-empty">
      ${st.localPool.length ? html`<strong>No matching articles</strong><p>Try a shorter search or clear the filters to see all downloaded articles.</p>`
        : html`<strong>No articles downloaded yet</strong>
          <p>Sync once to download recent articles from Crossref and OpenAlex. Search and filtering work offline.</p>
          <button class="aug-small-btn primary" id="jw-empty-sync" aria-disabled="${String(syncingNow)}">${syncingNow ? 'Syncing…' : 'Sync now'}</button>`}
    </div>`);
    panel.rows = rows;
    panel.rowOffset = start;
  }
  updateSelection(panel);
}
