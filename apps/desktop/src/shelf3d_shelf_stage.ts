// 3D shelf stage views: Cover-Flow, carousel ring, gallery wall and the chronological depth tunnel, with camera controls and auto-tour.

import type { DocRecord } from './bridge';
import { saveState } from './shelf3d_state';
import type { Shelf3dGalaxyState } from './shelf3d_state';
import {
  carouselPlacement,
  coverflowPlacement,
  stageCoverDims,
  tunnelPlacement,
  wallPlacement,
  wallRows,
  type SlotPlacement,
} from './shelf3d_geometry';
import { html, setHtml } from './html_util';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import { clamp } from './shelf3d_util';
import { activeAutoTourTimers, build3dBookElement, stopAutoTourFor } from './shelf3d_book';

/** Renders and wires the Cover-Flow, carousel, wall or depth-tunnel stage. */
export function renderShelfStage({
  bar,
  ctx,
  filtered,
  host,
  liveSize,
  onFullRerender,
  rawById,
  state,
}: {
  bar: HTMLDivElement;
  ctx: Shelf3dGalaxyCtx;
  filtered: DocRecord[];
  host: HTMLElement;
  liveSize: { apply: () => void; };
  onFullRerender: () => void;
  rawById: Map<string, DocRecord>;
  state: Shelf3dGalaxyState;
}) {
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
  liveSize.apply = () => {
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
      setHtml(footerTitle, html`
        <strong>${activeDoc.title}</strong>
        <span class="is-7c77dfe">${activeDoc.authors_display} (${activeDoc.year ?? 'n.d.'}) · ${activeDoc.venue}${pagesLabel} · Stage: <strong>${activeDoc.reading_stage}</strong></span>
      `);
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
  setHtml(controlsRow, html`
    <button class="s3g-btn" data-nav="prev">◀ Prev</button>
    <input type="range" id="s3g-scrubber" aria-label="Scroll through shelf" min="0" max="${Math.max(0, orderedDocs.length - 1)}" value="${state.activeIndex}" class="is-a34aba4" />
    <button class="s3g-btn" data-nav="next">Next ▶</button>
    <button class="s3g-btn" id="s3g-flip-btn">↺ Flip 3D Card (180°)</button>
    <button class="s3g-btn active" id="s3g-open-btn">Open in Reader</button>
    ${ctx.onOpenSplitDoc ? html`<button class="s3g-btn" id="s3g-split-btn">Split View</button>` : ''}
    ${ctx.onCiteDoc ? html`<button class="s3g-btn" id="s3g-cite-btn">Cite @key</button>` : ''}
  `);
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
}
