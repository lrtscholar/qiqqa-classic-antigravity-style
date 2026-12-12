// Different libraries share one saved project list, so all use the same lock.
import { readLocal } from './local_store';
import { localRevisionWrite, recordRevision } from './local_revision_lock';
import { PROJECTS_KEY } from './research_project';

export function projectWrite<T>(edit: () => T, failure: T, preflight?: () => Promise<boolean>,
  verify?: (commit: () => boolean) => Promise<boolean>,
): Promise<T> {
  return localRevisionWrite({
    name: 'folio-research-projects', subject: 'your research projects',
    currentRevision: () => recordRevision(readLocal(PROJECTS_KEY)), preflight, verify,
  }, edit, failure);
}
