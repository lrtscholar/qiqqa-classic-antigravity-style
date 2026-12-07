/** YYYY-MM-DD in the user's own time zone (toISOString would give the UTC date, which is "tomorrow" or "yesterday" near midnight). */
export function localYmd(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** "YYYY-MM-DD HH:MM" in the user's own time zone, for comment and tracked-change stamps. */
export function localYmdHm(d: Date = new Date()): string {
  return `${localYmd(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
