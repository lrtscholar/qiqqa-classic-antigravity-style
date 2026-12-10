// Plans "Rename files from item data": for each item, the new name of its primary file (and,
// when asked, of its other files), with names made unique within the item. Pure, so the plan
// shown in the preview is exactly what gets applied (and undone).

import type { AttachmentRecord } from './attachments_core';
import { withExtension } from './rename_template';

export type RenameTarget = { kind: 'primary'; docId: string } | { kind: 'attachment'; docId: string; attachment: AttachmentRecord };

export interface RenameRow {
  target: RenameTarget;
  itemTitle: string;
  from: string;
  to: string;
  /** Linked files are renamed on disk, so they need the user's explicit go-ahead. */
  onDisk: boolean;
  unchanged: boolean;
}

export interface PlanItem {
  docId: string;
  title: string;
  /** Primary file name now, or null when the item has no primary file. */
  primaryName: string | null;
  primaryExt: string;
  extras: AttachmentRecord[];
  /** Template result for this item (no extension); '' when the template gives nothing. */
  stem: string;
}

/** `name (2).ext` style de-duplication within one item. */
function unique(name: string, taken: Set<string>): string {
  if (!taken.has(name.toLowerCase())) {
    taken.add(name.toLowerCase());
    return name;
  }
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; ; i++) {
    const n = `${stem} (${i})${ext}`;
    if (!taken.has(n.toLowerCase())) {
      taken.add(n.toLowerCase());
      return n;
    }
  }
}

export function planRenames(items: PlanItem[], includeExtras: boolean): RenameRow[] {
  const rows: RenameRow[] = [];
  for (const it of items) {
    if (!it.stem) continue;
    const taken = new Set<string>();
    if (it.primaryName !== null) {
      const to = unique(withExtension(it.stem, it.primaryExt), taken);
      rows.push({ target: { kind: 'primary', docId: it.docId }, itemTitle: it.title, from: it.primaryName, to, onDisk: false, unchanged: to === it.primaryName });
    }
    if (!includeExtras) continue;
    for (const a of it.extras) {
      if (a.kind === 'snapshot' || a.deleted_hlc) continue;
      const to = unique(withExtension(it.stem, a.ext), taken);
      rows.push({ target: { kind: 'attachment', docId: it.docId, attachment: a }, itemTitle: it.title, from: a.file_name, to, onDisk: a.kind === 'linked', unchanged: to === a.file_name });
    }
  }
  return rows;
}

/** Rounds a newly saved record may wait for its file to show up before it is given up on. */
export const NAME_ROUNDS = 6;

/**
 * One round of naming files saved from the web. A record not loaded yet, or still without its
 * file (its PDF is attached a moment after the record arrives), stays pending for another
 * round, up to `NAME_ROUNDS`. Returns how many were named and whether to run another round.
 */
export function pendingNameRound(
  pending: Map<string, number>,
  find: (id: string) => { hasFile: boolean } | undefined,
  name: (id: string) => boolean,
  maxRounds = NAME_ROUNDS
): { named: number; again: boolean } {
  let named = 0;
  for (const [id, rounds] of [...pending]) {
    const doc = find(id);
    if (!doc || !doc.hasFile) {
      if (rounds + 1 >= maxRounds) pending.delete(id);
      else pending.set(id, rounds + 1);
      continue;
    }
    pending.delete(id);
    if (name(id)) named++;
  }
  return { named, again: pending.size > 0 };
}

/** True when `fileName` is what the template gave for `stem` (also "stem (2).ext" variants). */
export function isTemplateName(fileName: string, stem: string, ext: string): boolean {
  if (!stem) return false;
  const want = withExtension(stem, ext).toLowerCase();
  const name = fileName.toLowerCase();
  if (name === want) return true;
  const dot = want.lastIndexOf('.');
  const base = dot > 0 ? want.slice(0, dot) : want;
  const tail = dot > 0 ? want.slice(dot) : '';
  return name.startsWith(`${base} (`) && name.endsWith(`)${tail}`) && /^\d+$/.test(name.slice(base.length + 2, name.length - tail.length - 1));
}

export interface EditRenameItem extends Omit<PlanItem, 'stem'> {
  /** Template result before the edit, and after it. */
  oldStem: string;
  newStem: string;
}

/**
 * After an item's details were edited: renames the files that carry the template name of the
 * old details to the template name of the new ones. Files named otherwise (by hand, or before
 * the template was used) are left alone; nothing happens when the name-relevant details did
 * not change. Snapshots keep their names. Linked files are marked `onDisk` (the caller asks).
 */
export function planEditRenames(it: EditRenameItem): RenameRow[] {
  if (!it.newStem || !it.oldStem || it.newStem === it.oldStem) return [];
  const rows: RenameRow[] = [];
  const follow: { target: RenameTarget; from: string; ext: string; onDisk: boolean }[] = [];
  const taken = new Set<string>();
  if (it.primaryName !== null) {
    if (isTemplateName(it.primaryName, it.oldStem, it.primaryExt)) follow.push({ target: { kind: 'primary', docId: it.docId }, from: it.primaryName, ext: it.primaryExt, onDisk: false });
    else taken.add(it.primaryName.toLowerCase());
  }
  for (const a of it.extras) {
    if (a.deleted_hlc) continue;
    if (a.kind !== 'snapshot' && isTemplateName(a.file_name, it.oldStem, a.ext)) follow.push({ target: { kind: 'attachment', docId: it.docId, attachment: a }, from: a.file_name, ext: a.ext, onDisk: a.kind === 'linked' });
    else taken.add(a.file_name.toLowerCase());
  }
  for (const f of follow) {
    const to = unique(withExtension(it.newStem, f.ext), taken);
    rows.push({ target: f.target, itemTitle: it.title, from: f.from, to, onDisk: f.onDisk, unchanged: to === f.from });
  }
  return rows.filter((r) => !r.unchanged);
}
