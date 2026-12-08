// Citation Galaxy co-authorship network and keyword co-occurrence heatmap views.

import type { DocRecord } from './bridge';
import { extractDocTokens } from './shelf3d_landscape';
import { saveState } from './shelf3d_state';
import type { Shelf3dGalaxyState } from './shelf3d_state';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import { esc, xmlEsc } from './shelf3d_util';

/** Draws the co-authorship collaboration network into the SVG. */
export function drawCoauthorshipNetwork({
  onFullRerender,
  state,
  svg,
  svgH,
  svgW,
  visibleDocs,
}: {
  onFullRerender: () => void;
  state: Shelf3dGalaxyState;
  svg: SVGSVGElement;
  svgH: number;
  svgW: number;
  visibleDocs: DocRecord[];
}) {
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
}

/** Draws the keyword co-occurrence heatmap into the SVG. */
export function drawKeywordHeatmap({
  ctx,
  onFullRerender,
  state,
  svg,
  svgH,
  svgW,
  visibleDocs,
}: {
  ctx: Shelf3dGalaxyCtx;
  onFullRerender: () => void;
  state: Shelf3dGalaxyState;
  svg: SVGSVGElement;
  svgH: number;
  svgW: number;
  visibleDocs: DocRecord[];
}) {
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
}
