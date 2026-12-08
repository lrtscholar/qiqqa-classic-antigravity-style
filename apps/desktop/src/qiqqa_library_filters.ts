// Library filter state, facet extraction and the filter/sort pipeline for the Qiqqa Library screen.

import type { DocRecord, ExpeditionThemeDto } from './bridge';
import type { DocExtraUserMeta, DocumentMetadataPanelState } from './qiqqa_widgets';
import { evaluateQiqqaAdvancedQuery } from './synthetic_pdf';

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
  | 'pages';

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
  facets: Record<Exclude<FilterExplorerTab, 'sort'>, ExplorerFacetSelection>;
  metaPanel: DocumentMetadataPanelState;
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
      return d.tags.length > 0 ? d.tags : ['(untagged)'];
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

function scoreDocQuery(d: DocRecord, query: string, extra?: DocExtraUserMeta): number {
  return evaluateQiqqaAdvancedQuery(d, query, extra);
}

export function applyLibraryFilters(
  docs: DocRecord[],
  query: string,
  f: LibraryFilterState,
  getExtra: (d: DocRecord) => DocExtraUserMeta,
  themes?: ExpeditionThemeDto[]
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
    const sc = scoreDocQuery(d, query, extra);
    if (query.trim() && sc <= 0) return;
    out.push({ doc: d, score: sc, origIdx });
  });

  const dir = f.sortAsc ? 1 : -1;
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
