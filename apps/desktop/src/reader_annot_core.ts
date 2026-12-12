// Pure core for the reader sidebar (unit-tested, no DOM): one flat list of a document's
// annotations (highlights, underlines, strikethroughs, squiggles, box notes, callouts and ink),
// search and facet filters over it, annotation deep links, the "Add to note" Markdown, and the
// user's own outline entries for PDFs that have none.

import type { DocExtraUserMeta, NormalizedPageRect, PdfBoxAnnotationItem, PdfHighlightItem, PdfInkStrokeItem, UserOutlineEntry } from './qiqqa_doc_extra';
import { activePdfId } from './pdf_file_details';

export type ReaderAnnotKind = 'highlight' | 'underline' | 'strike' | 'squiggly' | 'box' | 'callout' | 'ink';

export const ANNOT_KIND_LABELS: Record<ReaderAnnotKind, string> = {
  highlight: 'Highlight',
  underline: 'Underline',
  strike: 'Strikethrough',
  squiggly: 'Squiggly',
  box: 'Box note',
  callout: 'Callout',
  ink: 'Ink',
};

export interface ReaderAnnot {
  /** Unique within the document: `hl:<id>`, `box:<id>` or `ink:<page>:<index>`. */
  key: string;
  /** The stored item's id (ink strokes have none, so their key is used). */
  sourceId: string;
  kind: ReaderAnnotKind;
  page: number;
  /** Lower-case `#rrggbb` when the stored colour is a hex colour. */
  color: string;
  /** Quoted text (highlights) or the note text (box notes). */
  text: string;
  /** The user's comment on a highlight. */
  comment: string;
  tags: string[];
  createdAt: string;
  /** Bounding box as page fractions, when known. */
  bbox: NormalizedPageRect | null;
}

export function normHex(c: string): string {
  const s = (c || '').trim().toLowerCase();
  const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (m3) return `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}`;
  return s;
}

export function unionRect(rects: NormalizedPageRect[]): NormalizedPageRect | null {
  if (!rects.length) return null;
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const x of rects) {
    l = Math.min(l, x.left);
    t = Math.min(t, x.top);
    r = Math.max(r, x.left + x.width);
    b = Math.max(b, x.top + x.height);
  }
  return { left: l, top: t, width: r - l, height: b - t };
}

function pointsBox(points: { x: number; y: number }[]): NormalizedPageRect | null {
  if (!points.length) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const l = Math.min(...xs);
  const t = Math.min(...ys);
  return { left: l, top: t, width: Math.max(...xs) - l, height: Math.max(...ys) - t };
}

/** Every annotation of a document, sorted by page and then top-to-bottom. */
export function collectReaderAnnotations(extra: DocExtraUserMeta): ReaderAnnot[] {
  const out: ReaderAnnot[] = [];
  for (const h of extra.highlights ?? []) {
    if (h.cfi) continue; // EPUB highlights have no page geometry in the PDF reader.
    const style = h.style ?? 'highlight';
    out.push({
      key: `hl:${h.id}`,
      sourceId: h.id,
      kind: style,
      page: h.page,
      color: normHex(h.color),
      text: h.text ?? '',
      comment: h.comment ?? '',
      tags: Array.isArray(h.tags) ? h.tags : [],
      createdAt: h.createdAt ?? '',
      bbox: unionRect(h.rects ?? []),
    });
  }
  for (const b of extra.boxAnnotations ?? []) {
    out.push({
      key: `box:${b.id}`,
      sourceId: b.id,
      kind: b.calloutAnchor ? 'callout' : 'box',
      page: b.page,
      color: normHex(b.color),
      text: b.text || b.extractedText || '',
      comment: '',
      tags: Array.isArray(b.tags) ? b.tags : [],
      createdAt: b.createdAt ?? '',
      bbox: { left: b.left, top: b.top, width: b.width, height: b.height },
    });
  }
  for (const [pageKey, strokes] of Object.entries(extra.inkStrokes ?? {})) {
    const page = Number(pageKey);
    if (!Number.isFinite(page) || !Array.isArray(strokes)) continue;
    strokes.forEach((s, i) => {
      if (!s || !Array.isArray(s.points) || s.points.length < 2) return;
      const key = `ink:${page}:${i}`;
      out.push({ key, sourceId: key, kind: 'ink', page, color: normHex(s.color), text: '', comment: '', tags: [], createdAt: '', bbox: pointsBox(s.points) });
    });
  }
  return out.sort((a, b) => a.page - b.page || (a.bbox?.top ?? 0) - (b.bbox?.top ?? 0) || (a.bbox?.left ?? 0) - (b.bbox?.left ?? 0));
}

export interface AnnotFilter {
  query: string;
  colors: string[];
  tags: string[];
  kinds: ReaderAnnotKind[];
}

export function emptyAnnotFilter(): AnnotFilter {
  return { query: '', colors: [], tags: [], kinds: [] };
}

function fold(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Search matches every word of the query in the text, comment, tags or kind label. Within a
 * facet (colours, tags, kinds) any selected value matches; across facets all must match.
 */
export function filterReaderAnnotations(list: ReaderAnnot[], f: AnnotFilter): ReaderAnnot[] {
  const words = fold(f.query).split(/\s+/).filter(Boolean);
  const colors = new Set(f.colors.map(normHex));
  const tags = new Set(f.tags.map((t) => t.toLowerCase()));
  const kinds = new Set(f.kinds);
  return list.filter((a) => {
    if (colors.size && !colors.has(a.color)) return false;
    if (kinds.size && !kinds.has(a.kind)) return false;
    if (tags.size && !a.tags.some((t) => tags.has(t.toLowerCase()))) return false;
    if (!words.length) return true;
    const hay = fold(`${a.text} ${a.comment} ${a.tags.join(' ')} ${ANNOT_KIND_LABELS[a.kind]} p${a.page}`);
    return words.every((w) => hay.includes(w));
  });
}

export interface AnnotFacets {
  colors: { color: string; count: number }[];
  tags: { tag: string; count: number }[];
  kinds: { kind: ReaderAnnotKind; count: number }[];
}

export function annotationFacets(list: ReaderAnnot[]): AnnotFacets {
  const colors = new Map<string, number>();
  const tags = new Map<string, number>();
  const kinds = new Map<ReaderAnnotKind, number>();
  for (const a of list) {
    if (a.color) colors.set(a.color, (colors.get(a.color) ?? 0) + 1);
    for (const t of new Set(a.tags)) tags.set(t, (tags.get(t) ?? 0) + 1);
    kinds.set(a.kind, (kinds.get(a.kind) ?? 0) + 1);
  }
  const order = Object.keys(ANNOT_KIND_LABELS) as ReaderAnnotKind[];
  return {
    colors: [...colors].map(([color, count]) => ({ color, count })).sort((a, b) => b.count - a.count || a.color.localeCompare(b.color)),
    tags: [...tags].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
    kinds: order.filter((k) => kinds.has(k)).map((kind) => ({ kind, count: kinds.get(kind)! })),
  };
}

/** Adds or removes a value in a facet list. */
export function toggleFacet<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

/**
 * Deep link to an annotation, in the app's provenance format (research_bus_core parses it and
 * the app opens the paper at the page and flashes the area): folio://doc/<id>?page=N&rect=…&ann=…
 */
export function annotationDeepLink(docId: string, a: Pick<ReaderAnnot, 'page' | 'bbox' | 'sourceId'>, libraryId?: string, pdfId?: string): string {
  const q = new URLSearchParams();
  q.set('page', String(Math.max(1, Math.round(a.page || 1))));
  if (libraryId) q.set('library', libraryId);
  if (pdfId) q.set('pdf', pdfId);
  if (a.bbox) {
    const r = (n: number) => String(Math.round(n * 10000) / 10000);
    q.set('rect', [a.bbox.left, a.bbox.top, a.bbox.width, a.bbox.height].map(r).join(','));
  }
  q.set('ann', a.sourceId);
  return `folio://doc/${encodeURIComponent(docId)}?${q.toString()}`;
}

function oneLine(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Markdown for "Add to note": each annotation as a quote with its page, comment, tags and link. */
export function annotationsToNoteMarkdown(
  doc: { id: string; citekey: string; title: string; browserStoredPdf?: boolean; browserPdfId?: string },
  list: ReaderAnnot[],
  libraryId?: string,
): string {
  const lines: string[] = [`## Annotations from [[@${doc.citekey}]]${doc.title ? ` — ${oneLine(doc.title)}` : ''}`, ''];
  for (const a of list) {
    const link = annotationDeepLink(doc.id, a, libraryId, activePdfId(doc));
    const label = `${ANNOT_KIND_LABELS[a.kind]}, p. ${a.page}`;
    if (a.text.trim()) {
      lines.push(`> ${oneLine(a.text)}`);
      lines.push(`> — [${label}](${link})`);
    } else {
      lines.push(`- [${label}](${link})`);
    }
    if (a.comment.trim()) lines.push('', oneLine(a.comment));
    if (a.tags.length) lines.push('', a.tags.map((t) => `#${t.replace(/\s+/g, '-')}`).join(' '));
    lines.push('');
  }
  return lines.join('\n').trimEnd() + '\n';
}

/** Removes annotations by key from the document's stored data. Returns how many were removed. */
export function deleteAnnotationsByKey(extra: DocExtraUserMeta, keys: string[]): number {
  return deleteAnnotationsWithUndo(extra, keys).count;
}

/** What a delete removed, with each item's former position, so it can be put back. */
export interface AnnotationDeletion {
  count: number;
  /** The document the annotations were deleted from (set by the caller). */
  docId?: string;
  highlights: { index: number; item: PdfHighlightItem }[];
  boxes: { index: number; item: PdfBoxAnnotationItem }[];
  ink: { page: number; index: number; item: PdfInkStrokeItem }[];
}

/** Deletes annotations by key and returns what was removed (for Undo). */
export function deleteAnnotationsWithUndo(extra: DocExtraUserMeta, keys: string[]): AnnotationDeletion {
  const want = new Set(keys);
  const del: AnnotationDeletion = { count: 0, highlights: [], boxes: [], ink: [] };
  const hl = extra.highlights ?? [];
  hl.forEach((h, index) => {
    if (want.has(`hl:${h.id}`)) del.highlights.push({ index, item: h });
  });
  extra.highlights = hl.filter((h) => !want.has(`hl:${h.id}`));
  const bx = extra.boxAnnotations ?? [];
  bx.forEach((b, index) => {
    if (want.has(`box:${b.id}`)) del.boxes.push({ index, item: b });
  });
  extra.boxAnnotations = bx.filter((b) => !want.has(`box:${b.id}`));
  for (const [pageKey, strokes] of Object.entries(extra.inkStrokes ?? {})) {
    const page = Number(pageKey);
    strokes.forEach((item, index) => {
      if (want.has(`ink:${page}:${index}`)) del.ink.push({ page, index, item });
    });
    extra.inkStrokes![page] = strokes.filter((_, i) => !want.has(`ink:${page}:${i}`));
  }
  del.count = del.highlights.length + del.boxes.length + del.ink.length;
  return del;
}

/**
 * Puts deleted annotations back at their former places (marks added since stay; a highlight or
 * box whose id is back already is not added twice). Returns how many were restored.
 */
export function undoAnnotationDeletion(extra: DocExtraUserMeta, del: AnnotationDeletion): number {
  let n = 0;
  const hl = [...(extra.highlights ?? [])];
  for (const { index, item } of del.highlights) {
    if (hl.some((h) => h.id === item.id)) continue;
    hl.splice(Math.min(index, hl.length), 0, item);
    n++;
  }
  extra.highlights = hl;
  const bx = [...(extra.boxAnnotations ?? [])];
  for (const { index, item } of del.boxes) {
    if (bx.some((b) => b.id === item.id)) continue;
    bx.splice(Math.min(index, bx.length), 0, item);
    n++;
  }
  extra.boxAnnotations = bx;
  const ink = { ...(extra.inkStrokes ?? {}) };
  for (const { page, index, item } of del.ink) {
    const list = [...(ink[page] ?? [])];
    list.splice(Math.min(index, list.length), 0, item);
    ink[page] = list;
    n++;
  }
  extra.inkStrokes = ink;
  return n;
}

// ---------------------------------------------------------------------------
// Outline: the PDF's own outline tree, and the user's entries for PDFs without one
// ---------------------------------------------------------------------------

export interface OutlineNode {
  title: string;
  /** Resolved 1-based page, or null when the destination could not be resolved. */
  page: number | null;
  children: OutlineNode[];
  /** Present for user entries (editable). */
  userId?: string;
}

/** Keeps nodes whose title matches every query word, with their ancestors and all descendants. */
export function filterOutline(nodes: OutlineNode[], query: string): OutlineNode[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return nodes;
  const walk = (list: OutlineNode[]): OutlineNode[] => {
    const out: OutlineNode[] = [];
    for (const n of list) {
      const hit = words.every((w) => fold(n.title).includes(w));
      if (hit) out.push(n);
      else {
        const kids = walk(n.children);
        if (kids.length) out.push({ ...n, children: kids });
      }
    }
    return out;
  };
  return walk(nodes);
}

export function countOutline(nodes: OutlineNode[]): number {
  return nodes.reduce((n, x) => n + 1 + countOutline(x.children), 0);
}

/** Drops malformed stored entries and clamps levels so each entry is at most one deeper than the previous. */
export function normalizeUserOutline(raw: unknown): UserOutlineEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: UserOutlineEntry[] = [];
  for (const e of raw as Partial<UserOutlineEntry>[]) {
    if (!e || typeof e.id !== 'string' || typeof e.title !== 'string') continue;
    const page = Math.max(1, Math.round(Number(e.page) || 1));
    const prev = out.length ? out[out.length - 1].level : -1;
    const level = Math.max(0, Math.min(prev + 1, Math.round(Number(e.level) || 0), 6));
    out.push({ id: e.id, title: e.title.trim() || `Page ${page}`, page, level });
  }
  return out;
}

/** Inserts an entry in page order (after existing entries on the same page). */
export function addUserOutlineEntry(list: UserOutlineEntry[], entry: UserOutlineEntry): UserOutlineEntry[] {
  const idx = list.findIndex((e) => e.page > entry.page);
  const next = idx < 0 ? [...list, entry] : [...list.slice(0, idx), entry, ...list.slice(idx)];
  return normalizeUserOutline(next);
}

export function updateUserOutlineEntry(list: UserOutlineEntry[], id: string, patch: Partial<Pick<UserOutlineEntry, 'title' | 'page'>>): UserOutlineEntry[] {
  const cur = list.find((e) => e.id === id);
  if (!cur) return list;
  const changed = { ...cur, ...patch };
  if (patch.page !== undefined && patch.page !== cur.page) {
    return addUserOutlineEntry(list.filter((e) => e.id !== id), changed);
  }
  return normalizeUserOutline(list.map((e) => (e.id === id ? changed : e)));
}

export function removeUserOutlineEntry(list: UserOutlineEntry[], id: string): UserOutlineEntry[] {
  return normalizeUserOutline(list.filter((e) => e.id !== id));
}

export function indentUserOutlineEntry(list: UserOutlineEntry[], id: string, delta: 1 | -1): UserOutlineEntry[] {
  return normalizeUserOutline(list.map((e) => (e.id === id ? { ...e, level: Math.max(0, e.level + delta) } : e)));
}

/** Flat user entries → a tree by level. */
export function userOutlineTree(list: UserOutlineEntry[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: { level: number; node: OutlineNode }[] = [];
  for (const e of normalizeUserOutline(list)) {
    const node: OutlineNode = { title: e.title, page: e.page, children: [], userId: e.id };
    while (stack.length && stack[stack.length - 1].level >= e.level) stack.pop();
    if (stack.length) stack[stack.length - 1].node.children.push(node);
    else roots.push(node);
    stack.push({ level: e.level, node });
  }
  return roots;
}
