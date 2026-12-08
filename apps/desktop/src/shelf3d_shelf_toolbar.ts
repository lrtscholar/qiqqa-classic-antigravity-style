// 3D shelf toolbar: view modes, search, favourites, grouping, cover size and labels, plus keyboard navigation.

import { COVER_SIZE_MAX, COVER_SIZE_MIN, clampSizePct, saveState } from './shelf3d_state';
import type { BookshelfGroupBy, CoverLabelStyle, Shelf3dGalaxyState, Shelf3dSubMode } from './shelf3d_state';
import { shelfCoverDims } from './shelf3d_geometry';
import { html, setHtml } from './html_util';
import { sampleLibraryChip } from './sample_library';
import type { DocRecord } from './bridge';

/** Renders and wires the 3D shelf toolbar into host. */
export function renderShelfToolbar({
  filtered,
  host,
  liveSize,
  onFullRerender,
  state,
}: {
  filtered: DocRecord[];
  host: HTMLElement;
  liveSize: { apply: () => void };
  onFullRerender: () => void;
  state: Shelf3dGalaxyState;
}): HTMLDivElement {
  const bar = document.createElement('div');
  bar.className = 's3g-toolbar';
  const modeBtn = (mode: Shelf3dSubMode, label: string, tip: string) =>
    html`<button class="s3g-btn ${state.shelfMode === mode ? 'active' : ''}" data-smode="${mode}" aria-pressed="${state.shelfMode === mode ? 'true' : 'false'}" title="${tip}">${label}</button>`;
  const stageMode = state.shelfMode === 'coverflow' || state.shelfMode === 'carousel' || state.shelfMode === 'wall' || state.shelfMode === 'tunnel';
  const groupOpt = (v: BookshelfGroupBy, label: string) =>
    html`<option value="${v}" ${state.bookshelfGroupBy === v ? 'selected' : ''}>${label}</option>`;
  const labelOpt = (v: CoverLabelStyle, label: string) =>
    html`<option value="${v}" ${state.coverLabel === v ? 'selected' : ''}>${label}</option>`;
  setHtml(
    bar,
    html`
    <div class="s3g-pill-group" role="group" aria-label="3D shelf style">
      ${modeBtn('coverflow', 'Cover-Flow 3D', 'Covers fold away to each side of the paper in front')}
      ${modeBtn('carousel', 'Carousel Ring', 'Papers stand on a turntable around you')}
      ${modeBtn('wall', 'Gallery Wall', 'Papers hang in rows on a wall that curves toward you')}
      ${modeBtn('bookshelf', '3D Bookshelf', 'Shelves grouped by stage, year, tag, rating or venue')}
      ${modeBtn('tabletop', 'Tabletop Piles', 'Drag papers into stacks on a desk')}
      ${modeBtn('tunnel', 'Chrono Z-Tunnel', 'Newest papers in front, older ones recede into the distance')}
    </div>
    ${sampleLibraryChip(filtered.map((d) => d.id))}
    <input class="is-76829b4 s3g-input" id="s3g-shelf-q" aria-label="Filter shelf papers" placeholder="Filter shelf papers..." value="${state.shelfSearch}" />
    <label class="s3g-slider-lbl"><input type="checkbox" id="s3g-fav-only" ${state.onlyFavourites ? 'checked' : ''} /> ♥ Only</label>
    <label class="s3g-slider-lbl s3g-size-lbl" title="Cover size (Ctrl + mouse wheel or + / − over the shelf)">Size
      <input type="range" id="s3g-size" aria-label="Cover size" min="${COVER_SIZE_MIN}" max="${COVER_SIZE_MAX}" step="5" value="${state.coverSizePct}" />
      <span id="s3g-size-val">${state.coverSizePct}%</span></label>
    <label class="s3g-slider-lbl">Cover
      <select class="s3g-select" id="s3g-cover-label" aria-label="Cover style">
        ${labelOpt('band', 'Page + title band')}
        ${labelOpt('jacket', 'Book jacket')}
        ${labelOpt('page', 'Page only')}
      </select></label>
    <label class="s3g-slider-lbl" title="Covers tilt toward the pointer with a light sheen"><input type="checkbox" id="s3g-hover-tilt" ${state.hoverTilt ? 'checked' : ''} /> Tilt</label>
    ${
      state.shelfMode === 'bookshelf'
        ? html`<label class="s3g-slider-lbl">Group:
            <select class="s3g-select" id="s3g-group-by">
              ${groupOpt('stage', 'Reading Stage')}
              ${groupOpt('year', 'Publication Year')}
              ${groupOpt('tag', 'Primary Tag')}
              ${groupOpt('rating', 'Star Rating')}
              ${groupOpt('venue', 'Venue / Journal')}
            </select>
          </label>`
        : stageMode
          ? html`
          <label class="s3g-slider-lbl" title="3D Perspective Field of View (600px–2000px)">FOV <input type="range" id="s3g-fov" min="600" max="2000" step="25" value="${state.fovPx}" /><span>${state.fovPx}px</span></label>
          <label class="s3g-slider-lbl" title="Camera Tilt Pitch (-25°..+25°)">Pitch <input type="range" id="s3g-pitch" min="-25" max="25" step="1" value="${state.tiltPitchDeg}" /><span>${state.tiltPitchDeg}°</span></label>
          <label class="s3g-slider-lbl" title="Cover Spacing">Gap <input type="range" id="s3g-gap" min="85" max="250" step="5" value="${state.coverSpacingPx}" /></label>
          <label class="s3g-slider-lbl"><input type="checkbox" id="s3g-refl" ${state.showReflections ? 'checked' : ''} /> Floor Mirror</label>
          <button class="s3g-btn ${state.autoTour ? 'active' : ''}" id="s3g-autotour" aria-pressed="${state.autoTour ? 'true' : 'false'}" title="Auto-Tour Turntable">⟳ Auto-Tour</button>
          <button class="s3g-btn" id="s3g-cam-reset" title="Reset 3D Camera Rig">Reset Rig</button>
        `
          : ''
    }
  `
  );
  host.appendChild(bar);

  bar.querySelectorAll<HTMLButtonElement>('[data-smode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.shelfMode = btn.dataset.smode as Shelf3dSubMode;
      saveState(state);
      onFullRerender();
    });
  });

  bar.querySelector<HTMLInputElement>('#s3g-shelf-q')?.addEventListener('input', (ev) => {
    const el = ev.target as HTMLInputElement;
    const pos = el.selectionStart ?? el.value.length;
    state.shelfSearch = el.value;
    state.activeIndex = 0;
    saveState(state);
    onFullRerender();
    const next = document.getElementById('s3g-shelf-q') as HTMLInputElement | null;
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });
  bar.querySelector<HTMLInputElement>('#s3g-fav-only')?.addEventListener('change', (ev) => {
    state.onlyFavourites = (ev.target as HTMLInputElement).checked;
    state.activeIndex = 0;
    saveState(state);
    onFullRerender();
  });
  bar.querySelector<HTMLSelectElement>('#s3g-group-by')?.addEventListener('change', (ev) => {
    state.bookshelfGroupBy = (ev.target as HTMLSelectElement).value as BookshelfGroupBy;
    saveState(state);
    onFullRerender();
  });

  // Size, cover style and tilt apply to every shelf style.
  host.style.setProperty('--s3g-mini-w', `${shelfCoverDims(state.coverSizePct).w}px`);
  const sizeInput = bar.querySelector<HTMLInputElement>('#s3g-size');
  const sizeVal = bar.querySelector<HTMLElement>('#s3g-size-val');
  let sizeRerenderTimer = 0;
  const setSize = (pct: number, rerenderSoon: boolean) => {
    state.coverSizePct = clampSizePct(pct);
    if (sizeInput) sizeInput.value = String(state.coverSizePct);
    if (sizeVal) sizeVal.textContent = `${state.coverSizePct}%`;
    saveState(state);
    liveSize.apply();
    // Re-render page previews at the new size once resizing settles, so they stay sharp.
    window.clearTimeout(sizeRerenderTimer);
    if (rerenderSoon) sizeRerenderTimer = window.setTimeout(() => host.isConnected && onFullRerender(), 450);
  };
  sizeInput?.addEventListener('input', () => setSize(Number(sizeInput.value), false));
  sizeInput?.addEventListener('change', () => setSize(Number(sizeInput.value), true));
  host.addEventListener(
    'wheel',
    (ev) => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      ev.stopPropagation();
      setSize(state.coverSizePct + (ev.deltaY < 0 ? 10 : -10), true);
    },
    { passive: false, capture: true }
  );
  host.addEventListener('keydown', (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (ev.key === '+' || ev.key === '=') {
      ev.preventDefault();
      setSize(state.coverSizePct + 10, true);
    } else if (ev.key === '-' || ev.key === '_') {
      ev.preventDefault();
      setSize(state.coverSizePct - 10, true);
    }
  });
  bar.querySelector<HTMLSelectElement>('#s3g-cover-label')?.addEventListener('change', (ev) => {
    const v = (ev.target as HTMLSelectElement).value;
    state.coverLabel = v === 'jacket' || v === 'page' ? v : 'band';
    saveState(state);
    onFullRerender();
  });
  bar.querySelector<HTMLInputElement>('#s3g-hover-tilt')?.addEventListener('change', (ev) => {
    state.hoverTilt = (ev.target as HTMLInputElement).checked;
    saveState(state);
    onFullRerender();
  });
  return bar;
}
