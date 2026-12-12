import type { DocExtraUserMeta, PdfHighlightItem, ReaderHighlightRef } from './qiqqa_doc_extra';
import { deleteAnnotationsWithUndo, undoAnnotationDeletion, type AnnotationDeletion } from './reader_annot_core';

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
