import { html, setHtml } from './html_util';
import { icon } from './icons';
import { isSampleDoc } from './sample_library';
import { buildAtlas, type Atlas, type AtlasScope } from './research_atlas_core';
import { canFollowStep, emptyPanel, plural, type Studio } from './research_shared';

export function scopeButtons(scope: AtlasScope, project: number, library: number) {
  return html`<div class="rs-filter-row rs-toggle" role="group" aria-label="Chart scope">
    <button class="rs-filter" data-scope="library" aria-pressed="${String(scope === 'library')}">Library <span>${library.toLocaleString()}</span></button>
    <button class="rs-filter" data-scope="project" aria-pressed="${String(scope === 'project')}">Project <span>${project.toLocaleString()}</span></button>
  </div>`;
}

export function sampleSummary(atlas: Atlas) {
  const count = atlas.docs.filter((doc) => isSampleDoc(doc.id)).length;
  return count ? html`<span class="rs-sample">${count === atlas.docs.length ? 'Sample library' : `Includes ${plural(count, 'sample')}`}</span>` : html``;
}

function yearBars(atlas: Atlas) {
  const max = Math.max(1, ...atlas.rows.map((r) => r.count));
  return html`<div class="rs-year-chart" role="group" aria-label="Papers by publication year">
    ${atlas.rows.map((r, index) => {
      const parts = atlas.cells.filter((cell) => cell.row === r.label);
      let y = 106;
      const description = `${r.label} · ${plural(r.count, 'paper')}. ${parts.map((p) => `${p.column} ${p.docs.length}`).join(', ')}`;
      return html`<button type="button" class="rs-year" data-year="${index}" title="${description}" aria-label="${description}">
        <strong>${r.count.toLocaleString()}</strong>
        <svg width="40" height="106" viewBox="0 0 40 106" preserveAspectRatio="none" aria-hidden="true">
          <rect class="rs-grid-fill" width="40" height="106" rx="6"></rect>
          ${parts.map((p) => {
            const color = atlas.columns.find((c) => c.label === p.column)!.color;
            const h = 106 * p.docs.length / max;
            y -= h;
            return html`<rect data-band="${color}" width="40" y="${y}" height="${h}"></rect>`;
          })}
        </svg>
        <span>${r.label}</span>
      </button>`;
    })}
  </div>`;
}

function readingRing(atlas: Atlas) {
  let offset = 0;
  return html`<div class="rs-chart-key">
    <div class="rs-ring">
      <svg viewBox="0 0 124 124" width="124" height="124" aria-hidden="true">
        ${atlas.columns.map((column, index) => {
          const start = offset;
          const size = column.count / atlas.docs.length * 100;
          const gap = atlas.columns.length > 1 ? Math.min(size / 10, 0.7) : 0;
          offset += size;
          return html`<circle data-band="${column.color}" data-segment="${index}" cx="62" cy="62" r="52"
            fill="none" stroke-width="15" transform="rotate(-90 62 62)" pathLength="100"
            stroke-dasharray="${size - gap} ${100 - size + gap}" stroke-dashoffset="${-start}">
            <title>${column.label} · ${plural(column.count, 'paper')}</title></circle>`;
        })}
      </svg>
      <div><strong>${atlas.docs.length.toLocaleString()}</strong><span>${atlas.docs.length === 1 ? 'paper' : 'papers'}</span></div>
    </div>
    <div class="rs-legend" role="group" aria-label="Papers by reading stage">
      ${atlas.columns.map((column, i) => html`<button type="button" data-stage-index="${i}">
        <i data-band="${column.color}" aria-hidden="true"></i>${column.label}<strong>${column.count.toLocaleString()}</strong>
      </button>`)}
    </div>
  </div>`;
}

/** The chart and the atlas use the same category builder so a click never
 * silently expands a year range or changes what counts as read. */
export function mountLibraryChart(host: HTMLElement, studio: Studio): void {
  let scope: AtlasScope = studio.paperDocs.length ? 'project' : 'library';
  const render = () => {
    const atlas = buildAtlas(scope === 'library' ? studio.options.docs : studio.paperDocs, studio.project.evidence, 'year', 'stage');
    setHtml(host, html`<div class="rs-heading-row">
      <h2>Reading landscape</h2>${scopeButtons(scope, studio.paperDocs.length, studio.options.docs.length)}
    </div>
    ${atlas.docs.length ? html`<div class="rs-chart-body">
      ${yearBars(atlas)}${readingRing(atlas)}
    </div>
    <div class="rs-heading-row rs-chart-foot">
      <span>Publication year &amp; reading stage ${sampleSummary(atlas)}</span>
      <div class="rs-actions"><button class="rs-link" data-rs-topics>${icon('brainstorm', 15)} Topic map</button>
        ${studio.project.evidence.length > 0 && html`<button class="rs-link" data-rs-time>Evidence timeline</button>`}
        <button class="rs-link" data-rs-map>Open atlas ${icon('arrow_right', 15)}</button></div>
    </div>` : emptyPanel(scope === 'project' ? 'Choose a paper for your project' : 'Add a paper to see its place in your library',
      'Explore publication years and reading stages as your collection grows.',
      html`<button class="rs-button" data-add>${scope === 'project' ? 'Choose papers' : 'Open library'}</button>`)}
    `);
    host.querySelectorAll<HTMLButtonElement>('[data-scope]').forEach((button) => button.addEventListener('click', () => {
      scope = button.dataset.scope as AtlasScope;
      render();
      host.querySelector<HTMLButtonElement>(`[data-scope="${scope}"]`)?.focus();
    }));
    const open = (row?: string, column?: string) => studio.atlas({ scope, left: 'year', right: 'stage', row, column });
    host.querySelector('[data-rs-topics]')?.addEventListener('click', () =>
      studio.atlas({ scope, left: 'year', right: 'stage', view: 'topics' }));
    host.querySelector('[data-rs-time]')?.addEventListener('click', () => {
      if (canFollowStep(studio, studio.project, '[data-rs-time]')) studio.navigate('evidence', undefined, 'timeline');
    });
    host.querySelector('[data-rs-map]')?.addEventListener('click', () => open());
    host.querySelector('[data-add]')?.addEventListener('click', () => scope === 'project' ? studio.navigate('papers', undefined, 'choose') : studio.options.onTool('library'));
    host.querySelectorAll<HTMLButtonElement>('[data-year]').forEach((button, i) =>
      button.addEventListener('click', () => open(atlas.rows[i].label)));
    const emphasis = (index: number, active: boolean) => {
      host.querySelectorAll<HTMLElement>('[data-band]').forEach((el) =>
        el.classList.toggle('is-muted', active && Number(el.dataset.band) !== atlas.columns[index].color));
    };
    host.querySelectorAll<HTMLElement>('[data-stage-index], [data-segment]').forEach((button) => {
      const index = Number(button.dataset.stageIndex ?? button.dataset.segment);
      button.addEventListener('click', () => open(undefined, atlas.columns[index].label));
      for (const name of ['pointerenter', 'focus']) button.addEventListener(name, () => emphasis(index, true));
      for (const name of ['pointerleave', 'blur']) button.addEventListener(name, () => emphasis(index, false));
    });
  };
  render();
}
