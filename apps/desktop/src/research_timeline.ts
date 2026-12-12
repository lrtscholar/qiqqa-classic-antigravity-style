import { html, setHtml, type SafeHtml } from './html_util';
import { literalNoteText as literal } from './literature_source';
import { icon } from './icons';
import { isSampleDoc } from './sample_library';
import { safeSpreadsheetText } from './research_map_core';
import { type Evidence } from './research_project';
import { clipText, deliverSelection, plural, selectionSources, type SelectionHandoff, type Studio } from './research_shared';
import {
  cellName, CLOCKS, compareTimeline, comparisonPrompt, periodOf, samePoint, timeline, TIMELINE_ROLES,
  type Cell, type Clock, type Coordinate, type Role, type Selection, type TimelineScope,
} from './research_timeline_core';

interface TimelineActions {
  card: (entry: Evidence) => SafeHtml;
  bind: (node: HTMLElement, entry: Evidence) => void;
  rows: (entries: Evidence[]) => string[][];
  note: (entries: Evidence[]) => string;
  csv: (rows: string[][]) => void;
}
type WindowState = {
  scope: TimelineScope;
  pin?: Coordinate;
  point?: Coordinate;
  group: Selection;
  end?: string;
  limit: number;
};
const ROLES = Object.keys(TIMELINE_ROLES) as Role[];
const WIDTH = 8;
const PAGE = 12;
const allEntries = (n: number) => plural(n, 'entry', 'entries');
const caption = (point: Cell) => `${cellName(point)} · ${plural(point.ids.size, 'source')} · ${allEntries(point.items.length)} · ${point.checked} checked`;
const claimName = (name: string) => name ? `Claim · ${name}` : 'No claim';
// Remember only coordinates for recently used projects. Never retain source
// records, passages or computed rows when leaving the chart.
const views = new Map<string, WindowState>();
const MAX_VIEWS = 64;
function timelineView(libraryId: string, projectId: string): WindowState {
  const key = JSON.stringify([libraryId, projectId]);
  const view: WindowState = views.get(key) ?? { scope: { clock: 'year', status: 'all' }, group: 'both', limit: PAGE };
  views.delete(key);
  views.set(key, view);
  if (views.size > MAX_VIEWS) views.delete(views.keys().next().value!);
  return view;
}

function marker(cell: Cell, maximum: number, state: WindowState, index: number) {
  const size = cell.ids.size;
  const a = samePoint(cell, state.pin);
  const b = !a && samePoint(cell, state.point);
  const badge = a ? 'A' : state.pin && b ? 'B' : '';
  const label = caption(cell);
  // Keep a visible gap between the largest volume mark and its check ring.
  const radius = size ? (20 * Math.sqrt(size / Math.max(1, maximum))).toFixed(3) : '0';
  return html`<td>
    <button class="rs-time-mark" data-time-cell="${index}" data-role="${cell.role}" type="button"
      aria-pressed="${String(a || b)}" data-group-mark="${badge}" data-empty="${String(!size)}"
      title="${label}" aria-label="${badge ? badge + ' · ' : ''}${label}" aria-controls="rs-time-results">
      ${size > 0 && html`<svg viewBox="0 0 52 52" focusable="false" aria-hidden="true">
        <circle cx="26" cy="26" r="${radius}" class="rs-time-volume"></circle>
        ${cell.checked !== cell.items.length && html`<circle cx="26" cy="26" r="24" class="rs-time-dash"></circle>`}
      </svg>`}
      <strong>${size.toLocaleString()}</strong>
      ${badge && html`<span aria-hidden="true">${badge}</span>`}
    </button>
  </td>`;
}

function groupCard(tag: 'A' | 'B', group: Cell) {
  return html`<div class="rs-time-stat">
    <span class="rs-time-label">${tag}</span>
    <div><strong>${cellName(group)}</strong>
      <div class="rs-muted">${plural(group.ids.size, 'source')} · ${allEntries(group.items.length)} · ${group.checked} checked</div>
    </div>
  </div>`;
}

export function mountTimeline(host: HTMLElement, studio: Studio, actions: TimelineActions) {
  const { project, options, byId } = studio;
  const state = timelineView(options.libraryId, project.id);
  const adjust = () => {
    state.pin = state.point = state.end = undefined;
    state.group = 'both';
    state.limit = PAGE;
  };
  const lookup = () => timeline(project.evidence, byId, state.scope);
  let data = lookup();
  const claims = [...data.claims].sort((a, b) => a.localeCompare(b));
  if (state.scope.claim !== undefined && !data.claims.has(state.scope.claim)) claims.push(state.scope.claim);
  setHtml(host, html`<div class="rs-time">
    <section class="rs-panel rs-time-chart" aria-labelledby="rs-time-heading">
      <div class="rs-heading-row"><div>
        <h3 id="rs-time-heading">Evidence over time</h3>
        <p class="rs-muted">Choose a circle to see its sources. Pin it to compare two groups.</p>
      </div><button class="rs-button" data-time-reset type="button">Reset view</button></div>
      <div class="rs-time-filters">
        <label>Group by<select data-time-clock>
          ${Object.entries(CLOCKS).map(([value, name]) => html`<option value="${value}">${name}</option>`)}
        </select></label>
        <label>Claim<select data-time-claim>
          <option value="">All claims and unassigned</option>
          ${claims.map((item, i) => html`<option value="${i}">${claimName(item)}${data.claims.has(item) ? '' : ' (no entries)'}</option>`)}
        </select></label>
        <label>Source check<select data-time-status>
          <option value="all">Any status</option><option value="unchecked">Needs checking</option><option value="checked">Checked</option>
        </select></label>
      </div>
      <div class="rs-time-jump"><span role="status" data-time-hint aria-atomic="true"></span>
        <button class="rs-link" type="button" data-time-inspect aria-controls="rs-time-results">Inspect entries ${icon('arrow_right', 14)}</button>
      </div>
      <div data-time-grid></div>
    </section>
    <section class="rs-panel rs-time-results" id="rs-time-results" aria-label="Evidence selection" tabindex="-1"></section>
  </div>`);
  const grid = host.querySelector<HTMLElement>('[data-time-grid]')!;
  const results = host.querySelector<HTMLElement>('#rs-time-results')!;
  const clock = host.querySelector<HTMLSelectElement>('[data-time-clock]')!;
  const claim = host.querySelector<HTMLSelectElement>('[data-time-claim]')!;
  const status = host.querySelector<HTMLSelectElement>('[data-time-status]')!;
  const setFilters = () => {
    clock.value = state.scope.clock;
    const q = state.scope.claim;
    claim.value = q === undefined ? '' : String(claims.indexOf(q));
    claim.title = q === undefined ? 'All claims and unassigned' : claimName(q);
    status.value = state.scope.status;
  };
  setFilters();
  function refresh() {
    adjust();
    setFilters();
    data = lookup();
    render();
  }
  clock.addEventListener('change', () => { state.scope.clock = clock.value as Clock; refresh(); });
  status.addEventListener('change', () => { state.scope.status = status.value as TimelineScope['status']; refresh(); });
  claim.addEventListener('change', () => { state.scope.claim = claim.value === '' ? undefined : claims[Number(claim.value)]; refresh(); });
  host.querySelector('[data-time-reset]')!.addEventListener('click', () => {
    state.scope = { clock: 'year', status: 'all' };
    refresh();
  });
  const focus = (selector: string) => {
    const el = host.querySelector<HTMLElement>(selector) ?? results;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const hint = host.querySelector<HTMLElement>('[data-time-hint]')!;
  host.querySelector('[data-time-inspect]')!.addEventListener('click', () => {
    results.focus({ preventScroll: true });
    results.scrollIntoView({ block: 'start', inline: 'nearest' });
  });
  function render(restore?: string) {
    const { dates, counts, maximum, filtered } = data;
    const requested = state.end ? dates.indexOf(state.end) + 1 : 0;
    const end = Math.max(Math.min(WIDTH, dates.length), requested || dates.length);
    const start = Math.max(0, end - WIDTH);
    const shown = dates.slice(start, end);
    const ids = [...(counts.get('all') ?? [])];
    const samples = ids.filter(isSampleDoc).length;
    const missing = ids.filter((id) => !byId.has(id)).length;
    hint.textContent = state.point
      ? (state.pin ? 'B · ' : '') + caption(data.cell(state.point))
      : state.pin ? `A · ${cellName(state.pin)} pinned. Choose another group.`
        : 'Arrow keys move between cells. Enter selects a group.';
    setHtml(grid, html`<div class="rs-time-summary">
      <span>${plural(ids.length, 'source')} · ${allEntries(filtered.length)}
        ${samples > 0 && html`<span class="rs-sample">${plural(samples, 'sample')}</span>`}
        ${missing > 0 && html`<span class="rs-time-warning"> · ${missing} unavailable</span>`}
      </span>
      ${dates.length > WIDTH && html`<div class="rs-actions">
        <button class="rs-button" data-time-page="older" type="button" ${!start && html`disabled`}>Earlier</button>
        <span>${start + 1}–${end} of ${dates.length}</span>
        <button class="rs-button" data-time-page="newer" type="button" ${end === dates.length && html`disabled`}>Later</button>
      </div>`}
    </div>
    ${shown.length ? html`<div class="rs-time-area">
      <table class="rs-time-table" aria-label="Distinct sources by role and date" aria-describedby="rs-time-guide">
        <thead><tr><th scope="col">Role</th>${shown.map((date) => html`<th scope="col">${date}</th>`)}</tr></thead>
        <tbody>${ROLES.map((role) => html`<tr data-kind="${role}">
          <th scope="row">${TIMELINE_ROLES[role]}</th>
          ${shown.map((date, i) => marker(data.cell({ date, role }), maximum, state, i))}
        </tr>`)}</tbody>
      </table>
    </div>` : html`<p class="rs-time-empty" role="status">No entries match these filters. Change a filter or reset the view.</p>`}
    <div class="rs-time-guide" id="rs-time-guide">
      <span><i aria-hidden="true"></i> Circle area shows distinct sources</span>
      <span><i aria-hidden="true"></i> Dashed ring means a check is open</span>
    </div>
    <p class="rs-muted rs-time-method">Only represented periods appear. A source can have several roles. Counts describe your notes and do not measure study quality or effect.</p>`);
    grid.querySelectorAll<HTMLButtonElement>('[data-time-page]').forEach((button) =>
      button.addEventListener('click', () => {
        const earlier = button.dataset.timePage === 'older';
        state.end = dates[(earlier ? Math.max(WIDTH, start) : Math.min(dates.length, end + WIDTH)) - 1];
        render(`[data-time-page="${earlier ? 'newer' : 'older'}"]`);
      }));
    const cellKey = (i: number, kind: Role) => `[data-time-cell="${i}"][data-role="${kind}"]`;
    const cells = [...grid.querySelectorAll<HTMLButtonElement>('[data-time-cell]')];
    const active = cells.find((button) => button.dataset.groupMark === 'B')
      ?? cells.find((button) => button.getAttribute('aria-pressed') === 'true') ?? cells[0];
    cells.forEach((button) => {
      button.tabIndex = button === active ? 0 : -1;
      button.addEventListener('focus', () => {
        for (const cell of cells) cell.tabIndex = cell === button ? 0 : -1;
      });
      const i = Number(button.dataset.timeCell);
      const role = button.dataset.role as Role;
      button.addEventListener('click', () => {
        const point = { date: shown[i], role };
        state.point = samePoint(point, state.pin) ? undefined : point;
        state.group = 'both';
        state.limit = PAGE;
        render(cellKey(i, role));
      });
      button.addEventListener('keydown', (event) => {
        const row = ROLES.indexOf(role);
        const at = (column: number, r: number) => cellKey(Math.max(0, Math.min(column, shown.length - 1)), ROLES[Math.max(0, Math.min(r, ROLES.length - 1))]);
        const nav: Record<string, string> = {
          ArrowLeft: at(i - 1, row), ArrowRight: at(i + 1, row), ArrowUp: at(i, row - 1), ArrowDown: at(i, row + 1),
          Home: at(0, row), End: at(shown.length - 1, row),
        };
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !Object.hasOwn(nav, event.key)) return;
        event.preventDefault();
        focus(nav[event.key]);
      });
    });
    renderResults();
    if (restore) focus(restore);
  }

  function renderResults() {
    const a = state.pin && data.cell(state.pin);
    const b = state.point && data.cell(state.point);
    const pair = a && b ? compareTimeline(a, b) : undefined;
    const items = pair?.groups[state.group] ?? (a ?? b)?.items ?? data.filtered;
    const sourceIds = new Set(items.map((e) => e.docId));
    const sampleCount = [...sourceIds].filter(isSampleDoc).length;
    const missingCount = [...sourceIds].filter((id) => !byId.has(id)).length;
    const available = [...sourceIds].filter((id) => byId.has(id));
    const title = pair ? 'Compare groups' : a ? 'Choose a second group' : b ? cellName(b) : 'All matching entries';
    const aEntries = new Set(a?.items.map((e) => e.id));
    const bEntries = new Set(b?.items.map((e) => e.id));
    const tag = (e: Evidence) => aEntries.has(e.id) ? bEntries.has(e.id) ? 'A + B' : 'A' : 'B';
    const groups: Record<Selection, string> = { both: 'Both', a: 'Group A', b: 'Group B', shared: 'Shared sources' };
    state.limit = Math.min(state.limit, Math.max(1, Math.ceil(items.length / PAGE)) * PAGE);
    const visible = items.slice(0, state.limit);
    const canCompare = !!a?.items.length && !!b?.items.length && [...a.ids, ...b.ids].every((id) => byId.has(id));
    setHtml(results, html`<div class="rs-heading-row">
      <h3>${title}</h3>
      ${(a || b) && html`<button class="rs-link" data-clear-time type="button">Clear selection</button>`}
    </div>
    ${a && html`<div class="rs-time-pair">${groupCard('A', a)}${b && groupCard('B', b)}</div>`}
    ${pair && html`<p class="rs-muted">${plural(pair.shared.size, 'source')} in both groups. Each entry appears once.</p>
      <div class="rs-actions rs-time-groups" role="group" aria-label="Entries to inspect and export">
        ${Object.entries(groups).map(([value, label]) => html`<button class="rs-filter" data-time-group="${value}"
          aria-pressed="${String(value === state.group)}" type="button">${label} <span>${pair.groups[value as Selection].length}</span></button>`)}
      </div>`}
    ${pair && !canCompare && html`<p class="rs-time-warning">Both groups need entries with available sources to start a linked comparison.</p>`}
    <p class="rs-time-current" role="status" aria-atomic="true">${pair ? groups[state.group] + ' · ' : ''}
      ${allEntries(items.length)} · ${plural(sourceIds.size, 'source')} · ${items.filter((e) => e.checked).length} checked
      ${sampleCount > 0 && html`<span class="rs-sample">${plural(sampleCount, 'sample')}</span>`}
      ${missingCount > 0 && html`<span class="rs-time-warning"> · ${missingCount} unavailable</span>`}
    </p>
    <div class="rs-actions rs-time-tools">
      ${b && !a && html`<button type="button" class="rs-button is-primary" data-pin-time ${!b.items.length && html`disabled`}>Pin to compare</button>`}
      ${pair && html`<button type="button" class="rs-button is-primary" data-time-idea ${!canCompare && html`disabled`}>${icon('sparkles', 16)} Compare A and B</button>`}
      <button type="button" class="rs-button" data-time-task ${!items.length && html`disabled`}>${icon('plus', 15)} Home task</button>
      <button type="button" class="rs-button" data-time-note ${!items.length && html`disabled`}>Save to Notes</button>
      <button type="button" class="rs-button" data-time-table ${!items.length && html`disabled`}>Open in Calc</button>
      <button type="button" class="rs-button" data-time-csv ${!items.length && html`disabled`}>Download CSV</button>
    </div>
    <button type="button" class="rs-link rs-back-time" data-time-back>Return to chart</button>
    <div class="rs-time-list">
      ${visible.map((e) => html`<section class="rs-time-item">
        <h4>${pair && html`<span class="rs-time-label">${tag(e)}</span>`} ${e.claim.trim() || 'No claim'}
          ${isSampleDoc(e.docId) && html`<span class="rs-sample">Sample</span>`}</h4>
        ${actions.card(e)}
      </section>`)}
      ${!items.length && html`<p class="rs-muted">${pair && state.group === 'shared'
        ? 'No source appears in both groups.' : 'This selection has no entries.'}</p>`}
      ${items.length > visible.length && html`<button class="rs-button" type="button" data-time-more>Show more entries</button>`}
    </div>`);
    results.querySelectorAll<HTMLElement>('[data-evidence]').forEach((el, i) => actions.bind(el, visible[i]));
    results.querySelector('[data-time-back]')!.addEventListener('click', () =>
      focus(data.dates.length ? '[data-time-cell][tabindex="0"]' : '[data-time-claim]'));
    results.querySelector('[data-clear-time]')?.addEventListener('click', () => {
      state.pin = state.point = undefined;
      state.group = 'both';
      state.limit = PAGE;
      render('#rs-time-results');
    });
    results.querySelector('[data-pin-time]')?.addEventListener('click', () => {
      state.pin = state.point;
      state.point = undefined;
      render('[data-group-mark=A]');
    });
    results.querySelectorAll<HTMLButtonElement>('[data-time-group]').forEach((button) =>
      button.addEventListener('click', () => {
        state.group = button.dataset.timeGroup as Selection;
        state.limit = PAGE;
        renderResults();
        focus('[data-time-group][aria-pressed=true]');
      }));
    results.querySelector('[data-time-more]')?.addEventListener('click', () => {
      state.limit += PAGE;
      renderResults();
      focus(`.rs-time-item:nth-child(${visible.length + 1}) [data-act="edit"]`);
    });

    const scope = state.scope;
    const filterStatus = scope.status === 'all' ? 'Any status' : scope.status === 'checked' ? 'Checked' : 'Needs checking';
    const groupNames = a && b ? `A · ${cellName(a)} / B · ${cellName(b)} / ${groups[state.group]}` : a ? cellName(a) : title;
    const filters = [CLOCKS[scope.clock], scope.claim === undefined ? 'All claims and unassigned' : claimName(scope.claim),
      filterStatus].join(' · ');
    const context = `${filters} · ${groupNames}`;
    const rows = () => {
      const [headers, ...entries] = actions.rows(items);
      return [
        ['View', 'Group', 'Date basis', 'Period', 'Record', ...headers],
        ...entries.map((row, i) => {
          const entry = items[i];
          const doc = byId.get(entry.docId);
          return [safeSpreadsheetText(context), pair ? tag(entry) : '', CLOCKS[scope.clock],
            periodOf(entry, doc, scope.clock), !doc ? 'Unavailable' : isSampleDoc(doc.id) ? 'Sample' : 'Library', ...row];
        }),
      ];
    };
    const selection = selectionSources(studio, sourceIds);
    const bind = (selector: string, send: SelectionHandoff, sources = selection) => {
      const button = results.querySelector<HTMLButtonElement>(selector)!;
      // Every selection change replaces these buttons, including switching
      // away and back to a group with exactly the same entries.
      button.addEventListener('click', () => void deliverSelection(studio, sources, button, '[data-view=timeline]',
        () => results.contains(button), send));
    };
    if (pair && a && b) {
      const bothIds = [...new Set([...a.ids, ...b.ids])];
      bind('[data-time-idea]', (verify) => studio.idea({
        prompt: `A · ${cellName(a)} / B · ${cellName(b)} — ${filters}`,
        text: comparisonPrompt(a, b, scope), paperIds: bothIds, verify,
      }), state.group === 'both' ? selection : selectionSources(studio, bothIds));
    }
    bind('[data-time-task]', (verify) =>
      studio.addTask(clipText(`Review ${allEntries(items.length)} · ${groupNames} · ${project.title}`, 260), available, verify));
    bind('[data-time-table]', () => options.onTable(`${project.title} evidence timeline`, rows()));
    bind('[data-time-csv]', () => actions.csv(rows()));
    bind('[data-time-note]', (verify) => {
      const selected = [
        literal(context), `${allEntries(items.length)} · ${plural(sourceIds.size, 'source')} · ${sampleCount} sample · ${missingCount} unavailable`,
        'Source counts describe the entries selected here. They cannot establish quality or effect.',
      ];
      if (pair) {
        for (const label of ['A', 'B', 'A + B']) {
          const group = items.filter((entry) => tag(entry) === label);
          if (group.length) selected.push(`## Group ${label}`, actions.note(group));
        }
      } else selected.push(actions.note(items));
      return options.onNote(`${project.title} — Evidence timeline`, selected.join('\n\n'), undefined, undefined, undefined, verify);
    });
  }
  render();
}
