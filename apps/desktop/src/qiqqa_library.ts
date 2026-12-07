// 1-for-1 Port of Qiqqa/DocumentLibrary/LibraryControl.xaml:
// - Top AugmentedToolBarTray (Add PDFs ▾, Sync ▾ | BibTeX Sniffer, Annotation Report, Explore ▾,
//   Find References, Find Duplicates | Export ▾ | Tutorial + Right Quick Search & ? Help)
// - Left CollapsibleRegion (250px): LibraryFilterControl with 10 Vertical Side-Tabs (Sort, Tags,
//   AutoTags, Author, Publication, Stage, Year, Rating, Theme, Type) + AND / OR / NOT boolean explorer
// - Center: LibraryFilterOverviewControl + LibraryCatalogOverviewControl rows (Gold % score + Look Inside,
//   CheckBox multi-select, Theme Swatch, Hover Preview Popup, Right-Click LibraryCatalogPopup)
// - Right CollapsibleRegion (300px): DocumentMetadataControlsPanel (Properties | Annotations | Preview)
//   OR MultipleDocumentsSelectedPanel when 2+ documents are checked!

import type {
  DocRecord,
  ExpeditionThemeDto,
  GroundedExcerptDto,
  LibraryRecord,
} from './bridge';
import { icon } from './icons';
import { SEED_DOCUMENTS } from './data';

const SEED_DOC_IDS = new Set(SEED_DOCUMENTS.map((d) => d.id));
import {
  estimateReadingMinutes,
  loadSmartCollections,
  openBatchCitekeyFormatterModal,
  openUniversalBibExchangeModal,
  saveSmartCollections,
} from './home_library_reader_pro';
import { mountAdaptiveSidebarStage, orderAndFilterSections } from './theme_and_layout';
import {
  escapeHtml,
  getDocThemeSwatchGradient,
  openLibraryCatalogContextMenu,
  openLuceneSearchHelpModal,
  openPopupBelowButton,
  QIQQA_READING_STAGES,
  renderDocumentMetadataControlsPanel,
  renderMultipleDocumentsSelectedPanel,
  renderToolbarButtonHtml,
  type CatalogContextActions,
  type DocExtraUserMeta,
  type DocumentMetadataPanelState,
} from './qiqqa_widgets';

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

function docFacetValues(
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

import {
  evaluateQiqqaAdvancedQuery,
  getSearchHistory,
  recordSearchHistory,
} from './synthetic_pdf';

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

export interface QiqqaLibraryCtx {
  isNovice: boolean;
  activeLibrary: LibraryRecord | undefined;
  allDocs: DocRecord[];
  selectedDocId: string;
  searchQuery: string;
  filters: LibraryFilterState;
  themes: ExpeditionThemeDto[] | undefined;
  groundedDrawerOpen: boolean;
  groundedExcerpts: GroundedExcerptDto[];
  marginNotes: Record<string, string[]>;
  getExtra: (d: DocRecord) => DocExtraUserMeta;

  onRerender: () => void;
  onSearchChange: (q: string) => void;
  onRunGroundedQa: (q?: string) => void;
  onCloseQa: () => void;
  onSelectDoc: (docId: string, silent?: boolean) => void;
  onOpenDocTab: (docId: string, page?: number) => void;
  onMutateDoc: (doc: DocRecord, addTags?: string[]) => void;

  // Toolbar & Popup actions
  onAddFiles: () => void;
  onAddFolder: () => void;
  onAddWatchFolder: () => void;
  onAddVanilla: () => void;
  onImportThirdParty: () => void;
  onCopyAnotherLibrary?: () => void;
  onSyncLibrary: () => void;
  onScanWatchFolders: () => void;
  onOpenSyncDetails: () => void;
  onEditLibrary: () => void;
  onDeleteLibrary: () => void;
  onOpenSniffer: (doc?: DocRecord) => void;
  onOpenAnnotationReportModal: (docs: DocRecord[]) => void;
  onOpenExpedition: (doc?: DocRecord) => void;
  onOpenBrainstorm: (docs?: DocRecord[]) => void;
  onOpenPivot: () => void;
  onOpenCitationGraph: () => void;
  onOpenSystematicReview: () => void;
  onFindReferences: () => void;
  onOpenDuplicateChecker: () => void;
  onExportBibtex: () => void;
  onExportRis: () => void;
  onExportWordDocx: () => void;
  onExportCitationMatrixExcel: () => void;
  onExportAnnotationsJson: () => void;
  onExportBundleLibrary?: () => void;
  onOpenManualTab?: () => void;
  onOpenSynthesisMatrix?: () => void;
  onOpenDiscourseLedger?: () => void;
  onOpenBibLinter?: () => void;
  onOpenJournalsTab?: () => void;
  onOpenShelf3dTab?: () => void;
  onOpenCpuAiTab?: () => void;
  onOpenKnowledgeSuiteTab?: (sub: 'obsidian' | 'notion' | 'anki') => void;
  onImportParsedRecords?: (
    items: {
      title: string;
      authors: string[];
      year: number | null;
      venue: string;
      doi: string;
      abstract_text: string;
    }[]
  ) => void;
  onRefreshAutoTags: () => void;
  onOpenAutoTagListsModal: () => void;
  onAttachFileToVanilla: (doc: DocRecord) => void;
  onAutoFindBibtex: (doc: DocRecord) => void;
  onToast: (msg: string) => void;

  // Right-click context menu delegation
  catalogActions: CatalogContextActions;
}

export function renderQiqqaLibraryScreen(container: HTMLElement, ctx: QiqqaLibraryCtx) {
  const f = ctx.filters;
  const smartCols = loadSmartCollections();
  const rows = applyLibraryFilters(
    ctx.allDocs,
    ctx.searchQuery,
    f,
    ctx.getExtra,
    ctx.themes
  );
  const filteredDocs = rows.map((r) => r.doc);
  const sel =
    filteredDocs.find((d) => d.id === ctx.selectedDocId) ??
    ctx.allDocs.find((d) => d.id === ctx.selectedDocId) ??
    filteredDocs[0] ??
    null;

  const checkedSet = new Set(f.checkedDocIds);
  const checkedDocs = ctx.allDocs.filter((d) => checkedSet.has(d.id));

  const activeFilterParts: string[] = [];
  if (ctx.searchQuery.trim()) activeFilterParts.push(`Query "${ctx.searchQuery.trim()}"`);
  for (const [k, v] of Object.entries(f.facets)) {
    if (v.selected.length > 0) {
      activeFilterParts.push(
        `${v.negate ? 'NOT ' : ''}${k}: ${v.selected.join(` ${v.op} `)}`
      );
    }
  }

  const missingBibCount = ctx.allDocs.filter((d) => !d.citekey || !d.year).length;

  const sideTabs: { id: FilterExplorerTab; label: string }[] = [
    { id: 'sort', label: 'Sort' },
    { id: 'tags', label: 'Tags' },
    { id: 'autotags', label: 'AutoTags' },
    { id: 'author', label: 'Author' },
    { id: 'publication', label: 'Publication' },
    { id: 'stage', label: 'Stage' },
    { id: 'year', label: 'Year' },
    { id: 'rating', label: 'Rating' },
    { id: 'theme', label: 'Theme' },
    { id: 'type', label: 'Type' },
  ];

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <!-- LibraryControl.xaml: Top AugmentedToolBarTray -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({
            id: 'lc-btn-add',
            iconName: 'plus',
            caption: 'Add PDFs\nor References',
            tooltip: 'Click here to add PDFs, EPUBs, folders, raw BibTeX/RIS/CSL-JSON paste, or vanilla references.',
            hasDropdown: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'lc-btn-sync',
            iconName: 'sync',
            caption: 'Sync\nLibrary',
            tooltip: 'Synchronize your library over shared folder or LAN P2P.',
            hasDropdown: true,
          })}
          <div class="aug-spacer"></div>
          ${renderToolbarButtonHtml({
            id: 'lc-btn-shelf3d',
            iconName: 'book',
            caption: '3D Shelf\n& Galaxy',
            tooltip: 'Browse this library in Classic Qiqqa 3D Cover-Flow, 3D Stacks, Topic Islands & Litmaps/VOSviewer Citation Galaxy!',
          })}
          ${renderToolbarButtonHtml({
            id: 'lc-btn-cpu-ai',
            iconName: 'sparkles',
            caption: 'CPU AI\nSearch',
            tooltip: 'Local CPU Semantic Search (hashed Matryoshka-style embeddings) & Grounded Research Copilot over this library.',
          })}
          ${renderToolbarButtonHtml({
            id: 'lc-btn-sniffer',
            iconName: 'sniffer',
            caption: 'BibTeX\nSniffer',
            tooltip: 'Fire up the Qiqqa BibTeX Sniffer (Ctrl+B) to locate missing reference metadata.',
          })}
          ${renderToolbarButtonHtml({
            id: 'lc-btn-report',
            iconName: 'report',
            caption: 'Annotation\nReport',
            tooltip: 'Create a report with the annotations you have made to your documents.',
          })}
          ${
            !ctx.isNovice
              ? renderToolbarButtonHtml({
                  id: 'lc-btn-explore',
                  iconName: 'expedition',
                  caption: 'Explore\nLibrary',
                  tooltip: 'Explore your library in 3D Shelf, Expedition, Brainstorm, Pivot, Obsidian, Notion, Anki, or Citation Galaxy.',
                  hasDropdown: true,
                })
              : ''
          }
          ${
            !ctx.isNovice
              ? renderToolbarButtonHtml({
                  id: 'lc-btn-refs',
                  iconName: 'citations',
                  caption: 'Find\nReferences',
                  tooltip: 'Find cross-references & enrich citations between documents in your library.',
                })
              : ''
          }
          ${
            !ctx.isNovice
              ? renderToolbarButtonHtml({
                  id: 'lc-btn-dups',
                  iconName: 'duplicate',
                  caption: 'Find\nDuplicates',
                  tooltip: 'Find exact and near-SimHash duplicate documents in your library.',
                })
              : ''
          }
          <div class="aug-spacer"></div>
          ${renderToolbarButtonHtml({
            id: 'lc-btn-matrix',
            iconName: 'matrix',
            caption: 'Synthesis\nMatrix',
            tooltip: 'Compare papers side-by-side in the Literature Synthesis Matrix (export to Excel, Word, Markdown, LaTeX, Typst).',
          })}
          ${renderToolbarButtonHtml({
            id: 'lc-btn-linter',
            iconName: 'lint',
            caption: 'Lint &\nCitekeys',
            tooltip: 'Run JabRef 6-style Bibliography Integrity Linter & Batch Citekey Formatter.',
          })}
          ${renderToolbarButtonHtml({
            id: 'lc-btn-export',
            iconName: 'export',
            caption: 'Export &\nPortfolio',
            tooltip: 'Export BibTeX, RIS, CSL-JSON, CSV, Interactive Static HTML Portfolio, Word .docx, or Excel Matrix.',
            hasDropdown: true,
          })}
        </div>

        <div class="aug-toolbar-right">
          <div class="aug-search-border">
            ${icon('search', 14)}
            <input
              id="lc-quick-search" aria-label="Search the library"
              class="aug-search-input"
              type="text"
              value="${escapeHtml(ctx.searchQuery)}"
              placeholder="Search ${escapeHtml(ctx.activeLibrary?.title || 'library')} (Ctrl+F)..."
            />
            <button class="aug-small-btn" id="lc-ask-qa" title="Grounded Extractive Q&amp;A across library" style="padding:1px 6px;">Ask</button>
            <button class="aug-small-btn" id="lc-search-help" title="Search Syntax Help" style="padding:1px 5px;">?</button>
            ${
              ctx.searchQuery || activeFilterParts.length > 0
                ? `<button class="aug-small-btn" id="lc-reset-all" style="padding:1px 6px;">Reset</button>`
                : ''
            }
          </div>
        </div>
      </div>

      <!-- Adaptive Reshapable / Movable 3-Pane Library Stage -->
      <div id="lc-adaptive-stage" style="flex:1;min-height:0;"></div>
    </div>
  `;

  const centerCatalogHtml = `
        <div style="flex:1;width:100%;height:100%;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden;" id="lc-catalog-zone" tabindex="0">
          <!-- Smart Dynamic Collections & Quick Batch Tools Bar -->
          <div style="padding:5px 10px;background:var(--q-surface);border-bottom:1px solid var(--q-verydark);display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
            <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);">Smart Views:</span>
            ${smartCols
              .map(
                (sc) =>
                  `<button class="aug-small-btn" data-lc-smart="${escapeHtml(sc.id)}" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${escapeHtml(sc.name)}</button>`
              )
              .join('')}
            ${
              ctx.searchQuery.trim()
                ? `<button class="aug-small-btn primary" id="lc-save-smart" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">+ Save "${escapeHtml(ctx.searchQuery.trim().slice(0, 18))}"</button>`
                : ''
            }
            <div style="margin-left:auto;display:inline-flex;gap:4px;">
              <button class="aug-small-btn" id="lc-batch-citekeys" title="Standardize BibTeX citekey patterns across visible/checked papers" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">🔑 Format Citekeys</button>
              <button class="aug-small-btn" id="lc-bib-exchange" title="Paste BibTeX/RIS/CSL-JSON or export Static HTML Portfolio" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">⇄ Import / HTML Portfolio</button>
            </div>
          </div>

          ${
            ctx.allDocs.some((d) => SEED_DOC_IDS.has(d.id))
              ? `<div class="q-sample-library-note" role="note">Sample library: ${((n) => (n === 1 ? 'this record is a real publication' : `these ${n} records are real publications`))(ctx.allDocs.filter((d) => SEED_DOC_IDS.has(d.id)).length)}; their ratings, PDF pages, notes and highlights (on some of them) were written as examples. The PDF text is placeholder text, not the published paper. Add your own papers with Add PDFs; delete the samples whenever you like.</div>`
              : ''
          }
          ${
            activeFilterParts.length > 0
              ? `
            <div class="q-filter-overview-banner">
              <div>
                Showing <strong>${rows.length}</strong> of <strong>${ctx.allDocs.length}</strong> documents — ${escapeHtml(activeFilterParts.join(' · '))}
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <button class="q-hyperlink" id="lc-ov-expedition">Expedition</button>
                <span>·</span>
                <button class="q-hyperlink" id="lc-ov-brainstorm">Brainstorm</button>
                <span>·</span>
                <button class="q-hyperlink" id="lc-ov-pivot">Pivot</button>
                <span>·</span>
                <button class="aug-small-btn" id="lc-ov-clear">Clear Filter</button>
              </div>
            </div>`
              : ''
          }

          ${
            ctx.groundedDrawerOpen
              ? `
            <div style="padding:8px 12px;background:var(--q-light);border-bottom:1px solid var(--q-veryverydark);max-height:190px;overflow-y:auto;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
                <strong>Grounded Extractive Passages for "${escapeHtml(ctx.searchQuery)}"</strong>
                <button class="aug-small-btn" id="lc-close-qa">Close</button>
              </div>
              ${
                ctx.groundedExcerpts.length === 0
                  ? `<div style="color:var(--q-muted);">No matching indexed passages yet.</div>`
                  : ctx.groundedExcerpts
                      .map((ex) => {
                        const dt =
                          ex.title ||
                          ctx.allDocs.find((d) => d.id === ex.doc_id)?.title ||
                          ex.doc_id;
                        return `<div style="padding:5px 8px;margin-bottom:4px;background:var(--q-surface);border:1px solid var(--q-verydark);display:flex;justify-content:space-between;gap:8px;align-items:center;">
                          <div>"${escapeHtml(ex.sentence)}" <span style="color:var(--q-muted);">— <strong>${escapeHtml(dt)}</strong> (${escapeHtml(ex.location)})</span></div>
                          <button class="aug-small-btn" data-qa-open="${escapeHtml(ex.doc_id)}">Open</button>
                        </div>`;
                      })
                      .join('')
              }
            </div>`
              : ''
          }

          <!-- LibraryCatalogControl ListView -->
          <div class="q-catalog-listview" id="lc-listview">
            ${rows
              .map(({ doc: d, score, origIdx }) => {
                const isSel = sel?.id === d.id;
                const isChecked = checkedSet.has(d.id);
                const lookOpen = f.expandedLookInsideIds.includes(d.id);
                const swatch = getDocThemeSwatchGradient(origIdx, ctx.themes);
                const docIcon = d.doc_kind.startsWith('epub')
                  ? 'epub'
                  : d.doc_kind === 'vanilla'
                    ? 'vanilla'
                    : 'pdf';
                const extra = ctx.getExtra(d);
                const estMins = estimateReadingMinutes(d);
                return `
                  <div>
                    <div
                      class="q-cat-item ${isSel ? 'selected' : ''}"
                      data-cat-id="${escapeHtml(d.id)}"
                      style="${extra.colour ? `border-left:4px solid ${escapeHtml(extra.colour)};` : ''}"
                    >
                      ${
                        ctx.searchQuery.trim()
                          ? `<button class="q-cat-score-btn" data-look-inside="${escapeHtml(d.id)}" title="Click to look inside matching passages (${score}%)">${score}%</button>`
                          : ''
                      }
                      <button class="q-cat-open-btn" data-cat-open="${escapeHtml(d.id)}" title="Open '${escapeHtml(d.title)}' (${d.doc_kind.toUpperCase()})">
                        ${icon(docIcon, 19)}
                      </button>

                      <div class="q-cat-center">
                        <div class="q-cat-line1">
                          <span class="q-cat-title" title="${escapeHtml(d.title)}">${escapeHtml(d.title)}</span>
                          <span class="q-cat-year">${d.year ?? ''}</span>
                        </div>
                        <div class="q-cat-line2">
                          <span class="q-cat-authors" title="${escapeHtml(d.authors_display || 'Unknown authors')}">${escapeHtml(d.authors_display || 'Unknown authors')}</span>
                          <span class="q-cat-pub" title="${escapeHtml(d.venue || '')}">${escapeHtml(d.venue || '')}</span>
                        </div>
                        <div class="q-cat-line3">
                          <div class="q-cat-left-meta">
                            <label class="q-chk-hit"><input type="checkbox" data-cat-chk="${escapeHtml(d.id)}" ${isChecked ? 'checked' : ''} title="Select for batch operations (Ctrl+A selects all)" /></label>
                            <span class="q-cat-tags" title="Tags: ${escapeHtml([...d.tags, ...d.auto_tags.slice(0, 2).map((a) => `✦${a}`)].join('; '))}">${escapeHtml([...d.tags, ...d.auto_tags.slice(0, 2).map((a) => `✦${a}`)].join('; '))}</span>
                          </div>
                          <div class="q-cat-right-meta">
                            <span title="Reading stage">${escapeHtml(d.reading_stage || 'Unread')}</span>
                            <span>-</span>
                            <span title="BibTeX Key">${escapeHtml(d.citekey || 'nokey')}</span>
                            ${d.rating > 0 ? `<span>-</span><span style="color:var(--q-star);" title="Rating">${'★'.repeat(d.rating)}</span>` : ''}
                            <span>-</span>
                            ${d.page_or_spine_cnt > 0 ? `<span title="Page count &amp; estimated reading duration">${d.page_or_spine_cnt} pp (~${estMins}m)</span>` : '<span>no pages</span>'}
                            <button class="q-fav-btn" data-cat-fav="${escapeHtml(d.id)}" aria-pressed="${d.is_favourite ? 'true' : 'false'}" aria-label="Favourite" style="color:${d.is_favourite ? 'var(--q-star)' : 'var(--q-muted)'};" title="Toggle Favourite">${d.is_favourite ? '★' : '☆'}</button>
                          </div>
                        </div>
                      </div>

                      ${
                        swatch
                          ? `<button
                        type="button"
                        class="q-theme-swatch-bar"
                        data-cat-swatch="${escapeHtml(d.id)}"
                        style="background:${swatch};"
                        aria-label="Themes this paper belongs to: open in Expedition"
                        title="Themes this paper belongs to: click to open in Expedition"
                      ></button>`
                          : ''
                      }
                    </div>
                    ${
                      lookOpen
                        ? `<div style="padding:6px 12px 6px 44px;background:var(--q-verylight);border-bottom:1px solid var(--q-verydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                            <strong>Look Inside (${escapeHtml(d.citekey)}):</strong> ${escapeHtml(d.abstract_text.slice(0, 280))}...
                            <button class="q-hyperlink" data-cat-open="${escapeHtml(d.id)}">Open Document →</button>
                          </div>`
                        : ''
                    }
                  </div>
                `;
              })
              .join('')}
          </div>

          ${
            ctx.allDocs.length === 0 && !f.hideEmptyBanner
              ? `
            <div class="q-closable-banner">
              <div>
                <strong>Welcome to your new Library!</strong> To start adding documents you can:
                (1) Click <strong>Add PDFs or References</strong> in the toolbar above,
                (2) Drag and drop PDF or EPUB files directly into the white area above, or
                (3) Import your Classic Qiqqa, Zotero, BibTeX, or RIS library.
              </div>
              <button class="aug-small-btn" id="lc-hide-empty">✕</button>
            </div>`
              : ''
          }

          ${
            ctx.allDocs.length > 0 && missingBibCount > 0 && !f.hideMissingBibBanner
              ? `
            <div class="q-closable-banner">
              <div>
                <strong>${missingBibCount} document(s)</strong> have incomplete BibTeX metadata. Run the <button class="q-hyperlink" id="lc-banner-sniffer">BibTeX Sniffer</button> from the toolbar to quickly associate verified BibTeX with your remaining papers.
              </div>
              <button class="aug-small-btn" id="lc-hide-bibbanner">✕</button>
            </div>`
              : ''
          }
        </div>
  `;

  let rightVisibleTabs: ('properties' | 'annotations' | 'preview')[] = [
    'properties',
    'annotations',
    'preview',
  ];
  const stageRoot = container.querySelector<HTMLElement>('#lc-adaptive-stage')!;
  mountAdaptiveSidebarStage(stageRoot, {
    viewKind: 'library',
    onLayoutMutated: ctx.onRerender,
    mountCenter: (centerHost) => {
      centerHost.innerHTML = centerCatalogHtml;
    },
    sidebars: [
      {
        id: 'library_left',
        toggleBtnId: 'lc-toggle-left',
        availableSections: sideTabs.map((t) => ({ id: t.id, label: `Filter Tab: ${t.label}` })),
        mountContent: (bodyHost, sbCfg) => {
          const orderedTabs = orderAndFilterSections(sideTabs, sbCfg);
          if (!orderedTabs.some((t) => t.id === f.activeSideTab)) {
            f.activeSideTab = orderedTabs[0].id;
          }
          const stripOnRight = sbCfg.dock === 'right';
          const stripHtml = `
            <div class="side-tab-strip" style="${
              stripOnRight
                ? 'border-right:none;border-left:1px solid var(--q-veryverydark);'
                : ''
            }">
              ${orderedTabs
                .map((st) => {
                  const hasFilter =
                    st.id !== 'sort' && f.facets[st.id].selected.length > 0;
                  return `<button class="side-tab-btn ${f.activeSideTab === st.id ? 'active' : ''}" data-lf-tab="${st.id}">${escapeHtml(st.label)}${hasFilter ? ' •' : ''}</button>`;
                })
                .join('')}
            </div>`;
          const explorerHtml = `
            <div class="side-tab-body" id="lf-explorer-body">
              ${renderActiveFilterTabHtml(f, ctx)}
            </div>`;
          bodyHost.innerHTML = `
            <div class="side-tabbed-layout" style="border:none;">
              ${stripOnRight ? explorerHtml + stripHtml : stripHtml + explorerHtml}
            </div>`;
        },
      },
      {
        id: 'library_right',
        toggleBtnId: 'lc-toggle-right',
        availableSections: [
          { id: 'properties', label: 'Properties & BibTeX Tab' },
          { id: 'annotations', label: 'Annotations & Tags Tab' },
          { id: 'preview', label: 'Abstract & Live PDF Preview Tab' },
        ],
        mountContent: (bodyHost, cfg) => {
          rightVisibleTabs = orderAndFilterSections(
            [
              { id: 'properties', label: 'Properties' },
              { id: 'annotations', label: 'Annotations' },
              { id: 'preview', label: 'Preview' },
            ],
            cfg
          ).map((s) => s.id as 'properties' | 'annotations' | 'preview');
          bodyHost.innerHTML = `<div style="width:100%;height:100%;display:flex;flex-direction:column;min-height:0;" id="lc-right-meta-host"></div>`;
          const rightHost = bodyHost.querySelector<HTMLElement>('#lc-right-meta-host')!;
          mountRightInspector(rightHost, sel);
        },
      },
    ],
  });

  function mountRightInspector(rightHost: HTMLElement | null, targetDoc: DocRecord | null) {
    if (!rightHost) return;
    const curChecked = ctx.allDocs.filter((d) => f.checkedDocIds.includes(d.id));
    if (curChecked.length >= 2) {
      renderMultipleDocumentsSelectedPanel(rightHost, curChecked, (mutator, summary) => {
        for (const d of curChecked) {
          const added = mutator(d);
          ctx.onMutateDoc(d, Array.isArray(added) ? added : undefined);
        }
        ctx.onToast(summary);
        ctx.onRerender();
      });
    } else {
      renderDocumentMetadataControlsPanel(rightHost, targetDoc, f.metaPanel, {
        getExtra: ctx.getExtra,
        marginNotes: ctx.marginNotes,
        visibleTabs: rightVisibleTabs,
        onMutateDoc: (d, tags) => {
          ctx.onMutateDoc(d, tags);
          ctx.onRerender();
        },
        onOpenSniffer: (d) => ctx.onOpenSniffer(d),
        onAutoFindBibtex: (d) => ctx.onAutoFindBibtex(d),
        onOpenAnnotationReport: (d) => ctx.onOpenAnnotationReportModal([d]),
        onAttachFileToVanilla: ctx.onAttachFileToVanilla,
        onOpenDocAtPage: (id, p) => ctx.onOpenDocTab(id, p),
        onToast: ctx.onToast,
      });
    }
  }

  let currentSelDoc: DocRecord | null = sel;
  const selectRowInPlace = (id: string) => {
    const doc = ctx.allDocs.find((x) => x.id === id) ?? null;
    currentSelDoc = doc;
    f.metaPanel.previewPage = 1;
    container.querySelectorAll<HTMLElement>('[data-cat-id]').forEach((el) => {
      el.classList.toggle('selected', el.dataset.catId === id);
    });
    ctx.onSelectDoc(id, true);
    mountRightInspector(container.querySelector<HTMLElement>('#lc-right-meta-host'), doc);
  };

  const openBibExchangeNow = () => {
    openUniversalBibExchangeModal({
      libraryTitle: ctx.activeLibrary?.title || 'Folio Research Library',
      docs: checkedDocs.length > 0 ? checkedDocs : filteredDocs,
      getExtra: ctx.getExtra,
      onImportParsedRecords: (items) => {
        if (ctx.onImportParsedRecords) {
          ctx.onImportParsedRecords(items);
        } else {
          ctx.onToast(`Parsed ${items.length} bibliography records`);
        }
      },
      onToast: ctx.onToast,
    });
  };

  const openCitekeyFormatterNow = () => {
    openBatchCitekeyFormatterModal({
      docs: checkedDocs.length > 0 ? checkedDocs : filteredDocs,
      onApply: (updated) => {
        for (const { doc, newKey } of updated) {
          doc.citekey = newKey;
          ctx.onMutateDoc(doc);
        }
        ctx.onRerender();
      },
      onToast: ctx.onToast,
    });
  };

  // Smart Dynamic Collections bindings
  container.querySelectorAll<HTMLButtonElement>('[data-lc-smart]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const sc = smartCols.find((x) => x.id === btn.dataset.lcSmart);
      if (!sc) return;
      for (const k of Object.keys(f.facets) as Exclude<FilterExplorerTab, 'sort'>[]) {
        f.facets[k].selected = [];
        f.facets[k].negate = false;
      }
      if (sc.minYear) {
        const yrs = Array.from(
          new Set(
            ctx.allDocs
              .map((d) => d.year)
              .filter((y): y is number => typeof y === 'number' && y >= sc.minYear!)
              .map(String)
          )
        );
        f.facets.year.selected = yrs;
      }
      if (sc.onlyFavourites) {
        f.facets.rating.selected = ['★ Favourite'];
      }
      if (sc.stage) {
        f.facets.stage.selected = [sc.stage];
      }
      if (sc.onlyAnnotated) {
        const annotIds = new Set(
          ctx.allDocs
            .filter((d) => {
              const ex = ctx.getExtra(d);
              return (ex.highlights?.length ?? 0) + (ex.boxAnnotations?.length ?? 0) > 0;
            })
            .map((d) => d.id)
        );
        f.checkedDocIds = Array.from(annotIds);
        ctx.onToast(`Checked ${annotIds.size} annotated documents in library`);
      }
      ctx.onSearchChange(sc.query || '');
      ctx.onRerender();
    })
  );
  container.querySelector('#lc-save-smart')?.addEventListener('click', () => {
    const q = ctx.searchQuery.trim();
    if (!q) return;
    const cols = loadSmartCollections();
    cols.push({
      id: `sc-${Date.now()}`,
      name: `🔖 ${q.slice(0, 22)}`,
      query: q,
    });
    saveSmartCollections(cols);
    ctx.onToast(`Saved Smart Collection "${q}"`);
    ctx.onRerender();
  });
  container.querySelector('#lc-batch-citekeys')?.addEventListener('click', openCitekeyFormatterNow);
  container.querySelector('#lc-bib-exchange')?.addEventListener('click', openBibExchangeNow);
  container.querySelector('#lc-btn-shelf3d')?.addEventListener('click', () => ctx.onOpenShelf3dTab?.());
  container.querySelector('#lc-btn-cpu-ai')?.addEventListener('click', () => ctx.onOpenCpuAiTab?.());

  // Toolbar popups (1-for-1 with LibraryControl.xaml + v80-v89 Manual + v1.0.0 Suites)
  const btnAdd = container.querySelector<HTMLElement>('#lc-btn-add');
  btnAdd?.addEventListener('click', () => {
    openPopupBelowButton(btnAdd, [
      { label: 'Add non-PDF Reference', iconName: 'vanilla', onClick: ctx.onAddVanilla },
      { label: 'Add PDF / EPUB Documents...', iconName: 'plus', onClick: ctx.onAddFiles },
      { label: 'Add Folder...', iconName: 'folder', onClick: ctx.onAddFolder },
      { label: 'Watch Folder...', iconName: 'folder', onClick: ctx.onAddWatchFolder },
      { kind: 'separator' },
      {
        label: 'Paste Raw BibTeX / BibLaTeX / RIS / CSL-JSON...',
        iconName: 'import',
        onClick: openBibExchangeNow,
      },
      {
        label: 'Import from another Reference Manager (Qiqqa / Zotero)...',
        iconName: 'import',
        onClick: ctx.onImportThirdParty,
      },
      {
        label: 'Copy Another Library...',
        iconName: 'copy',
        onClick: () =>
          ctx.onCopyAnotherLibrary
            ? ctx.onCopyAnotherLibrary()
            : ctx.onToast('Select documents in source library and choose Copy to Library'),
      },
      {
        label: 'Scan watch folders for new PDFs',
        iconName: 'sync',
        onClick: () => ctx.onScanWatchFolders(),
      },
    ]);
  });

  const btnSync = container.querySelector<HTMLElement>('#lc-btn-sync');
  btnSync?.addEventListener('click', () => {
    openPopupBelowButton(btnSync, [
      { label: 'Sync now (apply changes from your other devices)', iconName: 'sync', onClick: () => ctx.onSyncLibrary() },
      { label: 'Create/Join Intranet Sync-Point & LAN P2P', iconName: 'settings', onClick: ctx.onOpenSyncDetails },
      { kind: 'separator' },
      { label: 'Edit Library Details', iconName: 'notes', onClick: ctx.onEditLibrary },
      { label: 'Delete Library', iconName: 'trash', onClick: ctx.onDeleteLibrary },
    ]);
  });

  container.querySelector('#lc-btn-sniffer')?.addEventListener('click', () => ctx.onOpenSniffer(currentSelDoc ?? undefined));
  container.querySelector('#lc-banner-sniffer')?.addEventListener('click', () => ctx.onOpenSniffer(currentSelDoc ?? undefined));
  container.querySelector('#lc-btn-matrix')?.addEventListener('click', () => ctx.onOpenSynthesisMatrix?.());
  container.querySelector('#lc-btn-linter')?.addEventListener('click', () => ctx.onOpenBibLinter?.());
  container.querySelector('#lc-btn-report')?.addEventListener('click', () =>
    ctx.onOpenAnnotationReportModal(checkedDocs.length > 0 ? checkedDocs : filteredDocs)
  );

  const btnExplore = container.querySelector<HTMLElement>('#lc-btn-explore');
  btnExplore?.addEventListener('click', () => {
    openPopupBelowButton(btnExplore, [
      {
        label: '📚 Classic Qiqqa 3D Paper Shelf, Stacks & Citation Galaxy',
        iconName: 'book',
        onClick: () => ctx.onOpenShelf3dTab?.(),
      },
      {
        label: '🧠 Local CPU Semantic Search & Copilot',
        iconName: 'sparkles',
        onClick: () => ctx.onOpenCpuAiTab?.(),
      },
      {
        label: '💎 Open in Obsidian Knowledge Vault, Dataview & Canvas',
        iconName: 'notes',
        onClick: () => ctx.onOpenKnowledgeSuiteTab?.('obsidian'),
      },
      {
        label: '🗂 Open in Notion Relational Research Databases',
        iconName: 'matrix',
        onClick: () => ctx.onOpenKnowledgeSuiteTab?.('notion'),
      },
      {
        label: '🃏 Open in Anki & FSRS-6 Mastery Studio',
        iconName: 'cards',
        onClick: () => ctx.onOpenKnowledgeSuiteTab?.('anki'),
      },
      { kind: 'separator' },
      {
        label: 'Explore this library using Qiqqa Expedition',
        iconName: 'expedition',
        onClick: () => ctx.onOpenExpedition(),
      },
      {
        label: 'Explore this library in a Brainstorm',
        iconName: 'brainstorm',
        onClick: () => ctx.onOpenBrainstorm(checkedDocs.length > 0 ? checkedDocs : filteredDocs),
      },
      {
        label: 'Explore this library in a Pivot',
        iconName: 'pivot',
        onClick: ctx.onOpenPivot,
      },
      { kind: 'separator' },
      {
        label: 'Build Literature Synthesis & Comparison Matrix',
        iconName: 'matrix',
        onClick: () => ctx.onOpenSynthesisMatrix?.(),
      },
      {
        label: 'Open Questions–Claims–Evidence (QCE) Discourse Ledger',
        iconName: 'discourse',
        onClick: () => ctx.onOpenDiscourseLedger?.(),
      },
      {
        label: 'ABDC (A* & A) + Nature & Science Local Article Pool',
        iconName: 'journal',
        onClick: () => ctx.onOpenJournalsTab?.(),
      },
      {
        label: 'Audit & Fix Records in BibTeX Integrity Linter',
        iconName: 'lint',
        onClick: () => ctx.onOpenBibLinter?.(),
      },
      {
        label: '🔑 Batch Format BibTeX Citekeys...',
        iconName: 'quote',
        onClick: openCitekeyFormatterNow,
      },
      { kind: 'separator' },
      {
        label: 'Explore Interactive Citation Network',
        iconName: 'citations',
        onClick: ctx.onOpenCitationGraph,
      },
      {
        label: 'Screen Abstracts in Systematic Review (ELAS)',
        iconName: 'review',
        onClick: ctx.onOpenSystematicReview,
      },
    ]);
  });

  container.querySelector('#lc-btn-refs')?.addEventListener('click', ctx.onFindReferences);
  container.querySelector('#lc-btn-dups')?.addEventListener('click', ctx.onOpenDuplicateChecker);

  const btnExport = container.querySelector<HTMLElement>('#lc-btn-export');
  btnExport?.addEventListener('click', () => {
    openPopupBelowButton(btnExport, [
      {
        label: '🌐 Export Interactive Static HTML Research Portfolio (.html)',
        iconName: 'globe',
        onClick: openBibExchangeNow,
      },
      {
        label: '⇄ Export CSL-JSON / CSV Catalog or Paste Import...',
        iconName: 'import',
        onClick: openBibExchangeNow,
      },
      {
        label: '🔑 Batch Format BibTeX Citekey Patterns...',
        iconName: 'quote',
        onClick: openCitekeyFormatterNow,
      },
      { kind: 'separator' },
      { label: 'Export BibTeX records (.bib)', iconName: 'export', onClick: ctx.onExportBibtex },
      { label: 'Export RIS records (.ris)', iconName: 'export', onClick: ctx.onExportRis },
      { label: 'Export Refs to Word (.docx)', iconName: 'word', onClick: ctx.onExportWordDocx },
      {
        label: 'Export Citation / Evidence Matrix (IronCalc .xlsx)',
        iconName: 'sheet',
        onClick: ctx.onExportCitationMatrixExcel,
      },
      {
        label: 'Export Code Annotations (.json)',
        iconName: 'report',
        onClick: ctx.onExportAnnotationsJson,
      },
      { kind: 'separator' },
      {
        label: 'Build Bundle Library (.qiqqa-bundle)',
        iconName: 'book',
        onClick: () =>
          ctx.onExportBundleLibrary
            ? ctx.onExportBundleLibrary()
            : ctx.onExportAnnotationsJson(),
      },
    ]);
  });

  // Search & Persistent Search History (preserving focus & caret across workspace renders!)
  const qInput = container.querySelector<HTMLInputElement>('#lc-quick-search');
  if (qInput) {
    const hist = getSearchHistory();
    if (hist.length > 0) {
      qInput.setAttribute('list', 'lc-search-history-dl');
      const dl = document.createElement('datalist');
      dl.id = 'lc-search-history-dl';
      dl.innerHTML = hist.map((h) => `<option value="${escapeHtml(h)}"></option>`).join('');
      qInput.parentElement?.appendChild(dl);
    }
  }
  qInput?.addEventListener('input', (e) => {
    if ((e as InputEvent).isComposing) return;
    const val = qInput.value;
    const selStart = qInput.selectionStart ?? val.length;
    const selEnd = qInput.selectionEnd ?? val.length;
    ctx.onSearchChange(val);
    const nextInp = document.getElementById('lc-quick-search') as HTMLInputElement | null;
    if (nextInp && document.activeElement !== nextInp) {
      nextInp.focus();
      try {
        nextInp.setSelectionRange(selStart, selEnd);
      } catch {
        // ignore
      }
    }
  });
  qInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      recordSearchHistory(qInput.value);
      ctx.onRunGroundedQa(qInput.value);
    } else if (e.key === 'ArrowDown' && filteredDocs.length > 0) {
      e.preventDefault();
      const catZone = container.querySelector<HTMLElement>('#lc-catalog-zone');
      catZone?.focus({ preventScroll: true });
      selectRowInPlace(filteredDocs[0].id);
    }
  });
  container.querySelector('#lc-ask-qa')?.addEventListener('click', () => {
    if (qInput?.value) recordSearchHistory(qInput.value);
    ctx.onRunGroundedQa(qInput?.value);
  });
  container.querySelector('#lc-search-help')?.addEventListener('click', () =>
    openLuceneSearchHelpModal((q) => ctx.onRunGroundedQa(q))
  );

  const resetAll = () => {
    for (const k of Object.keys(f.facets) as Exclude<FilterExplorerTab, 'sort'>[]) {
      f.facets[k].selected = [];
      f.facets[k].negate = false;
    }
    ctx.onSearchChange('');
    ctx.onRerender();
  };
  container.querySelector('#lc-reset-all')?.addEventListener('click', resetAll);
  container.querySelector('#lc-ov-clear')?.addEventListener('click', resetAll);
  container.querySelector('#lc-ov-expedition')?.addEventListener('click', () => ctx.onOpenExpedition());
  container.querySelector('#lc-ov-brainstorm')?.addEventListener('click', () => ctx.onOpenBrainstorm(filteredDocs));
  container.querySelector('#lc-ov-pivot')?.addEventListener('click', ctx.onOpenPivot);
  container.querySelector('#lc-close-qa')?.addEventListener('click', ctx.onCloseQa);
  container.querySelectorAll<HTMLButtonElement>('[data-qa-open]').forEach((b) =>
    b.addEventListener('click', () => ctx.onOpenDocTab(b.dataset.qaOpen!))
  );
  container.querySelector('#lc-hide-empty')?.addEventListener('click', () => {
    f.hideEmptyBanner = true;
    ctx.onRerender();
  });
  container.querySelector('#lc-hide-bibbanner')?.addEventListener('click', () => {
    f.hideMissingBibBanner = true;
    ctx.onRerender();
  });

  // Wire Left Side-Tabs & Explorer Controls
  container.querySelectorAll<HTMLButtonElement>('[data-lf-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      f.activeSideTab = b.dataset.lfTab as FilterExplorerTab;
      ctx.onRerender();
    })
  );
  wireFilterExplorerEvents(container, f, ctx);

  // Wire Catalog Rows (in-place single click so dblclick ALWAYS fires on 1st double-click!)
  let hoverTimer: number | null = null;
  const removeHoverPopup = () => {
    if (hoverTimer !== null) {
      window.clearTimeout(hoverTimer);
      hoverTimer = null;
    }
    document.getElementById('qiqqa-row-hover-popup')?.remove();
  };

  container.querySelectorAll<HTMLElement>('[data-cat-id]').forEach((rowEl) => {
    const id = rowEl.dataset.catId!;
    const doc = ctx.allDocs.find((x) => x.id === id);
    if (!doc) return;

    rowEl.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement).closest('input, .q-chk-hit')) return;
      // Qiqqa Manual Ch. 4: Shift+Click selects a contiguous range of documents!
      if (ev.shiftKey && currentSelDoc) {
        const idxA = filteredDocs.findIndex((d) => d.id === currentSelDoc!.id);
        const idxB = filteredDocs.findIndex((d) => d.id === id);
        if (idxA >= 0 && idxB >= 0) {
          const [lo, hi] = idxA <= idxB ? [idxA, idxB] : [idxB, idxA];
          const rangeIds = filteredDocs.slice(lo, hi + 1).map((d) => d.id);
          f.checkedDocIds = Array.from(new Set([...f.checkedDocIds, ...rangeIds]));
          ctx.onToast(`Selected range of ${rangeIds.length} documents`);
          ctx.onRerender();
          return;
        }
      }
      if (ev.ctrlKey || ev.metaKey) {
        if (checkedSet.has(id)) f.checkedDocIds = f.checkedDocIds.filter((x) => x !== id);
        else f.checkedDocIds.push(id);
        ctx.onRerender();
        return;
      }
      selectRowInPlace(id);
      container.querySelector<HTMLElement>('#lc-catalog-zone')?.focus({ preventScroll: true });
    });
    rowEl.addEventListener('dblclick', () => {
      removeHoverPopup();
      ctx.onOpenDocTab(id);
    });
    rowEl.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      removeHoverPopup();
      selectRowInPlace(id);
      openLibraryCatalogContextMenu(ev.clientX, ev.clientY, doc, ctx.catalogActions);
    });

    rowEl.addEventListener('mouseenter', (ev) => {
      removeHoverPopup();
      const mx = ev.clientX;
      const my = ev.clientY;
      hoverTimer = window.setTimeout(() => {
        if (!rowEl.isConnected) return;
        showLibraryIndexHoverPopup(mx, my, doc);
      }, 520);
    });
    rowEl.addEventListener('mouseleave', removeHoverPopup);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cat-open]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      removeHoverPopup();
      ctx.onOpenDocTab(b.dataset.catOpen!);
    })
  );
  container.querySelectorAll<HTMLInputElement>('[data-cat-chk]').forEach((chk) =>
    chk.addEventListener('change', (e) => {
      e.stopPropagation();
      const id = chk.dataset.catChk!;
      if (chk.checked) {
        if (!f.checkedDocIds.includes(id)) f.checkedDocIds.push(id);
      } else {
        f.checkedDocIds = f.checkedDocIds.filter((x) => x !== id);
      }
      ctx.onRerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-cat-fav]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const d = ctx.allDocs.find((x) => x.id === b.dataset.catFav);
      if (d) {
        d.is_favourite = !d.is_favourite;
        ctx.onMutateDoc(d);
        ctx.onRerender();
      }
    })
  );
  container.querySelectorAll<HTMLElement>('[data-cat-swatch]').forEach((sw) =>
    sw.addEventListener('click', (e) => {
      e.stopPropagation();
      const d = ctx.allDocs.find((x) => x.id === sw.dataset.catSwatch);
      ctx.onOpenExpedition(d);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-look-inside]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = b.dataset.lookInside!;
      if (f.expandedLookInsideIds.includes(id)) {
        f.expandedLookInsideIds = f.expandedLookInsideIds.filter((x) => x !== id);
      } else {
        f.expandedLookInsideIds.push(id);
      }
      ctx.onRerender();
    })
  );

  // Keyboard navigation in catalog: ArrowUp/ArrowDown select rows, Enter opens paper, Ctrl+A selects all
  container.querySelector<HTMLElement>('#lc-catalog-zone')?.addEventListener('keydown', (e) => {
    const tgtTag = (e.target as HTMLElement | null)?.tagName;
    if (tgtTag === 'INPUT' || tgtTag === 'TEXTAREA' || tgtTag === 'SELECT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      f.checkedDocIds = filteredDocs.map((d) => d.id);
      ctx.onToast(`Selected all ${filteredDocs.length} documents in view`);
      ctx.onRerender();
      return;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && filteredDocs.length > 0) {
      e.preventDefault();
      const curIdx = currentSelDoc ? filteredDocs.findIndex((d) => d.id === currentSelDoc!.id) : -1;
      const nextIdx =
        e.key === 'ArrowDown'
          ? Math.min(filteredDocs.length - 1, curIdx + 1)
          : Math.max(0, curIdx <= 0 ? 0 : curIdx - 1);
      const nextDoc = filteredDocs[nextIdx];
      if (nextDoc) {
        selectRowInPlace(nextDoc.id);
        container
          .querySelector<HTMLElement>(`[data-cat-id="${CSS.escape(nextDoc.id)}"]`)
          ?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (e.key === 'Enter' && currentSelDoc) {
      e.preventDefault();
      removeHoverPopup();
      ctx.onOpenDocTab(currentSelDoc.id);
    }
  });
}

function renderActiveFilterTabHtml(f: LibraryFilterState, ctx: QiqqaLibraryCtx): string {
  if (f.activeSideTab === 'sort') {
    const sortItems: { key: QiqqaSortField; label: string }[] = [
      { key: 'score', label: 'Search Score' },
      { key: 'title', label: 'Title' },
      { key: 'author', label: 'Author' },
      { key: 'year', label: 'Year' },
      { key: 'rating', label: 'Rating' },
      { key: 'favourite', label: 'Favourite' },
      { key: 'stage', label: 'Reading Stage' },
      { key: 'last_read', label: 'Date Last Read' },
      { key: 'added', label: 'Date Added' },
      { key: 'cited', label: 'Date Last Cited' },
      { key: 'has_pdf', label: 'Has PDF' },
      { key: 'has_bibtex', label: 'Has BibTeX' },
      { key: 'pages', label: 'Page Count' },
    ];
    return `
      <div style="padding:6px 8px;font-weight:700;border-bottom:1px solid var(--q-verydark);background:var(--q-light);">
        Sort your library by:
      </div>
      <div class="sort-menu-list">
        ${sortItems
          .map((it) => {
            const active = f.sortField === it.key;
            return `<button class="sort-menu-item ${active ? 'active' : ''}" data-sort-key="${it.key}">
              <span>${escapeHtml(it.label)}</span>
              <span>${active ? (f.sortAsc ? '▲' : '▼') : ''}</span>
            </button>`;
          })
          .join('')}
      </div>
    `;
  }

  const tab = f.activeSideTab;
  const facet = f.facets[tab];
  const counts = new Map<string, number>();
  if (tab === 'stage') {
    for (const st of QIQQA_READING_STAGES) counts.set(st, 0);
  }
  ctx.allDocs.forEach((d, idx) => {
    const vals = docFacetValues(d, idx, tab, ctx.getExtra(d), ctx.themes);
    for (const v of vals) {
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
  });

  let entries = Array.from(counts.entries());
  if (facet.termFilter.trim()) {
    const needles = facet.termFilter
      .toLowerCase()
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    entries = entries.filter(([k]) => needles.some((n) => k.toLowerCase().includes(n)));
  }
  entries.sort((a, b) =>
    facet.sortAlpha ? a[0].localeCompare(b[0]) : b[1] - a[1] || a[0].localeCompare(b[0])
  );

  // Qiqqa Manual Ch. 4: Hierarchical Co-Occurring Tag Drill-Down Tree!
  // When a tag is selected, compute co-occurring sub-tags across matching docs and expand indented beneath it.
  const renderEntryWithSubTree = (val: string, cnt: number): string => {
    const isSel = facet.selected.includes(val);
    let childHtml = '';
    if (isSel && (tab === 'tags' || tab === 'autotags') && val !== '(untagged)' && val !== '(none)') {
      const coCounts = new Map<string, number>();
      ctx.allDocs.forEach((d, idx) => {
        const vals = docFacetValues(d, idx, tab, ctx.getExtra(d), ctx.themes);
        if (vals.includes(val)) {
          for (const other of vals) {
            if (other !== val && other !== '(untagged)' && other !== '(none)') {
              coCounts.set(other, (coCounts.get(other) ?? 0) + 1);
            }
          }
        }
      });
      const coRows = Array.from(coCounts.entries()).sort((a, b) => b[1] - a[1]);
      if (coRows.length > 0) {
        childHtml = `<div class="tag-tree-children">
          ${coRows
            .map(([subTag, subCnt]) => {
              const subSel = facet.selected.includes(subTag);
              return `<button class="explorer-item tag-tree-child ${subSel ? 'selected' : ''}" data-exp-subtag="${escapeHtml(subTag)}" title="Co-occurring sub-tag under '${escapeHtml(val)}' — click to drill down (AND)">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">↳ ${escapeHtml(subTag)}</span>
                <span style="color:var(--q-muted);font-size:max(11px, calc(10px * var(--q-fs, 1)));">(${subCnt})</span>
              </button>`;
            })
            .join('')}
        </div>`;
      }
    }
    return `
      <button class="explorer-item ${isSel ? 'selected' : ''}" data-exp-val="${escapeHtml(val)}" title="Click to filter; Ctrl+Click to combine multiple terms">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${isSel && (tab === 'tags' || tab === 'autotags') ? '▾ ' : ''}${escapeHtml(val)}</span>
        <span style="color:var(--q-muted);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">(${cnt})</span>
      </button>
      ${childHtml}
    `;
  };

  return `
    <div class="explorer-bool-bar">
      <button class="aug-small-btn" id="exp-refresh" style="padding:1px 4px;" title="Refresh explorer">↻</button>
      <label><input type="radio" name="exp-op" value="AND" ${facet.op === 'AND' ? 'checked' : ''}/>AND</label>
      <label><input type="radio" name="exp-op" value="OR" ${facet.op === 'OR' ? 'checked' : ''}/>OR</label>
      <label><input type="checkbox" id="exp-not" ${facet.negate ? 'checked' : ''}/>NOT</label>
      <label><input type="checkbox" id="exp-sort" ${facet.sortAlpha ? 'checked' : ''}/>Sort?</label>
    </div>
    ${
      tab === 'autotags'
        ? `<div style="display:flex;gap:3px;padding:3px 4px;border-bottom:1px solid var(--q-verydark);">
            <button class="aug-small-btn" id="exp-at-regen" style="flex:1;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">Refresh AutoTags</button>
            <button class="aug-small-btn" id="exp-at-lists" style="flex:1;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">Black/Whitelist</button>
          </div>`
        : ''
    }
    <div class="explorer-list">
      ${entries.map(([val, cnt]) => renderEntryWithSubTree(val, cnt)).join('')}
    </div>
    <div class="explorer-bottom-filter">
      <input id="exp-term-filter" aria-label="Filter Expedition terms" value="${escapeHtml(facet.termFilter)}" placeholder="Enter keywords to filter..." />
      ${
        facet.selected.length > 0
          ? `<button class="aug-small-btn" id="exp-clear-tab" style="padding:1px 5px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">Clr</button>`
          : ''
      }
    </div>
  `;
}

function wireFilterExplorerEvents(
  container: HTMLElement,
  f: LibraryFilterState,
  ctx: QiqqaLibraryCtx
) {
  container.querySelectorAll<HTMLButtonElement>('[data-sort-key]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = b.dataset.sortKey as QiqqaSortField;
      if (f.sortField === k) f.sortAsc = !f.sortAsc;
      else {
        f.sortField = k;
        f.sortAsc = k === 'title' || k === 'author';
      }
      ctx.onRerender();
    })
  );

  if (f.activeSideTab === 'sort') return;
  const facet = f.facets[f.activeSideTab];

  container.querySelector('#exp-refresh')?.addEventListener('click', () => ctx.onRerender());
  container.querySelectorAll<HTMLInputElement>('input[name="exp-op"]').forEach((r) =>
    r.addEventListener('change', () => {
      facet.op = r.value as 'AND' | 'OR';
      ctx.onRerender();
    })
  );
  container.querySelector<HTMLInputElement>('#exp-not')?.addEventListener('change', (e) => {
    facet.negate = (e.target as HTMLInputElement).checked;
    ctx.onRerender();
  });
  container.querySelector<HTMLInputElement>('#exp-sort')?.addEventListener('change', (e) => {
    facet.sortAlpha = (e.target as HTMLInputElement).checked;
    ctx.onRerender();
  });
  container.querySelector('#exp-at-regen')?.addEventListener('click', ctx.onRefreshAutoTags);
  container.querySelector('#exp-at-lists')?.addEventListener('click', ctx.onOpenAutoTagListsModal);

  container.querySelectorAll<HTMLButtonElement>('[data-exp-val]').forEach((btn) =>
    btn.addEventListener('click', (ev) => {
      const val = btn.dataset.expVal!;
      if (ev.ctrlKey || ev.metaKey) {
        if (facet.selected.includes(val)) {
          facet.selected = facet.selected.filter((x) => x !== val);
        } else {
          facet.selected.push(val);
        }
      } else {
        if (facet.selected.length === 1 && facet.selected[0] === val) {
          facet.selected = [];
        } else {
          facet.selected = [val];
        }
      }
      ctx.onRerender();
    })
  );

  // Hierarchical Co-Occurring Sub-Tag Drill-Down click handler!
  container.querySelectorAll<HTMLButtonElement>('[data-exp-subtag]').forEach((btn) =>
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const sub = btn.dataset.expSubtag!;
      facet.op = 'AND';
      if (facet.selected.includes(sub)) {
        facet.selected = facet.selected.filter((x) => x !== sub);
      } else {
        facet.selected.push(sub);
      }
      ctx.onRerender();
    })
  );

  const tf = container.querySelector<HTMLInputElement>('#exp-term-filter');
  tf?.addEventListener('input', (ev) => {
    if ((ev as InputEvent).isComposing) return;
    const caretStart = tf.selectionStart ?? tf.value.length;
    const caretEnd = tf.selectionEnd ?? caretStart;
    facet.termFilter = tf.value;
    ctx.onRerender();
    const nextTf = document.getElementById('exp-term-filter') as HTMLInputElement | null;
    if (nextTf) {
      nextTf.focus();
      nextTf.setSelectionRange(caretStart, caretEnd);
    }
  });
  container.querySelector('#exp-clear-tab')?.addEventListener('click', () => {
    facet.selected = [];
    facet.negate = false;
    ctx.onRerender();
  });
}

function showLibraryIndexHoverPopup(x: number, y: number, doc: DocRecord) {
  document.getElementById('qiqqa-row-hover-popup')?.remove();
  const pop = document.createElement('div');
  pop.id = 'qiqqa-row-hover-popup';
  pop.className = 'qiqqa-hover-popup';
  pop.innerHTML = `
    <div class="qiqqa-hover-head">
      <div style="font-weight:700;font-size:12.5px;">${escapeHtml(doc.title)}</div>
      <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));margin-top:2px;">
        <strong>${doc.year ?? 'n.d.'}</strong> · ${escapeHtml(doc.authors_display)}
      </div>
      ${doc.venue ? `<div style="font-style:italic;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(doc.venue)}</div>` : ''}
    </div>
    <div style="padding:8px 10px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.45;max-height:180px;overflow:hidden;">
      ${escapeHtml((doc.abstract_text || 'No abstract captured yet.').slice(0, 420))}
    </div>
  `;
  document.body.appendChild(pop);
  const r = pop.getBoundingClientRect();
  pop.style.left = `${Math.min(x + 18, window.innerWidth - r.width - 12)}px`;
  pop.style.top = `${Math.min(y + 14, window.innerHeight - r.height - 12)}px`;
}
