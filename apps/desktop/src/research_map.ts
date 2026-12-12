import { html, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import { evidenceMap, mapCell, mapQuestion, matrixRows, rowMatches, type ClaimRow, type MapLens } from './research_map_core';
import { STANCES, type Evidence } from './research_project';
import { clipText, deliverSelection, emptyPanel, paperTitle, plural, sampleTag, type Studio } from './research_shared';

const LENSES: [MapLens, string][] = [
  ['all', 'All claims'], ['opposing', 'Support and challenge'], ['single', 'One source'],
  ['unverified', 'Needs checking'], ['noChallenge', 'No challenge recorded'],
];
const ROWS = 7;
const COLUMNS = 5;
interface MapState {
  project: string;
  lens: MapLens;
  page: number;
  paperPage: number;
  selected?: string;
  source?: string;
  query: string;
  paperQuery: string;
}
let last: MapState | undefined;

export function selectMapClaim(studio: Studio, claim?: string): void {
  const { project, options } = studio;
  const { rows, paperIds } = evidenceMap(project.evidence, project.paperIds);
  const index = Math.max(0, rows.findIndex((row) => row.claim === claim));
  const column = paperIds.findIndex((id) => rows[index]?.byPaper.has(id));
  last = {
    project: JSON.stringify([options.libraryId, project.id]), lens: 'all',
    page: Math.floor(index / ROWS), paperPage: Math.floor(Math.max(0, column) / COLUMNS),
    selected: rows[index]?.claim, query: '', paperQuery: '',
  };
}

interface MapActions {
  card: (e: Evidence) => SafeHtml;
  bind: (node: HTMLElement, e: Evidence) => void;
  unassigned: () => void;
}

/** A bounded, keyboard-operable claim-by-source table. Choosing an empty cell
 * starts a reading note for that exact claim and source. */
export function mountClaimMap(host: HTMLElement, studio: Studio, actions: MapActions) {
  const { project, byId, options } = studio;
  const { rows, paperIds, unassigned, sourceTitles } = evidenceMap(project.evidence, project.paperIds);
  const projectKey = JSON.stringify([options.libraryId, project.id]);
  const state: MapState = last?.project === projectKey ? last : {
    project: projectKey, lens: 'all', page: 0, paperPage: 0, query: '', paperQuery: '',
  };
  last = state;
  const name = (id: string) => {
    const doc = byId.get(id);
    return doc ? paperTitle(doc) : sourceTitles.get(id) || 'Unavailable source';
  };
  const short = (id: string) => {
    const doc = byId.get(id);
    const author = doc?.authors_display?.split(/[,;]| and /)[0]?.trim();
    return clipText([author || name(id), doc?.year].filter(Boolean).join(' '), 26);
  };
  const assign = unassigned.length ? html`<button class="rs-link" data-unassigned>${plural(unassigned.length, 'entry', 'entries')} without a claim</button>` : html``;
  if (!rows.length) {
    setHtml(host, emptyPanel('Connect your first source to a claim',
      'In an evidence entry, add a claim to examine. Use the same claim on more passages to compare their sources.', assign));
    host.querySelector('[data-unassigned]')?.addEventListener('click', actions.unassigned);
    return;
  }

  setHtml(host, html`<div class="rs-map">
    <div class="rs-panel rs-map-controls">
      <div class="rs-heading-row"><h3>Where do sources agree or differ?</h3>${assign}</div>
      <div class="rs-filter-row" role="group" aria-label="Find claims">
        ${LENSES.map(([lens, label]) => html`<button class="rs-filter" data-map-lens="${lens}" aria-pressed="${String(lens === state.lens)}">
          ${label} <span>${rows.filter((row) => rowMatches(row, lens)).length.toLocaleString()}</span>
        </button>`)}
      </div>
      <div class="rs-map-search">
        <label>Find a claim<input type="search" data-query-claim value="${state.query}" placeholder="Search claims and notes"></label>
        <label>Find a paper<input type="search" data-query-paper value="${state.paperQuery}" placeholder="Title, author or citation key"></label>
        <button class="rs-button" data-map-reset>Reset filters</button>
      </div>
    </div>
    <div class="rs-map-grid">
      <div class="rs-panel rs-map-panel">
        <p role="status" class="rs-muted" data-map-count></p>
        <div data-map-table></div>
        <div class="rs-map-key">
          ${Object.entries(STANCES).map(([key, value]) => html`<span><i data-kind="${key}">${{ supports: '+', challenges: '−', context: 'C', method: 'M' }[key as keyof typeof STANCES]}</i>${value}</span>`)}
          <span><i data-kind="mixed">≡</i>Multiple roles</span>
        </div>
        <p class="rs-muted">Numbers count entries. An outline with dashes means a source still needs checking. The roles are your classifications. Assess study quality separately.</p>
        <div class="rs-actions">
          <button class="rs-button" data-map-calc>${icon('sheet', 15)} Open this page in Calc</button>
          <button class="rs-button" data-map-browse>Browse papers</button>
        </div>
      </div>
      <aside class="rs-panel rs-map-review" data-map-review aria-label="Selected claim"></aside>
    </div>
  </div>`);
  const table = host.querySelector<HTMLElement>('[data-map-table]')!;
  const side = host.querySelector<HTMLElement>('[data-map-review]')!;
  const count = host.querySelector<HTMLElement>('[data-map-count]')!;
  const calc = host.querySelector<HTMLButtonElement>('[data-map-calc]')!;
  const claims = host.querySelector<HTMLInputElement>('[data-query-claim]')!;
  const papers = host.querySelector<HTMLInputElement>('[data-query-paper]')!;
  let visible: ClaimRow[] = [];
  let columns: string[] = [];

  function review(row?: ClaimRow, id?: string) {
    state.selected = row?.claim;
    state.source = id;
    if (!row) {
      setHtml(side, html`<h3>No claim selected</h3><p>Try another filter or add a source to your project.</p>`);
      return;
    }
    table.querySelectorAll<HTMLElement>('[data-row]').forEach((button) => {
      const col = button.dataset.col;
      const selected = visible[Number(button.dataset.row)] === row && (col === undefined ? !id : columns[Number(col)] === id);
      button.setAttribute('aria-pressed', String(selected));
    });
    const all = row.entries;
    const selected = id ? row.byPaper.get(id) ?? [] : all;
    const question = mapQuestion(row);
    const available = !id || byId.has(id);
    const summary = [plural(row.byPaper.size, 'source'), plural(all.length, 'entry', 'entries'),
      `${all.filter((e) => e.checked).length} checked`].join(' · ');
    let limit = 5;
    setHtml(side, html`<div class="rs-map-claim">
      <span class="rs-kicker">Selected claim</span><h3>${row.claim}</h3><p class="rs-muted">${summary}</p>
      <div class="rs-map-question"><p>${question}</p>
        <div class="rs-actions">
          <button class="rs-button" data-map-idea>${icon('sparkles', 15)} Explore idea</button>
          <button class="rs-button" data-map-task>${icon('plus', 15)} Add task</button>
        </div>
        <small>Ideas and tasks use all sources for this claim.</small>
      </div>
      ${id && html`<div class="rs-heading-row"><strong>${name(id)} ${sampleTag(id)}</strong>
        <button class="rs-link" data-map-all>All claim entries</button></div>`}
      <div class="rs-actions">
        ${available && html`<button class="rs-button is-primary" data-map-add>${icon('plus', 15)} ${id ? 'Record a finding' : 'Add a source'}</button>`}
        ${id && available && html`<button class="rs-button" data-map-inspect>Inspect paper</button>`}
      </div>
    </div><div class="rs-map-entries" data-map-entries></div>`);
    const results = side.querySelector<HTMLElement>('[data-map-entries]')!;
    function renderEntries() {
      setHtml(results, html`${selected.length ? selected.slice(0, limit).map(actions.card) : html`<p>No entry connects this paper to the claim yet.</p>`}
        ${selected.length > limit && html`<button class="rs-button" data-next-entries>More entries</button>`}`);
      results.querySelectorAll<HTMLElement>('[data-evidence]').forEach((node, i) => actions.bind(node, selected[i]));
      results.querySelector('[data-next-entries]')?.addEventListener('click', () => {
        const index = limit;
        limit += 5;
        renderEntries();
        results.querySelectorAll<HTMLElement>('[data-evidence]')[index]?.querySelector('button')?.focus();
      });
    }
    renderEntries();
    side.querySelector('[data-map-all]')?.addEventListener('click', () => {
      review(row);
      table.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus();
    });
    side.querySelector('[data-map-add]')?.addEventListener('click', () => studio.capture(
      id ? { docId: id, kind: 'Reading note', text: '' } : undefined, undefined, row.claim));
    side.querySelector('[data-map-inspect]')?.addEventListener('click', () => studio.navigate('papers', id));
    const ids = [...row.byPaper.keys()];
    side.querySelector('[data-map-idea]')!.addEventListener('click', () => studio.idea({
      prompt: `${question} Claim — ${row.claim}`, paperIds: ids,
    }));
    side.querySelector('[data-map-task]')!.addEventListener('click', () => studio.addTask(`${question}\n${row.claim}`, ids));
  }

  function pager(unit: string, offset: number, size: number, total: number) {
    if (total <= size) return html``;
    const pages = Math.ceil(total / size);
    return html`<span class="rs-map-pager">
      <button class="rs-button" data-page-map="${unit}" data-delta="-1" aria-label="Previous ${unit}" ${!offset ? 'disabled' : ''}>${icon('arrow_left', 15)}</button>
      ${unit} ${offset + 1} / ${pages}
      <button class="rs-button" data-page-map="${unit}" data-delta="1" aria-label="Next ${unit}" ${offset + 1 >= pages ? 'disabled' : ''}>${icon('arrow_right', 15)}</button>
    </span>`;
  }

  function draw() {
    const query = state.query.trim().toLowerCase();
    const term = state.paperQuery.trim().toLowerCase();
    const matches = rows.filter((r) => rowMatches(r, state.lens) && (!query || r.claim.toLowerCase().includes(query)
      || r.entries.some((e) => `${e.text} ${e.interpretation}`.toLowerCase().includes(query))));
    const ids = paperIds.filter((id) => {
      const doc = byId.get(id);
      return !term || `${name(id)} ${doc?.authors_display ?? ''} ${doc?.citekey ?? ''}`.toLowerCase().includes(term);
    });
    state.page = Math.max(0, Math.min(state.page, Math.ceil(matches.length / ROWS) - 1));
    state.paperPage = Math.max(0, Math.min(state.paperPage, Math.ceil(ids.length / COLUMNS) - 1));
    visible = matches.slice(state.page * ROWS, (state.page + 1) * ROWS);
    columns = ids.slice(state.paperPage * COLUMNS, (state.paperPage + 1) * COLUMNS);
    count.textContent = `${plural(matches.length, 'claim')} × ${plural(ids.length, 'paper')} · Choose a claim or cell to inspect it.`;
    calc.disabled = !visible.length || !columns.length;
    if (calc.disabled) {
      setHtml(table, html`<p>No matches. Try a different claim or paper.</p>`);
      review();
      return;
    }
    setHtml(table, html`<div class="rs-map-table-scroll" tabindex="0" role="region" aria-label="Claim map">
      <table class="rs-map-table" aria-label="Evidence entries by claim and source">
        <thead><tr><th scope="col">Claim</th>${columns.map((id) => html`<th scope="col" title="${name(id)}">${short(id)}</th>`)}</tr></thead>
        <tbody>${visible.map((row, j) => html`<tr>
          <th scope="row"><button type="button" data-row="${j}" title="${row.claim}" aria-label="Inspect claim ${row.claim}">
            ${clipText(row.claim, 92)}<span>${plural(row.byPaper.size, 'source')}</span></button></th>
          ${columns.map((id, i) => {
            const cell = mapCell(row.byPaper.get(id) ?? []);
            const label = `${row.claim} · ${name(id)} · ${cell.label}`;
            return html`<td><button type="button" data-row="${j}" data-col="${i}" aria-label="${label}" title="${label}">
              <span data-kind="${cell.kind}" data-size="${Math.min(3, cell.total)}"
                data-unchecked="${String(cell.checked < cell.total)}" aria-hidden="true">
                ${cell.total ? `${cell.short} ${cell.total}` : '·'}
              </span></button></td>`;
          })}
        </tr>`)}</tbody>
      </table>
    </div><div class="rs-heading-row">
      ${pager('claims', state.page, ROWS, matches.length)}
      ${pager('papers', state.paperPage, COLUMNS, ids.length)}
    </div>`);
    table.querySelectorAll<HTMLButtonElement>('[data-row]').forEach((button) => {
      const r = Number(button.dataset.row);
      const c = Number(button.dataset.col ?? -1);
      // Chrome can leave the right edge of a focused cell clipped, or the
      // whole button covered by the sticky claim when moving left.
      button.addEventListener('focus', () => {
        if (c < 0) return;
        const scroller = table.querySelector<HTMLElement>('.rs-map-table-scroll')!;
        const left = table.querySelector('tbody th')!.getBoundingClientRect().right;
        const right = scroller.getBoundingClientRect().right;
        const bounds = button.getBoundingClientRect();
        if (bounds.left < left + 3) scroller.scrollLeft -= left + 3 - bounds.left;
        else if (bounds.right > right - 3) scroller.scrollLeft += bounds.right - right + 3;
      });
      button.addEventListener('click', () => {
        review(visible[r], columns[c]);
        if (side.getBoundingClientRect().top > table.getBoundingClientRect().bottom) {
          side.scrollIntoView({ block: 'start' });
          side.querySelector('button')?.focus({ preventScroll: true });
        }
      });
      button.addEventListener('keydown', (event) => {
        const y = r + (event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0);
        const x = c + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0);
        if (x === c && y === r || x < -1 || event.ctrlKey || event.metaKey || event.altKey) return;
        const next = table.querySelector<HTMLButtonElement>(`[data-row="${y}"]${x >= 0 ? `[data-col="${x}"]` : ':not([data-col])'}`);
        if (next) { event.preventDefault(); next.focus(); }
      });
    });
    table.querySelectorAll<HTMLButtonElement>('[data-page-map]').forEach((button) => {
      button.addEventListener('click', () => {
        const unit = button.dataset.pageMap;
        const delta = Number(button.dataset.delta);
        if (unit === 'claims') state.page += delta;
        else state.paperPage += delta;
        draw();
        const focus = table.querySelector<HTMLButtonElement>(`[data-page-map="${unit}"][data-delta="${delta}"]:enabled`)
          ?? table.querySelector<HTMLButtonElement>(`[data-page-map="${unit}"]:enabled`);
        focus?.focus();
      });
    });
    review(visible.find((r) => r.claim === state.selected) ?? visible[0], columns.find((id) => id === state.source));
  }
  function apply(lens: MapLens) {
    state.lens = lens;
    state.page = 0;
    state.paperPage = 0;
    state.query = claims.value;
    state.paperQuery = papers.value;
    host.querySelectorAll<HTMLButtonElement>('[data-map-lens]').forEach((btn) =>
      btn.setAttribute('aria-pressed', String(lens === btn.dataset.mapLens)));
    draw();
  }
  host.querySelectorAll<HTMLButtonElement>('[data-map-lens]').forEach((button) =>
    button.addEventListener('click', () => apply(button.dataset.mapLens as MapLens)));
  claims.addEventListener('input', () => apply(state.lens));
  papers.addEventListener('input', () => apply(state.lens));
  host.querySelector('[data-map-reset]')!.addEventListener('click', () => {
    claims.value = papers.value = '';
    state.source = undefined;
    apply('all');
  });
  host.querySelector('[data-unassigned]')?.addEventListener('click', actions.unassigned);
  host.querySelector('[data-map-browse]')!.addEventListener('click', () => studio.navigate('papers', undefined, 'choose'));
  calc.addEventListener('click', () => {
    const page = visible;
    void deliverSelection(studio, columns, calc, '[data-view=map]', () => visible === page,
      () => options.onTable(`${project.title} claim map`, matrixRows(page, columns, name)));
  });
  draw();
}
