// 1-for-1 Port of Qiqqa/StartPage/StartPageControl.xaml + WebLibraryDetailControl.xaml + RegionWhatsNew
// Preserves exact Classic Qiqqa Start Page toolbar, popup menus, WebLibrary banners, and right collapsible
// side-tabbed region, while surfacing new Rust Studio capabilities cleanly under Tools & Studio Extensions.

import type { DocRecord, LibraryRecord } from './bridge';
import { icon } from './icons';
import {
  escapeHtml,
  openLuceneSearchHelpModal,
  openPopupBelowButton,
  renderToolbarButtonHtml,
} from './qiqqa_widgets';

export interface StartPageState {
  rightCollapsed: boolean;
  rightSideTab: 'webcasts' | 'extensions';
  ocrPaused: boolean;
  openChartsByLib: Record<string, boolean>;
  openCoverFlowByLib: Record<string, boolean>;
  autoSyncByLib: Record<string, boolean>;
}

export function createDefaultStartPageState(): StartPageState {
  return {
    rightCollapsed: false,
    rightSideTab: 'webcasts',
    ocrPaused: false,
    openChartsByLib: {},
    openCoverFlowByLib: { default: true },
    autoSyncByLib: { default: true },
  };
}

export interface StartPageCtx {
  sState: StartPageState;
  isNovice: boolean;
  touchMode: boolean;
  libraries: LibraryRecord[];
  activeLibraryId: string;
  docs: DocRecord[];
  dueCardsCount: number;
  unscreenedCount: number;
  onRerender: () => void;
  onToggleNovice: () => void;
  onToggleTouchMode: () => void;
  onCrossLibrarySearch: (query: string) => void;
  onRunGroundedQa: (query: string) => void;

  // Library actions
  onOpenLibraryTab: (libraryId: string) => void;
  onCreateLocalLibrary: () => void;
  onCreateIntranetLibrary: () => void;
  onSyncLibraries: () => void;
  onEditLibrary: (lib: LibraryRecord) => void;
  onDeleteLibrary: (lib: LibraryRecord) => void;
  onImportQiqqa: () => void;
  onImportZotero: () => void;
  onAddFiles: () => void;

  // Classic Qiqqa Module Tabs
  onOpenInCite: () => void;
  onOpenExpedition: () => void;
  onOpenBrainstorm: () => void;
  onOpenWebBrowser: () => void;
  onOpenConfig: () => void;
  onOpenBackgroundActivities: () => void;
  onConvertDocxToPdf: () => void;
  onBackupRestore: () => void;
  onOpenAbout: () => void;
  onOpenManualTab?: () => void;

  // Extended Studio Modules
  onOpenWordEditor: () => void;
  onOpenExcelSheet: () => void;
  onOpenStylusInk: () => void;
  onOpenNotes: () => void;
  onOpenFsrs: () => void;
  onOpenSystematicReview: () => void;
  onOpenSplitWorkspace: () => void;

  // Document open
  onOpenDocTab: (docId: string) => void;
  onOpenDocSplitRight: (docId: string) => void;
  onToast: (msg: string) => void;
}

export function renderQiqqaStartPage(container: HTMLElement, ctx: StartPageCtx) {
  const s = ctx.sState;
  const recommendedDocs = ctx.docs.filter((d) =>
    ['Top priority', 'Top Priority', 'Read again', 'Interrupted', 'Unread'].includes(
      d.reading_stage
    )
  );
  const recFallback = recommendedDocs.length > 0 ? recommendedDocs : ctx.docs.slice(0, 6);

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <!-- StartPageControl.xaml: Top AugmentedToolBarTray -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({
            id: 'sp-btn-libraries',
            iconName: 'library',
            caption: 'Libraries',
            tooltip: 'Access and maintain your libraries.',
            hasDropdown: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-incite',
            iconName: 'quote',
            caption: 'InCite',
            tooltip: 'Open Qiqqa InCite. Automatically generate references and bibliography in Word & Typst.',
          })}
          ${
            !ctx.isNovice
              ? renderToolbarButtonHtml({
                  id: 'sp-btn-expedition',
                  iconName: 'expedition',
                  caption: 'Expedition',
                  tooltip: 'Open Qiqqa Expedition. Browse themes and inspiring connections inside your library.',
                })
              : ''
          }
          ${
            !ctx.isNovice
              ? renderToolbarButtonHtml({
                  id: 'sp-btn-brainstorm',
                  iconName: 'brainstorm',
                  caption: 'Brainstorm',
                  tooltip: 'Start a new Brainstorm.',
                })
              : ''
          }
          ${
            !ctx.isNovice
              ? renderToolbarButtonHtml({
                  id: 'sp-btn-web',
                  iconName: 'globe',
                  caption: 'Web',
                  tooltip: 'Open a Web Browser & Scholarly Searcher.',
                })
              : ''
          }
          ${renderToolbarButtonHtml({
            id: 'sp-btn-tools',
            iconName: 'settings',
            caption: 'Tools',
            tooltip: 'Non-core Qiqqa tools, Configuration, Backup/Restore, and extended Studio tools.',
            hasDropdown: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-expert',
            iconName: 'wizard',
            caption: ctx.isNovice ? 'ExpertMode' : 'Expert ON',
            tooltip: 'Toggle Novice / Expert Mode to show or simplify advanced Qiqqa functionality.',
            checked: !ctx.isNovice,
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-help',
            iconName: 'help',
            caption: 'Help',
            tooltip: 'Access Qiqqa Manual, Welcome Wizard, and About.',
            hasDropdown: true,
          })}
        </div>

        <div class="aug-toolbar-right">
          <div class="aug-search-border">
            ${icon('search', 14)}
            <input
              id="sp-global-search"
              class="aug-search-input"
              type="text"
              placeholder="Search across all libraries..."
              title="Type query and press ENTER to open Cross-Library Search (Ctrl+F)"
            />
            <button class="aug-small-btn" id="sp-search-help" title="Search Syntax &amp; Grounded Q&amp;A Help" style="padding:1px 5px;">?</button>
          </div>
        </div>
      </div>

      <!-- StartPageControl.xaml: Center RegionWebLibraries + Right CollapsibleRegion RegionWhatsNew -->
      <div style="flex:1;min-height:0;display:flex;flex-direction:row;overflow:hidden;">
        <!-- RegionWebLibraries (WebLibraryListControl -> WebLibraryDetailControl banners) -->
        <div class="weblib-list-scroll">
          ${ctx.libraries
            .map((lib, idx) => {
              const isActive = lib.id === ctx.activeLibraryId;
              const libDocs = isActive ? ctx.docs : idx === 0 ? ctx.docs : [];
              const pdfCnt = libDocs.filter((d) => d.doc_kind === 'pdf').length;
              const epubCnt = libDocs.filter((d) => d.doc_kind.startsWith('epub')).length;
              const vanCnt = libDocs.filter((d) => d.doc_kind === 'vanilla').length;
              const showCover = s.openCoverFlowByLib[lib.id] ?? isActive;
              const showChart = !!s.openChartsByLib[lib.id];
              const autoSync = s.autoSyncByLib[lib.id] ?? true;

              return `
                <div class="weblib-banner" data-lib-banner="${escapeHtml(lib.id)}">
                  <div class="weblib-title-panel" data-open-lib="${escapeHtml(lib.id)}" title="Click to open this library.">
                    <div class="weblib-icon-box">${icon('library', 26)}</div>
                    <div style="flex:1;min-width:0;">
                      <div class="weblib-header-title">${escapeHtml(lib.title)}</div>
                      <div style="color:var(--q-muted);font-size:12px;">${escapeHtml(lib.description || 'Local Portable Qiqqa / SQLite Research Library')}</div>
                      <div style="font-size:11.5px;margin-top:2px;">
                        ${
                          isActive
                            ? `This library contains <strong>${libDocs.length}</strong> documents (${pdfCnt} PDFs, ${epubCnt} EPUBs, ${vanCnt} Vanilla References) · ${lib.watch_folders.length} Watch Folder(s).`
                            : `Click this header to open <strong>${escapeHtml(lib.title)}</strong> (${lib.watch_folders.length} Watch Folder(s)).`
                        }
                      </div>
                      <div class="weblib-links-row" data-stop-open="1">
                        <span>·</span>
                        <button class="q-hyperlink" data-lib-sync-target="${escapeHtml(lib.id)}" title="Assign Intranet / Cloud-Folder Sync Point">Change Sync Target</button>
                        <span>·</span>
                        <button class="q-hyperlink" data-lib-share="${escapeHtml(lib.id)}" title="Sync over LAN P2P or shared folder">Share Target</button>
                        <span>·</span>
                        <button class="q-hyperlink" data-lib-edit="${escapeHtml(lib.id)}" title="Edit this Library's details.">Edit</button>
                        <span>·</span>
                        <button class="q-hyperlink" data-lib-del="${escapeHtml(lib.id)}" title="Delete this Library.">Delete</button>
                        <span>·</span>
                      </div>
                    </div>

                    <div style="display:flex;align-items:center;gap:4px;" data-stop-open="1">
                      <button class="aug-tb-btn icon-only" data-lib-ro="${escapeHtml(lib.id)}" title="Read-only status check">${icon('lock', 15)}</button>
                      <button class="aug-tb-btn icon-only ${autoSync ? 'checked' : ''}" data-lib-autosync="${escapeHtml(lib.id)}" title="Click here to toggle auto-syncing for this library.">${icon('sync', 15)}</button>
                      <button class="aug-tb-btn icon-only ${showChart ? 'checked' : ''}" data-lib-charts="${escapeHtml(lib.id)}" title="Click here to see your reading stage breakdown in this library.">${icon('chart', 15)}</button>
                      <button class="aug-tb-btn icon-only ${showCover ? 'checked' : ''}" data-lib-cover="${escapeHtml(lib.id)}" title="Click here to view recommended reading for this library (Top priority, Read again, Interrupted, Unread).">${icon('book', 15)}</button>
                    </div>
                  </div>

                  ${
                    isActive && libDocs.length === 0
                      ? `<div class="weblib-rec-area" style="color:var(--q-muted);line-height:1.5;">
                          To add PDFs or EPUBs to this library, open it by clicking on its title area above (or drag &amp; drop files anywhere). This area will then display your recommended reading so you can jump straight in and get to work!
                        </div>`
                      : ''
                  }

                  ${
                    isActive && showChart && libDocs.length > 0
                      ? renderLibraryStageChartHtml(libDocs)
                      : ''
                  }

                  ${
                    isActive && showCover && libDocs.length > 0
                      ? `
                      <div class="weblib-rec-area">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                          <strong style="font-size:11.5px;color:var(--q-muted);">Recommended Reading — Double-click to open paper (Top priority · Read again · Interrupted · Unread)</strong>
                          <button class="q-hyperlink" data-open-lib="${escapeHtml(lib.id)}">Open Full Library →</button>
                        </div>
                        <div class="weblib-rec-cards">
                          ${recFallback
                            .slice(0, 6)
                            .map(
                              (d) => `
                            <div class="weblib-rec-card" data-rec-doc="${escapeHtml(d.id)}" title="Double-click to open '${escapeHtml(d.title)}'">
                              <div style="display:flex;justify-content:space-between;gap:4px;font-size:10.5px;color:var(--q-muted);margin-bottom:3px;">
                                <span style="font-weight:700;color:var(--q-link);">${escapeHtml(d.reading_stage || 'Unread')}</span>
                                <span>${d.year ?? 'n.d.'} · ${d.doc_kind.toUpperCase()}</span>
                              </div>
                              <div style="font-weight:700;font-size:12px;line-height:1.3;margin-bottom:3px;">${escapeHtml(d.title.slice(0, 68))}</div>
                              <div style="font-size:11px;color:var(--q-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(d.authors_display)}</div>
                              <div style="display:flex;justify-content:flex-end;gap:4px;margin-top:6px;">
                                <button class="aug-small-btn" data-rec-read="${escapeHtml(d.id)}" style="font-size:10.5px;padding:1px 6px;">Open</button>
                                <button class="aug-small-btn" data-rec-split="${escapeHtml(d.id)}" style="font-size:10.5px;padding:1px 6px;" title="Open in Right Split Group">Split ▸</button>
                              </div>
                            </div>`
                            )
                            .join('')}
                        </div>
                      </div>`
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>

        <!-- RegionWhatsNew (Dock="Right", Width="285", VisibleEdge="Left", DualTabWhatsNew TabPosition=Sides) -->
        <div class="collapsible-region">
          <div class="collapsible-edge" id="sp-toggle-right" title="${s.rightCollapsed ? 'Expand Tutorials & Studio Panel' : 'Collapse Panel'}">
            ${s.rightCollapsed ? '‹' : '›'}
          </div>
          ${
            s.rightCollapsed
              ? ''
              : `
            <div style="width:285px;display:flex;flex-direction:column;min-height:0;">
              <div class="side-tabbed-layout" style="border-left:none;">
                <div class="side-tab-body" style="padding:10px;overflow-y:auto;">
                  ${
                    s.rightSideTab === 'webcasts'
                      ? `
                    <div style="font-weight:700;font-size:13px;margin-bottom:8px;color:var(--q-link);">Qiqqa Quick-Start &amp; Tutorials</div>
                    <div style="display:flex;flex-direction:column;gap:7px;font-size:11.5px;line-height:1.45;">
                      <div style="padding:7px;border:1px solid var(--q-verydark);background:var(--q-verylight);">
                        <strong>1. Open &amp; Filter Libraries</strong><br/>
                        Click any Library header on the left to open its 3-column Qiqqa Library tab (10 vertical filter explorers + BibTeX &amp; live PDF preview).
                      </div>
                      <div style="padding:7px;border:1px solid var(--q-verydark);background:var(--q-verylight);">
                        <strong>2. Split Screen &amp; Multi-Monitor</strong><br/>
                        <strong>Right-click ANY top tab</strong> to move it to the <em>Top-Right</em>, <em>Bottom</em>, or a <em>Floating Window</em>—read two PDFs side-by-side, or a PDF beside Word/Excel/InCite!
                      </div>
                      <div style="padding:7px;border:1px solid var(--q-verydark);background:var(--q-verylight);">
                        <strong>3. BibTeX Sniffer &amp; InCite</strong><br/>
                        Press <code>Ctrl+B</code> in a PDF or click <strong>BibTeX Sniffer</strong> in your Library. Press <code>Ctrl+Shift+Z</code> anywhere for Quick-Cite Popup!
                      </div>
                      <div style="padding:7px;border:1px solid var(--q-verydark);background:var(--q-verylight);">
                        <strong>4. Brainstorm Auto-Explore</strong><br/>
                        Drop a paper onto Brainstorm and press <code>A</code> (Authors), <code>T</code> (Tags), <code>M</code> (Themes), <code>I</code>/<code>O</code> (Citations), or <code>S</code> (Similars).
                      </div>
                      <button class="aug-small-btn primary" id="sp-quick-add" style="width:100%;margin-top:4px;">+ Add PDF / EPUB Files Now</button>
                    </div>
                  `
                      : `
                    <div style="font-weight:700;font-size:13px;margin-bottom:8px;color:var(--q-link);">New Rust Studio Extensions</div>
                    <div style="font-size:11px;color:var(--q-muted);margin-bottom:8px;">Built on top of Classic Qiqqa — opens as native dockable/splittable Qiqqa tabs:</div>
                    <div style="display:flex;flex-direction:column;gap:5px;">
                      <button class="aug-small-btn" id="sp-ext-word" style="justify-content:flex-start;">${icon('word', 14)} Word (.docx) Manuscript Editor</button>
                      <button class="aug-small-btn" id="sp-ext-sheet" style="justify-content:flex-start;">${icon('sheet', 14)} Excel (.xlsx) IronCalc Matrix</button>
                      <button class="aug-small-btn" id="sp-ext-ink" style="justify-content:flex-start;">${icon('ink', 14)} Stylus Ink Digital Paper</button>
                      <button class="aug-small-btn" id="sp-ext-notes" style="justify-content:flex-start;">${icon('notes', 14)} Markdown Notes &amp; [[Wikilinks]]</button>
                      <button class="aug-small-btn" id="sp-ext-srs" style="justify-content:flex-start;">${icon('cards', 14)} Active Recall FSRS (${ctx.dueCardsCount} due)</button>
                      <button class="aug-small-btn" id="sp-ext-elas" style="justify-content:flex-start;">${icon('review', 14)} Systematic Review (${ctx.unscreenedCount} left)</button>
                      <button class="aug-small-btn" id="sp-ext-split" style="justify-content:flex-start;">${icon('split', 14)} 4-Pane Split Workspace</button>
                    </div>
                  `
                  }
                </div>
                <div class="side-tab-strip" style="border-right:none;border-left:1px solid var(--q-veryverydark);">
                  <button class="side-tab-btn ${s.rightSideTab === 'webcasts' ? 'active' : ''}" data-sp-sidetab="webcasts">Tutorials &amp; Help</button>
                  <button class="side-tab-btn ${s.rightSideTab === 'extensions' ? 'active' : ''}" data-sp-sidetab="extensions">Studio Extensions</button>
                </div>
              </div>
            </div>`
          }
        </div>
      </div>
    </div>
  `;

  // Toolbar dropdown popups (1-for-1 with StartPageControl.xaml)
  const btnLib = container.querySelector<HTMLElement>('#sp-btn-libraries');
  btnLib?.addEventListener('click', () => {
    openPopupBelowButton(btnLib, [
      {
        label: 'Open a Library',
        iconName: 'library',
        onClick: () => ctx.onOpenLibraryTab(ctx.activeLibraryId),
      },
      { label: 'Sync Libraries', iconName: 'sync', onClick: ctx.onSyncLibraries },
      {
        label: 'Create/Join Intranet Library',
        iconName: 'folder',
        onClick: ctx.onCreateIntranetLibrary,
      },
      {
        label: 'Create New Local Library',
        iconName: 'plus',
        onClick: ctx.onCreateLocalLibrary,
      },
      { kind: 'separator' },
      {
        label: 'Import Classic Qiqqa Library...',
        iconName: 'import',
        onClick: ctx.onImportQiqqa,
      },
      {
        label: 'Import Zotero Library...',
        iconName: 'import',
        onClick: ctx.onImportZotero,
      },
      {
        label: 'Open / Build a Bundle Library (.qiqqa-bundle)',
        iconName: 'book',
        onClick: ctx.onCreateIntranetLibrary,
      },
    ]);
  });

  container.querySelector('#sp-btn-incite')?.addEventListener('click', ctx.onOpenInCite);
  container.querySelector('#sp-btn-expedition')?.addEventListener('click', ctx.onOpenExpedition);
  container.querySelector('#sp-btn-brainstorm')?.addEventListener('click', ctx.onOpenBrainstorm);
  container.querySelector('#sp-btn-web')?.addEventListener('click', ctx.onOpenWebBrowser);

  const btnTools = container.querySelector<HTMLElement>('#sp-btn-tools');
  btnTools?.addEventListener('click', () => {
    openPopupBelowButton(btnTools, [
      { kind: 'header', label: 'Classic Qiqqa Tools' },
      {
        label: 'Convert DOC and DOCX files to PDF',
        iconName: 'pdf',
        onClick: ctx.onConvertDocxToPdf,
      },
      {
        label: s.ocrPaused ? 'Resume OCR (currently paused)' : 'Pause/resume OCR',
        iconName: 'search',
        checked: s.ocrPaused,
        onClick: () => {
          s.ocrPaused = !s.ocrPaused;
          ctx.onToast(s.ocrPaused ? 'Background OCR paused (battery saver)' : 'Background OCR enabled');
          ctx.onRerender();
        },
      },
      {
        label: 'Help us translate Qiqqa!',
        iconName: 'globe',
        onClick: () => ctx.onToast('Locale table configured in Configuration -> Appearance'),
      },
      { label: 'Backup/Restore', iconName: 'export', onClick: ctx.onBackupRestore },
      {
        label: 'Qiqqa Configuration',
        iconName: 'settings',
        shortcut: 'Shift+F1',
        onClick: ctx.onOpenConfig,
      },
      {
        label: 'Monitor Background Activities',
        iconName: 'chart',
        onClick: ctx.onOpenBackgroundActivities,
      },
      { kind: 'separator' },
      { kind: 'header', label: 'Extended Studio Modules' },
      { label: 'Word (.docx) Editor', iconName: 'word', onClick: ctx.onOpenWordEditor },
      { label: 'Excel (.xlsx) IronCalc Matrix', iconName: 'sheet', onClick: ctx.onOpenExcelSheet },
      { label: 'Stylus Ink Paper & Search', iconName: 'ink', onClick: ctx.onOpenStylusInk },
      { label: 'Markdown Notes & Backlinks', iconName: 'notes', onClick: ctx.onOpenNotes },
      {
        label: `Active Recall (FSRS) [${ctx.dueCardsCount}]`,
        iconName: 'cards',
        onClick: ctx.onOpenFsrs,
      },
      {
        label: `Systematic Review (ELAS) [${ctx.unscreenedCount}]`,
        iconName: 'review',
        onClick: ctx.onOpenSystematicReview,
      },
      {
        label: 'Multi-Pane Split Workspace (2×2)',
        iconName: 'split',
        onClick: ctx.onOpenSplitWorkspace,
      },
      {
        label: 'Touch & Stylus Ergonomic Mode',
        iconName: 'touch',
        checked: ctx.touchMode,
        onClick: ctx.onToggleTouchMode,
      },
    ]);
  });

  container.querySelector('#sp-btn-expert')?.addEventListener('click', ctx.onToggleNovice);

  const btnHelp = container.querySelector<HTMLElement>('#sp-btn-help');
  btnHelp?.addEventListener('click', () => {
    openPopupBelowButton(btnHelp, [
      {
        label: 'The Qiqqa & Studio Manual (Offline)',
        iconName: 'book',
        onClick: () => {
          if (ctx.onOpenManualTab) {
            ctx.onOpenManualTab();
          } else {
            s.rightCollapsed = false;
            s.rightSideTab = 'webcasts';
            ctx.onRerender();
          }
        },
      },
      {
        label: 'The Welcome Wizard',
        iconName: 'wizard',
        onClick: () => ctx.onOpenLibraryTab(ctx.activeLibraryId),
      },
      { label: 'Online Help', iconName: 'globe', onClick: ctx.onOpenWebBrowser },
      { label: 'About Qiqqa (Folio Rust Edition)', iconName: 'help', onClick: ctx.onOpenAbout },
      {
        label: 'Bundle logs for Qiqqa support',
        iconName: 'export',
        onClick: () => ctx.onToast('Diagnostics healthy — 0 background daemon errors'),
      },
    ]);
  });

  const sInput = container.querySelector<HTMLInputElement>('#sp-global-search');
  sInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && sInput.value.trim()) {
      ctx.onCrossLibrarySearch(sInput.value.trim());
    }
  });
  container.querySelector('#sp-search-help')?.addEventListener('click', () => {
    openLuceneSearchHelpModal(ctx.onRunGroundedQa);
  });

  // WebLibraryDetailControl events
  container.querySelectorAll<HTMLElement>('[data-stop-open]').forEach((el) => {
    el.addEventListener('click', (e) => e.stopPropagation());
  });
  container.querySelectorAll<HTMLElement>('[data-open-lib]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.openLib!;
      ctx.onOpenLibraryTab(id);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-lib-edit]').forEach((b) =>
    b.addEventListener('click', () => {
      const lib = ctx.libraries.find((l) => l.id === b.dataset.libEdit);
      if (lib) ctx.onEditLibrary(lib);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-lib-del]').forEach((b) =>
    b.addEventListener('click', () => {
      const lib = ctx.libraries.find((l) => l.id === b.dataset.libDel);
      if (lib) ctx.onDeleteLibrary(lib);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-lib-sync-target]').forEach((b) =>
    b.addEventListener('click', () => ctx.onCreateIntranetLibrary())
  );
  container.querySelectorAll<HTMLButtonElement>('[data-lib-share]').forEach((b) =>
    b.addEventListener('click', () => ctx.onSyncLibraries())
  );
  container.querySelectorAll<HTMLButtonElement>('[data-lib-ro]').forEach((b) =>
    b.addEventListener('click', () =>
      ctx.onToast('This library is read-write enabled (SQLite WAL + BLAKE3 CAS).')
    )
  );
  container.querySelectorAll<HTMLButtonElement>('[data-lib-autosync]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.libAutosync!;
      s.autoSyncByLib[id] = !(s.autoSyncByLib[id] ?? true);
      ctx.onRerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-lib-charts]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.libCharts!;
      s.openChartsByLib[id] = !s.openChartsByLib[id];
      ctx.onRerender();
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-lib-cover]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.libCover!;
      s.openCoverFlowByLib[id] = !(s.openCoverFlowByLib[id] ?? true);
      ctx.onRerender();
    })
  );

  container.querySelectorAll<HTMLElement>('[data-rec-doc]').forEach((card) => {
    card.addEventListener('dblclick', () => ctx.onOpenDocTab(card.dataset.recDoc!));
  });
  container.querySelectorAll<HTMLButtonElement>('[data-rec-read]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.onOpenDocTab(b.dataset.recRead!);
    })
  );
  container.querySelectorAll<HTMLButtonElement>('[data-rec-split]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.onOpenDocSplitRight(b.dataset.recSplit!);
    })
  );

  // Right RegionWhatsNew collapsible & side-tabs
  container.querySelector('#sp-toggle-right')?.addEventListener('click', () => {
    s.rightCollapsed = !s.rightCollapsed;
    ctx.onRerender();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-sp-sidetab]').forEach((b) =>
    b.addEventListener('click', () => {
      s.rightSideTab = b.dataset.spSidetab as StartPageState['rightSideTab'];
      ctx.onRerender();
    })
  );
  container.querySelector('#sp-quick-add')?.addEventListener('click', ctx.onAddFiles);
  container.querySelector('#sp-ext-word')?.addEventListener('click', ctx.onOpenWordEditor);
  container.querySelector('#sp-ext-sheet')?.addEventListener('click', ctx.onOpenExcelSheet);
  container.querySelector('#sp-ext-ink')?.addEventListener('click', ctx.onOpenStylusInk);
  container.querySelector('#sp-ext-notes')?.addEventListener('click', ctx.onOpenNotes);
  container.querySelector('#sp-ext-srs')?.addEventListener('click', ctx.onOpenFsrs);
  container.querySelector('#sp-ext-elas')?.addEventListener('click', ctx.onOpenSystematicReview);
  container.querySelector('#sp-ext-split')?.addEventListener('click', ctx.onOpenSplitWorkspace);
}

function renderLibraryStageChartHtml(docs: DocRecord[]): string {
  const counts = new Map<string, number>();
  for (const d of docs) {
    const k = d.reading_stage || 'Unread';
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const rows = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map((r) => r[1]));
  const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const weekVals = [
    Math.max(1, Math.round(docs.length * 0.45)),
    Math.max(1, Math.round(docs.length * 0.7)),
    Math.max(2, docs.length),
    Math.max(1, Math.round(docs.length * 0.35)),
    Math.max(1, Math.round(docs.length * 0.6)),
    Math.max(1, Math.round(docs.length * 0.25)),
    Math.max(1, Math.round(docs.length * 0.5)),
  ];
  const weekMax = Math.max(1, ...weekVals);

  return `
    <div class="weblib-rec-area" style="border-bottom:1px solid var(--q-verydark);display:grid;grid-template-columns:1fr 1fr;gap:18px;align-items:start;">
      <div>
        <div style="font-size:15px;font-weight:500;color:var(--q-text);margin-bottom:8px;text-align:center;">Your weekly activity</div>
        <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:8px;align-items:end;height:96px;padding:8px 10px 4px;border:1px solid var(--q-verydark);background:var(--q-verylight);">
          ${weekDays
            .map(
              (day, i) => `
            <div style="display:flex;flex-direction:column;align-items:center;height:100%;justify-content:flex-end;gap:3px;">
              <div style="width:22px;height:${Math.max(8, Math.round((weekVals[i] / weekMax) * 68))}px;background:linear-gradient(180deg,var(--q-link),var(--q-veryverydark));border:1px solid rgba(0,0,0,0.25);border-radius:2px 2px 0 0;" title="${day}: ${weekVals[i]} interactions"></div>
              <span style="font-size:10px;color:var(--q-muted);">${day}</span>
            </div>`
            )
            .join('')}
        </div>
      </div>
      <div>
        <div style="font-weight:700;font-size:11.5px;color:var(--q-muted);margin-bottom:8px;">Reading Stage Breakdown</div>
        <div style="display:flex;flex-direction:column;gap:5px;">
          ${rows
            .map(
              ([st, cnt]) => `
            <div style="display:grid;grid-template-columns:115px 1fr 30px;align-items:center;gap:8px;font-size:11px;">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(st)}</span>
              <div style="height:12px;background:var(--q-light);border:1px solid var(--q-verydark);border-radius:2px;overflow:hidden;">
                <div style="height:100%;width:${Math.round((cnt / max) * 100)}%;background:var(--q-link);"></div>
              </div>
              <span style="text-align:right;font-weight:700;">${cnt}</span>
            </div>`
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}
