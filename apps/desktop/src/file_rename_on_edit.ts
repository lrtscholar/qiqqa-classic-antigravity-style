// Renames an item's files when its details are edited (Settings → Files and attachments,
// "Rename files when an item's details change", on by default). Only files that carry the
// template name of the details before the edit follow; files named by hand keep their names.
// Stored files are renamed at once (only the stored name changes); linked files are renamed on
// disk only after the user confirms.

import type { DocRecord } from './bridge';
import { attachmentHost, attachmentHostReady, attachmentsOf, primaryFileNameOf } from './attachments_core';
import { loadFileRenamePrefs } from './attachment_prefs';
import { planEditRenames, type RenameRow } from './file_rename_plan';
import { applyRenameRow, undoRenames, type Applied } from './file_rename_ui';
import { askConfirm } from './library_tree_ui';
import { parseRenameTemplate, renameFieldsOf, renderRenameTemplate } from './rename_template';

/** Template result per record, as of the last time the record was loaded or renamed. */
const stems = new Map<string, string>();
/** Edits waiting to settle (one rename after a burst of field edits): record id → old stem. */
const pending = new Map<string, { oldStem: string; timer: ReturnType<typeof setTimeout> }>();
const SETTLE_MS = 1200;

function stemOf(doc: DocRecord): string {
  const h = attachmentHost();
  return renderRenameTemplate(parseRenameTemplate(loadFileRenamePrefs().template), renameFieldsOf(doc, h.getExtra(doc)));
}

/** Remembers the template result of every record (after the library is loaded). */
export function rememberRenameStems(docs: DocRecord[]): void {
  stems.clear();
  for (const d of docs) {
    if (d.doc_kind === 'vanilla' && !attachmentsOf(d.id).length) continue;
    stems.set(d.id, stemOf(d));
  }
}

/** The renames an edit of `doc` calls for (the details before the edit gave `oldStem`). */
export function editRenameRows(doc: DocRecord, oldStem: string): RenameRow[] {
  const h = attachmentHost();
  return planEditRenames({
    docId: doc.id,
    title: doc.title,
    primaryName: doc.doc_kind === 'vanilla' ? null : primaryFileNameOf(doc, h.getExtra(doc)),
    primaryExt: doc.doc_kind.startsWith('epub') ? 'epub' : 'pdf',
    extras: attachmentsOf(doc.id),
    oldStem,
    newStem: stemOf(doc),
  });
}

/**
 * Wraps the save of an item's details: after a save that worked, files named from those details
 * follow them (see scheduleRenameAfterEdit). Every edit path (item pane, merge, lookup) saves
 * through the wrapped function.
 */
export function savingWithRename<R extends unknown[]>(save: (doc: DocRecord, ...rest: R) => Promise<boolean>): (doc: DocRecord, ...rest: R) => Promise<boolean> {
  return async (doc, ...rest) => {
    const ok = await save(doc, ...rest);
    if (ok) scheduleRenameAfterEdit(doc);
    return ok;
  };
}

/** Called after an item's details were saved. */
export function scheduleRenameAfterEdit(doc: DocRecord): void {
  if (!attachmentHostReady() || !loadFileRenamePrefs().renameOnEdit) return;
  const known = pending.get(doc.id);
  const oldStem = known?.oldStem ?? stems.get(doc.id);
  if (known) clearTimeout(known.timer);
  if (oldStem === undefined) {
    // Not seen before (added since the library was loaded): its current name is the baseline.
    stems.set(doc.id, stemOf(doc));
    return;
  }
  pending.set(doc.id, { oldStem, timer: setTimeout(() => void renameAfterEdit(doc.id, oldStem), SETTLE_MS) });
}

async function renameAfterEdit(docId: string, oldStem: string): Promise<void> {
  pending.delete(docId);
  const h = attachmentHost();
  const doc = h.docs().find((d) => d.id === docId);
  if (!doc) return;
  const rows = editRenameRows(doc, oldStem);
  stems.set(docId, stemOf(doc));
  if (!rows.length) return;
  const stored = rows.filter((r) => !r.onDisk);
  let linked = rows.filter((r) => r.onDisk);
  if (
    linked.length &&
    !(await askConfirm(
      'Rename linked files on disk?',
      `The details of "${doc.title.slice(0, 80)}" changed, so ${linked.length} linked file(s) named from them can follow (for example "${linked[0].from}" → "${linked[0].to}"). Other programs that point at the old names will not find them.`,
      'Rename on disk'
    ))
  ) {
    linked = [];
  }
  const byId = new Map([[doc.id, doc]]);
  const done: Applied[] = [];
  const failed: string[] = [];
  for (const r of [...stored, ...linked]) {
    const res = await applyRenameRow(r, byId);
    if (res.ok) done.push(res);
    else failed.push(`${r.from}: ${res.error ?? 'failed'}`);
  }
  h.saveExtras();
  const ok = done.length;
  const notDone = failed.length ? `Could not rename ${failed.length} file(s): ${failed.join('; ').slice(0, 300)}` : '';
  if (ok) {
    h.rerender();
    const msg = `Renamed ${ok} file${ok === 1 ? '' : 's'} to match the edited details${ok === 1 ? ` ("${done[0].row.to}")` : ''}.${notDone ? ` ${notDone}.` : ''} Turn this off in Settings → Files and attachments.`;
    const undo = async () => {
      const n = await undoRenames(done, byId);
      h.toast(n === ok ? `Put back the old file name${ok === 1 ? '' : 's'}.` : `Put back ${n} of ${ok} old file names; the others could not be renamed.`);
      h.rerender();
    };
    if (h.toastAction) h.toastAction(msg, 'Undo', () => void undo());
    else h.toast(msg);
  } else if (notDone) h.toast(notDone);
}
