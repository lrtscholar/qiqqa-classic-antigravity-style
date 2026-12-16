// Interactive Local Citation Network (petgraph PageRank + Leiden communities + co-citation +
// bibliographic coupling) & Real Rust Expedition c-TF-IDF + YAKE AutoTags Renderers.

import { escapeHtml } from './html_util';
import type { CitationNetworkDto, DocRecord, ExpeditionDto } from './bridge';
import type { AutoTagRuleState } from './settings';

const COMMUNITY_PALETTE = [
  '#9a3412',
  '#1d4ed8',
  '#166534',
  '#a16207',
  '#7e22ce',
  '#0f766e',
  '#be123c',
];


export interface RenderedGraphNode {
  work_key: string;
  label: string;
  x: number;
  y: number;
  rad: number;
  color: string;
  in_degree: number;
  out_degree: number;
  pagerank: number;
  community_id: number;
}

export function drawLiveCitationNetwork(
  canvas: HTMLCanvasElement,
  network: CitationNetworkDto | null,
  selectedKey: string | null
): RenderedGraphNode[] {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(r.width * dpr));
  canvas.height = Math.max(1, Math.floor(r.height * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  ctx.save();
  ctx.scale(dpr, dpr);
  const style = getComputedStyle(document.documentElement);
  ctx.fillStyle = style.getPropertyValue('--bg-canvas').trim();
  ctx.fillRect(0, 0, r.width, r.height);

  const rendered: RenderedGraphNode[] = [];
  let edges: [number, number][] = [];
  let isExampleGraph = false;

  if (network && network.analysis.nodes.length > 0) {
    const rawNodes = network.analysis.nodes;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of rawNodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    const spanX = Math.max(1e-3, maxX - minX);
    const spanY = Math.max(1e-3, maxY - minY);
    const padX = 90;
    const padY = 64;
    const usableW = Math.max(120, r.width - padX * 2);
    const usableH = Math.max(120, r.height - padY * 2);
    const idxByKey = new Map<string, number>();

    rawNodes.forEach((n, idx) => {
      idxByKey.set(n.work_key, idx);
      const sx =
        rawNodes.length === 1
          ? r.width / 2
          : padX + ((n.x - minX) / spanX) * usableW;
      const sy =
        rawNodes.length === 1
          ? r.height / 2
          : padY + ((n.y - minY) / spanY) * usableH;
      const rad = Math.max(14, Math.min(34, 15 + n.pagerank * 65 + n.in_degree * 2));
      const label =
        network.labels[n.work_key] ||
        network.labels[n.work_key.toLowerCase()] ||
        (n.work_key.length > 30 ? `${n.work_key.slice(0, 30)}…` : n.work_key);
      rendered.push({
        work_key: n.work_key,
        label,
        x: sx,
        y: sy,
        rad,
        color: COMMUNITY_PALETTE[n.community_id % COMMUNITY_PALETTE.length],
        in_degree: n.in_degree,
        out_degree: n.out_degree,
        pagerank: n.pagerank,
        community_id: n.community_id,
      });
    });

    for (const e of network.edges) {
      const a = idxByKey.get(e.citing_work_key);
      const b = idxByKey.get(e.cited_work_key);
      if (a !== undefined && b !== undefined && a !== b) {
        edges.push([a, b]);
      }
    }
  } else {
    // Example graph when the library has no citation links yet; it is labelled as an example on the canvas.
    isExampleGraph = true;
    const demo = [
      { key: 'wozniak1994', label: 'Wozniak (1994) SM-2', rx: 0.16, ry: 0.45, rad: 22, c: 0, pr: 0.21, inn: 3, out: 0 },
      { key: 'ye2022', label: 'Ye et al. (2022) FSRS', rx: 0.40, ry: 0.28, rad: 29, c: 0, pr: 0.29, inn: 2, out: 2 },
      { key: 'ahrens2022', label: 'Ahrens (2022) Smart Notes', rx: 0.40, ry: 0.68, rad: 21, c: 1, pr: 0.16, inn: 2, out: 1 },
      { key: 'vandeschoot2021', label: 'van de Schoot (2021) ASReview', rx: 0.66, ry: 0.30, rad: 26, c: 2, pr: 0.18, inn: 2, out: 1 },
      { key: 'woelfle2019', label: 'Wölfle (2019) Local CitNet', rx: 0.66, ry: 0.68, rad: 23, c: 2, pr: 0.14, inn: 1, out: 2 },
      { key: 'liu2025', label: 'Liu (2025) XY-Cut++', rx: 0.86, ry: 0.48, rad: 19, c: 3, pr: 0.11, inn: 0, out: 2 },
    ];
    for (const d of demo) {
      rendered.push({
        work_key: d.key,
        label: d.label,
        x: Math.max(70, Math.min(r.width - 70, d.rx * r.width)),
        y: Math.max(50, Math.min(r.height - 60, d.ry * r.height)),
        rad: d.rad,
        color: COMMUNITY_PALETTE[d.c],
        in_degree: d.inn,
        out_degree: d.out,
        pagerank: d.pr,
        community_id: d.c,
      });
    }
    edges = [
      [1, 0],
      [1, 2],
      [3, 4],
      [4, 2],
      [5, 3],
      [5, 1],
    ];
  }

  const border = style.getPropertyValue('--border-strong').trim();
  const ink = style.getPropertyValue('--ink-primary').trim();

  ctx.strokeStyle = border;
  ctx.lineWidth = 1.4;
  for (const [a, b] of edges) {
    const na = rendered[a];
    const nb = rendered[b];
    if (!na || !nb) continue;
    ctx.beginPath();
    ctx.moveTo(na.x, na.y);
    ctx.lineTo(nb.x, nb.y);
    ctx.stroke();

    // Small directional arrowhead toward cited paper
    const ang = Math.atan2(nb.y - na.y, nb.x - na.x);
    const tipX = nb.x - Math.cos(ang) * (nb.rad + 4);
    const tipY = nb.y - Math.sin(ang) * (nb.rad + 4);
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - 7 * Math.cos(ang - 0.45), tipY - 7 * Math.sin(ang - 0.45));
    ctx.lineTo(tipX - 7 * Math.cos(ang + 0.45), tipY - 7 * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fillStyle = border;
    ctx.fill();
  }

  for (const n of rendered) {
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.rad, 0, Math.PI * 2);
    ctx.fillStyle = n.color;
    ctx.fill();
    if (selectedKey && n.work_key === selectedKey) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = ink;
      ctx.stroke();
    }
    ctx.fillStyle = ink;
    ctx.font = '600 11.5px Georgia, serif';
    ctx.fillText(n.label, Math.max(8, n.x - n.rad - 12), n.y + n.rad + 16);
  }
  if (isExampleGraph) {
    ctx.fillStyle = ink;
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('Example graph: your library has no citation links yet. Import references to see your own.', 12, 20);
  }
  ctx.restore();
  return rendered;
}

export function renderLiveExpeditionHtml(
  docs: DocRecord[],
  rules: AutoTagRuleState,
  liveExpedition: ExpeditionDto | null
): string {
  const hasRealClusters = liveExpedition && liveExpedition.themes.length > 0;

  const cardsHtml = hasRealClusters
    ? liveExpedition.themes
        .map(
          (t, i) => `
        <div class="is-1169661 portal-figure-card">
          <div class="is-bdcedc4">
            Theme ${i + 1} · ${t.doc_indices.length} papers at last run
          </div>
          <div class="is-9619132">
            ${escapeHtml(t.label || `Theme ${i + 1}`)}
          </div>
          <div class="is-761d3ad">
            ${t.top_terms.map(([kw]) => `<span class="tag-pill auto">✦ ${escapeHtml(kw)}</span>`).join('')}
          </div>
          <div class="is-1b74cd8">
            ${t.doc_indices
              .slice(0, 5)
              .map((docIdx) => {
                const did = liveExpedition.doc_order[docIdx] || '';
                const pair = did ? liveExpedition.doc_lookup[did] : undefined;
                const title = pair ? pair[0] : did || `Doc #${docIdx + 1}`;
                const ck = pair ? pair[1] : did.slice(0, 8);
                return `<div>• <strong>${escapeHtml(title.slice(0, 48))}</strong> <code>@${escapeHtml(ck)}</code></div>`;
              })
              .join('')}
          </div>
        </div>`
        )
        .join('')
    : `<div class="is-6e7c0b9 portal-figure-card" data-expedition-empty>
        <div class="is-c2a4a6b">No themes computed yet</div>
        <div class="is-8c79ed1">
          ${
            docs.length === 0
              ? 'Add papers to this library, then press <strong>Recompute Themes &amp; YAKE AutoTags</strong>.'
              : `Press <strong>Recompute Themes &amp; YAKE AutoTags</strong> to analyze up to the first 1,000 papers in this library.`
          }
        </div>
      </div>`;

  return `
    <div class="split-library">
      <div class="is-6f3d7fe pane">
        <div class="is-2060f72 inspector-section">
          <div class="is-ba5de79">
            <h4 class="is-1169661">Expedition Topic Themes (Spherical K-Means + c-TF-IDF · Zero Cloud LLMs)</h4>
            <button class="btn btn-primary" id="btn-run-expedition-rust">Recompute Themes &amp; YAKE AutoTags</button>
          </div>
          <div class="is-77aacd0">
            ${cardsHtml}
          </div>
        </div>
      </div>

      <div class="is-ca7d50c pane">
        <div class="inspector-section">
          <h4>Preferred AutoTags</h4>
          <p class="is-0d8b489">
            Expedition prefers terms found in a title or abstract. Each run selects up to five tags per paper. Rules last for this session.
          </p>
          <div class="is-a6f47a8">
            ${rules.whitelist
              .map(
                (w) =>
                  `<span class="is-3b24baa tag-pill">+ ${escapeHtml(w)}</span>`
              )
              .join('')}
          </div>
          <div class="is-49cd092">
            <input id="input-whitelist-term" aria-label="Term to prefer when matched" class="is-dae59b7 search-input" placeholder="Prefer a term…" />
            <button class="btn" id="btn-add-whitelist">Add</button>
          </div>
        </div>

        <div class="inspector-section">
          <h4>Ignored AutoTags</h4>
          <p class="is-0d8b489">Future runs skip these exact terms, even if preferred. Existing tags stay in place.</p>
          <div class="is-a6f47a8">
            ${rules.blacklist
              .map(
                (b) =>
                  `<span class="is-7b9f4ff tag-pill">− ${escapeHtml(b)}</span>`
              )
              .join('')}
          </div>
          <div class="is-49cd092">
            <input id="input-blacklist-term" aria-label="Term to ignore" class="is-dae59b7 search-input" placeholder="Ignore a term…" />
            <button class="btn" id="btn-add-blacklist">Suppress</button>
          </div>
        </div>
      </div>
    </div>
  `;
}
