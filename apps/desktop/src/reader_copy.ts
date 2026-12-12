// With automatic capture enabled, a PDF/EPUB copy becomes a scholarly clip (doc, citekey,
// authors, year, page) on the 'folio:clip' event, and "Copy with Citation" appends an author-year
// reference so pasted quotes stay attributable.
import type { DocRecord } from './bridge';
import { activePdfId } from './pdf_file_details';
import { copyTextReporting } from './copy_text';
import { automaticClipMode } from './clip_stack_settings';
import {
  clipCitationLabel,
  emitReaderClip,
  readerProvenanceUrl,
  readerCopies,
  type ReaderClip,
  type ReaderClipContentType,
} from './reader_clip_events';
import type { ReaderSession } from './qiqqa_reader_types';

export function makeReaderClip(
  doc: DocRecord,
  isEpub: boolean,
  text: string,
  page: number,
  contentType: ReaderClipContentType,
  extra: Partial<Pick<ReaderClip, 'highlightColor' | 'imageDataUrl' | 'latex' | 'tableRows' | 'pageEnd' | 'provenanceUrl' | 'sourceLibraryId'>> = {}
): ReaderClip {
  const sourcePdfId = isEpub ? undefined : activePdfId(doc);
  return {
    text,
    contentType,
    origin: isEpub ? 'EPUB' : 'Reader',
    sourceDocId: doc.id,
    ...(sourcePdfId && { sourcePdfId }),
    citekey: doc.citekey,
    authors: doc.authors_display,
    year: doc.year ?? null,
    page,
    provenanceUrl: readerProvenanceUrl(doc.id, page, sourcePdfId),
    createdAt: new Date().toISOString(),
    ...extra,
  };
}

/** "quote" (Author et al., 2020, p. 4) followed by the citekey, as pasted by Copy with Citation. */
export function quoteWithCitation(clip: ReaderClip): string {
  return `“${clip.text}” (${clipCitationLabel(clip)}) [@${clip.citekey}]`;
}

export function copyClipWithCitation(clip: ReaderClip, onToast: (m: string) => void): void {
  copyReaderText({ ...clip, contentType: 'cite' }, quoteWithCitation(clip), `Copied quote with citation (${clipCitationLabel(clip)})`, onToast);
}

/** Explicit Add actions use emitReaderClip directly. Native copies, Copy with
 * Citation and automatic highlight collection all respect the same switches. */
export function captureReaderCopy(clip: ReaderClip): boolean {
  return !!automaticClipMode() && emitReaderClip(clip);
}

/** Decode the exact crop we are about to send. A cancelable clip event has
 * to finish synchronously, so prepare the preview before enabling Add.
 * Copying the equation as text stays available even if this image fails. */
export function checkCrop(modal: HTMLElement, selector: string, source: string): () => boolean {
  if (!source) return () => true; // text-only crop
  const img = modal.querySelector('img');
  const button = modal.querySelector<HTMLButtonElement>(selector);
  if (!button || !img || img.src !== source) return () => false;
  let ready = false;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  const finish = (ok: boolean) => {
    if (!modal.isConnected) return;
    ready = ok;
    button.removeAttribute('aria-busy');
    button.disabled = false; // A failed preview offers the alternate action on click.
  };
  void img.decode().then(() => finish(img.naturalWidth > 0 && img.naturalHeight > 0), () => finish(false));
  return () => ready && img.src === source && modal.isConnected;
}

export function copyReaderText(clip: ReaderClip | null, text: string, success: string, onToast: (m: string) => void): void {
  const accepted = clip && captureReaderCopy(clip);
  void copyTextReporting(text, success, onToast, undefined, accepted ? 'reader-captured' : 'internal');
}

/** Page number of the sheet holding the start (or end) of `range`, or the current page. */
export function pageOfRange(range: Range, fallback: number, edge: 'start' | 'end' = 'start'): number {
  const n = edge === 'start' ? range.startContainer : range.endContainer;
  const el = n instanceof Element ? n : n.parentElement;
  const sheet = el?.closest<HTMLElement>('[data-page-sheet]');
  return Number(sheet?.dataset.pageSheet) || fallback;
}

/**
 * Emits a clip for every native copy (Ctrl+C, context-menu Copy) inside the reader stages and
 * marks the reader root with data-clip-doc so generic copy listeners can attribute copies.
 */
export function wireReaderCopyProvenance(rv: ReaderSession): void {
  const { container, doc, rs, isEpub } = rv;
  const root = container.querySelector<HTMLElement>('#pr-root-focus');
  // A native hydration can mutate the paper in place while the old text
  // layer is still visible. Attribute both copy listeners to that layer.
  const displayed = { ...doc };
  if (root) {
    root.dataset.clipDoc = rv.source.docId;
    root.dataset.clipLibrary = rv.source.libraryId;
    root.dataset.clipPdf = rv.source.pdfId ?? '';
  }
  for (const sel of ['#pr-stage', '#pr-stage-secondary']) {
    const stage = container.querySelector<HTMLElement>(sel);
    if (!stage) continue;
    stage.addEventListener('copy', (event) => {
      const s = window.getSelection();
      if (!s || s.isCollapsed || s.rangeCount === 0) return;
      const text = s.toString().replace(/\s+/g, ' ').trim();
      if (text.length < 1) return;
      const range = s.getRangeAt(0);
      if (!stage.contains(range.commonAncestorContainer)) return;
      const page = isEpub ? rs.epubChapterIdx + 1 : pageOfRange(range, rs.page);
      const end = isEpub ? page : pageOfRange(range, page, 'end');
      readerCopies.set(event, captureReaderCopy(makeReaderClip(displayed, isEpub, text, page, 'quote',
        { sourceLibraryId: rv.ctx.libraryId, ...(end > page && { pageEnd: end }) })));
    });
  }
}
