// Reader shell markup: the top toolbar tray and the adaptive stage with its left and right sidebars.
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

export function mountReaderLayout(rv: ReaderSession, left: { sectionsMeta: SidebarSectionMeta[]; accordionMap: Record<string, string> }) {
  const { container, ctx, doc, rs, extra, isEpub, hasPdfPayload, epubChapters } = rv;
  // Fit Width is the 1-Up width fit; in 2-Up / 4-Up only the layout button shows as active.
  const fitWidthActive = rs.fitMode === 'width' && rs.zoomLayout === '1up';
    const readerLeftSectionsMeta = left.sectionsMeta;
    const readerAccordionMap = left.accordionMap;
  setHtml(container, html`
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;" id="pr-root-focus" tabindex="0">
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
          <div style="display:inline-flex;align-items:center;gap:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));padding:0 2px;font-variant-numeric:tabular-nums;">
            <input
              id="pr-page-input"
              value="${isEpub ? rs.epubChapterIdx + 1 : rs.page}"
              style="width:38px;text-align:center;padding:2px 3px;border:1px solid var(--q-veryverydark);border-radius:3px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));font-weight:600;"
              title="Type a page number and press ENTER to jump (Ctrl+G)"
            />
            <span id="pr-total-pages-lbl">/ ${rv.totalPages}</span>
            <span id="pr-reading-eta-pill" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);margin-left:2px;" title="Reading progress &amp; estimated reading time remaining">(${Math.round(((isEpub ? rs.epubChapterIdx + 1 : rs.page) / Math.max(1, rv.totalPages)) * 100)}% · ~${Math.max(1, Math.round(estimateReadingMinutes(doc) * (1 - ((isEpub ? rs.epubChapterIdx : rs.page - 1) / Math.max(1, rv.totalPages)))))}m left)</span>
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
          <div class="aug-search-border" style="display:inline-flex;align-items:center;gap:3px;">
            ${icon('search', 13)}
            <input
              id="pr-pdf-search"
              class="aug-search-input"
              style="width:142px;"
              value="${rs.inPdfQuery}"
              placeholder="Find in PDF (Ctrl+F)..."
              title="Type to search across all pages — Enter: Next Match, Shift+Enter: Prev Match, Esc: Clear"
            />
            <span id="pr-search-cnt-badge" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);font-variant-numeric:tabular-nums;white-space:nowrap;${rs.inPdfHits.length > 0 ? '' : 'display:none;'}">
              ${rs.inPdfHits.length > 0 ? html`${rs.inPdfActiveIdx + 1}/${rs.inPdfHits.length}` : ''}
            </span>
            <button aria-label="Previous match" class="aug-small-btn" id="pr-search-prev" title="Previous Match (Shift+Enter)" style="padding:0 4px;${rs.inPdfHits.length > 0 ? '' : 'display:none;'}">▲</button>
            <button aria-label="Next match" class="aug-small-btn" id="pr-search-next" title="Next Match (Enter)" style="padding:0 4px;${rs.inPdfHits.length > 0 ? '' : 'display:none;'}">▼</button>
            <button aria-label="Clear search" class="aug-small-btn" id="pr-clear-search" title="Clear Search (Esc)" style="padding:0 4px;${rs.inPdfHits.length > 0 || rs.inPdfQuery ? '' : 'display:none;'}">✕</button>
          </div>
        </div>
      </div>

      <!-- Adaptive Reshapable & Movable Reader Stage -->
      <div id="pr-adaptive-stage" style="flex:1;min-height:0;overflow:hidden;"></div>
    </div>
  `);

  const adaptiveHost = container.querySelector<HTMLElement>('#pr-adaptive-stage')!;
  mountAdaptiveSidebarStage(adaptiveHost, {
    viewKind: 'reader',
    onLayoutMutated: () => ctx.onRerender(),
    mountCenter: (centerHost) => {
      setHtml(centerHost, html`
        <div style="flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden;">
          <div id="pr-subtoolbar-slot">${rawHtml(renderFloatingSubToolbarHtml(rs, isEpub, epubChapters))}</div>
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
                  <span style="font-weight:700;color:var(--q-link);display:inline-flex;align-items:center;gap:4px;">
                    ${icon('split', 13)} Split View (Independent Scroll)
                  </span>
                  <div style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap;">
                    <button class="aug-small-btn" id="pr-sec-jump-refs" title="Scroll right/bottom pane directly to References page">References (p.${rv.totalPages})</button>
                    <button class="aug-small-btn" id="pr-sec-jump-p1" title="Scroll to Page 1">p.1</button>
                    <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-variant-numeric:tabular-nums;">Page <input id="pr-sec-page-in" value="${rs.secondaryPage}" style="width:34px;text-align:center;padding:1px 2px;border:1px solid var(--q-veryverydark);border-radius:2px;" /> / ${rv.totalPages}</span>
                    <button class="aug-small-btn ${rs.secondaryFitMode === 'width' ? 'primary' : ''}" id="pr-sec-fitw" title="Fit secondary pane width">Fit W</button>
                    <button aria-label="Zoom out secondary pane" class="aug-small-btn" id="pr-sec-zout" title="Zoom out secondary pane">−</button>
                    <button aria-label="Zoom in secondary pane" class="aug-small-btn" id="pr-sec-zin" title="Zoom in secondary pane">+</button>
                    <button aria-label="Close split pane" class="aug-small-btn" id="pr-sec-close" title="Close split pane">✕</button>
                  </div>
                </div>
                <div class="pdf-reading-stage" id="pr-stage-secondary" tabindex="0" style="outline:none;flex:1;">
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
              <div style="width:310px;border-left:2px solid var(--q-veryverydark);background:var(--q-surface);display:flex;flex-direction:column;">
                <div style="padding:5px 8px;background:var(--q-base);border-bottom:1px solid var(--q-veryverydark);display:flex;justify-content:space-between;align-items:center;font-weight:700;">
                  <span>Synchronized Portal</span>
                  <button class="aug-small-btn" id="pr-close-portal" aria-label="Close portal" title="Close portal">✕</button>
                </div>
                <div style="padding:10px;overflow-y:auto;flex:1;">
                  ${
                    doc.portals.length === 0
                      ? html`<div style="color:var(--q-muted);">No figure/table portals pinned yet.</div>`
                      : [
                        doc.portals.map(
                            (p, idx) =>
                              html`<button class="aug-small-btn ${idx === rs.activePortalIdx ? 'primary' : ''}" data-portal-idx="${idx}" style="margin:0 4px 6px 0;">${p.label}</button>`
                          ),
                        html`<div style="padding:8px;border:1px solid var(--q-verydark);background:var(--q-verylight);margin-top:4px;">
                          <strong>${doc.portals[rs.activePortalIdx]?.target || 'Page 1'}</strong>
                          <p style="margin:4px 0 0;">${doc.portals[rs.activePortalIdx]?.caption || ''}</p>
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
          setHtml(bodyHost, html`<div class="infobar-scroll" style="height:100%;">${ordered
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
          setHtml(bodyHost, html`<div style="width:100%;height:100%;display:flex;flex-direction:column;min-height:0;" id="pr-right-meta"></div>`);
        },
      },
    ],
  });

}
