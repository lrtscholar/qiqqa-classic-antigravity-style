// 3D paper shelf views: Cover-Flow, bookshelf, tabletop and depth tunnel.
import type { DocRecord } from './bridge';
import { saveState } from './shelf3d_state';
import type { BookshelfGroupBy, Shelf3dGalaxyState, Shelf3dSubMode } from './shelf3d_state';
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

export function build3dBookElement(
  rawDoc: DocRecord,
  doc: DocRecord,
  ctx: Shelf3dGalaxyCtx,
  state: Shelf3dGalaxyState,
  onRerender: () => void,
  opts: { compact?: boolean; onClickSelect?: () => void; draggableForPile?: boolean } = {}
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

  const canvas = document.createElement('canvas');
  canvas.className = 's3g-cover-canvas';
  front.appendChild(canvas);
  void renderLazyPaperCover(canvas, doc);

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
  bar.innerHTML = `
    <div class="s3g-pill-group">
      <button class="s3g-btn ${state.shelfMode === 'coverflow' ? 'active' : ''}" data-smode="coverflow">Cover-Flow 3D</button>
      <button class="s3g-btn ${state.shelfMode === 'bookshelf' ? 'active' : ''}" data-smode="bookshelf">3D Bookshelf</button>
      <button class="s3g-btn ${state.shelfMode === 'tabletop' ? 'active' : ''}" data-smode="tabletop">Tabletop Piles</button>
      <button class="s3g-btn ${state.shelfMode === 'tunnel' ? 'active' : ''}" data-smode="tunnel">Chrono Z-Tunnel</button>
    </div>
    <input class="s3g-input" id="s3g-shelf-q" aria-label="Filter shelf papers" placeholder="Filter shelf papers..." value="${esc(state.shelfSearch)}" style="width:145px;" />
    <label class="s3g-slider-lbl"><input type="checkbox" id="s3g-fav-only" ${state.onlyFavourites ? 'checked' : ''} /> ♥ Only</label>
    ${
      state.shelfMode === 'bookshelf'
        ? `<label class="s3g-slider-lbl">Group:
            <select class="s3g-select" id="s3g-group-by">
              <option value="stage" ${state.bookshelfGroupBy === 'stage' ? 'selected' : ''}>Reading Stage</option>
              <option value="year" ${state.bookshelfGroupBy === 'year' ? 'selected' : ''}>Publication Year</option>
              <option value="tag" ${state.bookshelfGroupBy === 'tag' ? 'selected' : ''}>Primary Tag</option>
              <option value="rating" ${state.bookshelfGroupBy === 'rating' ? 'selected' : ''}>Star Rating</option>
              <option value="venue" ${state.bookshelfGroupBy === 'venue' ? 'selected' : ''}>Venue / Journal</option>
            </select>
          </label>`
        : `
          <label class="s3g-slider-lbl" title="3D Perspective Field of View (600px–2000px)">FOV <input type="range" id="s3g-fov" min="600" max="2000" step="25" value="${state.fovPx}" /><span>${state.fovPx}px</span></label>
          <label class="s3g-slider-lbl" title="Camera Tilt Pitch (-25°..+25°)">Pitch <input type="range" id="s3g-pitch" min="-25" max="25" step="1" value="${state.tiltPitchDeg}" /><span>${state.tiltPitchDeg}°</span></label>
          <label class="s3g-slider-lbl" title="Cover Spacing">Gap <input type="range" id="s3g-gap" min="85" max="250" step="5" value="${state.coverSpacingPx}" /></label>
          <label class="s3g-slider-lbl" title="Cover Scale">Scale <input type="range" id="s3g-scale" min="70" max="135" step="5" value="${Math.round(state.coverScale * 100)}" /></label>
          <label class="s3g-slider-lbl"><input type="checkbox" id="s3g-refl" ${state.showReflections ? 'checked' : ''} /> Floor Mirror</label>
          <button class="s3g-btn ${state.autoTour ? 'active' : ''}" id="s3g-autotour" title="Auto-Tour Turntable">⟳ Auto-Tour</button>
          <button class="s3g-btn" id="s3g-cam-reset" title="Reset 3D Camera Rig">Reset Rig</button>
        `
    }
  `;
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

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'padding:36px;text-align:center;color:var(--q-muted);';
    empty.textContent = 'No papers match the active 3D shelf filter.';
    host.appendChild(empty);
    return;
  }

  // MODE 1 & MODE 4: Cover-Flow 3D Carousel OR Isometric Chronological Depth Tunnel
  if (state.shelfMode === 'coverflow' || state.shelfMode === 'tunnel') {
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
    viewport.style.perspective = `${state.fovPx}px`;

    const world = document.createElement('div');
    world.className = 's3g-cf-world';
    // The scene grows with the stage on large screens (the Scale slider multiplies this fit).
    const stageFit = () => {
      const h = viewport.clientHeight || 0;
      return h > 0 ? Math.max(1, Math.min(1.9, h / 520)) : 1;
    };
    const worldTransform = () => `rotateX(${state.tiltPitchDeg}deg) scale(${(state.coverScale * stageFit()).toFixed(2)})`;
    world.style.transform = worldTransform();
    viewport.appendChild(world);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => {
        world.style.transform = worldTransform();
      }).observe(viewport);
    }

    const slots: HTMLElement[] = [];

    const updateTransforms = () => {
      viewport.style.perspective = `${state.fovPx}px`;
      world.style.transform = worldTransform();
      const centerIdx = clamp(state.activeIndex, 0, orderedDocs.length - 1);
      slots.forEach((slotEl, idx) => {
        const offset = idx - centerIdx;
        const absOff = Math.abs(offset);
        if (state.shelfMode === 'coverflow') {
          const tx =
            offset === 0
              ? 0
              : Math.sign(offset) * (state.coverSpacingPx * 0.78 + (absOff - 1) * (state.coverSpacingPx * 0.56));
          const tz = offset === 0 ? 115 : -absOff * 68;
          const ry = offset === 0 ? 0 : offset < 0 ? 54 : -54;
          slotEl.style.transform = `translate3d(${tx.toFixed(1)}px, 0px, ${tz.toFixed(1)}px) rotateY(${ry}deg)`;
          slotEl.style.zIndex = String(1000 - absOff);
          slotEl.style.opacity = absOff > 9 ? '0' : (1 - absOff * 0.065).toFixed(2);
          slotEl.style.pointerEvents = absOff > 9 ? 'none' : 'auto';
        } else {
          // 3D Isometric Chronological Depth Tunnel receding along Z-axis
          const spiralAngle = offset * 0.52;
          const radius = offset === 0 ? 0 : 120 + absOff * 22;
          const tx = offset === 0 ? 0 : Math.sin(spiralAngle) * radius;
          const ty = offset === 0 ? 0 : Math.cos(spiralAngle) * 38;
          const tz = offset === 0 ? 130 : -offset * (state.coverSpacingPx * 1.18);
          const ry = offset === 0 ? 0 : -Math.sin(spiralAngle) * 22;
          slotEl.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, ${tz.toFixed(1)}px) rotateY(${ry.toFixed(1)}deg)`;
          slotEl.style.zIndex = String(1000 - absOff);
          slotEl.style.opacity = offset < -2 ? '0.16' : clamp(1 - absOff * 0.08, 0.18, 1).toFixed(2);
        }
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
      if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        stepBy(-1);
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        stepBy(1);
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
    bar.querySelector<HTMLInputElement>('#s3g-scale')?.addEventListener('input', (ev) => {
      state.coverScale = Number((ev.target as HTMLInputElement).value) / 100;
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
      state.coverScale = 1.0;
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
        });
        card.style.position = 'absolute';
        if (pile.fannedOut) {
          const mid = (pileDocs.length - 1) / 2;
          const rel = i - mid;
          card.style.transform = `translate(${(rel * 38).toFixed(1)}px, ${(Math.abs(rel) * 6).toFixed(1)}px) rotateZ(${(rel * 8).toFixed(1)}deg)`;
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
    wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:4px;width:118px;';
    const raw = rawById.get(doc.id) ?? doc;
    wrap.appendChild(
      build3dBookElement(raw, doc, ctx, state, onFullRerender, {
        compact: true,
        draggableForPile: true,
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
