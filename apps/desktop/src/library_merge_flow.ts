// The duplicate merge as a flow over injected steps, so it runs (and is tested) without the app
// shell: the desktop build merges copy by copy in Rust; the browser build first keeps each copy's
// own, different PDF as an attachment. Either way the kept record is saved through the normal
// save path (persistDocMutation), so files named from its details follow the merged details.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { applyDuplicateMerge, keepDifferentFiles, planDuplicateMerge, type MergePlan } from './library_dupes_core';

export interface DesktopMergeOutcome {
  file_moved: boolean;
  annotations_moved: number;
  notes_moved: number;
  ink_notebooks_moved: number;
  ink_notebooks_left: number;
  unanchored: string[];
  attachments_moved?: number;
  file_kept_as_attachment?: boolean;
}

export interface MergeFlowDeps {
  /** Desktop build with the native vault (the Rust step merges). */
  desktop: boolean;
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  /** Desktop: merges one copy into the kept record; null when it failed (already reported). */
  mergeOneOnDesktop: (keep: DocRecord, from: DocRecord) => Promise<DesktopMergeOutcome | null>;
  /** Browser: loads a record's stored PDF into memory; false when it has none or it can't be read. */
  loadPdf: (d: DocRecord) => Promise<boolean>;
  /** Browser: stores bytes as an attachment of the kept record; false when that failed (reported). */
  addAttachment: (keep: DocRecord, fileName: string, bytes: Uint8Array, title: string) => Promise<boolean>;
  fileNameOf: (d: DocRecord) => string;
  /** The normal save of an edited record (it renames template-named files when that is on). */
  persistDocMutation: (doc: DocRecord, addTags: string[], opts?: { bibtexRaw?: string | null }) => Promise<boolean>;
  formatBibtex: (doc: DocRecord, extra: DocExtraUserMeta) => string;
  /** Desktop: reloads the library after the Rust merge and drops the removed copies' tabs. */
  reloadAfterDesktopMerge: (removedIds: Set<string>) => Promise<void>;
  /** Browser: saves the in-memory extras. */
  saveExtras: () => void;
  /** Browser: moves the copies' supplements and snapshots to the kept record; returns how many. */
  moveAttachments: (fromIds: string[], keepId: string) => Promise<number>;
  /** Browser: moves the copies to the trash; returns how many were moved. */
  deleteDocs: (docs: DocRecord[]) => Promise<number>;
  toast: (msg: string) => void;
  /** Selects the kept record and renders. */
  finish: (keepId: string) => void;
}

/** Merges `others` into `plan.keep`. Copies that could not be merged stay in the library. */
export async function runDuplicateMerge(plan: MergePlan, others: DocRecord[], deps: MergeFlowDeps): Promise<void> {
  let mergedOthers = others;
  let dbAnnotations = 0;
  const unanchored: string[] = [];
  let inkNotebooksLeft = 0;
  let attachmentsMoved = 0;
  let filesKept = 0;
  let notKept: string[] = [];
  let fileFromId = plan.fileFromId;
  if (deps.desktop) {
    // The copy that gives its file goes first; stop at the first failure so nothing is deleted
    // after a step that didn't work.
    const ordered = [...others].sort((a, b) => (a.id === plan.fileFromId ? -1 : b.id === plan.fileFromId ? 1 : 0));
    const mergedIds = new Set<string>();
    for (const o of ordered) {
      const r = await deps.mergeOneOnDesktop(plan.keep, o);
      if (!r) break;
      mergedIds.add(o.id);
      dbAnnotations += r.annotations_moved;
      inkNotebooksLeft += r.ink_notebooks_left;
      attachmentsMoved += (r.attachments_moved ?? 0) + (r.file_kept_as_attachment ? 1 : 0);
      if (r.unanchored.length) unanchored.push(`Annotations from merged copy @${o.citekey} (a different file):`, ...r.unanchored);
    }
    if (!mergedIds.size) return; // the failed step already reported why
    mergedOthers = others.filter((o) => mergedIds.has(o.id));
    if (fileFromId && !mergedIds.has(fileFromId)) fileFromId = null;
  } else {
    // Stored PDFs are compared by their bytes, so the same PDF imported twice counts as the same
    // file (its annotations move with their positions) and is not kept twice.
    await Promise.all([plan.keep, ...others].map((d) => deps.loadPdf(d)));
    const checked = planDuplicateMerge(plan.keep, others, deps.getExtra);
    // A copy's own, different PDF stays with the kept record as an attachment.
    const kept = await keepDifferentFiles(checked, others, {
      bytesOf: async (d) => ((await deps.loadPdf(d)) ? (d.localPdfBytes ?? null) : null),
      add: deps.addAttachment,
      fileNameOf: deps.fileNameOf,
    });
    filesKept = kept.kept;
    notKept = kept.reasons;
    mergedOthers = others.filter((o) => !kept.failedIds.has(o.id));
    if (!mergedOthers.length) {
      deps.toast(`Nothing was merged: ${notKept.join('; ')}.`);
      return;
    }
    fileFromId = checked.fileFromId;
  }
  // Tags, details, rating and the moved annotations come only from copies that were merged.
  const final: MergePlan = { ...planDuplicateMerge(plan.keep, mergedOthers, deps.getExtra), fileFromId };
  const res = applyDuplicateMerge(final, mergedOthers, deps.getExtra);
  const keepExtra = deps.getExtra(plan.keep);
  let removed = 0;
  if (deps.desktop) {
    removed = mergedOthers.length;
    if (unanchored.length) keepExtra.comments = [keepExtra.comments, ...unanchored].filter(Boolean).join('\n');
    // Volume, pages and the old citekeys (ids) live in the BibTeX, so exports carry them.
    await deps.persistDocMutation(plan.keep, final.tags, { bibtexRaw: deps.formatBibtex(plan.keep, keepExtra) });
    await deps.reloadAfterDesktopMerge(new Set(mergedOthers.map((o) => o.id)));
  } else {
    deps.saveExtras();
    // Supplements and snapshots of the copies follow the kept record before the copies go.
    attachmentsMoved = await deps.moveAttachments(mergedOthers.map((o) => o.id), plan.keep.id);
    removed = await deps.deleteDocs(mergedOthers);
    await deps.persistDocMutation(plan.keep, final.tags);
  }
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
    filesKept ? `${filesKept} different PDF${filesKept === 1 ? '' : 's'} of the copies kept as attachment${filesKept === 1 ? '' : 's'}` : '',
    notKept.length ? `not merged because ${notKept.join('; ')}` : '',
    final.aliases.length ? `old citekeys kept as aliases` : '',
  ].filter(Boolean);
  deps.toast(
    `Merged ${removed + 1} records into "${plan.keep.title.slice(0, 40)}"` +
      (removed < others.length ? ` (${others.length - removed} could not be merged and are still in the library)` : '') +
      (notes.length ? `; ${notes.join('; ')}.` : '.')
  );
  deps.finish(plan.keep.id);
}
