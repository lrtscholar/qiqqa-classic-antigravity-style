// Library search box: the mode menu (Title, creator, year / All fields and tags / Everything),
// typing that searches once the keyboard rests, and "matched in full text" lines on rows.

import { html, setHtml, type SafeHtml } from './html_util';
import { ensureStyleSheet } from './style_sheets';
import { isTauriRuntime, type DocRecord } from './bridge';
import {
  QUICK_SEARCH_MODES,
  allowsFullTextFallback,
  defaultFieldFor,
  loadQuickSearchPrefs,
  saveQuickSearchPrefs,
  snippetText,
  type FullTextHit,
  type QuickSearchMode,
} from './quick_search_core';
import {
  browserIndexCoverage,
  buildBrowserFullTextIndex,
  cancelFullTextSearch,
  fullTextResultFor,
  requestFullTextSearch,
  type FullTextResult,
} from './fulltext_search';
import type { QuickSearchOptions } from './qiqqa_library_filters';

const STYLES = `
.qs-mode{height:24px;min-height:24px;font-size:12px;border:1px solid var(--q-veryverydark);background:var(--q-verylight);color:inherit;max-width:150px;}
.qs-status{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:4px 8px;font-size:12px;color:var(--q-muted);border-bottom:1px solid var(--q-verydark);}
.qs-status[hidden]{display:none;}
.qs-ft{display:flex;align-items:baseline;gap:6px;margin-top:2px;font-size:11.5px;color:var(--q-muted);min-width:0;}
.qs-ft-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}
.qs-ft mark{background:Mark;color:MarkText;padding:0 1px;}
.qs-ft-open{flex:none;min-height:24px;}
.zl-td-title .qs-ft{flex-wrap:wrap;}
.zl-td-title .qs-ft-text{flex:1 1 8ch;}
`;

export function currentQuickSearchMode(): QuickSearchMode {
  return loadQuickSearchPrefs().mode;
}

/** The mode menu shown before the search box. */
export function quickSearchModeSelectHtml(mode: QuickSearchMode): SafeHtml {
  return html`<select id="lc-search-mode" class="qs-mode" aria-label="Search mode" title="${QUICK_SEARCH_MODES.find((m) => m.id === mode)?.hint ?? ''}">
    ${QUICK_SEARCH_MODES.map((m) => html`<option value="${m.id}" ${m.id === mode ? 'selected' : ''}>${m.label}</option>`)}
  </select>`;
}

/**
 * Filter options for the current mode and query. In Everything mode this also asks for full-text
 * matches (after a pause in typing) and calls `rerender` when they arrive.
 */
export function quickSearchOptions(query: string, libraryId: string | undefined, rerender: () => void): QuickSearchOptions & { result: FullTextResult | null } {
  const mode = currentQuickSearchMode();
  if (mode !== 'everything' || !query.trim() || !allowsFullTextFallback(query)) {
    cancelFullTextSearch();
    return { defaultField: defaultFieldFor(mode), result: null };
  }
  const id = libraryId ?? '';
  requestFullTextSearch(query, id, rerender);
  const result = fullTextResultFor(query, id);
  // Full-text matches rank below strong metadata matches but are always shown.
  return { defaultField: 'all', extraScore: (d: DocRecord) => (result?.hits.has(d.id) ? 20 : 0), result };
}

let typingTimer: ReturnType<typeof setTimeout> | null = null;

/** Wires the mode menu: a change is saved and the list refreshes. */
export function wireQuickSearch(container: HTMLElement, onModeChange: () => void): void {
  ensureStyleSheet('quick-search', () => STYLES);
  const sel = container.querySelector<HTMLSelectElement>('#lc-search-mode');
  sel?.addEventListener('change', () => {
    const mode = sel.value as QuickSearchMode;
    saveQuickSearchPrefs({ mode });
    if (mode !== 'everything') cancelFullTextSearch();
    onModeChange();
  });
}

/** Runs `apply(q)` once typing rests (`immediate` skips the wait). */
export function scheduleQuickSearch(q: string, apply: (q: string) => void, immediate = false): void {
  if (typingTimer) clearTimeout(typingTimer);
  typingTimer = null;
  if (immediate) {
    apply(q);
    return;
  }
  typingTimer = setTimeout(() => {
    typingTimer = null;
    apply(q);
  }, 160);
}

function snippetNode(hit: FullTextHit): HTMLElement {
  const span = document.createElement('span');
  span.className = 'qs-ft-text';
  span.title = snippetText(hit.snippet);
  for (const p of hit.snippet) {
    if (p.mark) {
      const m = document.createElement('mark');
      m.textContent = p.text;
      span.append(m);
    } else span.append(document.createTextNode(p.text));
  }
  return span;
}

/** Adds "Matched in full text, page N: …snippet…" under each row found in the full text. */
export function decorateFullTextRows(container: HTMLElement, hits: Map<string, FullTextHit> | null, onOpen: (docId: string, page?: number) => void): void {
  if (!hits || hits.size === 0) return;
  ensureStyleSheet('quick-search', () => STYLES);
  container.querySelectorAll<HTMLElement>('[data-cat-id]').forEach((row) => {
    const hit = hits.get(row.dataset.catId ?? '');
    if (!hit) return;
    const host = row.tagName === 'TR'
      ? row.querySelector<HTMLElement>('.q-lib-td-title, .zl-td-title') ?? row.querySelector<HTMLElement>('td:nth-child(2)')
      : row.querySelector<HTMLElement>('.q-cat-center');
    if (!host || host.querySelector('.qs-ft')) return;
    const line = document.createElement('div');
    line.className = 'qs-ft';
    const label = document.createElement('span');
    label.textContent = `Matched in full text (${hit.where}):`;
    line.append(label, snippetNode(hit));
    if (hit.page) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'aug-small-btn qs-ft-open';
      btn.textContent = `Open at page ${hit.page}`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onOpen(hit.docId, hit.page ?? undefined);
      });
      line.append(btn);
    }
    host.append(line);
  });
}

/** The status line above the list in Everything mode (searching, errors, the browser limit). */
export function mountQuickSearchStatus(
  host: HTMLElement,
  res: FullTextResult,
  docs: DocRecord[],
  opts: { rerender: () => void; onToast: (msg: string) => void }
): void {
  ensureStyleSheet('quick-search', () => STYLES);
  const line = document.createElement('div');
  line.className = 'qs-status';
  line.setAttribute('role', 'status');
  host.prepend(line);
  if (res.status === 'searching') {
    line.textContent = 'Searching the full text…';
    return;
  }
  if (res.status === 'error') {
    line.textContent = res.message;
    return;
  }
  if (res.status === 'done') {
    const n = docs.reduce((count, d) => count + Number(res.hits.has(d.id)), 0);
    line.textContent = n ? `${n} paper${n === 1 ? '' : 's'} matched in their full text.` : 'No matches in the full text of your PDFs.';
    if (isTauriRuntime()) return;
  }
  // Browser build: say what is indexed and offer to index the rest.
  void browserIndexCoverage(docs).then(({ stored, indexed }) => {
    if (!line.isConnected) return;
    const missing = stored - indexed;
    const lead = res.status === 'not-indexed' ? res.message : line.textContent ?? '';
    if (stored === 0) {
      setHtml(line, html`<span>${lead} No PDFs are kept in this browser, so there is no full text to search. The desktop app indexes every PDF.</span>`);
      return;
    }
    if (missing === 0) return;
    setHtml(
      line,
      html`<span>${lead} ${missing} of ${stored} PDFs kept in this browser are not indexed yet.</span>
        <button type="button" class="aug-small-btn" id="qs-build-index">Index PDF text (${missing})</button>`
    );
    line.querySelector<HTMLButtonElement>('#qs-build-index')?.addEventListener('click', (ev) => {
      const btn = ev.currentTarget as HTMLButtonElement;
      btn.disabled = true;
      void buildBrowserFullTextIndex(docs, (done, total) => {
        btn.textContent = `Indexing ${Math.min(done + 1, total)} of ${total}…`;
      })
        .then(({ indexed: made, failed }) => {
          opts.onToast(`Indexed the text of ${made} PDF${made === 1 ? '' : 's'}${failed ? `; ${failed} could not be read` : ''}.`);
          opts.rerender();
        })
        .catch((e: unknown) => {
          btn.disabled = false;
          btn.textContent = 'Index PDF text';
          opts.onToast(`Could not index the PDF text: ${e instanceof Error ? e.message : String(e)}`);
        });
    });
  });
}
