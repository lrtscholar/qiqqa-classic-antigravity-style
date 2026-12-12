// Per-document user metadata: highlight, box, ink and OCR models, normalisation and BibTeX formatting.

import type { DocRecord } from './bridge';
import type { PersistedDeepOcrPage } from './deep_ocr_core';

// ============================================================================
// Rich Qiqqa Highlight, Box Annotation, Ink & Local OCR Metadata Models
// ============================================================================

export interface NormalizedPageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Stable native identity and version. Text and page are not unique keys. */
export interface ReaderHighlightRef {
  id: string;
  anchor_id: string;
  modified_at_ms: number;
}

export interface PdfHighlightItem {
  id: string;
  page: number;
  cfi?: string;
  epubSpineIndex?: number;
  nativeAnnotation?: ReaderHighlightRef;
  /** Unconfirmed desktop writes remain visible drafts, never new evidence. */
  nativeDraft?: {
    libraryId: string;
    docId: string;
    contentBlake3: string;
    status: 'pending' | 'failed' | 'unknown';
  };
  rects: NormalizedPageRect[];
  color: string;
  semanticLabel: string;
  text: string;
  comment: string;
  tags: string[];
  createdAt: string;
  /** How the mark is drawn; missing means a classic highlight. */
  style?: PdfMarkupStyle;
  /** Set when the mark was imported from the PDF file itself (see reader_annot_pdf_core.ts). */
  pdfSource?: PdfSourceTag;
  /** For a mark imported from Zotero: hash of the values it was imported with (see import_merge_core). */
  zoteroHash?: string;
}

/**
 * Where an imported annotation came from: its import key (`page:ref`, ref = the PDF.js id of
 * the annotation object) and a signature of the mark as imported, so export and print can tell
 * an untouched original (left to the PDF) from one the user edited. `n`: how many Folio ink
 * strokes the one PDF ink annotation became.
 */
export interface PdfSourceTag {
  key: string;
  sig: string;
  n?: number;
}

export type PdfMarkupStyle = 'highlight' | 'underline' | 'strike' | 'squiggly';

export interface PdfBoxAnnotationItem {
  id: string;
  page: number;
  left: number;
  top: number;
  width: number;
  height: number;
  color: string;
  text: string;
  tags: string[];
  commentAlwaysVisible?: boolean;
  suppressImage?: boolean;
  suppressText?: boolean;
  rating?: number;
  followUpDate?: string;
  creator?: string;
  extractedText?: string;
  imageDataUrl?: string;
  createdAt?: string;
  /** Callout leader-line anchor (page fractions); present only on callout boxes. */
  calloutAnchor?: { x: number; y: number };
  pdfSource?: PdfSourceTag;
  /** For a note imported from Zotero: hash of the values it was imported with (see import_merge_core). */
  zoteroHash?: string;
}

export interface PdfInkStrokeItem {
  color: string;
  width?: number;
  points: { x: number; y: number }[];
  pdfSource?: PdfSourceTag;
}

export interface PersistedOcrPage {
  text: string;
  words: { text: string; left: number; top: number; width: number; height: number }[];
}

/** A reader outline entry the user added (for PDFs without their own outline, or extra marks). */
export interface UserOutlineEntry {
  id: string;
  title: string;
  page: number;
  /** 0 = top level; each step indents one level. */
  level: number;
}

export interface DocExtraUserMeta {
  bibType: string;
  volume: string;
  number: string;
  pages: string;
  publisher: string;
  comments: string;
  colour: string;
  rawBibtexOverride?: string;
  pdfPassword?: string;
  dateAdded: string;
  dateLastRead: string;
  dateLastCited: string;
  boxAnnotations: PdfBoxAnnotationItem[];
  highlights?: PdfHighlightItem[];
  inkStrokes?: Record<number, PdfInkStrokeItem[]>;
  ocrPages?: Record<number, PersistedOcrPage>;
  /** Optional Deep OCR (local PaddleOCR-VL) Markdown per page; separate from the Tesseract text layer. */
  deepOcrPages?: Record<number, PersistedDeepOcrPage>;
  customBibFields?: { key: string; value: string }[];
  /** Better BibTeX-style pinned citekey: pattern runs and clash fixes never change it. */
  citekeyPinned?: boolean;
  /** Outline entries the user added in the reader sidebar. */
  userOutline?: UserOutlineEntry[];
  /** Keys (`page:ref`) of annotations already imported from the PDF file, so a second import adds nothing twice. */
  importedPdfAnnots?: string[];
  /** Name of the primary file (used when it is opened in another app or exported); see rename_template.ts. */
  primaryFileName?: string;
  /** File-specific fields above belong to this file. A previous primary keeps its own marks. */
  browserPdfId?: string;
  otherPdfFiles?: Record<string, PdfFileExtra>;
}

export type PdfFileExtra = Partial<Pick<DocExtraUserMeta,
  'primaryFileName' | 'pdfPassword' | 'highlights' | 'boxAnnotations' | 'inkStrokes' |
  'ocrPages' | 'deepOcrPages' | 'userOutline' | 'importedPdfAnnots'>>;

export function ensureDocExtraNormalized(ex: DocExtraUserMeta): DocExtraUserMeta {
  if (!Array.isArray(ex.boxAnnotations)) ex.boxAnnotations = [];
  if (!Array.isArray(ex.highlights)) ex.highlights = [];
  if (!Array.isArray(ex.customBibFields)) ex.customBibFields = [];
  if (!ex.inkStrokes || typeof ex.inkStrokes !== 'object') ex.inkStrokes = {};
  if (!ex.ocrPages || typeof ex.ocrPages !== 'object') ex.ocrPages = {};
  return ex;
}

export function formatDocBibtex(doc: DocRecord, extra: DocExtraUserMeta): string {
  ensureDocExtraNormalized(extra);
  if (extra.rawBibtexOverride !== undefined) return extra.rawBibtexOverride;
  if (!doc.citekey && !doc.title) return '';
  const key = doc.citekey || 'unknown';
  const venueField = extra.bibType === 'inproceedings' ? 'booktitle' : 'journal';
  const lines = [
    `@${extra.bibType || 'article'}{${key},`,
    `  title = {${doc.title}},`,
    `  author = {${doc.authors_display}},`,
  ];
  if (doc.year) lines.push(`  year = {${doc.year}},`);
  if (doc.venue) lines.push(`  ${venueField} = {${doc.venue}},`);
  if (extra.volume) lines.push(`  volume = {${extra.volume}},`);
  if (extra.number) lines.push(`  number = {${extra.number}},`);
  if (extra.pages) lines.push(`  pages = {${extra.pages}},`);
  if (extra.publisher) lines.push(`  publisher = {${extra.publisher}},`);
  if (doc.doi) lines.push(`  doi = {${doc.doi}},`);
  for (const cf of extra.customBibFields ?? []) {
    if (cf.key.trim() && cf.value.trim()) {
      lines.push(`  ${cf.key.trim().replace(/\s+/g, '_')} = {${cf.value.trim()}},`);
    }
  }
  lines.push('}');
  return lines.join('\n');
}

/**
 * The item pane's item-type edit: the type is saved like every other field (it can be part of
 * file names), and the BibTeX is rebuilt from the fields.
 */
export function applyItemTypeEdit(doc: DocRecord, extra: DocExtraUserMeta, bibType: string, save: (doc: DocRecord) => void): void {
  extra.bibType = bibType;
  extra.rawBibtexOverride = undefined;
  save(doc);
}
