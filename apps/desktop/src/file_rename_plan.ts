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
