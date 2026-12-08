// Named Split Studio layouts and linked page navigation (pure, unit-tested).
import { loadLocalJson, saveLocalJson } from './local_store';
import type { SplitLayoutPreset, SplitPaneConfig, SplitWorkspaceState } from './split_workspace_state';

export interface NamedSplitLayout {
  name: string;
  savedAt: string;
  preset: SplitLayoutPreset;
  splitX: number;
  splitYLeft: number;
  splitYRight: number;
  panes: SplitPaneConfig[];
}

export const SPLIT_LAYOUTS_KEY = 'folio_split_layouts_v1';
export const MAX_SPLIT_LAYOUTS = 24;
const PRESETS: SplitLayoutPreset[] = ['single', 'split-v', 'split-h', 'triple', 'quarters'];

function clampPct(n: unknown): number {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(82, Math.max(18, v)) : 50;
}

/** Snapshot of the current workspace under `name` (trimmed, at most 60 characters). */
export function snapshotLayout(ws: SplitWorkspaceState, name: string, now = new Date()): NamedSplitLayout {
  return {
    name: name.trim().slice(0, 60),
    savedAt: now.toISOString(),
    preset: ws.preset,
    splitX: ws.splitX,
    splitYLeft: ws.splitYLeft,
    splitYRight: ws.splitYRight,
    panes: ws.panes.map((p) => ({ ...p })),
  };
}

/** Adds or replaces (same name, any case) a layout; newest first, capped at MAX_SPLIT_LAYOUTS. */
export function upsertLayout(list: NamedSplitLayout[], layout: NamedSplitLayout): NamedSplitLayout[] {
  if (!layout.name) return list;
  const rest = list.filter((l) => l.name.toLowerCase() !== layout.name.toLowerCase());
  return [layout, ...rest].slice(0, MAX_SPLIT_LAYOUTS);
}

export function removeLayout(list: NamedSplitLayout[], name: string): NamedSplitLayout[] {
  return list.filter((l) => l.name.toLowerCase() !== name.toLowerCase());
}

/** Validates stored data; returns null when it is not a layout list. */
export function validateLayouts(raw: unknown): NamedSplitLayout[] | null {
  if (!Array.isArray(raw)) return null;
  const out: NamedSplitLayout[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') return null;
    const o = r as Record<string, unknown>;
    if (typeof o.name !== 'string' || !PRESETS.includes(o.preset as SplitLayoutPreset) || !Array.isArray(o.panes)) return null;
    out.push({
      name: o.name.slice(0, 60),
      savedAt: typeof o.savedAt === 'string' ? o.savedAt : '',
      preset: o.preset as SplitLayoutPreset,
      splitX: clampPct(o.splitX),
      splitYLeft: clampPct(o.splitYLeft),
      splitYRight: clampPct(o.splitYRight),
      panes: (o.panes as SplitPaneConfig[]).filter((p) => p && typeof p === 'object' && typeof p.kind === 'string'),
    });
  }
  return out;
}

/**
 * Applies a saved layout to `ws` in place. Panes that point at a paper, note or notebook that no
 * longer exists keep the current pane's record, so a layout never opens something missing.
 * Returns how many pane references were replaced.
 */
export function applyLayout(
  ws: SplitWorkspaceState,
  layout: NamedSplitLayout,
  exists: { doc: (id: string) => boolean; note: (id: string) => boolean; notebook: (id: string) => boolean }
): number {
  let replaced = 0;
  ws.preset = layout.preset;
  ws.splitX = layout.splitX;
  ws.splitYLeft = layout.splitYLeft;
  ws.splitYRight = layout.splitYRight;
  layout.panes.forEach((saved, i) => {
    const cur = ws.panes[i];
    if (!cur) return;
    const next = { ...cur, ...saved, id: cur.id };
    if (saved.docId && !exists.doc(saved.docId)) {
      next.docId = cur.docId;
      next.page = cur.page;
      replaced++;
    }
    if (saved.noteId && !exists.note(saved.noteId)) {
      next.noteId = cur.noteId;
      replaced++;
    }
    if (saved.notebookId && !exists.notebook(saved.notebookId)) {
      next.notebookId = cur.notebookId;
      replaced++;
    }
    ws.panes[i] = next;
  });
  return replaced;
}

/**
 * Linked navigation: when exactly one visible document pane moved by N pages since `lastPages`,
 * moves the other visible document panes by N too (clamped to 1..pageCount). Returns the panes
 * that moved.
 */
export function propagatePageDelta(
  panes: SplitPaneConfig[],
  lastPages: Record<string, number>,
  pageCount: (docId: string) => number
): string[] {
  const docPanes = panes.filter((p) => p.kind === 'doc');
  const changed = docPanes.filter((p) => lastPages[p.id] !== undefined && lastPages[p.id] !== p.page);
  if (changed.length !== 1) return [];
  const delta = changed[0].page - lastPages[changed[0].id];
  const moved: string[] = [];
  for (const p of docPanes) {
    if (p.id === changed[0].id) continue;
    const next = Math.max(1, Math.min(Math.max(1, pageCount(p.docId)), p.page + delta));
    if (next !== p.page) {
      p.page = next;
      moved.push(p.id);
    }
  }
  return moved;
}

export function loadSplitLayouts(storage?: Parameters<typeof loadLocalJson>[4]): NamedSplitLayout[] {
  return loadLocalJson(SPLIT_LAYOUTS_KEY, 'saved Split Studio layouts', validateLayouts, () => [], storage);
}

export function saveSplitLayouts(list: NamedSplitLayout[], storage?: Parameters<typeof saveLocalJson>[3]): boolean {
  return saveLocalJson(SPLIT_LAYOUTS_KEY, list, 'saved Split Studio layouts', storage);
}
