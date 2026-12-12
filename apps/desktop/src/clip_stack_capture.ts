import type { PasteFormatId } from './clip_stack_core';

/** Only the active queue retains a receipt. No clipboard text or history. */
export interface QueueReceipt {
  revision: string;
  format: PasteFormatId;
  source: string;
  digest: string;
  confirmed: boolean;
  /** The clipboard may still contain this earlier output until replacement succeeds. */
  prior?: { revision: string; digest: string };
}

export function parseQueueReceipt(value: unknown, formats: Set<string>) {
  const r = value as Partial<QueueReceipt> | undefined;
  if (typeof r?.revision !== 'string' || !/^queue-[a-f0-9-]{32,36}$/.test(r.revision) ||
      !r.format || !formats.has(r.format) || typeof r.source !== 'string' || !/^[a-f0-9]{16}$/.test(r.source) ||
      typeof r.digest !== 'string' || !/^[a-f0-9]{16}$/.test(r.digest)) return {};
  const receipt: QueueReceipt = { revision: r.revision, format: r.format, source: r.source, digest: r.digest, confirmed: r.confirmed === true };
  const prior = r.prior;
  if (!receipt.confirmed && typeof prior?.revision === 'string' && /^queue-[a-f0-9-]{32,36}$/.test(prior.revision) &&
      typeof prior.digest === 'string' && /^[a-f0-9]{16}$/.test(prior.digest)) {
    receipt.prior = { revision: prior.revision, digest: prior.digest };
  }
  return { receipt };
}

// Keep different annotations separate even when a paper repeats the same
// quotation or two crops on one page share their automatic caption.
interface Details {
  note?: string;
  citekey?: string;
  imageDataUrl?: string | null;
  highlightColor?: string | null;
  provenanceUrl?: string;
  page?: number | null;
  pageEnd?: number | null;
}

/** Keep case even in prose. A single capital can change a unit or a variable.
 * Text and quote events for the same copy still share the same key. */
export function clipTextKey(type: string | undefined, text: string): string | string[] {
  return type === 'table' || type === 'equation' || type === 'image' ? [type, text] : text.replace(/\s+/g, ' ').trim();
}

/** Preserve columns including a final empty one. Quote literal separators
 * and newlines, so a single cell cannot look like a different row. */
export function clipTableText(rows: unknown[]): string | undefined {
  const lines: string[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || !row.length || !row.every((value) => typeof value === 'string')) return;
    const cells = row.map((text: string) => /[\t"\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text);
    lines.push(cells.length === 1 && !cells[0] ? '""' : cells.join('\t'));
  }
  return lines.join('\n');
}

/** One clip cannot store multiple images, rectangles or independent data
 * tables. Join their text as a new item without removing any original. */
export function keepClipOriginals(parts: readonly (Details & { contentType: string })[]): boolean {
  return parts.some((c) => c.imageDataUrl || ['image', 'equation', 'table'].includes(c.contentType) ||
    c.provenanceUrl !== parts[0].provenanceUrl) || new Set(parts.map((c) => c.highlightColor).filter(Boolean)).size > 1;
}

export function compatibleCapture(clip: Details, input: Details): boolean {
  if (clip.citekey && input.citekey && clip.citekey.toLowerCase() !== input.citekey.toLowerCase()) return false;
  for (const key of ['note', 'imageDataUrl', 'highlightColor', 'provenanceUrl'] as const) {
    if (clip[key] && input[key] && clip[key] !== input[key]) return false;
  }
  if (clip.page != null && input.page != null) {
    if (clip.page !== input.page || (clip.pageEnd ?? clip.page) !== (input.pageEnd ?? input.page)) return false;
  }
  return true;
}

interface Origin {
  sourceDocId?: string | null;
  page?: number | null;
  sourceLibraryId?: string;
  sourcePdfId?: string;
}

/** The URL remains an internal locator. It is never opened as a browser link.
 * Match identifiers and page before trusting an annotation rectangle. */
export function clipLocator(value: unknown, origin: Origin): string | undefined {
  if (!origin.sourceDocId || typeof value !== 'string' || value.length > 8192) return;
  const match = /^folio:\/\/doc\/([^?#/\s]+)\?([^#\s]+)$/.exec(value);
  if (!match) return;
  try {
    if (decodeURIComponent(match[1]) !== origin.sourceDocId) return;
    decodeURIComponent(match[2]);
  } catch {
    return;
  }
  const query = new URLSearchParams(match[2]);
  for (const [name, field] of query) {
    if (!['page', 'library', 'pdf', 'ann', 'rect'].includes(name) || query.getAll(name).length !== 1
      || !field.trim() || /[\u0000-\u001f\u007f]/.test(field)) return;
  }
  const page = Number(query.get('page'));
  if (!Number.isSafeInteger(page) || page < 1 || (origin.page != null && origin.page !== page)) return;
  if (query.has('library') && query.get('library') !== origin.sourceLibraryId) return;
  if (query.has('pdf') && query.get('pdf') !== origin.sourcePdfId) return;
  if (query.has('rect')) {
    const fields = query.get('rect')!.split(',');
    if (fields.length !== 4 || fields.some((part) => !part.trim())) return;
    const [x, y, w, h] = fields.map(Number);
    if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 ||
      x + w > 1.0001 || y + h > 1.0001) return;
  }
  return value;
}

export const MAX_IMAGE_CHARS = 400_000;

/** Keep exactly the bytes that earlier Folio versions stored. In particular,
 * browsers accept unpadded base64. An unrelated edit must never normalize a
 * pinned image away. Only new captures go through the stricter checks below. */
export function storedClipImage(value: unknown): string | null {
  return typeof value === 'string' && value.length <= MAX_IMAGE_CHARS &&
    /^data:image\/(png|jpeg|webp);base64,/.test(value) ? value : null;
}

const checksumTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let crc = i;
  for (let b = 0; b < 8; b++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});

function png(bytes: string): boolean {
  if (!bytes.startsWith('\x89PNG\r\n\x1a\n\0\0\0\rIHDR')) return false;
  const byte = (i: number) => bytes.charCodeAt(i);
  const u32 = (i: number) => byte(i) * 0x1000000 + byte(i + 1) * 65536 + byte(i + 2) * 256 + byte(i + 3);
  if (!u32(16) || !u32(20) || u32(16) > 0x7fffffff || u32(20) > 0x7fffffff) return false;
  const depths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
  if (!depths[byte(25)]?.includes(byte(24)) || byte(26) || byte(27) || byte(28) > 1) return false;
  let palette = false, data = 0, zlib = '';
  for (let i = 8; i + 12 <= bytes.length;) {
    const len = u32(i), end = i + 8 + len;
    if (end + 4 > bytes.length) return false;
    let crc = 0xffffffff;
    for (let p = i + 4; p < end; p++) crc = (crc >>> 8) ^ checksumTable[(crc ^ byte(p)) & 255];
    if ((~crc >>> 0) !== u32(end)) return false;
    const tag = bytes.slice(i + 4, i + 8);
    if (tag === 'IHDR' && i !== 8) return false;
    if (tag === 'PLTE') palette = len >= 3 && !(len % 3);
    if (tag === 'IDAT') {
      data += len;
      if (zlib.length < 2) zlib += bytes.slice(i + 8, Math.min(end, i + 10));
    }
    if (tag === 'IEND') {
      const cmf = zlib.charCodeAt(0), flags = zlib.charCodeAt(1);
      return len === 0 && end + 4 === bytes.length && data > 7 && (byte(25) !== 3 || palette) &&
        (cmf & 15) === 8 && cmf <= 120 && !(flags & 32) && (cmf * 256 + flags) % 31 === 0;
    }
    i = end + 4;
  }
  return false;
}

function jpeg(bytes: string): boolean {
  if (!bytes.startsWith('\xff\xd8\xff') || !bytes.endsWith('\xff\xd9')) return false;
  const byte = (i: number) => bytes.charCodeAt(i);
  const u16 = (i: number) => byte(i) * 256 + byte(i + 1);
  let frame = false, quantization = false;
  for (let i = 2; i + 4 < bytes.length;) {
    if (byte(i++) !== 255) return false;
    while (byte(i) === 255) i++;
    const marker = byte(i++), size = u16(i);
    if (size < 2 || i + size >= bytes.length) return false;
    if (marker === 0xdb) quantization = size >= 67;
    if (marker >= 0xc0 && marker <= 0xc2) {
      frame = !!u16(i + 3) && !!u16(i + 5) && byte(i + 7) > 0 && size === 8 + 3 * byte(i + 7);
    }
    if (marker === 0xda) {
      return frame && quantization && byte(i + 2) > 0 && size === 6 + 2 * byte(i + 2) && i + size < bytes.length - 2;
    }
    i += size;
  }
  return false;
}

function webp(bytes: string): boolean {
  const byte = (i: number) => bytes.charCodeAt(i);
  const u32 = (i: number) => byte(i) + 256 * byte(i + 1) + 65536 * byte(i + 2) + 16777216 * byte(i + 3);
  if (!bytes.startsWith('RIFF') || bytes.slice(8, 12) !== 'WEBP' || u32(4) + 8 !== bytes.length) return false;
  let frame = false;
  for (let i = 12; i < bytes.length;) {
    const kind = bytes.slice(i, i + 4), size = u32(i + 4);
    const start = i + 8;
    if (!Number.isFinite(size) || start + size + size % 2 > bytes.length) return false;
    if (kind === 'VP8 ') {
      const dimension = (p: number) => (byte(p) + 256 * byte(p + 1)) & 0x3fff;
      const firstPartition = (u32(start) & 0xffffff) >>> 5;
      frame = size > 10 + firstPartition && firstPartition > 0 && !(byte(start) & 1) &&
        bytes.slice(start + 3, start + 6) === '\x9d\x01\x2a' && !!dimension(start + 6) && !!dimension(start + 8);
    }
    if (kind === 'VP8L') frame = size > 5 && byte(start) === 0x2f && !(byte(start + 4) & 0xe0);
    i = start + size + size % 2;
  }
  return frame;
}

/** The event must decide synchronously whether the sender needs its fallback.
 * Check encoded bytes, headers, dimensions and frame contents before staging.
 * The browser remains responsible for decoding the compressed pixels. */
export function imageOrNull(value: unknown): string | null {
  const url = storedClipImage(value);
  if (!url) return null;
  const [header, payload] = url.split(',', 2);
  if (url.length !== header.length + payload.length + 1) return null;
  const compact = payload.replace(/[\t\n\f\r ]/g, '');
  if (compact.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return null;
  try {
    const bytes = atob(compact);
    if (bytes.length < 24 || btoa(bytes).replace(/=+$/, '') !== compact.replace(/=+$/, '')) return null;
    const valid = header === 'data:image/png;base64' ? png(bytes) :
      header === 'data:image/jpeg;base64' ? jpeg(bytes) : webp(bytes);
    return valid ? url : null;
  } catch {
    return null;
  }
}
