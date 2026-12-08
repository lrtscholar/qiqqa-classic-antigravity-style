// Citation graph engine: centrality, paths, Crossref lookups and exports.
import { fetchScholarlyJson } from './scholarly_fetch';
import { citationPairs, refSetOf, type RefCache } from './citation_refs_core';
import type { DocRecord } from './bridge';
import { extractDocTokens } from './shelf3d_landscape';
import type {
  CitationNetworkMode,
  CitationYAxisMode,
  ManualCitationEdge,
  SemanticEdgeRelation,
} from './shelf3d_state';
import { clamp, deterministicHash, xmlEsc } from './shelf3d_util';
import { buildYearAxis } from './year_axis';

// ============================================================================
// SECTION C (ENGINE): CITATION GRAPH, CENTRALITY, PATHS, CROSSREF & EXPORTS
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
  source: 'Crossref search' | 'OpenAlex references and citations';
  seedOverlapCount: number;
}

export function edgeRelationColor(rel: ComputedCitationEdge['relation']): string {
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

export function buildDirectCitationEdges(
  docs: DocRecord[],
  manualEdges: ManualCitationEdge[],
  refCache?: RefCache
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

  // 2. Citations listed in the papers' own bibliographies (OpenAlex reference lists)
  if (refCache) {
    for (const [src, dst] of citationPairs(docs.map((d) => ({ docId: d.id, doi: d.doi })), refCache)) {
      const key = `${src}->${dst}`;
      if (pairSeen.has(key)) continue;
      pairSeen.add(key);
      out.push({
        id: `ref-cite-${src}-${dst}`,
        src,
        dst,
        relation: 'cites',
        weight: 2.0,
        note: "Cites it: listed in the paper's references (OpenAlex)",
        isManual: false,
      });
    }
  }

  // 3. Explicit text/portal citekey/author mentions + chronological topical citation inference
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

export function computeDerivedModeEdges(
  docs: DocRecord[],
  directEdges: ComputedCitationEdge[],
  mode: CitationNetworkMode,
  refCache?: RefCache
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
    // Reference sets built once per paper, not once per pair. A paper whose list OpenAlex
    // returned empty has no usable bibliography: it falls back to the estimate like an unfetched one.
    const refSets = new Map<string, Set<string> | null>();
    for (const d of docs) {
      const set = refCache ? refSetOf(d.doi, refCache) : null;
      refSets.set(d.id, set && set.size > 0 ? set : null);
    }
    for (let i = 0; i < docs.length; i++) {
      for (let j = i + 1; j < docs.length; j++) {
        const a = docs[i];
        const b = docs[j];
        // With both reference lists known, coupling counts shared references (the real
        // measure); otherwise it falls back to shared tags and in-library citations, and says so.
        const refsA = refSets.get(a.id)!;
        const refsB = refSets.get(b.id)!;
        const real = Boolean(refsA && refsB);
        const setA = real ? refsA! : outTargets.get(a.id)!;
        const setB = real ? refsB! : outTargets.get(b.id)!;
        let shared = 0;
        for (const item of setA) if (setB.has(item)) shared++;
        if (shared > 0) {
          derived.push({
            id: `bib-${a.id}-${b.id}`,
            src: a.id,
            dst: b.id,
            relation: 'bib_coupling',
            weight: shared,
            note: real
              ? `Bibliographic coupling: ${shared} shared reference${shared === 1 ? '' : 's'} (OpenAlex)`
              : `Coupling estimate: ${shared} shared tag${shared === 1 ? '' : 's'} or cited paper${shared === 1 ? '' : 's'} (reference lists not fetched)`,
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

export function computeCentralityAnalytics(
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
  const yearAxis = buildYearAxis(docs.map((d) => d.year));
  const maxPr = Math.max(...pr, 0.001);
  const maxDegAll = Math.max(0, ...docs.map((_, i) => inDeg[i] + outDeg[i]));
  const maxDeg = Math.max(maxDegAll, 1);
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
    // Ordinal years: each distinct year gets an equal step (see year_axis.ts).
    const xNorm =
      yearAxis.years.length > 1
        ? clamp(0.04 + yearAxis.position(doc.year) * 0.92 + jitter * 0.5, 0.04, 0.96)
        : clamp(0.15 + (i / Math.max(1, n - 1)) * 0.7, 0.06, 0.94);

    // When every paper has the same score (for example no citations yet), centre them vertically.
    let rawY = maxDegAll === 0 ? 0.5 : totalDeg / maxDeg;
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

export function findShortestCitationPath(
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

/**
 * Crossref keyword search built from the seed papers' tags and title words. This is a related-work
 * search, not reference-list snowballing: Crossref does not return the seeds' reference lists here.
 * Nothing is invented when the network is unavailable; the caller gets the error instead.
 */
export async function chaseSnowballAndCrossrefWorks(
  seeds: DocRecord[],
  existingDocs: DocRecord[]
): Promise<{ works: DiscoveredSnowballWork[]; query: string; error: string | null }> {
  const existingTitles = new Set(existingDocs.map((d) => d.title.toLowerCase().trim()));
  const existingDois = new Set(existingDocs.map((d) => (d.doi ?? '').toLowerCase()).filter(Boolean));
  const seedTermSets = seeds.map((sd) => {
    const terms = [
      ...[...sd.tags, ...sd.auto_tags].slice(0, 3),
      ...sd.title.split(/\W+/).filter((w) => w.length > 4).slice(0, 3),
    ].map((t) => t.toLowerCase());
    return new Set(terms);
  });
  const query = [...new Set(seedTermSets.flatMap((st) => [...st]))].slice(0, 6).join(' ');
  if (!query) return { works: [], query, error: 'The seed papers have no tags or title words to search with.' };

  const works: DiscoveredSnowballWork[] = [];
  try {
    const json = await fetchScholarlyJson<CrossrefApiMessage>(
      `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=12`,
      { timeoutMs: 8000 }
    );
    for (const item of json.message?.items ?? []) {
      const title = (item.title?.[0] || '').replace(/\s+/g, ' ').trim();
      if (!title || existingTitles.has(title.toLowerCase())) continue;
      if (item.DOI && existingDois.has(item.DOI.toLowerCase())) continue;
      const authors = (item.author ?? [])
        .slice(0, 4)
        .map((a) => (a.family && a.given ? `${a.family}, ${a.given}` : a.family || ''))
        .filter(Boolean)
        .join('; ');
      const titleLower = title.toLowerCase();
      const overlap = seedTermSets.filter((st) => [...st].some((t) => titleLower.includes(t))).length;
      works.push({
        id: `cr-${item.DOI || works.length}`,
        title,
        authors_display: authors,
        year: item.issued?.['date-parts']?.[0]?.[0] ?? null,
        venue: item['container-title']?.[0] || '',
        doi: item.DOI ?? null,
        abstract_text: (item.abstract || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        source: 'Crossref search',
        seedOverlapCount: overlap,
      });
    }
    return { works, query, error: null };
  } catch (err) {
    return { works, query, error: `Crossref could not be searched (${err instanceof Error ? err.message : String(err)}).` };
  }
}

// Multi-Format Exporters: GEXF, GraphML, Pajek (.net), JSON
export function buildGexfXml(rows: PaperCentralityRow[], edges: ComputedCitationEdge[]): string {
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

export function buildGraphMlXml(rows: PaperCentralityRow[], edges: ComputedCitationEdge[]): string {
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

export function buildPajekNet(rows: PaperCentralityRow[], edges: ComputedCitationEdge[]): string {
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
