// Force-directed vault graph model: nodes, edges and layout for the SVG graph.

import type { DocRecord } from './bridge';
import type { ObsidianVaultState } from './knowledge_types';
import { findNoteByTarget } from './knowledge_md_frontmatter';
import { linkedNotePapers, noteBody, notePaperIndex, vaultRecord, wikiTargets } from './note_sources';

// --- Interactive Force-Directed SVG Graph Engine ---

interface GraphVisualNode {
  id: string;
  label: string;
  kind: 'note' | 'paper' | 'tag';
  x: number;
  y: number;
  degree: number;
  isActive: boolean;
  isOrphan: boolean;
}

interface GraphVisualEdge {
  source: string;
  target: string;
  kind: 'wikilink' | 'cite' | 'tag';
}

export function buildVaultGraphModel(
  obs: ObsidianVaultState,
  docs: DocRecord[], libraryId?: string
): { nodes: GraphVisualNode[]; edges: GraphVisualEdge[] } {
  const nodeMap = new Map<string, GraphVisualNode>();
  const edges: GraphVisualEdge[] = [];
  const index = notePaperIndex(docs, libraryId);

  for (const n of obs.notes) {
    nodeMap.set(`note:${n.id}`, {
      id: `note:${n.id}`,
      label: n.title.length > 28 ? `${n.title.slice(0, 26)}…` : n.title,
      kind: 'note',
      x: 0,
      y: 0,
      degree: 0,
      isActive: n.id === obs.activeNoteId,
      isOrphan: false,
    });
  }

  const sources = new Map<string, Set<string>>();
  if (obs.graphShowPapers) {
    for (const note of obs.notes) sources.set(note.id, linkedNotePapers(vaultRecord(note), index, libraryId));
    // Keep the bounded layout, but never let the first page of a large
    // library crowd a cited paper out of the active note's graph.
    const visible = new Set<string>();
    const include = (ids: Iterable<string>) => {
      for (const id of ids) {
        if (visible.size === 24) break;
        if (index.byId(id)) visible.add(id);
      }
    };
    include(sources.get(obs.activeNoteId) ?? []);
    for (const ids of sources.values()) include(ids);
    if (visible.size < 24) include(docs.map((doc) => doc.id));
    for (const id of visible) {
      const d = index.byId(id)!;
      const ck = d.citekey || d.id.slice(0, 8);
      nodeMap.set(`paper:${d.id}`, {
        id: `paper:${d.id}`,
        label: `@${ck}`,
        kind: 'paper',
        x: 0,
        y: 0,
        degree: 0,
        isActive: false,
        isOrphan: false,
      });
    }
  }

  for (const n of obs.notes) {
    const srcKey = `note:${n.id}`;
    for (const id of sources.get(n.id) ?? []) {
      if (nodeMap.has(`paper:${id}`)) edges.push({ source: srcKey, target: `paper:${id}`, kind: 'cite' });
    }
    for (const target of wikiTargets(noteBody(n))) {
      if (target.startsWith('@')) continue;
      const dst = findNoteByTarget(obs.notes, target);
      if (dst && dst.id !== n.id) edges.push({ source: srcKey, target: `note:${dst.id}`, kind: 'wikilink' });
    }

    // Tags
    if (obs.graphShowTags) {
      for (const tag of n.frontmatter.tags.slice(0, 5)) {
        const tagKey = `tag:${tag.toLowerCase()}`;
        if (!nodeMap.has(tagKey)) {
          nodeMap.set(tagKey, {
            id: tagKey,
            label: `#${tag}`,
            kind: 'tag',
            x: 0,
            y: 0,
            degree: 0,
            isActive: obs.activeTagFilter.toLowerCase() === tag.toLowerCase(),
            isOrphan: false,
          });
        }
        edges.push({ source: srcKey, target: tagKey, kind: 'tag' });
      }
    }
  }

  // Compute note-to-note / paper degree for orphan detection (ignoring tags so true unlinked zettels stand out)
  const structuralDeg = new Map<string, number>();
  for (const e of edges) {
    const a = nodeMap.get(e.source);
    const b = nodeMap.get(e.target);
    if (a) a.degree++;
    if (b) b.degree++;
    if (e.kind !== 'tag') {
      structuralDeg.set(e.source, (structuralDeg.get(e.source) ?? 0) + 1);
      structuralDeg.set(e.target, (structuralDeg.get(e.target) ?? 0) + 1);
    }
  }
  for (const node of nodeMap.values()) {
    if (node.kind === 'note' && (structuralDeg.get(node.id) ?? 0) === 0) {
      node.isOrphan = true;
    }
  }

  // Filter by 1-hop / 2-hop neighborhood or Orphans Only
  let allowedIds = new Set<string>(nodeMap.keys());
  if (obs.graphOrphansOnly) {
    allowedIds = new Set(
      Array.from(nodeMap.values())
        .filter((n) => n.kind === 'note' && n.isOrphan)
        .map((n) => n.id)
    );
  } else if (obs.graphHops === '1' || obs.graphHops === '2') {
    const centerId = `note:${obs.activeNoteId}`;
    const reachable = new Set<string>([centerId]);
    const maxDepth = obs.graphHops === '1' ? 1 : 2;
    for (let step = 0; step < maxDepth; step++) {
      const snapshot = new Set(reachable);
      for (const e of edges) {
        if (snapshot.has(e.source)) reachable.add(e.target);
        if (snapshot.has(e.target)) reachable.add(e.source);
      }
    }
    allowedIds = reachable;
  }

  const finalNodes = Array.from(nodeMap.values()).filter((n) => allowedIds.has(n.id));
  const finalEdges = edges.filter((e) => allowedIds.has(e.source) && allowedIds.has(e.target));

  // Deterministic circular seed + 48 iterations of Fruchterman-Reingold force relaxation
  const W = 820;
  const H = 500;
  finalNodes.forEach((n, idx) => {
    const saved = obs.graphPositions[n.id];
    if (saved) {
      n.x = saved.x;
      n.y = saved.y;
    } else {
      const angle = (2 * Math.PI * idx) / Math.max(1, finalNodes.length);
      const radius = n.isActive ? 10 : n.kind === 'note' ? 145 : 205;
      n.x = W / 2 + Math.cos(angle) * radius;
      n.y = H / 2 + Math.sin(angle) * (radius * 0.78);
    }
  });

  // Relax positions for unsaved nodes
  const unsavedExists = finalNodes.some((n) => !obs.graphPositions[n.id]);
  if (unsavedExists && finalNodes.length > 1) {
    const posIndex = new Map(finalNodes.map((n) => [n.id, n]));
    for (let iter = 0; iter < 42; iter++) {
      const disp = new Map<string, { dx: number; dy: number }>();
      for (const n of finalNodes) disp.set(n.id, { dx: 0, dy: 0 });

      for (let i = 0; i < finalNodes.length; i++) {
        for (let j = i + 1; j < finalNodes.length; j++) {
          const u = finalNodes[i];
          const v = finalNodes[j];
          const dx = u.x - v.x;
          const dy = u.y - v.y;
          const distSq = Math.max(120, dx * dx + dy * dy);
          const dist = Math.sqrt(distSq);
          const repulse = 4800 / distSq;
          const fx = (dx / dist) * repulse;
          const fy = (dy / dist) * repulse;
          disp.get(u.id)!.dx += fx;
          disp.get(u.id)!.dy += fy;
          disp.get(v.id)!.dx -= fx;
          disp.get(v.id)!.dy -= fy;
        }
      }

      for (const e of finalEdges) {
        const u = posIndex.get(e.source);
        const v = posIndex.get(e.target);
        if (!u || !v) continue;
        const dx = v.x - u.x;
        const dy = v.y - u.y;
        const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        const attract = (dist - 115) * 0.045;
        const fx = (dx / dist) * attract;
        const fy = (dy / dist) * attract;
        disp.get(u.id)!.dx += fx;
        disp.get(u.id)!.dy += fy;
        disp.get(v.id)!.dx -= fx;
        disp.get(v.id)!.dy -= fy;
      }

      for (const n of finalNodes) {
        if (obs.graphPositions[n.id]) continue;
        const d = disp.get(n.id)!;
        // Center gravity
        d.dx += (W / 2 - n.x) * 0.025;
        d.dy += (H / 2 - n.y) * 0.025;
        n.x = Math.max(55, Math.min(W - 55, n.x + Math.max(-18, Math.min(18, d.dx))));
        n.y = Math.max(40, Math.min(H - 40, n.y + Math.max(-18, Math.min(18, d.dy))));
      }
    }
  }

  return { nodes: finalNodes, edges: finalEdges };
}
