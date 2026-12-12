// This matrix describes how a researcher has classified passages in this project.
// It deliberately has no score, vote, effect estimate or inference about study quality.
import { groupEvidence, STANCES, type Evidence, type Stance } from './research_project';

export interface ClaimRow {
  claim: string;
  entries: Evidence[];
  byPaper: Map<string, Evidence[]>;
  hasSupport: boolean;
  hasChallenge: boolean;
  needsCheck: boolean;
}
export type MapLens = 'all' | 'single' | 'opposing' | 'unverified' | 'noChallenge';
export interface MapCell {
  kind: Stance | 'mixed' | 'empty';
  label: string;
  checked: number;
  total: number;
  short: string;
}

export function evidenceMap(entries: Evidence[], projectIds: string[]) {
  const paperIds = new Set<string>();
  const sourceTitles = new Map<string, string>();
  const rows: ClaimRow[] = [];
  const groups = groupEvidence(entries);
  for (const [claim, items] of groups) {
    if (!claim) continue;
    const byPaper = new Map<string, Evidence[]>();
    for (const item of items) {
      paperIds.add(item.docId);
      if (!sourceTitles.has(item.docId)) sourceTitles.set(item.docId, item.title);
      const cell = byPaper.get(item.docId) ?? [];
      cell.push(item);
      byPaper.set(item.docId, cell);
    }
    rows.push({
      claim, entries: items, byPaper,
      hasSupport: items.some((item) => item.stance === 'supports'),
      hasChallenge: items.some((item) => item.stance === 'challenges'),
      needsCheck: items.some((item) => !item.checked),
    });
  }
  for (const id of projectIds) paperIds.add(id);
  return { rows, paperIds: [...paperIds], sourceTitles, unassigned: groups.get('') ?? [] };
}

export function rowMatches(row: ClaimRow, lens: MapLens): boolean {
  switch (lens) {
    case 'all': return true;
    case 'single': return row.byPaper.size === 1;
    case 'opposing': return row.hasSupport && row.hasChallenge;
    case 'unverified': return row.needsCheck;
    case 'noChallenge': return !row.hasChallenge;
  }
}

export function mapCell(entries: Evidence[]): MapCell {
  const counts = new Map<Stance, number>();
  let checked = 0;
  for (const entry of entries) {
    counts.set(entry.stance, (counts.get(entry.stance) ?? 0) + 1);
    if (entry.checked) checked++;
  }
  const first = entries[0]?.stance;
  const total = entries.length;
  const kind = !total ? 'empty' : counts.size > 1 ? 'mixed' : first;
  const short = { supports: '+', challenges: '−', context: 'C', method: 'M', mixed: '≡', empty: '' }[kind];
  const label = total ? [...counts].map(([role, n]) => `${STANCES[role]} ${n}`).join(', ') + `. ${checked} of ${total} checked` : 'No entries';
  return { kind, label, checked, total, short };
}

export function mapQuestion(row: ClaimRow): string {
  if (row.hasSupport && row.hasChallenge) {
    return row.byPaper.size === 1
      ? 'Which other source could test these competing interpretations?'
      : 'Could differences in methods, samples or settings explain the disagreement?';
  }
  if (row.byPaper.size === 1) return 'Which independent source could test this claim?';
  if (row.hasSupport) return 'What result would challenge this explanation?';
  if (row.hasChallenge) return 'Under what conditions might this claim still hold?';
  return 'What finding would help distinguish between the possible explanations?';
}

export function safeSpreadsheetText(value: string) {
  return /^[\s\uFEFF]*[=+\-@]/.test(value) ? `'${value}` : value;
}

/** A typed cell includes both the role breakdown and source-check counts. */
export function matrixRows(rows: ClaimRow[], paperIds: string[], name: (id: string) => string): string[][] {
  return [
    ['Claim', 'Distinct sources', ...paperIds.map((id, i) => `${i + 1}. ${name(id)}`)],
    ...rows.map((row) => [
      safeSpreadsheetText(row.claim), String(row.byPaper.size),
      ...paperIds.map((id) => mapCell(row.byPaper.get(id) ?? []).label),
    ]),
  ];
}
