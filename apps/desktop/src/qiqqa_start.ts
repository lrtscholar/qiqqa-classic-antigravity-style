// v0.7.0 Modular Research Home Hub (`Home F1`) — 1-for-1 Classic Qiqqa StartPageControl +
// Reorderable/Customizable Research Command Center Cards:
// 1. Inspiring Research & Knowledge Wisdom Banner + Live Focus Sprint / Pomodoro Timer
// 2. Classic Qiqqa WebLibrary Banners + Smart "What Should I Read Next?" Priority Queue
// 3. Research To-Do List & Milestone Tracker (with @citekey paper links, priorities & due dates)
// 4. Research Velocity & Vault Health Dashboard (14-day activity chart + live annotation/word telemetry)
// 5. Live Crossref Top Journals & Field Watch (7 disciplines + 1-click "+ Add to Library" & Open DOI)
// Plus Reshapable / Movable / Floatable Right Sidebar via `mountAdaptiveSidebarStage`.
import type { DocRecord, LibraryRecord } from './bridge';
import { icon } from './icons';
import { type JournalWorkItemDto } from './journal_alerts';
import { homeJournalPreview } from './journal_pool_sync';
import { journalStateForEditing } from './journal_pool_state';
import {
  escapeHtml,
  openLuceneSearchHelpModal,
  openPopupBelowButton,
  renderToolbarButtonHtml,
  type DocExtraUserMeta,
} from './qiqqa_widgets';
import { computeSmartReadingQueue } from './research_power_tools';
import { mountAdaptiveSidebarStage, orderAndFilterSections } from './theme_and_layout';
import { openCustomizeHomeHubModal, renderHomeHubGrid } from './qiqqa_start_hub';
import { loadHomeHubState } from './qiqqa_start_hub_state';

export interface StartPageState {
  rightCollapsed: boolean;
  rightSideTab: 'webcasts' | 'extensions';
  ocrPaused: boolean;
  openChartsByLib: Record<string, boolean>;
  openCoverFlowByLib: Record<string, boolean>;
}

export function createDefaultStartPageState(): StartPageState {
  return {
    rightCollapsed: false,
    rightSideTab: 'webcasts',
    ocrPaused: false,
    openChartsByLib: {},
    openCoverFlowByLib: { default: true },
  };
}

export interface StartPageCtx {
  sState: StartPageState;
  isNovice: boolean;
  /** False until the user has picked Novice or Expert on first run; the toggle then shows no state. */
  experienceModeChosen?: boolean;
  touchMode: boolean;
  libraries: LibraryRecord[];
  activeLibraryId: string;
  docs: DocRecord[];
  dueCardsCount: number;
  unscreenedCount: number;
  getDocExtra?: (d: DocRecord) => DocExtraUserMeta;
  totalWordsWritten?: number;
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
  hiddenLibraries?: string[];
  onRestoreLibraries?: () => void;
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
  onOpenPublisher: () => void;
  onBackupRestore: () => void;
  onOpenAbout: () => void;
  onOpenManualTab?: () => void;

  // Extended Studio & v0.7.0 Power Modules
  onOpenWordEditor: () => void;
  onOpenExcelSheet: () => void;
  onOpenStylusInk: () => void;
  onOpenNotes: () => void;
  onOpenFsrs: () => void;
  onOpenSystematicReview: () => void;
  onOpenSplitWorkspace: () => void;
  onOpenJournalsTab?: () => void;
  onOpenSynthesisMatrix?: () => void;
  onOpenResearchStudio?: () => void;
  onOpenDiscourseLedger?: () => void;
  onOpenBibLinter?: () => void;
  onOpenAppearanceDrawer?: () => void;
  onOpenCommandPalette?: () => void;
  onAddJournalWorkToLibrary?: (work: JournalWorkItemDto) => void;
  onAppendQuoteToNotes?: (quoteText: string, author: string) => void;

  // v1.0.0 Indispensable Research Workbenches & 3D Shelf
  onOpenShelf3dTab?: (sub?: 'shelf3d' | 'topo_islands' | 'citation_galaxy') => void;
  onOpenCpuAiTab?: () => void;
  onOpenKnowledgeSuiteTab?: (sub: 'obsidian' | 'notion' | 'anki') => void;
  onOpenOfficeStatsTab?: (sub: 'writer' | 'calc' | 'slides' | 'prisma_stats') => void;
  onOpenFeatureAtlas?: () => void;
  onOpenQuickCapture?: () => void;
  onMountHome3dShelf?: (hostEl: HTMLElement) => void;

  // Document open
  onOpenDocTab: (docId: string) => void;
  onOpenDocSplitRight: (docId: string) => void;
  onToast: (msg: string) => void;
}

export function renderQiqqaStartPage(container: HTMLElement, ctx: StartPageCtx) {
  const s = ctx.sState;
  const hub = loadHomeHubState();
  const journalState = journalStateForEditing();
  const { unreadCount: unreadJournalCount } = homeJournalPreview(ctx.docs);

  const activeTodoCitekeys = new Set<string>(
    hub.todos
      .filter((t) => !t.done)
      .flatMap((t) => t.linkedCitekeys.map((k) => k.toLowerCase()))
  );
  const smartQueue = computeSmartReadingQueue(ctx.docs, activeTodoCitekeys).slice(0, 6);

  container.innerHTML = `
    <div class="q-home-page">
      <!-- StartPageControl.xaml: Top AugmentedToolBarTray + v1.0.0 Indispensable Research Suites -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({
            id: 'sp-btn-libraries',
            iconName: 'library',
            caption: 'Libraries',
            tooltip: 'Access, create, sync, or bundle your libraries.',
            hasDropdown: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-research',
            iconName: 'expedition',
            caption: 'Research Studio',
            tooltip: 'Research Studio — projects, papers, charts, evidence, ideas, writing and focus.',
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-shelf3d',
            iconName: 'book',
            caption: '3D Shelf',
            tooltip: 'Classic Qiqqa 3D Paper Shelf, Cover-Flow, Tabletop Stacks & Litmaps/VOSviewer Citation Galaxy!',
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-cpu-ai',
            iconName: 'sparkles',
            caption: 'CPU AI',
            tooltip: 'Search your PDFs by keywords and word overlap on your own computer, ask questions answered from your papers, and run heuristic writing checks.',
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-suites',
            iconName: 'notes',
            caption: 'Suites',
            tooltip: 'Open Obsidian Vault & Canvas, Notion Relational Databases, Anki FSRS-6 Studio, LibreOffice Writer/Calc/Slides & PRISMA Meta-Analysis!',
            hasDropdown: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-journals',
            iconName: 'journal',
            caption: unreadJournalCount > 0 ? `ABDC (${unreadJournalCount})` : 'ABDC Pool',
            tooltip: 'Downloaded ABDC (A* & A) + Nature & Science Local Article Pool with <1ms instant filtering!',
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-matrix',
            iconName: 'matrix',
            caption: 'Synthesis',
            tooltip: 'Open Literature Synthesis & Comparison Matrix Builder (export to Excel, Word, Markdown, LaTeX, Typst).',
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
          ${renderToolbarButtonHtml({
            id: 'sp-btn-tools',
            iconName: 'settings',
            caption: 'Tools',
            tooltip: 'All 300+ Qiqqa & Studio Power Tools, Discourse Ledger, BibTeX Linter, Configuration, and Backup.',
            hasDropdown: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-themes',
            iconName: 'palette',
            caption: 'Themes',
            tooltip: '24 Looseleaf Matching Color Combinations + 16 Classic Themes, Paper Rule, Pen Weight, UI Scale & Sidebars!',
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-expert',
            iconName: 'wizard',
            caption: 'Expert mode',
            tooltip:
              ctx.experienceModeChosen === false
                ? 'Expert mode shows every Library and Reader button. Choose Novice or Expert in the welcome banner.'
                : ctx.isNovice
                  ? 'Expert mode is off: advanced buttons are hidden. Click to show all tools.'
                  : 'Expert mode is on: all tools are shown. Click to switch to Novice mode.',
            checked: ctx.experienceModeChosen !== false && !ctx.isNovice,
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-help',
            iconName: 'help',
            caption: 'Help',
            tooltip: 'Access 300+ Feature Atlas, Qiqqa Manual, Customize Home Hub Cards, and About.',
            hasDropdown: true,
          })}
        </div>

        <div class="aug-toolbar-right">
          <button class="aug-small-btn primary" id="sp-btn-feature-atlas" title="Browse &amp; 1-click launch all 300+ research features" style="padding:3px 8px;">
            ${icon('expedition', 14)} Feature guide
          </button>
          <button class="aug-small-btn" id="sp-btn-quick-note" title="Open Global Quick-Capture Scratchpad (Alt+N)" style="padding:3px 8px;">
            ${icon('notes', 14)} Scratchpad
          </button>
          <button class="aug-small-btn" id="sp-btn-customize-hub" title="Show/hide, resize, or reorder Home Hub Dashboard Cards" style="padding:3px 8px;">
            ${icon('settings', 14)} Customize Home
          </button>
          <div class="aug-search-border">
            ${icon('search', 14)}
            <input
              id="sp-global-search"
              class="aug-search-input"
              placeholder="Search this library" aria-label="Search this library"
              title="Press Enter to search this library. Ctrl+K opens the command finder."
            />
            <button aria-label="Show Search Syntax &amp; Grounded Q&amp;A Help" class="aug-small-btn" id="sp-search-help" title="Show Search Syntax &amp; Grounded Q&amp;A Help" style="padding:1px 5px;">?</button>
          </div>
        </div>
      </div>

      <!-- Adaptive Reshapable / Movable Stage Root -->
      <div id="sp-adaptive-stage"></div>
    </div>
  `;

  const stageEl = container.querySelector<HTMLElement>('#sp-adaptive-stage')!;
  mountAdaptiveSidebarStage(stageEl, {
    viewKind: 'start',
    onLayoutMutated: ctx.onRerender,
    mountCenter: (centerHost) => {
      renderHomeHubGrid(centerHost, ctx, s, hub, journalState, smartQueue);
    },
    sidebars: [
      {
        id: 'start_right',
        toggleBtnId: 'sp-toggle-right',
        availableSections: [
          { id: 'webcasts', label: 'Quick-Start & Shortcuts' },
          { id: 'extensions', label: 'Studio & Research Power Tools' },
        ],
        mountContent: (bodyHost, sbCfg) => {
          const orderedTabs = orderAndFilterSections(
            [
              { id: 'webcasts' as const, label: 'Tutorials & Shortcuts' },
              { id: 'extensions' as const, label: 'Studio Power Tools' },
            ],
            sbCfg
          );
          if (!orderedTabs.some((t) => t.id === s.rightSideTab)) {
            s.rightSideTab = orderedTabs[0].id;
          }
          const stripOnLeft = sbCfg.dock === 'left';
          const stripHtml = `
            <div class="side-tab-strip" style="${
              stripOnLeft
                ? 'border-right:1px solid var(--q-veryverydark);border-left:none;'
                : 'border-right:none;border-left:1px solid var(--q-veryverydark);'
            }">
              ${orderedTabs
                .map(
                  (t) =>
                    `<button class="side-tab-btn ${s.rightSideTab === t.id ? 'active' : ''}" data-sp-sidetab="${t.id}">${escapeHtml(t.label)}</button>`
                )
                .join('')}
            </div>`;
          const contentHtml = `
            <div class="side-tab-body q-home-side" style="padding:10px;overflow-y:auto;">
              ${
                s.rightSideTab === 'webcasts'
                  ? `
                <div style="font-weight:700;font-size:12.5px;margin-bottom:8px;color:var(--q-link);">Quick start</div>
                <div class="q-home-tips" style="display:flex;flex-direction:column;gap:7px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.45;">
                  <div style="padding:7px;border:1px solid var(--q-verydark);background:var(--q-verylight);border-radius:4px;">
                    <strong>1. Find any tool or paper (<code>Ctrl+K</code>)</strong><br/>
                    Open <strong>Feature guide</strong> to browse tools, or type <code>@</code> in Command Finder to look for a paper.
                  </div>
                  <div style="padding:7px;border:1px solid var(--q-verydark);background:var(--q-verylight);border-radius:4px;">
                    <strong>2. Capture a thought (<code>Alt+N</code>)</strong><br/>
                    Save a thought in Scratchpad while you read, then send it to Notes.
                  </div>
                  <div style="padding:7px;border:1px solid var(--q-verydark);background:var(--q-verylight);border-radius:4px;">
                    <strong>3. Read and write together</strong><br/>
                    Open a paper in a split pane to keep it beside your draft.
                  </div>
                  <button class="aug-small-btn primary" id="sp-quick-add" style="width:100%;margin-top:2px;">${icon('plus', 14)} Add PDF or EPUB files</button>
                  <button class="aug-small-btn" id="sp-quick-atlas" style="width:100%;">${icon('expedition', 14)} Browse the feature guide</button>
                  <button class="aug-small-btn" id="sp-quick-cmd" style="width:100%;">${icon('command', 14)} Open Command Finder</button>
                </div>`
                  : `
                <div style="font-weight:700;font-size:12.5px;margin-bottom:6px;color:var(--q-link);">Studio tools</div>
                <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);margin-bottom:8px;">Open a tool in its own tab or use it side by side.</div>
                <div class="q-home-launchers" style="display:flex;flex-direction:column;gap:5px;">
                  <button class="aug-small-btn primary" id="sp-ext-shelf3d" style="justify-content:flex-start;">${icon('book', 14)} 3D Paper Shelf &amp; Citation Galaxy</button>
                  <button class="aug-small-btn" id="sp-ext-cpu-ai" style="justify-content:flex-start;">${icon('sparkles', 14)} Local CPU Semantic AI &amp; Copilot</button>
                  <button class="aug-small-btn" id="sp-ext-obsidian" style="justify-content:flex-start;">${icon('notes', 14)} Obsidian Vault, Dataview &amp; Canvas</button>
                  <button class="aug-small-btn" id="sp-ext-notion" style="justify-content:flex-start;">${icon('matrix', 14)} Notion Relational Research Databases</button>
                  <button class="aug-small-btn" id="sp-ext-anki" style="justify-content:flex-start;">${icon('cards', 14)} Anki &amp; FSRS-6 Studio</button>
                  <button class="aug-small-btn" id="sp-ext-writer-pro" style="justify-content:flex-start;">${icon('word', 14)} LibreOffice Writer / Calc / Slides</button>
                  <button class="aug-small-btn" id="sp-ext-prisma" style="justify-content:flex-start;">${icon('review', 14)} PRISMA 2020, Meta-Analysis &amp; StatCheck</button>
                  <button class="aug-small-btn" id="sp-ext-journals" style="justify-content:flex-start;">${icon('journal', 14)} ABDC A*/A + Nature/Sci Pool (${journalState.localPool.length})</button>
                  <button class="aug-small-btn" id="sp-ext-matrix" style="justify-content:flex-start;">${icon('matrix', 14)} Literature Synthesis Matrix</button>
                  <button class="aug-small-btn" id="sp-ext-discourse" style="justify-content:flex-start;">${icon('discourse', 14)} Discourse QCE &amp; CiTO Ledger</button>
                  <button class="aug-small-btn" id="sp-ext-linter" style="justify-content:flex-start;">${icon('lint', 14)} BibTeX Integrity Linter</button>
                  <button class="aug-small-btn" id="sp-ext-word" style="justify-content:flex-start;">${icon('word', 14)} Classic Word (.docx) Editor</button>
                  <button class="aug-small-btn" id="sp-ext-sheet" style="justify-content:flex-start;">${icon('sheet', 14)} Excel (.xlsx) IronCalc Matrix</button>
                  <button class="aug-small-btn" id="sp-ext-ink" style="justify-content:flex-start;">${icon('ink', 14)} Stylus Ink Digital Paper</button>
                  <button class="aug-small-btn" id="sp-ext-split" style="justify-content:flex-start;">${icon('split', 14)} 4-Pane Split Workspace</button>
                </div>`
              }
            </div>`;
          bodyHost.innerHTML = `
            <div class="side-tabbed-layout" style="border:none;">
              ${stripOnLeft ? stripHtml + contentHtml : contentHtml + stripHtml}
            </div>`;

          bodyHost.querySelectorAll<HTMLButtonElement>('[data-sp-sidetab]').forEach((b) =>
            b.addEventListener('click', () => {
              s.rightSideTab = b.dataset.spSidetab as StartPageState['rightSideTab'];
              ctx.onRerender();
            })
          );
          bodyHost.querySelector('#sp-quick-add')?.addEventListener('click', ctx.onAddFiles);
          bodyHost.querySelector('#sp-quick-atlas')?.addEventListener('click', () => ctx.onOpenFeatureAtlas?.());
          bodyHost.querySelector('#sp-quick-cmd')?.addEventListener('click', () => ctx.onOpenCommandPalette?.());
          bodyHost.querySelector('#sp-ext-shelf3d')?.addEventListener('click', () => ctx.onOpenShelf3dTab?.('shelf3d'));
          bodyHost.querySelector('#sp-ext-cpu-ai')?.addEventListener('click', () => ctx.onOpenCpuAiTab?.());
          bodyHost.querySelector('#sp-ext-obsidian')?.addEventListener('click', () => ctx.onOpenKnowledgeSuiteTab?.('obsidian'));
          bodyHost.querySelector('#sp-ext-notion')?.addEventListener('click', () => ctx.onOpenKnowledgeSuiteTab?.('notion'));
          bodyHost.querySelector('#sp-ext-anki')?.addEventListener('click', () => ctx.onOpenKnowledgeSuiteTab?.('anki'));
          bodyHost.querySelector('#sp-ext-writer-pro')?.addEventListener('click', () => ctx.onOpenOfficeStatsTab?.('writer'));
          bodyHost.querySelector('#sp-ext-prisma')?.addEventListener('click', () => ctx.onOpenOfficeStatsTab?.('prisma_stats'));
          bodyHost.querySelector('#sp-ext-journals')?.addEventListener('click', () => ctx.onOpenJournalsTab?.());
          bodyHost.querySelector('#sp-ext-matrix')?.addEventListener('click', () => ctx.onOpenSynthesisMatrix?.());
          bodyHost.querySelector('#sp-ext-discourse')?.addEventListener('click', () => ctx.onOpenDiscourseLedger?.());
          bodyHost.querySelector('#sp-ext-linter')?.addEventListener('click', () => ctx.onOpenBibLinter?.());
          bodyHost.querySelector('#sp-ext-word')?.addEventListener('click', ctx.onOpenWordEditor);
          bodyHost.querySelector('#sp-ext-sheet')?.addEventListener('click', ctx.onOpenExcelSheet);
          bodyHost.querySelector('#sp-ext-ink')?.addEventListener('click', ctx.onOpenStylusInk);
          bodyHost.querySelector('#sp-ext-split')?.addEventListener('click', ctx.onOpenSplitWorkspace);
        },
      },
    ],
  });

  // Top Toolbar Bindings
  const btnLib = container.querySelector<HTMLElement>('#sp-btn-libraries');
  btnLib?.addEventListener('click', () => {
    openPopupBelowButton(btnLib, [
      {
        label: 'Open Active Library',
        iconName: 'library',
        onClick: () => ctx.onOpenLibraryTab(ctx.activeLibraryId),
      },
      { label: 'Sync Libraries', iconName: 'sync', onClick: ctx.onSyncLibraries },
      ...(ctx.hiddenLibraries?.length ? [{
        label: `Show hidden libraries (${ctx.hiddenLibraries.length})`,
        iconName: 'library' as const,
        onClick: () => ctx.onRestoreLibraries?.(),
      }] : []),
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

  container.querySelector('#sp-btn-research')?.addEventListener('click', () => ctx.onOpenResearchStudio?.());
  container.querySelector('#sp-btn-shelf3d')?.addEventListener('click', () => ctx.onOpenShelf3dTab?.('shelf3d'));
  container.querySelector('#sp-btn-cpu-ai')?.addEventListener('click', () => ctx.onOpenCpuAiTab?.());

  const btnSuites = container.querySelector<HTMLElement>('#sp-btn-suites');
  btnSuites?.addEventListener('click', () => {
    openPopupBelowButton(btnSuites, [
      { kind: 'header', label: 'Open-Source Knowledge, Recall & Office Suites' },
      {
        label: 'Obsidian Vault, Zettelkasten, Dataview & JSONCanvas',
        iconName: 'notes',
        onClick: () => ctx.onOpenKnowledgeSuiteTab?.('obsidian'),
      },
      {
        label: 'Notion Relational Research Databases (Table / Kanban / Gantt / Calendar)',
        iconName: 'matrix',
        onClick: () => ctx.onOpenKnowledgeSuiteTab?.('notion'),
      },
      {
        label: `Anki & FSRS-6 Mastery Studio (Cloze + Image Occlusion)`,
        iconName: 'cards',
        onClick: () => ctx.onOpenKnowledgeSuiteTab?.('anki'),
      },
      { kind: 'separator' },
      {
        label: 'LibreOffice Academic Writer Pro (Track Changes + Journal Templates + .odt/.docx)',
        iconName: 'word',
        onClick: () => ctx.onOpenOfficeStatsTab?.('writer'),
      },
      {
        label: 'LibreOffice Calc Statistical Sheet (OLS Regression + Pivot + Heatmaps)',
        iconName: 'sheet',
        onClick: () => ctx.onOpenOfficeStatsTab?.('calc'),
      },
      {
        label: 'Academic Slide Deck & Conference Poster Builder',
        iconName: 'report',
        onClick: () => ctx.onOpenOfficeStatsTab?.('slides'),
      },
      {
        label: 'PRISMA 2020 Flow, Random-Effects Forest/Funnel Meta-Analysis & StatCheck',
        iconName: 'review',
        onClick: () => ctx.onOpenOfficeStatsTab?.('prisma_stats'),
      },
      { kind: 'separator' },
      {
        label: '3D Paper Shelf, Topographic Islands & Litmaps/VOSviewer Citation Galaxy',
        iconName: 'book',
        onClick: () => ctx.onOpenShelf3dTab?.('citation_galaxy'),
      },
      {
        label: 'Local CPU Semantic Search & Copilot',
        iconName: 'sparkles',
        onClick: () => ctx.onOpenCpuAiTab?.(),
      },
    ]);
  });

  container.querySelector('#sp-btn-incite')?.addEventListener('click', ctx.onOpenInCite);
  container.querySelector('#sp-btn-journals')?.addEventListener('click', () => ctx.onOpenJournalsTab?.());
  container.querySelector('#sp-btn-matrix')?.addEventListener('click', () => ctx.onOpenSynthesisMatrix?.());
  container.querySelector('#sp-btn-expedition')?.addEventListener('click', ctx.onOpenExpedition);
  container.querySelector('#sp-btn-themes')?.addEventListener('click', () => ctx.onOpenAppearanceDrawer?.());
  container.querySelector('#sp-btn-expert')?.addEventListener('click', ctx.onToggleNovice);
  container.querySelector('#sp-btn-feature-atlas')?.addEventListener('click', () => ctx.onOpenFeatureAtlas?.());
  container.querySelector('#sp-btn-quick-note')?.addEventListener('click', () => ctx.onOpenQuickCapture?.());

  const btnTools = container.querySelector<HTMLElement>('#sp-btn-tools');
  btnTools?.addEventListener('click', () => {
    openPopupBelowButton(btnTools, [
      { kind: 'header', label: 'Feature guide' },
      {
        label: 'Feature guide and launcher',
        iconName: 'sparkles',
        onClick: () => ctx.onOpenFeatureAtlas?.(),
      },
      {
        label: 'Command, Option & Paper Finder',
        iconName: 'search',
        shortcut: 'Ctrl+K',
        onClick: () => ctx.onOpenCommandPalette?.(),
      },
      {
        label: 'Global Quick-Capture Research Scratchpad',
        iconName: 'notes',
        shortcut: 'Alt+N',
        onClick: () => ctx.onOpenQuickCapture?.(),
      },
      {
        label: '3D Paper Shelf & Litmaps/VOSviewer Citation Mapping Galaxy',
        iconName: 'book',
        onClick: () => ctx.onOpenShelf3dTab?.('shelf3d'),
      },
      {
        label: 'Local CPU Semantic Search & Research Copilot',
        iconName: 'sparkles',
        onClick: () => ctx.onOpenCpuAiTab?.(),
      },
      {
        label: `ABDC (A* & A) + Nature & Science Local Pool (${journalState.localPool.length} downloaded)`,
        iconName: 'journal',
        onClick: () => ctx.onOpenJournalsTab?.(),
      },
      {
        label: 'Literature Synthesis & Comparison Matrix',
        iconName: 'matrix',
        onClick: () => ctx.onOpenSynthesisMatrix?.(),
      },
      {
        label: 'Discourse QCE & CiTO Citation-Intent Ledger',
        iconName: 'discourse',
        onClick: () => ctx.onOpenDiscourseLedger?.(),
      },
      {
        label: 'BibTeX Integrity & Consistency Linter',
        iconName: 'lint',
        onClick: () => ctx.onOpenBibLinter?.(),
      },
      {
        label: '24 Looseleaf Palettes + Fonts, Paper Rule & Sidebars Drawer',
        iconName: 'palette',
        onClick: () => ctx.onOpenAppearanceDrawer?.(),
      },
      { kind: 'separator' },
      { kind: 'header', label: 'Classic Qiqqa & Studio Modules' },
      { label: 'Qiqqa Brainstorm Mind-Map', iconName: 'brainstorm', onClick: ctx.onOpenBrainstorm },
      { label: 'Scholarly Web Browser', iconName: 'globe', onClick: ctx.onOpenWebBrowser },
      { label: 'Word (.docx) Editor', iconName: 'word', onClick: ctx.onOpenWordEditor },
      { label: 'Excel (.xlsx) IronCalc Matrix', iconName: 'sheet', onClick: ctx.onOpenExcelSheet },
      { label: 'Stylus Ink Paper & Search', iconName: 'ink', onClick: ctx.onOpenStylusInk },
      { label: 'Multi-Pane Split Workspace (2×2)', iconName: 'split', onClick: ctx.onOpenSplitWorkspace },
      { kind: 'separator' },
      {
        label: 'Write and publish · Typst, PDF and DOCX',
        iconName: 'pdf',
        onClick: ctx.onOpenPublisher,
      },
      {
        label: s.ocrPaused ? 'Resume OCR (currently paused)' : 'Pause/resume OCR',
        iconName: 'search',
        checked: s.ocrPaused,
        onClick: () => {
          s.ocrPaused = !s.ocrPaused;
          ctx.onToast(s.ocrPaused ? 'Background OCR paused' : 'Background OCR enabled');
          ctx.onRerender();
        },
      },
      { label: 'Backup/Restore', iconName: 'export', onClick: ctx.onBackupRestore },
      {
        label: 'Qiqqa Configuration (All 10 Tabs)',
        iconName: 'settings',
        shortcut: 'Shift+F1',
        onClick: ctx.onOpenConfig,
      },
      {
        label: 'Touch & Stylus Ergonomic Mode',
        iconName: 'touch',
        checked: ctx.touchMode,
        onClick: ctx.onToggleTouchMode,
      },
    ]);
  });

  const btnHelp = container.querySelector<HTMLElement>('#sp-btn-help');
  btnHelp?.addEventListener('click', () => {
    openPopupBelowButton(btnHelp, [
      {
        label: 'Feature guide',
        iconName: 'sparkles',
        onClick: () => ctx.onOpenFeatureAtlas?.(),
      },
      {
        label: 'The Qiqqa & Studio Manual (Offline)',
        iconName: 'book',
        onClick: () => {
          if (ctx.onOpenManualTab) ctx.onOpenManualTab();
        },
      },
      {
        label: 'Command & Option Finder',
        iconName: 'search',
        shortcut: 'Ctrl+K',
        onClick: () => ctx.onOpenCommandPalette?.(),
      },
      {
        label: 'Customize Home Hub Dashboard Cards...',
        iconName: 'settings',
        onClick: () => openCustomizeHomeHubModal(hub, ctx.onRerender),
      },
      { label: 'Online Scholarly Search', iconName: 'globe', onClick: ctx.onOpenWebBrowser },
      { label: 'About Qiqqa (Folio Rust Edition v2.1.0)', iconName: 'help', onClick: ctx.onOpenAbout },
    ]);
  });

  container.querySelector('#sp-btn-customize-hub')?.addEventListener('click', () => {
    openCustomizeHomeHubModal(hub, ctx.onRerender);
  });

  const sInput = container.querySelector<HTMLInputElement>('#sp-global-search');
  sInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && sInput.value.trim()) {
      ctx.onCrossLibrarySearch(sInput.value.trim());
    }
  });
  container.querySelector('#sp-search-help')?.addEventListener('click', () => {
    openLuceneSearchHelpModal(ctx.onRunGroundedQa);
  });
}

export * from './qiqqa_start_hub_state';
export * from './qiqqa_start_hub';
export * from './qiqqa_start_format';
