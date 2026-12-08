// Focus intention, distraction parking lot and the 365-day research contribution heatmap.

import { localYmd } from './date_local';
import { preserveUnreadable, readLocal, saveLocalJson } from './local_store';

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
}

const FOCUS_PROD_KEY = 'folio_focus_productivity_v10';

export function loadFocusProductivityState(): FocusProductivityPersisted {
  const today = localYmd();

  const def: FocusProductivityPersisted = {
    sprintIntention: '',
    distractionPark: [
      {
        id: 'dp-1',
        text: 'Verify robustness check on staggered adoption specification',
        createdAt: today,
      },
    ],
    quickScratchpad:
      '## Quick Research Scratchpad (Alt+N)\n- Key mechanism in @ye2022stochastic: retrievability decay follows power-law forgetting curve.\n- Compare against local-first citation graph clustering in @woelfle2019local.',
    dailyActivityByYmd: {},
    activityRecordedOnly: true,
    dailyWritingGoalWords: 500,
  };
  try {
    const raw = readLocal(FOCUS_PROD_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<FocusProductivityPersisted>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a saved focus state');
    return {
      ...def,
      ...parsed,
      distractionPark: Array.isArray(parsed.distractionPark)
        ? parsed.distractionPark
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

export function saveFocusProductivityState(st: FocusProductivityPersisted) {
  saveLocalJson(FOCUS_PROD_KEY, st, 'the focus and sprint data');
}

export function recordResearchActivityPulse(points = 1) {
  const st = loadFocusProductivityState();
  const today = localYmd();
  st.dailyActivityByYmd[today] = (st.dailyActivityByYmd[today] ?? 0) + points;
  saveFocusProductivityState(st);
}

export function render365DayContributionHeatmapHtml(
  activityByYmd: Record<string, number>,
  weeks = 26
): string {
  const nowMs = Date.now();
  const totalDays = weeks * 7;
  const cells: string[] = [];
  let activeDays = 0;
  let currentStreak = 0;
  let countingStreak = true;

  for (let offset = 0; offset < totalDays; offset++) {
    const ymd = localYmd(new Date(nowMs - offset * 86400000));
    const val = activityByYmd[ymd] ?? 0;
    if (val > 0) {
      activeDays++;
      if (countingStreak) currentStreak++;
    } else if (offset > 0) {
      countingStreak = false;
    }
  }

  for (let w = weeks - 1; w >= 0; w--) {
    const colCells: string[] = [];
    for (let dow = 6; dow >= 0; dow--) {
      const daysAgo = w * 7 + dow;
      const ymd = localYmd(new Date(nowMs - daysAgo * 86400000));
      const val = activityByYmd[ymd] ?? 0;
      const bg =
        val <= 0
          ? 'var(--q-light)'
          : val <= 2
            ? 'color-mix(in srgb, var(--q-link) 28%, var(--q-surface))'
            : val <= 5
              ? 'color-mix(in srgb, var(--q-link) 56%, var(--q-surface))'
              : val <= 8
                ? 'color-mix(in srgb, var(--q-link) 80%, var(--q-surface))'
                : 'var(--q-link)';
      colCells.push(
        `<span style="width:10px;height:10px;border-radius:2px;background:${bg};border:1px solid rgba(15,23,42,0.12);display:block;" title="${ymd}: ${val} research actions"></span>`
      );
    }
    cells.push(`<div style="display:flex;flex-direction:column;gap:2px;">${colCells.join('')}</div>`);
  }

  return `
    <div style="padding:8px 10px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:max(11px, calc(11px * var(--q-fs, 1)));flex-wrap:wrap;gap:4px;">
        <strong>${weeks}-Week Scholarly Contribution Heatmap</strong>
        <span style="color:var(--q-muted);">${activeDays} active days · <strong style="color:var(--q-link);">🔥 ${currentStreak}-day streak</strong></span>
      </div>
      <div style="display:flex;gap:2px;overflow-x:auto;padding-bottom:2px;">
        ${cells.join('')}
      </div>
    </div>
  `;
}
