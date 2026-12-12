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
  libraryId?: string;
  isCurrent?: () => boolean;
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

/** A user-defined frontmatter property value (Obsidian "Properties": text, list, number, checkbox, date). */
export type VaultPropType = 'text' | 'list' | 'number' | 'checkbox' | 'date';
export type VaultPropValue = string | number | boolean | string[];

export interface VaultNoteFrontmatter {
  tags: string[];
  aliases: string[];
  status: ZettelStatus;
  citekey: string;
  docId?: string;
  /** Extra typed properties beyond the built-in ones, in display order. */
  props?: Record<string, VaultPropValue>;
  propTypes?: Record<string, VaultPropType>;
}

export interface VaultNote {
  id: string;
  /** Present only when the source library is known. Never infer it from a citekey. */
  citationLibraryId?: string;
  citationSource?: 'draft' | 'snapshot' | 'literature';
  literatureSource?: import('./literature_source').LiteratureSource;
  proposedSource?: string;
  capturedPapers?: import('./bridge').CapturedPaper[];
  /** Source passages in a project draft. Offsets belong to this revision of body. */
  captured?: import('./writing_ranges').TextRange[];
  bindings?: import('./writing_ranges').CitationBinding[];
  title: string;
  folder: string;
  pinned: boolean;
  frontmatter: VaultNoteFrontmatter;
  body: string;
  createdAt: string;
  updatedAt: string;
  /** Id of the same note in the desktop SQLite store (kept in step so graph backlinks work). */
  nativeId?: string;
  /** For a note imported from Zotero: hash of the values it was imported with (see import_merge_core). */
  importHash?: string;
}

export interface JsonCanvasNode {
  citationLibraryId?: string;
  /** A captured source survives independently of any current local link. */
  sourceLibraryId?: string;
  sourceDocId?: string;
  sourceCitekey?: string;
  sourcePdfId?: string;
  sourcePage?: number;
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
  /** Kind label the classic Brainstorm tab shows on the card (IDEA, PAPER, THEME...). */
  kindTag?: string;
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
  /** Id of the same board in the desktop SQLite store (the classic Brainstorm board). */
  nativeId?: string;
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
  | 'formula'
  | 'text'
  | 'relation'
  | 'rollup';

/** How a rollup summarises the related rows' values (Notion's rollup "Calculate" menu). */
export type DbRollupFn =
  | 'show'
  | 'count'
  | 'count_values'
  | 'sum'
  | 'avg'
  | 'min'
  | 'max'
  | 'percent_checked'
  | 'earliest'
  | 'latest';

export type DbAggregationKind = 'none' | 'count' | 'sum' | 'avg' | 'min' | 'max' | 'percent_done';

export interface DbPropertyDef {
  id: string;
  name: string;
  type: DbPropertyType;
  options?: string[];
  formulaExpr?: string;
  aggregation?: DbAggregationKind;
  /** relation: the database whose rows this property links to (cell value = row ids). */
  relationDbId?: string;
  /** relation: the paired property on the other database that mirrors this one (two-way). */
  relationReversePropId?: string;
  /** rollup: which relation property to follow, which property to read there, and how to summarise. */
  rollupRelationPropId?: string;
  rollupTargetPropId?: string;
  rollupFn?: DbRollupFn;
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
  /** Empty for mixed or unverified clips. Undefined on ordinary rows. */
  memoPapers?: VaultNote['capturedPapers'];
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
  /** Kanban work-in-progress limits: group-by property id -> column option -> max cards. */
  wipLimits?: Record<string, Record<string, number>>;
}

export interface NotionSuiteState {
  databases: ResearchDatabase[];
  activeDbId: string;
  peekRowId: string | null;
  /** Pending Home confirmations. Kept separately from rows so deletion stays detectable. */
  pendingHomeRows?: Record<string, { databaseId: string; rowHash: string; taskHash: string }>;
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
  /** Anki "type in the answer": the learner types the back before revealing it. */
  typeAnswer?: boolean;
  /** GUID of the Anki note this card came from (.apkg import), so a re-import updates it. */
  ankiGuid?: string;
  /** Anki note id once the card has been sent to or pulled from Anki through AnkiConnect. */
  ankiNoteId?: number;
  /** Anki note modification time (seconds) at the last AnkiConnect sync, to detect edits made in Anki. */
  ankiMod?: number;
  /** Names of the Anki fields that hold this card's front and back. */
  ankiFrontField?: string;
  ankiBackField?: string;
  /** The front/back fields as Anki stored them (HTML), sent back unchanged while the text is unedited. */
  ankiFieldsHtml?: Record<string, string>;
  /** Other fields of the Anki note (name, HTML), kept so nothing is lost; never folded into the back. */
  ankiExtraFields?: [string, string][];
  /** Hash of front and back at the last sync, to tell local edits from edits made in Anki. */
  ankiSyncHash?: string;
}

export interface AnkiUndoSnapshot {
  /** The exact rated values, including the Knowledge restore they belong to. */
  after: string;
  cramQueueIds?: string[];
  cardSnapshot: SrsCardItem;
  metaSnapshot?: AnkiCardExtraMeta;
  dayIso: string;
  prevDayCount?: number;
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
  /** Changes on every successful suite mutation, including synchronous UI controls. */
  knowledgeRevision?: string;
  /** A replacement starts a new review history even if the restored cards match. */
  knowledgeRestoreId?: string;
  /** Last revision known to the shared writer if the latest change was synchronous.
   * Empty means no serialized save yet. Older profiles inherit knowledgeRevision. */
  knowledgeReceipt?: string;
  activeSubSuite: KnowledgeSubSuite;
  obsidian: ObsidianVaultState;
  notion: NotionSuiteState;
  anki: AnkiSuiteState;
  /** Desktop-store notes, cards and boards already adopted (`note:<id>`, `card:<id>`, `canvas:<id>`). */
  legacyImported?: string[];
  /** Set once the samples older releases shipped have been looked for and removed. */
  samplesPurged?: boolean;
}

// ============================================================================
// DETERMINISTIC HELPERS, SEED DATA & LOCALSTORAGE PERSISTENCE
// ============================================================================
