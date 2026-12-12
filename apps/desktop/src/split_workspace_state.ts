// Split workspace layout types, default state and pane counts.

import {
  type CitationNetworkDto,
  type DocRecord,
  type InkNotebookRecord,
  type NoteRecord,
  type SpreadsheetWorkbookDto,
  type WordDocumentModelDto,
} from './bridge';

export type SplitLayoutPreset = 'single' | 'split-v' | 'split-h' | 'triple' | 'quarters';
export type PaneContentKind = 'doc' | 'word' | 'sheet' | 'note' | 'ink' | 'citnet';

export interface SplitPaneConfig {
  id: string;
  kind: PaneContentKind;
  docId: string;
  page: number;
  zoom: number;
  noteId: string;
  notebookId: string;
  inkPage: number;
  penOnly: boolean;
  citEdgeFilter: 'all' | 'backward' | 'forward';
}

export interface SplitWorkspaceState {
  preset: SplitLayoutPreset;
  splitX: number; // 18..82 (%)
  splitYLeft: number; // 18..82 (%)
  splitYRight: number; // 18..82 (%)
  panes: SplitPaneConfig[];
  /** Linked navigation: turning a page in one document pane turns the others by the same amount. */
  linkPages?: boolean;
}

export interface SplitWorkspaceHostCtx {
  libraryId: string;
  passwordFor?: import('./saved_reader_pdf').PdfPasswordLookup;
  theme: 'light' | 'dark';
  touchMode: boolean;
  docs: DocRecord[];
  notes: NoteRecord[];
  notebooks: InkNotebookRecord[];
  readonly wordDoc: WordDocumentModelDto;
  workbook: SpreadsheetWorkbookDto;
  citationNet: CitationNetworkDto | null;
  wsState: SplitWorkspaceState;
  onWordChange: (next: WordDocumentModelDto) => void;
  onWordMount?: (root: HTMLElement) => void;
  onWordOpenSource?: (id: string) => void;
  onWordReplace?: (next: WordDocumentModelDto) => Promise<WordDocumentModelDto | undefined>;
  isWordCurrent?: (model: WordDocumentModelDto) => boolean;
  numeric?: boolean;
  onWorkbookChange: (next: SpreadsheetWorkbookDto, previous: SpreadsheetWorkbookDto) => void;
  onCitationNetChange: (next: CitationNetworkDto) => void;
  /** Saves a note into the vault (a new note when `id` is empty) and returns it as stored. */
  onSaveNote: (note: {
    id: string; title: string; markdown: string; base?: { title: string; markdown: string };
    displayed?: NoteRecord; unlinkedCopy?: boolean;
  }) => Promise<NoteRecord>;
  onToast: (msg: string) => void;
  onPersistState: () => void;
}


export function createDefaultSplitWorkspaceState(
  docs: DocRecord[],
  notes: NoteRecord[],
  notebooks: InkNotebookRecord[]
): SplitWorkspaceState {
  const d0 = docs[0]?.id || '';
  const d1 = docs[1]?.id || d0;
  const n0 = notes[0]?.id || '';
  const nb0 = notebooks[0]?.id || 'nb-default';
  return {
    preset: 'split-v',
    splitX: 52,
    splitYLeft: 52,
    splitYRight: 52,
    panes: [
      {
        id: 'pane-1',
        kind: 'doc',
        docId: d0,
        page: 1,
        zoom: 1.1,
        noteId: n0,
        notebookId: nb0,
        inkPage: 0,
        penOnly: false,
        citEdgeFilter: 'all',
      },
      {
        id: 'pane-2',
        kind: 'word',
        docId: d1,
        page: 1,
        zoom: 1.1,
        noteId: n0,
        notebookId: nb0,
        inkPage: 0,
        penOnly: false,
        citEdgeFilter: 'all',
      },
      {
        id: 'pane-3',
        kind: 'sheet',
        docId: d0,
        page: 1,
        zoom: 1.0,
        noteId: n0,
        notebookId: nb0,
        inkPage: 0,
        penOnly: false,
        citEdgeFilter: 'all',
      },
      {
        id: 'pane-4',
        kind: 'citnet',
        docId: d1,
        page: 1,
        zoom: 1.0,
        noteId: n0,
        notebookId: nb0,
        inkPage: 0,
        penOnly: false,
        citEdgeFilter: 'all',
      },
    ],
  };
}

export function visiblePaneCount(preset: SplitLayoutPreset): number {
  switch (preset) {
    case 'single':
      return 1;
    case 'split-v':
    case 'split-h':
      return 2;
    case 'triple':
      return 3;
    case 'quarters':
      return 4;
  }
}

/// Mounts the customizable Split Studio workspace (Halves / 3-Pane / Quarters 2x2) inside `host`.
