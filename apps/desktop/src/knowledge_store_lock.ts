// Home board sync, Knowledge transfers and citation edits can touch the same records.
// Only serialized mutations advance this receipt. Other suite saves carry it forward.
import { localRevisionWrite } from './local_revision_lock';
import { editSavedLocalRecord, readLocal } from './local_store';
import { newId } from './new_id';

export const KNOWLEDGE_KEY = 'folio_knowledge_suites_v1';

function storedRevision(key: string, field: string, subject: string): string | undefined {
  const raw = readLocal(key, undefined, subject);
  if (!raw) return;
  try {
    const revision = JSON.parse(raw)?.[field];
    return typeof revision === 'string' ? revision : undefined;
  } catch {
    // The suite loader or raw record editor preserves the unreadable value.
    return;
  }
}

export function knowledgeRevision(): string | undefined {
  return storedRevision(KNOWLEDGE_KEY, 'knowledgeRevision', 'the knowledge suite');
}

function currentRevision(): string | undefined {
  const home = storedRevision('folio_home_hub_v10', 'homeRevision', 'Home');
  const knowledge = knowledgeRevision();
  return home || knowledge ? JSON.stringify([home, knowledge]) : undefined;
}

/** Use one transaction, never nested asynchronous locks, for cross-store board updates. */
export async function withHomeKnowledgeWrite<T>(edit: () => T, failure: T): Promise<T> {
  // Headless callers have no browser windows or IndexedDB.
  if (typeof window === 'undefined' && typeof indexedDB === 'undefined') return edit();
  return localRevisionWrite({
    name: 'folio-home-knowledge-writes', subject: 'Home and the knowledge suite', currentRevision,
  }, edit, failure);
}

/** A caller that does not load the suite can edit an existing record under the same lock. */
export function editKnowledgeRecord(
  what: string,
  edit: (raw: Record<string, unknown>) => boolean,
): Promise<boolean> {
  return withHomeKnowledgeWrite(() => editSavedLocalRecord(KNOWLEDGE_KEY, what, (raw) => {
    if (!edit(raw)) return false;
    raw.knowledgeRevision = newId('knowledge');
    return true;
  }), false);
}
