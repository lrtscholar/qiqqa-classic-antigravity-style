import { html, setHtml } from './html_util';
import { setStyleSheet } from './style_sheets';
import { atlasFlow, atlasTable, DIMENSIONS, type Atlas, type AtlasFilter, type Band, type Dimension } from './research_atlas_core';
import { plural } from './research_shared';

function tableView(atlas: Atlas, left: Dimension, right: Dimension) {
  const [headers, ...values] = atlasTable(atlas, left, right);
  return html`<details class="rs-table-view"><summary>View chart as a table</summary>
    <div class="rs-table-scroll"><table>
      <caption>Paper counts by ${DIMENSIONS[left].toLowerCase()} and ${DIMENSIONS[right].toLowerCase()}</caption>
      <thead><tr>${headers.map((label) => html`<th scope="col">${label}</th>`)}</tr></thead>
      <tbody>${values.map(([label, ...cells], ri) => html`<tr><th scope="row">${label}</th>
        ${cells.map((value, ci) => {
          const row = atlas.rows[ri];
          const column = atlas.columns[ci];
          return html`<td>${value !== '0' && row && column
            ? html`<button class="rs-link" data-ri="${ri}" data-ci="${ci}"
                aria-label="${row.label}, ${column.label}, ${plural(Number(value), 'paper')}">${value}</button>`
            : value}</td>`;
        })}</tr>`)}
      </tbody>
    </table></div>
  </details>`;
}

function axis(bands: Band[], side: 'row' | 'column') {
  return html`<div class="rs-flow-axis" data-axis="${side}">
    ${bands.map((band, i) => html`<button data-axis-index="${i}" data-axis-kind="${side}" aria-pressed="false">
      ${side === 'column' && html`<i data-band="${band.color}" aria-hidden="true"></i>`}
      <span>${band.label}</span><strong>${band.count.toLocaleString()}</strong>
    </button>`)}
  </div>`;
}

type Select = (row?: string, column?: string) => void;

/** The SVG is a pointer shortcut. Both axes and every occupied cell also have
 * native HTML buttons, so keyboard users can make every possible selection. */
export function mountFlow(host: HTMLElement, atlas: Atlas, filter: AtlasFilter, select: Select): () => void {
  const { rows, columns, paths, height } = atlasFlow(atlas);
  const sizes = (bands: typeof rows) => bands.map((b) => `${b.slot.toFixed(3)}px`).join(' ');
  // Only bounded geometry from the diagram enters the stylesheet.
  setStyleSheet('rs-atlas-dimensions', `
    .rs-ribbons .rs-flow-axis[data-axis="row"] { grid-template-rows: ${sizes(rows)} }
    .rs-ribbons .rs-flow-axis[data-axis="column"] { grid-template-rows: ${sizes(columns)} }
  `);
  setHtml(host, html`<div class="rs-ribbons">
    ${axis(rows, 'row')}
    <svg viewBox="0 0 400 ${height}" width="400" height="${height}" preserveAspectRatio="none" aria-hidden="true">
      ${paths.map((p, i) => html`<path class="rs-ribbon" data-path="${i}" data-band="${p.color}" d="${p.path}">
        <title>${p.row} · ${p.column} · ${plural(p.count, 'paper')}</title></path>`)}
      ${rows.map((row) => html`<rect x="0" width="6" class="rs-origin" y="${row.start}" height="${row.size}" rx="2"></rect>`)}
      ${columns.map((column) => html`<rect x="394" width="6" data-band="${column.color}" y="${column.start}" height="${column.size}" rx="2"></rect>`)}
    </svg>
    ${axis(columns, 'column')}
  </div>
  <div class="rs-flow-footer"><span data-flow-tip></span>${tableView(atlas, filter.left, filter.right)}</div>`);
  const tip = host.querySelector<HTMLElement>('[data-flow-tip]')!;
  const ribbonEls = host.querySelectorAll<SVGPathElement>('[data-path]');
  const buttons = host.querySelectorAll<HTMLButtonElement>('[data-axis-index]');
  const highlight: Select = (row, column) => {
    let count = 0;
    ribbonEls.forEach((el, i) => {
      const p = paths[i];
      const matches = (!row || p.row === row) && (!column || p.column === column);
      el.classList.toggle('is-faded', !matches);
      el.classList.toggle('is-emphasis', matches && !!(row || column));
      if (matches) count += p.count;
    });
    tip.textContent = row || column
      ? [row, column, plural(count, 'paper')].filter(Boolean).join(' · ')
      : 'Wider ribbons mean more papers. Choose a label or a ribbon to filter.';
  };
  const update = () => {
    highlight(filter.row, filter.column);
    buttons.forEach((button) => {
      const i = Number(button.dataset.axisIndex);
      const selected = button.dataset.axisKind === 'row' ? filter.row === rows[i].label : filter.column === columns[i].label;
      button.setAttribute('aria-pressed', String(selected));
    });
  };
  const pair = (r: string, c: string) => filter.row === r && filter.column === c ? select() : select(r, c);
  buttons.forEach((button) => {
    const i = Number(button.dataset.axisIndex);
    const isRow = button.dataset.axisKind === 'row';
    const label = isRow ? rows[i].label : columns[i].label;
    const show = () => highlight(isRow ? label : filter.row, isRow ? filter.column : label);
    for (const name of ['pointerenter', 'focus']) button.addEventListener(name, show);
    for (const name of ['pointerleave', 'blur']) button.addEventListener(name, update);
    button.addEventListener('click', () => {
      const opposite = isRow ? filter.column : filter.row;
      const active = isRow ? filter.row : filter.column;
      const valid = paths.some((p) => isRow ? p.row === label && p.column === opposite : p.column === label && p.row === opposite);
      const value = active === label ? undefined : label;
      const retain = valid ? opposite : undefined;
      select(isRow ? value : retain, isRow ? retain : value);
    });
  });
  ribbonEls.forEach((path, i) => {
    const p = paths[i];
    path.addEventListener('pointerenter', () => highlight(p.row, p.column));
    path.addEventListener('pointerleave', update);
    path.addEventListener('click', () => pair(p.row, p.column));
  });
  host.querySelectorAll<HTMLButtonElement>('[data-ri]').forEach((button) => button.addEventListener('click', () => {
    pair(rows[Number(button.dataset.ri)].label, columns[Number(button.dataset.ci)].label);
  }));
  update();
  return update;
}
