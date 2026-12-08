// Applies a new copy of a Notion database onto the live one in place (pure, unit-tested). Open
// views (the side-peek drawer, Kanban cards) hold references to the live database and row objects
// captured at render; replacing those objects would leave their edits on orphans that are never
// saved. Rows are matched by id; removed keys are deleted, not left behind.

function replaceContents(target: Record<string, unknown>, next: Record<string, unknown>, skip: Set<string>): void {
  for (const k of Object.keys(target)) if (!skip.has(k) && !(k in next)) delete target[k];
  for (const [k, v] of Object.entries(next)) if (!skip.has(k)) target[k] = v;
}

export function mergeDatabaseInPlace<R extends { id: string }, D extends { rows: R[] }>(live: D, next: D): void {
  replaceContents(live as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>, new Set(['rows']));
  const byId = new Map(live.rows.map((r) => [r.id, r]));
  const rows = next.rows.map((nr) => {
    const existing = byId.get(nr.id);
    if (!existing) return nr;
    replaceContents(existing as unknown as Record<string, unknown>, nr as unknown as Record<string, unknown>, new Set());
    return existing;
  });
  live.rows.splice(0, live.rows.length, ...rows);
}
