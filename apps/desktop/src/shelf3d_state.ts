// Stored state of the 3D Shelf & Citation Galaxy suite (folio_shelf3d_galaxy_v1).
import { preserveUnreadable, saveLocalJson } from './local_store';

// ============================================================================
// PERSISTENT STATE MODEL (`localStorage` key: `folio_shelf3d_galaxy_v1`)
// ============================================================================

export type MainStudioSubTab = 'shelf3d' | 'topo_islands' | 'citation_galaxy';
export type Shelf3dSubMode = 'coverflow' | 'bookshelf' | 'tabletop' | 'tunnel';
export type BookshelfGroupBy = 'stage' | 'year' | 'tag' | 'rating' | 'venue';
export type TopoElevationMode = 'density' | 'impact' | 'recency' | 'unread';
export type CitationNetworkMode =
  | 'direct'
  | 'bib_coupling'
  | 'cocitation'
  | 'coauthorship'
  | 'keyword_heatmap';
export type CitationYAxisMode = 'connectivity' | 'pagerank' | 'rating' | 'betweenness';
export type SemanticEdgeRelation =
  | 'cites'
  | 'supports'
  | 'contrasts'
  | 'extends'
  | 'uses_method'
  | 'replicates';

export interface ManualCitationEdge {
  id: string;
  srcDocId: string;
  dstDocId: string;
  relation: SemanticEdgeRelation;
  note: string;
  createdAt: number;
}

export interface TabletopPile {
  id: string;
  name: string;
  color: string;
  docIds: string[];
  fannedOut: boolean;
}

export interface DocLocalOverride {
  reading_stage?: string;
  rating?: number;
  is_favourite?: boolean;
}

export interface Shelf3dGalaxyState {
  activeSubTab: MainStudioSubTab;
  // A. 3D Shelf & Cover-Flow
  shelfMode: Shelf3dSubMode;
  activeIndex: number;
  flippedDocIds: string[];
  bookshelfGroupBy: BookshelfGroupBy;
  fovPx: number;
  tiltPitchDeg: number;
  coverSpacingPx: number;
  coverScale: number;
  showReflections: boolean;
  autoTour: boolean;
  shelfSearch: string;
  onlyFavourites: boolean;
  piles: TabletopPile[];
  docOverrides: Record<string, DocLocalOverride>;
  homeStripMode: 'coverflow' | 'minishelf';
  homeStripCollapsed: boolean;
  // B. Topographic Topic Islands
  topoHeatMode: TopoElevationMode;
  topoShowContours: boolean;
  topoShowLabels: boolean;
  topoSeaLevel: number;
  topoTilt3d: boolean;
  topoZoom: number;
  topoPanX: number;
  topoPanY: number;
  selectedIslandId: number | null;
  selectedTopoDocId: string | null;
  // C. Citation Galaxy
  citMode: CitationNetworkMode;
  citYAxis: CitationYAxisMode;
  selectedCitDocId: string | null;
  manualEdges: ManualCitationEdge[];
  pathStartDocId: string;
  pathEndDocId: string;
  seedDocIds: string[];
  timeCutoffYear: number;
  citationSortCol: 'pagerank' | 'inDegree' | 'outDegree' | 'betweenness' | 'clustering' | 'year';
}

export const STORAGE_KEY = 'folio_shelf3d_galaxy_v1';

export function createDefaultState(): Shelf3dGalaxyState {
  return {
    activeSubTab: 'shelf3d',
    shelfMode: 'coverflow',
    activeIndex: 0,
    flippedDocIds: [],
    bookshelfGroupBy: 'stage',
    fovPx: 1150,
    tiltPitchDeg: 4,
    coverSpacingPx: 150,
    coverScale: 1.0,
    showReflections: true,
    autoTour: false,
    shelfSearch: '',
    onlyFavourites: false,
    piles: [
      { id: 'pile-core', name: 'Core Theory', color: '#2c5ea8', docIds: [], fannedOut: false },
      { id: 'pile-method', name: 'Methodology', color: '#2a7f62', docIds: [], fannedOut: true },
      { id: 'pile-intro', name: 'To Cite in Intro', color: '#b45309', docIds: [], fannedOut: false },
    ],
    docOverrides: {},
    homeStripMode: 'coverflow',
    homeStripCollapsed: false,
    topoHeatMode: 'density',
    topoShowContours: true,
    topoShowLabels: true,
    topoSeaLevel: 0.16,
    topoTilt3d: false,
    topoZoom: 1.0,
    topoPanX: 0,
    topoPanY: 0,
    selectedIslandId: 0,
    selectedTopoDocId: null,
    citMode: 'direct',
    citYAxis: 'connectivity',
    selectedCitDocId: null,
    manualEdges: [],
    pathStartDocId: '',
    pathEndDocId: '',
    seedDocIds: [],
    timeCutoffYear: new Date().getFullYear(),
    citationSortCol: 'pagerank',
  };
}

let cachedState: Shelf3dGalaxyState | null = null;

/** v1.1.0: lets the research bus drop this module's cache after rewriting its stored payload. */
export function invalidateShelf3dCache(): void {
  cachedState = null;
}

export function loadState(): Shelf3dGalaxyState {
  if (cachedState) return cachedState;
  const defaults = createDefaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedState = defaults;
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<Shelf3dGalaxyState>;
    cachedState = {
      ...defaults,
      ...parsed,
      piles: Array.isArray(parsed.piles) && parsed.piles.length > 0 ? parsed.piles : defaults.piles,
      manualEdges: Array.isArray(parsed.manualEdges) ? parsed.manualEdges : [],
      flippedDocIds: Array.isArray(parsed.flippedDocIds) ? parsed.flippedDocIds : [],
      seedDocIds: Array.isArray(parsed.seedDocIds) ? parsed.seedDocIds : [],
      docOverrides: parsed.docOverrides && typeof parsed.docOverrides === 'object' ? parsed.docOverrides : {},
    };
    return cachedState;
  } catch {
    preserveUnreadable(STORAGE_KEY, '3D Shelf data');
    cachedState = defaults;
    return defaults;
  }
}

export function saveState(state: Shelf3dGalaxyState): void {
  cachedState = state;
  saveLocalJson(STORAGE_KEY, state, 'the 3D Shelf data');
}
