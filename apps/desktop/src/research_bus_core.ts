// v1.1.0 Unified Reactive Research Graph — pure core (unit-tested).
//
// Rather than instrumenting every one of the dozens of places where Library, Reader, EPUB, Sniffer
// or batch tools mutate papers, the shell snapshots the research graph (citekeys, tags, reading
// stages, highlights, box notes) and diffs it after each persisted change. The diff yields typed
// events that fan out to the Obsidian literature notes, Notion @Paper relations, Dataview, Anki,
// Synthesis Matrix, Citation Galaxy and Writer Pro bibliographies, each carrying provenance back
// to the exact PDF page and bounding box.

export interface ProvenanceRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Provenance {
  docId: string;
  citekey: string;
  page: number;
  rect?: ProvenanceRect;
  annotationId?: string;
}

export type ResearchEvent =
  | { type: 'highlight.added'; prov: Provenance; text: string; label: string; color: string; comment: string }
  | { type: 'highlight.removed'; prov: Provenance; text: string; label: string }
  | { type: 'highlight.edited'; prov: Provenance; text: string; label: string; comment: string }
  | { type: 'box.added'; prov: Provenance; comment: string }
  | { type: 'box.removed'; prov: Provenance; comment: string }
  | { type: 'doc.tags'; docId: string; citekey: string; added: string[]; removed: string[] }
  | { type: 'doc.stage'; docId: string; citekey: string; from: string; to: string }
  | { type: 'doc.citekey'; docId: string; from: string; to: string };

export interface HighlightSnap {
  id: string;
  page: number;
  text: string;
  label: string;
  color: string;
  comment: string;
  rect?: ProvenanceRect;
}

export interface BoxSnap {
  id: string;
  page: number;
  comment: string;
  rect: ProvenanceRect;
}

export interface DocSnap {
  citekey: string;
  tags: string[];
  stage: string;
  highlights: Record<string, HighlightSnap>;
  boxes: Record<string, BoxSnap>;
}

export type ResearchSnapshot = Record<string, DocSnap>;

export interface SnapshotDocInput {
  id: string;
  citekey: string;
  tags: string[];
  reading_stage: string;
}

export interface SnapshotExtraInput {
  highlights?: {
    id: string;
    page: number;
    text: string;
    semanticLabel: string;
    color: string;
    comment: string;
    rects?: { left?: number; top?: number; width?: number; height?: number; x?: number; y?: number; w?: number; h?: number }[];
  }[];
  boxAnnotations?: { id: string; page: number; left: number; top: number; width: number; height: number; text: string }[];
}

function rectOf(r?: { left?: number; top?: number; width?: number; height?: number; x?: number; y?: number; w?: number; h?: number }): ProvenanceRect | undefined {
  if (!r) return undefined;
  const x = r.left ?? r.x;
  const y = r.top ?? r.y;
  const w = r.width ?? r.w;
  const h = r.height ?? r.h;
  if ([x, y, w, h].some((v) => typeof v !== 'number' || !Number.isFinite(v))) return undefined;
  const round = (v: number) => Math.round(v * 10000) / 10000;
  return { x: round(x!), y: round(y!), w: round(w!), h: round(h!) };
}

export function buildResearchSnapshot(
  docs: SnapshotDocInput[],
  extraOf: (docId: string) => SnapshotExtraInput | undefined
): ResearchSnapshot {
  const out: ResearchSnapshot = {};
  for (const d of docs) {
    const ex = extraOf(d.id);
    const highlights: Record<string, HighlightSnap> = {};
    for (const h of ex?.highlights ?? []) {
      highlights[h.id] = {
        id: h.id,
        page: h.page,
        text: h.text ?? '',
        label: h.semanticLabel ?? '',
        color: h.color ?? '',
        comment: h.comment ?? '',
        rect: rectOf(h.rects?.[0]),
      };
    }
    const boxes: Record<string, BoxSnap> = {};
    for (const b of ex?.boxAnnotations ?? []) {
      boxes[b.id] = { id: b.id, page: b.page, comment: b.text ?? '', rect: rectOf(b)! };
    }
    out[d.id] = {
      citekey: d.citekey ?? '',
      tags: [...(d.tags ?? [])].sort(),
      stage: d.reading_stage ?? '',
      highlights,
      boxes,
    };
  }
  return out;
}

/** Computes the typed events between two snapshots. Documents new to `next` emit nothing (imports). */
export function diffResearchSnapshots(prev: ResearchSnapshot, next: ResearchSnapshot): ResearchEvent[] {
  const events: ResearchEvent[] = [];
  for (const [docId, n] of Object.entries(next)) {
    const p = prev[docId];
    if (!p) continue;
    if (p.citekey && n.citekey && p.citekey !== n.citekey) {
      events.push({ type: 'doc.citekey', docId, from: p.citekey, to: n.citekey });
    }
    const added = n.tags.filter((t) => !p.tags.includes(t));
    const removed = p.tags.filter((t) => !n.tags.includes(t));
    if (added.length || removed.length) events.push({ type: 'doc.tags', docId, citekey: n.citekey, added, removed });
    if (p.stage !== n.stage) events.push({ type: 'doc.stage', docId, citekey: n.citekey, from: p.stage, to: n.stage });

    for (const [hid, h] of Object.entries(n.highlights)) {
      const old = p.highlights[hid];
      const prov: Provenance = { docId, citekey: n.citekey, page: h.page, rect: h.rect, annotationId: hid };
      if (!old) {
        events.push({ type: 'highlight.added', prov, text: h.text, label: h.label, color: h.color, comment: h.comment });
      } else if (old.text !== h.text || old.label !== h.label || old.comment !== h.comment) {
        events.push({ type: 'highlight.edited', prov, text: h.text, label: h.label, comment: h.comment });
      }
    }
    for (const [hid, h] of Object.entries(p.highlights)) {
      if (!n.highlights[hid]) {
        events.push({
          type: 'highlight.removed',
          prov: { docId, citekey: n.citekey, page: h.page, rect: h.rect, annotationId: hid },
          text: h.text,
          label: h.label,
        });
      }
    }
    for (const [bid, b] of Object.entries(n.boxes)) {
      if (!p.boxes[bid]) {
        events.push({ type: 'box.added', prov: { docId, citekey: n.citekey, page: b.page, rect: b.rect, annotationId: bid }, comment: b.comment });
      }
    }
    for (const [bid, b] of Object.entries(p.boxes)) {
      if (!n.boxes[bid]) {
        events.push({ type: 'box.removed', prov: { docId, citekey: n.citekey, page: b.page, rect: b.rect, annotationId: bid }, comment: b.comment });
      }
    }
  }
  return events;
}

// ---------------------------------------------------------------------------
// Provenance deep links: folio://doc/<docId>?page=N&rect=x,y,w,h&ann=<id>
// ---------------------------------------------------------------------------

export function provenanceUrl(p: Provenance): string {
  const q = new URLSearchParams();
  q.set('page', String(Math.max(1, Math.round(p.page || 1))));
  if (p.rect) q.set('rect', [p.rect.x, p.rect.y, p.rect.w, p.rect.h].join(','));
  if (p.annotationId) q.set('ann', p.annotationId);
  return `folio://doc/${encodeURIComponent(p.docId)}?${q.toString()}`;
}

export function parseProvenanceUrl(url: string): Provenance | null {
  const m = /^folio:\/\/doc\/([^?#]+)(?:\?([^#]*))?/.exec(url.trim());
  if (!m) return null;
  const q = new URLSearchParams(m[2] ?? '');
  const page = Number(q.get('page') || '1');
  const rectParts = (q.get('rect') || '').split(',').map(Number);
  return {
    docId: decodeURIComponent(m[1]),
    citekey: '',
    page: Number.isFinite(page) && page >= 1 ? Math.round(page) : 1,
    rect: rectParts.length === 4 && rectParts.every(Number.isFinite) ? { x: rectParts[0], y: rectParts[1], w: rectParts[2], h: rectParts[3] } : undefined,
    annotationId: q.get('ann') || undefined,
  };
}

// ---------------------------------------------------------------------------
// Citekey rename propagation across every suite payload
// ---------------------------------------------------------------------------

const CITEKEY_RE = /^[A-Za-z0-9_:.\-]+$/;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Rewrites citekey references in Markdown/LaTeX/Typst/JSON text: `@old`, `[[@old]]`, `[@old; …]`,
 * `\cite{a,old}` / `\citep{old}` and JSON `"citekey":"old"` fields. Word boundaries prevent
 * `@smith2020` from touching `@smith2020b`.
 */
export function rewriteCitekeyInText(text: string, from: string, to: string): { text: string; count: number } {
  if (!from || !to || from === to || !CITEKEY_RE.test(from) || !CITEKEY_RE.test(to)) return { text, count: 0 };
  let count = 0;
  const f = escapeRe(from);
  let out = text.replace(new RegExp(`@${f}(?![A-Za-z0-9_:\\-]|\\.[A-Za-z0-9])`, 'g'), () => {
    count++;
    return `@${to}`;
  });
  out = out.replace(/\\(cite[a-zA-Z]*|parencite|textcite|autocite)(\[[^\]]*\])*\{([^}]*)\}/g, (all, cmd: string, opts: string | undefined, keys: string) => {
    const parts = keys.split(',');
    let changed = false;
    const next = parts.map((k) => {
      if (k.trim() === from) {
        changed = true;
        count++;
        return k.replace(from, to);
      }
      return k;
    });
    return changed ? `\\${cmd}${opts ?? ''}{${next.join(',')}}` : all;
  });
  out = out.replace(new RegExp(`("citekey"\\s*:\\s*")${f}(")`, 'g'), (_m, a: string, b: string) => {
    count++;
    return `${a}${to}${b}`;
  });
  return { text: out, count };
}

/** Applies a citekey rename to every JSON/text payload; returns only the changed entries. */
export function rewriteCitekeyAcrossPayloads(
  payloads: Record<string, string>,
  from: string,
  to: string,
  libraryId = 'default'
): { changed: Record<string, string>; total: number } {
  const changed: Record<string, string> = {};
  let total = 0;
  for (const [k, v] of Object.entries(payloads)) {
    // Project drafts have a typed per-library path. Recovery copies and exact
    // source material (including original annotation text) are never rewritten.
    if (k.includes('__unreadable_') || /^folio_(?:research_|focus_|clip_stack_|qiqqa_doc_extra_|browser_catalogs_)/.test(k)) continue;
    const catalog = /:((?:lib|bundle|intranet)-[a-z0-9-]+)$/.exec(k)?.[1];
    if (catalog && catalog !== libraryId) continue;
    if (!catalog && libraryId !== 'default' && /^folio_(?:synthesis_matrix_|library_collections_|smart_collections_)/.test(k)) continue;
    // Payloads are JSON: rewrite inside the serialized string, then verify it still parses.
    const r = rewriteCitekeyInText(v, from, to);
    if (r.count > 0) {
      try {
        JSON.parse(r.text);
      } catch {
        if (v.trim().startsWith('{') || v.trim().startsWith('[')) continue;
      }
      changed[k] = r.text;
      total += r.count;
    }
  }
  return { changed, total };
}

// ---------------------------------------------------------------------------
// Semantic highlight colour → Synthesis Matrix column
// ---------------------------------------------------------------------------

export function matrixColumnForLabel(label: string): string | null {
  const l = label.toLowerCase();
  if (l.includes('method')) return 'methodology';
  if (l.includes('dataset') || l.includes('sample') || l.includes('code')) return 'dataset';
  if (l.includes('result') || l.includes('evidence') || l.includes('finding') || l.includes('key claim')) return 'metric';
  if (l.includes('critique') || l.includes('caveat') || l.includes('limit')) return 'limitations';
  if (l.includes('question') || l.includes('objective')) return 'objective';
  return null;
}

export function removeBulletFromCell(value: string, text: string): string {
  const needle = text.trim();
  if (!needle) return value;
  const lines = value.split('\n').filter((ln) => ln.replace(/^•\s*/, '').trim() !== needle);
  return lines.join('\n').replace(/^•\s*/, '').trim();
}
