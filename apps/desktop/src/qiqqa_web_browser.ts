// Clean-sheet port of Classic Qiqqa Web Browser & 12 Scholarly Searchers (`WebBrowserHostControl.xaml` + `WebSearcherPreferenceControl.xaml`).

import { type ScholarlySniffCandidate } from './crossref_core';
import { html, rawHtml, safeUrl, setHtml } from './html_util';
import { renderToolbarButtonHtml } from './qiqqa_widgets';
import { searchCrossref } from './qiqqa_sniffer';

// ============================================================================
// 3. QIQQA WEB BROWSER & 12 SCHOLARLY SEARCHERS (`WebBrowserHostControl.xaml`)
// ============================================================================

export interface WebSearcherDef {
  id: string;
  title: string;
  urlTemplate: string;
  enabled: boolean;
}

export const DEFAULT_QIQQA_WEB_SEARCHERS: WebSearcherDef[] = [
  { id: 'crossref', title: 'Crossref Live API', urlTemplate: 'https://search.crossref.org/?q={0}', enabled: true },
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

export interface QiqqaWebBrowserState {
  activeTabId: string; // 'prefs' or searcher id
  addressUrl: string;
  searchQuery: string;
  ezProxyPrefix: string;
  searchers: WebSearcherDef[];
  liveResults: ScholarlySniffCandidate[];
  loading: boolean;
}

export function createDefaultWebBrowserState(initialQuery = ''): QiqqaWebBrowserState {
  return {
    activeTabId: 'crossref',
    addressUrl: 'https://scholar.google.com',
    searchQuery: initialQuery || 'local-first research active recall FSRS',
    ezProxyPrefix: '',
    searchers: DEFAULT_QIQQA_WEB_SEARCHERS.map((s) => ({ ...s })),
    liveResults: [],
    loading: false,
  };
}

export function renderQiqqaWebBrowserView(
  container: HTMLElement,
  wState: QiqqaWebBrowserState,
  onRerender: () => void,
  onImportCandidateToLibrary: (cand: ScholarlySniffCandidate) => void,
  onResolveIdentifierToLibrary: (ident: string) => void,
  onToast: (msg: string) => void
) {
  const enabledSearchers = wState.searchers.filter((s) => s.enabled);
  const activeSearcher = enabledSearchers.find((s) => s.id === wState.activeTabId) ?? enabledSearchers[0];
  const resolvedUrl = activeSearcher
    ? (wState.ezProxyPrefix ? wState.ezProxyPrefix : '') +
      activeSearcher.urlTemplate.replace('{0}', encodeURIComponent(wState.searchQuery))
    : wState.addressUrl;

  setHtml(container, html`
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <!-- WebBrowserHostControl.xaml: Top Navigation & Searcher Bar -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left" style="flex:1;gap:6px;">
          ${rawHtml(renderToolbarButtonHtml({
            id: 'web-run-live',
            iconName: 'search',
            caption: 'Search\nScholar',
            tooltip: 'Execute scholarly search across active Qiqqa Web Searchers.',
          }))}
          <div style="display:flex;flex-direction:column;gap:3px;flex:1;min-width:260px;">
            <div style="display:flex;gap:4px;align-items:center;">
              <span style="width:95px;font-weight:600;">Search Query:</span>
              <input id="web-q-input" type="text" value="${wState.searchQuery}" style="flex:1;padding:3px 6px;border:1px solid var(--q-veryverydark);background:var(--q-surface);" placeholder="Enter paper title, topic, author, DOI, or arXiv ID..." />
            </div>
            <div style="display:flex;gap:4px;align-items:center;">
              <span style="width:95px;color:var(--q-muted);">Web Address:</span>
              <input id="web-url-input" type="text" value="${resolvedUrl}" style="flex:1;padding:2px 6px;border:1px solid var(--q-verydark);background:var(--q-surface);font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
              <button class="aug-small-btn" id="web-open-ext" title="Open URL in system browser">Open External ↗</button>
            </div>
          </div>
          <span class="aug-spacer"></span>
          ${rawHtml(renderToolbarButtonHtml({
            id: 'web-grab-doi',
            iconName: 'import',
            caption: 'Grab DOI /\narXiv to Lib',
            tooltip: 'Capture a DOI or arXiv identifier directly into your active Qiqqa library.',
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'web-print',
            iconName: 'print',
            caption: 'Print',
            tooltip: 'Print current Web Searcher results.',
          }))}
        </div>
      </div>

      <!-- Searcher Tab Strip (Cog Preferences + Enabled Qiqqa Web Searchers) -->
      <div class="q-sub-tabs">
        <button class="q-sub-tab ${wState.activeTabId === 'prefs' ? 'active' : ''}" data-web-tab="prefs" title="Configure Qiqqa Web Searchers & University EZProxy">⚙ Searcher Preferences</button>
        ${enabledSearchers
          .map(
            (s) =>
              html`<button class="q-sub-tab ${wState.activeTabId === s.id ? 'active' : ''}" data-web-tab="${s.id}">${s.title}</button>`
          )
          }
      </div>

      <!-- Tab Content -->
      <div style="flex:1;overflow-y:auto;padding:12px;background:var(--q-surface);">
        ${
          wState.activeTabId === 'prefs'
            ? html`
          <div style="max-width:740px;display:flex;flex-direction:column;gap:10px;">
            <div style="font-size:14px;font-weight:700;">Qiqqa Web Searcher Preferences &amp; University EZProxy</div>
            <div style="padding:8px 10px;border:1px solid var(--q-veryverydark);background:var(--q-light);">
              <label style="font-weight:700;display:block;margin-bottom:4px;">University Library EZProxy Prefix (optional):</label>
              <input id="web-ezproxy" type="text" value="${wState.ezProxyPrefix}" placeholder="e.g. https://ezproxy.university.edu/login?url=" style="width:100%;padding:4px 6px;border:1px solid var(--q-veryverydark);" />
            </div>
            <div style="border:1px solid var(--q-veryverydark);padding:8px;">
              <div style="font-weight:700;margin-bottom:6px;">Active Web Searcher Tabs (12 Classic Qiqqa Engines):</div>
              ${wState.searchers
                .map(
                  (s, idx) => html`
                <label style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;border-bottom:1px solid var(--q-light);">
                  <span><input type="checkbox" data-web-toggle="${idx}" ${s.enabled ? 'checked' : ''} /> <strong>${s.title}</strong></span>
                  <code style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${s.urlTemplate}</code>
                </label>`
                )
                }
            </div>
          </div>`
            : html`
          <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;margin-bottom:10px;background:var(--q-light);border:1px solid var(--q-veryverydark);">
            <div>
              <strong>${activeSearcher?.title ?? 'Scholarly Search'}</strong> — Target URL:
              <a href="${safeUrl(resolvedUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--q-link);">${resolvedUrl.slice(0, 82)}…</a>
            </div>
            <a href="${safeUrl(resolvedUrl)}" target="_blank" rel="noopener noreferrer" class="aug-small-btn">Launch in Browser ↗</a>
          </div>
          ${
            wState.loading
              ? html`<div style="padding:28px;text-align:center;color:var(--q-muted);">Querying live scholarly index for "${wState.searchQuery}"…</div>`
              : wState.liveResults.length === 0
                ? html`<div style="padding:24px;text-align:center;color:var(--q-muted);">
                    Press <strong>Search Scholar</strong> (or Enter in Search Query) to pull live bibliographic records with 1-click import into your Qiqqa Library!
                  </div>`
                : wState.liveResults
                    .map(
                      (r, i) => html`
                  <div style="padding:10px 12px;margin-bottom:8px;border:1px solid var(--q-veryverydark);background:var(--q-verylight);display:flex;justify-content:space-between;gap:12px;align-items:center;">
                    <div>
                      <div style="font-weight:700;font-size:13px;color:var(--q-link);">${r.title} (${r.year ?? 'n.d.'})</div>
                      <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-top:2px;">${r.authors} — <em>${r.venue}</em></div>
                      ${r.doi ? html`<div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);font-family:Consolas,monospace;">DOI: ${r.doi} · @${r.citekey}</div>` : ''}
                    </div>
                    <button class="aug-small-btn primary" data-web-import="${i}">+ Grab into Qiqqa Library</button>
                  </div>`
                    )
                    
          }`
        }
      </div>
    </div>
  `);

  const execSearch = async () => {
    wState.loading = true;
    onRerender();
    const res = await searchCrossref(wState.searchQuery);
    wState.liveResults = res.candidates;
    wState.loading = false;
    if (res.error) {
      onToast(`${res.error}. Nothing was imported.`);
      onRerender();
      return;
    }
    const engineLabel = activeSearcher?.title ?? 'Crossref';
    onToast(
      activeSearcher && activeSearcher.id !== 'crossref'
        ? `Fetched ${wState.liveResults.length} scholarly record(s) + ready to launch ${engineLabel}`
        : `Found ${wState.liveResults.length} scholarly record(s) for "${wState.searchQuery}"`
    );
    onRerender();
  };

  const qInput = container.querySelector<HTMLInputElement>('#web-q-input');
  qInput?.addEventListener('input', () => {
    wState.searchQuery = qInput.value;
    const nextUrl = activeSearcher
      ? (wState.ezProxyPrefix ? wState.ezProxyPrefix : '') +
        activeSearcher.urlTemplate.replace('{0}', encodeURIComponent(wState.searchQuery))
      : wState.addressUrl;
    const urlInp = container.querySelector<HTMLInputElement>('#web-url-input');
    if (urlInp) urlInp.value = nextUrl;
  });
  qInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void execSearch();
  });
  container.querySelector('#web-run-live')?.addEventListener('click', () => void execSearch());
  container.querySelector('#web-open-ext')?.addEventListener('click', () => {
    const curUrl =
      container.querySelector<HTMLInputElement>('#web-url-input')?.value || resolvedUrl;
    const url = safeUrl(curUrl);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else onToast('Only http and https addresses can be opened.');
  });
  container.querySelector('#web-print')?.addEventListener('click', () => window.print());
  container.querySelector('#web-grab-doi')?.addEventListener('click', () => {
    const ident = window.prompt(
      'Enter DOI (e.g. 10.1145/3534678.3539081) or arXiv ID (e.g. 2504.10258) to grab into your Qiqqa Library:',
      wState.searchQuery
    );
    if (ident?.trim()) onResolveIdentifierToLibrary(ident.trim());
  });

  container.querySelectorAll<HTMLButtonElement>('[data-web-tab]').forEach((btn) =>
    btn.addEventListener('click', () => {
      wState.activeTabId = btn.dataset.webTab!;
      onRerender();
    })
  );
  container.querySelector<HTMLInputElement>('#web-ezproxy')?.addEventListener('change', (e) => {
    wState.ezProxyPrefix = (e.target as HTMLInputElement).value.trim();
    onRerender();
  });
  container.querySelectorAll<HTMLInputElement>('[data-web-toggle]').forEach((chk) =>
    chk.addEventListener('change', () => {
      const idx = Number(chk.dataset.webToggle);
      if (wState.searchers[idx]) wState.searchers[idx].enabled = chk.checked;
      onRerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-web-import]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const cand = wState.liveResults[Number(btn.dataset.webImport)];
      if (cand) onImportCandidateToLibrary(cand);
    })
  );
}
