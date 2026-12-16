import { shell } from './app_shell';
import { setToast, state } from './app_state';
import { desktopStep, hexToArgb, isTauriRuntime, type DocRecord } from './bridge';
import { saveBrowserExtras } from './browser_library';
import { activePdfId, pdfRevision } from './pdf_file_details';
import type { PdfHighlightItem, ReaderHighlightRef } from './qiqqa_doc_extra';
import type { AnnotationDeletion } from './reader_annot_core';
import { canRetryHighlight, changeMarginNotes, readerHighlightRef, stageAnnotationChange, updatedHighlightRefs } from './reader_annotation_changes';
import { observeResearchGraph } from './research_bus';

const pendingInserts = new Map<string, Promise<void>>();
const pendingChanges = new Set<string>();

function currentFile(doc: DocRecord, libraryId: string) {
  const live = state.docs.find((d) => d.id === doc.id);
  return !!live && libraryId === state.activeLibraryId && live.content_blake3 === doc.content_blake3
    && pdfRevision(libraryId, live) === pdfRevision(libraryId, doc);
}

async function insertHighlights(doc: DocRecord, libraryId: string, marks: PdfHighlightItem[]) {
  const book = doc.doc_kind.startsWith('epub');
  if (book && marks.some((m) => !m.cfi || !Number.isSafeInteger(m.epubSpineIndex) ||
      m.epubSpineIndex! < 0 || m.epubSpineIndex! >= 0xffffffff)) {
    return setToast('Select a passage in the current EPUB chapter before highlighting.');
  }
  if (isTauriRuntime() && state.usingNativeVaultDocs && doc.content_blake3) {
    const contentBlake3 = doc.content_blake3;
    const liveMarks = state.docExtras[doc.id]?.highlights;
    if (!currentFile(doc, libraryId) || marks.some((mark) => !liveMarks?.includes(mark) || mark.nativeAnnotation ||
        pendingInserts.has(mark.id) || (mark.nativeDraft && !canRetryHighlight(mark, libraryId, doc.id, contentBlake3)))) {
      return setToast('The highlight or file changed. Reopen the paper before saving.');
    }
    // Mark the entire selection before sending the first command. A sibling
    // reply or an unrelated metadata save may persist these marks at any time.
    for (const mark of marks) mark.nativeDraft = { libraryId, docId: doc.id, contentBlake3, status: 'pending' };
    await Promise.all(marks.map(async (mark) => {
      const result = await desktopStep<ReaderHighlightRef & { library_id: string }>('add_document_annotation', {
        libraryId, docId: doc.id, kind: 'highlight',
        page: book ? mark.epubSpineIndex : mark.page,
        epubCfi: book ? mark.cfi : null, expectedBlake3: doc.content_blake3,
        quads: mark.rects.map(({ left, top, width, height }) => ({ x: left, y: top, w: width, h: height })),
        quote: mark.text, comment: '', colorArgb: hexToArgb(mark.color),
      }, `save the highlight on ${book ? 'chapter' : 'page'} ${mark.page} to the library database`, setToast);
      // A primary promotion may have moved this mark into an archived file.
      const extra = state.docExtras[doc.id], file = activePdfId(doc);
      const details = file && extra?.browserPdfId !== file ? extra?.otherPdfFiles?.[file] : extra;
      const live = details?.highlights?.find((entry) => entry.id === mark.id);
      const ref = result.ok && result.value?.library_id === libraryId && readerHighlightRef(result.value);
      for (const item of new Set([mark, live])) {
        if (!item) continue;
        if (ref) {
          item.nativeAnnotation = ref;
          delete item.nativeDraft;
        } else {
          item.nativeDraft = { libraryId, docId: doc.id, contentBlake3, status: result.ok ? 'unknown' : 'failed' };
        }
      }
      if (result.ok && !ref) setToast('Could not confirm the saved annotation. Check the native report before editing it.');
    }));
  }
  if (!await shell.saveDocExtrasToStorage() || !currentFile(doc, libraryId)) return;
  const confirmed = marks.filter((mark) => !mark.nativeDraft);
  if (confirmed.length) state.marginNotes[doc.id] = changeMarginNotes(state.marginNotes[doc.id], confirmed, false);
  if (state.tab !== 'reader') shell.renderWorkspace();
  if (confirmed.length !== marks.length) return;
  const location = marks.length > 1 ? `pp.${marks[0].page}–${marks.at(-1)!.page}` : `${book ? 'ch.' : 'p.'}${marks[0].page}`;
  setToast(`Highlighted on @${doc.citekey} (${location}).`);
}

export async function saveHighlightAndNote(doc: DocRecord, marks: PdfHighlightItem[]) {
  if (marks.some((mark) => pendingInserts.has(mark.id))) return;
  const saving = insertHighlights(doc, state.activeLibraryId, marks);
  for (const mark of marks) pendingInserts.set(mark.id, saving);
  try {
    await saving;
  } finally {
    for (const mark of marks) pendingInserts.delete(mark.id);
    document.querySelectorAll('[data-reader-drafts]').forEach((slot) => slot.dispatchEvent(new Event('folio:highlight-status')));
  }
}

async function changeNative(libraryId: string, doc: DocRecord, refs: ReaderHighlightRef[], deleted: boolean) {
  const result = await desktopStep<ReaderHighlightRef[]>('set_document_annotations_deleted', {
    libraryId, docId: doc.id, expectedBlake3: doc.content_blake3, marks: refs, deleted,
  }, deleted ? 'erase the saved highlights' : 'restore the saved highlights', setToast);
  if (!result.ok) return;
  const updates = updatedHighlightRefs(refs, result.value);
  if (!updates) setToast('Could not confirm the native annotation change. Reopen the document to check it.');
  return updates;
}

function applyVersions(marks: PdfHighlightItem[], refs: Map<string, ReaderHighlightRef>) {
  for (const item of marks) {
    const ref = item.nativeAnnotation && refs.get(item.nativeAnnotation.id);
    if (ref) item.nativeAnnotation = ref;
  }
}

/** The native report and the Reader overlay must agree before we announce
 * an erase. Undo restores the same native IDs with the tombstone receipts. */
export async function changeReaderAnnotations(libraryId: string, doc: DocRecord, change: string[] | AnnotationDeletion) {
  const key = JSON.stringify([libraryId, doc.id]);
  if (pendingChanges.has(key)) {
    setToast('Wait for the previous annotation change to finish.');
    return;
  }
  pendingChanges.add(key);
  const deleted = Array.isArray(change);
  const stale = 'The document or selection changed. Reopen the paper before editing annotations.';
  try {
    if (deleted) await Promise.all(change.filter((k) => k.startsWith('hl:')).map((k) => pendingInserts.get(k.slice(3))));
    const extra = state.docExtras[doc.id];
    const current = () => currentFile(doc, libraryId) && state.docExtras[doc.id] === extra;
    const initial = extra && current() && stageAnnotationChange(extra, change);
    if (!initial) {
      setToast(stale);
      return;
    }
    const { deletion } = initial;
    const snapshot = JSON.stringify(deletion);
    const marks = deletion.highlights.map(({ item }) => item);
    const refs = marks.flatMap((mark) => mark.nativeAnnotation ? [mark.nativeAnnotation] : []);
    const native = isTauriRuntime();
    let updated: Map<string, ReaderHighlightRef> | undefined;
    if (native && refs.length) {
      if (!state.usingNativeVaultDocs || !doc.content_blake3 || refs.some((ref) => !readerHighlightRef(ref))) {
        setToast(stale);
        return;
      }
      updated = await changeNative(libraryId, doc, refs, deleted);
      if (!updated) return;
    }
    const stage = () => {
      // Re-read after IPC or waiting for another browser window's write.
      const next = current() && stageAnnotationChange(extra, change);
      if (!next || JSON.stringify(next.deletion) !== snapshot) return;
      if (updated && !deleted) applyVersions(marks, updated);
      return { [doc.id]: next.staged };
    };
    const next = native ? stage() : undefined;
    const saved = native ? !!next && shell.saveDocExtrasToStorage(next) : await saveBrowserExtras(undefined, stage);
    if (!saved) {
      if (updated) {
        const rollback = await changeNative(libraryId, doc, [...updated.values()], !deleted);
        if (!rollback) {
          setToast('The Reader and native report may differ. Reopen the paper and check the report before continuing.');
          return;
        }
        applyVersions(marks, rollback);
        if (deleted && current()) shell.saveDocExtrasToStorage({ [doc.id]: extra });
      }
      setToast('Could not save the annotation change. Your selection is still available. Check the paper before trying again.');
      return;
    }
    if (updated) applyVersions(marks, updated);
    if (!native) observeResearchGraph();
    if (current()) state.marginNotes[doc.id] = changeMarginNotes(state.marginNotes[doc.id], marks.filter((m) => !m.nativeDraft), deleted);
    document.querySelectorAll('[data-reader-drafts]').forEach((slot) => slot.dispatchEvent(new Event('folio:highlight-status')));
    return deletion;
  } catch (error) {
    setToast(`Could not save the annotation change. ${String(error)}`);
    return;
  } finally {
    pendingChanges.delete(key);
  }
}
