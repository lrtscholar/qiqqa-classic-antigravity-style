// The outcome of a bibliography import and its one-line report. Pure, no DOM.

export interface ImportOutcome {
  added: number;
  skipped: number;
  failed: number;
  lastId: string | null;
  /** Records saved, but without their tags or full item data (type, roles, full date) because that step failed. */
  incomplete?: number;
  /** The first such failure, in the desktop's words. */
  incompleteError?: string;
  /** A browser save failed after adding records to the current tab. */
  browserSaveError?: string;
  /** References can commit even while a reading note or another detail is still unsaved. */
  detailsUnsaved?: boolean;
}

/** One line for the status bar: added, skipped, failed and incomplete records. */
export function describeImport(o: ImportOutcome, what: string): string {
  const n = (k: number) => `${k} reference${k === 1 ? '' : 's'}`;
  const parts = [`Imported ${n(o.added)} from ${what}`];
  if (o.skipped) parts.push(`${n(o.skipped)} already in the library (skipped)`);
  if (o.failed) parts.push(`${n(o.failed)} could not be saved`);
  if (o.incomplete) parts.push(`${n(o.incomplete)} saved without ${o.incomplete === 1 ? 'its' : 'their'} tags or full item data (${o.incompleteError ?? 'unknown error'})`);
  const browserSave = o.browserSaveError
    ? ` Browser storage failed (${o.browserSaveError}). The references are open in this tab.`
    : '';
  const details = o.detailsUnsaved ? ' Some document details are unsaved. Copy your edits before reloading.' : '';
  return `${parts.join('; ')}.${browserSave}${details}`;
}
