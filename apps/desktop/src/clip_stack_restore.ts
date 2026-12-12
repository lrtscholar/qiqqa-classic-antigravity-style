// Use the same clipboard writer across normal edits and backup restores.
// Receipts contain a digest only. Clipboard passages remain in the vault.
import { KNOWLEDGE_KEY, KNOWLEDGE_LOCK, knowledgeRevision } from './knowledge_store_lock';
import { stableHash } from './import_merge_core';
import { OFFICE_WRITERS, pendingOfficeWork } from './office_store_lock';
import { withRestoreRevisions, type RestoreRevision } from './local_revision_lock';
import { CLIP_STACK_KEY, pendingClipWork } from './clip_stack_store';

type Entries = Record<string, string>;
export function restoredRevisions(before: Entries, after: Entries): RestoreRevision[] {
  const previous = before[CLIP_STACK_KEY] ?? null;
  const next = after[CLIP_STACK_KEY] ?? null;
  const changes: RestoreRevision[] = [];
  if (previous !== next) changes.push({ name: 'folio-clip-stack', before: stableHash(previous), after: stableHash(next) });
  if (before[KNOWLEDGE_KEY] !== after[KNOWLEDGE_KEY]) {
    changes.push({
      name: KNOWLEDGE_LOCK,
      before: knowledgeRevision(before[KNOWLEDGE_KEY] ?? null),
      after: knowledgeRevision(after[KNOWLEDGE_KEY] ?? null),
    });
  }
  for (const { key, name } of Object.values(OFFICE_WRITERS)) {
    if (before[key] !== after[key]) {
      changes.push({ name, before: stableHash(before[key] ?? null), after: stableHash(after[key] ?? null) });
    }
  }
  return changes;
}

export async function protectClipRestore<T extends { ok: true }>(
  before: Entries, after: Entries, action: () => Promise<T | { ok: false; message: string }>,
): Promise<T | { ok: false; message: string }> {
  const changes = restoredRevisions(before, after);
  if (!changes.length || typeof window === 'undefined') return action();
  const changingStack = before[CLIP_STACK_KEY] !== after[CLIP_STACK_KEY];
  const blocked = () => {
    if (changingStack && pendingClipWork()) return 'Finish saving or recovering your clips before restoring a backup.';
    const pending = Object.values(OFFICE_WRITERS).find(({ key }) => before[key] !== after[key] && pendingOfficeWork(key));
    if (pending) return `Finish saving ${pending.subject} before restoring a backup.`;
  };
  const message = blocked();
  if (message) return { ok: false, message };
  try {
    return await withRestoreRevisions(changes, async (check) => {
      check();
      const reason = blocked();
      if (reason) throw new Error(reason);
      const result = await action();
      // Abort the staged revision if the restore had to roll back.
      if (!result.ok) throw new Error(result.message);
      return result;
    });
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Could not safely restore the clipboard.' };
  }
}
