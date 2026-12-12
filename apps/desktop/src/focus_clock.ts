// One device-local clock. Only preferences and completed sessions travel in a Studio Vault backup.
import { localYmd } from './date_local';
import { asRecord, loadLocalJson, saveLocalJson } from './local_store';
import { newId } from './new_id';
import { lastSevenDaysActivity } from './weekly_activity';
import { FOCUS_SOUNDS, type FocusTrack } from './focus_soundscape';

export const FOCUS_RUN_KEY = 'folio_focus_run_v1';
export const FOCUS_SESSIONS_KEY = 'folio_focus_sessions_v1';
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

export interface FocusSessions {
  focusMinutes: number;
  breakMinutes: number;
  /** Zero hides the daily target. */
  dailyTarget: number;
  sound: FocusTrack;
  volume: number;
  stopAtEnd: boolean;
  days: Record<string, FocusDay>;
  undated?: Pick<FocusDay, 'minutes' | 'count'>;
}

interface LegacyFocus {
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

function parseSessions(value: unknown): FocusSessions | null {
  const st = asRecord(value);
  const days = asRecord(st?.days);
  if (!st || !days || !integerIn(st.focusMinutes, 1, FOCUS_LIMITS.focusMinutes)
    || !integerIn(st.breakMinutes, 1, FOCUS_LIMITS.breakMinutes)
    || !integerIn(st.dailyTarget, 0, FOCUS_LIMITS.dailyTarget)
    || !FOCUS_SOUNDS.some((s) => s.id === st.sound)
    || typeof st.volume !== 'number' || !Number.isFinite(st.volume) || st.volume < 0 || st.volume > 1
    || typeof st.stopAtEnd !== 'boolean') return null;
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

export function loadFocusSessions(legacy?: () => LegacyFocus): FocusSessions {
  return loadLocalJson(FOCUS_SESSIONS_KEY, 'focus settings and daily totals', parseSessions, () => initialFocusSessions(legacy?.()));
}

export function saveFocusSessions(st: FocusSessions): boolean {
  return saveLocalJson(FOCUS_SESSIONS_KEY, st, 'focus settings and daily totals');
}

export function loadFocusRun(): FocusRun {
  return loadLocalJson(FOCUS_RUN_KEY, 'the active timer', parseRun, idleTimer);
}

export function saveFocusRun(run: FocusRun): boolean {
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
  const session = run.session;
  if (!session || session.endsAt === null || session.endsAt > now) return { status: 'pending' };
  if (!sameFocusRun(run, loadFocusRun())) return { status: 'pending' };
  if (run.phase === 'focus') {
    const st = loadFocusSessions(legacy);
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
      if (!saveFocusSessions({ ...st, days: { ...st.days, [date]: day } })) return { status: 'unsaved' };
    }
  }
  if (!sameFocusRun(run, loadFocusRun())) return { status: 'pending' };
  const next = idleTimer(run.phase === 'focus' ? 'break' : 'focus');
  if (!saveFocusRun(next)) return { status: 'unsaved' };
  return { status: 'completed', phase: run.phase, minutes: session.minutes, next };
}
