// Home Hub persisted state: card layout, research wisdom quotes, to-dos and storage.

import { localYmd } from './date_local';
import { RESEARCH_FIELDS, type PoolRankFilter, type ResearchFieldId } from './journal_alerts';
import { preserveUnreadable, readLocal, saveLocalJson } from './local_store';

// ============================================================================
// Persistent Home Hub State (Quotes, 3D Shelf/Workbenches, To-Dos, Velocity & ABDC Pool)
// ============================================================================

export type HomeHubCardId =
  | 'quotes'
  | 'workbenches'
  | 'libraries'
  | 'todos'
  | 'velocity'
  | 'journal_watch';

export interface ResearchQuote {
  id: string;
  text: string;
  author: string;
  context: string;
}

// Only verbatim quotations with a named, checkable source. Translations are marked as such.
export const RESEARCH_WISDOM_QUOTES: ResearchQuote[] = [
  {
    id: 'q3',
    text: 'The first principle is that you must not fool yourself — and you are the easiest person to fool.',
    author: 'Richard P. Feynman',
    context: 'Cargo Cult Science, Caltech commencement address (1974)',
  },
  {
    id: 'q7',
    text: 'Consider a future device for individual use, which is a sort of mechanized private file and library.',
    author: 'Vannevar Bush',
    context: 'As We May Think, The Atlantic (1945)',
  },
  {
    id: 'q9',
    text: 'We may say most aptly that the Analytical Engine weaves algebraical patterns just as the Jacquard-loom weaves flowers and leaves.',
    author: 'Ada Lovelace',
    context: 'Notes on the Analytical Engine, Note A (1843)',
  },
  {
    id: 'q14',
    text: 'Thought is only a flash between two long nights, but this flash is everything.',
    author: 'Henri Poincaré',
    context: 'The Value of Science (1905), English translation',
  },
  {
    id: 'q15',
    text: 'Read not to contradict and confute; nor to believe and take for granted; nor to find talk and discourse; but to weigh and consider.',
    author: 'Francis Bacon',
    context: 'Of Studies, Essays (1625)',
  },
  {
    id: 'q16',
    text: 'Above all else show the data.',
    author: 'Edward R. Tufte',
    context: 'The Visual Display of Quantitative Information (1983)',
  },
  {
    id: 'q17',
    text: 'If I have seen further it is by standing on the shoulders of Giants.',
    author: 'Isaac Newton',
    context: 'Letter to Robert Hooke (1675/76)',
  },
  {
    id: 'q18',
    text: 'Essentially, all models are wrong, but some are useful.',
    author: 'George E. P. Box & Norman R. Draper',
    context: 'Empirical Model-Building and Response Surfaces (1987)',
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
  homeJournalField: ResearchFieldId | 'ALL_FIELDS';
  homeJournalRank: PoolRankFilter;
  homeJournalQuery: string;
  showHome3dShelf: boolean;
}

const HOME_HUB_STORAGE_KEY = 'folio_home_hub_v10';
const LEGACY_HOME_HUB_KEY = 'folio_home_hub_v7';

export function loadHomeHubState(): HomeHubPersistedState {
  const todayYmd = localYmd();
  const dayOfYear = Math.floor(
    (Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000
  );
  const def: HomeHubPersistedState = {
    // Classic Qiqqa start page: libraries (with the reading queue) first; quotes, Focus Sprint and Cover-Flow follow.
    cardOrder: ['libraries', 'todos', 'velocity', 'quotes', 'workbenches', 'journal_watch'],
    hiddenCards: [],
    cardSpans: {
      quotes: 12,
      workbenches: 12,
      libraries: 12,
      todos: 6,
      velocity: 6,
      journal_watch: 12,
    },
    quoteIdx: dayOfYear % RESEARCH_WISDOM_QUOTES.length,
    bookmarkedQuoteIds: [],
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
        text: 'Draft Related Work section on local-first citation graphs (@woelfle2019local)',
        done: true,
        priority: 'medium',
        milestone: 'Manuscript Draft',
        dueDate: '',
        linkedCitekeys: ['woelfle2019local'],
        createdAt: '2026-12-04',
      },
    ],
    todoFilter: 'all',
    focusPresetMinutes: 25,
    focusMinutesLoggedToday: 50,
    focusSessionsCompleted: 2,
    focusDateYmd: todayYmd,
    homeJournalField: 'ALL_FIELDS',
    homeJournalRank: 'ALL',
    homeJournalQuery: '',
    showHome3dShelf: true,
  };
  try {
    const raw = readLocal(HOME_HUB_STORAGE_KEY) ?? readLocal(LEGACY_HOME_HUB_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<HomeHubPersistedState>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a Start page state');
    const sameDay = !parsed.focusDateYmd || parsed.focusDateYmd === todayYmd;
    const order =
      Array.isArray(parsed.cardOrder) && parsed.cardOrder.length > 0
        ? [...parsed.cardOrder]
        : [...def.cardOrder];
    if (!order.includes('workbenches')) {
      order.splice(1, 0, 'workbenches');
    }
    const validField =
      parsed.homeJournalField === 'ALL_FIELDS' ||
      RESEARCH_FIELDS.some((f) => f.id === parsed.homeJournalField)
        ? parsed.homeJournalField!
        : 'ALL_FIELDS';
    return {
      ...def,
      ...parsed,
      homeJournalField: validField,
      focusDateYmd: todayYmd,
      focusMinutesLoggedToday: sameDay
        ? (parsed.focusMinutesLoggedToday ?? def.focusMinutesLoggedToday)
        : 0,
      focusSessionsCompleted: sameDay
        ? (parsed.focusSessionsCompleted ?? def.focusSessionsCompleted)
        : 0,
      cardOrder: order,
      hiddenCards: Array.isArray(parsed.hiddenCards) ? parsed.hiddenCards : [],
      cardSpans: { ...def.cardSpans, ...(parsed.cardSpans ?? {}) },
      todos: Array.isArray(parsed.todos) ? parsed.todos : def.todos,
      bookmarkedQuoteIds: Array.isArray(parsed.bookmarkedQuoteIds)
        ? parsed.bookmarkedQuoteIds
        : def.bookmarkedQuoteIds,
    };
  } catch {
    preserveUnreadable(
      readLocal(HOME_HUB_STORAGE_KEY) !== null ? HOME_HUB_STORAGE_KEY : LEGACY_HOME_HUB_KEY,
      'Start page settings'
    );
    return def;
  }
}

export function saveHomeHubState(st: HomeHubPersistedState) {
  saveLocalJson(HOME_HUB_STORAGE_KEY, st, 'the Start page settings');
}
