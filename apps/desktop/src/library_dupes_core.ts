// Duplicate detection (browser build) and the merge plan used by both builds: the kept record
// takes every field it lacks from the others, the union of their tags, their annotations, and
// keeps their citekeys as aliases so existing \cite{} keys in manuscripts still resolve.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta, PdfInkStrokeItem } from './qiqqa_doc_extra';
import { familyNames } from './citekey_pattern';

export interface LocalDuplicatePair {
  primary_id: string;
  duplicate_id: string;
  reason: string;
  similarity: number;
}

export function normTitle(t: string): string {
  return t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function trigrams(s: string): Set<string> {
  const p = `  ${s} `;
  const out = new Set<string>();
  for (let i = 0; i < p.length - 2; i++) out.add(p.slice(i, i + 3));
  return out;
}

/** Dice similarity of title trigrams, 0..1. */
export function titleSimilarity(a: string, b: string): number {
  const A = trigrams(normTitle(a));
  const B = trigrams(normTitle(b));
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const g of A) if (B.has(g)) hit++;
  return (2 * hit) / (A.size + B.size);
}

/**
 * Pairs that share a DOI, or whose titles are near-identical (≥ 0.9) with compatible years.
 * The earlier record (lower index) is the suggested primary.
 */
export function findLocalDuplicatePairs(docs: DocRecord[], threshold = 0.9): LocalDuplicatePair[] {
  const out: LocalDuplicatePair[] = [];
  const seen = new Set<string>();
  const byDoi = new Map<string, DocRecord>();
  for (const d of docs) {
    const doi = (d.doi ?? '').trim().toLowerCase();
    if (!doi) continue;
    const first = byDoi.get(doi);
    if (first) {
      out.push({ primary_id: first.id, duplicate_id: d.id, reason: `Same DOI (${d.doi})`, similarity: 1 });
      seen.add(`${first.id}|${d.id}`);
    } else byDoi.set(doi, d);
  }
  // Bucket by the first title word to keep this near-linear on large libraries.
  const buckets = new Map<string, DocRecord[]>();
  for (const d of docs) {
    const k = normTitle(d.title).split(' ').find((w) => w.length > 3) ?? normTitle(d.title).slice(0, 4);
    if (!k) continue;
    (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(d);
  }
  for (const group of buckets.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        if (seen.has(`${a.id}|${b.id}`) || seen.has(`${b.id}|${a.id}`)) continue;
        const da = (a.doi ?? '').toLowerCase();
        const db = (b.doi ?? '').toLowerCase();
        if (da && db && da !== db) continue;
        if (a.year && b.year && Math.abs(a.year - b.year) > 1) continue;
        const sim = titleSimilarity(a.title, b.title);
        if (sim >= threshold) {
          out.push({
            primary_id: a.id,
            duplicate_id: b.id,
            reason: sim > 0.999 ? 'Same title' : `Near-identical title (${Math.round(sim * 100)}% similar)`,
            similarity: sim,
          });
          seen.add(`${a.id}|${b.id}`);
        }
      }
    }
  }
  return out;
}

/**
 * True when the record carries a PDF/EPUB (desktop: a vault hash; browser: bytes in memory, or a
 * PDF kept in this browser's storage that is not loaded yet).
 */
export function hasFile(d: DocRecord): boolean {
  return d.doc_kind !== 'vanilla' && (!!d.content_blake3 || !!d.localPdfBytes || !!d.browserStoredPdf || !!d.epubChapters?.length);
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Whether two records hold the same file: compared by vault hash, else by the bytes in memory,
 * else (two browser EPUBs) by a hash of their chapters.
 * 'unknown' when both have a file but it can't be compared yet (browser: a stored PDF that is not
 * loaded); callers load the bytes first (ensureBrowserPdfBytes) and must not call that different.
 */
export function fileRelation(a: DocRecord, b: DocRecord): 'same' | 'different' | 'unknown' {
  if (!hasFile(a) || !hasFile(b)) return 'different';
  if (a.content_blake3 && b.content_blake3) return a.content_blake3 === b.content_blake3 ? 'same' : 'different';
  if (a.localPdfBytes && b.localPdfBytes) return bytesEqual(a.localPdfBytes, b.localPdfBytes) ? 'same' : 'different';
  if (a.doc_kind !== b.doc_kind) return 'different';
  // Browser build: an EPUB has no hash or bytes here, only its chapters; compare their content.
  if (isEpub(a) && isEpub(b) && a.epubChapters?.length && b.epubChapters?.length) {
    return epubContentKey(a) === epubContentKey(b) ? 'same' : 'different';
  }
  return 'unknown';
}

export function isEpub(d: DocRecord): boolean {
  return d.doc_kind.startsWith('epub');
}

const epubKeys = new WeakMap<object, string>();

/**
 * A content hash of an EPUB's chapters (spine position, href and text), cached per chapter list.
 * Two 32-bit FNV-1a passes with different seeds plus the text length, so equal keys mean equal
 * content for any practical purpose.
 */
export function epubContentKey(d: DocRecord): string {
  const chapters = d.epubChapters ?? [];
  const cached = epubKeys.get(chapters);
  if (cached !== undefined) return cached;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x5bd1e995;
  let len = 0;
  const feed = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ c, 0x01000193) ^ (h2 >>> 15);
    }
    len += text.length;
  };
  for (const ch of chapters) {
    feed(`\u0000${ch?.spine_index ?? ''}\u0001${ch?.href ?? ''}\u0001`);
    feed(ch?.plain_text ?? '');
  }
  const key = `${chapters.length}:${len}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
  epubKeys.set(chapters, key);
  return key;
}

/** Same file on both records, so page anchors on one are valid on the other. */
export function sameFile(a: DocRecord, b: DocRecord): boolean {
  return fileRelation(a, b) === 'same';
}

export function annotationCount(ex: DocExtraUserMeta): number {
  const ink = Object.values(ex.inkStrokes ?? {}).reduce((n, list) => n + (list?.length ?? 0), 0);
  return (ex.highlights?.length ?? 0) + (ex.boxAnnotations?.length ?? 0) + ink;
}

/** The record to keep by default: one with a file, then the most annotations, then the first. */
export function pickDefaultKeep(docs: DocRecord[], getExtra: (d: DocRecord) => DocExtraUserMeta): DocRecord | undefined {
  let best: DocRecord | undefined;
  let bestScore = -1;
  for (const d of docs) {
    const score = (hasFile(d) ? 1_000_000 : 0) + annotationCount(getExtra(d));
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

export interface MergePlan {
  keep: DocRecord;
  /** Field values the kept record takes over (only fields it lacks). */
  fill: Partial<Pick<DocRecord, 'title' | 'authors_display' | 'year' | 'venue' | 'doi' | 'abstract_text'>>;
  extraFill: Partial<Pick<DocExtraUserMeta, 'volume' | 'number' | 'pages' | 'publisher'>>;
  tags: string[];
  rating: number;
  isFavourite: boolean;
  aliases: string[];
  /** The kept record has no file and takes this copy's file (with its annotations). */
  fileFromId: string | null;
  /** Copies whose own, different file is removed with them (annotations kept as text). */
  differentFileIds: string[];
  /**
   * Copies among `differentFileIds` whose file could not be compared (a stored PDF that could not
   * be loaded). Not called a different file in the dialog; the browser merge leaves them out.
   */
  uncheckedFileIds: string[];
  /** Annotations that move across with their page positions. */
  annotationsMoved: number;
  /** Annotations on a different file, copied into the kept record's comments as text. */
  annotationsAsText: number;
  removeIds: string[];
}

export function planDuplicateMerge(
  keep: DocRecord,
  others: DocRecord[],
  getExtra: (d: DocRecord) => DocExtraUserMeta
): MergePlan {
  const fill: MergePlan['fill'] = {};
  const extraFill: MergePlan['extraFill'] = {};
  const keepExtra = getExtra(keep);
  for (const o of others) {
    if (!keep.authors_display.trim() && o.authors_display.trim() && !fill.authors_display) fill.authors_display = o.authors_display;
    if (keep.year == null && o.year != null && fill.year == null) fill.year = o.year;
    if (!keep.venue.trim() && o.venue.trim() && !fill.venue) fill.venue = o.venue;
    if (!keep.doi && o.doi && !fill.doi) fill.doi = o.doi;
    if (!keep.abstract_text.trim() && o.abstract_text.trim() && !fill.abstract_text) fill.abstract_text = o.abstract_text;
    const oe = getExtra(o);
    for (const k of ['volume', 'number', 'pages', 'publisher'] as const) {
      if (!keepExtra[k]?.trim() && oe[k]?.trim() && !extraFill[k]) extraFill[k] = oe[k];
    }
  }
  const tags = Array.from(new Set([keep, ...others].flatMap((d) => d.tags))).filter((t) => t !== 'imported' || keep.tags.includes(t));
  const aliases = Array.from(new Set(others.map((o) => o.citekey).filter((k) => k && k !== keep.citekey)));
  const fileFrom = hasFile(keep) ? undefined : pickDefaultKeep(others.filter(hasFile), getExtra);
  const fileFromId = fileFrom?.id ?? null;
  // Once the kept record holds a file (its own or the moved one), a copy's anchors follow only
  // when that copy has the very same file.
  const fileHolder = fileFrom ?? (hasFile(keep) ? keep : undefined);
  let annotationsMoved = 0;
  let annotationsAsText = 0;
  const differentFileIds: string[] = [];
  const uncheckedFileIds: string[] = [];
  for (const o of others) {
    const n = annotationCount(getExtra(o));
    const rel = fileHolder && o.id !== fileFromId && hasFile(o) ? fileRelation(fileHolder, o) : 'same';
    if (rel === 'same') annotationsMoved += n;
    else {
      annotationsAsText += n;
      differentFileIds.push(o.id);
      if (rel === 'unknown') uncheckedFileIds.push(o.id);
    }
  }
  return {
    keep,
    fill,
    extraFill,
    tags,
    rating: Math.max(keep.rating, ...others.map((o) => o.rating)),
    isFavourite: keep.is_favourite || others.some((o) => o.is_favourite),
    aliases,
    fileFromId,
    differentFileIds,
    uncheckedFileIds,
    annotationsMoved,
    annotationsAsText,
    removeIds: others.map((o) => o.id),
  };
}

function mergeInk(into: Record<number, PdfInkStrokeItem[]>, from: DocExtraUserMeta['inkStrokes']) {
  for (const [page, strokes] of Object.entries(from ?? {})) {
    if (!strokes?.length) continue;
    const p = Number(page);
    into[p] = [...(into[p] ?? []), ...strokes];
  }
}

/** Takes over a copy's file in memory (desktop reloads the record after the Rust merge). */
function moveFile(keep: DocRecord, from: DocRecord) {
  keep.doc_kind = from.doc_kind;
  keep.content_blake3 = from.content_blake3 ?? null;
  keep.page_or_spine_cnt = from.page_or_spine_cnt;
  keep.ocr_status = from.ocr_status;
  if (from.localPdfBytes) keep.localPdfBytes = from.localPdfBytes;
  if (from.epubChapters) keep.epubChapters = from.epubChapters;
  if (!keep.excerpt_html && from.excerpt_html) keep.excerpt_html = from.excerpt_html;
}

/**
 * Applies a plan to the in-memory records and extras. When the kept record has no file it takes
 * the chosen copy's file first. Highlights, box notes and ink move with their page positions when
 * they were made on the file the kept record now holds; otherwise their text is added to the kept
 * record's comments (ink has no text, so its count is reported). Returns what moved.
 */
export function applyDuplicateMerge(
  plan: MergePlan,
  others: DocRecord[],
  getExtra: (d: DocRecord) => DocExtraUserMeta
): { movedAnnotations: number; notedAnnotations: number; inkLeftBehind: number; fileMoved: boolean } {
  const keep = plan.keep;
  const fileFrom = others.find((o) => o.id === plan.fileFromId);
  if (fileFrom) moveFile(keep, fileFrom);
  Object.assign(keep, plan.fill);
  keep.tags = plan.tags;
  keep.rating = plan.rating;
  keep.is_favourite = plan.isFavourite;
  const ke = getExtra(keep);
  Object.assign(ke, plan.extraFill);
  if (plan.aliases.length) {
    const fields = (ke.customBibFields ??= []);
    const existing = fields.find((f) => f.key === 'ids');
    const merged = Array.from(new Set([...(existing?.value.split(',').map((s) => s.trim()).filter(Boolean) ?? []), ...plan.aliases]));
    if (existing) existing.value = merged.join(', ');
    else fields.push({ key: 'ids', value: merged.join(', ') });
  }
  let moved = 0;
  let noted = 0;
  let inkLeft = 0;
  const differs = new Set(plan.differentFileIds);
  for (const o of others) {
    const oe = getExtra(o);
    const hls = oe.highlights ?? [];
    const boxes = oe.boxAnnotations ?? [];
    const ink = Object.values(oe.inkStrokes ?? {}).reduce((n, l) => n + (l?.length ?? 0), 0);
    if (!differs.has(o.id)) {
      ke.highlights = [...(ke.highlights ?? []), ...hls];
      ke.boxAnnotations = [...(ke.boxAnnotations ?? []), ...boxes];
      mergeInk((ke.inkStrokes ??= {}), oe.inkStrokes);
      moved += hls.length + boxes.length + ink;
    } else {
      const lines = [
        ...hls.map((h) => `[p.${h.page}] ${h.text}${h.comment?.trim() ? ` (${h.comment.trim()})` : ''}`),
        ...boxes.filter((b) => b.text.trim()).map((b) => `[p.${b.page}, box] ${b.text.trim()}`),
      ];
      if (lines.length) {
        ke.comments = [ke.comments, `Annotations from merged copy @${o.citekey} (a different file):`, ...lines].filter(Boolean).join('\n');
      }
      noted += lines.length;
      inkLeft += ink;
    }
    if (oe.comments?.trim() && oe.comments !== ke.comments) ke.comments = [ke.comments, oe.comments].filter(Boolean).join('\n');
  }
  return { movedAnnotations: moved, notedAnnotations: noted, inkLeftBehind: inkLeft, fileMoved: !!fileFrom };
}

/**
 * Import check for a record without a DOI: the same title alone is not enough (short or generic
 * titles repeat, e.g. "Introduction"), so the year and first author must both be present on
 * both records and agree. When either is missing the record is imported (a duplicate can be
 * merged later; a skipped paper is silently lost).
 */
export function sameWorkWithoutDoi(
  existing: Pick<DocRecord, 'title' | 'year' | 'authors_display'>,
  rec: { title: string; year: number | null; authors: string[] }
): boolean {
  if (!rec.title.trim() || normTitle(existing.title) !== normTitle(rec.title)) return false;
  if (existing.year == null || rec.year == null || existing.year !== rec.year) return false;
  const a = familyNames(existing.authors_display)[0]?.toLowerCase() ?? '';
  const b = familyNames(rec.authors.join('; '))[0]?.toLowerCase() ?? '';
  return !!a && a === b;
}

export interface KeepFileDeps {
  /** The copy's PDF bytes (loaded from this browser when needed), or null. */
  bytesOf: (d: DocRecord) => Promise<Uint8Array | null>;
  /** Stores `bytes` as an attachment of the kept record; false when that failed (reported). */
  add: (keep: DocRecord, fileName: string, bytes: Uint8Array, title: string) => Promise<boolean>;
  fileNameOf: (d: DocRecord) => string;
}

/**
 * Browser build: before the copies go, each copy's own, different PDF becomes a stored
 * attachment of the kept record (the desktop merge step does the same in its database). A copy
 * whose file cannot be kept (unreadable, an EPUB, or the browser refused to store it) is left out
 * of the merge, so no file is lost when the trash is emptied.
 */
export async function keepDifferentFiles(plan: MergePlan, others: DocRecord[], deps: KeepFileDeps): Promise<{ kept: number; failedIds: Set<string>; reasons: string[] }> {
  const differs = new Set(plan.differentFileIds);
  const failedIds = new Set<string>();
  const reasons: string[] = [];
  let kept = 0;
  for (const o of others) {
    if (!differs.has(o.id) || !hasFile(o)) continue;
    const label = `"${o.title.slice(0, 40)}"`;
    if (isEpub(o)) {
      failedIds.add(o.id);
      reasons.push(`${label} holds an EPUB, which this browser cannot keep as an attachment`);
      continue;
    }
    const bytes = await deps.bytesOf(o);
    if (!bytes || !bytes.byteLength) {
      failedIds.add(o.id);
      reasons.push(`the PDF of ${label} could not be read`);
      continue;
    }
    if (!(await deps.add(plan.keep, deps.fileNameOf(o), bytes, `File of merged copy @${o.citekey || o.id}`))) {
      failedIds.add(o.id);
      reasons.push(`the PDF of ${label} could not be stored`);
      continue;
    }
    kept++;
  }
  return { kept, failedIds, reasons };
}
