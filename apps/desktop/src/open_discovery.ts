// v1.1.0 Open Discovery tab: optional 1-click live enrichment from OpenAlex, Semantic Scholar,
// arXiv, PubMed, Unpaywall and DOI into a local cache. Network calls happen only when the user
// presses "Search sources" / "Find open PDF"; every filter keystroke runs over the cache offline.

import { fetchScholarlyText } from './scholarly_fetch';
import { isPlausibleEmail, loadScholarlyApiSettings, saveScholarlyApiSettings } from './scholarly_api_settings';
import { openWebSearch, WEB_SEARCH_SITES } from './web_search_links';
import { asRecord, loadLocalJson, saveLocalJson, tryWriteLocal } from './local_store';
import {
  buildOpenCitekey,
  createEmptyOpenCache,
  filterOpenWorks,
  mergeIntoCache,
  normalizeDoi,
  OPEN_SOURCES,
  parseArxivAtom,
  parseCrossrefWorksForCache,
  parseDoiCslJson,
  parseOpenAlexResults,
  parsePubmedSummary,
  parseSemanticScholarResults,
  parseUnpaywall,
  type OpenDiscoveryCache,
  type OpenFilter,
  type OpenSourceId,
  type OpenWork,
} from './open_discovery_core';
import { html, safeUrl, setHtml } from './html_util';

const CACHE_KEY = 'folio_open_discovery_v1';

export function loadOpenDiscoveryCache(): OpenDiscoveryCache {
  return loadLocalJson(
    CACHE_KEY,
    'Open Discovery cache',
    (v) => {
      const raw = asRecord(v) as OpenDiscoveryCache | null;
      return raw && raw.version === 1 && raw.works ? { ...createEmptyOpenCache(), ...raw } : null;
    },
    createEmptyOpenCache
  );
}

function saveCache(c: OpenDiscoveryCache) {
  if (tryWriteLocal(CACHE_KEY, JSON.stringify(c))) return;
  // Quota: keep the newest half, and report if even that does not fit.
  const all = Object.values(c.works).sort((a, b) => b.fetchedAt - a.fetchedAt);
  saveLocalJson(
    CACHE_KEY,
    { ...c, works: Object.fromEntries(all.slice(0, Math.ceil(all.length / 2)).map((w) => [w.key, w])) },
    'the Open Discovery cache'
  );
}

const fetchText = (url: string, accept?: string) => fetchScholarlyText(url, accept);

/** The contact email (Settings) or, from before it existed, the one saved for Unpaywall. */
function contactEmail(cache: OpenDiscoveryCache): string {
  return loadScholarlyApiSettings().contactEmail || cache.unpaywallEmail;
}

async function searchSource(src: OpenSourceId, q: string, cache: OpenDiscoveryCache): Promise<OpenWork[]> {
  const enc = encodeURIComponent(q);
  switch (src) {
    case 'openalex':
      return parseOpenAlexResults(JSON.parse(await fetchText(`https://api.openalex.org/works?search=${enc}&per-page=25`)));
    case 'crossref':
      return parseCrossrefWorksForCache(
        JSON.parse(
          await fetchText(
            `https://api.crossref.org/works?query.bibliographic=${enc}&rows=20&select=DOI,title,author,issued,published-print,published-online,container-title,type,abstract,URL,is-referenced-by-count`
          )
        )
      );
    case 'semanticscholar':
      return parseSemanticScholarResults(
        JSON.parse(
          await fetchText(
            `https://api.semanticscholar.org/graph/v1/paper/search?query=${enc}&limit=20&fields=title,year,venue,authors,externalIds,citationCount,openAccessPdf,abstract,url`
          )
        )
      );
    case 'arxiv':
      return parseArxivAtom(await fetchText(`https://export.arxiv.org/api/query?search_query=all:${enc}&max_results=20`));
    case 'pubmed': {
      const ids = JSON.parse(
        await fetchText(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=20&term=${enc}`)
      ) as { esearchresult?: { idlist?: string[] } };
      const list = ids.esearchresult?.idlist ?? [];
      if (!list.length) return [];
      return parsePubmedSummary(
        JSON.parse(await fetchText(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${list.join(',')}`))
      );
    }
    case 'doi': {
      const doi = normalizeDoi(q);
      if (!/^10\.\d{4,9}\//.test(doi)) return [];
      const w = parseDoiCslJson(JSON.parse(await fetchText(`https://doi.org/${doi}`, 'application/vnd.citationstyles.csl+json')));
      return w ? [w] : [];
    }
    case 'unpaywall': {
      const doi = normalizeDoi(q);
      const email = contactEmail(cache);
      if (!email || !/^10\.\d{4,9}\//.test(doi)) return [];
      const w = parseUnpaywall(
        JSON.parse(await fetchText(`https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(email)}`))
      );
      return w ? [w] : [];
    }
  }
}

export interface OpenDiscoveryCtx {
  libraryDois: Set<string>;
  onImport: (w: OpenWork, citekey: string) => void;
  onToast: (msg: string) => void;
  /** Library records still missing a DOI, authors or year, and a way to look them up. */
  incompleteCount?: number;
  onLookupIncomplete?: () => void;
}

interface ViewState {
  query: string;
  sources: OpenSourceId[];
  filter: OpenFilter;
  busy: boolean;
  status: string;
}

const view: ViewState = {
  query: '',
  sources: ['openalex', 'crossref', 'semanticscholar', 'arxiv', 'pubmed'],
  filter: { text: '', source: 'all', oaOnly: false, yearMin: null, sort: 'relevance' },
  busy: false,
  status: '',
};

export function renderOpenDiscoveryTab(container: HTMLElement, ctx: OpenDiscoveryCtx) {
  const cache = loadOpenDiscoveryCache();
  const settings = loadScholarlyApiSettings();
  const email = contactEmail(cache);
  const t0 = performance.now();
  const results = filterOpenWorks(cache, view.filter);
  const filterMs = performance.now() - t0;
  const total = Object.keys(cache.works).length;
  const isDoiQuery = /^\s*(https?:\/\/(dx\.)?doi\.org\/|doi:)?10\.\d{4,9}\//i.test(view.query);

  setHtml(container, html`
    <div class="od-root" style="display:flex;flex-direction:column;height:100%;min-height:0;background:var(--q-surface);color:var(--q-text);">
      <div class="aug-toolbar-tray od-toolbar">
        <form id="od-search-form" class="od-search" role="search" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;flex:1 1 340px;min-width:0;max-width:100%;">
          <label for="od-q" class="sr-only">Search open scholarly sources</label>
          <input id="od-q" value="${view.query}" placeholder="Topic, title, author… or a DOI" style="flex:1 1 200px;min-width:0;padding:6px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);" />
          <button type="submit" class="aug-small-btn primary" style="white-space:nowrap;" ${view.busy ? 'disabled' : ''}>${view.busy ? 'Searching…' : 'Search sources'}</button>
        </form>
        <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px;align-items:center;">
          ${OPEN_SOURCES.map(
            (s) => html`<label title="${s.license}" style="display:inline-flex;gap:4px;align-items:center;">
              <input type="checkbox" data-od-src="${s.id}" ${view.sources.includes(s.id) ? 'checked' : ''} ${s.needsEmail && !email ? 'disabled' : ''}/>${s.label}</label>${s.needsEmail && !email ? html` <button type="button" class="q-hyperlink" data-od-set-email>Set email to enable</button>` : ''}`
          )}
        </div>
      </div>
      <div role="status" aria-live="polite" style="padding:6px 10px;font-size:12px;color:var(--q-muted);">
        ${view.status || 'Network is used only when you press Search sources. Filters below run over the local cache.'}
        ${isDoiQuery ? ' DOI detected: DOI and Unpaywall lookups apply.' : ''}
      </div>
      <div class="od-filters" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:4px 10px 8px;border-bottom:1px solid var(--q-verydark);font-size:12px;">
        <label for="od-filter">Filter cache</label>
        <input id="od-filter" value="${view.filter.text}" placeholder="words in title, authors, venue, abstract" style="min-width:180px;flex:1;padding:4px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);" />
        <label>Source <select id="od-fsrc"><option value="all">All</option>${OPEN_SOURCES.map((s) => html`<option value="${s.id}" ${view.filter.source === s.id ? 'selected' : ''}>${s.label}</option>`)}</select></label>
        <label>From year <input id="od-year" type="number" min="1900" max="2100" value="${view.filter.yearMin ?? ''}" style="width:72px;"/></label>
        <label><input type="checkbox" id="od-oa" ${view.filter.oaOnly ? 'checked' : ''}/> Open-access PDF only</label>
        <label>Sort <select id="od-sort">
          <option value="relevance" ${view.filter.sort === 'relevance' ? 'selected' : ''}>Relevance</option>
          <option value="year" ${view.filter.sort === 'year' ? 'selected' : ''}>Newest</option>
          <option value="cited" ${view.filter.sort === 'cited' ? 'selected' : ''}>Most cited</option></select></label>
        <span style="margin-left:auto;" title="Filtered locally in ${filterMs.toFixed(2)} ms with 0 network calls">${results.length} of ${total} saved results · offline filter</span>
      </div>
      <div class="od-web" role="group" aria-label="Search the web" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:6px 10px;font-size:12px;border-bottom:1px solid var(--q-verydark);">
        <span>Same search elsewhere:</span>
        ${WEB_SEARCH_SITES.map((w) => html`<button type="button" class="aug-small-btn" data-od-web="${w.id}" title="${w.hint}">${w.label} ↗</button>`)}
        ${
          ctx.onLookupIncomplete && ctx.incompleteCount
            ? html`<button type="button" class="aug-small-btn" data-od-lookup-incomplete style="margin-left:auto;" title="Looks each one up in Crossref and OpenAlex and fills only empty fields of confident matches">Fill in details for ${ctx.incompleteCount} incomplete record${ctx.incompleteCount === 1 ? '' : 's'}</button>`
            : ''
        }
      </div>
      <details id="od-email-details" style="padding:4px 10px;font-size:12px;">
        <summary>Contact email and OpenAlex key (optional; stored on this computer)</summary>
        <p style="margin:4px 0;">The email goes only to Crossref (its “polite” pool, so lookups are faster and more reliable) and to Unpaywall, whose terms require one. A free OpenAlex key raises OpenAlex’s daily limit. Use a lab or generic address if you prefer.</p>
        <label>Contact email <input id="od-email" type="email" value="${email}" placeholder="lab@university.edu" style="margin:4px 0;padding:4px;min-width:220px;" /></label>
        <label>OpenAlex key <input id="od-oakey" type="password" autocomplete="off" value="${settings.openAlexApiKey}" placeholder="optional" style="margin:4px 0;padding:4px;min-width:160px;" /></label>
        <label><input type="checkbox" id="od-auto" ${settings.lookupOnImport ? 'checked' : ''}/> Look up details automatically after importing a PDF</label>
        <button class="aug-small-btn" id="od-email-save">Save</button>
      </details>
      <ol class="od-results" style="list-style:none;margin:0;padding:6px 10px;overflow:auto;flex:1;min-height:0;">
        ${
          results.length
            ? results
                .slice(0, 200)
                .map((w) => {
                  const inLib = Boolean(w.doi && ctx.libraryDois.has(w.doi));
                  return html`<li class="od-item" style="padding:8px 0;border-bottom:1px dashed var(--q-verydark);">
                  <div style="font-weight:700;font-size:13px;">${w.title}</div>
                  <div style="font-size:12px;color:var(--q-muted);">${w.authors.slice(0, 4).join(', ')}${w.authors.length > 4 ? ' et al.' : ''} · ${w.venue || '—'} · ${w.year ?? 'n.d.'}${w.citedBy !== null ? html` · cited ${w.citedBy}` : ''}${w.doi ? html` · doi:${w.doi}` : ''}</div>
                  <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-top:2px;">Sources: ${w.sources.map((s) => html`<span class="od-src-chip">${OPEN_SOURCES.find((x) => x.id === s)?.label ?? s}</span> `)}
                    ${w.oaPdfUrl ? html`<span class="od-src-chip" style="font-weight:700;">Open-access PDF ✓</span>` : ''}</div>
                  ${w.abstract ? html`<details style="font-size:12px;margin-top:3px;"><summary>Abstract</summary>${w.abstract.slice(0, 1600)}</details>` : ''}
                  <div style="display:flex;gap:6px;margin-top:4px;flex-wrap:wrap;">
                    <button class="aug-small-btn ${inLib ? '' : 'primary'}" data-od-import="${w.key}" ${inLib ? 'disabled' : ''}>${inLib ? 'In library ✓' : '+ Add to library'}</button>
                    ${w.doi && !w.oaPdfUrl && email ? html`<button class="aug-small-btn" data-od-oa="${w.doi}">Find open PDF (Unpaywall)</button>` : ''}
                    ${safeUrl(w.oaPdfUrl) ? html`<a class="aug-small-btn" href="${safeUrl(w.oaPdfUrl)}" target="_blank" rel="noopener noreferrer">Open PDF ↗</a>` : ''}
                    ${safeUrl(w.url) ? html`<a class="aug-small-btn" href="${safeUrl(w.url)}" target="_blank" rel="noopener noreferrer">Landing page ↗</a>` : ''}
                  </div>
                </li>`;
                })
            : html`<li style="color:var(--q-muted);padding:16px 0;">${total ? 'No cached works match these filters.' : 'Your open discovery cache is empty. Search a topic or paste a DOI to enrich it.'}</li>`
        }
      </ol>
    </div>`);

  const rerender = () => renderOpenDiscoveryTab(container, ctx);
  container.querySelector('#od-search-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    view.query = (container.querySelector('#od-q') as HTMLInputElement).value.trim();
    if (!view.query) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      view.status = 'You are offline. Showing cached results only.';
      view.filter.text = view.query;
      rerender();
      return;
    }
    view.busy = true;
    view.status = `Searching ${view.sources.length} source(s)…`;
    rerender();
    const doiQuery = /10\.\d{4,9}\//.test(view.query);
    const srcs = Array.from(new Set<OpenSourceId>([...view.sources, ...(doiQuery ? (['doi', 'unpaywall'] as OpenSourceId[]) : [])]));
    let current = loadOpenDiscoveryCache();
    const outcomes = await Promise.allSettled(srcs.map((s) => searchSource(s, view.query, current)));
    let added = 0;
    let enriched = 0;
    const failed: string[] = [];
    const fetched: OpenWork[] = [];
    outcomes.forEach((o, i) => {
      if (o.status === 'fulfilled') fetched.push(...o.value);
      else failed.push(OPEN_SOURCES.find((s) => s.id === srcs[i])?.label ?? srcs[i]);
    });
    const merged = mergeIntoCache(current, fetched, { q: view.query, sources: srcs, at: Date.now() });
    current = merged.cache;
    added = merged.added;
    enriched = merged.enriched;
    saveCache(current);
    view.busy = false;
    view.filter.text = doiQuery ? '' : view.query;
    view.status = `Added ${added} new and enriched ${enriched} cached work(s).${failed.length ? ` Unavailable right now: ${failed.join(', ')} (cached results still shown).` : ''}`;
    ctx.onToast(view.status);
    rerender();
  });
  container.querySelectorAll<HTMLInputElement>('[data-od-src]').forEach((cb) =>
    cb.addEventListener('change', () => {
      const id = cb.dataset.odSrc as OpenSourceId;
      view.sources = cb.checked ? Array.from(new Set([...view.sources, id])) : view.sources.filter((s) => s !== id);
    })
  );
  const filterInput = container.querySelector<HTMLInputElement>('#od-filter');
  filterInput?.addEventListener('input', () => {
    view.filter.text = filterInput.value;
    const pos = filterInput.selectionStart;
    rerender();
    const again = container.querySelector<HTMLInputElement>('#od-filter');
    again?.focus();
    if (pos !== null) again?.setSelectionRange(pos, pos);
  });
  container.querySelector<HTMLSelectElement>('#od-fsrc')?.addEventListener('change', (e) => {
    view.filter.source = (e.target as HTMLSelectElement).value as OpenFilter['source'];
    rerender();
  });
  container.querySelector<HTMLSelectElement>('#od-sort')?.addEventListener('change', (e) => {
    view.filter.sort = (e.target as HTMLSelectElement).value as OpenFilter['sort'];
    rerender();
  });
  container.querySelector<HTMLInputElement>('#od-year')?.addEventListener('change', (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    view.filter.yearMin = Number.isFinite(v) && v > 1800 ? v : null;
    rerender();
  });
  container.querySelector<HTMLInputElement>('#od-oa')?.addEventListener('change', (e) => {
    view.filter.oaOnly = (e.target as HTMLInputElement).checked;
    rerender();
  });
  container.querySelector('[data-od-set-email]')?.addEventListener('click', () => {
    const det = container.querySelector<HTMLDetailsElement>('#od-email-details');
    if (det) det.open = true;
    container.querySelector<HTMLInputElement>('#od-email')?.focus();
  });
  container.querySelector('#od-email-save')?.addEventListener('click', () => {
    const typed = (container.querySelector('#od-email') as HTMLInputElement).value.trim();
    const key = (container.querySelector('#od-oakey') as HTMLInputElement).value.trim();
    if (typed && !isPlausibleEmail(typed)) {
      ctx.onToast('That email address does not look complete; nothing was saved.');
      return;
    }
    if (key && !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      ctx.onToast('That OpenAlex key has unexpected characters; nothing was saved.');
      return;
    }
    const next = { contactEmail: typed, openAlexApiKey: key, lookupOnImport: (container.querySelector('#od-auto') as HTMLInputElement).checked };
    if (!saveScholarlyApiSettings(next)) return;
    const c = loadOpenDiscoveryCache();
    if (c.unpaywallEmail) {
      // The email now lives in the shared settings.
      c.unpaywallEmail = '';
      saveCache(c);
    }
    ctx.onToast(`Saved. ${next.contactEmail ? 'Crossref and Unpaywall get your contact email.' : 'No contact email is sent.'}${next.lookupOnImport ? ' New PDFs are looked up after import.' : ''}`);
    rerender();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-od-web]').forEach((b) =>
    b.addEventListener('click', () => {
      const q = (container.querySelector('#od-q') as HTMLInputElement).value.trim() || view.query;
      if (!openWebSearch(b.dataset.odWeb!, q)) ctx.onToast('Type a search first.');
    })
  );
  container.querySelector('[data-od-lookup-incomplete]')?.addEventListener('click', () => ctx.onLookupIncomplete?.());
  container.querySelectorAll<HTMLButtonElement>('[data-od-import]').forEach((b) =>
    b.addEventListener('click', () => {
      const w = loadOpenDiscoveryCache().works[b.dataset.odImport!];
      if (!w) return;
      ctx.onImport(w, buildOpenCitekey(w));
      if (w.doi) ctx.libraryDois.add(w.doi);
      rerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-od-oa]').forEach((b) =>
    b.addEventListener('click', async () => {
      b.disabled = true;
      b.textContent = 'Looking up…';
      try {
        const c = loadOpenDiscoveryCache();
        const found = await searchSource('unpaywall', b.dataset.odOa!, c);
        saveCache(mergeIntoCache(c, found).cache);
        ctx.onToast(found[0]?.oaPdfUrl ? 'Open-access PDF found' : 'No open-access copy listed by Unpaywall');
      } catch {
        ctx.onToast('Unpaywall is unreachable right now (offline?)');
      }
      rerender();
    })
  );
}
