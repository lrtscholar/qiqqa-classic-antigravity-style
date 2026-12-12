// Pure core for moving annotations between Folio and the PDF file (unit-tested, no DOM):
// - import: maps PDF.js getAnnotations() data (Highlight, Underline, StrikeOut, Squiggly, Text,
//   FreeText, Square, Ink) to Folio highlights, box notes and ink, with duplicate protection;
// - export: maps Folio's annotations to the records the desktop writer (folio-pdf annot_export)
//   puts into a copy of the PDF as standard annotations.
// Coordinates: Folio stores page fractions of the displayed page (origin top-left, after the
// page's /Rotate, inside its CropBox). normToUser/userToNorm mirror annot_export.rs.

import type { DocExtraUserMeta, NormalizedPageRect, PdfBoxAnnotationItem, PdfHighlightItem, PdfInkStrokeItem, PdfMarkupStyle, PdfSourceTag } from './qiqqa_doc_extra';
import { collectReaderAnnotations, normHex, unionRect, type ReaderAnnot } from './reader_annot_core';

export interface PageGeom {
  /** PDF.js page.view: [x0, y0, x1, y1] (CropBox within MediaBox). */
  view: [number, number, number, number];
  /** 0, 90, 180 or 270 (PDF.js page.rotate). */
  rotate: number;
}

function rot(g: PageGeom): number {
  return ((((Math.round(g.rotate / 90) * 90) % 360) + 360) % 360);
}

export function normToUser(g: PageGeom, nx: number, ny: number): [number, number] {
  const [x0, y0, x1, y1] = g.view;
  const w = x1 - x0;
  const h = y1 - y0;
  switch (rot(g)) {
    case 90:
      return [x0 + ny * w, y0 + nx * h];
    case 180:
      return [x1 - nx * w, y0 + ny * h];
    case 270:
      return [x1 - ny * w, y1 - nx * h];
    default:
      return [x0 + nx * w, y1 - ny * h];
  }
}

export function userToNorm(g: PageGeom, ux: number, uy: number): [number, number] {
  const [x0, y0, x1, y1] = g.view;
  const w = x1 - x0 || 1;
  const h = y1 - y0 || 1;
  switch (rot(g)) {
    case 90:
      return [(uy - y0) / h, (ux - x0) / w];
    case 180:
      return [(x1 - ux) / w, (uy - y0) / h];
    case 270:
      return [(y1 - uy) / h, (x1 - ux) / w];
    default:
      return [(ux - x0) / w, (y1 - uy) / h];
  }
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** The displayed-page box covering user-space points. */
export function userPointsToNormRect(g: PageGeom, pts: [number, number][]): NormalizedPageRect | null {
  if (!pts.length) return null;
  const n = pts.map(([x, y]) => userToNorm(g, x, y));
  const l = clamp01(Math.min(...n.map((p) => p[0])));
  const r = clamp01(Math.max(...n.map((p) => p[0])));
  const t = clamp01(Math.min(...n.map((p) => p[1])));
  const b = clamp01(Math.max(...n.map((p) => p[1])));
  if (r - l <= 0 || b - t <= 0) return null;
  return { left: l, top: t, width: r - l, height: b - t };
}

/** The subset of PDF.js annotation data the importer reads. */
export interface PdfJsAnnotLike {
  id?: string;
  subtype?: string;
  rect?: ArrayLike<number>;
  quadPoints?: ArrayLike<number> | null;
  inkLists?: ArrayLike<number>[] | { x: number; y: number }[][] | null;
  color?: ArrayLike<number> | null;
  contentsObj?: { str?: string } | null;
  titleObj?: { str?: string } | null;
  textContent?: string[] | null;
  overlaidText?: string | null;
  modificationDate?: string | null;
  creationDate?: string | null;
  borderStyle?: { width?: number } | null;
  annotationFlags?: number;
  /** A reply's original (`/IRT`), as a PDF.js id. */
  inReplyTo?: string | null;
  /** A pop-up's annotation (`/Parent`), as a PDF.js id. */
  parentId?: string | null;
}

export type ImportKind = 'highlight' | 'underline' | 'strike' | 'squiggly' | 'note' | 'box' | 'ink';

export type MappedImport =
  | { kind: 'highlight'; item: Omit<PdfHighlightItem, 'id'> }
  | { kind: 'box'; item: Omit<PdfBoxAnnotationItem, 'id'> }
  | { kind: 'ink'; page: number; strokes: PdfInkStrokeItem[] };

const MARKUP_STYLE: Record<string, PdfMarkupStyle> = {
  Highlight: 'highlight',
  Underline: 'underline',
  StrikeOut: 'strike',
  Squiggly: 'squiggly',
};

export const IMPORTABLE_SUBTYPES = ['Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Text', 'FreeText', 'Square', 'Ink'] as const;

export function rgbToHex(c: ArrayLike<number> | null | undefined, fallback = '#ffd400'): string {
  if (!c || c.length < 3) return fallback;
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(Number(n) || 0))).toString(16).padStart(2, '0');
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
}

/** `D:20261210083000Z…` → ISO date-time; '' when it cannot be read. */
export function pdfDateToIso(d: string | null | undefined): string {
  const m = /^D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec((d ?? '').trim());
  if (!m) return '';
  const [, y, mo = '01', da = '01', hh = '00', mi = '00', ss = '00'] = m;
  return `${y}-${mo}-${da}T${hh}:${mi}:${ss}Z`;
}

function quadsToRects(g: PageGeom, qp: ArrayLike<number>): NormalizedPageRect[] {
  const out: NormalizedPageRect[] = [];
  for (let i = 0; i + 7 < qp.length; i += 8) {
    const pts: [number, number][] = [];
    for (let k = 0; k < 8; k += 2) pts.push([qp[i + k], qp[i + k + 1]]);
    const r = userPointsToNormRect(g, pts);
    if (r) out.push(r);
  }
  return out;
}

function rectPoints(rect: ArrayLike<number>, inset = 0): [number, number][] {
  const x0 = Math.min(rect[0], rect[2]) + inset;
  const x1 = Math.max(rect[0], rect[2]) - inset;
  const y0 = Math.min(rect[1], rect[3]) + inset;
  const y1 = Math.max(rect[1], rect[3]) - inset;
  return [
    [x0, y0],
    [x1, y1],
  ];
}

function inkPaths(raw: PdfJsAnnotLike['inkLists']): [number, number][][] {
  const out: [number, number][][] = [];
  for (const path of raw ?? []) {
    const pts: [number, number][] = [];
    if (Array.isArray(path) && path.length && typeof path[0] === 'object') {
      for (const p of path as { x: number; y: number }[]) pts.push([p.x, p.y]);
    } else {
      const flat = path as ArrayLike<number>;
      for (let i = 0; i + 1 < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
    }
    if (pts.length >= 2) out.push(pts);
  }
  return out;
}

/**
 * Maps one PDF.js annotation on page `page`. Returns null for annotations Folio does not
 * import (links, form fields, popups, stamps…) or ones without usable geometry.
 */
export function mapPdfAnnotation(a: PdfJsAnnotLike, page: number, g: PageGeom, now: string): MappedImport | null {
  const subtype = a.subtype ?? '';
  const color = rgbToHex(a.color);
  const contents = (a.contentsObj?.str ?? '').trim();
  const author = (a.titleObj?.str ?? '').trim();
  const createdAt = pdfDateToIso(a.creationDate) || pdfDateToIso(a.modificationDate) || now;
  const style = MARKUP_STYLE[subtype];
  if (style) {
    const rects = a.quadPoints && a.quadPoints.length >= 8 ? quadsToRects(g, a.quadPoints) : a.rect ? [userPointsToNormRect(g, rectPoints(a.rect))].filter((r): r is NormalizedPageRect => !!r) : [];
    if (!rects.length) return null;
    const quoted = (a.overlaidText ?? (a.textContent ?? []).join(' ')).replace(/\s+/g, ' ').trim();
    const item: Omit<PdfHighlightItem, 'id'> = {
      page,
      rects,
      color,
      semanticLabel: author ? `Imported (${author})` : 'Imported',
      text: quoted,
      comment: contents,
      tags: [],
      createdAt,
    };
    if (style !== 'highlight') item.style = style;
    return { kind: 'highlight', item };
  }
  if (subtype === 'Text' || subtype === 'FreeText' || subtype === 'Square') {
    if (!a.rect || a.rect.length < 4) return null;
    const inset = subtype === 'Square' ? Math.max(0, Number(a.borderStyle?.width) || 0) : 0;
    let box = userPointsToNormRect(g, rectPoints(a.rect, inset)) ?? userPointsToNormRect(g, rectPoints(a.rect));
    if (!box) return null;
    if (subtype === 'Text') {
      // Sticky notes are icons; give the box a readable minimum size at the icon's corner.
      box = { left: box.left, top: box.top, width: Math.max(box.width, 0.05), height: Math.max(box.height, 0.035) };
      box.width = Math.min(box.width, 1 - box.left);
      box.height = Math.min(box.height, 1 - box.top);
    }
    return {
      kind: 'box',
      item: {
        page,
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        color,
        text: contents,
        tags: [],
        creator: author || undefined,
        createdAt,
        commentAlwaysVisible: subtype !== 'Square' ? true : undefined,
      },
    };
  }
  if (subtype === 'Ink') {
    const paths = inkPaths(a.inkLists);
    if (!paths.length) return null;
    // One Folio stroke per ink path keeps counts equal on a round trip.
    const strokes = paths.map((p) => p.map(([x, y]) => {
      const [nx, ny] = userToNorm(g, x, y);
      return { x: clamp01(nx), y: clamp01(ny) };
    }));
    // The exporter writes Folio's on-screen width × 0.75 (CSS px → pt); undo that here.
    const width = Math.max(0.5, Math.min(16, (Number(a.borderStyle?.width) || 2) / 0.75));
    return { kind: 'ink', page, strokes: strokes.map((points) => ({ color, width, points })) };
  }
  return null;
}

function close(a: number, b: number, tol: number): boolean {
  return Math.abs(a - b) <= tol;
}

function sameBox(a: NormalizedPageRect | null, b: NormalizedPageRect | null, tol = 0.012): boolean {
  if (!a || !b) return false;
  return close(a.left, b.left, tol) && close(a.top, b.top, tol) && close(a.left + a.width, b.left + b.width, tol) && close(a.top + a.height, b.top + b.height, tol);
}

/** The Folio annotation kind a mapped import becomes (for duplicate checks against existing marks). */
function mappedKinds(m: MappedImport): ReaderAnnot['kind'][] {
  if (m.kind === 'highlight') return [m.item.style ?? 'highlight'];
  if (m.kind === 'box') return ['box', 'callout'];
  return ['ink'];
}

function mappedBox(m: MappedImport): NormalizedPageRect | null {
  if (m.kind === 'highlight') return unionRect(m.item.rects);
  if (m.kind === 'box') return { left: m.item.left, top: m.item.top, width: m.item.width, height: m.item.height };
  const all = m.strokes.flatMap((s) => s.points);
  if (!all.length) return null;
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  return { left: Math.min(...xs), top: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

function mappedPage(m: MappedImport): number {
  return m.kind === 'ink' ? m.page : m.item.page;
}

/** True when the document already has a mark of the same kind and colour in the same place. */
export function isDuplicateOfExisting(m: MappedImport, existing: ReaderAnnot[]): boolean {
  const kinds = mappedKinds(m);
  const page = mappedPage(m);
  const box = mappedBox(m);
  const color = normHex(m.kind === 'ink' ? (m.strokes[0]?.color ?? '') : m.item.color);
  return existing.some((a) => a.page === page && kinds.includes(a.kind) && a.color === color && sameBox(a.bbox, box));
}

export interface PdfPageAnnots {
  page: number;
  geom: PageGeom;
  annots: PdfJsAnnotLike[];
}

export interface ImportPlan {
  items: { key: string; mapped: MappedImport }[];
  /** Already imported earlier, or the same mark already exists in Folio (e.g. a Folio export). */
  duplicates: number;
  /** Annotations of kinds Folio does not import (links, form fields, stamps…). */
  unsupported: number;
}

export function importKey(page: number, a: PdfJsAnnotLike): string {
  return `${page}:${a.id ?? ''}`;
}

export function planPdfAnnotationImport(pages: PdfPageAnnots[], extra: DocExtraUserMeta, now: string): ImportPlan {
  const already = new Set(extra.importedPdfAnnots ?? []);
  const existing = collectReaderAnnotations(extra);
  const plan: ImportPlan = { items: [], duplicates: 0, unsupported: 0 };
  for (const p of pages) {
    for (const a of p.annots) {
      if (a.subtype === 'Popup' || a.subtype === 'Link' || a.subtype === 'Widget') continue;
      const mapped = mapPdfAnnotation(a, p.page, p.geom, now);
      if (!mapped) {
        plan.unsupported++;
        continue;
      }
      const key = importKey(p.page, a);
      if ((a.id && already.has(key)) || isDuplicateOfExisting(mapped, existing)) {
        plan.duplicates++;
        continue;
      }
      plan.items.push({ key, mapped });
    }
  }
  return plan;
}

/** Number of Folio annotations a plan adds (an ink annotation with several paths adds several). */
export function planCount(plan: ImportPlan): number {
  return plan.items.reduce((n, it) => n + (it.mapped.kind === 'ink' ? it.mapped.strokes.length : 1), 0);
}

// ---------------------------------------------------------------------------
// Imported originals: a signature of each mark as imported, so export and print leave untouched
// originals to the PDF and replace edited ones.
// ---------------------------------------------------------------------------

/** 32-bit FNV-1a as hex (change detection only). */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const rectSig = (r: NormalizedPageRect) => [r.left, r.top, r.width, r.height].map(r4);

/** Signature of what a user can change on a mark (geometry, colour, style, text and tags). */
export function highlightSig(h: PdfHighlightItem): string {
  return fnv(JSON.stringify([h.page, (h.rects ?? []).map(rectSig), normHex(h.color), h.style ?? 'highlight', h.comment ?? '', h.tags ?? []]));
}
export function boxSig(b: PdfBoxAnnotationItem): string {
  return fnv(JSON.stringify([b.page, rectSig(b), normHex(b.color), b.text ?? '', b.tags ?? [], b.calloutAnchor ?? null]));
}
export function inkSig(s: PdfInkStrokeItem): string {
  return fnv(JSON.stringify([normHex(s.color), r4(s.width ?? 0), (s.points ?? []).map((p) => [r4(p.x), r4(p.y)])]));
}

/** Adds the planned annotations to the document data; ids come from `makeId`. Returns the count added. */
export function applyPdfAnnotationImport(extra: DocExtraUserMeta, plan: ImportPlan, makeId: (prefix: string) => string): number {
  extra.highlights = extra.highlights ?? [];
  extra.boxAnnotations = extra.boxAnnotations ?? [];
  extra.inkStrokes = extra.inkStrokes ?? {};
  const keys = new Set(extra.importedPdfAnnots ?? []);
  let n = 0;
  for (const { key, mapped } of plan.items) {
    // Annotations without an object id cannot be found in the file again, so they get no tag.
    const tagged = !key.endsWith(':');
    const tag = (sig: string, extraFields: Partial<PdfSourceTag> = {}): { pdfSource?: PdfSourceTag } => (tagged ? { pdfSource: { key, sig, ...extraFields } } : {});
    if (mapped.kind === 'highlight') {
      const h: PdfHighlightItem = { id: makeId('hl'), ...mapped.item };
      extra.highlights.push({ ...h, ...tag(highlightSig(h)) });
      n++;
    } else if (mapped.kind === 'box') {
      const b: PdfBoxAnnotationItem = { id: makeId('box'), ...mapped.item };
      extra.boxAnnotations.push({ ...b, ...tag(boxSig(b)) });
      n++;
    } else {
      const strokes = mapped.strokes.map((st) => ({ ...st, ...tag(inkSig(st), { n: mapped.strokes.length }) }));
      extra.inkStrokes[mapped.page] = [...(extra.inkStrokes[mapped.page] ?? []), ...strokes];
      n += mapped.strokes.length;
    }
    if (tagged) keys.add(key);
  }
  extra.importedPdfAnnots = [...keys];
  return n;
}

/** The PDF.js object id in an import key (`3:12R` → `12R`). */
export function refOfImportKey(key: string): string {
  const i = key.indexOf(':');
  return i >= 0 ? key.slice(i + 1) : '';
}

export interface ImportedOriginals {
  /** Import keys whose marks are all unchanged: the PDF's own annotation stays as it is. */
  untouched: Set<string>;
  /** Import keys whose marks were edited, or whose ink strokes were partly deleted. */
  edited: Set<string>;
  /** Keys imported earlier whose marks are gone from Folio (deleted, or imported before tagging). */
  gone: Set<string>;
}

/** Sorts the document's imported marks by whether the user changed them since the import. */
export function importedOriginals(extra: DocExtraUserMeta): ImportedOriginals {
  const groups = new Map<string, { changed: boolean; count: number; n: number }>();
  const note = (tag: PdfSourceTag | undefined, sig: string) => {
    if (!tag?.key) return;
    const g = groups.get(tag.key) ?? { changed: false, count: 0, n: tag.n ?? 1 };
    g.count++;
    if (tag.sig !== sig) g.changed = true;
    groups.set(tag.key, g);
  };
  for (const h of extra.highlights ?? []) if (!h.cfi) note(h.pdfSource, highlightSig(h));
  for (const b of extra.boxAnnotations ?? []) note(b.pdfSource, boxSig(b));
  for (const list of Object.values(extra.inkStrokes ?? {})) for (const st of list ?? []) note(st.pdfSource, inkSig(st));
  const out: ImportedOriginals = { untouched: new Set(), edited: new Set(), gone: new Set() };
  for (const [key, g] of groups) (g.changed || g.count < g.n ? out.edited : out.untouched).add(key);
  for (const key of extra.importedPdfAnnots ?? []) if (!groups.has(key) && refOfImportKey(key)) out.gone.add(key);
  return out;
}

/**
 * The document data without the imported marks the user left unchanged, for printing: the page
 * shows the PDF's own version of those. Folio's own marks and the Folio version of edited
 * imports are drawn over the page.
 */
export function withoutUntouchedOriginals(extra: DocExtraUserMeta, origin: ImportedOriginals = importedOriginals(extra)): DocExtraUserMeta {
  const keep = (t: PdfSourceTag | undefined) => !t?.key || !origin.untouched.has(t.key);
  const ink: Record<number, PdfInkStrokeItem[]> = {};
  for (const [page, list] of Object.entries(extra.inkStrokes ?? {})) ink[Number(page)] = (list ?? []).filter((s) => keep(s.pdfSource));
  return {
    ...extra,
    highlights: (extra.highlights ?? []).filter((h) => keep(h.pdfSource)),
    boxAnnotations: (extra.boxAnnotations ?? []).filter((b) => keep(b.pdfSource)),
    inkStrokes: ink,
  };
}

/** Pages whose PDF annotations include an original the user edited or deleted in Folio. */
export function pagesWithReplacedOriginals(origin: ImportedOriginals): Set<number> {
  const pages = new Set<number>();
  for (const key of [...origin.edited, ...origin.gone]) {
    const page = Number(key.slice(0, key.indexOf(':')));
    if (Number.isInteger(page) && page > 0) pages.add(page);
  }
  return pages;
}

/**
 * The rectangles (PDF user space) of a page's annotations that still print as the PDF has
 * them: all but the originals the user edited or deleted, with their pop-ups and replies.
 * Print renders such a page without annotations and copies these areas back from a render
 * with annotations, so nothing else on the page is lost.
 */
export function keptAnnotationRects(page: number, annots: PdfJsAnnotLike[], origin: ImportedOriginals): [number, number, number, number][] {
  const replaced = new Set<string>();
  for (const key of [...origin.edited, ...origin.gone]) if (key.startsWith(`${page}:`)) replaced.add(refOfImportKey(key));
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of annots) {
      if (!a.id || replaced.has(a.id)) continue;
      if ((a.inReplyTo && replaced.has(a.inReplyTo)) || (a.parentId && replaced.has(a.parentId))) {
        replaced.add(a.id);
        grew = true;
      }
    }
  }
  const out: [number, number, number, number][] = [];
  for (const a of annots) {
    if ((a.id && replaced.has(a.id)) || !a.rect || a.rect.length < 4) continue;
    const [x1, y1, x2, y2] = [a.rect[0], a.rect[1], a.rect[2], a.rect[3]];
    if ([x1, y1, x2, y2].every(Number.isFinite)) out.push([Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Export: records for the desktop writer (crates/folio-pdf/src/annot_export.rs)
// ---------------------------------------------------------------------------

export type ExportKind = 'highlight' | 'underline' | 'strikeout' | 'squiggly' | 'square' | 'ink';

export interface ExportAnnotation {
  page: number;
  kind: ExportKind;
  rects: NormalizedPageRect[];
  ink: { x: number; y: number }[][];
  color: string;
  contents: string;
  author: string;
  nm: string;
  lineWidth?: number;
  modified?: string;
}

const EXPORT_KIND: Record<ReaderAnnot['kind'], ExportKind> = {
  highlight: 'highlight',
  underline: 'underline',
  strike: 'strikeout',
  squiggly: 'squiggly',
  box: 'square',
  callout: 'square',
  ink: 'ink',
};

function safeColor(c: string): string {
  return /^#[0-9a-f]{6}$/.test(normHex(c)) ? normHex(c) : '#ffd400';
}

/**
 * Folio's annotations of a PDF as standard-annotation records (EPUB highlights are left out).
 * Marks imported from the PDF and left unchanged are not written (the original is still in the
 * file); edited ones are written and their original is listed in `removeRefs`, as are originals
 * whose marks were deleted in Folio, so the copy has each annotation once.
 */
export function planAnnotatedExport(extra: DocExtraUserMeta, author: string): { records: ExportAnnotation[]; removeRefs: string[]; keptOriginals: number } {
  const origin = importedOriginals(extra);
  const untouched = (tag: PdfSourceTag | undefined) => !!tag && origin.untouched.has(tag.key);
  const out: ExportAnnotation[] = [];
  for (const a of collectReaderAnnotations(extra)) {
    const base = { page: a.page, kind: EXPORT_KIND[a.kind], color: safeColor(a.color), author, nm: `folio-${a.sourceId}`, ...(a.createdAt ? { modified: a.createdAt } : {}) };
    if (a.kind === 'ink') {
      const [, pageStr, idxStr] = a.key.split(':');
      const stroke = extra.inkStrokes?.[Number(pageStr)]?.[Number(idxStr)];
      if (!stroke || untouched(stroke.pdfSource)) continue;
      out.push({ ...base, rects: [], ink: [stroke.points], contents: '', lineWidth: Math.max(0.5, Math.min(12, (stroke.width ?? 2.6) * 0.75)) });
      continue;
    }
    if (a.kind === 'box' || a.kind === 'callout') {
      if (!a.bbox) continue;
      if (untouched(extra.boxAnnotations?.find((b) => b.id === a.sourceId)?.pdfSource)) continue;
      const tags = a.tags.length ? `\n\n${a.tags.map((t) => `#${t}`).join(' ')}` : '';
      out.push({ ...base, rects: [a.bbox], ink: [], contents: `${a.text}${tags}`.trim(), lineWidth: 1.5 });
      continue;
    }
    const h = extra.highlights?.find((x) => x.id === a.sourceId);
    if (!h || !h.rects.length || untouched(h.pdfSource)) continue;
    const tags = a.tags.length ? `\n\n${a.tags.map((t) => `#${t}`).join(' ')}` : '';
    out.push({ ...base, rects: h.rects, ink: [], contents: `${a.comment}${tags}`.trim() });
  }
  const removeRefs = [...origin.edited, ...origin.gone].map(refOfImportKey).filter(Boolean);
  return { records: out, removeRefs: [...new Set(removeRefs)], keptOriginals: origin.untouched.size };
}

/** The records planAnnotatedExport writes (kept for callers that only need the records). */
export function buildExportAnnotations(extra: DocExtraUserMeta, author: string): ExportAnnotation[] {
  return planAnnotatedExport(extra, author).records;
}

/** The message after an annotated copy is saved. */
export function exportReportText(r: { written: number; skipped: number; removed?: number }, keptOriginals: number, outputPath: string): string {
  const parts = [
    r.skipped ? `${r.skipped} skipped: page not in the file` : '',
    keptOriginals ? `${keptOriginals} imported from this PDF and unchanged, so kept as they were` : '',
    r.removed ? `${r.removed} original${r.removed === 1 ? '' : 's'} you edited or deleted in Folio replaced or removed` : '',
  ].filter(Boolean);
  return `Saved a copy with ${r.written} annotation${r.written === 1 ? '' : 's'} written to ${outputPath}${parts.length ? ` (${parts.join('; ')})` : ''}.`;
}

/** How many of each Folio kind a list of exports or imports holds (for reports and tests). */
export function countKinds(list: { kind: string }[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const x of list) m[x.kind] = (m[x.kind] ?? 0) + 1;
  return m;
}
