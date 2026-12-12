// Home board sync, Knowledge transfers and citation edits can touch the same records.
// Every mutation advances the suite revision. Only serialized mutations advance
// the IndexedDB receipt. Synchronous suite saves carry that receipt forward.
import { localRevisionWrite } from './local_revision_lock';
import { editSavedLocalRecord, readLocal } from './local_store';
import { newId } from './new_id';

export const KNOWLEDGE_KEY = 'folio_knowledge_suites_v1';

function storedRevision(raw: string | null, field: string, receipt = false): string | undefined {
  if (!raw) return;
  try {
    const saved = JSON.parse(raw);
    if (receipt && typeof saved?.knowledgeReceipt === 'string') return saved.knowledgeReceipt || undefined;
    const revision = saved?.[field];
    return typeof revision === 'string' ? revision : undefined;
  } catch {
    // The suite loader or raw record editor preserves the unreadable value.
    return;
  }
}

export function knowledgeRevision(): string | undefined {
  return storedRevision(readLocal(KNOWLEDGE_KEY, undefined, 'the knowledge suite'), 'knowledgeRevision');
}

export function homeKnowledgeRevision(
  homeRaw = readLocal('folio_home_hub_v10', undefined, 'Home'),
  knowledgeRaw = readLocal(KNOWLEDGE_KEY, undefined, 'the knowledge suite'),
): string | undefined {
  const home = storedRevision(homeRaw, 'homeRevision');
  const knowledge = storedRevision(knowledgeRaw, 'knowledgeRevision', true);
  return home || knowledge ? JSON.stringify([home, knowledge]) : undefined;
}

/** Use one transaction, never nested asynchronous locks, for cross-store board updates. */
export async function withHomeKnowledgeWrite<T>(edit: () => T, failure: T): Promise<T> {
  // Headless callers have no browser windows or IndexedDB.
  if (typeof window === 'undefined' && typeof indexedDB === 'undefined') return edit();
  return localRevisionWrite({
    name: 'folio-home-knowledge-writes', subject: 'Home and the knowledge suite', currentRevision: homeKnowledgeRevision,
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
    delete raw.knowledgeReceipt;
    return true;
  }), false);
}
