// Leaf contract for scholarly clips captured in the Reader (copy, equation crop, snapshot, table).
// The Reader emits each clip as a window CustomEvent so the Clipboard Manager, Notes and other
// suites can collect them without importing Reader code. No app imports: any layer may use it.

export type ReaderClipContentType = 'text' | 'quote' | 'cite' | 'equation' | 'table' | 'image';

export interface ReaderClip {
  text: string;
  contentType: ReaderClipContentType;
  /** Which reader surface captured the clip. */
  origin: 'Reader' | 'EPUB';
  sourceDocId: string;
  sourceLibraryId?: string;
  sourcePdfId?: string;
  citekey: string;
  authors: string;
  year: number | null;
  page: number;
  /** Last page when the clip spans several pages (e.g. a highlight across a page break). */
  pageEnd?: number;
  highlightColor?: string;
  imageDataUrl?: string;
  latex?: string;
  tableRows?: string[][];
  /** The user's comment and tags on an annotation, kept as the clip's note. */
  note?: string;
  /** folio://doc/<id>?page=N deep link back to the source page. */
  provenanceUrl: string;
  createdAt: string;
}

export const READER_CLIP_EVENT = 'folio:clip';

// A native copy bubbles from the reader to the shell. Carry only the event's
// disposition to that listener, never stage the same passage twice.
export const readerCopies = new WeakMap<ClipboardEvent, boolean>();

/** folio://doc/<id>?page=N link, matching research_bus_core's provenance format. */
export function readerProvenanceUrl(docId: string, page: number, pdfId?: string): string {
  const p = Math.max(1, Math.floor(page) || 1);
  return `folio://doc/${encodeURIComponent(docId)}?page=${p}${pdfId ? '&pdf=' + encodeURIComponent(pdfId) : ''}`;
}

/** Notes live across libraries. A document ID alone cannot identify their source.
 * Encode parentheses as well, so a Markdown parser cannot truncate the link. */
export function noteSourceUrl(docId: string, page?: number, libraryId?: string, pdfId?: string): string {
  const query = new URLSearchParams();
  if (page) query.set('page', String(Math.max(1, Math.floor(page))));
  if (libraryId) query.set('library', libraryId);
  if (page && pdfId) query.set('pdf', pdfId);
  const id = encodeURIComponent(docId).replaceAll('(', '%28').replaceAll(')', '%29');
  return `folio://doc/${id}${query.size ? '?' + query.toString() : ''}`;
}

/** Short author-year label such as "Ye et al., 2022" for a clip. */
export function clipCitationLabel(
  clip: Pick<ReaderClip, 'authors' | 'year' | 'page' | 'pageEnd'> & { origin?: ReaderClip['origin'] },
): string {
  const names = clip.authors
    .split(/;|\band\b|&/)
    .map((s) => s.trim())
    .filter(Boolean);
  const surname = (n: string) => (n.includes(',') ? n.split(',')[0] : n.split(/\s+/).pop() ?? n).trim();
  const who =
    names.length === 0
      ? 'Anon.'
      : names.length === 1
        ? surname(names[0])
        : names.length === 2
          ? `${surname(names[0])} & ${surname(names[1])}`
          : `${surname(names[0])} et al.`;
  const { page, pageEnd } = clip;
  const range = pageEnd !== undefined && Number.isSafeInteger(pageEnd) && pageEnd > page;
  const unit = clip.origin === 'EPUB' ? 'ch.' : range ? 'pp.' : 'p.';
  return `${who}, ${clip.year ?? 'n.d.'}, ${unit} ${range ? `${page}–${pageEnd}` : page}`;
}

/** Dispatches a clip. Returns true when a listener (e.g. the Clipboard Manager) took it via preventDefault(). */
export function emitReaderClip(clip: ReaderClip): boolean {
  if (typeof window === 'undefined') return false;
  const ev = new CustomEvent<ReaderClip>(READER_CLIP_EVENT, { detail: clip, cancelable: true });
  window.dispatchEvent(ev);
  return ev.defaultPrevented;
}

/** Subscribes to Reader clips; returns an unsubscribe function. */
export function onReaderClip(listener: (clip: ReaderClip) => void): () => void {
  const h = (e: Event) => {
    const d = (e as CustomEvent<ReaderClip>).detail;
    if (d && typeof d.text === 'string') listener(d);
  };
  window.addEventListener(READER_CLIP_EVENT, h);
  return () => window.removeEventListener(READER_CLIP_EVENT, h);
}
