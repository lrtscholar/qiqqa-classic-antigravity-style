// Reader shell markup: the top toolbar tray and the adaptive stage with its left and right sidebars.
import { getPendingEvidence } from './reader_evidence';
import { activePdfId } from './pdf_file_details';
import { icon } from './icons';
import { renderToolbarButtonHtml } from './qiqqa_widgets';
import { estimateReadingMinutes } from './home_library_reader_pro';
import { mountAdaptiveSidebarStage, orderAndFilterSections, type SidebarSectionMeta } from './theme_and_layout';
import { renderEpubReaderCardHtml } from './qiqqa_reader_epub';
import {
  renderContinuousPdfPlaceholdersHtml,
  renderFloatingSubToolbarHtml,
  renderVanillaReferenceStageHtml,
} from './qiqqa_reader_stage';
import type { ReaderSession } from './qiqqa_reader_types';
import { html, rawHtml, setHtml } from './html_util';
import { renderReaderRetractionBanner } from './reader_retraction_banner';
import { canRetryHighlight } from './reader_annotation_changes';
import { isTauriRuntime } from './bridge';

function mountHighlightDrafts(slot: HTMLElement, { doc, extra, ctx, isEpub }: ReaderSession) {
  const render = () => {
    const drafts = extra.highlights?.filter((mark) => mark.nativeDraft) ?? [];
    if (!drafts.length) {
      slot.replaceChildren();
      return;
    }
    const failed = drafts.filter((mark) => mark.nativeDraft?.status === 'failed');
    const retry = isTauriRuntime() ? failed.filter((mark) =>
      canRetryHighlight(mark, ctx.libraryId, doc.id, doc.content_blake3)) : [];
    const places = [...new Set(failed.map((mark) => mark.page))].sort((a, b) => a - b);
    setHtml(slot, html`<div class="reader-highlight-drafts" role="alert">
      ${failed.length > 0 && html`<span>Library save failed for ${failed.length === 1 ? 'a highlight' : failed.length + ' highlights'}
        on ${isEpub ? 'chapter' : 'page'}${places.length === 1 ? '' : 's'} ${places.join(', ')}.
        The Reader kept a local draft. Native reports omit it.</span>`}
      ${failed.length > retry.length && html`<span>Reopen the original file in its desktop library to retry.</span>`}
      ${drafts.length > failed.length && html`<span>A highlight save is unconfirmed. Check the library report before adding another copy.</span>`}
      ${retry.length > 0 && html`<button type="button" class="aug-small-btn">Retry saving ${retry.length === 1 ? 'highlight' : retry.length + ' highlights'}</button>`}
    </div>`);
    const button = slot.querySelector('button');
    button?.addEventListener('click', () => {
      button.disabled = true;
      ctx.onSaveHighlight(doc, retry);
    });
  };
  slot.addEventListener('folio:highlight-status', render);
  render();
}

export function mountReaderLayout(rv: ReaderSession, left: { sectionsMeta: SidebarSectionMeta[]; accordionMap: Record<string, string> }) {
  const { container, ctx, doc, rs, extra, isEpub, hasPdfPayload, epubChapters } = rv;
  // Fit Width is the 1-Up width fit; in 2-Up / 4-Up only the layout button shows as active.
  const fitWidthActive = rs.fitMode === 'width' && rs.zoomLayout === '1up';
    const readerLeftSectionsMeta = left.sectionsMeta;
    const readerAccordionMap = left.accordionMap;
  setHtml(container, html`
    <div class="is-e259c91" id="pr-root-focus" tabindex="0">
      <!-- PDFReadingControl.xaml: Top AugmentedToolBarTray with Clear Labels & 1-Click Fit Width / OCR -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-tool-hand',
            priority: 3,
            iconName: 'hand',
            caption: 'Hand',
            tooltip: 'Hand Pan Tool — Drag page to pan smoothly. (Ctrl+M)',
            checked: rs.toolMode === 'hand',
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-tool-select',
            priority: 3,
            iconName: 'text_select',
            caption: 'Select',
            tooltip: 'Select Text Tool — Select words for quick 12-colour highlight & Qiqqa actions.',
            checked: rs.toolMode === 'select',
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-tool-hl',
            priority: 3,
            iconName: 'highlighter',
            caption: 'Highlight',
            tooltip: 'Highlighter Tool — 12 semantic colours + custom colour + Eraser. Drag across text to highlight. (Ctrl+H)',
            checked: rs.toolMode === 'highlight',
            hasDropdown: true,
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-tool-annot',
            priority: 3,
            iconName: 'box_annot',
            caption: 'Box',
            tooltip: 'Box Annotation Tool — Drag a semi-transparent coloured box on any page to add notes, tags & snapshot (Alt+B)',
            checked: rs.toolMode === 'annotation',
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-tool-ink',
            priority: 3,
            iconName: 'ink',
            caption: 'Ink',
            tooltip: 'Stylus Freehand Ink — Draw smooth persisted ink annotations on any page. (Ctrl+I)',
            checked: rs.toolMode === 'ink',
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-tool-cam',
            iconName: 'camera',
            caption: 'Snap',
            tooltip: 'Snapshot Camera — Drag an area to copy PNG, extract table to Excel, or create Image Occlusion card. (Ctrl+R)',
            checked: rs.toolMode === 'camera',
          }))}

          <div class="aug-spacer pr-tb-sep"></div>

          <div class="pr-zoom-group">
            <button aria-label="Zoom out" class="aug-small-btn pr-zoom-step" id="pr-btn-zout" title="Zoom Out (Ctrl+-)">−</button>
            <button class="aug-small-btn pr-zoom-menu" id="pr-btn-zoom" title="Zoom Layout (1-Up / 2-Up / N-Up / Single Page) &amp; Rotate">
              <span id="pr-zoom-pct-lbl">${Math.round(rs.scale * 100)}%</span> ▾
            </button>
            <button aria-label="Zoom in" class="aug-small-btn pr-zoom-step" id="pr-btn-zin" title="Zoom In (Ctrl+=)">+</button>
          </div>
          <div class="pr-zoom-group pr-fit-width-group" data-tb-priority="2">
            <button class="aug-small-btn ${fitWidthActive ? 'primary' : ''}" id="pr-btn-fit-width" aria-pressed="${String(fitWidthActive)}" title="Fit the page to the full stage width (W or Ctrl+0)">Fit Width</button>
          </div>
          <div class="pr-zoom-group pr-fit-group" role="group" aria-label="Page fit and layout">
            <button class="aug-small-btn ${rs.fitMode === 'page' ? 'primary' : ''}" id="pr-btn-fit-page" aria-pressed="${String(rs.fitMode === 'page')}" title="Fit the whole page inside the stage (F)">Fit Page</button>
            <button class="aug-small-btn ${rs.zoomLayout === '1up' && rs.continuousScroll ? 'primary' : ''}" id="pr-layout-1up" aria-pressed="${String(rs.zoomLayout === '1up' && rs.continuousScroll)}" title="1-Up: one page across, continuous scroll">1-Up</button>
            <button class="aug-small-btn ${rs.zoomLayout === '2up' ? 'primary' : ''}" id="pr-layout-2up" aria-pressed="${String(rs.zoomLayout === '2up')}" title="2-Up: two pages side by side, continuous scroll">2-Up</button>
            <button class="aug-small-btn ${rs.zoomLayout === '4up' ? 'primary' : ''}" id="pr-layout-4up" aria-pressed="${String(rs.zoomLayout === '4up')}" title="4-Up: four pages side by side, overview scroll">4-Up</button>
          </div>

          <div class="aug-spacer pr-tb-sep"></div>

          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-btn-ocr',
            iconName: 'sparkles',
            caption: rs.ocrRunning ? 'OCR…' : 'OCR',
            tooltip: 'Run Local CPU OCR on scanned / image-only pages so text can be highlighted & searched.',
            checked: Boolean(extra.ocrPages && Object.keys(extra.ocrPages).length > 0),
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-btn-split',
            iconName: 'split',
            caption: 'Split',
            tooltip: 'Split this page (Same PDF Left|Right or Top/Bottom, or Split with Word .docx / Excel .xlsx / Notes / 2×2 Quarters / Pop-Out).',
            hasDropdown: true,
            checked: rs.inlineSplitMode !== 'none',
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-btn-incite',
            iconName: 'quote',
            caption: 'Cite',
            tooltip: 'Cite this document in Word (.docx), Typst, or Clipboard.',
            hasDropdown: true,
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-btn-explore',
            iconName: 'expedition',
            tooltip: 'Explore in Expedition, Brainstorm, Annotation Report, or Sioyek Portal.',
            hasDropdown: true,
            iconOnly: true,
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-btn-ruler',
            iconName: 'ruler',
            tooltip: 'Toggle Sioyek Visual Focus Reading Ruler.',
            checked: rv.appAppearance.readingRulerEnabled,
            iconOnly: true,
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-btn-fs',
            iconName: 'fullscreen',
            tooltip: 'Distraction-free full-screen reading mode (F11, Esc to exit).',
            checked: rs.fullScreen,
            iconOnly: true,
          }))}

          <div class="aug-spacer pr-tb-sep"></div>

          <button aria-label="Jump Back to Previous Visited Page" class="aug-small-btn" id="pr-btn-hist-back" title="Jump Back to Previous Visited Page (Alt+Left)" ${rs.visitedCursor <= 0 ? 'disabled' : ''} style="padding:2px 5px;">↶</button>
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-btn-prev',
            iconName: 'arrow_left',
            tooltip: 'Previous page (PageUp).',
            iconOnly: true,
          }))}
          <div class="is-73895fd">
            <input
              id="pr-page-input"
              value="${isEpub ? rs.epubChapterIdx + 1 : rs.page}"
              class="is-a6be5ef"
              title="Type a page number and press ENTER to jump (Ctrl+G)"
            />
            <span id="pr-total-pages-lbl">/ ${rv.totalPages}</span>
            <span id="pr-reading-eta-pill" class="is-207a0d4" title="Reading progress &amp; estimated reading time remaining">(${Math.round(((isEpub ? rs.epubChapterIdx + 1 : rs.page) / Math.max(1, rv.totalPages)) * 100)}% · ~${Math.max(1, Math.round(estimateReadingMinutes(doc) * (1 - ((isEpub ? rs.epubChapterIdx : rs.page - 1) / Math.max(1, rv.totalPages)))))}m left)</span>
          </div>
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-btn-next',
            iconName: 'arrow_right',
            tooltip: 'Next page (PageDown).',
            iconOnly: true,
          }))}
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-btn-bookmarks',
            iconName: 'bookmark',
            tooltip: 'Bookmarks (1..5) and Jump to Paper Sections / References.',
            hasDropdown: true,
            iconOnly: true,
          }))}
          <button class="aug-small-btn" id="pr-btn-companion" title="Paper Companion Lab: Auto Acronym Glossary, Paper-vs-Paper Diff Comparator, Cited-Refs Matcher, Send to Obsidian Lit Note &amp; Auto-Build Anki Deck">🔬 Lab</button>
          ${rawHtml(renderToolbarButtonHtml({
            id: 'pr-btn-misc',
            iconName: 'settings',
            tooltip: 'PDF Tools: Local OCR, Companion Lab, Obsidian Lit Note, Anki Auto-Deck, Reading Ruler, Minimap, SpeedRead, Read Out Loud, Print.',
            hasDropdown: true,
            iconOnly: true,
          }))}
        </div>

        <div class="aug-toolbar-right">
          <div class="is-4d9efe7 aug-search-border">
            ${icon('search', 13)}
            <input
              id="pr-pdf-search"
              class="is-7b4569d aug-search-input"
             
              value="${rs.inPdfQuery}"
              placeholder="Find in PDF (Ctrl+F)..."
              title="Type to search across all pages — Enter: Next Match, Shift+Enter: Prev Match, Esc: Clear"
            />
            <span id="pr-search-cnt-badge" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);font-variant-numeric:tabular-nums;white-space:nowrap;${rs.inPdfHits.length > 0 ? '' : 'display:none;'}">
              ${rs.inPdfHits.length > 0 ? html`${rs.inPdfActiveIdx + 1}/${rs.inPdfHits.length}` : ''}
            </span>
            <button aria-label="Previous match" class="aug-small-btn" id="pr-search-prev" title="Previous Match (Shift+Enter)" style="padding:0 4px;${rs.inPdfHits.length > 0 ? '' : 'display:none;'}">▲</button>
            <button aria-label="Next match" class="aug-small-btn" id="pr-search-next" title="Next Match (Enter)" style="padding:0 4px;${rs.inPdfHits.length > 0 ? '' : 'display:none;'}">▼</button>
            <button aria-label="Clear search and evidence marks" class="aug-small-btn" id="pr-clear-search" title="Clear search and evidence marks (Esc)" style="padding:0 4px;${rs.inPdfHits.length > 0 || rs.inPdfQuery || getPendingEvidence(rv.source) ? '' : 'display:none;'}">✕</button>
          </div>
        </div>
      </div>

      <!-- Adaptive Reshapable & Movable Reader Stage -->
      <div id="pr-adaptive-stage" class="is-7404829"></div>
    </div>
  `);

  const adaptiveHost = container.querySelector<HTMLElement>('#pr-adaptive-stage')!;
  mountAdaptiveSidebarStage(adaptiveHost, {
    viewKind: 'reader',
    onLayoutMutated: () => ctx.onRerender(),
    mountCenter: (centerHost) => {
      setHtml(centerHost, html`
        <div class="is-44376d3">
          <div id="pr-subtoolbar-slot">${rawHtml(renderFloatingSubToolbarHtml(rs, isEpub, epubChapters))}</div>
          <div id="pr-retraction-banner-slot"></div>
          <div data-reader-drafts></div>
          <div id="pr-ocr-banner-slot"></div>

          <div
            id="pr-dual-split-wrap"
            style="position:relative;flex:1;min-height:0;display:flex;flex-direction:${rs.inlineSplitMode === 'horizontal' ? 'column' : 'row'};overflow:hidden;"
          >
            <!-- Sioyek Visual Focus Reading Ruler -->
            <div
              id="pr-reading-ruler"
              class="q-reading-focus-ruler"
              style="display:${rv.appAppearance.readingRulerEnabled ? 'block' : 'none'};top:38%;"
            ></div>

            <!-- PRIMARY CONTINUOUS SCROLLABLE STAGE -->
            <div
              class="pdf-reading-stage ${rs.toolMode === 'hand' ? 'hand-cursor' : rs.toolMode === 'annotation' || rs.toolMode === 'camera' ? 'crosshair-cursor' : ''}"
              id="pr-stage"
              tabindex="0"
              style="outline:none;flex:${rs.inlineSplitMode !== 'none' ? html`${rs.inlineSplitRatio * 100} 1 0%` : '1 1 0%'};"
            >
              <div class="pdf-pages-grid ${rs.zoomLayout === '4up' ? 'layout-4up' : rs.zoomLayout === '2up' ? 'layout-2up' : rs.zoomLayout === 'nup' ? 'layout-nup' : 'layout-1up'}" id="pr-pages-host">
                ${
                  isEpub
                    ? rawHtml(renderEpubReaderCardHtml(doc, rs, epubChapters))
                    : !hasPdfPayload
                      ? rawHtml(renderVanillaReferenceStageHtml(doc, extra))
                      : rawHtml(renderContinuousPdfPlaceholdersHtml(rs, rv.totalPages, 'primary'))
                }
              </div>
            </div>

            <!-- Chartero-Style Scrollbar Annotation Minimap Gutter -->
            <div id="pr-minimap-gutter" class="q-pdf-minimap-gutter" title="Annotation Minimap — Click any colour tick or bar position to jump to that page"></div>

            ${
              rs.inlineSplitMode !== 'none' && !isEpub && hasPdfPayload
                ? html`
              <div
                class="${rs.inlineSplitMode === 'horizontal' ? 'dtl-splitter-h' : 'dtl-splitter-v'}"
                id="pr-inline-splitter"
                title="Drag to resize split reader panes · Double-click to reset 50/50"
              ></div>
              <!-- SECONDARY INDEPENDENT CONTINUOUS SCROLLABLE STAGE -->
              <div style="flex:${(1 - rs.inlineSplitRatio) * 100} 1 0%;min-width:220px;min-height:160px;display:flex;flex-direction:column;overflow:hidden;background:var(--q-base);">
                <div class="reader-secondary-bar">
                  <span class="is-ddc8e76">
                    ${icon('split', 13)} Split View (Independent Scroll)
                  </span>
                  <div class="is-f28d971">
                    <button class="aug-small-btn" id="pr-sec-jump-refs" title="Scroll right/bottom pane directly to References page">References (p.${rv.totalPages})</button>
                    <button class="aug-small-btn" id="pr-sec-jump-p1" title="Scroll to Page 1">p.1</button>
                    <span class="is-e60eb20">Page <input id="pr-sec-page-in" value="${rs.secondaryPage}" class="is-c7a9199" /> / ${rv.totalPages}</span>
                    <button class="aug-small-btn ${rs.secondaryFitMode === 'width' ? 'primary' : ''}" id="pr-sec-fitw" title="Fit secondary pane width">Fit W</button>
                    <button aria-label="Zoom out secondary pane" class="aug-small-btn" id="pr-sec-zout" title="Zoom out secondary pane">−</button>
                    <button aria-label="Zoom in secondary pane" class="aug-small-btn" id="pr-sec-zin" title="Zoom in secondary pane">+</button>
                    <button aria-label="Synced scroll" class="aug-small-btn" id="pr-sec-sync" aria-pressed="false" title="Synced scroll: scroll both panes together, keeping their current page offset">🔗 Sync</button>
                    <button aria-label="Close split pane" class="aug-small-btn" id="pr-sec-close" title="Close split pane">✕</button>
                  </div>
                </div>
                <div class="is-e0b4b6b pdf-reading-stage" id="pr-stage-secondary" tabindex="0">
                  <div class="pdf-pages-grid layout-1up" id="pr-pages-host-secondary">
                    ${rawHtml(renderContinuousPdfPlaceholdersHtml(rs, rv.totalPages, 'secondary'))}
                  </div>
                </div>
              </div>`
                : ''
            }

            ${
              rs.showPortalSplit
                ? html`
              <div class="is-a4f5069">
                <div class="is-f75651d">
                  <span>Synchronized Portal</span>
                  <button class="aug-small-btn" id="pr-close-portal" aria-label="Close portal" title="Close portal">✕</button>
                </div>
                <div class="is-0c2d295">
                  ${
                    doc.portals.length === 0
                      ? html`<div class="is-81b933e">No figure/table portals pinned yet.</div>`
                      : [
                        doc.portals.map(
                            (p, idx) =>
                              html`<button class="is-c30285d aug-small-btn ${idx === rs.activePortalIdx ? 'primary' : ''}" data-portal-idx="${idx}">${p.label}</button>`
                          ),
                        html`<div class="is-09d8dd3">
                          <strong>${doc.portals[rs.activePortalIdx]?.target}</strong>
                          <p class="is-63e775f" data-portal-caption>${doc.portals[rs.activePortalIdx]?.caption || ''}</p>
                          ${doc.portals[rs.activePortalIdx]?.page && html`
                            <button class="aug-small-btn" id="pr-jump-portal">Open page ${doc.portals[rs.activePortalIdx].page}</button>
                            ${activePdfId(doc) && html`<button class="aug-small-btn" data-open-portal>Open in new window</button>`}
                          `}
                        </div>`,
                      ]
                  }
                </div>
              </div>`
                : ''
            }
          </div>

          <div id="pr-search-hits-drawer" style="${rs.inPdfHits.length > 0 ? '' : 'display:none;'}height:142px;border-top:2px solid var(--q-veryverydark);background:var(--q-surface);flex-direction:column;"></div>
        </div>
      `);
      renderReaderRetractionBanner(centerHost.querySelector<HTMLElement>('#pr-retraction-banner-slot'), doc);
      mountHighlightDrafts(centerHost.querySelector<HTMLElement>('[data-reader-drafts]')!, rv);
    },
    sidebars: [
      {
        id: 'reader_left',
        toggleBtnId: 'pr-toggle-left',
        forceHidden: rs.fullScreen,
        autoCollapsedOverride: rs.leftCollapsed,
        onClearAutoCollapse: () => {
          rs.leftCollapsed = false;
        },
        availableSections: readerLeftSectionsMeta,
        mountContent: (bodyHost, cfg) => {
          const ordered = orderAndFilterSections(readerLeftSectionsMeta, cfg);
          // Layouts saved before the sidebar tabs existed do not list them yet: show them first.
          const navIdx = ordered.findIndex((s) => s.id === 'navigator');
          if (navIdx > 0 && !cfg.sectionOrder.includes('navigator')) ordered.unshift(...ordered.splice(navIdx, 1));
          setHtml(bodyHost, html`<div class="is-6226406 infobar-scroll">${ordered
            .map((s) => rawHtml(readerAccordionMap[s.id] ?? ''))
            }</div>`);
        },
      },
      {
        id: 'reader_right',
        toggleBtnId: 'pr-toggle-right',
        forceHidden: rs.fullScreen,
        autoCollapsedOverride: rs.rightCollapsed,
        onClearAutoCollapse: () => {
          rs.rightCollapsed = false;
        },
        availableSections: [
          { id: 'properties', label: 'Properties & BibTeX' },
          { id: 'annotations', label: 'Highlights & Box Notes' },
          { id: 'preview', label: 'Page Thumbnail & Abstract' },
        ],
        mountContent: (bodyHost, cfg) => {
          rv.readerRightVisibleTabs = orderAndFilterSections(
            [
              { id: 'properties', label: 'Properties' },
              { id: 'annotations', label: 'Annotations' },
              { id: 'preview', label: 'Preview' },
            ],
            cfg
          ).map((s) => s.id as 'properties' | 'annotations' | 'preview');
          setHtml(bodyHost, html`<div class="is-5839f64" id="pr-right-meta"></div>`);
        },
      },
    ],
  });

}
