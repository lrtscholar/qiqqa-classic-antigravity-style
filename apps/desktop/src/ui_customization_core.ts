// v1.1.0 workspace customization state (pure, unit-tested): toolbar disclosure mode, pinned tools,
// hidden suites, keymap preset + overrides, and saved named split layouts.

import { sanitizeKeymapOverrides, type KeymapOverrides, type KeymapPresetId } from './keymap_core';

export type ToolbarMode = 'streamlined' | 'standard' | 'expert';

export const TOOLBAR_MODES: { id: ToolbarMode; label: string; description: string }[] = [
  {
    id: 'streamlined',
    label: 'Streamlined',
    description: 'Core buttons only; everything else sits under “More”. Best for 13" laptops and first-week users.',
  },
  {
    id: 'standard',
    label: 'Standard',
    description: 'Every Classic Qiqqa button in one row; buttons that do not fit move under “More” instead of wrapping.',
  },
  {
    id: 'expert',
    label: 'Full Expert Ribbon',
    description: 'Every button always visible; toolbars wrap onto extra rows on narrow screens.',
  },
];

/** How many leading toolbar buttons Streamlined mode keeps visible. */
export const STREAMLINED_VISIBLE_BUTTONS = 6;

export interface SuiteToggle {
  id: string;
  label: string;
  /** Command-palette action ids that belong to the suite. */
  paletteIds: string[];
  /** Toolbar / launcher element ids hidden with the suite. */
  elementIds: string[];
}

/** Suites a user may hide. Home, Library, Reader and Configuration are never hideable. */
export const HIDEABLE_SUITES: SuiteToggle[] = [
  { id: 'shelf3d', label: '3D Shelf & Citation Galaxy', paletteIds: ['suite:shelf3d', 'suite:citation-galaxy'], elementIds: ['sp-btn-shelf3d', 'sp-ext-shelf3d'] },
  { id: 'cpu_ai', label: 'CPU Semantic AI Lab', paletteIds: ['suite:cpu-ai'], elementIds: ['sp-btn-cpu-ai', 'sp-ext-cpu-ai'] },
  { id: 'obsidian', label: 'Obsidian Vault & Dataview', paletteIds: ['suite:obsidian'], elementIds: ['sp-ext-obsidian'] },
  { id: 'notion', label: 'Notion research databases', paletteIds: ['suite:notion'], elementIds: ['sp-ext-notion'] },
  { id: 'anki', label: 'Anki & FSRS-6 Studio', paletteIds: ['suite:anki'], elementIds: ['sp-ext-anki'] },
  { id: 'office', label: 'Writer Pro / Calc / Slides', paletteIds: ['suite:writer-pro', 'suite:calc-stats', 'suite:slides-poster'], elementIds: ['sp-ext-writer-pro'] },
  { id: 'prisma', label: 'PRISMA & meta-analysis lab', paletteIds: ['suite:prisma-stats'], elementIds: ['sp-ext-prisma'] },
  { id: 'journals', label: 'ABDC / Nature / Science pool', paletteIds: ['power:journals'], elementIds: ['sp-btn-journals', 'sp-ext-journals'] },
  { id: 'matrix', label: 'Synthesis Matrix', paletteIds: ['power:matrix'], elementIds: ['sp-btn-matrix', 'sp-ext-matrix'] },
  { id: 'discourse', label: 'Discourse QCE ledger', paletteIds: ['power:discourse'], elementIds: ['sp-ext-discourse'] },
  { id: 'ink', label: 'Stylus ink notebooks', paletteIds: ['nav:ink'], elementIds: ['sp-ext-ink'] },
  { id: 'quick_office', label: 'Quick Word & Sheet panes', paletteIds: ['nav:word', 'nav:sheet'], elementIds: ['sp-ext-word', 'sp-ext-sheet'] },
];

export const DEFAULT_PINNED_ACTION_IDS = ['v11:submission-desk', 'v11:unified-vault'];

export interface UiCustomization {
  version: 1;
  toolbarMode: ToolbarMode;
  pinnedActionIds: string[];
  hiddenSuiteIds: string[];
  keymapPreset: KeymapPresetId;
  keymapOverrides: KeymapOverrides;
  /** Show small text labels under pinned tool icons. */
  pinnedShowLabels: boolean;
}

export function createDefaultUiCustomization(viewportWidth = 1920): UiCustomization {
  return {
    version: 1,
    // Small laptops start Streamlined; wide desks keep the full Classic row.
    toolbarMode: viewportWidth <= 1400 ? 'streamlined' : 'standard',
    pinnedActionIds: [...DEFAULT_PINNED_ACTION_IDS],
    hiddenSuiteIds: [],
    keymapPreset: 'classic',
    keymapOverrides: {},
    pinnedShowLabels: true,
  };
}

export function normalizeUiCustomization(raw: unknown, viewportWidth = 1920): UiCustomization {
  const def = createDefaultUiCustomization(viewportWidth);
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Partial<UiCustomization>;
  const modes: ToolbarMode[] = ['streamlined', 'standard', 'expert'];
  const presets: KeymapPresetId[] = ['classic', 'vim', 'obsidian', 'zotero'];
  return {
    version: 1,
    toolbarMode: modes.includes(r.toolbarMode as ToolbarMode) ? (r.toolbarMode as ToolbarMode) : def.toolbarMode,
    pinnedActionIds: Array.isArray(r.pinnedActionIds)
      ? Array.from(new Set(r.pinnedActionIds.filter((x): x is string => typeof x === 'string'))).slice(0, 12)
      : def.pinnedActionIds,
    hiddenSuiteIds: Array.isArray(r.hiddenSuiteIds)
      ? r.hiddenSuiteIds.filter((x): x is string => HIDEABLE_SUITES.some((s) => s.id === x))
      : [],
    keymapPreset: presets.includes(r.keymapPreset as KeymapPresetId) ? (r.keymapPreset as KeymapPresetId) : 'classic',
    keymapOverrides: sanitizeKeymapOverrides(r.keymapOverrides),
    pinnedShowLabels: r.pinnedShowLabels !== false,
  };
}

export function nextToolbarMode(m: ToolbarMode): ToolbarMode {
  return m === 'streamlined' ? 'standard' : m === 'standard' ? 'expert' : 'streamlined';
}

export function hiddenPaletteIds(c: Pick<UiCustomization, 'hiddenSuiteIds'>): Set<string> {
  const out = new Set<string>();
  for (const s of HIDEABLE_SUITES) {
    if (c.hiddenSuiteIds.includes(s.id)) s.paletteIds.forEach((id) => out.add(id));
  }
  return out;
}

export function hiddenElementSelector(c: Pick<UiCustomization, 'hiddenSuiteIds'>): string {
  const ids: string[] = [];
  for (const s of HIDEABLE_SUITES) {
    if (c.hiddenSuiteIds.includes(s.id)) ids.push(...s.elementIds);
  }
  return ids.map((id) => `#${id}`).join(', ');
}

export function togglePinned(c: UiCustomization, actionId: string): UiCustomization {
  const has = c.pinnedActionIds.includes(actionId);
  return {
    ...c,
    pinnedActionIds: has ? c.pinnedActionIds.filter((x) => x !== actionId) : [...c.pinnedActionIds, actionId].slice(0, 12),
  };
}

export function movePinned(c: UiCustomization, actionId: string, delta: -1 | 1): UiCustomization {
  const list = [...c.pinnedActionIds];
  const i = list.indexOf(actionId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return c;
  [list[i], list[j]] = [list[j], list[i]];
  return { ...c, pinnedActionIds: list };
}

// ---------------------------------------------------------------------------
// Saved named split layouts
// ---------------------------------------------------------------------------

export type LayoutLocation = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface LayoutTabLike {
  id: string;
  kind: string;
  title: string;
  iconName: string;
  canClose: boolean;
  location: LayoutLocation;
  libraryId?: string;
  docId?: string;
  badge?: string;
  tintColor?: string;
}

export interface LayoutStateLike {
  tabs: LayoutTabLike[];
  activeTabByGroup: Record<LayoutLocation, string>;
  focusedGroup: LayoutLocation;
  topSplitRatio: number;
  bottomSplitRatio: number;
  rowSplitRatio: number;
}

export interface NamedLayout {
  name: string;
  savedAt: number;
  layout: LayoutStateLike;
}

export function snapshotLayout(name: string, layout: LayoutStateLike, nowMs = Date.now()): NamedLayout {
  return { name: name.trim().slice(0, 60) || 'Untitled layout', savedAt: nowMs, layout: JSON.parse(JSON.stringify(layout)) };
}

const clampRatio = (v: number, lo: number, hi: number, d: number) =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

/**
 * Makes a saved layout safe to apply: drops reader tabs whose papers no longer exist, keeps the
 * non-closable Home tab, clamps splitter ratios and repairs active-tab pointers.
 */
export function sanitizeNamedLayout(layout: LayoutStateLike, knownDocIds: Set<string>): LayoutStateLike {
  const locs: LayoutLocation[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
  const tabs = (Array.isArray(layout.tabs) ? layout.tabs : []).filter(
    (t) =>
      !!t &&
      typeof t === 'object' &&
      typeof t.id === 'string' &&
      typeof t.kind === 'string' &&
      locs.includes(t.location) &&
      (!t.docId || (typeof t.docId === 'string' && knownDocIds.has(t.docId)))
  );
  if (!tabs.some((t) => t.kind === 'start')) {
    tabs.unshift({ id: 'start', kind: 'start', title: 'Home (F1)', iconName: 'home', canClose: false, location: 'top-left' });
  }
  const active = { ...layout.activeTabByGroup } as Record<LayoutLocation, string>;
  for (const loc of locs) {
    const group = tabs.filter((t) => t.location === loc);
    if (!group.some((t) => t.id === active[loc])) active[loc] = group.length ? group[group.length - 1].id : '';
  }
  const focused = active[layout.focusedGroup] ? layout.focusedGroup : locs.find((l) => active[l]) ?? 'top-left';
  return {
    tabs,
    activeTabByGroup: active,
    focusedGroup: focused,
    topSplitRatio: clampRatio(layout.topSplitRatio, 0.18, 0.82, 0.52),
    bottomSplitRatio: clampRatio(layout.bottomSplitRatio, 0.18, 0.82, 0.5),
    rowSplitRatio: clampRatio(layout.rowSplitRatio, 0.2, 0.8, 0.56),
  };
}

/** Saved layouts from disk: entries without a name or a layout with a tab list are dropped. */
export function sanitizeNamedLayouts(raw: unknown): NamedLayout[] | null {
  if (!Array.isArray(raw)) return null;
  return raw
    .filter(
      (l): l is NamedLayout =>
        !!l && typeof l === 'object' && typeof l.name === 'string' && !!l.layout && typeof l.layout === 'object' && Array.isArray(l.layout.tabs)
    )
    .map((l) => (typeof l.savedAt === 'number' && Number.isFinite(l.savedAt) ? l : { ...l, savedAt: 0 }));
}

export function upsertNamedLayout(list: NamedLayout[], entry: NamedLayout, max = 12): NamedLayout[] {
  const rest = list.filter((l) => l.name.toLowerCase() !== entry.name.toLowerCase());
  return [entry, ...rest].slice(0, max);
}
