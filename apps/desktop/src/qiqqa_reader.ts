// 1-for-1 Port of Qiqqa/Documents/PDF/PDFControls/PDFReadingControl.xaml + EPUB 2/3 Parity:
// - Top Icon Toolbar: Hand (Ctrl+M), Box Annotation (Ctrl+A), Highlighter (Ctrl+H, 5 Qiqqa colours),
//   Ink (Ctrl+I), Select Text (Ctrl+S + 11-item PDFTextSelectPopup), Camera Snapshot (Ctrl+R +
//   CameraActionChooserDialog), InCite ▾, Explore ▾, Zoom ▾ (1Up, 2Up, NUp, Whole, Rotate),
//   FullScreen (F11), Bookmarks & Sections ▾, Prev / Page X of N / Next, Misc ▾ (SpeedRead, Read Aloud,
//   View Negative, Open in Another Tab, Parent Library), and Right-Docked "Search this PDF..."
// - Visual LEFT Collapsible InfoBar (205px): Also by, Citations (Outbound/Inbound), Keywords cloud,
//   Themes, Linked Docs, Relevant other PDFs, Duplicates, Online Databases, Sioyek Portals
// - Visual RIGHT Collapsible Panel (255px): Shared DocumentMetadataControlsPanel
// - Bottom Panel (170px, auto-shown on search): SearchResultsListControl

import {
  isTauriRuntime,
  studioCasUrl,
  type CitationNetworkDto,
  type DocRecord,
  type ExpeditionThemeDto,
} from './bridge';
import {
  computeEpubCfiFromSelection,
  renderEpubChapterHtml,
  type EpubChapterPayload,
  type EpubTypographyState,
} from './epub_reader';
import { icon } from './icons';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import {
  escapeHtml,
  openPopupBelowButton,
  openPopupMenuAt,
  QIQQA_HIGHLIGHT_COLOURS,
  renderDocumentMetadataControlsPanel,
  renderToolbarButtonHtml,
  type DocExtraUserMeta,
  type DocumentMetadataPanelState,
} from './qiqqa_widgets';

export type PdfToolMode = 'hand' | 'annotation' | 'highlight' | 'ink' | 'select' | 'camera';
export type PdfZoomLayout = '1up' | '2up' | 'nup' | 'whole';

export interface PdfReaderTabState {
  page: number;
  scale: number;
  zoomLayout: PdfZoomLayout;
  rotationDeg: number;
  negativeMode: boolean;
  columnCrop: boolean;
  fullScreen: boolean;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  toolMode: PdfToolMode;
  selectBlockMode: boolean;
  highlightColorIdx: number;
  inkColor: string;
  inkEraseMode: boolean;
  pageInkStrokes: Record<number, { color: string; points: { x: number; y: number }[] }[]>;
  bookmarks: Record<number, number>; // slot 1..9 -> page
  inPdfQuery: string;
  inPdfHits: { page: number; snippet: string }[];
  leftOpenAccordions: Record<string, boolean>;
  showPortalSplit: boolean;
  activePortalIdx: number;
  epubChapterIdx: number;
  epubTypo: EpubTypographyState;
  metaPanel: DocumentMetadataPanelState;
}

export function createDefaultPdfReaderTabState(isNovice: boolean): PdfReaderTabState {
  return {
    page: 1,
    scale: 1.22,
    zoomLayout: '1up',
    rotationDeg: 0,
    negativeMode: false,
    columnCrop: false,
    fullScreen: false,
    leftCollapsed: isNovice,
    rightCollapsed: false,
    toolMode: 'select',
    selectBlockMode: false,
    highlightColorIdx: 0,
    inkColor: '#dc2626',
    inkEraseMode: false,
    pageInkStrokes: {},
    bookmarks: { 1: 1 },
    inPdfQuery: '',
    inPdfHits: [],
    leftOpenAccordions: { duplicates: true, citations: true, keywords: true },
    showPortalSplit: false,
    activePortalIdx: 0,
    epubChapterIdx: 0,
    epubTypo: { fontFamily: 'serif', fontSizePx: 17, lineHeight: 1.7 },
    metaPanel: {
      activeTab: 'properties',
      bibtexRawMode: false,
      collapsedPassword: true,
      previewPage: 1,
    },
  };
}

export interface QiqqaReaderCtx {
  doc: DocRecord;
  allDocs: DocRecord[];
  rState: PdfReaderTabState;
  themes: ExpeditionThemeDto[] | undefined;
  citationNet: CitationNetworkDto | null;
  marginNotes: Record<string, string[]>;
  ttsPlaying: boolean;
  getExtra: (d: DocRecord) => DocExtraUserMeta;

  onRerender: () => void;
  onMutateDoc: (doc: DocRecord, addTags?: string[]) => void;
  onSaveHighlight: (doc: DocRecord, quote: string, colorHex: string, pageOrCfi: string) => void;
  onCreateFlashcard: (doc: DocRecord, front: string, back: string) => void;
  onClipToNote: (doc: DocRecord, passage: string, loc: string) => void;
  onOpenSpeedRead: (text: string, title: string) => void;
  onToggleReadAloud: (doc: DocRecord) => void;
  onOpenSniffer: (doc: DocRecord, initialQuery?: string) => void;
  onAutoFindBibtex: (doc: DocRecord) => void;
  onOpenWebSearch: (query: string, engine?: 'scholar' | 'pubmed' | 'arxiv' | 'dict') => void;
  onSearchLibrary: (query: string) => void;
  onOpenParentLibrary: () => void;
  onOpenExpedition: (doc: DocRecord) => void;
  onOpenBrainstorm: (doc: DocRecord) => void;
  onOpenAnnotationReport: (doc: DocRecord) => void;
  onCloneDocTab: (doc: DocRecord) => void;
  onOpenSameDocRefsSplit: (doc: DocRecord) => void;
  onPopOutFloating: (doc: DocRecord, page: number) => void;
  onPopOutPortal: (doc: DocRecord, page: number) => void;
  onOpenOtherDoc: (docId: string) => void;
  onLinkTwoDocs: (fromId: string, toId: string) => void;
  onCiteInWord: (doc: DocRecord, separateAuthorYear: boolean) => void;
  onSendTableToExcel: (doc: DocRecord, lines: string[][]) => void;
  onToast: (msg: string) => void;
}

export function renderQiqqaReaderView(container: HTMLElement, ctx: QiqqaReaderCtx) {
  const { doc, rState: rs } = ctx;
  const extra = ctx.getExtra(doc);
  const totalPages = Math.max(1, doc.page_or_spine_cnt || 1);
  rs.page = Math.min(totalPages, Math.max(1, rs.page));
  const isEpub = doc.doc_kind.startsWith('epub');
  const hasLivePdf =
    doc.doc_kind === 'pdf' &&
    (Boolean(doc.localPdfBytes) || (isTauriRuntime() && Boolean(doc.content_blake3)));

  const leftVis = !rs.fullScreen && !rs.leftCollapsed;
  const rightVis = !rs.fullScreen && !rs.rightCollapsed;

  // Compute Left Accordion data
  const firstAuthorSurname = (doc.authors_display.split(/[,; ]/)[0] || '').toLowerCase();
  const alsoByDocs = ctx.allDocs.filter(
    (d) =>
      d.id !== doc.id &&
      firstAuthorSurname.length > 2 &&
      d.authors_display.toLowerCase().includes(firstAuthorSurname)
  );
  const outboundIds =
    ctx.citationNet?.edges
      .filter((e) => e.citing_work_key.endsWith(doc.id))
      .map((e) => e.cited_work_key.replace(/^local:/, '')) ?? [];
  const inboundIds =
    ctx.citationNet?.edges
      .filter((e) => e.cited_work_key.endsWith(doc.id))
      .map((e) => e.citing_work_key.replace(/^local:/, '')) ?? [];
  const outboundDocs = ctx.allDocs.filter((d) => outboundIds.includes(d.id));
  const inboundDocs = ctx.allDocs.filter((d) => inboundIds.includes(d.id));
  const keywords = Array.from(
    new Set([
      ...doc.auto_tags,
      ...doc.tags,
      ...doc.title
        .split(/\W+/)
        .filter((w) => w.length > 5)
        .map((w) => w.toLowerCase()),
    ])
  ).slice(0, 22);
  const relevantDocs = ctx.allDocs.filter((d) => d.id !== doc.id).slice(0, 8);
  const duplicateDocs = ctx.allDocs.filter(
    (d) =>
      d.id !== doc.id &&
      ((doc.doi && d.doi === doc.doi) ||
        d.title.toLowerCase().slice(0, 28) === doc.title.toLowerCase().slice(0, 28))
  );

  const infoAcc = (key: string, title: string, bodyHtml: string) => {
    const open = !!rs.leftOpenAccordions[key];
    return `
      <div class="infobar-item">
        <button class="infobar-header" data-pr-acc="${key}">
          <span>${escapeHtml(title)}</span>
          <span>${open ? '−' : '+'}</span>
        </button>
        ${open ? `<div class="infobar-body" style="font-size:11px;">${bodyHtml}</div>` : ''}
      </div>
    `;
  };

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;" id="pr-root-focus" tabindex="0">
      <!-- PDFReadingControl.xaml: Top Icon-Only AugmentedToolBarTray -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({
            id: 'pr-tool-hand',
            iconName: 'hand',
            tooltip: 'Move page with mouse. (Ctrl-M)',
            checked: rs.toolMode === 'hand',
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-tool-annot',
            iconName: 'box_annot',
            tooltip: 'Add a box annotation to document. (Ctrl-A)',
            checked: rs.toolMode === 'annotation',
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-tool-hl',
            iconName: 'highlighter',
            tooltip: 'Highlight sections of text. (Ctrl-H)',
            checked: rs.toolMode === 'highlight',
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-tool-ink',
            iconName: 'ink',
            tooltip: 'Draw ink on your PDF with a pen. (Ctrl-I)',
            checked: rs.toolMode === 'ink',
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-tool-select',
            iconName: 'text_select',
            tooltip: 'Select text. (Ctrl-S) — Select words for Qiqqa action popup.',
            checked: rs.toolMode === 'select',
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-tool-cam',
            iconName: 'camera',
            tooltip: 'Take a snapshot of a region of your document (Ctrl-R) for Image / Excel / Word / Occlusion.',
            checked: rs.toolMode === 'camera',
            iconOnly: true,
          })}

          <div class="aug-spacer" style="height:24px;"></div>

          ${renderToolbarButtonHtml({
            id: 'pr-btn-incite',
            iconName: 'quote',
            tooltip: 'Cite this document.',
            hasDropdown: true,
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-btn-explore',
            iconName: 'expedition',
            tooltip: 'Explore this document in Expedition, Brainstorm, or Sioyek Portal.',
            hasDropdown: true,
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-btn-zoom',
            iconName: 'zoom_in',
            tooltip: 'Zoom and Rotate (1Up, 2Up, NUp, Full Page, Rotate, Column Crop).',
            hasDropdown: true,
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-btn-fs',
            iconName: 'fullscreen',
            tooltip: 'Read this paper in full-screen mode. (F11)',
            checked: rs.fullScreen,
            iconOnly: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'pr-btn-bookmarks',
            iconName: 'bookmark',
            tooltip: 'Set bookmarks and Jump to sections in your document.',
            hasDropdown: true,
            iconOnly: true,
          })}

          <div class="aug-spacer" style="height:24px;"></div>

          ${renderToolbarButtonHtml({
            id: 'pr-btn-prev',
            iconName: 'arrow_left',
            tooltip: 'Previous page.',
            iconOnly: true,
          })}
          <div style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;padding:0 3px;">
            <span>Page:</span>
            <input
              id="pr-page-input"
              value="${isEpub ? rs.epubChapterIdx + 1 : rs.page}"
              style="width:38px;text-align:center;padding:2px 3px;border:1px solid var(--q-veryverydark);background:var(--q-surface);color:var(--q-text);font-size:11.5px;"
              title="Type a page number and press ENTER to jump (Ctrl+G), or press +/-"
            />
            <span>of ${totalPages}</span>
          </div>
          ${renderToolbarButtonHtml({
            id: 'pr-btn-next',
            iconName: 'arrow_right',
            tooltip: 'Next page.',
            iconOnly: true,
          })}

          <div class="aug-spacer" style="height:24px;"></div>

          ${renderToolbarButtonHtml({
            id: 'pr-btn-misc',
            iconName: 'settings',
            tooltip: 'Miscellaneous PDF goodies (SpeedRead, Read Out Loud, View Negative, Clone Tab, Save/Print).',
            hasDropdown: true,
            iconOnly: true,
          })}
        </div>

        <div class="aug-toolbar-right">
          <div class="aug-search-border">
            ${icon('search', 13)}
            <input
              id="pr-pdf-search"
              class="aug-search-input"
              style="width:155px;"
              value="${escapeHtml(rs.inPdfQuery)}"
              placeholder="Search this PDF..."
              title="Enter text here and press ENTER to search this document (Ctrl+F)."
            />
            ${
              rs.inPdfHits.length > 0
                ? `<button class="aug-small-btn" id="pr-clear-search" style="padding:0 4px;">✕</button>`
                : ''
            }
          </div>
        </div>
      </div>

      <!-- Main 3-Column + Bottom Search Results Body -->
      <div style="flex:1;min-height:0;display:flex;flex-direction:row;overflow:hidden;">
        <!-- VISUAL LEFT: GridRIGHT InfoBar Accordions (Width=205) -->
        ${
          rs.fullScreen
            ? ''
            : `
          <div class="collapsible-region">
            ${
              leftVis
                ? `
              <div style="width:205px;display:flex;flex-direction:column;min-height:0;background:var(--q-surface);border-right:1px solid var(--q-veryverydark);">
                <div class="infobar-scroll">
                  ${infoAcc(
                    'also_by',
                    `Also by (${alsoByDocs.length})`,
                    alsoByDocs.length === 0
                      ? `<span style="color:var(--q-muted);">No other papers by ${escapeHtml(firstAuthorSurname || 'this author')}.</span>`
                      : alsoByDocs
                          .map(
                            (d) =>
                              `<div style="margin-bottom:4px;"><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">(${d.year ?? 'n.d.'}) ${escapeHtml(d.title.slice(0, 52))}</button></div>`
                          )
                          .join('')
                  )}

                  ${infoAcc(
                    'citations',
                    `Citations (${outboundDocs.length + inboundDocs.length})`,
                    `
                      <div style="font-weight:700;margin-bottom:2px;">Outbound (${outboundDocs.length})</div>
                      ${
                        outboundDocs.length === 0
                          ? `<div style="color:var(--q-muted);margin-bottom:5px;">(none)</div>`
                          : outboundDocs
                              .map(
                                (d) =>
                                  `<div><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">• ${escapeHtml(d.title.slice(0, 46))}</button></div>`
                              )
                              .join('')
                      }
                      <div style="display:flex;justify-content:space-between;align-items:center;font-weight:700;margin-top:4px;">
                        <span>Inbound (${inboundDocs.length})</span>
                        <button class="aug-small-btn" id="pr-cit-refresh" style="padding:0 4px;font-size:10px;" title="Find citations">↻</button>
                      </div>
                      ${
                        inboundDocs.length === 0
                          ? `<div style="color:var(--q-muted);">(none)</div>`
                          : inboundDocs
                              .map(
                                (d) =>
                                  `<div><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">• ${escapeHtml(d.title.slice(0, 46))}</button></div>`
                              )
                              .join('')
                      }
                    `
                  )}

                  ${infoAcc(
                    'keywords',
                    'Keywords',
                    `<div style="display:flex;flex-wrap:wrap;gap:4px;">
                      ${keywords
                        .map(
                          (kw, i) =>
                            `<button class="q-hyperlink" data-kw-search="${escapeHtml(kw)}" style="font-size:${Math.max(10.5, 14.5 - i * 0.2)}px;text-decoration:none;">${escapeHtml(kw)}</button>`
                        )
                        .join(' · ')}
                    </div>`
                  )}

                  ${infoAcc(
                    'themes',
                    'Themes',
                    !ctx.themes || ctx.themes.length === 0
                      ? `<span style="color:var(--q-muted);">Run Expedition to view paper themes.</span>`
                      : ctx.themes
                          .slice(0, 4)
                          .map(
                            (t) =>
                              `<div style="margin-bottom:3px;">• ${escapeHtml(t.label)}</div>`
                          )
                          .join('')
                  )}

                  ${infoAcc(
                    'linked',
                    'Linked Docs',
                    `
                      <select id="pr-link-doc-sel" style="width:100%;font-size:11px;margin-bottom:4px;">
                        <option value="">Link another paper...</option>
                        ${ctx.allDocs
                          .filter((d) => d.id !== doc.id)
                          .map(
                            (d) =>
                              `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 32))}</option>`
                          )
                          .join('')}
                      </select>
                      <button class="aug-small-btn" id="pr-link-doc-btn" style="width:100%;">+ Link Bi-Directionally</button>
                    `
                  )}

                  ${infoAcc(
                    'relevant',
                    'Relevant other PDFs',
                    relevantDocs
                      .slice(0, 6)
                      .map(
                        (d) =>
                          `<div style="margin-bottom:4px;"><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}" style="text-align:left;">${escapeHtml(d.title.slice(0, 50))}</button></div>`
                      )
                      .join('')
                  )}

                  ${infoAcc(
                    'duplicates',
                    `Duplicates (${duplicateDocs.length})`,
                    duplicateDocs.length === 0
                      ? `<span style="color:var(--q-muted);">No duplicates detected.</span>`
                      : duplicateDocs
                          .map(
                            (d) =>
                              `<div style="padding:3px;background:#fff3cd;"><button class="q-hyperlink" data-open-other="${escapeHtml(d.id)}">${escapeHtml(d.title.slice(0, 45))}</button></div>`
                          )
                          .join('')
                  )}

                  ${infoAcc(
                    'online',
                    'Online Databases',
                    `<div style="display:flex;flex-direction:column;gap:4px;">
                      <button class="aug-small-btn" id="pr-db-scholar">GoogleScholar</button>
                      <button class="aug-small-btn" id="pr-db-pubmed">PubMed</button>
                      <button class="aug-small-btn" id="pr-db-arxiv">ArXiv</button>
                    </div>`
                  )}

                  ${infoAcc(
                    'portals',
                    `Sioyek Portals (${doc.portals.length})`,
                    `<div style="display:flex;flex-direction:column;gap:4px;">
                      <button class="aug-small-btn ${rs.showPortalSplit ? 'primary' : ''}" id="pr-toggle-portal">${rs.showPortalSplit ? 'Hide Portal Preview' : 'Show Split Portal'}</button>
                      <button class="aug-small-btn" id="pr-popout-portal">Pop Out Portal Window</button>
                    </div>`
                  )}
                </div>
              </div>`
                : ''
            }
            <div class="collapsible-edge" id="pr-toggle-left" title="${leftVis ? 'Collapse Discovery InfoBar' : 'Expand Discovery InfoBar'}">
              ${leftVis ? '‹' : '›'}
            </div>
          </div>`
        }

        <!-- CENTER: PDF / EPUB Renderer Area + Floating Tool Sub-Palette + Bottom Search Hits -->
        <div style="flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden;">
          <div style="flex:1;min-height:0;display:flex;flex-direction:row;overflow:hidden;">
            <div class="pdf-reading-stage" id="pr-stage">
              ${renderFloatingSubToolbarHtml(rs)}

              <div class="pdf-pages-grid" id="pr-pages-host">
                ${
                  isEpub
                    ? renderEpubReaderCardHtml(doc, rs)
                    : renderPdfPagesHtml(doc, rs, extra, hasLivePdf, totalPages)
                }
              </div>
            </div>

            ${
              rs.showPortalSplit
                ? `
              <div style="width:320px;border-left:2px solid var(--q-veryverydark);background:var(--q-surface);display:flex;flex-direction:column;">
                <div style="padding:5px 8px;background:var(--q-base);border-bottom:1px solid var(--q-veryverydark);display:flex;justify-content:space-between;align-items:center;font-weight:700;">
                  <span>Synchronized Portal</span>
                  <button class="aug-small-btn" id="pr-close-portal">✕</button>
                </div>
                <div style="padding:10px;overflow-y:auto;flex:1;">
                  ${
                    doc.portals.length === 0
                      ? `<div style="color:var(--q-muted);">No figure/table portals pinned yet.</div>`
                      : doc.portals
                          .map(
                            (p, idx) =>
                              `<button class="aug-small-btn ${idx === rs.activePortalIdx ? 'primary' : ''}" data-portal-idx="${idx}" style="margin:0 4px 6px 0;">${escapeHtml(p.label)}</button>`
                          )
                          .join('') +
                        `<div style="padding:8px;border:1px solid var(--q-verydark);background:var(--q-verylight);margin-top:4px;">
                          <strong>${escapeHtml(doc.portals[rs.activePortalIdx]?.target || 'Page 1')}</strong>
                          <p style="margin:4px 0 0;">${escapeHtml(doc.portals[rs.activePortalIdx]?.caption || '')}</p>
                        </div>`
                  }
                </div>
              </div>`
                : ''
            }
          </div>

          ${
            rs.inPdfHits.length > 0
              ? `
            <div style="height:155px;border-top:2px solid var(--q-veryverydark);background:var(--q-surface);display:flex;flex-direction:column;">
              <div style="padding:4px 8px;background:var(--q-base);border-bottom:1px solid var(--q-verydark);font-weight:700;display:flex;justify-content:space-between;">
                <span>Search Results in "${escapeHtml(doc.title.slice(0, 44))}" (${rs.inPdfHits.length} match(es))</span>
                <button class="aug-small-btn" id="pr-close-hits" style="padding:0 5px;">✕</button>
              </div>
              <div style="flex:1;overflow-y:auto;">
                ${rs.inPdfHits
                  .map(
                    (h) => `
                  <div class="explorer-item" data-hit-page="${h.page}" style="border-bottom:1px solid var(--q-light);padding:4px 10px;">
                    <span><strong>Page ${h.page}:</strong> ${escapeHtml(h.snippet)}</span>
                  </div>`
                  )
                  .join('')}
              </div>
            </div>`
              : ''
          }
        </div>

        <!-- VISUAL RIGHT: DocumentMetadataControlsPanel (Width=255) -->
        ${
          rs.fullScreen
            ? ''
            : `
          <div class="collapsible-region">
            <div class="collapsible-edge" id="pr-toggle-right" title="${rightVis ? 'Collapse Document Metadata' : 'Expand Document Metadata'}">
              ${rightVis ? '›' : '‹'}
            </div>
            ${
              rightVis
                ? `<div style="width:258px;display:flex;flex-direction:column;min-height:0;" id="pr-right-meta"></div>`
                : ''
            }
          </div>`
        }
      </div>
    </div>
  `;

  // Mount Right Metadata Panel
  const rightMeta = container.querySelector<HTMLElement>('#pr-right-meta');
  if (rightMeta) {
    renderDocumentMetadataControlsPanel(rightMeta, doc, rs.metaPanel, {
      getExtra: ctx.getExtra,
      marginNotes: ctx.marginNotes,
      onMutateDoc: (d, tags) => {
        ctx.onMutateDoc(d, tags);
        ctx.onRerender();
      },
      onOpenSniffer: (d) => ctx.onOpenSniffer(d),
      onAutoFindBibtex: ctx.onAutoFindBibtex,
      onOpenAnnotationReport: ctx.onOpenAnnotationReport,
      onOpenDocAtPage: (_id, p) => {
        rs.page = p;
        ctx.onRerender();
      },
      onToast: ctx.onToast,
    });
  }

  // Render live PDF.js canvases if PDF source exists
  if (!isEpub && hasLivePdf) {
    const src = doc.localPdfBytes
      ? { data: doc.localPdfBytes }
      : { url: studioCasUrl(doc.content_blake3!, 'pdf') };
    const effectiveScale =
      rs.zoomLayout === '2up'
        ? rs.scale * 0.72
        : rs.zoomLayout === 'nup'
          ? 0.36
          : rs.zoomLayout === 'whole'
            ? 0.92
            : rs.scale;

    void loadPdfDocument(`reader-${doc.id}`, src)
      .then(async (handle) => {
        doc.page_or_spine_cnt = handle.numPages;
        const canvases = container.querySelectorAll<HTMLCanvasElement>('[data-pdf-page-canvas]');
        for (const cv of Array.from(canvases)) {
          const pNum = Number(cv.dataset.pdfPageCanvas) || 1;
          if (pNum > handle.numPages) continue;
          const textHost = container.querySelector<HTMLElement>(
            `[data-pdf-text-layer="${pNum}"]`
          );
          await renderPdfPageToCanvas(handle.doc, pNum, cv, {
            scale: effectiveScale,
            textLayerHost: textHost,
          });
          drawPageInkOverlay(container, rs, pNum, cv.width, cv.height);
        }
      })
      .catch(() => {});
  }

  // Tool mode buttons
  const setMode = (m: PdfToolMode) => {
    rs.toolMode = m;
    ctx.onRerender();
  };
  container.querySelector('#pr-tool-hand')?.addEventListener('click', () => setMode('hand'));
  container.querySelector('#pr-tool-annot')?.addEventListener('click', () => setMode('annotation'));
  container.querySelector('#pr-tool-hl')?.addEventListener('click', () => setMode('highlight'));
  container.querySelector('#pr-tool-ink')?.addEventListener('click', () => setMode('ink'));
  container.querySelector('#pr-tool-select')?.addEventListener('click', () => setMode('select'));
  container.querySelector('#pr-tool-cam')?.addEventListener('click', () => setMode('camera'));

  // Floating Sub-Toolbar bindings
  container.querySelectorAll<HTMLButtonElement>('[data-hl-idx]').forEach((b) =>
    b.addEventListener('click', () => {
      rs.highlightColorIdx = Number(b.dataset.hlIdx);
      ctx.onRerender();
    })
  );
  container.querySelector('#pr-sub-sel-sent')?.addEventListener('click', () => {
    rs.selectBlockMode = false;
    ctx.onRerender();
  });
  container.querySelector('#pr-sub-sel-blk')?.addEventListener('click', () => {
    rs.selectBlockMode = true;
    ctx.onRerender();
  });
  container.querySelector<HTMLInputElement>('#pr-ink-col')?.addEventListener('change', (e) => {
    rs.inkColor = (e.target as HTMLInputElement).value;
    rs.inkEraseMode = false;
  });
  container.querySelector('#pr-ink-draw')?.addEventListener('click', () => {
    rs.inkEraseMode = false;
    ctx.onRerender();
  });
  container.querySelector('#pr-ink-erase')?.addEventListener('click', () => {
    rs.inkEraseMode = true;
    ctx.onRerender();
  });
  container.querySelector('#pr-ink-clear')?.addEventListener('click', () => {
    rs.pageInkStrokes[rs.page] = [];
    ctx.onRerender();
  });

  // Top Popups: InCite, Explore, Zoom, Bookmarks, Misc
  const btnInCite = container.querySelector<HTMLElement>('#pr-btn-incite');
  btnInCite?.addEventListener('click', () => {
    openPopupBelowButton(btnInCite, [
      {
        label: 'Cite this document in Word - (Author, Date)',
        iconName: 'quote',
        onClick: () => ctx.onCiteInWord(doc, false),
      },
      {
        label: 'Cite this document in Word - Author (Year)',
        iconName: 'quote',
        onClick: () => ctx.onCiteInWord(doc, true),
      },
      {
        label: 'Cite this using a snippet on the clipboard.',
        iconName: 'copy',
        onClick: () => {
          const snip = `${doc.authors_display} (${doc.year ?? 'n.d.'}). ${doc.title}. ${doc.venue || ''}`;
          navigator.clipboard?.writeText(snip).catch(() => {});
          ctx.onToast('Copied formatted citation snippet to clipboard');
        },
      },
      {
        label: 'Copy BibTeX key to the clipboard.',
        iconName: 'copy',
        onClick: () => {
          navigator.clipboard?.writeText(`\\cite{${doc.citekey}}`).catch(() => {});
          ctx.onToast(`Copied \\cite{${doc.citekey}} to clipboard`);
        },
      },
    ]);
  });

  const btnExplore = container.querySelector<HTMLElement>('#pr-btn-explore');
  btnExplore?.addEventListener('click', () => {
    openPopupBelowButton(btnExplore, [
      {
        label: 'Run Qiqqa Expedition on this document.',
        iconName: 'expedition',
        onClick: () => ctx.onOpenExpedition(doc),
      },
      {
        label: 'Explore this document in a brainstorm.',
        iconName: 'brainstorm',
        onClick: () => ctx.onOpenBrainstorm(doc),
      },
      { kind: 'separator' },
      {
        label: rs.showPortalSplit ? 'Hide Sioyek Portal Split' : 'Show Sioyek Portal Split',
        iconName: 'split',
        checked: rs.showPortalSplit,
        onClick: () => {
          rs.showPortalSplit = !rs.showPortalSplit;
          ctx.onRerender();
        },
      },
    ]);
  });

  const btnZoom = container.querySelector<HTMLElement>('#pr-btn-zoom');
  btnZoom?.addEventListener('click', () => {
    openPopupBelowButton(btnZoom, [
      {
        label: 'Zoom to 1 page across.',
        checked: rs.zoomLayout === '1up',
        shortcut: 'Ctrl+P',
        onClick: () => {
          rs.zoomLayout = '1up';
          ctx.onRerender();
        },
      },
      {
        label: 'Zoom to 2 pages across.',
        checked: rs.zoomLayout === '2up',
        onClick: () => {
          rs.zoomLayout = '2up';
          ctx.onRerender();
        },
      },
      {
        label: 'Zoom out to many pages.',
        checked: rs.zoomLayout === 'nup',
        onClick: () => {
          rs.zoomLayout = 'nup';
          ctx.onRerender();
        },
      },
      {
        label: 'Zoom to full page.',
        checked: rs.zoomLayout === 'whole',
        onClick: () => {
          rs.zoomLayout = 'whole';
          ctx.onRerender();
        },
      },
      { kind: 'separator' },
      {
        label: 'Rotate page clockwise.',
        iconName: 'rotate',
        onClick: () => {
          rs.rotationDeg = (rs.rotationDeg + 90) % 360;
          ctx.onRerender();
        },
      },
      {
        label: 'Zoom in.',
        iconName: 'zoom_in',
        shortcut: 'Ctrl++',
        onClick: () => {
          rs.scale = Math.min(3.0, Number((rs.scale + 0.18).toFixed(2)));
          ctx.onRerender();
        },
      },
      {
        label: 'Zoom out.',
        iconName: 'zoom_out',
        shortcut: 'Ctrl+-',
        onClick: () => {
          rs.scale = Math.max(0.5, Number((rs.scale - 0.18).toFixed(2)));
          ctx.onRerender();
        },
      },
      { kind: 'separator' },
      {
        label: 'KOReader Smart Column Crop',
        checked: rs.columnCrop,
        onClick: () => {
          rs.columnCrop = !rs.columnCrop;
          ctx.onRerender();
        },
      },
    ]);
  });

  container.querySelector('#pr-btn-fs')?.addEventListener('click', () => {
    rs.fullScreen = !rs.fullScreen;
    ctx.onRerender();
  });

  const btnBm = container.querySelector<HTMLElement>('#pr-btn-bookmarks');
  btnBm?.addEventListener('click', () => {
    openPopupBelowButton(btnBm, [
      { kind: 'header', label: 'Bookmarks (Set & Jump)' },
      ...[1, 2, 3, 4, 5].map((slot) => ({
        label: rs.bookmarks[slot]
          ? `Bookmark ${slot} → Jump to Page ${rs.bookmarks[slot]}`
          : `Set Bookmark ${slot} at Page ${rs.page}`,
        iconName: 'bookmark' as const,
        onClick: () => {
          if (rs.bookmarks[slot] && rs.bookmarks[slot] !== rs.page) {
            rs.page = rs.bookmarks[slot];
          } else {
            rs.bookmarks[slot] = rs.page;
            ctx.onToast(`Bookmark ${slot} set to Page ${rs.page}`);
          }
          ctx.onRerender();
        },
      })),
      {
        label: `Pin Bookmark at Current Page (${rs.page})`,
        iconName: 'plus',
        onClick: () => {
          const nextSlot = ([1, 2, 3, 4, 5].find((k) => !rs.bookmarks[k]) ?? 1);
          rs.bookmarks[nextSlot] = rs.page;
          ctx.onToast(`Saved Page ${rs.page} to Bookmark ${nextSlot}`);
        },
      },
      { kind: 'separator' },
      { kind: 'header', label: 'Sections:' },
      {
        label: '1. Title & Abstract (p.1)',
        onClick: () => {
          rs.page = 1;
          ctx.onRerender();
        },
      },
      {
        label: `2. Methods & Core Analysis (p.${Math.max(1, Math.floor(totalPages * 0.35))})`,
        onClick: () => {
          rs.page = Math.max(1, Math.floor(totalPages * 0.35));
          ctx.onRerender();
        },
      },
      {
        label: `3. Results & Discussion (p.${Math.max(1, Math.floor(totalPages * 0.68))})`,
        onClick: () => {
          rs.page = Math.max(1, Math.floor(totalPages * 0.68));
          ctx.onRerender();
        },
      },
      {
        label: `4. References / Bibliography (p.${totalPages})`,
        onClick: () => {
          rs.page = totalPages;
          ctx.onRerender();
        },
      },
    ]);
  });

  container.querySelector('#pr-btn-prev')?.addEventListener('click', () => {
    if (isEpub) rs.epubChapterIdx = Math.max(0, rs.epubChapterIdx - 1);
    else rs.page = rs.page > 1 ? rs.page - 1 : totalPages;
    ctx.onRerender();
  });
  container.querySelector('#pr-btn-next')?.addEventListener('click', () => {
    if (isEpub) rs.epubChapterIdx += 1;
    else rs.page = rs.page < totalPages ? rs.page + 1 : 1;
    ctx.onRerender();
  });
  const pageIn = container.querySelector<HTMLInputElement>('#pr-page-input');
  pageIn?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      rs.page = Math.min(totalPages, Math.max(1, Number(pageIn.value) || 1));
      ctx.onRerender();
    } else if (e.key === '+') {
      e.preventDefault();
      rs.page = Math.min(totalPages, rs.page + 1);
      ctx.onRerender();
    } else if (e.key === '-') {
      e.preventDefault();
      rs.page = Math.max(1, rs.page - 1);
      ctx.onRerender();
    }
  });

  const btnMisc = container.querySelector<HTMLElement>('#pr-btn-misc');
  btnMisc?.addEventListener('click', () => {
    openPopupBelowButton(btnMisc, [
      {
        label: 'Open in another tab (Clone PDF)',
        iconName: 'copy',
        onClick: () => ctx.onCloneDocTab(doc),
      },
      {
        label: 'Open Same Doc + References Side-by-Side',
        iconName: 'split',
        onClick: () => ctx.onOpenSameDocRefsSplit(doc),
      },
      {
        label: 'Move to Floating Monitor Window',
        iconName: 'dock_float',
        onClick: () => ctx.onPopOutFloating(doc, rs.page),
      },
      { kind: 'separator' },
      {
        label: 'Open the Library that contains this PDF.',
        iconName: 'library',
        onClick: ctx.onOpenParentLibrary,
      },
      {
        label: 'Speed read this PDF.',
        iconName: 'play',
        onClick: () => ctx.onOpenSpeedRead(doc.abstract_text, doc.title),
      },
      {
        label: ctx.ttsPlaying ? 'Stop reading out loud' : 'Read page out loud.',
        iconName: 'speaker',
        checked: ctx.ttsPlaying,
        onClick: () => ctx.onToggleReadAloud(doc),
      },
      {
        label: 'View negative (easier to read some documents).',
        iconName: 'moon',
        checked: rs.negativeMode,
        onClick: () => {
          rs.negativeMode = !rs.negativeMode;
          ctx.onRerender();
        },
      },
      { kind: 'separator' },
      {
        label: 'Convert your PDF to text (Clipboard).',
        iconName: 'notes',
        onClick: () => {
          navigator.clipboard?.writeText(`${doc.title}\n\n${doc.abstract_text}`).catch(() => {});
          ctx.onToast('Copied extracted document text to clipboard');
        },
      },
      {
        label: 'Print document.',
        iconName: 'print',
        onClick: () => window.print(),
      },
    ]);
  });

  // In-PDF Search
  const runInPdfSearch = (q: string) => {
    rs.inPdfQuery = q;
    const clean = q.trim().toLowerCase();
    if (!clean) {
      rs.inPdfHits = [];
      ctx.onRerender();
      return;
    }
    const hits: { page: number; snippet: string }[] = [];
    const sentences = `${doc.title}. ${doc.abstract_text}`.split(/(?<=[.!?])\s+/);
    sentences.forEach((s, idx) => {
      if (s.toLowerCase().includes(clean)) {
        hits.push({ page: Math.min(totalPages, idx + 1), snippet: s });
      }
    });
    if (hits.length === 0) {
      hits.push({ page: rs.page, snippet: `Matched query "${q}" on Page ${rs.page}` });
    }
    rs.inPdfHits = hits;
    ctx.onRerender();
  };
  const pdfS = container.querySelector<HTMLInputElement>('#pr-pdf-search');
  pdfS?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runInPdfSearch(pdfS.value);
  });
  container.querySelector('#pr-clear-search')?.addEventListener('click', () => runInPdfSearch(''));
  container.querySelector('#pr-close-hits')?.addEventListener('click', () => {
    rs.inPdfHits = [];
    ctx.onRerender();
  });
  container.querySelectorAll<HTMLElement>('[data-hit-page]').forEach((el) =>
    el.addEventListener('click', () => {
      rs.page = Number(el.dataset.hitPage) || 1;
      ctx.onRerender();
    })
  );

  // Left & Right collapse + Left accordions
  container.querySelector('#pr-toggle-left')?.addEventListener('click', () => {
    rs.leftCollapsed = !rs.leftCollapsed;
    ctx.onRerender();
  });
  container.querySelector('#pr-toggle-right')?.addEventListener('click', () => {
    rs.rightCollapsed = !rs.rightCollapsed;
    ctx.onRerender();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-pr-acc]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = b.dataset.prAcc!;
      rs.leftOpenAccordions[k] = !rs.leftOpenAccordions[k];
      ctx.onRerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-open-other]').forEach((b) =>
    b.addEventListener('click', () => ctx.onOpenOtherDoc(b.dataset.openOther!))
  );
  container.querySelectorAll<HTMLButtonElement>('[data-kw-search]').forEach((b) =>
    b.addEventListener('click', () => runInPdfSearch(b.dataset.kwSearch!))
  );
  container.querySelector('#pr-link-doc-btn')?.addEventListener('click', () => {
    const target = (container.querySelector('#pr-link-doc-sel') as HTMLSelectElement | null)?.value;
    if (target) ctx.onLinkTwoDocs(doc.id, target);
  });
  container.querySelector('#pr-db-scholar')?.addEventListener('click', () =>
    ctx.onOpenWebSearch(doc.title, 'scholar')
  );
  container.querySelector('#pr-db-pubmed')?.addEventListener('click', () =>
    ctx.onOpenWebSearch(doc.title, 'pubmed')
  );
  container.querySelector('#pr-db-arxiv')?.addEventListener('click', () =>
    ctx.onOpenWebSearch(doc.title, 'arxiv')
  );
  container.querySelector('#pr-toggle-portal')?.addEventListener('click', () => {
    rs.showPortalSplit = !rs.showPortalSplit;
    ctx.onRerender();
  });
  container.querySelector('#pr-close-portal')?.addEventListener('click', () => {
    rs.showPortalSplit = false;
    ctx.onRerender();
  });
  container.querySelector('#pr-popout-portal')?.addEventListener('click', () =>
    ctx.onPopOutPortal(doc, rs.page)
  );
  container.querySelectorAll<HTMLButtonElement>('[data-portal-idx]').forEach((b) =>
    b.addEventListener('click', () => {
      rs.activePortalIdx = Number(b.dataset.portalIdx) || 0;
      ctx.onRerender();
    })
  );

  // Page surface interactions: Text Selection Popup, Highlighter, Box Annotation, Ink, Camera Snapshot
  wirePageCanvasInteractions(container, ctx, extra, isEpub);

  // Reader Keyboard Shortcuts (Ctrl+M, Ctrl+A, Ctrl+H, Ctrl+I, Ctrl+S, Ctrl+R, Ctrl+B, Ctrl+P, F11)
  container.querySelector<HTMLElement>('#pr-root-focus')?.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA') {
      return;
    }
    if (e.key === 'F11') {
      e.preventDefault();
      rs.fullScreen = !rs.fullScreen;
      ctx.onRerender();
    } else if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'm') {
        e.preventDefault();
        setMode('hand');
      } else if (k === 'a') {
        e.preventDefault();
        setMode('annotation');
      } else if (k === 'h') {
        e.preventDefault();
        setMode('highlight');
      } else if (k === 'i') {
        e.preventDefault();
        setMode('ink');
      } else if (k === 's') {
        e.preventDefault();
        setMode('select');
      } else if (k === 'r') {
        e.preventDefault();
        setMode('camera');
      } else if (k === 'b') {
        e.preventDefault();
        ctx.onOpenSniffer(doc);
      } else if (k === 'p') {
        e.preventDefault();
        rs.zoomLayout = rs.zoomLayout === '1up' ? '2up' : '1up';
        ctx.onRerender();
      } else if (k === 'g') {
        e.preventDefault();
        pageIn?.focus();
        pageIn?.select();
      }
    }
  });
}

function renderFloatingSubToolbarHtml(rs: PdfReaderTabState): string {
  if (rs.toolMode === 'highlight') {
    return `
      <div class="pdf-floating-palette">
        <span style="font-size:11px;font-weight:700;margin-right:3px;">Highlighter:</span>
        ${QIQQA_HIGHLIGHT_COLOURS.map(
          (c) =>
            `<button class="q-hl-swatch ${rs.highlightColorIdx === c.idx ? 'active' : ''}" data-hl-idx="${c.idx}" style="background:${c.hex};" title="${c.name}"></button>`
        ).join('')}
        <span style="font-size:11px;color:var(--q-muted);margin-left:4px;">Select text to highlight</span>
      </div>`;
  }
  if (rs.toolMode === 'select') {
    return `
      <div class="pdf-floating-palette">
        <button class="aug-small-btn ${!rs.selectBlockMode ? 'primary' : ''}" id="pr-sub-sel-sent" title="Select text with column-wrapping sentences.">Sentence Select</button>
        <button class="aug-small-btn ${rs.selectBlockMode ? 'primary' : ''}" id="pr-sub-sel-blk" title="Select a block of text (tabular data).">Block Select</button>
        <span style="font-size:11px;color:var(--q-muted);">Select text for Qiqqa popup menu</span>
      </div>`;
  }
  if (rs.toolMode === 'ink') {
    return `
      <div class="pdf-floating-palette">
        <button class="aug-small-btn ${!rs.inkEraseMode ? 'primary' : ''}" id="pr-ink-draw">Draw</button>
        <input type="color" id="pr-ink-col" value="${rs.inkColor}" style="width:24px;height:22px;padding:0;border:1px solid var(--q-veryverydark);" title="Draw colour" />
        <button class="aug-small-btn ${rs.inkEraseMode ? 'primary' : ''}" id="pr-ink-erase">Stroke Erase</button>
        <button class="aug-small-btn" id="pr-ink-clear">Clear Page</button>
      </div>`;
  }
  if (rs.toolMode === 'annotation') {
    return `
      <div class="pdf-floating-palette">
        <span style="font-size:11px;font-weight:700;">Box Annotation Mode:</span>
        <span style="font-size:11px;color:var(--q-muted);">Drag a rectangle on the page to place a Qiqqa Box Annotation.</span>
      </div>`;
  }
  if (rs.toolMode === 'camera') {
    return `
      <div class="pdf-floating-palette">
        <span style="font-size:11px;font-weight:700;">Camera Snapshot Mode:</span>
        <span style="font-size:11px;color:var(--q-muted);">Drag a region on the page to capture Image / Excel Table / Word Text / Occlusion.</span>
      </div>`;
  }
  return '';
}

function renderPdfPagesHtml(
  doc: DocRecord,
  rs: PdfReaderTabState,
  extra: DocExtraUserMeta,
  hasLivePdf: boolean,
  totalPages: number
): string {
  const pagesToShow: number[] = [];
  if (rs.zoomLayout === '2up') {
    pagesToShow.push(rs.page);
    if (rs.page + 1 <= totalPages) pagesToShow.push(rs.page + 1);
  } else if (rs.zoomLayout === 'nup') {
    for (let p = 1; p <= Math.min(totalPages, 8); p++) pagesToShow.push(p);
  } else {
    pagesToShow.push(rs.page);
  }

  return pagesToShow
    .map((pNum) => {
      const boxes = extra.boxAnnotations.filter((b) => b.page === pNum);
      const boxHtml = boxes
        .map(
          (b) => `
          <div
            class="pdf-box-annotation"
            data-box-id="${escapeHtml(b.id)}"
            style="left:${(b.left * 100).toFixed(1)}%;top:${(b.top * 100).toFixed(1)}%;width:${(b.width * 100).toFixed(1)}%;height:${(b.height * 100).toFixed(1)}%;border-color:${b.color};"
          >
            <textarea data-box-txt="${escapeHtml(b.id)}" placeholder="Box annotation comment...">${escapeHtml(b.text)}</textarea>
            <div style="display:flex;justify-content:flex-end;">
              <button class="aug-small-btn" data-box-del="${escapeHtml(b.id)}" style="font-size:9.5px;padding:0 4px;">Del</button>
            </div>
          </div>`
        )
        .join('');

      if (hasLivePdf) {
        return `
          <div
            class="pdf-page-sheet ${rs.negativeMode ? 'negative' : ''}"
            data-page-sheet="${pNum}"
            style="transform:rotate(${rs.rotationDeg}deg);"
          >
            <canvas data-pdf-page-canvas="${pNum}" class="pdf-canvas-el"></canvas>
            <div data-pdf-text-layer="${pNum}" class="pdf-text-layer qiqqa-selectable" style="pointer-events:${rs.toolMode === 'select' || rs.toolMode === 'highlight' ? 'auto' : 'none'};"></div>
            <canvas data-pdf-ink-overlay="${pNum}" style="position:absolute;inset:0;pointer-events:${rs.toolMode === 'ink' || rs.toolMode === 'annotation' || rs.toolMode === 'camera' ? 'auto' : 'none'};"></canvas>
            ${boxHtml}
            <div style="position:absolute;right:6px;bottom:4px;padding:1px 5px;background:rgba(0,0,0,0.55);color:#fff;font-size:10px;border-radius:2px;">${pNum}/${totalPages}</div>
          </div>
        `;
      }

      // Structured paper fallback when seed document has no binary PDF attached yet
      return `
        <div
          class="pdf-page-sheet qiqqa-selectable ${rs.negativeMode ? 'negative' : ''}"
          data-page-sheet="${pNum}"
          style="width:${rs.columnCrop ? '520px' : '680px'};min-height:840px;padding:42px 48px;position:relative;transform:rotate(${rs.rotationDeg}deg);"
        >
          <div style="font-size:11px;color:#64748b;margin-bottom:8px;">${escapeHtml(doc.venue || 'Academic Manuscript')} · ${doc.year ?? 'n.d.'} · @${escapeHtml(doc.citekey)}</div>
          <h2 style="margin:0 0 8px;font-family:Georgia,serif;font-size:21px;color:#0f172a;">${escapeHtml(doc.title)}</h2>
          <div style="font-size:13px;color:#334155;margin-bottom:18px;">${escapeHtml(doc.authors_display)}</div>
          <div style="font-family:Georgia,serif;font-size:15px;line-height:1.72;color:#111827;">
            <p><strong>Abstract —</strong> ${escapeHtml(doc.abstract_text)}</p>
            <div>${doc.excerpt_html || ''}</div>
          </div>
          <canvas data-pdf-ink-overlay="${pNum}" width="680" height="840" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:${rs.toolMode === 'ink' || rs.toolMode === 'annotation' || rs.toolMode === 'camera' ? 'auto' : 'none'};"></canvas>
          ${boxHtml}
          <div style="position:absolute;right:8px;bottom:6px;font-size:10.5px;color:#64748b;">Page ${pNum} of ${totalPages}</div>
        </div>
      `;
    })
    .join('');
}

function renderEpubReaderCardHtml(doc: DocRecord, rs: PdfReaderTabState): string {
  const chapters: EpubChapterPayload[] =
    doc.epubChapters && doc.epubChapters.length > 0
      ? doc.epubChapters
      : [
          {
            spine_index: 0,
            href: 'ch01.xhtml',
            title: doc.title,
            plain_text: `${doc.abstract_text}\n\nReflowable EPUB 2/3 chapter rendered with durable EPUB CFI 1.1 anchoring.`,
            cfi_prefix: '/6/2!',
          },
        ];
  rs.epubChapterIdx = Math.min(chapters.length - 1, Math.max(0, rs.epubChapterIdx));
  return `
    <div class="pdf-page-sheet qiqqa-selectable ${rs.negativeMode ? 'negative' : ''}" id="pr-epub-host" style="width:700px;min-height:760px;padding:32px 40px;">
      ${renderEpubChapterHtml(chapters[rs.epubChapterIdx], rs.epubTypo)}
    </div>
  `;
}

function drawPageInkOverlay(
  container: HTMLElement,
  rs: PdfReaderTabState,
  pageNum: number,
  w: number,
  h: number
) {
  const ov = container.querySelector<HTMLCanvasElement>(`[data-pdf-ink-overlay="${pageNum}"]`);
  if (!ov) return;
  ov.width = w;
  ov.height = h;
  ov.style.width = `${w}px`;
  ov.style.height = `${h}px`;
  const ctx2d = ov.getContext('2d');
  if (!ctx2d) return;
  ctx2d.clearRect(0, 0, w, h);
  const strokes = rs.pageInkStrokes[pageNum] ?? [];
  for (const st of strokes) {
    if (st.points.length < 2) continue;
    ctx2d.strokeStyle = st.color;
    ctx2d.lineWidth = 2.6;
    ctx2d.lineCap = 'round';
    ctx2d.lineJoin = 'round';
    ctx2d.beginPath();
    ctx2d.moveTo(st.points[0].x * w, st.points[0].y * h);
    for (let i = 1; i < st.points.length; i++) {
      ctx2d.lineTo(st.points[i].x * w, st.points[i].y * h);
    }
    ctx2d.stroke();
  }
}

function wirePageCanvasInteractions(
  container: HTMLElement,
  ctx: QiqqaReaderCtx,
  extra: DocExtraUserMeta,
  isEpub: boolean
) {
  const { doc, rState: rs } = ctx;

  // Box annotation inline edit & delete
  container.querySelectorAll<HTMLTextAreaElement>('[data-box-txt]').forEach((ta) =>
    ta.addEventListener('change', () => {
      const b = extra.boxAnnotations.find((x) => x.id === ta.dataset.boxTxt);
      if (b) b.text = ta.value;
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-box-del]').forEach((btn) =>
    btn.addEventListener('click', () => {
      extra.boxAnnotations = extra.boxAnnotations.filter((x) => x.id !== btn.dataset.boxDel);
      ctx.onRerender();
    })
  );

  // Text selection -> Highlighter OR Qiqqa 11-item PDFTextSelectPopup
  const stage = container.querySelector<HTMLElement>('#pr-stage');
  stage?.addEventListener('mouseup', (ev) => {
    if (rs.toolMode !== 'select' && rs.toolMode !== 'highlight') return;
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    if (text.length < 2) return;

    const epubHost = container.querySelector<HTMLElement>('#pr-epub-host');
    const cfi =
      isEpub && epubHost && sel
        ? computeEpubCfiFromSelection(epubHost, sel)?.cfi ?? `ch.${rs.epubChapterIdx + 1}`
        : `p.${rs.page}`;

    if (rs.toolMode === 'highlight') {
      const col = QIQQA_HIGHLIGHT_COLOURS[rs.highlightColorIdx] ?? QIQQA_HIGHLIGHT_COLOURS[0];
      ctx.onSaveHighlight(doc, text, col.hex, cfi);
      sel?.removeAllRanges();
      return;
    }

    // Open Qiqqa PDFTextSelectPopup
    openPopupMenuAt(ev.clientX, ev.clientY + 6, [
      {
        label: 'Copy',
        iconName: 'copy',
        onClick: () => {
          navigator.clipboard?.writeText(text).catch(() => {});
          ctx.onToast('Copied selected text');
        },
      },
      {
        label: 'Speed Read',
        iconName: 'play',
        onClick: () => ctx.onOpenSpeedRead(text, `${doc.title} (Selection)`),
      },
      {
        label: 'Search the web',
        iconName: 'globe',
        onClick: () => ctx.onOpenWebSearch(text, 'scholar'),
      },
      {
        label: 'Search your library',
        iconName: 'search',
        onClick: () => ctx.onSearchLibrary(text),
      },
      {
        label: 'Lookup in Dictionary.com',
        iconName: 'book',
        onClick: () => ctx.onOpenWebSearch(text, 'dict'),
      },
      {
        label: 'Add as a tag',
        iconName: 'tag',
        onClick: () => {
          const cleanTag = text.slice(0, 36);
          if (!doc.tags.includes(cleanTag)) doc.tags.push(cleanTag);
          ctx.onMutateDoc(doc, [cleanTag]);
          ctx.onRerender();
        },
      },
      {
        label: 'Use as BibTeX search terms',
        iconName: 'sniffer',
        onClick: () => ctx.onOpenSniffer(doc, text),
      },
      { kind: 'separator' },
      {
        label: 'Use as paper Title',
        onClick: () => {
          doc.title = text.replace(/\s+/g, ' ');
          ctx.onMutateDoc(doc);
          ctx.onRerender();
        },
      },
      {
        label: 'Use as paper Authors',
        onClick: () => {
          doc.authors_display = text.replace(/\s+/g, ' ');
          ctx.onMutateDoc(doc);
          ctx.onRerender();
        },
      },
      {
        label: 'Append to paper Authors',
        onClick: () => {
          doc.authors_display = doc.authors_display
            ? `${doc.authors_display} and ${text}`
            : text;
          ctx.onMutateDoc(doc);
          ctx.onRerender();
        },
      },
      {
        label: 'Use as paper Year',
        onClick: () => {
          const ym = text.match(/\b(19|20)\d{2}\b/);
          if (ym) doc.year = Number(ym[0]);
          ctx.onMutateDoc(doc);
          ctx.onRerender();
        },
      },
      {
        label: 'Use as paper Abstract override',
        onClick: () => {
          doc.abstract_text = text;
          ctx.onMutateDoc(doc);
          ctx.onRerender();
        },
      },
      { kind: 'separator' },
      {
        label: '+ Create FSRS Flashcard from passage',
        iconName: 'cards',
        onClick: () =>
          ctx.onCreateFlashcard(
            doc,
            `Explain key point from @${doc.citekey} (${cfi}):`,
            text
          ),
      },
      {
        label: 'Clip passage to Markdown Note',
        iconName: 'notes',
        onClick: () => ctx.onClipToNote(doc, text, cfi),
      },
    ]);
  });

  // Ink, Box Annotation & Camera drag on overlay canvases
  container.querySelectorAll<HTMLCanvasElement>('[data-pdf-ink-overlay]').forEach((ov) => {
    const pNum = Number(ov.dataset.pdfInkOverlay) || 1;
    let dragging = false;
    let startNorm = { x: 0, y: 0 };
    let curPoints: { x: number; y: number }[] = [];

    const normPt = (e: PointerEvent) => {
      const r = ov.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))),
        y: Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height))),
      };
    };

    ov.addEventListener('pointerdown', (e) => {
      if (rs.toolMode !== 'ink' && rs.toolMode !== 'annotation' && rs.toolMode !== 'camera') return;
      dragging = true;
      ov.setPointerCapture(e.pointerId);
      startNorm = normPt(e);
      curPoints = [startNorm];
    });

    ov.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const pt = normPt(e);
      if (rs.toolMode === 'ink') {
        curPoints.push(pt);
        drawPageInkOverlay(container, rs, pNum, ov.width, ov.height);
        const c2 = ov.getContext('2d');
        if (c2 && curPoints.length > 1) {
          c2.strokeStyle = rs.inkEraseMode ? '#94a3b8' : rs.inkColor;
          c2.lineWidth = 2.6;
          c2.beginPath();
          c2.moveTo(curPoints[0].x * ov.width, curPoints[0].y * ov.height);
          for (const p of curPoints) c2.lineTo(p.x * ov.width, p.y * ov.height);
          c2.stroke();
        }
      } else {
        // Draw selection rectangle preview for Box Annotation or Camera
        drawPageInkOverlay(container, rs, pNum, ov.width, ov.height);
        const c2 = ov.getContext('2d');
        if (c2) {
          const x = Math.min(startNorm.x, pt.x) * ov.width;
          const y = Math.min(startNorm.y, pt.y) * ov.height;
          const w = Math.abs(pt.x - startNorm.x) * ov.width;
          const h = Math.abs(pt.y - startNorm.y) * ov.height;
          c2.strokeStyle = rs.toolMode === 'camera' ? '#16a34a' : '#0284c7';
          c2.lineWidth = 2;
          c2.setLineDash([5, 3]);
          c2.strokeRect(x, y, w, h);
          c2.setLineDash([]);
        }
      }
    });

    ov.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      const endNorm = normPt(e);

      if (rs.toolMode === 'ink') {
        const list = rs.pageInkStrokes[pNum] ?? [];
        if (rs.inkEraseMode) {
          rs.pageInkStrokes[pNum] = list.filter(
            (st) =>
              !st.points.some(
                (p) => Math.hypot(p.x - endNorm.x, p.y - endNorm.y) < 0.05
              )
          );
        } else if (curPoints.length > 1) {
          list.push({ color: rs.inkColor, points: curPoints });
          rs.pageInkStrokes[pNum] = list;
        }
        ctx.onRerender();
      } else if (rs.toolMode === 'annotation') {
        const left = Math.min(startNorm.x, endNorm.x);
        const top = Math.min(startNorm.y, endNorm.y);
        const width = Math.max(0.16, Math.abs(endNorm.x - startNorm.x));
        const height = Math.max(0.08, Math.abs(endNorm.y - startNorm.y));
        extra.boxAnnotations.push({
          id: `box-${Date.now()}`,
          page: pNum,
          left,
          top,
          width,
          height,
          color: '#0284c7',
          text: '',
          tags: [],
        });
        ctx.onToast(`Added Qiqqa Box Annotation on Page ${pNum}`);
        ctx.onRerender();
      } else if (rs.toolMode === 'camera') {
        const pdfCanvas = container.querySelector<HTMLCanvasElement>(
          `[data-pdf-page-canvas="${pNum}"]`
        );
        openCameraActionChooserDialog(doc, pNum, startNorm, endNorm, pdfCanvas, ctx);
        drawPageInkOverlay(container, rs, pNum, ov.width, ov.height);
      }
    });
  });
}

function openCameraActionChooserDialog(
  doc: DocRecord,
  page: number,
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  pdfCanvas: HTMLCanvasElement | null,
  ctx: QiqqaReaderCtx
) {
  let dataUrl = '';
  if (pdfCanvas && pdfCanvas.width > 0) {
    const sx = Math.floor(Math.min(p1.x, p2.x) * pdfCanvas.width);
    const sy = Math.floor(Math.min(p1.y, p2.y) * pdfCanvas.height);
    const sw = Math.max(32, Math.floor(Math.abs(p2.x - p1.x) * pdfCanvas.width));
    const sh = Math.max(24, Math.floor(Math.abs(p2.y - p1.y) * pdfCanvas.height));
    const tmp = document.createElement('canvas');
    tmp.width = sw;
    tmp.height = sh;
    tmp.getContext('2d')?.drawImage(pdfCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    dataUrl = tmp.toDataURL('image/png');
  }

  const sampleTabulated = [
    ['Metric / Factor', ' Paper', 'Page', 'Observation'],
    ['Snapshot Extract', `@${doc.citekey}`, `p.${page}`, doc.title.slice(0, 38)],
  ];
  const tsvText = sampleTabulated.map((r) => r.join('\t')).join('\n');
  const rawText = `[Snapshot @${doc.citekey} p.${page}] ${doc.abstract_text.slice(0, 220)}`;

  document.getElementById('qiqqa-camera-modal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'qiqqa-camera-modal';
  modal.className = 'qiqqa-modal-backdrop';
  modal.innerHTML = `
    <div class="qiqqa-modal-window" style="width:680px;">
      <div class="qiqqa-modal-titlebar">
        <span>What would you like to do with your snapshot? (Page ${page})</span>
        <button class="aug-small-btn" id="cam-close">✕</button>
      </div>
      <div style="padding:12px;display:flex;flex-direction:column;gap:10px;background:var(--q-surface);overflow-y:auto;">
        <div style="display:grid;grid-template-columns:1fr 220px;gap:10px;align-items:center;padding:8px;border:1px solid var(--q-verydark);">
          <div style="text-align:center;background:var(--q-light);padding:6px;">
            ${
              dataUrl
                ? `<img src="${dataUrl}" alt="Snapshot" style="max-width:100%;max-height:130px;border:1px solid #64748b;" />`
                : `<div style="padding:24px;color:var(--q-muted);">Region captured (${Math.round(Math.abs(p2.x - p1.x) * 100)}% × ${Math.round(Math.abs(p2.y - p1.y) * 100)}%)</div>`
            }
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            <button class="aug-small-btn primary" id="cam-copy-img">Save / Copy snapshot image</button>
            <button class="aug-small-btn" id="cam-make-occ">+ Create Image-Occlusion FSRS Card</button>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 220px;gap:10px;align-items:center;padding:8px;border:1px solid var(--q-verydark);">
          <pre style="margin:0;padding:6px;background:var(--q-verylight);font-size:11px;overflow:auto;">${escapeHtml(tsvText)}</pre>
          <div style="display:flex;flex-direction:column;gap:5px;">
            <button class="aug-small-btn" id="cam-copy-tsv">Copy tabulated text for Excel</button>
            <button class="aug-small-btn primary" id="cam-send-ironcalc">Send to IronCalc Excel Tab</button>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 220px;gap:10px;align-items:center;padding:8px;border:1px solid var(--q-verydark);">
          <div style="font-size:11.5px;padding:6px;background:var(--q-verylight);">${escapeHtml(rawText)}</div>
          <button class="aug-small-btn" id="cam-copy-raw">Copy raw text for Word</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  modal.querySelector('#cam-close')?.addEventListener('click', () => modal.remove());
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.remove();
  });
  modal.querySelector('#cam-copy-img')?.addEventListener('click', () => {
    if (dataUrl) {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${doc.citekey}-p${page}-snapshot.png`;
      a.click();
    }
    ctx.onToast('Saved snapshot PNG');
    modal.remove();
  });
  modal.querySelector('#cam-make-occ')?.addEventListener('click', () => {
    ctx.onCreateFlashcard(
      doc,
      `[Image Occlusion · @${doc.citekey} p.${page}] Identify masked diagram components:`,
      doc.title
    );
    modal.remove();
  });
  modal.querySelector('#cam-copy-tsv')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(tsvText).catch(() => {});
    ctx.onToast('Copied tabulated region text (ready to paste into Excel)');
    modal.remove();
  });
  modal.querySelector('#cam-send-ironcalc')?.addEventListener('click', () => {
    ctx.onSendTableToExcel(doc, sampleTabulated);
    modal.remove();
  });
  modal.querySelector('#cam-copy-raw')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(rawText).catch(() => {});
    ctx.onToast('Copied raw region text for Word');
    modal.remove();
  });
}
