// Topic Islands: the 2.5D / 3D topographic knowledge landscape.
import type { DocRecord } from './bridge';
import { saveState } from './shelf3d_state';
import type { Shelf3dGalaxyState, TopoElevationMode } from './shelf3d_state';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import { clamp, deterministicHash, effectiveDoc, esc, stageRibbonColor } from './shelf3d_util';

// ============================================================================
// SECTION B: 2.5D / 3D TOPOGRAPHIC KNOWLEDGE LANDSCAPE (`Topic Islands`)
// ============================================================================

export const STOPWORDS = new Set([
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

export function extractDocTokens(doc: DocRecord): Map<string, number> {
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

export function renderTopoIslandsSubTab(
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
