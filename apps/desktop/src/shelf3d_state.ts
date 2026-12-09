// Stored state of the 3D Shelf & Citation Galaxy suite (folio_shelf3d_galaxy_v1).
import { preserveUnreadable, readLocal, saveLocalJson } from './local_store';

// ============================================================================
// PERSISTENT STATE MODEL (`localStorage` key: `folio_shelf3d_galaxy_v1`)
// ============================================================================

export type MainStudioSubTab = 'shelf3d' | 'topo_islands' | 'citation_galaxy';
export type Shelf3dSubMode = 'coverflow' | 'carousel' | 'wall' | 'bookshelf' | 'tabletop' | 'tunnel';
/** What the front of each paper shows: the page with a readable title band, a book-jacket cover, or the bare page. */
export type CoverLabelStyle = 'band' | 'jacket' | 'page';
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
  /** 'suggested' when the type came from cue phrases in the citing sentence and was kept as is. */
  intentSource?: 'suggested' | 'user';
  /** The citing sentence a suggestion came from. */
  evidence?: string;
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
  /** Cover size as a percentage of the automatic size (fits the stage height); 50–220. */
  coverSizePct: number;
  coverLabel: CoverLabelStyle;
  /** Covers tilt toward the pointer with a light sheen. */
  hoverTilt: boolean;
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
    coverSizePct: 100,
    coverLabel: 'band',
    hoverTilt: true,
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

const SHELF_MODES: Shelf3dSubMode[] = ['coverflow', 'carousel', 'wall', 'bookshelf', 'tabletop', 'tunnel'];
export const COVER_SIZE_MIN = 50;
export const COVER_SIZE_MAX = 220;

export function clampSizePct(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 100;
  return Math.max(COVER_SIZE_MIN, Math.min(COVER_SIZE_MAX, Math.round(n)));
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
    const raw = readLocal(STORAGE_KEY);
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
      docOverrides: parsed.docOverrides && typeof parsed.docOverrides === 'object' ? parsed.docOverrides : {},      coverSizePct: clampSizePct(parsed.coverSizePct),
      coverLabel: parsed.coverLabel === 'jacket' || parsed.coverLabel === 'page' ? parsed.coverLabel : 'band',
      shelfMode: SHELF_MODES.includes(parsed.shelfMode as Shelf3dSubMode) ? (parsed.shelfMode as Shelf3dSubMode) : defaults.shelfMode,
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
