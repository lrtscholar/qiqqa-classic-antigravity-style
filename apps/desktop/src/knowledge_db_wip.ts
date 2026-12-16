// Kanban work-in-progress limits (Kanban method / Jira column constraints): a column with a limit
// refuses a card that would take it past the limit. Pure, so it is unit-tested.
import type { DbRowRecord, ResearchDatabase } from './knowledge_types';

export function wipLimitFor(db: ResearchDatabase, groupPropId: string, column: string): number | undefined {
  const n = db.wipLimits?.[groupPropId]?.[column];
  return typeof n === 'number' && n > 0 ? n : undefined;
}

/** Cards in a column across the whole database (filters do not hide work in progress). */
export function wipCount(db: ResearchDatabase, groupPropId: string, column: string, exceptRowId?: string): number {
  return db.rows.filter((r) => r.id !== exceptRowId && String(r.cells[groupPropId] ?? '') === column).length;
}

/** Whether adding `rowId` (or a new card when omitted) to `column` would break its limit. */
export function wipBlocks(
  db: ResearchDatabase,
  groupPropId: string,
  column: string,
  rowId?: string
): { blocked: boolean; limit?: number; count: number } {
  const limit = wipLimitFor(db, groupPropId, column);
  const row = rowId ? db.rows.find((r) => r.id === rowId) : undefined;
  if (row && String(row.cells[groupPropId] ?? '') === column) return { blocked: false, limit, count: wipCount(db, groupPropId, column) };
  const count = wipCount(db, groupPropId, column, rowId);
  return { blocked: limit !== undefined && count >= limit, limit, count };
}

/** Sets (or with null/0 clears) a column's limit. */
export function setWipLimit(db: ResearchDatabase, groupPropId: string, column: string, limit: number | null): void {
  const all = (db.wipLimits ??= {});
  const forProp = (all[groupPropId] ??= {});
  if (limit && limit > 0) forProp[column] = Math.floor(limit);
  else delete forProp[column];
}

export function wipBlockedMessage(column: string, limit: number): string {
  return `"${column}" is at its limit of ${limit} card${limit === 1 ? '' : 's'}. Finish or move a card out first, or raise the limit with ⚙.`;
}

/** All configured limits apply, even in a different view or group. */
export function blockedInsert(db: ResearchDatabase, row: DbRowRecord): string | undefined {
  for (const property of Object.keys(db.wipLimits ?? {})) {
    const column = String(row.cells[property] ?? '');
    const limit = wipBlocks(db, property, column);
    if (limit.blocked && limit.limit !== undefined) return wipBlockedMessage(column, limit.limit);
  }
}

/** Check the proposed final counts for a batch. Changing an unrelated field
 * or reducing a limit below today's count must remain possible. */
export function blockedMoves(before: ResearchDatabase, after: ResearchDatabase): string | undefined {
  if (!after.wipLimits) return;
  const prior = new Map(before.rows.map((row) => [row.id, row]));
  for (const [property, columns] of Object.entries(after.wipLimits)) {
    for (const [column, limit] of Object.entries(columns)) {
      const inside = (row: DbRowRecord) => String(row.cells[property] ?? '') === column;
      if (limit <= 0 || wipCount(after, property, column) <= limit) continue;
      if (after.rows.some((row) => {
        const original = prior.get(row.id);
        return inside(row) && (!original || !inside(original));
      })) return wipBlockedMessage(column, limit);
    }
  }
}
