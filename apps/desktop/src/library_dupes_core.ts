// Duplicate detection (browser build) and the merge plan used by both builds: the kept record
// takes every field it lacks from the others, the union of their tags, their annotations, and
// keeps their citekeys as aliases so existing \cite{} keys in manuscripts still resolve.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';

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

export interface MergePlan {
  keep: DocRecord;
  /** Field values the kept record takes over (only fields it lacks). */
  fill: Partial<Pick<DocRecord, 'title' | 'authors_display' | 'year' | 'venue' | 'doi' | 'abstract_text'>>;
  extraFill: Partial<Pick<DocExtraUserMeta, 'volume' | 'number' | 'pages' | 'publisher'>>;
  tags: string[];
  rating: number;
  isFavourite: boolean;
  aliases: string[];
  highlightsMoved: number;
  boxesMoved: number;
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
  return {
    keep,
    fill,
    extraFill,
    tags,
    rating: Math.max(keep.rating, ...others.map((o) => o.rating)),
    isFavourite: keep.is_favourite || others.some((o) => o.is_favourite),
    aliases,
    highlightsMoved: others.reduce((n, o) => n + (getExtra(o).highlights?.length ?? 0), 0),
    boxesMoved: others.reduce((n, o) => n + (getExtra(o).boxAnnotations?.length ?? 0), 0),
    removeIds: others.map((o) => o.id),
  };
}

/**
 * Applies a plan to the in-memory records and extras. Annotations move only when the kept record
 * has the same file (same content hash) or no file of its own, so page anchors stay meaningful;
 * otherwise they are kept on the kept record's comments as text. Returns what moved.
 */
export function applyDuplicateMerge(
  plan: MergePlan,
  others: DocRecord[],
  getExtra: (d: DocRecord) => DocExtraUserMeta
): { movedAnnotations: number; notedAnnotations: number } {
  const keep = plan.keep;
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
  for (const o of others) {
    const oe = getExtra(o);
    const sameFile = !!keep.content_blake3 && keep.content_blake3 === o.content_blake3;
    const hls = oe.highlights ?? [];
    const boxes = oe.boxAnnotations ?? [];
    if (sameFile) {
      ke.highlights = [...(ke.highlights ?? []), ...hls];
      ke.boxAnnotations = [...(ke.boxAnnotations ?? []), ...boxes];
      moved += hls.length + boxes.length;
    } else if (hls.length) {
      const lines = hls.map((h) => `[p.${h.page}] ${h.text}`);
      ke.comments = [ke.comments, `Highlights from merged copy @${o.citekey}:`, ...lines].filter(Boolean).join('\n');
      noted += hls.length;
    }
    if (oe.comments?.trim() && oe.comments !== ke.comments) ke.comments = [ke.comments, oe.comments].filter(Boolean).join('\n');
  }
  return { movedAnnotations: moved, notedAnnotations: noted };
}
