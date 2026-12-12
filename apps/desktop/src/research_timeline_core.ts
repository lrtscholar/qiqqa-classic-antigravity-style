import type { DocRecord } from './bridge';
import { STANCES, type Evidence, type Stance } from './research_project';

export const CLOCKS = { year: 'Publication year', decade: 'Decade', month: 'Month saved (UTC)' } as const;
export type Clock = keyof typeof CLOCKS;
export const TIMELINE_ROLES = { all: 'All roles', ...STANCES };
export type Role = Stance | 'all';
export type Coordinate = { date: string; role: Role };
export interface TimelineScope {
  clock: Clock;
  /** undefined means no claim filter. An empty string selects the unassigned entries alone. */
  claim?: string;
  status: 'all' | 'checked' | 'unchecked';
}
export interface Cell extends Coordinate {
  items: Evidence[];
  ids: Set<string>;
  checked: number;
}
export const UNKNOWN_DATE = 'Unknown';

function savedMonth(value: string) {
  // Imported data may be missing an offset or describe impossible dates. Do not
  // silently move February 30th into March or interpret times in the device zone.
  const iso = /^(\d{4})-(\d\d)-(\d\d)(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.exec(value);
  if (!iso || !Number(iso[1])) return UNKNOWN_DATE;
  const calendar = new Date(value.slice(0, 10) + 'T00:00:00Z');
  if (!Number.isFinite(calendar.valueOf()) || calendar.toISOString().slice(0, 10) !== value.slice(0, 10)) return UNKNOWN_DATE;
  const time = new Date(value);
  return Number.isFinite(time.valueOf()) && time.getUTCFullYear() > 0 && time.getUTCFullYear() <= 9999
    ? time.toISOString().slice(0, 7) : UNKNOWN_DATE;
}

export function periodOf(entry: Evidence, doc: Pick<DocRecord, 'year'> | undefined, clock: Clock): string {
  if (clock === 'month') return savedMonth(entry.createdAt);
  const year = doc?.year;
  if (year == null || !Number.isInteger(year) || year < 1 || year > 9999) return UNKNOWN_DATE;
  return clock === 'year' ? String(year) : `${Math.floor(year / 10) * 10}s`;
}

function empty(date: string, role: Role): Cell {
  return { date, role, items: [], ids: new Set(), checked: 0 };
}

export function timeline(entries: Evidence[], docs: ReadonlyMap<string, Pick<DocRecord, 'year'>>, scope: TimelineScope) {
  const periods = new Map<string, Map<Role, Cell>>();
  const filtered: Evidence[] = [];
  const claims = new Set<string>();
  const counts = new Map<Role, Set<string>>();
  let maximum = 0;
  for (const entry of entries) {
    const claim = entry.claim.trim();
    claims.add(claim);
    if (scope.claim !== undefined && claim !== scope.claim) continue;
    if (scope.status !== 'all' && entry.checked !== (scope.status === 'checked')) continue;
    const date = periodOf(entry, docs.get(entry.docId), scope.clock);
    let column = periods.get(date);
    if (!column) {
      column = new Map();
      periods.set(date, column);
    }
    filtered.push(entry);
    for (const role of ['all', entry.stance] as const) {
      let cell = column.get(role);
      if (!cell) {
        cell = empty(date, role);
        column.set(role, cell);
      }
      cell.items.push(entry);
      cell.ids.add(entry.docId);
      if (entry.checked) cell.checked++;
      maximum = Math.max(maximum, cell.ids.size);
      if (!counts.has(role)) counts.set(role, new Set());
      counts.get(role)!.add(entry.docId);
    }
  }
  const dates = [...periods.keys()].sort((a, b) => {
    if (a === b) return 0;
    if (a === UNKNOWN_DATE) return 1;
    if (b === UNKNOWN_DATE) return -1;
    return scope.clock === 'month' ? (a < b ? -1 : 1) : parseInt(a, 10) - parseInt(b, 10);
  });
  // Selections outlive edits. Empty cells stay empty, even when a date or a
  // claim disappears altogether. Never substitute a column by its old index.
  const cell = ({ date, role }: Coordinate): Cell => periods.get(date)?.get(role) ?? empty(date, role);
  return { dates, cell, counts, filtered, claims, maximum };
}

export function samePoint(a?: Coordinate, b?: Coordinate) {
  return a !== undefined && b !== undefined && a.date === b.date && a.role === b.role;
}

export type Selection = 'both' | 'a' | 'b' | 'shared';

export function compareTimeline(a: Cell, b: Cell) {
  const shared = new Set([...a.ids].filter((id) => b.ids.has(id)));
  // A period total and one of its roles may contain the same passage. Other
  // entries on the same source are still distinct entries and must be kept.
  const left = new Set(a.items.map((item) => item.id));
  const combined = [...a.items, ...b.items.filter((item) => !left.has(item.id))];
  const groups = { a: a.items, b: b.items, both: combined, shared: combined.filter((item) => shared.has(item.docId)) };
  return { shared, groups };
}

export function cellName(point: Coordinate): string {
  return `${point.date} · ${TIMELINE_ROLES[point.role]}`;
}

export function comparisonPrompt(a: Coordinate, b: Coordinate, scope: TimelineScope): string {
  const topic = scope.claim ? ` for “${scope.claim}”` : scope.claim === '' ? ' without a claim' : '';
  const filter = scope.status === 'all' ? 'all entries' : scope.status === 'checked' ? 'checked entries' : 'entries still to check';
  const focus = topic || scope.status !== 'all' ? ` Focus on ${filter}${topic}.` : '';
  return `Compare ${cellName(a)} with ${cellName(b)}.${focus} Which differences in samples, methods or context could explain the patterns you see? What would challenge that explanation?`;
}
