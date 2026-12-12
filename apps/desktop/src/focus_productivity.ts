// Focus intention, distraction parking lot and the 365-day research contribution heatmap.
// The heatmap model is year_heatmap.ts; this file keeps the saved state and its markup.

import { localYmd } from './date_local';
import { html, type SafeHtml } from './html_util';
import { newId } from './new_id';
import { buildYearHeatmap, heatLevel } from './year_heatmap';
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

export const FOCUS_PROD_KEY = 'folio_focus_productivity_v10';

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

export function loadFocusProductivityState(): FocusProductivityPersisted {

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
    const raw = readLocal(FOCUS_PROD_KEY);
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

export function saveFocusProductivityState(st: FocusProductivityPersisted): boolean {
  return saveLocalJson(FOCUS_PROD_KEY, st, 'the focus and sprint data');
}

export function recordResearchActivityPulse(points = 1, today = localYmd()) {
  const st = loadFocusProductivityState();
  st.dailyActivityByYmd[today] = (st.dailyActivityByYmd[today] ?? 0) + points;
  saveFocusProductivityState(st);
}

/** Parks a distracting thought so the sprint can go on; returns false for blank text. */
export function parkDistraction(text: string): boolean {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return false;
  const st = loadFocusProductivityState();
  st.distractionPark.unshift({ id: newId('dp'), text: clean.slice(0, 500), createdAt: localYmd() });
  saveFocusProductivityState(st);
  return true;
}

/** Takes one parked thought out of the lot and returns it (for undo or "make it a to-do"). */
export function unparkDistraction(id: string): ParkedDistraction | null {
  const st = loadFocusProductivityState();
  const idx = st.distractionPark.findIndex((x) => x.id === id);
  if (idx < 0) return null;
  const [item] = st.distractionPark.splice(idx, 1);
  saveFocusProductivityState(st);
  return item;
}

/** Puts a removed thought back where it was (undo). */
export function restoreParkedDistraction(item: ParkedDistraction, index = 0): void {
  const st = loadFocusProductivityState();
  if (st.distractionPark.some((x) => x.id === item.id)) return;
  st.distractionPark.splice(Math.max(0, Math.min(index, st.distractionPark.length)), 0, item);
  saveFocusProductivityState(st);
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
      const tip = `${c.ymd}: ${c.count === 0 ? 'no' : c.count} research action${c.count === 1 ? '' : 's'}`;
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
  const summary = `${m.activeDays} active days and ${m.totalActions} research actions from ${m.firstYmd} to ${m.lastYmd}; current streak ${m.currentStreak} days, longest ${m.longestStreak} days.`;
  return html`
    <div class="q-heat-card">
      <div class="q-heat-head">
        <strong>365-Day Research Activity</strong>
        <span class="q-heat-stats">${m.activeDays} active days · ${m.totalActions} actions · <strong>🔥 ${m.currentStreak}-day streak</strong> · best ${m.longestStreak}</span>
      </div>
      <div class="q-heat-scroll" data-heat-scroll="1" tabindex="0" role="region" aria-label="365-day activity heatmap (scrolls sideways)">
        <div class="q-heat-grid" role="img" aria-label="${summary}">${months}${days}${cells}</div>
      </div>
      <div class="q-heat-legend-row" aria-hidden="true">Less ${legend} More</div>
      <details class="q-heat-days">
        <summary>Daily counts (${m.activeDays} active day${m.activeDays === 1 ? '' : 's'})</summary>
        ${
          active.length === 0
            ? html`<p>No research actions recorded in the last 365 days.</p>`
            : html`<div class="q-heat-days-scroll" tabindex="0" role="region" aria-label="Daily counts"><table>
                <caption>Research actions per active day, newest first; every other day had none.</caption>
                <thead><tr><th scope="col">Date</th><th scope="col">Actions</th></tr></thead>
                <tbody>${active.map((c) => html`<tr><td>${c.ymd}</td><td>${c.count}</td></tr>`)}</tbody>
              </table></div>`
        }
      </details>
    </div>
  `;
}
