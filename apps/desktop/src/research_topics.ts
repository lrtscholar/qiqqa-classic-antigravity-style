import type { DocRecord } from './bridge';
import { html, setHtml } from './html_util';
import { icon } from './icons';
import { canFollowStep, clipText, plural, type Studio } from './research_shared';
import {
  indexTopics, neighbourhood, overlappingIds, overlapPercent, topicKey, topicTable, TOPIC_FIELDS,
  type TopicNode, type TopicView, type TopicField, type SharedTopic, type TopicIndex,
} from './research_topics_core';

const GROUP = 8;
const SLOTS = [[], [2], [6, 2], [0, 3, 5], [0, 2, 4, 6], [0, 2, 3, 5, 6],
  [0, 1, 3, 4, 5, 7], [0, 1, 2, 3, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7]];
const XY = [[50, 16.67], [83.33, 16.67], [83.33, 50], [83.33, 83.33],
  [50, 83.33], [16.67, 83.33], [16.67, 50], [16.67, 16.67]];

const EXPLANATION: Record<TopicField, string> = {
  tags: 'Matches saved tags on the same paper. Automatic tags are excluded.',
  titles: 'Matches words in the same title. Common English words and short fragments are omitted. Inflected forms stay separate.',
  authors: 'Matches coauthors as listed. Uses structured authors or semicolon-separated names. Editors are excluded when their role is known. Different people can share a name.',
  claims: 'Matches claims you assigned to the same source in this project. A link says nothing about agreement or study quality.',
};

function diagram(centre: TopicNode, batch: SharedTopic[], selected?: string) {
  const slots = SLOTS[batch.length];
  const width = (n: number) => 1.5 + 7 * Math.sqrt(n / centre.papers.length);
  return html`<div class="rs-orbit" role="group" aria-label="Shared papers with ${centre.label}">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <ellipse cx="50" cy="50" rx="38" ry="39"></ellipse>
      <ellipse cx="50" cy="50" rx="25" ry="24"></ellipse>
      ${batch.map((item, i) => {
        const [x, y] = XY[slots[i]];
        const bend = (x - 50) * .12;
        return html`<path data-edge="${i}" data-lit="${String(item.node.key === selected)}"
          d="M50 50 Q ${(50 + x) / 2 + (y - 50) * .12} ${(50 + y) / 2 - bend} ${x} ${y}"
          stroke-width="${width(item.shared)}"></path>`;
      })}
    </svg>
    <button class="rs-orbit-centre" data-centre aria-pressed="${String(!selected)}" title="${centre.label}"
      aria-label="Show all ${plural(centre.papers.length, 'paper')} for ${centre.label}">
      <strong>${clipText(centre.label, 45)}</strong><span>${plural(centre.papers.length, 'paper')}</span>
    </button>
    ${batch.map(({ node, shared }, i) => html`<button class="rs-satellite"
      data-node="${i}" data-place="${slots[i]}" data-band="${slots[i] % 6}"
      aria-label="${node.label}, ${plural(shared, 'shared paper')} with ${centre.label}" title="${node.label}"
      aria-pressed="${String(node.key === selected)}">
      <span>${shared.toLocaleString()}</span><strong>${clipText(node.label, 42)}</strong>
    </button>`)}
  </div>`;
}

function table(centre: TopicNode, batch: SharedTopic[], selected?: string) {
  return html`<details class="rs-table-view" data-links-table>
    <summary>View these connections as a table</summary>
    <div class="rs-table-scroll"><table>
      <caption>Connections to ${centre.label}</caption>
      <thead><tr><th scope="col">Label</th><th scope="col">Shared</th><th scope="col">With label</th><th scope="col">Overlap</th></tr></thead>
      <tbody>${batch.map((item, i) => html`<tr>
        <th scope="row"><button class="rs-link" data-link-row="${i}" aria-pressed="${String(item.node.key === selected)}">${item.node.label}</button></th>
        <td>${item.shared}</td><td>${item.node.papers.length}</td><td>${overlapPercent(centre, item)}</td>
      </tr>`)}</tbody>
    </table></div>
  </details>`;
}

export function mountTopics(
  host: HTMLElement, studio: Studio, docs: DocRecord[], view: TopicView,
  showPapers: (docs: DocRecord[], prompt?: string) => void,
  showStatus: (text: string) => void,
) {
  setHtml(host, html`<div class="rs-topic-controls">
    <label>Connect by<select data-link-field>
      ${Object.entries(TOPIC_FIELDS).map(([key, label]) =>
        html`<option value="${key}" ${key === view.field && html`selected`}>${label}</option>`)}
    </select></label>
    <label>Find a starting label<input type="search" data-find-label placeholder="Search this map" autocomplete="off"></label>
    <label>Shared papers<select data-minimum>
      ${[1, 2, 3, 5, 10].map((n) => html`<option value="${n}" ${n === (view.minimum ?? 1) && html`selected`}>${n} or more</option>`)}
    </select></label>
  </div>
  <div data-options class="rs-topic-options"></div>
  <div role="status" class="rs-muted" data-coverage></div>
  <div data-visual></div>
  <details class="rs-chart-help"><summary>What counts as a connection?</summary>
    <p data-source-rules></p>
    <p>Each paper counts once for a pair. Spelling and case variants with the same normalized text are combined.
    Thicker lines mean more papers share the two labels. Positions only arrange the labels for reading.
    Overlap divides the number of shared papers by the number with either label. These lines do not represent citations.</p>
  </details>`);
  const field = host.querySelector<HTMLSelectElement>('[data-link-field]')!;
  const minimum = host.querySelector<HTMLSelectElement>('[data-minimum]')!;
  const query = host.querySelector<HTMLInputElement>('[data-find-label]')!;
  const list = host.querySelector<HTMLElement>('[data-options]')!;
  const coverage = host.querySelector<HTMLElement>('[data-coverage]')!;
  const visual = host.querySelector<HTMLElement>('[data-visual]')!;
  const history: string[] = [];
  let index: TopicIndex;
  let centre: TopicNode;
  let related: SharedTopic[] = [];
  let ticket = 0;
  let keyResults: TopicNode[] = [];
  let first = 0;
  const pageSize = 6;
  const selected = () => related.find((match) => match.node.key === view.other);

  function options(reset = true) {
    if (reset) first = 0;
    const term = topicKey(query.value);
    keyResults = term ? index.sorted.filter((node) => node.key.includes(term)) : index.sorted;
    const exact = term ? index.nodes.get(term) : undefined;
    if (exact && keyResults[0] !== exact) keyResults = [exact, ...keyResults.filter((node) => node !== exact)];
    const shown = keyResults.slice(first, first + pageSize);
    setHtml(list, html`<div role="group" aria-label="Starting labels" class="rs-filter-row">
      ${shown.map((node, i) => html`<button class="rs-filter" data-pivot="${i}" title="${node.label}"
        aria-label="Centre on ${node.label}, ${plural(node.papers.length, 'paper')}" aria-pressed="${String(node === centre)}">
        ${clipText(node.label, 27)} <span>${node.papers.length}</span></button>`)}
      ${keyResults.length > pageSize && html`<div class="rs-actions">
        <button class="rs-button" data-label-step="-1" aria-label="Previous starting labels" ${!first && html`disabled`}>${icon('arrow_left', 13)}</button>
        <small>${first + 1}–${first + shown.length} of ${keyResults.length.toLocaleString()}</small>
        <button class="rs-button" data-label-step="1" aria-label="Next starting labels" ${first + pageSize >= keyResults.length && html`disabled`}>${icon('arrow_right', 13)}</button>
      </div>`}
      ${!shown.length && term && html`<span role="status">No matching label. Try another spelling or field.</span>`}
    </div>`);
    list.querySelectorAll<HTMLButtonElement>('[data-pivot]').forEach((button, i) =>
      button.addEventListener('click', () => pivot(shown[i])));
    list.querySelectorAll<HTMLButtonElement>('[data-label-step]').forEach((button) =>
      button.addEventListener('click', () => {
        first += Number(button.dataset.labelStep) * pageSize;
        options(false);
        list.querySelector<HTMLButtonElement>('[data-pivot]')?.focus();
      }));
  }

  function pivot(next: TopicNode, remember = true) {
    if (remember && next !== centre) history.push(centre.key);
    view.centre = next.key;
    view.other = undefined;
    view.offset = 0;
    query.value = '';
    centre = next;
    related = neighbourhood(index, next, view.minimum);
    options();
    draw();
    visual.querySelector<HTMLButtonElement>('[data-centre], [data-lower]')?.focus({ preventScroll: true });
  }

  function draw() {
    const links = visual.querySelector<HTMLDetailsElement>('[data-links-table]')?.open;
    const last = Math.floor(Math.max(0, related.length - 1) / GROUP) * GROUP;
    const offset = view.offset = Math.min(view.offset ?? 0, last);
    const batch = related.slice(offset, offset + GROUP);
    const pair = selected();
    setHtml(visual, html`<div class="rs-topic-title rs-heading-row">
      <h3>${centre.label}</h3>
      ${history.length > 0 && html`<button class="rs-link" data-back>${icon('arrow_left', 15)} Previous label</button>`}
      ${related.length > GROUP && html`<div class="rs-actions">
        <button class="rs-button" data-move="-1" aria-label="Previous connections" ${!offset && html`disabled`}>${icon('arrow_left', 14)}</button>
        <span>${offset + 1}–${offset + batch.length} of ${related.length.toLocaleString()}</span>
        <button class="rs-button" data-move="1" aria-label="Next connections" ${offset === last && html`disabled`}>${icon('arrow_right', 14)}</button>
      </div>`}
    </div>
    ${batch.length ? html`
      ${diagram(centre, batch, view.other)}
      <p class="rs-muted">Select a label to see papers shared with the centre. The numbers count papers.</p>
      ${table(centre, batch, view.other)}
    ` : html`<div class="rs-topic-absent">
      <strong>${plural(centre.papers.length, 'paper')} with this label</strong>
      ${centre.withOther ? html`<p>No connections meet the current minimum.</p>
        <button class="rs-button" data-lower>Show single-paper connections</button>`
        : html`<p>No other label appears on these papers. Choose a different label or field to explore.</p>`}
    </div>`}
    <div class="rs-topic-selection"></div>
    <div class="rs-actions">
      <button class="rs-button" data-export-links ${!related.length && html`disabled`}>${icon('sheet', 16)} All connections in Calc</button>
      <button class="rs-link" data-reset-topics>Reset map</button>
    </div>`);
    const details = visual.querySelector<HTMLDetailsElement>('[data-links-table]');
    if (details && links) details.open = true;
    visual.querySelector('[data-back]')?.addEventListener('click', () => {
      const previous = index.nodes.get(history.pop()!);
      if (previous) pivot(previous, false);
    });
    visual.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((b) => b.addEventListener('click', () => {
      view.offset = offset + Number(b.dataset.move) * GROUP;
      view.other = undefined;
      draw();
      visual.querySelector<HTMLButtonElement>('[data-node]')?.focus({ preventScroll: true });
    }));
    visual.querySelector('[data-centre]')?.addEventListener('click', () => choose());
    visual.querySelector('[data-lower]')?.addEventListener('click', () => {
      minimum.value = '1';
      view.minimum = 1;
      pivot(centre);
    });
    visual.querySelectorAll<HTMLButtonElement>('[data-node], [data-link-row]').forEach((b) => {
      const i = Number(b.dataset.node ?? b.dataset.linkRow);
      const key = batch[i].node.key;
      const path = visual.querySelector(`[data-edge="${i}"]`)!;
      b.addEventListener('click', () => choose(view.other === key ? undefined : key));
      for (const name of ['pointerenter', 'focus']) b.addEventListener(name, () => path.classList.add('is-hovered'));
      for (const name of ['pointerleave', 'blur']) b.addEventListener(name, () => path.classList.remove('is-hovered'));
    });
    visual.querySelector('[data-export-links]')?.addEventListener('click', () => {
      if (!canFollowStep(studio, studio.project, '[data-project]')) return;
      studio.options.onTable(`Connections — ${centre.label}`, topicTable(centre, related));
    });
    visual.querySelector('[data-reset-topics]')?.addEventListener('click', () => {
      minimum.value = '1';
      view.minimum = 1;
      history.length = 0;
      pivot(firstLabel(index), false);
    });
    choose(pair?.node.key);

    function choose(key?: string) {
      view.other = key;
      const match = selected();
      const other = match?.node;
      const panel = visual.querySelector<HTMLElement>('.rs-topic-selection')!;
      visual.querySelector('[data-centre]')?.setAttribute('aria-pressed', String(!other));
      visual.querySelectorAll<HTMLButtonElement>('[data-node], [data-link-row]').forEach((button) => {
        const i = Number(button.dataset.node ?? button.dataset.linkRow);
        const current = other === batch[i].node;
        button.setAttribute('aria-pressed', String(current));
        visual.querySelector(`[data-edge="${i}"]`)?.setAttribute('data-lit', String(current));
      });
      const ids = overlappingIds(index, centre, other);
      const question = view.field === 'authors'
        ? other ? `What question connects the work of ${centre.label} and ${other.label}?` : `What question recurs in the work of ${centre.label}?`
        : other ? `Why might “${centre.label}” and “${other.label}” appear together? What would separate them?`
          : `What do these papers mean by “${centre.label}”? Where do the definitions differ?`;
      setHtml(panel, html`<div role="status">
        <strong>${centre.label}${other && html` × ${other.label}`}</strong>
        <p>${other && match
            ? `${plural(ids.length, 'shared paper')} · ${overlapPercent(centre, match)} overlap`
            : `${plural(ids.length, 'paper')} · ${plural(related.length, 'connection')}`}</p>
        </div>
        <div class="rs-actions">
          ${other && html`<button class="rs-button" data-recentre>Centre on ${clipText(other.label, 42)}</button>`}
          <button class="rs-link" data-matches-jump>See papers ${icon('arrow_right', 14)}</button>
        </div>`);
      panel.querySelector('[data-recentre]')?.addEventListener('click', () => { if (other) pivot(other); });
      showPapers(ids.flatMap((id) => studio.byId.get(id) ?? []), question);
      panel.querySelector('[data-matches-jump]')?.addEventListener('click', () => {
        const matches = host.closest('.rs-atlas')?.querySelector<HTMLInputElement>('[data-matches] [data-text]');
        matches?.scrollIntoView({ block: 'nearest' });
        matches?.focus({ preventScroll: true });
      });
    }
  }

  function firstLabel(next: TopicIndex) {
    return next.sorted.find((item) => item.withOther) ?? next.sorted[0];
  }

  async function rebuild() {
    const id = ++ticket;
    const current = () => id === ticket && host.isConnected;
    history.length = 0;
    query.value = '';
    query.disabled = minimum.disabled = true;
    visual.replaceChildren();
    list.replaceChildren();
    host.querySelector('[data-source-rules]')!.textContent = EXPLANATION[view.field];
    coverage.textContent = 'Finding shared labels in this collection…';
    showStatus('Updating the list of papers…');
    const next = await indexTopics(docs, view.field, studio.project.evidence, () =>
      new Promise((resolve) => setTimeout(() => resolve(current()), 0)));
    if (!next || !current()) return;
    index = next;
    coverage.textContent = `${next.represented.toLocaleString()} of ${plural(docs.length, 'paper')} have labels in this field.`;
    if (!next.sorted.length) {
      setHtml(visual, html`<div class="rs-topic-absent"><strong>No ${TOPIC_FIELDS[view.field].toLowerCase()} to map</strong>
        <p>${view.field === 'claims' ? 'Assign your first claim in Evidence or choose another field.' : 'Choose another field to explore the available papers.'}</p>
        <button class="rs-button" data-choose-field>${view.field === 'claims' ? 'Open evidence' : 'Browse papers'}</button></div>`);
      visual.querySelector('[data-choose-field]')!.addEventListener('click', () =>
        view.field === 'claims' ? studio.navigate('evidence') : studio.navigate('papers', undefined, 'choose'));
      showStatus('No papers with these labels. Choose a different field to see matches.');
      return;
    }
    query.disabled = minimum.disabled = false;
    centre = next.nodes.get(view.centre ?? '') ?? firstLabel(next);
    view.centre = centre.key;
    options();
    related = neighbourhood(index, centre, view.minimum);
    if (view.other) {
      const hit = related.findIndex((item) => item.node.key === view.other);
      if (hit >= 0) view.offset = Math.floor(hit / GROUP) * GROUP;
      else view.other = undefined;
    }
    draw();
  }

  field.addEventListener('change', () => {
    view.field = field.value as TopicField;
    view.centre = view.other = undefined;
    view.offset = 0;
    view.minimum = Number(minimum.value = '1');
    start();
  });
  query.addEventListener('input', () => options());
  query.addEventListener('keydown', (event) => {
    if (event.isComposing || event.key !== 'Enter' || !keyResults[first]) return;
    event.preventDefault();
    pivot(keyResults[first]);
  });
  minimum.addEventListener('change', () => {
    view.minimum = Number(minimum.value);
    view.offset = 0;
    view.other = undefined;
    related = neighbourhood(index, centre, view.minimum);
    draw();
  });
  function start() {
    const expected = ticket + 1;
    void rebuild().catch(() => {
      if (expected !== ticket || !host.isConnected) return;
      coverage.textContent = 'Could not read these labels. Choose another field or reopen the atlas.';
      visual.replaceChildren();
      list.replaceChildren();
      query.disabled = minimum.disabled = true;
      showStatus('No matches to display.');
    });
  }
  start();
}
