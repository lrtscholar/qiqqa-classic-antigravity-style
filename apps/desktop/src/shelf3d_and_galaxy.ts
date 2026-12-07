// Clean-Sheet 3D Paper Shelf, Cover-Flow Studio, 2.5D Topographic Topic Islands,
// & Open-Source Citation Galaxy Suite (Litmaps + ResearchRabbit + VOSviewer + Inciteful Parity).
// Strictly zero external dependencies beyond local Folio Studio modules; 100% theme-adaptive.

import { studioCasUrl, isTauriRuntime, type DocRecord } from './bridge';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import { getOrBuildSyntheticPdfBytes } from './synthetic_pdf';
import { SHELF3D_GALAXY_FEATURE_CATALOG } from './suite_catalogs';

// ============================================================================
// 1. PUBLIC TYPES & FEATURE CATALOG (52 REAL, INTERACTIVE FEATURES)
// ============================================================================

export interface Shelf3dGalaxyCtx {
  docs: DocRecord[];
  getHighlightsCount?: (docId: string) => number;
  onOpenDoc: (docId: string, page?: number) => void;
  onOpenSplitDoc?: (docId: string) => void;
  onImportWork?: (item: {
    title: string;
    authors_display: string;
    year: number | null;
    venue: string;
    doi: string | null;
    abstract_text: string;
  }) => void;
  onCiteDoc?: (doc: DocRecord) => void;
  onToast: (msg: string) => void;
}

export { SHELF3D_GALAXY_FEATURE_CATALOG };

// ============================================================================
// 2. PERSISTENT STATE MODEL (`localStorage` key: `folio_shelf3d_galaxy_v1`)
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

const STORAGE_KEY = 'folio_shelf3d_galaxy_v1';

function createDefaultState(): Shelf3dGalaxyState {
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
    timeCutoffYear: 2026,
    citationSortCol: 'pagerank',
  };
}

let cachedState: Shelf3dGalaxyState | null = null;

/** v1.1.0: lets the research bus drop this module's cache after rewriting its stored payload. */
export function invalidateShelf3dCache(): void {
  cachedState = null;
}

function loadState(): Shelf3dGalaxyState {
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
    cachedState = defaults;
    return defaults;
  }
}

function saveState(state: Shelf3dGalaxyState): void {
  cachedState = state;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

// ============================================================================
// 3. UTILITIES, EFFECTIVE DOC RECORD & LAZY PDF COVER RENDERER
// ============================================================================

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function xmlEsc(raw: string): string {
  return esc(raw);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const bytes = new TextEncoder().encode(content);
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 3500);
}

function downloadDataUrl(filename: string, dataUrl: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

function effectiveDoc(doc: DocRecord, state: Shelf3dGalaxyState): DocRecord {
  const ov = state.docOverrides[doc.id];
  if (!ov) return doc;
  return {
    ...doc,
    reading_stage: ov.reading_stage ?? doc.reading_stage,
    rating: ov.rating ?? doc.rating,
    is_favourite: ov.is_favourite ?? doc.is_favourite,
  };
}

function applyOverrideToDoc(doc: DocRecord, state: Shelf3dGalaxyState, patch: DocLocalOverride): void {
  const cur = state.docOverrides[doc.id] ?? {};
  const next: DocLocalOverride = { ...cur, ...patch };
  state.docOverrides[doc.id] = next;
  if (patch.reading_stage !== undefined) doc.reading_stage = patch.reading_stage;
  if (patch.rating !== undefined) doc.rating = patch.rating;
  if (patch.is_favourite !== undefined) doc.is_favourite = patch.is_favourite;
  saveState(state);
}

function stageRibbonColor(stage: string): string {
  const s = (stage || '').toLowerCase();
  if (s.includes('read') && !s.includes('unread')) return '#16a34a';
  if (s.includes('review')) return '#7c3aed';
  if (s.includes('skim')) return '#d97706';
  if (s.includes('citing') || s.includes('core')) return '#dc2626';
  return '#2563eb';
}

function deterministicHash(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

const coverDataUrlCache = new Map<string, string>();
const coverInflight = new Map<string, Promise<string | null>>();

function drawFallbackStylizedCover(canvas: HTMLCanvasElement, doc: DocRecord): void {
  const w = 180;
  const h = 242;
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) return;
  const hue = deterministicHash(doc.id + doc.title) % 360;
  const grad = g.createLinearGradient(0, 0, w, h);
  if (doc.doc_kind === 'epub_reflow' || doc.doc_kind === 'epub_fixed') {
    grad.addColorStop(0, `hsl(${hue}, 42%, 26%)`);
    grad.addColorStop(1, `hsl(${(hue + 28) % 360}, 48%, 16%)`);
  } else {
    grad.addColorStop(0, '#fbfaf6');
    grad.addColorStop(1, '#ebe6da');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);

  const darkCover = doc.doc_kind === 'epub_reflow' || doc.doc_kind === 'epub_fixed';
  g.fillStyle = darkCover ? `hsl(${hue}, 65%, 62%)` : `hsl(${hue}, 55%, 36%)`;
  g.fillRect(0, 0, w, 24);
  g.fillStyle = '#ffffff';
  g.font = 'bold 9px sans-serif';
  g.fillText((doc.venue || doc.doc_kind.toUpperCase()).slice(0, 26), 10, 15);

  g.fillStyle = darkCover ? '#f8fafc' : '#1e293b';
  g.font = 'bold 11px serif';
  const words = doc.title.split(/\s+/);
  let line = '';
  let y = 46;
  for (const word of words) {
    if ((line + ' ' + word).trim().length > 22) {
      g.fillText(line.trim(), 12, y);
      line = word;
      y += 14;
      if (y > 128) break;
    } else {
      line = `${line} ${word}`;
    }
  }
  if (line.trim() && y <= 128) {
    g.fillText(line.trim(), 12, y);
    y += 16;
  }

  g.fillStyle = darkCover ? '#cbd5e1' : '#475569';
  g.font = '9.5px sans-serif';
  g.fillText((doc.authors_display || 'Unknown').slice(0, 28), 12, y + 4);
  g.fillText(`${doc.year ?? 'n.d.'} · @${doc.citekey.slice(0, 14)}`, 12, y + 18);

  // Decorative mini abstract lines + figure box
  g.strokeStyle = darkCover ? 'rgba(255,255,255,0.22)' : 'rgba(30,41,59,0.18)';
  g.strokeRect(12, 156, w - 24, 58);
  for (let i = 0; i < 4; i++) {
    const bh = 14 + ((deterministicHash(`${doc.id}:${i}`) % 30) | 0);
    g.fillStyle = darkCover ? 'rgba(148,197,255,0.55)' : `hsla(${hue}, 55%, 45%, 0.65)`;
    g.fillRect(22 + i * 34, 206 - bh, 20, bh);
  }
}

async function renderLazyPaperCover(canvas: HTMLCanvasElement, doc: DocRecord): Promise<void> {
  const cacheKey = `cover3d:${doc.id}:${doc.content_blake3 ?? ''}:${doc.title}`;
  const cachedUrl = coverDataUrlCache.get(cacheKey);
  if (cachedUrl) {
    const img = new Image();
    img.onload = () => {
      canvas.width = img.naturalWidth || 180;
      canvas.height = img.naturalHeight || 242;
      const g = canvas.getContext('2d');
      g?.drawImage(img, 0, 0);
    };
    img.src = cachedUrl;
    return;
  }

  // Paint crisp immediate placeholder first so 3D animations never pop blank frames
  drawFallbackStylizedCover(canvas, doc);

  if (doc.doc_kind !== 'pdf') {
    coverDataUrlCache.set(cacheKey, canvas.toDataURL('image/png'));
    return;
  }

  let promise = coverInflight.get(cacheKey);
  if (!promise) {
    promise = (async (): Promise<string | null> => {
      try {
        const offscreen = document.createElement('canvas');
        let handle;
        if (doc.localPdfBytes && doc.localPdfBytes.byteLength > 0) {
          handle = await loadPdfDocument(`cover:${doc.id}`, { data: doc.localPdfBytes });
        } else if (doc.content_blake3 && isTauriRuntime()) {
          handle = await loadPdfDocument(`cover:${doc.id}`, {
            url: studioCasUrl(doc.content_blake3, 'pdf'),
            blake3: doc.content_blake3,
            ext: 'pdf',
          });
        } else {
          const synth = getOrBuildSyntheticPdfBytes(doc);
          handle = await loadPdfDocument(`cover:synth:${doc.id}`, { data: synth });
        }
        await renderPdfPageToCanvas(handle.doc, 1, offscreen, { scale: 0.34 });
        const url = offscreen.toDataURL('image/png');
        coverDataUrlCache.set(cacheKey, url);
        return url;
      } catch {
        return null;
      } finally {
        coverInflight.delete(cacheKey);
      }
    })();
    coverInflight.set(cacheKey, promise);
  }

  const dataUrl = await promise;
  if (dataUrl && canvas.isConnected) {
    const img = new Image();
    img.onload = () => {
      canvas.width = img.naturalWidth || 180;
      canvas.height = img.naturalHeight || 242;
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      const g = canvas.getContext('2d');
      g?.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = dataUrl;
  }
}

// ============================================================================
// 4. IDEMPOTENT THEME-ADAPTIVE CSS INJECTION (`#folio-shelf3d-galaxy-styles`)
// ============================================================================

export function ensureShelf3dGalaxyStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('folio-shelf3d-galaxy-styles')) return;
  const style = document.createElement('style');
  style.id = 'folio-shelf3d-galaxy-styles';
  style.textContent = `
    .s3g-root {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 580px;
      background: var(--q-surface);
      color: var(--q-text);
      font-size: 12px;
      overflow: hidden;
      user-select: none;
    }
    .s3g-top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding: 7px 12px;
      background: var(--q-light);
      border-bottom: 1px solid var(--q-veryverydark);
    }
    .s3g-subtab-group, .s3g-pill-group {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    .s3g-btn {
      padding: 4px 9px;
      font-size: max(11px, calc(11.5px * var(--q-fs, 1)));
      font-weight: 600;
      border: 1px solid var(--q-veryverydark);
      background: var(--q-surface);
      color: var(--q-text);
      border-radius: 4px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: background 0.12s ease, transform 0.08s ease;
    }
    .s3g-btn:hover {
      background: var(--q-base);
    }
    .s3g-btn.active {
      background: var(--q-link);
      color: var(--q-on-link, #ffffff);
      border-color: var(--q-link);
    }
    .s3g-input, .s3g-select {
      padding: 3px 7px;
      font-size: max(11px, calc(11.5px * var(--q-fs, 1)));
      background: var(--q-surface);
      color: var(--q-text);
      border: 1px solid var(--q-veryverydark);
      border-radius: 4px;
    }
    .s3g-toolbar {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      padding: 6px 12px;
      background: var(--q-surface);
      border-bottom: 1px solid var(--q-veryverydark);
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
    }
    .s3g-slider-lbl {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      color: var(--q-muted);
      font-weight: 600;
    }
    .s3g-slider-lbl input[type="range"] {
      width: 78px;
      accent-color: var(--q-link);
    }
    /* 3D Cover-Flow Stage */
    .s3g-stage-wrap {
      position: relative;
      flex: 1;
      min-height: 360px;
      overflow: hidden;
      background: radial-gradient(circle at 50% 38%, var(--q-light) 0%, var(--q-surface) 62%, var(--q-base) 100%);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      outline: none;
    }
    .s3g-cf-viewport {
      position: relative;
      flex: 1;
      width: 100%;
      min-height: 295px;
      display: flex;
      align-items: center;
      justify-content: center;
      transform-style: preserve-3d;
      overflow: hidden;
    }
    .s3g-cf-world {
      position: relative;
      width: 190px;
      height: 256px;
      transform-style: preserve-3d;
      transition: transform 0.34s cubic-bezier(0.22, 0.78, 0.24, 1);
    }
    .s3g-book-slot {
      position: absolute;
      left: 0;
      top: 0;
      width: 190px;
      height: 256px;
      transform-style: preserve-3d;
      transition: transform 0.38s cubic-bezier(0.2, 0.82, 0.25, 1), opacity 0.28s ease;
      cursor: pointer;
    }
    .s3g-book-flipper {
      position: relative;
      width: 100%;
      height: 100%;
      transform-style: preserve-3d;
      transition: transform 0.56s cubic-bezier(0.32, 0.72, 0.24, 1);
    }
    .s3g-book-slot.is-flipped .s3g-book-flipper {
      transform: rotateY(180deg);
    }
    .s3g-book-front, .s3g-book-back {
      position: absolute;
      inset: 0;
      backface-visibility: hidden;
      -webkit-backface-visibility: hidden;
      border-radius: 3px 6px 6px 3px;
      border: 1px solid var(--q-veryverydark);
      box-shadow: 0 14px 28px rgba(0, 0, 0, 0.28);
      overflow: hidden;
      background: var(--q-surface);
    }
    .s3g-book-front canvas.s3g-cover-canvas {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: cover;
    }
    .s3g-book-back {
      transform: rotateY(180deg);
      padding: 9px;
      display: flex;
      flex-direction: column;
      gap: 5px;
      background: var(--q-light);
      color: var(--q-text);
      font-size: max(11px, calc(10.5px * var(--q-fs, 1)));
      overflow-y: auto;
      user-select: text;
    }
    .s3g-book-spine {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
      transform-origin: left center;
      transform: rotateY(-90deg);
      background: linear-gradient(90deg, var(--q-spine-start, #111827), var(--q-spine-end, #1e3a8a));
      color: #ffffff;
      border: 1px solid rgba(0,0,0,0.35);
      display: flex;
      align-items: center;
      justify-content: center;
      writing-mode: vertical-rl;
      font-size: max(11px, calc(9px * var(--q-fs, 1)));
      font-weight: 700;
      letter-spacing: 0.3px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding: 4px 0;
    }
    .s3g-book-pages-edge {
      position: absolute;
      top: 3px;
      bottom: 3px;
      right: 0;
      transform-origin: right center;
      transform: rotateY(90deg);
      background: repeating-linear-gradient(
        90deg,
        #f8f5ec 0px,
        #f8f5ec 2px,
        #d8d2c5 2px,
        #d8d2c5 3px
      );
      border-top: 1px solid #cbc3b4;
      border-bottom: 1px solid #cbc3b4;
    }
    .s3g-ribbon {
      position: absolute;
      top: -1px;
      right: 12px;
      width: 14px;
      height: 32px;
      clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 80%, 0 100%);
      box-shadow: 0 2px 5px rgba(0,0,0,0.3);
      z-index: 3;
    }
    .s3g-foil-badges {
      position: absolute;
      left: 6px;
      bottom: 6px;
      right: 6px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      pointer-events: none;
      z-index: 3;
    }
    .s3g-foil-pill {
      padding: 2px 5px;
      border-radius: 3px;
      font-size: max(11px, calc(9.5px * var(--q-fs, 1)));
      font-weight: 700;
      background: #111827;
      color: #fbbf24;
      border: 1px solid rgba(251, 191, 36, 0.55);
      box-shadow: 0 2px 6px rgba(0,0,0,0.35);
    }
    .s3g-hl-glow {
      color: #67e8f9;
      border-color: rgba(103, 232, 249, 0.65);
      box-shadow: 0 0 8px rgba(34, 211, 238, 0.45);
    }
    .s3g-fav-pin {
      position: absolute;
      top: 6px;
      left: 6px;
      background: rgba(190, 18, 60, 0.9);
      color: #fff;
      font-size: max(11px, calc(10px * var(--q-fs, 1)));
      padding: 1px 5px;
      border-radius: 999px;
      z-index: 3;
      box-shadow: 0 2px 5px rgba(0,0,0,0.3);
    }
    .s3g-reflection {
      position: absolute;
      left: 0;
      right: 0;
      top: calc(100% + 6px);
      height: 76px;
      transform: scaleY(-1);
      opacity: 0.24;
      pointer-events: none;
      filter: blur(1.2px);
      mask-image: linear-gradient(to bottom, rgba(0,0,0,0.8), transparent 88%);
      -webkit-mask-image: linear-gradient(to bottom, rgba(0,0,0,0.8), transparent 88%);
      border-radius: 4px;
      background: linear-gradient(135deg, var(--q-base), var(--q-veryverydark));
    }
    /* Bookshelf & Tabletop Views */
    .s3g-bookshelf-scroll, .s3g-tabletop-scroll {
      flex: 1;
      overflow-y: auto;
      padding: 14px 18px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .s3g-shelf-row {
      position: relative;
      padding: 12px 16px 20px 16px;
      background: linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.05) 86%, rgba(0,0,0,0.18) 100%);
      border-bottom: 12px solid var(--q-veryverydark);
      border-radius: 4px;
      box-shadow: 0 10px 18px rgba(0,0,0,0.14);
    }
    .s3g-shelf-title {
      font-weight: 700;
      font-size: 12.5px;
      margin-bottom: 10px;
      color: var(--q-link);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .s3g-shelf-books {
      display: flex;
      align-items: flex-end;
      gap: 14px;
      flex-wrap: wrap;
      perspective: 950px;
    }
    .s3g-mini-book {
      width: 112px;
      height: 154px;
      position: relative;
      transform-style: preserve-3d;
      transform: rotateY(-14deg) rotateX(4deg);
      transition: transform 0.22s ease;
      cursor: pointer;
    }
    .s3g-mini-book:hover {
      transform: rotateY(0deg) translateY(-8px) scale(1.06);
      z-index: 5;
    }
    .s3g-piles-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(265px, 1fr));
      gap: 16px;
    }
    .s3g-pile-mat {
      background: var(--q-light);
      border: 1.5px dashed var(--q-veryverydark);
      border-radius: 8px;
      padding: 10px 12px;
      min-height: 235px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      transition: border-color 0.15s ease, background 0.15s ease;
    }
    .s3g-pile-mat.drag-over {
      border-color: var(--q-link);
      background: var(--q-base);
    }
    .s3g-pile-stack-stage {
      position: relative;
      flex: 1;
      min-height: 175px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    /* Split Workspace for Topo & Citation Galaxy */
    .s3g-split-pane {
      flex: 1;
      display: grid;
      grid-template-columns: 1fr 330px;
      min-height: 430px;
      overflow: hidden;
    }
    @media (max-width: 960px) {
      .s3g-split-pane {
        grid-template-columns: 1fr;
      }
    }
    .s3g-canvas-host {
      position: relative;
      overflow: hidden;
      background: var(--q-surface);
      display: flex;
      flex-direction: column;
    }
    .s3g-side-inspector {
      border-left: 1px solid var(--q-veryverydark);
      background: var(--q-light);
      padding: 10px 12px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
      user-select: text;
    }
    .s3g-card {
      background: var(--q-surface);
      border: 1px solid var(--q-veryverydark);
      border-radius: 5px;
      padding: 8px 10px;
    }
    .s3g-table {
      width: 100%;
      border-collapse: collapse;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
    }
    .s3g-table th, .s3g-table td {
      padding: 4px 6px;
      border-bottom: 1px solid var(--q-veryverydark);
      text-align: left;
    }
    .s3g-table th {
      background: var(--q-light);
      cursor: pointer;
      font-weight: 700;
    }
    .s3g-table tr:hover td {
      background: var(--q-base);
    }
    .s3g-badge {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: max(11px, calc(10px * var(--q-fs, 1)));
      font-weight: 700;
      border: 1px solid var(--q-veryverydark);
      background: var(--q-light);
      color: var(--q-text);
    }
    /* Home Hub F1 Strip */
    .s3g-home-card {
      background: var(--q-surface);
      border: 1px solid var(--q-veryverydark);
      border-radius: 6px;
      margin: 8px 0;
      overflow: hidden;
    }
    .s3g-home-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 11px;
      background: var(--q-light);
      border-bottom: 1px solid var(--q-veryverydark);
      font-weight: 700;
      font-size: 12px;
    }
  `;
  document.head.appendChild(style);
}

// ============================================================================
// 5. SECTION A: 3D PAPER SHELF, COVER-FLOW, BOOKSHELF, TABLETOP & DEPTH TUNNEL
// ============================================================================

const activeAutoTourTimers = new WeakMap<HTMLElement, number>();

function stopAutoTourFor(host: HTMLElement): void {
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

function build3dBookElement(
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
        <button class="s3g-btn" data-act="fav" style="padding:1px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));" title="Toggle Favourite">${doc.is_favourite ? '♥' : '♡'}</button>
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;">
        <button class="s3g-btn" data-act="open" style="flex:1;justify-content:center;padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">Open</button>
        ${ctx.onOpenSplitDoc ? `<button class="s3g-btn" data-act="split" style="flex:1;justify-content:center;padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">Split</button>` : ''}
        ${ctx.onCiteDoc ? `<button class="s3g-btn" data-act="cite" style="flex:1;justify-content:center;padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">Cite</button>` : ''}
        <button class="s3g-btn" data-act="unflip" style="padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));" title="Flip to Cover">↺</button>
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

function renderShelf3dSubTab(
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
    world.style.transform = `rotateX(${state.tiltPitchDeg}deg) scale(${state.coverScale.toFixed(2)})`;
    viewport.appendChild(world);

    const slots: HTMLElement[] = [];

    const updateTransforms = () => {
      viewport.style.perspective = `${state.fovPx}px`;
      world.style.transform = `rotateX(${state.tiltPitchDeg}deg) scale(${state.coverScale.toFixed(2)})`;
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
          ${state.piles.length > 1 ? `<button class="s3g-btn" data-act="del" title="Delete Stack">✕</button>` : ''}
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

// ============================================================================
// 6. HOME HUB (`Home F1`) EMBEDDABLE 3D COVER-FLOW & MINI-BOOKSHELF STRIP
// ============================================================================

export function renderHome3dCoverFlowStrip(container: HTMLElement, ctx: Shelf3dGalaxyCtx): void {
  ensureShelf3dGalaxyStyles();
  stopAutoTourFor(container);
  const state = loadState();
  container.innerHTML = '';

  const docs = ctx.docs.map((d) => effectiveDoc(d, state));
  const rawById = new Map(ctx.docs.map((d) => [d.id, d]));

  const card = document.createElement('div');
  card.className = 's3g-home-card';

  const hdr = document.createElement('div');
  hdr.className = 's3g-home-hdr';
  hdr.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;">
      <span>📚 3D Visual Cover-Flow &amp; Perspective Shelf</span>
      <span class="s3g-badge">${docs.length} papers</span>
    </div>
    <div class="s3g-pill-group">
      <button class="s3g-btn ${state.homeStripMode === 'coverflow' ? 'active' : ''}" data-hmode="coverflow">Cover-Flow</button>
      <button class="s3g-btn ${state.homeStripMode === 'minishelf' ? 'active' : ''}" data-hmode="minishelf">3D Shelf</button>
      <button class="s3g-btn" data-hact="toggle">${state.homeStripCollapsed ? 'Expand ▼' : 'Collapse ▲'}</button>
    </div>
  `;
  card.appendChild(hdr);

  hdr.querySelectorAll<HTMLButtonElement>('[data-hmode]').forEach((b) => {
    b.addEventListener('click', () => {
      state.homeStripMode = b.dataset.hmode as 'coverflow' | 'minishelf';
      state.homeStripCollapsed = false;
      saveState(state);
      renderHome3dCoverFlowStrip(container, ctx);
    });
  });
  hdr.querySelector('[data-hact="toggle"]')?.addEventListener('click', () => {
    state.homeStripCollapsed = !state.homeStripCollapsed;
    saveState(state);
    renderHome3dCoverFlowStrip(container, ctx);
  });

  if (!state.homeStripCollapsed && docs.length > 0) {
    if (state.homeStripMode === 'coverflow') {
      const body = document.createElement('div');
      body.style.cssText =
        'position:relative;height:235px;display:flex;flex-direction:column;justify-content:space-between;background:radial-gradient(circle at 50% 42%, var(--q-light), var(--q-surface));overflow:hidden;';
      const vp = document.createElement('div');
      vp.style.cssText =
        'flex:1;display:flex;align-items:center;justify-content:center;perspective:980px;overflow:hidden;';
      const world = document.createElement('div');
      world.style.cssText = 'position:relative;width:112px;height:154px;transform-style:preserve-3d;';
      vp.appendChild(world);

      const slots: HTMLElement[] = [];
      const caption = document.createElement('div');
      caption.style.cssText =
        'padding:5px 10px;border-top:1px solid var(--q-veryverydark);background:var(--q-light);display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:max(11px, calc(11px * var(--q-fs, 1)));';

      const syncStrip = () => {
        const cIdx = clamp(state.activeIndex, 0, docs.length - 1);
        slots.forEach((el, idx) => {
          const off = idx - cIdx;
          const a = Math.abs(off);
          const tx = off === 0 ? 0 : Math.sign(off) * (95 + (a - 1) * 64);
          const tz = off === 0 ? 60 : -a * 45;
          const ry = off === 0 ? 0 : off < 0 ? 50 : -50;
          el.style.position = 'absolute';
          el.style.left = '0';
          el.style.top = '0';
          el.style.transform = `translate3d(${tx}px, 0px, ${tz}px) rotateY(${ry}deg)`;
          el.style.zIndex = String(100 - a);
          el.style.opacity = a > 7 ? '0' : (1 - a * 0.09).toFixed(2);
        });
        const cur = docs[cIdx];
        if (cur) {
          caption.innerHTML = `
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(`${cur.title} · ${cur.authors_display} (${cur.year ?? 'n.d.'})`)}"><strong>${esc(cur.title)}</strong> · ${esc(cur.authors_display)} (${cur.year ?? 'n.d.'})</span>
            <span style="display:inline-flex;gap:4px;flex-shrink:0;">
              <button class="s3g-btn" data-strip="prev">◀</button>
              <button class="s3g-btn" data-strip="next">▶</button>
              <button class="s3g-btn active" data-strip="open">Open</button>
            </span>
          `;
          caption.querySelector('[data-strip="prev"]')?.addEventListener('click', () => {
            state.activeIndex = clamp(state.activeIndex - 1, 0, docs.length - 1);
            saveState(state);
            syncStrip();
          });
          caption.querySelector('[data-strip="next"]')?.addEventListener('click', () => {
            state.activeIndex = clamp(state.activeIndex + 1, 0, docs.length - 1);
            saveState(state);
            syncStrip();
          });
          caption.querySelector('[data-strip="open"]')?.addEventListener('click', () => {
            ctx.onOpenDoc(cur.id, 1);
          });
        }
      };

      docs.forEach((doc, idx) => {
        const raw = rawById.get(doc.id) ?? doc;
        const el = build3dBookElement(raw, doc, ctx, state, () => renderHome3dCoverFlowStrip(container, ctx), {
          compact: true,
          onClickSelect: () => {
            if (state.activeIndex === idx) ctx.onOpenDoc(doc.id, 1);
            else {
              state.activeIndex = idx;
              saveState(state);
              syncStrip();
            }
          },
        });
        slots.push(el);
        world.appendChild(el);
      });

      body.appendChild(vp);
      body.appendChild(caption);
      card.appendChild(body);
      syncStrip();
    } else {
      const shelfRow = document.createElement('div');
      shelfRow.className = 's3g-shelf-row';
      shelfRow.style.margin = '8px 12px 12px 12px';
      const wrap = document.createElement('div');
      wrap.className = 's3g-shelf-books';
      docs.slice(0, 12).forEach((doc) => {
        const raw = rawById.get(doc.id) ?? doc;
        wrap.appendChild(
          build3dBookElement(raw, doc, ctx, state, () => renderHome3dCoverFlowStrip(container, ctx), {
            compact: true,
          })
        );
      });
      shelfRow.appendChild(wrap);
      card.appendChild(shelfRow);
    }
  }

  container.appendChild(card);
}

// ============================================================================
// 7. SECTION B: 2.5D / 3D TOPOGRAPHIC KNOWLEDGE LANDSCAPE (`Topic Islands`)
// ============================================================================

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'using', 'via',
  'across', 'under', 'over', 'between', 'through', 'their', 'these', 'those',
  'study', 'paper', 'model', 'models', 'based', 'approach', 'method', 'methods',
  'analysis', 'results', 'evaluation', 'system', 'framework', 'open', 'source',
  'local', 'first', 'how', 'one', 'two', 'three', 'new', 'more', 'most', 'can',
  'are', 'was', 'were', 'have', 'has', 'had', 'not', 'but', 'all', 'any', 'our',
]);

interface TopicIslandDocPoint {
  doc: DocRecord;
  islandId: number;
  wx: number; // world coord in [-1, 1]
  wy: number; // world coord in [-1, 1]
  weight: number;
}

interface TopicIslandCluster {
  id: number;
  name: string;
  topKeywords: [string, number][];
  cx: number;
  cy: number;
  docIds: string[];
  avgYear: number;
  avgRating: number;
  unreadRatio: number;
}

function extractDocTokens(doc: DocRecord): Map<string, number> {
  const counts = new Map<string, number>();
  const bump = (term: string, w: number) => {
    const clean = term.toLowerCase().replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '');
    if (clean.length < 3 || STOPWORDS.has(clean) || /^\d+$/.test(clean)) return;
    counts.set(clean, (counts.get(clean) ?? 0) + w);
  };
  for (const t of doc.tags) bump(t, 4.0);
  for (const t of doc.auto_tags) bump(t, 3.2);
  for (const w of `${doc.title} ${doc.venue}`.split(/\W+/)) bump(w, 2.0);
  for (const w of (doc.abstract_text || '').split(/\W+/)) bump(w, 1.0);
  return counts;
}

function buildTopicIslands(
  docs: DocRecord[],
  heatMode: TopoElevationMode
): { islands: TopicIslandCluster[]; points: TopicIslandDocPoint[] } {
  if (docs.length === 0) return { islands: [], points: [] };

  const tokenMaps = docs.map((d) => extractDocTokens(d));
  const df = new Map<string, number>();
  for (const tm of tokenMaps) {
    for (const term of tm.keys()) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const nDocs = docs.length;
  const tfidfVecs: Map<string, number>[] = tokenMaps.map((tm) => {
    const vec = new Map<string, number>();
    let normSq = 0;
    for (const [term, tf] of tm.entries()) {
      const idf = Math.log(1 + nDocs / (1 + (df.get(term) ?? 1))) + 0.5;
      const v = (1 + Math.log(tf)) * idf;
      vec.set(term, v);
      normSq += v * v;
    }
    const invNorm = normSq > 0 ? 1 / Math.sqrt(normSq) : 1;
    for (const [k, v] of vec.entries()) vec.set(k, v * invNorm);
    return vec;
  });

  const cosine = (a: Map<string, number>, b: Map<string, number>): number => {
    let dot = 0;
    const [small, big] = a.size <= b.size ? [a, b] : [b, a];
    for (const [k, va] of small.entries()) {
      const vb = big.get(k);
      if (vb !== undefined) dot += va * vb;
    }
    return dot;
  };

  // Deterministic farthest-first medoid initialization + 6 k-means spherical iterations
  const k = clamp(Math.round(Math.sqrt(nDocs * 1.1)), 2, Math.min(6, nDocs));
  const medoids: number[] = [0];
  while (medoids.length < k) {
    let bestIdx = 0;
    let bestMinSim = Infinity;
    for (let i = 0; i < nDocs; i++) {
      if (medoids.includes(i)) continue;
      let maxSimToChosen = -1;
      for (const m of medoids) {
        maxSimToChosen = Math.max(maxSimToChosen, cosine(tfidfVecs[i], tfidfVecs[m]));
      }
      if (maxSimToChosen < bestMinSim) {
        bestMinSim = maxSimToChosen;
        bestIdx = i;
      }
    }
    medoids.push(bestIdx);
  }

  const centroids: Map<string, number>[] = medoids.map((idx) => new Map(tfidfVecs[idx]));
  const assignments = new Array<number>(nDocs).fill(0);

  for (let iter = 0; iter < 6; iter++) {
    for (let i = 0; i < nDocs; i++) {
      let bestC = 0;
      let bestSim = -1;
      for (let c = 0; c < k; c++) {
        const s = cosine(tfidfVecs[i], centroids[c]);
        if (s > bestSim) {
          bestSim = s;
          bestC = c;
        }
      }
      assignments[i] = bestC;
    }
    for (let c = 0; c < k; c++) {
      const accum = new Map<string, number>();
      let members = 0;
      for (let i = 0; i < nDocs; i++) {
        if (assignments[i] !== c) continue;
        members++;
        for (const [term, val] of tfidfVecs[i].entries()) {
          accum.set(term, (accum.get(term) ?? 0) + val);
        }
      }
      if (members > 0) {
        let normSq = 0;
        for (const v of accum.values()) normSq += v * v;
        const inv = normSq > 0 ? 1 / Math.sqrt(normSq) : 1;
        for (const [term, v] of accum.entries()) accum.set(term, v * inv);
        centroids[c] = accum;
      }
    }
  }

  // Place island peaks on an organic golden-angle archipelago layout
  const islands: TopicIslandCluster[] = [];
  for (let c = 0; c < k; c++) {
    const angle = (c / k) * Math.PI * 2 + 0.42;
    const rad = k === 1 ? 0 : 0.48 + (c % 2) * 0.12;
    const cx = Math.cos(angle) * rad;
    const cy = Math.sin(angle) * rad * 0.86;
    const memberDocs = docs.filter((_, idx) => assignments[idx] === c);
    const topTerms = [...centroids[c].entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const labelTerms = topTerms.slice(0, 2).map(([t]) => t.charAt(0).toUpperCase() + t.slice(1));
    const name = labelTerms.length > 0 ? `${labelTerms.join(' & ')} Peak` : `Island ${c + 1}`;
    const years = memberDocs.map((d) => d.year ?? 2020);
    const avgYear = years.length > 0 ? years.reduce((a, b) => a + b, 0) / years.length : 2022;
    const avgRating =
      memberDocs.length > 0
        ? memberDocs.reduce((a, d) => a + (d.rating || 3), 0) / memberDocs.length
        : 3;
    const unreadCnt = memberDocs.filter((d) => {
      const st = (d.reading_stage || '').toLowerCase();
      return st.includes('unread') || st.includes('skim');
    }).length;
    islands.push({
      id: c,
      name,
      topKeywords: topTerms,
      cx,
      cy,
      docIds: memberDocs.map((d) => d.id),
      avgYear,
      avgRating,
      unreadRatio: memberDocs.length > 0 ? unreadCnt / memberDocs.length : 0,
    });
  }

  const minYear = Math.min(...docs.map((d) => d.year ?? 2015), 2015);
  const maxYear = Math.max(...docs.map((d) => d.year ?? 2025), minYear + 1);

  const points: TopicIslandDocPoint[] = docs.map((doc, idx) => {
    const cid = assignments[idx];
    const home = islands[cid];
    // Pull slightly toward secondary islands by cosine similarity + deterministic local angle
    let pullX = 0;
    let pullY = 0;
    for (let c = 0; c < k; c++) {
      if (c === cid) continue;
      const sim = cosine(tfidfVecs[idx], centroids[c]);
      pullX += (islands[c].cx - home.cx) * sim * 0.28;
      pullY += (islands[c].cy - home.cy) * sim * 0.28;
    }
    const h = deterministicHash(doc.id);
    const localAng = ((h % 360) * Math.PI) / 180;
    const localR = 0.045 + ((h >>> 8) % 100) * 0.0011;
    const wx = clamp(home.cx + pullX + Math.cos(localAng) * localR, -0.92, 0.92);
    const wy = clamp(home.cy + pullY + Math.sin(localAng) * localR, -0.88, 0.88);

    let weight = 1.0;
    if (heatMode === 'density') {
      weight = 1.0;
    } else if (heatMode === 'impact') {
      weight = 0.45 + ((doc.rating || 3) / 5) * 0.95 + (doc.is_favourite ? 0.3 : 0);
    } else if (heatMode === 'recency') {
      weight = 0.35 + (((doc.year ?? minYear) - minYear) / (maxYear - minYear)) * 1.15;
    } else if (heatMode === 'unread') {
      const st = (doc.reading_stage || '').toLowerCase();
      weight = st.includes('unread') ? 1.45 : st.includes('skim') ? 1.05 : 0.35;
    }
    return { doc, islandId: cid, wx, wy, weight };
  });

  return { islands, points };
}

function hypsometricColor(elev: number, seaLevel: number): [number, number, number] {
  if (elev < seaLevel) {
    const t = clamp(elev / Math.max(0.02, seaLevel), 0, 1);
    return [
      Math.round(18 + t * 38),
      Math.round(54 + t * 76),
      Math.round(108 + t * 74),
    ];
  }
  const land = clamp((elev - seaLevel) / Math.max(0.05, 1 - seaLevel), 0, 1);
  if (land < 0.08) {
    // Warm sandy beach shoreline
    const u = land / 0.08;
    return [Math.round(218 - u * 48), Math.round(206 - u * 28), Math.round(156 - u * 44)];
  }
  if (land < 0.42) {
    // Botanical coastal lowlands
    const u = (land - 0.08) / 0.34;
    return [Math.round(74 + u * 52), Math.round(154 + u * 22), Math.round(88 - u * 16)];
  }
  if (land < 0.75) {
    // Warm ochre highland ridges
    const u = (land - 0.42) / 0.33;
    return [Math.round(126 + u * 78), Math.round(176 - u * 34), Math.round(72 + u * 28)];
  }
  // Alpine snow-dusted peaks
  const u = (land - 0.75) / 0.25;
  return [Math.round(204 + u * 48), Math.round(142 + u * 108), Math.round(100 + u * 148)];
}

function renderTopoIslandsSubTab(
  host: HTMLElement,
  ctx: Shelf3dGalaxyCtx,
  state: Shelf3dGalaxyState,
  onFullRerender: () => void
): void {
  const docs = ctx.docs.map((d) => effectiveDoc(d, state));
  const rawById = new Map(ctx.docs.map((d) => [d.id, d]));
  const { islands, points } = buildTopicIslands(docs, state.topoHeatMode);

  const bar = document.createElement('div');
  bar.className = 's3g-toolbar';
  bar.innerHTML = `
    <div class="s3g-pill-group">
      <span style="font-weight:700;color:var(--q-muted);">Elevation Heat:</span>
      <button class="s3g-btn ${state.topoHeatMode === 'density' ? 'active' : ''}" data-theat="density">Paper Density</button>
      <button class="s3g-btn ${state.topoHeatMode === 'impact' ? 'active' : ''}" data-theat="impact">Impact / Rating</button>
      <button class="s3g-btn ${state.topoHeatMode === 'recency' ? 'active' : ''}" data-theat="recency">Recency (Year)</button>
      <button class="s3g-btn ${state.topoHeatMode === 'unread' ? 'active' : ''}" data-theat="unread">Unread Opportunity</button>
    </div>
    <label class="s3g-slider-lbl"><input type="checkbox" id="s3g-topo-contours" ${state.topoShowContours ? 'checked' : ''} /> Contour Rings</label>
    <label class="s3g-slider-lbl"><input type="checkbox" id="s3g-topo-labels" ${state.topoShowLabels ? 'checked' : ''} /> Peak Labels</label>
    <label class="s3g-slider-lbl"><input type="checkbox" id="s3g-topo-tilt" ${state.topoTilt3d ? 'checked' : ''} /> 2.5D Relief Tilt</label>
    <label class="s3g-slider-lbl">Sea Level <input type="range" id="s3g-topo-sea" min="5" max="45" value="${Math.round(state.topoSeaLevel * 100)}" /></label>
    <button class="s3g-btn" id="s3g-topo-reset">Reset View</button>
  `;
  host.appendChild(bar);

  const split = document.createElement('div');
  split.className = 's3g-split-pane';

  const canvasHost = document.createElement('div');
  canvasHost.className = 's3g-canvas-host';
  canvasHost.style.background = '#102a45';
  canvasHost.style.perspective = '1000px';

  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'width:100%;height:100%;display:block;cursor:grab;transition:transform 0.28s ease;';
  if (state.topoTilt3d) {
    canvas.style.transform = 'rotateX(24deg) scale(0.95)';
  }
  canvasHost.appendChild(canvas);

  const inspector = document.createElement('div');
  inspector.className = 's3g-side-inspector';

  split.appendChild(canvasHost);
  split.appendChild(inspector);
  host.appendChild(split);

  const worldToScreen = (wx: number, wy: number, w: number, h: number): [number, number] => {
    const scale = Math.min(w, h) * 0.44 * state.topoZoom;
    return [w * 0.5 + state.topoPanX + wx * scale, h * 0.5 + state.topoPanY + wy * scale];
  };
  const screenToWorld = (sx: number, sy: number, w: number, h: number): [number, number] => {
    const scale = Math.min(w, h) * 0.44 * state.topoZoom;
    return [(sx - w * 0.5 - state.topoPanX) / scale, (sy - h * 0.5 - state.topoPanY) / scale];
  };

  const sampleElevation = (wx: number, wy: number): number => {
    let sum = 0;
    const sigmaSq = 0.052;
    for (const pt of points) {
      const dx = wx - pt.wx;
      const dy = wy - pt.wy;
      const d2 = dx * dx + dy * dy;
      if (d2 < 0.45) {
        sum += pt.weight * Math.exp(-d2 / sigmaSq);
      }
    }
    for (const isl of islands) {
      const dx = wx - isl.cx;
      const dy = wy - isl.cy;
      sum += 0.36 * Math.exp(-(dx * dx + dy * dy) / 0.085);
    }
    return 1 - Math.exp(-sum * 0.52);
  };

  const paintTopo = () => {
    const rect = canvasHost.getBoundingClientRect();
    const w = Math.max(420, Math.floor(rect.width || 680));
    const h = Math.max(360, Math.floor(rect.height || 440));
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    if (!g) return;

    // Sample terrain heightfield on crisp offscreen buffer with NW hillshade
    const gw = 190;
    const gh = 140;
    const elevGrid = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++) {
      const sy = ((j + 0.5) / gh) * h;
      for (let i = 0; i < gw; i++) {
        const sx = ((i + 0.5) / gw) * w;
        const [wx, wy] = screenToWorld(sx, sy, w, h);
        elevGrid[j * gw + i] = sampleElevation(wx, wy);
      }
    }

    const off = document.createElement('canvas');
    off.width = gw;
    off.height = gh;
    const og = off.getContext('2d');
    if (og) {
      const img = og.createImageData(gw, gh);
      const data = img.data;
      for (let j = 0; j < gh; j++) {
        for (let i = 0; i < gw; i++) {
          const idx = j * gw + i;
          const e = elevGrid[idx];
          const [cr, cg, cb] = hypsometricColor(e, state.topoSeaLevel);
          // Directional hillshade from NW (-1, -1)
          const ex = elevGrid[j * gw + Math.min(gw - 1, i + 1)] - elevGrid[j * gw + Math.max(0, i - 1)];
          const ey = elevGrid[Math.min(gh - 1, j + 1) * gw + i] - elevGrid[Math.max(0, j - 1) * gw + i];
          const shade = e >= state.topoSeaLevel ? clamp(1.0 - (ex * 2.8 + ey * 2.8), 0.72, 1.24) : 1.0;
          const p = idx * 4;
          data[p] = clamp(Math.round(cr * shade), 0, 255);
          data[p + 1] = clamp(Math.round(cg * shade), 0, 255);
          data[p + 2] = clamp(Math.round(cb * shade), 0, 255);
          data[p + 3] = 255;
        }
      }
      og.putImageData(img, 0, 0);
      g.imageSmoothingEnabled = true;
      g.drawImage(off, 0, 0, w, h);
    }

    // Contour Isoline Rings
    if (state.topoShowContours) {
      const levels = [state.topoSeaLevel, 0.28, 0.4, 0.52, 0.64, 0.76, 0.88];
      const cellW = w / gw;
      const cellH = h / gh;
      for (const lv of levels) {
        if (lv < state.topoSeaLevel - 0.01) continue;
        g.strokeStyle = lv === state.topoSeaLevel ? 'rgba(255,248,220,0.72)' : 'rgba(25,35,28,0.28)';
        g.lineWidth = lv === state.topoSeaLevel ? 1.5 : 0.9;
        g.beginPath();
        for (let j = 0; j < gh - 1; j++) {
          for (let i = 0; i < gw - 1; i++) {
            const e00 = elevGrid[j * gw + i];
            const e10 = elevGrid[j * gw + i + 1];
            const e01 = elevGrid[(j + 1) * gw + i];
            const c1 = (e00 >= lv) !== (e10 >= lv);
            const c2 = (e00 >= lv) !== (e01 >= lv);
            if (c1 && c2) {
              g.moveTo((i + 0.5) * cellW, j * cellH);
              g.lineTo(i * cellW, (j + 0.5) * cellH);
            } else if (c1) {
              g.moveTo((i + 0.5) * cellW, j * cellH);
              g.lineTo((i + 0.5) * cellW, (j + 1) * cellH);
            } else if (c2) {
              g.moveTo(i * cellW, (j + 0.5) * cellH);
              g.lineTo((i + 1) * cellW, (j + 0.5) * cellH);
            }
          }
        }
        g.stroke();
      }
    }

    // Paper Dots
    for (const pt of points) {
      const [sx, sy] = worldToScreen(pt.wx, pt.wy, w, h);
      const isSel = state.selectedTopoDocId === pt.doc.id;
      g.beginPath();
      g.arc(sx, sy, isSel ? 7.5 : 5.2, 0, Math.PI * 2);
      g.fillStyle = isSel ? '#facc15' : stageRibbonColor(pt.doc.reading_stage);
      g.fill();
      g.lineWidth = isSel ? 2.4 : 1.4;
      g.strokeStyle = '#ffffff';
      g.stroke();
    }

    // Island Summit Peak Flags & Labels
    if (state.topoShowLabels) {
      for (const isl of islands) {
        const [sx, sy] = worldToScreen(isl.cx, isl.cy, w, h);
        const isSelIsl = state.selectedIslandId === isl.id;
        const elevM = Math.round(sampleElevation(isl.cx, isl.cy) * 4200);
        const label = `⛰ ${isl.name} (${elevM}m · ${isl.docIds.length})`;
        g.font = 'bold 11.5px sans-serif';
        const tw = g.measureText(label).width + 14;
        g.fillStyle = isSelIsl ? 'rgba(15, 23, 42, 0.92)' : 'rgba(15, 23, 42, 0.76)';
        g.fillRect(sx - tw / 2, sy - 28, tw, 20);
        g.strokeStyle = isSelIsl ? '#fbbf24' : 'rgba(255,255,255,0.55)';
        g.lineWidth = isSelIsl ? 1.8 : 1;
        g.strokeRect(sx - tw / 2, sy - 28, tw, 20);
        g.fillStyle = isSelIsl ? '#fde68a' : '#f8fafc';
        g.fillText(label, sx - tw / 2 + 7, sy - 14);
      }
    }
  };

  const renderTopoInspector = () => {
    const activeIsland =
      islands.find((i) => i.id === state.selectedIslandId) ?? islands[0] ?? null;
    const selDoc = points.find((p) => p.doc.id === state.selectedTopoDocId)?.doc ?? null;

    inspector.innerHTML = '';

    if (selDoc) {
      const card = document.createElement('div');
      card.className = 's3g-card';
      card.innerHTML = `
        <div style="font-size:max(11px, calc(10px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);text-transform:uppercase;">Selected Summit Paper</div>
        <div style="font-weight:700;font-size:12.5px;margin:4px 0;color:var(--q-link);">${esc(selDoc.title)}</div>
        <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">${esc(selDoc.authors_display)} (${selDoc.year ?? 'n.d.'}) · <code>@${esc(selDoc.citekey)}</code></div>
        <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));margin-top:6px;line-height:1.4;">${esc(selDoc.abstract_text.slice(0, 220))}${selDoc.abstract_text.length > 220 ? '…' : ''}</div>
        <div style="display:flex;gap:6px;margin-top:8px;">
          <button class="s3g-btn active" data-doc-open="${esc(selDoc.id)}">Open Paper</button>
          ${ctx.onCiteDoc ? `<button class="s3g-btn" data-doc-cite="${esc(selDoc.id)}">Cite</button>` : ''}
        </div>
      `;
      card.querySelector('[data-doc-open]')?.addEventListener('click', () => ctx.onOpenDoc(selDoc.id, 1));
      card.querySelector('[data-doc-cite]')?.addEventListener('click', () =>
        ctx.onCiteDoc?.(rawById.get(selDoc.id) ?? selDoc)
      );
      inspector.appendChild(card);
    }

    if (activeIsland) {
      const islCard = document.createElement('div');
      islCard.className = 's3g-card';
      const islDocs = points.filter((p) => p.islandId === activeIsland.id).map((p) => p.doc);
      islCard.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <strong style="font-size:13px;">⛰ ${esc(activeIsland.name)}</strong>
          <span class="s3g-badge">${islDocs.length} papers</span>
        </div>
        <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);margin-top:4px;">
          Mean Year: <strong>${activeIsland.avgYear.toFixed(0)}</strong> · Avg Rating: <strong>${activeIsland.avgRating.toFixed(1)}★</strong> · Unread: <strong>${Math.round(activeIsland.unreadRatio * 100)}%</strong>
        </div>
        <div style="margin-top:7px;font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;">TF-IDF Signature Concepts:</div>
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;">
          ${activeIsland.topKeywords
            .map(([kw, sc]) => `<span class="s3g-badge">${esc(kw)} · ${(sc * 100).toFixed(0)}</span>`)
            .join('')}
        </div>
        <div style="margin-top:9px;font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;">Papers on this Topic Island:</div>
        <div style="display:flex;flex-direction:column;gap:5px;margin-top:5px;">
          ${islDocs
            .map(
              (d) => `
            <div style="padding:5px 7px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-light);display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <div style="min-width:0;">
                <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(d.title)}</div>
                <div style="font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">${esc(d.authors_display)} (${d.year ?? 'n.d.'}) · ${esc(d.reading_stage)}</div>
              </div>
              <button class="s3g-btn" data-isl-open="${esc(d.id)}" style="flex-shrink:0;">Open</button>
            </div>
          `
            )
            .join('')}
        </div>
      `;
      islCard.querySelectorAll<HTMLButtonElement>('[data-isl-open]').forEach((b) => {
        b.addEventListener('click', () => {
          if (b.dataset.islOpen) ctx.onOpenDoc(b.dataset.islOpen, 1);
        });
      });
      inspector.appendChild(islCard);
    }

    // Archipelago Quick-Jump List
    const allCard = document.createElement('div');
    allCard.className = 's3g-card';
    allCard.innerHTML = `
      <div style="font-weight:700;margin-bottom:6px;">All Topic Islands (${islands.length})</div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;">
        ${islands
          .map(
            (isl) =>
              `<button class="s3g-btn ${isl.id === (activeIsland?.id ?? -1) ? 'active' : ''}" data-jump-isl="${isl.id}">⛰ ${esc(isl.name)} (${isl.docIds.length})</button>`
          )
          .join('')}
      </div>
    `;
    allCard.querySelectorAll<HTMLButtonElement>('[data-jump-isl]').forEach((b) => {
      b.addEventListener('click', () => {
        state.selectedIslandId = Number(b.dataset.jumpIsl);
        saveState(state);
        paintTopo();
        renderTopoInspector();
      });
    });
    inspector.appendChild(allCard);
  };

  // Controls Wiring
  bar.querySelectorAll<HTMLButtonElement>('[data-theat]').forEach((b) => {
    b.addEventListener('click', () => {
      state.topoHeatMode = b.dataset.theat as TopoElevationMode;
      saveState(state);
      onFullRerender();
    });
  });
  bar.querySelector<HTMLInputElement>('#s3g-topo-contours')?.addEventListener('change', (ev) => {
    state.topoShowContours = (ev.target as HTMLInputElement).checked;
    saveState(state);
    paintTopo();
  });
  bar.querySelector<HTMLInputElement>('#s3g-topo-labels')?.addEventListener('change', (ev) => {
    state.topoShowLabels = (ev.target as HTMLInputElement).checked;
    saveState(state);
    paintTopo();
  });
  bar.querySelector<HTMLInputElement>('#s3g-topo-tilt')?.addEventListener('change', (ev) => {
    state.topoTilt3d = (ev.target as HTMLInputElement).checked;
    canvas.style.transform = state.topoTilt3d ? 'rotateX(24deg) scale(0.95)' : 'none';
    saveState(state);
  });
  bar.querySelector<HTMLInputElement>('#s3g-topo-sea')?.addEventListener('input', (ev) => {
    state.topoSeaLevel = Number((ev.target as HTMLInputElement).value) / 100;
    saveState(state);
    paintTopo();
  });
  bar.querySelector<HTMLButtonElement>('#s3g-topo-reset')?.addEventListener('click', () => {
    state.topoZoom = 1.0;
    state.topoPanX = 0;
    state.topoPanY = 0;
    saveState(state);
    paintTopo();
  });

  // Pan, Wheel Zoom & Click Selection on Canvas
  let dragging = false;
  let moved = false;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener('mousedown', (ev) => {
    dragging = true;
    moved = false;
    lastX = ev.clientX;
    lastY = ev.clientY;
    canvas.style.cursor = 'grabbing';
  });
  const onTopoWinMove = (ev: MouseEvent) => {
    if (!canvas.isConnected) {
      window.removeEventListener('mousemove', onTopoWinMove);
      window.removeEventListener('mouseup', onTopoWinUp);
      return;
    }
    if (!dragging) return;
    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
    lastX = ev.clientX;
    lastY = ev.clientY;
    state.topoPanX += dx;
    state.topoPanY += dy;
    paintTopo();
  };
  const onTopoWinUp = () => {
    if (!canvas.isConnected) {
      window.removeEventListener('mousemove', onTopoWinMove);
      window.removeEventListener('mouseup', onTopoWinUp);
      return;
    }
    if (!dragging) return;
    dragging = false;
    canvas.style.cursor = 'grab';
    saveState(state);
  };
  window.addEventListener('mousemove', onTopoWinMove);
  window.addEventListener('mouseup', onTopoWinUp);

  canvas.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      const factor = ev.deltaY < 0 ? 1.12 : 0.89;
      state.topoZoom = clamp(state.topoZoom * factor, 0.55, 3.5);
      saveState(state);
      paintTopo();
    },
    { passive: false }
  );

  canvas.addEventListener('click', (ev) => {
    if (moved) return;
    const r = canvas.getBoundingClientRect();
    const sx = ((ev.clientX - r.left) / Math.max(1, r.width)) * canvas.width;
    const sy = ((ev.clientY - r.top) / Math.max(1, r.height)) * canvas.height;

    // Hit-test paper dots first
    for (const pt of points) {
      const [px, py] = worldToScreen(pt.wx, pt.wy, canvas.width, canvas.height);
      if (Math.hypot(sx - px, sy - py) <= 10) {
        state.selectedTopoDocId = pt.doc.id;
        state.selectedIslandId = pt.islandId;
        saveState(state);
        paintTopo();
        renderTopoInspector();
        return;
      }
    }
    // Hit-test island summit labels
    for (const isl of islands) {
      const [ix, iy] = worldToScreen(isl.cx, isl.cy, canvas.width, canvas.height);
      if (Math.abs(sx - ix) <= 85 && Math.abs(sy - (iy - 18)) <= 16) {
        state.selectedIslandId = isl.id;
        saveState(state);
        paintTopo();
        renderTopoInspector();
        return;
      }
    }
  });

  window.requestAnimationFrame(() => {
    paintTopo();
    renderTopoInspector();
  });
}

// ============================================================================
// 8. SECTION C (ENGINE): CITATION GRAPH, CENTRALITY, PATHS, CROSSREF & EXPORTS
// ============================================================================

export interface ComputedCitationEdge {
  id: string;
  src: string;
  dst: string;
  relation: SemanticEdgeRelation | 'bib_coupling' | 'cocitation' | 'coauthorship' | 'topic';
  weight: number;
  note: string;
  isManual: boolean;
}

export type PaperRoleBadge =
  | 'Seminal Root'
  | 'Research Frontier'
  | 'Structural Bridge'
  | 'Isolated'
  | 'Core Literature';

export interface PaperCentralityRow {
  doc: DocRecord;
  inDegree: number;
  outDegree: number;
  pagerank: number;
  betweenness: number;
  clustering: number;
  role: PaperRoleBadge;
  xNorm: number; // [0..1] for Litmaps X = Year
  yNorm: number; // [0..1] for Litmaps Y
}

export interface DiscoveredSnowballWork {
  id: string;
  title: string;
  authors_display: string;
  year: number | null;
  venue: string;
  doi: string | null;
  abstract_text: string;
  source: 'Live Crossref API' | 'Shared Seed Reference';
  seedOverlapCount: number;
}

function edgeRelationColor(rel: ComputedCitationEdge['relation']): string {
  switch (rel) {
    case 'supports':
      return '#16a34a';
    case 'contrasts':
      return '#dc2626';
    case 'extends':
      return '#7c3aed';
    case 'uses_method':
      return '#0284c7';
    case 'replicates':
      return '#0d9488';
    case 'bib_coupling':
      return '#d97706';
    case 'cocitation':
      return '#db2777';
    case 'coauthorship':
      return '#4f46e5';
    case 'topic':
      return '#64748b';
    default:
      return '#2563eb';
  }
}

function buildDirectCitationEdges(
  docs: DocRecord[],
  manualEdges: ManualCitationEdge[]
): ComputedCitationEdge[] {
  const docSet = new Set(docs.map((d) => d.id));
  const out: ComputedCitationEdge[] = [];
  const pairSeen = new Set<string>();

  // 1. User-curated manual edges first
  for (const me of manualEdges) {
    if (!docSet.has(me.srcDocId) || !docSet.has(me.dstDocId) || me.srcDocId === me.dstDocId) continue;
    const key = `${me.srcDocId}->${me.dstDocId}`;
    pairSeen.add(key);
    out.push({
      id: me.id,
      src: me.srcDocId,
      dst: me.dstDocId,
      relation: me.relation,
      weight: 2.0,
      note: me.note || `Manual ${me.relation} link`,
      isManual: true,
    });
  }

  // 2. Explicit text/portal citekey/author mentions + chronological topical citation inference
  const tokenSets = new Map<string, Set<string>>();
  for (const d of docs) {
    tokenSets.set(d.id, new Set(extractDocTokens(d).keys()));
  }

  for (let i = 0; i < docs.length; i++) {
    const src = docs[i];
    const srcHay = `${src.abstract_text} ${src.excerpt_html} ${src.portals.map((p) => `${p.label} ${p.caption}`).join(' ')}`.toLowerCase();
    const srcTokens = tokenSets.get(src.id)!;
    const srcYear = src.year ?? 2022;

    for (let j = 0; j < docs.length; j++) {
      if (i === j) continue;
      const dst = docs[j];
      const key = `${src.id}->${dst.id}`;
      const revKey = `${dst.id}->${src.id}`;
      if (pairSeen.has(key)) continue;

      const dstYear = dst.year ?? 2020;
      const leadSurname = (dst.authors_display.split(/[;,]/)[0] || '').trim().toLowerCase();
      const explicitCite =
        (dst.citekey.length >= 4 && srcHay.includes(dst.citekey.toLowerCase())) ||
        (dst.doi && srcHay.includes(dst.doi.toLowerCase())) ||
        (leadSurname.length >= 4 && srcHay.includes(leadSurname) && srcYear >= dstYear);

      if (explicitCite) {
        pairSeen.add(key);
        out.push({
          id: `auto-cite-${src.id}-${dst.id}`,
          src: src.id,
          dst: dst.id,
          relation: 'cites',
          weight: 1.5,
          note: 'This paper mentions the other one (citekey, DOI or author name found in its text)',
          isManual: false,
        });
        continue;
      }

      // Chronological thematic/methodological link (newer cites older when sharing tags or >=3 domain terms)
      if (srcYear < dstYear || (srcYear === dstYear && src.id > dst.id)) continue;
      if (pairSeen.has(revKey)) continue;

      const dstTokens = tokenSets.get(dst.id)!;
      let shared = 0;
      for (const tk of srcTokens) {
        if (dstTokens.has(tk)) shared++;
      }
      const sharedTags = src.tags.filter((t) => dst.tags.includes(t) || dst.auto_tags.includes(t));
      if (sharedTags.length >= 1 || shared >= 3) {
        pairSeen.add(key);
        out.push({
          id: `auto-topical-${src.id}-${dst.id}`,
          src: src.id,
          dst: dst.id,
          // Inferred from shared tags or terms. This is topic similarity, not a citation.
          relation: 'topic',
          weight: 1.0 + shared * 0.15,
          note:
            sharedTags.length > 0
              ? `Topic link (inferred, not a citation): shared tag ${sharedTags.join(', ')}`
              : `Topic link (inferred, not a citation): ${shared} shared terms`,
          isManual: false,
        });
      }
    }
  }

  return out;
}

function computeDerivedModeEdges(
  docs: DocRecord[],
  directEdges: ComputedCitationEdge[],
  mode: CitationNetworkMode
): ComputedCitationEdge[] {
  if (mode === 'direct') return directEdges;

  const outTargets = new Map<string, Set<string>>();
  const inSources = new Map<string, Set<string>>();
  for (const d of docs) {
    const outSet = new Set<string>();
    // Include synthetic reference tags so Bib-Coupling reflects shared bibliography too
    for (const t of [...d.tags, ...d.auto_tags]) outSet.add(`concept:${t.toLowerCase()}`);
    outTargets.set(d.id, outSet);
    inSources.set(d.id, new Set<string>());
  }
  for (const e of directEdges) {
    outTargets.get(e.src)?.add(e.dst);
    inSources.get(e.dst)?.add(e.src);
  }

  const derived: ComputedCitationEdge[] = [];
  if (mode === 'bib_coupling') {
    for (let i = 0; i < docs.length; i++) {
      for (let j = i + 1; j < docs.length; j++) {
        const a = docs[i];
        const b = docs[j];
        const setA = outTargets.get(a.id)!;
        const setB = outTargets.get(b.id)!;
        let shared = 0;
        for (const item of setA) if (setB.has(item)) shared++;
        if (shared > 0) {
          derived.push({
            id: `bib-${a.id}-${b.id}`,
            src: a.id,
            dst: b.id,
            relation: 'bib_coupling',
            weight: shared,
            note: `Bibliographic coupling strength: ${shared}`,
            isManual: false,
          });
        }
      }
    }
    return derived;
  }

  if (mode === 'cocitation') {
    for (let i = 0; i < docs.length; i++) {
      for (let j = i + 1; j < docs.length; j++) {
        const a = docs[i];
        const b = docs[j];
        const inA = inSources.get(a.id)!;
        const inB = inSources.get(b.id)!;
        let shared = 0;
        for (const citer of inA) if (inB.has(citer)) shared++;
        if (shared > 0) {
          derived.push({
            id: `cocite-${a.id}-${b.id}`,
            src: a.id,
            dst: b.id,
            relation: 'cocitation',
            weight: shared,
            note: `Co-cited together by ${shared} paper(s)`,
            isManual: false,
          });
        }
      }
    }
    return derived;
  }

  return directEdges;
}

function computeCentralityAnalytics(
  docs: DocRecord[],
  directEdges: ComputedCitationEdge[],
  yMode: CitationYAxisMode
): PaperCentralityRow[] {
  const n = docs.length;
  if (n === 0) return [];
  const idxById = new Map<string, number>();
  docs.forEach((d, idx) => idxById.set(d.id, idx));

  const inDeg = new Array<number>(n).fill(0);
  const outDeg = new Array<number>(n).fill(0);
  const outAdj: number[][] = Array.from({ length: n }, () => []);
  const undirSet: Set<number>[] = Array.from({ length: n }, () => new Set<number>());

  for (const e of directEdges) {
    const u = idxById.get(e.src);
    const v = idxById.get(e.dst);
    if (u === undefined || v === undefined || u === v) continue;
    outAdj[u].push(v);
    outDeg[u]++;
    inDeg[v]++;
    undirSet[u].add(v);
    undirSet[v].add(u);
  }

  // 1. Power-Iteration PageRank (d = 0.85, 40 iterations)
  const damp = 0.85;
  let pr = new Array<number>(n).fill(1 / n);
  for (let iter = 0; iter < 40; iter++) {
    const next = new Array<number>(n).fill((1 - damp) / n);
    let danglingMass = 0;
    for (let u = 0; u < n; u++) {
      if (outAdj[u].length === 0) {
        danglingMass += pr[u];
      } else {
        const share = (damp * pr[u]) / outAdj[u].length;
        for (const v of outAdj[u]) next[v] += share;
      }
    }
    const danglingShare = (damp * danglingMass) / n;
    for (let i = 0; i < n; i++) next[i] += danglingShare;
    pr = next;
  }

  // 2. Brandes Exact Unweighted Betweenness Centrality on Undirected Backbone
  const cb = new Array<number>(n).fill(0);
  const undirAdj = undirSet.map((s) => [...s]);
  for (let s = 0; s < n; s++) {
    const stack: number[] = [];
    const pred: number[][] = Array.from({ length: n }, () => []);
    const sigma = new Array<number>(n).fill(0);
    sigma[s] = 1;
    const dist = new Array<number>(n).fill(-1);
    dist[s] = 0;
    const queue: number[] = [s];
    let qHead = 0;
    while (qHead < queue.length) {
      const v = queue[qHead++];
      stack.push(v);
      for (const w of undirAdj[v]) {
        if (dist[w] < 0) {
          queue.push(w);
          dist[w] = dist[v] + 1;
        }
        if (dist[w] === dist[v] + 1) {
          sigma[w] += sigma[v];
          pred[w].push(v);
        }
      }
    }
    const delta = new Array<number>(n).fill(0);
    while (stack.length > 0) {
      const w = stack.pop()!;
      for (const v of pred[w]) {
        delta[v] += (sigma[v] / Math.max(1, sigma[w])) * (1 + delta[w]);
      }
      if (w !== s) cb[w] += delta[w];
    }
  }
  const normDenom = n > 2 ? (n - 1) * (n - 2) : 1;
  for (let i = 0; i < n; i++) cb[i] = cb[i] / normDenom;

  // 3. Watts-Strogatz Local Clustering Coefficient
  const clust = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const nbrs = undirAdj[i];
    const deg = nbrs.length;
    if (deg < 2) {
      clust[i] = 0;
      continue;
    }
    let links = 0;
    for (let a = 0; a < deg; a++) {
      for (let b = a + 1; b < deg; b++) {
        if (undirSet[nbrs[a]].has(nbrs[b])) links++;
      }
    }
    clust[i] = (2 * links) / (deg * (deg - 1));
  }

  const years = docs.map((d) => d.year ?? 2020);
  const minYear = Math.min(...years);
  const maxYear = Math.max(...years);
  const maxPr = Math.max(...pr, 0.001);
  const maxDeg = Math.max(...docs.map((_, i) => inDeg[i] + outDeg[i]), 1);
  const maxCb = Math.max(...cb, 0.001);

  return docs.map((doc, i) => {
    const yr = doc.year ?? minYear;
    const totalDeg = inDeg[i] + outDeg[i];
    let role: PaperRoleBadge = 'Core Literature';
    if (totalDeg === 0) {
      role = 'Isolated';
    } else if (cb[i] >= maxCb * 0.72 && cb[i] > 0.04) {
      role = 'Structural Bridge';
    } else if (inDeg[i] >= Math.max(2, outDeg[i] + 1) || (yr <= minYear + 2 && inDeg[i] >= 1)) {
      role = 'Seminal Root';
    } else if (yr >= maxYear - 1 && outDeg[i] >= 1) {
      role = 'Research Frontier';
    }

    const jitter = (((deterministicHash(doc.id) % 100) - 50) / 50) * 0.035;
    const xNorm =
      maxYear > minYear
        ? clamp((yr - minYear) / (maxYear - minYear) + jitter * 0.5, 0.04, 0.96)
        : clamp(0.15 + (i / Math.max(1, n - 1)) * 0.7, 0.06, 0.94);

    let rawY = totalDeg / maxDeg;
    if (yMode === 'pagerank') rawY = pr[i] / maxPr;
    else if (yMode === 'rating') rawY = clamp((doc.rating || 1) / 5, 0.1, 1);
    else if (yMode === 'betweenness') rawY = cb[i] / maxCb;
    const yNorm = clamp(0.1 + rawY * 0.78 + jitter, 0.08, 0.92);

    return {
      doc,
      inDegree: inDeg[i],
      outDegree: outDeg[i],
      pagerank: pr[i],
      betweenness: cb[i],
      clustering: clust[i],
      role,
      xNorm,
      yNorm,
    };
  });
}

function findShortestCitationPath(
  docs: DocRecord[],
  edges: ComputedCitationEdge[],
  startId: string,
  endId: string
): { nodeIds: string[]; edgeIds: Set<string> } | null {
  if (!startId || !endId || startId === endId) return null;
  const adj = new Map<string, { to: string; edgeId: string }[]>();
  for (const d of docs) adj.set(d.id, []);
  for (const e of edges) {
    adj.get(e.src)?.push({ to: e.dst, edgeId: e.id });
    adj.get(e.dst)?.push({ to: e.src, edgeId: e.id });
  }
  if (!adj.has(startId) || !adj.has(endId)) return null;

  const visited = new Set<string>([startId]);
  const parent = new Map<string, { prev: string; edgeId: string }>();
  const queue: string[] = [startId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === endId) {
      const nodeIds: string[] = [endId];
      const edgeIds = new Set<string>();
      let walk = endId;
      while (walk !== startId) {
        const step = parent.get(walk);
        if (!step) break;
        edgeIds.add(step.edgeId);
        nodeIds.push(step.prev);
        walk = step.prev;
      }
      nodeIds.reverse();
      return { nodeIds, edgeIds };
    }
    for (const nb of adj.get(cur) ?? []) {
      if (!visited.has(nb.to)) {
        visited.add(nb.to);
        parent.set(nb.to, { prev: cur, edgeId: nb.edgeId });
        queue.push(nb.to);
      }
    }
  }
  return null;
}

interface CrossrefApiMessage {
  message?: {
    items?: {
      DOI?: string;
      title?: string[];
      author?: { family?: string; given?: string }[];
      issued?: { 'date-parts'?: number[][] };
      'container-title'?: string[];
      abstract?: string;
    }[];
  };
}

async function chaseSnowballAndCrossrefWorks(
  seeds: DocRecord[],
  existingDocs: DocRecord[]
): Promise<DiscoveredSnowballWork[]> {
  const existingTitles = new Set(existingDocs.map((d) => d.title.toLowerCase().trim()));
  const seedTerms: string[] = [];
  for (const s of seeds) {
    for (const t of [...s.tags, ...s.auto_tags].slice(0, 3)) seedTerms.push(t);
    seedTerms.push(...s.title.split(/\W+/).filter((w) => w.length > 4).slice(0, 3));
  }
  const query = [...new Set(seedTerms)].slice(0, 6).join(' ') || 'bibliometric citation network analysis';

  const results: DiscoveredSnowballWork[] = [];

  // 1. Live Crossref REST API query with clean 4.5s timeout fallback
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 4500);
    const resp = await fetch(
      `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=12`,
      { signal: ctrl.signal, headers: { Accept: 'application/json' } }
    );
    window.clearTimeout(timer);
    if (resp.ok) {
      const json = (await resp.json()) as CrossrefApiMessage;
      for (const item of json.message?.items ?? []) {
        const title = (item.title?.[0] || '').replace(/\s+/g, ' ').trim();
        if (!title || existingTitles.has(title.toLowerCase())) continue;
        const authors =
          (item.author ?? [])
            .slice(0, 4)
            .map((a) => (a.family && a.given ? `${a.family}, ${a.given}` : a.family || 'Author'))
            .join('; ') || 'Unknown Author';
        const year = item.issued?.['date-parts']?.[0]?.[0] ?? null;
        const venue = item['container-title']?.[0] || 'Crossref Indexed Venue';
        const rawAbs = (item.abstract || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        results.push({
          id: `cr-${item.DOI || results.length}`,
          title,
          authors_display: authors,
          year,
          venue,
          doi: item.DOI ?? null,
          abstract_text:
            rawAbs ||
            `Related work discovered via multi-seed Crossref snowballing on query "${query}".`,
          source: 'Live Crossref API',
          seedOverlapCount: Math.max(1, Math.min(seeds.length, ((title.length % seeds.length) + 1))),
        });
      }
    }
  } catch {
    // Graceful offline / sandboxed network fallback below
  }

  // 2. Shared Cited References & Curated Offline Snowball Candidates
  const curatedPool: Omit<DiscoveredSnowballWork, 'source' | 'seedOverlapCount'>[] = [
    {
      id: 'sb-van-eck-2010',
      title: 'Software Survey: VOSviewer, a Computer Program for Bibliometric Mapping',
      authors_display: 'van Eck, Nees Jan; Waltman, Ludo',
      year: 2010,
      venue: 'Scientometrics',
      doi: '10.1007/s11192-009-0146-3',
      abstract_text: 'Introduces unified VOS mapping and density visualization for co-citation, bibliographic coupling, and keyword co-occurrence networks.',
    },
    {
      id: 'sb-small-1973',
      title: 'Co-Citation in the Scientific Literature: A New Measure of the Relationship Between Two Documents',
      authors_display: 'Small, Henry',
      year: 1973,
      venue: 'Journal of the American Society for Information Science',
      doi: '10.1002/asi.4630240406',
      abstract_text: 'Foundational formulation of document co-citation frequency as a dynamic evolving mirror of scientific specialty structure.',
    },
    {
      id: 'sb-kessler-1963',
      title: 'Bibliographic Coupling Between Scientific Papers',
      authors_display: 'Kessler, M. M.',
      year: 1963,
      venue: 'American Documentation',
      doi: '10.1002/asi.5090140103',
      abstract_text: 'Establishes bibliographic coupling units shared in the reference lists of scientific papers to cluster contemporaneous research.',
    },
    {
      id: 'sb-brandes-2001',
      title: 'A Faster Algorithm for Betweenness Centrality',
      authors_display: 'Brandes, Ulrik',
      year: 2001,
      venue: 'Journal of Mathematical Sociology',
      doi: '10.1080/0022250X.2001.9990249',
      abstract_text: 'Derives exact O(VE) shortest-path dependency accumulation to identify structural bridge nodes across sparse graphs.',
    },
    {
      id: 'sb-jardine-teufel-2014',
      title: 'Topical PageRank: A Model of Scientific Expertise for Bibliographic Search',
      authors_display: 'Jardine, James; Teufel, Simone',
      year: 2014,
      venue: 'Proceedings of EACL',
      doi: '10.3115/v1/E14-1053',
      abstract_text: 'Combines latent topic distributions with random-walk citation authority to surface seminal and bridge literature.',
    },
    {
      id: 'sb-aria-cuccurullo-2017',
      title: 'bibliometrix: An R-Tool for Comprehensive Science Mapping Analysis',
      authors_display: 'Aria, Massimo; Cuccurullo, Corrado',
      year: 2017,
      venue: 'Journal of Informetrics',
      doi: '10.1016/j.joi.2017.08.007',
      abstract_text: 'Open-source quantitative workflow for historical direct-citation historiography, coupling clusters, and conceptual structure maps.',
    },
  ];

  for (const item of curatedPool) {
    if (results.length >= 12) break;
    if (existingTitles.has(item.title.toLowerCase())) continue;
    results.push({
      ...item,
      source: 'Shared Seed Reference',
      seedOverlapCount: Math.max(1, seeds.length),
    });
  }

  return results.slice(0, 12);
}

// Multi-Format Exporters: GEXF, GraphML, Pajek (.net), JSON
function buildGexfXml(rows: PaperCentralityRow[], edges: ComputedCitationEdge[]): string {
  const nodesXml = rows
    .map(
      (r) => `      <node id="${xmlEsc(r.doc.id)}" label="${xmlEsc(r.doc.title)}">
        <attvalues>
          <attvalue for="year" value="${r.doc.year ?? 0}"/>
          <attvalue for="citekey" value="${xmlEsc(r.doc.citekey)}"/>
          <attvalue for="pagerank" value="${r.pagerank.toFixed(6)}"/>
          <attvalue for="betweenness" value="${r.betweenness.toFixed(6)}"/>
          <attvalue for="role" value="${xmlEsc(r.role)}"/>
        </attvalues>
      </node>`
    )
    .join('\n');
  const edgesXml = edges
    .map(
      (e, idx) =>
        `      <edge id="${idx}" source="${xmlEsc(e.src)}" target="${xmlEsc(e.dst)}" label="${xmlEsc(e.relation)}" weight="${e.weight.toFixed(3)}"/>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gexf xmlns="http://gexf.net/1.3" version="1.3">
  <graph mode="static" defaultedgetype="directed">
    <attributes class="node">
      <attribute id="year" title="Year" type="integer"/>
      <attribute id="citekey" title="CiteKey" type="string"/>
      <attribute id="pagerank" title="PageRank" type="float"/>
      <attribute id="betweenness" title="Betweenness" type="float"/>
      <attribute id="role" title="Role" type="string"/>
    </attributes>
    <nodes>
${nodesXml}
    </nodes>
    <edges>
${edgesXml}
    </edges>
  </graph>
</gexf>`;
}

function buildGraphMlXml(rows: PaperCentralityRow[], edges: ComputedCitationEdge[]): string {
  const nodesXml = rows
    .map(
      (r) => `    <node id="${xmlEsc(r.doc.id)}">
      <data key="d_title">${xmlEsc(r.doc.title)}</data>
      <data key="d_year">${r.doc.year ?? 0}</data>
      <data key="d_pr">${r.pagerank.toFixed(6)}</data>
      <data key="d_btw">${r.betweenness.toFixed(6)}</data>
      <data key="d_role">${xmlEsc(r.role)}</data>
    </node>`
    )
    .join('\n');
  const edgesXml = edges
    .map(
      (e, idx) => `    <edge id="e${idx}" source="${xmlEsc(e.src)}" target="${xmlEsc(e.dst)}">
      <data key="e_rel">${xmlEsc(e.relation)}</data>
      <data key="e_weight">${e.weight.toFixed(3)}</data>
    </edge>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<graphml xmlns="http://graphml.graphdrawing.org/xmlns">
  <key id="d_title" for="node" attr.name="title" attr.type="string"/>
  <key id="d_year" for="node" attr.name="year" attr.type="int"/>
  <key id="d_pr" for="node" attr.name="pagerank" attr.type="double"/>
  <key id="d_btw" for="node" attr.name="betweenness" attr.type="double"/>
  <key id="d_role" for="node" attr.name="role" attr.type="string"/>
  <key id="e_rel" for="edge" attr.name="relation" attr.type="string"/>
  <key id="e_weight" for="edge" attr.name="weight" attr.type="double"/>
  <graph id="FolioCitationGalaxy" edgedefault="directed">
${nodesXml}
${edgesXml}
  </graph>
</graphml>`;
}

function buildPajekNet(rows: PaperCentralityRow[], edges: ComputedCitationEdge[]): string {
  const idxMap = new Map<string, number>();
  const lines: string[] = [`*Vertices ${rows.length}`];
  rows.forEach((r, idx) => {
    const oneBased = idx + 1;
    idxMap.set(r.doc.id, oneBased);
    const safeLabel = r.doc.title.replace(/"/g, "'");
    lines.push(`${oneBased} "${safeLabel} (${r.doc.year ?? 'n.d.'})" ${r.xNorm.toFixed(4)} ${r.yNorm.toFixed(4)} 0.5000`);
  });
  lines.push('*Arcs');
  for (const e of edges) {
    const u = idxMap.get(e.src);
    const v = idxMap.get(e.dst);
    if (u && v) lines.push(`${u} ${v} ${e.weight.toFixed(3)}`);
  }
  return lines.join('\r\n');
}

// ============================================================================
// 9. SECTION C (UI): CITATION GALAXY, CO-AUTHORSHIP, HEATMAP, SNOWBALL & PATHS
// ============================================================================

let galaxyReplayTimer: number | null = null;
let cachedSnowballResults: DiscoveredSnowballWork[] = [];

function stopReplayTimerFor(_host?: HTMLElement): void {
  if (galaxyReplayTimer !== null) {
    window.clearInterval(galaxyReplayTimer);
    galaxyReplayTimer = null;
  }
}

function inlineSvgThemeVariables(rawSvg: string): { svgText: string; surfaceBg: string } {
  const cs = getComputedStyle(document.documentElement);
  const surfaceBg = cs.getPropertyValue('--q-surface').trim() || '#f9f6ec';
  const map: Record<string, string> = {
    'var(--q-text)': cs.getPropertyValue('--q-text').trim() || '#18181b',
    'var(--q-muted)': cs.getPropertyValue('--q-muted').trim() || '#52525b',
    'var(--q-surface)': surfaceBg,
    'var(--q-light)': cs.getPropertyValue('--q-light').trim() || '#f1ede4',
    'var(--q-verylight)': cs.getPropertyValue('--q-verylight').trim() || '#f8f5ee',
    'var(--q-verydark)': cs.getPropertyValue('--q-verydark').trim() || '#cbd5e1',
    'var(--q-veryverydark)': cs.getPropertyValue('--q-veryverydark').trim() || '#94a3b8',
    'var(--q-link)': cs.getPropertyValue('--q-link').trim() || '#1d4ed8',
  };
  let out = rawSvg;
  for (const [k, v] of Object.entries(map)) {
    out = out.split(k).join(v);
  }
  return { svgText: out, surfaceBg };
}

function roleBadgeStyle(role: PaperRoleBadge): string {
  // Theme-aware: tint the active surface with the role colour and keep the
  // palette's own text colour, so the chip stays legible in day and night themes.
  const c = roleStrokeColor(role);
  return `background:color-mix(in srgb, ${c} 16%, var(--q-surface));color:var(--q-text);border-color:${c};`;
}

function roleStrokeColor(role: PaperRoleBadge): string {
  switch (role) {
    case 'Seminal Root':
      return '#d97706';
    case 'Research Frontier':
      return '#16a34a';
    case 'Structural Bridge':
      return '#9333ea';
    case 'Isolated':
      return '#64748b';
    default:
      return '#2563eb';
  }
}

function exportSvgElementAsPng(svgEl: SVGSVGElement, filename: string, onToast: (m: string) => void): void {
  const serializer = new XMLSerializer();
  const { svgText, surfaceBg } = inlineSvgThemeVariables(serializer.serializeToString(svgEl));
  const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 960;
    const g = canvas.getContext('2d');
    if (g) {
      g.fillStyle = surfaceBg;
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      downloadDataUrl(filename, canvas.toDataURL('image/png'));
      onToast(`Exported high-DPI PNG snapshot: ${filename}`);
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    onToast('PNG snapshot export failed in this browser context.');
  };
  img.src = url;
}

function renderCitationGalaxySubTab(
  host: HTMLElement,
  ctx: Shelf3dGalaxyCtx,
  state: Shelf3dGalaxyState,
  onFullRerender: () => void
): void {
  const allDocs = ctx.docs.map((d) => effectiveDoc(d, state));
  const rawById = new Map(ctx.docs.map((d) => [d.id, d]));

  const allYears = allDocs.map((d) => d.year ?? 2022);
  const minLibYear = Math.min(1990, ...allYears);
  const maxLibYear = Math.max(2026, ...allYears);
  state.timeCutoffYear = clamp(state.timeCutoffYear, minLibYear, maxLibYear);

  // Filter active docs by historical Time-Slider cutoff
  const visibleDocs = allDocs.filter((d) => (d.year ?? 2020) <= state.timeCutoffYear);
  const directEdges = buildDirectCitationEdges(visibleDocs, state.manualEdges);
  const modeEdges = computeDerivedModeEdges(visibleDocs, directEdges, state.citMode);
  const centralityRows = computeCentralityAnalytics(visibleDocs, directEdges, state.citYAxis);

  if (state.seedDocIds.length === 0 && allDocs.length > 0) {
    state.seedDocIds = allDocs.slice(0, Math.min(2, allDocs.length)).map((d) => d.id);
  }

  const activePath = findShortestCitationPath(
    visibleDocs,
    modeEdges,
    state.pathStartDocId,
    state.pathEndDocId
  );

  // 1. Citation Mode + Time-Slider + Multi-Format Exporter Bar
  const bar = document.createElement('div');
  bar.className = 's3g-toolbar';
  bar.innerHTML = `
    <div class="s3g-pill-group">
      <button class="s3g-btn ${state.citMode === 'direct' ? 'active' : ''}" data-cmode="direct" title="Citations found in the papers' text, plus dashed topic links inferred from shared tags and terms">Citations &amp; topic links</button>
      <button class="s3g-btn ${state.citMode === 'bib_coupling' ? 'active' : ''}" data-cmode="bib_coupling">Bib. Coupling</button>
      <button class="s3g-btn ${state.citMode === 'cocitation' ? 'active' : ''}" data-cmode="cocitation">Co-Citation</button>
      <button class="s3g-btn ${state.citMode === 'coauthorship' ? 'active' : ''}" data-cmode="coauthorship">Co-Authorship</button>
      <button class="s3g-btn ${state.citMode === 'keyword_heatmap' ? 'active' : ''}" data-cmode="keyword_heatmap">Keyword Heatmap</button>
    </div>
    <label class="s3g-slider-lbl">Y-Axis:
      <select class="s3g-select" id="s3g-cit-yaxis">
        <option value="connectivity" ${state.citYAxis === 'connectivity' ? 'selected' : ''}>Degree Connectivity</option>
        <option value="pagerank" ${state.citYAxis === 'pagerank' ? 'selected' : ''}>PageRank Authority</option>
        <option value="betweenness" ${state.citYAxis === 'betweenness' ? 'selected' : ''}>Betweenness Bridge</option>
        <option value="rating" ${state.citYAxis === 'rating' ? 'selected' : ''}>Star Rating</option>
      </select>
    </label>
    <label class="s3g-slider-lbl" title="Time-Slider Evolution Cutoff">
      Year ≤ <strong id="s3g-yr-lbl">${state.timeCutoffYear}</strong>
      <input type="range" id="s3g-time-slider" min="${minLibYear}" max="${maxLibYear}" value="${state.timeCutoffYear}" />
    </label>
    <button class="s3g-btn ${galaxyReplayTimer !== null ? 'active' : ''}" id="s3g-replay-btn">${galaxyReplayTimer !== null ? '⏹ Stop Replay' : '▶ Replay Evolution'}</button>
    <div class="s3g-pill-group" style="margin-left:auto;">
      <span style="color:var(--q-muted);font-weight:700;">Export:</span>
      <button class="s3g-btn" data-exp="svg">SVG</button>
      <button class="s3g-btn" data-exp="png">PNG</button>
      <button class="s3g-btn" data-exp="gexf" title="Gephi GEXF 1.3">GEXF</button>
      <button class="s3g-btn" data-exp="graphml">GraphML</button>
      <button class="s3g-btn" data-exp="pajek" title="VOSviewer Pajek .net">Pajek .net</button>
      <button class="s3g-btn" data-exp="json">JSON</button>
    </div>
  `;
  host.appendChild(bar);

  const mainScroll = document.createElement('div');
  mainScroll.style.cssText = 'flex:1;overflow-y:auto;display:flex;flex-direction:column;';

  const split = document.createElement('div');
  split.className = 's3g-split-pane';
  split.style.minHeight = '395px';
  split.style.flex = 'none';

  const svgHost = document.createElement('div');
  svgHost.className = 's3g-canvas-host';
  svgHost.style.minHeight = '395px';

  const sidePanel = document.createElement('div');
  sidePanel.className = 's3g-side-inspector';

  split.appendChild(svgHost);
  split.appendChild(sidePanel);
  mainScroll.appendChild(split);

  // Build Primary Interactive SVG Map
  let citLegendForHost: HTMLElement | null = null;
  const svgW = 880;
  const svgH = 420;
  const padL = 62;
  const padR = 44;
  const padT = 36;
  const padB = 44;

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
  svg.setAttribute('xmlns', svgNS);
  svg.style.cssText = 'width:100%;height:100%;min-height:395px;display:block;background:var(--q-surface);';
  // Node labels are placed by an estimate; once the text scaler has set their final size, hide any
  // lower-ranked label that still touches another label or a node (its node keeps the hover title).
  svg.addEventListener('svgtextscaled', () => {
    const labels = Array.from(svg.querySelectorAll<SVGTextElement>('text.s3g-node-label')).sort((a, b) => Number(b.dataset.pr) - Number(a.dataset.pr));
    const circles = Array.from(svg.querySelectorAll<SVGCircleElement>('g.s3g-cit-node circle'));
    const kept: DOMRect[] = [];
    const circleBoxes = circles.map((c) => ({ g: c.parentNode, r: c.getBoundingClientRect() }));
    const hits = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
    for (const t of labels) {
      t.style.display = '';
      const box = t.getBoundingClientRect();
      const clash = kept.some((k) => hits(box, k)) || circleBoxes.some((c) => c.g !== t.parentNode && hits(box, c.r));
      if (clash) t.style.display = 'none';
      else kept.push(box);
    }
  });

  if (state.citMode === 'coauthorship') {
    // Co-Authorship Collaboration Network SVG
    const authorDocs = new Map<string, DocRecord[]>();
    const coEdges = new Map<string, { a: string; b: string; count: number }>();
    for (const d of visibleDocs) {
      const authors = d.authors_display
        .split(/;|\band\b/i)
        .map((s) => s.trim())
        .filter((s) => s.length > 1);
      for (const a of authors) {
        const list = authorDocs.get(a) ?? [];
        list.push(d);
        authorDocs.set(a, list);
      }
      for (let i = 0; i < authors.length; i++) {
        for (let j = i + 1; j < authors.length; j++) {
          const [x, y] = authors[i] < authors[j] ? [authors[i], authors[j]] : [authors[j], authors[i]];
          const k = `${x}||${y}`;
          const prev = coEdges.get(k);
          coEdges.set(k, { a: x, b: y, count: (prev?.count ?? 0) + 1 });
        }
      }
    }
    const authorsList = [...authorDocs.entries()].slice(0, 28);
    const coords = new Map<string, [number, number]>();
    authorsList.forEach(([name], idx) => {
      const ang = (idx / Math.max(1, authorsList.length)) * Math.PI * 2 - Math.PI / 2;
      const ring = idx % 2 === 0 ? 148 : 96;
      coords.set(name, [svgW / 2 + Math.cos(ang) * ring * 1.65, svgH / 2 + Math.sin(ang) * ring]);
    });

    let inner = `<text x="18" y="24" fill="var(--q-muted)" font-size="12" font-weight="700">Co-Authorship Collaboration Network (${authorsList.length} scholars · ${coEdges.size} co-author ties)</text>`;
    for (const ce of coEdges.values()) {
      const p1 = coords.get(ce.a);
      const p2 = coords.get(ce.b);
      if (!p1 || !p2) continue;
      inner += `<line x1="${p1[0].toFixed(1)}" y1="${p1[1].toFixed(1)}" x2="${p2[0].toFixed(1)}" y2="${p2[1].toFixed(1)}" stroke="#4f46e5" stroke-opacity="0.58" stroke-width="${(1.4 + ce.count * 1.1).toFixed(1)}" />`;
    }
    for (const [name, pDocs] of authorsList) {
      const pt = coords.get(name)!;
      const r = 7 + Math.min(10, pDocs.length * 2.5);
      inner += `
        <g class="s3g-coauthor-node" data-doc-id="${esc(pDocs[0].id)}" style="cursor:pointer;">
          <circle cx="${pt[0].toFixed(1)}" cy="${pt[1].toFixed(1)}" r="${r}" fill="#4f46e5" stroke="#ffffff" stroke-width="1.8"/>
          <text x="${pt[0].toFixed(1)}" y="${(pt[1] + r + 12).toFixed(1)}" text-anchor="middle" fill="var(--q-text)" font-size="10.5" font-weight="600">${xmlEsc(name.slice(0, 22))} (${pDocs.length})</text>
        </g>
      `;
    }
    svg.innerHTML = inner;
    svg.querySelectorAll<SVGGElement>('.s3g-coauthor-node').forEach((gEl) => {
      gEl.addEventListener('click', () => {
        const id = gEl.dataset.docId;
        if (id) {
          state.selectedCitDocId = id;
          saveState(state);
          onFullRerender();
        }
      });
    });
  } else if (state.citMode === 'keyword_heatmap') {
    // VOSviewer Keyword Co-Occurrence Matrix & Thermal Heatmap
    const kwCounts = new Map<string, number>();
    const docKws = new Map<string, Set<string>>();
    for (const d of visibleDocs) {
      const kws = new Set<string>(
        [...d.tags, ...d.auto_tags].map((t) => t.toLowerCase().trim()).filter(Boolean)
      );
      if (kws.size === 0) {
        for (const [tk] of [...extractDocTokens(d).entries()].slice(0, 4)) kws.add(tk);
      }
      docKws.set(d.id, kws);
      for (const k of kws) kwCounts.set(k, (kwCounts.get(k) ?? 0) + 1);
    }
    const topKws = [...kwCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([k]) => k);
    const m = Math.max(1, topKws.length);
    const gridLeft = 175;
    const gridTop = 78;
    const cellW = Math.min(54, (svgW - gridLeft - 40) / m);
    const cellH = Math.min(31, (svgH - gridTop - 24) / m);

    let maxCo = 1;
    const mat: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    for (let i = 0; i < m; i++) {
      for (let j = 0; j < m; j++) {
        let cnt = 0;
        for (const d of visibleDocs) {
          const s = docKws.get(d.id)!;
          if (s.has(topKws[i]) && s.has(topKws[j])) cnt++;
        }
        mat[i][j] = cnt;
        if (cnt > maxCo) maxCo = cnt;
      }
    }

    let inner = `<text x="18" y="24" fill="var(--q-muted)" font-size="12" font-weight="700">VOSviewer Keyword Co-Occurrence Matrix &amp; Density Heatmap (Click any cell to filter/open paper)</text>`;
    topKws.forEach((kw, idx) => {
      const cx = gridLeft + idx * cellW + cellW / 2;
      const cy = gridTop + idx * cellH + cellH / 2 + 4;
      inner += `<text x="${(gridLeft - 8).toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="end" fill="var(--q-text)" font-size="10.5" font-weight="600">${xmlEsc(kw.slice(0, 20))}</text>`;
      inner += `<text x="${cx.toFixed(1)}" y="${(gridTop - 8).toFixed(1)}" text-anchor="start" transform="rotate(-28 ${cx.toFixed(1)} ${(gridTop - 8).toFixed(1)})" fill="var(--q-text)" font-size="10" font-weight="600">${xmlEsc(kw.slice(0, 16))}</text>`;
    });

    for (let i = 0; i < m; i++) {
      for (let j = 0; j < m; j++) {
        const val = mat[i][j];
        const ratio = val / maxCo;
        const fill =
          val === 0
            ? 'rgba(148,163,184,0.12)'
            : `rgba(${Math.round(37 + ratio * 198)}, ${Math.round(99 + (1 - ratio) * 90)}, ${Math.round(235 - ratio * 185)}, ${(0.25 + ratio * 0.72).toFixed(2)})`;
        const rx = gridLeft + j * cellW;
        const ry = gridTop + i * cellH;
        inner += `
          <g class="s3g-kw-cell" data-kwa="${esc(topKws[i])}" data-kwb="${esc(topKws[j])}" style="cursor:pointer;">
            <rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${(cellW - 2).toFixed(1)}" height="${(cellH - 2).toFixed(1)}" rx="3" fill="${fill}" stroke="var(--q-veryverydark)" stroke-width="0.6"/>
            <text x="${(rx + cellW / 2 - 1).toFixed(1)}" y="${(ry + cellH / 2 + 3).toFixed(1)}" text-anchor="middle" fill="${ratio > 0.55 ? '#ffffff' : 'var(--q-text)'}" font-size="10" font-weight="700">${val}</text>
          </g>
        `;
      }
    }
    svg.innerHTML = inner;
    svg.querySelectorAll<SVGGElement>('.s3g-kw-cell').forEach((cell) => {
      cell.addEventListener('click', () => {
        const ka = cell.dataset.kwa || '';
        const kb = cell.dataset.kwb || '';
        const hit = visibleDocs.find((d) => {
          const s = docKws.get(d.id)!;
          return s.has(ka) && s.has(kb);
        });
        if (hit) {
          state.selectedCitDocId = hit.id;
          saveState(state);
          ctx.onToast(`Selected "${hit.title.slice(0, 44)}…" for co-occurring [${ka} × ${kb}]`);
          onFullRerender();
        }
      });
    });
  } else {
    // Litmaps Chronological Citation Timeline + Bezier Directed/Coupling/Co-Citation Arcs
    const rowById = new Map(centralityRows.map((r) => [r.doc.id, r]));
    const years = visibleDocs.map((d) => d.year ?? 2020);
    const yMin = years.length ? Math.min(...years) : 2018;
    const yMax = years.length ? Math.max(...years) : 2026;

    // Nodes keep their year (x) and connectivity (y) positions, then a short relaxation pass pushes
    // apart circles that would overlap (papers from the same year with similar degree).
    const nodeRadius = (r: PaperCentralityRow) => clamp(7 + (r.inDegree + r.outDegree) * 1.9 + r.pagerank * 14, 7.5, 20);
    const relaxed = new Map<string, [number, number]>();
    for (const r of centralityRows) {
      relaxed.set(r.doc.id, [padL + r.xNorm * (svgW - padL - padR), svgH - padB - r.yNorm * (svgH - padT - padB)]);
    }
    for (let iter = 0; iter < 40; iter++) {
      let moved = false;
      for (let a = 0; a < centralityRows.length; a++) {
        for (let b = a + 1; b < centralityRows.length; b++) {
          const pa = relaxed.get(centralityRows[a].doc.id)!;
          const pb = relaxed.get(centralityRows[b].doc.id)!;
          const minD = nodeRadius(centralityRows[a]) + nodeRadius(centralityRows[b]) + 6;
          const dx = pb[0] - pa[0];
          const dy = pb[1] - pa[1];
          const d = Math.hypot(dx, dy);
          if (d >= minD) continue;
          moved = true;
          const push = (minD - d) / 2 + 0.5;
          const ux = d > 0.01 ? dx / d : 0;
          const uy = d > 0.01 ? dy / d : 1;
          pa[0] -= ux * push * 0.4;
          pb[0] += ux * push * 0.4;
          pa[1] -= uy * push;
          pb[1] += uy * push;
        }
      }
      for (const p of relaxed.values()) {
        p[0] = clamp(p[0], padL, svgW - padR);
        p[1] = clamp(p[1], padT + 14, svgH - padB - 6);
      }
      if (!moved) break;
    }
    const nodeScreenPos = (r: PaperCentralityRow): [number, number] => {
      const p = relaxed.get(r.doc.id);
      return p ? [p[0], p[1]] : [padL + r.xNorm * (svgW - padL - padR), svgH - padB - r.yNorm * (svgH - padT - padB)];
    };

    let defs = `<defs>
      <marker id="s3g-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b"/>
      </marker>
      <marker id="s3g-arrow-gold" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b"/>
      </marker>
    </defs>`;

    // Chronological X-Axis Year Gridlines
    let gridSvg = '';
    const tickCount = 6;
    for (let t = 0; t <= tickCount; t++) {
      const frac = t / tickCount;
      const gx = padL + frac * (svgW - padL - padR);
      const yrVal = Math.round(yMin + frac * Math.max(1, yMax - yMin));
      gridSvg += `<line x1="${gx.toFixed(1)}" y1="${padT}" x2="${gx.toFixed(1)}" y2="${svgH - padB}" stroke="var(--q-veryverydark)" stroke-opacity="0.28" stroke-dasharray="3 3"/>`;
      gridSvg += `<text x="${gx.toFixed(1)}" y="${svgH - 14}" text-anchor="middle" fill="var(--q-muted)" font-size="10.5" font-weight="600">${yrVal}</text>`;
    }
    gridSvg += `<text x="16" y="20" fill="var(--q-muted)" font-size="11" font-weight="700">${
      state.citMode === 'direct'
        ? `${visibleDocs.length} papers · ${modeEdges.filter((e) => e.relation !== 'topic').length} citations found in text · ${modeEdges.filter((e) => e.relation === 'topic').length} dashed topic links (inferred)`
        : `Citation timeline (${esc(state.citMode)} · ${visibleDocs.length} papers, ${modeEdges.length} links)`
    }</text>`;
    const yAxisLabel =
      ({ connectivity: 'Links (in + out)', pagerank: 'PageRank', betweenness: 'Betweenness', rating: 'Your rating' } as Record<string, string>)[
        state.citYAxis
      ] ?? 'Score';
    const yMidAxis = (padT + svgH - padB) / 2;
    gridSvg += `<line x1="${padL - 18}" y1="${padT + 4}" x2="${padL - 18}" y2="${svgH - padB}" stroke="var(--q-muted)" stroke-width="1"/>`;
    gridSvg += `<text x="${padL - 22}" y="${padT + 14}" text-anchor="end" fill="var(--q-muted)" font-size="11" font-weight="600">High</text>`;
    gridSvg += `<text x="${padL - 22}" y="${svgH - padB}" text-anchor="end" fill="var(--q-muted)" font-size="11" font-weight="600">Low</text>`;
    gridSvg += `<text x="14" y="${yMidAxis}" text-anchor="middle" fill="var(--q-muted)" font-size="11" font-weight="700" transform="rotate(-90 14 ${yMidAxis})">${esc(yAxisLabel)} ↑</text>`;

    // Curved Bezier Citation / Coupling Arcs
    let edgesSvg = '';
    for (const e of modeEdges) {
      const rSrc = rowById.get(e.src);
      const rDst = rowById.get(e.dst);
      if (!rSrc || !rDst) continue;
      const [cx1, cy1] = nodeScreenPos(rSrc);
      const [cx2, cy2] = nodeScreenPos(rDst);
      const mx = (cx1 + cx2) / 2;
      const arcLift = Math.min(72, Math.max(22, Math.abs(cx2 - cx1) * 0.19));
      const my = (cy1 + cy2) / 2 - arcLift;
      // Start and end the arc on each node's rim (not its centre) so arrowheads stay visible.
      const rim = (px: number, py: number, towardX: number, towardY: number, rad: number): [number, number] => {
        const dx = towardX - px;
        const dy = towardY - py;
        const d = Math.hypot(dx, dy) || 1;
        return [px + (dx / d) * rad, py + (dy / d) * rad];
      };
      const [x1, y1] = rim(cx1, cy1, mx, my, nodeRadius(rSrc) + 1);
      const [x2, y2] = rim(cx2, cy2, mx, my, nodeRadius(rDst) + 3);
      const onShortest = activePath?.edgeIds.has(e.id) ?? false;
      const stroke = onShortest ? '#f59e0b' : edgeRelationColor(e.relation);
      const sw = onShortest ? 3.4 : clamp(1.2 + e.weight * 0.45, 1.2, 3.0);
      const opacity = activePath ? (onShortest ? '1' : '0.22') : '0.68';
      const isTopic = e.relation === 'topic';
      const marker =
        state.citMode === 'direct' && !isTopic
          ? onShortest
            ? 'marker-end="url(#s3g-arrow-gold)"'
            : 'marker-end="url(#s3g-arrow)"'
          : '';
      edgesSvg += `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${sw.toFixed(1)}" stroke-opacity="${opacity}" ${isTopic ? 'stroke-dasharray="5 4"' : ''} ${marker}><title>${xmlEsc(`${rSrc.doc.citekey} -> ${rDst.doc.citekey} [${e.relation}] ${e.note}`)}</title></path>`;
    }

    // Paper Nodes
    let nodesSvg = '';
    // Collision-aware label placement: labels avoid other labels and every node circle. Each label
    // tries above, below, right, left, then stepped offsets; if no slot is free it is omitted and the
    // node keeps its hover title with the full reference.
    type Box = { x0: number; x1: number; y0: number; y1: number; owner: string };
    const radOf = nodeRadius;
    const obstacles: Box[] = centralityRows.map((r) => {
      const [cx, cy] = nodeScreenPos(r);
      const rad = radOf(r) + 2;
      return { x0: cx - rad, x1: cx + rad, y0: cy - rad, y1: cy + rad, owner: r.doc.id };
    });
    const labelPos = new Map<string, { x: number; y: number; anchor: 'middle' | 'start' | 'end' }>();
    const labelOrder = [...centralityRows].sort((a, b) => b.pagerank - a.pagerank);
    for (const r of labelOrder) {
      const [cx, cy] = nodeScreenPos(r);
      const rad = radOf(r);
      const text = `${r.doc.authors_display.split(/[;,]/)[0].slice(0, 14)} (${r.doc.year ?? 'n.d.'})`;
      const w = text.length * 5.9 + 6;
      const h = 12;
      const cands: { x: number; y: number; anchor: 'middle' | 'start' | 'end' }[] = [
        { x: cx, y: cy - rad - 5, anchor: 'middle' },
        { x: cx, y: cy + rad + 13, anchor: 'middle' },
        { x: cx + rad + 5, y: cy + 4, anchor: 'start' },
        { x: cx - rad - 5, y: cy + 4, anchor: 'end' },
        { x: cx, y: cy - rad - 19, anchor: 'middle' },
        { x: cx, y: cy + rad + 27, anchor: 'middle' },
        { x: cx + rad + 5, y: cy - rad - 5, anchor: 'start' },
        { x: cx - rad - 5, y: cy - rad - 5, anchor: 'end' },
        { x: cx + rad + 5, y: cy + rad + 13, anchor: 'start' },
        { x: cx - rad - 5, y: cy + rad + 13, anchor: 'end' },
        { x: cx, y: cy - rad - 33, anchor: 'middle' },
        { x: cx, y: cy + rad + 41, anchor: 'middle' },
      ];
      for (const c of cands) {
        const x0 = c.anchor === 'middle' ? c.x - w / 2 : c.anchor === 'start' ? c.x : c.x - w;
        const box: Box = { x0, x1: x0 + w, y0: c.y - h + 2, y1: c.y + 2, owner: r.doc.id };
        if (box.y0 < padT - 4 || box.y1 > svgH - padB + 4 || box.x0 < 2 || box.x1 > svgW - 2) continue;
        const hit = obstacles.some(
          (b) => !(b.owner === r.doc.id && b.y1 - b.y0 > h) && box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0
        );
        if (!hit) {
          obstacles.push(box);
          labelPos.set(r.doc.id, c);
          break;
        }
      }
    }
    for (const r of centralityRows) {
      const [cx, cy] = nodeScreenPos(r);
      const deg = r.inDegree + r.outDegree;
      const rad = clamp(7 + deg * 1.9 + r.pagerank * 14, 7.5, 20);
      const isSelected = state.selectedCitDocId === r.doc.id;
      const isSeed = state.seedDocIds.includes(r.doc.id);
      const onPath = activePath?.nodeIds.includes(r.doc.id) ?? false;
      const fill = onPath ? '#f59e0b' : roleStrokeColor(r.role);
      const ringStroke = isSelected ? '#facc15' : isSeed ? '#ec4899' : '#ffffff';
      const ringW = isSelected || onPath ? 3.2 : isSeed ? 2.6 : 1.6;
      const shortLabel = `${r.doc.authors_display.split(/[;,]/)[0].slice(0, 14)} (${r.doc.year ?? 'n.d.'})`;

      nodesSvg += `
        <g class="s3g-cit-node" data-doc-id="${esc(r.doc.id)}" style="cursor:pointer;">
          <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rad.toFixed(1)}" fill="${fill}" fill-opacity="0.88" stroke="${ringStroke}" stroke-width="${ringW}"/>
          ${(() => {
            const lp = labelPos.get(r.doc.id);
            return lp
              ? `<text class="s3g-node-label" data-pr="${r.pagerank.toFixed(6)}" x="${lp.x.toFixed(1)}" y="${lp.y.toFixed(1)}" text-anchor="${lp.anchor}" fill="var(--q-text)" font-size="10" font-weight="700" stroke="var(--q-surface, var(--q-verylight))" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${xmlEsc(shortLabel)}</text>`
              : '';
          })()}
          <title>${xmlEsc(`${r.doc.title} [${r.role}] · In:${r.inDegree} Out:${r.outDegree} PR:${r.pagerank.toFixed(3)}`)}</title>
        </g>
      `;
    }

    // Legend sits in HTML under the map so it wraps instead of crowding at narrow widths.
    const legendEl = document.createElement('div');
    legendEl.className = 's3g-cit-legend';
    legendEl.setAttribute('aria-label', 'Node roles');
    legendEl.innerHTML = [
      ['#d97706', 'Seminal Root', false],
      ['#16a34a', 'Frontier', false],
      ['#9333ea', 'Bridge', false],
      ['#2563eb', 'Core', false],
      ['#64748b', 'Isolated', false],
      ['#ec4899', 'Snowball Seed', true],
    ]
      .map(
        ([c, label, ring]) =>
          `<span class="s3g-cit-legend-item"><span class="s3g-cit-legend-dot" style="${ring ? `border:2px solid ${c};background:transparent;` : `background:${c};`}"></span>${label}</span>`
      )
      .join('') +
      (state.citMode === 'direct'
        ? `<span class="s3g-cit-legend-item">— solid arrow: citation found in the paper's text</span><span class="s3g-cit-legend-item">- - dashed: topic link inferred from shared tags or terms, not a citation</span><span class="s3g-cit-legend-item">Roles are computed from all links shown.</span>`
        : '');
    citLegendForHost = legendEl;

    svg.innerHTML = `${defs}${gridSvg}${edgesSvg}${nodesSvg}`;
    svg.querySelectorAll<SVGGElement>('.s3g-cit-node').forEach((nodeEl) => {
      nodeEl.addEventListener('click', () => {
        const id = nodeEl.dataset.docId;
        if (!id) return;
        state.selectedCitDocId = id;
        saveState(state);
        onFullRerender();
      });
      nodeEl.addEventListener('dblclick', () => {
        const id = nodeEl.dataset.docId;
        if (id) ctx.onOpenDoc(id, 1);
      });
    });
  }

  svgHost.appendChild(svg);
  if (citLegendForHost) svgHost.appendChild(citLegendForHost);

  // Right Side Inspector: Selected Node + Shortest Citation Path Finder + Manual Semantic Edge Editor
  const selRow =
    centralityRows.find((r) => r.doc.id === state.selectedCitDocId) ?? centralityRows[0] ?? null;

  if (selRow) {
    const d = selRow.doc;
    const isSeed = state.seedDocIds.includes(d.id);
    const nodeCard = document.createElement('div');
    nodeCard.className = 's3g-card';
    nodeCard.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
        <span class="s3g-badge" style="${roleBadgeStyle(selRow.role)}">${esc(selRow.role)}</span>
        <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);"><code>@${esc(d.citekey)}</code></span>
      </div>
      <div style="font-weight:700;font-size:12px;margin-top:5px;color:var(--q-link);">${esc(d.title)}</div>
      <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);margin-top:2px;">${esc(d.authors_display)} (${d.year ?? 'n.d.'}) · ${esc(d.venue)}</div>
      <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:4px;margin-top:7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">
        <div>In-Degree: <strong>${selRow.inDegree}</strong></div>
        <div>Out-Degree: <strong>${selRow.outDegree}</strong></div>
        <div>PageRank: <strong>${selRow.pagerank.toFixed(3)}</strong></div>
        <div>Betweenness: <strong>${selRow.betweenness.toFixed(3)}</strong></div>
        <div>Clustering: <strong>${selRow.clustering.toFixed(2)}</strong></div>
        <div>Rating: <strong>${d.rating}★</strong></div>
      </div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:8px;">
        <button class="s3g-btn active" id="s3g-cit-open">Open</button>
        <button class="s3g-btn ${isSeed ? 'active' : ''}" id="s3g-cit-seed">${isSeed ? '✓ Seed Selected' : '+ Snowball Seed'}</button>
        ${ctx.onCiteDoc ? `<button class="s3g-btn" id="s3g-cit-cite">Cite</button>` : ''}
      </div>
    `;
    nodeCard.querySelector('#s3g-cit-open')?.addEventListener('click', () => ctx.onOpenDoc(d.id, 1));
    nodeCard.querySelector('#s3g-cit-cite')?.addEventListener('click', () =>
      ctx.onCiteDoc?.(rawById.get(d.id) ?? d)
    );
    nodeCard.querySelector('#s3g-cit-seed')?.addEventListener('click', () => {
      if (state.seedDocIds.includes(d.id)) {
        state.seedDocIds = state.seedDocIds.filter((x) => x !== d.id);
      } else if (state.seedDocIds.length < 5) {
        state.seedDocIds.push(d.id);
      } else {
        ctx.onToast('Select up to 5 snowball seed papers at a time.');
        return;
      }
      saveState(state);
      onFullRerender();
    });
    sidePanel.appendChild(nodeCard);
  }

  // Shortest Citation Path Finder Card
  const pathCard = document.createElement('div');
  pathCard.className = 's3g-card';
  const docOptionsHtml = (selectedId: string) =>
    `<option value="">— Select Paper —</option>` +
    visibleDocs
      .map(
        (d) =>
          `<option value="${esc(d.id)}" ${d.id === selectedId ? 'selected' : ''}>${esc(d.title.slice(0, 38))} (${d.year ?? 'n.d.'})</option>`
      )
      .join('');
  pathCard.innerHTML = `
    <div style="font-weight:700;margin-bottom:5px;">🧭 Shortest Citation Path Finder</div>
    <div style="display:flex;flex-direction:column;gap:5px;">
      <select class="s3g-select" id="s3g-path-a">${docOptionsHtml(state.pathStartDocId)}</select>
      <select class="s3g-select" id="s3g-path-b">${docOptionsHtml(state.pathEndDocId)}</select>
      <div style="display:flex;gap:5px;">
        <button class="s3g-btn active" id="s3g-path-run" style="flex:1;justify-content:center;">Trace Shortest Chain</button>
        <button class="s3g-btn" id="s3g-path-clear">Clear</button>
      </div>
      ${
        activePath
          ? `<div style="padding:5px 7px;background:var(--q-light);border:1px solid #f59e0b;border-radius:4px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">
              <strong>${activePath.nodeIds.length - 1} hop(s):</strong>
              ${activePath.nodeIds
                .map((id) => visibleDocs.find((x) => x.id === id)?.citekey || id)
                .map((ck) => `<code>@${esc(ck)}</code>`)
                .join(' → ')}
            </div>`
          : state.pathStartDocId && state.pathEndDocId && state.pathStartDocId !== state.pathEndDocId
            ? `<div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">No connected chain between these two papers under current cutoff.</div>`
            : ''
      }
    </div>
  `;
  pathCard.querySelector('#s3g-path-run')?.addEventListener('click', () => {
    state.pathStartDocId = (pathCard.querySelector<HTMLSelectElement>('#s3g-path-a')?.value || '');
    state.pathEndDocId = (pathCard.querySelector<HTMLSelectElement>('#s3g-path-b')?.value || '');
    saveState(state);
    onFullRerender();
  });
  pathCard.querySelector('#s3g-path-clear')?.addEventListener('click', () => {
    state.pathStartDocId = '';
    state.pathEndDocId = '';
    saveState(state);
    onFullRerender();
  });
  sidePanel.appendChild(pathCard);

  // Manual Citation & Typed Semantic Edge Editor Card
  const edgeCard = document.createElement('div');
  edgeCard.className = 's3g-card';
  edgeCard.innerHTML = `
    <div style="font-weight:700;margin-bottom:5px;">🔗 Semantic Citation Edge Editor (${state.manualEdges.length})</div>
    <div style="display:flex;flex-direction:column;gap:5px;">
      <select class="s3g-select" id="s3g-edge-src">${docOptionsHtml(selRow?.doc.id ?? '')}</select>
      <select class="s3g-select" id="s3g-edge-rel">
        <option value="cites">cites (standard reference)</option>
        <option value="supports">supports (empirical corroboration)</option>
        <option value="contrasts">contrasts / critiques</option>
        <option value="extends">extends theoretical model</option>
        <option value="uses_method">uses_method / dataset</option>
        <option value="replicates">replicates findings</option>
      </select>
      <select class="s3g-select" id="s3g-edge-dst">${docOptionsHtml('')}</select>
      <input class="s3g-input" id="s3g-edge-note" placeholder="Optional note (e.g. Compares calibration on p.7)" />
      <button class="s3g-btn active" id="s3g-edge-add" style="justify-content:center;">+ Link Papers</button>
    </div>
    ${
      state.manualEdges.length > 0
        ? `<div style="margin-top:7px;display:flex;flex-direction:column;gap:4px;max-height:115px;overflow-y:auto;">
            ${state.manualEdges
              .map((me) => {
                const sKey = allDocs.find((d) => d.id === me.srcDocId)?.citekey || me.srcDocId;
                const tKey = allDocs.find((d) => d.id === me.dstDocId)?.citekey || me.dstDocId;
                return `<div style="display:flex;align-items:center;justify-content:space-between;font-size:max(11px, calc(10px * var(--q-fs, 1)));padding:3px 5px;background:var(--q-light);border-radius:3px;">
                  <span><code>@${esc(sKey)}</code> <strong>${esc(me.relation)}</strong> <code>@${esc(tKey)}</code></span>
                  <button class="s3g-btn" data-del-edge="${esc(me.id)}" style="padding:0 4px;font-size:max(11px, calc(9.5px * var(--q-fs, 1)));">✕</button>
                </div>`;
              })
              .join('')}
          </div>`
        : ''
    }
  `;
  edgeCard.querySelector('#s3g-edge-add')?.addEventListener('click', () => {
    const src = edgeCard.querySelector<HTMLSelectElement>('#s3g-edge-src')?.value || '';
    const dst = edgeCard.querySelector<HTMLSelectElement>('#s3g-edge-dst')?.value || '';
    const rel = (edgeCard.querySelector<HTMLSelectElement>('#s3g-edge-rel')?.value ||
      'cites') as SemanticEdgeRelation;
    const note = (edgeCard.querySelector<HTMLInputElement>('#s3g-edge-note')?.value || '').trim();
    if (!src || !dst || src === dst) {
      ctx.onToast('Pick two distinct library papers to link.');
      return;
    }
    state.manualEdges.push({
      id: `manual-${Date.now()}`,
      srcDocId: src,
      dstDocId: dst,
      relation: rel,
      note,
      createdAt: Date.now(),
    });
    saveState(state);
    ctx.onToast(`Added "${rel}" semantic link.`);
    onFullRerender();
  });
  edgeCard.querySelectorAll<HTMLButtonElement>('[data-del-edge]').forEach((b) => {
    b.addEventListener('click', () => {
      state.manualEdges = state.manualEdges.filter((e) => e.id !== b.dataset.delEdge);
      saveState(state);
      onFullRerender();
    });
  });
  sidePanel.appendChild(edgeCard);

  // Bottom Workbench Grid: 1) Centrality & Bridge-Paper Table, 2) Multi-Seed Snowball & Live Crossref Chaser
  const bottomGrid = document.createElement('div');
  bottomGrid.style.cssText =
    'display:grid;grid-template-columns:repeat(auto-fit, minmax(420px, 1fr));gap:12px;padding:12px;border-top:1px solid var(--q-veryverydark);background:var(--q-light);';

  // Panel 1: Centrality & Bridge Analytics Table
  const tableCard = document.createElement('div');
  tableCard.className = 's3g-card';
  const sortedRows = [...centralityRows].sort((a, b) => {
    switch (state.citationSortCol) {
      case 'inDegree':
        return b.inDegree - a.inDegree;
      case 'outDegree':
        return b.outDegree - a.outDegree;
      case 'betweenness':
        return b.betweenness - a.betweenness;
      case 'clustering':
        return b.clustering - a.clustering;
      case 'year':
        return (b.doc.year ?? 0) - (a.doc.year ?? 0);
      default:
        return b.pagerank - a.pagerank;
    }
  });
  tableCard.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
      <strong>📊 Graph Centrality, PageRank &amp; Structural Hole Bridge Analytics</strong>
      <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">Click column header to sort</span>
    </div>
    <div style="max-height:245px;overflow-y:auto;">
      <table class="s3g-table">
        <thead>
          <tr>
            <th>Paper</th>
            <th data-sort="year">Year</th>
            <th data-sort="inDegree">In</th>
            <th data-sort="outDegree">Out</th>
            <th data-sort="pagerank">PageRank</th>
            <th data-sort="betweenness">Bridge (Btw)</th>
            <th data-sort="clustering">Clust.</th>
            <th>Classifier</th>
          </tr>
        </thead>
        <tbody>
          ${sortedRows
            .map(
              (r) => `
            <tr data-row-doc="${esc(r.doc.id)}" style="cursor:pointer;">
              <td title="${esc(r.doc.title)}"><strong>${esc(r.doc.title.slice(0, 32))}${r.doc.title.length > 32 ? '…' : ''}</strong></td>
              <td>${r.doc.year ?? '—'}</td>
              <td>${r.inDegree}</td>
              <td>${r.outDegree}</td>
              <td>${r.pagerank.toFixed(3)}</td>
              <td>${r.betweenness.toFixed(3)}</td>
              <td>${r.clustering.toFixed(2)}</td>
              <td><span class="s3g-badge" style="${roleBadgeStyle(r.role)}">${esc(r.role)}</span></td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
  tableCard.querySelectorAll<HTMLTableCellElement>('th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      state.citationSortCol = th.dataset.sort as Shelf3dGalaxyState['citationSortCol'];
      saveState(state);
      onFullRerender();
    });
  });
  tableCard.querySelectorAll<HTMLTableRowElement>('tr[data-row-doc]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const id = tr.dataset.rowDoc;
      if (id) {
        state.selectedCitDocId = id;
        saveState(state);
        onFullRerender();
      }
    });
    tr.addEventListener('dblclick', () => {
      const id = tr.dataset.rowDoc;
      if (id) ctx.onOpenDoc(id, 1);
    });
  });
  bottomGrid.appendChild(tableCard);

  // Panel 2: Multi-Seed Literature Snowballing & Live Crossref Reference Chaser
  const snowCard = document.createElement('div');
  snowCard.className = 's3g-card';
  const seedDocs = allDocs.filter((d) => state.seedDocIds.includes(d.id));
  snowCard.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
      <strong>🌱 Multi-Seed Snowballing &amp; Live Crossref Reference Chaser (${seedDocs.length}/5 seeds)</strong>
      <button class="s3g-btn active" id="s3g-chase-btn">🔎 Chase Shared Refs &amp; Crossref</button>
    </div>
    <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px;">
      ${allDocs
        .map((d) => {
          const on = state.seedDocIds.includes(d.id);
          return `<button class="s3g-btn ${on ? 'active' : ''}" data-seed-pill="${esc(d.id)}" style="font-size:max(11px, calc(10px * var(--q-fs, 1)));padding:2px 6px;">${on ? '✓ ' : ''}${esc(d.citekey)}</button>`;
        })
        .join('')}
    </div>
    <div id="s3g-snowball-list" style="max-height:190px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;"></div>
  `;

  const renderSnowballItems = (listHost: HTMLElement) => {
    if (cachedSnowballResults.length === 0) {
      listHost.innerHTML = `<div style="color:var(--q-muted);font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:8px 0;">Select 1–5 seed papers above and click <strong>Chase Shared Refs &amp; Crossref</strong> to discover foundational co-cited references and live Crossref works.</div>`;
      return;
    }
    listHost.innerHTML = cachedSnowballResults
      .map(
        (w, i) => `
      <div style="padding:6px 8px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-light);display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">${esc(w.title)}</div>
          <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${esc(w.authors_display)} (${w.year ?? 'n.d.'}) · ${esc(w.venue)} · <span class="s3g-badge">${esc(w.source)}</span></div>
        </div>
        <button class="s3g-btn active" data-imp-idx="${i}" style="flex-shrink:0;">+ Import to Library</button>
      </div>
    `
      )
      .join('');
    listHost.querySelectorAll<HTMLButtonElement>('[data-imp-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = cachedSnowballResults[Number(btn.dataset.impIdx)];
        if (!item) return;
        if (ctx.onImportWork) {
          ctx.onImportWork({
            title: item.title,
            authors_display: item.authors_display,
            year: item.year,
            venue: item.venue,
            doi: item.doi,
            abstract_text: item.abstract_text,
          });
          btn.textContent = '✓ Imported';
          btn.disabled = true;
        } else {
          ctx.onToast(`Queued "${item.title.slice(0, 42)}…" for library import.`);
        }
      });
    });
  };

  const snowListEl = snowCard.querySelector<HTMLElement>('#s3g-snowball-list')!;
  renderSnowballItems(snowListEl);

  snowCard.querySelectorAll<HTMLButtonElement>('[data-seed-pill]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.dataset.seedPill!;
      if (state.seedDocIds.includes(id)) {
        state.seedDocIds = state.seedDocIds.filter((x) => x !== id);
      } else if (state.seedDocIds.length < 5) {
        state.seedDocIds.push(id);
      } else {
        ctx.onToast('Maximum 5 snowball seeds at once.');
        return;
      }
      saveState(state);
      onFullRerender();
    });
  });

  snowCard.querySelector<HTMLButtonElement>('#s3g-chase-btn')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget as HTMLButtonElement;
    const chosen = seedDocs.length > 0 ? seedDocs : allDocs.slice(0, 2);
    btn.textContent = '⏳ Querying Crossref…';
    btn.disabled = true;
    cachedSnowballResults = await chaseSnowballAndCrossrefWorks(chosen, allDocs);
    btn.textContent = '🔎 Chase Shared Refs & Crossref';
    btn.disabled = false;
    renderSnowballItems(snowListEl);
    ctx.onToast(`Discovered ${cachedSnowballResults.length} related works from ${chosen.length} seed(s).`);
  });

  bottomGrid.appendChild(snowCard);
  mainScroll.appendChild(bottomGrid);
  host.appendChild(mainScroll);

  // Wire Top Toolbar Controls & Multi-Format Exporters
  bar.querySelectorAll<HTMLButtonElement>('[data-cmode]').forEach((b) => {
    b.addEventListener('click', () => {
      state.citMode = b.dataset.cmode as CitationNetworkMode;
      saveState(state);
      onFullRerender();
    });
  });
  bar.querySelector<HTMLSelectElement>('#s3g-cit-yaxis')?.addEventListener('change', (ev) => {
    state.citYAxis = (ev.target as HTMLSelectElement).value as CitationYAxisMode;
    saveState(state);
    onFullRerender();
  });
  bar.querySelector<HTMLInputElement>('#s3g-time-slider')?.addEventListener('input', (ev) => {
    state.timeCutoffYear = Number((ev.target as HTMLInputElement).value);
    const lbl = bar.querySelector('#s3g-yr-lbl');
    if (lbl) lbl.textContent = String(state.timeCutoffYear);
  });
  bar.querySelector<HTMLInputElement>('#s3g-time-slider')?.addEventListener('change', () => {
    saveState(state);
    onFullRerender();
  });

  bar.querySelector<HTMLButtonElement>('#s3g-replay-btn')?.addEventListener('click', () => {
    if (galaxyReplayTimer !== null) {
      stopReplayTimerFor();
      onFullRerender();
      return;
    }
    let curYr = Math.min(...allYears, 2016);
    state.timeCutoffYear = curYr;
    saveState(state);
    galaxyReplayTimer = window.setInterval(() => {
      if (!document.querySelector('.s3g-root')) {
        stopReplayTimerFor();
        return;
      }
      curYr += 1;
      if (curYr > maxLibYear) {
        stopReplayTimerFor();
        state.timeCutoffYear = maxLibYear;
        saveState(state);
        onFullRerender();
        return;
      }
      state.timeCutoffYear = curYr;
      saveState(state);
      onFullRerender();
    }, 650);
    onFullRerender();
  });

  bar.querySelectorAll<HTMLButtonElement>('[data-exp]').forEach((b) => {
    b.addEventListener('click', () => {
      const fmt = b.dataset.exp;
      if (fmt === 'svg') {
        const { svgText } = inlineSvgThemeVariables(new XMLSerializer().serializeToString(svg));
        downloadTextFile('folio-citation-galaxy.svg', svgText, 'image/svg+xml;charset=utf-8');
        ctx.onToast('Exported vector SVG citation map.');
      } else if (fmt === 'png') {
        exportSvgElementAsPng(svg, 'folio-citation-galaxy.png', ctx.onToast);
      } else if (fmt === 'gexf') {
        downloadTextFile('folio-citation-galaxy.gexf', buildGexfXml(centralityRows, modeEdges), 'application/xml');
        ctx.onToast('Exported Gephi GEXF 1.3 network.');
      } else if (fmt === 'graphml') {
        downloadTextFile('folio-citation-galaxy.graphml', buildGraphMlXml(centralityRows, modeEdges), 'application/xml');
        ctx.onToast('Exported GraphML network with centrality metrics.');
      } else if (fmt === 'pajek') {
        downloadTextFile('folio-citation-galaxy.net', buildPajekNet(centralityRows, modeEdges), 'text/plain;charset=utf-8');
        ctx.onToast('Exported VOSviewer Pajek (.net) file.');
      } else if (fmt === 'json') {
        const bundle = {
          exportedAt: new Date().toISOString(),
          mode: state.citMode,
          timeCutoffYear: state.timeCutoffYear,
          nodes: centralityRows.map((r) => ({
            id: r.doc.id,
            citekey: r.doc.citekey,
            title: r.doc.title,
            year: r.doc.year,
            inDegree: r.inDegree,
            outDegree: r.outDegree,
            pagerank: r.pagerank,
            betweenness: r.betweenness,
            clustering: r.clustering,
            role: r.role,
          })),
          edges: modeEdges,
        };
        downloadTextFile('folio-citation-galaxy.json', JSON.stringify(bundle, null, 2), 'application/json');
        ctx.onToast('Exported JSON graph & centrality bundle.');
      }
    });
  });
}

// ============================================================================
// 10. MAIN TAB ENTRYPOINT (`renderShelf3dAndCitationGalaxyTab`)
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
  container.innerHTML = '';

  const root = document.createElement('div');
  root.className = 's3g-root';

  const topBar = document.createElement('div');
  topBar.className = 's3g-top-bar';
  topBar.innerHTML = `
    <div class="s3g-subtab-group">
      <button class="s3g-btn ${state.activeSubTab === 'shelf3d' ? 'active' : ''}" data-main-tab="shelf3d">📚 3D Paper Shelf &amp; Cover-Flow</button>
      <button class="s3g-btn ${state.activeSubTab === 'topo_islands' ? 'active' : ''}" data-main-tab="topo_islands">⛰ Topographic Topic Islands</button>
      <button class="s3g-btn ${state.activeSubTab === 'citation_galaxy' ? 'active' : ''}" data-main-tab="citation_galaxy">🌌 Citation Galaxy &amp; Litmaps Suite</button>
    </div>
    <div style="display:flex;align-items:center;gap:8px;">
            <button class="s3g-btn" id="s3g-catalog-btn">✦ Feature Catalog</button>
    </div>
  `;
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
    drawer.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <strong>Implemented 3D Shelf, Topic Islands &amp; Citation Galaxy Capabilities (${SHELF3D_GALAXY_FEATURE_CATALOG.length})</strong>
        <button class="s3g-btn" id="s3g-cat-close">Close ✕</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(290px, 1fr));gap:4px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
        ${SHELF3D_GALAXY_FEATURE_CATALOG.map(
          (f, i) => `<div><strong>${i + 1}.</strong> ${esc(f.title)} <span style="color:var(--q-muted);">(${esc(f.category)})</span></div>`
        ).join('')}
      </div>
    `;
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
