// Library organisation settings and coloured tags.
//
// folio_library_model_prefs_v1: "Show items from subcollections", trash auto-empty days, "Display
// automatic tags", the optional weekly retraction check, and which collections are expanded.
// folio_tag_colors_v1: up to nine coloured tags (name, colour, position 1–9), synced with the
// other suite settings like Zotero's library-wide tag colours.

import { html, type SafeHtml } from './html_util';
import { asRecord, loadLocalJson, saveLocalJson } from './local_store';

export interface LibraryModelPrefs {
  showSubcollectionItems: boolean;
  /** Items and collections in the trash longer than this are removed; 0 = never. */
  trashAutoEmptyDays: number;
  showAutomaticTags: boolean;
  weeklyRetractionCheck: boolean;
  lastRetractionCheckMs: number;
  expandedCollections: string[];
  /** Whether the collections tree is open in the sidebar. */
  treeOpen: boolean;
}

const PREFS_KEY = 'folio_library_model_prefs_v1';

export function defaultLibraryModelPrefs(): LibraryModelPrefs {
  return { showSubcollectionItems: false, trashAutoEmptyDays: 30, showAutomaticTags: true, weeklyRetractionCheck: false, lastRetractionCheckMs: 0, expandedCollections: [], treeOpen: true };
}

export function normalizeLibraryModelPrefs(v: unknown): LibraryModelPrefs | null {
  const o = asRecord(v);
  if (!o) return null;
  const d = defaultLibraryModelPrefs();
  const days = Number(o.trashAutoEmptyDays);
  return {
    showSubcollectionItems: typeof o.showSubcollectionItems === 'boolean' ? o.showSubcollectionItems : d.showSubcollectionItems,
    trashAutoEmptyDays: Number.isFinite(days) && days >= 0 ? Math.min(3650, Math.round(days)) : d.trashAutoEmptyDays,
    showAutomaticTags: typeof o.showAutomaticTags === 'boolean' ? o.showAutomaticTags : d.showAutomaticTags,
    weeklyRetractionCheck: o.weeklyRetractionCheck === true,
    lastRetractionCheckMs: Number(o.lastRetractionCheckMs) || 0,
    expandedCollections: Array.isArray(o.expandedCollections) ? o.expandedCollections.filter((x): x is string => typeof x === 'string') : [],
    treeOpen: o.treeOpen !== false,
  };
}

export function loadLibraryModelPrefs(): LibraryModelPrefs {
  return loadLocalJson(PREFS_KEY, 'the library organisation settings', normalizeLibraryModelPrefs, defaultLibraryModelPrefs);
}

export function saveLibraryModelPrefs(p: LibraryModelPrefs): boolean {
  return saveLocalJson(PREFS_KEY, p, 'the library organisation settings');
}

export function updateLibraryModelPrefs(patch: Partial<LibraryModelPrefs>): LibraryModelPrefs {
  const next = { ...loadLibraryModelPrefs(), ...patch };
  saveLibraryModelPrefs(next);
  return next;
}

// ---------------------------------------------------------------------------------------------
// Coloured tags
// ---------------------------------------------------------------------------------------------

export const MAX_COLORED_TAGS = 9;

export const TAG_COLOR_PALETTE: { hex: string; label: string }[] = [
  { hex: '#d93025', label: 'Red' },
  { hex: '#e8710a', label: 'Orange' },
  { hex: '#f2c200', label: 'Yellow' },
  { hex: '#1e8e3e', label: 'Green' },
  { hex: '#12a4af', label: 'Teal' },
  { hex: '#1a73e8', label: 'Blue' },
  { hex: '#8430ce', label: 'Purple' },
  { hex: '#d01884', label: 'Magenta' },
  { hex: '#6d4c41', label: 'Brown' },
  { hex: '#5f6368', label: 'Gray' },
];

export interface ColoredTag {
  name: string;
  color: string;
}

const TAG_KEY = 'folio_tag_colors_v1';

/** Keeps valid entries, one per tag name, at most nine, in position order. */
export function normalizeColoredTags(v: unknown): ColoredTag[] | null {
  if (!Array.isArray(v)) return null;
  const out: ColoredTag[] = [];
  const seen = new Set<string>();
  for (const e of v) {
    const o = asRecord(e);
    if (!o || typeof o.name !== 'string' || typeof o.color !== 'string') continue;
    const name = o.name.trim();
    if (!name || seen.has(name.toLowerCase()) || !/^#[0-9a-f]{6}$/i.test(o.color)) continue;
    seen.add(name.toLowerCase());
    out.push({ name, color: o.color.toLowerCase() });
    if (out.length === MAX_COLORED_TAGS) break;
  }
  return out;
}

export function loadColoredTags(): ColoredTag[] {
  return loadLocalJson(TAG_KEY, 'the tag colours', normalizeColoredTags, () => []);
}

export function saveColoredTags(tags: ColoredTag[]): boolean {
  return saveLocalJson(TAG_KEY, normalizeColoredTags(tags) ?? [], 'the tag colours');
}

/**
 * Sets (or moves) a tag's colour at `position` (1–9). Returns the new list, or an error when all
 * nine positions are taken by other tags.
 */
export function assignTagColor(list: ColoredTag[], name: string, color: string, position: number): ColoredTag[] | { error: string } {
  const clean = name.trim();
  if (!clean) return { error: 'Choose a tag.' };
  const rest = list.filter((t) => t.name.toLowerCase() !== clean.toLowerCase());
  if (rest.length >= MAX_COLORED_TAGS) return { error: `Up to ${MAX_COLORED_TAGS} tags can have a colour. Remove one first.` };
  const at = Math.max(0, Math.min(rest.length, Math.round(position) - 1));
  rest.splice(at, 0, { name: clean, color: color.toLowerCase() });
  return rest;
}

export function removeTagColor(list: ColoredTag[], name: string): ColoredTag[] {
  return list.filter((t) => t.name.toLowerCase() !== name.trim().toLowerCase());
}

/** The coloured tags a record carries, in position order. */
export function coloredTagsOf(tags: string[], list: ColoredTag[]): ColoredTag[] {
  const have = new Set(tags.map((t) => t.toLowerCase()));
  return list.filter((t) => have.has(t.name.toLowerCase()));
}

const EMOJI_START = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator})/u;
const NOT_EMOJI = new Set(['©', '®', '™']);

/** Tags that are an emoji (or start with one); shown as the emoji in item rows. */
export function emojiTagsOf(tags: string[]): string[] {
  const out: string[] = [];
  for (const t of tags) {
    const s = t.trim();
    if (!s || NOT_EMOJI.has(s[0]) || !EMOJI_START.test(s)) continue;
    // The emoji itself: the first grapheme (keeps skin tones, ZWJ sequences and flags whole).
    const seg = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)][0]?.segment : s.slice(0, 2);
    if (seg && !out.includes(seg)) out.push(seg);
  }
  return out;
}

/**
 * Keys 1–9: toggles the coloured tag at that position on the given records. Adds it to all when
 * any lacks it, else removes it from all. Returns the tag and whether it was added.
 */
export function toggleColoredTagPlan(position: number, list: ColoredTag[], docsTags: string[][]): { tag: string; add: boolean } | null {
  const entry = list[position - 1];
  if (!entry || !docsTags.length) return null;
  const has = (tags: string[]) => tags.some((t) => t.toLowerCase() === entry.name.toLowerCase());
  return { tag: entry.name, add: !docsTags.every(has) };
}

/** Palette index of a colour (for the CSS class of its dot); unknown colours use gray. */
export function tagColorClass(hex: string): string {
  const i = TAG_COLOR_PALETTE.findIndex((c) => c.hex === hex.toLowerCase());
  return `lm-tc-${i < 0 ? 9 : i}`;
}

/** Coloured dots and emoji for a row's title cell. */
export function tagDecorHtml(tags: string[]): SafeHtml {
  const colored = coloredTagsOf(tags, loadColoredTags());
  const emoji = emojiTagsOf(tags);
  if (!colored.length && !emoji.length) return html``;
  return html`<span class="lm-decor">${colored.map((t) => html`<span class="lm-dot ${tagColorClass(t.color)}" title="${t.name}" role="img" aria-label="Tag ${t.name}"></span>`)}${emoji.map((e) => html`<span class="lm-emoji" role="img" aria-label="Tag ${e}">${e}</span>`)}</span>`;
}

