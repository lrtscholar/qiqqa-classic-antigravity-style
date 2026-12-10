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
import { addAttachmentBytes, moveBrowserAttachments, primaryFileNameOf } from './attachments_core';
import { ensureBrowserPdfBytes } from './browser_library_store';
import { findLocalDuplicatePairs, type MergePlan } from './library_dupes_core';
import { runDuplicateMerge, type DesktopMergeOutcome, type MergeFlowDeps } from './library_merge_flow';
import { trashDocsNow } from './main_library_model';
import { writeNativeDocument } from './native_document_writes';

export async function removeDocTags(doc: DocRecord, tags: string[]) {
  doc.tags = doc.tags.filter((t) => !tags.includes(t));
  if (!isTauriRuntime() || !state.usingNativeVaultDocs) return;
  const removeTags = [...tags];
  const saved = await writeNativeDocument(doc, { fields: [], removeTags }, async (write) => {
    const result = await desktopStep('remove_document_tags', { docId: doc.id, tags: removeTags }, 'remove the tags', setToast);
    if (result.ok) write.confirm([], true);
    return result.ok;
  });
  if (!saved && state.docs.includes(doc)) shell.renderWorkspace();
}

/** Moves records to the trash (already confirmed by the user); returns how many were moved. */
export async function deleteDocsNow(docs: DocRecord[], opts: { quiet?: boolean } = {}): Promise<number> {
  const deleted = await trashDocsNow(docs);
  const live = new Set(state.docs.map((d) => d.id));
  const gone = new Set(docs.filter((d) => deleted === docs.length || !live.has(d.id)).map((d) => d.id));
  state.openTabDocIds = state.openTabDocIds.filter((id) => !gone.has(id));
  state.duplicateClusters = state.duplicateClusters.filter((c) => !gone.has(c.duplicate_id) && !gone.has(c.primary_id));
  if (gone.has(state.selectedDocId)) state.selectedDocId = state.docs[0]?.id ?? '';
  if (!opts.quiet && deleted > 0) {
    setToast(
      deleted === docs.length
        ? `Moved ${deleted} paper${deleted === 1 ? '' : 's'} to the trash. Restore from Trash in the collections pane.`
        : `Moved ${deleted} of ${docs.length} papers to the trash; the others could not be moved.`
    );
  }
  shell.renderApp();
  return deleted;
}

/** The merge's steps in this app (desktop Rust merge, browser storage, the normal save path). */
export function appMergeDeps(): MergeFlowDeps {
  return {
    desktop: isTauriRuntime() && state.usingNativeVaultDocs,
    getExtra: shell.getDocExtra,
    mergeOneOnDesktop: async (keep, from) => {
      const r = await desktopStep<DesktopMergeOutcome>('merge_duplicate_into', { keepId: keep.id, fromId: from.id }, `merge "${from.title.slice(0, 32)}"`, setToast);
      return r.ok ? r.value : null;
    },
    loadPdf: async (d) => (await ensureBrowserPdfBytes(d)).ok,
    addAttachment: async (keep, fileName, bytes, title) => (await addAttachmentBytes(keep, state.activeLibraryId, fileName, bytes, setToast, { title })).ok,
    fileNameOf: (d) => primaryFileNameOf(d, shell.getDocExtra(d)),
    persistDocMutation: (doc, tags, opts) => shell.persistDocMutation(doc, tags, opts),
    formatBibtex: formatDocBibtex,
    reloadAfterDesktopMerge: async (gone) => {
      await shell.hydrateFromNativeDesktop(true);
      state.openTabDocIds = state.openTabDocIds.filter((id) => !gone.has(id));
    },
    saveExtras: () => shell.saveDocExtrasToStorage(),
    moveAttachments: (fromIds, keepId) => moveBrowserAttachments(fromIds, keepId, setToast),
    deleteDocs: (docs) => deleteDocsNow(docs, { quiet: true }),
    toast: setToast,
    finish: (keepId) => {
      state.selectedDocId = keepId;
      shell.renderApp();
    },
  };
}

/** Merges duplicate copies into the kept record (the steps can be swapped, e.g. in tests). */
export async function applyMergeNow(plan: MergePlan, others: DocRecord[], deps: MergeFlowDeps = appMergeDeps()) {
  await runDuplicateMerge(plan, others, deps);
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

