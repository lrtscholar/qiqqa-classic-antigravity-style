// Compute changes between two immutable snapshots from one visible editor and
// apply them to the newest locked suite. An unrelated insert must survive even
// when both edits touched the same list. A conflicting field is never guessed.
import type { PersistedKnowledgeSuitesState } from './knowledge_types';

type FieldMap = Record<string, unknown>;
const conflict = Symbol('concurrent knowledge edit');

function record(value: unknown): value is FieldMap {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => equal(item, b[index]));
  }
  if (!record(a) || !record(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((key) => Object.hasOwn(b, key) && equal(a[key], b[key]));
}

function byId(items: unknown[]): Map<string, FieldMap> | undefined {
  const map = new Map<string, FieldMap>();
  for (const item of items) {
    if (!record(item) || typeof item.id !== 'string' || !item.id || map.has(item.id)) return;
    map.set(item.id, item);
  }
  return map;
}

// Use the order the user edited. Include concurrent inserts beside their
// surviving neighbours. Refuse incompatible simultaneous reorderings.
function reconcileList(before: unknown[], after: unknown[], current: unknown[]): unknown[] | typeof conflict {
  const base = byId(before);
  const edit = byId(after);
  const saved = byId(current);
  if (!base || !edit || !saved) return conflict;
  const merged = new Map<string, unknown>();
  for (const id of new Set([...base.keys(), ...edit.keys(), ...saved.keys()])) {
    const item = reconcile(base.get(id), edit.get(id), saved.get(id));
    if (item === conflict) return conflict;
    if (item !== undefined) merged.set(id, item);
  }
  const common = (map: Map<string, FieldMap>) => [...map.keys()]
    .filter((id) => base.has(id) && edit.has(id) && saved.has(id));
  const original = common(base);
  const desired = common(edit);
  const latest = common(saved);
  const reordered = !equal(desired, original);
  if (reordered && !equal(latest, original) && !equal(desired, latest)) return conflict;
  const primary = reordered ? edit : saved;
  const secondary = reordered ? saved : edit;
  const ahead = new Map<string | undefined, string[]>();
  let next: string | undefined;
  for (const id of [...secondary.keys()].reverse()) {
    if (!merged.has(id)) continue;
    if (primary.has(id)) next = id;
    else {
      const extra = ahead.get(next) ?? [];
      extra.push(id);
      ahead.set(next, extra);
    }
  }
  const ordered: unknown[] = [];
  const include = (id?: string) => {
    for (const key of (ahead.get(id) ?? []).reverse()) ordered.push(merged.get(key));
  };
  for (const id of primary.keys()) {
    if (!merged.has(id)) continue;
    include(id);
    ordered.push(merged.get(id));
  }
  include();
  return ordered;
}

function reconcile(before: unknown, after: unknown, current: unknown): unknown {
  if (equal(before, after) || equal(after, current)) return current;
  if (equal(before, current)) return after;
  if (Array.isArray(before) && Array.isArray(after) && Array.isArray(current)) {
    return reconcileList(before, after, current);
  }
  if (!record(before) || !record(after) || !record(current)) return conflict;
  const merged: FieldMap = { ...current };
  const own = (obj: FieldMap, key: string) => Object.hasOwn(obj, key) ? obj[key] : undefined;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const value = reconcile(own(before, key), own(after, key), own(current, key));
    if (value === conflict) return conflict;
    if (value === undefined) delete merged[key];
    else Object.defineProperty(merged, key, { value, writable: true, enumerable: true, configurable: true });
  }
  return merged;
}

/** Editors for one record use the same comparison as a whole suite view. */
export function mergeDisplayedEdit<T extends object>(before: T, after: T, current: T): T | null {
  const merged = reconcile(before, after, current);
  return merged === conflict ? null : merged as T;
}

/** Inputs are JSON snapshots. Revisions always come from the locked copy. */
export function applyKnowledgeChanges(
  before: PersistedKnowledgeSuitesState, after: PersistedKnowledgeSuitesState,
  current: PersistedKnowledgeSuitesState,
): boolean {
  const changes = mergeDisplayedEdit(before, after, current);
  if (!changes) return false;
  const { knowledgeRevision, knowledgeReceipt } = current;
  Object.assign(current, changes, { knowledgeRevision, knowledgeReceipt });
  return true;
}
