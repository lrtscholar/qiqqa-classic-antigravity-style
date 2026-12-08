// Citation Galaxy UI: galaxy, co-authorship, heatmap, snowballing and paths.
import type { DocRecord } from './bridge';
import {
  buildDirectCitationEdges,
  buildGexfXml,
  buildGraphMlXml,
  buildPajekNet,
  chaseSnowballAndCrossrefWorks,
  computeCentralityAnalytics,
  computeDerivedModeEdges,
  edgeRelationColor,
  findShortestCitationPath,
} from './galaxy_engine';
import type { DiscoveredSnowballWork, PaperCentralityRow, PaperRoleBadge } from './galaxy_engine';
import { extractDocTokens } from './shelf3d_landscape';
import { saveState } from './shelf3d_state';
import type {
  CitationNetworkMode,
  CitationYAxisMode,
  SemanticEdgeRelation,
  Shelf3dGalaxyState,
} from './shelf3d_state';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import { clamp, downloadDataUrl, downloadTextFile, effectiveDoc, esc, xmlEsc } from './shelf3d_util';
import { buildYearAxis } from './year_axis';

// ============================================================================
// SECTION C (UI): CITATION GALAXY, CO-AUTHORSHIP, HEATMAP, SNOWBALL & PATHS
// ============================================================================

let galaxyReplayTimer: number | null = null;
let cachedSnowballResults: DiscoveredSnowballWork[] = [];

export function stopReplayTimerFor(_host?: HTMLElement): void {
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

export function renderCitationGalaxySubTab(
  host: HTMLElement,
  ctx: Shelf3dGalaxyCtx,
  state: Shelf3dGalaxyState,
  onFullRerender: () => void
): void {
  const allDocs = ctx.docs.map((d) => effectiveDoc(d, state));
  const rawById = new Map(ctx.docs.map((d) => [d.id, d]));

  const allYears = allDocs.map((d) => d.year).filter((y): y is number => typeof y === 'number');
  const minLibYear = Math.min(1990, ...allYears);
  const maxLibYear = Math.max(new Date().getFullYear(), ...allYears);
  state.timeCutoffYear = clamp(state.timeCutoffYear, minLibYear, maxLibYear);

  // Time slider: papers without a year are always shown rather than given a guessed year.
  const visibleDocs = allDocs.filter((d) => d.year == null || d.year <= state.timeCutoffYear);
  const directEdges = buildDirectCitationEdges(visibleDocs, state.manualEdges);
  // Rankings, roles, coupling and paths use citations only; inferred topic links are display-only.
  const citationOnlyEdges = directEdges.filter((e) => e.relation !== 'topic');
  const modeEdges =
    state.citMode === 'direct'
      ? directEdges
      : computeDerivedModeEdges(visibleDocs, citationOnlyEdges, state.citMode);
  const centralityRows = computeCentralityAnalytics(visibleDocs, citationOnlyEdges, state.citYAxis);

  if (state.seedDocIds.length === 0 && allDocs.length > 0) {
    state.seedDocIds = allDocs.slice(0, Math.min(2, allDocs.length)).map((d) => d.id);
  }

  const activePath = findShortestCitationPath(
    visibleDocs,
    modeEdges.filter((e) => e.relation !== 'topic'),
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
  // The map takes the space left after the legend below it, so the legend is never cut off.
  svg.style.cssText = 'width:100%;flex:1 1 0;min-height:300px;display:block;background:var(--q-surface);';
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

    // Nodes keep their year (x) and connectivity (y) positions, then a short relaxation pass pushes
    // apart circles that would overlap (papers from the same year with similar degree).
    const nodeRadius = (r: PaperCentralityRow) => clamp(7 + (r.inDegree + r.outDegree) * 1.9 + r.pagerank * 14, 7.5, 20);
    const relaxed = new Map<string, [number, number]>();
    for (const r of centralityRows) {
      relaxed.set(r.doc.id, [padL + r.xNorm * (svgW - padL - padR), svgH - padB - r.yNorm * (svgH - padT - padB)]);
    }
    // The gap leaves room for the selection and seed rings (up to 5px each) plus clear space.
    for (let iter = 0; iter < 150; iter++) {
      let moved = false;
      for (let a = 0; a < centralityRows.length; a++) {
        for (let b = a + 1; b < centralityRows.length; b++) {
          const pa = relaxed.get(centralityRows[a].doc.id)!;
          const pb = relaxed.get(centralityRows[b].doc.id)!;
          const minD = nodeRadius(centralityRows[a]) + nodeRadius(centralityRows[b]) + 18;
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
    // Gridlines at the papers' own years, matching the ordinal x positions of the nodes.
    const gridAxis = buildYearAxis(visibleDocs.map((d) => d.year));
    const tickYears = gridAxis.years.length > 1 ? gridAxis.ticks(Math.max(3, Math.floor((svgW - padL - padR) / 90))) : [];
    for (const yrVal of tickYears) {
      const frac = 0.04 + gridAxis.position(yrVal) * 0.92;
      const gx = padL + frac * (svgW - padL - padR);
      gridSvg += `<line x1="${gx.toFixed(1)}" y1="${padT}" x2="${gx.toFixed(1)}" y2="${svgH - padB}" stroke="var(--q-veryverydark)" stroke-opacity="0.28" stroke-dasharray="3 3"/>`;
      gridSvg += `<text x="${gx.toFixed(1)}" y="${svgH - 14}" text-anchor="middle" fill="var(--q-muted)" font-size="10.5" font-weight="600">${yrVal}</text>`;
    }
    // The x axis is ordinal (each paper year gets an equal step), so say so and mark every skipped span with an axis break.
    if (gridAxis.years.length > 1) {
      const axisY = svgH - padB;
      const xOf = (yr: number) => padL + (0.04 + gridAxis.position(yr) * 0.92) * (svgW - padL - padR);
      gridSvg += `<line x1="${padL.toFixed(1)}" y1="${axisY}" x2="${(svgW - padR).toFixed(1)}" y2="${axisY}" stroke="var(--q-muted)" stroke-width="1"/>`;
      for (let i = 0; i + 1 < gridAxis.years.length; i++) {
        if (gridAxis.years[i + 1] - gridAxis.years[i] <= 1) continue;
        const bx = (xOf(gridAxis.years[i]) + xOf(gridAxis.years[i + 1])) / 2;
        gridSvg += `<rect x="${(bx - 5).toFixed(1)}" y="${axisY - 6}" width="10" height="12" fill="var(--q-surface)"/>`;
        gridSvg += `<path d="M ${(bx - 6).toFixed(1)} ${axisY + 5} L ${(bx - 2).toFixed(1)} ${axisY - 5} M ${(bx + 2).toFixed(1)} ${axisY + 5} L ${(bx + 6).toFixed(1)} ${axisY - 5}" stroke="var(--q-muted)" stroke-width="1.3" fill="none"><title>${gridAxis.years[i + 1] - gridAxis.years[i] - 1} year(s) skipped</title></path>`;
      }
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
        ? `<span class="s3g-cit-legend-item">— solid arrow: citation found in the paper's text</span><span class="s3g-cit-legend-item">- - dashed: topic link inferred from shared tags or terms, not a citation</span><span class="s3g-cit-legend-item">PageRank, roles and paths use citations only; dashed topic links are ignored.</span>`
        : '') +
      (gridAxis.years.length > 1
        ? `<span class="s3g-cit-legend-item">x axis: paper years in order, not to scale; ⫽ marks skipped years</span>`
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
      <input class="s3g-input" id="s3g-edge-note" aria-label="Note for this link (optional)" placeholder="Optional note (e.g. Compares calibration on p.7)" />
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
      <strong>🌱 Find related work on Crossref (${seedDocs.length}/5 seed papers)</strong>
      <button class="s3g-btn active" id="s3g-chase-btn" title="Searches Crossref with words from the seed papers' tags and titles. Needs an internet connection.">🔎 Search Crossref</button>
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
      listHost.innerHTML = `<div style="color:var(--q-muted);font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:8px 0;">Pick 1–5 seed papers above, then press <strong>Search Crossref</strong>. Folio builds a keyword search from their tags and title words; results are suggestions to check, not citations found in the papers.</div>`;
      return;
    }
    listHost.innerHTML = cachedSnowballResults
      .map(
        (w, i) => `
      <div style="padding:6px 8px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-light);display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">${esc(w.title)}</div>
          <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${esc(w.authors_display || 'Authors not listed')} (${w.year ?? 'n.d.'})${w.venue ? ` · ${esc(w.venue)}` : ''} · <span class="s3g-badge" title="How many seed papers share a word with this title">${w.seedOverlapCount} of ${seedDocs.length || 1} seeds match</span></div>
        </div>
        <button class="s3g-btn active" data-imp-idx="${i}" style="flex-shrink:0;">+ Import to Library</button>
      </div>
    `
      )
      .join('');
    listHost.querySelectorAll<HTMLButtonElement>('[data-imp-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = cachedSnowballResults[Number(btn.dataset.impIdx)];
        if (!item || !ctx.onImportWork) return;
        btn.disabled = true;
        btn.textContent = 'Adding…';
        void ctx
          .onImportWork({
            title: item.title,
            authors_display: item.authors_display,
            year: item.year,
            venue: item.venue,
            doi: item.doi,
            abstract_text: item.abstract_text,
          })
          .then((ok) => {
            btn.textContent = ok ? '✓ In library' : '+ Import to Library';
            btn.disabled = ok;
          });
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
    btn.textContent = '⏳ Searching Crossref…';
    btn.disabled = true;
    const found = await chaseSnowballAndCrossrefWorks(chosen, allDocs);
    cachedSnowballResults = found.works;
    btn.textContent = '🔎 Search Crossref';
    btn.disabled = false;
    renderSnowballItems(snowListEl);
    ctx.onToast(
      found.error
        ? `No results: ${found.error}`
        : `Crossref returned ${found.works.length} work${found.works.length === 1 ? '' : 's'} not yet in your library for "${found.query}".`
    );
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
