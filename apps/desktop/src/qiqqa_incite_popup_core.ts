// Pure state for the InCite popup (qiqqa_incite_popup.ts): which papers match the search, how
// the arrow keys move the highlighted row and where Tab sends focus inside the modal dialog.

/** The fields the popup searches and shows. */
export interface InciteHitDoc {
  title: string;
  authors_display: string;
  year?: number | string | null;
  citekey: string;
}

/** Papers whose title, authors, year or citekey contain the query (case-insensitive). */
export function inciteHits<T extends InciteHitDoc>(docs: T[], query: string, limit = 12): T[] {
  const q = query.trim().toLowerCase();
  const out: T[] = [];
  for (const d of docs) {
    if (out.length >= limit) break;
    if (!q || `${d.title} ${d.authors_display} ${d.year ?? ''} ${d.citekey}`.toLowerCase().includes(q)) out.push(d);
  }
  return out;
}

/** The highlighted row after a key press, or null when the key does not move it. */
export function moveSelection(selected: number, key: string, count: number): number | null {
  if (count <= 0) return key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End' ? 0 : null;
  switch (key) {
    case 'ArrowDown':
      return Math.min(count - 1, selected + 1);
    case 'ArrowUp':
      return Math.max(0, selected - 1);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** Keeps a highlighted row inside the list after the list changes length. */
export function clampSelection(selected: number, count: number): number {
  return Math.min(Math.max(0, selected), Math.max(0, count - 1));
}

/**
 * Where Tab (or Shift+Tab) moves focus in a modal dialog with `count` focusable controls, when
 * the control at `current` has focus (-1 when focus is outside the dialog): focus wraps from the
 * last control to the first and back, so it never leaves the dialog.
 */
export function tabTarget(count: number, current: number, shift: boolean): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return shift ? count - 1 : 0;
  return shift ? (current - 1 + count) % count : (current + 1) % count;
}
