// Use the same clipboard writer across normal edits and backup restores.
// Receipts contain a digest only. Clipboard passages remain in the vault.
import { stableHash } from './import_merge_core';
import { withRestoreRevisions, type RestoreRevision } from './local_revision_lock';
import { CLIP_STACK_KEY, pendingClipWork } from './clip_stack_store';

type Entries = Record<string, string>;
export function restoredRevisions(before: Entries, after: Entries): RestoreRevision[] {
  const previous = before[CLIP_STACK_KEY] ?? null;
  const next = after[CLIP_STACK_KEY] ?? null;
  if (previous === null && next === null) return [];
  return [{ name: 'folio-clip-stack', before: stableHash(previous), after: stableHash(next) }];
}

export async function protectClipRestore<T extends { ok: true }>(
  before: Entries, after: Entries, action: () => Promise<T | { ok: false; message: string }>,
): Promise<T | { ok: false; message: string }> {
  const changes = restoredRevisions(before, after);
  if (!changes.length || typeof window === 'undefined') return action();
  const busy = 'Finish saving or recovering your clips before restoring a backup.';
  if (pendingClipWork()) return { ok: false, message: busy };
  try {
    return await withRestoreRevisions(changes, async (check) => {
      check();
      if (pendingClipWork()) throw new Error(busy);
      const result = await action();
      // Abort the staged revision if the restore had to roll back.
      if (!result.ok) throw new Error(result.message);
      return result;
    });
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Could not safely restore the clipboard.' };
  }
}
