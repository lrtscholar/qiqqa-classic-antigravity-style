// Library actions behind the v2.0 catalog features: tag removal, multi-delete, duplicate merge,
// renamed PDF export and the browser-build duplicate check. Every desktop step reports failure.

import { setToast, state } from './app_state';
import {
  desktopStep,
  isTauriRuntime,
  pickNativeFolder,
  triggerBrowserDownload,
  type DocRecord,
  type DuplicateClusterDto,
} from './bridge';
import { shell } from './app_shell';
import { formatDocBibtex } from './qiqqa_doc_extra';
import { moveBrowserAttachments } from './attachments_core';
import { applyDuplicateMerge, findLocalDuplicatePairs, type MergePlan } from './library_dupes_core';
import { trashDocsNow } from './main_library_model';

export async function removeDocTags(doc: DocRecord, tags: string[]) {
  doc.tags = doc.tags.filter((t) => !tags.includes(t));
  if (!isTauriRuntime() || !state.usingNativeVaultDocs) return;
  await desktopStep('remove_document_tags', { docId: doc.id, tags }, 'remove the tags', setToast);
}

/** Moves records to the trash (already confirmed by the user); returns how many were moved. */
export async function deleteDocsNow(docs: DocRecord[], opts: { quiet?: boolean } = {}): Promise<number> {
  const deleted = await trashDocsNow(docs);
  const gone = new Set(docs.map((d) => d.id));
  state.openTabDocIds = state.openTabDocIds.filter((id) => !gone.has(id));
  state.duplicateClusters = state.duplicateClusters.filter((c) => !gone.has(c.duplicate_id) && !gone.has(c.primary_id));
  if (gone.has(state.selectedDocId)) state.selectedDocId = state.docs[0]?.id ?? '';
  if (!opts.quiet) {
    setToast(
      deleted === docs.length
        ? `Moved ${deleted} paper${deleted === 1 ? '' : 's'} to the trash. Restore from Trash in the collections pane.`
        : `Moved ${deleted} of ${docs.length} papers to the trash; the others could not be moved.`
    );
  }
  shell.renderApp();
  return deleted;
}

interface DesktopMergeOutcome {
  file_moved: boolean;
  annotations_moved: number;
  notes_moved: number;
  ink_notebooks_moved: number;
  ink_notebooks_left: number;
  unanchored: string[];
  attachments_moved?: number;
  file_kept_as_attachment?: boolean;
}

/**
 * Desktop merge: the Rust step moves the file, database annotations, ink and notes onto the
 * kept record and deletes each copy. The copy that gives its file goes first. Stops at the first
 * failure so nothing is deleted after a step that didn't work.
 */
async function mergeOnDesktop(plan: MergePlan, others: DocRecord[]) {
  const ordered = [...others].sort((a, b) => (a.id === plan.fileFromId ? -1 : b.id === plan.fileFromId ? 1 : 0));
  const mergedIds = new Set<string>();
  let dbAnnotations = 0;
  let inkLeft = 0;
  let attachments = 0;
  const unanchored: string[] = [];
  for (const o of ordered) {
    const r = await desktopStep<DesktopMergeOutcome>(
      'merge_duplicate_into',
      { keepId: plan.keep.id, fromId: o.id },
      `merge "${o.title.slice(0, 32)}"`,
      setToast
    );
    if (!r.ok) break;
    mergedIds.add(o.id);
    dbAnnotations += r.value.annotations_moved;
    inkLeft += r.value.ink_notebooks_left;
    attachments += (r.value.attachments_moved ?? 0) + (r.value.file_kept_as_attachment ? 1 : 0);
    if (r.value.unanchored.length) unanchored.push(`Annotations from merged copy @${o.citekey} (a different file):`, ...r.value.unanchored);
  }
  return { mergedIds, dbAnnotations, unanchored, inkLeft, attachments };
}

export async function applyMergeNow(plan: MergePlan, others: DocRecord[]) {
  const desktop = isTauriRuntime() && state.usingNativeVaultDocs;
  let mergedOthers = others;
  let dbAnnotations = 0;
  let unanchored: string[] = [];
  let inkNotebooksLeft = 0;
  let attachmentsMoved = 0;
  if (desktop) {
    const desk = await mergeOnDesktop(plan, others);
    if (!desk.mergedIds.size) return; // desktopStep already reported why
    mergedOthers = others.filter((o) => desk.mergedIds.has(o.id));
    dbAnnotations = desk.dbAnnotations;
    unanchored = desk.unanchored;
    inkNotebooksLeft = desk.inkLeft;
    attachmentsMoved = desk.attachments;
  }
  // Extras (highlights, box notes, ink, comments) move only for copies that were really merged.
  const res = applyDuplicateMerge({ ...plan, removeIds: mergedOthers.map((o) => o.id) }, mergedOthers, shell.getDocExtra);
  const keepExtra = shell.getDocExtra(plan.keep);
  let removed = 0;
  if (desktop) {
    removed = mergedOthers.length;
    if (unanchored.length) keepExtra.comments = [keepExtra.comments, ...unanchored].filter(Boolean).join('\n');
    shell.saveDocExtrasToStorage();
    const metaSaved = await desktopStep(
      'update_document_meta',
      { docId: plan.keep.id, readingStage: plan.keep.reading_stage, rating: plan.keep.rating, isFavourite: plan.keep.is_favourite, addTags: plan.tags },
      'save the merged tags and rating',
      setToast
    );
    if (metaSaved.ok) {
      await desktopStep(
        'update_document_bibliographic_fields',
        {
          docId: plan.keep.id,
          title: plan.keep.title,
          authorsDisplay: plan.keep.authors_display,
          year: plan.keep.year,
          venue: plan.keep.venue,
          doi: plan.keep.doi,
          citekey: plan.keep.citekey,
          abstractText: plan.keep.abstract_text,
          // Volume, pages and the old citekeys (ids) live in the BibTeX, so exports carry them.
          bibtexRaw: formatDocBibtex(plan.keep, keepExtra),
        },
        'save the merged reference details',
        setToast
      );
    }
    await shell.hydrateFromNativeDesktop(true);
    const gone = new Set(mergedOthers.map((o) => o.id));
    state.openTabDocIds = state.openTabDocIds.filter((id) => !gone.has(id));
  } else {
    shell.saveDocExtrasToStorage();
    // Supplements and snapshots of the copies follow the kept record before the copies go.
    attachmentsMoved = await moveBrowserAttachments(others.map((o) => o.id), plan.keep.id, setToast);
    removed = await deleteDocsNow(others, { quiet: true });
  }
  state.selectedDocId = plan.keep.id;
  const moved = res.movedAnnotations + dbAnnotations;
  const notes = [
    res.fileMoved ? 'the file moved to the kept record' : '',
    moved ? `${moved} annotation${moved === 1 ? '' : 's'} moved` : '',
    unanchored.length ? `annotations saved on a different file copied into comments` : '',
    res.notedAnnotations ? `${res.notedAnnotations} annotation${res.notedAnnotations === 1 ? '' : 's'} from a different file copied into comments` : '',
    res.inkLeftBehind ? `${res.inkLeftBehind} ink stroke${res.inkLeftBehind === 1 ? '' : 's'} on a different file could not be moved` : '',
    inkNotebooksLeft
      ? `${inkNotebooksLeft} ink notebook${inkNotebooksLeft === 1 ? '' : 's'} drawn on a different file stay${inkNotebooksLeft === 1 ? 's' : ''} with the removed copy`
      : '',
    attachmentsMoved ? `${attachmentsMoved} attached file${attachmentsMoved === 1 ? '' : 's'} moved to the kept record` : '',
    plan.aliases.length ? `old citekeys kept as aliases` : '',
  ].filter(Boolean);
  setToast(
    `Merged ${removed + 1} records into "${plan.keep.title.slice(0, 40)}"` +
      (removed < others.length ? ` (${others.length - removed} could not be merged and are still in the library)` : '') +
      (notes.length ? `; ${notes.join('; ')}.` : '.')
  );
  shell.renderApp();
}

function safeName(name: string, ext: string) {
  return `${name || 'untitled'}.${ext}`;
}

/** Exports PDFs/EPUBs under pattern-made names: to a chosen folder (desktop) or as downloads. */
export async function exportRenamedFilesNow(items: { doc: DocRecord; fileName: string }[]) {
  const failed: string[] = [];
  let done = 0;
  if (isTauriRuntime()) {
    const folder = await pickNativeFolder('Export the files to which folder?');
    if (!folder) return;
    const sep = folder.includes('\\') && !folder.includes('/') ? '\\' : '/';
    for (const { doc, fileName } of items) {
      const ext = doc.doc_kind.startsWith('epub') ? 'epub' : 'pdf';
      if (!doc.content_blake3) {
        failed.push(doc.title.slice(0, 30));
        continue;
      }
      const blob = await desktopStep<string>('read_cas_blob_base64', { blake3: doc.content_blake3, ext }, 'read the file', () => {});
      if (!blob.ok) {
        failed.push(doc.title.slice(0, 30));
        continue;
      }
      const out = await desktopStep<number>(
        'write_base64_file',
        { outputPath: `${folder.replace(/[\\/]+$/, '')}${sep}${safeName(fileName, ext)}`, bytesBase64: blob.value },
        'write the file',
        () => {}
      );
      if (out.ok) done += 1;
      else failed.push(doc.title.slice(0, 30));
    }
    setToast(
      `Exported ${done} file${done === 1 ? '' : 's'} to ${folder}` +
        (failed.length ? `; ${failed.length} could not be exported (${failed.slice(0, 2).join(', ')}${failed.length > 2 ? '…' : ''}).` : '.')
    );
    return;
  }
  for (const { doc, fileName } of items) {
    const bytes = doc.localPdfBytes;
    if (!bytes) {
      failed.push(doc.title.slice(0, 30));
      continue;
    }
    triggerBrowserDownload(safeName(fileName, doc.doc_kind.startsWith('epub') ? 'epub' : 'pdf'), bytes, doc.doc_kind.startsWith('epub') ? 'application/epub+zip' : 'application/pdf');
    done += 1;
  }
  setToast(
    `Downloaded ${done} renamed file${done === 1 ? '' : 's'}` +
      (failed.length ? `; ${failed.length} ha${failed.length === 1 ? 's' : 've'} no file in this browser session.` : '.')
  );
}

/** Browser build: DOI and near-identical-title duplicate pairs over the in-memory library. */
export function findBrowserDuplicateClusters(): DuplicateClusterDto[] {
  const byId = new Map(state.docs.map((d) => [d.id, d]));
  return findLocalDuplicatePairs(state.docs).map((p) => ({
    reason: p.reason,
    primary_id: p.primary_id,
    primary_title: byId.get(p.primary_id)?.title ?? '',
    duplicate_id: p.duplicate_id,
    duplicate_title: byId.get(p.duplicate_id)?.title ?? '',
    hamming_distance: Math.round((1 - p.similarity) * 64),
  }));
}

