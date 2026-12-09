// Pure helpers for the v2.0 Reader view features (unit-tested, no DOM):
// automatic margin-crop detection, read-aloud text maps and synced-scroll position mapping.

export interface MarginCrop {
  /** Margins to hide, as fractions of the page width (l, r) and height (t, b). */
  l: number;
  t: number;
  r: number;
  b: number;
}

export const NO_CROP: MarginCrop = { l: 0, t: 0, r: 0, b: 0 };

/**
 * Finds the printed content box in an RGBA bitmap of a rendered page and returns the blank
 * margins around it. A row or column counts as content when enough pixels are darker than
 * `threshold` (so scanner specks are ignored). Returns null for a blank page.
 */
export function detectContentMargins(
  rgba: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  threshold = 225
): MarginCrop | null {
  if (w < 8 || h < 8 || rgba.length < w * h * 4) return null;
  const rowInk = new Uint32Array(h);
  const colInk = new Uint32Array(w);
  for (let y = 0; y < h; y++) {
    let o = y * w * 4;
    for (let x = 0; x < w; x++, o += 4) {
      const a = rgba[o + 3] / 255;
      const lum = (0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]) * a + 255 * (1 - a);
      if (lum < threshold) {
        rowInk[y]++;
        colInk[x]++;
      }
    }
  }
  const minRow = Math.max(2, Math.floor(w * 0.004));
  const minCol = Math.max(2, Math.floor(h * 0.004));
  // Ignore a 1% frame where scan borders and binding shadows sit.
  const fx = Math.floor(w * 0.01);
  const fy = Math.floor(h * 0.01);
  let top = -1;
  let bottom = -1;
  let left = -1;
  let right = -1;
  for (let y = fy; y < h - fy; y++) if (rowInk[y] >= minRow) { top = y; break; }
  for (let y = h - fy - 1; y >= fy; y--) if (rowInk[y] >= minRow) { bottom = y; break; }
  for (let x = fx; x < w - fx; x++) if (colInk[x] >= minCol) { left = x; break; }
  for (let x = w - fx - 1; x >= fx; x--) if (colInk[x] >= minCol) { right = x; break; }
  if (top < 0 || left < 0 || bottom <= top || right <= left) return null;
  return { l: left / w, t: top / h, r: (w - 1 - right) / w, b: (h - 1 - bottom) / h };
}

/**
 * Combines per-page margins into one crop for the whole document (the smallest margin on each
 * side, so no page loses content), adds `pad` breathing room and keeps at least 40% visible.
 */
export function unionMarginCrop(pages: (MarginCrop | null)[], pad = 0.015): MarginCrop | null {
  const ok = pages.filter((p): p is MarginCrop => Boolean(p));
  if (ok.length === 0) return null;
  const side = (k: keyof MarginCrop) => Math.max(0, Math.min(0.3, Math.min(...ok.map((p) => p[k])) - pad));
  const c = { l: side('l'), t: side('t'), r: side('r'), b: side('b') };
  if (1 - c.l - c.r < 0.4 - 1e-9 || 1 - c.t - c.b < 0.4 - 1e-9) return null;
  if (c.l + c.r + c.t + c.b < 0.02) return null;
  return {
    l: Number(c.l.toFixed(4)),
    t: Number(c.t.toFixed(4)),
    r: Number(c.r.toFixed(4)),
    b: Number(c.b.toFixed(4)),
  };
}

/** Width and height multipliers that make the visible (cropped) part fill the old page box. */
export function cropScaleMultipliers(c: MarginCrop | null | undefined): { w: number; h: number } {
  if (!c) return { w: 1, h: 1 };
  return { w: 1 / Math.max(0.4, 1 - c.l - c.r), h: 1 / Math.max(0.4, 1 - c.t - c.b) };
}

export interface SpeechMap {
  text: string;
  /** Start offset in `text` of each part. */
  starts: number[];
}

/** Joins text-layer parts into one utterance and remembers where each part starts. */
export function buildSpeechMap(parts: string[]): SpeechMap {
  let text = '';
  const starts: number[] = [];
  for (const raw of parts) {
    const p = raw.replace(/\s+/g, ' ');
    starts.push(text.length);
    if (p.trim().length === 0) continue;
    text += p;
    if (!/[\s-]$/.test(p)) text += ' ';
  }
  return { text, starts };
}

/** Index of the part holding character `offset` (binary search over `starts`). */
export function partIndexAt(map: SpeechMap, offset: number): number {
  const s = map.starts;
  if (s.length === 0) return -1;
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  // Skip over empty parts that share a start offset.
  while (lo + 1 < s.length && s[lo + 1] === s[lo] && s[lo + 1] <= offset) lo++;
  return lo;
}

/** The word around `offset`: [start, end) in `text`. */
export function wordRangeAt(text: string, offset: number): [number, number] {
  let a = Math.max(0, Math.min(text.length, offset));
  let b = a;
  while (a > 0 && /\S/.test(text[a - 1])) a--;
  while (b < text.length && /\S/.test(text[b])) b++;
  return [a, b];
}

/** Index of the timed cue playing at `ms`, or -1. Cues must be sorted by start. */
export function cueIndexAt(cues: { start_ms: number; end_ms: number }[], ms: number): number {
  let best = -1;
  for (let i = 0; i < cues.length; i++) {
    if (cues[i].start_ms <= ms) best = i;
    else break;
  }
  if (best >= 0 && ms > cues[best].end_ms + 400) return -1;
  return best;
}

export interface PageBand {
  page: number;
  top: number;
  height: number;
}

/** Which page sits under `probeY` (scroll coordinates) and how far down it, 0..1. */
export function pagePositionAt(bands: PageBand[], probeY: number): { page: number; frac: number } | null {
  if (bands.length === 0) return null;
  let best = bands[0];
  for (const b of bands) {
    if (probeY >= b.top) best = b;
    else break;
  }
  const frac = Math.max(0, Math.min(1, (probeY - best.top) / Math.max(1, best.height)));
  return { page: best.page, frac };
}

/** The scrollTop that puts (page, frac) under the probe line at `probeOffset` from the top. */
export function scrollTopForPosition(bands: PageBand[], page: number, frac: number, probeOffset: number): number | null {
  const b = bands.find((x) => x.page === page);
  if (!b) return null;
  return Math.max(0, Math.round(b.top + frac * b.height - probeOffset));
}

/**
 * Pages sampled for margin detection: up to 8, spread evenly, always including page 1 (title pages
 * often carry the widest lines, such as keyword or affiliation rows).
 */
export function samplePages(numPages: number): number[] {
  const n = Math.min(8, Math.max(1, numPages));
  const out = new Set<number>();
  for (let i = 0; i < n; i++) out.add(1 + Math.round((i * (numPages - 1)) / Math.max(1, n - 1)));
  return [...out];
}

/**
 * Safety net for pages the sample missed: when a rendered page has ink inside the cropped margin,
 * returns a crop narrowed on those sides (page margin minus `pad`), otherwise null.
 */
export function widenCropToFit(crop: MarginCrop, page: MarginCrop | null, pad = 0.015): MarginCrop | null {
  if (!page) return null;
  let changed = false;
  const next = { ...crop };
  for (const k of ['l', 't', 'r', 'b'] as const) {
    if (page[k] < crop[k] + 0.002) {
      next[k] = Number(Math.max(0, Math.min(crop[k], page[k] - pad)).toFixed(4));
      if (next[k] !== crop[k]) changed = true;
    }
  }
  return changed ? next : null;
}

/**
 * Maps a crop measured on the page as stored (PDF /Rotate applied) to the view rotated a further
 * `deg` clockwise: at 90° the stored left margin is on top, top is on the right, and so on.
 */
export function rotateCrop(crop: MarginCrop, deg: number): MarginCrop {
  const d = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (d === 90) return { l: crop.b, t: crop.l, r: crop.t, b: crop.r };
  if (d === 180) return { l: crop.r, t: crop.b, r: crop.l, b: crop.t };
  if (d === 270) return { l: crop.t, t: crop.r, r: crop.b, b: crop.l };
  return { ...crop };
}

/** The crop to apply to the on-screen (rotated) sheets, or null when Auto Margin Crop is off. */
export function viewCrop(state: { columnCrop?: boolean; marginCrop?: MarginCrop | null; rotationDeg?: number }): MarginCrop | null {
  if (!state.columnCrop || !state.marginCrop) return null;
  return rotateCrop(state.marginCrop, state.rotationDeg || 0);
}
