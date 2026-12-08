// Copy with provenance: every copy in the PDF/EPUB reader becomes a scholarly clip (doc, citekey,
// authors, year, page) on the 'folio:clip' event, and "Copy with Citation" appends an author-year
// reference so pasted quotes stay attributable.
import type { DocRecord } from './bridge';
import { copyTextReporting } from './copy_text';
import {
  clipCitationLabel,
  emitReaderClip,
  readerProvenanceUrl,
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
  extra: Partial<Pick<ReaderClip, 'highlightColor' | 'imageDataUrl' | 'latex' | 'tableRows'>> = {}
): ReaderClip {
  return {
    text,
    contentType,
    origin: isEpub ? 'EPUB' : 'Reader',
    sourceDocId: doc.id,
    citekey: doc.citekey,
    authors: doc.authors_display,
    year: doc.year ?? null,
    page,
    provenanceUrl: readerProvenanceUrl(doc.id, page),
    createdAt: new Date().toISOString(),
    ...extra,
  };
}

/** "quote" (Author et al., 2020, p. 4) followed by the citekey, as pasted by Copy with Citation. */
export function quoteWithCitation(clip: ReaderClip): string {
  return `“${clip.text}” (${clipCitationLabel(clip)}) [@${clip.citekey}]`;
}

export function copyClipWithCitation(clip: ReaderClip, onToast: (m: string) => void): void {
  emitReaderClip({ ...clip, contentType: 'citation' });
  void copyTextReporting(quoteWithCitation(clip), `Copied quote with citation (${clipCitationLabel(clip)})`, onToast);
}

/** Page number of the sheet holding the start of `range`, or the current page. */
export function pageOfRange(range: Range, fallback: number): number {
  const n = range.startContainer;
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
  if (root) root.dataset.clipDoc = doc.id;
  for (const sel of ['#pr-stage', '#pr-stage-secondary']) {
    const stage = container.querySelector<HTMLElement>(sel);
    if (!stage) continue;
    stage.addEventListener('copy', () => {
      const s = window.getSelection();
      if (!s || s.isCollapsed || s.rangeCount === 0) return;
      const text = s.toString().replace(/\s+/g, ' ').trim();
      if (text.length < 1) return;
      const page = isEpub ? rs.epubChapterIdx + 1 : pageOfRange(s.getRangeAt(0), rs.page);
      emitReaderClip(makeReaderClip(doc, isEpub, text, page, 'quote'));
    });
  }
}
