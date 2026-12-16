import './styles/research_discovery.css';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon, type IconName } from './icons';
import { copyTextReporting } from './copy_text';
import { openExternal } from './open_external';
import { openWebSearch } from './web_search_links';
import { downloadBlobFile } from './home_pro_util';
import { canFollowStep, type Studio } from './research_shared';
import {
  cards, coverage, fieldName, fields, fold, getCard, guideItems, kinds, labsQuestion, links, matches, transferNotes,
  modes, premise, subfields, suggestions, surprise, tokens, topics, type Mode,
} from './discovery_core';
import type { Finding, SearchVisit } from './discovery_records';
import { abstractClue, librarySearch, publicSearch, type Results } from './discovery_sources';
import {
  editFinding, exportBook, fieldOptions, findingDetails, fromGuide, fromLead, logSearch, notebook,
} from './discovery_notebook';
import { button, compass, coverageLine, external, fieldMap, guideSheet } from './discovery_sheets';

const pages = { guide: 'Guide', index: 'Field index', search: 'Sources', book: 'Notebook', trail: 'Trail' } as const;
type Page = keyof typeof pages;
const glyph: Record<Mode, IconName> = {
  field: 'globe', procedure: 'review', concept: 'book', assumption: 'filter', analogy: 'swap_h', transfer: 'sparkles',
};
const pageSize = 18;

export function mountDiscovery(host: HTMLElement, studio: Studio) {
  let tab: Page = 'guide';
  let mode: Mode = 'field';
  let filter = '', field = 0, selected = cards[0].id;
  let indexField = 0, subfield = '', topicFilter = '', offset = 0;
  let query = '', searchField = 0, searchMode: Mode = 'field', epoch = 0;
  let results: Results | undefined;
  let pending = false, status = '', shown = pageSize;
  let kind = '', bookFilter = '', compare: string[] = [];
  const seen = new Set([selected]);
  const book = () => notebook(studio);
  const explored = () => coverage(book()).fields;
  const current = () => host.isConnected && canFollowStep(studio, studio.project, '[data-project]');
  const toast = studio.options.onToast;
  const items = () => guideItems(mode, filter, field);
  const active = () => items().find(i => i.card.id === selected) || items()[0];
  const read = <T extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<T>(selector)!;

  function guide() {
    const list = items();
    const item = list.find(i => i.card.id === selected) || list[0];
    if (item) selected = item.card.id;
    return html`<div class="dc-modes" role="group" aria-label="Discovery modes">
      ${(Object.keys(modes) as Mode[]).map(m => html`<button data-mode="${m}" aria-pressed="${String(mode === m)}">
        ${icon(glyph[m], 17)}${modes[m][0]}</button>`)}
      </div>
      <div class="rs-heading-row dc-question"><div><h3>${modes[mode][1]}</h3>
        ${mode === 'transfer' && html`<small>Five comparisons ranked by insight, evidence and fit. The remaining suggestions are open leads.</small>`}
        ${mode === 'assumption' && html`<small>Questions and working premises are guide interpretations. See the sources for each discipline’s own account.</small>`}</div>
        ${button('surprise', 'Surprise me', 'sparkles', true)}</div>
      <div class="dc-split">
        <aside class="dc-paper dc-list" aria-label="Field guide">
          <form data-guide-filter>
            <div class="dc-input"><input type="search" name="filter" aria-label="Filter guide" placeholder="${mode === 'analogy' ? 'Try missing data or timing' : 'Find a word or field'}" value="${filter}">
              <button class="rs-button" aria-label="Filter entries">${icon('search')}</button></div>
            <select aria-label="Field in guide" name="field">${fieldOptions(field)}</select>
          </form>
          <div class="rs-heading-row"><small role="status">${list.length} ${mode === 'analogy' ? 'connections' : 'entries'}</small>
          ${(field !== 0 || !!filter) && html`<button class="rs-link" data-dc="clear">Reset</button>`}</div>
          <div class="dc-scroll">
          ${list.map(({ card: c, pair }) => html`<button class="dc-entry" data-card="${c.id}" aria-pressed="${String(c.id === selected)}">
            <strong>${mode === 'transfer' && transferNotes[c.id] && transferNotes[c.id].rank + ' · '}${pair?.relation || (mode === 'assumption' ? premise(c) : c.term)}</strong>
            <small>${pair ? c.term + ' × ' + pair.b.term : mode === 'assumption' ? c.term : c.tradition}</small>
          </button>`)}
          </div>
          <button class="rs-link" data-dc="browse">Browse all ${fields.length} fields ${icon('arrow_right')}</button>
        </aside>
        ${item ? guideSheet(item.card, mode, item.pair) : html`<div class="dc-paper dc-sheet"><h3>No guide entry matches</h3>
          <p>The guide is a curated starting point. Broaden the filter, browse the topic index or research this lead yourself.</p>
          <div class="rs-actions">${button('browse', 'Search field index', 'globe')}${button('lookup', 'Find sources', 'search')}</div></div>`}
      </div>`;
  }

  function index() {
    const available = subfields.filter(s => !indexField || s.fieldId === indexField);
    const group = subfields.find(s => s.id === subfield);
    const hits = suggestions(indexField, subfield, topicFilter);
    const title = group?.name || (indexField ? fieldName(indexField) : '');
    const matches = guideItems('field', '', indexField).length;
    const start = offset * pageSize;
    return html`<section class="dc-paper dc-sheet">
      <div class="rs-heading-row"><h2>Field index</h2>
        <span>${fields.length} fields · ${subfields.length} subfields · ${topics.length.toLocaleString()} topics</span></div>
      <p>Choose a field to narrow the list. Bars show topic counts. A check marks a field in your notebook or trail.</p>
      <div class="dc-index-grid"><div>
        <form class="dc-filters" data-topic-filter>
          <label>Field<select name="area">${fieldOptions(indexField)}</select></label>
          <label>Subfield<select name="branch"><option value="">All subfields</option>${available.map(s =>
            html`<option value="${s.id}" ${subfield === s.id && html`selected`}>${s.name} (${s.topics.length})</option>`)}</select></label>
          <label>Search topics or IDs<span class="dc-input"><input type="search" name="topic" value="${topicFilter}">
            <button class="rs-button" aria-label="Filter topics">${icon('search')}</button></span></label>
        </form>
        <div class="rs-actions">${button('unvisited', 'Try an unfamiliar field', 'sparkles')}
        ${(!!indexField || !!subfield || !!topicFilter) && button('reset-index', 'Reset')}</div>
        <div class="dc-block" data-hits tabindex="-1"><h3>${title || 'All topics'}</h3>
        <div class="rs-actions">${title && button('area-search', 'Research this area', 'search', true)}
          ${!!indexField && !!matches && button('area-guide', 'Field guide (' + matches + ')')}</div>
        <p role="status" class="rs-muted">${hits.length ? `${start + 1}–${Math.min(start + pageSize, hits.length)} of ${hits.length} topics`
          : group?.topics.length === 0 ? 'No topics assigned. Search the subfield itself.' : 'No matching topics. Try a broader term.'}</p></div>
        <div class="dc-topics">${hits.slice(start, start + pageSize).map(t => html`<button class="dc-entry" data-topic="${t.id}">
          <strong>${t.name}</strong><small>${t.id} · ${subfields.find(s => s.id === t.subfield)?.name}</small></button>`)}</div>
        <div class="rs-actions">${offset > 0 && button('prev', 'Previous', 'arrow_left')}
          ${start + pageSize < hits.length && button('next', 'Next', 'arrow_right')}</div>
        <div class="dc-cite">${external('https://help.openalex.org/data/topics/', 'OpenAlex topic classification')}
          <small>12 Dec 2026 snapshot · CC0 · Labels are research leads.</small></div>
      </div>${fieldMap(indexField, explored())}</div>
    </section>`;
  }

  function sources() {
    return html`<section class="dc-paper dc-sheet">
      <div class="rs-heading-row"><h2>Find sources</h2>${button('new', 'Record a discovery', 'plus')}</div>
      <p>${modes[searchMode][1]} ${searchField ? fieldName(searchField) : ''}</p>
      <form data-search-form>
        <label>Search terms<input name="query" type="search" required maxlength="500" value="${query}" placeholder="Enter a term, relationship or field"></label>
        <div class="rs-actions"><button class="rs-button is-primary" type="submit">${icon('library')}Search library</button>
          ${button('project', 'Search project')}<small>Metadata, abstracts and project excerpts · Excludes samples</small></div>
      </form>
      <div class="dc-example">
        <div class="dc-label">Public searches</div>
        <p>Only send terms you’re comfortable sharing. Online searches use the text above and your scholarly API settings.</p>
        <div class="rs-actions">${button('public', 'Search OpenAlex + Crossref', 'globe')}
          ${button('scholar', 'Google Scholar', 'popout')}</div>
        <details><summary>Ask Google Scholar Labs</summary>
          <p data-labs>${labsQuestion(searchMode, query)}</p><div class="rs-actions">${button('copy', 'Copy question', 'copy')}
          ${external('https://scholar.google.com/scholar_labs/search', 'Open Scholar Labs')}</div>
          <small>Paste the question there if your account has access.</small></details>
      </div>
      <div data-outcome>${outcome()}</div>
    </section>`;
  }

  function outcome() {
    if (!results) return html`<p role="status">${pending ? 'Looking up public records…' : status}</p>`;
    return html`<div class="rs-heading-row"><div tabindex="-1" data-count>
      <h3>${results.query}</h3><p role="status">${results.coverage}</p></div>
      ${button('record', 'Record search', 'bookmark')}</div>
      ${results.leads.length ? html`<p class="rs-muted">Check the original before interpreting. Abstract excerpts are automatic selections.</p>`
        : html`<p>Try a shorter phrase or another source. An empty search cannot establish novelty.</p>`}
      ${results.leads.slice(0, shown).map((l, i) => html`<article class="dc-result">
        <div class="dc-label">${l.origin}</div><h3>${l.title}</h3><small>${l.byline}</small>
        ${l.evidence && html`<p><b>Project excerpt · ${l.evidence.kind}</b> ${l.evidence.text}</p>`}
        ${l.abstract && html`<p><b>Abstract</b> · ${abstractClue(l.abstract, results!.query)}</p>`}
        <div class="rs-actions">${l.url && external(l.url, 'Original')}
          ${l.docId && button('open:' + i, 'Open in library', 'book')}
          ${button('save:' + i, 'Add to notebook', 'bookmark')}</div></article>`)}
      ${results.leads.length > shown && button('more', 'Show more records')}`;
  }

  function entry(e: Finding) {
    const linked = e.docId && studio.byId.has(e.docId);
    return html`<article class="dc-paper dc-sheet">
      <div class="rs-heading-row"><div class="dc-label">${kinds[e.kind]} · ${e.checked ? 'Source checked' : 'Unchecked lead'}</div>
        ${button('edit:' + e.id, 'Edit', 'ink')}</div>
      <h2>${e.title}</h2><p>${e.tradition || fieldName(e.fieldId)}</p>
      ${e.guideId && html`<small>Adapted from the field guide</small>`}
      ${findingDetails(e)}
      <div class="rs-actions">${e.url && external(e.url, 'Original')}
        ${linked ? button('reader:' + e.id, 'Open in library', 'book') : e.docId && html`<small>Library source unavailable</small>`}
        ${e.guideId && getCard(e.guideId) && button('origin:' + e.id, 'Field guide')}
        ${button('check:' + e.id, 'Check prior work', 'search')}</div>
    </article>`;
  }

  function saved() {
    const terms = tokens(bookFilter);
    const entries = book().entries.filter(e => (!kind || kind === e.kind) &&
      matches(fold([e.title, e.tradition, fieldName(e.fieldId), e.reference, e.meaning, e.distinction, e.assumption,
        e.interpretation, e.transfer, e.limit, e.precedent, e.next].join(' ')), terms));
    if (entries.length && !compare.length) compare = [entries[0].id];
    const selectedEntries = entries.filter(e => compare.includes(e.id));
    return html`<div class="rs-heading-row"><h2>Project notebook</h2>
      <div class="rs-actions">${button('new', 'New discovery', 'plus', true)}${button('export', 'Export Markdown', 'export')}</div></div>
      <form class="rs-actions" data-book-filter>
        <select name="kind" aria-label="Notebook section"><option value="">All sections</option>
          ${Object.entries(kinds).map(([k, title]) => html`<option value="${k}" ${k === kind && html`selected`}>${title}</option>`)}</select>
        <div class="dc-input"><input name="term" type="search" aria-label="Search notebook" value="${bookFilter}">
          <button class="rs-button" aria-label="Find in notebook">${icon('search')}</button></div>
        <small>Choose up to two entries to compare. Export includes the whole notebook and trail.</small>
      </form>
      ${entries.length ? html`<div class="dc-split">
        <aside class="dc-paper dc-list"><div class="dc-scroll">${entries.map(e => html`<button data-compare="${e.id}" class="dc-entry"
          aria-pressed="${String(compare.includes(e.id))}"><strong>${e.title}</strong><small>${kinds[e.kind]} · ${e.tradition || fieldName(e.fieldId)}</small></button>`)}</div></aside>
        <div class="dc-columns dc-saved">${selectedEntries.length ? selectedEntries.map(entry) : html`<p>Select a discovery to read it.</p>`}</div>
      </div>` : html`<div class="dc-paper dc-sheet"><p>${book().entries.length ? 'No matching discoveries. Clear the filter or choose another section.' :
        'Start with a guide entry, a source in your library or a discovery of your own.'}</p>
        <div class="rs-actions">${button('tab:guide', 'Browse guide', 'book')}${button('tab:search', 'Find sources', 'search')}</div></div>`}`;
  }

  function trail() {
    const visited = explored();
    const next = book().entries.filter(e => e.next);
    return html`<section class="dc-paper dc-sheet">
      <div class="rs-heading-row"><h2>Search trail</h2>${button('export', 'Export Markdown', 'export')}</div>
      <h3>${visited.size} of ${fields.length} fields recorded</h3>
      <p>Each number is an OpenAlex field. Check marks show where you saved a discovery or logged a search. Choose a number to explore.</p>
      ${coverageLine(visited)}
      <div class="rs-actions">${button('unvisited', 'Try an unfamiliar field', 'sparkles', true)}${button('tab:index', 'Field index')}</div>
      <details><summary>Five follow-up searches from the guide</summary>
        <p>The guide draws on disciplinary references, source texts and management studies. These suggestions are for further checking. They have not run against your library or Scholar Labs.</p>
        ${Object.entries(transferNotes).map(([id, note]) => html`<button class="dc-entry" data-follow="${id}">
          <strong>${note.query}</strong><small>${getCard(id).term} · ${note.verdict}</small></button>`)}
      </details>
      ${next.length > 0 && html`<h3>Next in your notebook</h3>${next.map(e => html`<button class="dc-entry" data-dc="entry:${e.id}">
        <strong>${e.next}</strong><small>${e.title}</small></button>`)}`}
      ${book().visits.length ? book().visits.map(v => html`<article class="dc-result">
        <div class="dc-label">${v.date.slice(0, 10)} · ${fieldName(v.fieldId)} · ${v.mode === 'comparison' ? 'Shared word' : modes[v.mode][0]}</div>
        <h3>${v.query}</h3><small>${v.coverage}</small>${v.next && html`<p>${v.next}</p>`}
        ${button('rerun:' + v.id, 'Revisit query', 'search')}</article>`) : html`<p>Use Record search after a lookup to keep the query and your next step here.</p>`}
    </section>`;
  }

  const screens: Record<Page, () => SafeHtml> = { guide, index, search: sources, book: saved, trail };
  function paint(focus = '') {
    if (!host.isConnected) return;
    const top = read('.dc-scroll')?.scrollTop ?? 0;
    setHtml(host, html`<div class="dc">
      <div class="rs-heading-row dc-head"><div class="rs-actions">${compass()}<div>
        <h2>Across disciplines</h2><small>${book().entries.length} saved · ${explored().size} of ${fields.length} fields recorded</small>
      </div></div>
      <div class="rs-actions" role="group" aria-label="Discovery pages">${(Object.keys(pages) as Page[]).map(p =>
        html`<button data-dc="tab:${p}" aria-pressed="${String(p === tab)}">${pages[p]}</button>`)}</div></div>
      ${screens[tab]()}
    </div>`);
    if (read('.dc-scroll')) read('.dc-scroll').scrollTop = top;
    if (focus) read(focus)?.focus();
    const chosen = read('.dc-scroll [aria-pressed=true]');
    if (chosen && focus === '[data-sheet]') {
      const rail = read('.dc-scroll');
      rail.scrollTop = chosen.offsetTop - 5;
    }
  }
  function go(page: Page) {
    if (tab === 'search' && pending) { epoch++; pending = false; }
    tab = page;
    paint(`.dc-head [data-dc="tab:${tab}"]`);
  }
  function openCard(id: string, m: Mode = 'field') {
    tab = 'guide'; mode = m; selected = id; field = 0; filter = ''; seen.add(id);
    paint('[data-sheet]');
  }
  function area(id: number, text = '') {
    indexField = id; subfield = ''; offset = 0; topicFilter = text;
    go('index');
  }
  function resetResults() {
    epoch++; results = undefined; pending = false; status = ''; shown = pageSize;
  }
  function lookup(text: string, id: number, m = mode) {
    resetResults();
    tab = 'search'; searchField = id; query = text.slice(0, 500); searchMode = m;
    paint('[name=query]');
  }
  function showEntry(id: string) {
    bookFilter = ''; kind = ''; compare = [id]; go('book');
  }
  function readyQuery() {
    const input = read<HTMLInputElement>('[name=query]');
    query = input.value.trim();
    if (tokens(query).length) return true;
    toast('Enter search terms first.');
    input.focus();
    return false;
  }
  async function search(scope: 'public' | 'project' | 'library') {
    if (!readyQuery()) return;
    if (pending && scope === 'public') { toast('A public search is already in progress.'); return; }
    resetResults();
    const version = epoch;
    const live = () => epoch === version && tab === 'search' && current();
    const draw = () => setHtml(read('[data-outcome]'), outcome());
    pending = true;
    draw();
    try {
      const found = scope === 'public' ? await publicSearch(query, studio.options.docs) :
        librarySearch(query, scope === 'project' ? studio.paperDocs : studio.options.docs, studio.project.evidence,
          scope === 'project' ? 'Project' : 'Library');
      if (live()) results = found;
    } catch {
      if (live()) status = 'Search interrupted. Check the query and connection and try again.';
    } finally {
      if (epoch === version) {
        pending = false;
        if (live()) {
          draw();
          if (scope !== 'public') read('[data-count]')?.focus();
        }
      }
    }
  }
  function rerun(v: SearchVisit) {
    lookup(v.query, v.fieldId, v.mode === 'comparison' ? 'concept' : v.mode);
  }
  function action(button: HTMLButtonElement) {
    if (!current()) return;
    const d = button.dataset;
    if (d.public) { void openExternal(d.public, toast); return; }
    if (d.mode) {
      mode = d.mode as Mode;
      selected = ''; field = 0; filter = '';
      paint(`[data-mode="${mode}"]`);
      return;
    }
    if (d.card) {
      selected = d.card; seen.add(selected);
      paint('[data-sheet]');
      return;
    }
    if (d.field || d.indexField) { area(Number(d.field || d.indexField)); return; }
    if (d.topic) {
      const t = topics.find(t => t.id === d.topic)!;
      lookup(t.name, t.fieldId, 'field');
      return;
    }
    if (d.follow) { lookup(transferNotes[d.follow].query, 14, 'transfer'); return; }
    if (d.query) { lookup(d.query, 14, 'transfer'); return; }
    if (d.compare) {
      const id = d.compare;
      compare = compare.includes(id) ? (compare.length > 1 ? compare.filter(k => k !== id) : compare) : [...compare.slice(-1), id];
      paint(`[data-compare="${CSS.escape(id)}"]`);
      return;
    }
    const [name, id] = (d.dc || '').split(/:(.*)/s);
    const saved = () => book().entries.find(e => e.id === id)!;
    const lead = () => results!.leads[Number(id)];
    switch (name) {
      case 'tab': go(id as Page); break;
      case 'surprise': {
        const c = surprise(book(), seen, selected);
        if (seen.size >= cards.length) seen.clear();
        openCard(c.id);
        break;
      }
      case 'clear': field = 0; filter = ''; paint('[name=filter]'); break;
      case 'browse': area(field, filter); break;
      case 'lookup': lookup(filter || fieldName(field), field); break;
      case 'reset-index': area(0); break;
      case 'unvisited': {
        const recorded = explored();
        const all = fields.filter(f => f.id !== indexField);
        const fresh = all.filter(f => !recorded.has(f.id));
        const pool = fresh.length ? fresh : all;
        area(pool[Math.floor(Math.random() * pool.length)].id);
        break;
      }
      case 'area-guide': mode = 'field'; filter = ''; selected = ''; field = indexField; go('guide'); break;
      case 'area-search': lookup(subfields.find(s => s.id === subfield)?.name || fieldName(indexField), indexField, 'field'); break;
      case 'prev': case 'next': offset += name === 'prev' ? -1 : 1; paint('[data-hits]'); break;
      case 'keep': {
        const item = active();
        editFinding(studio, fromGuide(item.card, mode, item.pair), showEntry);
        break;
      }
      case 'read': openCard(id); break;
      case 'connect': {
        const pair = links.find(l => l.a.id === id || l.b.id === id);
        if (pair) openCard(pair.a.id, 'analogy');
        break;
      }
      case 'sources': {
        const c = getCard(id);
        lookup(c.term, c.senses ? field : c.fieldId, mode === 'transfer' ? 'field' : mode);
        break;
      }
      case 'prior': lookup(getCard(id).term + ' management', 14, 'transfer'); break;
      case 'project': case 'public': void search(name); break;
      case 'scholar': if (readyQuery()) openWebSearch('scholar', query); break;
      case 'copy': if (readyQuery()) void copyTextReporting(labsQuestion(searchMode, query), 'Question copied.', toast); break;
      case 'new': editFinding(studio, tab === 'search' ? { title: query, fieldId: searchField,
        kind: searchMode === 'field' ? 'concept' : searchMode } : {}, showEntry); break;
      case 'more': {
        const old = shown; shown += pageSize;
        setHtml(read('[data-outcome]'), outcome());
        read(`[data-dc="save:${old}"]`)?.focus();
        break;
      }
      case 'save': editFinding(studio, fromLead(lead(), searchField, searchMode), showEntry); break;
      case 'open': {
        const { docId, evidence } = lead();
        studio.options.onOpen(docId, evidence?.page, evidence?.text, evidence?.pdfId);
        break;
      }
      case 'record': logSearch(studio, results!, searchField, searchMode, () => go('trail')); break;
      case 'rerun': rerun(book().visits.find(v => v.id === id)!); break;
      case 'entry': showEntry(id); break;
      case 'reader': studio.options.onOpen(saved().docId); break;
      case 'edit': editFinding(studio, saved(), showEntry); break;
      case 'origin': openCard(saved().guideId, links.some(l => l.a.id === saved().guideId) && saved().kind === 'analogy' ? 'analogy' : 'field'); break;
      case 'check': lookup(saved().title + ' management', 14, 'transfer'); break;
      case 'export':
        if (!book().visits.length && !book().entries.length) toast('Save a discovery or record a search before exporting.');
        else downloadBlobFile('Across disciplines.md', exportBook(book()), 'text/markdown;charset=utf-8');
        break;
    }
  }

  function filterForm(form: HTMLFormElement) {
    const data = new FormData(form);
    if (form.hasAttribute('data-guide-filter')) {
      filter = String(data.get('filter')); field = Number(data.get('field')); selected = '';
      paint('[name=filter]');
    } else if (form.hasAttribute('data-topic-filter')) {
      offset = 0;
      topicFilter = String(data.get('topic')); subfield = String(data.get('branch'));
      const f = Number(data.get('area'));
      if (indexField !== f) subfield = '';
      indexField = f || subfields.find(s => s.id === subfield)?.fieldId || 0;
      paint('[name=topic]');
    } else if (form.hasAttribute('data-book-filter')) {
      kind = String(data.get('kind')); bookFilter = String(data.get('term'));
      compare = [];
      paint('[name=term]');
    } else if (form.hasAttribute('data-search-form')) void search('library');
  }

  host.addEventListener('submit', event => {
    event.preventDefault();
    if (current()) filterForm(event.target as HTMLFormElement);
  });
  host.addEventListener('change', event => {
    const select = event.target;
    if (select instanceof HTMLSelectElement && select.form && current()) filterForm(select.form);
  });
  host.addEventListener('input', event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (input.name === 'query') {
      resetResults();
      query = input.value;
      read('[data-labs]').textContent = labsQuestion(searchMode, query);
      setHtml(read('[data-outcome]'), outcome());
    }
  });
  host.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    if (button?.isConnected && (button.type === 'button' || !button.form)) action(button);
  });
  paint();
}
