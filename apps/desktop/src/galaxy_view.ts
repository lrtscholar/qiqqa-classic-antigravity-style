// Citation Galaxy UI: galaxy, co-authorship, heatmap, snowballing and paths.
import {
  buildDirectCitationEdges,
  buildGexfXml,
  buildGraphMlXml,
  buildPajekNet,
  computeCentralityAnalytics,
  computeDerivedModeEdges,
  findShortestCitationPath,
} from './galaxy_engine';
import type { DiscoveredSnowballWork, PaperRoleBadge } from './galaxy_engine';
import { saveState } from './shelf3d_state';
import type {
  CitationNetworkMode,
  CitationYAxisMode,
  SemanticEdgeRelation,
  Shelf3dGalaxyState,
} from './shelf3d_state';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import { clamp, downloadDataUrl, downloadTextFile, effectiveDoc, esc } from './shelf3d_util';
import { drawCitationTimelineMap, roleStrokeColor } from './galaxy_view_timeline';
import { drawCoauthorshipNetwork, drawKeywordHeatmap } from './galaxy_view_networks';
import { appendReferenceListsButton, findRelatedWork } from './galaxy_view_refs';
import { loadRefCache } from './citation_refs';
import { html, setHtml } from './html_util';
import { edgeIntentFields, wireIntentSuggestion } from './galaxy_view_intent';

const EDGE_RELATIONS: SemanticEdgeRelation[] = ['cites', 'supports', 'contrasts', 'extends', 'uses_method', 'replicates'];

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


function exportSvgElementAsPng(svgEl: SVGSVGElement, filename: string, onToast: (m: string) => void): void {
  const serializer = new XMLSerializer();
  const { svgText, surfaceBg } = inlineSvgThemeVariables(serializer.serializeToString(svgEl));
  const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    // A true 2x snapshot: twice the chart's own size, keeping its aspect ratio.
    const vb = svgEl.viewBox.baseVal;
    const box = svgEl.getBoundingClientRect();
    const baseW = vb && vb.width > 0 ? vb.width : box.width || 800;
    const baseH = vb && vb.height > 0 ? vb.height : box.height || 480;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(baseW * 2);
      canvas.height = Math.round(baseH * 2);
      const g = canvas.getContext('2d');
      if (!g) {
        onToast('PNG export failed: this window could not open a drawing canvas.');
        return;
      }
      g.fillStyle = surfaceBg;
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      downloadDataUrl(filename, canvas.toDataURL('image/png'));
      onToast(`Exported a 2x PNG (${canvas.width}×${canvas.height}): ${filename}`);
    } catch (e) {
      onToast(`PNG export failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      URL.revokeObjectURL(url);
    }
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
  const refCache = loadRefCache();
  const directEdges = buildDirectCitationEdges(visibleDocs, state.manualEdges, refCache);
  // Rankings, roles, coupling and paths use citations only; inferred topic links are display-only.
  const citationOnlyEdges = directEdges.filter((e) => e.relation !== 'topic');
  const modeEdges =
    state.citMode === 'direct'
      ? directEdges
      : computeDerivedModeEdges(visibleDocs, citationOnlyEdges, state.citMode, refCache);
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
  setHtml(bar, html`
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
  `);
  host.appendChild(bar);
  appendReferenceListsButton(bar, allDocs, ctx.onToast, onFullRerender);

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
    drawCoauthorshipNetwork({ onFullRerender, state, svg, svgH, svgW, visibleDocs });
  } else if (state.citMode === 'keyword_heatmap') {
    drawKeywordHeatmap({ ctx, onFullRerender, state, svg, svgH, svgW, visibleDocs });
  } else {
    citLegendForHost = drawCitationTimelineMap({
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
    setHtml(nodeCard, html`
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
        <span class="s3g-badge" style="${roleBadgeStyle(selRow.role)}">${selRow.role}</span>
        <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);"><code>@${d.citekey}</code></span>
      </div>
      <div style="font-weight:700;font-size:12px;margin-top:5px;color:var(--q-link);">${d.title}</div>
      <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);margin-top:2px;">${d.authors_display} (${d.year ?? 'n.d.'}) · ${d.venue}</div>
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
        ${ctx.onCiteDoc ? html`<button class="s3g-btn" id="s3g-cit-cite">Cite</button>` : ''}
      </div>
    `);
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
    html`<option value="">— Select Paper —</option>${visibleDocs.map(
      (d) =>
        html`<option value="${d.id}" ${d.id === selectedId ? 'selected' : ''}>${d.title.slice(0, 38)} (${d.year ?? 'n.d.'})</option>`
    )}`;
  setHtml(pathCard, html`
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
          ? html`<div style="padding:5px 7px;background:var(--q-light);border:1px solid #f59e0b;border-radius:4px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">
              <strong>${activePath.nodeIds.length - 1} hop(s):</strong>
              ${activePath.nodeIds
                .map((id) => visibleDocs.find((x) => x.id === id)?.citekey || id)
                .map((ck, i) => html`${i > 0 ? ' → ' : ''}<code>@${ck}</code>`)}
            </div>`
          : state.pathStartDocId && state.pathEndDocId && state.pathStartDocId !== state.pathEndDocId
            ? html`<div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">No connected chain between these two papers under current cutoff.</div>`
            : ''
      }
    </div>
  `);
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
  setHtml(edgeCard, html`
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
      <button class="s3g-btn lc-intent-suggest" id="s3g-edge-suggest" title="Read the first paper's PDF and suggest supporting, contrasting or mentioning from the sentences that cite the second">Suggest type from PDF</button>
      <div id="s3g-edge-suggestion" aria-live="polite"></div>
      <input class="s3g-input" id="s3g-edge-note" aria-label="Note for this link (optional)" placeholder="Optional note (e.g. Compares calibration on p.7)" />
      <button class="s3g-btn active" id="s3g-edge-add" style="justify-content:center;">+ Link Papers</button>
    </div>
    ${
      state.manualEdges.length > 0
        ? html`<div style="margin-top:7px;display:flex;flex-direction:column;gap:4px;max-height:115px;overflow-y:auto;">
            ${state.manualEdges
              .map((me) => {
                const sKey = allDocs.find((d) => d.id === me.srcDocId)?.citekey || me.srcDocId;
                const tKey = allDocs.find((d) => d.id === me.dstDocId)?.citekey || me.dstDocId;
                return html`<div style="display:flex;align-items:center;justify-content:space-between;font-size:max(11px, calc(10px * var(--q-fs, 1)));padding:3px 5px;background:var(--q-light);border-radius:3px;">
                  <span><code>@${sKey}</code> <select class="s3g-select lc-intent-rel" data-edge-rel="${me.id}" aria-label="${`Link type for @${sKey} to @${tKey}`}">${EDGE_RELATIONS.map((r) => html`<option value="${r}" ${r === me.relation ? 'selected' : ''}>${r}</option>`)}</select>${me.intentSource === 'suggested' ? html` <span class="lc-intent-tag" title="Suggested from cue words in the citing sentence below. Not certain: change the type if it is wrong.">suggested</span>` : ''} <code>@${tKey}</code>${me.evidence ? html`<q class="lc-intent-edge-quote" tabindex="0">${me.evidence}</q>` : ''}</span>
                  <button class="s3g-btn" data-del-edge="${me.id}" style="padding:0 4px;font-size:max(11px, calc(9.5px * var(--q-fs, 1)));" aria-label="${`Remove the link @${sKey} to @${tKey}`}" title="${`Remove the link @${sKey} to @${tKey}`}">✕</button>
                </div>`;
              })
              }
          </div>`
        : ''
    }
  `);
  const currentSuggestion = wireIntentSuggestion(edgeCard, allDocs, ctx.onToast);
  edgeCard.querySelectorAll<HTMLSelectElement>('[data-edge-rel]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const edge = state.manualEdges.find((e) => e.id === sel.dataset.edgeRel);
      if (!edge) return;
      edge.relation = sel.value as SemanticEdgeRelation;
      if (edge.intentSource) edge.intentSource = 'user';
      saveState(state);
      onFullRerender();
    });
  });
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
      ...edgeIntentFields(currentSuggestion(), src, dst, rel),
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
  setHtml(tableCard, html`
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
              (r) => html`
            <tr data-row-doc="${r.doc.id}" style="cursor:pointer;">
              <td title="${r.doc.title}"><strong>${r.doc.title.slice(0, 32)}${r.doc.title.length > 32 ? '…' : ''}</strong></td>
              <td>${r.doc.year ?? '—'}</td>
              <td>${r.inDegree}</td>
              <td>${r.outDegree}</td>
              <td>${r.pagerank.toFixed(3)}</td>
              <td>${r.betweenness.toFixed(3)}</td>
              <td>${r.clustering.toFixed(2)}</td>
              <td><span class="s3g-badge" style="${roleBadgeStyle(r.role)}">${r.role}</span></td>
            </tr>
          `
            )
            }
        </tbody>
      </table>
    </div>
  `);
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
  setHtml(snowCard, html`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
      <strong>🌱 Find related work (${seedDocs.length}/5 seed papers)</strong>
      <button class="s3g-btn active" id="s3g-chase-btn" title="Seeds with a DOI: the works their reference lists cite and the works that cite them (OpenAlex). Seeds without one: a Crossref keyword search. Needs an internet connection.">🔎 Find related work</button>
    </div>
    <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px;">
      ${allDocs
        .map((d) => {
          const on = state.seedDocIds.includes(d.id);
          return html`<button class="s3g-btn ${on ? 'active' : ''}" data-seed-pill="${d.id}" style="font-size:max(11px, calc(10px * var(--q-fs, 1)));padding:2px 6px;">${on ? '✓ ' : ''}${d.citekey}</button>`;
        })
        }
    </div>
    <div id="s3g-snowball-list" style="max-height:190px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;"></div>
  `);

  const renderSnowballItems = (listHost: HTMLElement) => {
    if (cachedSnowballResults.length === 0) {
      setHtml(listHost, html`<div style="color:var(--q-muted);font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:8px 0;">Pick 1–5 seed papers above, then press <strong>Find related work</strong>. For seeds with a DOI, Folio follows their real references and citing papers on OpenAlex; for others it runs a Crossref keyword search, whose results are suggestions to check, not citations.</div>`);
      return;
    }
    listHost.innerHTML = cachedSnowballResults
      .map(
        (w, i) => `
      <div style="padding:6px 8px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-light);display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">${esc(w.title)}</div>
          <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${esc(w.authors_display || 'Authors not listed')} (${w.year ?? 'n.d.'})${w.venue ? ` · ${esc(w.venue)}` : ''} · <span class="s3g-badge" title="OpenAlex: seed papers that cite this work or that it cites. Crossref search: seed papers sharing a word with its title.">${w.seedOverlapCount} of ${seedDocs.length || 1} seeds connect</span></div>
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
    btn.textContent = '⏳ Searching…';
    btn.disabled = true;
    const found = await findRelatedWork(chosen, allDocs);
    cachedSnowballResults = found.works;
    btn.textContent = '🔎 Find related work';
    btn.disabled = false;
    renderSnowballItems(snowListEl);
    ctx.onToast(found.message);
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
