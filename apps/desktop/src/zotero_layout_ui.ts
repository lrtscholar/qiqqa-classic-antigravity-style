// The optional "Zotero-familiar" library layout (Configuration > Appearance > Layout, or the
// command palette): a toolbar (New item, Add by identifier, New note, Add attachment, Sync,
// Folio tools, search), the collections tree with a tag selector under it, an items tree-grid
// (Title / Creator / Date / attachment, child rows for the file, its annotations and the notes,
// secondary sort) and an item pane with collapsible sections and a side navigation.
//
// Rows carry the same data-cat-* hooks and ids (#lc-catalog-zone, #lc-listview, #lc-quick-search)
// as the Folio layout, so selection, multi-select, double-click open, the context menu, drag,
// keyboard, search and the large-library row window are wired by qiqqa_library.ts as usual.

import type { DocRecord } from './bridge';
import { CREATOR_ROLES, creatorName, creatorsOf, fieldText, itemOf, itemTypeLabel } from './csl_item';
import { doiUrl } from './doi_url';
import { html, rawHtml, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import { openItemEditor } from './item_editor_ui';
import { collectionIdsOfDoc, getCollection, relatedDocIds, removeDocsFromCollection, setItemsRelated, type LibraryScope } from './library_collections';
import { openRelatePicker, openTagColorDialog } from './library_item_pane';
import { loadColoredTags, loadLibraryModelPrefs, tagColorClass, tagDecorHtml, updateLibraryModelPrefs } from './library_model_prefs';
import { TABLE_ROW_HEIGHT, tableWindow } from './library_table_view';
import { openAddToCollectionDialog, renderLibraryTreeHtml, wireLibraryTree, type LibraryModelActions } from './library_tree_ui';
import { loadLibraryViewPrefs } from './library_view_prefs';
import { newId } from './new_id';
import { openExternal } from './open_external';
import type { QiqqaLibraryCtx } from './qiqqa_library';
import { rerenderLibraryTable } from './library_interactions';
import type { LibraryFilterState, QiqqaSortField } from './qiqqa_library_filters';
import { openPopupMenuAt, type PopupMenuEntry } from './qiqqa_widgets_core';
import { withSuite } from './suite_loader';
import { currentQuickSearchMode, quickSearchModeSelectHtml } from './quick_search_ui';
import { quickSearchPlaceholder } from './quick_search_core';
import {
  ITEM_PANE_SECTIONS,
  ZOTERO_SORT_FIELDS,
  childRowsOf,
  creatorSummary,
  dateSummary,
  hasChildRows,
  loadLinkedNotesIndex,
  loadZoteroLayoutPrefs,
  tagSelectorModel,
  toggleExpanded,
  toggleSection,
  updateZoteroLayoutPrefs,
  type ItemPaneSectionId,
  type LinkedNote,
  type ZoteroSortField,
} from './zotero_layout_core';

export interface ZoteroFrameOpts {
  ctx: QiqqaLibraryCtx;
  f: LibraryFilterState;
  rows: { doc: DocRecord; score: number; origIdx: number }[];
  /** Resolves the current visible row, including changes made without a render. */
  currentDoc: () => DocRecord | null;
  checkedSet: Set<string>;
  checked: () => DocRecord[];
  setScope: (s: LibraryScope) => void;
  lm: LibraryModelActions;
  filteredDocs: DocRecord[];
  duplicateCount: number;
  /** Shows the trash view in the given host (the tree's Trash). */
  mountTrash: (host: HTMLElement) => void;
}

/** Tag filter text: kept for the session so it survives re-renders. */
let tagFilter = '';
const TAG_LIMIT = 400;

function selectedPaper(o: ZoteroFrameOpts): DocRecord | null {
  return o.checkedSet.size === 1 ? o.currentDoc() : null;
}

function attachToSelection(o: ZoteroFrameOpts, expectedId?: string) {
  const doc = selectedPaper(o);
  if (!doc || doc.doc_kind !== 'vanilla' || (expectedId && doc.id !== expectedId)) {
    return o.ctx.onToast('Select one reference without a file.');
  }
  const id = doc.id;
  o.ctx.onAttachFileToVanilla(doc, () => {
    const live = selectedPaper(o);
    return live?.id === id && live.doc_kind === 'vanilla';
  });
}

function toolbarHtml(o: ZoteroFrameOpts): SafeHtml {
  const { ctx } = o;
  const mode = currentQuickSearchMode();
  return html`
    <div class="zl-toolbar" role="toolbar" aria-label="Library toolbar">
      <button type="button" class="zl-tb" id="zl-new-item" aria-haspopup="menu" title="New item: a reference, PDFs or an import">${icon('plus', 15)}<span>New item ▾</span></button>
      <button type="button" class="zl-tb" id="zl-add-id" title="Add item by identifier (DOI, ISBN, PubMed ID, arXiv ID)" aria-label="Add item by identifier">${icon('wizard', 15)}</button>
      <button type="button" class="zl-tb" id="zl-new-note" aria-haspopup="menu" title="New note">${icon('notes', 15)}<span>New note ▾</span></button>
      <button type="button" class="zl-tb" id="zl-attach" disabled>${icon('paperclip', 15)}<span>Add attachment</span></button>
      <button type="button" class="zl-tb" id="zl-sync" title="Sync the library">${icon('sync', 15)}<span>Sync</span></button>
      <button type="button" class="zl-tb" id="zl-folio-tools" aria-haspopup="menu" title="Every other Folio library tool">${icon('sparkles', 15)}<span>Folio tools ▾</span></button>
      <span class="zl-spacer"></span>
      <div class="zl-search">
        ${quickSearchModeSelectHtml(mode)}
        ${icon('search', 14)}
        <input id="lc-quick-search" type="search" aria-label="Search the library" value="${ctx.searchQuery}" placeholder="${quickSearchPlaceholder(mode)}" />
        ${ctx.searchQuery ? html`<button type="button" class="zl-tb zl-tb-small" id="lc-reset-all">Clear</button>` : ''}
        <button type="button" class="zl-tb zl-tb-small" id="lc-adv-search" title="Build a search from conditions and save it as a smart collection">Advanced</button>
      </div>
    </div>`;
}

function tagListHtml(o: ZoteroFrameOpts): SafeHtml {
  const prefs = loadLibraryModelPrefs();
  const model = tagSelectorModel({
    docs: o.filteredDocs,
    colored: loadColoredTags(),
    showAutomatic: prefs.showAutomaticTags,
    filter: tagFilter,
    selected: o.f.facets.tags.selected,
    selectedAuto: o.f.facets.autotags.selected,
  });
  const shown = model.tags.slice(0, TAG_LIMIT);
  const btn = (t: (typeof model.tags)[number], colored: boolean) =>
    html`<button type="button" class="zl-tag ${colored ? 'zl-tag-col' : ''} ${t.automatic ? 'zl-tag-auto' : ''} ${t.count ? '' : 'zl-tag-empty'}"
      data-zl-tag="${t.name}" data-zl-auto="${String(t.automatic)}" aria-pressed="${String(t.selected)}"
      title="${t.name}${t.automatic ? ' (automatic)' : ''}: ${t.count} item${t.count === 1 ? '' : 's'} in view${t.position ? `; key ${t.position}` : ''}">${colored && t.color ? html`<span class="lm-dot ${tagColorClass(t.color)}" aria-hidden="true"></span>` : ''}${t.name}</button>`;
  return html`
    ${model.colored.length ? html`<div class="zl-tag-row zl-tag-colored">${model.colored.map((t) => btn(t, true))}</div>` : ''}
    <div class="zl-tag-row">${shown.map((t) => btn(t, false))}</div>
    ${model.tags.length > TAG_LIMIT ? html`<p class="zl-muted">${model.tags.length - TAG_LIMIT} more tags: filter to find them.</p>` : ''}
    ${!model.tags.length && !model.colored.length ? html`<p class="zl-muted">${tagFilter ? 'No tags match.' : 'No tags in this view.'}</p>` : ''}`;
}

function tagSelectorHtml(o: ZoteroFrameOpts): SafeHtml {
  const prefs = loadLibraryModelPrefs();
  const anySel = o.f.facets.tags.selected.length + o.f.facets.autotags.selected.length > 0;
  return html`
    <section class="zl-tags" aria-label="Tag selector">
      <div class="zl-tag-list" id="zl-tag-list" role="group" aria-label="Tags in this view">${tagListHtml(o)}</div>
      <div class="zl-tag-tools">
        <input type="search" id="zl-tag-filter" class="zl-tag-filter" aria-label="Filter tags" placeholder="Filter tags" value="${tagFilter}" />
        <label class="zl-check"><input type="checkbox" id="zl-show-auto" ${prefs.showAutomaticTags ? 'checked' : ''} /> Display automatic</label>
        <button type="button" class="zl-tb zl-tb-small" id="zl-tag-colors" title="Assign colours to up to nine tags">Colours…</button>
        ${anySel ? html`<button type="button" class="zl-tb zl-tb-small" id="zl-tag-clear">Deselect all</button>` : ''}
      </div>
    </section>`;
}

function childIcon(kind: string): SafeHtml {
  return icon(kind === 'attachment' ? 'paperclip' : kind === 'note' ? 'notes' : 'highlighter', 14);
}

function itemsHtml(o: ZoteroFrameOpts, notes: Map<string, LinkedNote[]>): SafeHtml {
  const { ctx, f, rows } = o;
  const selectedId = o.currentDoc()?.id;
  const prefs = loadZoteroLayoutPrefs();
  const expanded = new Set(prefs.expanded);
  const selIdx = rows.findIndex((r) => r.doc.id === selectedId);
  const win = tableWindow(rows.length, selIdx, f.tableWindow?.total === rows.length ? f.tableWindow.start : null);
  const cols: { id: QiqqaSortField; label: string; short?: SafeHtml }[] = [
    { id: 'title', label: 'Title' },
    { id: 'author', label: 'Creator' },
    { id: 'date', label: 'Date' },
    { id: 'attachment', label: 'Attachment', short: icon('paperclip', 14) },
  ];
  const th = (c: (typeof cols)[number]) => {
    const active = f.sortField === c.id || (c.id === 'date' && f.sortField === 'year');
    return html`<th role="columnheader" scope="col" class="zl-th zl-th-${c.id}" aria-sort="${active ? (f.sortAsc ? 'ascending' : 'descending') : 'none'}">
      <button type="button" class="zl-th-btn" data-zl-sort="${c.id}" ${c.short ? rawHtml(`aria-label="Sort by ${c.label}"`) : ''} title="Sort by ${c.label} (click again to reverse)">${c.short ?? c.label}${active ? (f.sortAsc ? ' ▲' : ' ▼') : ''}</button></th>`;
  };
  const body: SafeHtml[] = [];
  rows.slice(win.start, win.end).forEach(({ doc: d }, i) => {
    const ex = ctx.getExtra(d);
    const dn = notes.get(d.id) ?? [];
    const kids = hasChildRows(d, dn);
    const open = kids && expanded.has(d.id);
    const sel = d.id === selectedId;
    body.push(html`<tr role="row" class="q-cat-item zl-row ${sel ? 'selected' : ''} ${o.checkedSet.has(d.id) ? 'zl-checked' : ''}" data-cat-id="${d.id}" aria-level="1"
        aria-selected="${String(o.checkedSet.has(d.id))}" ${kids ? rawHtml(`aria-expanded="${open}"`) : ''} aria-rowindex="${win.start + i + 2}">
      <td role="gridcell" class="zl-td zl-td-title">
        <div class="zl-title-row">
          ${kids
            ? html`<button type="button" class="zl-twisty" data-zl-toggle="${d.id}" aria-label="${open ? 'Collapse' : 'Expand'} ${d.title.slice(0, 60)}">${open ? '▾' : '▸'}</button>`
            : html`<span class="zl-twisty-spacer" aria-hidden="true"></span>`}
          ${tagDecorHtml(d.tags)}<span class="zl-title" title="${d.title}">${d.title}</span>
        </div>
      </td>
      <td role="gridcell" class="zl-td"><span title="${d.authors_display}">${creatorSummary(d, ex)}</span></td>
      <td role="gridcell" class="zl-td">${dateSummary(d, ex)}</td>
      <td role="gridcell" class="zl-td zl-td-att">${d.doc_kind === 'vanilla' ? '' : html`<span role="img" aria-label="${d.doc_kind.startsWith('epub') ? 'EPUB' : 'PDF'} attached">${icon(d.doc_kind.startsWith('epub') ? 'epub' : 'pdf', 15)}</span>`}</td>
    </tr>`);
    if (open) {
      const { rows: kidsRows, moreAnnotations } = childRowsOf(d, ex, dn);
      for (const k of kidsRows) {
        body.push(html`<tr role="row" class="zl-child zl-l${k.level}" aria-level="${k.level}">
          <td role="gridcell" class="zl-td zl-td-title" colspan="4">
            <div class="zl-child-content">
              <span class="zl-indent" aria-hidden="true"></span>${k.level === 3 ? html`<span class="zl-indent" aria-hidden="true"></span>` : ''}
              <button type="button" class="zl-child-btn" data-zl-child="${k.kind}" data-zl-doc="${d.id}" data-zl-id="${k.id}" data-zl-page="${String(k.page ?? '')}"
                title="${k.kind === 'note' ? 'Open this note' : k.kind === 'attachment' ? 'Open the file in the reader' : `Open page ${k.page ?? ''} in the reader`}">
                <span aria-hidden="true">${childIcon(k.kind)}</span>${k.color ? html`<span class="zl-ann-swatch" data-zl-color="${k.color}" aria-hidden="true"></span>` : ''}
                <span class="zl-child-label" title="${k.label}">${k.label.slice(0, 160)}</span>${k.page ? html`<span class="zl-muted"> p. ${k.page}</span>` : ''}
              </button>
            </div>
          </td></tr>`);
      }
      if (moreAnnotations) body.push(html`<tr role="row" class="zl-child zl-l3" aria-level="3"><td role="gridcell" class="zl-td" colspan="4"><span class="zl-muted zl-more">${moreAnnotations} more annotations: open the reader's sidebar to see them all.</span></td></tr>`);
    }
  });
  const scopeCount = `${rows.length} item${rows.length === 1 ? '' : 's'}`;
  const prefsSort = prefs.secondarySort;
  return html`
    <div class="zl-items-head">
      <span class="zl-count" role="status">${scopeCount}${o.checkedSet.size ? `, ${o.checkedSet.size} selected` : ''}</span>
      <label class="zl-sort2">Then sort by
        <select id="zl-secondary" class="zl-select">
          <option value="" ${prefsSort ? '' : 'selected'}>Nothing</option>
          ${ZOTERO_SORT_FIELDS.map((s) => html`<option value="${s.id}" ${prefsSort === s.id ? 'selected' : ''}>${s.label}</option>`)}
        </select>
      </label>
    </div>
    <div class="zl-items" id="lc-listview">
      <table class="zl-table" role="treegrid" aria-multiselectable="true" aria-label="Items" aria-rowcount="${rows.length + 1}" data-lib-window="${win.start}:${win.end}:${rows.length}">
        <thead><tr role="row">${cols.map(th)}</tr></thead>
        <tbody>
          ${win.start > 0 ? html`<tr class="zl-spacer" aria-hidden="true" data-zl-spacer="${String(win.start)}"><td colspan="4"></td></tr>` : ''}
          ${body}
          ${rows.length > win.end ? html`<tr class="zl-spacer" aria-hidden="true" data-zl-spacer="${String(rows.length - win.end)}"><td colspan="4"></td></tr>` : ''}
        </tbody>
      </table>
      ${rows.length === 0 ? html`<p class="zl-empty">${ctx.allDocs.length ? 'No items match this view.' : 'No items yet. Use New item, or import a Zotero library from Configuration.'}</p>` : ''}
    </div>`;
}

/** Writes the Zotero-familiar library screen into `container` and wires its own controls. */
export function renderZoteroLibraryFrame(container: HTMLElement, o: ZoteroFrameOpts) {
  const notes = loadLinkedNotesIndex(o.ctx.libraryId);
  const trash = o.f.scope?.kind === 'trash';
  setHtml(container, html`
    <div class="zl-root" data-zotero-layout="on">
      ${toolbarHtml(o)}
      <div class="zl-panes">
        <aside class="zl-left" aria-label="Collections and tags">
          <div class="zl-tree lm-tree-host" id="lm-tree-host">${renderLibraryTreeHtml({ scope: o.f.scope, docs: o.ctx.allDocs, trashCount: o.ctx.trashCount, duplicateCount: o.duplicateCount })}</div>
          ${tagSelectorHtml(o)}
        </aside>
        <div class="zl-center" id="lc-catalog-zone" tabindex="0" aria-label="Items pane">${trash ? html`<div id="zl-trash-host" class="zl-trash-host"></div>` : itemsHtml(o, notes)}</div>
        <aside class="zl-right" aria-label="Item pane"><div id="zl-item-pane" class="zl-item-pane"></div></aside>
      </div>
    </div>`);
  if (trash) o.mountTrash(container.querySelector<HTMLElement>('#zl-trash-host')!);
  const rowH = TABLE_ROW_HEIGHT[loadLibraryViewPrefs().density];
  container.querySelector<HTMLElement>('.zl-table')?.style.setProperty('--q-lib-row-h', `${rowH}px`);
  container.querySelectorAll<HTMLElement>('[data-zl-spacer]').forEach((el) => el.style.setProperty('height', `${Number(el.dataset.zlSpacer) * rowH}px`));
  container.querySelectorAll<HTMLElement>('[data-zl-color]').forEach((el) => el.style.setProperty('background', el.dataset.zlColor!));

  wireLibraryTree(container.querySelector<HTMLElement>('#lm-tree-host')!, {
    act: o.lm,
    scope: o.f.scope,
    setScope: o.setScope,
    checkedDocs: o.checked,
    docsInView: () => o.filteredDocs,
    findDocs: (ids) => o.ctx.allDocs.filter((d) => ids.includes(d.id)),
    allDocs: () => o.ctx.allDocs,
    openTagColors: () => openTagColorDialog(Array.from(new Set(o.ctx.allDocs.flatMap((d) => d.tags))).sort(), o.ctx.onRerender),
  });
  wireToolbar(container, o);
  wireTagSelector(container, o);
  wireItems(container, o);
  mountZoteroItemPane(container, o.currentDoc(), o);
}

function wireToolbar(container: HTMLElement, o: ZoteroFrameOpts) {
  const { ctx } = o;
  const below = (id: string, items: PopupMenuEntry[] | (() => PopupMenuEntry[])) => {
    const b = container.querySelector<HTMLElement>(id);
    b?.addEventListener('click', () => {
      const r = b.getBoundingClientRect();
      openPopupMenuAt(r.left, r.bottom + 2, typeof items === 'function' ? items() : items);
    });
  };
  below('#zl-new-item', [
    { label: 'New reference (no file)…', iconName: 'vanilla', onClick: ctx.onAddVanilla },
    { label: 'Add PDFs or EPUBs…', iconName: 'plus', onClick: ctx.onAddFiles },
    { label: 'Add a folder of files…', iconName: 'folder', onClick: ctx.onAddFolder },
    { label: 'Add by identifier…', iconName: 'search', onClick: () => ctx.onLookupIdentifier(null) },
    { kind: 'separator' },
    { label: 'Import a bibliography file (BibTeX, RIS, CSL-JSON)…', iconName: 'import', onClick: ctx.onImportBibliographyFile },
    { label: 'Import from another reference manager…', iconName: 'import', onClick: ctx.onImportThirdParty },
  ]);
  container.querySelector('#zl-add-id')?.addEventListener('click', () => ctx.onLookupIdentifier(null));
  below('#zl-new-note', () => {
    const doc = selectedPaper(o);
    return [
      ...(doc ? [{ label: `New child note on "${doc.title.slice(0, 40)}"`, onClick: () => void newNote(doc, o) }] : []),
      { label: 'New standalone note', onClick: () => void newNote(null, o) },
    ];
  });
  container.querySelector('#zl-attach')?.addEventListener('click', () => attachToSelection(o));
  container.querySelector('#zl-sync')?.addEventListener('click', ctx.onSyncLibrary);
  const forSelectedPapers = (action: (docs: DocRecord[]) => void) => () => {
    const docs = o.checked();
    if (docs.length && o.currentDoc()) action(docs);
    else ctx.onToast('Select papers in this view.');
  };
  const opt = (label: string, fn: (() => void) | undefined): PopupMenuEntry[] => (fn ? [{ label, onClick: fn }] : []);
  const forCurrentPaper = (action: (doc: DocRecord) => void) => () => {
    const doc = selectedPaper(o);
    if (doc) action(doc);
    else ctx.onToast('Select one paper in this view.');
  };
  below('#zl-folio-tools', [
    { kind: 'header', label: 'Find and check' },
    { label: 'Advanced search…', onClick: () => container.querySelector<HTMLButtonElement>('#lc-adv-search')?.click() },
    { label: 'BibTeX Sniffer…', onClick: forCurrentPaper(ctx.onOpenSniffer) },
    { label: 'Find duplicates', onClick: ctx.onOpenDuplicateChecker },
    { label: 'Find references between papers', onClick: forCurrentPaper(ctx.onFindReferences) },
    ...opt('Lint the bibliography and citekeys', ctx.onOpenBibLinter),
    { kind: 'header', label: 'Explore' },
    ...opt('3D Shelf and Citation Galaxy', ctx.onOpenShelf3dTab),
    ...opt('CPU AI search', ctx.onOpenCpuAiTab),
    { label: 'Expedition', onClick: () => ctx.onOpenExpedition() },
    { label: 'Brainstorm', onClick: forSelectedPapers(ctx.onOpenBrainstorm) },
    { label: 'Pivot table', onClick: ctx.onOpenPivot },
    { label: 'Citation graph', onClick: ctx.onOpenCitationGraph },
    { label: 'Systematic review', onClick: ctx.onOpenSystematicReview },
    ...opt('Synthesis matrix', ctx.onOpenSynthesisMatrix),
    ...(o.f.scope?.kind === 'trash' ? [] : [
      { kind: 'header', label: 'Write and export' },
      { label: 'Annotation report…', onClick: forSelectedPapers(ctx.onOpenAnnotationReportModal) },
      ...(ctx.onCreateBibliography ? [{ label: 'Create bibliography…', onClick: forSelectedPapers((docs) =>
        ctx.onCreateBibliography!(docs, 'the selected items')) }] : []),
      ...opt('Scan a manuscript for citekeys…', ctx.onScanManuscript),
      { label: 'Export BibTeX…', onClick: ctx.onExportBibtex },
      { label: 'Export RIS…', onClick: ctx.onExportRis },
      { label: 'Export Word (.docx)…', onClick: ctx.onExportWordDocx },
      { label: 'Export the citation matrix (Excel)…', onClick: ctx.onExportCitationMatrixExcel },
      { label: 'Export annotations (JSON)…', onClick: forSelectedPapers(ctx.onExportAnnotationsJson) },
    ] satisfies PopupMenuEntry[]),
    { kind: 'header', label: 'Library' },
    { label: 'Sync details…', onClick: ctx.onOpenSyncDetails },
    { label: 'Edit library…', onClick: ctx.onEditLibrary },
  ]);
}

async function newNote(doc: DocRecord | null, o: ZoteroFrameOpts) {
  const { ctx } = o;
  // The suite and the vault write lock can each take time. Never switch the
  // parent silently if selection, library or citation data changes meanwhile.
  const source = doc && { id: doc.id, title: doc.title, citekey: doc.citekey };
  const stillCurrent = () => {
    if (!source) return true;
    const live = selectedPaper(o);
    return live?.id === source.id && live.citekey === source.citekey && live.title === source.title;
  };
  const changed = () => ctx.onToast('The selected paper changed. Select it again before adding a note.');
  if (!stillCurrent()) return changed();
  const id = newId('note');
  const now = new Date().toISOString();
  const title = doc ? `Note on ${doc.title.slice(0, 60)}` : 'New note';
  const note = {
    id,
    title,
    folder: '00 Inbox / Fleeting',
    pinned: false,
    ...(doc ? { citationLibraryId: ctx.libraryId, citationSource: 'literature' as const } : {}),
    frontmatter: { tags: [] as string[], aliases: [] as string[], status: 'seedling' as const, citekey: doc?.citekey ?? '', ...(doc ? { docId: doc.id } : {}) },
    body: `# ${title}\n\n`,
    createdAt: now,
    updatedAt: now,
  };
  const result = await withSuite('knowledge', (k) => k.upsertVaultNotes([note], id, undefined, stillCurrent));
  if (!result.saved && !stillCurrent()) return changed();
  if (!result.saved) return ctx.onToast('The note was not saved. Check storage and retry.');
  if (ctx.onOpenKnowledgeSuiteTab) ctx.onOpenKnowledgeSuiteTab('obsidian');
  else ctx.onToast(`Created "${title}" in the notes vault.`);
}

async function openNote(id: string, docId: string, ctx: QiqqaLibraryCtx) {
  const belongs = () => !!ctx.resolveDocument(docId) &&
    !!loadLinkedNotesIndex(ctx.libraryId).get(docId)?.some((n) => n.id === id);
  if (!belongs()) return ctx.onToast('This note is no longer linked to this paper in the active library.');
  const result = await withSuite('knowledge', (k) => k.upsertVaultNotes([], id, undefined, belongs));
  if (!result.saved) return ctx.onToast('Could not open the selected note. Check storage and retry.');
  if (ctx.onOpenKnowledgeSuiteTab) ctx.onOpenKnowledgeSuiteTab('obsidian');
}

function wireTagSelector(container: HTMLElement, o: ZoteroFrameOpts) {
  const { f, ctx } = o;
  const list = container.querySelector<HTMLElement>('#zl-tag-list');
  const wireButtons = () =>
    list?.querySelectorAll<HTMLButtonElement>('[data-zl-tag]').forEach((b) =>
      b.addEventListener('click', () => {
        const name = b.dataset.zlTag!;
        const facet = b.dataset.zlAuto === 'true' ? f.facets.autotags : f.facets.tags;
        facet.op = 'AND';
        facet.negate = false;
        facet.selected = facet.selected.includes(name) ? facet.selected.filter((t) => t !== name) : [...facet.selected, name];
        f.tableWindow = null;
        ctx.onRerender();
      })
    );
  wireButtons();
  container.querySelector<HTMLInputElement>('#zl-tag-filter')?.addEventListener('input', (e) => {
    tagFilter = (e.target as HTMLInputElement).value;
    if (list) {
      setHtml(list, tagListHtml(o));
      wireButtons();
    }
  });
  container.querySelector<HTMLInputElement>('#zl-show-auto')?.addEventListener('change', (e) => {
    updateLibraryModelPrefs({ showAutomaticTags: (e.target as HTMLInputElement).checked });
    if (!(e.target as HTMLInputElement).checked) f.facets.autotags.selected = [];
    ctx.onRerender();
  });
  container.querySelector('#zl-tag-colors')?.addEventListener('click', () =>
    openTagColorDialog(Array.from(new Set(ctx.allDocs.flatMap((d) => d.tags))).sort(), ctx.onRerender)
  );
  container.querySelector('#zl-tag-clear')?.addEventListener('click', () => {
    f.facets.tags.selected = [];
    f.facets.autotags.selected = [];
    ctx.onRerender();
  });
}

function wireItems(container: HTMLElement, o: ZoteroFrameOpts) {
  const { f, ctx } = o;
  container.querySelectorAll<HTMLButtonElement>('[data-zl-sort]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = b.dataset.zlSort as QiqqaSortField;
      if (f.sortField === k || (k === 'date' && f.sortField === 'year')) f.sortAsc = !f.sortAsc;
      else {
        f.sortField = k;
        f.sortAsc = k === 'title' || k === 'author';
      }
      f.tableWindow = null;
      rerenderLibraryTable(container, ctx.onRerender, b);
    })
  );
  container.querySelector<HTMLSelectElement>('#zl-secondary')?.addEventListener('change', (e) => {
    updateZoteroLayoutPrefs({ secondarySort: (e.target as HTMLSelectElement).value as ZoteroSortField | '' });
    f.tableWindow = null;
    rerenderLibraryTable(container, ctx.onRerender);
  });
  const toggle = (id: string, open?: boolean) => {
    updateZoteroLayoutPrefs(toggleExpanded(loadZoteroLayoutPrefs(), id, open));
    rerenderLibraryTable(container, ctx.onRerender);
  };
  container.querySelectorAll<HTMLButtonElement>('[data-zl-toggle]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      toggle(b.dataset.zlToggle!);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-zl-child]').forEach((b) =>
    b.addEventListener('click', () => {
      const doc = b.dataset.zlDoc!;
      const kind = b.dataset.zlChild;
      if (kind === 'note') void openNote(b.dataset.zlId!, doc, ctx);
      else if (kind === 'annotation' && b.dataset.zlPage) ctx.onOpenDocTab(doc, Number(b.dataset.zlPage));
      else ctx.onOpenDocTab(doc);
    })
  );
  // Zotero's keys on the items list: + / - open or close every item, → / ← the selected one.
  container.querySelector<HTMLElement>('#lc-catalog-zone')?.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof Element && e.target.closest('input, textarea, select, a[href], [contenteditable="true"]')) return;
    if (e.key === '+' || e.key === '-') {
      e.preventDefault();
      const notes = loadLinkedNotesIndex(ctx.libraryId);
      const ids = o.filteredDocs.filter((d) => hasChildRows(d, notes.get(d.id) ?? [])).map((d) => d.id);
      const p = loadZoteroLayoutPrefs();
      updateZoteroLayoutPrefs({ expanded: e.key === '+' ? Array.from(new Set([...p.expanded, ...ids])) : p.expanded.filter((id) => !ids.includes(id)) });
      rerenderLibraryTable(container, ctx.onRerender);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const doc = selectedPaper(o);
      if (!doc || !hasChildRows(doc, loadLinkedNotesIndex(ctx.libraryId).get(doc.id) ?? [])) return;
      e.preventDefault();
      toggle(doc.id, e.key === 'ArrowRight');
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Item pane
// ---------------------------------------------------------------------------------------------

function section(id: ItemPaneSectionId, collapsed: Set<string>, body: SafeHtml, actions: SafeHtml | '' = ''): SafeHtml {
  const def = ITEM_PANE_SECTIONS.find((s) => s.id === id)!;
  const open = !collapsed.has(id);
  return html`<section class="zl-sec" id="zl-sec-${id}" aria-labelledby="zl-sec-${id}-h">
    <div class="zl-sec-head">
      <h3 class="zl-sec-h" id="zl-sec-${id}-h"><button type="button" class="zl-sec-toggle" data-zl-sec="${id}" aria-expanded="${String(open)}" aria-controls="zl-sec-${id}-b">${open ? '▾' : '▸'} ${def.label}</button></h3>
      ${actions}
    </div>
    <div class="zl-sec-body" id="zl-sec-${id}-b" ${open ? '' : 'hidden'}>${body}</div>
  </section>`;
}

function infoRows(doc: DocRecord, ctx: QiqqaLibraryCtx): SafeHtml {
  const ex = ctx.getExtra(doc);
  const item = itemOf(doc, ex);
  const role = (r: string) => CREATOR_ROLES.find((x) => x.id === r)?.label ?? r;
  const row = (label: string, value: string | SafeHtml) => (value === '' ? '' : html`<dt>${label}</dt><dd>${value}</dd>`);
  const f = (k: string) => fieldText(item, k);
  return html`<dl class="zl-dl">
    ${row('Item type', itemTypeLabel(item.type))}
    ${row('Title', doc.title)}
    ${creatorsOf(item).map((c) => row(role(c.role), creatorName(c)))}
    ${row('Date', f('issued'))}
    ${row('Publication', f('container-title'))}
    ${row('Volume', f('volume'))}${row('Issue', f('issue'))}${row('Pages', f('page'))}
    ${row('Publisher', f('publisher'))}${row('Place', f('publisher-place'))}
    ${doc.doi ? row('DOI', html`<button type="button" class="q-hyperlink zl-link" data-zl-doi="${doc.doi}">${doc.doi}</button>`) : ''}
    ${f('URL') ? row('URL', html`<button type="button" class="q-hyperlink zl-link" data-zl-url="${f('URL')}">${f('URL')}</button>`) : ''}
    ${row('ISBN', f('ISBN'))}${row('ISSN', f('ISSN'))}
    ${row('Citation key', doc.citekey || '')}
    ${row('Date added', ex.dateAdded || '')}
    ${row('Extra', f('note'))}
  </dl>`;
}

/** Fills the item pane for `doc` (or the empty / several-selected state). */
export function mountZoteroItemPane(container: HTMLElement, doc: DocRecord | null, o: ZoteroFrameOpts) {
  const host = container.querySelector<HTMLElement>('#zl-item-pane');
  if (!host) return;
  const { ctx, lm } = o;
  const checked = o.checked();
  const count = container.querySelector<HTMLElement>('.zl-count');
  if (count) count.textContent = `${o.rows.length} item${o.rows.length === 1 ? '' : 's'}, ${checked.length} selected`;
  container.querySelectorAll<HTMLElement>('tr[data-cat-id]').forEach((tr) => {
    const id = tr.dataset.catId!;
    tr.classList.toggle('selected', id === doc?.id);
    tr.classList.toggle('zl-checked', o.checkedSet.has(id));
    tr.setAttribute('aria-selected', String(o.checkedSet.has(id)));
  });
  const attach = container.querySelector<HTMLButtonElement>('#zl-attach');
  if (attach) {
    attach.disabled = selectedPaper(o)?.doc_kind !== 'vanilla';
    attach.title = attach.disabled ? 'Select one item without a file to attach a PDF or EPUB' : 'Attach a PDF or EPUB to the selected item';
  }
  if (checked.length >= 2) {
    setHtml(host, html`<div class="zl-pane-empty"><p><strong>${checked.length} items selected</strong></p>
      <button type="button" class="zl-tb" id="zl-multi-col">Add to collection…</button>
      <button type="button" class="zl-tb" id="zl-multi-rel">Relate to…</button></div>`);
    host.querySelector('#zl-multi-col')?.addEventListener('click', () => openAddToCollectionDialog(checked, lm));
    host.querySelector('#zl-multi-rel')?.addEventListener('click', () => openRelatePicker(checked, ctx.allDocs, lm));
    return;
  }
  if (!doc) {
    setHtml(host, html`<div class="zl-pane-empty"><p>${o.filteredDocs.length} item${o.filteredDocs.length === 1 ? '' : 's'} in this view</p></div>`);
    return;
  }
  const collapsed = new Set<string>(loadZoteroLayoutPrefs().collapsedSections);
  const ex = ctx.getExtra(doc);
  const notes = loadLinkedNotesIndex(ctx.libraryId).get(doc.id) ?? [];
  const annCount = (ex.highlights?.length ?? 0) + (ex.boxAnnotations?.length ?? 0);
  const cols = collectionIdsOfDoc(doc.id).map((id) => getCollection(id)).filter((c) => c !== undefined);
  const related = relatedDocIds(doc.id).map((id) => ctx.allDocs.find((d) => d.id === id)).filter((d): d is DocRecord => d !== undefined);
  const showAuto = loadLibraryModelPrefs().showAutomaticTags;
  setHtml(host, html`
    <div class="zl-pane">
      <nav class="zl-pane-nav" aria-label="Item pane sections">
        ${ITEM_PANE_SECTIONS.map((s) => html`<button type="button" class="zl-nav-btn" data-zl-nav="${s.id}" aria-label="${s.label}" title="${s.label}">${icon(s.icon, 16)}</button>`)}
      </nav>
      <div class="zl-pane-body" id="zl-pane-body">
        <h2 class="zl-pane-title">${doc.title}</h2>
        ${section('info', collapsed, infoRows(doc, ctx), html`<button type="button" class="zl-tb zl-tb-small" id="zl-edit-item">Edit item…</button>`)}
        ${section('abstract', collapsed, doc.abstract_text.trim() ? html`<p class="zl-abstract">${doc.abstract_text}</p>` : html`<p class="zl-muted">No abstract.</p>`)}
        ${section('attachments', collapsed,
          doc.doc_kind === 'vanilla'
            ? html`<p class="zl-muted">No file attached.</p>`
            : html`<ul class="zl-ul"><li><button type="button" class="q-hyperlink zl-link" id="zl-open-file">${doc.doc_kind.startsWith('epub') ? 'EPUB file' : 'PDF file'}</button>
                <span class="zl-muted">${doc.page_or_spine_cnt ? ` ${doc.page_or_spine_cnt} pages,` : ''} ${annCount} annotation${annCount === 1 ? '' : 's'}</span></li></ul>`,
          doc.doc_kind === 'vanilla' ? html`<button type="button" class="zl-tb zl-tb-small" id="zl-pane-attach">Add attachment…</button>` : '')}
        ${section('notes', collapsed,
          notes.length ? html`<ul class="zl-ul">${notes.map((n) => html`<li><button type="button" class="q-hyperlink zl-link" data-zl-note="${n.id}">${n.title || 'Untitled note'}</button></li>`)}</ul>` : html`<p class="zl-muted">No notes.</p>`,
          html`<button type="button" class="zl-tb zl-tb-small" id="zl-pane-note">Add note</button>`)}
        ${section('libraries', collapsed,
          html`<ul class="zl-ul"><li><button type="button" class="q-hyperlink zl-link" data-zl-scope="library">My library</button>
            <ul class="zl-ul zl-nested">${cols.map((c) => html`<li class="zl-chip-row"><button type="button" class="q-hyperlink zl-link" data-zl-col="${c.id}">${c.name}</button><button type="button" class="zl-x" data-zl-uncol="${c.id}" aria-label="Remove from ${c.name}">✕</button></li>`)}</ul></li></ul>`,
          html`<button type="button" class="zl-tb zl-tb-small" id="zl-add-col">Add to collection…</button>`)}
        ${section('tags', collapsed,
          html`<ul class="zl-ul">${doc.tags.map((t) => html`<li class="zl-chip-row"><span>${t}</span><button type="button" class="zl-x" data-zl-untag="${t}" aria-label="Remove tag ${t}">✕</button></li>`)}
            ${showAuto ? doc.auto_tags.map((t) => html`<li class="zl-chip-row zl-tag-auto"><span title="Automatic tag">${t}</span></li>`) : ''}</ul>
            ${doc.tags.length || (showAuto && doc.auto_tags.length) ? '' : html`<p class="zl-muted">No tags.</p>`}
            <form class="zl-add-tag" id="zl-add-tag-form"><input type="text" id="zl-add-tag" data-catalog-doc="${doc.id}" aria-label="New tag" placeholder="New tag" /><button type="submit" class="zl-tb zl-tb-small">Add</button></form>`)}
        ${section('related', collapsed,
          related.length ? html`<ul class="zl-ul">${related.map((d) => html`<li class="zl-chip-row"><button type="button" class="q-hyperlink zl-link" data-zl-rel="${d.id}" title="${d.title}">${d.title.slice(0, 80)}</button><button type="button" class="zl-x" data-zl-unrel="${d.id}" aria-label="Unrelate ${d.title.slice(0, 40)}">✕</button></li>`)}</ul>` : html`<p class="zl-muted">No related items.</p>`,
          html`<button type="button" class="zl-tb zl-tb-small" id="zl-add-rel">Add related…</button>`)}
      </div>
    </div>`);
  const on = (sel: string, fn: () => void) => host.querySelector(sel)?.addEventListener('click', fn);
  host.querySelectorAll<HTMLButtonElement>('[data-zl-sec]').forEach((b) =>
    b.addEventListener('click', () => {
      updateZoteroLayoutPrefs(toggleSection(loadZoteroLayoutPrefs(), b.dataset.zlSec as ItemPaneSectionId));
      mountZoteroItemPane(container, doc, o);
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-zl-nav]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.zlNav as ItemPaneSectionId;
      const p = loadZoteroLayoutPrefs();
      if (p.collapsedSections.includes(id)) {
        updateZoteroLayoutPrefs(toggleSection(p, id, true));
        mountZoteroItemPane(container, doc, o);
      }
      const target = container.querySelector<HTMLElement>(`#zl-sec-${id}`);
      target?.scrollIntoView({ block: 'start' });
      target?.querySelector<HTMLButtonElement>('.zl-sec-toggle')?.focus({ preventScroll: true });
    })
  );
  on('#zl-edit-item', () => openItemEditor(doc, itemOf(doc, ex), (next) => lm.saveItem(doc, next)));
  host.querySelectorAll<HTMLButtonElement>('[data-zl-doi]').forEach((b) => b.addEventListener('click', () => void openExternal(doiUrl(b.dataset.zlDoi!))));
  host.querySelectorAll<HTMLButtonElement>('[data-zl-url]').forEach((b) => b.addEventListener('click', () => void openExternal(b.dataset.zlUrl!)));
  on('#zl-open-file', () => ctx.onOpenDocTab(doc.id));
  on('#zl-pane-attach', () => attachToSelection(o, doc.id));
  on('#zl-pane-note', () => void newNote(doc, o));
  host.querySelectorAll<HTMLButtonElement>('[data-zl-note]').forEach((b) => b.addEventListener('click', () => void openNote(b.dataset.zlNote!, doc.id, ctx)));
  host.querySelector('[data-zl-scope]')?.addEventListener('click', () => o.setScope({ kind: 'library' }));
  host.querySelectorAll<HTMLButtonElement>('[data-zl-col]').forEach((b) => b.addEventListener('click', () => o.setScope({ kind: 'collection', id: b.dataset.zlCol! })));
  host.querySelectorAll<HTMLButtonElement>('[data-zl-uncol]').forEach((b) =>
    b.addEventListener('click', async () => {
      if ((await removeDocsFromCollection(b.dataset.zlUncol!, [doc.id])) !== null) ctx.onRerender();
    })
  );
  on('#zl-add-col', () => openAddToCollectionDialog([doc], lm));
  host.querySelectorAll<HTMLButtonElement>('[data-zl-untag]').forEach((b) =>
    b.addEventListener('click', () => {
      const t = b.dataset.zlUntag!;
      doc.tags = doc.tags.filter((x) => x !== t);
      ctx.onRemoveTags(doc, [t]);
      ctx.onRerender();
    })
  );
  host.querySelector<HTMLFormElement>('#zl-add-tag-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = host.querySelector<HTMLInputElement>('#zl-add-tag');
    const t = input?.value.trim() ?? '';
    if (!t || doc.tags.includes(t)) return;
    doc.tags = [...doc.tags, t];
    ctx.onMutateDoc(doc, [t]);
    ctx.onRerender();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-zl-rel]').forEach((b) =>
    b.addEventListener('click', () => {
      ctx.onSelectDoc(b.dataset.zlRel!, true);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-zl-unrel]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (await setItemsRelated(doc.id, b.dataset.zlUnrel!, false)) ctx.onRerender();
    })
  );
  on('#zl-add-rel', () => openRelatePicker([doc], ctx.allDocs, lm));
}
