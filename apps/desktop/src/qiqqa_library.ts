// Authentic Classic Qiqqa 3-Column Library Screen:
//   Top:    Classic Qiqqa Grouped Icon-Above-Label Ribbon
//   Left:   Collapsible Filter Explorer Accordion (Stages, Tags, AutoTags, Authors, Venues, Years, Ratings/Formats)
//   Center: Search + Sort Bar, Active Filter Chips, Rich Classic Document Catalog (or Pivot Matrix), QA & Dedup Drawers
//   Right:  Tabbed Document Inspector (Overview | BibTeX | Annotations)

import type {
  DocRecord,
  DuplicateClusterDto,
  GroundedExcerptDto,
  LibraryRecord,
} from './bridge';
import { icon } from './icons';

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export interface LibraryFilterState {
  stage: string;
  tag: string;
  autoTag: string;
  author: string;
  venue: string;
  year: string;
  kind: 'all' | 'pdf' | 'epub' | 'vanilla';
  minRating: number;
  favouritesOnly: boolean;
  sortBy: 'year_desc' | 'year_asc' | 'title_asc' | 'rating_desc' | 'stage';
  collapsedGroups: Record<string, boolean>;
  showLeftFilters: boolean;
  showRightInspector: boolean;
  inspectorTab: 'overview' | 'bibtex' | 'annotations';
}

export function createDefaultLibraryFilters(): LibraryFilterState {
  return {
    stage: 'all',
    tag: '',
    autoTag: '',
    author: '',
    venue: '',
    year: '',
    kind: 'all',
    minRating: 0,
    favouritesOnly: false,
    sortBy: 'year_desc',
    collapsedGroups: {
      authors: true,
      venues: true,
    },
    showLeftFilters: true,
    showRightInspector: true,
    inspectorTab: 'overview',
  };
}

export function applyLibraryFilters(
  docs: DocRecord[],
  query: string,
  f: LibraryFilterState
): DocRecord[] {
  const q = query.trim().toLowerCase();
  const filtered = docs.filter((d) => {
    if (f.kind === 'pdf' && d.doc_kind !== 'pdf') return false;
    if (f.kind === 'epub' && !d.doc_kind.startsWith('epub')) return false;
    if (f.kind === 'vanilla' && d.doc_kind !== 'vanilla') return false;
    if (f.stage !== 'all' && d.reading_stage !== f.stage) return false;
    if (f.tag && !d.tags.includes(f.tag)) return false;
    if (f.autoTag && !d.auto_tags.includes(f.autoTag)) return false;
    if (f.author && !d.authors_display.toLowerCase().includes(f.author.toLowerCase())) return false;
    if (f.venue && d.venue !== f.venue) return false;
    if (f.year && String(d.year ?? '') !== f.year) return false;
    if (f.minRating > 0 && d.rating < f.minRating) return false;
    if (f.favouritesOnly && !d.is_favourite) return false;
    if (q) {
      const hay = `${d.title} ${d.authors_display} ${d.venue} ${d.citekey} ${d.doi ?? ''} ${d.tags.join(' ')} ${d.auto_tags.join(' ')} ${d.abstract_text}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (f.sortBy) {
      case 'year_asc':
        return (a.year ?? 0) - (b.year ?? 0);
      case 'title_asc':
        return a.title.localeCompare(b.title);
      case 'rating_desc':
        return b.rating - a.rating || (b.year ?? 0) - (a.year ?? 0);
      case 'stage':
        return a.reading_stage.localeCompare(b.reading_stage) || a.title.localeCompare(b.title);
      case 'year_desc':
      default:
        return (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title);
    }
  });
}

function countBy(items: string[]): [string, number][] {
  const map = new Map<string, number>();
  for (const raw of items) {
    const val = raw.trim();
    if (!val) continue;
    map.set(val, (map.get(val) ?? 0) + 1);
  }
  return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export interface QiqqaLibraryCtx {
  activeLibrary: LibraryRecord | undefined;
  allDocs: DocRecord[];
  selectedDocId: string;
  searchQuery: string;
  filters: LibraryFilterState;
  showPivot: boolean;
  groundedDrawerOpen: boolean;
  groundedExcerpts: GroundedExcerptDto[];
  duplicateDrawerOpen: boolean;
  duplicateClusters: DuplicateClusterDto[];
  marginNotes: Record<string, string[]>;

  onSearchChange: (q: string) => void;
  onRunGroundedQa: () => void;
  onCloseQa: () => void;
  onCloseDuplicates: () => void;
  onFilterMutated: () => void;
  onSelectDoc: (docId: string) => void;
  onOpenDocTab: (docId: string) => void;
  onOpenDocSplit: (docId: string) => void;
  onOpenDocRefsSplit: (docId: string) => void;
  onTogglePivot: () => void;

  // Ribbon & Inspector actions
  onAddFiles: () => void;
  onAddVanilla: () => void;
  onImportBibRis: () => void;
  onExportBibRis: () => void;
  onEnrichDoi: (doc?: DocRecord) => void;
  onRunDuplicateAudit: () => void;
  onOpenAnnotationReport: () => void;
  onOpenExpedition: () => void;
  onOpenBrainstorm: () => void;
  onOpenCitations: () => void;
  onOpenSplitStudio: () => void;
  onOpenWordInCite: () => void;
  onOpenExcelMatrix: () => void;

  // Document mutations
  onUpdateStage: (doc: DocRecord, stage: string) => void;
  onUpdateRating: (doc: DocRecord, rating: number) => void;
  onToggleFavourite: (doc: DocRecord) => void;
  onAddTag: (doc: DocRecord) => void;
  onAttachFileToVanilla: (doc: DocRecord) => void;
  onDeleteDoc: (doc: DocRecord) => void;
  onRemoveDuplicateDoc: (docId: string) => void;
  onCopyText: (label: string, text: string) => void;
  onCreateFlashcardFromDoc: (doc: DocRecord) => void;
}

export function renderQiqqaLibraryScreen(container: HTMLElement, ctx: QiqqaLibraryCtx) {
  const f = ctx.filters;
  const filtered = applyLibraryFilters(ctx.allDocs, ctx.searchQuery, f);
  const sel =
    filtered.find((d) => d.id === ctx.selectedDocId) ??
    ctx.allDocs.find((d) => d.id === ctx.selectedDocId) ??
    filtered[0] ??
    null;

  const stages = ['Top Priority', 'Unread', 'Skimmed', 'Read', 'Reviewed', 'Cited'];
  const stageCounts = new Map<string, number>();
  for (const d of ctx.allDocs) {
    stageCounts.set(d.reading_stage, (stageCounts.get(d.reading_stage) ?? 0) + 1);
  }
  const tagCounts = countBy(ctx.allDocs.flatMap((d) => d.tags));
  const autoTagCounts = countBy(ctx.allDocs.flatMap((d) => d.auto_tags));
  const authorCounts = countBy(
    ctx.allDocs.flatMap((d) =>
      d.authors_display
        .split(/;| and |,/i)
        .map((s) => s.trim())
        .filter((s) => s.length > 2)
    )
  ).slice(0, 18);
  const venueCounts = countBy(ctx.allDocs.map((d) => d.venue)).slice(0, 15);
  const yearCounts = countBy(ctx.allDocs.map((d) => (d.year ? String(d.year) : ''))).sort((a, b) =>
    b[0].localeCompare(a[0])
  );

  const activeChips: { label: string; clearKey: string }[] = [];
  if (f.stage !== 'all') activeChips.push({ label: `Stage: ${f.stage}`, clearKey: 'stage' });
  if (f.tag) activeChips.push({ label: `Tag: #${f.tag}`, clearKey: 'tag' });
  if (f.autoTag) activeChips.push({ label: `AutoTag: ${f.autoTag}`, clearKey: 'autoTag' });
  if (f.author) activeChips.push({ label: `Author: ${f.author}`, clearKey: 'author' });
  if (f.venue) activeChips.push({ label: `Venue: ${f.venue}`, clearKey: 'venue' });
  if (f.year) activeChips.push({ label: `Year: ${f.year}`, clearKey: 'year' });
  if (f.kind !== 'all') activeChips.push({ label: `Format: ${f.kind.toUpperCase()}`, clearKey: 'kind' });
  if (f.minRating > 0) activeChips.push({ label: `Rating: ≥${f.minRating}★`, clearKey: 'rating' });
  if (f.favouritesOnly) activeChips.push({ label: `Favourites Only`, clearKey: 'fav' });

  const ribbonBtn = (id: string, ic: Parameters<typeof icon>[0], label: string, primary = false, active = false) => `
    <button class="q-ribbon-btn ${primary ? 'primary' : ''} ${active ? 'active' : ''}" id="${id}" title="${escapeHtml(label)}">
      <span class="q-ribbon-ic">${icon(ic, 17)}</span>
      <span class="q-ribbon-lbl">${escapeHtml(label)}</span>
    </button>
  `;

  const accordionGroup = (key: string, title: string, count: number, bodyHtml: string) => {
    const collapsed = !!f.collapsedGroups[key];
    return `
      <div class="q-acc-group ${collapsed ? 'collapsed' : ''}">
        <button class="q-acc-header" data-acc-toggle="${key}">
          <span class="q-acc-caret">${icon('chevron', 13)}</span>
          <span class="q-acc-title">${escapeHtml(title)}</span>
          <span class="q-acc-count">${count}</span>
        </button>
        ${collapsed ? '' : `<div class="q-acc-body">${bodyHtml}</div>`}
      </div>
    `;
  };

  const bibtexForDoc = (d: DocRecord) => `@article{${d.citekey},
  title = {${d.title}},
  author = {${d.authors_display || 'Unknown'}},
  year = {${d.year ?? ''}},
  journal = {${d.venue || ''}},${d.doi ? `\n  doi = {${d.doi}},` : ''}
}`;

  container.innerHTML = `
    <div class="q-lib-screen">
      <!-- Classic Qiqqa Grouped Icon Ribbon -->
      <div class="q-ribbon">
        <div class="q-ribbon-group">
          ${ribbonBtn('ql-add-files', 'plus', 'Add PDFs', true)}
          ${ribbonBtn('ql-add-vanilla', 'vanilla', 'Add Vanilla')}
          ${ribbonBtn('ql-import-bib', 'import', 'Import Bib/RIS')}
          ${ribbonBtn('ql-enrich-doi', 'globe', 'Enrich DOI')}
        </div>
        <div class="q-ribbon-sep"></div>
        <div class="q-ribbon-group">
          ${ribbonBtn('ql-report', 'report', 'Annotations')}
          ${ribbonBtn('ql-pivot', 'pivot', 'Pivot', false, ctx.showPivot)}
          ${ribbonBtn('ql-expedition', 'expedition', 'Expedition')}
          ${ribbonBtn('ql-brainstorm', 'brainstorm', 'Brainstorm')}
          ${ribbonBtn('ql-citations', 'citations', 'Citation Map')}
          ${ribbonBtn('ql-duplicates', 'duplicate', 'Duplicates')}
        </div>
        <div class="q-ribbon-sep"></div>
        <div class="q-ribbon-group">
          ${ribbonBtn('ql-split', 'split', 'Split Studio')}
          ${ribbonBtn('ql-word', 'word', 'InCite / Word')}
          ${ribbonBtn('ql-excel', 'sheet', 'Excel Matrix')}
          ${ribbonBtn('ql-export-bib', 'export', 'Export Bib')}
        </div>
        <div class="q-ribbon-right">
          <button class="btn ${f.showLeftFilters ? 'active-toggle' : ''}" id="ql-toggle-left" title="Toggle Left Filter Explorer">${icon('filter', 14)} Filters</button>
          <button class="btn ${f.showRightInspector ? 'active-toggle' : ''}" id="ql-toggle-right" title="Toggle Right Metadata Inspector">${icon('notes', 14)} Details</button>
        </div>
      </div>

      <!-- Classic Qiqqa 3-Column Library Body -->
      <div class="q-lib-columns ${!f.showLeftFilters ? 'no-left' : ''} ${!f.showRightInspector ? 'no-right' : ''}">
        <!-- LEFT: Classic Qiqqa Filter Explorer Accordion -->
        ${
          f.showLeftFilters
            ? `
        <aside class="q-filter-sidebar">
          <div class="q-sidebar-top">
            <span class="q-sidebar-heading">${icon('filter', 14)} Library Explorer</span>
            ${
              activeChips.length > 0
                ? `<button class="q-link-btn" id="ql-clear-filters">Reset</button>`
                : `<span class="q-muted-mini">${ctx.allDocs.length} total</span>`
            }
          </div>

          <div class="q-acc-scroll">
            ${accordionGroup(
              'stages',
              'Reading Stage',
              stages.filter((s) => (stageCounts.get(s) ?? 0) > 0).length,
              `<button class="q-filter-row ${f.stage === 'all' ? 'active' : ''}" data-f-stage="all"><span>All Stages</span><span>${ctx.allDocs.length}</span></button>` +
                stages
                  .map(
                    (st) =>
                      `<button class="q-filter-row ${f.stage === st ? 'active' : ''}" data-f-stage="${escapeHtml(st)}"><span>${escapeHtml(st)}</span><span>${stageCounts.get(st) ?? 0}</span></button>`
                  )
                  .join('')
            )}

            ${accordionGroup(
              'tags',
              'Tags',
              tagCounts.length,
              tagCounts.length === 0
                ? `<div class="q-empty-mini">No manual tags yet. Select a paper and click + Tag.</div>`
                : tagCounts
                    .slice(0, 24)
                    .map(
                      ([t, c]) =>
                        `<button class="q-filter-row ${f.tag === t ? 'active' : ''}" data-f-tag="${escapeHtml(t)}"><span># ${escapeHtml(t)}</span><span>${c}</span></button>`
                    )
                    .join('')
            )}

            ${accordionGroup(
              'autotags',
              'AutoTags',
              autoTagCounts.length,
              autoTagCounts.length === 0
                ? `<div class="q-empty-mini">Run Expedition to extract YAKE AutoTags.</div>`
                : autoTagCounts
                    .slice(0, 24)
                    .map(
                      ([t, c]) =>
                        `<button class="q-filter-row ${f.autoTag === t ? 'active' : ''}" data-f-autotag="${escapeHtml(t)}"><span>✦ ${escapeHtml(t)}</span><span>${c}</span></button>`
                    )
                    .join('')
            )}

            ${accordionGroup(
              'format',
              'Format & Rating',
              3,
              `
                <div class="q-pill-grid">
                  ${(['all', 'pdf', 'epub', 'vanilla'] as const)
                    .map(
                      (k) =>
                        `<button class="q-mini-pill ${f.kind === k ? 'active' : ''}" data-f-kind="${k}">${k === 'all' ? 'All' : k.toUpperCase()}</button>`
                    )
                    .join('')}
                </div>
                <button class="q-filter-row ${f.favouritesOnly ? 'active' : ''}" data-f-fav="1"><span>★ Favourites Only</span><span>${ctx.allDocs.filter((d) => d.is_favourite).length}</span></button>
                ${[5, 4, 3]
                  .map(
                    (r) =>
                      `<button class="q-filter-row ${f.minRating === r ? 'active' : ''}" data-f-rating="${r}"><span>${'★'.repeat(r)}${'☆'.repeat(5 - r)} &amp; up</span><span>${ctx.allDocs.filter((d) => d.rating >= r).length}</span></button>`
                  )
                  .join('')}
              `
            )}

            ${accordionGroup(
              'years',
              'Publication Year',
              yearCounts.length,
              yearCounts
                .slice(0, 14)
                .map(
                  ([yr, c]) =>
                    `<button class="q-filter-row ${f.year === yr ? 'active' : ''}" data-f-year="${escapeHtml(yr)}"><span>${escapeHtml(yr)}</span><span>${c}</span></button>`
                )
                .join('')
            )}

            ${accordionGroup(
              'authors',
              'Authors',
              authorCounts.length,
              authorCounts
                .map(
                  ([au, c]) =>
                    `<button class="q-filter-row ${f.author === au ? 'active' : ''}" data-f-author="${escapeHtml(au)}"><span>${escapeHtml(au)}</span><span>${c}</span></button>`
                )
                .join('')
            )}

            ${accordionGroup(
              'venues',
              'Publications / Venues',
              venueCounts.length,
              venueCounts
                .map(
                  ([v, c]) =>
                    `<button class="q-filter-row ${f.venue === v ? 'active' : ''}" data-f-venue="${escapeHtml(v)}"><span>${escapeHtml(v)}</span><span>${c}</span></button>`
                )
                .join('')
            )}
          </div>
        </aside>`
            : ''
        }

        <!-- CENTER: Classic Qiqqa Search Bar + Document Catalog (or Pivot Matrix) -->
        <section class="q-catalog-pane">
          <div class="q-catalog-bar">
            <div class="q-catalog-search-box">
              ${icon('search', 14)}
              <input
                id="ql-search-input"
                type="text"
                value="${escapeHtml(ctx.searchQuery)}"
                placeholder="Search ${escapeHtml(ctx.activeLibrary?.title || 'library')} — title, author, tag, full text, or question (Enter)..."
              />
            </div>
            <button class="btn btn-primary" id="ql-ask-qa">${icon('sparkles', 14)} Ask Library</button>
            <select id="ql-sort-select" class="select-ctrl">
              <option value="year_desc" ${f.sortBy === 'year_desc' ? 'selected' : ''}>Sort: Year (Newest)</option>
              <option value="year_asc" ${f.sortBy === 'year_asc' ? 'selected' : ''}>Sort: Year (Oldest)</option>
              <option value="title_asc" ${f.sortBy === 'title_asc' ? 'selected' : ''}>Sort: Title (A–Z)</option>
              <option value="rating_desc" ${f.sortBy === 'rating_desc' ? 'selected' : ''}>Sort: Highest Rated</option>
              <option value="stage" ${f.sortBy === 'stage' ? 'selected' : ''}>Sort: Reading Stage</option>
            </select>
            <span class="q-result-count">${filtered.length} / ${ctx.allDocs.length}</span>
          </div>

          ${
            activeChips.length > 0
              ? `<div class="q-chips-bar">
                  ${activeChips
                    .map(
                      (c) =>
                        `<button class="q-filter-chip" data-clear-chip="${c.clearKey}">${escapeHtml(c.label)} ×</button>`
                    )
                    .join('')}
                  <button class="q-link-btn" id="ql-clear-chips-all">Clear all</button>
                </div>`
              : ''
          }

          ${
            ctx.groundedDrawerOpen
              ? `
            <div class="q-inline-drawer">
              <div class="q-drawer-head">
                <strong>${icon('sparkles', 14)} Grounded Extractive Q&amp;A (Zero Cloud LLMs) — "${escapeHtml(ctx.searchQuery)}"</strong>
                <button class="btn" id="ql-close-qa">Close</button>
              </div>
              ${
                ctx.groundedExcerpts.length === 0
                  ? `<div class="q-empty-mini">No indexed full-text passages matched yet.</div>`
                  : ctx.groundedExcerpts
                      .map((ex) => {
                        const docTitle =
                          ex.title ||
                          ctx.allDocs.find((d) => d.id === ex.doc_id)?.title ||
                          ex.doc_id;
                        return `
                        <div class="qa-answer-card">
                          <div class="qa-sentence">"${escapeHtml(ex.sentence)}"</div>
                          <div class="qa-meta">
                            <span><strong>${escapeHtml(docTitle)}</strong> · ${escapeHtml(ex.location)} · ${(ex.score * 100).toFixed(0)}%</span>
                            <button class="btn" data-qa-open="${escapeHtml(ex.doc_id)}" style="padding:2px 8px;font-size:11px;">Open</button>
                          </div>
                        </div>`;
                      })
                      .join('')
              }
            </div>`
              : ''
          }

          ${
            ctx.duplicateDrawerOpen
              ? `
            <div class="q-inline-drawer">
              <div class="q-drawer-head">
                <strong>${icon('duplicate', 14)} Duplicate Audit (${ctx.duplicateClusters.length} match cluster(s))</strong>
                <button class="btn" id="ql-close-dups">Close</button>
              </div>
              ${
                ctx.duplicateClusters.length === 0
                  ? `<div class="q-empty-mini" style="color:var(--accent-success);">Clean library — zero exact DOI or near-SimHash duplicates detected.</div>`
                  : ctx.duplicateClusters
                      .map(
                        (dup) => `
                    <div class="qa-answer-card">
                      <div style="font-size:12px;"><strong>${escapeHtml(dup.reason)}</strong> (Hamming ${dup.hamming_distance})</div>
                      <div style="font-size:11.5px;color:var(--ink-secondary);margin:3px 0;">
                        Keep: <strong>${escapeHtml(dup.primary_title)}</strong><br/>
                        Duplicate: ${escapeHtml(dup.duplicate_title)}
                      </div>
                      <button class="btn" data-remove-dup="${escapeHtml(dup.duplicate_id)}" style="font-size:11px;padding:2px 8px;">Remove Duplicate</button>
                    </div>`
                      )
                      .join('')
              }
            </div>`
              : ''
          }

          ${
            ctx.showPivot
              ? renderPivotMatrixHtml(filtered, stages)
              : `
            <div class="q-doc-list-scroll">
              ${
                filtered.length === 0
                  ? `<div class="q-empty-catalog">
                      <div style="font-size:15px;font-weight:600;margin-bottom:6px;">No matching documents</div>
                      <div style="color:var(--ink-muted);margin-bottom:12px;">Drag &amp; drop PDF or EPUB files anywhere onto this window, or clear active filters.</div>
                      <button class="btn btn-primary" id="ql-empty-add">${icon('plus', 14)} Add PDFs / EPUBs</button>
                    </div>`
                  : filtered
                      .map((d) => {
                        const isSel = sel && d.id === sel.id;
                        const kindCls = d.doc_kind.startsWith('epub')
                          ? 'epub'
                          : d.doc_kind === 'vanilla'
                            ? 'vanilla'
                            : 'pdf';
                        const kindLbl = d.doc_kind.startsWith('epub')
                          ? 'EPUB'
                          : d.doc_kind === 'vanilla'
                            ? 'REF'
                            : 'PDF';
                        return `
                        <div class="q-doc-row ${isSel ? 'selected' : ''}" data-doc-id="${escapeHtml(d.id)}">
                          <div class="q-doc-row-left">
                            <span class="q-kind-badge ${kindCls}">${kindLbl}</span>
                            <button class="q-fav-btn ${d.is_favourite ? 'on' : ''}" data-row-fav="${escapeHtml(d.id)}" title="Toggle Favourite">${d.is_favourite ? '★' : '☆'}</button>
                          </div>
                          <div class="q-doc-row-main">
                            <div class="q-doc-row-title">${escapeHtml(d.title)}</div>
                            <div class="q-doc-row-sub">
                              <span>${escapeHtml(d.authors_display || 'Unknown author')}</span>
                              <span>·</span>
                              <span>${d.year ?? 'n.d.'}</span>
                              ${d.venue ? `<span>·</span><span>${escapeHtml(d.venue)}</span>` : ''}
                              <span>·</span>
                              <span class="q-citekey-inline">@${escapeHtml(d.citekey)}</span>
                            </div>
                            <div class="q-doc-row-pills">
                              <span class="q-stage-pill">${escapeHtml(d.reading_stage)}</span>
                              <span class="q-stars-inline">${'★'.repeat(d.rating)}${'☆'.repeat(5 - d.rating)}</span>
                              ${d.tags
                                .slice(0, 4)
                                .map((t) => `<span class="tag-pill">#${escapeHtml(t)}</span>`)
                                .join('')}
                              ${d.auto_tags
                                .slice(0, 3)
                                .map((t) => `<span class="tag-pill auto">✦ ${escapeHtml(t)}</span>`)
                                .join('')}
                            </div>
                          </div>
                          <div class="q-doc-row-actions">
                            <button class="btn" data-row-open="${escapeHtml(d.id)}" title="Open in Document Tab">Read</button>
                            <button class="btn" data-row-split="${escapeHtml(d.id)}" title="Open in Split Studio">Split</button>
                          </div>
                        </div>`;
                      })
                      .join('')
              }
            </div>`
          }
        </section>

        <!-- RIGHT: Classic Qiqqa Tabbed Document Inspector -->
        ${
          f.showRightInspector
            ? `
        <aside class="q-inspector-sidebar">
          ${
            !sel
              ? `<div class="q-empty-hint" style="padding:24px;">Select a document to inspect metadata, BibTeX, tags, and annotations.</div>`
              : `
            <div class="q-insp-tabs">
              <button class="q-insp-tab ${f.inspectorTab === 'overview' ? 'active' : ''}" data-insp-tab="overview">Overview</button>
              <button class="q-insp-tab ${f.inspectorTab === 'bibtex' ? 'active' : ''}" data-insp-tab="bibtex">BibTeX</button>
              <button class="q-insp-tab ${f.inspectorTab === 'annotations' ? 'active' : ''}" data-insp-tab="annotations">Annotations (${(ctx.marginNotes[sel.id] ?? []).length + sel.portals.length})</button>
            </div>
            <div class="q-insp-scroll">
              ${
                f.inspectorTab === 'overview'
                  ? `
                <div class="q-insp-block">
                  <div class="q-insp-title">${escapeHtml(sel.title)}</div>
                  <div class="q-insp-authors">${escapeHtml(sel.authors_display || 'Unknown author')}</div>
                  <div class="q-insp-meta-line">
                    <span>${sel.year ?? 'n.d.'}</span>
                    ${sel.venue ? `<span>· ${escapeHtml(sel.venue)}</span>` : ''}
                    <span>· ${sel.page_or_spine_cnt} pp.</span>
                  </div>
                  <div class="q-insp-primary-actions">
                    <button class="btn btn-primary" id="qi-open-tab">${icon('book', 14)} Open Tab</button>
                    <button class="btn" id="qi-open-split">${icon('split', 14)} Split</button>
                    <button class="btn" id="qi-open-refs">Refs Split</button>
                  </div>
                </div>

                <div class="q-insp-block">
                  <div class="q-insp-label">Reading Stage &amp; Rating</div>
                  <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
                    <select id="qi-stage-sel" class="select-ctrl" style="flex:1;">
                      ${stages
                        .map(
                          (st) =>
                            `<option value="${escapeHtml(st)}" ${sel.reading_stage === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
                        )
                        .join('')}
                    </select>
                    <button class="btn ${sel.is_favourite ? 'active-toggle' : ''}" id="qi-fav-btn">${sel.is_favourite ? '★ Fav' : '☆ Fav'}</button>
                  </div>
                  <div class="q-star-picker">
                    ${[1, 2, 3, 4, 5]
                      .map(
                        (r) =>
                          `<button class="q-star-btn ${r <= sel.rating ? 'on' : ''}" data-qi-rate="${r}" title="Rate ${r} stars">★</button>`
                      )
                      .join('')}
                  </div>
                </div>

                <div class="q-insp-block">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                    <span class="q-insp-label" style="margin:0;">Tags &amp; AutoTags</span>
                    <button class="q-link-btn" id="qi-add-tag">+ Add Tag</button>
                  </div>
                  <div style="display:flex;flex-wrap:wrap;gap:4px;">
                    ${sel.tags.map((t) => `<span class="tag-pill">#${escapeHtml(t)}</span>`).join('')}
                    ${sel.auto_tags.map((t) => `<span class="tag-pill auto">✦ ${escapeHtml(t)}</span>`).join('')}
                    ${sel.tags.length === 0 && sel.auto_tags.length === 0 ? `<span class="q-muted-mini">No tags assigned</span>` : ''}
                  </div>
                </div>

                <div class="q-insp-block">
                  <div class="q-insp-label">Abstract</div>
                  <div class="q-insp-abstract">${escapeHtml(sel.abstract_text || 'No abstract captured yet. Click Enrich DOI below to fetch scholarly metadata.')}</div>
                </div>

                <div class="q-insp-block">
                  <div class="q-insp-label">Document Actions</div>
                  <div style="display:flex;flex-wrap:wrap;gap:6px;">
                    ${
                      sel.doc_kind === 'vanilla'
                        ? `<button class="btn btn-primary" id="qi-attach-file">Attach PDF / EPUB</button>`
                        : ''
                    }
                    <button class="btn" id="qi-enrich-one">Enrich DOI</button>
                    <button class="btn" id="qi-make-card">+ FSRS Card</button>
                    <button class="btn" id="qi-copy-cite">Copy @${escapeHtml(sel.citekey)}</button>
                    <button class="btn" id="qi-delete-doc" style="color:var(--accent-danger);">Delete</button>
                  </div>
                </div>
              `
                  : f.inspectorTab === 'bibtex'
                    ? `
                <div class="q-insp-block">
                  <div class="q-insp-label">Citation Key &amp; Identifiers</div>
                  <div style="font-family:var(--font-mono);font-size:12px;margin-bottom:8px;">
                    Key: <strong>@${escapeHtml(sel.citekey)}</strong><br/>
                    DOI: ${escapeHtml(sel.doi || 'Not set')}
                  </div>
                  <div style="display:flex;gap:6px;margin-bottom:10px;">
                    <button class="btn btn-primary" id="qi-copy-bibtex">Copy BibTeX</button>
                    <button class="btn" id="qi-copy-cite2">Copy [@${escapeHtml(sel.citekey)}]</button>
                  </div>
                  <pre class="q-bibtex-pre">${escapeHtml(bibtexForDoc(sel))}</pre>
                </div>
              `
                    : `
                <div class="q-insp-block">
                  <div class="q-insp-label">Margin Notes &amp; Highlights (${(ctx.marginNotes[sel.id] ?? []).length})</div>
                  ${
                    (ctx.marginNotes[sel.id] ?? []).length === 0
                      ? `<div class="q-empty-mini">No highlights yet. Open the document and select any text to highlight or create an FSRS flashcard.</div>`
                      : (ctx.marginNotes[sel.id] ?? [])
                          .map((n) => `<div class="margin-note-card" style="margin-bottom:6px;">${escapeHtml(n)}</div>`)
                          .join('')
                  }
                </div>
                <div class="q-insp-block">
                  <div class="q-insp-label">Smart Jump &amp; Sioyek Portals (${sel.portals.length})</div>
                  ${
                    sel.portals.length === 0
                      ? `<div class="q-empty-mini">Open this PDF to auto-detect Figure/Table portals or pin custom portals.</div>`
                      : sel.portals
                          .slice(0, 8)
                          .map(
                            (p) =>
                              `<div class="q-portal-mini-item"><strong>${escapeHtml(p.label)}</strong> · ${escapeHtml(p.target)}<div class="q-muted-mini">${escapeHtml(p.caption.slice(0, 90))}</div></div>`
                          )
                          .join('')
                  }
                </div>
              `
              }
            </div>
          `
          }
        </aside>`
            : ''
        }
      </div>
    </div>
  `;

  // Wire Ribbon
  container.querySelector('#ql-add-files')?.addEventListener('click', ctx.onAddFiles);
  container.querySelector('#ql-add-vanilla')?.addEventListener('click', ctx.onAddVanilla);
  container.querySelector('#ql-import-bib')?.addEventListener('click', ctx.onImportBibRis);
  container.querySelector('#ql-enrich-doi')?.addEventListener('click', () => ctx.onEnrichDoi(sel ?? undefined));
  container.querySelector('#ql-report')?.addEventListener('click', ctx.onOpenAnnotationReport);
  container.querySelector('#ql-pivot')?.addEventListener('click', ctx.onTogglePivot);
  container.querySelector('#ql-expedition')?.addEventListener('click', ctx.onOpenExpedition);
  container.querySelector('#ql-brainstorm')?.addEventListener('click', ctx.onOpenBrainstorm);
  container.querySelector('#ql-citations')?.addEventListener('click', ctx.onOpenCitations);
  container.querySelector('#ql-duplicates')?.addEventListener('click', ctx.onRunDuplicateAudit);
  container.querySelector('#ql-split')?.addEventListener('click', ctx.onOpenSplitStudio);
  container.querySelector('#ql-word')?.addEventListener('click', ctx.onOpenWordInCite);
  container.querySelector('#ql-excel')?.addEventListener('click', ctx.onOpenExcelMatrix);
  container.querySelector('#ql-export-bib')?.addEventListener('click', ctx.onExportBibRis);

  container.querySelector('#ql-toggle-left')?.addEventListener('click', () => {
    f.showLeftFilters = !f.showLeftFilters;
    ctx.onFilterMutated();
  });
  container.querySelector('#ql-toggle-right')?.addEventListener('click', () => {
    f.showRightInspector = !f.showRightInspector;
    ctx.onFilterMutated();
  });

  // Wire Filter Accordion
  container.querySelectorAll<HTMLButtonElement>('[data-acc-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.accToggle!;
      f.collapsedGroups[k] = !f.collapsedGroups[k];
      ctx.onFilterMutated();
    });
  });

  const resetAllFilters = () => {
    f.stage = 'all';
    f.tag = '';
    f.autoTag = '';
    f.author = '';
    f.venue = '';
    f.year = '';
    f.kind = 'all';
    f.minRating = 0;
    f.favouritesOnly = false;
    ctx.onFilterMutated();
  };
  container.querySelector('#ql-clear-filters')?.addEventListener('click', resetAllFilters);
  container.querySelector('#ql-clear-chips-all')?.addEventListener('click', resetAllFilters);

  container.querySelectorAll<HTMLButtonElement>('[data-clear-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.clearChip;
      if (k === 'stage') f.stage = 'all';
      else if (k === 'tag') f.tag = '';
      else if (k === 'autoTag') f.autoTag = '';
      else if (k === 'author') f.author = '';
      else if (k === 'venue') f.venue = '';
      else if (k === 'year') f.year = '';
      else if (k === 'kind') f.kind = 'all';
      else if (k === 'rating') f.minRating = 0;
      else if (k === 'fav') f.favouritesOnly = false;
      ctx.onFilterMutated();
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-f-stage]').forEach((b) =>
    b.addEventListener('click', () => {
      f.stage = b.dataset.fStage || 'all';
      ctx.onFilterMutated();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-f-tag]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.fTag || '';
      f.tag = f.tag === v ? '' : v;
      ctx.onFilterMutated();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-f-autotag]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.fAutotag || '';
      f.autoTag = f.autoTag === v ? '' : v;
      ctx.onFilterMutated();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-f-kind]').forEach((b) =>
    b.addEventListener('click', () => {
      f.kind = (b.dataset.fKind as LibraryFilterState['kind']) || 'all';
      ctx.onFilterMutated();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-f-fav]').forEach((b) =>
    b.addEventListener('click', () => {
      f.favouritesOnly = !f.favouritesOnly;
      ctx.onFilterMutated();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-f-rating]').forEach((b) =>
    b.addEventListener('click', () => {
      const r = Number(b.dataset.fRating || '0');
      f.minRating = f.minRating === r ? 0 : r;
      ctx.onFilterMutated();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-f-year]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.fYear || '';
      f.year = f.year === v ? '' : v;
      ctx.onFilterMutated();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-f-author]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.fAuthor || '';
      f.author = f.author === v ? '' : v;
      ctx.onFilterMutated();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-f-venue]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.fVenue || '';
      f.venue = f.venue === v ? '' : v;
      ctx.onFilterMutated();
    })
  );

  // Wire Search & Sort
  const sInput = container.querySelector<HTMLInputElement>('#ql-search-input');
  sInput?.addEventListener('input', () => ctx.onSearchChange(sInput.value));
  sInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') ctx.onRunGroundedQa();
  });
  container.querySelector('#ql-ask-qa')?.addEventListener('click', ctx.onRunGroundedQa);
  container.querySelector('#ql-sort-select')?.addEventListener('change', (e) => {
    f.sortBy = (e.target as HTMLSelectElement).value as LibraryFilterState['sortBy'];
    ctx.onFilterMutated();
  });

  container.querySelector('#ql-close-qa')?.addEventListener('click', ctx.onCloseQa);
  container.querySelector('#ql-close-dups')?.addEventListener('click', ctx.onCloseDuplicates);
  container.querySelector('#ql-empty-add')?.addEventListener('click', ctx.onAddFiles);

  container.querySelectorAll<HTMLButtonElement>('[data-qa-open]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.qaOpen;
      if (id) ctx.onOpenDocTab(id);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-remove-dup]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.removeDup;
      if (id) ctx.onRemoveDuplicateDoc(id);
    })
  );

  // Wire Document Rows
  container.querySelectorAll<HTMLElement>('.q-doc-row').forEach((row) => {
    const id = row.dataset.docId!;
    row.addEventListener('click', () => ctx.onSelectDoc(id));
    row.addEventListener('dblclick', () => ctx.onOpenDocTab(id));
  });
  container.querySelectorAll<HTMLButtonElement>('[data-row-open]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.onOpenDocTab(b.dataset.rowOpen!);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-row-split]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.onOpenDocSplit(b.dataset.rowSplit!);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-row-fav]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const d = ctx.allDocs.find((x) => x.id === b.dataset.rowFav);
      if (d) ctx.onToggleFavourite(d);
    })
  );

  // Wire Right Inspector
  container.querySelectorAll<HTMLButtonElement>('[data-insp-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      f.inspectorTab = b.dataset.inspTab as LibraryFilterState['inspectorTab'];
      ctx.onFilterMutated();
    })
  );
  if (sel) {
    container.querySelector('#qi-open-tab')?.addEventListener('click', () => ctx.onOpenDocTab(sel.id));
    container.querySelector('#qi-open-split')?.addEventListener('click', () => ctx.onOpenDocSplit(sel.id));
    container.querySelector('#qi-open-refs')?.addEventListener('click', () => ctx.onOpenDocRefsSplit(sel.id));
    container.querySelector('#qi-stage-sel')?.addEventListener('change', (e) =>
      ctx.onUpdateStage(sel, (e.target as HTMLSelectElement).value)
    );
    container.querySelector('#qi-fav-btn')?.addEventListener('click', () => ctx.onToggleFavourite(sel));
    container.querySelectorAll<HTMLButtonElement>('[data-qi-rate]').forEach((b) =>
      b.addEventListener('click', () => ctx.onUpdateRating(sel, Number(b.dataset.qiRate || '3')))
    );
    container.querySelector('#qi-add-tag')?.addEventListener('click', () => ctx.onAddTag(sel));
    container.querySelector('#qi-attach-file')?.addEventListener('click', () => ctx.onAttachFileToVanilla(sel));
    container.querySelector('#qi-enrich-one')?.addEventListener('click', () => ctx.onEnrichDoi(sel));
    container.querySelector('#qi-make-card')?.addEventListener('click', () => ctx.onCreateFlashcardFromDoc(sel));
    container.querySelector('#qi-copy-cite')?.addEventListener('click', () =>
      ctx.onCopyText(`@${sel.citekey}`, `[@${sel.citekey}]`)
    );
    container.querySelector('#qi-copy-cite2')?.addEventListener('click', () =>
      ctx.onCopyText(`[@${sel.citekey}]`, `[@${sel.citekey}]`)
    );
    container.querySelector('#qi-copy-bibtex')?.addEventListener('click', () =>
      ctx.onCopyText('BibTeX', bibtexForDoc(sel))
    );
    container.querySelector('#qi-delete-doc')?.addEventListener('click', () => ctx.onDeleteDoc(sel));
  }
}

function renderPivotMatrixHtml(docs: DocRecord[], stages: string[]): string {
  return `
    <div class="q-pivot-wrap">
      <h3 style="margin:0 0 10px;font-size:15px;">Classic Qiqqa Pivot Table — Reading Stage × Document Format (${docs.length} docs)</h3>
      <table class="pivot-table">
        <thead>
          <tr>
            <th>Reading Stage</th>
            <th>PDF</th>
            <th>EPUB</th>
            <th>Vanilla Ref</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          ${stages
            .map((st) => {
              const row = docs.filter((d) => d.reading_stage === st);
              const pdf = row.filter((d) => d.doc_kind === 'pdf').length;
              const epub = row.filter((d) => d.doc_kind.startsWith('epub')).length;
              const van = row.filter((d) => d.doc_kind === 'vanilla').length;
              return `<tr><td><strong>${escapeHtml(st)}</strong></td><td>${pdf}</td><td>${epub}</td><td>${van}</td><td><strong>${row.length}</strong></td></tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}
