import type { DocRecord } from './bridge';
import { html, setHtml } from './html_util';
import { mountTopics } from './research_topics';
import { icon } from './icons';
import {
  atlasTable, buildAtlas, DIMENSIONS, matchingPapers, tagCounts,
  type AtlasFilter, type AtlasScope, type Dimension,
} from './research_atlas_core';
import { sampleSummary, scopeButtons } from './research_charts';
import { mountFlow } from './research_flow';
import { projectPapers } from './research_project';
import { canFollowStep, emptyPanel, paperButton, paperLabel, plural, sampleTag, wirePaperButtons, type Studio } from './research_shared';

function dimensionSelect(side: 'left' | 'right', filter: AtlasFilter) {
  return html`<label>${side === 'left' ? 'Group papers by' : 'Compare with'}
    <select data-dimension="${side}">
      ${Object.entries(DIMENSIONS).map(([value, label]) =>
        html`<option value="${value}" ${filter[side] === value ? 'selected' : ''}>${label}</option>`)}
    </select>
  </label>`;
}

function mountMatches(
  host: HTMLElement, studio: Studio, selected: DocRecord[], reset?: { label: string; clear: () => void },
  topicPrompt?: string,
) {
  const tags = tagCounts(selected);
  const inProject = new Set(studio.project.paperIds);
  const evidence = new Map<string, number>();
  for (const e of studio.project.evidence) evidence.set(e.docId, (evidence.get(e.docId) ?? 0) + 1);
  let tag = '';
  let limit = 16;
  setHtml(host, html`<div class="rs-heading-row">
    <div><h3 data-match-count aria-live="polite"></h3>
      ${reset?.label && html`<button class="rs-link" data-clear-atlas>${reset.label} ${icon('close', 14)} Clear filter</button>`}
    </div>
    <label class="rs-atlas-search">Search these papers<input type="search" data-text placeholder="Title, author, venue, tag or DOI"></label>
  </div>
  ${tags.length > 0 && html`<div class="rs-filter-row rs-atlas-tags" role="group" aria-label="Frequent tags in these papers">
    ${tags.slice(0, 8).map((t) => html`<button class="rs-filter" data-tag="${t.tag}" aria-pressed="false">
        ${icon('tag', 14)} ${t.tag} <span>${t.count}</span></button>`)}
    </div>`}
  ${topicPrompt && html`<div class="rs-topic-idea"><div data-idea-summary></div>
    <button class="rs-button" data-idea-start disabled>${icon('sparkles', 15)} Start an idea</button></div>`}
  <div data-papers-list></div>`);
  if (reset) host.querySelector('[data-clear-atlas]')?.addEventListener('click', reset.clear);
  const pins = new Set<string>();
  const idea = host.querySelector<HTMLButtonElement>('[data-idea-start]');
  const updateSelection = () => {
    if (!idea) return;
    idea.disabled = !pins.size;
    host.querySelector<HTMLElement>('[data-idea-summary]')!.textContent = pins.size
      ? `${plural(pins.size, 'paper')} selected across these results.` : 'Select papers to link to a new idea.';
  };
  idea?.addEventListener('click', () => studio.idea({ prompt: topicPrompt, paperIds: [...pins] }));
  updateSelection();
  const list = host.querySelector<HTMLElement>('[data-papers-list]')!;
  const count = host.querySelector<HTMLElement>('[data-match-count]')!;
  const input = host.querySelector<HTMLInputElement>('[data-text]')!;
  const render = () => {
    const query = input.value.trim().toLowerCase();
    const docs = selected.filter((doc) => (!tag || doc.tags.some((t) => t.trim().toLowerCase() === tag.toLowerCase()))
      && (!query || [doc.title, doc.authors_display, doc.venue, doc.doi, doc.citekey, ...doc.tags].some((s) => s?.toLowerCase().includes(query))));
    count.textContent = `${plural(docs.length, 'matching paper')}`;
    setHtml(list, html`<div class="rs-list">${docs.slice(0, limit).map((doc, i) => html`<div class="rs-result" data-result="${i}">
      <div>${paperButton(doc)} ${sampleTag(doc.id)}<p class="rs-muted">${paperLabel(doc)}</p>
        <small>${[doc.reading_stage, doc.rating > 0 ? `${doc.rating}★` : '', evidence.has(doc.id)
          ? plural(evidence.get(doc.id)!, 'evidence entry', 'evidence entries') : ''].filter(Boolean).join(' · ')}</small>
      </div>
      <div class="rs-actions">
        ${inProject.has(doc.id) ? html`<span class="rs-state">In project</span>` :
          html`<button class="rs-button" data-add-paper>${icon('plus', 14)} Add to project</button>`}
        <button class="rs-button" data-paper-details>Inspect paper</button>
        ${topicPrompt && html`<label class="rs-check"><input type="checkbox" data-idea-select ${pins.has(doc.id) ? 'checked' : ''}
          aria-label="Use ${doc.title || 'untitled paper'} in an idea"> Link to idea</label>`}
      </div>
    </div>`)}</div>
    ${docs.length > limit && html`<button class="rs-button" data-more-results>Show more papers</button>`}
    ${!docs.length && html`<p class="rs-muted">Try another tag or search term.</p>`}`);
    wirePaperButtons(list, studio);
    list.querySelectorAll<HTMLElement>('[data-result]').forEach((el, i) => {
      const doc = docs[i];
      const pin = el.querySelector<HTMLInputElement>('[data-idea-select]');
      pin?.addEventListener('change', () => {
        if (pin.checked) pins.add(doc.id);
        else pins.delete(doc.id);
        updateSelection();
      });
      el.querySelector('[data-paper-details]')!.addEventListener('click', () => studio.navigate('papers', doc.id));
      el.querySelector('[data-add-paper]')?.addEventListener('click', async () => {
        if (!canFollowStep(studio, studio.project, '[data-project]')) return;
        const trigger = document.activeElement;
        if (!await studio.save({ paperIds: projectPapers(studio.project.paperIds, [doc.id], true) })) return;
        inProject.add(doc.id);
        studio.options.onToast('Added this paper to the project.');
        const restoreFocus = trigger === document.activeElement && !document.querySelector('[aria-modal="true"]');
        render();
        if (restoreFocus) list.querySelector<HTMLButtonElement>(`[data-result="${i}"] [data-paper-details]`)?.focus({ preventScroll: true });
        const badge = host.closest('.rs-atlas')?.querySelector('[data-scope=project] span');
        if (badge) badge.textContent = studio.paperDocs.length.toLocaleString();
      });
    });
    list.querySelector('[data-more-results]')?.addEventListener('click', () => {
      const first = limit;
      limit += 32;
      render();
      list.querySelector<HTMLButtonElement>(`[data-result="${first}"] [data-rs-open]`)?.focus();
    });
  };
  input.addEventListener('input', () => { limit = 16; render(); });
  const buttons = host.querySelectorAll<HTMLButtonElement>('[data-tag]');
  buttons.forEach((button) => button.addEventListener('click', () => {
    tag = button.dataset.tag === tag ? '' : button.dataset.tag!;
    limit = 16;
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(tag === b.dataset.tag)));
    render();
  }));
  render();
}

export function mountAtlas(host: HTMLElement, studio: Studio, filter: AtlasFilter): void {
  const { options } = studio;
  const render = (focusSelector?: string) => {
    const docs = filter.scope === 'project' ? studio.paperDocs : options.docs;
    const atlas = buildAtlas(docs, studio.project.evidence, filter.left, filter.right);
    if (filter.row && !atlas.rows.some((b) => b.label === filter.row)) filter.row = undefined;
    if (filter.column && !atlas.columns.some((b) => b.label === filter.column)) filter.column = undefined;
    setHtml(host, html`<div class="rs-atlas">
      <div class="rs-heading-row"><h2>Library atlas ${sampleSummary(atlas)}</h2>
        <div class="rs-view-pick" role="group" aria-label="Atlas visualization">
          <button class="rs-button" data-atlas-view="flow" aria-pressed="${String(filter.view !== 'topics')}">${icon('chart', 16)} Paper flow</button>
          <button class="rs-button" data-atlas-view="topics" aria-pressed="${String(filter.view === 'topics')}">${icon('brainstorm', 16)} Topic map</button>
        </div>
        ${scopeButtons(filter.scope, studio.paperDocs.length, options.docs.length)}</div>
      ${docs.length && filter.view === 'topics' ? html`<div class="rs-atlas-grid">
        <section class="rs-panel rs-topics" data-topics aria-label="Map of co-occurring labels"></section>
        <section class="rs-panel rs-matches" data-matches></section>
      </div>` : docs.length ? html`<div class="rs-atlas-grid">
        <section class="rs-panel rs-visual" aria-label="Interactive paper chart">
          <div class="rs-flow-options">
            ${dimensionSelect('left', filter)}
            <button class="rs-button" data-swap title="Swap axes" aria-label="Swap axes">${icon('swap_h', 17)}</button>
            ${dimensionSelect('right', filter)}
          </div>
          <div data-flow></div>
          <div class="rs-actions"><button class="rs-button" data-send-chart>${icon('sheet', 15)} Full chart in Calc</button>
            <button class="rs-button is-quiet" data-reset>Reset chart</button></div>
          <details class="rs-chart-help"><summary>How this chart groups papers</summary>
            <p>One paper contributes once. Each side shows totals for the current scope. The list follows your selection.</p>
            <p>To read includes priority, unread and read again. In progress includes interrupted. Skimmed includes browsed. Read or cited also includes reviewed and finished reading. Other includes all remaining stages.</p>
            <p>Project evidence counts entries in this project, including when viewing the whole library. Only entries you marked as checked count as verified. File type uses the library record.</p>
          </details>
        </section>
        <section class="rs-panel rs-matches" data-matches></section>
      </div>` : emptyPanel(filter.scope === 'library' ? 'No papers in this library' : 'No project papers yet',
        'Choose papers to explore the links between publication dates, reading status and evidence.',
        html`<button class="rs-button is-primary" data-choose>${filter.scope === 'library' ? 'Open library' : 'Choose papers'}</button>`)}
    </div>`);
    const reset = (focus: string) => {
      filter.row = filter.column = undefined;
      render(focus);
    };
    host.querySelectorAll<HTMLButtonElement>('[data-atlas-view]').forEach((button) =>
      button.addEventListener('click', () => {
        const view = button.dataset.atlasView as 'topics' | 'flow';
        if ((filter.view ?? 'flow') === view) return;
        filter.view = view;
        render(`[data-atlas-view="${view}"]`);
      }));
    host.querySelectorAll<HTMLButtonElement>('[data-scope]').forEach((button) => button.addEventListener('click', () => {
      if (filter.scope === button.dataset.scope) return;
      filter.scope = button.dataset.scope as AtlasScope;
      reset(`[data-scope="${filter.scope}"]`);
    }));
    host.querySelector('[data-choose]')?.addEventListener('click', () =>
      filter.scope === 'library' ? options.onTool('library') : studio.navigate('papers', undefined, 'choose'));
    if (focusSelector) host.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true });
    if (!docs.length) return;
    const list = host.querySelector<HTMLElement>('[data-matches]')!;
    if (filter.view === 'topics') {
      const view = filter.topics ??= { field: 'tags' };
      mountTopics(host.querySelector<HTMLElement>('[data-topics]')!, studio, docs, view, (docs, prompt) => {
        mountMatches(list, studio, docs, undefined, prompt);
      }, (message) => setHtml(list, html`<p role="status">${message}</p>`));
      return;
    }
    host.querySelectorAll<HTMLSelectElement>('[data-dimension]').forEach((choice) => choice.addEventListener('change', () => {
      const side = choice.dataset.dimension as 'left' | 'right';
      const opposite = side === 'left' ? 'right' : 'left';
      if (choice.value === filter[opposite]) filter[opposite] = filter[side];
      filter[side] = choice.value as Dimension;
      reset(`[data-dimension="${side}"]`);
    }));
    host.querySelector('[data-swap]')!.addEventListener('click', () => {
      [filter.left, filter.right] = [filter.right, filter.left];
      [filter.row, filter.column] = [filter.column, filter.row];
      render('[data-swap]');
    });
    host.querySelector('[data-send-chart]')!.addEventListener('click', () => {
      if (!canFollowStep(studio, studio.project, '[data-send-chart]')) return;
      const scope = filter.scope === 'project' ? studio.project.title : options.libraryTitle;
      options.onTable(`Atlas — ${scope}`, atlasTable(atlas, filter.left, filter.right));
    });
    host.querySelector('[data-reset]')!.addEventListener('click', () => {
      filter.left = 'year';
      filter.right = 'stage';
      reset('[data-reset]');
    });
    const update = (row?: string, column?: string) => {
      filter.row = row;
      filter.column = column;
      syncDiagram();
      mountMatches(list, studio, matchingPapers(atlas, filter.row, filter.column), {
        label: [filter.row, filter.column].filter(Boolean).join(' · '),
        clear: () => {
          update();
          list.querySelector<HTMLInputElement>('[data-text]')?.focus();
        },
      });
    };
    const syncDiagram = mountFlow(host.querySelector<HTMLElement>('[data-flow]')!, atlas, filter, update);
    update(filter.row, filter.column);
  };
  render();
}
