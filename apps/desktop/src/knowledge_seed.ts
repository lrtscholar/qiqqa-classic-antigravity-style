// Fresh-profile state for the knowledge suites: an empty vault, empty database templates and an
// empty deck. Nothing here is example content presented as the user's own work.
import type { AnkiSuiteState, ObsidianVaultState, PersistedKnowledgeSuitesState } from './knowledge_types';
import { buildStarterNotionState } from './knowledge_db_templates';
import { BUILTIN_VAULT_FOLDERS, DEFAULT_ANKI_DECK, currentMonthIso } from './knowledge_util';

export function emptyObsidianState(): ObsidianVaultState {
  return {
    folders: [...BUILTIN_VAULT_FOLDERS],
    notes: [],
    activeNoteId: '',
    workspaceMode: 'split',
    searchQuery: '',
    activeTagFilter: '',
    activeStatusFilter: 'all',
    showRawYaml: false,
    calendarMonthIso: currentMonthIso(),
    graphHops: 'all',
    graphShowPapers: true,
    graphShowTags: true,
    graphOrphansOnly: false,
    graphPositions: {},
    canvases: [{ id: 'canvas-1', title: 'Canvas 1', nodes: [], edges: [] }],
    activeCanvasId: 'canvas-1',
    canvasZoom: 1,
    canvasPanX: 20,
    canvasPanY: 20,
  };
}

export function emptyAnkiState(): AnkiSuiteState {
  return {
    decks: [DEFAULT_ANKI_DECK],
    selectedDeck: 'ALL',
    subView: 'study',
    creatorKind: 'basic',
    desiredRetention: 0.9,
    cards: [],
    cardMeta: {},
    reviewHistoryByDay: {},
    cramActive: false,
    cramDeck: 'ALL',
    cramTag: '',
    cramLeechesOnly: false,
    cramQueueIds: [],
    browserQuery: '',
    browserFilter: 'all',
    ankiConnectUrl: 'http://127.0.0.1:8765',
    lastAnkiConnectLog: '',
  };
}

export function createDefaultState(): PersistedKnowledgeSuitesState {
  return {
    version: 1,
    activeSubSuite: 'obsidian',
    obsidian: emptyObsidianState(),
    notion: buildStarterNotionState(),
    anki: emptyAnkiState(),
    legacyImported: [],
    samplesPurged: true,
  };
}
