// 3D paper shelf views: Cover-Flow, bookshelf, tabletop and depth tunnel.
import type { DocRecord } from './bridge';
import { COVER_SIZE_MAX, COVER_SIZE_MIN, clampSizePct, saveState } from './shelf3d_state';
import type { BookshelfGroupBy, CoverLabelStyle, Shelf3dGalaxyState, Shelf3dSubMode } from './shelf3d_state';
import {
  carouselPlacement,
  coverflowPlacement,
  hoverTilt,
  shelfCoverDims,
  stageCoverDims,
  tunnelPlacement,
  wallPlacement,
  wallRows,
  type SlotPlacement,
} from './shelf3d_geometry';
import { html, setHtml } from './html_util';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import {
  applyOverrideToDoc,
  clamp,
  deterministicHash,
  effectiveDoc,
  esc,
  renderLazyPaperCover,
  stageRibbonColor,
} from './shelf3d_util';

// ============================================================================
// SECTION A: 3D PAPER SHELF, COVER-FLOW, BOOKSHELF, TABLETOP & DEPTH TUNNEL
// ============================================================================

const activeAutoTourTimers = new WeakMap<HTMLElement, number>();

export function stopAutoTourFor(host: HTMLElement): void {
  const prev = activeAutoTourTimers.get(host);
  if (prev !== undefined) {
    window.clearInterval(prev);
    activeAutoTourTimers.delete(host);
  }
}

function filterShelfDocs(docs: DocRecord[], state: Shelf3dGalaxyState): DocRecord[] {
  const q = state.shelfSearch.trim().toLowerCase();
  return docs
    .map((d) => effectiveDoc(d, state))
    .filter((d) => {
      if (state.onlyFavourites && !d.is_favourite) return false;
      if (!q) return true;
      const hay = `${d.title} ${d.authors_display} ${d.venue} ${d.citekey} ${d.year ?? ''} ${d.tags.join(' ')} ${d.auto_tags.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
}

/** The readable title on a cover: a band over the page preview, or the whole face of a book jacket. */
function buildCoverLabel(doc: DocRecord, style: Exclude<CoverLabelStyle, 'page'>): HTMLElement {
  const label = document.createElement('div');
  label.className = style === 'jacket' ? 's3g-jacket' : 's3g-title-band';
  if (style === 'jacket') {
    const venue = document.createElement('div');
    venue.className = 's3g-jacket-venue';
    venue.textContent = doc.venue || (doc.doc_kind === 'pdf' ? 'Paper' : doc.doc_kind.startsWith('epub') ? 'Book' : 'Reference');
    label.appendChild(venue);
  }
  const title = document.createElement('div');
  title.className = 's3g-cover-title';
  title.textContent = doc.title || 'Untitled';
  label.appendChild(title);
  const byline = document.createElement('div');
  byline.className = 's3g-cover-byline';
  byline.textContent = `${doc.authors_display || 'Unknown author'} · ${doc.year ?? 'n.d.'}`;
  byline.title = byline.textContent;
  title.title = title.textContent;
  label.appendChild(byline);
  return label;
}

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Tilt the cover toward the pointer with a soft sheen, like lifting a book off the shelf. */
function wireHoverTilt(slot: HTMLElement, front: HTMLElement): void {
  slot.classList.add('s3g-tilt');
  slot.addEventListener('pointermove', (ev) => {
    if (reducedMotion() || slot.classList.contains('is-flipped')) return;
    const r = front.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return;
    const x = (ev.clientX - r.left) / r.width;
    const y = (ev.clientY - r.top) / r.height;
    const t = hoverTilt(x, y);
    front.style.setProperty('--s3g-rx', `${t.rx}deg`);
    front.style.setProperty('--s3g-ry', `${t.ry}deg`);
    front.style.setProperty('--s3g-sx', `${Math.round(x * 100)}%`);
    front.style.setProperty('--s3g-sy', `${Math.round(y * 100)}%`);
    front.classList.add('s3g-tilting');
  });
  slot.addEventListener('pointerleave', () => {
    front.classList.remove('s3g-tilting');
    front.style.removeProperty('--s3g-rx');
    front.style.removeProperty('--s3g-ry');
  });
}

export function build3dBookElement(
  rawDoc: DocRecord,
  doc: DocRecord,
  ctx: Shelf3dGalaxyCtx,
  state: Shelf3dGalaxyState,
  onRerender: () => void,
  opts: { compact?: boolean; onClickSelect?: () => void; draggableForPile?: boolean; coverW?: number } = {}
): HTMLElement {
  const spinePx = clamp(Math.round((doc.page_or_spine_cnt || 6) * 1.15), 6, 30);
  const hlCount = ctx.getHighlightsCount ? ctx.getHighlightsCount(doc.id) : doc.portals.length;
  const isFlipped = state.flippedDocIds.includes(doc.id);
  const stars = clamp(Math.round(doc.rating || 0), 0, 5);

  const slot = document.createElement('div');
  slot.className = `${opts.compact ? 's3g-mini-book' : 's3g-book-slot'}${isFlipped ? ' is-flipped' : ''}`;
  slot.dataset.docId = doc.id;
  if (opts.draggableForPile) {
    slot.draggable = true;
    slot.addEventListener('dragstart', (ev) => {
      ev.dataTransfer?.setData('text/plain', doc.id);
      if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'copyMove';
    });
  }

  const flipper = document.createElement('div');
  flipper.className = 's3g-book-flipper';

  // 3D Left Spine
  const spine = document.createElement('div');
  spine.className = 's3g-book-spine';
  spine.style.width = `${spinePx}px`;
  spine.title = doc.page_or_spine_cnt > 0 ? `${doc.title} (${doc.page_or_spine_cnt} pp.)` : doc.title;
  spine.textContent = `${doc.year ?? ''} · ${doc.title.slice(0, 26)}`;
  flipper.appendChild(spine);

  // 3D Right Page Block Edge
  const pagesEdge = document.createElement('div');
  pagesEdge.className = 's3g-book-pages-edge';
  pagesEdge.style.width = `${Math.max(4, spinePx - 2)}px`;
  flipper.appendChild(pagesEdge);

  // Front Cover
  const front = document.createElement('div');
  front.className = 's3g-book-front';

  const ribbon = document.createElement('div');
  ribbon.className = 's3g-ribbon';
  ribbon.style.background = stageRibbonColor(doc.reading_stage);
  ribbon.title = `Stage: ${doc.reading_stage}`;
  front.appendChild(ribbon);

  if (doc.is_favourite) {
    const fav = document.createElement('div');
    fav.className = 's3g-fav-pin';
    fav.textContent = '♥';
    fav.title = 'Favourite Paper';
    front.appendChild(fav);
  }

  front.classList.add(`s3g-label-${state.coverLabel}`);
  if (state.coverLabel === 'jacket') {
    front.style.setProperty('--s3g-jacket-hue', String(deterministicHash(doc.id + doc.title) % 360));
  } else {
    const canvas = document.createElement('canvas');
    canvas.className = 's3g-cover-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    front.appendChild(canvas);
    void renderLazyPaperCover(canvas, doc, {
      coverW: opts.coverW ?? 190,
      withText: state.coverLabel === 'page',
    });
  }
  if (state.coverLabel !== 'page') front.appendChild(buildCoverLabel(doc, state.coverLabel));
  if (state.hoverTilt) wireHoverTilt(slot, front);

  const badges = document.createElement('div');
  badges.className = 's3g-foil-badges';
  badges.innerHTML = `
    <span class="s3g-foil-pill" title="Rating: ${stars}/5">${stars > 0 ? '★'.repeat(stars) : '☆'}</span>
    ${hlCount > 0 ? `<span class="s3g-foil-pill s3g-hl-glow" title="${hlCount} Highlights / Portals">✦ ${hlCount}</span>` : ''}
  `;
  front.appendChild(badges);
  flipper.appendChild(front);

  // Back Cover (180-deg Interactive Card Inspector)
  if (!opts.compact) {
    const back = document.createElement('div');
    back.className = 's3g-book-back';
    const allTags = [...doc.tags, ...doc.auto_tags].slice(0, 6);
    back.innerHTML = `
      <div style="font-weight:700;font-size:max(11px, calc(11px * var(--q-fs, 1)));line-height:1.25;color:var(--q-link);">${esc(doc.title)}</div>
      <div style="color:var(--q-muted);font-size:max(11px, calc(10px * var(--q-fs, 1)));">${esc(doc.authors_display)} (${doc.year ?? 'n.d.'}) · <code>@${esc(doc.citekey)}</code></div>
      <div style="font-size:max(11px, calc(10px * var(--q-fs, 1)));line-height:1.35;max-height:72px;overflow-y:auto;border-top:1px solid var(--q-veryverydark);padding-top:4px;">
        ${esc(doc.abstract_text || 'No abstract recorded.')}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:3px;">
        ${allTags.map((t) => `<span class="s3g-badge">#${esc(t)}</span>`).join('')}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;margin-top:auto;padding-top:4px;border-top:1px solid var(--q-veryverydark);">
        <select class="s3g-select" data-act="stage" style="font-size:max(11px, calc(10px * var(--q-fs, 1)));padding:1px 4px;">
          ${['Unread', 'Skimmed', 'Read', 'Reviewed', 'Core Citing']
            .map((st) => `<option value="${esc(st)}" ${doc.reading_stage === st ? 'selected' : ''}>${esc(st)}</option>`)
            .join('')}
        </select>
        <span data-act="stars" style="cursor:pointer;color:var(--q-star);font-size:12px;" title="Click to cycle 1–5 stars">
          ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}
        </span>
        <button class="s3g-btn" data-act="fav" aria-pressed="${doc.is_favourite ? 'true' : 'false'}" aria-label="Favourite" style="padding:1px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));" title="Toggle Favourite">${doc.is_favourite ? '♥' : '♡'}</button>
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;">
        <button class="s3g-btn" data-act="open" style="flex:1;justify-content:center;padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">Open</button>
        ${ctx.onOpenSplitDoc ? `<button class="s3g-btn" data-act="split" style="flex:1;justify-content:center;padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">Split</button>` : ''}
        ${ctx.onCiteDoc ? `<button class="s3g-btn" data-act="cite" style="flex:1;justify-content:center;padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">Cite</button>` : ''}
        <button aria-label="Flip to Cover" class="s3g-btn" data-act="unflip" style="padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));" title="Flip to Cover">↺</button>
      </div>
    `;
    back.addEventListener('click', (ev) => ev.stopPropagation());
    back.querySelector<HTMLSelectElement>('[data-act="stage"]')?.addEventListener('change', (ev) => {
      const val = (ev.target as HTMLSelectElement).value;
      applyOverrideToDoc(rawDoc, state, { reading_stage: val });
      ctx.onToast(`Updated reading stage to "${val}" for @${doc.citekey}`);
      onRerender();
    });
    back.querySelector<HTMLElement>('[data-act="stars"]')?.addEventListener('click', () => {
      const nextRating = ((stars % 5) + 1);
      applyOverrideToDoc(rawDoc, state, { rating: nextRating });
      ctx.onToast(`Rated @${doc.citekey} ${nextRating}/5 stars`);
      onRerender();
    });
    back.querySelector<HTMLButtonElement>('[data-act="fav"]')?.addEventListener('click', () => {
      const nextFav = !doc.is_favourite;
      applyOverrideToDoc(rawDoc, state, { is_favourite: nextFav });
      ctx.onToast(nextFav ? `Pinned @${doc.citekey} to Favourites` : `Unpinned @${doc.citekey}`);
      onRerender();
    });
    back.querySelector<HTMLButtonElement>('[data-act="open"]')?.addEventListener('click', () => {
      ctx.onOpenDoc(doc.id, 1);
    });
    back.querySelector<HTMLButtonElement>('[data-act="split"]')?.addEventListener('click', () => {
      ctx.onOpenSplitDoc?.(doc.id);
    });
    back.querySelector<HTMLButtonElement>('[data-act="cite"]')?.addEventListener('click', () => {
      ctx.onCiteDoc?.(rawDoc);
    });
    back.querySelector<HTMLButtonElement>('[data-act="unflip"]')?.addEventListener('click', () => {
      state.flippedDocIds = state.flippedDocIds.filter((id) => id !== doc.id);
      saveState(state);
      onRerender();
    });
    flipper.appendChild(back);
  }

  slot.appendChild(flipper);

  if (state.showReflections && !opts.compact) {
    const refl = document.createElement('div');
    refl.className = 's3g-reflection';
    slot.appendChild(refl);
  }

  slot.addEventListener('click', () => {
    if (opts.onClickSelect) {
      opts.onClickSelect();
    } else {
      ctx.onOpenDoc(doc.id, 1);
    }
  });
  slot.addEventListener('dblclick', () => {
    ctx.onOpenDoc(doc.id, 1);
  });

  return slot;
}

export function renderShelf3dSubTab(
  host: HTMLElement,
  ctx: Shelf3dGalaxyCtx,
  state: Shelf3dGalaxyState,
  onFullRerender: () => void
): void {
  stopAutoTourFor(host);
  const filtered = filterShelfDocs(ctx.docs, state);
  const rawById = new Map(ctx.docs.map((d) => [d.id, d]));
  if (state.activeIndex >= filtered.length) {
    state.activeIndex = Math.max(0, filtered.length - 1);
  }

  // Sub-toolbar: View Mode + Camera Rig Sliders + Filters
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
    <input class="s3g-input" id="s3g-shelf-q" aria-label="Filter shelf papers" placeholder="Filter shelf papers..." value="${state.shelfSearch}" style="width:145px;" />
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
  let applyLiveSize: () => void = () => {
    host.style.setProperty('--s3g-mini-w', `${shelfCoverDims(state.coverSizePct).w}px`);
  };
  const sizeInput = bar.querySelector<HTMLInputElement>('#s3g-size');
  const sizeVal = bar.querySelector<HTMLElement>('#s3g-size-val');
  let sizeRerenderTimer = 0;
  const setSize = (pct: number, rerenderSoon: boolean) => {
    state.coverSizePct = clampSizePct(pct);
    if (sizeInput) sizeInput.value = String(state.coverSizePct);
    if (sizeVal) sizeVal.textContent = `${state.coverSizePct}%`;
    saveState(state);
    applyLiveSize();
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

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'padding:36px;text-align:center;color:var(--q-muted);';
    empty.textContent = 'No papers match the active 3D shelf filter.';
    host.appendChild(empty);
    return;
  }

  // Stage styles: Cover-Flow, Carousel Ring, Gallery Wall and the Chronological Depth Tunnel
  if (state.shelfMode === 'coverflow' || state.shelfMode === 'carousel' || state.shelfMode === 'wall' || state.shelfMode === 'tunnel') {
    const orderedDocs =
      state.shelfMode === 'tunnel'
        ? [...filtered].sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
        : filtered;

    const stageWrap = document.createElement('div');
    stageWrap.className = 's3g-stage-wrap';
    stageWrap.tabIndex = 0;

    const viewport = document.createElement('div');
    viewport.className = 's3g-cf-viewport';
    // Overlapping 3D cards are the visual design here; the shell audit skips this scene (each card keeps a title tooltip).
    viewport.dataset.auditSkip = '1';
    // Cover-Flow and the Z-Tunnel stack covers edge to edge: only the front cover carries its title, so side titles
    // never overlap or show through each other. Carousel and Wall covers stand apart and keep theirs.
    viewport.classList.toggle('s3g-front-label-only', state.shelfMode === 'coverflow' || state.shelfMode === 'tunnel');
    viewport.style.perspective = `${state.fovPx}px`;

    const world = document.createElement('div');
    world.className = 's3g-cf-world';
    viewport.appendChild(world);
    // Cover size follows the stage: at 100 % the front cover fills most of the stage height.
    let dims = stageCoverDims(host.clientWidth || 1200, Math.max(300, (host.clientHeight || 700) - 150), state.coverSizePct);
    const measure = () => {
      const vw = viewport.clientWidth || host.clientWidth || 1200;
      const vh = viewport.clientHeight || Math.max(300, (host.clientHeight || 700) - 150);
      // A gallery wall shows at least two rows at 100 %.
      dims = stageCoverDims(vw, state.shelfMode === 'wall' ? vh / 2 : vh, state.coverSizePct);
      viewport.style.setProperty('--s3g-cover-w', `${dims.w}px`);
      viewport.style.setProperty('--s3g-cover-h', `${dims.h}px`);
    };
    measure();
    const worldTransform = () => `rotateX(${state.tiltPitchDeg}deg)`;
    world.style.transform = worldTransform();
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => {
        measure();
        updateTransforms();
      }).observe(viewport);
    }
    applyLiveSize = () => {
      measure();
      updateTransforms();
    };

    const slots: HTMLElement[] = [];

    const placeFor = (idx: number, centerIdx: number): SlotPlacement => {
      const offset = idx - centerIdx;
      if (state.shelfMode === 'carousel') {
        // A ring has no ends: papers past the halfway point come round on the other side.
        const n = orderedDocs.length;
        const wrapped = ((((offset % n) + n + Math.floor(n / 2)) % n) - Math.floor(n / 2));
        return carouselPlacement(wrapped, n, dims.w, state.coverSpacingPx);
      }
      if (state.shelfMode === 'wall') {
        const rows = wallRows(viewport.clientHeight || dims.h * 2, dims.h);
        const cols = Math.ceil(orderedDocs.length / rows);
        const fitCols = Math.max(1, Math.floor((viewport.clientWidth || 1200) / (dims.w * 1.1)));
        // A wall that fits on screen stays centred; a longer one scrolls to keep the active paper in the middle.
        const anchor = cols <= fitCols ? (cols - 1) / 2 : Math.floor(centerIdx / rows);
        return wallPlacement(Math.floor(idx / rows) - anchor, idx % rows, rows, dims.w, dims.h);
      }
      if (state.shelfMode === 'tunnel') return tunnelPlacement(offset, state.coverSpacingPx, dims.w);
      return coverflowPlacement(offset, state.coverSpacingPx, dims.w);
    };

    const updateTransforms = () => {
      viewport.style.perspective = `${state.fovPx}px`;
      world.style.transform = worldTransform();
      const centerIdx = clamp(state.activeIndex, 0, orderedDocs.length - 1);
      slots.forEach((slotEl, idx) => {
        const p = placeFor(idx, centerIdx);
        slotEl.style.transform = p.transform;
        slotEl.style.zIndex = String(p.zIndex);
        slotEl.style.opacity = String(p.opacity);
        slotEl.style.pointerEvents = p.hidden ? 'none' : 'auto';
        slotEl.classList.toggle('s3g-active', idx === centerIdx);
      });

      const activeDoc = orderedDocs[centerIdx];
      if (activeDoc && footerTitle) {
        const pagesLabel = activeDoc.page_or_spine_cnt > 0 ? ` · ${activeDoc.page_or_spine_cnt} pp.` : '';
        footerTitle.title = `${activeDoc.title} · ${activeDoc.authors_display} (${activeDoc.year ?? 'n.d.'}) · ${activeDoc.venue}${pagesLabel}`;
        footerTitle.innerHTML = `
          <strong>${esc(activeDoc.title)}</strong>
          <span style="color:var(--q-muted);margin-left:8px;">${esc(activeDoc.authors_display)} (${activeDoc.year ?? 'n.d.'}) · ${esc(activeDoc.venue)}${pagesLabel} · Stage: <strong>${esc(activeDoc.reading_stage)}</strong></span>
        `;
      }
      if (scrubber) scrubber.value = String(centerIdx);
    };

    orderedDocs.forEach((doc, idx) => {
      const raw = rawById.get(doc.id) ?? doc;
      const el = build3dBookElement(raw, doc, ctx, state, onFullRerender, {
        draggableForPile: true,
        coverW: dims.w,
        onClickSelect: () => {
          if (state.activeIndex === idx) {
            ctx.onOpenDoc(doc.id, 1);
          } else {
            state.activeIndex = idx;
            saveState(state);
            updateTransforms();
          }
        },
      });
      slots.push(el);
      world.appendChild(el);
    });

    stageWrap.appendChild(viewport);

    // Bottom Scrubber + Active Paper Deck Controls (including 180° Flip Card!)
    const footer = document.createElement('div');
    footer.style.cssText =
      'padding:8px 14px;background:var(--q-light);border-top:1px solid var(--q-veryverydark);display:flex;flex-direction:column;gap:6px;';
    const footerTitle = document.createElement('div');
    footerTitle.style.cssText = 'font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    footer.appendChild(footerTitle);

    const controlsRow = document.createElement('div');
    controlsRow.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
    controlsRow.innerHTML = `
      <button class="s3g-btn" data-nav="prev">◀ Prev</button>
      <input type="range" id="s3g-scrubber" aria-label="Scroll through shelf" min="0" max="${Math.max(0, orderedDocs.length - 1)}" value="${state.activeIndex}" style="flex:1;min-width:140px;accent-color:var(--q-link);" />
      <button class="s3g-btn" data-nav="next">Next ▶</button>
      <button class="s3g-btn" id="s3g-flip-btn">↺ Flip 3D Card (180°)</button>
      <button class="s3g-btn active" id="s3g-open-btn">Open in Reader</button>
      ${ctx.onOpenSplitDoc ? `<button class="s3g-btn" id="s3g-split-btn">Split View</button>` : ''}
      ${ctx.onCiteDoc ? `<button class="s3g-btn" id="s3g-cite-btn">Cite @key</button>` : ''}
    `;
    footer.appendChild(controlsRow);
    stageWrap.appendChild(footer);
    host.appendChild(stageWrap);

    const scrubber = controlsRow.querySelector<HTMLInputElement>('#s3g-scrubber');
    updateTransforms();

    const stepBy = (delta: number) => {
      state.activeIndex = clamp(state.activeIndex + delta, 0, orderedDocs.length - 1);
      saveState(state);
      updateTransforms();
    };

    controlsRow.querySelector('[data-nav="prev"]')?.addEventListener('click', () => stepBy(-1));
    controlsRow.querySelector('[data-nav="next"]')?.addEventListener('click', () => stepBy(1));
    scrubber?.addEventListener('input', () => {
      state.activeIndex = Number(scrubber.value);
      saveState(state);
      updateTransforms();
    });

    controlsRow.querySelector('#s3g-flip-btn')?.addEventListener('click', () => {
      const cur = orderedDocs[state.activeIndex];
      if (!cur) return;
      if (state.flippedDocIds.includes(cur.id)) {
        state.flippedDocIds = state.flippedDocIds.filter((x) => x !== cur.id);
      } else {
        state.flippedDocIds.push(cur.id);
      }
      saveState(state);
      const slot = slots[state.activeIndex];
      slot?.classList.toggle('is-flipped');
    });

    controlsRow.querySelector('#s3g-open-btn')?.addEventListener('click', () => {
      const cur = orderedDocs[state.activeIndex];
      if (cur) ctx.onOpenDoc(cur.id, 1);
    });
    controlsRow.querySelector('#s3g-split-btn')?.addEventListener('click', () => {
      const cur = orderedDocs[state.activeIndex];
      if (cur) ctx.onOpenSplitDoc?.(cur.id);
    });
    controlsRow.querySelector('#s3g-cite-btn')?.addEventListener('click', () => {
      const cur = orderedDocs[state.activeIndex];
      if (cur) ctx.onCiteDoc?.(rawById.get(cur.id) ?? cur);
    });

    // Keyboard Left/Right/Home/End + Flip Space + Enter Open
    stageWrap.addEventListener('keydown', (ev) => {
      const colStep = state.shelfMode === 'wall' ? wallRows(viewport.clientHeight || dims.h * 2, dims.h) : 1;
      if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        stepBy(-colStep);
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        stepBy(colStep);
      } else if (state.shelfMode === 'wall' && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
        ev.preventDefault();
        stepBy(ev.key === 'ArrowUp' ? -1 : 1);
      } else if (ev.key === 'Home') {
        ev.preventDefault();
        state.activeIndex = 0;
        updateTransforms();
      } else if (ev.key === 'End') {
        ev.preventDefault();
        state.activeIndex = orderedDocs.length - 1;
        updateTransforms();
      } else if (ev.key === 'Enter') {
        const cur = orderedDocs[state.activeIndex];
        if (cur) ctx.onOpenDoc(cur.id, 1);
      }
    });

    // Smooth Mouse Wheel Stepping
    let lastWheelMs = 0;
    viewport.addEventListener(
      'wheel',
      (ev) => {
        ev.preventDefault();
        const now = performance.now();
        if (now - lastWheelMs < 85) return;
        lastWheelMs = now;
        const delta = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
        if (delta > 6) stepBy(1);
        else if (delta < -6) stepBy(-1);
      },
      { passive: false }
    );

    // Wire Live Camera Sliders without full DOM rebuild
    bar.querySelector<HTMLInputElement>('#s3g-fov')?.addEventListener('input', (ev) => {
      state.fovPx = Number((ev.target as HTMLInputElement).value);
      const sp = (ev.target as HTMLInputElement).nextElementSibling;
      if (sp) sp.textContent = `${state.fovPx}px`;
      saveState(state);
      updateTransforms();
    });
    bar.querySelector<HTMLInputElement>('#s3g-pitch')?.addEventListener('input', (ev) => {
      state.tiltPitchDeg = Number((ev.target as HTMLInputElement).value);
      const sp = (ev.target as HTMLInputElement).nextElementSibling;
      if (sp) sp.textContent = `${state.tiltPitchDeg}°`;
      saveState(state);
      updateTransforms();
    });
    bar.querySelector<HTMLInputElement>('#s3g-gap')?.addEventListener('input', (ev) => {
      state.coverSpacingPx = Number((ev.target as HTMLInputElement).value);
      saveState(state);
      updateTransforms();
    });
    bar.querySelector<HTMLInputElement>('#s3g-refl')?.addEventListener('change', (ev) => {
      state.showReflections = (ev.target as HTMLInputElement).checked;
      saveState(state);
      onFullRerender();
    });
    bar.querySelector<HTMLButtonElement>('#s3g-cam-reset')?.addEventListener('click', () => {
      state.fovPx = 1150;
      state.tiltPitchDeg = 4;
      state.coverSpacingPx = 150;
      state.coverSizePct = 100;
      state.autoTour = false;
      saveState(state);
      onFullRerender();
    });
    bar.querySelector<HTMLButtonElement>('#s3g-autotour')?.addEventListener('click', () => {
      state.autoTour = !state.autoTour;
      saveState(state);
      onFullRerender();
    });

    if (state.autoTour && orderedDocs.length > 1) {
      const timer = window.setInterval(() => {
        if (!host.isConnected) {
          stopAutoTourFor(host);
          return;
        }
        state.activeIndex = (state.activeIndex + 1) % orderedDocs.length;
        updateTransforms();
      }, 2400);
      activeAutoTourTimers.set(host, timer);
    }
    return;
  }

  // MODE 2: 3D Library Bookshelf View (grouped by Stage, Year, Tag, Rating, or Venue)
  if (state.shelfMode === 'bookshelf') {
    const scroll = document.createElement('div');
    scroll.className = 's3g-bookshelf-scroll';
    const groups = new Map<string, DocRecord[]>();
    for (const d of filtered) {
      let key = 'General';
      if (state.bookshelfGroupBy === 'stage') key = d.reading_stage || 'Unread';
      else if (state.bookshelfGroupBy === 'year') key = d.year ? String(d.year) : 'Undated';
      else if (state.bookshelfGroupBy === 'tag') key = d.tags[0] || d.auto_tags[0] || 'Untagged';
      else if (state.bookshelfGroupBy === 'rating') key = d.rating > 0 ? `${'★'.repeat(clamp(Math.round(d.rating), 1, 5))} (${Math.round(d.rating)}/5)` : 'Unrated';
      else if (state.bookshelfGroupBy === 'venue') key = d.venue || 'Working Paper';
      const arr = groups.get(key) ?? [];
      arr.push(d);
      groups.set(key, arr);
    }

    const sortedEntries = [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    for (const [groupTitle, items] of sortedEntries) {
      const row = document.createElement('div');
      row.className = 's3g-shelf-row';
      row.innerHTML = `<div class="s3g-shelf-title"><span>${esc(groupTitle)}</span><span class="s3g-badge">${items.length} paper${items.length === 1 ? '' : 's'}</span></div>`;
      const booksWrap = document.createElement('div');
      booksWrap.className = 's3g-shelf-books';
      for (const doc of items) {
        const raw = rawById.get(doc.id) ?? doc;
        const bookEl = build3dBookElement(raw, doc, ctx, state, onFullRerender, {
          compact: true,
          draggableForPile: true,
          coverW: shelfCoverDims(state.coverSizePct).w,
        });
        booksWrap.appendChild(bookEl);
      }
      row.appendChild(booksWrap);
      scroll.appendChild(row);
    }
    host.appendChild(scroll);
    return;
  }

  // MODE 3: 3D Tabletop Research Desk Piles (Drag-and-Drop Stacks + Spread/Fan-Out Toggle)
  const tabletop = document.createElement('div');
  tabletop.className = 's3g-tabletop-scroll';

  // Ensure initial seed distribution if all piles are empty on first launch
  const totalAssigned = state.piles.reduce((acc, p) => acc + p.docIds.length, 0);
  if (totalAssigned === 0 && filtered.length > 0) {
    filtered.slice(0, 6).forEach((d, idx) => {
      const targetPile = state.piles[idx % state.piles.length];
      if (targetPile && !targetPile.docIds.includes(d.id)) targetPile.docIds.push(d.id);
    });
    saveState(state);
  }

  const pileHeader = document.createElement('div');
  pileHeader.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;';
  pileHeader.innerHTML = `
    <div><strong>3D Tabletop Research Desk Piles</strong> <span style="color:var(--q-muted);">— Drag papers between stacks, toggle compact stack vs. radial fan-out, or click to open.</span></div>
    <div style="display:flex;gap:6px;align-items:center;">
      <input class="s3g-input" id="s3g-new-pile-name" placeholder="New stack name (e.g. Empirical Baselines)" style="width:210px;" />
      <button class="s3g-btn active" id="s3g-add-pile">+ Create Stack</button>
    </div>
  `;
  tabletop.appendChild(pileHeader);

  pileHeader.querySelector('#s3g-add-pile')?.addEventListener('click', () => {
    const inp = pileHeader.querySelector<HTMLInputElement>('#s3g-new-pile-name');
    const name = (inp?.value || '').trim();
    if (!name) {
      ctx.onToast('Enter a stack name first.');
      return;
    }
    const palette = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#db2777'];
    state.piles.push({
      id: `pile-${Date.now()}`,
      name,
      color: palette[state.piles.length % palette.length],
      docIds: [],
      fannedOut: true,
    });
    saveState(state);
    ctx.onToast(`Created tabletop stack "${name}"`);
    onFullRerender();
  });

  const grid = document.createElement('div');
  grid.className = 's3g-piles-grid';
  const docMap = new Map(filtered.map((d) => [d.id, d]));

  const assignDocToPile = (docId: string, targetPileId: string) => {
    for (const p of state.piles) {
      p.docIds = p.docIds.filter((id) => id !== docId);
    }
    const dest = state.piles.find((p) => p.id === targetPileId);
    if (dest && !dest.docIds.includes(docId)) {
      dest.docIds.push(docId);
    }
    saveState(state);
    onFullRerender();
  };

  for (const pile of state.piles) {
    const mat = document.createElement('div');
    mat.className = 's3g-pile-mat';
    mat.style.borderTop = `4px solid ${pile.color}`;
    const pileDocs = pile.docIds.map((id) => docMap.get(id)).filter((d): d is DocRecord => Boolean(d));

    mat.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
        <strong style="font-size:12.5px;">${esc(pile.name)} <span class="s3g-badge">${pileDocs.length}</span></strong>
        <div style="display:flex;gap:4px;">
          <button class="s3g-btn ${pile.fannedOut ? 'active' : ''}" data-act="fan">${pile.fannedOut ? 'Fan-Out' : 'Stacked'}</button>
          ${state.piles.length > 1 ? `<button aria-label="Delete Stack" class="s3g-btn" data-act="del" title="Delete Stack">✕</button>` : ''}
        </div>
      </div>
    `;

    mat.querySelector('[data-act="fan"]')?.addEventListener('click', () => {
      pile.fannedOut = !pile.fannedOut;
      saveState(state);
      onFullRerender();
    });
    mat.querySelector('[data-act="del"]')?.addEventListener('click', () => {
      state.piles = state.piles.filter((p) => p.id !== pile.id);
      saveState(state);
      onFullRerender();
    });

    const stage = document.createElement('div');
    stage.className = 's3g-pile-stack-stage';
    if (pileDocs.length === 0) {
      stage.innerHTML = `<span style="color:var(--q-muted);font-size:max(11px, calc(11px * var(--q-fs, 1)));">Drop papers here</span>`;
    } else {
      pileDocs.forEach((doc, i) => {
        const raw = rawById.get(doc.id) ?? doc;
        const card = build3dBookElement(raw, doc, ctx, state, onFullRerender, {
          compact: true,
          draggableForPile: true,
          coverW: shelfCoverDims(state.coverSizePct).w,
        });
        card.style.position = 'absolute';
        if (pile.fannedOut) {
          const mid = (pileDocs.length - 1) / 2;
          const rel = i - mid;
          const k = shelfCoverDims(state.coverSizePct).w / 112;
          card.style.transform = `translate(${(rel * 38 * k).toFixed(1)}px, ${(Math.abs(rel) * 6 * k).toFixed(1)}px) rotateZ(${(rel * 8).toFixed(1)}deg)`;
        } else {
          const jitter = ((deterministicHash(doc.id) % 9) - 4) * 1.4;
          card.style.transform = `translate(${(i * 4).toFixed(1)}px, ${(-i * 4).toFixed(1)}px) rotateZ(${jitter.toFixed(1)}deg)`;
        }
        card.style.zIndex = String(10 + i);
        stage.appendChild(card);
      });
    }
    mat.appendChild(stage);

    mat.addEventListener('dragover', (ev) => {
      ev.preventDefault();
      mat.classList.add('drag-over');
    });
    mat.addEventListener('dragleave', () => mat.classList.remove('drag-over'));
    mat.addEventListener('drop', (ev) => {
      ev.preventDefault();
      mat.classList.remove('drag-over');
      const docId = ev.dataTransfer?.getData('text/plain');
      if (docId) {
        assignDocToPile(docId, pile.id);
        ctx.onToast(`Moved paper onto "${pile.name}" stack`);
      }
    });

    grid.appendChild(mat);
  }
  tabletop.appendChild(grid);

  // Unstacked Library Tray at bottom for dragging or 1-click assigning to any stack
  const stackedSet = new Set(state.piles.flatMap((p) => p.docIds));
  const unstacked = filtered.filter((d) => !stackedSet.has(d.id));
  const tray = document.createElement('div');
  tray.className = 's3g-card';
  tray.innerHTML = `<div style="font-weight:700;margin-bottom:8px;">Unstacked Desk Tray (${unstacked.length}) — Drag onto any stack above or quick-assign:</div>`;
  const trayRow = document.createElement('div');
  trayRow.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;';
  for (const doc of unstacked) {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:4px;width:calc(var(--s3g-mini-w, 150px) + 6px);';
    const raw = rawById.get(doc.id) ?? doc;
    wrap.appendChild(
      build3dBookElement(raw, doc, ctx, state, onFullRerender, {
        compact: true,
        draggableForPile: true,
        coverW: shelfCoverDims(state.coverSizePct).w,
      })
    );
    const sel = document.createElement('select');
    sel.className = 's3g-select';
    sel.style.cssText = 'width:100%;font-size:max(11px, calc(10px * var(--q-fs, 1)));padding:2px;';
    sel.innerHTML = `<option value="">+ Move to stack…</option>${state.piles
      .map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`)
      .join('')}`;
    sel.addEventListener('change', () => {
      if (sel.value) assignDocToPile(doc.id, sel.value);
    });
    wrap.appendChild(sel);
    trayRow.appendChild(wrap);
  }
  tray.appendChild(trayRow);
  tabletop.appendChild(tray);
  host.appendChild(tabletop);
}
