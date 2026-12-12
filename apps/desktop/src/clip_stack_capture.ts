// Keep different annotations separate even when a paper repeats the same
// quotation or two crops on one page share their automatic caption.
interface Details {
  note?: string;
  imageDataUrl?: string | null;
  highlightColor?: string | null;
  provenanceUrl?: string;
  page?: number | null;
  pageEnd?: number | null;
}

export function compatibleCapture(clip: Details, input: Details): boolean {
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

/** A size cap alone would let an invalid snapshot suppress the sender's
 * fallback. Check the encoded bytes and container before accepting a copy. */
export function imageOrNull(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_IMAGE_CHARS) return null;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4) return null;
  let bytes: string;
  try {
    bytes = atob(match[2]);
    if (btoa(bytes) !== match[2]) return null;
  } catch {
    return null;
  }
  if (bytes.length < 24) return null;
  if (match[1] === 'png') {
    return bytes.startsWith('\x89PNG\r\n\x1a\n\0\0\0\rIHDR') &&
      bytes.includes('IDAT', 33) && bytes.endsWith('\0\0\0\0IEND\xaeB\x60\x82') ? value : null;
  }
  if (match[1] === 'jpeg') {
    return bytes.startsWith('\xff\xd8\xff') && bytes.includes('\xff\xda') && bytes.endsWith('\xff\xd9') ? value : null;
  }
  const size = bytes.charCodeAt(4) + 256 * bytes.charCodeAt(5) + 65536 * bytes.charCodeAt(6) + 16777216 * bytes.charCodeAt(7);
  return bytes.startsWith('RIFF') && /^WEBPVP8[ XL]/.test(bytes.slice(8, 16)) && size + 8 === bytes.length ? value : null;
}
