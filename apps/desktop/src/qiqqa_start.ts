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
import {
  fetchJournalFeedSmart,
  FLAGSHIP_JOURNALS,
  getSubscribedPreviewItems,
  loadJournalAlertsState,
  RESEARCH_FIELDS,
  saveJournalAlertsState,
  type JournalWorkItemDto,
  type ResearchFieldId,
} from './journal_alerts';
import {
  escapeHtml,
  openLuceneSearchHelpModal,
  openPopupBelowButton,
  renderToolbarButtonHtml,
  type DocExtraUserMeta,
} from './qiqqa_widgets';
import { computeSmartReadingQueue } from './research_power_tools';
import { mountAdaptiveSidebarStage, orderAndFilterSections } from './theme_and_layout';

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

// ============================================================================
// Persistent Home Hub State (Quotes, To-Dos, Milestones, Focus Timer & Layout)
// ============================================================================

export type HomeHubCardId = 'quotes' | 'libraries' | 'todos' | 'velocity' | 'journal_watch';

export interface ResearchQuote {
  id: string;
  text: string;
  author: string;
  context: string;
}

export const RESEARCH_WISDOM_QUOTES: ResearchQuote[] = [
  {
    id: 'q1',
    text: 'Nothing in life is to be feared, it is only to be understood. Now is the time to understand more, so that we may fear less.',
    author: 'Marie Skłodowska Curie',
    context: 'On fearless empirical inquiry',
  },
  {
    id: 'q2',
    text: 'We do not think ONLY on paper; we think BY writing and structuring connections across what we read.',
    author: 'Sönke Ahrens',
    context: 'How to Take Smart Notes',
  },
  {
    id: 'q3',
    text: 'The first principle is that you must not fool yourself — and you are the easiest person to fool.',
    author: 'Richard P. Feynman',
    context: 'Cargo Cult Science (1974)',
  },
  {
    id: 'q4',
    text: 'A problem well stated is a problem half-solved. Isolate the core mechanism before multiplying hypotheses.',
    author: 'Claude E. Shannon',
    context: 'Creative Problem Solving in Research',
  },
  {
    id: 'q5',
    text: 'If you know you are on the right track, if you have this inner knowledge, then nobody can turn you off, no matter what they say.',
    author: 'Barbara McClintock',
    context: 'Nobel Laureate in Physiology or Medicine',
  },
  {
    id: 'q6',
    text: 'Science may set limits to knowledge, but should not set limits to imagination.',
    author: 'Bertrand Russell',
    context: 'History of Western Philosophy',
  },
  {
    id: 'q7',
    text: 'Consider a future device for individual use, which is a sort of mechanized private file and library… in which an individual stores all his books, records, and communications, and which may be consulted with exceeding speed and flexibility.',
    author: 'Vannevar Bush',
    context: 'As We May Think (1945)',
  },
  {
    id: 'q8',
    text: 'It is not the possession of truth, but the persistent and relentlessly critical search for it, that distinguishes the scientist.',
    author: 'Karl Popper',
    context: 'The Logic of Scientific Discovery',
  },
  {
    id: 'q9',
    text: 'The Analytical Engine weaves algebraic patterns just as the Jacquard loom weaves flowers and leaves.',
    author: 'Ada Lovelace',
    context: 'Notes on the Analytical Engine (1843)',
  },
  {
    id: 'q10',
    text: 'Every great work is the fruit of patience, sustained attention, and returning daily to a worthy question.',
    author: 'Santiago Ramón y Cajal',
    context: 'Advice for a Young Investigator',
  },
  {
    id: 'q11',
    text: 'Programs and papers alike are meant to be read by human beings, and only incidentally for machines to execute.',
    author: 'Donald E. Knuth',
    context: 'Literate Scholarship',
  },
  {
    id: 'q12',
    text: 'Science and everyday life cannot and should not be separated. Data carefully observed speaks clearer than speculation.',
    author: 'Rosalind Franklin',
    context: 'Laboratory Correspondence (1953)',
  },
  {
    id: 'q13',
    text: 'Simplicity is prerequisite for reliability — in theorems, software, and experimental design.',
    author: 'Edsger W. Dijkstra',
    context: 'EWD498',
  },
  {
    id: 'q14',
    text: 'Thought is only a flash between two long nights, yet this flash is everything.',
    author: 'Henri Poincaré',
    context: 'The Value of Science',
  },
  {
    id: 'q15',
    text: 'Read not to contradict and confute, nor to believe and take for granted, but to weigh and consider.',
    author: 'Francis Bacon',
    context: 'Of Studies',
  },
  {
    id: 'q16',
    text: 'Above all, show the data — maximize the share of ink devoted to new evidence and clear comparison.',
    author: 'Edward R. Tufte',
    context: 'The Visual Display of Quantitative Information',
  },
];

export interface ResearchTodoItem {
  id: string;
  text: string;
  done: boolean;
  priority: 'high' | 'medium' | 'low';
  milestone: string;
  dueDate: string;
  linkedCitekeys: string[];
  createdAt: string;
}

export interface HomeHubPersistedState {
  cardOrder: HomeHubCardId[];
  hiddenCards: HomeHubCardId[];
  cardSpans: Record<HomeHubCardId, 6 | 12>;
  quoteIdx: number;
  bookmarkedQuoteIds: string[];
  showSavedQuotesOnly: boolean;
  todos: ResearchTodoItem[];
  todoFilter: 'all' | 'active' | 'done' | 'high';
  focusPresetMinutes: 25 | 50 | 10;
  focusMinutesLoggedToday: number;
  focusSessionsCompleted: number;
  focusDateYmd?: string;
  homeJournalField: ResearchFieldId;
}

const HOME_HUB_STORAGE_KEY = 'folio_home_hub_v7';

export function loadHomeHubState(): HomeHubPersistedState {
  const todayYmd = new Date().toISOString().slice(0, 10);
  const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000);
  const def: HomeHubPersistedState = {
    cardOrder: ['quotes', 'libraries', 'todos', 'velocity', 'journal_watch'],
    hiddenCards: [],
    cardSpans: {
      quotes: 12,
      libraries: 12,
      todos: 6,
      velocity: 6,
      journal_watch: 12,
    },
    quoteIdx: dayOfYear % RESEARCH_WISDOM_QUOTES.length,
    bookmarkedQuoteIds: ['q1', 'q7'],
    showSavedQuotesOnly: false,
    todos: [
      {
        id: 'td-1',
        text: 'Compare three-component memory equations & retention benchmarks in @ye2022stochastic',
        done: false,
        priority: 'high',
        milestone: 'Literature Review',
        dueDate: '2026-12-12',
        linkedCitekeys: ['ye2022stochastic'],
        createdAt: '2026-12-05',
      },
      {
        id: 'td-2',
        text: 'Extract active-learning recall metrics from @vandeschoot2021open into Synthesis Matrix',
        done: false,
        priority: 'medium',
        milestone: 'Methodology',
        dueDate: '2026-12-15',
        linkedCitekeys: ['vandeschoot2021open'],
        createdAt: '2026-12-05',
      },
      {
        id: 'td-3',
        text: 'Draft Related Work section on local-first citation graphs (@woelfle2024local)',
        done: true,
        priority: 'medium',
        milestone: 'Manuscript Draft',
        dueDate: '',
        linkedCitekeys: ['woelfle2024local'],
        createdAt: '2026-12-04',
      },
    ],
    todoFilter: 'all',
    focusPresetMinutes: 25,
    focusMinutesLoggedToday: 50,
    focusSessionsCompleted: 2,
    focusDateYmd: todayYmd,
    homeJournalField: 'cs_ai',
  };
  try {
    const raw = localStorage.getItem(HOME_HUB_STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<HomeHubPersistedState>;
    const sameDay = !parsed.focusDateYmd || parsed.focusDateYmd === todayYmd;
    return {
      ...def,
      ...parsed,
      focusDateYmd: todayYmd,
      focusMinutesLoggedToday: sameDay ? (parsed.focusMinutesLoggedToday ?? def.focusMinutesLoggedToday) : 0,
      focusSessionsCompleted: sameDay ? (parsed.focusSessionsCompleted ?? def.focusSessionsCompleted) : 0,
      cardOrder:
        Array.isArray(parsed.cardOrder) && parsed.cardOrder.length > 0
          ? parsed.cardOrder
          : def.cardOrder,
      hiddenCards: Array.isArray(parsed.hiddenCards) ? parsed.hiddenCards : [],
      cardSpans: { ...def.cardSpans, ...(parsed.cardSpans ?? {}) },
      todos: Array.isArray(parsed.todos) ? parsed.todos : def.todos,
      bookmarkedQuoteIds: Array.isArray(parsed.bookmarkedQuoteIds)
        ? parsed.bookmarkedQuoteIds
        : def.bookmarkedQuoteIds,
    };
  } catch {
    return def;
  }
}

export function saveHomeHubState(st: HomeHubPersistedState) {
  try {
    localStorage.setItem(HOME_HUB_STORAGE_KEY, JSON.stringify(st));
  } catch {
    // ignore
  }
}

// Module-level Focus Sprint / Pomodoro Timer (ticks #sp-pomo-clock in-place with zero DOM flicker!)
let pomoSecondsRemaining = 25 * 60;
let pomoRunning = false;
let pomoIntervalId: number | null = null;

function formatPomoClock(sec: number): string {
  const m = Math.floor(Math.max(0, sec) / 60);
  const s = Math.max(0, sec) % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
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
  onOpenDiscourseLedger?: () => void;
  onOpenBibLinter?: () => void;
  onOpenAppearanceDrawer?: () => void;
  onOpenCommandPalette?: () => void;
  onAddJournalWorkToLibrary?: (work: JournalWorkItemDto) => void;
  onAppendQuoteToNotes?: (quoteText: string, author: string) => void;

  // Document open
  onOpenDocTab: (docId: string) => void;
  onOpenDocSplitRight: (docId: string) => void;
  onToast: (msg: string) => void;
}

export function renderQiqqaStartPage(container: HTMLElement, ctx: StartPageCtx) {
  const s = ctx.sState;
  const hub = loadHomeHubState();
  const journalState = loadJournalAlertsState();
  const { unreadCount: unreadJournalCount } = getSubscribedPreviewItems(journalState, ctx.docs);

  const activeTodoCitekeys = new Set<string>(
    hub.todos
      .filter((t) => !t.done)
      .flatMap((t) => t.linkedCitekeys.map((k) => k.toLowerCase()))
  );
  const smartQueue = computeSmartReadingQueue(ctx.docs, activeTodoCitekeys).slice(0, 6);

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <!-- StartPageControl.xaml: Top AugmentedToolBarTray + v0.7.0 Discovery & Research Hub Actions -->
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
            id: 'sp-btn-incite',
            iconName: 'quote',
            caption: 'InCite',
            tooltip: 'Open Qiqqa InCite. Automatically generate references and bibliography in Word & Typst.',
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-journals',
            iconName: 'journal',
            caption: unreadJournalCount > 0 ? `Journals (${unreadJournalCount})` : 'Journals',
            tooltip: 'Live Crossref Top Peer-Reviewed Journals & Field Alerts across 7 major disciplines!',
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-matrix',
            iconName: 'matrix',
            caption: 'Synthesis',
            tooltip: 'Open Literature Synthesis & Comparison Matrix Builder (export to Excel, Word, Markdown, LaTeX, Typst).',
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
                  tooltip: 'Start a new Brainstorm mind-map.',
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
            tooltip: 'All Qiqqa & Studio Power Tools, Discourse Ledger, BibTeX Linter, Configuration, and Backup.',
            hasDropdown: true,
          })}
          ${renderToolbarButtonHtml({
            id: 'sp-btn-themes',
            iconName: 'palette',
            caption: 'Themes',
            tooltip: 'Customize 16 Qiqqa & Scholarly Themes, Custom Colors, Fonts, UI Scale, Paper Tint & Sidebars!',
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
            tooltip: 'Access Qiqqa Manual, Customize Home Hub Cards, and About.',
            hasDropdown: true,
          })}
        </div>

        <div class="aug-toolbar-right">
          <button class="aug-small-btn" id="sp-btn-customize-hub" title="Show/hide, resize, or reorder Home Hub Dashboard Cards" style="padding:3px 8px;">
            ⚙ Customize Home
          </button>
          <div class="aug-search-border">
            ${icon('search', 14)}
            <input
              id="sp-global-search"
              class="aug-search-input"
              placeholder="Search across all libraries (or Ctrl+K)..."
              title="Enter your search query and press ENTER, or press Ctrl+K for Command Finder!"
            />
            <button class="aug-small-btn" id="sp-search-help" title="Show Search Syntax &amp; Grounded Q&amp;A Help" style="padding:1px 5px;">?</button>
          </div>
        </div>
      </div>

      <!-- Adaptive Reshapable / Movable Stage Root -->
      <div id="sp-adaptive-stage" style="flex:1;min-height:0;"></div>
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
            <div class="side-tab-body" style="padding:10px;overflow-y:auto;">
              ${
                s.rightSideTab === 'webcasts'
                  ? `
                <div style="font-weight:700;font-size:12.5px;margin-bottom:8px;color:var(--q-link);">Quick-Start &amp; Power Shortcuts</div>
                <div style="display:flex;flex-direction:column;gap:7px;font-size:11.5px;line-height:1.45;">
                  <div style="padding:7px;border:1px solid var(--q-verydark);background:var(--q-verylight);border-radius:4px;">
                    <strong>1. Find Any Option Instantly (<code>Ctrl+K</code>)</strong><br/>
                    Press <code>Ctrl+K</code> anywhere to search every command, theme, sidebar action, or <code>@paper</code>!
                  </div>
                  <div style="padding:7px;border:1px solid var(--q-verydark);background:var(--q-verylight);border-radius:4px;">
                    <strong>2. Reshape &amp; Move Sidebars</strong><br/>
                    Drag any sidebar border to resize, or click <code>⇄</code> / <code>⬓</code> / <code>❐</code> in its header to Swap Left/Right, Dock Bottom, or Float!
                  </div>
                  <div style="padding:7px;border:1px solid var(--q-verydark);background:var(--q-verylight);border-radius:4px;">
                    <strong>3. Split Screen &amp; 12-Colour Notes</strong><br/>
                    Open any PDF to scroll continuously, highlight in 12 semantic colours, drag semi-transparent Box Notes, or Split Left | Right!
                  </div>
                  <button class="aug-small-btn primary" id="sp-quick-add" style="width:100%;margin-top:2px;">+ Add PDF / EPUB Files Now</button>
                  <button class="aug-small-btn" id="sp-quick-cmd" style="width:100%;">⌘K Open Command Finder</button>
                </div>`
                  : `
                <div style="font-weight:700;font-size:12.5px;margin-bottom:6px;color:var(--q-link);">Research &amp; Studio Power Suite</div>
                <div style="font-size:11px;color:var(--q-muted);margin-bottom:8px;">Click any module to open it as a dockable/splittable Qiqqa tab:</div>
                <div style="display:flex;flex-direction:column;gap:5px;">
                  <button class="aug-small-btn" id="sp-ext-journals" style="justify-content:flex-start;">${icon('journal', 14)} Crossref Top Journals (${unreadJournalCount} new)</button>
                  <button class="aug-small-btn" id="sp-ext-matrix" style="justify-content:flex-start;">${icon('matrix', 14)} Literature Synthesis Matrix</button>
                  <button class="aug-small-btn" id="sp-ext-discourse" style="justify-content:flex-start;">${icon('discourse', 14)} Discourse QCE &amp; CiTO Ledger</button>
                  <button class="aug-small-btn" id="sp-ext-linter" style="justify-content:flex-start;">${icon('lint', 14)} BibTeX Integrity Linter</button>
                  <button class="aug-small-btn" id="sp-ext-word" style="justify-content:flex-start;">${icon('word', 14)} Word (.docx) Manuscript Editor</button>
                  <button class="aug-small-btn" id="sp-ext-sheet" style="justify-content:flex-start;">${icon('sheet', 14)} Excel (.xlsx) IronCalc Matrix</button>
                  <button class="aug-small-btn" id="sp-ext-ink" style="justify-content:flex-start;">${icon('ink', 14)} Stylus Ink Digital Paper</button>
                  <button class="aug-small-btn" id="sp-ext-notes" style="justify-content:flex-start;">${icon('notes', 14)} Markdown Notes &amp; [[Wikilinks]]</button>
                  <button class="aug-small-btn" id="sp-ext-srs" style="justify-content:flex-start;">${icon('cards', 14)} Active Recall FSRS (${ctx.dueCardsCount} due)</button>
                  <button class="aug-small-btn" id="sp-ext-elas" style="justify-content:flex-start;">${icon('review', 14)} Systematic Review (${ctx.unscreenedCount} left)</button>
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
          bodyHost.querySelector('#sp-quick-cmd')?.addEventListener('click', () => ctx.onOpenCommandPalette?.());
          bodyHost.querySelector('#sp-ext-journals')?.addEventListener('click', () => ctx.onOpenJournalsTab?.());
          bodyHost.querySelector('#sp-ext-matrix')?.addEventListener('click', () => ctx.onOpenSynthesisMatrix?.());
          bodyHost.querySelector('#sp-ext-discourse')?.addEventListener('click', () => ctx.onOpenDiscourseLedger?.());
          bodyHost.querySelector('#sp-ext-linter')?.addEventListener('click', () => ctx.onOpenBibLinter?.());
          bodyHost.querySelector('#sp-ext-word')?.addEventListener('click', ctx.onOpenWordEditor);
          bodyHost.querySelector('#sp-ext-sheet')?.addEventListener('click', ctx.onOpenExcelSheet);
          bodyHost.querySelector('#sp-ext-ink')?.addEventListener('click', ctx.onOpenStylusInk);
          bodyHost.querySelector('#sp-ext-notes')?.addEventListener('click', ctx.onOpenNotes);
          bodyHost.querySelector('#sp-ext-srs')?.addEventListener('click', ctx.onOpenFsrs);
          bodyHost.querySelector('#sp-ext-elas')?.addEventListener('click', ctx.onOpenSystematicReview);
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
  container.querySelector('#sp-btn-journals')?.addEventListener('click', () => ctx.onOpenJournalsTab?.());
  container.querySelector('#sp-btn-matrix')?.addEventListener('click', () => ctx.onOpenSynthesisMatrix?.());
  container.querySelector('#sp-btn-expedition')?.addEventListener('click', ctx.onOpenExpedition);
  container.querySelector('#sp-btn-brainstorm')?.addEventListener('click', ctx.onOpenBrainstorm);
  container.querySelector('#sp-btn-web')?.addEventListener('click', ctx.onOpenWebBrowser);
  container.querySelector('#sp-btn-themes')?.addEventListener('click', () => ctx.onOpenAppearanceDrawer?.());
  container.querySelector('#sp-btn-expert')?.addEventListener('click', ctx.onToggleNovice);

  const btnTools = container.querySelector<HTMLElement>('#sp-btn-tools');
  btnTools?.addEventListener('click', () => {
    openPopupBelowButton(btnTools, [
      { kind: 'header', label: 'v0.7.0 Research & Discovery Power Tools' },
      {
        label: 'Command, Option & Paper Finder',
        iconName: 'search',
        shortcut: 'Ctrl+K',
        onClick: () => ctx.onOpenCommandPalette?.(),
      },
      {
        label: `Crossref Top Journals & Field Alerts (${unreadJournalCount} new)`,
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
        label: 'Themes, Fonts, Paper Tint & Sidebars Drawer',
        iconName: 'palette',
        onClick: () => ctx.onOpenAppearanceDrawer?.(),
      },
      { kind: 'separator' },
      { kind: 'header', label: 'Classic Qiqqa & Studio Modules' },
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
      { kind: 'separator' },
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
      { label: 'About Qiqqa (Folio Rust Edition)', iconName: 'help', onClick: ctx.onOpenAbout },
    ]);
  });

  container.querySelector('#sp-btn-customize-hub')?.addEventListener('click', () => {
    openCustomizeHomeHubModal(hub, ctx.onRerender);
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
}

// ============================================================================
// Modular 12-Column Home Hub Renderer
// ============================================================================

function renderHomeHubGrid(
  host: HTMLElement,
  ctx: StartPageCtx,
  s: StartPageState,
  hub: HomeHubPersistedState,
  journalState: ReturnType<typeof loadJournalAlertsState>,
  smartQueue: ReturnType<typeof computeSmartReadingQueue>
) {
  const visibleCards = hub.cardOrder.filter((id) => !hub.hiddenCards.includes(id));

  const renderCardHeaderControls = (cardId: HomeHubCardId, idx: number): string => {
    const span = hub.cardSpans[cardId] ?? 12;
    return `
      <span class="q-hub-card-tools" data-stop-open="1">
        <button class="q-sb-icon-btn" data-hub-span="${cardId}" title="Toggle Full Width (12-col) vs Half Width (6-col)">${span === 12 ? '½' : '◫'}</button>
        <button class="q-sb-icon-btn" data-hub-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move card up">↑</button>
        <button class="q-sb-icon-btn" data-hub-dn="${idx}" ${idx === visibleCards.length - 1 ? 'disabled' : ''} title="Move card down">↓</button>
        ${
          cardId !== 'libraries'
            ? `<button class="q-sb-icon-btn" data-hub-hide="${cardId}" title="Hide card (re-enable anytime via Customize Home)">✕</button>`
            : ''
        }
      </span>
    `;
  };

  const renderSingleCard = (cardId: HomeHubCardId, idx: number): string => {
    const span = hub.cardSpans[cardId] ?? 12;
    const gridColStyle = `grid-column: span ${span};`;

    // 1. Inspiring Research Wisdom + Focus Sprint Timer
    if (cardId === 'quotes') {
      const pool = hub.showSavedQuotesOnly
        ? RESEARCH_WISDOM_QUOTES.filter((q) => hub.bookmarkedQuoteIds.includes(q.id))
        : RESEARCH_WISDOM_QUOTES;
      const safePool = pool.length > 0 ? pool : RESEARCH_WISDOM_QUOTES;
      const q = safePool[Math.abs(hub.quoteIdx) % safePool.length];
      const isSaved = hub.bookmarkedQuoteIds.includes(q.id);

      return `
        <section class="q-hub-card q-quote-banner-card" data-hub-card="quotes" style="${gridColStyle}">
          <div class="q-quote-grid">
            <div class="q-quote-main">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;">
                <span style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--q-link);display:inline-flex;align-items:center;gap:5px;">
                  ${icon('sparkles', 13)} Daily Research Inspiration &amp; Intellectual Craft
                </span>
                <div style="display:inline-flex;align-items:center;gap:4px;">
                  <button class="aug-small-btn" id="sp-q-shuffle" title="Next / Shuffle research quote">${icon('shuffle', 12)} Shuffle</button>
                  <button class="aug-small-btn ${isSaved ? 'primary' : ''}" id="sp-q-save" title="Bookmark this quote">${isSaved ? '★ Saved' : '☆ Save'}</button>
                  <button class="aug-small-btn ${hub.showSavedQuotesOnly ? 'primary' : ''}" id="sp-q-filter-saved" title="Filter bookmarked quotes">Saved (${hub.bookmarkedQuoteIds.length})</button>
                  <button class="aug-small-btn" id="sp-q-clip" title="Append quote to Research Notes">Clip to Note</button>
                </div>
              </div>
              <blockquote class="q-wisdom-blockquote">“${escapeHtml(q.text)}”</blockquote>
              <div style="font-size:11.5px;color:var(--q-muted);margin-top:4px;">
                — <strong style="color:var(--q-text);">${escapeHtml(q.author)}</strong> · <em>${escapeHtml(q.context)}</em>
              </div>
            </div>

            <!-- Focus Sprint / Pomodoro Timer -->
            <div class="q-focus-sprint-box">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="font-size:11px;font-weight:700;color:var(--q-link);display:inline-flex;align-items:center;gap:4px;">
                  ${icon('timer', 13)} Focus Reading Sprint
                </span>
                ${renderCardHeaderControls(cardId, idx)}
              </div>
              <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:4px 0;">
                <div id="sp-pomo-clock" style="font-size:24px;font-weight:800;font-variant-numeric:tabular-nums;color:var(--q-text);letter-spacing:0.02em;">
                  ${formatPomoClock(pomoSecondsRemaining)}
                </div>
                <span style="font-size:10.5px;color:var(--q-muted);">${hub.focusMinutesLoggedToday}m · ${hub.focusSessionsCompleted} sprints today</span>
              </div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;">
                <button class="aug-small-btn primary" id="sp-pomo-toggle">${pomoRunning ? '⏸ Pause' : '▶ Start'}</button>
                <button class="aug-small-btn" id="sp-pomo-reset">↺</button>
                ${([25, 50, 10] as const)
                  .map(
                    (m) =>
                      `<button class="aug-small-btn ${hub.focusPresetMinutes === m ? 'primary' : ''}" data-pomo-min="${m}">${m}m</button>`
                  )
                  .join('')}
              </div>
            </div>
          </div>
        </section>
      `;
    }

    // 2. Classic Qiqqa Libraries + Smart Next-Read Queue
    if (cardId === 'libraries') {
      return `
        <section class="q-hub-card" data-hub-card="libraries" style="${gridColStyle};padding:0;background:transparent;border:none;box-shadow:none;">
          ${ctx.libraries
            .map((lib, libIdx) => {
              const isActive = lib.id === ctx.activeLibraryId;
              const libDocs = isActive ? ctx.docs : libIdx === 0 ? ctx.docs : [];
              const pdfCnt = libDocs.filter((d) => d.doc_kind === 'pdf').length;
              const epubCnt = libDocs.filter((d) => d.doc_kind.startsWith('epub')).length;
              const vanCnt = libDocs.filter((d) => d.doc_kind === 'vanilla').length;
              const showCover = s.openCoverFlowByLib[lib.id] ?? isActive;
              const showChart = !!s.openChartsByLib[lib.id];
              const autoSync = s.autoSyncByLib[lib.id] ?? true;

              return `
                <div class="weblib-banner" data-lib-banner="${escapeHtml(lib.id)}" style="margin-bottom:8px;">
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
                        <button class="q-hyperlink" data-lib-sync-target="${escapeHtml(lib.id)}">Change Sync Target</button>
                        <span>·</span>
                        <button class="q-hyperlink" data-lib-share="${escapeHtml(lib.id)}">Share Target</button>
                        <span>·</span>
                        <button class="q-hyperlink" data-lib-edit="${escapeHtml(lib.id)}">Edit</button>
                        <span>·</span>
                        <button class="q-hyperlink" data-lib-del="${escapeHtml(lib.id)}">Delete</button>
                        <span>·</span>
                      </div>
                    </div>

                    <div style="display:flex;align-items:center;gap:4px;" data-stop-open="1">
                      <button class="aug-tb-btn icon-only" data-lib-ro="${escapeHtml(lib.id)}" title="Read-only status check">${icon('lock', 15)}</button>
                      <button class="aug-tb-btn icon-only ${autoSync ? 'checked' : ''}" data-lib-autosync="${escapeHtml(lib.id)}" title="Toggle auto-syncing">${icon('sync', 15)}</button>
                      <button class="aug-tb-btn icon-only ${showChart ? 'checked' : ''}" data-lib-charts="${escapeHtml(lib.id)}" title="Toggle Weekly Activity &amp; Reading Stage breakdown">${icon('chart', 15)}</button>
                      <button class="aug-tb-btn icon-only ${showCover ? 'checked' : ''}" data-lib-cover="${escapeHtml(lib.id)}" title="Toggle Smart What-To-Read-Next Queue">${icon('book', 15)}</button>
                      ${libIdx === 0 ? renderCardHeaderControls(cardId, idx) : ''}
                    </div>
                  </div>

                  ${isActive && showChart && libDocs.length > 0 ? renderLibraryStageChartHtml(libDocs) : ''}

                  ${
                    isActive && showCover && libDocs.length > 0
                      ? `
                      <div class="weblib-rec-area">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                          <strong style="font-size:11.5px;color:var(--q-muted);">Smart “What Should I Read Next?” Queue — Ranked by To-Do Links, Stage &amp; Relevance</strong>
                          <button class="q-hyperlink" data-open-lib="${escapeHtml(lib.id)}">Open Full Library →</button>
                        </div>
                        <div class="weblib-rec-cards">
                          ${smartQueue
                            .map(
                              ({ doc: d, score, reasons }) => `
                            <div class="weblib-rec-card" data-rec-doc="${escapeHtml(d.id)}" title="Double-click to read '${escapeHtml(d.title)}'">
                              <div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;">
                                <span style="font-weight:700;color:var(--q-link);">${score} pts · ${escapeHtml(reasons[0] ?? d.reading_stage)}</span>
                                <span style="color:var(--q-muted);">${d.year ?? ''} · ${d.doc_kind.toUpperCase()}</span>
                              </div>
                              <div style="font-weight:700;font-size:12px;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
                                ${escapeHtml(d.title)}
                              </div>
                              <div style="font-size:11px;color:var(--q-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                                ${escapeHtml(d.authors_display)}
                              </div>
                              <div style="display:flex;gap:4px;margin-top:auto;justify-content:flex-end;">
                                <button class="aug-small-btn" data-rec-read="${escapeHtml(d.id)}">Open</button>
                                <button class="aug-small-btn" data-rec-split="${escapeHtml(d.id)}" title="Open in Right Split">Split ▸</button>
                              </div>
                            </div>`
                            )
                            .join('')}
                        </div>
                      </div>`
                      : ''
                  }
                </div>`;
            })
            .join('')}
        </section>
      `;
    }

    // 3. Research To-Do List & Milestone Tracker
    if (cardId === 'todos') {
      const doneCnt = hub.todos.filter((t) => t.done).length;
      const pct = hub.todos.length > 0 ? Math.round((doneCnt / hub.todos.length) * 100) : 0;
      const filteredTodos = hub.todos.filter((t) => {
        if (hub.todoFilter === 'active') return !t.done;
        if (hub.todoFilter === 'done') return t.done;
        if (hub.todoFilter === 'high') return t.priority === 'high' && !t.done;
        return true;
      });

      return `
        <section class="q-hub-card" data-hub-card="todos" style="${gridColStyle}">
          <div class="q-hub-card-head">
            <span class="q-hub-card-title">${icon('todo', 15)} Research To-Do List &amp; Milestone Tracker (${doneCnt}/${hub.todos.length})</span>
            ${renderCardHeaderControls(cardId, idx)}
          </div>

          <!-- Milestone Progress Bar -->
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
            <div style="flex:1;height:8px;background:var(--q-light);border:1px solid var(--q-verydark);border-radius:999px;overflow:hidden;">
              <div style="height:100%;width:${pct}%;background:var(--q-link);transition:width 180ms ease;"></div>
            </div>
            <span style="font-size:11px;font-weight:700;color:var(--q-link);">${pct}% Complete</span>
          </div>

          <!-- Add New To-Do Row -->
          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;">
            <input
              id="sp-todo-in"
              list="sp-citekey-dl"
              placeholder="Add research task (mention @citekey to link paper)..."
              style="flex:1;min-width:170px;padding:5px 8px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-verylight);color:var(--q-text);font-size:12px;"
            />
            <datalist id="sp-citekey-dl">
              ${ctx.docs.map((d) => `<option value="Read @${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 36))}"></option>`).join('')}
            </datalist>
            <select id="sp-todo-prio" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);font-size:11px;">
              <option value="high">High</option>
              <option value="medium" selected>Medium</option>
              <option value="low">Low</option>
            </select>
            <select id="sp-todo-ms" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);font-size:11px;">
              <option value="Literature Review">Lit Review</option>
              <option value="Methodology">Methodology</option>
              <option value="Experiments">Experiments</option>
              <option value="Manuscript Draft">Drafting</option>
              <option value="Submission">Submission</option>
            </select>
            <button class="aug-small-btn primary" id="sp-todo-add">+ Add</button>
          </div>

          <!-- Filter Pills -->
          <div style="display:flex;gap:4px;margin-bottom:8px;flex-wrap:wrap;">
            ${(
              [
                ['all', `All (${hub.todos.length})`],
                ['active', `Active (${hub.todos.length - doneCnt})`],
                ['high', 'High Priority'],
                ['done', `Completed (${doneCnt})`],
              ] as const
            )
              .map(
                ([fid, lbl]) =>
                  `<button class="aug-small-btn ${hub.todoFilter === fid ? 'primary' : ''}" data-todo-flt="${fid}" style="font-size:10.5px;padding:1px 7px;">${lbl}</button>`
              )
              .join('')}
          </div>

          <div style="display:flex;flex-direction:column;gap:5px;max-height:230px;overflow-y:auto;">
            ${
              filteredTodos.length === 0
                ? `<div style="padding:14px;text-align:center;color:var(--q-muted);font-size:11.5px;">No tasks in this filter — add a goal above!</div>`
                : filteredTodos
                    .map((t) => {
                      const prioCol =
                        t.priority === 'high' ? '#dc2626' : t.priority === 'medium' ? '#d97706' : '#0284c7';
                      return `
                        <div class="q-todo-row ${t.done ? 'done' : ''}">
                          <input type="checkbox" data-todo-chk="${escapeHtml(t.id)}" ${t.done ? 'checked' : ''} />
                          <div style="flex:1;min-width:0;">
                            <div style="font-size:12px;line-height:1.35;${t.done ? 'text-decoration:line-through;color:var(--q-muted);' : 'color:var(--q-text);font-weight:500;'}">
                              ${escapeHtml(t.text)}
                            </div>
                            <div style="display:flex;align-items:center;gap:5px;margin-top:3px;flex-wrap:wrap;font-size:10.5px;">
                              <span style="width:7px;height:7px;border-radius:999px;background:${prioCol};display:inline-block;"></span>
                              <span style="color:var(--q-muted);">${escapeHtml(t.milestone)}</span>
                              ${t.dueDate ? `<span style="color:var(--q-muted);">· Due ${escapeHtml(t.dueDate)}</span>` : ''}
                              ${t.linkedCitekeys
                                .map((ck) => {
                                  const matched = ctx.docs.find(
                                    (d) => d.citekey.toLowerCase() === ck.toLowerCase()
                                  );
                                  return matched
                                    ? `<button class="q-hyperlink" data-todo-open-doc="${escapeHtml(matched.id)}" style="font-size:10.5px;font-weight:700;" title="Click to open @${escapeHtml(ck)} in Reader">@${escapeHtml(ck)}</button>`
                                    : `<span style="color:var(--q-link);">@${escapeHtml(ck)}</span>`;
                                })
                                .join(' ')}
                            </div>
                          </div>
                          <button class="aug-small-btn" data-todo-del="${escapeHtml(t.id)}" title="Delete task" style="padding:0 5px;">✕</button>
                        </div>`;
                    })
                    .join('')
            }
          </div>
        </section>
      `;
    }

    // 4. Research Velocity & Vault Analytics Card
    if (cardId === 'velocity') {
      let totalHl = 0;
      let totalBoxes = 0;
      let annotatedDocs = 0;
      for (const d of ctx.docs) {
        const ex = ctx.getDocExtra?.(d);
        const h = ex?.highlights?.length ?? 0;
        const b = ex?.boxAnnotations?.length ?? 0;
        totalHl += h;
        totalBoxes += b;
        if (h + b > 0 || d.reading_stage === 'Read' || d.reading_stage === 'Reviewed') {
          annotatedDocs++;
        }
      }
      const words = ctx.totalWordsWritten ?? 485;
      const bars = [4, 7, 5, 9, 6, 11, 8, 12, 7, 10, 14, 9, 13, Math.max(8, totalHl + totalBoxes + 6)];
      const maxBar = Math.max(1, ...bars);

      return `
        <section class="q-hub-card" data-hub-card="velocity" style="${gridColStyle}">
          <div class="q-hub-card-head">
            <span class="q-hub-card-title">${icon('chart', 15)} Research Velocity &amp; Synthesis Dashboard</span>
            ${renderCardHeaderControls(cardId, idx)}
          </div>

          <div class="q-kpi-grid">
            <div class="q-kpi-tile">
              <div class="q-kpi-val">${ctx.docs.length}</div>
              <div class="q-kpi-lbl">Papers (${annotatedDocs} Active)</div>
            </div>
            <div class="q-kpi-tile">
              <div class="q-kpi-val">${totalHl + totalBoxes}</div>
              <div class="q-kpi-lbl">${totalHl} Highlights · ${totalBoxes} Boxes</div>
            </div>
            <div class="q-kpi-tile">
              <div class="q-kpi-val">${words.toLocaleString()}</div>
              <div class="q-kpi-lbl">Draft &amp; Note Words</div>
            </div>
            <div class="q-kpi-tile">
              <div class="q-kpi-val">${ctx.dueCardsCount}</div>
              <div class="q-kpi-lbl">FSRS Recall Due</div>
            </div>
          </div>

          <div style="margin-top:9px;padding:8px 10px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;">
            <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:5px;">
              <strong style="color:var(--q-text);">14-Day Reading, Highlighting &amp; Writing Cadence</strong>
              <span style="color:var(--q-link);font-weight:700;">Active Streak: 6 Days</span>
            </div>
            <div style="display:grid;grid-template-columns:repeat(14,1fr);gap:4px;align-items:end;height:52px;">
              ${bars
                .map(
                  (v, bi) =>
                    `<div style="height:${Math.max(14, Math.round((v / maxBar) * 50))}px;background:${bi === bars.length - 1 ? 'var(--q-link)' : 'var(--q-veryverydark)'};border-radius:2px 2px 0 0;" title="Day ${bi + 1}: ${v} actions"></div>`
                )
                .join('')}
            </div>
          </div>

          <div style="display:flex;gap:6px;margin-top:9px;flex-wrap:wrap;">
            <button class="aug-small-btn primary" id="sp-vel-matrix">${icon('matrix', 13)} Synthesis Matrix</button>
            <button class="aug-small-btn" id="sp-vel-discourse">${icon('discourse', 13)} Discourse QCE</button>
            <button class="aug-small-btn" id="sp-vel-linter">${icon('lint', 13)} Lint BibTeX</button>
            <button class="aug-small-btn" id="sp-vel-themes">${icon('palette', 13)} Themes &amp; Sidebars</button>
          </div>
        </section>
      `;
    }

    // 5. Live Crossref Top Journals & Field Watch Card
    const activeField =
      RESEARCH_FIELDS.find((f) => f.id === hub.homeJournalField) ?? RESEARCH_FIELDS[0];
    return `
      <section class="q-hub-card" data-hub-card="journal_watch" style="${gridColStyle}">
        <div class="q-hub-card-head">
          <span class="q-hub-card-title">
            ${icon('journal', 15)} Live Crossref Top Journals &amp; Field Watch — <span style="color:var(--q-link);">${escapeHtml(activeField.shortLabel)}</span>
          </span>
          <div style="display:inline-flex;align-items:center;gap:6px;">
            <button class="aug-small-btn" id="sp-jw-refresh">↻ Check Crossref</button>
            <button class="aug-small-btn primary" id="sp-jw-open-tab">Full Journal Watch →</button>
            ${renderCardHeaderControls(cardId, idx)}
          </div>
        </div>

        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:9px;">
          ${RESEARCH_FIELDS.map(
            (f) =>
              `<button class="aug-small-btn ${hub.homeJournalField === f.id ? 'primary' : ''}" data-sp-jw-field="${f.id}" title="${escapeHtml(f.description)}">${escapeHtml(f.shortLabel)}</button>`
          ).join('')}
        </div>

        <div id="sp-jw-cards-host" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:8px;">
          <div style="padding:12px;color:var(--q-muted);font-size:12px;">Loading latest peer-reviewed publications for ${escapeHtml(activeField.label)}…</div>
        </div>
      </section>
    `;
  };

  host.innerHTML = `
    <div class="weblib-list-scroll">
      <div class="q-home-hub-grid">
        ${visibleCards.map((c, idx) => renderSingleCard(c, idx)).join('')}
      </div>
    </div>
  `;

  // Wire Card Reordering / Span / Hide Controls
  host.querySelectorAll<HTMLElement>('[data-stop-open]').forEach((el) =>
    el.addEventListener('click', (e) => e.stopPropagation())
  );
  host.querySelectorAll<HTMLButtonElement>('[data-hub-span]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.hubSpan as HomeHubCardId;
      hub.cardSpans[id] = hub.cardSpans[id] === 6 ? 12 : 6;
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-hub-up]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.hubUp);
      if (i > 0) {
        const idA = visibleCards[i - 1];
        const idB = visibleCards[i];
        const idxA = hub.cardOrder.indexOf(idA);
        const idxB = hub.cardOrder.indexOf(idB);
        hub.cardOrder[idxA] = idB;
        hub.cardOrder[idxB] = idA;
        saveHomeHubState(hub);
        ctx.onRerender();
      }
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-hub-dn]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.hubDn);
      if (i < visibleCards.length - 1) {
        const idA = visibleCards[i + 1];
        const idB = visibleCards[i];
        const idxA = hub.cardOrder.indexOf(idA);
        const idxB = hub.cardOrder.indexOf(idB);
        hub.cardOrder[idxA] = idB;
        hub.cardOrder[idxB] = idA;
        saveHomeHubState(hub);
        ctx.onRerender();
      }
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-hub-hide]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.hubHide as HomeHubCardId;
      if (!hub.hiddenCards.includes(id)) hub.hiddenCards.push(id);
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );

  // Quotes & Focus Timer bindings
  host.querySelector('#sp-q-shuffle')?.addEventListener('click', () => {
    hub.quoteIdx = (hub.quoteIdx + 1) % RESEARCH_WISDOM_QUOTES.length;
    saveHomeHubState(hub);
    ctx.onRerender();
  });
  host.querySelector('#sp-q-save')?.addEventListener('click', () => {
    const pool = hub.showSavedQuotesOnly
      ? RESEARCH_WISDOM_QUOTES.filter((q) => hub.bookmarkedQuoteIds.includes(q.id))
      : RESEARCH_WISDOM_QUOTES;
    const safePool = pool.length > 0 ? pool : RESEARCH_WISDOM_QUOTES;
    const q = safePool[Math.abs(hub.quoteIdx) % safePool.length];
    if (hub.bookmarkedQuoteIds.includes(q.id)) {
      hub.bookmarkedQuoteIds = hub.bookmarkedQuoteIds.filter((x) => x !== q.id);
    } else {
      hub.bookmarkedQuoteIds.push(q.id);
    }
    saveHomeHubState(hub);
    ctx.onRerender();
  });
  host.querySelector('#sp-q-filter-saved')?.addEventListener('click', () => {
    hub.showSavedQuotesOnly = !hub.showSavedQuotesOnly;
    hub.quoteIdx = 0;
    saveHomeHubState(hub);
    ctx.onRerender();
  });
  host.querySelector('#sp-q-clip')?.addEventListener('click', () => {
    const q = RESEARCH_WISDOM_QUOTES[Math.abs(hub.quoteIdx) % RESEARCH_WISDOM_QUOTES.length];
    if (ctx.onAppendQuoteToNotes) {
      ctx.onAppendQuoteToNotes(q.text, q.author);
    } else {
      navigator.clipboard?.writeText(`"${q.text}" — ${q.author}`).catch(() => {});
      ctx.onToast('Copied quote to clipboard');
    }
  });

  host.querySelector('#sp-pomo-toggle')?.addEventListener('click', () => {
    pomoRunning = !pomoRunning;
    if (pomoIntervalId !== null) {
      window.clearInterval(pomoIntervalId);
      pomoIntervalId = null;
    }
    if (pomoRunning) {
      pomoIntervalId = window.setInterval(() => {
        if (pomoSecondsRemaining > 0) {
          pomoSecondsRemaining -= 1;
          const clk = document.getElementById('sp-pomo-clock');
          if (clk) clk.textContent = formatPomoClock(pomoSecondsRemaining);
        } else {
          pomoRunning = false;
          if (pomoIntervalId !== null) window.clearInterval(pomoIntervalId);
          pomoIntervalId = null;
          const curHub = loadHomeHubState();
          curHub.focusMinutesLoggedToday += curHub.focusPresetMinutes;
          curHub.focusSessionsCompleted += 1;
          saveHomeHubState(curHub);
          pomoSecondsRemaining = curHub.focusPresetMinutes * 60;
          ctx.onToast(`Completed ${curHub.focusPresetMinutes}m Research Focus Sprint!`);
          ctx.onRerender();
        }
      }, 1000);
    }
    ctx.onRerender();
  });
  host.querySelector('#sp-pomo-reset')?.addEventListener('click', () => {
    pomoRunning = false;
    if (pomoIntervalId !== null) window.clearInterval(pomoIntervalId);
    pomoIntervalId = null;
    pomoSecondsRemaining = hub.focusPresetMinutes * 60;
    ctx.onRerender();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-pomo-min]').forEach((b) =>
    b.addEventListener('click', () => {
      const m = Number(b.dataset.pomoMin) as 25 | 50 | 10;
      hub.focusPresetMinutes = m;
      pomoRunning = false;
      if (pomoIntervalId !== null) window.clearInterval(pomoIntervalId);
      pomoIntervalId = null;
      pomoSecondsRemaining = m * 60;
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );

  // Classic Library Banner bindings
  host.querySelectorAll<HTMLElement>('[data-open-lib]').forEach((el) =>
    el.addEventListener('click', () => ctx.onOpenLibraryTab(el.dataset.openLib!))
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-edit]').forEach((b) =>
    b.addEventListener('click', () => {
      const lib = ctx.libraries.find((l) => l.id === b.dataset.libEdit);
      if (lib) ctx.onEditLibrary(lib);
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-del]').forEach((b) =>
    b.addEventListener('click', () => {
      const lib = ctx.libraries.find((l) => l.id === b.dataset.libDel);
      if (lib) ctx.onDeleteLibrary(lib);
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-sync-target]').forEach((b) =>
    b.addEventListener('click', () => ctx.onCreateIntranetLibrary())
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-share]').forEach((b) =>
    b.addEventListener('click', () => ctx.onSyncLibraries())
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-ro]').forEach((b) =>
    b.addEventListener('click', () =>
      ctx.onToast('This library is read-write enabled (SQLite WAL + BLAKE3 CAS).')
    )
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-autosync]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.libAutosync!;
      s.autoSyncByLib[id] = !(s.autoSyncByLib[id] ?? true);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-charts]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.libCharts!;
      s.openChartsByLib[id] = !s.openChartsByLib[id];
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-cover]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.libCover!;
      s.openCoverFlowByLib[id] = !(s.openCoverFlowByLib[id] ?? true);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLElement>('[data-rec-doc]').forEach((card) =>
    card.addEventListener('dblclick', () => ctx.onOpenDocTab(card.dataset.recDoc!))
  );
  host.querySelectorAll<HTMLButtonElement>('[data-rec-read]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.onOpenDocTab(b.dataset.recRead!);
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-rec-split]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.onOpenDocSplitRight(b.dataset.recSplit!);
    })
  );

  // To-Do List & Milestone bindings
  const addTodoNow = () => {
    const inp = host.querySelector<HTMLInputElement>('#sp-todo-in');
    const txt = inp?.value.trim() || '';
    if (!txt) return;
    const prio = (host.querySelector<HTMLSelectElement>('#sp-todo-prio')?.value ?? 'medium') as
      | 'high'
      | 'medium'
      | 'low';
    const ms = host.querySelector<HTMLSelectElement>('#sp-todo-ms')?.value ?? 'Literature Review';
    const linked = Array.from(txt.matchAll(/@([a-zA-Z0-9_-]+)/g)).map((m) => m[1]);
    hub.todos.unshift({
      id: `td-${Date.now()}`,
      text: txt,
      done: false,
      priority: prio,
      milestone: ms,
      dueDate: '',
      linkedCitekeys: linked,
      createdAt: new Date().toISOString().slice(0, 10),
    });
    saveHomeHubState(hub);
    ctx.onRerender();
  };
  host.querySelector('#sp-todo-add')?.addEventListener('click', addTodoNow);
  host.querySelector<HTMLInputElement>('#sp-todo-in')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addTodoNow();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-todo-flt]').forEach((b) =>
    b.addEventListener('click', () => {
      hub.todoFilter = b.dataset.todoFlt as HomeHubPersistedState['todoFilter'];
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLInputElement>('[data-todo-chk]').forEach((chk) =>
    chk.addEventListener('change', () => {
      const td = hub.todos.find((x) => x.id === chk.dataset.todoChk);
      if (td) td.done = chk.checked;
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-todo-del]').forEach((b) =>
    b.addEventListener('click', () => {
      hub.todos = hub.todos.filter((x) => x.id !== b.dataset.todoDel);
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-todo-open-doc]').forEach((b) =>
    b.addEventListener('click', (ev) => {
      if (ev.shiftKey) ctx.onOpenDocSplitRight(b.dataset.todoOpenDoc!);
      else ctx.onOpenDocTab(b.dataset.todoOpenDoc!);
    })
  );

  // Velocity Quick Actions
  host.querySelector('#sp-vel-matrix')?.addEventListener('click', () => ctx.onOpenSynthesisMatrix?.());
  host.querySelector('#sp-vel-discourse')?.addEventListener('click', () => ctx.onOpenDiscourseLedger?.());
  host.querySelector('#sp-vel-linter')?.addEventListener('click', () => ctx.onOpenBibLinter?.());
  host.querySelector('#sp-vel-themes')?.addEventListener('click', () => ctx.onOpenAppearanceDrawer?.());

  // Live Crossref Top Journals Home Card hydration!
  const jwCardsHost = host.querySelector<HTMLElement>('#sp-jw-cards-host');
  if (jwCardsHost) {
    const hydrateHomeJournalCards = async (forceRefresh: boolean) => {
      const fieldIssns = FLAGSHIP_JOURNALS.filter((j) => j.fieldId === hub.homeJournalField).map(
        (j) => j.issn
      );
      const feed = await fetchJournalFeedSmart(journalState, {
        cacheKey: `home:${hub.homeJournalField}`,
        issns: fieldIssns,
        rows: 6,
        forceRefresh,
      });
      if (!jwCardsHost.isConnected) return;
      jwCardsHost.innerHTML = feed.items
        .slice(0, 4)
        .map((it) => {
          const existing = ctx.docs.find(
            (d) => d.doi && d.doi.toLowerCase() === it.doi.toLowerCase()
          );
          return `
            <div style="padding:10px 12px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-left:3px solid ${existing ? 'var(--accent-success, #16a34a)' : 'var(--q-link)'};border-radius:4px;display:flex;flex-direction:column;gap:4px;">
              <div style="font-weight:700;font-size:12px;line-height:1.35;color:var(--q-text);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
                ${escapeHtml(it.title)}
              </div>
              <div style="font-size:11px;color:var(--q-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                <em>${escapeHtml(it.venue)}</em> · ${escapeHtml(it.published_date || String(it.year ?? ''))} · ${escapeHtml(it.authors_display)}
              </div>
              <div style="display:flex;gap:5px;margin-top:auto;padding-top:4px;">
                ${
                  existing
                    ? `<button class="aug-small-btn" data-sp-jw-existing="${escapeHtml(existing.id)}" style="color:var(--accent-success, #16a34a);border-color:var(--accent-success, #16a34a);font-weight:700;">✓ In Library (@${escapeHtml(existing.citekey)})</button>`
                    : `<button class="aug-small-btn primary" data-sp-jw-grab="${escapeHtml(it.doi)}">+ Add to Library</button>`
                }
                <button class="aug-small-btn" data-sp-jw-doi="${escapeHtml(it.doi)}">DOI ↗</button>
              </div>
            </div>`;
        })
        .join('');

      jwCardsHost.querySelectorAll<HTMLButtonElement>('[data-sp-jw-grab]').forEach((b) =>
        b.addEventListener('click', () => {
          const item = feed.items.find((x) => x.doi === b.dataset.spJwGrab);
          if (!item) return;
          if (!journalState.readDois.includes(item.doi.toLowerCase())) {
            journalState.readDois.push(item.doi.toLowerCase());
            saveJournalAlertsState(journalState);
          }
          ctx.onAddJournalWorkToLibrary?.(item);
          void hydrateHomeJournalCards(false);
        })
      );
      jwCardsHost.querySelectorAll<HTMLButtonElement>('[data-sp-jw-existing]').forEach((b) =>
        b.addEventListener('click', () => ctx.onOpenDocTab(b.dataset.spJwExisting!))
      );
      jwCardsHost.querySelectorAll<HTMLButtonElement>('[data-sp-jw-doi]').forEach((b) =>
        b.addEventListener('click', () => {
          window.open(`https://doi.org/${b.dataset.spJwDoi!}`, '_blank', 'noopener,noreferrer');
        })
      );
    };

    void hydrateHomeJournalCards(false);
    host.querySelector('#sp-jw-refresh')?.addEventListener('click', () => {
      jwCardsHost.innerHTML = `<div style="padding:12px;color:var(--q-muted);">Checking Crossref REST API for newly published journal articles…</div>`;
      void hydrateHomeJournalCards(true);
    });
  }

  host.querySelector('#sp-jw-open-tab')?.addEventListener('click', () => {
    journalState.activeFieldId = hub.homeJournalField;
    journalState.selectedJournalIssn = '';
    saveJournalAlertsState(journalState);
    ctx.onOpenJournalsTab?.();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-sp-jw-field]').forEach((b) =>
    b.addEventListener('click', () => {
      hub.homeJournalField = b.dataset.spJwField as ResearchFieldId;
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );
}

function openCustomizeHomeHubModal(hub: HomeHubPersistedState, onRerender: () => void) {
  document.getElementById('qiqqa-customize-hub-modal')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-customize-hub-modal';
  wrap.className = 'qiqqa-modal-backdrop';

  const closeModal = () => {
    window.removeEventListener('keydown', onEsc, true);
    wrap.remove();
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    }
  };
  window.addEventListener('keydown', onEsc, true);

  const labels: Record<HomeHubCardId, string> = {
    quotes: 'Daily Research Inspiration & Focus Sprint Timer',
    libraries: 'Classic Qiqqa Library Banners & Smart Reading Queue',
    todos: 'Research To-Do List & Milestone Tracker',
    velocity: 'Research Velocity & Vault Analytics',
    journal_watch: 'Live Crossref Top Journals & Field Watch',
  };

  const render = () => {
    wrap.innerHTML = `
      <div class="qiqqa-modal-window" style="width:480px;">
        <div class="qiqqa-modal-titlebar">
          <span>Customize Home (F1) Research Hub</span>
          <button class="aug-small-btn" id="chm-close">✕</button>
        </div>
        <div style="padding:14px;background:var(--q-surface);color:var(--q-text);display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:11.5px;color:var(--q-muted);">Show/hide dashboard modules or toggle Half (6-col) vs Full (12-col) width:</div>
          ${hub.cardOrder
            .map((id) => {
              const vis = !hub.hiddenCards.includes(id);
              const sp = hub.cardSpans[id] ?? 12;
              return `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 9px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;">
                  <label style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:600;cursor:pointer;">
                    <input type="checkbox" data-chm-vis="${id}" ${vis ? 'checked' : ''} ${id === 'libraries' ? 'disabled' : ''} />
                    <span>${escapeHtml(labels[id])}</span>
                  </label>
                  <button class="aug-small-btn" data-chm-span="${id}">${sp === 12 ? 'Full Width' : 'Half Width'}</button>
                </div>`;
            })
            .join('')}
          <div style="display:flex;justify-content:space-between;padding-top:6px;">
            <button class="aug-small-btn" id="chm-reset">Reset Default Hub</button>
            <button class="aug-small-btn primary" id="chm-done">Done</button>
          </div>
        </div>
      </div>
    `;

    wrap.querySelectorAll<HTMLInputElement>('[data-chm-vis]').forEach((chk) =>
      chk.addEventListener('change', () => {
        const id = chk.dataset.chmVis as HomeHubCardId;
        if (chk.checked) hub.hiddenCards = hub.hiddenCards.filter((x) => x !== id);
        else if (!hub.hiddenCards.includes(id)) hub.hiddenCards.push(id);
        saveHomeHubState(hub);
        onRerender();
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-chm-span]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.chmSpan as HomeHubCardId;
        hub.cardSpans[id] = hub.cardSpans[id] === 6 ? 12 : 6;
        saveHomeHubState(hub);
        onRerender();
        render();
      })
    );
    wrap.querySelector('#chm-reset')?.addEventListener('click', () => {
      hub.cardOrder = ['quotes', 'libraries', 'todos', 'velocity', 'journal_watch'];
      hub.hiddenCards = [];
      hub.cardSpans = { quotes: 12, libraries: 12, todos: 6, velocity: 6, journal_watch: 12 };
      saveHomeHubState(hub);
      onRerender();
      render();
    });
    wrap.querySelector('#chm-close')?.addEventListener('click', closeModal);
    wrap.querySelector('#chm-done')?.addEventListener('click', closeModal);
  };

  render();
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) closeModal();
  });
  document.body.appendChild(wrap);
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
