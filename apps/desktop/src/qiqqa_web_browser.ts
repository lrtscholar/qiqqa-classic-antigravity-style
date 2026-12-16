// The web destination and the Crossref record search share a query, but only
// an explicit Search Crossref action requests records inside Folio.
import type { ScholarlySniffCandidate } from './crossref_core';
import { html, setHtml } from './html_util';
import { icon } from './icons';
import { externalHttpUrl, openExternal } from './open_external';
import { searchCrossref } from './qiqqa_sniffer';

export interface WebSearcherDef {
  id: string;
  title: string;
  urlTemplate: string;
  enabled: boolean;
}

export const DEFAULT_QIQQA_WEB_SEARCHERS: WebSearcherDef[] = [
  { id: 'crossref', title: 'Crossref', urlTemplate: 'https://search.crossref.org/?q={0}', enabled: true },
  { id: 'scholar', title: 'Google Scholar', urlTemplate: 'https://scholar.google.com/scholar?q={0}', enabled: true },
  { id: 'pubmed', title: 'PubMed / NCBI', urlTemplate: 'https://pubmed.ncbi.nlm.nih.gov/?term={0}', enabled: true },
  { id: 'arxiv', title: 'arXiv.org Preprints', urlTemplate: 'https://arxiv.org/search/?query={0}&searchtype=all', enabled: true },
  { id: 'openalex', title: 'OpenAlex Works', urlTemplate: 'https://openalex.org/works?search={0}', enabled: true },
  { id: 's2', title: 'Semantic Scholar', urlTemplate: 'https://www.semanticscholar.org/search?q={0}', enabled: true },
  { id: 'ieee', title: 'IEEE Xplore', urlTemplate: 'https://ieeexplore.ieee.org/search/searchresult.jsp?newsearch=true&queryText={0}', enabled: false },
  { id: 'acm', title: 'ACM Digital Library', urlTemplate: 'https://dl.acm.org/action/doSearch?AllField={0}', enabled: false },
  { id: 'jstor', title: 'JSTOR', urlTemplate: 'https://www.jstor.org/action/doBasicSearch?Query={0}', enabled: false },
  { id: 'dblp', title: 'DBLP CS Bibliography', urlTemplate: 'https://dblp.org/search?q={0}', enabled: true },
  { id: 'wiki', title: 'Wikipedia', urlTemplate: 'https://en.wikipedia.org/w/index.php?search={0}', enabled: true },
  { id: 'dict', title: 'Dictionary / Wiktionary', urlTemplate: 'https://en.wiktionary.org/wiki/{0}', enabled: false },
];

interface CrossrefSearch {
  query: string;
  pending?: ReturnType<typeof searchCrossref>;
  response?: Awaited<ReturnType<typeof searchCrossref>>;
}

export interface QiqqaWebBrowserState {
  activeTabId: string;
  addressUrl: string;
  generatedAddress?: string;
  searchQuery: string;
  ezProxyPrefix: string;
  searchers: WebSearcherDef[];
  search?: CrossrefSearch;
}

export function createDefaultWebBrowserState(initialQuery = ''): QiqqaWebBrowserState {
  return {
    activeTabId: 'crossref',
    addressUrl: '',
    searchQuery: initialQuery,
    ezProxyPrefix: '',
    searchers: DEFAULT_QIQQA_WEB_SEARCHERS.map((s) => ({ ...s })),
  };
}

/** A Reader command asks for a new provider address, even for the same word.
 * A plain redraw keeps the address the user typed. */
export function startReaderWebLookup(state: QiqqaWebBrowserState, query: string, provider?: string) {
  state.searchQuery = query;
  if (provider) state.activeTabId = provider;
  state.generatedAddress = undefined;
}

// A prefix without a path or query can join the provider scheme to the host.
// Check the complete address against the intended proxy before showing it.
function validProxyPrefix(prefix: string) {
  if (!prefix) return true;
  const base = externalHttpUrl(prefix);
  const target = externalHttpUrl(prefix + DEFAULT_QIQQA_WEB_SEARCHERS[0].urlTemplate);
  return Boolean(base && target && new URL(base).origin === new URL(target).origin);
}

// Keep a hand-edited destination through a shell redraw, until the user changes
// the query, the provider or the proxy. Never silently open a fallback URL.
function syncAddress(state: QiqqaWebBrowserState, provider: WebSearcherDef) {
  const query = encodeURIComponent(state.searchQuery.trim());
  const generated = state.ezProxyPrefix + provider.urlTemplate.replace('{0}', query);
  if (state.generatedAddress !== generated) {
    state.generatedAddress = generated;
    state.addressUrl = generated;
  }
}

function preferences(state: QiqqaWebBrowserState) {
  return html`
    <h3>Search preferences</h3>
    <p>These settings apply to this session.</p>
    <label class="sw-label" for="web-ezproxy">Library EZproxy prefix (optional)</label>
    <input id="web-ezproxy" type="url" value="${state.ezProxyPrefix}" spellcheck="false"
      placeholder="https://ezproxy.university.edu/login?url=" aria-describedby="web-proxy-help web-proxy-error" />
    <p id="web-proxy-help">Folio adds this prefix to browser addresses only.</p>
    <p id="web-proxy-error" class="sw-warning" role="status"></p>
    <fieldset>
      <legend>Show these providers</legend>
      <div class="sw-choices">
        ${state.searchers.map((s, index) => html`
          <label for="web-choice-${s.id}">
            <input id="web-choice-${s.id}" type="checkbox" data-web-toggle="${index}" ${s.enabled && html`checked`} />
            ${s.title}
          </label>`)}
      </div>
    </fieldset>`;
}

function resultRows(records: ScholarlySniffCandidate[], print = false) {
  return html`<ol class="${print ? 'sw-print-records' : 'sw-records'}">
    ${records.map((record, index) => {
      const title = html`${record.title}${record.year ? html` (${record.year})` : ''}`;
      // The importer may assign another citation key. Show only source fields.
      return html`<li>
          <div>
            ${print ? html`<h2>${title}</h2>` : html`<h4>${title}</h4>`}
            ${record.authors && html`<p>${record.authors}</p>`}
            ${record.venue && html`<p><em>${record.venue}</em></p>`}
            ${record.doi && html`<p class="sw-citation">DOI ${record.doi}</p>`}
          </div>
          ${!print && html`<button type="button" class="aug-small-btn" data-web-import="${index}"
            aria-label="Add to library — ${record.title}">${icon('plus')} Add to library</button>`}
        </li>`;
    })}
  </ol>`;
}

/** Build a fresh, control-free snapshot outside the scrolling dock. Never copy
 * the surrounding Reader, the custom browser address or proxy preferences. */
function printResults(summary: string, records: ScholarlySniffCandidate[], onToast: (message: string) => void) {
  if (document.getElementById('sw-print-root')) return;
  const root = document.createElement('section');
  root.id = 'sw-print-root';
  setHtml(root, html`<h1>Crossref results</h1><p>${summary}</p>${resultRows(records, true)}`);
  document.body.appendChild(root);
  document.documentElement.classList.add('sw-printing');
  let active = true;
  const finish = () => {
    if (!active) return;
    active = false;
    window.removeEventListener('afterprint', finish);
    document.documentElement.classList.remove('sw-printing');
    root.remove();
  };
  window.addEventListener('afterprint', finish);
  try {
    window.print();
  } catch {
    finish();
    onToast('Could not open print preview. Try printing the results again.');
    return;
  }
  // Some desktop webviews return from the blocking dialog without afterprint.
  if (active) window.setTimeout(finish, 0);
}

export function renderQiqqaWebBrowserView(
  container: HTMLElement,
  state: QiqqaWebBrowserState,
  _onRerender: () => void,
  onImportCandidateToLibrary: (cand: ScholarlySniffCandidate) => void,
  onResolveIdentifierToLibrary: (ident?: string) => void,
  onToast: (msg: string) => void
) {
  // A reader command can replace the query or select a provider hidden in
  // preferences. Honor that destination this time without changing preferences.
  state.searchQuery = state.searchQuery.replace(/\r\n?|\n/g, ' ');
  if (state.search?.query !== state.searchQuery) state.search = undefined;
  if (!state.searchers.some((s) => s.id === state.activeTabId)) state.activeTabId = 'prefs';

  setHtml(container, html`
    <div class="scholarly-web"><div class="sw-desk">
      <aside class="sw-index">
        <h2>Search providers</h2>
        <p>Crossref shows records here. Other providers open in your browser.</p>
        <div class="sw-tabs" role="tablist" aria-label="Search providers" aria-orientation="vertical"></div>
      </aside>
      <section class="sw-paper" aria-labelledby="web-heading">
        <header class="sw-header">
          <h2 id="web-heading">Scholarly search</h2>
          <div class="sw-actions">
            <button type="button" class="aug-small-btn" id="web-grab-doi"
              title="Review a DOI, ISBN, PubMed ID or arXiv ID before adding the record">${icon('import')} Add by identifier</button>
            <button type="button" class="aug-small-btn" id="web-print" disabled>${icon('print')} Print results</button>
          </div>
        </header>
        <div class="sw-search" role="search" aria-label="Crossref">
          <label class="sw-label" for="web-q-input">Search query</label>
          <div class="sw-row">
            <input id="web-q-input" type="search" value="${state.searchQuery}" placeholder="Title, topic, author or DOI" />
            <button type="button" id="web-run-live" class="aug-small-btn primary">${icon('search')} Search Crossref</button>
          </div>
        </div>
        <div class="sw-slip" role="tabpanel" id="web-target"></div>
        <section class="sw-results" aria-labelledby="web-results-heading">
          <h3 id="web-results-heading">Crossref results</h3>
          <p id="web-status" role="status" aria-atomic="true"></p>
          <div id="web-records"></div>
        </section>
      </section>
    </div></div>`);

  const tabs = container.querySelector<HTMLElement>('.sw-tabs')!;
  const panel = container.querySelector<HTMLElement>('#web-target')!;
  const query = container.querySelector<HTMLInputElement>('#web-q-input')!;
  const run = container.querySelector<HTMLButtonElement>('#web-run-live')!;
  const print = container.querySelector<HTMLButtonElement>('#web-print')!;
  let shown: CrossrefSearch | undefined;
  const status = container.querySelector<HTMLElement>('#web-status')!;
  const rows = container.querySelector<HTMLElement>('#web-records')!;
  let updateAddress: (() => void) | undefined;

  function renderTabs() {
    const providers = state.searchers.filter((s) => s.enabled || s.id === state.activeTabId);
    const choices = [...providers, { id: 'prefs', title: 'Preferences' }];
    setHtml(tabs, html`${choices.map(({ id, title }) => html`
      <button type="button" role="tab" data-web-tab="${id}" id="web-tab-${id}" aria-controls="web-target"
        aria-selected="${String(state.activeTabId === id)}" tabindex="${state.activeTabId === id ? 0 : -1}">
        ${icon(id === 'prefs' ? 'settings' : id === 'crossref' ? 'search' : 'popout', 15)}
        ${title}
      </button>`)}`);
    const buttons = Array.from(tabs.querySelectorAll<HTMLButtonElement>('[data-web-tab]'));
    const select = (index: number) => {
      const id = choices[index].id;
      if (state.activeTabId === id) return;
      state.activeTabId = id;
      renderTabs();
      renderTarget();
      tabs.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
    };
    buttons.forEach((button, i) => {
      button.addEventListener('click', () => select(i));
      button.addEventListener('keydown', (event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const last = buttons.length - 1;
        let next: number;
        switch (event.key) {
          case 'ArrowDown': case 'ArrowRight': next = i === last ? 0 : i + 1; break;
          case 'ArrowUp': case 'ArrowLeft': next = i === 0 ? last : i - 1; break;
          case 'Home': next = 0; break;
          case 'End': next = last; break;
          default: return;
        }
        event.preventDefault();
        select(next);
      });
    });
  }

  function renderTarget() {
    panel.setAttribute('aria-labelledby', `web-tab-${state.activeTabId}`);
    const provider = state.searchers.find((s) => s.id === state.activeTabId);
    if (!provider) {
      updateAddress = undefined;
      setHtml(panel, preferences(state));
      const proxy = panel.querySelector<HTMLInputElement>('#web-ezproxy')!;
      const warning = panel.querySelector<HTMLElement>('#web-proxy-error')!;
      const updateProxy = () => {
        state.ezProxyPrefix = proxy.value.trim();
        const invalid = !validProxyPrefix(state.ezProxyPrefix);
        proxy.setAttribute('aria-invalid', String(invalid));
        warning.textContent = invalid ? 'Use the full HTTP or HTTPS prefix from your library, without a username or password.' : '';
      };
      proxy.addEventListener('input', updateProxy);
      updateProxy();
      panel.querySelectorAll<HTMLInputElement>('[data-web-toggle]').forEach((checkbox) => {
        checkbox.addEventListener('change', () => {
          state.searchers[Number(checkbox.dataset.webToggle)].enabled = checkbox.checked;
          renderTabs();
        });
      });
      return;
    }

    setHtml(panel, html`
      <div class="sw-destination">
        <h3>${icon('globe', 18)} <span id="web-target-name"></span></h3>
        <span id="web-target-host" dir="ltr"></span>
      </div>
      <div class="sw-address-label">
        <label class="sw-label" for="web-url-input">Web address</label>
        <button type="button" id="web-reset" hidden>Use provider address</button>
      </div>
      <div class="sw-row">
        <input id="web-url-input" type="url" dir="ltr" spellcheck="false"
          aria-describedby="web-target-host web-url-error" />
        <button type="button" class="aug-small-btn" id="web-open-ext">${icon('popout')} Open in browser</button>
      </div>
      <p class="sw-warning" id="web-url-error" role="status"></p>`);

    const address = panel.querySelector<HTMLInputElement>('#web-url-input')!;
    const reset = panel.querySelector<HTMLButtonElement>('#web-reset')!;
    const launch = panel.querySelector<HTMLButtonElement>('#web-open-ext')!;
    const name = panel.querySelector<HTMLElement>('#web-target-name')!;
    const destination = panel.querySelector<HTMLElement>('#web-target-host')!;
    const warning = panel.querySelector<HTMLElement>('#web-url-error')!;
    const updatePreview = () => {
      state.addressUrl = address.value;
      const custom = state.addressUrl !== state.generatedAddress;
      const invalidProxy = !custom && !validProxyPrefix(state.ezProxyPrefix);
      const href = invalidProxy ? '' : externalHttpUrl(state.addressUrl);
      name.textContent = custom ? 'Custom address' : provider.title;
      destination.textContent = href ? new URL(href).host : '';
      destination.title = href;
      address.setAttribute('aria-invalid', String(!href));
      launch.disabled = !href;
      reset.hidden = !custom;
      warning.textContent = invalidProxy ? 'Check the EZproxy prefix in Preferences.' :
        href ? '' : 'Enter an HTTP or HTTPS address without a username or password.';
      return href;
    };
    const openAddress = () => {
      const href = updatePreview();
      if (href) void openExternal(href, onToast);
    };
    reset.addEventListener('click', () => {
      address.value = state.generatedAddress!;
      updatePreview();
      address.focus();
    });
    address.addEventListener('input', updatePreview);
    address.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        openAddress();
      }
    });
    launch.addEventListener('click', openAddress);
    updateAddress = () => {
      syncAddress(state, provider);
      address.value = state.addressUrl;
      updatePreview();
    };
    updateAddress();
  }

  // Keep the query and provider controls mounted during a request. A shell
  // redraw can observe the same pending promise without making a second call.
  function renderResults() {
    const search = state.search;
    const busy = Boolean(search?.pending);
    print.disabled = true;
    shown = undefined;
    run.disabled = busy;
    rows.setAttribute('aria-busy', String(busy));
    rows.replaceChildren();
    status.classList.toggle('sw-warning', Boolean(search?.response?.error));
    if (!search) {
      status.textContent = 'Search Crossref to review records and add them to your library.';
      return;
    }
    if (search.pending) {
      status.textContent = `Searching Crossref for “${search.query}”…`;
      void search.pending.then((response) => {
        if (state.search !== search || search.query !== state.searchQuery) return;
        search.response = response;
        search.pending = undefined;
        if (rows.isConnected) renderResults();
      });
      return;
    }
    const { candidates, error } = search.response!;
    if (error) {
      status.textContent = `${error}. Try again or open the search in your browser.`;
      return;
    }
    if (!candidates.length) {
      status.textContent = `No matches for “${search.query}”. Try fewer words or a DOI.`;
      return;
    }
    status.textContent = `${candidates.length} ${candidates.length === 1 ? 'record' : 'records'} for “${search.query}”`;
    setHtml(rows, resultRows(candidates));
    shown = search;
    print.disabled = false;
    rows.querySelectorAll<HTMLButtonElement>('[data-web-import]').forEach((button) => {
      const record = candidates[Number(button.dataset.webImport)];
      button.addEventListener('click', () => {
        if (record && button.isConnected && state.search === search && state.searchQuery === search.query) {
          onImportCandidateToLibrary(record);
        }
      });
    });
  }

  const startSearch = () => {
    if (state.search?.pending) return;
    if (!state.searchQuery.trim()) {
      status.textContent = 'Enter a title, topic, author or DOI to search Crossref.';
      query.focus();
      return;
    }
    state.search = { query: state.searchQuery, pending: searchCrossref(state.searchQuery) };
    renderResults();
  };
  query.addEventListener('input', () => {
    if (state.searchQuery === query.value) return;
    state.searchQuery = query.value;
    state.search = undefined;
    updateAddress?.();
    renderResults();
  });
  query.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      startSearch();
    }
  });
  run.addEventListener('click', startSearch);
  print.addEventListener('click', () => {
    if (!print.isConnected || !shown?.response?.candidates.length || state.search !== shown ||
        shown.query !== state.searchQuery || shown.query !== query.value) return;
    printResults(status.textContent ?? '', shown.response.candidates, onToast);
  });
  // No override opens the shared identifier review dialog. It checks the
  // current library and waits for confirmation before adding the record.
  container.querySelector('#web-grab-doi')!.addEventListener('click', () => onResolveIdentifierToLibrary());
  renderTabs();
  renderTarget();
  renderResults();
}
