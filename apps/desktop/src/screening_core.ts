// Title/abstract screening rules shared by the Review tab and the PRISMA lab: decisions,
// Covidence/Rayyan-style exclusion reasons, keyboard keys, and the summary PRISMA syncs from.
import type { ScreeningDoc } from './bridge';

export type ScreeningDecision = -1 | 0 | 1 | 2;

/** Common title/abstract exclusion reasons (Covidence and Rayyan defaults). Keys 1–9 pick them. */
export const SCREENING_REASONS: readonly string[] = [
  'Wrong population',
  'Wrong intervention or exposure',
  'Wrong comparator',
  'Wrong outcomes',
  'Wrong study design',
  'Wrong publication type',
  'Wrong setting',
  'Not in a language we can read',
  'Duplicate',
];

export type ScreeningKeyAction =
  | { kind: 'decide'; decision: Exclude<ScreeningDecision, 0>; reason?: string }
  | { kind: 'undo' };

/** Maps a key press to a screening action: I include, E or X exclude, M maybe, U undo, 1–9 exclude with a reason. */
export function screeningKeyAction(key: string): ScreeningKeyAction | null {
  const k = key.toLowerCase();
  if (k === 'i') return { kind: 'decide', decision: 1 };
  if (k === 'e' || k === 'x') return { kind: 'decide', decision: -1 };
  if (k === 'm') return { kind: 'decide', decision: 2 };
  if (k === 'u') return { kind: 'undo' };
  if (/^[1-9]$/.test(k)) {
    const reason = SCREENING_REASONS[Number(k) - 1];
    return reason ? { kind: 'decide', decision: -1, reason } : null;
  }
  return null;
}

export interface ScreeningTally {
  /** Every record in the screening pool, decided or not. */
  records: number;
  included: number;
  excluded: number;
  maybe: number;
  unscreened: number;
  reasons: { reason: string; count: number }[];
  practice: boolean;
}

/** Counts decisions and exclusion reasons. Practice records (ids "scr-…") are flagged. */
export function summarizeScreening(pool: ScreeningDoc[]): ScreeningTally {
  const reasons = new Map<string, number>();
  let included = 0;
  let excluded = 0;
  let maybe = 0;
  for (const d of pool) {
    if (d.decision === 1) included++;
    else if (d.decision === 2) maybe++;
    else if (d.decision === -1) {
      excluded++;
      const r = (d.reason ?? '').trim();
      if (r) reasons.set(r, (reasons.get(r) ?? 0) + 1);
    }
  }
  return {
    records: pool.length,
    included,
    excluded,
    maybe,
    unscreened: pool.length - included - excluded - maybe,
    reasons: [...reasons.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([reason, count]) => ({ reason, count })),
    practice: pool.length > 0 && pool.every((d) => d.id.startsWith('scr-')),
  };
}

/**
 * Quotes a CSV cell. A cell starting with = + - @ (or a tab/CR) gets a leading apostrophe so
 * spreadsheets show it as text instead of running it as a formula.
 */
export function csvCell(s: string): string {
  // Plain numbers (including negative ones such as -0.71) are data, not formulas.
  const numeric = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s.trim());
  const safe = !numeric && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** CSV of every record with its decision and reason. */
export function screeningCsv(pool: ScreeningDoc[]): string {
  const q = csvCell;
  const label = (d: ScreeningDoc) => (d.decision === 1 ? 'include' : d.decision === -1 ? 'exclude' : d.decision === 2 ? 'maybe' : 'unscreened');
  return [
    'id,title,year,venue,score,decision,reason',
    ...pool.map((d) => [q(d.id), q(d.title), d.year ? d.year : '', q(d.venue), d.score.toFixed(4), label(d), q(d.reason ?? '')].join(',')),
  ].join('\n');
}
