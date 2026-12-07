// Shared data types for the Obsidian, Notion and Anki suites (stored under folio_knowledge_suites_v1).
import type { DocRecord, SrsCardItem } from './bridge';
import { KNOWLEDGE_SUITE_FEATURE_CATALOG } from './suite_catalogs';

// ============================================================================
// REQUIRED PUBLIC TYPES & 108-FEATURE CATALOG
// ============================================================================

export type KnowledgeSubSuite = 'obsidian' | 'notion' | 'anki';

export interface DocHighlightSnippet {
  page: number;
  text: string;
  color?: string;
  semanticLabel?: string;
  comment?: string;
}

export interface KnowledgeSuiteCtx {
  docs: DocRecord[];
  srsCards: SrsCardItem[];
  getDocHighlights?: (
    docId: string
  ) => { page: number; text: string; color: string; semanticLabel?: string; comment?: string }[];
  onOpenDoc: (docId: string, page?: number) => void;
  onMutateSrsCards?: (cards: SrsCardItem[]) => void;
  onToast: (msg: string) => void;
}

export { KNOWLEDGE_SUITE_FEATURE_CATALOG };

// ============================================================================
// INTERNAL PERSISTED STATE SCHEMA (`folio_knowledge_suites_v1`)
// ============================================================================


export type ZettelStatus = 'seedling' | 'budding' | 'evergreen' | 'literature' | 'log';

export interface VaultNoteFrontmatter {
  tags: string[];
  aliases: string[];
  status: ZettelStatus;
  citekey: string;
  docId?: string;
}

export interface VaultNote {
  id: string;
  title: string;
  folder: string;
  pinned: boolean;
  frontmatter: VaultNoteFrontmatter;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface JsonCanvasNode {
  id: string;
  type: 'text' | 'file' | 'link' | 'group';
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  file?: string; // note title or noteId
  noteId?: string;
  url?: string;
  docId?: string;
  label?: string;
  color?: string; // '1'..'6' or hex
}

export interface JsonCanvasEdge {
  id: string;
  fromNode: string;
  fromSide?: 'top' | 'right' | 'bottom' | 'left';
  toNode: string;
  toSide?: 'top' | 'right' | 'bottom' | 'left';
  label?: string;
  color?: string;
}

export interface JsonCanvasBoard {
  id: string;
  title: string;
  nodes: JsonCanvasNode[];
  edges: JsonCanvasEdge[];
}

export type ObsidianWorkspaceMode = 'split' | 'editor' | 'preview' | 'graph' | 'canvas';

export interface ObsidianVaultState {
  folders: string[];
  notes: VaultNote[];
  activeNoteId: string;
  workspaceMode: ObsidianWorkspaceMode;
  searchQuery: string;
  activeTagFilter: string;
  activeStatusFilter: string;
  showRawYaml: boolean;
  calendarMonthIso: string; // YYYY-MM
  graphHops: 'all' | '1' | '2';
  graphShowPapers: boolean;
  graphShowTags: boolean;
  graphOrphansOnly: boolean;
  graphPositions: Record<string, { x: number; y: number }>;
  canvases: JsonCanvasBoard[];
  activeCanvasId: string;
  canvasZoom: number;
  canvasPanX: number;
  canvasPanY: number;
}

export type DbPropertyType =
  | 'title'
  | 'status'
  | 'priority'
  | 'select'
  | 'tags'
  | 'date'
  | 'number'
  | 'checkbox'
  | 'rating'
  | 'paper_relation'
  | 'formula';

export type DbAggregationKind = 'none' | 'count' | 'sum' | 'avg' | 'min' | 'max' | 'percent_done';

export interface DbPropertyDef {
  id: string;
  name: string;
  type: DbPropertyType;
  options?: string[];
  formulaExpr?: string;
  aggregation?: DbAggregationKind;
}

export type DbCellValue = string | number | boolean | string[] | null;

export interface DbChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface DbRowRecord {
  id: string;
  cells: Record<string, DbCellValue>;
  notesMd: string;
  checklist: DbChecklistItem[];
  createdAt: string;
}

export type NotionViewKind = 'table' | 'kanban' | 'calendar' | 'gantt' | 'gallery' | 'list';

export type DbFilterOperator =
  | 'contains'
  | 'equals'
  | 'not_equals'
  | 'gt'
  | 'lt'
  | 'is_checked'
  | 'is_unchecked'
  | 'is_empty';

export interface DbFilterRule {
  id: string;
  propId: string;
  op: DbFilterOperator;
  value: string;
}

export interface DbSortRule {
  id: string;
  propId: string;
  dir: 'asc' | 'desc';
}

export interface ResearchDatabase {
  id: string;
  name: string;
  icon: string;
  description: string;
  properties: DbPropertyDef[];
  rows: DbRowRecord[];
  activeView: NotionViewKind;
  groupByPropId: string;
  calendarDatePropId: string;
  ganttStartPropId: string;
  ganttEndPropId: string;
  ganttScale: 'weeks' | 'months' | 'quarter';
  calendarMonthIso: string;
  filterCombine: 'and' | 'or';
  filters: DbFilterRule[];
  sorts: DbSortRule[];
  searchQuery: string;
}

export interface NotionSuiteState {
  databases: ResearchDatabase[];
  activeDbId: string;
  peekRowId: string | null;
}

export interface OcclusionMaskRect {
  id: string;
  x: number; // percentage 0..100
  y: number; // percentage 0..100
  w: number; // percentage 2..100
  h: number; // percentage 2..100
  label: string;
}

export type OcclusionDiagramPreset =
  | 'transformer_attention'
  | 'iv_causal_dag'
  | 'euler_bellman'
  | 'prisma_flow'
  | 'custom_image';

export type AnkiFlagColor = 'none' | 'red' | 'orange' | 'green' | 'blue';

export interface AnkiCardExtraMeta {
  tags: string[];
  flag: AnkiFlagColor;
  suspended: boolean;
  buriedUntilDay: string | null; // YYYY-MM-DD
  docId?: string;
  docPage?: number;
  occlusionPreset?: OcclusionDiagramPreset;
  occlusionImageDataUrl?: string;
  occlusionRects?: OcclusionMaskRect[];
  activeMaskId?: string;
  hideAllGuessOne?: boolean;
  createdAtMs: number;
  lastReviewMs?: number;
}

export interface AnkiUndoSnapshot {
  cardSnapshot: SrsCardItem;
  metaSnapshot: AnkiCardExtraMeta;
  dayIso: string;
  prevDayCount: number;
}

export type AnkiSubView = 'study' | 'create' | 'browse' | 'stats' | 'sync';
export type AnkiCreatorKind = 'basic' | 'bidirectional' | 'cloze' | 'occlusion';

export interface AnkiSuiteState {
  decks: string[];
  selectedDeck: string; // 'ALL' or deck path
  subView: AnkiSubView;
  creatorKind: AnkiCreatorKind;
  desiredRetention: number; // 0.75 .. 0.97
  cards: SrsCardItem[];
  cardMeta: Record<string, AnkiCardExtraMeta>;
  reviewHistoryByDay: Record<string, number>; // YYYY-MM-DD -> count
  cramActive: boolean;
  cramDeck: string;
  cramTag: string;
  cramLeechesOnly: boolean;
  cramQueueIds: string[];
  browserQuery: string;
  browserFilter: 'all' | 'due' | 'new' | 'leech' | 'suspended' | 'flagged' | 'cloze' | 'occlusion';
  ankiConnectUrl: string;
  lastAnkiConnectLog: string;
}

export interface PersistedKnowledgeSuitesState {
  version: 1;
  activeSubSuite: KnowledgeSubSuite;
  obsidian: ObsidianVaultState;
  notion: NotionSuiteState;
  anki: AnkiSuiteState;
}

// ============================================================================
// DETERMINISTIC HELPERS, SEED DATA & LOCALSTORAGE PERSISTENCE
// ============================================================================
