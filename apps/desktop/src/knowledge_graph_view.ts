// Render and interact with the vault model. All links and both endpoints come
// from that model. Titles are for display only, never for resolving a click.
import { html } from './html_util';
import { icon } from './icons';
import type { buildVaultGraphModel } from './knowledge_graph_model';
import type { KnowledgeSuiteCtx, ObsidianVaultState } from './knowledge_types';
import type { notePaperIndex } from './note_sources';

type Graph = ReturnType<typeof buildVaultGraphModel>;
type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Box = Point & Size;
type Item = Graph['nodes'][number] & { name: string; action: string; pinned: boolean };

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const verbs = { wikilink: 'links to', cite: 'uses paper', tag: 'has tag' };

function graphButton(item: Item) {
  return html`<button type="button" class="fks-graph-link" data-graph-open="${item.id}" aria-label="${item.action}">
    ${icon(item.kind === 'paper' ? 'book' : item.kind === 'tag' ? 'tag' : 'notes', 15)}
    <span>${item.name}</span></button>`;
}

function graphNode(item: Item, first: boolean) {
  const { id, kind, pinned, degree, isActive } = item;
  const text = Array.from(item.label);
  const caption = text.length > 25 ? text.slice(0, 23).join('') + '…' : item.label;
  return html`<g class="fks-graph-node" data-gnode-id="${id}" data-kind="${kind}"
      data-x="${item.x}" data-y="${item.y}" data-pinned="${String(pinned)}" data-active="${String(isActive)}"
      data-name="${item.name}" data-degree="${degree}" tabindex="${first ? 0 : -1}" role="button"
      aria-label="${item.action} · ${count(degree, 'link')}" aria-current="${String(kind === 'note' && isActive)}">
    <title>${item.action}</title>
    <circle class="fks-graph-hit" r="14"/>
    <circle class="fks-graph-ring" r="12"/>
    ${kind === 'note' ? html`<circle class="fks-graph-mark" r="${isActive ? 8 : 6.5}"/>` :
      kind === 'paper' ? html`<rect class="fks-graph-mark" x="-6" y="-7" width="12" height="14" rx="1.5"/>` :
      html`<path class="fks-graph-mark" d="M 0 -8 L 8 0 L 0 8 L -8 0 Z"/>`}
    <circle class="fks-graph-pin" cx="9" cy="-9" r="3.5"/>
    <g class="fks-graph-caption" aria-hidden="true" visibility="hidden">
      <rect rx="2"/><text text-anchor="middle" dominant-baseline="central">${caption}</text>
    </g>
  </g>`;
}

export function renderNoteGraph(
  graph: Graph, obs: ObsidianVaultState, ctx: KnowledgeSuiteCtx, papers: ReturnType<typeof notePaperIndex>,
) {
  const notes = new Map(obs.notes.map(note => [`note:${note.id}`, note.title.trim() || 'Untitled note']));
  const active = notes.get(`note:${obs.activeNoteId}`);
  // Count distinct visible relationships, including reversed links. Repeated
  // references in one note should not darken the same line or repeat a row.
  const edges = [...new Map(graph.edges.map(e => [JSON.stringify([e.source, e.target]), e])).values()];
  const degrees = new Map<string, number>();
  for (const e of edges) for (const id of [e.source, e.target]) degrees.set(id, (degrees.get(id) ?? 0) + 1);
  const items = graph.nodes.map((node): Item => {
    const { id, kind } = node;
    const paper = kind === 'paper' ? papers.byId(id.slice(6)) : undefined;
    const label = notes.get(id) ?? ((paper && !paper.citekey ? paper.title : '') || node.label);
    const name = paper?.title && paper.citekey ? `${paper.title} · ${label}` : label;
    const action = kind === 'tag' ? `Filter notes by ${name}${node.isActive ? ' · active filter' : ''}`
      : `Open ${kind} ${name}`;
    return { ...node, name, label, action, pinned: !!obs.graphPositions[id], degree: degrees.get(id) ?? 0 };
  }).sort((a, b) => Number(b.isActive && b.kind === 'note') - Number(a.isActive && a.kind === 'note') ||
    b.degree - a.degree);
  const index = new Map(items.map(item => [item.id, item]));
  const links = edges.map(e => ({ source: index.get(e.source)!, target: index.get(e.target)!, kind: e.kind }))
    .sort((a, b) => Number(b.source.isActive || b.target.isActive) - Number(a.source.isActive || a.target.isActive));
  const alone = items.filter(item => !item.degree);
  const orphans = obs.graphOrphansOnly;
  const hasPins = Object.keys(obs.graphPositions).length > 0;
  const legend = (kind: Item['kind']) => {
    const n = items.filter(node => node.kind === kind).length;
    return n > 0 && html`<span class="fks-graph-key" data-kind="${kind}">${count(n, kind)}</span>`;
  };
  return html`<section class="fks-note-graph" aria-label="Knowledge graph" data-graph-library="${ctx.libraryId ?? ''}" data-graph-active="${obs.activeNoteId}">
    <div class="fks-graph-header">
      <strong>${icon('brainstorm', 16)} Knowledge graph</strong>
      ${active && html`<span class="fks-graph-active" title="${active}">Active note · <b>${active}</b></span>`}
    </div>
    <div class="fks-graph-filters" role="group" aria-label="Graph filters">
      <label>Scope
        <select class="fks-select" id="obs-graph-hops" ${(!active || orphans) && 'disabled'}>
          <option value="all" ${(obs.graphHops === 'all' || orphans) && 'selected'}>Whole vault</option>
          <option value="1" ${(!orphans && obs.graphHops === '1') && 'selected'}>Direct links</option>
          <option value="2" ${(!orphans && obs.graphHops === '2') && 'selected'}>Within two links</option>
        </select>
      </label>
      <label><input type="checkbox" id="obs-graph-papers" ${obs.graphShowPapers && 'checked'}/> Papers</label>
      <label><input type="checkbox" id="obs-graph-tags" ${obs.graphShowTags && 'checked'} ${orphans && 'disabled'}/> Tags</label>
      <label><input type="checkbox" id="obs-graph-orphans" ${orphans && 'checked'}/> Unlinked notes only</label>
    </div>
    ${orphans && html`<p>Notes without ${obs.graphShowPapers ? 'note or visible paper links' : 'links to other notes'}. Tags do not count.</p>`}
    ${!active && html`<p>Create a note in Notes to link papers and ideas.</p>`}
    ${items.length ? html`<div class="fks-graph-bar">
      <div class="fks-graph-views" role="group" aria-label="Graph display">
        <button class="fks-btn fks-btn-xs" id="obs-graph-map-mode" aria-pressed="true">Map</button>
        <button class="fks-btn fks-btn-xs" id="obs-graph-list-mode" aria-pressed="false">Link list</button>
      </div>
      <div class="fks-graph-legend" aria-label="Shown in this view">
        ${legend('note')}${legend('paper')}${legend('tag')}<span>${count(links.length, 'link')}</span>
      </div>
    </div>
    <div id="obs-graph-map">
      <svg id="obs-force-svg" role="group" aria-label="Connections" aria-describedby="obs-graph-help" data-svg-fixed-text>
        <g class="fks-graph-lines" aria-hidden="true">
          ${links.map(e => html`<line data-from="${e.source.id}" data-to="${e.target.id}" data-kind="${e.kind}"/>`)}
        </g>
        ${items.map((item, i) => graphNode(item, i === 0))}
      </svg>
      <div class="fks-graph-readout">
        <span id="obs-graph-detail" role="status"></span>
        <button type="button" class="fks-btn fks-btn-xs" id="obs-graph-relayout" ${!hasPins && 'disabled'}>
          ${icon('rotate', 14)} Reset all pins
        </button>
      </div>
      <p id="obs-graph-help">Select to open. Drag to pin. Use arrow keys to explore and Shift + arrow to move.
        ${alone.length > 0 && 'Hollow symbols have no links in this view.'}</p>
    </div>
    <div id="obs-graph-list" hidden>
      <label class="fks-graph-find">Find
        <input class="fks-input" type="search" id="obs-graph-find" placeholder="Title, citekey or tag"/>
      </label>
      <p role="status" id="obs-graph-matches"></p>
      <ul aria-label="Visible links">${links.map(e => html`<li>${graphButton(e.source)}
        <span>${verbs[e.kind]}</span>${graphButton(e.target)}</li>`)}</ul>
      ${alone.length > 0 && html`<div class="fks-graph-alone">
        <strong>No links in this view</strong>
        <ul>${alone.map(item => html`<li>${graphButton(item)}</li>`)}</ul>
      </div>`}
    </div>` : html`<div class="fks-graph-empty" role="status">
      ${orphans ? 'No unlinked notes in this view. Clear “Unlinked notes only” to see the graph.' :
        'Nothing to show yet. Include papers or add a note.'}
    </div>`}
    ${obs.graphShowPapers && ctx.docs.length > 24 && html`<p>Up to 24 papers, starting with those linked to the active note.</p>`}
    ${!orphans && obs.graphShowTags && obs.notes.some(note => note.frontmatter.tags.length > 5)
      && html`<p>The first five tags on each note are shown.</p>`}
  </section>`;
}

// The stored coordinates always use the model's 820 × 500 space. A CSS-pixel
// viewBox keeps type, focus rings and hit targets legible even in a split pane.
const modelSize = { width: 820, height: 500 };
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max));
const keepInside = (point: Point, size: Size) => ({
  x: clamp(point.x, 16, size.width - 16), y: clamp(point.y, 16, size.height - 16),
});

export function graphPin(point: Point, size: Size): Point {
  return { x: point.x * modelSize.width / size.width, y: point.y * modelSize.height / size.height };
}

/** Separate crowded symbols without moving a user's pins. Fit the relaxed
 * cluster to the sheet, keeping the shape and a margin for titles. */
export function graphPositions(nodes: (Point & { pinned: boolean })[], size: Size): Point[] {
  const result: Point[] = [];
  const occupied: Point[] = [];
  const { width, height } = size;
  const free = nodes.filter(n => !n.pinned);
  const axis = (key: 'x' | 'y', extent: number) => {
    const values = free.map(n => n[key]);
    const low = Math.min(...values), high = Math.max(...values);
    return (v: number) => extent * (0.5 + 0.76 * (v - (low + high) / 2) / Math.max(225, high - low));
  };
  const projectX = axis('x', width), projectY = axis('y', height);
  nodes.forEach((n, i) => {
    if (!n.pinned) return;
    result[i] = keepInside({ x: n.x * width / modelSize.width, y: n.y * height / modelSize.height }, size);
    occupied.push(result[i]);
  });
  const gap = clamp(Math.sqrt(width * height / Math.max(1, nodes.length)) * 0.63, 29, 64);
  function nearby(origin: Point) {
    // Search a short spiral. If the map is completely packed, the list still
    // offers each endpoint independently, including coincident saved pins.
    let best = origin, space = -1;
    for (let i = 0; i < 120; i++) {
      const radius = Math.sqrt(i) * gap / 3, angle = i * 2.4;
      const p = keepInside({ x: origin.x + radius * Math.cos(angle), y: origin.y + radius * Math.sin(angle) }, size);
      let distance = Infinity;
      for (const q of occupied) {
        distance = Math.min(distance, (p.x - q.x) ** 2 + (p.y - q.y) ** 2);
        if (distance <= space) break;
      }
      if (distance >= gap ** 2) return p;
      if (distance > space) { best = p; space = distance; }
    }
    return best;
  }
  nodes.forEach((n, i) => {
    if (n.pinned) return;
    result[i] = nearby({ x: projectX(n.x), y: projectY(n.y) });
    occupied.push(result[i]);
  });
  return result;
}

/** Fit measured text, not a guessed character count. If there is no clear
 * slot, leave that title to the readout and the full, searchable link list. */
export function graphLabels(nodes: Box[], size: Size): (Point | undefined)[] {
  const taken: Box[] = nodes.map(({ x, y }) => ({ x: x - 14, y: y - 14, width: 28, height: 28 }));
  return nodes.map(({ x, y, width, height }) => {
    const middle = clamp(x - width / 2, 3, size.width - width - 3);
    const beside = clamp(y - height / 2, 3, size.height - height - 3);
    const candidates = [
      { x: middle, y: y + 16 }, { x: middle, y: y - 16 - height },
      { x: x + 16, y: beside }, { x: x - 16 - width, y: beside },
    ];
    const pos = candidates.find(p => p.x >= 2 && p.y >= 2 && p.x + width <= size.width - 2 &&
      p.y + height <= size.height - 2 && !taken.some(r => p.x < r.x + r.width + 1 && p.x + width + 1 > r.x &&
        p.y < r.y + r.height + 1 && p.y + height + 1 > r.y));
    if (pos) taken.push({ ...pos, width, height });
    return pos;
  });
}

type GraphActions = {
  open: (id: string) => void;
  pin: (id: string, position: Point) => void;
};

function graphPointer(svg: SVGSVGElement, ev: PointerEvent): Point | undefined {
  const matrix = svg.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(matrix.inverse());
  return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : undefined;
}

function wireMap(root: HTMLElement, svg: SVGSVGElement, { open, pin }: GraphActions) {
  const detail = root.querySelector<HTMLElement>('#obs-graph-detail')!;
  const reset = root.querySelector<HTMLButtonElement>('#obs-graph-relayout')!;
  const entries = [...svg.querySelectorAll<SVGGElement>('.fks-graph-node')].map(el => ({
    id: el.dataset.gnodeId!, el, x: Number(el.dataset.x), y: Number(el.dataset.y),
    pinned: el.dataset.pinned === 'true', degree: Number(el.dataset.degree),
    caption: el.querySelector<SVGGElement>('.fks-graph-caption')!,
    rect: el.querySelector<SVGRectElement>('.fks-graph-caption rect')!,
    text: el.querySelector<SVGTextElement>('text')!,
    box: { x: 0, y: 0, width: 0, height: 0 },
  }));
  type Entry = (typeof entries)[number];
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const lines = [...svg.querySelectorAll<SVGLineElement>('.fks-graph-lines line')].map(el => ({
    el, from: byId.get(el.dataset.from!)!, to: byId.get(el.dataset.to!)!,
  }));
  let size: Size;
  function draw() {
    for (const { el, from, to } of lines) {
      el.setAttribute('x1', String(from.box.x));
      el.setAttribute('y1', String(from.box.y));
      el.setAttribute('x2', String(to.box.x));
      el.setAttribute('y2', String(to.box.y));
    }
    const labels = graphLabels(entries.map(n => n.box), size);
    entries.forEach(({ el, caption, box }, i) => {
      el.setAttribute('transform', `translate(${box.x},${box.y})`);
      const pos = labels[i];
      caption.setAttribute('visibility', pos ? 'visible' : 'hidden');
      if (pos) caption.setAttribute('transform',
        `translate(${pos.x - box.x + box.width / 2},${pos.y - box.y + box.height / 2})`);
    });
  }
  function resize() {
    const { clientWidth: width, clientHeight: height } = svg;
    if (width < 36 || height < 36) return;
    size = { width, height };
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const positions = graphPositions(entries, size);
    const measure = entries.map(n => n.text.getBBox());
    entries.forEach((n, i) => {
      const w = Math.ceil(measure[i].width) + 10, h = Math.ceil(measure[i].height) + 5;
      n.box = { ...positions[i], width: w, height: h };
      n.rect.setAttribute('x', String(-w / 2));
      n.rect.setAttribute('y', String(-h / 2));
      n.rect.setAttribute('width', String(w));
      n.rect.setAttribute('height', String(h));
    });
    draw();
  }
  resize();
  const observer = new ResizeObserver(() => {
    if (!svg.isConnected) return observer.disconnect();
    resize();
  });
  observer.observe(svg);
  // Text scale can change while the sheet stays the same width.
  observer.observe(entries[0].text);

  function trace(entry?: Entry) {
    const near = new Set<Entry>();
    for (const { el, from, to } of lines) {
      const match = entry === from || entry === to;
      el.classList.toggle('is-traced', match);
      if (match) near.add(entry === from ? to : from);
    }
    for (const n of entries) {
      n.el.classList.toggle('is-traced', n === entry);
      n.el.classList.toggle('is-neighbor', near.has(n));
    }
    const selected = entry ?? entries[0];
    const kind = { note: 'Note', paper: 'Paper', tag: 'Tag' }[selected.el.dataset.kind!];
    detail.textContent = `${kind} · ${selected.el.dataset.name} · ${count(selected.degree, 'link')}${selected.pinned ? ' · Pinned' : ''}`;
    detail.title = detail.textContent;
  }
  trace();
  let focus: Entry | undefined;
  function select(entry: Entry, preventScroll = false) {
    for (const n of entries) n.el.setAttribute('tabindex', n === entry ? '0' : '-1');
    entry.el.focus({ preventScroll });
  }
  function place(n: Entry, point: Point) {
    const saved = graphPin(point, size);
    Object.assign(n, saved, { pinned: true });
    n.el.dataset.pinned = 'true';
    reset.disabled = false;
    trace(n);
    pin(n.id, saved);
  }
  let drag: { node: Entry; pointerId: number; start: Point; origin: Point; client: Point; moved: boolean } | undefined;
  let suppressClick: Entry | undefined;
  function move(ev: PointerEvent) {
    if (!drag || drag.pointerId !== ev.pointerId) return;
    if (!drag.moved && Math.hypot(ev.clientX - drag.client.x, ev.clientY - drag.client.y) < 4) return;
    const point = graphPointer(svg, ev);
    if (!point) return;
    drag.moved = true;
    const { node, start, origin } = drag;
    node.el.classList.add('is-dragging');
    Object.assign(node.box, keepInside({ x: origin.x + point.x - start.x, y: origin.y + point.y - start.y }, size));
    draw();
  }
  function finish(ev: PointerEvent, cancel: boolean) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    if (!cancel) move(ev);
    const { node, moved, origin } = drag;
    drag = undefined;
    node.el.classList.remove('is-dragging');
    if (!moved) return;
    suppressClick = node;
    if (cancel || Math.hypot(node.box.x - origin.x, node.box.y - origin.y) < 0.5) {
      Object.assign(node.box, origin);
      draw();
    } else {
      place(node, node.box);
    }
  }
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerup', ev => finish(ev, false));
  svg.addEventListener('pointercancel', ev => finish(ev, true));
  svg.addEventListener('lostpointercapture', ev => finish(ev, true));
  entries.forEach((node, index) => {
    const { el } = node;
    el.addEventListener('focus', () => { focus = node; trace(node); });
    el.addEventListener('blur', () => { focus = undefined; trace(); });
    el.addEventListener('pointerenter', () => { if (!drag) trace(node); });
    el.addEventListener('pointerleave', () => { if (!drag) trace(focus); });
    el.addEventListener('pointerdown', ev => {
      if (ev.button !== 0 || !ev.isPrimary || drag) return;
      suppressClick = undefined;
      const start = graphPointer(svg, ev);
      if (!start) return;
      drag = { node, pointerId: ev.pointerId, origin: { ...node.box }, start,
        client: { x: ev.clientX, y: ev.clientY }, moved: false };
      el.setPointerCapture(ev.pointerId);
      select(node, true);
    });
    el.addEventListener('click', ev => {
      if (suppressClick === node && ev.detail > 0) return;
      open(node.id);
    });
    el.addEventListener('keydown', ev => {
      if (ev.altKey || ev.ctrlKey || ev.metaKey || drag) return;
      const arrow = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key);
      if (!arrow && !['Enter', ' ', 'Home', 'End'].includes(ev.key)) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === 'Enter' || ev.key === ' ') return open(node.id);
      const step = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : -1;
      if (ev.shiftKey && arrow) {
        const vertical = ev.key === 'ArrowUp' || ev.key === 'ArrowDown';
        const point = keepInside({ x: node.box.x + (vertical ? 0 : step * 12),
          y: node.box.y + (vertical ? step * 12 : 0) }, size);
        if (point.x === node.box.x && point.y === node.box.y) return;
        Object.assign(node.box, point);
        draw();
        return place(node, point);
      }
      const next = ev.key === 'Home' ? 0 : ev.key === 'End' ? entries.length - 1 :
        (index + step + entries.length) % entries.length;
      select(entries[next]);
    });
  });
}

export function wireNoteGraph(root: HTMLElement, actions: GraphActions) {
  const svg = root.querySelector<SVGSVGElement>('#obs-force-svg');
  if (!svg) return;
  const map = root.querySelector<HTMLElement>('#obs-graph-map')!;
  const list = root.querySelector<HTMLElement>('#obs-graph-list')!;
  const mapBtn = root.querySelector<HTMLButtonElement>('#obs-graph-map-mode')!;
  const listBtn = root.querySelector<HTMLButtonElement>('#obs-graph-list-mode')!;
  const display = (asList: boolean) => {
    map.hidden = asList;
    list.hidden = !asList;
    mapBtn.setAttribute('aria-pressed', String(!asList));
    listBtn.setAttribute('aria-pressed', String(asList));
  };
  mapBtn.addEventListener('click', () => display(false));
  listBtn.addEventListener('click', () => display(true));
  const find = list.querySelector<HTMLInputElement>('#obs-graph-find')!;
  const matches = list.querySelector<HTMLElement>('#obs-graph-matches')!;
  const alone = list.querySelector<HTMLElement>('.fks-graph-alone');
  const rows = [...list.querySelectorAll('li')].map(row => ({
    row,
    endpoints: [...row.querySelectorAll('[data-graph-open]')].map(el => el.textContent?.toLowerCase() ?? ''),
  }));
  find.addEventListener('input', () => {
    const query = find.value.trim().toLowerCase();
    let total = 0;
    for (const { row, endpoints } of rows) {
      row.hidden = !endpoints.some(text => text.includes(query));
      if (!row.hidden) total++;
    }
    if (alone) alone.hidden = !alone.querySelector('li:not([hidden])');
    matches.textContent = !query ? '' : total ? `${total} ${total === 1 ? 'match' : 'matches'}` : 'No matches. Try another title, citekey or tag.';
  });
  list.querySelectorAll<HTMLButtonElement>('[data-graph-open]').forEach(button => {
    button.addEventListener('click', () => actions.open(button.dataset.graphOpen!));
  });
  wireMap(root, svg, actions);
}
