// Clean-Sheet 3D Paper Shelf, Cover-Flow Studio, 2.5D Topographic Topic Islands,
// & Open-Source Citation Galaxy Suite (Litmaps + ResearchRabbit + VOSviewer + Inciteful Parity).
// Strictly zero external dependencies beyond local Folio Studio modules; 100% theme-adaptive.
import { renderCitationGalaxySubTab, stopReplayTimerFor } from './galaxy_view';
import { renderTopoIslandsSubTab } from './shelf3d_landscape';
import { renderShelf3dSubTab, stopAutoTourFor } from './shelf3d_shelf';
import { loadState, saveState } from './shelf3d_state';
import type { MainStudioSubTab } from './shelf3d_state';
import { ensureShelf3dGalaxyStyles } from './shelf3d_styles';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import { SHELF3D_GALAXY_FEATURE_CATALOG } from './suite_catalogs';
import { html, setHtml } from './html_util';

// Public API: the tools live in the modules above; these re-exports keep existing imports working.
export type {
  ComputedCitationEdge,
  DiscoveredSnowballWork,
  PaperCentralityRow,
  PaperRoleBadge,
} from './galaxy_engine';
export { renderHome3dCoverFlowStrip } from './shelf3d_home_strip';
export { invalidateShelf3dCache } from './shelf3d_state';
export type {
  BookshelfGroupBy,
  CitationNetworkMode,
  CitationYAxisMode,
  DocLocalOverride,
  MainStudioSubTab,
  ManualCitationEdge,
  SemanticEdgeRelation,
  Shelf3dGalaxyState,
  Shelf3dSubMode,
  TabletopPile,
  TopoElevationMode,
} from './shelf3d_state';
export { ensureShelf3dGalaxyStyles } from './shelf3d_styles';
export type { Shelf3dGalaxyCtx } from './shelf3d_types';

// ============================================================================
// MAIN TAB ENTRYPOINT (`renderShelf3dAndCitationGalaxyTab`)
// ============================================================================

export function renderShelf3dAndCitationGalaxyTab(
  container: HTMLElement,
  ctx: Shelf3dGalaxyCtx,
  initialSubTab?: MainStudioSubTab
): void {
  ensureShelf3dGalaxyStyles();
  stopAutoTourFor(container);

  const state = loadState();
  if (initialSubTab) {
    state.activeSubTab = initialSubTab;
    saveState(state);
  }
  if (state.activeSubTab !== 'citation_galaxy') {
    stopReplayTimerFor(container);
  }
  container.replaceChildren();

  const root = document.createElement('div');
  root.className = 's3g-root';

  const topBar = document.createElement('div');
  topBar.className = 's3g-top-bar';
  setHtml(topBar, html`
    <div class="s3g-subtab-group">
      <button class="s3g-btn ${state.activeSubTab === 'shelf3d' ? 'active' : ''}" aria-pressed="${String(state.activeSubTab === 'shelf3d')}" data-main-tab="shelf3d">📚 3D Paper Shelf &amp; Cover-Flow</button>
      <button class="s3g-btn ${state.activeSubTab === 'topo_islands' ? 'active' : ''}" aria-pressed="${String(state.activeSubTab === 'topo_islands')}" data-main-tab="topo_islands">⛰ Topographic Topic Islands</button>
      <button class="s3g-btn ${state.activeSubTab === 'citation_galaxy' ? 'active' : ''}" aria-pressed="${String(state.activeSubTab === 'citation_galaxy')}" data-main-tab="citation_galaxy">🌌 Citation Galaxy &amp; Litmaps Suite</button>
    </div>
    <div class="is-015a5e7">
            <button class="s3g-btn" id="s3g-catalog-btn">✦ Feature Catalog</button>
    </div>
  `);
  root.appendChild(topBar);

  const bodyHost = document.createElement('div');
  bodyHost.style.cssText = 'flex:1;display:flex;flex-direction:column;min-height:0;overflow:hidden;';
  root.appendChild(bodyHost);
  container.appendChild(root);

  const rerenderAll = () => renderShelf3dAndCitationGalaxyTab(container, ctx);

  topBar.querySelectorAll<HTMLButtonElement>('[data-main-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeSubTab = btn.dataset.mainTab as MainStudioSubTab;
      saveState(state);
      rerenderAll();
      container.querySelector<HTMLButtonElement>('[data-main-tab][aria-pressed="true"]')?.focus({ preventScroll: true });
    });
  });

  topBar.querySelector('#s3g-catalog-btn')?.addEventListener('click', () => {
    const existing = root.querySelector('#s3g-cat-drawer');
    if (existing) {
      existing.remove();
      return;
    }
    const drawer = document.createElement('div');
    drawer.id = 's3g-cat-drawer';
    drawer.style.cssText =
      'padding:10px 14px;background:var(--q-light);border-bottom:1px solid var(--q-veryverydark);max-height:190px;overflow-y:auto;';
    setHtml(drawer, html`
      <div class="is-02617c9">
        <strong>Implemented 3D Shelf, Topic Islands &amp; Citation Galaxy Capabilities (${SHELF3D_GALAXY_FEATURE_CATALOG.length})</strong>
        <button class="s3g-btn" id="s3g-cat-close">Close ✕</button>
      </div>
      <div class="is-0399e8b">
        ${SHELF3D_GALAXY_FEATURE_CATALOG.map(
          (f, i) => html`<div><strong>${i + 1}.</strong> ${f.title} <span class="is-81b933e">(${f.category})</span></div>`
        )}
      </div>
    `);
    drawer.querySelector('#s3g-cat-close')?.addEventListener('click', () => drawer.remove());
    root.insertBefore(drawer, bodyHost);
  });

  if (state.activeSubTab === 'shelf3d') {
    renderShelf3dSubTab(bodyHost, ctx, state, rerenderAll);
  } else if (state.activeSubTab === 'topo_islands') {
    renderTopoIslandsSubTab(bodyHost, ctx, state, rerenderAll);
  } else {
    renderCitationGalaxySubTab(bodyHost, ctx, state, rerenderAll);
  }
}
