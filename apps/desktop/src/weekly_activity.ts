import { localYmd } from './date_local';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The last seven local days, oldest first, with the activity points recorded on each (0 if none). */
export function lastSevenDaysActivity(
  activityByYmd: Record<string, number>,
  now: Date = new Date()
): { day: string; ymd: string; value: number }[] {
  const out: { day: string; ymd: string; value: number }[] = [];
  for (let back = 6; back >= 0; back--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    const ymd = localYmd(d);
    out.push({ day: DAY_LABELS[d.getDay()], ymd, value: Math.max(0, activityByYmd[ymd] ?? 0) });
  }
  return out;
}
