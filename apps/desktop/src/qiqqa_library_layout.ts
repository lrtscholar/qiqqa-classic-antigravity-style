// Qiqqa Library screen markup: toolbar, filter explorer frame and centre catalog.

import { currentQuickSearchMode, quickSearchModeSelectHtml } from './quick_search_ui';
import type { DocRecord } from './bridge';
import { icon } from './icons';
import { estimateReadingMinutes } from './home_library_reader_pro';
import { escapeHtml, getDocThemeSwatchGradient, renderToolbarButtonHtml } from './qiqqa_widgets';
import { type LibraryFilterState } from './qiqqa_library_filters';
import type { SmartLibraryCollection } from './home_library_reader_pro';
import type { QiqqaLibraryCtx } from './qiqqa_library';
import { SEED_DOCUMENTS } from './data';
import { html, rawHtml } from './html_util';
import type { LibraryViewPrefs } from './library_view_prefs';
import { renderLibraryTableHtml, tableWindow } from './library_table_view';

const CARDS_PER_PAGE = 500;
const SEED_DOC_IDS = new Set(SEED_DOCUMENTS.map((d) => d.id));

/** Writes the library screen frame (toolbar, explorer, stage host) into the container. */
export function renderLibraryScreenFrame({
  activeFilterParts,
  container,
  ctx,
}: {
  activeFilterParts: string[];
  container: HTMLElement;
  ctx: QiqqaLibraryCtx;
}) {
  container.innerHTML = `
    <div class="is-e259c91">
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
            tooltip: 'Local CPU Semantic Search (hashed word vectors, no neural model) & Grounded Research Copilot over this library.',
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
          ${quickSearchModeSelectHtml(currentQuickSearchMode())}
          <div class="aug-search-border">
            ${icon('search', 14)}
            <input
              id="lc-quick-search" aria-label="Search the library"
              class="aug-search-input"
              type="text"
              value="${escapeHtml(ctx.searchQuery)}"
              placeholder="Search ${escapeHtml(ctx.activeLibrary?.title || 'library')} (Ctrl+F)..."
            />
            <button class="is-f2d6bd2 aug-small-btn" id="lc-ask-qa" title="Grounded Extractive Q&amp;A across library">Ask</button>
            <button aria-label="Search Syntax Help" class="is-0e0653f aug-small-btn" id="lc-search-help" title="Search Syntax Help">?</button>
            <button class="aug-small-btn" id="lc-adv-search" title="Build a search from conditions and save it as a smart collection">Advanced</button>
            ${
              ctx.searchQuery || activeFilterParts.length > 0
                ? `<button class="is-f2d6bd2 aug-small-btn" id="lc-reset-all">Reset</button>`
                : ''
            }
          </div>
        </div>
      </div>

      <!-- Adaptive Reshapable / Movable 3-Pane Library Stage -->
      <div id="lc-adaptive-stage" class="is-439bc5e"></div>
    </div>
  `;
}

/** Builds the centre catalog: filter overview, banners and document rows. */
export function renderLibraryCatalogHtml({
  activeFilterParts,
  checkedSet,
  ctx,
  f,
  missingBibCount,
  rows,
  sel,
  smartCols,
  view,
}: {
  view: LibraryViewPrefs;
  activeFilterParts: string[];
  checkedSet: Set<string>;
  ctx: QiqqaLibraryCtx;
  f: LibraryFilterState;
  missingBibCount: number;
  rows: { doc: DocRecord; score: number; origIdx: number; }[];
  sel: DocRecord | null;
  smartCols: SmartLibraryCollection[];
}): string {
  const show = Object.fromEntries(view.columns.map((c) => [c, true])) as Partial<Record<LibraryViewPrefs['columns'][number], boolean>>;
  const cardIndex = rows.findIndex((row) => row.doc.id === sel?.id);
  const paged = view.mode === 'cards' && rows.length > CARDS_PER_PAGE;
  const cardStart = paged ? Math.floor(Math.max(0, cardIndex) / CARDS_PER_PAGE) * CARDS_PER_PAGE : 0;
  const cardEnd = Math.min(cardStart + CARDS_PER_PAGE, rows.length);
  const cardRows = paged ? rows.slice(cardStart, cardEnd) : rows;
  const cardPager = paged ? html`
    <nav class="q-cat-card-page" aria-label="Catalog pages">
      <button class="aug-small-btn" type="button" data-lc-card-page="${cardStart - CARDS_PER_PAGE}" ${cardStart === 0 ? 'disabled' : ''}>Previous papers</button>
      <span role="status">Papers ${cardStart + 1}–${cardEnd} of ${rows.length}</span>
      <button class="aug-small-btn" type="button" data-lc-card-page="${cardEnd}" ${cardEnd === rows.length ? 'disabled' : ''}>Next papers</button>
    </nav>` : '';
  const centerCatalogHtml = `
        <div class="is-de91287" id="lc-catalog-zone" tabindex="0">
          <!-- Smart Dynamic Collections & Quick Batch Tools Bar -->
          <div class="is-5977652 q-smart-tools">
            <span class="is-577ab81">Smart views</span>
            ${smartCols
              .map(
                (sc) =>
                  `<button class="aug-small-btn" data-lc-smart="${escapeHtml(sc.id)}" title="Show this smart collection (right-click to rename, update or delete; drop papers here to tag them when it filters by a tag)" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${escapeHtml(sc.name)}</button>`
              )
              .join('')}
            ${
              ctx.searchQuery.trim()
                ? `<button class="is-9ca3403 aug-small-btn primary" id="lc-save-smart">+ Save "${escapeHtml(ctx.searchQuery.trim().slice(0, 18))}"</button>`
                : ''
            }
            <button class="aug-small-btn" id="lc-smart-manage" title="Rename, update, reorder or delete smart collections" aria-label="Manage smart collections" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${icon('ink', 13)} Manage</button>
            <div style="margin-left:auto;display:inline-flex;gap:4px;flex-wrap:wrap;">
              ${checkedSet.size > 0 ? `<button class="aug-small-btn primary" id="lc-batch-edit-button" title="Edit the checked papers together (Ctrl+E)" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${icon('ink', 13)} Edit ${checkedSet.size} checked</button>` : ''}
              ${checkedSet.size > 1 ? `<button class="aug-small-btn" id="lc-merge-checked" title="Merge the checked copies of one paper (Ctrl+Shift+M)" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${icon('duplicate', 13)} Merge ${checkedSet.size}</button>` : ''}
              <button class="aug-small-btn" id="lc-lookup-id" title="Add or update a reference from a DOI, ISBN, PubMed ID or arXiv ID" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${icon('search', 13)} Look up ID</button>
              <button class="aug-small-btn" id="lc-view-menu" aria-haspopup="dialog" title="Cards or table, row density and columns" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${icon('matrix', 13)} View ▾</button>
              <button class="aug-small-btn" id="lc-batch-citekeys" title="Standardize BibTeX citekey patterns across visible/checked papers" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${icon('citations', 13)} Format Citekeys</button>
              <button class="aug-small-btn" id="lc-bib-exchange" title="Paste BibTeX/RIS/CSL-JSON or export Static HTML Portfolio" style="padding:1px 7px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${icon('swap_h', 13)} Import / HTML Portfolio</button>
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
              <div class="is-b88d181">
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
            <div class="is-ca9a786" role="region" aria-label="Ask results">
              <div class="is-50c1f5a">
                <strong>Grounded Extractive Passages for "${escapeHtml(ctx.searchQuery)}"</strong>
                <button class="aug-small-btn" id="lc-close-qa">Close</button>
              </div>
              ${
                ctx.groundedExcerpts.length === 0
                  ? html`<div class="is-81b933e" role="status">${ctx.catalogLoad === 'loading'
                    ? 'Checking the rest of this library…'
                    : ctx.catalogLoad === 'error' ? 'Some records are unavailable. Retry the library load.'
                      : 'No matching passages found.'}</div>`
                  : ctx.groundedExcerpts
                      .map((ex) => {
                        const dt =
                          ex.title ||
                          ctx.allDocs.find((d) => d.id === ex.doc_id)?.title ||
                          ex.doc_id;
                        return `<div class="is-c328852">
                          <div>"${escapeHtml(ex.sentence)}" <span class="is-81b933e">— <strong>${escapeHtml(dt)}</strong> (${escapeHtml(ex.location)})</span></div>
                          <button class="aug-small-btn" data-qa-open="${escapeHtml(ex.doc_id)}" data-qa-page="${escapeHtml(/^page:([1-9]\d*)$/.exec(ex.location)?.[1] ?? '')}">Open</button>
                        </div>`;
                      })
                      .join('')
              }
            </div>`
              : ''
          }

          ${cardPager}
          <!-- LibraryCatalogControl ListView -->
          <div class="q-catalog-listview q-density-${view.density}" id="lc-listview">
            ${view.mode === 'table' ? renderLibraryTableHtml({ rows, view, touchMode: ctx.touchMode, selectedId: sel?.id ?? null, checked: checkedSet, sortField: f.sortField, sortAsc: f.sortAsc, getExtra: ctx.getExtra, window: tableWindow(rows.length, rows.findIndex((r) => r.doc.id === sel?.id), f.tableWindow?.total === rows.length ? f.tableWindow.start : null) }) : rawHtml('')}
            ${view.mode === 'table' ? '' : cardRows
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
                      ${isSel ? 'aria-current="true"' : ''}
                      draggable="true"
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
                          ${show.year ? `<span class="q-cat-year">${d.year ?? ''}</span>` : ''}
                        </div>
                        ${
                          show.authors || show.venue
                            ? `<div class="q-cat-line2">
                          ${show.authors ? `<span class="q-cat-authors" title="${escapeHtml(d.authors_display || 'Unknown authors')}">${escapeHtml(d.authors_display || 'Unknown authors')}</span>` : '<span></span>'}
                          ${show.venue ? `<span class="q-cat-pub" title="${escapeHtml(d.venue || '')}">${escapeHtml(d.venue || '')}</span>` : ''}
                        </div>`
                            : ''
                        }
                        <div class="q-cat-line3">
                          <div class="q-cat-left-meta">
                            <label class="q-chk-hit"><input type="checkbox" aria-label="Select ${escapeHtml(d.title)}" data-cat-chk="${escapeHtml(d.id)}" ${isChecked ? 'checked' : ''} title="Select for batch operations (Ctrl+A selects all)" /></label>
                            ${show.tags ? `<span class="q-cat-tags" title="Tags: ${escapeHtml([...d.tags, ...d.auto_tags.slice(0, 2).map((a) => `✦${a}`)].join('; '))}">${escapeHtml([...d.tags, ...d.auto_tags.slice(0, 2).map((a) => `✦${a}`)].join('; '))}</span>` : ''}
                          </div>
                          <div class="q-cat-right-meta">
                            ${[
                              show.stage ? html`<span title="Reading stage">${d.reading_stage || 'Unread'}</span>` : '',
                              show.citekey ? html`<span title="BibTeX Key">${d.citekey || 'nokey'}</span>` : '',
                              show.rating && d.rating > 0 ? html`<span style="color:var(--q-star);" title="Rating">${'★'.repeat(d.rating)}</span>` : '',
                              show.pages ? (d.page_or_spine_cnt > 0 ? html`<span title="Page count &amp; estimated reading duration">${d.page_or_spine_cnt} pp (~${estMins}m)</span>` : html`<span>no pages</span>`) : '',
                              show.added && extra.dateAdded ? html`<span title="Date added">${extra.dateAdded}</span>` : '',
                              show.doi && d.doi ? html`<span title="DOI">${d.doi}</span>` : '',
                            ]
                              .filter((x) => x !== '')
                              .join('<span aria-hidden="true">-</span>')}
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
                        ? `<div class="is-5e6c7f3">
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
              <button class="aug-small-btn" id="lc-hide-empty" aria-label="Hide this tip" title="Hide this tip">✕</button>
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
              <button class="aug-small-btn" id="lc-hide-bibbanner" aria-label="Hide this banner" title="Hide this banner">✕</button>
            </div>`
              : ''
          }
        </div>
  `;
  return centerCatalogHtml;
}
