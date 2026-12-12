// Library filter state, facet extraction and the filter/sort pipeline for the Qiqqa Library screen.

import type { DocRecord, ExpeditionThemeDto } from './bridge';
import type { DocExtraUserMeta, DocumentMetadataPanelState } from './qiqqa_widgets';
import type { LibraryScope } from './library_collections';
import type { TreeSelection } from './zotero_layout_core';
import type { AdvGroup } from './adv_search_core';
import { evaluateQiqqaAdvancedQuery } from './synthetic_pdf';
import { ITEM_COLUMN_IDS, itemColumnSortKey, type ItemColumnId } from './library_columns';
import { naturalCompare } from './csl_item';

export type FilterExplorerTab =
  | 'sort'
  | 'tags'
  | 'autotags'
  | 'author'
  | 'publication'
  | 'stage'
  | 'year'
  | 'rating'
  | 'theme'
  | 'type';

export type QiqqaSortField =
  | 'score'
  | 'title'
  | 'author'
  | 'year'
  | 'rating'
  | 'favourite'
  | 'stage'
  | 'last_read'
  | 'added'
  | 'cited'
  | 'has_pdf'
  | 'has_bibtex'
  | 'pages'
  | 'venue'
  | 'citekey'
  | ItemColumnId;

export interface ExplorerFacetSelection {
  selected: string[];
  op: 'AND' | 'OR';
  negate: boolean;
  sortAlpha: boolean;
  termFilter: string;
}

export interface LibraryFilterState {
  activeSideTab: FilterExplorerTab;
  sortField: QiqqaSortField;
  sortAsc: boolean;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  hideEmptyBanner: boolean;
  hideMissingBibBanner: boolean;
  expandedLookInsideIds: string[];
  checkedDocIds: string[];
  /** Prevent prior Classic checks following reused IDs into another library. */
  checkedLibraryId?: string;
  /** Transient, distinct from Classic's independent checkboxes. */
  treeSelection?: TreeSelection;
  /** The visible Classic row can differ from the last paper opened elsewhere. */
  classicCurrent?: { libraryId: string; id: string };
  /** Nested tag paths ("Method::Survey") expanded in the Tags tree. */
  expandedTagPaths: string[];
  /** Table view over large libraries: first rendered row and fractional scroll offset in rows (null = follow the selection). */
  tableWindow: { start: number; scrollRows: number; total: number } | null;
  facets: Record<Exclude<FilterExplorerTab, 'sort'>, ExplorerFacetSelection>;
  metaPanel: DocumentMetadataPanelState;
  /** My library, a collection, or a special view (collections pane). */
  scope?: LibraryScope;
  /** Advanced search conditions applied as a filter (when the query language cannot express them). */
  advanced?: AdvGroup;
}

function emptyFacet(): ExplorerFacetSelection {
  return { selected: [], op: 'OR', negate: false, sortAlpha: false, termFilter: '' };
}

export function createDefaultLibraryFilters(): LibraryFilterState {
  return {
    activeSideTab: 'stage',
    sortField: 'year',
    sortAsc: false,
    leftCollapsed: false,
    rightCollapsed: false,
    hideEmptyBanner: false,
    hideMissingBibBanner: false,
    expandedLookInsideIds: [],
    checkedDocIds: [],
    expandedTagPaths: [],
    tableWindow: null,
    scope: { kind: 'library' },
    facets: {
      tags: emptyFacet(),
      autotags: emptyFacet(),
      author: emptyFacet(),
      publication: emptyFacet(),
      stage: emptyFacet(),
      year: emptyFacet(),
      rating: emptyFacet(),
      theme: emptyFacet(),
      type: emptyFacet(),
    },
    metaPanel: {
      activeTab: 'properties',
      bibtexRawMode: false,
      collapsedPassword: true,
      previewPage: 1,
    },
  };
}

export function docFacetValues(
  d: DocRecord,
  docIdx: number,
  tab: Exclude<FilterExplorerTab, 'sort'>,
  extra: DocExtraUserMeta,
  themes: ExpeditionThemeDto[] | undefined
): string[] {
  switch (tab) {
    case 'tags':
      // A nested tag "A::B::C" also counts as "A" and "A::B", so selecting a parent shows its children.
      return d.tags.length > 0 ? expandTagHierarchy(d.tags) : ['(untagged)'];
    case 'autotags':
      return d.auto_tags.length > 0 ? d.auto_tags : ['(none)'];
    case 'author':
      return d.authors_display
        .split(/;| and /i)
        .map((s) => s.trim())
        .filter(Boolean);
    case 'publication':
      return [d.venue?.trim() || '(unknown venue)'];
    case 'stage':
      return [d.reading_stage?.trim() || '(unassigned)'];
    case 'year':
      return [d.year ? String(d.year) : '(unknown)'];
    case 'rating': {
      const vals = [d.rating > 0 ? `${d.rating} ★` : 'Unrated'];
      if (d.is_favourite) vals.push('★ Favourite');
      return vals;
    }
    case 'theme': {
      if (!themes || themes.length === 0) return ['(run Expedition)'];
      const matched = themes
        .filter((t) => t.doc_indices.includes(docIdx))
        .map((t, i) => `${i + 1}. ${t.label}`);
      return matched.length > 0 ? matched : ['(unassigned)'];
    }
    case 'type':
      if (d.doc_kind === 'vanilla') return ['vanilla_reference'];
      if (d.doc_kind.startsWith('epub')) return ['epub'];
      return [extra.bibType || 'article'];
  }
}

export const TAG_PATH_SEPARATOR = '::';

/** "A::B::C" → ["A", "A::B", "A::B::C"] (empty segments are dropped). */
export function tagAncestors(tag: string): string[] {
  const parts = tag.split(TAG_PATH_SEPARATOR).map((p) => p.trim()).filter(Boolean);
  return parts.map((_, i) => parts.slice(0, i + 1).join(TAG_PATH_SEPARATOR));
}

export function expandTagHierarchy(tags: string[]): string[] {
  const out = new Set<string>();
  for (const t of tags) for (const a of tagAncestors(t)) out.add(a);
  return Array.from(out);
}

export interface TagTreeNode {
  path: string;
  label: string;
  depth: number;
  count: number;
  hasChildren: boolean;
}

/**
 * Flattens tag counts (already including ancestors) into a tree in display order, showing the
 * children of expanded paths only. Siblings sort by count, or alphabetically.
 */
export function buildTagTree(counts: Map<string, number>, expanded: Set<string>, alpha: boolean): TagTreeNode[] {
  const children = new Map<string, string[]>();
  for (const path of counts.keys()) {
    const i = path.lastIndexOf(TAG_PATH_SEPARATOR);
    const parent = i >= 0 ? path.slice(0, i) : '';
    (children.get(parent) ?? children.set(parent, []).get(parent)!).push(path);
  }
  const out: TagTreeNode[] = [];
  const walk = (parent: string, depth: number) => {
    const kids = (children.get(parent) ?? []).sort((a, b) =>
      alpha ? a.localeCompare(b) : (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b)
    );
    for (const k of kids) {
      const hasChildren = (children.get(k)?.length ?? 0) > 0;
      out.push({ path: k, label: k.slice(parent ? parent.length + TAG_PATH_SEPARATOR.length : 0), depth, count: counts.get(k) ?? 0, hasChildren });
      if (hasChildren && expanded.has(k)) walk(k, depth + 1);
    }
  };
  walk('', 0);
  return out;
}

/** Quick search options: the field unfielded words search, and extra matches (full text). */
export interface QuickSearchOptions {
  /** `all` (default) or `quick` (title, creators, year, citation key). */
  defaultField?: string;
  /** Score (0 = no match) for papers found outside the metadata, such as in their full text. */
  extraScore?: (d: DocRecord) => number;
}

export function applyLibraryFilters(
  docs: DocRecord[],
  query: string,
  f: LibraryFilterState,
  getExtra: (d: DocRecord) => DocExtraUserMeta,
  themes?: ExpeditionThemeDto[],
  search: QuickSearchOptions = {}
): { doc: DocRecord; score: number; origIdx: number }[] {
  const facetKeys = Object.keys(f.facets) as Exclude<FilterExplorerTab, 'sort'>[];
  const out: { doc: DocRecord; score: number; origIdx: number }[] = [];

  docs.forEach((d, origIdx) => {
    const extra = getExtra(d);
    for (const fk of facetKeys) {
      const sel = f.facets[fk];
      if (sel.selected.length === 0) continue;
      const docVals = docFacetValues(d, origIdx, fk, extra, themes);
      const rawMatch =
        sel.op === 'AND'
          ? sel.selected.every((s) => docVals.includes(s))
          : sel.selected.some((s) => docVals.includes(s));
      const pass = sel.negate ? !rawMatch : rawMatch;
      if (!pass) return;
    }
    let sc = evaluateQiqqaAdvancedQuery(d, query, extra, search.defaultField);
    if (query.trim() && sc <= 0 && search.extraScore) sc = search.extraScore(d);
    if (query.trim() && sc <= 0) return;
    out.push({ doc: d, score: sc, origIdx });
  });

  const dir = f.sortAsc ? 1 : -1;
  // Item columns: one key per record, compared as numbers or naturally ("2" before "10").
  if (ITEM_COLUMN_IDS.has(f.sortField)) {
    const field = f.sortField as ItemColumnId;
    const keys = new Map(out.map((r) => [r.doc.id, itemColumnSortKey(field, r.doc, getExtra(r.doc))]));
    out.sort((a, b) => {
      const ka = keys.get(a.doc.id) ?? '';
      const kb = keys.get(b.doc.id) ?? '';
      const cmp = typeof ka === 'number' && typeof kb === 'number' ? ka - kb : naturalCompare(String(ka), String(kb));
      return cmp * dir || naturalCompare(a.doc.title, b.doc.title);
    });
    return out;
  }
  out.sort((a, b) => {
    const da = a.doc;
    const db = b.doc;
    let cmp = 0;
    switch (f.sortField) {
      case 'score':
        cmp = a.score - b.score;
        break;
      case 'title':
        cmp = da.title.localeCompare(db.title);
        break;
      case 'author':
        cmp = da.authors_display.localeCompare(db.authors_display);
        break;
      case 'year':
        cmp = (da.year ?? 0) - (db.year ?? 0);
        break;
      case 'rating':
        cmp = da.rating - db.rating;
        break;
      case 'favourite':
        cmp = Number(da.is_favourite) - Number(db.is_favourite);
        break;
      case 'stage':
        cmp = (da.reading_stage || '').localeCompare(db.reading_stage || '');
        break;
      case 'has_pdf':
        cmp = Number(da.doc_kind !== 'vanilla') - Number(db.doc_kind !== 'vanilla');
        break;
      case 'has_bibtex':
        cmp = Number(Boolean(da.citekey && da.year)) - Number(Boolean(db.citekey && db.year));
        break;
      case 'pages':
        cmp = da.page_or_spine_cnt - db.page_or_spine_cnt;
        break;
      case 'venue':
        cmp = (da.venue || '').localeCompare(db.venue || '');
        break;
      case 'citekey':
        cmp = (da.citekey || '').localeCompare(db.citekey || '');
        break;
      case 'last_read':
        cmp = (getExtra(da).dateLastRead || '').localeCompare(getExtra(db).dateLastRead || '');
        break;
      case 'added':
        cmp = (getExtra(da).dateAdded || '').localeCompare(getExtra(db).dateAdded || '') || a.origIdx - b.origIdx;
        break;
      case 'cited':
        cmp = (getExtra(da).dateLastCited || '').localeCompare(getExtra(db).dateLastCited || '');
        break;
      default:
        cmp = (da.year ?? 0) - (db.year ?? 0);
        break;
    }
    return cmp * dir || da.title.localeCompare(db.title);
  });

  return out;
}
