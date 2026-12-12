// Different libraries share one saved project list, so all use the same lock.
import { readLocal } from './local_store';
import { localRevisionWrite } from './local_revision_lock';
import { PROJECTS_KEY } from './research_project';

function currentRevision(): string | undefined {
  const text = readLocal(PROJECTS_KEY);
  if (!text) return;
  try {
    const revision = JSON.parse(text)?.revision;
    return typeof revision === 'string' ? revision : undefined;
  } catch {
    // The validated loader handles damaged data and preserves recovery copies.
    return;
  }
}

export function projectWrite<T>(edit: () => T, failure: T, preflight?: () => Promise<boolean>): Promise<T> {
  return localRevisionWrite({
    name: 'folio-research-projects', subject: 'your research projects', currentRevision, preflight,
  }, edit, failure);
}
