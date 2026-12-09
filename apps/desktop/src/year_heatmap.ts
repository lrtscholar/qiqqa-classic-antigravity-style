// 365-day research activity heatmap model (pure, unit-tested): 53 calendar-week columns ending with
// the current week, Sunday at the top, like a GitHub contribution graph.

import { localYmd } from './date_local';

export interface HeatmapCell {
  ymd: string;
  count: number;
  /** False for the padding days before the 365-day window and the days after today. */
  inWindow: boolean;
}

export interface YearHeatmapModel {
  /** 53 columns of 7 cells (Sunday → Saturday). */
  weeks: HeatmapCell[][];
  /** Column index where each month starts, with its short name. */
  months: { col: number; label: string }[];
  activeDays: number;
  totalActions: number;
  /** Consecutive active days ending today (or yesterday, so an unbroken run survives until midnight). */
  currentStreak: number;
  longestStreak: number;
  firstYmd: string;
  lastYmd: string;
}

export const HEATMAP_WEEKS = 53;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function addDays(d: Date, n: number): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() + n);
  return out;
}

/** Intensity level 0–4 for a day's action count (0 = none). */
export function heatLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (!(count > 0)) return 0;
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  if (count <= 8) return 3;
  return 4;
}

export function buildYearHeatmap(activity: Record<string, number>, today: Date = new Date()): YearHeatmapModel {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const first = addDays(end, -364);
  const gridStart = addDays(first, -first.getDay());
  const count = (ymd: string) => {
    const v = activity[ymd];
    return typeof v === 'number' && v > 0 ? v : 0;
  };

  const weeks: HeatmapCell[][] = [];
  const months: { col: number; label: string }[] = [];
  let activeDays = 0;
  let totalActions = 0;
  let longestStreak = 0;
  let run = 0;
  for (let w = 0; w < HEATMAP_WEEKS; w++) {
    const col: HeatmapCell[] = [];
    for (let dow = 0; dow < 7; dow++) {
      const d = addDays(gridStart, w * 7 + dow);
      const ymd = localYmd(d);
      const inWindow = d >= first && d <= end;
      const c = inWindow ? count(ymd) : 0;
      if (inWindow) {
        if (d.getDate() === 1 || (w === 0 && dow === first.getDay())) {
          const label = MONTHS[d.getMonth()];
          const prev = months[months.length - 1];
          if (!prev || w - prev.col >= 3) months.push({ col: w, label });
          else if (d.getDate() === 1) months[months.length - 1] = { col: w, label };
        }
        if (c > 0) {
          activeDays++;
          totalActions += c;
          run++;
          longestStreak = Math.max(longestStreak, run);
        } else {
          run = 0;
        }
      }
      col.push({ ymd, count: c, inWindow });
    }
    weeks.push(col);
  }

  let currentStreak = 0;
  let day = count(localYmd(end)) > 0 ? end : addDays(end, -1);
  while (day >= first && count(localYmd(day)) > 0) {
    currentStreak++;
    day = addDays(day, -1);
  }

  return {
    weeks,
    months,
    activeDays,
    totalActions,
    currentStreak,
    longestStreak,
    firstYmd: localYmd(first),
    lastYmd: localYmd(end),
  };
}
