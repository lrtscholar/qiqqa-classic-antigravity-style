// 1-for-1 Port of Qiqqa/DocumentLibrary/LibraryControl.xaml:
// - Top AugmentedToolBarTray (Add PDFs ▾, Sync ▾ | BibTeX Sniffer, Annotation Report, Explore ▾,
//   Find References, Find Duplicates | Export ▾ | Tutorial + Right Quick Search & ? Help)
// - Left CollapsibleRegion (250px): LibraryFilterControl with 10 Vertical Side-Tabs (Sort, Tags,
//   AutoTags, Author, Publication, Stage, Year, Rating, Theme, Type) + AND / OR / NOT boolean explorer
// - Center: LibraryFilterOverviewControl + LibraryCatalogOverviewControl rows (Gold % score + Look Inside,
//   CheckBox multi-select, Theme Swatch, Hover Preview Popup, Right-Click LibraryCatalogPopup)
// - Right CollapsibleRegion (300px): DocumentMetadataControlsPanel (Properties | Annotations | Preview)
//   OR MultipleDocumentsSelectedPanel when 2+ documents are checked!
import { DOC_IDS_MIME } from './drag_mime';
import { quickCopyDragData, warmQuickCopyDrag } from './quick_copy_drag';
import type { DocRecord, ExpeditionThemeDto, GroundedExcerptDto, LibraryRecord } from './bridge';
import {
  loadSmartCollections,
  openUniversalBibExchangeModal,
  saveSmartCollections,
} from './home_library_reader_pro';
import { mountAdaptiveSidebarStage, orderAndFilterSections } from './theme_and_layout';
import {
  escapeHtml,
  openLibraryCatalogContextMenu,
  openLuceneSearchHelpModal,
  renderDocumentMetadataControlsPanel,
  renderMultipleDocumentsSelectedPanel,
  type CatalogContextActions,
  type DocExtraUserMeta,
} from './qiqqa_widgets';
import { getSearchHistory, recordSearchHistory } from './synthetic_pdf';
import {
  renderActiveFilterTabHtml,
  showLibraryIndexHoverPopup,
  wireFilterExplorerEvents,
} from './qiqqa_library_explorer';
import { applyLibraryFilters, type FilterExplorerTab, type LibraryFilterState, type QiqqaSortField } from './qiqqa_library_filters';
import { renderLibraryScreenFrame, renderLibraryCatalogHtml } from './qiqqa_library_layout';
import { wireLibraryAddAndSyncMenus, wireLibraryExploreAndExportMenus } from './qiqqa_library_toolbar';
import { loadLibraryViewPrefs } from './library_view_prefs';
import { libraryRowHeight, TABLE_WINDOW_ROWS, windowStartForScroll } from './library_table_view';
import { applySavedFacets, captureSmartView } from './library_smart_ui';
import { openCitekeyPatternNow, openRenamedExportNow, wireLibraryParityFeatures } from './qiqqa_library_parity';
import type { ParsedBibRecord } from './bib_formats';
import type { MergePlan } from './library_dupes_core';
import { html, rawHtml, setHtml } from './html_util';
import type { LibraryScope } from './library_collections';
import { pushConnectorHints } from './connector_hints';
import { loadColoredTags, loadLibraryModelPrefs, toggleColoredTagPlan } from './library_model_prefs';
import {
  openAddToCollectionDialog,
  renderLibraryTreeHtml,
  scopeLabel,
  scopePredicate,
  wireLibraryTree,
  type LibraryModelActions,
} from './library_tree_ui';
import { mountTrashView } from './library_trash_ui';
import { mountItemPaneExtras, openRelatePicker, openTagColorDialog } from './library_item_pane';
import { attachmentMenuItems } from './attachments_ui';
import { openItemEditor } from './item_editor_ui';
import { itemOf } from './csl_item';
import { removeDocsFromCollection, getCollection } from './library_collections';
import { advancedContext, advancedPredicate, openAdvancedSearchDialog } from './adv_search_ui';
import { compileToQuery, describeGroup, newGroup, normalizeGroup, parseQueryToGroup } from './adv_search_core';
import { decorateFullTextRows, mountQuickSearchStatus, quickSearchOptions, scheduleQuickSearch, wireQuickSearch } from './quick_search_ui';
import { withFullTextDocuments } from './fulltext_search';
import { isZoteroLayout, loadZoteroLayoutPrefs, reconcileTreeSelection, selectTreeRows, withSecondarySort, type TreeGesture, type ZoteroPrimarySort } from './zotero_layout_core';
import { openPopupMenuAt, type PopupMenuEntry } from './qiqqa_widgets_core';
import { rerenderLibraryTable } from './library_interactions';
import { mountZoteroItemPane, renderZoteroLibraryFrame, type ZoteroFrameOpts } from './zotero_layout_ui';

export interface QiqqaLibraryCtx {
  isNovice: boolean;
  touchMode: boolean;
  activeLibrary: LibraryRecord | undefined;
  allDocs: DocRecord[];
  catalogLoad?: 'loading' | 'ready' | 'error' | null;
  onRetryCatalog?: () => void;
  libraryId: string;
  selectedDocId: string;
  /** Look up a paper again at action time in the library which owns this pane. */
  resolveDocument: (id: string) => DocRecord | null;
  searchQuery: string;
  filters: LibraryFilterState;
  themes: ExpeditionThemeDto[] | undefined;
  groundedDrawerOpen: boolean;
  groundedExcerpts: GroundedExcerptDto[];
  marginNotes: Record<string, string[]>;
  getExtra: (d: DocRecord) => DocExtraUserMeta;

  onRerender: () => void;
  onSearchInput: (q: string) => void;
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
  onOpenSniffer: (doc: DocRecord) => void;
  onOpenAnnotationReportModal: (docs: DocRecord[]) => void;
  onOpenExpedition: (doc?: DocRecord) => void;
  onOpenBrainstorm: (docs?: DocRecord[]) => void;
  onOpenPivot: () => void;
  onOpenCitationGraph: () => void;
  onOpenSystematicReview: () => void;
  onFindReferences: (doc: DocRecord) => void;
  onOpenDuplicateChecker: () => void;
  onExportBibtex: () => void;
  onExportRis: () => void;
  onExportWordDocx: () => void;
  onExportCitationMatrixExcel: () => void;
  onExportAnnotationsJson: (docs: DocRecord[]) => void;
  onExportBundleLibrary?: () => void;
  onOpenManualTab?: () => void;
  onOpenSynthesisMatrix?: () => void;
  onOpenResearchStudio?: (selected: DocRecord[]) => void;
  onOpenDiscourseLedger?: () => void;
  onOpenBibLinter?: () => void;
  /** Create Bibliography dialog for these papers (label describes them). */
  onCreateBibliography?: (docs: DocRecord[], label: string) => void;
  /** Scan a LaTeX .aux / .tex or Markdown manuscript for citekeys. */
  onScanManuscript?: () => void;
  onOpenJournalsTab?: () => void;
  onOpenShelf3dTab?: () => void;
  onOpenCpuAiTab?: () => void;
  onOpenKnowledgeSuiteTab?: (sub: 'obsidian' | 'notion' | 'anki') => void;
  onImportParsedRecords?: (items: ParsedBibRecord[]) => void;
  onImportBibliographyFile: () => void;
  /** Look up a DOI / ISBN / PMID / arXiv ID for `doc`, or add a new reference when null. */
  onLookupIdentifier: (doc: DocRecord | null) => void;
  onRemoveTags: (doc: DocRecord, tags: string[]) => void;
  /** Deletes without asking (the caller has confirmed). */
  onDeleteDocs: (docs: DocRecord[]) => void;
  onApplyMerge: (plan: MergePlan, others: DocRecord[]) => void;
  onExportRenamedFiles: (items: { doc: DocRecord; fileName: string }[]) => void;
  onRefreshAutoTags: () => void;
  onOpenAutoTagListsModal: () => void;
  onAttachFileToVanilla: (doc: DocRecord, stillCurrent?: () => boolean) => void;
  onAutoFindBibtex: (doc: DocRecord) => void;
  onToast: (msg: string) => void;
  /** Opens the item at the library's OpenURL resolver (Library lookup). */
  onLibraryLookup?: (doc: DocRecord) => void;

  // Right-click context menu delegation
  catalogActions: CatalogContextActions;
  /** Collections, special views, trash, retraction check and item data (main_library_model.ts). */
  libraryModel: LibraryModelActions;
  /** Papers in the trash (for the collections pane count). */
  trashCount: number;
}

const ZOTERO_PRIMARY: Partial<Record<QiqqaSortField, ZoteroPrimarySort>> = {
  title: 'title', author: 'author', date: 'date', year: 'year', added: 'added',
  modified: 'modified', itemtype: 'itemtype', venue: 'venue', attachment: 'attachment',
};

export function renderQiqqaLibraryScreen(container: HTMLElement, ctx: QiqqaLibraryCtx) {
  const f = ctx.filters;
  if (f.checkedLibraryId !== undefined && f.checkedLibraryId !== ctx.libraryId) f.checkedDocIds = [];
  f.checkedLibraryId = ctx.libraryId;
  const lm = ctx.libraryModel;
  const modelPrefs = loadLibraryModelPrefs();
  const scope: LibraryScope = f.scope ?? { kind: 'library' };
  if (scope.kind === 'collection' && !getCollection(scope.id)) f.scope = { kind: 'library' };
  pushConnectorHints(f.scope?.kind === 'collection' ? f.scope.id : null, ctx.activeLibrary?.id);
  const setScope = (next: LibraryScope) => {
    f.scope = next;
    f.tableWindow = null;
    if (next.kind === 'trash') void lm.refreshTrash().then(ctx.onRerender);
    ctx.onRerender();
  };
  const smartCols = loadSmartCollections();
  // Trash mounts its own records. A null scope predicate normally means all live
  // papers, which would let a stale selection leak into reports from Trash.
  const inTrash = f.scope?.kind === 'trash';
  const inScope = scopePredicate(f.scope, modelPrefs, lm);
  const search = quickSearchOptions(ctx.searchQuery, ctx.activeLibrary?.id, ctx.onRerender);
  const docs = withFullTextDocuments(ctx.allDocs, search.result);
  if (docs !== ctx.allDocs) ctx = { ...ctx, allDocs: docs };
  const mountSearchResults = (host: HTMLElement) => {
    if (!search.result) return;
    decorateFullTextRows(host, search.result.hits, ctx.onOpenDocTab);
    mountQuickSearchStatus(host, search.result, ctx.allDocs, { rerender: ctx.onRerender, onToast: ctx.onToast });
  };
  let rows = inTrash ? [] : applyLibraryFilters(
    ctx.allDocs,
    ctx.searchQuery,
    f,
    ctx.getExtra,
    ctx.themes,
    search
  ).filter((r) => !inScope || inScope(r.doc));
  const advCtx = advancedContext(ctx.getExtra, lm.notesCount);
  const advPred = advancedPredicate(f.advanced, advCtx);
  if (advPred) rows = rows.filter(({ doc }) => advPred(doc));
  // The table, arrow keys, Quick Look, Shift ranges and exports all use this order.
  const zotero = isZoteroLayout();
  if (zotero) {
    rows = withSecondarySort(rows, ZOTERO_PRIMARY[f.sortField] ?? null, loadZoteroLayoutPrefs().secondarySort, ctx.getExtra);
  }
  const filteredDocs = rows.map((r) => r.doc);
  const visible = zotero ? filteredDocs.map((d) => d.id) : [];
  const scopeId = scope.kind === 'collection' ? `collection:${scope.id}` : scope.kind;
  f.treeSelection = zotero
    ? reconcileTreeSelection(visible, ctx.selectedDocId, ctx.libraryId, scopeId, f.treeSelection)
    : undefined;
  const sel = f.treeSelection ? filteredDocs.find((d) => d.id === f.treeSelection?.current) ?? null
    : filteredDocs.find((d) => d.id === ctx.selectedDocId) ?? filteredDocs[0] ?? null;
  f.classicCurrent = !zotero && sel ? { libraryId: ctx.libraryId, id: sel.id } : undefined;
  let currentSelDoc = sel;
  const currentDoc = () => currentSelDoc && container.isConnected && f.scope?.kind !== 'trash'
    ? ctx.resolveDocument(currentSelDoc.id) : null;
  const checkedSet = new Set(inTrash ? [] : f.treeSelection?.ids ?? f.checkedDocIds);
  const single = () => zotero && checkedSet.size !== 1 ? null : currentDoc();
  const checked = () => (zotero ? filteredDocs : ctx.allDocs).filter((d) => checkedSet.has(d.id));
  const checkedDocs = checked();

  const activeFilterParts: string[] = [];
  if (f.scope && f.scope.kind !== 'library' && f.scope.kind !== 'trash') activeFilterParts.push(`In ${scopeLabel(f.scope)}`);
  if (ctx.searchQuery.trim()) activeFilterParts.push(`Query "${ctx.searchQuery.trim()}"`);
  if (advPred && f.advanced) activeFilterParts.push(`Conditions: ${describeGroup(f.advanced)}`);
  for (const [k, v] of Object.entries(f.facets)) {
    if (v.selected.length > 0) {
      activeFilterParts.push(
        `${v.negate ? 'NOT ' : ''}${k}: ${v.selected.join(` ${v.op} `)}`
      );
    }
  }

  const duplicateIds = lm.duplicateIds();
  const duplicateCount = ctx.allDocs.filter((doc) => duplicateIds.has(doc.id)).length;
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
  ].filter((t) => modelPrefs.showAutomaticTags || t.id !== 'autotags') as { id: FilterExplorerTab; label: string }[];
  let rightVisibleTabs: ('properties' | 'annotations' | 'preview')[] = [
    'properties',
    'annotations',
    'preview',
  ];
  // The optional Zotero-familiar layout draws its own panes; the wiring below is shared.
  const zoteroOpts: ZoteroFrameOpts = {
    ctx, f, rows, currentDoc, checkedSet, checked, setScope, lm, filteredDocs, selectRow: selectAndReveal,
    duplicateCount,
    mountTrash: (host) => mountTrashView(host, lm, setScope),
  };
  if (zotero) {
    renderZoteroLibraryFrame(container, zoteroOpts);
    const center = container.querySelector<HTMLElement>('#lc-catalog-zone');
    if (center && f.scope?.kind !== 'trash') mountSearchResults(center);
  } else {
  renderLibraryScreenFrame({ activeFilterParts, container, ctx });
  const centerCatalogHtml = renderLibraryCatalogHtml({ activeFilterParts, checkedSet, ctx, f, missingBibCount, rows, sel, smartCols, view: loadLibraryViewPrefs() });
  const stageRoot = container.querySelector<HTMLElement>('#lc-adaptive-stage')!;
  mountAdaptiveSidebarStage(stageRoot, {
    viewKind: 'library',
    onLayoutMutated: ctx.onRerender,
    mountCenter: (centerHost) => {
      if (f.scope?.kind === 'trash') mountTrashView(centerHost, lm, setScope);
      else {
        centerHost.innerHTML = centerCatalogHtml;
        mountSearchResults(centerHost.querySelector<HTMLElement>('#lc-catalog-zone') ?? centerHost);
      }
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
          setHtml(bodyHost, html`
            <div class="lm-left-col">
              <div class="lm-tree-host" id="lm-tree-host">${renderLibraryTreeHtml({ scope: f.scope, docs: ctx.allDocs, trashCount: ctx.trashCount, duplicateCount, lastRead: lm.lastRead })}</div>
              <div class="is-2eda1da side-tabbed-layout">
                ${stripOnRight ? rawHtml(explorerHtml + stripHtml) : rawHtml(stripHtml + explorerHtml)}
              </div>
            </div>`);
          wireLibraryTree(bodyHost.querySelector<HTMLElement>('#lm-tree-host')!, {
            act: lm,
            scope: f.scope,
            setScope,
            checkedDocs: () => ctx.allDocs.filter((d) => f.checkedDocIds.includes(d.id)),
            docsInView: () => filteredDocs,
            findDocs: (ids) => ctx.allDocs.filter((d) => ids.includes(d.id)),
            allDocs: () => ctx.allDocs,
            openTagColors: () => openTagColorDialog(Array.from(new Set(ctx.allDocs.flatMap((d) => d.tags))).sort(), ctx.onRerender),
          });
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
          setHtml(bodyHost, html`<div class="lm-right-col"><div id="lm-item-pane-host" class="lm-item-pane-host"></div><div class="is-5839f64" id="lc-right-meta-host"></div></div>`);
          const rightHost = bodyHost.querySelector<HTMLElement>('#lc-right-meta-host')!;
          mountRightInspector(rightHost, sel);
        },
      },
    ],
  });
  }

  function mountRightInspector(rightHost: HTMLElement | null, targetDoc: DocRecord | null) {
    if (!rightHost) return;
    const curChecked = inTrash ? [] : ctx.allDocs.filter((d) => f.checkedDocIds.includes(d.id));
    if (curChecked.length >= 2) {
      renderMultipleDocumentsSelectedPanel(rightHost, curChecked, (mutator, summary) => {
        for (const d of curChecked) {
          const before = [...d.tags];
          const added = mutator(d);
          ctx.onMutateDoc(d, Array.isArray(added) ? added : undefined);
          const removed = before.filter((t) => !d.tags.includes(t));
          if (removed.length) ctx.onRemoveTags(d, removed);
        }
        ctx.onToast(summary);
        ctx.onRerender();
      });
    } else {
      const paneHost = rightHost.parentElement?.querySelector<HTMLElement>('#lm-item-pane-host');
      if (paneHost) {
        if (targetDoc) {
          mountItemPaneExtras(paneHost, {
            doc: targetDoc,
            allDocs: ctx.allDocs,
            extra: ctx.getExtra(targetDoc),
            act: lm,
            setScope,
            selectDoc: (id) => {
              ctx.onSelectDoc(id, true);
              ctx.onRerender();
            },
          });
        } else setHtml(paneHost, html``);
      }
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
        onAttachFileToVanilla: (doc) => ctx.onAttachFileToVanilla(doc, () => {
          const live = currentDoc();
          return live?.id === doc.id && live.doc_kind === 'vanilla';
        }),
        onOpenDocAtPage: (id, p) => ctx.onOpenDocTab(id, p),
        onToast: ctx.onToast,
      });
    }
  }

  const selectRowInPlace = (id: string, gesture: TreeGesture = 'only') => {
    if (!container.isConnected) return;
    if (zotero && f.treeSelection) {
      const next = selectTreeRows(visible, f.treeSelection, id, gesture);
      f.treeSelection = next;
      checkedSet.clear();
      for (const key of next.ids) checkedSet.add(key);
      currentSelDoc = filteredDocs.find((d) => d.id === next.current) ?? null;
      if (currentSelDoc) ctx.onSelectDoc(currentSelDoc.id, true);
      mountZoteroItemPane(container, currentSelDoc, zoteroOpts);
      return;
    }
    const doc = filteredDocs.find((x) => x.id === id);
    if (!doc || !container.isConnected) return;
    currentSelDoc = doc;
    f.classicCurrent = { libraryId: ctx.libraryId, id };
    f.metaPanel.previewPage = 1;
    container.querySelectorAll<HTMLElement>('[data-cat-id]').forEach((el) => {
      const current = el.dataset.catId === id;
      el.classList.toggle('selected', current);
      if (current) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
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

  const openCitekeyFormatterNow = () => openCitekeyPatternNow(ctx, checkedDocs.length > 0 ? checkedDocs : filteredDocs);
  const openRenamedExport = () => openRenamedExportNow(ctx, checkedDocs.length > 0 ? checkedDocs : filteredDocs);

  // Smart Dynamic Collections bindings
  container.querySelectorAll<HTMLButtonElement>('[data-lc-smart]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const sc = smartCols.find((x) => x.id === btn.dataset.lcSmart);
      if (!sc) return;
      // A saved search runs over the whole library.
      f.scope = { kind: 'library' };
      for (const k of Object.keys(f.facets) as Exclude<FilterExplorerTab, 'sort'>[]) {
        f.facets[k].selected = [];
        f.facets[k].negate = false;
      }
      if (sc.facets) applySavedFacets(sc, f);
      // Conditions the query language cannot express are applied as a filter.
      const adv = normalizeGroup(sc.advanced);
      const advancedQuery = adv ? compileToQuery(adv) : null;
      f.advanced = adv && advancedQuery === null ? adv : undefined;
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
      ctx.onSearchChange(advancedQuery ?? (sc.query || ''));
      ctx.onRerender();
    })
  );
  container.querySelector('#lc-save-smart')?.addEventListener('click', () => {
    const q = ctx.searchQuery.trim();
    if (!q && !activeFilterParts.length) return;
    const cols = loadSmartCollections();
    cols.push({
      id: `sc-${Date.now()}`,
      name: `🔖 ${(q || activeFilterParts.join(' · ')).slice(0, 22)}`,
      ...captureSmartView(q, f),
      ...(f.advanced ? { advanced: f.advanced } : {}),
    });
    saveSmartCollections(cols);
    ctx.onToast(`Saved smart collection "${q || activeFilterParts.join(' · ')}" (search and filters).`);
    ctx.onRerender();
  });
  container.querySelector('#lc-batch-citekeys')?.addEventListener('click', openCitekeyFormatterNow);
  container.querySelector('#lc-bib-exchange')?.addEventListener('click', openBibExchangeNow);
  container.querySelector('#lc-btn-shelf3d')?.addEventListener('click', () => ctx.onOpenShelf3dTab?.());
  container.querySelector('#lc-btn-cpu-ai')?.addEventListener('click', () => ctx.onOpenCpuAiTab?.());
  wireLibraryAddAndSyncMenus({ container, ctx, openBibExchangeNow });

  const forCurrentPaper = (action: (doc: DocRecord) => void) => () => {
    const doc = currentDoc();
    if (doc) action(doc);
    else ctx.onToast('Select one paper in this view.');
  };
  container.querySelector('#lc-btn-sniffer')?.addEventListener('click', forCurrentPaper(ctx.onOpenSniffer));
  container.querySelector('#lc-banner-sniffer')?.addEventListener('click', forCurrentPaper(ctx.onOpenSniffer));
  container.querySelector('#lc-btn-refs')?.addEventListener('click', forCurrentPaper(ctx.onFindReferences));
  container.querySelector('#lc-btn-matrix')?.addEventListener('click', () => ctx.onOpenSynthesisMatrix?.());
  container.querySelector('#lc-btn-linter')?.addEventListener('click', () => ctx.onOpenBibLinter?.());
  if (inTrash) {
    for (const button of container.querySelectorAll<HTMLButtonElement>('#lc-btn-report, #lc-btn-export, #lc-bib-exchange')) {
      button.disabled = true;
      button.title = 'Restore a paper or select a different view to export.';
    }
  }
  container.querySelector('#lc-btn-report')?.addEventListener('click', () =>
    ctx.onOpenAnnotationReportModal(checkedDocs.length > 0 ? checkedDocs : filteredDocs)
  );
  wireLibraryExploreAndExportMenus({ checkedDocs, container, ctx, filteredDocs, openBibExchangeNow, openCitekeyFormatterNow, openRenamedExport });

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
  // The list refreshes once typing rests, so a large library never slows the keyboard down.
  const applySearch = (val: string) => {
    const live = document.getElementById('lc-quick-search') as HTMLInputElement | null;
    const hadFocus = document.activeElement === live;
    const selStart = live?.selectionStart ?? val.length;
    const selEnd = live?.selectionEnd ?? val.length;
    const typed = live?.value ?? val;
    ctx.onSearchChange(val);
    const nextInp = document.getElementById('lc-quick-search') as HTMLInputElement | null;
    if (nextInp && hadFocus && document.activeElement !== nextInp) {
      // Keep what was typed while the list refreshed.
      if (nextInp.value !== typed) nextInp.value = typed;
      nextInp.focus();
      try {
        nextInp.setSelectionRange(selStart, selEnd);
      } catch {
        // ignore
      }
    }
    if (nextInp && typed !== val) scheduleQuickSearch(typed, applySearch);
  };
  qInput?.addEventListener('input', (e) => {
    ctx.onSearchInput(qInput.value);
    if ((e as InputEvent).isComposing) return;
    scheduleQuickSearch(qInput.value, applySearch);
  });
  wireQuickSearch(container, ctx.onRerender);
  qInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      if (qInput.value !== ctx.searchQuery) scheduleQuickSearch(qInput.value, applySearch, true);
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
    if (qInput && qInput.value !== ctx.searchQuery) scheduleQuickSearch(qInput.value, applySearch, true);
    if (qInput?.value) recordSearchHistory(qInput.value);
    ctx.onRunGroundedQa(qInput?.value);
  });
  container.querySelector('#lc-adv-search')?.addEventListener('click', () => {
    // Start from the conditions in force, else from the words in the search box.
    const initial = f.advanced ?? parseQueryToGroup(ctx.searchQuery) ?? newGroup();
    openAdvancedSearchDialog({
      initial,
      docs: ctx.allDocs,
      ctx: advCtx,
      smartCollections: loadSmartCollections(),
      onSearch: (group) => {
        const q = compileToQuery(group);
        f.scope = { kind: 'library' };
        f.advanced = q === null ? group : undefined;
        ctx.onSearchChange(q ?? '');
      },
      onSave: (name, group, replaceId) => {
        const q = compileToQuery(group);
        const cols = loadSmartCollections();
        const entry = { id: replaceId ?? `sc-${Date.now()}`, name, query: q ?? '', advanced: group };
        const next = replaceId ? cols.map((c) => (c.id === replaceId ? entry : c)) : [...cols, entry];
        saveSmartCollections(next);
        f.advanced = q === null ? group : undefined;
        ctx.onToast(`${replaceId ? 'Updated' : 'Saved'} the search "${name}". It is listed under saved searches.`);
        ctx.onSearchChange(q ?? '');
      },
      onToast: ctx.onToast,
    });
  });
  container.querySelector('#lc-search-help')?.addEventListener('click', () =>
    openLuceneSearchHelpModal((q) => ctx.onRunGroundedQa(q))
  );

  const resetAll = () => {
    f.scope = { kind: 'library' };
    f.advanced = undefined;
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
    b.addEventListener('click', () => ctx.onOpenDocTab(b.dataset.qaOpen!, Number(b.dataset.qaPage) || undefined))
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
      if (zotero) {
        const add = ev.ctrlKey || ev.metaKey;
        selectRowInPlace(id, ev.shiftKey ? (add ? 'addRange' : 'range') : add ? 'toggle' : 'only');
        container.querySelector<HTMLElement>('#lc-catalog-zone')?.focus({ preventScroll: true });
        return;
      }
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
      if (zotero && single()?.id !== id) return;
      removeHoverPopup();
      ctx.onOpenDocTab(id);
    });
    // Rows drag onto a canvas board, a note or any drop target that reads DOC_IDS_MIME; a checked
    // row carries every checked document.
    rowEl.draggable = true;
    const dragIds = () => {
      const ids = f.treeSelection?.ids ?? f.checkedDocIds;
      return checkedSet.has(id) && ids.length > 1 ? [...ids] : [id];
    };
    // Formatting runs ahead of the drag so a drop into a word processor gets the bibliography.
    rowEl.addEventListener('pointerdown', () => warmQuickCopyDrag(dragIds()));
    rowEl.addEventListener('dragstart', (ev) => {
      if (!ev.dataTransfer) return;
      if (zotero && !checkedSet.has(id)) selectRowInPlace(id);
      removeHoverPopup();
      const ids = dragIds();
      const keys = ids.map((x) => ctx.allDocs.find((d) => d.id === x)).filter((d) => d !== undefined).map((d) => `[[@${d.citekey || d.id}]]`);
      ev.dataTransfer.setData(DOC_IDS_MIME, JSON.stringify(ids));
      ev.dataTransfer.setData('text/plain', keys.join(' '));
      const formatted = quickCopyDragData(ids);
      if (formatted) ev.dataTransfer.setData('text/html', formatted.html);
      ev.dataTransfer.effectAllowed = 'copy';
    });
    rowEl.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      removeHoverPopup();
      if (!zotero || !checkedSet.has(id)) selectRowInPlace(id);
      const targets = checkedSet.has(id) && checkedSet.size > 1 ? checked() : [doc];
      const group = zotero && targets.length > 1;
      const many = targets.length > 1 ? ` (${targets.length})` : '';
      const inCol = f.scope?.kind === 'collection' ? getCollection(f.scope.id) : undefined;
      const organise: PopupMenuEntry[] = [
        { label: `Add to collection…${many}`, iconName: 'plus', onClick: () => openAddToCollectionDialog(targets, lm) },
        ...(inCol
          ? [{ label: `Remove from "${inCol.name}"${many}`, onClick: () => void removeDocsFromCollection(inCol.id, targets.map((d) => d.id)).then((n) => n !== null && ctx.onRerender()) }]
          : []),
        { label: `Relate to…${many}`, onClick: () => openRelatePicker(targets, ctx.allDocs, lm) },
        ...(!group ? [{ label: 'Edit item data…', onClick: () => openItemEditor(doc, itemOf(doc, ctx.getExtra(doc)), (next) => lm.saveItem(doc, next)) }] : []),
        { label: `Check for retractions${many}`, onClick: () => void lm.checkRetractions(targets) },
        ...attachmentMenuItems(targets),
        ...(!group && ctx.onLibraryLookup ? [{ label: 'Library lookup (OpenURL)', iconName: 'globe' as const, onClick: () => ctx.onLibraryLookup?.(doc) }] : [])
      ];
      if (group) {
        openPopupMenuAt(ev.clientX, ev.clientY, [
          { kind: 'header', label: `${targets.length} selected papers` },
          ...organise,
          { label: 'Create bibliography…', onClick: () => ctx.onCreateBibliography?.(targets, 'the selected items') },
          { label: 'Move to trash' + many, iconName: 'trash', onClick: deleteSelected },
        ]);
      } else openLibraryCatalogContextMenu(ev.clientX, ev.clientY, doc, ctx.catalogActions, organise);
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

  if (ctx.catalogLoad === 'loading' || ctx.catalogLoad === 'error') {
    const center = container.querySelector('#lc-catalog-zone');
    const banner = document.createElement('div');
    banner.className = 'q-sample-library-note';
    setHtml(banner, ctx.catalogLoad === 'loading'
      ? html`<span role="status">Loading the rest of the library…</span>`
      : html`<span role="status">The full library could not be loaded. Results may be incomplete.</span>
          <button class="aug-small-btn" type="button">Retry library load</button>`);
    banner.querySelector('button')?.addEventListener('click', () => ctx.onRetryCatalog?.());
    center?.prepend(banner);
  }

  function selectAndReveal(id: string) {
    selectRowInPlace(id);
    revealRow(id);
  }

  /** Scrolls a row into view; in a windowed table an off-window row is rendered first. */
  function revealRow(id: string) {
    const el = container.querySelector<HTMLElement>(`[data-cat-id="${CSS.escape(id)}"]`);
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (container.querySelector('.q-cat-card-page')) {
      ctx.onRerender();
      document.getElementById('lc-catalog-zone')?.focus({ preventScroll: true });
      return;
    }
    if (container.querySelector('table[data-lib-window]')) {
      f.tableWindow = null;
      rerenderLibraryTable(container, ctx.onRerender);
    }
  }

  /** Large libraries in the table view render a window of rows that follows the scroll. */
  function wireTableWindow() {
    const table = container.querySelector<HTMLTableElement>('table[data-lib-window]');
    const list = container.querySelector<HTMLElement>('#lc-listview');
    if (!table || !list) return;
    const [start, end, total] = (table.dataset.libWindow ?? '').split(':').map(Number);
    if (!(total > TABLE_WINDOW_ROWS)) return;
    const rowH = libraryRowHeight(loadLibraryViewPrefs().density, ctx.touchMode);
    if (f.tableWindow?.total === total) list.scrollTop = f.tableWindow.scrollRows * rowH;
    else if (currentSelDoc) container.querySelector<HTMLElement>(`[data-cat-id="${CSS.escape(currentSelDoc.id)}"]`)?.scrollIntoView({ block: 'nearest' });
    let raf = 0;
    list.addEventListener('scroll', () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!list.isConnected) return;
        const headH = table.tHead?.offsetHeight ?? 0;
        const next = windowStartForScroll(Math.max(0, list.scrollTop - headH), Math.ceil(list.clientHeight / rowH), rowH, { start, end }, total);
        // Preserve the same paper when switching density or touch mode.
        f.tableWindow = { start: next ?? start, scrollRows: list.scrollTop / rowH, total };
        if (next === null || next === start) return;
        rerenderLibraryTable(container, ctx.onRerender);
      });
    });
  }

  function moveSelection(delta: number, extend = false) {
    if (filteredDocs.length === 0) return;
    const curIdx = currentSelDoc ? filteredDocs.findIndex((d) => d.id === currentSelDoc!.id) : -1;
    const nextIdx = Math.min(filteredDocs.length - 1, Math.max(0, curIdx < 0 ? 0 : curIdx + delta));
    const nextDoc = filteredDocs[nextIdx];
    if (!nextDoc) return;
    selectRowInPlace(nextDoc.id, zotero && extend ? 'range' : 'only');
    revealRow(nextDoc.id);
  }
  wireTableWindow();
  container.querySelectorAll<HTMLButtonElement>('[data-lc-card-page]').forEach((button) => {
    button.addEventListener('click', () => {
      const doc = filteredDocs[Number(button.dataset.lcCardPage)];
      if (!doc) return;
      selectRowInPlace(doc.id);
      ctx.onRerender();
      document.getElementById('lc-catalog-zone')?.focus({ preventScroll: true });
    });
  });
  const deleteSelected = wireLibraryParityFeatures({
    container,
    ctx,
    f,
    filteredDocs,
    checkedDocs: checked,
    currentSel: single,
    selectRow: selectAndReveal,
    moveSelection,
  });

  // Keyboard navigation in catalog: ArrowUp/ArrowDown select rows, Enter opens paper, Ctrl+A selects all
  container.querySelector<HTMLElement>('#lc-catalog-zone')?.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || (e.target instanceof Element &&
      e.target.closest('button, input, textarea, select, a[href], [contenteditable="true"]'))) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      if (zotero) {
        const id = currentSelDoc?.id ?? visible[0];
        if (id) selectRowInPlace(id, 'all');
      } else {
        f.checkedDocIds = filteredDocs.map((d) => d.id);
        ctx.onRerender();
      }
      ctx.onToast(`Selected all ${filteredDocs.length} documents in view`);
      return;
    }
    // Keys 1–9 add or remove the coloured tag at that position on the checked (or selected) papers.
    if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[1-9]$/.test(e.key)) {
      const targets = checkedSet.size ? checked() : currentSelDoc ? [currentSelDoc] : [];
      if (!targets.length) return;
      const plan = toggleColoredTagPlan(Number(e.key), loadColoredTags(), targets.map((d) => d.tags));
      if (plan) {
        e.preventDefault();
        lm.setTag(targets, plan.tag, plan.add);
      }
      return;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && filteredDocs.length > 0) {
      e.preventDefault();
      moveSelection(e.key === 'ArrowDown' ? 1 : -1, e.shiftKey);
      return;
    }
    if (e.key === 'Enter') {
      const doc = single();
      if (!doc) return;
      e.preventDefault();
      removeHoverPopup();
      ctx.onOpenDocTab(doc.id);
    }
  });
}

export * from './qiqqa_library_filters';
export * from './qiqqa_library_explorer';
