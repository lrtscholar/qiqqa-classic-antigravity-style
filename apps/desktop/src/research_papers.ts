// Research Studio's local paper explorer. The parent owns project membership and evidence writes.
import type { DocRecord } from './bridge';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import type { ReportHighlight } from './reader_annotation_changes';
import { isSampleDoc } from './sample_library';
import { loadSynthesisMatrixState } from './synthesis_matrix';
import {
  annotationSources, filterPapers, indexPapers, matchPapers, sameSavedPassage, type PaperFilters, type PaperMatch, type PaperSource,
} from './research_papers_core';
import { inspectPaper, paperDetailHtml, type PaperSection } from './research_papers_detail';

export interface ResearchPapersOptions {
  libraryId: string;
  /** Active library, with trashed or hidden papers already removed by the shell. */
  docs: DocRecord[];
  /** Called only for visible papers in Annotations. */
  getExtra: (doc: DocRecord) => DocExtraUserMeta;
  readAnnotations?: (doc: DocRecord) => Promise<ReportHighlight[] | undefined>;
  /** Unique within the active library and across library switches. */
  projectId: string;
  question: string;
  paperIds: string[];
  /** An explicit jump resets remembered filters and reveals this paper. */
  initialDocId?: string;
  /** A guide or queue shortcut starts without a saved comparison or filters. */
  initialScope?: 'library' | 'project';
  onOpen: (docId: string, page?: number, quote?: string, pdfId?: string) => void;
  /** False means saving failed, so membership and ranks must remain unchanged. */
  onTogglePaper: (docId: string, include: boolean) => Promise<boolean>;
  /** Opens an editor. A capture becomes evidence only after the user saves it. */
  onCapture: (source: PaperSource, verify?: () => Promise<boolean>) => void;
  onFocus: (docId: string) => void;
  onCompareMatrix: () => void;
  onOpenLibrary?: () => void;
  onToast: (message: string) => void;
}

const PAGE_SIZE = 20;
const MAX_STAGES = 40;

interface PapersView {
  filters: PaperFilters;
  page: number;
  selected?: string;
  comparison?: { id: string; previous: PaperFilters; page: number };
  section: PaperSection;
  sourcePage: number;
}

// A return from the Reader or Matrix can restore the current project view without retaining any paper objects.
let lastView: { projectId: string; state: PapersView } | undefined;

function defaultFilters(scope: 'library' | 'project' = 'library'): PaperFilters {
  return { scope, query: '', stage: '', favourites: false, order: 'best' };
}

function papersToolbar(stages: string[], filters: PaperFilters): SafeHtml {
  return html`<div class="rs-papers-toolbar">
    <label class="rs-papers-search">
      ${icon('search', 17)}
      <input type="search" data-rp-search aria-label="Search papers" placeholder="Title, author, year, tag or DOI"
        title="Search titles, authors, years, tags, stages, venues, DOIs and citation keys" value="${filters.query}">
    </label>
    <select data-rp-stage aria-label="Reading stage">
      <option value="">Any stage</option>
      ${stages.slice(0, MAX_STAGES).map((stage) => html`<option value="${stage}" ${filters.stage === stage && html`selected`}>${stage}</option>`)}
      ${stages.length > MAX_STAGES && html`<option disabled>Search for other stages</option>`}
    </select>
    <select data-rp-order aria-label="Sort papers">
      <option value="best">Best match</option>
      <option value="newest">Newest first</option>
      <option value="oldest">Oldest first</option>
      <option value="title">Title A–Z</option>
      <option value="rating">Highest rated</option>
    </select>
    <button type="button" class="rs-button" data-rp-faves aria-pressed="${String(filters.favourites)}">${icon('star')} Favourites</button>
    <button type="button" class="rs-button" data-rp-reset>Clear filters</button>
  </div>`;
}

function paperRow(row: PaperMatch, selected: boolean, included: boolean, showRating: boolean): SafeHtml {
  const doc = row.entry.doc;
  const title = doc.title || 'Untitled paper';
  const rating = showRating && (doc.rating > 0 ? `${doc.rating}/5` : 'Unrated');
  const byline = [rating, doc.year, doc.authors_display].filter(Boolean).join(' · ');
  const name = [title, doc.year, doc.citekey].filter(Boolean).join(', ');
  const membership = included ? `Remove ${name} from project` : `Add ${name} to project`;
  return html`<li class="rs-papers-row">
    <button type="button" class="rs-papers-result" data-rp-view="${doc.id}" aria-label="View ${name}" aria-current="${String(selected)}">
      <strong class="${title.trim().split(/\s+/).length <= 3 ? 'rs-papers-short' : ''}" title="${title}">${title}</strong>
      ${byline && html`<span class="rs-papers-byline" title="${byline}">${byline}</span>`}
      ${isSampleDoc(doc.id) && html`<span class="rs-papers-sample">Sample library</span>`}
      ${row.reasons[0] && html`<span class="rs-papers-reason" title="${row.reasons[0]}">${row.reasons[0]}</span>`}
    </button>
    <button type="button" class="rs-papers-add" data-rp-member="${doc.id}" aria-pressed="${String(included)}"
      aria-label="${membership}" title="${membership}">${icon(included ? 'review' : 'plus', 17)}</button>
  </li>`;
}

function emptyResults(view: PapersView): string {
  const f = view.filters;
  if (f.query || f.stage || f.favourites) return 'No papers match these filters.';
  if (f.scope === 'project') return 'Choose papers from the library to add them to this project.';
  if (f.scope === 'discover') {
    return view.comparison
      ? 'No other papers share title terms, tags or author names with this paper.'
      : 'No additional matches. Add a paper or refine your project question to find connections.';
  }
  return 'No other papers available.';
}

/** Empty means capture the whole passage. A conflicting selection must never fall back to another text. */
function selectedPassage(button: HTMLButtonElement): string | null {
  const passage = button.closest('[data-rp-origin]')?.querySelector('.rs-papers-passage');
  const selection = button.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed) return '';
  if (!passage || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0);
  if (passage.contains(range.commonAncestorContainer)) {
    const selected = range.toString();
    return selected.trim() ? selected : null;
  }
  const passages = button.closest('[data-rp-detail]')?.querySelectorAll('.rs-papers-passage') ?? [];
  return [...passages].some((node) => range.intersectsNode(node)) ? null : '';
}

function revealResult(results: HTMLElement, target: HTMLElement | null) {
  if (!target || !results.contains(target)) return;
  const frame = results.getBoundingClientRect();
  const row = target.getBoundingClientRect();
  if (row.top < frame.top) results.scrollTop += row.top - frame.top - 8;
  else if (row.bottom > frame.bottom) results.scrollTop += row.bottom - frame.bottom + 8;
}

export function mountResearchPapers(host: HTMLElement, options: ResearchPapersOptions): void {
  if (!options.docs.length) {
    setHtml(host, html`<section class="rs-papers rs-papers-empty">
      <p>Add papers to this library to start comparing sources.</p>
      ${options.onOpenLibrary && html`<button type="button" class="rs-button" data-rp-library>Open library</button>`}
    </section>`);
    host.querySelector('[data-rp-library]')?.addEventListener('click', () => options.onOpenLibrary?.());
    return;
  }

  const entries = indexPapers(options.docs);
  const members = new Set(options.paperIds);
  const stages = [...new Set(options.docs.map((d) => d.reading_stage).filter(Boolean))].sort();
  const remembered = lastView?.projectId === options.projectId && !options.initialDocId && !options.initialScope;
  const view: PapersView = remembered && lastView
    ? structuredClone(lastView.state)
    : { filters: defaultFilters(options.initialScope), page: 0, section: 'overview', selected: options.initialDocId, sourcePage: 0 };
  if (view.comparison && !entries.some((e) => e.doc.id === view.comparison?.id)) {
    view.filters = view.comparison.previous;
    view.page = view.comparison.page;
    view.comparison = undefined;
    view.selected = undefined;
    view.sourcePage = 0;
    options.onToast('The first paper is no longer available. The comparison has ended.');
  }
  if (view.filters.stage && !stages.slice(0, MAX_STAGES).includes(view.filters.stage)) view.filters.stage = '';
  lastView = { projectId: options.projectId, state: view };

  setHtml(host, html`<section class="rs-papers" aria-label="Explore library papers">
    <div data-rp-filters>${papersToolbar(stages, view.filters)}</div>
    <div data-rp-context></div>
    <p role="alert" data-rp-error hidden>Could not save this change. Project membership is unchanged.</p>
    <div class="rs-papers-body">
      <div class="rs-papers-catalog">
        <div class="rs-papers-scopes" role="group" aria-label="Paper list">
          <button type="button" class="rs-button" data-rp-scope="library">Library</button>
          <button type="button" class="rs-button" data-rp-scope="project">Project</button>
          <button type="button" class="rs-button" data-rp-scope="discover">Discover</button>
        </div>
        <div class="rs-papers-pager">
          <span role="status" data-rp-count></span>
          <button type="button" class="rs-button" aria-label="Previous papers" data-rp-step="-1">${icon('arrow_left')}</button>
          <button type="button" class="rs-button" aria-label="Next papers" data-rp-step="1">${icon('arrow_right')}</button>
        </div>
        <div data-rp-results></div>
      </div>
      <div class="rs-papers-detail" data-rp-detail></div>
    </div>
  </section>`);
  const root = host.querySelector<HTMLElement>('.rs-papers')!;
  const search = root.querySelector<HTMLInputElement>('[data-rp-search]')!;
  const stage = root.querySelector<HTMLSelectElement>('[data-rp-stage]')!;
  const order = root.querySelector<HTMLSelectElement>('[data-rp-order]')!;
  const favourites = root.querySelector<HTMLButtonElement>('[data-rp-faves]')!;
  const context = root.querySelector<HTMLElement>('[data-rp-context]')!;
  const error = root.querySelector<HTMLElement>('[data-rp-error]')!;
  const results = root.querySelector<HTMLElement>('[data-rp-results]')!;
  const detail = root.querySelector<HTMLElement>('[data-rp-detail]')!;
  const count = root.querySelector<HTMLElement>('[data-rp-count]')!;
  const prev = root.querySelector<HTMLButtonElement>('[data-rp-step="-1"]')!;
  const next = root.querySelector<HTMLButtonElement>('[data-rp-step="1"]')!;
  const sources: PaperSource[] = [];
  let matches: PaperMatch[] = [];
  let byId = new Map<string, PaperMatch>();
  let rows: PaperMatch[] = [];
  let detailRequest = 0;

  function rank() {
    matches = view.comparison
      ? matchPapers(entries, '', new Set([view.comparison.id]))
      : matchPapers(entries, options.question, members);
    byId = new Map(matches.map((m) => [m.entry.doc.id, m]));
  }

  function paintDetail() {
    const request = ++detailRequest;
    sources.length = 0;
    const papers = [view.comparison?.id, view.selected].flatMap((id) => id && byId.has(id) ? [byId.get(id)!] : []);
    detail.hidden = !papers.length;
    if (!papers.length) {
      detail.replaceChildren();
      return;
    }
    const matrix = view.section === 'matrix' ? loadSynthesisMatrixState(options.libraryId) : undefined;
    const read = view.section === 'annotations' ? options.readAnnotations : undefined;
    const verified = new Map<DocRecord, ReportHighlight[]>();
    const render = (annotationStatus?: 'loading' | 'failed') => {
      const restore = detail.contains(document.activeElement) && document.activeElement?.hasAttribute('data-rp-section');
      sources.length = 0;
      setHtml(detail, paperDetailHtml({
        sheets: papers.map((paper) => {
          const doc = paper.entry.doc;
          const extra = view.section === 'annotations' && annotationStatus !== 'loading' ? options.getExtra(doc) : undefined;
          return inspectPaper(paper, extra, matrix, read ? verified.get(doc) ?? [] : undefined);
        }),
        members, canCompare: entries.length > 1, comparing: Boolean(view.comparison),
        section: view.section, sourcePage: view.sourcePage, annotationStatus,
        register: (source) => sources.push(source) - 1,
      }));
      if (restore) detail.querySelector<HTMLButtonElement>('[data-rp-section][aria-pressed="true"]')?.focus({ preventScroll: true });
    };
    if (!read) return render();
    render('loading');
    // Only the one or two visible papers need a live read. A slow response
    // must never replace a newer selection or another project.
    void (async () => {
      for (const { entry: { doc } } of papers) {
        const marks = await read(doc);
        if (request !== detailRequest || !root.isConnected) return;
        if (marks) verified.set(doc, marks);
      }
      render(verified.size === papers.length ? undefined : 'failed');
    })();
  }

  async function capture(button: HTMLButtonElement, source: PaperSource, selection: string) {
    const selected = selection ? { ...source, text: selection } : source;
    if (!source.nativeAnnotation) return options.onCapture(selected);
    const doc = byId.get(source.docId)?.entry.doc;
    if (!doc || !options.readAnnotations || button.getAttribute('aria-busy') === 'true') return;
    const read = options.readAnnotations;
    // Compare the full displayed source, including its native identity and
    // version. Recheck at the project write lock as well as on this click.
    const verify = async () => {
      const marks = await read(doc);
      return !!marks && annotationSources(doc, options.getExtra(doc), marks).some((candidate) =>
        sameSavedPassage(source, candidate));
    };
    button.setAttribute('aria-busy', 'true');
    try {
      const current = await verify();
      if (!button.isConnected) return;
      if (current) options.onCapture(selected, verify);
      else {
        options.onToast('Could not verify this saved annotation. Check the latest annotations before capturing it.');
        paintDetail();
      }
    } finally {
      button.removeAttribute('aria-busy');
    }
  }

  function paintResults(resetScroll: boolean) {
    const start = view.page * PAGE_SIZE;
    const page = rows.slice(start, start + PAGE_SIZE);
    if (!page.some((row) => row.entry.doc.id === view.selected)) {
      view.selected = view.comparison ? undefined : page[0]?.entry.doc.id;
      view.sourcePage = 0;
    }
    count.textContent = rows.length ? `${start + 1}–${start + page.length} of ${rows.length}` : '0 papers';
    prev.disabled = view.page === 0;
    next.disabled = start + page.length >= rows.length;
    prev.hidden = next.hidden = rows.length <= PAGE_SIZE;
    setHtml(results, page.length
      ? html`<ul class="rs-papers-list">${page.map((row) => paperRow(
        row, row.entry.doc.id === view.selected, members.has(row.entry.doc.id), view.filters.order === 'rating'
      ))}</ul>`
      : html`<p class="rs-papers-empty">${emptyResults(view)}</p>`);
    if (resetScroll) results.scrollTop = 0;
    paintDetail();
  }

  // A peer saved notes without changing the catalog. Keep the search, filters and active
  // project editor intact, and refresh only the annotation sheets showing that paper.
  detail.addEventListener('folio:paper-details', (event) => {
    const changed = (event as CustomEvent<Set<string>>).detail;
    if (view.section !== 'annotations' || ![view.selected, view.comparison?.id].some((id) => id && changed.has(id))) return;
    const active = detail.contains(document.activeElement) ? document.activeElement : null;
    const section = active?.getAttribute('data-rp-section');
    paintDetail();
    if (section) detail.querySelector<HTMLButtonElement>('[data-rp-section][aria-pressed="true"]')?.focus({ preventScroll: true });
  });

  function updateFilters(keepSelection = false) {
    const f = view.filters;
    if (search.value !== f.query) search.value = f.query;
    stage.value = f.stage;
    order.value = f.order;
    favourites.setAttribute('aria-pressed', String(f.favourites));
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-rp-scope]')) {
      button.setAttribute('aria-pressed', String(button.dataset.rpScope === f.scope));
      if (button.dataset.rpScope === 'discover') button.textContent = view.comparison ? 'Related' : 'Discover';
    }
    const pinned = view.comparison && byId.get(view.comparison.id)?.entry.doc;
    setHtml(context, pinned
      ? html`<div class="rs-papers-context"><span>Compare with <strong>${pinned.title || 'Untitled paper'}</strong></span>
          <button type="button" class="rs-button" data-rp-end>End comparison</button></div>`
      : f.scope === 'discover'
        ? html`<p class="rs-papers-context">Other library papers matching your question or project through title words, tags or author names.</p>`
        : html``);
    rows = filterPapers(matches, members, f, view.comparison?.id);
    const selectionIndex = keepSelection ? rows.findIndex((row) => row.entry.doc.id === view.selected) : -1;
    const lastPage = Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1);
    view.page = selectionIndex >= 0 ? Math.floor(selectionIndex / PAGE_SIZE) : keepSelection ? Math.min(lastPage, view.page) : 0;
    if (!keepSelection && !view.comparison) view.selected = undefined;
    paintResults(!keepSelection);
  }

  function resetComparison() {
    const comparison = view.comparison;
    if (!comparison) return;
    view.selected = comparison.id;
    view.filters = comparison.previous;
    view.page = comparison.page;
    view.comparison = undefined;
    view.sourcePage = 0;
    rank();
    updateFilters(true);
    revealResult(results, results.querySelector('[aria-current="true"]'));
    detail.querySelector<HTMLButtonElement>('[data-rp-compare]')?.focus();
  }

  async function toggleMember(id: string, fromList: boolean) {
    const include = !members.has(id);
    const trigger = document.activeElement;
    const saved = await options.onTogglePaper(id, include);
    if (!root.isConnected) return;
    const restoreFocus = document.activeElement === trigger && !document.querySelector('[aria-modal="true"]');
    error.hidden = saved;
    if (!saved) return;
    if (include) members.add(id);
    else members.delete(id);
    const leavesList = (!include && view.filters.scope === 'project')
      || (include && view.filters.scope === 'discover' && !view.comparison);
    const index = leavesList ? rows.findIndex((row) => row.entry.doc.id === id) : -1;
    const adjacent = index < 0 ? undefined : (rows[index + 1] ?? rows[index - 1])?.entry.doc.id;
    if (leavesList && !view.comparison && view.selected === id) {
      view.selected = adjacent;
      view.sourcePage = 0;
    }
    if (!view.comparison) rank();
    updateFilters(true);
    if (!restoreFocus) return;
    const buttons = (fromList ? results : detail).querySelectorAll<HTMLButtonElement>('[data-rp-member]');
    const visible = results.querySelectorAll<HTMLButtonElement>('[data-rp-view]');
    const nextFocus = [...buttons].find((button) => button.dataset.rpMember === id)
      ?? [...visible].find((button) => button.dataset.rpView === adjacent) ?? visible[0] ?? search;
    revealResult(results, nextFocus);
    nextFocus.focus();
  }

  search.addEventListener('input', () => {
    view.filters.query = search.value;
    updateFilters();
  });
  stage.addEventListener('change', () => {
    view.filters.stage = stage.value;
    updateFilters();
  });
  order.addEventListener('change', () => {
    view.filters.order = order.value as PaperFilters['order'];
    updateFilters();
  });
  // Keep the range intact when clicking Capture in browsers that clear selection on focus.
  detail.addEventListener('mousedown', (event) => {
    const capture = (event.target as Element).closest<HTMLButtonElement>('[data-rp-capture]');
    if (event.button === 0 && capture && selectedPassage(capture) !== '') event.preventDefault();
  });
  root.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!button) return;
    const action = button.dataset;
    if (action.rpView) {
      view.selected = action.rpView;
      view.sourcePage = 0;
      for (const result of results.querySelectorAll<HTMLButtonElement>('[data-rp-view]')) {
        result.setAttribute('aria-current', String(result === button));
      }
      paintDetail();
      const back = detail.querySelector<HTMLButtonElement>('[data-rp-back]');
      if (back?.offsetHeight) {
        back.focus({ preventScroll: true });
        detail.scrollIntoView({ block: 'start' });
      } else if (detail.getBoundingClientRect().top < -50) {
        detail.scrollIntoView({ block: 'start' });
      }
    } else if (action.rpBack !== undefined) {
      const result = results.querySelector<HTMLButtonElement>('[aria-current="true"]') ?? search;
      revealResult(results, result);
      result.focus({ preventScroll: true });
      search.scrollIntoView({ block: 'start' });
    } else if (action.rpScope) {
      view.filters.scope = action.rpScope as PaperFilters['scope'];
      updateFilters();
    } else if (action.rpFaves !== undefined) {
      view.filters.favourites = !view.filters.favourites;
      updateFilters();
    } else if (action.rpReset !== undefined) {
      view.filters = defaultFilters();
      updateFilters();
      search.focus();
    } else if (action.rpStep) {
      view.page += Number(action.rpStep);
      paintResults(true);
      results.querySelector<HTMLButtonElement>('[data-rp-view]')?.focus();
    } else if (action.rpCompare) {
      view.comparison = { id: action.rpCompare, previous: view.filters, page: view.page };
      view.filters = defaultFilters();
      rank();
      updateFilters();
      search.focus();
    } else if (action.rpEnd !== undefined) {
      resetComparison();
    } else if (action.rpSection || action.rpRetry !== undefined) {
      view.section = (action.rpSection ?? 'annotations') as PaperSection;
      view.sourcePage = 0;
      paintDetail();
      detail.querySelector<HTMLButtonElement>('[data-rp-section][aria-pressed="true"]')?.focus({ preventScroll: true });
    } else if (action.rpSourceStep) {
      view.sourcePage = Number(action.rpTo);
      paintDetail();
      const steps = detail.querySelectorAll<HTMLButtonElement>('[data-rp-source-step]:enabled');
      ([...steps].find((b) => b.dataset.rpSourceStep === action.rpSourceStep) ?? steps[0])?.focus();
    } else if (action.rpMember) {
      toggleMember(action.rpMember, results.contains(button));
    } else if (action.rpOpen) {
      options.onOpen(action.rpOpen, action.rpPage ? Number(action.rpPage) : undefined, undefined, action.rpFile);
    } else if (action.rpCapture !== undefined) {
      const source = sources[Number(action.rpCapture)];
      const passage = selectedPassage(button);
      if (passage === null) {
        options.onToast('Select text in one passage and use its own Capture button.');
        return;
      }
      void capture(button, source, passage);
    } else if (action.rpNote) {
      options.onCapture({ docId: action.rpNote, text: '', kind: 'Reading note' });
    } else if (action.rpFocus) {
      options.onFocus(action.rpFocus);
    } else if (action.rpMatrix !== undefined) {
      options.onCompareMatrix();
    }
  });
  rank();
  if (options.initialDocId && !byId.has(options.initialDocId)) options.onToast('That paper is unavailable in this library.');
  updateFilters(true);
  revealResult(results, results.querySelector('[aria-current="true"]'));
}
