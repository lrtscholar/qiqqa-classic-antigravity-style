import type { DocExtraUserMeta, PdfHighlightItem, ReaderHighlightRef } from './qiqqa_doc_extra';
import { deleteAnnotationsWithUndo, undoAnnotationDeletion, type AnnotationDeletion } from './reader_annot_core';
import { argbToHex, type DocRecord, type NativeDocDetailPayload } from './bridge';

/** Never splice live annotations while waiting for a native erase or a
 * browser storage lock. A concurrent mark or note must survive the commit. */
export function stageAnnotationChange(extra: DocExtraUserMeta, change: string[] | AnnotationDeletion) {
  const staged = { ...extra, inkStrokes: { ...extra.inkStrokes } };
  if (Array.isArray(change)) {
    const deletion = deleteAnnotationsWithUndo(staged, change);
    if (deletion.count && deletion.count === change.length) return { staged, deletion };
  } else if (change.count && undoAnnotationDeletion(staged, change) === change.count) {
    return { staged, deletion: change };
  }
}

export function readerHighlightRef(value: unknown): ReaderHighlightRef | undefined {
  const ref = value as ReaderHighlightRef | null;
  if (ref && typeof ref.id === 'string' && ref.id && typeof ref.anchor_id === 'string' && ref.anchor_id &&
      Number.isSafeInteger(ref.modified_at_ms)) {
    return { id: ref.id, anchor_id: ref.anchor_id, modified_at_ms: ref.modified_at_ms };
  }
}

/** Retry a known rejection on the same file only. An interrupted insert or
 * malformed success receipt may already have a native row. Never duplicate it. */
export function canRetryHighlight(mark: PdfHighlightItem, libraryId: string, docId: string, hash?: string | null) {
  const draft = mark.nativeDraft;
  return !mark.nativeAnnotation && draft?.status === 'failed' && draft.libraryId === libraryId &&
    draft.docId === docId && !!hash && draft.contentBlake3 === hash;
}

/** Check every receipt by identity. SQLite's page order need not match the
 * order in which marks were selected in the sidebar. */
export function updatedHighlightRefs(before: ReaderHighlightRef[], response: unknown) {
  if (!Array.isArray(response) || response.length !== before.length || new Set(before.map((ref) => ref.id)).size !== before.length) return;
  const updated = new Map<string, ReaderHighlightRef>();
  for (const input of response) {
    const ref = readerHighlightRef(input);
    if (!ref || updated.has(ref.id)) return;
    updated.set(ref.id, ref);
  }
  if (before.every((ref) => {
    const next = updated.get(ref.id);
    return next && next.anchor_id === ref.anchor_id && next.modified_at_ms > ref.modified_at_ms;
  })) return updated;
}

/** Keep the existing margin text API, retaining IDs even for identical
 * quotes. Notes without an annotation identity are never guessed at. */
const noteIds = new WeakMap<string[], (string | undefined)[]>();

export function nativeMarginNotes(rows: { id: string; text: string }[]) {
  const text = rows.map((row) => row.text);
  noteIds.set(text, rows.map((row) => row.id));
  return text;
}

export function changeMarginNotes(notes: string[] = [], marks: PdfHighlightItem[], deleted: boolean) {
  const prior = noteIds.get(notes);
  const ids = marks.map((mark) => mark.nativeAnnotation?.id ?? mark.id);
  const next: string[] = [], keys: (string | undefined)[] = [];
  notes.forEach((text, i) => {
    const id = prior?.[i];
    if (!id || !ids.includes(id)) {
      next.push(text);
      keys.push(id);
    }
  });
  if (!deleted) marks.forEach((mark, i) => {
    keys.push(ids[i]);
    next.push(`[${mark.cfi ? 'ch.' : 'p.'}${mark.page}] "${mark.text.slice(0, 160)}"`);
  });
  noteIds.set(next, keys);
  return next;
}

type NativeRow = NativeDocDetailPayload['annotations'][number];

/** Unlike a margin preview, a report retains the complete text and structural locator.
 * These rows are read-only. Never insert them into the Reader's editable overlay. */
export type ReportHighlight = Omit<PdfHighlightItem, 'createdAt' | 'nativeAnnotation'> & {
  createdAt?: string;
  nativeAnnotation?: Omit<ReaderHighlightRef, 'modified_at_ms'> & { modified_at_ms?: number };
  nativeLocator?: NativeRow[1]['locator'];
  libraryComment?: string;
};

export interface AnnotationReportSource {
  highlights: ReadonlyMap<DocRecord, ReportHighlight[]>;
  native: boolean;
  expired: () => boolean;
}

/** A pending write may acquire its receipt while a native read is in flight.
 * Discard that snapshot instead of treating the new receipt as a peer deletion. */
export function receiptRevision(marks: PdfHighlightItem[] = []) {
  return JSON.stringify(marks.filter((mark) => mark.nativeAnnotation || mark.nativeDraft)
    .map((mark) => [mark.id, mark.nativeAnnotation, mark.nativeDraft?.status]));
}

export function currentAnnotationLocation(libraryId: string, doc: DocRecord, [ann, anchor]: NativeRow) {
  if (!ann.id || !anchor.id || ann.deleted_hlc || anchor.deleted_hlc ||
      (ann.library_id !== undefined && ann.library_id !== libraryId) ||
      (anchor.library_id !== undefined && anchor.library_id !== libraryId) ||
      (anchor.target_id !== undefined && anchor.target_id !== doc.id) ||
      (ann.anchor_id !== undefined && ann.anchor_id !== anchor.id)) return;
  const loc = anchor.locator;
  if (doc.doc_kind === 'pdf' && (loc?.kind === 'pdf_region' || loc?.kind === 'pdf_rect') &&
      doc.content_blake3 && loc.content_blake3 === doc.content_blake3 &&
      typeof loc.page === 'number' && Number.isSafeInteger(loc.page) && loc.page > 0) {
    return { page: loc.page };
  }
  if (doc.doc_kind.startsWith('epub') && loc?.kind === 'epub_cfi' &&
      typeof loc.spine_idx === 'number' && Number.isSafeInteger(loc.spine_idx) && loc.spine_idx >= 0 &&
      typeof loc.cfi === 'string' && loc.cfi) {
    return { page: loc.spine_idx + 1, epubSpineIndex: loc.spine_idx, cfi: loc.cfi };
  }
}

/** Keep equal passages with different identities. A rejected or unconfirmed
 * overlay can never hide (or claim) a saved annotation from the vault. */
export function mergeReportHighlights(
  libraryId: string, doc: DocRecord, local: PdfHighlightItem[], rows?: NativeRow[]
): ReportHighlight[] {
  // Only a successful live read establishes which native IDs still exist.
  // Browser-only backups have no vault to consult. Keep their local overlays.
  if (!rows) return local.filter((mark) => !mark.nativeDraft);
  const saved = new Map<string, ReportHighlight>();
  for (const row of rows) {
    const [ann, anchor] = row;
    const location = currentAnnotationLocation(libraryId, doc, row);
    if (!location || ann.suppress_in_report) continue;
    saved.set(ann.id, {
      id: ann.id, ...location, nativeLocator: anchor.locator,
      nativeAnnotation: { id: ann.id, anchor_id: anchor.id, modified_at_ms: ann.modified_at_ms },
      rects: [], color: argbToHex(ann.color_argb),
      semanticLabel: ann.ann_kind === 'note' ? 'Note' : ann.ann_kind === 'margin_box' ? 'Margin note' : 'Highlight',
      text: anchor.quote?.exact ?? '', comment: ann.body_md, tags: ann.tags ?? [],
    });
  }
  const result: ReportHighlight[] = [];
  for (const mark of local) {
    if (mark.nativeDraft) continue;
    const ref = mark.nativeAnnotation;
    if (!ref) {
      result.push(mark);
      continue;
    }
    // The native query omits tombstones. Absent IDs are never current
    // evidence. The original overlay and any personal comment stay intact.
    const vault = saved.get(ref.id);
    if (vault?.nativeAnnotation?.anchor_id === ref.anchor_id) {
      saved.delete(ref.id);
      result.push({
        ...mark, ...vault, id: mark.id, rects: mark.rects,
        color: mark.color, semanticLabel: mark.semanticLabel || vault.semanticLabel,
        tags: [...new Set([...mark.tags, ...vault.tags])],
        text: vault.text || mark.text, comment: mark.comment || vault.comment,
        libraryComment: mark.comment && vault.comment && mark.comment !== vault.comment ? vault.comment : undefined,
      });
    }
  }
  return result.concat([...saved.values()]);
}
