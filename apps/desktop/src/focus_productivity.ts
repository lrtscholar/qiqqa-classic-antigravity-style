// Focus intention, distraction parking lot and the 365-day research contribution heatmap.
// The heatmap model is year_heatmap.ts; this file keeps the saved state and its markup.

import { textHash } from './auto_export_core';
import { localYmd } from './date_local';
import { localRevisionWrite } from './local_revision_lock';
import { loadFocusSessions } from './focus_clock';
import { html, type SafeHtml } from './html_util';
import { newId } from './new_id';
import { buildYearHeatmap, heatLevel } from './year_heatmap';
import { isLocalStoreLocked, loadLocalJson, preserveUnreadable, readLocal, saveLocalJson } from './local_store';

// ============================================================================
// 2. Focus Intention, Distraction Parking Lot & 365-Day Research Heatmap
// ============================================================================

export interface FocusProductivityPersisted {
  sprintIntention: string;
  distractionPark: { id: string; text: string; createdAt: string }[];
  quickScratchpad: string;
  dailyActivityByYmd: Record<string, number>;
  /** True once the activity map holds only recorded events (no seeded sample cadence). */
  activityRecordedOnly?: boolean;
  dailyWritingGoalWords: number;
  /** A compact receipt for each Home history. Out-of-order retries remain
   * in later only until the missing earlier points are confirmed. */
  homeCredits?: Record<string, { through: number; later: number[] }>;
}

export interface TaskActivityCredit {
  series: string;
  index: number;
  taskId: string;
  day: string;
  kind: 'capture' | 'added' | 'completed';
}

export const FOCUS_PROD_KEY = 'folio_focus_productivity_v10';
export const FOCUS_GOAL_KEY = 'folio_focus_goal_v1';
export const FOCUS_SCRATCHPAD_KEY = 'folio_focus_scratchpad_v1';

const textFields = {
  sprintIntention: { key: FOCUS_GOAL_KEY, label: 'focus sprint goal' },
  quickScratchpad: { key: FOCUS_SCRATCHPAD_KEY, label: 'research scratchpad' },
} as const;

type FocusTextField = keyof typeof textFields;

export type ParkedDistraction = FocusProductivityPersisted['distractionPark'][number];

/** The scratchpad text that builds before v2.0 saved as if the user had written it. */
export const SEEDED_SCRATCHPAD =
  '## Quick Research Scratchpad (Alt+N)\n- Key mechanism in @ye2022stochastic: retrievability decay follows power-law forgetting curve.\n- Compare against local-first citation graph clustering in @woelfle2019local.';

/** The sample entry that builds before v2.0 put in every new parking lot. */
const SEEDED_PARK_TEXT = 'Verify robustness check on staggered adoption specification';

function isParkItem(v: unknown): v is ParkedDistraction {
  const o = v as ParkedDistraction | null;
  return !!o && typeof o === 'object' && typeof o.id === 'string' && typeof o.text === 'string';
}

/** Removes the old sample entry (matched by id and exact text, so the user's own entries stay). */
export function dropSeededParkItems<T extends { id: string; text: string }>(items: T[]): T[] {
  return items.filter((x) => !(x.id === 'dp-1' && x.text === SEEDED_PARK_TEXT));
}

/** The writable source contains ordinary activity and legacy values, never derived sprint points. */
function loadProductivitySource(): FocusProductivityPersisted {
  const def: FocusProductivityPersisted = {
    sprintIntention: '',
    // Starts empty: earlier builds seeded one invented parked thought.
    distractionPark: [],
    // Starts empty: earlier builds filled it with invented notes about two sample papers.
    quickScratchpad: '',
    dailyActivityByYmd: {},
    activityRecordedOnly: true,
    dailyWritingGoalWords: 500,
  };
  try {
    const raw = readLocal(FOCUS_PROD_KEY, undefined, 'focus and sprint data');
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<FocusProductivityPersisted>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a saved focus state');
    return {
      ...def,
      ...parsed,
      sprintIntention: typeof parsed.sprintIntention === 'string' ? parsed.sprintIntention : '',
      // Only the exact old sample is dropped; any edit makes it the user's own text.
      quickScratchpad:
        typeof parsed.quickScratchpad === 'string' && parsed.quickScratchpad !== SEEDED_SCRATCHPAD
          ? parsed.quickScratchpad
          : '',
      distractionPark: Array.isArray(parsed.distractionPark)
        ? dropSeededParkItems(parsed.distractionPark.filter(isParkItem))
        : def.distractionPark,
      // Before activityRecordedOnly, invented "cadence" values were saved alongside real pulses and
      // cannot be told apart, so that history is dropped rather than shown as the user's activity.
      dailyActivityByYmd: parsed.activityRecordedOnly ? { ...(parsed.dailyActivityByYmd ?? {}) } : {},
      activityRecordedOnly: true,
    };
  } catch {
    preserveUnreadable(FOCUS_PROD_KEY, 'focus and sprint data');
    return def;
  }
}

/** Activity and the parking lot share a record. Load and edit it inside one
 * transaction, independently of the clock, goal and scratchpad. */
async function withProductivityWrite<T>(edit: (st: FocusProductivityPersisted) => T, failure: T, readOnly = false): Promise<T> {
  const commit = () => {
    const st = loadProductivitySource();
    if (isLocalStoreLocked(FOCUS_PROD_KEY)) return failure;
    const result = edit(st);
    if (readOnly || result === failure) return result;
    return saveLocalJson(FOCUS_PROD_KEY, st, 'the focus and sprint data') ? result : failure;
  };
  if (typeof window === 'undefined' && typeof indexedDB === 'undefined') return commit();
  return localRevisionWrite({
    name: 'folio-focus-activity', subject: 'research activity',
    currentRevision: () => {
      const raw = readLocal(FOCUS_PROD_KEY, undefined, 'research activity');
      return raw === null ? undefined : `${raw.length}-${textHash(raw)}`;
    },
  }, commit, failure);
}

function readTextEntry(field: FocusTextField): string | null {
  const { key, label } = textFields[field];
  return loadLocalJson<string | null>(key, label, (value) => typeof value === 'string' ? value : null, () => null);
}

function currentText(field: FocusTextField): string | null {
  const value = readTextEntry(field);
  if (isLocalStoreLocked(textFields[field].key)) return null;
  if (value !== null) return value;
  const legacy = loadProductivitySource();
  return isLocalStoreLocked(FOCUS_PROD_KEY) ? null : legacy[field];
}

export function loadFocusText(field: FocusTextField): string {
  return currentText(field) ?? '';
}

export function readScratchpad(): string | null {
  return currentText('quickScratchpad');
}

/** The receipt detects stale localStorage reads between windows. Always compare the
 * full saved text during the transaction, including an intentional empty string. */
export function withFocusTextLock(field: FocusTextField, commit: () => void): Promise<boolean> {
  const { key, label } = textFields[field];
  return localRevisionWrite({
    name: `folio-focus-${field}`,
    subject: `the ${label}`,
    currentRevision: () => {
      const raw = readLocal(key, undefined, label);
      return raw === null ? undefined : `${raw.length}-${textHash(raw)}`;
    },
  }, () => {
    commit();
    return true;
  }, false);
}

export type FocusTextWrite =
  | { status: 'saved'; text: string }
  | { status: 'conflict'; current: string }
  | { status: 'unsaved' };

/** Compare inside the editor's write lock. Explicit resolutions also check the reviewed version. */
function saveTextDraft(field: FocusTextField, base: string, text: string): FocusTextWrite {
  const current = currentText(field);
  if (current === null) return { status: 'unsaved' };
  if (current === text) return { status: 'saved', text };
  if (current !== base) return { status: 'conflict', current };
  const { key, label } = textFields[field];
  if (!saveLocalJson(key, text, label)) return { status: 'unsaved' };
  return { status: 'saved', text };
}

export function saveFocusIntention(base: string, text: string): FocusTextWrite {
  return saveTextDraft('sprintIntention', base, text);
}

export function saveScratchpadDraft(base: string, text: string): FocusTextWrite {
  return saveTextDraft('quickScratchpad', base, text);
}

/** Read-only projection. An interrupted finish needs no second write to the activity store. */
export function loadFocusProductivityState(): FocusProductivityPersisted {
  const st = loadProductivitySource();
  st.sprintIntention = readTextEntry('sprintIntention') ?? st.sprintIntention;
  st.quickScratchpad = readTextEntry('quickScratchpad') ?? st.quickScratchpad;
  for (const [date, day] of Object.entries(loadFocusSessions().days)) {
    // Existing counts already contributed to the old activity log. Derive only later sessions.
    const completed = day.count - (day.priorActivityCount ?? day.count);
    if (completed > 0) {
      const prior = st.dailyActivityByYmd[date];
      st.dailyActivityByYmd[date] = (Number.isSafeInteger(prior) && prior >= 0 ? prior : 0) + completed * 3;
    }
  }
  return st;
}

function addPoints(st: FocusProductivityPersisted, points: number, day: string): boolean {
  const previous = st.dailyActivityByYmd[day];
  const total = (Number.isSafeInteger(previous) && previous >= 0 ? previous : 0) + points;
  if (!Number.isSafeInteger(points) || points <= 0 || !Number.isSafeInteger(total)) return false;
  st.dailyActivityByYmd[day] = total;
  return true;
}

export function recordResearchActivityPulse(points = 1, today = localYmd()): Promise<boolean> {
  return withProductivityWrite((st) => addPoints(st, points, today), false);
}

/** Commit the points and their receipt in one write. The later Home cleanup
 * can fail or race a second window without ever awarding these points twice. */
export function recordTaskActivity(credit: TaskActivityCredit): Promise<boolean> {
  const { series, index, day, kind } = credit;
  if (!/^tasks-[a-f0-9-]+$/.test(series) || !Number.isSafeInteger(index) || index < 1
    || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return Promise.resolve(false);
  return withProductivityWrite((st) => {
    const books = st.homeCredits ??= {};
    if (typeof books !== 'object' || Array.isArray(books)) return false;
    const record = books[series] ??= { through: 0, later: [] };
    if (!Number.isSafeInteger(record.through) || record.through < 0 || !Array.isArray(record.later)) return false;
    const later = new Set(record.later);
    if (index <= record.through || later.has(index)) return true;
    if (!addPoints(st, kind === 'completed' ? 2 : 1, day)) return false;
    later.add(index);
    while (later.delete(record.through + 1)) record.through++;
    record.later = [...later];
    return true;
  }, false);
}

/** Parks a distracting thought so the sprint can go on; returns false for blank text. */
export async function parkDistraction(text: string): Promise<boolean> {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return false;
  return withProductivityWrite((st) => {
    st.distractionPark.unshift({ id: newId('dp'), text: clean.slice(0, 500), createdAt: localYmd() });
    return true;
  }, false);
}

/** Recheck a stale window against the last committed parking lot before conversion. */
export function isStillParked(item: ParkedDistraction): Promise<boolean | null> {
  return withProductivityWrite<boolean | null>((st) => st.distractionPark.some((x) => x.id === item.id && x.text === item.text), null, true);
}

/** Takes one parked thought out of the lot and returns it (for undo or "make it a to-do"). */
export function unparkDistraction(id: string): Promise<ParkedDistraction | null> {
  return withProductivityWrite((st) => {
    const idx = st.distractionPark.findIndex((x) => x.id === id);
    return idx < 0 ? null : st.distractionPark.splice(idx, 1)[0];
  }, null);
}

/** Puts a removed thought back where it was (undo). */
export function restoreParkedDistraction(item: ParkedDistraction, index = 0): Promise<boolean> {
  return withProductivityWrite((st) => {
    if (!st.distractionPark.some((x) => x.id === item.id)) {
      st.distractionPark.splice(Math.max(0, Math.min(index, st.distractionPark.length)), 0, item);
    }
    return true;
  }, false);
}

const HEAT_BG = [
  'var(--q-light)',
  'color-mix(in srgb, var(--q-link) 28%, var(--q-surface))',
  'color-mix(in srgb, var(--q-link) 56%, var(--q-surface))',
  'color-mix(in srgb, var(--q-link) 80%, var(--q-surface))',
  'var(--q-link)',
];

/** The full 365-day (53-week) heatmap with month and weekday labels, streaks and a legend. */
export function render365DayContributionHeatmapHtml(activityByYmd: Record<string, number>): SafeHtml {
  const m = buildYearHeatmap(activityByYmd);
  const cells = m.weeks.flatMap((week, w) =>
    week.map((c, dow) => {
      const pos = `grid-column:${w + 2};grid-row:${dow + 2};`;
      if (!c.inWindow) return html`<span class="q-heat-cell q-heat-out" style="${pos}"></span>`;
      const lvl = heatLevel(c.count);
      const tip = `${c.ymd} · ${c.count} activity point${c.count === 1 ? '' : 's'}`;
      return html`<span class="q-heat-cell" data-heat-level="${lvl}" style="${pos}background:${HEAT_BG[lvl]};" title="${tip}"></span>`;
    })
  );
  const months = m.months.map(
    (x) => html`<span class="q-heat-month" style="grid-column:${x.col + 2} / span 3;grid-row:1;">${x.label}</span>`
  );
  const days = (['Mon', 'Wed', 'Fri'] as const).map(
    (d, i) => html`<span class="q-heat-dow" style="grid-column:1;grid-row:${i * 2 + 3};">${d}</span>`
  );
  const legend = HEAT_BG.map((bg) => html`<span class="q-heat-cell q-heat-legend" style="background:${bg};"></span>`);
  const active = m.weeks
    .flat()
    .filter((c) => c.inWindow && c.count > 0)
    .reverse();
  const daysLabel = `${m.activeDays} active day${m.activeDays === 1 ? '' : 's'}`;
  const pointsLabel = `${m.totalActions} activity point${m.totalActions === 1 ? '' : 's'}`;
  const streak = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
  const summary = `${daysLabel} and ${pointsLabel} from ${m.firstYmd} to ${m.lastYmd}. Current streak ${streak(m.currentStreak)}, longest ${streak(m.longestStreak)}.`;
  return html`
    <div class="q-heat-card">
      <div class="q-heat-head">
        <strong>365-Day Research Activity</strong>
        <span class="q-heat-stats">${daysLabel} · ${pointsLabel} · <strong>🔥 ${m.currentStreak}-day streak</strong> · best ${m.longestStreak}</span>
      </div>
      <div class="q-heat-scroll" data-heat-scroll="1" tabindex="0" role="region" aria-label="365-day activity heatmap (scrolls sideways)">
        <div class="q-heat-grid" role="img" aria-label="${summary}">${months}${days}${cells}</div>
      </div>
      <div class="q-heat-legend-row" aria-hidden="true">Less ${legend} More</div>
      <details class="q-heat-days">
        <summary>Daily counts (${daysLabel})</summary>
        ${
          active.length === 0
            ? html`<p>No activity points recorded in the last 365 days.</p>`
            : html`<div class="q-heat-days-scroll" tabindex="0" role="region" aria-label="Daily counts"><table>
                <caption>Activity points per active day, newest first. Other days had none.</caption>
                <thead><tr><th scope="col">Date</th><th scope="col">Activity points</th></tr></thead>
                <tbody>${active.map((c) => html`<tr><td>${c.ymd}</td><td>${c.count}</td></tr>`)}</tbody>
              </table></div>`
        }
      </details>
    </div>
  `;
}
