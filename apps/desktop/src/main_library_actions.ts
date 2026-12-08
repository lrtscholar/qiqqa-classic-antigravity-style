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
import { applyDuplicateMerge, findLocalDuplicatePairs, type MergePlan } from './library_dupes_core';

export async function removeDocTags(doc: DocRecord, tags: string[]) {
  doc.tags = doc.tags.filter((t) => !tags.includes(t));
  if (!isTauriRuntime() || !state.usingNativeVaultDocs) return;
  await desktopStep('remove_document_tags', { docId: doc.id, tags }, 'remove the tags', setToast);
}

/** Deletes records (already confirmed by the user); returns how many were deleted. */
export async function deleteDocsNow(docs: DocRecord[], opts: { quiet?: boolean } = {}): Promise<number> {
  let deleted = 0;
  if (isTauriRuntime() && state.usingNativeVaultDocs) {
    for (const d of docs) {
      const r = await desktopStep('soft_delete_document', { docId: d.id }, `delete "${d.title.slice(0, 32)}"`, setToast);
      if (r.ok) deleted += 1;
    }
    await shell.hydrateFromNativeDesktop(true);
  } else {
    const ids = new Set(docs.map((d) => d.id));
    const before = state.docs.length;
    state.docs = state.docs.filter((d) => !ids.has(d.id));
    deleted = before - state.docs.length;
  }
  const gone = new Set(docs.map((d) => d.id));
  state.openTabDocIds = state.openTabDocIds.filter((id) => !gone.has(id));
  state.duplicateClusters = state.duplicateClusters.filter((c) => !gone.has(c.duplicate_id) && !gone.has(c.primary_id));
  if (gone.has(state.selectedDocId)) state.selectedDocId = state.docs[0]?.id ?? '';
  if (!opts.quiet) {
    setToast(
      deleted === docs.length
        ? `Deleted ${deleted} paper${deleted === 1 ? '' : 's'} from the library.`
        : `Deleted ${deleted} of ${docs.length} papers; the others could not be deleted.`
    );
  }
  shell.renderApp();
  return deleted;
}

export async function applyMergeNow(plan: MergePlan, others: DocRecord[]) {
  const res = applyDuplicateMerge(plan, others, shell.getDocExtra);
  shell.saveDocExtrasToStorage();
  await shell.persistDocMutation(plan.keep, plan.tags);
  const deleted = await deleteDocsNow(others, { quiet: true });
  state.selectedDocId = plan.keep.id;
  const notes = [
    res.movedAnnotations ? `${res.movedAnnotations} annotation${res.movedAnnotations === 1 ? '' : 's'} moved` : '',
    res.notedAnnotations ? `${res.notedAnnotations} highlight${res.notedAnnotations === 1 ? '' : 's'} from a different file copied into comments` : '',
    plan.aliases.length ? `old citekeys kept as aliases` : '',
  ].filter(Boolean);
  setToast(
    `Merged ${deleted + 1} records into "${plan.keep.title.slice(0, 40)}"` +
      (deleted < others.length ? ` (${others.length - deleted} could not be removed)` : '') +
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

