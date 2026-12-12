// The trash: documents moved there by "Move to trash", shown in the Trash view with Restore,
// Delete permanently and Empty trash, and removed for good after N days (auto-empty).
//
// Desktop (vault library): soft-deleted documents in SQLite, listed with list_trashed_documents.
// Browser build: trashed records stay in this browser's IndexedDB with `trashed_at_ms` set and
// are kept here, apart from the live library, until restored or deleted for good.

import { invokeDesktop, mapNativeDocToRecord, type DocRecord, type NativeDocumentDto } from './bridge';

export interface TrashEntry {
  doc: DocRecord;
  deletedAtMs: number;
}

let browserTrash: DocRecord[] = [];
let nativeTrash: TrashEntry[] = [];
let nativeLoaded = false;

/** Browser build: the trashed records (also saved by browser_library.ts). */
export function browserTrashDocs(): DocRecord[] {
  return browserTrash;
}

export function setBrowserTrash(docs: DocRecord[]): void {
  browserTrash = docs.filter((d) => typeof d.trashed_at_ms === 'number');
}

/** Browser build: moves records into the trash (stamped now). */
export function addToBrowserTrash(docs: DocRecord[], now = Date.now()): void {
  const ids = new Set(docs.map((d) => d.id));
  browserTrash = [...docs.map((d) => ({ ...d, trashed_at_ms: now })), ...browserTrash.filter((d) => !ids.has(d.id))];
}

/** Browser build: takes records out of the trash (to restore or delete them for good). */
export function takeFromBrowserTrash(ids: string[]): DocRecord[] {
  const want = new Set(ids);
  const taken = browserTrash.filter((d) => want.has(d.id));
  browserTrash = browserTrash.filter((d) => !want.has(d.id));
  return taken.map((d) => {
    const { trashed_at_ms: _t, ...rest } = d;
    return rest as DocRecord;
  });
}

interface NativeTrashed {
  document: NativeDocumentDto & { deleted_hlc?: string | null };
  deleted_at_ms: number;
}

/** Desktop: reloads the trash of a library. Returns false when it could not be read. */
export async function loadNativeTrash(libraryId: string): Promise<boolean> {
  const rows = await invokeDesktop<NativeTrashed[]>('list_trashed_documents', { libraryId });
  if (!rows) return false;
  nativeTrash = rows.map((r) => ({ doc: mapNativeDocToRecord(r.document, []), deletedAtMs: r.deleted_at_ms }));
  nativeLoaded = true;
  return true;
}

export function nativeTrashLoaded(): boolean {
  return nativeLoaded;
}

/** The trash for the current build, most recently deleted first. */
export function trashEntries(native: boolean): TrashEntry[] {
  const list = native ? nativeTrash : browserTrash.map((d) => ({ doc: d, deletedAtMs: d.trashed_at_ms ?? 0 }));
  return [...list].sort((a, b) => b.deletedAtMs - a.deletedAtMs);
}

const DAY_MS = 86_400_000;

/** The cut-off for auto-empty: things deleted before it are removed (null = never). */
export function autoEmptyCutoff(days: number, now = Date.now()): number | null {
  return days > 0 ? now - days * DAY_MS : null;
}

/** Entries deleted before the cut-off. */
export function dueForAutoEmpty<T extends { deletedAtMs: number }>(entries: T[], days: number, now = Date.now()): T[] {
  const cut = autoEmptyCutoff(days, now);
  return cut === null ? [] : entries.filter((e) => e.deletedAtMs > 0 && e.deletedAtMs < cut);
}

/** Days left before an entry is removed by auto-empty (null = never). */
export function daysUntilAutoEmpty(deletedAtMs: number, days: number, now = Date.now()): number | null {
  if (days <= 0 || deletedAtMs <= 0) return null;
  return Math.max(0, Math.ceil((deletedAtMs + days * DAY_MS - now) / DAY_MS));
}
