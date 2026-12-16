// One device-local clock. Only preferences and completed sessions travel in a Studio Vault backup.
import { localYmd } from './date_local';
import { asRecord, isLocalStoreLocked, loadLocalJson, readLocal, saveLocalJson } from './local_store';
import { localRevisionWrite } from './local_revision_lock';
import { FOCUS_PREFERENCES_KEY, FOCUS_RUN_KEY, FOCUS_SESSIONS_KEY, FOCUS_TIMER_LOCK, focusTimerRevision } from './focus_revision';
import { newId } from './new_id';
import { lastSevenDaysActivity } from './weekly_activity';
import { FOCUS_SOUNDS, type FocusTrack } from './focus_soundscape';

export { FOCUS_PREFERENCES_KEY, FOCUS_RUN_KEY, FOCUS_SESSIONS_KEY };
export const FOCUS_LIMITS = { focusMinutes: 180, breakMinutes: 60, dailyTarget: 720 } as const;

export type FocusPhase = 'focus' | 'break';
export interface FocusRun {
  phase: FocusPhase;
  session: {
    id: string;
    minutes: number;
    /** Duration left at the most recent start or pause. Preserve fractions of a second. */
    remainingMs: number;
    endsAt: number | null;
  } | null;
}

export interface FocusDay {
  minutes: number;
  count: number;
  /** Sessions already accounted for by older versions' activity entries. */
  priorActivityCount?: number;
  lastId?: string;
}

export interface FocusPreferences {
  focusMinutes: number;
  breakMinutes: number;
  /** Zero hides the daily target. */
  dailyTarget: number;
  sound: FocusTrack;
  volume: number;
  stopAtEnd: boolean;
}

export interface FocusSessions extends FocusPreferences {
  days: Record<string, FocusDay>;
  undated?: Pick<FocusDay, 'minutes' | 'count'>;
}

interface LegacyFocus {
  focusHistoryUnavailable?: true;
  focusDateYmd?: string;
  focusMinutesLoggedToday: number;
  focusSessionsCompleted: number;
  focusPresetMinutes: number;
}

export function idleTimer(phase: FocusPhase = 'focus'): FocusRun {
  return { phase, session: null };
}

function integerIn(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00`);
  return localYmd(date) === value;
}

export function initialFocusSessions(legacy?: LegacyFocus): FocusSessions {
  const days: Record<string, FocusDay> = {};
  let undated: FocusSessions['undated'];
  if (legacy && integerIn(legacy.focusMinutesLoggedToday, 0) && integerIn(legacy.focusSessionsCompleted, 0)
    && (legacy.focusMinutesLoggedToday > 0 || legacy.focusSessionsCompleted > 0)) {
    const totals = { minutes: legacy.focusMinutesLoggedToday, count: legacy.focusSessionsCompleted };
    if (validDay(legacy.focusDateYmd)) days[legacy.focusDateYmd] = totals;
    else undated = totals;
  }
  return {
    focusMinutes: legacy && integerIn(legacy.focusPresetMinutes, 1, FOCUS_LIMITS.focusMinutes)
      ? legacy.focusPresetMinutes : 25,
    breakMinutes: 5,
    dailyTarget: 60,
    sound: 'quiet_keys',
    volume: 0.28,
    stopAtEnd: true,
    days,
    ...(undated && { undated }),
  };
}

/** Only explicit edits belong here. A volume change cannot migrate missing Home data. */
function parsePreferences(value: unknown): Partial<FocusPreferences> | null {
  const st = asRecord(value);
  if (!st) return null;
  const prefs: Partial<FocusPreferences> = {};
  for (const key of ['focusMinutes', 'breakMinutes', 'dailyTarget'] as const) {
    const n = st[key];
    if (n === undefined) continue;
    if (!integerIn(n, key === 'dailyTarget' ? 0 : 1, FOCUS_LIMITS[key])) return null;
    prefs[key] = n;
  }
  if (st.sound !== undefined) {
    const track = FOCUS_SOUNDS.find((s) => s.id === st.sound);
    if (!track) return null;
    prefs.sound = track.id;
  }
  if (st.volume !== undefined) {
    if (typeof st.volume !== 'number' || !Number.isFinite(st.volume) || st.volume < 0 || st.volume > 1) return null;
    prefs.volume = st.volume;
  }
  if (st.stopAtEnd !== undefined) {
    if (typeof st.stopAtEnd !== 'boolean') return null;
    prefs.stopAtEnd = st.stopAtEnd;
  }
  return prefs;
}

function parseSessions(value: unknown): FocusSessions | null {
  const st = asRecord(value);
  const days = asRecord(st?.days);
  const prefs = parsePreferences(st);
  if (!st || !days || !prefs || prefs.focusMinutes === undefined || prefs.breakMinutes === undefined
    || prefs.dailyTarget === undefined || prefs.volume === undefined || prefs.sound === undefined
    || prefs.stopAtEnd === undefined) return null;
  if (st.undated !== undefined) {
    const totals = asRecord(st.undated);
    if (!totals || !integerIn(totals.minutes, 0) || !integerIn(totals.count, 0)) return null;
  }
  for (const [ymd, stats] of Object.entries(days)) {
    const day = asRecord(stats);
    if (!validDay(ymd) || !day || !integerIn(day.minutes, 0) || !integerIn(day.count, 0)
      || (day.priorActivityCount !== undefined && !integerIn(day.priorActivityCount, 0, day.count))
      || (day.lastId !== undefined && typeof day.lastId !== 'string')) return null;
  }
  return value as FocusSessions;
}

function parseRun(value: unknown): FocusRun | null {
  const run = asRecord(value);
  if (!run || (run.phase !== 'focus' && run.phase !== 'break')) return null;
  if (run.session === null) return idleTimer(run.phase);
  const session = asRecord(run.session);
  const maxMinutes = run.phase === 'focus' ? FOCUS_LIMITS.focusMinutes : FOCUS_LIMITS.breakMinutes;
  if (!session || !integerIn(session.minutes, 1, maxMinutes) || typeof session.id !== 'string' || !session.id
    || !integerIn(session.remainingMs, 1, session.minutes * 60_000)
    || (session.endsAt !== null && !integerIn(session.endsAt, 1, 8_640_000_000_000_000))) return null;
  return value as FocusRun;
}

/** Only completion writes history. Previously stored settings are the immutable baseline for
 * people upgrading from an older version. A failed read never seeds an empty history. */
function readHistory(legacy?: () => LegacyFocus): FocusSessions | null {
  const history = loadLocalJson<FocusSessions | null>(FOCUS_SESSIONS_KEY, 'focus history', parseSessions, () => null);
  if (history) return history;
  if (isLocalStoreLocked(FOCUS_SESSIONS_KEY)) return null;
  const source = legacy?.();
  return source?.focusHistoryUnavailable ? null : initialFocusSessions(source);
}

function readPreferences(): Partial<FocusPreferences> {
  return loadLocalJson(FOCUS_PREFERENCES_KEY, 'focus preferences', parsePreferences, () => ({}));
}

/** A failed read during playback must not unmute an older saved volume or reset visible totals.
 * Keep the last readable value for display only. Migration and credit use fresh history above. */
export function loadFocusSessions(legacy?: () => LegacyFocus, previous?: FocusSessions): FocusSessions {
  const history = readHistory(legacy) ?? previous ?? initialFocusSessions();
  const prefs = readPreferences();
  if (previous && isLocalStoreLocked(FOCUS_PREFERENCES_KEY)) {
    return { ...previous, days: history.days, undated: history.undated };
  }
  return { ...history, ...prefs };
}

// Queue actions from this window in input order. A Web Lock alone may be
// granted before the previous window's localStorage changes have arrived.
let pendingTimerWrite: Promise<boolean> = Promise.resolve(true);
let editingTimer = false;
const isolated = () => typeof window === 'undefined' && typeof indexedDB === 'undefined';
export function withFocusTimerWrite(edit: () => void): Promise<boolean> {
  if (isolated()) {
    try { edit(); return Promise.resolve(true); } catch { return Promise.resolve(false); }
  }
  pendingTimerWrite = pendingTimerWrite.then(() => localRevisionWrite({
    name: FOCUS_TIMER_LOCK, subject: 'the focus timer',
    currentRevision: () => focusTimerRevision(
      readLocal(FOCUS_RUN_KEY), readLocal(FOCUS_SESSIONS_KEY), readLocal(FOCUS_PREFERENCES_KEY),
    ),
  }, () => {
    editingTimer = true;
    try { edit(); return true; } finally { editingTimer = false; }
  }, false));
  return pendingTimerWrite;
}

export function saveFocusPreferences(edits: Partial<FocusPreferences>): boolean {
  if (!editingTimer && !isolated()) return false;
  const prefs = parsePreferences({ ...readPreferences(), ...edits });
  return !!prefs && saveLocalJson(FOCUS_PREFERENCES_KEY, prefs, 'focus preferences');
}

export function loadFocusRun(): FocusRun {
  return loadLocalJson(FOCUS_RUN_KEY, 'the active timer', parseRun, idleTimer);
}

export function saveFocusRun(run: FocusRun): boolean {
  if (!editingTimer && !isolated()) return false;
  return saveLocalJson(FOCUS_RUN_KEY, run, 'the active timer');
}

export function phaseMinutes(run: FocusRun, st: FocusSessions): number {
  return run.session?.minutes ?? (run.phase === 'focus' ? st.focusMinutes : st.breakMinutes);
}

export function millisecondsLeft(run: FocusRun, st: FocusSessions, now: number): number {
  const active = run.session;
  if (!active) return phaseMinutes(run, st) * 60_000;
  if (active.endsAt === null) return active.remainingMs;
  // Never gain extra time when the system clock goes backwards.
  return Math.min(active.remainingMs, Math.max(0, active.endsAt - now));
}

/** Reject actions from a second pane that still shows the previous phase or pause state. */
export function sameFocusRun(a: FocusRun, b: FocusRun): boolean {
  return a.phase === b.phase && a.session?.id === b.session?.id
    && a.session?.endsAt === b.session?.endsAt && a.session?.remainingMs === b.session?.remainingMs;
}

export function startOrPause(run: FocusRun, st: FocusSessions, now: number): FocusRun {
  const minutes = phaseMinutes(run, st);
  const remainingMs = millisecondsLeft(run, st, now);
  if (!remainingMs) return run; // A late pause must not swallow a completion.
  const playing = run.session?.endsAt != null;
  return {
    phase: run.phase,
    session: {
      id: run.session?.id ?? newId('sprint'),
      minutes,
      remainingMs,
      endsAt: playing ? null : now + remainingMs,
    },
  };
}

export function focusWeek(st: FocusSessions, now = new Date()) {
  const minutes = Object.fromEntries(Object.entries(st.days).map(([date, day]) => [date, day.minutes]));
  return lastSevenDaysActivity(minutes, now);
}

export type Completion =
  | { status: 'pending' | 'unsaved' }
  | { status: 'completed'; phase: FocusPhase; minutes: number; next: FocusRun };

/**
 * A single saved day contains the credit for both minutes and heatmap points. If clearing the
 * clock fails, its session ID still identifies the credit after a restart. Re-read the clock
 * and history here too, so a second window cannot replay its pre-completion snapshot.
 */
export function finishIfDue(
  run: FocusRun,
  now: number,
  legacy?: () => LegacyFocus,
): Completion {
  if (!editingTimer && !isolated()) return { status: 'unsaved' };
  const session = run.session;
  if (!session || session.endsAt === null || session.endsAt > now) return { status: 'pending' };
  if (!sameFocusRun(run, loadFocusRun())) return { status: 'pending' };
  if (run.phase === 'focus') {
    const st = readHistory(legacy);
    if (!st) return { status: 'unsaved' };
    // A delayed callback (overnight sleep, tab throttling) belongs to the day of the deadline.
    const date = localYmd(new Date(session.endsAt));
    const previous = st.days[date];
    // A retry after changing time zones can put the same deadline on a different date.
    if (!Object.values(st.days).some((day) => day.lastId === session.id)) {
      const day = {
        minutes: (previous?.minutes ?? 0) + session.minutes,
        count: (previous?.count ?? 0) + 1,
        priorActivityCount: previous?.priorActivityCount ?? previous?.count ?? 0,
        lastId: session.id,
      };
      const history = { ...st, days: { ...st.days, [date]: day } };
      if (!saveLocalJson(FOCUS_SESSIONS_KEY, history, 'focus history')) return { status: 'unsaved' };
    }
  }
  if (!sameFocusRun(run, loadFocusRun())) return { status: 'pending' };
  const next = idleTimer(run.phase === 'focus' ? 'break' : 'focus');
  if (!saveFocusRun(next)) return { status: 'unsaved' };
  return { status: 'completed', phase: run.phase, minutes: session.minutes, next };
}
