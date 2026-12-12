// State and pure helpers for the optional "Zotero-familiar" library layout (off by default):
// which layout is on, item pane sections that are collapsed, items whose child rows are open,
// the secondary sort, the tag selector's model, child rows (attachment, annotations, notes) and
// the notes linked to a paper. Saved per install in folio_library_layout_v1.

import type { DocRecord } from './bridge';
import type { IconName } from './icons';
import { creatorsOf, formatItemDate, itemDateSortKey, itemOf, naturalCompare } from './csl_item';
import { asRecord, loadLocalJson, readLocal, saveLocalJson } from './local_store';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { inNoteLibrary } from './note_sources';

export type LibraryLayoutId = 'folio' | 'zotero';

export const LIBRARY_LAYOUTS: { id: LibraryLayoutId; label: string; description: string }[] = [
  { id: 'folio', label: 'Folio (default)', description: 'Filter explorer, cards or table, and the properties panel.' },
  { id: 'zotero', label: 'Zotero-familiar', description: 'Collections and tags on the left, items with child rows in the middle, the item pane on the right.' },
];

export type ZoteroSortField = 'title' | 'author' | 'date' | 'added' | 'modified' | 'itemtype' | 'venue';

export const ZOTERO_SORT_FIELDS: { id: ZoteroSortField; label: string }[] = [
  { id: 'title', label: 'Title' },
  { id: 'author', label: 'Creator' },
  { id: 'date', label: 'Date' },
  { id: 'added', label: 'Date added' },
  { id: 'modified', label: 'Date modified' },
  { id: 'itemtype', label: 'Item type' },
  { id: 'venue', label: 'Publication' },
];

export type ItemPaneSectionId = 'info' | 'abstract' | 'attachments' | 'notes' | 'libraries' | 'tags' | 'related';

export const ITEM_PANE_SECTIONS: { id: ItemPaneSectionId; label: string; icon: IconName }[] = [
  { id: 'info', label: 'Info', icon: 'info' },
  { id: 'abstract', label: 'Abstract', icon: 'report' },
  { id: 'attachments', label: 'Attachments', icon: 'paperclip' },
  { id: 'notes', label: 'Notes', icon: 'notes' },
  { id: 'libraries', label: 'Libraries and Collections', icon: 'folder' },
  { id: 'tags', label: 'Tags', icon: 'tag' },
  { id: 'related', label: 'Related', icon: 'related' },
];

export interface ZoteroLayoutPrefs {
  layout: LibraryLayoutId;
  collapsedSections: ItemPaneSectionId[];
  /** Items whose child rows are shown. */
  expanded: string[];
  secondarySort: ZoteroSortField | '';
}

const KEY = 'folio_library_layout_v1';
const SECTION_IDS = new Set<string>(ITEM_PANE_SECTIONS.map((s) => s.id));
const SORT_IDS = new Set<string>(ZOTERO_SORT_FIELDS.map((s) => s.id));
const MAX_EXPANDED = 500;

export function defaultZoteroLayoutPrefs(): ZoteroLayoutPrefs {
  return { layout: 'folio', collapsedSections: [], expanded: [], secondarySort: '' };
}

export function normalizeZoteroLayoutPrefs(v: unknown): ZoteroLayoutPrefs | null {
  const o = asRecord(v);
  if (!o) return null;
  const strings = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
  return {
    layout: o.layout === 'zotero' ? 'zotero' : 'folio',
    collapsedSections: Array.from(new Set(strings(o.collapsedSections).filter((s) => SECTION_IDS.has(s)))) as ItemPaneSectionId[],
    expanded: Array.from(new Set(strings(o.expanded))).slice(-MAX_EXPANDED),
    secondarySort: typeof o.secondarySort === 'string' && SORT_IDS.has(o.secondarySort) ? (o.secondarySort as ZoteroSortField) : '',
  };
}

export function loadZoteroLayoutPrefs(): ZoteroLayoutPrefs {
  return loadLocalJson(KEY, 'the library layout', normalizeZoteroLayoutPrefs, defaultZoteroLayoutPrefs);
}

export function saveZoteroLayoutPrefs(p: ZoteroLayoutPrefs): boolean {
  return saveLocalJson(KEY, p, 'the library layout');
}

export function updateZoteroLayoutPrefs(patch: Partial<ZoteroLayoutPrefs>): ZoteroLayoutPrefs {
  const next = normalizeZoteroLayoutPrefs({ ...loadZoteroLayoutPrefs(), ...patch }) ?? defaultZoteroLayoutPrefs();
  saveZoteroLayoutPrefs(next);
  return next;
}

export function isZoteroLayout(): boolean {
  return loadZoteroLayoutPrefs().layout === 'zotero';
}

/** Opens or closes an item's child rows. */
export function toggleExpanded(p: ZoteroLayoutPrefs, docId: string, open?: boolean): ZoteroLayoutPrefs {
  const has = p.expanded.includes(docId);
  const want = open ?? !has;
  if (want === has) return p;
  return { ...p, expanded: want ? [...p.expanded, docId].slice(-MAX_EXPANDED) : p.expanded.filter((id) => id !== docId) };
}

export function toggleSection(p: ZoteroLayoutPrefs, id: ItemPaneSectionId, open?: boolean): ZoteroLayoutPrefs {
  const collapsed = p.collapsedSections.includes(id);
  const wantOpen = open ?? collapsed;
  if (wantOpen === !collapsed) return p;
  return { ...p, collapsedSections: wantOpen ? p.collapsedSections.filter((s) => s !== id) : [...p.collapsedSections, id] };
}

/** The treegrid has one selection, unlike Classic's separate checkboxes. */
export interface TreeSelection {
  libraryId: string;
  scope: string;
  ids: string[];
  current: string | null;
  anchor: string | null;
}

export type TreeGesture = 'only' | 'toggle' | 'range' | 'addRange' | 'all';

export function reconcileTreeSelection(
  visible: string[], preferred: string, libraryId: string, scope: string, previous?: TreeSelection,
): TreeSelection {
  if (!previous || previous.libraryId !== libraryId || previous.scope !== scope) {
    const current = visible.includes(preferred) ? preferred : visible[0] ?? null;
    return { libraryId, scope, ids: current ? [current] : [], current, anchor: current };
  }
  const keep = new Set(previous.ids);
  const ids = visible.filter((id) => keep.has(id));
  const current = previous.current && ids.includes(previous.current) ? previous.current : ids[0] ?? null;
  const anchor = previous.anchor && ids.includes(previous.anchor) ? previous.anchor : current;
  return { libraryId, scope, ids, current, anchor };
}

/** Keep the range origin fixed while Shift moves its other end. New
 * selections replace the previous range unless Ctrl/Cmd is also held. */
export function selectTreeRows(visible: string[], before: TreeSelection, id: string, gesture: TreeGesture): TreeSelection {
  if (!visible.includes(id)) return before;
  if (gesture === 'only') return { ...before, ids: [id], current: id, anchor: id };
  if (gesture === 'all') return { ...before, ids: [...visible], current: id, anchor: before.anchor ?? id };
  const picked = new Set(gesture === 'range' ? [] : before.ids);
  if (gesture === 'toggle') {
    if (picked.has(id)) picked.delete(id);
    else picked.add(id);
    const ids = visible.filter((key) => picked.has(key));
    const current = picked.has(id) ? id : before.current && picked.has(before.current) ? before.current : ids[0] ?? null;
    return { ...before, ids, current, anchor: current };
  }
  const anchor = before.anchor && visible.includes(before.anchor) ? before.anchor : id;
  const a = visible.indexOf(anchor);
  const b = visible.indexOf(id);
  for (let i = Math.min(a, b); i <= Math.max(a, b); i++) picked.add(visible[i]);
  return { ...before, ids: visible.filter((key) => picked.has(key)), current: id, anchor };
}

// ---------------------------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------------------------

export type ZoteroPrimarySort = ZoteroSortField | 'year' | 'attachment';

export function zoteroSortKey(field: ZoteroPrimarySort, d: DocRecord, ex: DocExtraUserMeta): string | number {
  switch (field) {
    case 'year':
      return d.year ?? 0;
    case 'attachment':
      return d.doc_kind === 'vanilla' ? 0 : 1;
    case 'title':
      return d.title.toLowerCase();
    case 'author':
      return d.authors_display.toLowerCase();
    case 'date':
      return itemDateSortKey(itemOf(d, ex).issued) || (d.year ? String(d.year).padStart(4, '0') : '');
    case 'added':
      return ex.dateAdded || '';
    case 'modified':
      return d.modified_at_ms ?? 0;
    case 'itemtype':
      return itemOf(d, ex).type;
    case 'venue':
      return (d.venue || '').toLowerCase();
  }
}

function cmpKeys(a: string | number, b: string | number): number {
  return typeof a === 'number' && typeof b === 'number' ? a - b : naturalCompare(String(a), String(b));
}

/**
 * Applies the secondary sort: rows that tie on the primary field are ordered by the secondary
 * one (ascending). Rows arrive already sorted by the primary field; the sort is stable.
 */
export function withSecondarySort<T extends { doc: DocRecord }>(
  rows: T[],
  primary: ZoteroPrimarySort | null,
  secondary: ZoteroSortField | '',
  getExtra: (d: DocRecord) => DocExtraUserMeta
): T[] {
  if (!secondary || !primary || secondary === primary) return rows;
  const pk = new Map(rows.map((r) => [r.doc.id, zoteroSortKey(primary, r.doc, getExtra(r.doc))]));
  const sk = new Map(rows.map((r) => [r.doc.id, zoteroSortKey(secondary, r.doc, getExtra(r.doc))]));
  const pos = new Map(rows.map((r, i) => [r.doc.id, i]));
  const out = [...rows];
  out.sort((a, b) => {
    const same = cmpKeys(pk.get(a.doc.id)!, pk.get(b.doc.id)!) === 0;
    if (!same) return pos.get(a.doc.id)! - pos.get(b.doc.id)!;
    return cmpKeys(sk.get(a.doc.id)!, sk.get(b.doc.id)!) || pos.get(a.doc.id)! - pos.get(b.doc.id)!;
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Tag selector
// ---------------------------------------------------------------------------------------------

export interface TagSelectorEntry {
  name: string;
  count: number;
  automatic: boolean;
  color?: string;
  /** 1–9 for coloured tags. */
  position?: number;
  selected: boolean;
}

/**
 * The tag selector: coloured tags first (in their 1–9 order, shown even with no items in view,
 * like Zotero), then the tags of the items in view, alphabetically. `filter` matches anywhere in
 * the name, ignoring case; automatic tags are left out unless `showAutomatic`.
 */
export function tagSelectorModel(opts: {
  docs: DocRecord[];
  colored: { name: string; color: string }[];
  showAutomatic: boolean;
  filter: string;
  selected: string[];
  selectedAuto: string[];
}): { colored: TagSelectorEntry[]; tags: TagSelectorEntry[] } {
  const q = opts.filter.trim().toLowerCase();
  const manual = new Map<string, number>();
  const auto = new Map<string, number>();
  for (const d of opts.docs) {
    for (const t of new Set(d.tags)) manual.set(t, (manual.get(t) ?? 0) + 1);
    if (opts.showAutomatic) for (const t of new Set(d.auto_tags)) auto.set(t, (auto.get(t) ?? 0) + 1);
  }
  const match = (n: string) => !q || n.toLowerCase().includes(q);
  const colouredNames = new Set(opts.colored.map((c) => c.name.toLowerCase()));
  const colored = opts.colored
    .map((c, i) => ({ name: c.name, color: c.color, position: i + 1, count: manual.get(c.name) ?? 0, automatic: false, selected: opts.selected.includes(c.name) }))
    .filter((e) => match(e.name));
  const tags: TagSelectorEntry[] = [];
  for (const [name, count] of manual) {
    if (!colouredNames.has(name.toLowerCase()) && match(name)) tags.push({ name, count, automatic: false, selected: opts.selected.includes(name) });
  }
  for (const [name, count] of auto) {
    if (!manual.has(name) && !colouredNames.has(name.toLowerCase()) && match(name)) tags.push({ name, count, automatic: true, selected: opts.selectedAuto.includes(name) });
  }
  tags.sort((a, b) => naturalCompare(a.name.toLowerCase(), b.name.toLowerCase()));
  return { colored, tags };
}

// ---------------------------------------------------------------------------------------------
// Child rows
// ---------------------------------------------------------------------------------------------

export interface LinkedNote {
  id: string;
  title: string;
}

export interface ChildRow {
  kind: 'attachment' | 'annotation' | 'note';
  id: string;
  label: string;
  /** 2 under the item, 3 under the attachment. */
  level: 2 | 3;
  page?: number;
  color?: string;
}

/** Annotation rows listed under an attachment before "N more" is shown. */
export const MAX_ANNOTATION_ROWS = 50;

/** The child rows of an item: its file (with its annotations under it, in page order) and its notes. */
export function childRowsOf(d: DocRecord, ex: DocExtraUserMeta, notes: LinkedNote[]): { rows: ChildRow[]; moreAnnotations: number } {
  const rows: ChildRow[] = [];
  let more = 0;
  if (d.doc_kind !== 'vanilla') {
    const kind = d.doc_kind.startsWith('epub') ? 'EPUB' : 'PDF';
    rows.push({ kind: 'attachment', id: `${d.id}:file`, label: `${kind} file`, level: 2 });
    const anns: ChildRow[] = [
      ...(ex.highlights ?? []).map((h) => ({ kind: 'annotation' as const, id: h.id, label: (h.text || h.comment || 'Highlight').replace(/\s+/g, ' ').trim(), level: 3 as const, page: h.page, color: h.color })),
      ...(ex.boxAnnotations ?? []).map((b) => ({ kind: 'annotation' as const, id: b.id, label: (b.text || b.extractedText || 'Note').replace(/\s+/g, ' ').trim(), level: 3 as const, page: b.page, color: b.color })),
    ].sort((a, b) => (a.page ?? 0) - (b.page ?? 0));
    more = Math.max(0, anns.length - MAX_ANNOTATION_ROWS);
    rows.push(...anns.slice(0, MAX_ANNOTATION_ROWS));
  }
  for (const n of notes) rows.push({ kind: 'note', id: n.id, label: n.title || 'Untitled note', level: 2 });
  return { rows, moreAnnotations: more };
}

/** Whether an item has child rows (so it gets a +/- toggle). */
export function hasChildRows(d: DocRecord, notes: LinkedNote[]): boolean {
  return d.doc_kind !== 'vanilla' || notes.length > 0;
}

/** A free-form child belongs to its paper. Keep it separate from the
 * generated Literature Note that receives synced highlights and clips. */
export function buildLibraryNote(doc: Pick<DocRecord, 'id' | 'title' | 'citekey'> | null, libraryId: string, id: string, now: string) {
  const title = doc ? `Note on ${doc.title.slice(0, 60)}` : 'New note';
  return {
    id,
    title,
    folder: '00 Inbox / Fleeting',
    pinned: false,
    ...(doc ? { citationLibraryId: libraryId, citationSource: 'draft' as const } : {}),
    frontmatter: { tags: [] as string[], aliases: [] as string[], status: 'seedling' as const, citekey: doc?.citekey ?? '', ...(doc ? { docId: doc.id } : {}) },
    body: `# ${title}\n\n`,
    createdAt: now,
    updatedAt: now,
  };
}

/** Only the owning library may resolve a child. Older unscoped notes use
 * the shared Notes policy, which also excludes unowned clipboard excerpts. */
export function linkedNotesIndex(vaultJson: string | null, libraryId?: string): Map<string, LinkedNote[]> {
  const out = new Map<string, LinkedNote[]>();
  if (!vaultJson) return out;
  try {
    type StoredNote = NonNullable<Parameters<typeof inNoteLibrary>[0]> & { title?: unknown };
    const v = JSON.parse(vaultJson) as { obsidian?: { notes?: StoredNote[] } };
    for (const n of v.obsidian?.notes ?? []) {
      const docId = n?.frontmatter?.docId;
      if (typeof docId !== 'string' || !docId || typeof n.id !== 'string' || !n.id) continue;
      if (!inNoteLibrary(n, libraryId)) continue;
      if (n.capturedPapers && !n.capturedPapers.some((p) => p.docId === docId)) continue;
      const list = out.get(docId) ?? [];
      list.push({ id: n.id, title: typeof n.title === 'string' ? n.title : '' });
      out.set(docId, list);
    }
  } catch {
    // An unreadable vault lists no notes here; the notes suite reports the problem itself.
  }
  return out;
}

/** The current vault's linked notes (read from local storage). */
export function loadLinkedNotesIndex(libraryId: string): Map<string, LinkedNote[]> {
  return linkedNotesIndex(readLocal('folio_knowledge_suites_v1'), libraryId);
}

/** The Creator column: "Family", "Family and Family" or "Family et al." (authors, else editors). */
export function creatorSummary(d: DocRecord, ex: DocExtraUserMeta): string {
  const creators = creatorsOf(itemOf(d, ex));
  const authors = creators.filter((c) => c.role === 'author');
  const lead = authors.length ? authors : creators.filter((c) => c.role === 'editor');
  const name = (c: (typeof creators)[number]) => c.literal || c.family || c.given;
  if (!lead.length) return d.authors_display.split(';')[0]?.split(',')[0]?.trim() ?? '';
  if (lead.length === 1) return name(lead[0]);
  if (lead.length === 2) return `${name(lead[0])} and ${name(lead[1])}`;
  return `${name(lead[0])} et al.`;
}

/** The Date column: the item's date as entered ("2005-07"), else the year. */
export function dateSummary(d: DocRecord, ex: DocExtraUserMeta): string {
  return formatItemDate(itemOf(d, ex).issued) || (d.year ? String(d.year) : '');
}
