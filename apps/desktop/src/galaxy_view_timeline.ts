// Citation Galaxy timeline map: chronological citation layout with directed, coupling and co-citation arcs, role legend and node wiring.

import type { DocRecord } from './bridge';
import { edgeRelationColor } from './galaxy_engine';
import type { ComputedCitationEdge, PaperCentralityRow, PaperRoleBadge } from './galaxy_engine';
import { saveState } from './shelf3d_state';
import type { Shelf3dGalaxyState } from './shelf3d_state';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import { clamp, esc, xmlEsc } from './shelf3d_util';
import { buildYearAxis } from './year_axis';
import { html, rawHtml, setHtml } from './html_util';

/** Draws the citation timeline into the SVG and returns the role legend to show under it. */
export function drawCitationTimelineMap({
  activePath,
  centralityRows,
  ctx,
  modeEdges,
  onFullRerender,
  padB,
  padL,
  padR,
  padT,
  state,
  svg,
  svgH,
  svgW,
  visibleDocs,
}: {
  activePath: { nodeIds: string[]; edgeIds: Set<string>; } | null;
  centralityRows: PaperCentralityRow[];
  ctx: Shelf3dGalaxyCtx;
  modeEdges: ComputedCitationEdge[];
  onFullRerender: () => void;
  padB: number;
  padL: number;
  padR: number;
  padT: number;
  state: Shelf3dGalaxyState;
  svg: SVGSVGElement;
  svgH: number;
  svgW: number;
  visibleDocs: DocRecord[];
}): HTMLElement | null {
  let legendForHost: HTMLElement | null = null;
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
      <g class="is-3b6a3a6 s3g-cit-node" data-doc-id="${esc(r.doc.id)}">
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rad.toFixed(1)}" fill="${fill}" fill-opacity="0.88" stroke="${ringStroke}" stroke-width="${ringW}"/>
        ${(() => {
          const lp = labelPos.get(r.doc.id);
          return lp
            ? `<text class="s3g-node-label" data-pr="${r.pagerank.toFixed(6)}" x="${lp.x.toFixed(1)}" y="${lp.y.toFixed(1)}" text-anchor="${lp.anchor}" fill="var(--q-text)" font-size="10" font-weight="700" stroke="var(--q-surface, var(--q-verylight))" stroke-width="6" stroke-linejoin="round" stroke-opacity="0.92" paint-order="stroke">${xmlEsc(shortLabel)}</text>`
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
  legendForHost = legendEl;

  setHtml(svg, html`${rawHtml(defs)}${rawHtml(gridSvg)}${rawHtml(edgesSvg)}${rawHtml(nodesSvg)}`);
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
  return legendForHost;
}

export function roleStrokeColor(role: PaperRoleBadge): string {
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
