// 3D paper shelf views: Cover-Flow, bookshelf, tabletop and depth tunnel.
import type { Shelf3dGalaxyState } from './shelf3d_state';
import { shelfCoverDims } from './shelf3d_geometry';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import { filterShelfDocs, stopAutoTourFor } from './shelf3d_book';
import { renderShelfToolbar } from './shelf3d_shelf_toolbar';
import { renderShelfStage } from './shelf3d_shelf_stage';
import { renderShelfBookcase, renderShelfTabletop } from './shelf3d_shelf_modes';

// ============================================================================
// SECTION A: 3D PAPER SHELF, COVER-FLOW, BOOKSHELF, TABLETOP & DEPTH TUNNEL
// ============================================================================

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
  // Live cover-size preview; the stage view replaces apply with an in-place resize.
  const liveSize: { apply: () => void } = {
    apply: () => host.style.setProperty('--s3g-mini-w', `${shelfCoverDims(state.coverSizePct).w}px`),
  };
  const bar = renderShelfToolbar({ filtered, host, liveSize, onFullRerender, state });

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'padding:36px;text-align:center;color:var(--q-muted);';
    empty.textContent = 'No papers match the active 3D shelf filter.';
    host.appendChild(empty);
    return;
  }

  // Stage styles: Cover-Flow, Carousel Ring, Gallery Wall and the Chronological Depth Tunnel
  if (state.shelfMode === 'coverflow' || state.shelfMode === 'carousel' || state.shelfMode === 'wall' || state.shelfMode === 'tunnel') {
    renderShelfStage({ bar, ctx, filtered, host, liveSize, onFullRerender, rawById, state });
    return;
  }

  // MODE 2: 3D Library Bookshelf View (grouped by Stage, Year, Tag, Rating, or Venue)
  if (state.shelfMode === 'bookshelf') {
    renderShelfBookcase({ ctx, filtered, host, onFullRerender, rawById, state });
    return;
  }

  // MODE 3: 3D Tabletop Research Desk Piles (drag-and-drop stacks and spread/fan-out)
  renderShelfTabletop({ ctx, filtered, host, onFullRerender, rawById, state });
}

export * from './shelf3d_book';
