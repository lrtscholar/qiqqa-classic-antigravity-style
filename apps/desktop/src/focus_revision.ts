// The active run stays on this device. Restores change only history and
// settings, but must take the same lock and include the current run in the
// receipt. No draft, settings or history content goes into IndexedDB.
import { stableHash } from './import_merge_core';

export const FOCUS_TIMER_LOCK = 'folio-focus-timer';
export const FOCUS_RUN_KEY = 'folio_focus_run_v1';
export const FOCUS_SESSIONS_KEY = 'folio_focus_sessions_v1';
export const FOCUS_PREFERENCES_KEY = 'folio_focus_preferences_v1';

export function focusTimerRevision(run: string | null, history: string | null, prefs: string | null): string | undefined {
  if (run === null && history === null && prefs === null) return;
  return stableHash([run, history, prefs]);
}
