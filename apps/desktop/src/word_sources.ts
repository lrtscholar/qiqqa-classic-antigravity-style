import type { DocRecord, WordDocumentModelDto } from './bridge';
import { html, setHtml } from './html_util';
import { icon } from './icons';
import { isSampleDoc } from './sample_library';
import { wordCitationPlan, wordOccurrence, type wordSourceIndex, type WordCitationPlan } from './word_citation_plan';
import type { ReviewSite } from './word_review';

type Tool = 'cited' | 'find' | 'outline';
type Jump = { block: number; start: number; text: string };
type Occurrence = WordCitationPlan['spans'][number];
export type WordSourceState = {
  tab: Tool;
  query: string;
  open?: boolean;
  page: number;
  issuePage?: number;
  last?: { docId: string; index: number };
  selected?: { site: Occurrence; block: WordDocumentModelDto['blocks'][number]; text: string };
};
interface Actions {
  insert: (doc: DocRecord) => void;
  jump: (target: Jump) => boolean;
  review: (target: ReviewSite) => void;
  changed: () => void;
  open?: (id: string) => void;
}

const tabs: [Tool, string][] = [['cited', 'Cited'], ['find', 'Find paper'], ['outline', 'Outline']];
const amount = (n: number, label: string) => `${n.toLocaleString()} ${label}${n === 1 ? '' : 's'}`;
const short = (text: string, limit: number) => text.length > limit ? text.slice(0, limit - 1).trimEnd() + '…' : text;
const name = (doc: DocRecord) => doc.title.trim() || doc.citekey || 'Untitled source';
const matchKey = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

export function findWordSources(docs: DocRecord[], text: string) {
  const terms = matchKey(text.trim()).split(/\s+/).filter(Boolean);
  if (!terms.length) return docs;
  return docs.filter((doc) => {
    const search = matchKey([doc.title, doc.authors_display, doc.citekey, doc.venue, doc.year, doc.doi, ...(doc.tags ?? [])].join(' '));
    return terms.every((part) => search.includes(part));
  });
}

/** Bin physical blocks, not publication dates or a guessed importance score. */
export function wordDistribution(count: number, plan: WordCitationPlan) {
  const size = Math.ceil(count / 8);
  if (!size) return [];
  const groups = Array.from({ length: Math.ceil(count / size) }, (_, i) => ({
    start: i * size, end: Math.min(count, (i + 1) * size) - 1, total: 0, first: undefined as Occurrence | undefined,
  }));
  for (const span of plan.spans) {
    const group = groups[Math.floor(span.block / size)];
    group.first ??= span;
    group.total += span.docIds.length;
  }
  return groups;
}

function citedChart(count: number, plan: WordCitationPlan) {
  const groups = wordDistribution(count, plan);
  if (!plan.spans.length || groups.length < 2) return html``;
  const peak = Math.max(...groups.map((g) => g.total));
  return html`<section class="ww-distribution">
    <div><strong>Citations by block</strong><span>${amount(count, 'block')}</span></div>
    <div class="ww-bars">
      ${groups.map((g) => {
        const label = g.start === g.end ? `${g.start + 1}` : `${g.start + 1}–${g.end + 1}`;
        const detail = `Block ${label}, ${amount(g.total, 'citation')}${g.first ? '. Go to first citation' : ''}`;
        const height = 40 * g.total / peak;
        return html`<button type="button" title="${detail}" aria-label="${detail}" data-ww-bin="${g.start}" ${!g.first && html`disabled`}>
          <span>${g.total}</span>
          <svg aria-hidden="true" focusable="false" viewBox="0 0 20 44" preserveAspectRatio="none">
            <rect x="1" y="2" width="18" height="40" rx="4" fill="var(--rs-paper)"></rect>
            <rect x="1" y="${42 - height}" width="18" height="${height}" rx="3" fill="currentColor"></rect>
          </svg>
          <span>${g.start + 1}</span>
        </button>`;
      })}
    </div>
    <span>${groups[0].end ? 'Each bar starts at the block shown.' : 'Choose a bar to jump to its citation.'}</span>
  </section>`;
}

function sourceLabel(doc: DocRecord) {
  return html`<strong class="ww-source-title">${name(doc)}</strong>
    <span class="rs-muted">${isSampleDoc(doc.id) && html`<span class="rs-sample">Sample</span> `}${short(doc.authors_display, 48)}${
      doc.year ? ` · ${doc.year}` : ''}</span>`;
}

function showCited(host: HTMLElement, doc: WordDocumentModelDto, plan: WordCitationPlan, state: WordSourceState, actions: Actions) {
  const sites = new Map<string, Occurrence[]>();
  for (const span of plan.spans) for (const id of new Set(span.docIds)) {
    const entries = sites.get(id) ?? [];
    entries.push(span);
    sites.set(id, entries);
  }
  function select(site: Occurrence) {
    const block = doc.blocks[site.block];
    if (!actions.jump(site) || !block || block.kind === 'table') return false;
    // A chart jump selects the entire cluster for every paper in it.
    // Its identity is independent of the Go to button's cycling index.
    state.selected = { site, block, text: block.text };
    return true;
  }
  const start = Math.min(state.page * 15, Math.max(0, Math.ceil(plan.cited.length / 15) - 1) * 15);
  const shown = plan.cited.slice(start, start + 15);
  const issueStart = Math.min((state.issuePage ?? 0) * 5, Math.max(0, Math.ceil(plan.unresolved.length / 5) - 1) * 5);
  const warnings = plan.unresolved.slice(issueStart, issueStart + 5);
  setHtml(host, html`
    ${warnings.length > 0 && html`<section class="ww-problems">
      <strong>Check ${amount(plan.unresolved.length, 'citation')}</strong>
      <p>Review edited labels or missing, changed and ambiguous sources.</p>
      ${warnings.map((site, i) => {
        const occurrence = wordOccurrence(doc.blocks[site.block], site, site.name);
        const detail = occurrence ? ' · ' + occurrence : '';
        return html`<div class="ww-ref-actions">
          <button class="rs-link" data-ww-problem="${i}">@${site.name} · Block ${site.block + 1}${detail} ${icon('arrow_right', 13)}</button>
          <button class="rs-link" data-ww-review="${i}" aria-label="Review ${site.damaged ? 'edited label' : 'citation'} for @${site.name} in block ${site.block + 1}${detail}">Review${site.damaged ? ' label' : ''}</button>
        </div>`;
      })}
      ${plan.unresolved.length > 5 && html`<div class="ww-panel-row">
        <button class="rs-button" data-ww-issues="-1" ${!issueStart && html`disabled`}>Previous issues</button>
        <button class="rs-button" data-ww-issues="1" ${issueStart + 5 >= plan.unresolved.length && html`disabled`}>Next issues</button>
      </div>`}
    </section>`}
    ${citedChart(doc.blocks.length, plan)}
    <div class="ww-panel-row"><h3>${amount(plan.cited.length, 'source')}</h3>
      <button class="rs-link" data-ww-find>${icon('plus', 14)} Add citation</button></div>
    ${!shown.length && html`<p class="ww-empty">Put your cursor in the paper, then choose a source. Citations appear here in the order you use them.</p>`}
    ${shown.map((item, index) => {
      const markers = sites.get(item.id)!;
      const next = state.last?.docId === item.id ? (state.last.index + 1) % markers.length : 0;
      return html`<article class="ww-ref">
        <span class="ww-number">${index + start + 1}</span>
        <div>${sourceLabel(item)}
          <div class="ww-ref-actions">
            <button class="rs-link" data-ww-jump="${index}" aria-label="Go to citation ${next + 1} of ${markers.length} for ${name(item)}">
              ${icon('text_select', 14)} ${markers.length === 1 ? `Block ${markers[0].block + 1}` : `Go to ${next + 1} of ${markers.length}`}
            </button>
            <button class="rs-link" data-ww-edit="${index}" aria-label="Edit citation and locator for @${item.citekey}">Edit citation</button>
            ${actions.open && html`<button class="rs-link" data-ww-open="${index}" aria-label="Open source ${name(item)}">${icon('book', 14)} Open</button>`}
          </div>
        </div>
      </article>`;
    })}
    ${plan.cited.length > 15 && html`<div class="ww-panel-row">
      <button class="rs-button" data-ww-prev ${!start && html`disabled`}>Previous</button>
      <button class="rs-button" data-ww-next ${start + 15 >= plan.cited.length && html`disabled`}>Next</button>
    </div>`}`);
  const page = (change: number) => {
    state.page = start / 15 + change;
    showCited(host, doc, plan, state, actions);
    host.querySelector<HTMLButtonElement>('[data-ww-jump]')?.focus();
  };
  host.querySelector('[data-ww-prev]')?.addEventListener('click', () => page(-1));
  host.querySelector('[data-ww-next]')?.addEventListener('click', () => page(1));
  host.querySelectorAll<HTMLButtonElement>('[data-ww-issues]').forEach((button) => button.addEventListener('click', () => {
    state.issuePage = issueStart / 5 + Number(button.dataset.wwIssues);
    showCited(host, doc, plan, state, actions);
    host.querySelector<HTMLButtonElement>('[data-ww-review]')?.focus();
  }));
  host.querySelectorAll<HTMLButtonElement>('[data-ww-jump]').forEach((b, index) => b.addEventListener('click', () => {
    const item = shown[index];
    const markers = sites.get(item.id)!;
    const i = state.last?.docId === item.id ? (state.last.index + 1) % markers.length : 0;
    if (!select(markers[i])) return;
    state.last = { docId: item.id, index: i };
    if (markers.length > 1) {
      const next = (i + 1) % markers.length + 1;
      b.setAttribute('aria-label', `Go to citation ${next} of ${markers.length} for ${name(item)}`);
      setHtml(b, html`${icon('text_select', 14)} Go to ${next} of ${markers.length}`);
    }
  }));
  host.querySelectorAll<HTMLButtonElement>('[data-ww-open]').forEach((b, index) =>
    b.addEventListener('click', () => actions.open?.(shown[index].id)));
  host.querySelectorAll<HTMLButtonElement>('[data-ww-problem]').forEach((b, i) =>
    b.addEventListener('click', () => actions.jump(warnings[i])));
  host.querySelectorAll<HTMLButtonElement>('[data-ww-review]').forEach((b, i) =>
    b.addEventListener('click', () => actions.review(warnings[i])));
  host.querySelectorAll<HTMLButtonElement>('[data-ww-edit]').forEach((b, i) =>
    b.addEventListener('click', () => {
      const id = shown[i].id, markers = sites.get(id)!;
      const selected = state.selected;
      if (!selected?.site.docIds.includes(id)) return actions.review(markers[0]);
      const { site, block, text } = selected;
      // The same marker may now occur at the same offset in a different
      // paragraph. Never silently redirect an edit to that occurrence.
      if (doc.blocks[site.block] !== block || block.kind === 'table' || block.text !== text) return actions.changed();
      actions.review(site);
    }));
  const groups = wordDistribution(doc.blocks.length, plan);
  host.querySelectorAll<HTMLButtonElement>('[data-ww-bin]').forEach((b, i) =>
    b.addEventListener('click', () => { if (groups[i].first) select(groups[i].first!); }));
}

function showLibrary(host: HTMLElement, docs: DocRecord[], state: WordSourceState, actions: Actions) {
  setHtml(host, html`<div class="ww-lookup">
    <label>Search this library
      <input type="search" data-ww-query placeholder="Title, author, key, year or tag" value="${state.query}">
    </label>
    <p class="rs-muted" role="status" data-ww-found></p>
    <div data-ww-results></div>
  </div>`);
  const input = host.querySelector<HTMLInputElement>('[data-ww-query]')!;
  const found = host.querySelector<HTMLElement>('[data-ww-results]')!;
  let matches: DocRecord[] = [];
  function show(page = 0) {
    const from = page * 15;
    const subset = matches.slice(from, from + 15);
    host.querySelector('[data-ww-found]')!.textContent = matches.length
      ? `${from + 1}–${from + subset.length} of ${amount(matches.length, 'paper')}`
      : docs.length ? 'No matches. Try fewer words.' : 'Import a paper in the library to cite it here.';
    setHtml(found, html`${subset.map((doc, i) => html`
      <button type="button" class="ww-choice" data-ww-insert="${i}" aria-label="Insert citation for ${name(doc)}, @${doc.citekey}">
        <span>${sourceLabel(doc)}<span class="ww-key">@${doc.citekey || 'No key'}</span></span>${icon('plus', 16)}
      </button>`)}
      ${matches.length > 15 && html`<div class="ww-panel-row">
        <button class="rs-button" data-ww-first ${!from && html`disabled`}>Previous</button>
        <button class="rs-button" data-ww-more ${from + 15 >= matches.length && html`disabled`}>Next</button>
      </div>`}`);
    found.querySelectorAll<HTMLButtonElement>('[data-ww-insert]').forEach((b, i) =>
      b.addEventListener('click', () => actions.insert(subset[i])));
    const change = (next: number) => {
      show(next);
      found.querySelector<HTMLButtonElement>('[data-ww-insert]')?.focus();
    };
    found.querySelector('[data-ww-first]')?.addEventListener('click', () => change(page - 1));
    found.querySelector('[data-ww-more]')?.addEventListener('click', () => change(page + 1));
  }
  const filter = () => {
    state.query = input.value;
    matches = findWordSources(docs, state.query);
    show();
  };
  input.addEventListener('input', filter);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      found.querySelector<HTMLButtonElement>('[data-ww-insert]')?.focus();
    }
  });
  filter();
}

function showOutline(host: HTMLElement, model: WordDocumentModelDto, actions: Actions) {
  const headings = model.blocks.flatMap((b, i) => b.kind === 'heading' ? [{ ...b, block: i, start: 0 }] : []);
  setHtml(host, html`<h3>Document outline</h3>
    ${!headings.length && html`<p class="ww-empty">Use H1 and H2 to divide the manuscript into sections you can return to here.</p>`}
    ${headings.map((entry) => html`<button class="ww-outline-link" data-ww-heading="${entry.block}">
      <span class="ww-number">H${entry.level}</span><span>${entry.text || 'Untitled section'}</span>
    </button>`)}`);
  host.querySelectorAll<HTMLButtonElement>('[data-ww-heading]').forEach((b, i) =>
    b.addEventListener('click', () => actions.jump(headings[i])));
}

export function mountSources(
  root: HTMLElement, model: WordDocumentModelDto, docs: DocRecord[], catalog: ReturnType<typeof wordSourceIndex>,
  state: WordSourceState, actions: Actions,
) {
  const rail = root.querySelector<HTMLElement>('.ww-panel')!;
  const toggle = root.querySelector<HTMLButtonElement>('[data-ww-toggle]')!;
  const main = root.querySelector<HTMLElement>('.word-paper-scroll')!;
  const count = root.querySelector<HTMLElement>('[data-ww-count]')!;
  const warnings = root.querySelector<HTMLButtonElement>('[data-ww-warnings]')!;
  const narrow = () => root.clientWidth < 870;
  const visible = () => state.open ?? !narrow();
  function adjust() {
    const hasRail = visible();
    rail.hidden = !hasRail;
    toggle.setAttribute('aria-expanded', String(hasRail));
    main.hidden = hasRail && narrow();
    root.classList.toggle('ww-tools-only', main.hidden);
  }
  function hide() {
    state.open = false;
    adjust();
    toggle.focus();
  }
  function open(tab: Tool, focus = true) {
    state.tab = tab;
    state.open = true;
    display();
    if (focus) rail.querySelector<HTMLElement>(tab === 'find' ? '[data-ww-query]' : '[aria-pressed=true]')?.focus();
  }
  function display(recountOnly = false) {
    const plan = wordCitationPlan(model, catalog);
    const words = model.blocks.reduce((total, block) => total + (block.generatedList ? 0 :
      ((block.kind === 'table' ? block.rows.flat().join(' ') : block.text).match(/\S+/g)?.length ?? 0)), 0);
    count.textContent = `${amount(words, 'word')} · ${amount(plan.cited.length, 'source')}`;
    warnings.hidden = !plan.unresolved.length;
    warnings.textContent = `${plan.unresolved.length} to check`;
    adjust();
    if (recountOnly) return;
    if (!visible()) {
      rail.replaceChildren();
      return;
    }
    setHtml(rail, html`<div class="ww-panel-row ww-panel-top">
      <div role="group" class="ww-tabs" aria-label="Manuscript tools">
        ${tabs.map(([id, title]) => html`<button type="button" data-ww-tab="${id}" aria-pressed="${String(id === state.tab)}">${title}</button>`)}
      </div>
      <button class="rs-button is-quiet" data-ww-close aria-label="Close source panel">${icon('close', 16)}</button>
    </div><div class="ww-panel-body" data-ww-body></div>`);
    rail.querySelectorAll<HTMLButtonElement>('[data-ww-tab]').forEach((button, i) =>
      button.addEventListener('click', () => open(tabs[i][0])));
    rail.querySelector('[data-ww-close]')!.addEventListener('click', hide);
    const body = rail.querySelector<HTMLElement>('[data-ww-body]')!;
    if (state.tab === 'find') showLibrary(body, docs, state, actions);
    else if (state.tab === 'outline') showOutline(body, model, actions);
    else {
      showCited(body, model, plan, state, actions);
      body.addEventListener('click', (event) => {
        if ((event.target as Element).closest('[data-ww-find]')) open('find');
      });
    }
  }
  toggle.addEventListener('click', () => visible() ? hide() : open(state.tab));
  root.querySelector('[data-ww-cite]')!.addEventListener('click', () => open('find'));
  warnings.addEventListener('click', () => {
    open('cited');
    rail.querySelector<HTMLButtonElement>('[data-ww-review]')?.focus();
  });
  rail.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      hide();
    }
  });
  display();
  let isNarrow = narrow();
  const resize = new ResizeObserver(() => {
    if (!root.isConnected) return resize.disconnect();
    if (narrow() === isNarrow) return;
    isNarrow = narrow();
    // Avoid hiding an active text field during a split or window resize.
    if (isNarrow && main.contains(document.activeElement)) state.open = false;
    if (isNarrow && rail.contains(document.activeElement)) state.open = true;
    if (!rail.childElementCount && visible()) display();
    else adjust();
  });
  resize.observe(root);
  return {
    returnToPaper() { if (narrow()) state.open = false; adjust(); },
    refresh() {
      if (!root.isConnected) return;
      // A delayed recount should never interrupt a search or keyboard jump.
      display(rail.contains(document.activeElement));
    },
  };
}
