// ============================================================================
// Folio Studio — Unified Knowledge & Productivity Suites (100% Local-First)
// Integrates THREE flagship open-source research productivity suites:
//   1. Obsidian-Class Zettelkasten, Live Dataview Query Engine & JSONCanvas 1.0 Vault
//   2. Notion / AFFiNE-Class Multi-View Relational Research Databases (6 Views + Formulas)
//   3. Anki & FSRS-6 Spaced-Repetition Mastery Studio (Occlusion + Heatmap + AnkiConnect)
// ============================================================================

import type { DocRecord, SrsCardItem } from './bridge';
import katex from 'katex';

// ============================================================================
// 1. REQUIRED PUBLIC TYPES & 108-FEATURE CATALOG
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

export const KNOWLEDGE_SUITE_FEATURE_CATALOG: readonly {
  id: string;
  title: string;
  category: string;
}[] = [
  // --- Obsidian Vault, Zettelkasten, Dataview & JSONCanvas (38 features) ---
  { id: 'obs-01', title: 'Luhmann Slip-Box Folder Hierarchy (00 Inbox .. 40 Daily Lab Logs)', category: 'Obsidian Vault' },
  { id: 'obs-02', title: 'Custom Vault Folder Creation & Folder Reassignment', category: 'Obsidian Vault' },
  { id: 'obs-03', title: 'Note Pinning & Pinned Slip-Box Quick Access', category: 'Obsidian Vault' },
  { id: 'obs-04', title: '5 Scholarly Note Templates (Atomic Zettel, LitNote, MOC, Protocol, Lab Log)', category: 'Obsidian Vault' },
  { id: 'obs-05', title: 'Full-Text Vault Search & #Tag / Maturity Status Filtering', category: 'Obsidian Vault' },
  { id: 'obs-06', title: "Daily Research Note (Today's Lab Log) 1-Click Generator", category: 'Obsidian Vault' },
  { id: 'obs-07', title: 'Interactive Monthly Mini-Calendar Picker with Lab Log Activity Dots', category: 'Obsidian Vault' },
  { id: 'obs-08', title: 'Automatic Paper Reading Backlinks in Daily Lab Logs', category: 'Obsidian Vault' },
  { id: 'obs-09', title: 'Split Live Markdown Editor + Academic Preview Workspace Modes', category: 'Obsidian Vault' },
  { id: 'obs-10', title: 'Structured YAML Frontmatter Property Editor (tags, aliases, status, citekey)', category: 'Obsidian Vault' },
  { id: 'obs-11', title: 'Raw YAML Frontmatter Block Bidirectional Sync', category: 'Obsidian Vault' },
  { id: 'obs-12', title: 'Academic Markdown Formatting Toolbar (Bold, Highlight, Code, Math, Callout)', category: 'Obsidian Vault' },
  { id: 'obs-13', title: 'Interactive / Slash Command Palette (/callout, /dataview, /math, /cite, /table, /transclude)', category: 'Obsidian Vault' },
  { id: 'obs-14', title: 'Live [[WikiLinks]] Note & Alias Autocomplete Popover', category: 'Obsidian Vault' },
  { id: 'obs-15', title: 'Live [[@citekey]] Library Paper Autocomplete & Direct PDF Jump', category: 'Obsidian Vault' },
  { id: 'obs-16', title: 'Ghost WikiLink Creation (Click Unresolved [[Note]] to Instantiate Zettel)', category: 'Obsidian Vault' },
  { id: 'obs-17', title: '![[Note Name]] Live Block Transclusion with Recursive Cycle Guard', category: 'Obsidian Vault' },
  { id: 'obs-18', title: 'Scholarly Callout Blocks (> [!claim], [!evidence], [!warning], [!question], [!note], [!tip])', category: 'Obsidian Vault' },
  { id: 'obs-19', title: 'Live KaTeX Inline ($...$) & Display ($$...$$) Equation Rendering', category: 'Obsidian Vault' },
  { id: 'obs-20', title: 'Interactive Preview Task Checklists (- [ ] / - [x] Click-to-Toggle)', category: 'Obsidian Vault' },
  { id: 'obs-21', title: 'Live Obsidian Dataview TABLE Query Executor over Vault Notes', category: 'Dataview & Graph' },
  { id: 'obs-22', title: 'Live Obsidian Dataview LIST & TASK Query Executor', category: 'Dataview & Graph' },
  { id: 'obs-23', title: 'Cross-Corpus Dataview Queries Directly Against Library @Papers (ctx.docs)', category: 'Dataview & Graph' },
  { id: 'obs-24', title: 'Dataview WHERE Filtering (=, !=, >=, <=, contains) & SORT / LIMIT Clauses', category: 'Dataview & Graph' },
  { id: 'obs-25', title: 'Backlinks Inspector with Surrounding Context Snippets', category: 'Dataview & Graph' },
  { id: 'obs-26', title: 'Outgoing Links & Linked @Paper Provenance Inspector', category: 'Dataview & Graph' },
  { id: 'obs-27', title: 'Unlinked Mentions Detector Across Vault Notes & Paper Citekeys', category: 'Dataview & Graph' },
  { id: 'obs-28', title: '1-Click [Link] Button Converting Unlinked Text into [[WikiLink]] or [[@citekey]]', category: 'Dataview & Graph' },
  { id: 'obs-29', title: 'Interactive SVG Force-Directed Graph of Notes + @Papers + #Tags', category: 'Dataview & Graph' },
  { id: 'obs-30', title: 'Local 1-Hop & 2-Hop Ego-Neighborhood Graph Toggle', category: 'Dataview & Graph' },
  { id: 'obs-31', title: 'Orphan Zettel Detector & Graph Node Drag/Click Navigation', category: 'Dataview & Graph' },
  { id: 'obs-32', title: 'JSONCanvas 1.0 Infinite Visual Synthesis Board with Pan & Zoom', category: 'JSONCanvas' },
  { id: 'obs-33', title: 'Draggable & Corner-Resizable Vault Note Cards & @Paper Cards on Canvas', category: 'JSONCanvas' },
  { id: 'obs-34', title: '6-Palette Sticky Note Cards & Labeled Group Region Frames on Canvas', category: 'JSONCanvas' },
  { id: 'obs-35', title: 'Interactive Labeled Directed Edges (supports, contradicts, extends, cites)', category: 'JSONCanvas' },
  { id: 'obs-36', title: 'JSONCanvas 1.0 (.canvas) Export & Import Compliance', category: 'JSONCanvas' },
  { id: 'obs-37', title: 'Markdown (.md) Single Note & Multi-Note Vault Bundle Export / Import', category: 'Obsidian Vault' },
  { id: 'obs-38', title: '1-Click Literature Note Sync from Library Paper & Reader Highlights', category: 'Cross-Suite Bridge' },

  // --- Notion / AFFiNE Relational Research Databases (35 features) ---
  { id: 'not-01', title: 'Pre-Built Database 1: Publication & Revise-and-Resubmit (R&R) Pipeline', category: 'Notion Databases' },
  { id: 'not-02', title: 'Pre-Built Database 2: Experiments & Empirical Runs Ledger', category: 'Notion Databases' },
  { id: 'not-03', title: 'Pre-Built Database 3: Grants, Fellowships & Conference Deadlines', category: 'Notion Databases' },
  { id: 'not-04', title: 'Pre-Built Database 4: Peer-Review Referee Queue & Scoring Matrix', category: 'Notion Databases' },
  { id: 'not-05', title: 'Pre-Built Database 5: Qualitative Interview & IRB Case Tracker', category: 'Notion Databases' },
  { id: 'not-06', title: '+ New Custom Scholarly Database Creator with Custom Schema', category: 'Notion Databases' },
  { id: 'not-07', title: 'Dynamic Typed Property Schema Builder (+ Add Property Modal)', category: 'Notion Databases' },
  { id: 'not-08', title: 'Status, Priority & Single-Select Color-Coded Pill Properties', category: 'Notion Databases' },
  { id: 'not-09', title: 'Multi-Tag Property, Checkbox Property, Date Property & Numeric Property', category: 'Notion Databases' },
  { id: 'not-10', title: 'Interactive 1-5 Star Scholarly Rating Property', category: 'Notion Databases' },
  { id: 'not-11', title: '@Paper Relation Property Linking Database Rows Directly to ctx.docs PDFs', category: 'Notion Databases' },
  { id: 'not-12', title: 'Deterministic Formula Engine: daysUntil(Date) Live Deadline Countdown', category: 'Notion Databases' },
  { id: 'not-13', title: 'Deterministic Formula Engine: Weighted Score, Lift & Conditional Expressions', category: 'Notion Databases' },
  { id: 'not-14', title: 'View 1 — Spreadsheet Table Grid with Inline Cell Editing Across All Types', category: 'Database Views' },
  { id: 'not-15', title: 'Table Footer Column Aggregations (Count, Sum, Avg, Min, Max, % Done)', category: 'Database Views' },
  { id: 'not-16', title: 'View 2 — Kanban Board Grouped by Status or Priority with Column WIP Counts', category: 'Database Views' },
  { id: 'not-17', title: 'Kanban HTML5 Card Drag-and-Drop + 1-Click Left/Right Stage Move', category: 'Database Views' },
  { id: 'not-18', title: 'View 3 — Monthly Calendar Plotting Selectable Date Properties & Day Quick-Add', category: 'Database Views' },
  { id: 'not-19', title: 'View 4 — Gantt / Timeline Roadmap Bar Chart with Today Marker & Scale', category: 'Database Views' },
  { id: 'not-20', title: 'View 5 — Scholarly Gallery Cards with Excerpts, Formulas & Checklist Progress', category: 'Database Views' },
  { id: 'not-21', title: 'View 6 — Collapsible Grouped List View with Group Completion Ratios', category: 'Database Views' },
  { id: 'not-22', title: 'Multi-Condition Filter Builder (AND / OR Rules Across Typed Columns)', category: 'Database Views' },
  { id: 'not-23', title: 'Multi-Key Sort Builder (Ascending / Descending Chained Sorts)', category: 'Database Views' },
  { id: 'not-24', title: 'Instant Database Full-Row Keyword Filter Search', category: 'Database Views' },
  { id: 'not-25', title: 'Row Side-Peek Page Drawer with Full Property Inspector', category: 'Notion Databases' },
  { id: 'not-26', title: 'Per-Row Action Sub-Checklist Inside Side-Peek Page Drawer', category: 'Notion Databases' },
  { id: 'not-27', title: 'Per-Row Rich Markdown & KaTeX Research Memo Inside Side-Peek Drawer', category: 'Notion Databases' },
  { id: 'not-28', title: '1-Click Promote Database Row & Memo into Linked Obsidian Vault Note', category: 'Cross-Suite Bridge' },
  { id: 'not-29', title: 'RFC-4180 CSV Database Export & Quoted-Field CSV Import', category: 'Notion Databases' },
  { id: 'not-30', title: 'GitHub-Flavored Markdown Table Export for Manuscripts', category: 'Notion Databases' },
  { id: 'not-31', title: 'Full Database Schema + Rows JSON Export & Import', category: 'Notion Databases' },
  { id: 'not-32', title: 'Row Duplication & Quick-Add inside Any Kanban Column or Calendar Cell', category: 'Database Views' },
  { id: 'not-33', title: 'Cross-Database Upcoming Deadlines Aggregator for Start/Summary Telemetry', category: 'Cross-Suite Bridge' },
  { id: 'not-34', title: 'Quick-Capture Kanban Task Injection from Universal Top Bar', category: 'Cross-Suite Bridge' },
  { id: 'not-35', title: 'Direct Open Linked PDF from Table, Kanban, Gallery & Side-Peek', category: 'Cross-Suite Bridge' },

  // --- Anki & FSRS-6 Spaced-Repetition Mastery Studio (35 features) ---
  { id: 'ank-01', title: 'Hierarchical Parent::Child Deck Tree Explorer with Subdeck Rollups', category: 'Anki & FSRS-6' },
  { id: 'ank-02', title: 'Pre-Built Research::Core Claims, Methods & Econometrics, Definitions & Equations Decks', category: 'Anki & FSRS-6' },
  { id: 'ank-03', title: 'Custom Parent::Child Subdeck Creator & Per-Deck New / Learning / Due Counts', category: 'Anki & FSRS-6' },
  { id: 'ank-04', title: 'Authentic FSRS-6 21-Weight Power-Law Memory Scheduler (Stability & Difficulty)', category: 'Anki & FSRS-6' },
  { id: 'ank-05', title: 'Live Desired Retention Slider (75%..97%) Dynamically Rescaling Intervals', category: 'Anki & FSRS-6' },
  { id: 'ank-06', title: 'Card Creator 1 — Basic Academic Q&A Card with KaTeX Math & Paper Link', category: 'Anki & FSRS-6' },
  { id: 'ank-07', title: 'Card Creator 2 — Bidirectional Card Maker (Auto-Creates Forward + Reverse Cards)', category: 'Anki & FSRS-6' },
  { id: 'ank-08', title: 'Card Creator 3 — Cloze Deletion Studio ({{c1::answer::hint}}) with 1-Click Wrap Cloze', category: 'Anki & FSRS-6' },
  { id: 'ank-09', title: 'Card Creator 4 — Interactive Visual Image / Formula Occlusion Canvas Maker', category: 'Anki & FSRS-6' },
  { id: 'ank-10', title: 'Rubber-Band Drag Rectangle Mask Drawing Over Diagrams, Causal DAGs & Equations', category: 'Anki & FSRS-6' },
  { id: 'ank-11', title: '"Hide All, Guess One" Multi-Mask Occlusion Card Generator & Study Renderer', category: 'Anki & FSRS-6' },
  { id: 'ank-12', title: 'Custom Image Upload for Visual Diagram Occlusion Cards', category: 'Anki & FSRS-6' },
  { id: 'ank-13', title: '1-Click Auto-Generate Anki Deck from Any Library Paper Highlights & Abstract', category: 'Cross-Suite Bridge' },
  { id: 'ank-14', title: 'Clickable "↗ Open Source PDF (p. X)" Provenance Jump During Active Review', category: 'Cross-Suite Bridge' },
  { id: 'ank-15', title: 'Full FSRS Study Session with Again (1), Hard (2), Good (3), Easy (4) Shortcuts', category: 'Anki & FSRS-6' },
  { id: 'ank-16', title: 'Live Next-Interval Preview Badges on All 4 Rating Buttons', category: 'Anki & FSRS-6' },
  { id: 'ank-17', title: 'Undo Last Rating (Z) Full FSRS State & Streak Rollback Stack', category: 'Anki & FSRS-6' },
  { id: 'ank-18', title: 'Bury Card Until Tomorrow (B) & Suspend Card (S) Queue Controls', category: 'Anki & FSRS-6' },
  { id: 'ank-19', title: '4-Color Card Flagging (Red, Orange, Green, Blue) During Study & Browse', category: 'Anki & FSRS-6' },
  { id: 'ank-20', title: 'Automatic Leech Detector (lapses >= 4) with Leech Badge & Browser Filter', category: 'Anki & FSRS-6' },
  { id: 'ank-21', title: 'Custom Cram / Filtered Exam Mode (Study by Deck, Tag, Kind or Leeches Anytime)', category: 'Anki & FSRS-6' },
  { id: 'ank-22', title: '365-Day Review Contribution Heatmap with Daily Streak & Best Streak', category: 'Anki & FSRS-6' },
  { id: 'ank-23', title: '30-Day Due Forecast Stacked SVG Bar Chart', category: 'Anki & FSRS-6' },
  { id: 'ank-24', title: 'Interactive FSRS-6 Retrievability Decay Curve R(t, S) SVG Plot', category: 'Anki & FSRS-6' },
  { id: 'ank-25', title: 'Full Card Browser with Search, State/Leech/Flag Filters & Inline Editing', category: 'Anki & FSRS-6' },
  { id: 'ank-26', title: 'Anki Desktop Tab-Separated (.txt) Deck Export & Import', category: 'Anki & FSRS-6' },
  { id: 'ank-27', title: 'JSON .apkg-Manifest Full FSRS State & Occlusion Package Export / Import', category: 'Anki & FSRS-6' },
  { id: 'ank-28', title: 'AnkiConnect (127.0.0.1:8765) Live JSON-RPC v6 Deck & Note Push', category: 'Anki & FSRS-6' },
  { id: 'ank-29', title: 'Bidirectional Sync with Folio Bridge SrsCardItem[] Store (onMutateSrsCards)', category: 'Cross-Suite Bridge' },
  { id: 'ank-30', title: 'Universal Quick-Capture Bar (Fleeting Note / Kanban Task / Anki Cloze Card)', category: 'Cross-Suite Bridge' },
  { id: 'ank-31', title: 'Cross-Suite Summary Telemetry API (getKnowledgeSuiteSummaryMetrics)', category: 'Cross-Suite Bridge' },
  { id: 'ank-32', title: 'Interactive 108-Feature Catalog Inspector & Searchable Suite Audit Modal', category: 'Cross-Suite Bridge' },
  { id: 'ank-33', title: 'Full Knowledge Suite JSON Snapshot Backup & Restore', category: 'Cross-Suite Bridge' },
  { id: 'ank-34', title: 'FSRS-6 Stability & Difficulty Distribution Telemetry Cards', category: 'Anki & FSRS-6' },
  { id: 'ank-35', title: 'Promote Vault Highlight or Callout Claim Directly into FSRS Card', category: 'Cross-Suite Bridge' },
] as const;

// ============================================================================
// 2. INTERNAL PERSISTED STATE SCHEMA (`folio_knowledge_suites_v1`)
// ============================================================================

const STORAGE_KEY = 'folio_knowledge_suites_v1';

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
// 3. DETERMINISTIC HELPERS, SEED DATA & LOCALSTORAGE PERSISTENCE
// ============================================================================

const BUILTIN_VAULT_FOLDERS = [
  '00 Inbox / Fleeting',
  '10 Literature Notes',
  '20 Permanent Zettels',
  '30 MOCs & Outlines',
  '40 Daily Lab Logs',
];

function uid(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function offsetIsoDate(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function currentMonthIso(): string {
  return todayIsoDate().slice(0, 7);
}

function daysBetweenTodayAnd(isoDate: string): number | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return null;
  const target = new Date(`${isoDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date(`${todayIsoDate()}T00:00:00`);
  return Math.round((target.getTime() - now.getTime()) / 86_400_000);
}

function triggerTextDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function buildSeedObsidianState(): ObsidianVaultState {
  const today = todayIsoDate();
  const nowIso = new Date().toISOString();

  const notes: VaultNote[] = [
    {
      id: 'note-moc-causal',
      title: 'MOC — Scholarly Synthesis & Causal Inference',
      folder: '30 MOCs & Outlines',
      pinned: true,
      frontmatter: {
        tags: ['moc', 'econometrics', 'synthesis', 'causal-inference'],
        aliases: ['Causal MOC', 'Research Synthesis Hub'],
        status: 'evergreen',
        citekey: '',
      },
      body: `# Scholarly Synthesis & Causal Inference Hub

> [!note] Map of Content Overview
> Central slip-box index connecting permanent claims, identification strategies, and empirical literature across the vault.

## 1. Core Permanent Zettels
- [[Zettel 20a — Identification vs Estimation]] — separates structural estimands from finite-sample estimators.
- [[Zettel 20b — Variance-Weighted Attenuation]] — why staggered treatment timing distorts two-way fixed effects.
- [[LitNote — Attention & Retrieval Grounding]] — retrieval-augmented verification for scientific claims.

## 2. Live Vault Zettel Index (Dataview)
\`\`\`dataview
TABLE folder AS "Slip-Box", status AS "Maturity", citekey AS "Citekey"
FROM ""
WHERE status != "log"
SORT updatedAt DESC
\`\`\`

## 3. Live Library Paper Matrix (Dataview over \`@papers\`)
\`\`\`dataview
TABLE authors AS "Authors", year AS "Year", venue AS "Venue", rating AS "Rating", stage AS "Stage"
FROM @papers
SORT year DESC
LIMIT 8
\`\`\`

## 4. Transcluded Core Axiom
![[Zettel 20a — Identification vs Estimation]]
`,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'note-zettel-20a',
      title: 'Zettel 20a — Identification vs Estimation',
      folder: '20 Permanent Zettels',
      pinned: true,
      frontmatter: {
        tags: ['causal-inference', 'econometrics', 'methodology'],
        aliases: ['Identification vs Estimation', 'Structural Estimand'],
        status: 'evergreen',
        citekey: '',
      },
      body: `# Identification Precedes Finite-Sample Estimation

> [!claim] Fundamental Principle
> **Identification** asks whether the target causal parameter $\\theta_0$ is uniquely pinned down by the population distribution $P(Y, D, X)$ given infinite data, whereas **estimation** concerns sample variance, bias, and asymptotic normality.

In canonical Difference-in-Differences, the population estimand under parallel trends is:

$$\\tau_{ATT} = \\mathbb{E}[Y_{i,1}(1) - Y_{i,1}(0) \\mid D_i = 1] = (\\mathbb{E}[Y_{i,1} \\mid D_i=1] - \\mathbb{E}[Y_{i,0} \\mid D_i=1]) - (\\mathbb{E}[Y_{i,1} \\mid D_i=0] - \\mathbb{E}[Y_{i,0} \\mid D_i=0])$$

> [!evidence] Key Diagnostic Checklist
> - [x] Write down the target estimand $\\tau_{ATT}$ before choosing a regression specification
> - [x] Check overlap $0 < P(D_i = 1 \\mid X_i) < 1$ across covariate strata
> - [ ] Stress-test sensitivity to pre-trend violations in [[Zettel 20b — Variance-Weighted Attenuation]]

See also [[MOC — Scholarly Synthesis & Causal Inference]] for downstream empirical runs.`,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'note-zettel-20b',
      title: 'Zettel 20b — Variance-Weighted Attenuation',
      folder: '20 Permanent Zettels',
      pinned: false,
      frontmatter: {
        tags: ['causal-inference', 'twfe', 'econometrics'],
        aliases: ['TWFE Negative Weights', 'Variance-Weighted Attenuation'],
        status: 'budding',
        citekey: '',
      },
      body: `# Variance-Weighted Attenuation in Staggered Adoption

> [!warning] Negative Weighting Pitfall
> When treatment effects evolve dynamically over exposure time $e = t - G_i$, static Two-Way Fixed Effects uses already-treated cohorts as controls, introducing potentially negative weights $w_{g,t} < 0$.

For cohort $g$ observed at period $t$, the clean cohort-time average treatment effect is:

$$ATT(g, t) = \\mathbb{E}[Y_{i,t}(g) - Y_{i,t}(\\infty) \\mid G_i = g]$$

> [!question] Open Research Question
> How strongly does finite-sample cluster bootstrap coverage degrade when fewer than $M = 15$ treated clusters enter in the earliest cohort?

Links back to [[Zettel 20a — Identification vs Estimation]] and [[MOC — Scholarly Synthesis & Causal Inference]].`,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'note-lit-retrieval',
      title: 'LitNote — Attention & Retrieval Grounding',
      folder: '10 Literature Notes',
      pinned: false,
      frontmatter: {
        tags: ['literature-note', 'retrieval', 'transformers', 'grounding'],
        aliases: ['Attention & Retrieval Grounding'],
        status: 'literature',
        citekey: 'vaswani2017attention',
      },
      body: `# Literature Synthesis — Scaled Dot-Product Attention & Grounded Retrieval

> [!evidence] Architectural Equation
> Multi-head attention projects queries $Q$, keys $K$, and values $V$ across $h$ subspaces with scaling factor $1 / \\sqrt{d_k}$:

$$\\mathrm{Attention}(Q, K, V) = \\mathrm{softmax}\\!\\left(\\frac{Q K^T}{\\sqrt{d_k}}\\right) V$$

## Extracted Claims & Commentary
- Hybrid BM25 lexical + dense cosine retrieval prevents hallucinated citations when paired with verifiable sentence anchors.
- Connects methodologically to [[MOC — Scholarly Synthesis & Causal Inference]].`,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `note-daily-${today}`,
      title: `Lab Log ${today}`,
      folder: '40 Daily Lab Logs',
      pinned: false,
      frontmatter: {
        tags: ['daily-log', 'lab-notebook'],
        aliases: [`${today} Lab Log`],
        status: 'log',
        citekey: '',
      },
      body: `# Daily Research Lab Log — ${today}

> [!tip] Today's Scholarly Focus
> Synthesize identification diagnostics, triage R&R referee comments, and clear due FSRS-6 cards.

## Research Priorities
- [x] Audit assumptions in [[Zettel 20a — Identification vs Estimation]]
- [ ] Run cohort-time estimator robustness check for [[Zettel 20b — Variance-Weighted Attenuation]]
- [ ] Draft rebuttal table in Notion Publication Pipeline

## Recent Vault Notes (Live Dataview)
\`\`\`dataview
LIST
FROM #causal-inference
SORT title ASC
\`\`\`
`,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'note-fleeting-inbox',
      title: 'Fleeting — Referee Robustness Memo',
      folder: '00 Inbox / Fleeting',
      pinned: false,
      frontmatter: {
        tags: ['fleeting', 'referee-response'],
        aliases: [],
        status: 'seedling',
        citekey: '',
      },
      body: `# Fleeting Memo — Referee 2 Robustness Checks

Referee 2 asked us to clarify Identification vs Estimation in Section 3 and compare against Attention & Retrieval Grounding baselines.

Notice how Variance-Weighted Attenuation appears in plain text here so the Unlinked Mentions detector can link it in 1 click!`,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const seedCanvas: JsonCanvasBoard = {
    id: 'canvas-main-synthesis',
    title: 'Causal & Retrieval Synthesis Board',
    nodes: [
      {
        id: 'cnode-group-1',
        type: 'group',
        x: 40,
        y: 35,
        width: 540,
        height: 360,
        label: 'Identification & Econometric Theory',
        color: '4',
      },
      {
        id: 'cnode-note-20a',
        type: 'file',
        x: 70,
        y: 85,
        width: 230,
        height: 135,
        noteId: 'note-zettel-20a',
        file: 'Zettel 20a — Identification vs Estimation',
        color: '5',
      },
      {
        id: 'cnode-note-20b',
        type: 'file',
        x: 330,
        y: 85,
        width: 230,
        height: 135,
        noteId: 'note-zettel-20b',
        file: 'Zettel 20b — Variance-Weighted Attenuation',
        color: '2',
      },
      {
        id: 'cnode-sticky-1',
        type: 'text',
        x: 165,
        y: 255,
        width: 270,
        height: 115,
        text: '**Hypothesis H1**: Cohort-specific $ATT(g,t)$ eliminates negative TWFE weights when early adopters exhibit steep dynamic ramps.',
        color: '3',
      },
      {
        id: 'cnode-lit-1',
        type: 'file',
        x: 630,
        y: 110,
        width: 245,
        height: 150,
        noteId: 'note-lit-retrieval',
        file: 'LitNote — Attention & Retrieval Grounding',
        color: '6',
      },
    ],
    edges: [
      {
        id: 'cedge-1',
        fromNode: 'cnode-note-20a',
        toNode: 'cnode-note-20b',
        label: 'motivates estimator',
      },
      {
        id: 'cedge-2',
        fromNode: 'cnode-note-20b',
        toNode: 'cnode-sticky-1',
        label: 'testable implication',
      },
      {
        id: 'cedge-3',
        fromNode: 'cnode-lit-1',
        toNode: 'cnode-sticky-1',
        label: 'grounds evidence',
      },
    ],
  };

  return {
    folders: [...BUILTIN_VAULT_FOLDERS],
    notes,
    activeNoteId: 'note-moc-causal',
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
    canvases: [seedCanvas],
    activeCanvasId: seedCanvas.id,
    canvasZoom: 1,
    canvasPanX: 20,
    canvasPanY: 20,
  };
}

function buildSeedNotionDatabases(): NotionSuiteState {
  const nowIso = new Date().toISOString();

  // 1. Publication & R&R Pipeline
  const dbPubs: ResearchDatabase = {
    id: 'db-publications',
    name: 'Publication & R&R Pipeline',
    icon: '📝',
    description: 'Track manuscripts across drafting, submission, peer review, R&R rebuttals, and camera-ready deadlines.',
    properties: [
      { id: 'title', name: 'Title', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['Idea', 'Drafting', 'Submitted', 'Under Review', 'R&R', 'Accepted'],
        aggregation: 'none',
      },
      {
        id: 'priority',
        name: 'Priority',
        type: 'priority',
        options: ['Critical', 'High', 'Medium', 'Low'],
        aggregation: 'none',
      },
      {
        id: 'venue',
        name: 'Target Venue',
        type: 'select',
        options: ['Econometrica', 'NeurIPS', 'ACL', 'QJE', 'ICLR', 'Nature Mach. Intell.'],
        aggregation: 'none',
      },
      { id: 'start_date', name: 'Start Date', type: 'date', aggregation: 'min' },
      { id: 'deadline', name: 'Deadline', type: 'date', aggregation: 'min' },
      { id: 'odds', name: 'Accept Odds %', type: 'number', aggregation: 'avg' },
      { id: 'camera_ready', name: 'Checklist Ready', type: 'checkbox', aggregation: 'percent_done' },
      { id: 'impact', name: 'Impact', type: 'rating', aggregation: 'avg' },
      { id: 'paper_rel', name: 'Anchor @Paper', type: 'paper_relation', aggregation: 'none' },
      { id: 'days_left', name: 'Days Until Due', type: 'formula', formulaExpr: 'daysUntil(Deadline)', aggregation: 'min' },
      { id: 'tags', name: 'Tags', type: 'tags', aggregation: 'none' },
    ],
    rows: [
      {
        id: 'pub-row-1',
        cells: {
          title: 'Grounded Citation Verification with Hybrid BM25 + ColBERT',
          status: 'R&R',
          priority: 'Critical',
          venue: 'ACL',
          start_date: offsetIsoDate(-18),
          deadline: offsetIsoDate(9),
          odds: 78,
          camera_ready: false,
          impact: 5,
          paper_rel: '',
          tags: ['retrieval', 'grounding', 'rebuttal'],
        },
        notesMd: `### Referee Response Strategy\n- Address Reviewer 2 ablation on cross-encoder latency.\n- Verify $\\mathrm{Recall@10} \\ge 0.94$ across noisy OCR scans.`,
        checklist: [
          { id: 'chk-p1', text: 'Run OCR noise perturbation table', done: true },
          { id: 'chk-p2', text: 'Draft point-by-point R&R response letter', done: true },
          { id: 'chk-p3', text: 'Proofread Appendix C proofs', done: false },
        ],
        createdAt: nowIso,
      },
      {
        id: 'pub-row-2',
        cells: {
          title: 'Cohort-Weighted Identification under Staggered Policy Rollouts',
          status: 'Drafting',
          priority: 'High',
          venue: 'Econometrica',
          start_date: offsetIsoDate(-10),
          deadline: offsetIsoDate(24),
          odds: 52,
          camera_ready: false,
          impact: 5,
          paper_rel: '',
          tags: ['causal-inference', 'twfe'],
        },
        notesMd: `### Identification Proof Sketch\nConnects directly to [[Zettel 20a — Identification vs Estimation]].`,
        checklist: [
          { id: 'chk-p4', text: 'Monte Carlo cluster bootstrap simulation (N=5,000)', done: true },
          { id: 'chk-p5', text: 'Empirical replication on county panel', done: false },
        ],
        createdAt: nowIso,
      },
      {
        id: 'pub-row-3',
        cells: {
          title: 'Zero-Copy Local-First Scholarly Workspaces in Rust + WebView',
          status: 'Accepted',
          priority: 'Medium',
          venue: 'NeurIPS',
          start_date: offsetIsoDate(-35),
          deadline: offsetIsoDate(4),
          odds: 100,
          camera_ready: true,
          impact: 4,
          paper_rel: '',
          tags: ['systems', 'local-first'],
        },
        notesMd: `Camera-ready PDF and artifact Zenodo DOI verified.`,
        checklist: [
          { id: 'chk-p6', text: 'Upload camera-ready LaTeX archive', done: true },
          { id: 'chk-p7', text: 'Publish reproducibility package', done: true },
        ],
        createdAt: nowIso,
      },
    ],
    activeView: 'table',
    groupByPropId: 'status',
    calendarDatePropId: 'deadline',
    ganttStartPropId: 'start_date',
    ganttEndPropId: 'deadline',
    ganttScale: 'months',
    calendarMonthIso: currentMonthIso(),
    filterCombine: 'and',
    filters: [],
    sorts: [{ id: 's-pub-1', propId: 'deadline', dir: 'asc' }],
    searchQuery: '',
  };

  // 2. Experiments & Empirical Runs
  const dbExps: ResearchDatabase = {
    id: 'db-experiments',
    name: 'Experiments & Empirical Runs',
    icon: '🧪',
    description: 'Reproducible benchmark runs, econometric specifications, metrics, baseline deltas, and validation flags.',
    properties: [
      { id: 'title', name: 'Run / Hypothesis', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['Queued', 'Running', 'Completed', 'Validated', 'Failed'],
        aggregation: 'none',
      },
      {
        id: 'priority',
        name: 'Priority',
        type: 'priority',
        options: ['Critical', 'High', 'Medium', 'Low'],
        aggregation: 'none',
      },
      {
        id: 'dataset',
        name: 'Dataset',
        type: 'select',
        options: ['SciFact-Open', 'arXiv-25k', 'CPS-Panel', 'PubMedQA', 'Synthetic-DAG'],
        aggregation: 'none',
      },
      { id: 'start_date', name: 'Run Start', type: 'date', aggregation: 'min' },
      { id: 'end_date', name: 'Completed On', type: 'date', aggregation: 'max' },
      { id: 'metric', name: 'Primary Metric', type: 'number', aggregation: 'max' },
      { id: 'baseline', name: 'Baseline Metric', type: 'number', aggregation: 'avg' },
      { id: 'repro', name: 'Deterministic Seed', type: 'checkbox', aggregation: 'percent_done' },
      { id: 'quality', name: 'Rigor', type: 'rating', aggregation: 'avg' },
      { id: 'paper_rel', name: 'Baseline @Paper', type: 'paper_relation', aggregation: 'none' },
      {
        id: 'lift',
        name: 'Delta Pts',
        type: 'formula',
        formulaExpr: 'round((Primary Metric - Baseline Metric) * 100, 2)',
        aggregation: 'avg',
      },
      { id: 'tags', name: 'Tags', type: 'tags', aggregation: 'none' },
    ],
    rows: [
      {
        id: 'exp-row-1',
        cells: {
          title: 'Exp-14: Tantivy BM25F + Splade Reranker on SciFact',
          status: 'Validated',
          priority: 'High',
          dataset: 'SciFact-Open',
          start_date: offsetIsoDate(-8),
          end_date: offsetIsoDate(-5),
          metric: 0.894,
          baseline: 0.812,
          repro: true,
          quality: 5,
          paper_rel: '',
          tags: ['bm25', 'reranking'],
        },
        notesMd: `Seed \`42\`, 8 CPU threads, zero GPU dependency. Gain $+8.20$ nDCG@10 points.`,
        checklist: [{ id: 'chk-e1', text: 'Archive confusion matrix CSV', done: true }],
        createdAt: nowIso,
      },
      {
        id: 'exp-row-2',
        cells: {
          title: 'Exp-15: Sun-Abraham Interaction-Weighted Panel Estimator',
          status: 'Running',
          priority: 'Critical',
          dataset: 'CPS-Panel',
          start_date: offsetIsoDate(-2),
          end_date: offsetIsoDate(3),
          metric: 0.951,
          baseline: 0.884,
          repro: true,
          quality: 4,
          paper_rel: '',
          tags: ['panel', 'bootstrap'],
        },
        notesMd: `Wild cluster bootstrap $B = 9,999$ replications across 50 states.`,
        checklist: [
          { id: 'chk-e2', text: 'Verify pre-trend joint Wald F-test', done: true },
          { id: 'chk-e3', text: 'Export event-study confidence bands', done: false },
        ],
        createdAt: nowIso,
      },
    ],
    activeView: 'table',
    groupByPropId: 'status',
    calendarDatePropId: 'end_date',
    ganttStartPropId: 'start_date',
    ganttEndPropId: 'end_date',
    ganttScale: 'weeks',
    calendarMonthIso: currentMonthIso(),
    filterCombine: 'and',
    filters: [],
    sorts: [],
    searchQuery: '',
  };

  // 3. Grants, Fellowships & Conference Deadlines
  const dbGrants: ResearchDatabase = {
    id: 'db-grants',
    name: 'Grants, Fellowships & Conference Deadlines',
    icon: '🏛️',
    description: 'Funding proposals, NSF/ERC/Sloan grants, travel awards, CFP deadlines, and budget readiness.',
    properties: [
      { id: 'title', name: 'Opportunity / CFP', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['Scoping', 'Writing Proposal', 'Internal Review', 'Submitted', 'Awarded'],
        aggregation: 'none',
      },
      {
        id: 'priority',
        name: 'Priority',
        type: 'priority',
        options: ['Critical', 'High', 'Medium', 'Low'],
        aggregation: 'none',
      },
      {
        id: 'agency',
        name: 'Agency / Sponsor',
        type: 'select',
        options: ['NSF CISE', 'ERC Starting', 'Sloan Foundation', 'NIH NLM', 'ACM SIGMOD'],
        aggregation: 'none',
      },
      { id: 'open_date', name: 'Prep Start', type: 'date', aggregation: 'min' },
      { id: 'deadline', name: 'Submission Deadline', type: 'date', aggregation: 'min' },
      { id: 'amount', name: 'Budget USD', type: 'number', aggregation: 'sum' },
      { id: 'letters', name: 'Biosketches Ready', type: 'checkbox', aggregation: 'percent_done' },
      { id: 'fit', name: 'Program Fit', type: 'rating', aggregation: 'avg' },
      { id: 'paper_rel', name: 'Preliminary @Paper', type: 'paper_relation', aggregation: 'none' },
      {
        id: 'countdown',
        name: 'Days Remaining',
        type: 'formula',
        formulaExpr: 'daysUntil(Submission Deadline)',
        aggregation: 'min',
      },
      { id: 'tags', name: 'Tags', type: 'tags', aggregation: 'none' },
    ],
    rows: [
      {
        id: 'gr-row-1',
        cells: {
          title: 'NSF III Small: Verifiable Local-First Synthesis Engines',
          status: 'Writing Proposal',
          priority: 'Critical',
          agency: 'NSF CISE',
          open_date: offsetIsoDate(-14),
          deadline: offsetIsoDate(15),
          amount: 585000,
          letters: true,
          fit: 5,
          paper_rel: '',
          tags: ['nsf', 'open-source', 'synthesis'],
        },
        notesMd: `15-page Project Description + 2-page Data Management Plan.`,
        checklist: [
          { id: 'chk-g1', text: 'Finalize Broader Impacts evaluation rubric', done: true },
          { id: 'chk-g2', text: 'Sponsored Research budget sign-off', done: false },
        ],
        createdAt: nowIso,
      },
      {
        id: 'gr-row-2',
        cells: {
          title: 'Sloan Digital Infrastructure Grant — Open Citation Graphs',
          status: 'Scoping',
          priority: 'High',
          agency: 'Sloan Foundation',
          open_date: offsetIsoDate(2),
          deadline: offsetIsoDate(34),
          amount: 250000,
          letters: false,
          fit: 4,
          paper_rel: '',
          tags: ['infrastructure', 'citations'],
        },
        notesMd: `2-page Letter of Inquiry due first.`,
        checklist: [{ id: 'chk-g3', text: 'Draft 2-page LOI narrative', done: false }],
        createdAt: nowIso,
      },
    ],
    activeView: 'kanban',
    groupByPropId: 'status',
    calendarDatePropId: 'deadline',
    ganttStartPropId: 'open_date',
    ganttEndPropId: 'deadline',
    ganttScale: 'months',
    calendarMonthIso: currentMonthIso(),
    filterCombine: 'and',
    filters: [],
    sorts: [{ id: 's-gr-1', propId: 'deadline', dir: 'asc' }],
    searchQuery: '',
  };

  // 4. Peer-Review Referee Queue
  const dbReferee: ResearchDatabase = {
    id: 'db-referee',
    name: 'Peer-Review Referee Queue',
    icon: '⚖️',
    description: 'Invited journal & conference reviews, novelty/soundness rubrics, weighted overall scores, and due dates.',
    properties: [
      { id: 'title', name: 'Manuscript ID & Topic', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['Invited', 'Reading', 'Drafting Report', 'Submitted Review', 'Rebuttal Phase'],
        aggregation: 'none',
      },
      {
        id: 'priority',
        name: 'Priority',
        type: 'priority',
        options: ['Critical', 'High', 'Medium', 'Low'],
        aggregation: 'none',
      },
      {
        id: 'rec',
        name: 'Recommendation',
        type: 'select',
        options: ['Accept', 'Weak Accept', 'Minor Revision', 'Major Revision', 'Reject'],
        aggregation: 'none',
      },
      { id: 'assigned', name: 'Assigned Date', type: 'date', aggregation: 'min' },
      { id: 'due_date', name: 'Report Due', type: 'date', aggregation: 'min' },
      { id: 'novelty', name: 'Novelty (1-10)', type: 'number', aggregation: 'avg' },
      { id: 'soundness', name: 'Soundness (1-10)', type: 'number', aggregation: 'avg' },
      { id: 'done', name: 'Submitted', type: 'checkbox', aggregation: 'percent_done' },
      { id: 'confidence', name: 'Reviewer Confidence', type: 'rating', aggregation: 'avg' },
      { id: 'paper_rel', name: 'Prior Art @Paper', type: 'paper_relation', aggregation: 'none' },
      {
        id: 'weighted',
        name: 'Weighted Score',
        type: 'formula',
        formulaExpr: 'round(Novelty (1-10) * 0.4 + Soundness (1-10) * 0.6, 2)',
        aggregation: 'avg',
      },
      { id: 'tags', name: 'Tags', type: 'tags', aggregation: 'none' },
    ],
    rows: [
      {
        id: 'ref-row-1',
        cells: {
          title: 'ICLR #4812 — Sparse Mixture-of-Retrievers for Theorem Proving',
          status: 'Drafting Report',
          priority: 'High',
          rec: 'Weak Accept',
          assigned: offsetIsoDate(-12),
          due_date: offsetIsoDate(6),
          novelty: 8,
          soundness: 7,
          done: false,
          confidence: 4,
          paper_rel: '',
          tags: ['iclr', 'theorem-proving'],
        },
        notesMd: `Strong formal Lean4 evaluation; request baseline comparison on Isabelle benchmarks.`,
        checklist: [
          { id: 'chk-r1', text: 'Check Theorem 2 proof in Appendix A', done: true },
          { id: 'chk-r2', text: 'Write constructive minor weaknesses section', done: false },
        ],
        createdAt: nowIso,
      },
      {
        id: 'ref-row-2',
        cells: {
          title: 'JPE #2026-091 — Instrumental Variables with Weak Network Spillovers',
          status: 'Reading',
          priority: 'Medium',
          rec: 'Major Revision',
          assigned: offsetIsoDate(-5),
          due_date: offsetIsoDate(19),
          novelty: 9,
          soundness: 6,
          done: false,
          confidence: 5,
          paper_rel: '',
          tags: ['econometrics', 'iv-networks'],
        },
        notesMd: `Check exclusion restriction under higher-order adjacency degree heterogeneity.`,
        checklist: [{ id: 'chk-r3', text: 'Verify first-stage Kleibergen-Paap F-stat', done: false }],
        createdAt: nowIso,
      },
    ],
    activeView: 'table',
    groupByPropId: 'status',
    calendarDatePropId: 'due_date',
    ganttStartPropId: 'assigned',
    ganttEndPropId: 'due_date',
    ganttScale: 'months',
    calendarMonthIso: currentMonthIso(),
    filterCombine: 'and',
    filters: [],
    sorts: [{ id: 's-ref-1', propId: 'due_date', dir: 'asc' }],
    searchQuery: '',
  };

  // 5. Qualitative Interview & Case Tracker
  const dbQual: ResearchDatabase = {
    id: 'db-qualitative',
    name: 'Qualitative Interview & Case Tracker',
    icon: '🎙️',
    description: 'Field informants, IRB consent verification, transcript open/axial coding progress, and analytic memos.',
    properties: [
      { id: 'title', name: 'Case / Informant Code', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['Recruiting', 'Scheduled', 'Transcribed', 'Open Coded', 'Axial Coded'],
        aggregation: 'none',
      },
      {
        id: 'priority',
        name: 'Priority',
        type: 'priority',
        options: ['Critical', 'High', 'Medium', 'Low'],
        aggregation: 'none',
      },
      {
        id: 'cohort',
        name: 'Site / Cohort',
        type: 'select',
        options: ['Principal Investigators', 'Postdoctoral Fellows', 'Research Librarians', 'Clinicians'],
        aggregation: 'none',
      },
      { id: 'session_date', name: 'Interview Date', type: 'date', aggregation: 'min' },
      { id: 'followup_date', name: 'Member-Check Date', type: 'date', aggregation: 'max' },
      { id: 'duration', name: 'Duration Min', type: 'number', aggregation: 'sum' },
      { id: 'irb_ok', name: 'IRB Consent Signed', type: 'checkbox', aggregation: 'percent_done' },
      { id: 'richness', name: 'Thematic Depth', type: 'rating', aggregation: 'avg' },
      { id: 'paper_rel', name: 'Codebook @Paper', type: 'paper_relation', aggregation: 'none' },
      {
        id: 'coding_hrs',
        name: 'Est Coding Hrs',
        type: 'formula',
        formulaExpr: 'round(Duration Min / 15, 1)',
        aggregation: 'sum',
      },
      { id: 'tags', name: 'Emergent Codes', type: 'tags', aggregation: 'none' },
    ],
    rows: [
      {
        id: 'qual-row-1',
        cells: {
          title: 'Case P-01 — Biomedical Systematic Review Lead',
          status: 'Axial Coded',
          priority: 'High',
          cohort: 'Principal Investigators',
          session_date: offsetIsoDate(-21),
          followup_date: offsetIsoDate(-7),
          duration: 65,
          irb_ok: true,
          richness: 5,
          paper_rel: '',
          tags: ['provenance-anxiety', 'screening-fatigue'],
        },
        notesMd: `Key quote (14:22): *"If I cannot jump back to the exact paragraph in the PDF within two seconds, I don't trust the summary table."*`,
        checklist: [
          { id: 'chk-q1', text: 'De-identify institutional names', done: true },
          { id: 'chk-q2', text: 'Link axial code to synthesis matrix', done: true },
        ],
        createdAt: nowIso,
      },
      {
        id: 'qual-row-2',
        cells: {
          title: 'Case L-04 — University Data Curation Librarian',
          status: 'Transcribed',
          priority: 'Medium',
          cohort: 'Research Librarians',
          session_date: offsetIsoDate(-4),
          followup_date: offsetIsoDate(11),
          duration: 50,
          irb_ok: true,
          richness: 4,
          paper_rel: '',
          tags: ['bibtex-hygiene', 'archival-cas'],
        },
        notesMd: `Highlighted broken DOI links and duplicate preprints across lab shared drives.`,
        checklist: [{ id: 'chk-q3', text: 'Complete first-pass open coding', done: false }],
        createdAt: nowIso,
      },
    ],
    activeView: 'table',
    groupByPropId: 'status',
    calendarDatePropId: 'session_date',
    ganttStartPropId: 'session_date',
    ganttEndPropId: 'followup_date',
    ganttScale: 'months',
    calendarMonthIso: currentMonthIso(),
    filterCombine: 'and',
    filters: [],
    sorts: [],
    searchQuery: '',
  };

  return {
    databases: [dbPubs, dbExps, dbGrants, dbReferee, dbQual],
    activeDbId: dbPubs.id,
    peekRowId: null,
  };
}

function buildSeedAnkiState(): AnkiSuiteState {
  const now = Date.now();
  const dayMs = 86_400_000;

  const cards: SrsCardItem[] = [
    {
      id: 'anki-seed-1',
      deck_id: 'Research::Core Claims',
      source_anchor_id: null,
      card_kind: 'cloze',
      source_label: 'Causal Inference Core',
      front:
        'Under staggered treatment adoption, static TWFE regressions can assign {{c1::negative weights::sign problem}} to cohort-time treatment effects when {{c2::treatment effects vary dynamically over exposure time}}.',
      back:
        'Sun & Abraham (2021) / Callaway & Sant’Anna (2021): use cohort-time $ATT(g,t)$ estimators with never-treated or not-yet-treated clean comparison groups.',
      stability: 6.4,
      difficulty: 5.2,
      reps: 3,
      lapses: 0,
      state: 2,
      due_at_ms: now - 3600_000, // due now
    },
    {
      id: 'anki-seed-2',
      deck_id: 'Research::Definitions & Equations',
      source_anchor_id: null,
      card_kind: 'math_formula',
      source_label: 'Transformer Architecture',
      front: 'State the **Scaled Dot-Product Attention** matrix equation and explain why the $\\frac{1}{\\sqrt{d_k}}$ scaling factor is necessary.',
      back: '$$\\mathrm{Attention}(Q,K,V) = \\mathrm{softmax}\\!\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right)V$$\nFor large $d_k$, dot products grow in variance ($\\propto d_k$), pushing softmax into regions with vanishingly small gradients.',
      stability: 4.1,
      difficulty: 4.8,
      reps: 2,
      lapses: 0,
      state: 2,
      due_at_ms: now - 1800_000, // due now
    },
    {
      id: 'anki-seed-3',
      deck_id: 'Research::Methods & Econometrics',
      source_anchor_id: null,
      card_kind: 'basic',
      source_label: 'Instrumental Variables',
      front: 'What are the two core structural assumptions required for a valid **Instrumental Variable** $Z_i$ identifying the Local Average Treatment Effect (LATE)?',
      back: '1. **Relevance + Monotonicity**: $\\mathrm{Cov}(Z_i, D_i) \\neq 0$ and $D_i(1) \\ge D_i(0)$ a.s.\n2. **Exclusion + Independence**: $(Y_i(d, z) = Y_i(d))$ and $Z_i \\perp\\!\\!\\!\\perp (Y_i(1), Y_i(0), D_i(1), D_i(0))$.',
      stability: 0,
      difficulty: 5.5,
      reps: 0,
      lapses: 0,
      state: 0, // New card
      due_at_ms: now,
    },
    {
      id: 'anki-seed-4',
      deck_id: 'Research::Definitions & Equations',
      source_anchor_id: null,
      card_kind: 'image_occlusion',
      source_label: 'IV Causal DAG Occlusion',
      front: 'Identify the masked causal mechanism in the **Instrumental Variables DAG** ("Hide All, Guess One"):',
      back: '**Exclusion Restriction ($Z \\nrightarrow Y$ directly)**: Instrument $Z$ affects outcome $Y$ solely through endogenous treatment $D$, blocking unobserved confounder $U$.',
      stability: 2.3,
      difficulty: 6.8,
      reps: 5,
      lapses: 4, // Demonstrates Leech detector (lapses >= 4)!
      state: 2,
      due_at_ms: now - 600_000,
      occlusion_labels: ['Instrument Z', 'Treatment D (Endogenous)', 'Unobserved Confounder U'],
    },
    {
      id: 'anki-seed-5',
      deck_id: 'Research::Core Claims',
      source_anchor_id: null,
      card_kind: 'cloze',
      source_label: 'FSRS-6 Memory Law',
      front:
        'In FSRS-6, memory **Stability** $S$ is defined as the storage interval (in days) at which retrievability $R(t, S)$ decays to {{c1::90% (R = 0.90)::retention benchmark}}.',
      back: 'Power-law forgetting curve: $R(t, S) = (1 + \\text{factor} \\cdot t / S)^{-w_{20}}$ where $R(S, S) = 0.90$.',
      stability: 9.5,
      difficulty: 4.2,
      reps: 4,
      lapses: 0,
      state: 2,
      due_at_ms: now + 3 * dayMs, // upcoming forecast
    },
    {
      id: 'anki-seed-6',
      deck_id: 'Research::Methods & Econometrics',
      source_anchor_id: null,
      card_kind: 'basic',
      source_label: 'Multiple Hypothesis Testing',
      front: 'How does the **Benjamini–Hochberg (BH)** step-up procedure control the False Discovery Rate (FDR) at level $q$ across $m$ tests?',
      back: 'Sort $p$-values $p_{(1)} \\le \\dots \\le p_{(m)}$, find largest $k$ such that $p_{(k)} \\le \\frac{k}{m} q$, and reject all $H_{(1)} \\dots H_{(k)}$.',
      stability: 12.0,
      difficulty: 5.0,
      reps: 4,
      lapses: 1,
      state: 2,
      due_at_ms: now + 7 * dayMs,
    },
  ];

  const cardMeta: Record<string, AnkiCardExtraMeta> = {
    'anki-seed-1': {
      tags: ['econometrics', 'twfe', 'causal'],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: now - 14 * dayMs,
      lastReviewMs: now - 6 * dayMs,
    },
    'anki-seed-2': {
      tags: ['transformers', 'attention', 'equations'],
      flag: 'blue',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: now - 10 * dayMs,
      lastReviewMs: now - 4 * dayMs,
    },
    'anki-seed-3': {
      tags: ['iv', 'late', 'causal'],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: now - 2 * dayMs,
    },
    'anki-seed-4': {
      tags: ['dag', 'occlusion', 'iv'],
      flag: 'orange',
      suspended: false,
      buriedUntilDay: null,
      occlusionPreset: 'iv_causal_dag',
      occlusionRects: [
        { id: 'mask-1', x: 8, y: 42, w: 22, h: 24, label: 'Instrument Z' },
        { id: 'mask-2', x: 40, y: 42, w: 24, h: 24, label: 'Treatment D' },
        { id: 'mask-3', x: 54, y: 8, w: 26, h: 22, label: 'Confounder U' },
      ],
      activeMaskId: 'mask-2',
      hideAllGuessOne: true,
      createdAtMs: now - 20 * dayMs,
      lastReviewMs: now - 2 * dayMs,
    },
    'anki-seed-5': {
      tags: ['fsrs', 'memory'],
      flag: 'green',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: now - 18 * dayMs,
      lastReviewMs: now - 5 * dayMs,
    },
    'anki-seed-6': {
      tags: ['statistics', 'fdr'],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: now - 25 * dayMs,
      lastReviewMs: now - 5 * dayMs,
    },
  };

  // Seed realistic scholarly review history across recent weeks (creates an active 7-day streak!)
  const reviewHistoryByDay: Record<string, number> = {};
  for (let d = 0; d < 120; d++) {
    if (d <= 6) {
      reviewHistoryByDay[offsetIsoDate(-d)] = 8 + ((d * 5 + 3) % 14);
    } else if (d % 3 !== 0) {
      reviewHistoryByDay[offsetIsoDate(-d)] = 4 + ((d * 7) % 18);
    }
  }

  return {
    decks: [
      'Research',
      'Research::Core Claims',
      'Research::Methods & Econometrics',
      'Research::Definitions & Equations',
    ],
    selectedDeck: 'ALL',
    subView: 'study',
    creatorKind: 'cloze',
    desiredRetention: 0.9,
    cards,
    cardMeta,
    reviewHistoryByDay,
    cramActive: false,
    cramDeck: 'ALL',
    cramTag: '',
    cramLeechesOnly: false,
    cramQueueIds: [],
    browserQuery: '',
    browserFilter: 'all',
    ankiConnectUrl: 'http://127.0.0.1:8765',
    lastAnkiConnectLog: 'Ready to push decks or notes to Anki Desktop via AnkiConnect v6 (127.0.0.1:8765).',
  };
}

function createDefaultState(): PersistedKnowledgeSuitesState {
  return {
    version: 1,
    activeSubSuite: 'obsidian',
    obsidian: buildSeedObsidianState(),
    notion: buildSeedNotionDatabases(),
    anki: buildSeedAnkiState(),
  };
}

let cachedSuiteState: PersistedKnowledgeSuitesState | null = null;
let activeMount: { container: HTMLElement; ctx: KnowledgeSuiteCtx } | null = null;
let cleanupWindowKeydown: (() => void) | null = null;
const ankiUndoStack: AnkiUndoSnapshot[] = [];

function loadSuiteState(): PersistedKnowledgeSuitesState {
  if (cachedSuiteState) return cachedSuiteState;
  const fallback = createDefaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedSuiteState = fallback;
      saveSuiteState(fallback);
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedKnowledgeSuitesState>;
    const merged: PersistedKnowledgeSuitesState = {
      version: 1,
      activeSubSuite:
        parsed.activeSubSuite === 'notion' || parsed.activeSubSuite === 'anki'
          ? parsed.activeSubSuite
          : 'obsidian',
      obsidian: {
        ...fallback.obsidian,
        ...(parsed.obsidian ?? {}),
        folders:
          Array.isArray(parsed.obsidian?.folders) && parsed.obsidian.folders.length > 0
            ? parsed.obsidian.folders
            : fallback.obsidian.folders,
        notes:
          Array.isArray(parsed.obsidian?.notes) && parsed.obsidian.notes.length > 0
            ? parsed.obsidian.notes
            : fallback.obsidian.notes,
        canvases:
          Array.isArray(parsed.obsidian?.canvases) && parsed.obsidian.canvases.length > 0
            ? parsed.obsidian.canvases
            : fallback.obsidian.canvases,
      },
      notion: {
        ...fallback.notion,
        ...(parsed.notion ?? {}),
        databases:
          Array.isArray(parsed.notion?.databases) && parsed.notion.databases.length > 0
            ? parsed.notion.databases
            : fallback.notion.databases,
      },
      anki: {
        ...fallback.anki,
        ...(parsed.anki ?? {}),
        decks:
          Array.isArray(parsed.anki?.decks) && parsed.anki.decks.length > 0
            ? parsed.anki.decks
            : fallback.anki.decks,
        cards:
          Array.isArray(parsed.anki?.cards) && parsed.anki.cards.length > 0
            ? parsed.anki.cards
            : fallback.anki.cards,
        cardMeta: parsed.anki?.cardMeta ?? fallback.anki.cardMeta,
        reviewHistoryByDay: parsed.anki?.reviewHistoryByDay ?? fallback.anki.reviewHistoryByDay,
      },
    };
    cachedSuiteState = merged;
    return merged;
  } catch {
    cachedSuiteState = fallback;
    return fallback;
  }
}

function saveSuiteState(state: PersistedKnowledgeSuitesState): void {
  cachedSuiteState = state;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in ephemeral sandboxes
  }
}

function refreshActiveMountIfConnected(): void {
  if (activeMount && activeMount.container.isConnected) {
    renderKnowledgeProductivitySuiteTab(activeMount.container, activeMount.ctx);
  }
}

// ============================================================================
// 4. IDEMPOTENT THEME-NATIVE STYLESHEET (`<style id="folio-knowledge-suites-styles">`)
// ============================================================================

function ensureKnowledgeSuiteStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('folio-knowledge-suites-styles')) return;
  const style = document.createElement('style');
  style.id = 'folio-knowledge-suites-styles';
  style.textContent = `
    .fks-root {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 640px;
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      font-size: 13px;
      line-height: 1.48;
      overflow: hidden;
      border-radius: 6px;
    }
    .fks-topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      background: var(--q-light, #f8f2de);
      border-bottom: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 28%, transparent);
    }
    .fks-suite-tabs {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .fks-suite-tab {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      border-radius: 6px;
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 26%, transparent);
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      font-weight: 600;
      font-size: 12.5px;
      cursor: pointer;
      transition: background 0.14s ease, border-color 0.14s ease;
    }
    .fks-suite-tab:hover {
      background: color-mix(in srgb, var(--q-base, #a8c8bb) 35%, var(--q-surface, #f8f5ee));
    }
    .fks-suite-tab.is-active {
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 16%, var(--q-base, #a8c8bb));
      border-color: var(--q-link, #2c4f9e);
      color: var(--q-text, #2a2420);
      box-shadow: inset 0 -2px 0 var(--q-link, #2c4f9e);
    }
    .fks-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 14%, var(--q-surface, #f8f5ee));
      color: var(--q-link, #2c4f9e);
      border: 1px solid color-mix(in srgb, var(--q-link, #2c4f9e) 28%, transparent);
    }
    .fks-badge-warn {
      background: color-mix(in srgb, #d97706 16%, var(--q-surface, #f8f5ee));
      color: color-mix(in srgb, #b45309 80%, var(--q-text, #2a2420));
      border-color: color-mix(in srgb, #d97706 38%, transparent);
    }
    .fks-badge-ok {
      background: color-mix(in srgb, #059669 16%, var(--q-surface, #f8f5ee));
      color: color-mix(in srgb, #047857 82%, var(--q-text, #2a2420));
      border-color: color-mix(in srgb, #059669 38%, transparent);
    }
    .fks-badge-danger {
      background: color-mix(in srgb, #dc2626 16%, var(--q-surface, #f8f5ee));
      color: color-mix(in srgb, #b91c1c 84%, var(--q-text, #2a2420));
      border-color: color-mix(in srgb, #dc2626 38%, transparent);
    }
    .fks-quickbar {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .fks-input, .fks-select, .fks-textarea {
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 30%, transparent);
      border-radius: 5px;
      padding: 4px 8px;
      font-size: 12px;
      font-family: inherit;
    }
    .fks-input:focus, .fks-select:focus, .fks-textarea:focus {
      outline: 2px solid color-mix(in srgb, var(--q-link, #2c4f9e) 45%, transparent);
      border-color: var(--q-link, #2c4f9e);
    }
    .fks-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 9px;
      border-radius: 5px;
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 28%, transparent);
      background: var(--q-light, #f8f2de);
      color: var(--q-text, #2a2420);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
    }
    .fks-btn:hover {
      background: color-mix(in srgb, var(--q-base, #a8c8bb) 42%, var(--q-light, #f8f2de));
    }
    .fks-btn-primary {
      background: var(--q-link, #2c4f9e);
      color: var(--q-on-link, #ffffff);
      border-color: var(--q-link, #2c4f9e);
      font-weight: 600;
    }
    .fks-btn-primary:hover {
      filter: brightness(1.08);
      background: var(--q-link, #2c4f9e);
    }
    .fks-btn-xs {
      padding: 2px 6px;
      font-size: 11px;
      border-radius: 4px;
    }
    .fks-body {
      flex: 1;
      display: flex;
      min-height: 0;
      overflow: hidden;
    }
    /* --- Three-column & Split Panes --- */
    .fks-sidebar {
      width: 256px;
      min-width: 215px;
      max-width: 310px;
      display: flex;
      flex-direction: column;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 55%, var(--q-surface, #f8f5ee));
      border-right: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 22%, transparent);
      overflow-y: auto;
      padding: 8px;
      gap: 8px;
    }
    .fks-main {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
      background: var(--q-surface, #f8f5ee);
    }
    .fks-inspector {
      width: 286px;
      min-width: 240px;
      display: flex;
      flex-direction: column;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 42%, var(--q-surface, #f8f5ee));
      border-left: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 22%, transparent);
      overflow-y: auto;
      padding: 10px;
      gap: 10px;
    }
    .fks-subbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px;
      padding: 6px 10px;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 68%, var(--q-surface, #f8f5ee));
      border-bottom: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent);
    }
    .fks-section-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--q-muted, #4a433c);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
    }
    .fks-tree-folder {
      margin-bottom: 4px;
    }
    .fks-tree-folder-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 6px;
      border-radius: 4px;
      font-weight: 600;
      font-size: 12px;
      color: var(--q-muted, #4a433c);
      background: color-mix(in srgb, var(--q-veryverydark, #2a2420) 6%, transparent);
    }
    .fks-note-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      padding: 5px 8px;
      margin-top: 2px;
      border-radius: 5px;
      cursor: pointer;
      font-size: 12px;
      color: var(--q-text, #2a2420);
      border: 1px solid transparent;
    }
    .fks-note-item:hover {
      background: color-mix(in srgb, var(--q-base, #a8c8bb) 28%, transparent);
    }
    .fks-note-item.is-active {
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 15%, var(--q-surface, #f8f5ee));
      border-color: color-mix(in srgb, var(--q-link, #2c4f9e) 42%, transparent);
      font-weight: 600;
    }
    /* --- Mini Calendar --- */
    .fks-minical {
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent);
      border-radius: 6px;
      padding: 6px;
      background: var(--q-surface, #f8f5ee);
    }
    .fks-minical-grid {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      gap: 2px;
      text-align: center;
      font-size: 10.5px;
      margin-top: 4px;
    }
    .fks-minical-day {
      padding: 3px 0;
      border-radius: 4px;
      cursor: pointer;
      position: relative;
      border: none;
      background: transparent;
      color: var(--q-text, #2a2420);
      font-size: 10.5px;
    }
    .fks-minical-day:hover {
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 18%, transparent);
    }
    .fks-minical-day.is-today {
      font-weight: 700;
      outline: 1px solid var(--q-link, #2c4f9e);
    }
    .fks-minical-day.has-log::after {
      content: '';
      display: block;
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: var(--q-link, #2c4f9e);
      margin: 1px auto 0;
    }
    /* --- Split Editor & Academic Preview --- */
    .fks-split-panes {
      flex: 1;
      display: flex;
      min-height: 0;
      overflow: hidden;
    }
    .fks-editor-col {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
      border-right: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent);
      position: relative;
    }
    .fks-editor-textarea {
      flex: 1;
      width: 100%;
      resize: none;
      border: none;
      padding: 14px 16px;
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12.8px;
      line-height: 1.62;
      box-sizing: border-box;
    }
    .fks-editor-textarea:focus {
      outline: none;
    }
    .fks-preview-col {
      flex: 1;
      min-width: 0;
      overflow-y: auto;
      padding: 16px 20px;
      background: color-mix(in srgb, var(--q-verylight, #fbf8f1) 65%, var(--q-surface, #f8f5ee));
    }
    .fks-fm-box {
      padding: 8px 12px;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 52%, var(--q-surface, #f8f5ee));
      border-bottom: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 18%, transparent);
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .fks-popover {
      position: absolute;
      left: 16px;
      top: 44px;
      z-index: 35;
      width: min(380px, calc(100% - 32px));
      max-height: 250px;
      overflow-y: auto;
      background: var(--q-surface, #f8f5ee);
      border: 1px solid var(--q-link, #2c4f9e);
      border-radius: 7px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
      padding: 6px;
    }
    .fks-popover-item {
      display: flex;
      flex-direction: column;
      width: 100%;
      text-align: left;
      padding: 5px 8px;
      border: none;
      background: transparent;
      color: var(--q-text, #2a2420);
      border-radius: 4px;
      cursor: pointer;
      font-size: 12px;
    }
    .fks-popover-item:hover {
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 16%, transparent);
    }
    /* --- Rendered Callouts, WikiLinks, Transclusions & Dataview --- */
    .fks-md h1, .fks-md h2, .fks-md h3 {
      margin: 0.7em 0 0.35em;
      line-height: 1.28;
    }
    .fks-md h1 { font-size: 1.38em; border-bottom: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 16%, transparent); padding-bottom: 4px; }
    .fks-md h2 { font-size: 1.16em; }
    .fks-md h3 { font-size: 1.04em; }
    .fks-md p { margin: 0.45em 0; }
    .fks-wikilink {
      color: var(--q-link, #2c4f9e);
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 11%, transparent);
      padding: 1px 5px;
      border-radius: 4px;
      text-decoration: none;
      font-weight: 600;
      cursor: pointer;
      border-bottom: 1px dashed color-mix(in srgb, var(--q-link, #2c4f9e) 55%, transparent);
    }
    .fks-wikilink.is-missing {
      opacity: 0.78;
      border-bottom-style: dotted;
    }
    .fks-citekey-link {
      color: color-mix(in srgb, #0d9488 80%, var(--q-link, #2c4f9e));
      background: color-mix(in srgb, #0d9488 14%, transparent);
      padding: 1px 6px;
      border-radius: 4px;
      font-weight: 600;
      cursor: pointer;
    }
    .fks-callout {
      margin: 10px 0;
      padding: 9px 12px;
      border-left: 4px solid var(--q-link, #2c4f9e);
      border-radius: 5px;
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 9%, var(--q-surface, #f8f5ee));
    }
    .fks-callout-claim { border-left-color: #2563eb; background: color-mix(in srgb, #2563eb 10%, var(--q-surface, #f8f5ee)); }
    .fks-callout-evidence { border-left-color: #059669; background: color-mix(in srgb, #059669 10%, var(--q-surface, #f8f5ee)); }
    .fks-callout-warning { border-left-color: #d97706; background: color-mix(in srgb, #d97706 11%, var(--q-surface, #f8f5ee)); }
    .fks-callout-question { border-left-color: #7c3aed; background: color-mix(in srgb, #7c3aed 10%, var(--q-surface, #f8f5ee)); }
    .fks-callout-title {
      font-weight: 700;
      font-size: 12px;
      margin-bottom: 4px;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .fks-transclude {
      margin: 10px 0;
      padding: 10px 12px;
      border: 1px solid color-mix(in srgb, var(--q-link, #2c4f9e) 35%, transparent);
      border-left: 3px solid var(--q-link, #2c4f9e);
      border-radius: 6px;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 45%, var(--q-surface, #f8f5ee));
    }
    .fks-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      margin: 8px 0;
    }
    .fks-table th, .fks-table td {
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 22%, transparent);
      padding: 5px 8px;
      text-align: left;
      vertical-align: middle;
    }
    .fks-table th {
      background: color-mix(in srgb, var(--q-light, #f8f2de) 75%, var(--q-surface, #f8f5ee));
      font-weight: 700;
      color: var(--q-text, #2a2420);
    }
    .fks-table tfoot td {
      background: color-mix(in srgb, var(--q-light, #f8f2de) 55%, var(--q-surface, #f8f5ee));
      font-weight: 600;
    }
    /* --- JSONCanvas 1.0 Infinite Board --- */
    .fks-canvas-viewport {
      flex: 1;
      position: relative;
      overflow: hidden;
      background-color: var(--q-surface, #f8f5ee);
      background-image: radial-gradient(color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent) 1px, transparent 1px);
      background-size: 20px 20px;
      user-select: none;
    }
    .fks-canvas-stage {
      position: absolute;
      left: 0;
      top: 0;
      width: 2600px;
      height: 1800px;
      transform-origin: 0 0;
    }
    .fks-cnode {
      position: absolute;
      border-radius: 8px;
      border: 1.5px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 34%, transparent);
      background: var(--q-surface, #f8f5ee);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-sizing: border-box;
    }
    .fks-cnode.is-group {
      background: color-mix(in srgb, var(--q-base, #a8c8bb) 14%, transparent);
      border-style: dashed;
      box-shadow: none;
      z-index: 1;
    }
    .fks-cnode:not(.is-group) {
      z-index: 3;
    }
    .fks-cnode.is-selected {
      outline: 2px solid var(--q-link, #2c4f9e);
    }
    .fks-cnode-hdr {
      padding: 4px 8px;
      font-size: 11px;
      font-weight: 700;
      cursor: grab;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 75%, var(--q-surface, #f8f5ee));
      border-bottom: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 16%, transparent);
    }
    .fks-cnode-body {
      flex: 1;
      padding: 7px 9px;
      font-size: 11.5px;
      overflow: auto;
    }
    .fks-cnode-resize {
      position: absolute;
      right: 0;
      bottom: 0;
      width: 13px;
      height: 13px;
      cursor: nwse-resize;
      background: linear-gradient(135deg, transparent 50%, var(--q-muted, #4a433c) 50%);
      opacity: 0.55;
    }
    /* --- Notion Kanban, Calendar, Gantt, Gallery, Side-Peek --- */
    .fks-kanban-wrap {
      flex: 1;
      display: flex;
      gap: 10px;
      padding: 12px;
      overflow-x: auto;
      align-items: flex-start;
    }
    .fks-kanban-col {
      min-width: 248px;
      width: 260px;
      max-height: 100%;
      display: flex;
      flex-direction: column;
      background: color-mix(in srgb, var(--q-light, #f8f2de) 58%, var(--q-surface, #f8f5ee));
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent);
      border-radius: 7px;
      padding: 8px;
      gap: 7px;
      overflow-y: auto;
    }
    .fks-kanban-card {
      background: var(--q-surface, #f8f5ee);
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 24%, transparent);
      border-radius: 6px;
      padding: 8px 9px;
      display: flex;
      flex-direction: column;
      gap: 5px;
      cursor: grab;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
    }
    .fks-kanban-card:hover {
      border-color: var(--q-link, #2c4f9e);
    }
    .fks-cal-grid {
      display: grid;
      grid-template-columns: repeat(7, minmax(110px, 1fr));
      gap: 6px;
      padding: 12px;
      overflow: auto;
    }
    .fks-cal-cell {
      min-height: 98px;
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 20%, transparent);
      border-radius: 6px;
      padding: 5px;
      background: var(--q-surface, #f8f5ee);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .fks-gallery-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(265px, 1fr));
      gap: 12px;
      padding: 12px;
      overflow-y: auto;
    }
    .fks-gallery-card {
      border: 1px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 24%, transparent);
      border-radius: 8px;
      background: var(--q-surface, #f8f5ee);
      padding: 11px 12px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .fks-peek-drawer {
      width: 370px;
      min-width: 320px;
      border-left: 2px solid var(--q-link, #2c4f9e);
      background: var(--q-surface, #f8f5ee);
      overflow-y: auto;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    /* --- Anki Study Card, Occlusion & Heatmap --- */
    .fks-anki-card-box {
      max-width: 720px;
      width: 100%;
      margin: 14px auto;
      padding: 20px 24px;
      border-radius: 10px;
      border: 1.5px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 28%, transparent);
      background: color-mix(in srgb, var(--q-verylight, #fbf8f1) 72%, var(--q-surface, #f8f5ee));
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.08);
    }
    .fks-cloze-blank {
      display: inline-block;
      padding: 1px 8px;
      border-radius: 4px;
      font-weight: 700;
      background: color-mix(in srgb, var(--q-link, #2c4f9e) 18%, var(--q-surface, #f8f5ee));
      color: var(--q-link, #2c4f9e);
      border: 1px solid color-mix(in srgb, var(--q-link, #2c4f9e) 45%, transparent);
    }
    .fks-cloze-reveal {
      display: inline-block;
      padding: 1px 7px;
      border-radius: 4px;
      font-weight: 700;
      background: color-mix(in srgb, #059669 20%, var(--q-surface, #f8f5ee));
      color: color-mix(in srgb, #047857 86%, var(--q-text, #2a2420));
      border: 1px solid color-mix(in srgb, #059669 45%, transparent);
    }
    .fks-rating-bar {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-top: 14px;
    }
    .fks-rate-btn {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 8px 6px;
      border-radius: 7px;
      border: 1.5px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 28%, transparent);
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      cursor: pointer;
      font-weight: 700;
    }
    .fks-rate-btn:hover {
      transform: translateY(-1px);
      border-color: var(--q-link, #2c4f9e);
    }
    .fks-occlusion-stage {
      position: relative;
      width: 100%;
      max-width: 560px;
      aspect-ratio: 16 / 9;
      margin: 10px auto;
      border: 1.5px solid color-mix(in srgb, var(--q-veryverydark, #2a2420) 32%, transparent);
      border-radius: 8px;
      overflow: hidden;
      background: var(--q-surface, #f8f5ee);
      user-select: none;
    }
    .fks-modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 9999;
      background: rgba(10, 14, 20, 0.54);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .fks-modal {
      width: min(760px, 94vw);
      max-height: 85vh;
      overflow-y: auto;
      background: var(--q-surface, #f8f5ee);
      color: var(--q-text, #2a2420);
      border: 1.5px solid var(--q-veryverydark, #2a2420);
      border-radius: 9px;
      padding: 16px 18px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.34);
    }
  `;
  document.head.appendChild(style);
}

// ============================================================================
// 5. REQUIRED PROGRAMMATIC EXPORTS (#4, #5, #6, #7)
// ============================================================================

export function createOrUpdateLiteratureNoteForDoc(
  doc: DocRecord,
  highlights?: { page: number; text: string; semanticLabel?: string; comment?: string }[]
): { noteId: string; title: string } {
  const state = loadSuiteState();
  const citekey = (doc.citekey || doc.id.slice(0, 10)).trim();
  const shortTitle = doc.title.length > 58 ? `${doc.title.slice(0, 55)}...` : doc.title;
  const targetTitle = `LitNote — @${citekey}: ${shortTitle}`;
  const nowIso = new Date().toISOString();

  const existing = state.obsidian.notes.find(
    (n) =>
      n.frontmatter.docId === doc.id ||
      (citekey.length > 0 && n.frontmatter.citekey.toLowerCase() === citekey.toLowerCase())
  );

  const hlLines: string[] = [];
  if (highlights && highlights.length > 0) {
    for (const h of highlights) {
      const label = (h.semanticLabel || 'evidence').toLowerCase();
      const calloutType =
        label.includes('claim') || label.includes('hypothes')
          ? 'claim'
          : label.includes('warn') || label.includes('limit')
            ? 'warning'
            : label.includes('quest')
              ? 'question'
              : 'evidence';
      hlLines.push(
        `> [!${calloutType}] Highlight (p. ${h.page})${h.semanticLabel ? ` — ${h.semanticLabel}` : ''}\n> "${h.text.trim()}"${h.comment ? `\n> *Reader Commentary*: ${h.comment.trim()}` : ''}`
      );
    }
  } else {
    hlLines.push(
      `> [!note] Abstract Excerpt\n> ${(doc.abstract_text || 'Open paper in Reader to extract anchored highlights.').trim()}`
    );
  }

  const portalFormulas = (doc.portals || [])
    .filter((p) => p.formula && p.formula.trim().length > 0)
    .map((p) => `- **${p.label}** (p. ${p.page ?? 1}):\n$$${p.formula!.trim()}$$`)
    .join('\n');

  const personalMarker = '## Personal Synthesis & Connections';
  let preservedPersonal = `${personalMarker}\n- Connects to [[MOC — Scholarly Synthesis & Causal Inference]]\n- [ ] Extract core atomic claim into \`20 Permanent Zettels\``;

  if (existing) {
    const idx = existing.body.indexOf(personalMarker);
    if (idx >= 0) {
      preservedPersonal = existing.body.slice(idx);
    }
  }

  const syncedBody = `# ${doc.title}

> [!note] Bibliographic Provenance
> - **Authors**: ${doc.authors_display || 'Unknown'} (${doc.year ?? 'n.d.'})
> - **Venue**: ${doc.venue || 'Working Paper'} | **Citekey**: [[@${citekey}]]${doc.doi ? ` | **DOI**: \`${doc.doi}\`` : ''}
> - **Reading Stage**: ${doc.reading_stage} | **Rating**: ${'★'.repeat(Math.max(0, Math.min(5, doc.rating || 0)))}

## Abstract
${doc.abstract_text || 'No abstract recorded.'}
${portalFormulas ? `\n## Key Equations & Portals\n${portalFormulas}\n` : ''}
## Synced Highlights & Claims (${highlights?.length ?? 0})
${hlLines.join('\n\n')}

${preservedPersonal}
`;

  const mergedTags = Array.from(
    new Set(['literature-note', ...(doc.tags || []), ...(doc.auto_tags || [])].filter(Boolean))
  );

  if (existing) {
    existing.title = targetTitle;
    existing.folder = '10 Literature Notes';
    existing.frontmatter = {
      ...existing.frontmatter,
      tags: mergedTags,
      aliases: Array.from(new Set([citekey, `@${citekey}`, doc.title])),
      status: 'literature',
      citekey,
      docId: doc.id,
    };
    existing.body = syncedBody;
    existing.updatedAt = nowIso;
    state.obsidian.activeNoteId = existing.id;
    saveSuiteState(state);
    refreshActiveMountIfConnected();
    return { noteId: existing.id, title: existing.title };
  }

  const created: VaultNote = {
    id: uid('litnote'),
    title: targetTitle,
    folder: '10 Literature Notes',
    pinned: false,
    frontmatter: {
      tags: mergedTags,
      aliases: [citekey, `@${citekey}`, doc.title],
      status: 'literature',
      citekey,
      docId: doc.id,
    },
    body: syncedBody,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (!state.obsidian.folders.includes('10 Literature Notes')) {
    state.obsidian.folders.push('10 Literature Notes');
  }
  state.obsidian.notes.unshift(created);
  state.obsidian.activeNoteId = created.id;
  saveSuiteState(state);
  refreshActiveMountIfConnected();
  return { noteId: created.id, title: created.title };
}

function clozeifySentence(sentence: string): string {
  const cleaned = sentence.trim();
  if (/\{\{c\d+::/.test(cleaned)) return cleaned;
  // Mask the longest informative scholarly noun/phrase token (>= 6 chars)
  const words = cleaned.split(/\s+/);
  let bestIdx = -1;
  let bestLen = 0;
  for (let i = 0; i < words.length; i++) {
    const stripped = words[i].replace(/[^a-zA-Z0-9-]/g, '');
    if (stripped.length >= 6 && stripped.length > bestLen) {
      bestLen = stripped.length;
      bestIdx = i;
    }
  }
  if (bestIdx >= 0) {
    const token = words[bestIdx];
    const m = /^([^a-zA-Z0-9]*)([a-zA-Z0-9-]+)([^a-zA-Z0-9]*)$/.exec(token);
    if (m) {
      words[bestIdx] = `${m[1]}{{c1::${m[2]}::key term}}${m[3]}`;
      return words.join(' ');
    }
  }
  const pivot = Math.max(1, Math.floor(words.length * 0.65));
  return `${words.slice(0, pivot).join(' ')} {{c1::${words.slice(pivot).join(' ')}::completion}}`;
}

export function autoGenerateAnkiDeckFromDocHighlights(
  doc: DocRecord,
  highlights: { page: number; text: string; semanticLabel?: string; comment?: string }[]
): SrsCardItem[] {
  const state = loadSuiteState();
  const citekey = doc.citekey || doc.id.slice(0, 10);
  const now = Date.now();
  const createdCards: SrsCardItem[] = [];
  const existingFronts = new Set(state.anki.cards.map((c) => c.front.trim().toLowerCase()));

  const sourceItems: { page: number; text: string; semanticLabel?: string; comment?: string }[] =
    highlights && highlights.length > 0
      ? highlights
      : (doc.abstract_text || doc.title)
          .split(/(?<=[.!?])\s+/)
          .filter((s) => s.trim().length > 28)
          .slice(0, 4)
          .map((s, idx) => ({
            page: 1,
            text: s.trim(),
            semanticLabel: idx === 0 ? 'Core Claim' : idx === 1 ? 'Methodology' : 'Key Finding',
          }));

  for (const item of sourceItems) {
    const sem = (item.semanticLabel || '').toLowerCase();
    const deck =
      sem.includes('method') || sem.includes('economet') || sem.includes('model')
        ? 'Research::Methods & Econometrics'
        : sem.includes('def') || sem.includes('eq') || sem.includes('math') || item.text.includes('$')
          ? 'Research::Definitions & Equations'
          : 'Research::Core Claims';

    if (!state.anki.decks.includes(deck)) {
      state.anki.decks.push(deck);
    }

    const clozeFront = `[${doc.authors_display || citekey}, p. ${item.page}] ${clozeifySentence(item.text)}`;
    if (!existingFronts.has(clozeFront.trim().toLowerCase())) {
      const cardId = uid('srs-hl');
      const card: SrsCardItem = {
        id: cardId,
        deck_id: deck,
        source_anchor_id: `${doc.id}#p=${item.page}`,
        card_kind: item.text.includes('$') ? 'math_formula' : 'cloze',
        source_label: `@${citekey} (p. ${item.page})`,
        front: clozeFront,
        back: `${item.comment ? `**Note**: ${item.comment}\n\n` : ''}*Source*: ${doc.title} (${doc.year ?? 'n.d.'}), p. ${item.page}.`,
        stability: 0,
        difficulty: 5.0,
        reps: 0,
        lapses: 0,
        state: 0,
        due_at_ms: now,
      };
      state.anki.cards.unshift(card);
      state.anki.cardMeta[cardId] = {
        tags: Array.from(new Set([citekey, ...(doc.tags || []), item.semanticLabel || 'highlight'].filter(Boolean))),
        flag: 'none',
        suspended: false,
        buriedUntilDay: null,
        docId: doc.id,
        docPage: item.page,
        createdAtMs: now,
      };
      existingFronts.add(clozeFront.trim().toLowerCase());
      createdCards.push(card);
    }

    // If reader added an explicit analytical comment, also generate a targeted Q&A Basic card
    if (item.comment && item.comment.trim().length > 6) {
      const qaFront = `According to **@${citekey}** (p. ${item.page}), how does the paper address: *${item.comment.trim()}*?`;
      if (!existingFronts.has(qaFront.trim().toLowerCase())) {
        const qaId = uid('srs-qa');
        const qaCard: SrsCardItem = {
          id: qaId,
          deck_id: deck,
          source_anchor_id: `${doc.id}#p=${item.page}`,
          card_kind: 'basic',
          source_label: `@${citekey} (p. ${item.page})`,
          front: qaFront,
          back: `"${item.text.trim()}"\n\n— *${doc.title}*, p. ${item.page}`,
          stability: 0,
          difficulty: 5.2,
          reps: 0,
          lapses: 0,
          state: 0,
          due_at_ms: now,
        };
        state.anki.cards.unshift(qaCard);
        state.anki.cardMeta[qaId] = {
          tags: [citekey, 'comment-qa'],
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          docId: doc.id,
          docPage: item.page,
          createdAtMs: now,
        };
        existingFronts.add(qaFront.trim().toLowerCase());
        createdCards.push(qaCard);
      }
    }
  }

  // Also include any formula portals on the document
  for (const portal of doc.portals || []) {
    if (portal.formula && portal.formula.trim().length > 0) {
      const fFront = `State the equation for **${portal.label}** in *@${citekey}* (p. ${portal.page ?? 1}):`;
      if (!existingFronts.has(fFront.trim().toLowerCase())) {
        const fId = uid('srs-eq');
        const eqDeck = 'Research::Definitions & Equations';
        if (!state.anki.decks.includes(eqDeck)) state.anki.decks.push(eqDeck);
        const fCard: SrsCardItem = {
          id: fId,
          deck_id: eqDeck,
          source_anchor_id: `${doc.id}#p=${portal.page ?? 1}`,
          card_kind: 'math_formula',
          source_label: `@${citekey} (p. ${portal.page ?? 1})`,
          front: fFront,
          back: `$$${portal.formula.trim()}$$\n${portal.caption || ''}`,
          stability: 0,
          difficulty: 5.4,
          reps: 0,
          lapses: 0,
          state: 0,
          due_at_ms: now,
        };
        state.anki.cards.unshift(fCard);
        state.anki.cardMeta[fId] = {
          tags: [citekey, 'formula'],
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          docId: doc.id,
          docPage: portal.page ?? 1,
          createdAtMs: now,
        };
        existingFronts.add(fFront.trim().toLowerCase());
        createdCards.push(fCard);
      }
    }
  }

  saveSuiteState(state);
  if (activeMount) {
    activeMount.ctx.onMutateSrsCards?.([...state.anki.cards]);
  }
  refreshActiveMountIfConnected();
  return createdCards;
}

export function appendQuickCaptureToVault(
  text: string,
  kind: 'fleeting_note' | 'kanban_task' | 'anki_card'
): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  const state = loadSuiteState();
  const nowIso = new Date().toISOString();

  if (kind === 'fleeting_note') {
    const headline = trimmed.split('\n')[0].slice(0, 48).trim();
    const newNote: VaultNote = {
      id: uid('fleeting'),
      title: `Fleeting — ${headline}`,
      folder: '00 Inbox / Fleeting',
      pinned: false,
      frontmatter: {
        tags: ['fleeting', 'quick-capture'],
        aliases: [],
        status: 'seedling',
        citekey: '',
      },
      body: `# ${headline}\n\n${trimmed}\n\n*Captured ${todayIsoDate()}*`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.obsidian.notes.unshift(newNote);
    state.obsidian.activeNoteId = newNote.id;
  } else if (kind === 'kanban_task') {
    const targetDb =
      state.notion.databases.find((d) => d.id === state.notion.activeDbId) ?? state.notion.databases[0];
    if (targetDb) {
      const statusProp = targetDb.properties.find((p) => p.type === 'status');
      const prioProp = targetDb.properties.find((p) => p.type === 'priority');
      const dateProp = targetDb.properties.find((p) => p.type === 'date');
      const cells: Record<string, DbCellValue> = { title: trimmed };
      if (statusProp) cells[statusProp.id] = statusProp.options?.[0] ?? 'Todo';
      if (prioProp) cells[prioProp.id] = 'High';
      if (dateProp) cells[dateProp.id] = offsetIsoDate(7);
      targetDb.rows.unshift({
        id: uid('dbrow'),
        cells,
        notesMd: `Quick-captured task on ${todayIsoDate()}.`,
        checklist: [],
        createdAt: nowIso,
      });
    }
  } else {
    const now = Date.now();
    let front = trimmed;
    let back = 'Quick-captured active recall card.';
    let cardKind: SrsCardItem['card_kind'] = 'cloze';
    if (trimmed.includes('::') && !trimmed.includes('{{c')) {
      const parts = trimmed.split('::');
      front = parts[0].trim();
      back = parts.slice(1).join('::').trim() || back;
      cardKind = 'basic';
    } else {
      front = clozeifySentence(trimmed);
    }
    const cid = uid('srs-qc');
    const card: SrsCardItem = {
      id: cid,
      deck_id: 'Research::Core Claims',
      source_anchor_id: null,
      card_kind: cardKind,
      source_label: 'Quick Capture',
      front,
      back,
      stability: 0,
      difficulty: 5.0,
      reps: 0,
      lapses: 0,
      state: 0,
      due_at_ms: now,
    };
    state.anki.cards.unshift(card);
    state.anki.cardMeta[cid] = {
      tags: ['quick-capture'],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: now,
    };
    if (activeMount) {
      activeMount.ctx.onMutateSrsCards?.([...state.anki.cards]);
    }
  }

  saveSuiteState(state);
  refreshActiveMountIfConnected();
}

function computeAnkiStreakDays(historyByDay: Record<string, number>): number {
  let streak = 0;
  let cursorOffset = 0;
  // If today has 0 reviews so far, allow streak to continue from yesterday
  if ((historyByDay[offsetIsoDate(0)] ?? 0) === 0) {
    if ((historyByDay[offsetIsoDate(-1)] ?? 0) === 0) return 0;
    cursorOffset = -1;
  }
  while (cursorOffset > -3660) {
    const count = historyByDay[offsetIsoDate(cursorOffset)] ?? 0;
    if (count > 0) {
      streak++;
      cursorOffset--;
    } else {
      break;
    }
  }
  return streak;
}

function isCardDueToday(card: SrsCardItem, meta: AnkiCardExtraMeta | undefined): boolean {
  if (meta?.suspended) return false;
  if (meta?.buriedUntilDay && meta.buriedUntilDay >= todayIsoDate()) return false;
  if ((card.reps ?? 0) === 0 || (card.state ?? 0) === 0) return true;
  return (card.due_at_ms ?? 0) <= Date.now();
}

export function getKnowledgeSuiteSummaryMetrics(): {
  noteCount: number;
  wikiLinkCount: number;
  dbRowCount: number;
  upcomingDeadlines: { title: string; date: string; status: string }[];
  dueAnkiCount: number;
  streakDays: number;
} {
  const state = loadSuiteState();
  let wikiLinkCount = 0;
  const linkRe = /!?\[\[([^\]]+)\]\]/g;
  for (const n of state.obsidian.notes) {
    const matches = n.body.match(linkRe);
    if (matches) wikiLinkCount += matches.length;
  }

  let dbRowCount = 0;
  const upcomingDeadlines: { title: string; date: string; status: string }[] = [];
  const minCutoff = offsetIsoDate(-3);

  for (const db of state.notion.databases) {
    dbRowCount += db.rows.length;
    const dateProps = db.properties.filter((p) => p.type === 'date');
    const preferredDateProp =
      dateProps.find((p) => /deadline|due/i.test(p.name)) ?? dateProps[dateProps.length - 1];
    const statusProp = db.properties.find((p) => p.type === 'status');
    if (!preferredDateProp) continue;
    for (const row of db.rows) {
      const dateVal = String(row.cells[preferredDateProp.id] ?? '').trim();
      if (dateVal && /^\d{4}-\d{2}-\d{2}/.test(dateVal) && dateVal >= minCutoff) {
        upcomingDeadlines.push({
          title: `[${db.name}] ${String(row.cells.title ?? 'Untitled')}`,
          date: dateVal.slice(0, 10),
          status: statusProp ? String(row.cells[statusProp.id] ?? 'Open') : 'Scheduled',
        });
      }
    }
  }

  upcomingDeadlines.sort((a, b) => a.date.localeCompare(b.date));

  const dueAnkiCount = state.anki.cards.filter((c) =>
    isCardDueToday(c, state.anki.cardMeta[c.id])
  ).length;

  return {
    noteCount: state.obsidian.notes.length,
    wikiLinkCount,
    dbRowCount,
    upcomingDeadlines: upcomingDeadlines.slice(0, 12),
    dueAnkiCount,
    streakDays: computeAnkiStreakDays(state.anki.reviewHistoryByDay),
  };
}

// ============================================================================
// 6. SUB-SUITE 1: OBSIDIAN VAULT, DATAVIEW, FORCE GRAPH & JSONCANVAS 1.0
// ============================================================================

function serializeNoteToMarkdownWithYaml(note: VaultNote): string {
  const fm = note.frontmatter;
  const tagsYaml = `[${fm.tags.map((t) => `"${t}"`).join(', ')}]`;
  const aliasesYaml = `[${fm.aliases.map((a) => `"${a}"`).join(', ')}]`;
  return `---\ntitle: "${note.title.replace(/"/g, '\\"')}"\nstatus: ${fm.status}\ncitekey: "${fm.citekey}"\ntags: ${tagsYaml}\naliases: ${aliasesYaml}\n---\n\n${note.body}`;
}

function parseYamlListValue(raw: string): string[] {
  const inner = raw.trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!inner.trim()) return [];
  return inner
    .split(',')
    .map((x) => x.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

function applyRawYamlFrontmatterToNote(note: VaultNote, rawFullMd: string): void {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(rawFullMd);
  if (!match) {
    note.body = rawFullMd;
    return;
  }
  const yamlBlock = match[1];
  note.body = match[2];
  for (const line of yamlBlock.split(/\r?\n/)) {
    const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const val = kv[2].trim().replace(/^['"]|['"]$/g, '');
    if (key === 'title' && val) note.title = val;
    else if (key === 'citekey') note.frontmatter.citekey = val;
    else if (key === 'status') {
      if (['seedling', 'budding', 'evergreen', 'literature', 'log'].includes(val)) {
        note.frontmatter.status = val as ZettelStatus;
      }
    } else if (key === 'tags') {
      note.frontmatter.tags = parseYamlListValue(kv[2]);
    } else if (key === 'aliases') {
      note.frontmatter.aliases = parseYamlListValue(kv[2]);
    }
  }
}

function findNoteByTarget(notes: VaultNote[], rawTarget: string): VaultNote | undefined {
  const clean = rawTarget.split('#')[0].split('|')[0].trim().toLowerCase();
  if (!clean) return undefined;
  return notes.find(
    (n) =>
      n.title.toLowerCase() === clean ||
      n.id.toLowerCase() === clean ||
      n.frontmatter.aliases.some((a) => a.toLowerCase() === clean) ||
      (clean.startsWith('@') &&
        n.frontmatter.citekey.toLowerCase() === clean.slice(1))
  );
}

function findDocByCitekeyOrId(docs: DocRecord[], token: string): DocRecord | undefined {
  const clean = token.replace(/^@/, '').split('#')[0].split('|')[0].trim().toLowerCase();
  if (!clean) return undefined;
  return docs.find(
    (d) =>
      (d.citekey && d.citekey.toLowerCase() === clean) ||
      d.id.toLowerCase() === clean ||
      d.title.toLowerCase() === clean
  );
}

function renderKatexSafe(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex.trim(), {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
    });
  } catch {
    return `<code>${escapeHtml(latex)}</code>`;
  }
}

// --- Live Obsidian Dataview Query Engine ---

interface DataviewRowObj {
  kind: 'note' | 'paper';
  id: string;
  title: string;
  fields: Record<string, string | number | boolean | string[]>;
}

function evaluateDataviewWhere(
  row: DataviewRowObj,
  whereClause: string
): boolean {
  const clauses = whereClause
    .split(/\s+AND\s+/i)
    .map((c) => c.trim())
    .filter(Boolean);
  for (const cond of clauses) {
    // Support contains(field, "val")
    const containsMatch = /^contains\(\s*([a-zA-Z0-9_.-]+)\s*,\s*["']([^"']*)["']\s*\)$/i.exec(cond);
    if (containsMatch) {
      const fVal = row.fields[containsMatch[1].toLowerCase()];
      const needle = containsMatch[2].toLowerCase();
      if (Array.isArray(fVal)) {
        if (!fVal.some((item) => item.toLowerCase().includes(needle))) return false;
      } else if (!String(fVal ?? '').toLowerCase().includes(needle)) {
        return false;
      }
      continue;
    }
    const opMatch = /^([a-zA-Z0-9_.-]+)\s*(!=|>=|<=|=|>|<)\s*(.+)$/.exec(cond);
    if (!opMatch) continue;
    const key = opMatch[1].toLowerCase();
    const op = opMatch[2];
    const rhsRaw = opMatch[3].trim().replace(/^["']|["']$/g, '');
    const lhsRaw = row.fields[key];
    const lhsNum = Number(lhsRaw);
    const rhsNum = Number(rhsRaw);
    const bothNumeric =
      lhsRaw !== undefined &&
      lhsRaw !== '' &&
      rhsRaw !== '' &&
      !Number.isNaN(lhsNum) &&
      !Number.isNaN(rhsNum);

    if (op === '=') {
      if (Array.isArray(lhsRaw)) {
        if (!lhsRaw.some((t) => t.toLowerCase() === rhsRaw.toLowerCase())) return false;
      } else if (String(lhsRaw ?? '').toLowerCase() !== rhsRaw.toLowerCase()) {
        return false;
      }
    } else if (op === '!=') {
      if (String(lhsRaw ?? '').toLowerCase() === rhsRaw.toLowerCase()) return false;
    } else if (op === '>') {
      if (!(bothNumeric ? lhsNum > rhsNum : String(lhsRaw ?? '') > rhsRaw)) return false;
    } else if (op === '>=') {
      if (!(bothNumeric ? lhsNum >= rhsNum : String(lhsRaw ?? '') >= rhsRaw)) return false;
    } else if (op === '<') {
      if (!(bothNumeric ? lhsNum < rhsNum : String(lhsRaw ?? '') < rhsRaw)) return false;
    } else if (op === '<=') {
      if (!(bothNumeric ? lhsNum <= rhsNum : String(lhsRaw ?? '') <= rhsRaw)) return false;
    }
  }
  return true;
}

function executeDataviewQueryHtml(
  queryText: string,
  vaultNotes: VaultNote[],
  docs: DocRecord[]
): string {
  const normalized = queryText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('//'))
    .join(' ');

  const modeMatch = /^(TABLE|LIST|TASK)\b\s*([\s\S]*)$/i.exec(normalized);
  if (!modeMatch) {
    return `<div class="fks-callout fks-callout-warning"><div class="fks-callout-title">Dataview Syntax Notice</div>Expected <code>TABLE ...</code>, <code>LIST ...</code>, or <code>TASK ...</code>.</div>`;
  }
  const mode = modeMatch[1].toUpperCase() as 'TABLE' | 'LIST' | 'TASK';
  let rest = modeMatch[2].trim();

  let limitCount = 50;
  const limitMatch = /\bLIMIT\s+(\d+)\s*$/i.exec(rest);
  if (limitMatch) {
    limitCount = Math.max(1, parseInt(limitMatch[1], 10));
    rest = rest.slice(0, limitMatch.index).trim();
  }

  let sortField = '';
  let sortDir: 'ASC' | 'DESC' = 'ASC';
  const sortMatch = /\bSORT\s+([a-zA-Z0-9_.-]+)(?:\s+(ASC|DESC))?\s*$/i.exec(rest);
  if (sortMatch) {
    sortField = sortMatch[1].toLowerCase();
    sortDir = (sortMatch[2]?.toUpperCase() as 'ASC' | 'DESC') || 'ASC';
    rest = rest.slice(0, sortMatch.index).trim();
  }

  let whereClause = '';
  const whereMatch = /\bWHERE\s+([\s\S]+)$/i.exec(rest);
  if (whereMatch) {
    whereClause = whereMatch[1].trim();
    rest = rest.slice(0, whereMatch.index).trim();
  }

  let fromSource = '';
  const fromMatch = /\bFROM\s+([^\s]+|"[^"]*")\s*$/i.exec(rest);
  if (fromMatch) {
    fromSource = fromMatch[1].trim();
    rest = rest.slice(0, fromMatch.index).trim();
  }

  const colSpecsRaw = rest;
  const columns: { expr: string; label: string }[] = [];
  if (mode === 'TABLE' && colSpecsRaw.length > 0) {
    for (const part of colSpecsRaw.split(',')) {
      const asMatch = /^([a-zA-Z0-9_.-]+)(?:\s+AS\s+["']([^"']+)["'])?$/i.exec(part.trim());
      if (asMatch) {
        columns.push({
          expr: asMatch[1].toLowerCase(),
          label: asMatch[2] || asMatch[1],
        });
      }
    }
  }

  // Build candidate pool from vault notes, library papers, or both
  const fromClean = fromSource.replace(/^["']|["']$/g, '');
  const queryPapersOnly =
    fromClean.toLowerCase() === '@papers' ||
    fromClean.toLowerCase() === 'papers' ||
    fromClean.toLowerCase() === '#library';

  const includePapersInTagSearch = fromClean.startsWith('#') && !queryPapersOnly;

  const pool: DataviewRowObj[] = [];

  if (!queryPapersOnly) {
    for (const n of vaultNotes) {
      if (fromClean.startsWith('#')) {
        const tagNeedle = fromClean.slice(1).toLowerCase();
        const inlineTags = (n.body.match(/#[a-zA-Z0-9_-]+/g) || []).map((t) => t.slice(1).toLowerCase());
        const hasTag =
          n.frontmatter.tags.some((t) => t.toLowerCase() === tagNeedle) ||
          inlineTags.includes(tagNeedle);
        if (!hasTag) continue;
      } else if (fromClean.length > 0) {
        if (!n.folder.toLowerCase().includes(fromClean.toLowerCase())) continue;
      }
      const words = n.body.trim().split(/\s+/).filter(Boolean).length;
      const outlinks = (n.body.match(/\[\[[^\]]+\]\]/g) || []).length;
      pool.push({
        kind: 'note',
        id: n.id,
        title: n.title,
        fields: {
          title: n.title,
          folder: n.folder,
          status: n.frontmatter.status,
          citekey: n.frontmatter.citekey,
          tags: n.frontmatter.tags,
          updatedat: n.updatedAt.slice(0, 10),
          createdat: n.createdAt.slice(0, 10),
          words,
          links: outlinks,
          'file.mtime': n.updatedAt.slice(0, 10),
          'file.folder': n.folder,
        },
      });
    }
  }

  if (queryPapersOnly || includePapersInTagSearch) {
    for (const d of docs) {
      const allTags = [...(d.tags || []), ...(d.auto_tags || [])];
      if (includePapersInTagSearch) {
        const tagNeedle = fromClean.slice(1).toLowerCase();
        if (!allTags.some((t) => t.toLowerCase() === tagNeedle)) continue;
      }
      pool.push({
        kind: 'paper',
        id: d.id,
        title: d.title,
        fields: {
          title: d.title,
          authors: d.authors_display,
          authors_display: d.authors_display,
          year: d.year ?? 0,
          venue: d.venue,
          stage: d.reading_stage,
          reading_stage: d.reading_stage,
          rating: d.rating ?? 0,
          pages: d.page_or_spine_cnt ?? 1,
          citekey: d.citekey,
          doi: d.doi ?? '',
          tags: allTags,
          favourite: d.is_favourite,
          status: d.reading_stage,
          folder: '@papers',
        },
      });
    }
  }

  let filtered = whereClause ? pool.filter((r) => evaluateDataviewWhere(r, whereClause)) : pool;

  if (sortField) {
    filtered = [...filtered].sort((a, b) => {
      const va = a.fields[sortField] ?? '';
      const vb = b.fields[sortField] ?? '';
      const na = Number(va);
      const nb = Number(vb);
      let cmp = 0;
      if (!Number.isNaN(na) && !Number.isNaN(nb) && va !== '' && vb !== '') {
        cmp = na - nb;
      } else {
        cmp = String(va).localeCompare(String(vb));
      }
      return sortDir === 'DESC' ? -cmp : cmp;
    });
  }

  filtered = filtered.slice(0, limitCount);

  if (mode === 'TASK') {
    const taskItems: string[] = [];
    for (const row of filtered) {
      if (row.kind !== 'note') continue;
      const note = vaultNotes.find((n) => n.id === row.id);
      if (!note) continue;
      const lines = note.body.split(/\r?\n/);
      for (const line of lines) {
        const tm = /^-\s*\[( |x|X)\]\s+(.+)$/.exec(line.trim());
        if (tm) {
          const checked = tm[1].toLowerCase() === 'x';
          taskItems.push(
            `<li style="margin:3px 0;"><span style="opacity:0.8;">[${checked ? '✓' : ' '}]</span> ${escapeHtml(tm[2])} <a class="fks-wikilink" data-fks-open-note="${escapeHtml(note.id)}">${escapeHtml(note.title)}</a></li>`
          );
        }
      }
    }
    return `<div class="fks-callout" style="border-left-color:var(--q-link,#2c4f9e);">
      <div class="fks-callout-title">📊 Live Dataview TASK (${taskItems.length} tasks)</div>
      ${taskItems.length ? `<ul style="margin:4px 0 0 18px;padding:0;">${taskItems.join('')}</ul>` : '<div style="color:var(--q-muted);">No matching tasks found.</div>'}
    </div>`;
  }

  if (mode === 'LIST') {
    const itemsHtml = filtered
      .map((r) =>
        r.kind === 'note'
          ? `<li><a class="fks-wikilink" data-fks-open-note="${escapeHtml(r.id)}">${escapeHtml(r.title)}</a> <span style="color:var(--q-muted);font-size:11px;">(${escapeHtml(String(r.fields.folder ?? ''))})</span></li>`
          : `<li><a class="fks-citekey-link" data-fks-open-doc="${escapeHtml(r.id)}">@${escapeHtml(String(r.fields.citekey || r.id.slice(0, 8)))} — ${escapeHtml(r.title)}</a> <span style="color:var(--q-muted);font-size:11px;">(${escapeHtml(String(r.fields.year || 'n.d.'))})</span></li>`
      )
      .join('');
    return `<div class="fks-callout">
      <div class="fks-callout-title">📊 Live Dataview LIST (${filtered.length} results)</div>
      ${itemsHtml ? `<ul style="margin:4px 0 0 18px;padding:0;">${itemsHtml}</ul>` : '<div style="color:var(--q-muted);">0 matching records.</div>'}
    </div>`;
  }

  // TABLE mode
  const effectiveCols =
    columns.length > 0
      ? columns
      : queryPapersOnly
        ? [
            { expr: 'authors', label: 'Authors' },
            { expr: 'year', label: 'Year' },
            { expr: 'venue', label: 'Venue' },
            { expr: 'rating', label: 'Rating' },
          ]
        : [
            { expr: 'folder', label: 'Folder' },
            { expr: 'status', label: 'Status' },
            { expr: 'tags', label: 'Tags' },
          ];

  const ths = [
    `<th>${queryPapersOnly ? 'Library Paper (@citekey)' : 'Note / Entry'}</th>`,
    ...effectiveCols.map((c) => `<th>${escapeHtml(c.label)}</th>`),
  ].join('');

  const trs = filtered
    .map((r) => {
      const primaryLink =
        r.kind === 'note'
          ? `<a class="fks-wikilink" data-fks-open-note="${escapeHtml(r.id)}">${escapeHtml(r.title)}</a>`
          : `<a class="fks-citekey-link" data-fks-open-doc="${escapeHtml(r.id)}">@${escapeHtml(String(r.fields.citekey || r.id.slice(0, 8)))}</a> <span style="font-size:11.5px;">${escapeHtml(r.title)}</span>`;

      const tds = effectiveCols
        .map((c) => {
          const val = r.fields[c.expr];
          if (Array.isArray(val)) {
            return `<td>${val.map((t) => `<span class="fks-badge">#${escapeHtml(t)}</span>`).join(' ')}</td>`;
          }
          if (c.expr === 'rating' && typeof val === 'number') {
            return `<td>${'★'.repeat(Math.max(0, Math.min(5, Math.round(val)))) || '—'}</td>`;
          }
          return `<td>${escapeHtml(val !== undefined && val !== '' ? String(val) : '—')}</td>`;
        })
        .join('');
      return `<tr><td>${primaryLink}</td>${tds}</tr>`;
    })
    .join('');

  return `<div style="margin:10px 0;">
    <div style="font-size:11px;font-weight:700;color:var(--q-muted);margin-bottom:3px;">📊 Live Dataview TABLE (${filtered.length} rows)</div>
    <table class="fks-table">
      <thead><tr>${ths}</tr></thead>
      <tbody>${trs || `<tr><td colspan="${effectiveCols.length + 1}" style="color:var(--q-muted);">No matching items for query.</td></tr>`}</tbody>
    </table>
  </div>`;
}

// --- Full Academic Markdown + Callouts + WikiLinks + Transclusion + KaTeX Renderer ---

function renderInlineAcademicMarkdown(
  rawLine: string,
  vaultNotes: VaultNote[],
  docs: DocRecord[]
): string {
  const stash: string[] = [];
  const putToken = (html: string): string => {
    const idx = stash.length;
    stash.push(html);
    return `\u0000FKS_${idx}_\u0000`;
  };

  // 1. Inline code `...`
  let text = rawLine.replace(/`([^`]+)`/g, (_m, code: string) =>
    putToken(`<code style="background:color-mix(in srgb,var(--q-veryverydark,#2a2420) 10%,transparent);padding:1px 4px;border-radius:3px;">${escapeHtml(code)}</code>`)
  );

  // 2. Inline math $...$
  text = text.replace(/\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g, (_m, expr: string) =>
    putToken(renderKatexSafe(expr, false))
  );

  // 3. WikiLinks & @Citekey links [[target|alias]]
  text = text.replace(/\[\[([^\]]+)\]\]/g, (_m, inside: string) => {
    const [targetPart, aliasPart] = inside.split('|');
    const cleanTarget = targetPart.trim();
    const displayLabel = (aliasPart || cleanTarget).trim();

    if (cleanTarget.startsWith('@')) {
      const pageMatch = /#p=?(\d+)/i.exec(cleanTarget);
      const pageNum = pageMatch ? parseInt(pageMatch[1], 10) : undefined;
      const matchedDoc = findDocByCitekeyOrId(docs, cleanTarget);
      if (matchedDoc) {
        return putToken(
          `<a class="fks-citekey-link" data-fks-open-doc="${escapeHtml(matchedDoc.id)}"${pageNum ? ` data-fks-doc-page="${pageNum}"` : ''} title="${escapeHtml(matchedDoc.title)}">📄 ${escapeHtml(displayLabel)}</a>`
        );
      }
      return putToken(
        `<span class="fks-citekey-link" title="Citekey ${escapeHtml(cleanTarget)}">📄 ${escapeHtml(displayLabel)}</span>`
      );
    }

    const matchedNote = findNoteByTarget(vaultNotes, cleanTarget);
    if (matchedNote) {
      return putToken(
        `<a class="fks-wikilink" data-fks-open-note="${escapeHtml(matchedNote.id)}">${escapeHtml(displayLabel)}</a>`
      );
    }
    return putToken(
      `<a class="fks-wikilink is-missing" data-fks-create-note="${escapeHtml(cleanTarget)}" title="Click to create note '${escapeHtml(cleanTarget)}'">${escapeHtml(displayLabel)} ✦</a>`
    );
  });

  // Escape remaining plain text
  text = escapeHtml(text);

  // Formatting: ==highlight==, **bold**, *italic*, #tags
  text = text.replace(
    /==([^=]+)==/g,
    '<mark style="background:color-mix(in srgb,#f59e0b 32%,transparent);color:inherit;padding:0 3px;border-radius:3px;">$1</mark>'
  );
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  text = text.replace(
    /(^|\s)#([a-zA-Z0-9_-]+)/g,
    '$1<span class="fks-badge" data-fks-tag-chip="$2" style="cursor:pointer;">#$2</span>'
  );

  // Restore tokens
  return text.replace(/\u0000FKS_(\d+)_\u0000/g, (_m, idxStr: string) => {
    const idx = parseInt(idxStr, 10);
    return stash[idx] ?? '';
  });
}

function renderObsidianMarkdownToHtml(
  markdown: string,
  vaultNotes: VaultNote[],
  docs: DocRecord[],
  transcludeDepth = 0
): string {
  const blockStash: string[] = [];
  const stashBlock = (html: string): string => {
    const idx = blockStash.length;
    blockStash.push(html);
    return `\n@@FKSBLOCK_${idx}@@\n`;
  };

  // 1. Extract ```dataview ... ``` and standard ```code``` blocks
  let working = markdown.replace(/```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g, (_m, lang: string, body: string) => {
    if (lang.trim().toLowerCase() === 'dataview') {
      return stashBlock(executeDataviewQueryHtml(body, vaultNotes, docs));
    }
    return stashBlock(
      `<pre style="background:color-mix(in srgb,var(--q-veryverydark,#2a2420) 9%,var(--q-surface));padding:10px 12px;border-radius:6px;overflow-x:auto;font-size:12px;"><code>${escapeHtml(body)}</code></pre>`
    );
  });

  // 2. Extract Display Math $$...$$
  working = working.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) =>
    stashBlock(`<div style="margin:10px 0;overflow-x:auto;">${renderKatexSafe(expr, true)}</div>`)
  );

  // 3. Process line-by-line structures (Transclusions, Callouts, Tables, Lists, Headings, Checklists)
  const lines = working.split(/\r?\n/);
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    const blockTokenMatch = /^@@FKSBLOCK_(\d+)@@$/.exec(trimmed);
    if (blockTokenMatch) {
      out.push(blockStash[parseInt(blockTokenMatch[1], 10)] ?? '');
      i++;
      continue;
    }

    // Block Transclusion ![[Target Note]]
    const transcludeMatch = /^!\[\[([^\]]+)\]\]$/.exec(trimmed);
    if (transcludeMatch) {
      const targetName = transcludeMatch[1].trim();
      const targetNote = findNoteByTarget(vaultNotes, targetName);
      if (targetNote && transcludeDepth < 2) {
        const innerHtml = renderObsidianMarkdownToHtml(
          targetNote.body,
          vaultNotes,
          docs,
          transcludeDepth + 1
        );
        out.push(
          `<div class="fks-transclude">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:11.5px;font-weight:700;color:var(--q-link);">
              <span>⧉ Transcluded: ${escapeHtml(targetNote.title)}</span>
              <button class="fks-btn fks-btn-xs" data-fks-open-note="${escapeHtml(targetNote.id)}">Open Note ↗</button>
            </div>
            <div>${innerHtml}</div>
          </div>`
        );
      } else {
        out.push(
          `<div class="fks-transclude" style="opacity:0.8;">⧉ Transclusion target <code>${escapeHtml(targetName)}</code> ${transcludeDepth >= 2 ? '(max depth reached)' : '(note not found — click to create)'}</div>`
        );
      }
      i++;
      continue;
    }

    // Callouts & Blockquotes (> [!claim] Title ...)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const first = quoteLines[0] ?? '';
      const calloutHdr = /^\[!([a-zA-Z0-9_-]+)\]\s*(.*)$/.exec(first);
      if (calloutHdr) {
        const kind = calloutHdr[1].toLowerCase();
        const customTitle = calloutHdr[2].trim();
        const iconMap: Record<string, string> = {
          claim: '💎 Claim',
          evidence: '🔬 Evidence',
          warning: '⚠️ Warning',
          question: '❓ Open Question',
          tip: '💡 Tip',
          note: '📌 Note',
        };
        const badgeLabel = iconMap[kind] ?? `📎 ${kind.toUpperCase()}`;
        const cssKind = ['claim', 'evidence', 'warning', 'question'].includes(kind)
          ? `fks-callout-${kind}`
          : '';
        const bodyMd = quoteLines.slice(1).join('\n');
        const renderedInner = renderObsidianMarkdownToHtml(
          bodyMd,
          vaultNotes,
          docs,
          transcludeDepth + 1
        );
        const rawClaimText = quoteLines.slice(1).join(' ').trim();
        out.push(
          `<div class="fks-callout ${cssKind}">
            <div class="fks-callout-title" style="justify-content:space-between;">
              <span>${badgeLabel}${customTitle ? ` — ${escapeHtml(customTitle)}` : ''}</span>
              ${rawClaimText.length > 10 ? `<button class="fks-btn fks-btn-xs" data-fks-promote-anki="${escapeHtml(rawClaimText)}" title="Convert Callout into FSRS Flashcard">+ Anki</button>` : ''}
            </div>
            <div>${renderedInner}</div>
          </div>`
        );
      } else {
        out.push(
          `<blockquote style="margin:8px 0;padding:6px 12px;border-left:3px solid var(--q-muted);color:var(--q-muted);">${quoteLines
            .map((ql) => renderInlineAcademicMarkdown(ql, vaultNotes, docs))
            .join('<br/>')}</blockquote>`
        );
      }
      continue;
    }

    // Markdown Pipe Table
    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|\s*[-:]+/.test(lines[i + 1].trim())) {
      const headerCells = trimmed
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => renderInlineAcademicMarkdown(c.trim(), vaultNotes, docs));
      i += 2; // skip separator row
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        bodyRows.push(
          lines[i]
            .trim()
            .replace(/^\||\|$/g, '')
            .split('|')
            .map((c) => renderInlineAcademicMarkdown(c.trim(), vaultNotes, docs))
        );
        i++;
      }
      out.push(
        `<table class="fks-table"><thead><tr>${headerCells.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${bodyRows
          .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
          .join('')}</tbody></table>`
      );
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const lvl = headingMatch[1].length;
      out.push(`<h${lvl}>${renderInlineAcademicMarkdown(headingMatch[2], vaultNotes, docs)}</h${lvl}>`);
      i++;
      continue;
    }

    // Unordered Lists & Interactive Checklists
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        const lineIndex = i;
        const itemText = lines[i].trim().replace(/^[-*]\s+/, '');
        const chk = /^\[( |x|X)\]\s+([\s\S]+)$/.exec(itemText);
        if (chk) {
          const isChecked = chk[1].toLowerCase() === 'x';
          items.push(
            `<li style="list-style:none;margin-left:-16px;display:flex;align-items:flex-start;gap:6px;">
              <input type="checkbox" data-fks-md-line="${lineIndex}" ${isChecked ? 'checked' : ''} style="margin-top:3px;cursor:pointer;" />
              <span style="${isChecked ? 'text-decoration:line-through;opacity:0.72;' : ''}">${renderInlineAcademicMarkdown(chk[2], vaultNotes, docs)}</span>
            </li>`
          );
        } else {
          items.push(`<li>${renderInlineAcademicMarkdown(itemText, vaultNotes, docs)}</li>`);
        }
        i++;
      }
      out.push(`<ul style="margin:6px 0 6px 20px;padding:0;">${items.join('')}</ul>`);
      continue;
    }

    // Ordered Lists
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+\.\s+/, '');
        items.push(`<li>${renderInlineAcademicMarkdown(itemText, vaultNotes, docs)}</li>`);
        i++;
      }
      out.push(`<ol style="margin:6px 0 6px 20px;padding:0;">${items.join('')}</ol>`);
      continue;
    }

    // Standard Paragraph
    out.push(`<p>${renderInlineAcademicMarkdown(trimmed, vaultNotes, docs)}</p>`);
    i++;
  }

  return `<div class="fks-md">${out.join('\n')}</div>`;
}

// --- Backlinks, Outgoing Links & Unlinked Mentions Detector ---

interface UnlinkedMentionHit {
  kind: 'incoming_note' | 'outgoing_note' | 'outgoing_paper';
  sourceNoteId: string;
  sourceNoteTitle: string;
  matchedTerm: string;
  replacementLink: string;
  snippet: string;
}

function stripWikiLinksForPlainScan(body: string): string {
  return body.replace(/!?\[\[[^\]]+\]\]/g, (m) => ' '.repeat(m.length));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function computeUnlinkedMentions(
  activeNote: VaultNote,
  allNotes: VaultNote[],
  docs: DocRecord[]
): UnlinkedMentionHit[] {
  const hits: UnlinkedMentionHit[] = [];

  // 1. Scan other notes for unlinked mentions of activeNote's title or aliases (>= 5 chars)
  const activeTerms = [activeNote.title, ...activeNote.frontmatter.aliases]
    .map((t) => t.trim())
    .filter((t) => t.length >= 5);

  for (const other of allNotes) {
    if (other.id === activeNote.id) continue;
    const masked = stripWikiLinksForPlainScan(other.body);
    for (const term of activeTerms) {
      const re = new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i');
      const m = re.exec(masked);
      if (m) {
        const start = Math.max(0, m.index - 28);
        const end = Math.min(other.body.length, m.index + term.length + 32);
        const matchedExact = other.body.slice(m.index, m.index + term.length);
        const replacement =
          matchedExact.toLowerCase() === activeNote.title.toLowerCase()
            ? `[[${activeNote.title}]]`
            : `[[${activeNote.title}|${matchedExact}]]`;
        hits.push({
          kind: 'incoming_note',
          sourceNoteId: other.id,
          sourceNoteTitle: other.title,
          matchedTerm: matchedExact,
          replacementLink: replacement,
          snippet: `…${other.body.slice(start, end).replace(/\s+/g, ' ')}…`,
        });
        break;
      }
    }
  }

  // 2. Scan activeNote's own body for unlinked mentions of other notes or library paper citekeys
  const activeMasked = stripWikiLinksForPlainScan(activeNote.body);
  for (const other of allNotes) {
    if (other.id === activeNote.id) continue;
    const candidateTerms = [other.title, ...other.frontmatter.aliases]
      .map((t) => t.trim())
      .filter((t) => t.length >= 5);
    for (const term of candidateTerms) {
      const re = new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i');
      const m = re.exec(activeMasked);
      if (m) {
        const matchedExact = activeNote.body.slice(m.index, m.index + term.length);
        const replacement =
          matchedExact.toLowerCase() === other.title.toLowerCase()
            ? `[[${other.title}]]`
            : `[[${other.title}|${matchedExact}]]`;
        const start = Math.max(0, m.index - 25);
        const end = Math.min(activeNote.body.length, m.index + term.length + 28);
        hits.push({
          kind: 'outgoing_note',
          sourceNoteId: activeNote.id,
          sourceNoteTitle: `This Note → ${other.title}`,
          matchedTerm: matchedExact,
          replacementLink: replacement,
          snippet: `…${activeNote.body.slice(start, end).replace(/\s+/g, ' ')}…`,
        });
        break;
      }
    }
  }

  for (const doc of docs) {
    const ck = (doc.citekey || '').trim();
    if (ck.length >= 4) {
      const re = new RegExp(`(?<!@)\\b${escapeRegExp(ck)}\\b`, 'i');
      const m = re.exec(activeMasked);
      if (m) {
        const matchedExact = activeNote.body.slice(m.index, m.index + ck.length);
        hits.push({
          kind: 'outgoing_paper',
          sourceNoteId: activeNote.id,
          sourceNoteTitle: `Citekey @${ck}`,
          matchedTerm: matchedExact,
          replacementLink: `[[@${ck}]]`,
          snippet: `${doc.title} (${doc.year ?? 'n.d.'})`,
        });
      }
    }
  }

  return hits.slice(0, 18);
}

function linkUnlinkedMentionInNote(
  note: VaultNote,
  matchedTerm: string,
  replacementLink: string
): boolean {
  // Replace first occurrence of matchedTerm that is outside [[...]]
  const segments = note.body.split(/(!?\[\[[^\]]+\]\])/g);
  const re = new RegExp(`\\b${escapeRegExp(matchedTerm)}\\b`);
  let replaced = false;
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].startsWith('[[') || segments[i].startsWith('![[')) continue;
    if (!replaced && re.test(segments[i])) {
      segments[i] = segments[i].replace(re, replacementLink);
      replaced = true;
      break;
    }
  }
  if (replaced) {
    note.body = segments.join('');
    note.updatedAt = new Date().toISOString();
  }
  return replaced;
}

// --- Note Templates ---

function buildObsidianNoteFromTemplate(
  templateKind: 'zettel' | 'lit' | 'moc' | 'protocol' | 'daily',
  docs: DocRecord[],
  dateOverride?: string
): VaultNote {
  const nowIso = new Date().toISOString();
  const dateStr = dateOverride || todayIsoDate();

  if (templateKind === 'daily') {
    const activePapers = docs
      .slice(0, 5)
      .map((d) => `- [[@${d.citekey || d.id.slice(0, 8)}]] — *${d.title}* (${d.reading_stage})`)
      .join('\n');
    return {
      id: `note-daily-${dateStr}`,
      title: `Lab Log ${dateStr}`,
      folder: '40 Daily Lab Logs',
      pinned: false,
      frontmatter: {
        tags: ['daily-log', 'lab-notebook'],
        aliases: [`${dateStr} Lab Log`],
        status: 'log',
        citekey: '',
      },
      body: `# Daily Research Lab Log — ${dateStr}

> [!tip] Research Agenda (${dateStr})
> Capture hypotheses, empirical observations, and synthesis connections.

## 1. Active Reading & Paper Backlinks
${activePapers || '- Open a paper in Library to link `@citekey` reading progress automatically.'}

## 2. Lab Bench & Writing Tasks
- [ ] Formulate 1 permanent atomic claim in \`20 Permanent Zettels\`
- [ ] Review due FSRS-6 flashcards in Anki Studio

## 3. Vault Activity Snapshot
\`\`\`dataview
LIST
FROM ""
WHERE status != "log"
SORT updatedAt DESC
LIMIT 5
\`\`\`
`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  if (templateKind === 'moc') {
    return {
      id: uid('moc'),
      title: `MOC — New Research Topic (${dateStr})`,
      folder: '30 MOCs & Outlines',
      pinned: false,
      frontmatter: {
        tags: ['moc', 'synthesis'],
        aliases: [],
        status: 'budding',
        citekey: '',
      },
      body: `# Map of Content — Topic Synthesis\n\n> [!note] Scope & Core Question\n> Define the structural boundary of this research cluster.\n\n## Core Claims\n- [[Zettel 20a — Identification vs Estimation]]\n\n## Live Topic Table\n\`\`\`dataview\nTABLE status, folder, citekey\nFROM ""\nSORT updatedAt DESC\nLIMIT 10\n\`\`\`\n`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  if (templateKind === 'protocol') {
    return {
      id: uid('proto'),
      title: `Protocol — Empirical Specification (${dateStr})`,
      folder: '20 Permanent Zettels',
      pinned: false,
      frontmatter: {
        tags: ['protocol', 'methodology', 'reproducibility'],
        aliases: [],
        status: 'budding',
        citekey: '',
      },
      body: `# Empirical Specification & Identification Protocol\n\n> [!claim] Target Estimand\n> $$\\theta_0 = \\mathbb{E}[Y(1) - Y(0)]$$\n\n> [!warning] Threats to Validity\n> - Selection on unobservables\n> - Small-cluster finite-sample bias\n\n## Pre-Analysis Checklist\n- [ ] Verify covariate balance table\n- [ ] Lock random seed and archive hash\n`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  if (templateKind === 'lit') {
    return {
      id: uid('lit'),
      title: `LitNote — New Paper Synthesis (${dateStr})`,
      folder: '10 Literature Notes',
      pinned: false,
      frontmatter: {
        tags: ['literature-note'],
        aliases: [],
        status: 'literature',
        citekey: '',
      },
      body: `# Literature Note\n\n> [!evidence] Central Empirical Result\n> Summarize primary quantitative finding with page anchor.\n\n## Methodological Critique\n- Strengths:\n- Limitations:\n`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  return {
    id: uid('zettel'),
    title: `Zettel — Atomic Claim (${new Date().toTimeString().slice(0, 5)})`,
    folder: '20 Permanent Zettels',
    pinned: false,
    frontmatter: {
      tags: ['zettel', 'claim'],
      aliases: [],
      status: 'seedling',
      citekey: '',
    },
    body: `# State One Self-Contained Scholarly Claim\n\n> [!claim] Core Proposition\n> Articulate the mechanism in your own words so it stands independently.\n\nSupporting equation or formal relation:\n$$y_i = \\alpha + \\beta x_i + \\varepsilon_i$$\n\nConnected notes: [[MOC — Scholarly Synthesis & Causal Inference]]\n`,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

// --- Interactive Force-Directed SVG Graph Engine ---

interface GraphVisualNode {
  id: string;
  label: string;
  kind: 'note' | 'paper' | 'tag';
  x: number;
  y: number;
  degree: number;
  isActive: boolean;
  isOrphan: boolean;
}

interface GraphVisualEdge {
  source: string;
  target: string;
  kind: 'wikilink' | 'cite' | 'tag';
}

function buildVaultGraphModel(
  obs: ObsidianVaultState,
  docs: DocRecord[]
): { nodes: GraphVisualNode[]; edges: GraphVisualEdge[] } {
  const nodeMap = new Map<string, GraphVisualNode>();
  const edges: GraphVisualEdge[] = [];

  for (const n of obs.notes) {
    nodeMap.set(`note:${n.id}`, {
      id: `note:${n.id}`,
      label: n.title.length > 28 ? `${n.title.slice(0, 26)}…` : n.title,
      kind: 'note',
      x: 0,
      y: 0,
      degree: 0,
      isActive: n.id === obs.activeNoteId,
      isOrphan: false,
    });
  }

  if (obs.graphShowPapers) {
    for (const d of docs.slice(0, 24)) {
      const ck = d.citekey || d.id.slice(0, 8);
      nodeMap.set(`paper:${d.id}`, {
        id: `paper:${d.id}`,
        label: `@${ck}`,
        kind: 'paper',
        x: 0,
        y: 0,
        degree: 0,
        isActive: false,
        isOrphan: false,
      });
    }
  }

  for (const n of obs.notes) {
    const srcKey = `note:${n.id}`;
    // Frontmatter doc/citekey link
    if (obs.graphShowPapers && (n.frontmatter.docId || n.frontmatter.citekey)) {
      const doc =
        docs.find((d) => d.id === n.frontmatter.docId) ??
        findDocByCitekeyOrId(docs, n.frontmatter.citekey);
      if (doc && nodeMap.has(`paper:${doc.id}`)) {
        edges.push({ source: srcKey, target: `paper:${doc.id}`, kind: 'cite' });
      }
    }

    // Body [[links]]
    const matches = n.body.matchAll(/!?\[\[([^\]]+)\]\]/g);
    for (const m of matches) {
      const rawTarget = m[1].split('|')[0].split('#')[0].trim();
      if (rawTarget.startsWith('@')) {
        if (obs.graphShowPapers) {
          const doc = findDocByCitekeyOrId(docs, rawTarget);
          if (doc && nodeMap.has(`paper:${doc.id}`)) {
            edges.push({ source: srcKey, target: `paper:${doc.id}`, kind: 'cite' });
          }
        }
      } else {
        const dstNote = findNoteByTarget(obs.notes, rawTarget);
        if (dstNote && dstNote.id !== n.id) {
          edges.push({ source: srcKey, target: `note:${dstNote.id}`, kind: 'wikilink' });
        }
      }
    }

    // Tags
    if (obs.graphShowTags) {
      for (const tag of n.frontmatter.tags.slice(0, 5)) {
        const tagKey = `tag:${tag.toLowerCase()}`;
        if (!nodeMap.has(tagKey)) {
          nodeMap.set(tagKey, {
            id: tagKey,
            label: `#${tag}`,
            kind: 'tag',
            x: 0,
            y: 0,
            degree: 0,
            isActive: obs.activeTagFilter.toLowerCase() === tag.toLowerCase(),
            isOrphan: false,
          });
        }
        edges.push({ source: srcKey, target: tagKey, kind: 'tag' });
      }
    }
  }

  // Compute note-to-note / paper degree for orphan detection (ignoring tags so true unlinked zettels stand out)
  const structuralDeg = new Map<string, number>();
  for (const e of edges) {
    const a = nodeMap.get(e.source);
    const b = nodeMap.get(e.target);
    if (a) a.degree++;
    if (b) b.degree++;
    if (e.kind !== 'tag') {
      structuralDeg.set(e.source, (structuralDeg.get(e.source) ?? 0) + 1);
      structuralDeg.set(e.target, (structuralDeg.get(e.target) ?? 0) + 1);
    }
  }
  for (const node of nodeMap.values()) {
    if (node.kind === 'note' && (structuralDeg.get(node.id) ?? 0) === 0) {
      node.isOrphan = true;
    }
  }

  // Filter by 1-hop / 2-hop neighborhood or Orphans Only
  let allowedIds = new Set<string>(nodeMap.keys());
  if (obs.graphOrphansOnly) {
    allowedIds = new Set(
      Array.from(nodeMap.values())
        .filter((n) => n.kind === 'note' && n.isOrphan)
        .map((n) => n.id)
    );
  } else if (obs.graphHops === '1' || obs.graphHops === '2') {
    const centerId = `note:${obs.activeNoteId}`;
    const reachable = new Set<string>([centerId]);
    const maxDepth = obs.graphHops === '1' ? 1 : 2;
    for (let step = 0; step < maxDepth; step++) {
      const snapshot = new Set(reachable);
      for (const e of edges) {
        if (snapshot.has(e.source)) reachable.add(e.target);
        if (snapshot.has(e.target)) reachable.add(e.source);
      }
    }
    allowedIds = reachable;
  }

  const finalNodes = Array.from(nodeMap.values()).filter((n) => allowedIds.has(n.id));
  const finalEdges = edges.filter((e) => allowedIds.has(e.source) && allowedIds.has(e.target));

  // Deterministic circular seed + 48 iterations of Fruchterman-Reingold force relaxation
  const W = 820;
  const H = 500;
  finalNodes.forEach((n, idx) => {
    const saved = obs.graphPositions[n.id];
    if (saved) {
      n.x = saved.x;
      n.y = saved.y;
    } else {
      const angle = (2 * Math.PI * idx) / Math.max(1, finalNodes.length);
      const radius = n.isActive ? 10 : n.kind === 'note' ? 145 : 205;
      n.x = W / 2 + Math.cos(angle) * radius;
      n.y = H / 2 + Math.sin(angle) * (radius * 0.78);
    }
  });

  // Relax positions for unsaved nodes
  const unsavedExists = finalNodes.some((n) => !obs.graphPositions[n.id]);
  if (unsavedExists && finalNodes.length > 1) {
    const posIndex = new Map(finalNodes.map((n) => [n.id, n]));
    for (let iter = 0; iter < 42; iter++) {
      const disp = new Map<string, { dx: number; dy: number }>();
      for (const n of finalNodes) disp.set(n.id, { dx: 0, dy: 0 });

      for (let i = 0; i < finalNodes.length; i++) {
        for (let j = i + 1; j < finalNodes.length; j++) {
          const u = finalNodes[i];
          const v = finalNodes[j];
          const dx = u.x - v.x;
          const dy = u.y - v.y;
          const distSq = Math.max(120, dx * dx + dy * dy);
          const dist = Math.sqrt(distSq);
          const repulse = 4800 / distSq;
          const fx = (dx / dist) * repulse;
          const fy = (dy / dist) * repulse;
          disp.get(u.id)!.dx += fx;
          disp.get(u.id)!.dy += fy;
          disp.get(v.id)!.dx -= fx;
          disp.get(v.id)!.dy -= fy;
        }
      }

      for (const e of finalEdges) {
        const u = posIndex.get(e.source);
        const v = posIndex.get(e.target);
        if (!u || !v) continue;
        const dx = v.x - u.x;
        const dy = v.y - u.y;
        const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        const attract = (dist - 115) * 0.045;
        const fx = (dx / dist) * attract;
        const fy = (dy / dist) * attract;
        disp.get(u.id)!.dx += fx;
        disp.get(u.id)!.dy += fy;
        disp.get(v.id)!.dx -= fx;
        disp.get(v.id)!.dy -= fy;
      }

      for (const n of finalNodes) {
        if (obs.graphPositions[n.id]) continue;
        const d = disp.get(n.id)!;
        // Center gravity
        d.dx += (W / 2 - n.x) * 0.025;
        d.dy += (H / 2 - n.y) * 0.025;
        n.x = Math.max(55, Math.min(W - 55, n.x + Math.max(-18, Math.min(18, d.dx))));
        n.y = Math.max(40, Math.min(H - 40, n.y + Math.max(-18, Math.min(18, d.dy))));
      }
    }
  }

  return { nodes: finalNodes, edges: finalEdges };
}

// --- Obsidian Sub-Suite UI Renderer ---

function renderObsidianSubSuite(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  const obs = state.obsidian;
  let activeNote = obs.notes.find((n) => n.id === obs.activeNoteId) ?? obs.notes[0];
  if (!activeNote) {
    activeNote = buildObsidianNoteFromTemplate('zettel', ctx.docs);
    obs.notes.push(activeNote);
    obs.activeNoteId = activeNote.id;
  }

  // Filter notes for sidebar
  const q = obs.searchQuery.trim().toLowerCase();
  const filteredNotes = obs.notes.filter((n) => {
    if (obs.activeStatusFilter !== 'all' && n.frontmatter.status !== obs.activeStatusFilter) {
      return false;
    }
    if (obs.activeTagFilter) {
      const needle = obs.activeTagFilter.toLowerCase();
      const hasFm = n.frontmatter.tags.some((t) => t.toLowerCase() === needle);
      const hasBody = n.body.toLowerCase().includes(`#${needle}`);
      if (!hasFm && !hasBody) return false;
    }
    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) ||
      n.body.toLowerCase().includes(q) ||
      n.frontmatter.citekey.toLowerCase().includes(q) ||
      n.frontmatter.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  // Collect all tags across vault
  const allVaultTags = Array.from(
    new Set(obs.notes.flatMap((n) => n.frontmatter.tags))
  ).sort();

  // Mini-calendar calculation for obs.calendarMonthIso
  const [calYearStr, calMonthStr] = (obs.calendarMonthIso || currentMonthIso()).split('-');
  const calYear = parseInt(calYearStr, 10) || new Date().getFullYear();
  const calMonth = (parseInt(calMonthStr, 10) || new Date().getMonth() + 1) - 1;
  const firstOfMonth = new Date(calYear, calMonth, 1);
  const startWeekday = (firstOfMonth.getDay() + 6) % 7; // Mon=0..Sun=6
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const dailyLogDates = new Set(
    obs.notes
      .filter((n) => n.folder === '40 Daily Lab Logs' || /^Lab Log \d{4}-\d{2}-\d{2}/.test(n.title))
      .map((n) => {
        const m = /(\d{4}-\d{2}-\d{2})/.exec(n.title);
        return m ? m[1] : '';
      })
      .filter(Boolean)
  );

  let miniCalCells = '';
  for (let pad = 0; pad < startWeekday; pad++) {
    miniCalCells += `<span></span>`;
  }
  const todayStr = todayIsoDate();
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isToday = iso === todayStr;
    const hasLog = dailyLogDates.has(iso);
    miniCalCells += `<button class="fks-minical-day ${isToday ? 'is-today' : ''} ${hasLog ? 'has-log' : ''}" data-obs-cal-day="${iso}" title="Open or create Lab Log ${iso}">${day}</button>`;
  }

  // Backlinks & Outgoing links & Unlinked mentions for activeNote
  const backlinks = obs.notes.filter((other) => {
    if (other.id === activeNote.id) return false;
    const matches = other.body.matchAll(/!?\[\[([^\]]+)\]\]/g);
    for (const m of matches) {
      const target = findNoteByTarget(obs.notes, m[1]);
      if (target && target.id === activeNote.id) return true;
    }
    return false;
  });

  const outgoingMatches = Array.from(activeNote.body.matchAll(/!?\[\[([^\]]+)\]\]/g)).map(
    (m) => m[1].split('|')[0].split('#')[0].trim()
  );
  const uniqueOutgoing = Array.from(new Set(outgoingMatches));
  const unlinkedHits = computeUnlinkedMentions(activeNote, obs.notes, ctx.docs);

  const pinnedNotes = filteredNotes.filter((n) => n.pinned);

  const folderTreeHtml = obs.folders
    .map((folder) => {
      const notesInFolder = filteredNotes.filter((n) => n.folder === folder);
      return `<div class="fks-tree-folder">
        <div class="fks-tree-folder-hdr">
          <span>📁 ${escapeHtml(folder)}</span>
          <span class="fks-badge">${notesInFolder.length}</span>
        </div>
        ${notesInFolder
          .map(
            (n) => `<div class="fks-note-item ${n.id === activeNote.id ? 'is-active' : ''}" data-obs-select-note="${escapeHtml(n.id)}">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${n.pinned ? '📌 ' : ''}${escapeHtml(n.title)}</span>
              <span style="font-size:10px;opacity:0.7;">${n.frontmatter.status === 'evergreen' ? '🌲' : n.frontmatter.status === 'budding' ? '🌿' : n.frontmatter.status === 'literature' ? '📖' : n.frontmatter.status === 'log' ? '🗓️' : '🌱'}</span>
            </div>`
          )
          .join('')}
      </div>`;
    })
    .join('');

  // Render workspace center according to obs.workspaceMode
  let centerHtml = '';
  if (obs.workspaceMode === 'graph') {
    const graphModel = buildVaultGraphModel(obs, ctx.docs);
    const nodeIndex = new Map(graphModel.nodes.map((n) => [n.id, n]));
    const svgEdges = graphModel.edges
      .map((e) => {
        const u = nodeIndex.get(e.source);
        const v = nodeIndex.get(e.target);
        if (!u || !v) return '';
        const stroke =
          e.kind === 'cite' ? '#0d9488' : e.kind === 'tag' ? 'var(--q-muted,#64748b)' : 'var(--q-link,#2c4f9e)';
        const dash = e.kind === 'tag' ? 'stroke-dasharray="3,3"' : '';
        return `<line x1="${u.x.toFixed(1)}" y1="${u.y.toFixed(1)}" x2="${v.x.toFixed(1)}" y2="${v.y.toFixed(1)}" stroke="${stroke}" stroke-opacity="0.45" stroke-width="1.5" ${dash} />`;
      })
      .join('');

    const svgNodes = graphModel.nodes
      .map((n) => {
        const fill =
          n.kind === 'paper'
            ? '#0d9488'
            : n.kind === 'tag'
              ? '#d97706'
              : n.isOrphan
                ? '#dc2626'
                : n.isActive
                  ? 'var(--q-link,#2c4f9e)'
                  : '#4f46e5';
        const r = n.isActive ? 11 : n.kind === 'tag' ? 6.5 : Math.min(12, 7 + n.degree * 0.6);
        return `<g class="fks-graph-node" data-gnode-id="${escapeHtml(n.id)}" transform="translate(${n.x.toFixed(1)},${n.y.toFixed(1)})" style="cursor:pointer;">
          <circle r="${r}" fill="${fill}" stroke="var(--q-surface,#fff)" stroke-width="2" />
          <text y="${r + 12}" text-anchor="middle" fill="var(--q-text,#2a2420)" font-size="10.5" font-weight="${n.isActive ? '700' : '500'}">${escapeHtml(n.label)}</text>
        </g>`;
      })
      .join('');

    centerHtml = `<div style="display:flex;flex-direction:column;flex:1;min-height:0;">
      <div class="fks-subbar">
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <strong>🕸️ Knowledge Force Graph</strong>
          <select class="fks-select" id="obs-graph-hops">
            <option value="all" ${obs.graphHops === 'all' ? 'selected' : ''}>Global Vault Graph</option>
            <option value="1" ${obs.graphHops === '1' ? 'selected' : ''}>Local 1-Hop Neighborhood</option>
            <option value="2" ${obs.graphHops === '2' ? 'selected' : ''}>Local 2-Hop Neighborhood</option>
          </select>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;">
            <input type="checkbox" id="obs-graph-papers" ${obs.graphShowPapers ? 'checked' : ''} /> @Papers
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;">
            <input type="checkbox" id="obs-graph-tags" ${obs.graphShowTags ? 'checked' : ''} /> #Tags
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;">
            <input type="checkbox" id="obs-graph-orphans" ${obs.graphOrphansOnly ? 'checked' : ''} /> Orphans Only
          </label>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <span class="fks-badge">${graphModel.nodes.length} nodes · ${graphModel.edges.length} edges</span>
          <button class="fks-btn fks-btn-xs" id="obs-graph-relayout">↻ Re-Layout</button>
        </div>
      </div>
      <div style="flex:1;overflow:hidden;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--q-verylight,#fbf8f1) 45%,var(--q-surface));position:relative;">
        <svg id="obs-force-svg" viewBox="0 0 820 500" style="width:100%;height:100%;max-height:100%;user-select:none;">
          ${svgEdges}
          ${svgNodes}
        </svg>
        <div style="position:absolute;left:12px;bottom:10px;font-size:11px;color:var(--q-muted);background:var(--q-surface);padding:4px 8px;border-radius:5px;border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);">
          Drag any node to pin position · Double-click Note/@Paper/#Tag to jump · Red = Orphan Zettel
        </div>
      </div>
    </div>`;
  } else if (obs.workspaceMode === 'canvas') {
    const activeBoard =
      obs.canvases.find((c) => c.id === obs.activeCanvasId) ?? obs.canvases[0];
    const nodeById = new Map(activeBoard.nodes.map((n) => [n.id, n]));
    const paletteHex: Record<string, string> = {
      '1': '#ef4444',
      '2': '#f59e0b',
      '3': '#10b981',
      '4': '#3b82f6',
      '5': '#6366f1',
      '6': '#0d9488',
    };

    const edgesSvg = activeBoard.edges
      .map((edge) => {
        const a = nodeById.get(edge.fromNode);
        const b = nodeById.get(edge.toNode);
        if (!a || !b) return '';
        const x1 = a.x + a.width / 2;
        const y1 = a.y + a.height / 2;
        const x2 = b.x + b.width / 2;
        const y2 = b.y + b.height / 2;
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        return `<g data-canvas-edge="${escapeHtml(edge.id)}" style="cursor:pointer;">
          <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--q-link,#2c4f9e)" stroke-width="2.2" marker-end="url(#fks-arrow)" />
          <rect x="${mx - 48}" y="${my - 10}" width="96" height="20" rx="4" fill="var(--q-surface,#fff)" stroke="var(--q-link,#2c4f9e)" stroke-width="1" />
          <text x="${mx}" y="${my + 4}" text-anchor="middle" font-size="10.5" fill="var(--q-text,#2a2420)">${escapeHtml(edge.label || 'relates')}</text>
        </g>`;
      })
      .join('');

    const cardsHtml = activeBoard.nodes
      .map((cn) => {
        const accent = paletteHex[cn.color || '4'] || cn.color || 'var(--q-link)';
        if (cn.type === 'group') {
          return `<div class="fks-cnode is-group" data-cnode-id="${escapeHtml(cn.id)}" style="left:${cn.x}px;top:${cn.y}px;width:${cn.width}px;height:${cn.height}px;border-color:${accent};">
            <div class="fks-cnode-hdr" data-cnode-drag="${escapeHtml(cn.id)}" style="background:color-mix(in srgb,${accent} 18%,var(--q-surface));">
              <span>🗂️ ${escapeHtml(cn.label || 'Group Frame')}</span>
              <button class="fks-btn fks-btn-xs" data-cnode-del="${escapeHtml(cn.id)}" title="Delete Group">×</button>
            </div>
            <div class="fks-cnode-resize" data-cnode-resize="${escapeHtml(cn.id)}"></div>
          </div>`;
        }

        let hdrTitle = 'Sticky Card';
        let innerContent = '';
        if (cn.type === 'file') {
          const linkedNote =
            obs.notes.find((n) => n.id === cn.noteId) ??
            findNoteByTarget(obs.notes, cn.file || '');
          hdrTitle = `📄 ${linkedNote ? linkedNote.title : cn.file || 'Vault Note'}`;
          innerContent = linkedNote
            ? `<div style="font-size:11px;opacity:0.9;">${escapeHtml(linkedNote.body.slice(0, 170))}…</div>
               <button class="fks-btn fks-btn-xs" style="margin-top:5px;" data-fks-open-note="${escapeHtml(linkedNote.id)}">Open Zettel ↗</button>`
            : `<div>Note reference</div>`;
        } else if (cn.type === 'link') {
          const linkedDoc = ctx.docs.find((d) => d.id === cn.docId);
          hdrTitle = `📚 @${linkedDoc?.citekey || 'Paper'}`;
          innerContent = linkedDoc
            ? `<div style="font-weight:600;">${escapeHtml(linkedDoc.title)}</div>
               <div style="font-size:10.5px;color:var(--q-muted);">${escapeHtml(linkedDoc.authors_display)} (${linkedDoc.year ?? 'n.d.'})</div>
               <button class="fks-btn fks-btn-xs" style="margin-top:5px;" data-fks-open-doc="${escapeHtml(linkedDoc.id)}">↗ Open PDF</button>`
            : `<div>${escapeHtml(cn.url || 'Paper Card')}</div>`;
        } else {
          hdrTitle = '🟨 Sticky Synthesis';
          innerContent = `<textarea class="fks-textarea" data-cnode-text="${escapeHtml(cn.id)}" style="width:100%;height:calc(100% - 6px);border:none;background:transparent;resize:none;font-size:11.5px;box-sizing:border-box;">${escapeHtml(cn.text || '')}</textarea>`;
        }

        return `<div class="fks-cnode" data-cnode-id="${escapeHtml(cn.id)}" style="left:${cn.x}px;top:${cn.y}px;width:${cn.width}px;height:${cn.height}px;border-top:3px solid ${accent};">
          <div class="fks-cnode-hdr" data-cnode-drag="${escapeHtml(cn.id)}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(hdrTitle)}</span>
            <span style="display:inline-flex;gap:2px;">
              <button class="fks-btn fks-btn-xs" data-cnode-color="${escapeHtml(cn.id)}" title="Cycle Card Color">🎨</button>
              <button class="fks-btn fks-btn-xs" data-cnode-connect="${escapeHtml(cn.id)}" title="Draw Labeled Arrow From This Card">→</button>
              <button class="fks-btn fks-btn-xs" data-cnode-del="${escapeHtml(cn.id)}" title="Remove Card">×</button>
            </span>
          </div>
          <div class="fks-cnode-body">${innerContent}</div>
          <div class="fks-cnode-resize" data-cnode-resize="${escapeHtml(cn.id)}"></div>
        </div>`;
      })
      .join('');

    centerHtml = `<div style="display:flex;flex-direction:column;flex:1;min-height:0;">
      <div class="fks-subbar">
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          <strong>🎨 JSONCanvas 1.0</strong>
          <select class="fks-select" id="obs-canvas-select">
            ${obs.canvases.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === activeBoard.id ? 'selected' : ''}>${escapeHtml(c.title)}</option>`).join('')}
          </select>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-new-board">+ Board</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-add-sticky">+ Sticky</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-add-note">+ Active Note</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-add-paper">+ @Paper</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-add-group">+ Group Frame</button>
        </div>
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-xs" id="obs-canvas-zoom-out">−</button>
          <span class="fks-badge">${Math.round(obs.canvasZoom * 100)}%</span>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-zoom-in">+</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-reset-view">Reset View</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-export">⬇ Export .canvas</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-import">⬆ Import .canvas</button>
        </div>
      </div>
      <div class="fks-canvas-viewport" id="obs-canvas-viewport">
        <div class="fks-canvas-stage" id="obs-canvas-stage" style="transform:translate(${obs.canvasPanX}px, ${obs.canvasPanY}px) scale(${obs.canvasZoom});">
          <svg width="2600" height="1800" style="position:absolute;left:0;top:0;z-index:2;pointer-events:visiblePainted;">
            <defs>
              <marker id="fks-arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
                <polygon points="0 0, 10 4, 0 8" fill="var(--q-link,#2c4f9e)" />
              </marker>
            </defs>
            ${edgesSvg}
          </svg>
          ${cardsHtml}
        </div>
        <div id="obs-canvas-connect-banner" style="display:none;position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:20;background:var(--q-link);color:var(--q-on-link,#fff);padding:5px 12px;border-radius:999px;font-size:12px;font-weight:600;">
          Click any target card header to complete labeled arrow (Esc to cancel)
        </div>
      </div>
    </div>`;
  } else {
    // Split / Editor / Preview Workspace
    const matchedDoc =
      (activeNote.frontmatter.docId
        ? ctx.docs.find((d) => d.id === activeNote.frontmatter.docId)
        : undefined) ??
      (activeNote.frontmatter.citekey
        ? findDocByCitekeyOrId(ctx.docs, activeNote.frontmatter.citekey)
        : undefined);

    const previewHtml = renderObsidianMarkdownToHtml(activeNote.body, obs.notes, ctx.docs, 0);
    const editorValue = obs.showRawYaml
      ? serializeNoteToMarkdownWithYaml(activeNote)
      : activeNote.body;

    centerHtml = `<div style="display:flex;flex-direction:column;flex:1;min-height:0;">
      <!-- Frontmatter Property Bar -->
      <div class="fks-fm-box">
        <input class="fks-input" id="obs-note-title" value="${escapeHtml(activeNote.title)}" style="font-weight:700;min-width:220px;flex:1;" title="Note Title" />
        <select class="fks-select" id="obs-note-folder" title="Slip-Box Folder">
          ${obs.folders.map((f) => `<option value="${escapeHtml(f)}" ${f === activeNote.folder ? 'selected' : ''}>${escapeHtml(f)}</option>`).join('')}
        </select>
        <select class="fks-select" id="obs-note-status" title="Zettel Maturity Status">
          <option value="seedling" ${activeNote.frontmatter.status === 'seedling' ? 'selected' : ''}>🌱 Seedling</option>
          <option value="budding" ${activeNote.frontmatter.status === 'budding' ? 'selected' : ''}>🌿 Budding</option>
          <option value="evergreen" ${activeNote.frontmatter.status === 'evergreen' ? 'selected' : ''}>🌲 Evergreen</option>
          <option value="literature" ${activeNote.frontmatter.status === 'literature' ? 'selected' : ''}>📖 Literature</option>
          <option value="log" ${activeNote.frontmatter.status === 'log' ? 'selected' : ''}>🗓️ Lab Log</option>
        </select>
        <button class="fks-btn fks-btn-xs" id="obs-note-pin" title="Pin / Unpin Note">${activeNote.pinned ? '📌 Pinned' : '📍 Pin'}</button>
        <button class="fks-btn fks-btn-xs" id="obs-toggle-yaml" title="Toggle Raw YAML Frontmatter">${obs.showRawYaml ? 'Structured Props' : 'YAML ---'}</button>
        <button class="fks-btn fks-btn-xs" id="obs-delete-note" title="Delete Active Note">🗑️</button>
      </div>
      <div class="fks-fm-box" style="padding-top:5px;padding-bottom:5px;font-size:11.5px;">
        <span style="color:var(--q-muted);font-weight:600;">Tags:</span>
        ${activeNote.frontmatter.tags
          .map(
            (t) =>
              `<span class="fks-badge">#${escapeHtml(t)} <span data-obs-rm-tag="${escapeHtml(t)}" style="cursor:pointer;margin-left:4px;">×</span></span>`
          )
          .join('')}
        <input class="fks-input" id="obs-add-tag-input" placeholder="+ tag ⏎" style="width:82px;padding:2px 6px;font-size:11px;" />
        <span style="color:var(--q-muted);font-weight:600;margin-left:6px;">Aliases:</span>
        <input class="fks-input" id="obs-aliases-input" value="${escapeHtml(activeNote.frontmatter.aliases.join(', '))}" placeholder="comma-separated" style="width:130px;padding:2px 6px;font-size:11px;" />
        <span style="color:var(--q-muted);font-weight:600;margin-left:6px;">Citekey:</span>
        <input class="fks-input" id="obs-citekey-input" value="${escapeHtml(activeNote.frontmatter.citekey)}" placeholder="@citekey" style="width:105px;padding:2px 6px;font-size:11px;" />
        ${matchedDoc ? `<button class="fks-btn fks-btn-xs fks-btn-primary" data-fks-open-doc="${escapeHtml(matchedDoc.id)}">↗ PDF</button>` : ''}
      </div>

      <!-- Formatting & Slash Toolbar -->
      <div class="fks-subbar" style="padding:4px 10px;">
        <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-xs" data-obs-fmt="bold" title="Bold"><b>B</b></button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="italic" title="Italic"><i>I</i></button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="highlight" title="Highlight ==text==">==Hi==</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="wikilink" title="Insert [[WikiLink]]">[[Link]]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="cite" title="Insert [[@citekey]]">[[@Cite]]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="transclude" title="Transclude ![[Note]]">![[Embed]]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="callout-claim" title="Insert Claim Callout">[!claim]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="callout-evidence" title="Insert Evidence Callout">[!evidence]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="math" title="Insert KaTeX Block">$$∑</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="dataview" title="Insert Live Dataview Query">📊 Dataview</button>
          <button class="fks-btn fks-btn-xs" id="obs-slash-btn" title="Open / Slash Command Menu">/ Slash</button>
        </div>
        <div style="display:flex;gap:4px;align-items:center;">
          <button class="fks-btn fks-btn-xs" id="obs-export-md">⬇ .md</button>
          <button class="fks-btn fks-btn-xs" id="obs-export-bundle">⬇ Vault Bundle</button>
          <button class="fks-btn fks-btn-xs" id="obs-import-bundle">⬆ Import .md</button>
        </div>
      </div>

      <!-- Split Panes -->
      <div class="fks-split-panes">
        ${
          obs.workspaceMode !== 'preview'
            ? `<div class="fks-editor-col">
                <div id="obs-editor-popover" class="fks-popover" style="display:none;"></div>
                <textarea class="fks-editor-textarea" id="obs-md-textarea" spellcheck="false" placeholder="Write Markdown, type '/' for commands or '[[' to autocomplete notes & @papers...">${escapeHtml(editorValue)}</textarea>
              </div>`
            : ''
        }
        ${
          obs.workspaceMode !== 'editor'
            ? `<div class="fks-preview-col" id="obs-live-preview">${previewHtml}</div>`
            : ''
        }
      </div>
    </div>`;
  }

  host.innerHTML = `
    <!-- Left Slip-Box Explorer & Mini Calendar -->
    <aside class="fks-sidebar">
      <div style="display:flex;gap:4px;">
        <input class="fks-input" id="obs-vault-search" value="${escapeHtml(obs.searchQuery)}" placeholder="Search vault, #tags, @citekey…" style="flex:1;" />
        <button class="fks-btn fks-btn-xs fks-btn-primary" id="obs-new-zettel" title="New Permanent Zettel">+ Note</button>
      </div>

      <div style="display:flex;gap:4px;flex-wrap:wrap;">
        <select class="fks-select" id="obs-template-select" style="flex:1;font-size:11.5px;">
          <option value="">+ From Template…</option>
          <option value="zettel">🌱 Permanent Atomic Zettel</option>
          <option value="lit">📖 Literature Synthesis Note</option>
          <option value="moc">🗺️ Map of Content (MOC)</option>
          <option value="protocol">🧪 Empirical Protocol</option>
          <option value="daily">🗓️ Today's Lab Log</option>
        </select>
        <button class="fks-btn fks-btn-xs" id="obs-today-log-btn" title="Open Today's Daily Research Note">🗓️ Today</button>
      </div>

      ${
        ctx.docs.length > 0
          ? `<div style="display:flex;gap:4px;">
              <select class="fks-select" id="obs-lit-doc-picker" style="flex:1;font-size:11px;">
                <option value="">Sync LitNote from @Paper…</option>
                ${ctx.docs.map((d) => `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 34))}</option>`).join('')}
              </select>
            </div>`
          : ''
      }

      <!-- Mini Calendar Picker -->
      <div class="fks-minical">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;font-weight:700;">
          <button class="fks-btn fks-btn-xs" id="obs-cal-prev">‹</button>
          <span>🗓️ Lab Logs · ${calYear}-${String(calMonth + 1).padStart(2, '0')}</span>
          <button class="fks-btn fks-btn-xs" id="obs-cal-next">›</button>
        </div>
        <div class="fks-minical-grid" style="color:var(--q-muted);font-weight:600;">
          <span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>
        </div>
        <div class="fks-minical-grid">${miniCalCells}</div>
      </div>

      <!-- Tag & Status Filters -->
      <div style="display:flex;gap:4px;align-items:center;">
        <select class="fks-select" id="obs-status-filter" style="flex:1;font-size:11px;">
          <option value="all" ${obs.activeStatusFilter === 'all' ? 'selected' : ''}>All Maturity</option>
          <option value="evergreen" ${obs.activeStatusFilter === 'evergreen' ? 'selected' : ''}>🌲 Evergreen</option>
          <option value="budding" ${obs.activeStatusFilter === 'budding' ? 'selected' : ''}>🌿 Budding</option>
          <option value="seedling" ${obs.activeStatusFilter === 'seedling' ? 'selected' : ''}>🌱 Seedling</option>
          <option value="literature" ${obs.activeStatusFilter === 'literature' ? 'selected' : ''}>📖 Literature</option>
          <option value="log" ${obs.activeStatusFilter === 'log' ? 'selected' : ''}>🗓️ Lab Logs</option>
        </select>
        <button class="fks-btn fks-btn-xs" id="obs-new-folder">+ Folder</button>
      </div>
      ${
        allVaultTags.length > 0
          ? `<div style="display:flex;gap:3px;flex-wrap:wrap;">
              ${obs.activeTagFilter ? `<span class="fks-badge fks-badge-warn" id="obs-clear-tag" style="cursor:pointer;">Clear #${escapeHtml(obs.activeTagFilter)} ×</span>` : ''}
              ${allVaultTags
                .slice(0, 10)
                .map(
                  (t) =>
                    `<span class="fks-badge" data-fks-tag-chip="${escapeHtml(t)}" style="cursor:pointer;${obs.activeTagFilter === t ? 'outline:1.5px solid var(--q-link);' : ''}">#${escapeHtml(t)}</span>`
                )
                .join('')}
            </div>`
          : ''
      }

      ${
        pinnedNotes.length > 0
          ? `<div>
              <div class="fks-section-title"><span>📌 Pinned</span><span>${pinnedNotes.length}</span></div>
              ${pinnedNotes
                .map(
                  (n) =>
                    `<div class="fks-note-item ${n.id === activeNote.id ? 'is-active' : ''}" data-obs-select-note="${escapeHtml(n.id)}"><span>📌 ${escapeHtml(n.title)}</span></div>`
                )
                .join('')}
            </div>`
          : ''
      }

      <div style="flex:1;">
        <div class="fks-section-title" style="margin-bottom:4px;"><span>Slip-Box Folders</span><span>${filteredNotes.length}</span></div>
        ${folderTreeHtml}
      </div>
    </aside>

    <!-- Main Workspace Column -->
    <section class="fks-main">
      <div class="fks-subbar" style="background:var(--q-surface);">
        <div style="display:flex;gap:5px;align-items:center;">
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'split' ? 'fks-btn-primary' : ''}" data-obs-mode="split">◫ Split Live</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'editor' ? 'fks-btn-primary' : ''}" data-obs-mode="editor">✎ Editor</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'preview' ? 'fks-btn-primary' : ''}" data-obs-mode="preview">📖 Reader View</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'graph' ? 'fks-btn-primary' : ''}" data-obs-mode="graph">🕸️ Force Graph</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'canvas' ? 'fks-btn-primary' : ''}" data-obs-mode="canvas">🎨 JSONCanvas</button>
        </div>
        <div style="font-size:11px;color:var(--q-muted);">
          ${activeNote.body.trim().split(/\s+/).filter(Boolean).length} words · Updated ${escapeHtml(activeNote.updatedAt.slice(0, 16).replace('T', ' '))}
        </div>
      </div>
      ${centerHtml}
    </section>

    <!-- Right Backlinks & Unlinked Mentions Inspector -->
    <aside class="fks-inspector">
      <div>
        <div class="fks-section-title"><span>↩ Linked Backlinks</span><span class="fks-badge">${backlinks.length}</span></div>
        ${
          backlinks.length === 0
            ? `<div style="font-size:11.5px;color:var(--q-muted);margin-top:4px;">No incoming <code>[[${escapeHtml(activeNote.title)}]]</code> links yet.</div>`
            : backlinks
                .map(
                  (bn) => `<div style="margin-top:6px;padding:6px 8px;border-radius:5px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 18%,transparent);">
                    <a class="fks-wikilink" data-fks-open-note="${escapeHtml(bn.id)}">${escapeHtml(bn.title)}</a>
                    <div style="font-size:11px;color:var(--q-muted);margin-top:2px;">${escapeHtml(bn.folder)}</div>
                  </div>`
                )
                .join('')
        }
      </div>

      <div>
        <div class="fks-section-title"><span>↪ Outgoing Links</span><span class="fks-badge">${uniqueOutgoing.length}</span></div>
        ${
          uniqueOutgoing.length === 0
            ? `<div style="font-size:11.5px;color:var(--q-muted);margin-top:4px;">Use <code>[[Note]]</code> or <code>[[@citekey]]</code> to weave slip-box links.</div>`
            : `<div style="display:flex;flex-direction:column;gap:4px;margin-top:5px;">
                ${uniqueOutgoing
                  .map((target) => {
                    if (target.startsWith('@')) {
                      const doc = findDocByCitekeyOrId(ctx.docs, target);
                      return doc
                        ? `<div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;"><span>📄 ${escapeHtml(target)}</span><button class="fks-btn fks-btn-xs" data-fks-open-doc="${escapeHtml(doc.id)}">↗ PDF</button></div>`
                        : `<div style="font-size:11.5px;color:var(--q-muted);">📄 ${escapeHtml(target)}</div>`;
                    }
                    const dst = findNoteByTarget(obs.notes, target);
                    return dst
                      ? `<a class="fks-wikilink" data-fks-open-note="${escapeHtml(dst.id)}" style="align-self:flex-start;">${escapeHtml(dst.title)}</a>`
                      : `<div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;"><span style="opacity:0.8;">${escapeHtml(target)}</span><button class="fks-btn fks-btn-xs" data-fks-create-note="${escapeHtml(target)}">+ Create</button></div>`;
                  })
                  .join('')}
              </div>`
        }
      </div>

      <div>
        <div class="fks-section-title">
          <span>🔍 Unlinked Mentions</span>
          <span class="fks-badge fks-badge-warn">${unlinkedHits.length}</span>
        </div>
        <div style="font-size:10.5px;color:var(--q-muted);margin:3px 0 6px;">
          Scans all vault notes &amp; library citekeys for plain-text matches:
        </div>
        ${
          unlinkedHits.length === 0
            ? `<div style="font-size:11.5px;color:var(--q-muted);">All detected mentions are already linked!</div>`
            : unlinkedHits
                .map(
                  (hit, idx) => `<div style="margin-bottom:6px;padding:6px 8px;border-radius:5px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                      <strong style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(hit.sourceNoteTitle)}</strong>
                      <button class="fks-btn fks-btn-xs fks-btn-primary" data-obs-link-hit="${idx}">[Link]</button>
                    </div>
                    <div style="font-size:10.5px;color:var(--q-muted);margin-top:3px;">Match: <code>${escapeHtml(hit.matchedTerm)}</code> → <code>${escapeHtml(hit.replacementLink)}</code></div>
                    <div style="font-size:10.5px;opacity:0.82;margin-top:2px;">${escapeHtml(hit.snippet)}</div>
                  </div>`
                )
                .join('')
        }
      </div>
    </aside>
  `;

  // --- Wire Obsidian Event Listeners ---

  const openOrCreateDailyLog = (isoDate: string) => {
    let logNote = obs.notes.find(
      (n) => n.id === `note-daily-${isoDate}` || n.title === `Lab Log ${isoDate}`
    );
    if (!logNote) {
      logNote = buildObsidianNoteFromTemplate('daily', ctx.docs, isoDate);
      obs.notes.unshift(logNote);
      ctx.onToast(`Created Daily Lab Log for ${isoDate}`);
    }
    obs.activeNoteId = logNote.id;
    if (obs.workspaceMode === 'graph' || obs.workspaceMode === 'canvas') {
      obs.workspaceMode = 'split';
    }
    saveSuiteState(state);
    rerender();
  };

  // Search input (preserve focus)
  const searchEl = host.querySelector<HTMLInputElement>('#obs-vault-search');
  searchEl?.addEventListener('input', () => {
    obs.searchQuery = searchEl.value;
    saveSuiteState(state);
    const pos = searchEl.selectionStart ?? searchEl.value.length;
    rerender();
    const nextSearch = host.querySelector<HTMLInputElement>('#obs-vault-search');
    if (nextSearch) {
      nextSearch.focus();
      nextSearch.setSelectionRange(pos, pos);
    }
  });

  host.querySelector('#obs-new-zettel')?.addEventListener('click', () => {
    const n = buildObsidianNoteFromTemplate('zettel', ctx.docs);
    obs.notes.unshift(n);
    obs.activeNoteId = n.id;
    obs.workspaceMode = 'split';
    saveSuiteState(state);
    rerender();
  });

  const tplSelect = host.querySelector<HTMLSelectElement>('#obs-template-select');
  tplSelect?.addEventListener('change', () => {
    const val = tplSelect.value as 'zettel' | 'lit' | 'moc' | 'protocol' | 'daily' | '';
    if (!val) return;
    if (val === 'daily') {
      openOrCreateDailyLog(todayIsoDate());
      return;
    }
    const created = buildObsidianNoteFromTemplate(val, ctx.docs);
    obs.notes.unshift(created);
    obs.activeNoteId = created.id;
    obs.workspaceMode = 'split';
    saveSuiteState(state);
    ctx.onToast(`Created "${created.title}"`);
    rerender();
  });

  host.querySelector('#obs-today-log-btn')?.addEventListener('click', () => {
    openOrCreateDailyLog(todayIsoDate());
  });

  const litDocPicker = host.querySelector<HTMLSelectElement>('#obs-lit-doc-picker');
  litDocPicker?.addEventListener('change', () => {
    const doc = ctx.docs.find((d) => d.id === litDocPicker.value);
    if (!doc) return;
    const hls = ctx.getDocHighlights ? ctx.getDocHighlights(doc.id) : undefined;
    const res = createOrUpdateLiteratureNoteForDoc(doc, hls);
    ctx.onToast(`Synced Literature Note: ${res.title}`);
  });

  // Mini-calendar controls
  host.querySelector('#obs-cal-prev')?.addEventListener('click', () => {
    const d = new Date(calYear, calMonth - 1, 1);
    obs.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    saveSuiteState(state);
    rerender();
  });
  host.querySelector('#obs-cal-next')?.addEventListener('click', () => {
    const d = new Date(calYear, calMonth + 1, 1);
    obs.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    saveSuiteState(state);
    rerender();
  });
  host.querySelectorAll<HTMLElement>('[data-obs-cal-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const iso = btn.dataset.obsCalDay;
      if (iso) openOrCreateDailyLog(iso);
    });
  });

  // Folder & Tag filters
  const statusFilterEl = host.querySelector<HTMLSelectElement>('#obs-status-filter');
  statusFilterEl?.addEventListener('change', () => {
    obs.activeStatusFilter = statusFilterEl.value;
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#obs-new-folder')?.addEventListener('click', () => {
    const folderName = window.prompt('New Vault Folder Name (e.g. "50 Referee Rebuttals"):', '50 Empirical Memos');
    if (folderName && folderName.trim()) {
      const clean = folderName.trim();
      if (!obs.folders.includes(clean)) {
        obs.folders.push(clean);
        saveSuiteState(state);
        ctx.onToast(`Added folder "${clean}"`);
        rerender();
      }
    }
  });

  host.querySelector('#obs-clear-tag')?.addEventListener('click', () => {
    obs.activeTagFilter = '';
    saveSuiteState(state);
    rerender();
  });

  host.querySelectorAll<HTMLElement>('[data-fks-tag-chip]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const tag = chip.dataset.fksTagChip || '';
      obs.activeTagFilter = obs.activeTagFilter === tag ? '' : tag;
      saveSuiteState(state);
      rerender();
    });
  });

  // Select note from tree
  host.querySelectorAll<HTMLElement>('[data-obs-select-note]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.obsSelectNote;
      if (id) {
        obs.activeNoteId = id;
        if (obs.workspaceMode === 'canvas') obs.workspaceMode = 'split';
        saveSuiteState(state);
        rerender();
      }
    });
  });

  // Workspace mode buttons
  host.querySelectorAll<HTMLElement>('[data-obs-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.obsMode as ObsidianWorkspaceMode;
      obs.workspaceMode = mode;
      saveSuiteState(state);
      rerender();
    });
  });

  // Delegated clicks for [[WikiLinks]], Ghost Note creation, @Paper opening, +Anki promotion
  host.querySelectorAll<HTMLElement>('[data-fks-open-note]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.preventDefault();
      const targetId = el.dataset.fksOpenNote;
      if (targetId) {
        obs.activeNoteId = targetId;
        if (obs.workspaceMode === 'graph' || obs.workspaceMode === 'canvas') {
          obs.workspaceMode = 'split';
        }
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-fks-create-note]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.preventDefault();
      const newTitle = (el.dataset.fksCreateNote || '').trim();
      if (!newTitle) return;
      const created = buildObsidianNoteFromTemplate('zettel', ctx.docs);
      created.title = newTitle;
      created.body = `# ${newTitle}\n\nLinked from [[${activeNote.title}]].\n`;
      obs.notes.unshift(created);
      obs.activeNoteId = created.id;
      saveSuiteState(state);
      ctx.onToast(`Created linked note "${newTitle}"`);
      rerender();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-fks-open-doc]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.preventDefault();
      const docId = el.dataset.fksOpenDoc;
      const pageAttr = el.dataset.fksDocPage;
      if (docId) {
        ctx.onOpenDoc(docId, pageAttr ? parseInt(pageAttr, 10) : undefined);
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-fks-promote-anki]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const raw = btn.dataset.fksPromoteAnki || '';
      if (raw) {
        appendQuickCaptureToVault(raw, 'anki_card');
        ctx.onToast('Promoted Callout claim into FSRS-6 Anki Studio!');
      }
    });
  });

  // 1-Click [Link] on Unlinked Mentions
  host.querySelectorAll<HTMLElement>('[data-obs-link-hit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.obsLinkHit || '-1', 10);
      const hit = unlinkedHits[idx];
      if (!hit) return;
      const targetNote = obs.notes.find((n) => n.id === hit.sourceNoteId);
      if (targetNote && linkUnlinkedMentionInNote(targetNote, hit.matchedTerm, hit.replacementLink)) {
        saveSuiteState(state);
        ctx.onToast(`Linked "${hit.matchedTerm}" → ${hit.replacementLink}`);
        rerender();
      }
    });
  });

  // Frontmatter & Live Editor bindings
  const titleInput = host.querySelector<HTMLInputElement>('#obs-note-title');
  titleInput?.addEventListener('change', () => {
    if (titleInput.value.trim()) {
      activeNote.title = titleInput.value.trim();
      activeNote.updatedAt = new Date().toISOString();
      saveSuiteState(state);
      rerender();
    }
  });

  const folderSelect = host.querySelector<HTMLSelectElement>('#obs-note-folder');
  folderSelect?.addEventListener('change', () => {
    activeNote.folder = folderSelect.value;
    activeNote.updatedAt = new Date().toISOString();
    saveSuiteState(state);
    rerender();
  });

  const statusSelect = host.querySelector<HTMLSelectElement>('#obs-note-status');
  statusSelect?.addEventListener('change', () => {
    activeNote.frontmatter.status = statusSelect.value as ZettelStatus;
    activeNote.updatedAt = new Date().toISOString();
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#obs-note-pin')?.addEventListener('click', () => {
    activeNote.pinned = !activeNote.pinned;
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#obs-toggle-yaml')?.addEventListener('click', () => {
    obs.showRawYaml = !obs.showRawYaml;
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#obs-delete-note')?.addEventListener('click', () => {
    if (obs.notes.length <= 1) {
      ctx.onToast('Vault must retain at least one note.');
      return;
    }
    obs.notes = obs.notes.filter((n) => n.id !== activeNote.id);
    obs.activeNoteId = obs.notes[0].id;
    saveSuiteState(state);
    ctx.onToast(`Deleted "${activeNote.title}"`);
    rerender();
  });

  const addTagInput = host.querySelector<HTMLInputElement>('#obs-add-tag-input');
  addTagInput?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && addTagInput.value.trim()) {
      ev.preventDefault();
      const clean = addTagInput.value.trim().replace(/^#/, '');
      if (clean && !activeNote.frontmatter.tags.includes(clean)) {
        activeNote.frontmatter.tags.push(clean);
        activeNote.updatedAt = new Date().toISOString();
        saveSuiteState(state);
        rerender();
      }
    }
  });

  host.querySelectorAll<HTMLElement>('[data-obs-rm-tag]').forEach((el) => {
    el.addEventListener('click', () => {
      const rm = el.dataset.obsRmTag;
      activeNote.frontmatter.tags = activeNote.frontmatter.tags.filter((t) => t !== rm);
      saveSuiteState(state);
      rerender();
    });
  });

  const aliasesInput = host.querySelector<HTMLInputElement>('#obs-aliases-input');
  aliasesInput?.addEventListener('change', () => {
    activeNote.frontmatter.aliases = aliasesInput.value
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    saveSuiteState(state);
    rerender();
  });

  const citekeyInput = host.querySelector<HTMLInputElement>('#obs-citekey-input');
  citekeyInput?.addEventListener('change', () => {
    activeNote.frontmatter.citekey = citekeyInput.value.trim().replace(/^@/, '');
    saveSuiteState(state);
    rerender();
  });

  // Live Editor + Slash Commands + [[WikiLink]] / [[@citekey]] Autocomplete
  const mdTextarea = host.querySelector<HTMLTextAreaElement>('#obs-md-textarea');
  const popoverEl = host.querySelector<HTMLElement>('#obs-editor-popover');
  const previewContainer = host.querySelector<HTMLElement>('#obs-live-preview');

  const wirePreviewCheckboxes = () => {
    if (!previewContainer) return;
    previewContainer.querySelectorAll<HTMLInputElement>('[data-fks-md-line]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const lineIdx = parseInt(chk.dataset.fksMdLine || '-1', 10);
        const lines = activeNote.body.split(/\r?\n/);
        if (lineIdx >= 0 && lineIdx < lines.length) {
          lines[lineIdx] = chk.checked
            ? lines[lineIdx].replace(/\[\s\]/, '[x]')
            : lines[lineIdx].replace(/\[[xX]\]/, '[ ]');
          activeNote.body = lines.join('\n');
          activeNote.updatedAt = new Date().toISOString();
          saveSuiteState(state);
          rerender();
        }
      });
    });
  };
  wirePreviewCheckboxes();

  const insertSnippetAtCursor = (snippet: string, replaceBackChars = 0) => {
    if (!mdTextarea) return;
    const start = Math.max(0, mdTextarea.selectionStart - replaceBackChars);
    const end = mdTextarea.selectionEnd;
    const val = mdTextarea.value;
    mdTextarea.value = val.slice(0, start) + snippet + val.slice(end);
    if (obs.showRawYaml) {
      applyRawYamlFrontmatterToNote(activeNote, mdTextarea.value);
    } else {
      activeNote.body = mdTextarea.value;
    }
    activeNote.updatedAt = new Date().toISOString();
    saveSuiteState(state);
    if (popoverEl) popoverEl.style.display = 'none';
    rerender();
  };

  const showSlashCommandPopover = (replaceSlashChar: boolean) => {
    if (!popoverEl) return;
    const commands: { label: string; desc: string; snippet: string }[] = [
      {
        label: '/callout — Scholarly Claim Callout',
        desc: 'Insert > [!claim] block',
        snippet: `> [!claim] Core Proposition\n> State the falsifiable claim and supporting mechanism.\n`,
      },
      {
        label: '/dataview — Live Vault Dataview TABLE',
        desc: 'Query notes by folder, status & tags',
        snippet: '```dataview\nTABLE folder AS "Folder", status AS "Status", citekey AS "Citekey"\nFROM ""\nSORT updatedAt DESC\nLIMIT 10\n```\n',
      },
      {
        label: '/dataview-papers — Query Library @Papers',
        desc: 'Run live Dataview over ctx.docs PDFs',
        snippet: '```dataview\nTABLE authors AS "Authors", year AS "Year", venue AS "Venue", rating AS "Rating"\nFROM @papers\nSORT year DESC\nLIMIT 8\n```\n',
      },
      {
        label: '/math — Display KaTeX Equation',
        desc: 'Insert $$...$$ equation block',
        snippet: `$$\n\\hat{\\beta}_{IV} = (Z^T X)^{-1} Z^T y\n$$\n`,
      },
      {
        label: '/cite — Cite Library @Paper',
        desc: 'Insert [[@citekey]] provenance link',
        snippet: ctx.docs[0]
          ? `[[@${ctx.docs[0].citekey || ctx.docs[0].id.slice(0, 8)}]]`
          : `[[@vaswani2017attention]]`,
      },
      {
        label: '/table — Markdown Comparison Matrix',
        desc: 'Insert 3-column academic table',
        snippet: `| Study | Identification / Model | Primary Finding |\n| --- | --- | --- |\n| Baseline | OLS / Cross-Section | Biased under confounding |\n| Proposed | Cohort-Weighted ATT | Unbiased dynamic trajectory |\n`,
      },
      {
        label: '/transclude — Block Transclusion ![[Note]]',
        desc: 'Embed another vault zettel inline',
        snippet: `![[${obs.notes.find((n) => n.id !== activeNote.id)?.title ?? activeNote.title}]]\n`,
      },
    ];

    popoverEl.innerHTML = `<div style="font-size:10.5px;font-weight:700;color:var(--q-muted);padding:2px 6px;">Slash Commands</div>
      ${commands
        .map(
          (c, i) => `<button class="fks-popover-item" data-slash-idx="${i}">
            <strong>${escapeHtml(c.label)}</strong>
            <span style="font-size:10.5px;color:var(--q-muted);">${escapeHtml(c.desc)}</span>
          </button>`
        )
        .join('')}`;
    popoverEl.style.display = 'block';
    popoverEl.querySelectorAll<HTMLElement>('[data-slash-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.slashIdx || '0', 10);
        const cmd = commands[idx];
        if (cmd) insertSnippetAtCursor(cmd.snippet, replaceSlashChar ? 1 : 0);
      });
    });
  };

  host.querySelector('#obs-slash-btn')?.addEventListener('click', () => {
    showSlashCommandPopover(false);
  });

  // Formatting buttons
  host.querySelectorAll<HTMLElement>('[data-obs-fmt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.obsFmt;
      if (!mdTextarea) return;
      const sel = mdTextarea.value.slice(mdTextarea.selectionStart, mdTextarea.selectionEnd) || 'text';
      if (kind === 'bold') insertSnippetAtCursor(`**${sel}**`);
      else if (kind === 'italic') insertSnippetAtCursor(`*${sel}*`);
      else if (kind === 'highlight') insertSnippetAtCursor(`==${sel}==`);
      else if (kind === 'wikilink') insertSnippetAtCursor(`[[${sel === 'text' ? obs.notes[0]?.title || 'Note' : sel}]]`);
      else if (kind === 'cite') {
        const ck = ctx.docs[0]?.citekey || 'vaswani2017attention';
        insertSnippetAtCursor(`[[@${ck}]]`);
      } else if (kind === 'transclude') {
        const other = obs.notes.find((n) => n.id !== activeNote.id) ?? activeNote;
        insertSnippetAtCursor(`\n![[${other.title}]]\n`);
      } else if (kind === 'callout-claim') {
        insertSnippetAtCursor(`\n> [!claim] Key Claim\n> ${sel}\n`);
      } else if (kind === 'callout-evidence') {
        insertSnippetAtCursor(`\n> [!evidence] Empirical Evidence\n> ${sel}\n`);
      } else if (kind === 'math') {
        insertSnippetAtCursor(`\n$$\n\\sum_{i=1}^{n} w_i (Y_i - \\hat{\\mu}(X_i)) = 0\n$$\n`);
      } else if (kind === 'dataview') {
        insertSnippetAtCursor(
          '\n```dataview\nTABLE status, folder, citekey\nFROM ""\nSORT updatedAt DESC\nLIMIT 8\n```\n'
        );
      }
    });
  });

  mdTextarea?.addEventListener('input', () => {
    if (obs.showRawYaml) {
      applyRawYamlFrontmatterToNote(activeNote, mdTextarea.value);
    } else {
      activeNote.body = mdTextarea.value;
    }
    activeNote.updatedAt = new Date().toISOString();
    saveSuiteState(state);

    // Live-update preview without losing textarea cursor!
    if (previewContainer) {
      previewContainer.innerHTML = renderObsidianMarkdownToHtml(
        activeNote.body,
        obs.notes,
        ctx.docs,
        0
      );
      wirePreviewCheckboxes();
    }

    // Check for `[[` WikiLink / @Citekey autocomplete or `/` slash command trigger
    const cursor = mdTextarea.selectionStart;
    const before = mdTextarea.value.slice(0, cursor);
    const wikiTrigger = /\[\[([^\][\n]{0,36})$/.exec(before);
    if (wikiTrigger && popoverEl) {
      const query = wikiTrigger[1].toLowerCase();
      const replaceLen = wikiTrigger[0].length;
      const candidates: { display: string; sub: string; insert: string }[] = [];

      if (!query.startsWith('@')) {
        for (const n of obs.notes) {
          if (!query || n.title.toLowerCase().includes(query) || n.frontmatter.aliases.some((a) => a.toLowerCase().includes(query))) {
            candidates.push({
              display: `📄 ${n.title}`,
              sub: n.folder,
              insert: `[[${n.title}]]`,
            });
          }
        }
      }
      const cleanQ = query.replace(/^@/, '');
      for (const d of ctx.docs) {
        const ck = d.citekey || d.id.slice(0, 8);
        if (!cleanQ || ck.toLowerCase().includes(cleanQ) || d.title.toLowerCase().includes(cleanQ)) {
          candidates.push({
            display: `📚 @${ck}`,
            sub: `${d.title} (${d.year ?? 'n.d.'})`,
            insert: `[[@${ck}]]`,
          });
        }
      }

      if (candidates.length > 0) {
        popoverEl.innerHTML = `<div style="font-size:10.5px;font-weight:700;color:var(--q-muted);padding:2px 6px;">Link Note or @Paper</div>
          ${candidates
            .slice(0, 10)
            .map(
              (c, idx) => `<button class="fks-popover-item" data-wiki-idx="${idx}">
                <strong>${escapeHtml(c.display)}</strong>
                <span style="font-size:10.5px;color:var(--q-muted);">${escapeHtml(c.sub)}</span>
              </button>`
            )
            .join('')}`;
        popoverEl.style.display = 'block';
        popoverEl.querySelectorAll<HTMLElement>('[data-wiki-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = parseInt(btn.dataset.wikiIdx || '0', 10);
            const chosen = candidates[idx];
            if (chosen) insertSnippetAtCursor(chosen.insert, replaceLen);
          });
        });
        return;
      }
    }

    if (/(?:^|\n|\s)\/$/.test(before)) {
      showSlashCommandPopover(true);
      return;
    }

    if (popoverEl) popoverEl.style.display = 'none';
  });

  // Markdown single-note & bundle export/import
  host.querySelector('#obs-export-md')?.addEventListener('click', () => {
    const safeName = activeNote.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
    triggerTextDownload(`${safeName}.md`, serializeNoteToMarkdownWithYaml(activeNote), 'text/markdown');
    ctx.onToast(`Exported ${safeName}.md`);
  });

  host.querySelector('#obs-export-bundle')?.addEventListener('click', () => {
    const bundle = obs.notes
      .map((n) => `<!-- FOLIO_NOTE_FOLDER: ${n.folder} -->\n${serializeNoteToMarkdownWithYaml(n)}`)
      .join('\n\n<!-- === FOLIO_VAULT_DIVIDER === -->\n\n');
    triggerTextDownload(`folio-obsidian-vault-${todayIsoDate()}.md`, bundle, 'text/markdown');
    ctx.onToast(`Exported ${obs.notes.length} notes as Markdown Vault Bundle.`);
  });

  host.querySelector('#obs-import-bundle')?.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.md,.markdown,.txt';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      const raw = await file.text();
      const chunks = raw.split(/<!-- === FOLIO_VAULT_DIVIDER === -->/g);
      let imported = 0;
      for (const chunk of chunks) {
        const trimmedChunk = chunk.trim();
        if (!trimmedChunk) continue;
        const folderMatch = /^<!-- FOLIO_NOTE_FOLDER:\s*(.+?)\s*-->\r?\n([\s\S]*)$/.exec(trimmedChunk);
        const folder = folderMatch ? folderMatch[1].trim() : '00 Inbox / Fleeting';
        const mdContent = folderMatch ? folderMatch[2] : trimmedChunk;
        if (!obs.folders.includes(folder)) obs.folders.push(folder);
        const note = buildObsidianNoteFromTemplate('zettel', ctx.docs);
        note.folder = folder;
        note.title = file.name.replace(/\.(md|markdown|txt)$/i, '');
        applyRawYamlFrontmatterToNote(note, mdContent);
        obs.notes.unshift(note);
        obs.activeNoteId = note.id;
        imported++;
      }
      saveSuiteState(state);
      ctx.onToast(`Imported ${imported} Markdown note(s) into Vault.`);
      rerender();
    });
    input.click();
  });

  // --- Force Graph Interactive Controls ---
  if (obs.workspaceMode === 'graph') {
    host.querySelector<HTMLSelectElement>('#obs-graph-hops')?.addEventListener('change', (ev) => {
      obs.graphHops = (ev.target as HTMLSelectElement).value as 'all' | '1' | '2';
      saveSuiteState(state);
      rerender();
    });
    host.querySelector<HTMLInputElement>('#obs-graph-papers')?.addEventListener('change', (ev) => {
      obs.graphShowPapers = (ev.target as HTMLInputElement).checked;
      saveSuiteState(state);
      rerender();
    });
    host.querySelector<HTMLInputElement>('#obs-graph-tags')?.addEventListener('change', (ev) => {
      obs.graphShowTags = (ev.target as HTMLInputElement).checked;
      saveSuiteState(state);
      rerender();
    });
    host.querySelector<HTMLInputElement>('#obs-graph-orphans')?.addEventListener('change', (ev) => {
      obs.graphOrphansOnly = (ev.target as HTMLInputElement).checked;
      saveSuiteState(state);
      rerender();
    });
    host.querySelector('#obs-graph-relayout')?.addEventListener('click', () => {
      obs.graphPositions = {};
      saveSuiteState(state);
      rerender();
    });

    const svgEl = host.querySelector<SVGSVGElement>('#obs-force-svg');
    let dragNodeKey: string | null = null;
    let movedDuringDrag = false;

    svgEl?.querySelectorAll<SVGGElement>('.fks-graph-node').forEach((g) => {
      const nodeId = g.dataset.gnodeId || '';
      g.addEventListener('mousedown', (ev) => {
        ev.stopPropagation();
        dragNodeKey = nodeId;
        movedDuringDrag = false;
      });
      g.addEventListener('click', () => {
        if (movedDuringDrag) return;
        if (nodeId.startsWith('note:')) {
          obs.activeNoteId = nodeId.slice(5);
          obs.workspaceMode = 'split';
          saveSuiteState(state);
          rerender();
        } else if (nodeId.startsWith('paper:')) {
          ctx.onOpenDoc(nodeId.slice(6));
        } else if (nodeId.startsWith('tag:')) {
          obs.activeTagFilter = nodeId.slice(4);
          obs.workspaceMode = 'split';
          saveSuiteState(state);
          rerender();
        }
      });
    });

    svgEl?.addEventListener('mousemove', (ev) => {
      if (!dragNodeKey || !svgEl) return;
      movedDuringDrag = true;
      const rect = svgEl.getBoundingClientRect();
      const nx = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 820;
      const ny = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 500;
      obs.graphPositions[dragNodeKey] = {
        x: Math.max(30, Math.min(790, nx)),
        y: Math.max(25, Math.min(475, ny)),
      };
      const targetG = svgEl.querySelector<SVGGElement>(
        `.fks-graph-node[data-gnode-id="${CSS.escape(dragNodeKey)}"]`
      );
      targetG?.setAttribute(
        'transform',
        `translate(${obs.graphPositions[dragNodeKey].x.toFixed(1)},${obs.graphPositions[dragNodeKey].y.toFixed(1)})`
      );
    });

    const endGraphDrag = () => {
      if (dragNodeKey) {
        dragNodeKey = null;
        saveSuiteState(state);
        if (movedDuringDrag) rerender();
      }
    };
    svgEl?.addEventListener('mouseup', endGraphDrag);
    svgEl?.addEventListener('mouseleave', endGraphDrag);
  }

  // --- JSONCanvas 1.0 Interactive Controls ---
  if (obs.workspaceMode === 'canvas') {
    const activeBoard =
      obs.canvases.find((c) => c.id === obs.activeCanvasId) ?? obs.canvases[0];

    host.querySelector<HTMLSelectElement>('#obs-canvas-select')?.addEventListener('change', (ev) => {
      obs.activeCanvasId = (ev.target as HTMLSelectElement).value;
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-new-board')?.addEventListener('click', () => {
      const title = window.prompt('New JSONCanvas Board Title:', 'Hypothesis Mapping Board');
      if (!title?.trim()) return;
      const b: JsonCanvasBoard = { id: uid('canvas'), title: title.trim(), nodes: [], edges: [] };
      obs.canvases.push(b);
      obs.activeCanvasId = b.id;
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-add-sticky')?.addEventListener('click', () => {
      activeBoard.nodes.push({
        id: uid('cnode'),
        type: 'text',
        x: 120 + (activeBoard.nodes.length % 5) * 35,
        y: 100 + (activeBoard.nodes.length % 4) * 35,
        width: 240,
        height: 125,
        text: 'New synthesis sticky note…',
        color: '2',
      });
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-add-note')?.addEventListener('click', () => {
      activeBoard.nodes.push({
        id: uid('cnode'),
        type: 'file',
        x: 160 + (activeBoard.nodes.length % 4) * 40,
        y: 120 + (activeBoard.nodes.length % 4) * 35,
        width: 245,
        height: 145,
        noteId: activeNote.id,
        file: activeNote.title,
        color: '5',
      });
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-add-paper')?.addEventListener('click', () => {
      const doc = ctx.docs[0];
      activeBoard.nodes.push({
        id: uid('cnode'),
        type: 'link',
        x: 220 + (activeBoard.nodes.length % 4) * 40,
        y: 140 + (activeBoard.nodes.length % 4) * 35,
        width: 250,
        height: 135,
        docId: doc?.id,
        url: doc ? `folio://doc/${doc.id}` : 'https://arxiv.org',
        color: '6',
      });
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-add-group')?.addEventListener('click', () => {
      const label = window.prompt('Group Region Label:', 'Empirical Evidence Cluster') || 'Cluster';
      activeBoard.nodes.unshift({
        id: uid('cgroup'),
        type: 'group',
        x: 80,
        y: 70,
        width: 440,
        height: 290,
        label,
        color: '4',
      });
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-zoom-in')?.addEventListener('click', () => {
      obs.canvasZoom = Math.min(2.0, +(obs.canvasZoom + 0.15).toFixed(2));
      saveSuiteState(state);
      rerender();
    });
    host.querySelector('#obs-canvas-zoom-out')?.addEventListener('click', () => {
      obs.canvasZoom = Math.max(0.35, +(obs.canvasZoom - 0.15).toFixed(2));
      saveSuiteState(state);
      rerender();
    });
    host.querySelector('#obs-canvas-reset-view')?.addEventListener('click', () => {
      obs.canvasZoom = 1;
      obs.canvasPanX = 20;
      obs.canvasPanY = 20;
      saveSuiteState(state);
      rerender();
    });

    // Export / Import JSONCanvas 1.0 (.canvas)
    host.querySelector('#obs-canvas-export')?.addEventListener('click', () => {
      const specPayload = {
        nodes: activeBoard.nodes,
        edges: activeBoard.edges,
      };
      const safe = activeBoard.title.replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerTextDownload(`${safe}.canvas`, JSON.stringify(specPayload, null, 2), 'application/json');
      ctx.onToast(`Exported JSONCanvas 1.0 file: ${safe}.canvas`);
    });

    host.querySelector('#obs-canvas-import')?.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.canvas,.json';
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text()) as {
            nodes?: JsonCanvasNode[];
            edges?: JsonCanvasEdge[];
          };
          const importedBoard: JsonCanvasBoard = {
            id: uid('canvas'),
            title: file.name.replace(/\.(canvas|json)$/i, ''),
            nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
            edges: Array.isArray(parsed.edges) ? parsed.edges : [],
          };
          obs.canvases.push(importedBoard);
          obs.activeCanvasId = importedBoard.id;
          saveSuiteState(state);
          ctx.onToast(`Imported JSONCanvas "${importedBoard.title}" (${importedBoard.nodes.length} nodes)`);
          rerender();
        } catch {
          ctx.onToast('Invalid .canvas JSON file.');
        }
      });
      input.click();
    });

    // Sticky text edits
    host.querySelectorAll<HTMLTextAreaElement>('[data-cnode-text]').forEach((ta) => {
      ta.addEventListener('change', () => {
        const node = activeBoard.nodes.find((n) => n.id === ta.dataset.cnodeText);
        if (node) {
          node.text = ta.value;
          saveSuiteState(state);
        }
      });
    });

    // Cycle color, Delete node, Connect arrow, Edit edge label
    host.querySelectorAll<HTMLElement>('[data-cnode-color]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const node = activeBoard.nodes.find((n) => n.id === btn.dataset.cnodeColor);
        if (node) {
          const cur = parseInt(node.color || '1', 10) || 1;
          node.color = String((cur % 6) + 1);
          saveSuiteState(state);
          rerender();
        }
      });
    });

    host.querySelectorAll<HTMLElement>('[data-cnode-del]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const id = btn.dataset.cnodeDel;
        activeBoard.nodes = activeBoard.nodes.filter((n) => n.id !== id);
        activeBoard.edges = activeBoard.edges.filter((e) => e.fromNode !== id && e.toNode !== id);
        saveSuiteState(state);
        rerender();
      });
    });

    let pendingConnectFromId: string | null = null;
    const connectBanner = host.querySelector<HTMLElement>('#obs-canvas-connect-banner');

    host.querySelectorAll<HTMLElement>('[data-cnode-connect]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        pendingConnectFromId = btn.dataset.cnodeConnect || null;
        if (connectBanner) connectBanner.style.display = 'block';
      });
    });

    host.querySelectorAll<SVGGElement>('[data-canvas-edge]').forEach((g) => {
      g.addEventListener('click', () => {
        const edge = activeBoard.edges.find((e) => e.id === g.dataset.canvasEdge);
        if (!edge) return;
        const nextLabel = window.prompt(
          'Edit Edge Relation Label (or type DELETE to remove arrow):',
          edge.label || 'supports'
        );
        if (nextLabel === null) return;
        if (nextLabel.trim().toUpperCase() === 'DELETE') {
          activeBoard.edges = activeBoard.edges.filter((e) => e.id !== edge.id);
        } else {
          edge.label = nextLabel.trim();
        }
        saveSuiteState(state);
        rerender();
      });
    });

    // Pointer Drag, Resize & Canvas Panning
    const viewport = host.querySelector<HTMLElement>('#obs-canvas-viewport');
    let dragState:
      | { kind: 'move'; node: JsonCanvasNode; el: HTMLElement; startX: number; startY: number; origX: number; origY: number }
      | { kind: 'resize'; node: JsonCanvasNode; el: HTMLElement; startX: number; startY: number; origW: number; origH: number }
      | { kind: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
      | null = null;

    host.querySelectorAll<HTMLElement>('[data-cnode-drag]').forEach((hdr) => {
      hdr.addEventListener('mousedown', (ev) => {
        if ((ev.target as HTMLElement).closest('button')) return;
        const nodeId = hdr.dataset.cnodeDrag || '';
        const node = activeBoard.nodes.find((n) => n.id === nodeId);
        if (!node) return;

        if (pendingConnectFromId && pendingConnectFromId !== nodeId) {
          const label = window.prompt('Arrow Relation Label:', 'supports') || 'relates';
          activeBoard.edges.push({
            id: uid('cedge'),
            fromNode: pendingConnectFromId,
            toNode: nodeId,
            label,
          });
          pendingConnectFromId = null;
          if (connectBanner) connectBanner.style.display = 'none';
          saveSuiteState(state);
          rerender();
          return;
        }

        const cardEl = hdr.closest<HTMLElement>('.fks-cnode');
        if (!cardEl) return;
        ev.preventDefault();
        ev.stopPropagation();
        dragState = {
          kind: 'move',
          node,
          el: cardEl,
          startX: ev.clientX,
          startY: ev.clientY,
          origX: node.x,
          origY: node.y,
        };
      });
    });

    host.querySelectorAll<HTMLElement>('[data-cnode-resize]').forEach((handle) => {
      handle.addEventListener('mousedown', (ev) => {
        const nodeId = handle.dataset.cnodeResize || '';
        const node = activeBoard.nodes.find((n) => n.id === nodeId);
        const cardEl = handle.closest<HTMLElement>('.fks-cnode');
        if (!node || !cardEl) return;
        ev.preventDefault();
        ev.stopPropagation();
        dragState = {
          kind: 'resize',
          node,
          el: cardEl,
          startX: ev.clientX,
          startY: ev.clientY,
          origW: node.width,
          origH: node.height,
        };
      });
    });

    viewport?.addEventListener('mousedown', (ev) => {
      if ((ev.target as HTMLElement).closest('.fks-cnode, [data-canvas-edge]')) return;
      if (pendingConnectFromId) {
        pendingConnectFromId = null;
        if (connectBanner) connectBanner.style.display = 'none';
        return;
      }
      dragState = {
        kind: 'pan',
        startX: ev.clientX,
        startY: ev.clientY,
        origPanX: obs.canvasPanX,
        origPanY: obs.canvasPanY,
      };
    });

    viewport?.addEventListener('mousemove', (ev) => {
      if (!dragState) return;
      const scale = obs.canvasZoom || 1;
      if (dragState.kind === 'move') {
        dragState.node.x = Math.max(0, Math.round(dragState.origX + (ev.clientX - dragState.startX) / scale));
        dragState.node.y = Math.max(0, Math.round(dragState.origY + (ev.clientY - dragState.startY) / scale));
        dragState.el.style.left = `${dragState.node.x}px`;
        dragState.el.style.top = `${dragState.node.y}px`;
      } else if (dragState.kind === 'resize') {
        dragState.node.width = Math.max(140, Math.round(dragState.origW + (ev.clientX - dragState.startX) / scale));
        dragState.node.height = Math.max(85, Math.round(dragState.origH + (ev.clientY - dragState.startY) / scale));
        dragState.el.style.width = `${dragState.node.width}px`;
        dragState.el.style.height = `${dragState.node.height}px`;
      } else {
        obs.canvasPanX = Math.round(dragState.origPanX + (ev.clientX - dragState.startX));
        obs.canvasPanY = Math.round(dragState.origPanY + (ev.clientY - dragState.startY));
        const stage = host.querySelector<HTMLElement>('#obs-canvas-stage');
        if (stage) {
          stage.style.transform = `translate(${obs.canvasPanX}px, ${obs.canvasPanY}px) scale(${obs.canvasZoom})`;
        }
      }
    });

    const finishCanvasPointer = () => {
      if (!dragState) return;
      const shouldRerender = dragState.kind !== 'pan';
      dragState = null;
      saveSuiteState(state);
      if (shouldRerender) rerender();
    };
    viewport?.addEventListener('mouseup', finishCanvasPointer);
    viewport?.addEventListener('mouseleave', finishCanvasPointer);
  }
}

// ============================================================================
// 7. SUB-SUITE 2: NOTION / AFFiNE RELATIONAL RESEARCH DATABASES (6 LIVE VIEWS)
// ============================================================================

// --- Deterministic Safe Tokenized Arithmetic & Formula Evaluator (Zero eval) ---

interface ArithToken {
  kind: 'num' | 'op' | 'lparen' | 'rparen' | 'comma' | 'ident';
  val: string;
}

function tokenizeArithmetic(expr: string): ArithToken[] {
  const tokens: ArithToken[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        num += expr[i++];
      }
      tokens.push({ kind: 'num', val: num });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        id += expr[i++];
      }
      tokens.push({ kind: 'ident', val: id.toLowerCase() });
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', val: ch });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', val: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', val: ch });
      i++;
      continue;
    }
    if ('+-*/><='.includes(ch)) {
      let op = ch;
      if (i + 1 < expr.length && expr[i + 1] === '=') {
        op += expr[++i];
      }
      tokens.push({ kind: 'op', val: op });
      i++;
      continue;
    }
    i++;
  }
  return tokens;
}

function evalSafeMathExpression(expr: string): number {
  const tokens = tokenizeArithmetic(expr);
  let pos = 0;

  const peek = (): ArithToken | undefined => tokens[pos];
  const consume = (): ArithToken | undefined => tokens[pos++];

  const parseComparison = (): number => {
    let left = parseAddSub();
    while (peek()?.kind === 'op' && ['>', '<', '>=', '<=', '==', '='].includes(peek()!.val)) {
      const op = consume()!.val;
      const right = parseAddSub();
      if (op === '>') left = left > right ? 1 : 0;
      else if (op === '<') left = left < right ? 1 : 0;
      else if (op === '>=') left = left >= right ? 1 : 0;
      else if (op === '<=') left = left <= right ? 1 : 0;
      else left = Math.abs(left - right) < 1e-9 ? 1 : 0;
    }
    return left;
  };

  const parseAddSub = (): number => {
    let left = parseMulDiv();
    while (peek()?.kind === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = consume()!.val;
      const right = parseMulDiv();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseMulDiv = (): number => {
    let left = parseUnary();
    while (peek()?.kind === 'op' && (peek()!.val === '*' || peek()!.val === '/')) {
      const op = consume()!.val;
      const right = parseUnary();
      left = op === '*' ? left * right : right === 0 ? 0 : left / right;
    }
    return left;
  };

  const parseUnary = (): number => {
    if (peek()?.kind === 'op' && peek()!.val === '-') {
      consume();
      return -parseUnary();
    }
    if (peek()?.kind === 'op' && peek()!.val === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) return 0;
    if (tok.kind === 'num') {
      consume();
      const v = parseFloat(tok.val);
      return Number.isFinite(v) ? v : 0;
    }
    if (tok.kind === 'ident') {
      const fnName = consume()!.val;
      if (peek()?.kind === 'lparen') {
        consume(); // '('
        const args: number[] = [];
        if (peek()?.kind !== 'rparen') {
          args.push(parseComparison());
          while (peek()?.kind === 'comma') {
            consume();
            args.push(parseComparison());
          }
        }
        if (peek()?.kind === 'rparen') consume();
        if (fnName === 'round') {
          const factor = Math.pow(10, Math.max(0, Math.min(6, Math.round(args[1] ?? 0))));
          return Math.round((args[0] ?? 0) * factor) / factor;
        }
        if (fnName === 'min') return Math.min(...(args.length ? args : [0]));
        if (fnName === 'max') return Math.max(...(args.length ? args : [0]));
        if (fnName === 'abs') return Math.abs(args[0] ?? 0);
        if (fnName === 'if') return (args[0] ?? 0) !== 0 ? (args[1] ?? 0) : (args[2] ?? 0);
      }
      return 0;
    }
    if (tok.kind === 'lparen') {
      consume();
      const val = parseComparison();
      if (peek()?.kind === 'rparen') consume();
      return val;
    }
    consume();
    return 0;
  };

  const res = parseComparison();
  return Number.isFinite(res) ? res : 0;
}

function evaluateDbFormula(
  db: ResearchDatabase,
  row: DbRowRecord,
  prop: DbPropertyDef
): { numeric: number | null; display: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' } {
  const exprRaw = (prop.formulaExpr || '').trim();
  if (!exprRaw) return { numeric: null, display: '—', tone: 'neutral' };

  // Handle daysUntil(ColNameOrId)
  const daysMatch = /^daysUntil\(\s*([^)]+?)\s*\)$/i.exec(exprRaw);
  if (daysMatch) {
    const refName = daysMatch[1].trim().toLowerCase();
    const targetProp = db.properties.find(
      (p) => p.id.toLowerCase() === refName || p.name.toLowerCase() === refName
    );
    const iso = targetProp ? String(row.cells[targetProp.id] ?? '') : '';
    const days = daysBetweenTodayAnd(iso);
    if (days === null) return { numeric: null, display: 'No date', tone: 'neutral' };
    if (days < 0) return { numeric: days, display: `${Math.abs(days)}d overdue`, tone: 'danger' };
    if (days === 0) return { numeric: 0, display: 'Due today!', tone: 'warn' };
    if (days <= 7) return { numeric: days, display: `${days}d left`, tone: 'warn' };
    return { numeric: days, display: `${days}d left`, tone: 'ok' };
  }

  // Substitute column names/IDs (longest name first so names with spaces/parens match cleanly)
  const sortedProps = [...db.properties]
    .filter((p) => p.id !== prop.id && p.type !== 'formula')
    .sort((a, b) => b.name.length - a.name.length);

  let substituted = exprRaw;
  for (const p of sortedProps) {
    const rawVal = row.cells[p.id];
    const numVal =
      typeof rawVal === 'number'
        ? rawVal
        : typeof rawVal === 'boolean'
          ? rawVal
            ? 1
            : 0
          : parseFloat(String(rawVal ?? '0')) || 0;

    if (p.name.length > 0) {
      substituted = substituted.split(p.name).join(`(${numVal})`);
    }
    if (p.id.length > 0) {
      const idRe = new RegExp(`\\b${escapeRegExp(p.id)}\\b`, 'g');
      substituted = substituted.replace(idRe, `(${numVal})`);
    }
  }

  const val = evalSafeMathExpression(substituted);
  return {
    numeric: val,
    display: Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.?0+$/, ''),
    tone: val > 0 ? 'ok' : val < 0 ? 'danger' : 'neutral',
  };
}

function getComparableRowValue(
  db: ResearchDatabase,
  row: DbRowRecord,
  prop: DbPropertyDef
): string | number {
  if (prop.type === 'formula') {
    const f = evaluateDbFormula(db, row, prop);
    return f.numeric ?? f.display;
  }
  const v = row.cells[prop.id];
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (Array.isArray(v)) return v.join(', ');
  return String(v ?? '');
}

function applyDbFiltersAndSorts(db: ResearchDatabase): DbRowRecord[] {
  const q = db.searchQuery.trim().toLowerCase();

  const matchesRule = (row: DbRowRecord, rule: DbFilterRule): boolean => {
    const prop = db.properties.find((p) => p.id === rule.propId);
    if (!prop) return true;
    const rawCell =
      prop.type === 'formula'
        ? evaluateDbFormula(db, row, prop).display
        : row.cells[prop.id];
    const strVal = Array.isArray(rawCell)
      ? rawCell.join(', ').toLowerCase()
      : String(rawCell ?? '').toLowerCase();
    const target = rule.value.trim().toLowerCase();

    switch (rule.op) {
      case 'is_checked':
        return Boolean(rawCell) === true;
      case 'is_unchecked':
        return Boolean(rawCell) === false;
      case 'is_empty':
        return strVal.length === 0;
      case 'contains':
        return strVal.includes(target);
      case 'equals':
        return strVal === target;
      case 'not_equals':
        return strVal !== target;
      case 'gt': {
        const n1 =
          prop.type === 'formula'
            ? (evaluateDbFormula(db, row, prop).numeric ?? NaN)
            : parseFloat(strVal);
        const n2 = parseFloat(target);
        return !Number.isNaN(n1) && !Number.isNaN(n2) ? n1 > n2 : strVal > target;
      }
      case 'lt': {
        const n1 =
          prop.type === 'formula'
            ? (evaluateDbFormula(db, row, prop).numeric ?? NaN)
            : parseFloat(strVal);
        const n2 = parseFloat(target);
        return !Number.isNaN(n1) && !Number.isNaN(n2) ? n1 < n2 : strVal < target;
      }
    }
  };

  let out = db.rows.filter((row) => {
    if (q) {
      const hay = [
        ...Object.values(row.cells).map((v) => (Array.isArray(v) ? v.join(' ') : String(v ?? ''))),
        row.notesMd,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (db.filters.length === 0) return true;
    if (db.filterCombine === 'or') {
      return db.filters.some((r) => matchesRule(row, r));
    }
    return db.filters.every((r) => matchesRule(row, r));
  });

  if (db.sorts.length > 0) {
    out = [...out].sort((a, b) => {
      for (const s of db.sorts) {
        const prop = db.properties.find((p) => p.id === s.propId);
        if (!prop) continue;
        const va = getComparableRowValue(db, a, prop);
        const vb = getComparableRowValue(db, b, prop);
        let cmp = 0;
        if (typeof va === 'number' && typeof vb === 'number') {
          cmp = va - vb;
        } else {
          cmp = String(va).localeCompare(String(vb));
        }
        if (cmp !== 0) return s.dir === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  }

  return out;
}

function computeColumnAggregation(
  db: ResearchDatabase,
  rows: DbRowRecord[],
  prop: DbPropertyDef
): string {
  const agg = prop.aggregation || 'none';
  if (agg === 'none') return '';
  if (agg === 'count') return `Count: ${rows.length}`;
  if (agg === 'percent_done') {
    if (rows.length === 0) return '0% Done';
    let doneCount = 0;
    for (const r of rows) {
      if (prop.type === 'checkbox' && r.cells[prop.id] === true) doneCount++;
      else if (prop.type === 'status' && /accept|valid|done|publish|award|submit|axial/i.test(String(r.cells[prop.id] ?? ''))) {
        doneCount++;
      }
    }
    return `${Math.round((doneCount / rows.length) * 100)}% Done`;
  }

  // Numeric or date aggregations
  if (prop.type === 'date' && (agg === 'min' || agg === 'max')) {
    const dates = rows
      .map((r) => String(r.cells[prop.id] ?? '').trim())
      .filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d))
      .sort();
    if (!dates.length) return '—';
    return `${agg === 'min' ? 'Earliest' : 'Latest'}: ${agg === 'min' ? dates[0] : dates[dates.length - 1]}`;
  }

  const nums: number[] = [];
  for (const r of rows) {
    if (prop.type === 'formula') {
      const f = evaluateDbFormula(db, r, prop);
      if (f.numeric !== null && Number.isFinite(f.numeric)) nums.push(f.numeric);
    } else {
      const v = Number(r.cells[prop.id]);
      if (r.cells[prop.id] !== null && r.cells[prop.id] !== '' && Number.isFinite(v)) {
        nums.push(v);
      }
    }
  }
  if (nums.length === 0) return '—';
  const sum = nums.reduce((acc, x) => acc + x, 0);
  if (agg === 'sum') return `Sum: ${sum.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (agg === 'avg') return `Avg: ${(sum / nums.length).toFixed(2)}`;
  if (agg === 'min') return `Min: ${Math.min(...nums).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (agg === 'max') return `Max: ${Math.max(...nums).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  return '';
}

// --- RFC-4180 CSV & Markdown Export / Import ---

function parseRfc4180Csv(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"' && raw[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && raw[i + 1] === '\n') i++;
        row.push(cell);
        if (row.some((c) => c.trim().length > 0)) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim().length > 0)) rows.push(row);
  return rows;
}

function exportDbToCsv(db: ResearchDatabase, rows: DbRowRecord[]): string {
  const escCsv = (val: string): string =>
    /[",\n\r]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
  const header = db.properties.map((p) => escCsv(p.name)).join(',');
  const lines = rows.map((r) =>
    db.properties
      .map((p) => {
        if (p.type === 'formula') return escCsv(evaluateDbFormula(db, r, p).display);
        const v = r.cells[p.id];
        return escCsv(Array.isArray(v) ? v.join('; ') : String(v ?? ''));
      })
      .join(',')
  );
  return [header, ...lines].join('\n');
}

function exportDbToMarkdownTable(db: ResearchDatabase, rows: DbRowRecord[]): string {
  const hdr = `| ${db.properties.map((p) => p.name).join(' | ')} |`;
  const sep = `| ${db.properties.map(() => '---').join(' | ')} |`;
  const body = rows.map(
    (r) =>
      `| ${db.properties
        .map((p) => {
          const val =
            p.type === 'formula'
              ? evaluateDbFormula(db, r, p).display
              : Array.isArray(r.cells[p.id])
                ? (r.cells[p.id] as string[]).join(', ')
                : String(r.cells[p.id] ?? '');
          return val.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
        })
        .join(' | ')} |`
  );
  return `# ${db.name}\n\n${[hdr, sep, ...body].join('\n')}\n`;
}

// --- Notion Sub-Suite Renderer ---

function renderNotionSubSuite(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  const notState = state.notion;
  const db =
    notState.databases.find((d) => d.id === notState.activeDbId) ?? notState.databases[0];
  notState.activeDbId = db.id;

  const visibleRows = applyDbFiltersAndSorts(db);
  const peekRow = notState.peekRowId
    ? db.rows.find((r) => r.id === notState.peekRowId) ?? null
    : null;

  const createBlankRow = (presetCells?: Record<string, DbCellValue>): DbRowRecord => {
    const cells: Record<string, DbCellValue> = { title: 'New Research Entry' };
    for (const p of db.properties) {
      if (p.id === 'title' || p.type === 'formula') continue;
      if (p.type === 'status' || p.type === 'priority' || p.type === 'select') {
        cells[p.id] = p.options?.[0] ?? '';
      } else if (p.type === 'checkbox') {
        cells[p.id] = false;
      } else if (p.type === 'rating') {
        cells[p.id] = 3;
      } else if (p.type === 'number') {
        cells[p.id] = 0;
      } else if (p.type === 'date') {
        cells[p.id] = todayIsoDate();
      } else if (p.type === 'tags') {
        cells[p.id] = [];
      } else {
        cells[p.id] = '';
      }
    }
    if (presetCells) Object.assign(cells, presetCells);
    return {
      id: uid('dbrow'),
      cells,
      notesMd: '',
      checklist: [],
      createdAt: new Date().toISOString(),
    };
  };

  // Render inline cell editor HTML for Table Grid
  const renderTableCellHtml = (row: DbRowRecord, prop: DbPropertyDef): string => {
    const val = row.cells[prop.id];
    const rid = escapeHtml(row.id);
    const pid = escapeHtml(prop.id);

    if (prop.type === 'title') {
      return `<div style="display:flex;align-items:center;gap:5px;min-width:210px;">
        <input class="fks-input" data-db-cell="${rid}::${pid}" value="${escapeHtml(String(val ?? ''))}" style="flex:1;font-weight:600;border-color:transparent;background:transparent;" />
        <button class="fks-btn fks-btn-xs" data-db-peek="${rid}" title="Open Side-Peek Page">◧ Peek</button>
      </div>`;
    }
    if (prop.type === 'status' || prop.type === 'priority' || prop.type === 'select') {
      const opts = prop.options || [];
      const current = String(val ?? '');
      return `<select class="fks-select" data-db-cell="${rid}::${pid}" style="min-width:115px;">
        <option value="">—</option>
        ${opts.map((o) => `<option value="${escapeHtml(o)}" ${o === current ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('')}
      </select>`;
    }
    if (prop.type === 'date') {
      return `<input type="date" class="fks-input" data-db-cell="${rid}::${pid}" value="${escapeHtml(String(val ?? '').slice(0, 10))}" style="width:128px;" />`;
    }
    if (prop.type === 'number') {
      return `<input type="number" step="any" class="fks-input" data-db-cell="${rid}::${pid}" value="${escapeHtml(String(val ?? 0))}" style="width:86px;" />`;
    }
    if (prop.type === 'checkbox') {
      return `<div style="text-align:center;"><input type="checkbox" data-db-cell="${rid}::${pid}" ${val === true ? 'checked' : ''} style="cursor:pointer;width:15px;height:15px;" /></div>`;
    }
    if (prop.type === 'rating') {
      const stars = Math.max(0, Math.min(5, Number(val) || 0));
      return `<div style="white-space:nowrap;">${[1, 2, 3, 4, 5]
        .map(
          (n) =>
            `<span data-db-star="${rid}::${pid}::${n}" style="cursor:pointer;font-size:14px;color:${n <= stars ? '#f59e0b' : 'var(--q-muted)'};">★</span>`
        )
        .join('')}</div>`;
    }
    if (prop.type === 'paper_relation') {
      const docId = String(val ?? '');
      const matched = ctx.docs.find((d) => d.id === docId);
      return `<div style="display:flex;align-items:center;gap:4px;min-width:150px;">
        <select class="fks-select" data-db-cell="${rid}::${pid}" style="max-width:135px;">
          <option value="">Link @Paper…</option>
          ${ctx.docs.map((d) => `<option value="${escapeHtml(d.id)}" ${d.id === docId ? 'selected' : ''}>@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 26))}</option>`).join('')}
        </select>
        ${matched ? `<button class="fks-btn fks-btn-xs fks-btn-primary" data-fks-open-doc="${escapeHtml(matched.id)}" title="Open Linked Paper PDF">↗</button>` : ''}
      </div>`;
    }
    if (prop.type === 'formula') {
      const f = evaluateDbFormula(db, row, prop);
      const toneCls =
        f.tone === 'danger'
          ? 'fks-badge-danger'
          : f.tone === 'warn'
            ? 'fks-badge-warn'
            : f.tone === 'ok'
              ? 'fks-badge-ok'
              : '';
      return `<span class="fks-badge ${toneCls}" title="Formula: ${escapeHtml(prop.formulaExpr || '')}">ƒ ${escapeHtml(f.display)}</span>`;
    }
    if (prop.type === 'tags') {
      const arr = Array.isArray(val) ? val : String(val ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      return `<input class="fks-input" data-db-tags="${rid}::${pid}" value="${escapeHtml(arr.join(', '))}" placeholder="tag1, tag2" style="min-width:120px;" />`;
    }
    return `<span>${escapeHtml(String(val ?? ''))}</span>`;
  };

  // --- Build Active View Markup (6 Live Views) ---
  let viewBodyHtml = '';

  if (db.activeView === 'table') {
    const aggOptions: { k: DbAggregationKind; label: string }[] = [
      { k: 'none', label: 'Agg: None' },
      { k: 'count', label: 'Count' },
      { k: 'sum', label: 'Sum' },
      { k: 'avg', label: 'Avg' },
      { k: 'min', label: 'Min' },
      { k: 'max', label: 'Max' },
      { k: 'percent_done', label: '% Done' },
    ];
    viewBodyHtml = `<div style="flex:1;overflow:auto;padding:10px 12px;">
      <table class="fks-table">
        <thead>
          <tr>
            ${db.properties.map((p) => `<th>${escapeHtml(p.name)} <span style="font-weight:400;font-size:10px;color:var(--q-muted);">(${p.type})</span></th>`).join('')}
            <th style="width:42px;"></th>
          </tr>
        </thead>
        <tbody>
          ${
            visibleRows.length === 0
              ? `<tr><td colspan="${db.properties.length + 1}" style="color:var(--q-muted);text-align:center;padding:18px;">No rows match active filters. Click <b>+ New Row</b> to add one.</td></tr>`
              : visibleRows
                  .map(
                    (r) => `<tr>
                      ${db.properties.map((p) => `<td>${renderTableCellHtml(r, p)}</td>`).join('')}
                      <td><button class="fks-btn fks-btn-xs" data-db-del-row="${escapeHtml(r.id)}" title="Delete Row">×</button></td>
                    </tr>`
                  )
                  .join('')
          }
        </tbody>
        <tfoot>
          <tr>
            ${db.properties
              .map((p) => {
                const summary = computeColumnAggregation(db, visibleRows, p);
                return `<td>
                  <div style="display:flex;flex-direction:column;gap:3px;">
                    <select class="fks-select" data-db-agg="${escapeHtml(p.id)}" style="font-size:10.5px;padding:1px 4px;">
                      ${aggOptions.map((ao) => `<option value="${ao.k}" ${(p.aggregation || 'none') === ao.k ? 'selected' : ''}>${ao.label}</option>`).join('')}
                    </select>
                    ${summary ? `<span style="font-size:11px;color:var(--q-link);">${escapeHtml(summary)}</span>` : ''}
                  </div>
                </td>`;
              })
              .join('')}
            <td></td>
          </tr>
        </tfoot>
      </table>
      <div style="margin-top:8px;display:flex;gap:8px;">
        <button class="fks-btn fks-btn-primary" id="not-table-add-row">+ New Row</button>
        <button class="fks-btn" id="not-add-prop-btn">+ Add Property Column</button>
      </div>
    </div>`;
  } else if (db.activeView === 'kanban') {
    const groupProp =
      db.properties.find((p) => p.id === db.groupByPropId) ??
      db.properties.find((p) => p.type === 'status' || p.type === 'priority' || p.type === 'select');
    const columns = groupProp?.options?.length ? groupProp.options : ['Uncategorized'];
    const prioProp = db.properties.find((p) => p.type === 'priority');
    const formulaProp = db.properties.find((p) => p.type === 'formula');
    const paperProp = db.properties.find((p) => p.type === 'paper_relation');

    viewBodyHtml = `<div class="fks-kanban-wrap">
      ${columns
        .map((colVal, colIdx) => {
          const cards = visibleRows.filter((r) =>
            groupProp ? String(r.cells[groupProp.id] ?? '') === colVal : true
          );
          return `<div class="fks-kanban-col" data-kanban-drop-col="${escapeHtml(colVal)}">
            <div style="display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:12px;">
              <span>${escapeHtml(colVal)}</span>
              <span class="fks-badge" title="Work-In-Progress Count">WIP ${cards.length}</span>
            </div>
            ${cards
              .map((r) => {
                const doneChk = r.checklist.filter((c) => c.done).length;
                const fBadge = formulaProp ? evaluateDbFormula(db, r, formulaProp) : null;
                const docId = paperProp ? String(r.cells[paperProp.id] ?? '') : '';
                const matchedDoc = docId ? ctx.docs.find((d) => d.id === docId) : undefined;
                return `<div class="fks-kanban-card" draggable="true" data-kanban-drag-row="${escapeHtml(r.id)}">
                  <div style="font-weight:700;font-size:12px;cursor:pointer;" data-db-peek="${escapeHtml(r.id)}">${escapeHtml(String(r.cells.title ?? 'Untitled'))}</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
                    ${prioProp && r.cells[prioProp.id] ? `<span class="fks-badge">${escapeHtml(String(r.cells[prioProp.id]))}</span>` : ''}
                    ${fBadge ? `<span class="fks-badge ${fBadge.tone === 'danger' ? 'fks-badge-danger' : fBadge.tone === 'warn' ? 'fks-badge-warn' : 'fks-badge-ok'}">${escapeHtml(fBadge.display)}</span>` : ''}
                    ${r.checklist.length > 0 ? `<span style="font-size:10.5px;color:var(--q-muted);">☑ ${doneChk}/${r.checklist.length}</span>` : ''}
                    ${matchedDoc ? `<button class="fks-btn fks-btn-xs" data-fks-open-doc="${escapeHtml(matchedDoc.id)}">↗ @${escapeHtml(matchedDoc.citekey || matchedDoc.id.slice(0, 6))}</button>` : ''}
                  </div>
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:2px;">
                    <div style="display:inline-flex;gap:3px;">
                      ${colIdx > 0 ? `<button class="fks-btn fks-btn-xs" data-kanban-move="${escapeHtml(r.id)}::${escapeHtml(columns[colIdx - 1])}" title="Move Left">←</button>` : ''}
                      ${colIdx < columns.length - 1 ? `<button class="fks-btn fks-btn-xs" data-kanban-move="${escapeHtml(r.id)}::${escapeHtml(columns[colIdx + 1])}" title="Move Right">→</button>` : ''}
                    </div>
                    <button class="fks-btn fks-btn-xs" data-db-peek="${escapeHtml(r.id)}">Peek</button>
                  </div>
                </div>`;
              })
              .join('')}
            <button class="fks-btn fks-btn-xs" data-kanban-add="${escapeHtml(colVal)}">+ Add Card</button>
          </div>`;
        })
        .join('')}
    </div>`;
  } else if (db.activeView === 'calendar') {
    const dateProps = db.properties.filter((p) => p.type === 'date');
    const activeDateProp =
      dateProps.find((p) => p.id === db.calendarDatePropId) ?? dateProps[0];
    const [yrStr, moStr] = (db.calendarMonthIso || currentMonthIso()).split('-');
    const yr = parseInt(yrStr, 10) || new Date().getFullYear();
    const mo = (parseInt(moStr, 10) || new Date().getMonth() + 1) - 1;
    const first = new Date(yr, mo, 1);
    const offset = (first.getDay() + 6) % 7;
    const totalDays = new Date(yr, mo + 1, 0).getDate();
    const statusProp = db.properties.find((p) => p.type === 'status');

    let dayCells = '';
    for (let pad = 0; pad < offset; pad++) {
      dayCells += `<div class="fks-cal-cell" style="opacity:0.38;"></div>`;
    }
    for (let day = 1; day <= totalDays; day++) {
      const iso = `${yr}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayRows = activeDateProp
        ? visibleRows.filter((r) => String(r.cells[activeDateProp.id] ?? '').slice(0, 10) === iso)
        : [];
      const isToday = iso === todayIsoDate();
      dayCells += `<div class="fks-cal-cell" style="${isToday ? 'border-color:var(--q-link);box-shadow:inset 0 0 0 1px var(--q-link);' : ''}">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:700;">
          <span>${day} ${isToday ? '· Today' : ''}</span>
          <button class="fks-btn fks-btn-xs" data-cal-add-date="${iso}" title="Add Entry on ${iso}">+</button>
        </div>
        ${dayRows
          .map(
            (r) => `<div data-db-peek="${escapeHtml(r.id)}" style="cursor:pointer;padding:3px 5px;border-radius:4px;font-size:11px;background:color-mix(in srgb,var(--q-link) 14%,var(--q-surface));border-left:3px solid var(--q-link);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(String(r.cells.title ?? ''))}">
              ${escapeHtml(String(r.cells.title ?? 'Untitled'))}${statusProp && r.cells[statusProp.id] ? ` · ${escapeHtml(String(r.cells[statusProp.id]))}` : ''}
            </div>`
          )
          .join('')}
      </div>`;
    }

    viewBodyHtml = `<div style="display:flex;flex-direction:column;flex:1;min-height:0;overflow:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid color-mix(in srgb,var(--q-veryverydark) 16%,transparent);">
        <div style="display:flex;gap:6px;align-items:center;">
          <button class="fks-btn fks-btn-xs" id="not-cal-prev">‹ Prev Month</button>
          <strong>🗓️ ${yr}-${String(mo + 1).padStart(2, '0')}</strong>
          <button class="fks-btn fks-btn-xs" id="not-cal-today">Today</button>
          <button class="fks-btn fks-btn-xs" id="not-cal-next">Next Month ›</button>
        </div>
        <div style="display:flex;gap:6px;align-items:center;font-size:12px;">
          <span>Date Property:</span>
          <select class="fks-select" id="not-cal-prop">
            ${dateProps.map((dp) => `<option value="${escapeHtml(dp.id)}" ${dp.id === activeDateProp?.id ? 'selected' : ''}>${escapeHtml(dp.name)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,minmax(110px,1fr));gap:6px;padding:8px 12px 0;font-weight:700;font-size:11px;color:var(--q-muted);">
        <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
      </div>
      <div class="fks-cal-grid">${dayCells}</div>
    </div>`;
  } else if (db.activeView === 'gantt') {
    const dateProps = db.properties.filter((p) => p.type === 'date');
    const startProp = dateProps.find((p) => p.id === db.ganttStartPropId) ?? dateProps[0];
    const endProp =
      dateProps.find((p) => p.id === db.ganttEndPropId) ??
      dateProps[dateProps.length - 1] ??
      startProp;

    const spanDays = db.ganttScale === 'weeks' ? 28 : db.ganttScale === 'quarter' ? 90 : 56;
    const halfBefore = Math.floor(spanDays * 0.35);
    const windowStartMs = new Date(`${offsetIsoDate(-halfBefore)}T00:00:00`).getTime();
    const windowEndMs = windowStartMs + spanDays * 86_400_000;
    const todayMs = new Date(`${todayIsoDate()}T00:00:00`).getTime();
    const todayPct = Math.max(0, Math.min(100, ((todayMs - windowStartMs) / (windowEndMs - windowStartMs)) * 100));

    const statusProp = db.properties.find((p) => p.type === 'status');

    const ganttRowsHtml = visibleRows
      .map((r) => {
        const sIso = startProp ? String(r.cells[startProp.id] ?? '').slice(0, 10) : '';
        const eIso = endProp ? String(r.cells[endProp.id] ?? '').slice(0, 10) : '';
        const sMs = /^\d{4}-\d{2}-\d{2}$/.test(sIso)
          ? new Date(`${sIso}T00:00:00`).getTime()
          : /^\d{4}-\d{2}-\d{2}$/.test(eIso)
            ? new Date(`${eIso}T00:00:00`).getTime() - 7 * 86_400_000
            : todayMs;
        const eMs = /^\d{4}-\d{2}-\d{2}$/.test(eIso)
          ? Math.max(sMs + 86_400_000, new Date(`${eIso}T00:00:00`).getTime())
          : sMs + 7 * 86_400_000;

        const leftPct = Math.max(0, Math.min(96, ((sMs - windowStartMs) / (windowEndMs - windowStartMs)) * 100));
        const rightPct = Math.max(leftPct + 3, Math.min(100, ((eMs - windowStartMs) / (windowEndMs - windowStartMs)) * 100));
        const widthPct = Math.max(3, rightPct - leftPct);
        const chkPct =
          r.checklist.length > 0
            ? Math.round((r.checklist.filter((c) => c.done).length / r.checklist.length) * 100)
            : 50;

        return `<div style="display:grid;grid-template-columns:240px 1fr;align-items:center;border-bottom:1px solid color-mix(in srgb,var(--q-veryverydark) 14%,transparent);min-height:36px;">
          <div style="padding:4px 10px;font-weight:600;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;" data-db-peek="${escapeHtml(r.id)}">
            ${escapeHtml(String(r.cells.title ?? 'Untitled'))}
          </div>
          <div style="position:relative;height:28px;background:color-mix(in srgb,var(--q-light) 35%,transparent);border-radius:4px;margin:3px 10px;">
            <div style="position:absolute;left:${todayPct.toFixed(1)}%;top:0;bottom:0;width:2px;background:#dc2626;z-index:2;" title="Today (${todayIsoDate()})"></div>
            <div data-db-peek="${escapeHtml(r.id)}" style="position:absolute;left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;top:4px;height:20px;border-radius:5px;background:color-mix(in srgb,var(--q-link) 28%,var(--q-surface));border:1px solid var(--q-link);cursor:pointer;overflow:hidden;display:flex;align-items:center;padding:0 6px;font-size:10.5px;font-weight:600;white-space:nowrap;" title="${sIso || '?'} → ${eIso || '?'}">
              <div style="position:absolute;left:0;top:0;bottom:0;width:${chkPct}%;background:color-mix(in srgb,var(--q-link) 25%,transparent);"></div>
              <span style="position:relative;z-index:1;">${statusProp ? escapeHtml(String(r.cells[statusProp.id] ?? '')) : ''} (${eIso || sIso || 'milestone'})</span>
            </div>
          </div>
        </div>`;
      })
      .join('');

    viewBodyHtml = `<div style="display:flex;flex-direction:column;flex:1;min-height:0;overflow:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid color-mix(in srgb,var(--q-veryverydark) 18%,transparent);">
        <div style="display:flex;gap:6px;align-items:center;">
          <strong>📊 Gantt / Timeline Roadmap</strong>
          <span class="fks-badge fks-badge-danger">┃ Today: ${todayIsoDate()}</span>
          <span style="font-size:11.5px;color:var(--q-muted);">Window: ${offsetIsoDate(-halfBefore)} → ${offsetIsoDate(spanDays - halfBefore)}</span>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <button class="fks-btn fks-btn-xs ${db.ganttScale === 'weeks' ? 'fks-btn-primary' : ''}" data-gantt-scale="weeks">4 Weeks</button>
          <button class="fks-btn fks-btn-xs ${db.ganttScale === 'months' ? 'fks-btn-primary' : ''}" data-gantt-scale="months">8 Weeks</button>
          <button class="fks-btn fks-btn-xs ${db.ganttScale === 'quarter' ? 'fks-btn-primary' : ''}" data-gantt-scale="quarter">Quarter (90d)</button>
        </div>
      </div>
      <div style="flex:1;overflow:auto;">${ganttRowsHtml || '<div style="padding:20px;color:var(--q-muted);">No timeline rows to display.</div>'}</div>
    </div>`;
  } else if (db.activeView === 'gallery') {
    const statusProp = db.properties.find((p) => p.type === 'status');
    const prioProp = db.properties.find((p) => p.type === 'priority');
    const formulaProp = db.properties.find((p) => p.type === 'formula');
    const paperProp = db.properties.find((p) => p.type === 'paper_relation');
    const ratingProp = db.properties.find((p) => p.type === 'rating');

    viewBodyHtml = `<div class="fks-gallery-grid">
      ${visibleRows
        .map((r) => {
          const f = formulaProp ? evaluateDbFormula(db, r, formulaProp) : null;
          const docId = paperProp ? String(r.cells[paperProp.id] ?? '') : '';
          const matchedDoc = docId ? ctx.docs.find((d) => d.id === docId) : undefined;
          const doneCnt = r.checklist.filter((c) => c.done).length;
          return `<div class="fks-gallery-card">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
              <strong style="font-size:13px;cursor:pointer;" data-db-peek="${escapeHtml(r.id)}">${escapeHtml(String(r.cells.title ?? 'Untitled'))}</strong>
              ${ratingProp ? `<span style="color:#f59e0b;font-size:12px;">${'★'.repeat(Math.max(0, Math.min(5, Number(r.cells[ratingProp.id]) || 0)))}</span>` : ''}
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${statusProp && r.cells[statusProp.id] ? `<span class="fks-badge">${escapeHtml(String(r.cells[statusProp.id]))}</span>` : ''}
              ${prioProp && r.cells[prioProp.id] ? `<span class="fks-badge fks-badge-warn">${escapeHtml(String(r.cells[prioProp.id]))}</span>` : ''}
              ${f ? `<span class="fks-badge ${f.tone === 'danger' ? 'fks-badge-danger' : 'fks-badge-ok'}">ƒ ${escapeHtml(f.display)}</span>` : ''}
            </div>
            <div style="font-size:11.5px;color:var(--q-muted);min-height:32px;">
              ${escapeHtml((r.notesMd || 'Click Peek to write structured research notes & checklists.').replace(/[#*`]/g, '').slice(0, 125))}
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:6px;border-top:1px solid color-mix(in srgb,var(--q-veryverydark) 15%,transparent);">
              <span style="font-size:11px;color:var(--q-muted);">Checklist: ${doneCnt}/${r.checklist.length}</span>
              <div style="display:flex;gap:4px;">
                ${matchedDoc ? `<button class="fks-btn fks-btn-xs" data-fks-open-doc="${escapeHtml(matchedDoc.id)}">↗ PDF</button>` : ''}
                <button class="fks-btn fks-btn-xs fks-btn-primary" data-db-peek="${escapeHtml(r.id)}">◧ Open Page</button>
              </div>
            </div>
          </div>`;
        })
        .join('')}
    </div>`;
  } else {
    // Grouped List View ('list')
    const groupProp =
      db.properties.find((p) => p.id === db.groupByPropId) ??
      db.properties.find((p) => p.type === 'status' || p.type === 'priority' || p.type === 'select');
    const groups = groupProp?.options?.length ? groupProp.options : ['All Records'];
    const formulaProp = db.properties.find((p) => p.type === 'formula');

    viewBodyHtml = `<div style="flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:12px;">
      ${groups
        .map((grp) => {
          const items = visibleRows.filter((r) =>
            groupProp ? String(r.cells[groupProp.id] ?? '') === grp : true
          );
          return `<div style="border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);border-radius:7px;overflow:hidden;background:var(--q-surface);">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 12px;background:color-mix(in srgb,var(--q-light) 65%,var(--q-surface));font-weight:700;">
              <span>▾ ${escapeHtml(grp)} <span class="fks-badge" style="margin-left:6px;">${items.length}</span></span>
              <button class="fks-btn fks-btn-xs" data-kanban-add="${escapeHtml(grp)}">+ Add in ${escapeHtml(grp)}</button>
            </div>
            ${
              items.length === 0
                ? `<div style="padding:8px 12px;font-size:11.5px;color:var(--q-muted);">Empty group.</div>`
                : items
                    .map((r) => {
                      const f = formulaProp ? evaluateDbFormula(db, r, formulaProp) : null;
                      return `<div style="display:flex;justify-content:space-between;align-items:center;padding:7px 12px;border-top:1px solid color-mix(in srgb,var(--q-veryverydark) 12%,transparent);">
                        <strong style="cursor:pointer;" data-db-peek="${escapeHtml(r.id)}">${escapeHtml(String(r.cells.title ?? 'Untitled'))}</strong>
                        <div style="display:flex;gap:6px;align-items:center;">
                          ${f ? `<span class="fks-badge">${escapeHtml(f.display)}</span>` : ''}
                          <button class="fks-btn fks-btn-xs" data-db-peek="${escapeHtml(r.id)}">◧ Peek</button>
                        </div>
                      </div>`;
                    })
                    .join('')
            }
          </div>`;
        })
        .join('')}
    </div>`;
  }

  // --- Side-Peek Rich Page Drawer HTML ---
  let peekDrawerHtml = '';
  if (peekRow) {
    const renderedMemo = renderObsidianMarkdownToHtml(
      peekRow.notesMd || '*Write markdown research memos, equations ($\\alpha$), or `[[WikiLinks]]` below…*',
      state.obsidian.notes,
      ctx.docs,
      0
    );
    peekDrawerHtml = `<aside class="fks-peek-drawer">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <span class="fks-section-title">◧ Row Side-Peek Page</span>
        <div style="display:flex;gap:4px;">
          <button class="fks-btn fks-btn-xs" id="not-peek-to-obsidian" title="Send Row & Memo to Obsidian Vault">↗ To Vault</button>
          <button class="fks-btn fks-btn-xs" id="not-peek-close">Close ×</button>
        </div>
      </div>
      <input class="fks-input" id="not-peek-title" value="${escapeHtml(String(peekRow.cells.title ?? ''))}" style="font-size:14px;font-weight:700;" />

      <div style="display:grid;grid-template-columns:125px 1fr;gap:6px;align-items:center;font-size:12px;">
        ${db.properties
          .filter((p) => p.id !== 'title')
          .map((p) => `<div style="color:var(--q-muted);font-weight:600;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</div><div>${renderTableCellHtml(peekRow, p)}</div>`)
          .join('')}
      </div>

      <div style="border-top:1px solid color-mix(in srgb,var(--q-veryverydark) 18%,transparent);padding-top:8px;">
        <div class="fks-section-title"><span>☑ Action Sub-Checklist</span><span>${peekRow.checklist.filter((c) => c.done).length}/${peekRow.checklist.length}</span></div>
        <div style="display:flex;flex-direction:column;gap:4px;margin-top:6px;">
          ${peekRow.checklist
            .map(
              (item) => `<div style="display:flex;align-items:center;gap:6px;font-size:12px;">
                <input type="checkbox" data-peek-chk="${escapeHtml(item.id)}" ${item.done ? 'checked' : ''} />
                <span style="flex:1;${item.done ? 'text-decoration:line-through;opacity:0.7;' : ''}">${escapeHtml(item.text)}</span>
                <button class="fks-btn fks-btn-xs" data-peek-del-chk="${escapeHtml(item.id)}">×</button>
              </div>`
            )
            .join('')}
          <div style="display:flex;gap:4px;margin-top:4px;">
            <input class="fks-input" id="not-peek-new-chk" placeholder="Add action step…" style="flex:1;" />
            <button class="fks-btn fks-btn-xs fks-btn-primary" id="not-peek-add-chk">+ Step</button>
          </div>
        </div>
      </div>

      <div style="border-top:1px solid color-mix(in srgb,var(--q-veryverydark) 18%,transparent);padding-top:8px;display:flex;flex-direction:column;gap:6px;">
        <div class="fks-section-title"><span>📝 Rich Page Markdown &amp; KaTeX Memo</span></div>
        <textarea class="fks-textarea" id="not-peek-md" rows="5" placeholder="Markdown notes, equations, [[WikiLinks]]…">${escapeHtml(peekRow.notesMd)}</textarea>
        <div style="padding:8px 10px;border-radius:6px;background:color-mix(in srgb,var(--q-verylight) 65%,var(--q-surface));border:1px solid color-mix(in srgb,var(--q-veryverydark) 16%,transparent);font-size:12px;">
          ${renderedMemo}
        </div>
      </div>
    </aside>`;
  }

  // Filter & Sort Builder Bars
  const filterBarHtml =
    db.filters.length > 0
      ? `<div class="fks-subbar" style="gap:6px;justify-content:flex-start;">
          <select class="fks-select" id="not-filter-combine" style="font-weight:700;">
            <option value="and" ${db.filterCombine === 'and' ? 'selected' : ''}>Match ALL (AND)</option>
            <option value="or" ${db.filterCombine === 'or' ? 'selected' : ''}>Match ANY (OR)</option>
          </select>
          ${db.filters
            .map(
              (f) => `<div style="display:inline-flex;gap:3px;align-items:center;background:var(--q-surface);padding:2px 6px;border-radius:5px;border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);">
                <select class="fks-select" data-frule-prop="${escapeHtml(f.id)}" style="font-size:11px;padding:2px 4px;">
                  ${db.properties.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === f.propId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                </select>
                <select class="fks-select" data-frule-op="${escapeHtml(f.id)}" style="font-size:11px;padding:2px 4px;">
                  <option value="contains" ${f.op === 'contains' ? 'selected' : ''}>contains</option>
                  <option value="equals" ${f.op === 'equals' ? 'selected' : ''}>=</option>
                  <option value="not_equals" ${f.op === 'not_equals' ? 'selected' : ''}>!=</option>
                  <option value="gt" ${f.op === 'gt' ? 'selected' : ''}>&gt;</option>
                  <option value="lt" ${f.op === 'lt' ? 'selected' : ''}>&lt;</option>
                  <option value="is_checked" ${f.op === 'is_checked' ? 'selected' : ''}>is checked</option>
                  <option value="is_unchecked" ${f.op === 'is_unchecked' ? 'selected' : ''}>unchecked</option>
                  <option value="is_empty" ${f.op === 'is_empty' ? 'selected' : ''}>is empty</option>
                </select>
                ${
                  ['is_checked', 'is_unchecked', 'is_empty'].includes(f.op)
                    ? ''
                    : `<input class="fks-input" data-frule-val="${escapeHtml(f.id)}" value="${escapeHtml(f.value)}" placeholder="value" style="width:82px;font-size:11px;padding:2px 5px;" />`
                }
                <button class="fks-btn fks-btn-xs" data-frule-del="${escapeHtml(f.id)}">×</button>
              </div>`
            )
            .join('')}
        </div>`
      : '';

  const sortBarHtml =
    db.sorts.length > 0
      ? `<div class="fks-subbar" style="gap:6px;justify-content:flex-start;">
          <span style="font-size:11px;font-weight:700;color:var(--q-muted);">↕ Sorts:</span>
          ${db.sorts
            .map(
              (s) => `<div style="display:inline-flex;gap:3px;align-items:center;background:var(--q-surface);padding:2px 6px;border-radius:5px;border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);">
                <select class="fks-select" data-srule-prop="${escapeHtml(s.id)}" style="font-size:11px;padding:2px 4px;">
                  ${db.properties.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === s.propId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                </select>
                <select class="fks-select" data-srule-dir="${escapeHtml(s.id)}" style="font-size:11px;padding:2px 4px;">
                  <option value="asc" ${s.dir === 'asc' ? 'selected' : ''}>↑ ASC</option>
                  <option value="desc" ${s.dir === 'desc' ? 'selected' : ''}>↓ DESC</option>
                </select>
                <button class="fks-btn fks-btn-xs" data-srule-del="${escapeHtml(s.id)}">×</button>
              </div>`
            )
            .join('')}
        </div>`
      : '';

  const groupableProps = db.properties.filter(
    (p) => p.type === 'status' || p.type === 'priority' || p.type === 'select'
  );

  host.innerHTML = `
    <!-- Left Database Catalog Sidebar -->
    <aside class="fks-sidebar" style="width:238px;min-width:205px;">
      <div class="fks-section-title">
        <span>🗄️ Research Databases</span>
        <button class="fks-btn fks-btn-xs fks-btn-primary" id="not-new-db">+ Custom DB</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:3px;">
        ${notState.databases
          .map(
            (d) => `<div class="fks-note-item ${d.id === db.id ? 'is-active' : ''}" data-not-select-db="${escapeHtml(d.id)}">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(d.icon)} ${escapeHtml(d.name)}</span>
              <span class="fks-badge">${d.rows.length}</span>
            </div>`
          )
          .join('')}
      </div>

      <div style="margin-top:8px;padding:8px;border-radius:6px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 18%,transparent);font-size:11.5px;">
        <div style="font-weight:700;margin-bottom:4px;">${escapeHtml(db.icon)} ${escapeHtml(db.name)}</div>
        <div style="color:var(--q-muted);font-size:11px;">${escapeHtml(db.description)}</div>
        <div style="margin-top:8px;display:flex;flex-direction:column;gap:4px;">
          <button class="fks-btn fks-btn-xs" id="not-open-prop-modal">⚙️ + Add Typed Property</button>
          <button class="fks-btn fks-btn-xs" id="not-export-csv">⬇ Export CSV</button>
          <button class="fks-btn fks-btn-xs" id="not-export-md">⬇ Export Markdown Table</button>
          <button class="fks-btn fks-btn-xs" id="not-export-json">⬇ Export JSON Schema+Rows</button>
          <button class="fks-btn fks-btn-xs" id="not-import-data">⬆ Import CSV / JSON</button>
        </div>
      </div>
    </aside>

    <!-- Center Multi-View Relational Workspace -->
    <section class="fks-main">
      <div class="fks-subbar">
        <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-xs ${db.activeView === 'table' ? 'fks-btn-primary' : ''}" data-not-view="table">⊞ Table Grid</button>
          <button class="fks-btn fks-btn-xs ${db.activeView === 'kanban' ? 'fks-btn-primary' : ''}" data-not-view="kanban">Column Kanban</button>
          <button class="fks-btn fks-btn-xs ${db.activeView === 'calendar' ? 'fks-btn-primary' : ''}" data-not-view="calendar">🗓️ Calendar</button>
          <button class="fks-btn fks-btn-xs ${db.activeView === 'gantt' ? 'fks-btn-primary' : ''}" data-not-view="gantt">📊 Gantt Roadmap</button>
          <button class="fks-btn fks-btn-xs ${db.activeView === 'gallery' ? 'fks-btn-primary' : ''}" data-not-view="gallery">❖ Gallery</button>
          <button class="fks-btn fks-btn-xs ${db.activeView === 'list' ? 'fks-btn-primary' : ''}" data-not-view="list">☰ Grouped List</button>
        </div>
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          ${
            (db.activeView === 'kanban' || db.activeView === 'list') && groupableProps.length > 0
              ? `<select class="fks-select" id="not-groupby-select" title="Group By Property">
                  ${groupableProps.map((gp) => `<option value="${escapeHtml(gp.id)}" ${gp.id === db.groupByPropId ? 'selected' : ''}>Group: ${escapeHtml(gp.name)}</option>`).join('')}
                </select>`
              : ''
          }
          <input class="fks-input" id="not-db-search" value="${escapeHtml(db.searchQuery)}" placeholder="Filter rows…" style="width:130px;" />
          <button class="fks-btn fks-btn-xs" id="not-add-filter">▽ + Filter (${db.filters.length})</button>
          <button class="fks-btn fks-btn-xs" id="not-add-sort">↕ + Sort (${db.sorts.length})</button>
          <button class="fks-btn fks-btn-xs fks-btn-primary" id="not-quick-new-row">+ Row</button>
        </div>
      </div>
      ${filterBarHtml}
      ${sortBarHtml}
      ${viewBodyHtml}
    </section>

    ${peekDrawerHtml}
  `;

  // --- Wire Notion Event Handlers ---

  host.querySelectorAll<HTMLElement>('[data-not-select-db]').forEach((el) => {
    el.addEventListener('click', () => {
      notState.activeDbId = el.dataset.notSelectDb || db.id;
      notState.peekRowId = null;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector('#not-new-db')?.addEventListener('click', () => {
    const name = window.prompt('New Custom Research Database Name:', 'Dataset & Replication Registry');
    if (!name?.trim()) return;
    const customDb: ResearchDatabase = {
      id: uid('customdb'),
      name: name.trim(),
      icon: '🗂️',
      description: 'Custom relational research database with typed schema, formulas, and 6 synchronized views.',
      properties: [
        { id: 'title', name: 'Title', type: 'title', aggregation: 'count' },
        { id: 'status', name: 'Status', type: 'status', options: ['Backlog', 'In Progress', 'Review', 'Done'], aggregation: 'none' },
        { id: 'priority', name: 'Priority', type: 'priority', options: ['Critical', 'High', 'Medium', 'Low'], aggregation: 'none' },
        { id: 'start_date', name: 'Start Date', type: 'date', aggregation: 'min' },
        { id: 'deadline', name: 'Deadline', type: 'date', aggregation: 'min' },
        { id: 'score', name: 'Score', type: 'number', aggregation: 'avg' },
        { id: 'verified', name: 'Verified', type: 'checkbox', aggregation: 'percent_done' },
        { id: 'rating', name: 'Rating', type: 'rating', aggregation: 'avg' },
        { id: 'paper_rel', name: 'Linked @Paper', type: 'paper_relation', aggregation: 'none' },
        { id: 'days_left', name: 'Days Left', type: 'formula', formulaExpr: 'daysUntil(Deadline)', aggregation: 'min' },
      ],
      rows: [
        {
          id: uid('dbrow'),
          cells: {
            title: 'Initial Scholarly Milestone',
            status: 'In Progress',
            priority: 'High',
            start_date: todayIsoDate(),
            deadline: offsetIsoDate(14),
            score: 90,
            verified: false,
            rating: 4,
            paper_rel: '',
          },
          notesMd: 'Created in custom relational database.',
          checklist: [{ id: uid('chk'), text: 'Define evaluation criteria', done: false }],
          createdAt: new Date().toISOString(),
        },
      ],
      activeView: 'table',
      groupByPropId: 'status',
      calendarDatePropId: 'deadline',
      ganttStartPropId: 'start_date',
      ganttEndPropId: 'deadline',
      ganttScale: 'months',
      calendarMonthIso: currentMonthIso(),
      filterCombine: 'and',
      filters: [],
      sorts: [],
      searchQuery: '',
    };
    notState.databases.push(customDb);
    notState.activeDbId = customDb.id;
    saveSuiteState(state);
    ctx.onToast(`Created database "${customDb.name}"`);
    rerender();
  });

  // View switcher & GroupBy
  host.querySelectorAll<HTMLElement>('[data-not-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      db.activeView = btn.dataset.notView as NotionViewKind;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector<HTMLSelectElement>('#not-groupby-select')?.addEventListener('change', (ev) => {
    db.groupByPropId = (ev.target as HTMLSelectElement).value;
    saveSuiteState(state);
    rerender();
  });

  // Search, Filters & Sorts
  const dbSearch = host.querySelector<HTMLInputElement>('#not-db-search');
  dbSearch?.addEventListener('input', () => {
    db.searchQuery = dbSearch.value;
    saveSuiteState(state);
    const pos = dbSearch.selectionStart ?? dbSearch.value.length;
    rerender();
    const next = host.querySelector<HTMLInputElement>('#not-db-search');
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  host.querySelector('#not-add-filter')?.addEventListener('click', () => {
    db.filters.push({
      id: uid('frule'),
      propId: db.properties[0]?.id || 'title',
      op: 'contains',
      value: '',
    });
    saveSuiteState(state);
    rerender();
  });

  host.querySelector<HTMLSelectElement>('#not-filter-combine')?.addEventListener('change', (ev) => {
    db.filterCombine = (ev.target as HTMLSelectElement).value as 'and' | 'or';
    saveSuiteState(state);
    rerender();
  });

  host.querySelectorAll<HTMLSelectElement>('[data-frule-prop]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const rule = db.filters.find((r) => r.id === sel.dataset.fruleProp);
      if (rule) {
        rule.propId = sel.value;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLSelectElement>('[data-frule-op]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const rule = db.filters.find((r) => r.id === sel.dataset.fruleOp);
      if (rule) {
        rule.op = sel.value as DbFilterOperator;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLInputElement>('[data-frule-val]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const rule = db.filters.find((r) => r.id === inp.dataset.fruleVal);
      if (rule) {
        rule.value = inp.value;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-frule-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      db.filters = db.filters.filter((r) => r.id !== btn.dataset.fruleDel);
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector('#not-add-sort')?.addEventListener('click', () => {
    db.sorts.push({
      id: uid('srule'),
      propId: db.properties[0]?.id || 'title',
      dir: 'asc',
    });
    saveSuiteState(state);
    rerender();
  });

  host.querySelectorAll<HTMLSelectElement>('[data-srule-prop]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const s = db.sorts.find((r) => r.id === sel.dataset.sruleProp);
      if (s) {
        s.propId = sel.value;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLSelectElement>('[data-srule-dir]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const s = db.sorts.find((r) => r.id === sel.dataset.sruleDir);
      if (s) {
        s.dir = sel.value as 'asc' | 'desc';
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-srule-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      db.sorts = db.sorts.filter((r) => r.id !== btn.dataset.sruleDel);
      saveSuiteState(state);
      rerender();
    });
  });

  // Add Row & Delete Row
  const addNewRowAndPeek = (preset?: Record<string, DbCellValue>) => {
    const row = createBlankRow(preset);
    db.rows.unshift(row);
    notState.peekRowId = row.id;
    saveSuiteState(state);
    rerender();
  };

  host.querySelector('#not-quick-new-row')?.addEventListener('click', () => addNewRowAndPeek());
  host.querySelector('#not-table-add-row')?.addEventListener('click', () => addNewRowAndPeek());

  host.querySelectorAll<HTMLElement>('[data-db-del-row]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rid = btn.dataset.dbDelRow;
      db.rows = db.rows.filter((r) => r.id !== rid);
      if (notState.peekRowId === rid) notState.peekRowId = null;
      saveSuiteState(state);
      rerender();
    });
  });

  // Inline Cell Editing (Table & Side-Peek)
  host.querySelectorAll<HTMLElement>('[data-db-cell]').forEach((el) => {
    el.addEventListener('change', () => {
      const [rid, pid] = (el.dataset.dbCell || '').split('::');
      const row = db.rows.find((r) => r.id === rid);
      const prop = db.properties.find((p) => p.id === pid);
      if (!row || !prop) return;
      if (prop.type === 'checkbox') {
        row.cells[pid] = (el as HTMLInputElement).checked;
      } else if (prop.type === 'number') {
        row.cells[pid] = parseFloat((el as HTMLInputElement).value) || 0;
      } else {
        row.cells[pid] = (el as HTMLInputElement | HTMLSelectElement).value;
      }
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelectorAll<HTMLInputElement>('[data-db-tags]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const [rid, pid] = (inp.dataset.dbTags || '').split('::');
      const row = db.rows.find((r) => r.id === rid);
      if (!row) return;
      row.cells[pid] = inp.value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-db-star]').forEach((star) => {
    star.addEventListener('click', () => {
      const [rid, pid, nStr] = (star.dataset.dbStar || '').split('::');
      const row = db.rows.find((r) => r.id === rid);
      if (!row) return;
      row.cells[pid] = parseInt(nStr, 10) || 0;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelectorAll<HTMLSelectElement>('[data-db-agg]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const prop = db.properties.find((p) => p.id === sel.dataset.dbAgg);
      if (prop) {
        prop.aggregation = sel.value as DbAggregationKind;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  // Kanban Drag-and-Drop + 1-Click Move + Column Quick-Add
  let draggedKanbanRowId: string | null = null;
  host.querySelectorAll<HTMLElement>('[data-kanban-drag-row]').forEach((card) => {
    card.addEventListener('dragstart', (ev) => {
      draggedKanbanRowId = card.dataset.kanbanDragRow || null;
      ev.dataTransfer?.setData('text/plain', draggedKanbanRowId || '');
    });
  });

  const activeGroupProp =
    db.properties.find((p) => p.id === db.groupByPropId) ??
    db.properties.find((p) => p.type === 'status' || p.type === 'priority' || p.type === 'select');

  host.querySelectorAll<HTMLElement>('[data-kanban-drop-col]').forEach((colEl) => {
    colEl.addEventListener('dragover', (ev) => {
      ev.preventDefault();
    });
    colEl.addEventListener('drop', (ev) => {
      ev.preventDefault();
      const targetColVal = colEl.dataset.kanbanDropCol || '';
      const rid = draggedKanbanRowId || ev.dataTransfer?.getData('text/plain') || '';
      const row = db.rows.find((r) => r.id === rid);
      if (row && activeGroupProp) {
        row.cells[activeGroupProp.id] = targetColVal;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-kanban-move]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const [rid, nextCol] = (btn.dataset.kanbanMove || '').split('::');
      const row = db.rows.find((r) => r.id === rid);
      if (row && activeGroupProp) {
        row.cells[activeGroupProp.id] = nextCol;
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-kanban-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const colVal = btn.dataset.kanbanAdd || '';
      const preset: Record<string, DbCellValue> = {};
      if (activeGroupProp) preset[activeGroupProp.id] = colVal;
      addNewRowAndPeek(preset);
    });
  });

  // Calendar & Gantt Controls
  host.querySelector('#not-cal-prev')?.addEventListener('click', () => {
    const [y, m] = (db.calendarMonthIso || currentMonthIso()).split('-').map((x) => parseInt(x, 10));
    const d = new Date(y, m - 2, 1);
    db.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    saveSuiteState(state);
    rerender();
  });
  host.querySelector('#not-cal-today')?.addEventListener('click', () => {
    db.calendarMonthIso = currentMonthIso();
    saveSuiteState(state);
    rerender();
  });
  host.querySelector('#not-cal-next')?.addEventListener('click', () => {
    const [y, m] = (db.calendarMonthIso || currentMonthIso()).split('-').map((x) => parseInt(x, 10));
    const d = new Date(y, m, 1);
    db.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    saveSuiteState(state);
    rerender();
  });
  host.querySelector<HTMLSelectElement>('#not-cal-prop')?.addEventListener('change', (ev) => {
    db.calendarDatePropId = (ev.target as HTMLSelectElement).value;
    saveSuiteState(state);
    rerender();
  });
  host.querySelectorAll<HTMLElement>('[data-cal-add-date]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const iso = btn.dataset.calAddDate || todayIsoDate();
      const dateProp =
        db.properties.find((p) => p.id === db.calendarDatePropId) ??
        db.properties.find((p) => p.type === 'date');
      const preset: Record<string, DbCellValue> = {};
      if (dateProp) preset[dateProp.id] = iso;
      addNewRowAndPeek(preset);
    });
  });

  host.querySelectorAll<HTMLElement>('[data-gantt-scale]').forEach((btn) => {
    btn.addEventListener('click', () => {
      db.ganttScale = btn.dataset.ganttScale as 'weeks' | 'months' | 'quarter';
      saveSuiteState(state);
      rerender();
    });
  });

  // Side-Peek Drawer Open / Close / Edit
  host.querySelectorAll<HTMLElement>('[data-db-peek]').forEach((el) => {
    el.addEventListener('click', () => {
      notState.peekRowId = el.dataset.dbPeek || null;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector('#not-peek-close')?.addEventListener('click', () => {
    notState.peekRowId = null;
    saveSuiteState(state);
    rerender();
  });

  if (peekRow) {
    const peekTitle = host.querySelector<HTMLInputElement>('#not-peek-title');
    peekTitle?.addEventListener('change', () => {
      peekRow.cells.title = peekTitle.value;
      saveSuiteState(state);
      rerender();
    });

    const peekMd = host.querySelector<HTMLTextAreaElement>('#not-peek-md');
    peekMd?.addEventListener('change', () => {
      peekRow.notesMd = peekMd.value;
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#not-peek-add-chk')?.addEventListener('click', () => {
      const inp = host.querySelector<HTMLInputElement>('#not-peek-new-chk');
      if (inp && inp.value.trim()) {
        peekRow.checklist.push({ id: uid('chk'), text: inp.value.trim(), done: false });
        saveSuiteState(state);
        rerender();
      }
    });

    host.querySelectorAll<HTMLInputElement>('[data-peek-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const item = peekRow.checklist.find((c) => c.id === chk.dataset.peekChk);
        if (item) {
          item.done = chk.checked;
          saveSuiteState(state);
          rerender();
        }
      });
    });

    host.querySelectorAll<HTMLElement>('[data-peek-del-chk]').forEach((btn) => {
      btn.addEventListener('click', () => {
        peekRow.checklist = peekRow.checklist.filter((c) => c.id !== btn.dataset.peekDelChk);
        saveSuiteState(state);
        rerender();
      });
    });

    host.querySelector('#not-peek-to-obsidian')?.addEventListener('click', () => {
      const rowTitle = String(peekRow.cells.title ?? 'Database Record');
      const propsBullets = db.properties
        .map((p) => {
          const val =
            p.type === 'formula'
              ? evaluateDbFormula(db, peekRow, p).display
              : Array.isArray(peekRow.cells[p.id])
                ? (peekRow.cells[p.id] as string[]).join(', ')
                : String(peekRow.cells[p.id] ?? '');
          return `- **${p.name}**: ${val || '—'}`;
        })
        .join('\n');
      const chkMd = peekRow.checklist.map((c) => `- [${c.done ? 'x' : ' '}] ${c.text}`).join('\n');
      const note: VaultNote = {
        id: uid('dbnote'),
        title: `${db.name} — ${rowTitle.slice(0, 42)}`,
        folder: '20 Permanent Zettels',
        pinned: false,
        frontmatter: {
          tags: ['database-record', db.id.replace(/^db-/, '')],
          aliases: [rowTitle],
          status: 'budding',
          citekey: '',
        },
        body: `# ${rowTitle}\n\n> [!note] Promoted from Relational Database: ${db.name}\n${propsBullets}\n\n${chkMd ? `## Action Checklist\n${chkMd}\n\n` : ''}## Research Notes\n${peekRow.notesMd || ''}\n`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      state.obsidian.notes.unshift(note);
      state.obsidian.activeNoteId = note.id;
      state.activeSubSuite = 'obsidian';
      saveSuiteState(state);
      ctx.onToast(`Promoted "${rowTitle}" to Obsidian Vault!`);
      rerender();
    });
  }

  // Open Linked @Paper PDF from any Notion view
  host.querySelectorAll<HTMLElement>('[data-fks-open-doc]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const docId = btn.dataset.fksOpenDoc;
      if (docId) ctx.onOpenDoc(docId);
    });
  });

  // + Add Typed Property Modal
  const openAddPropertyModal = () => {
    const backdrop = document.createElement('div');
    backdrop.className = 'fks-modal-backdrop';
    backdrop.innerHTML = `<div class="fks-modal" style="max-width:460px;">
      <h3 style="margin-top:0;">⚙️ Add Typed Property to "${escapeHtml(db.name)}"</h3>
      <div style="display:flex;flex-direction:column;gap:8px;">
        <label>Property Name<br/><input class="fks-input" id="modal-prop-name" placeholder="e.g. Reviewer Score, ArXiv URL, Days Left" style="width:100%;box-sizing:border-box;" /></label>
        <label>Property Type<br/>
          <select class="fks-select" id="modal-prop-type" style="width:100%;">
            <option value="select">Select (Single Option)</option>
            <option value="status">Status</option>
            <option value="priority">Priority</option>
            <option value="tags">Multi-Tags</option>
            <option value="date">Date</option>
            <option value="number">Number</option>
            <option value="checkbox">Checkbox</option>
            <option value="rating">Star Rating (1..5)</option>
            <option value="paper_relation">@Paper Relation (links to ctx.docs)</option>
            <option value="formula">Formula (daysUntil(...) or math)</option>
          </select>
        </label>
        <label>Select Options (comma-separated, for Select/Status/Priority)<br/>
          <input class="fks-input" id="modal-prop-opts" value="Option A, Option B, Option C" style="width:100%;box-sizing:border-box;" />
        </label>
        <label>Formula Expression (when Type = Formula)<br/>
          <input class="fks-input" id="modal-prop-formula" value="daysUntil(Deadline)" style="width:100%;box-sizing:border-box;" />
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
          <button class="fks-btn" id="modal-prop-cancel">Cancel</button>
          <button class="fks-btn fks-btn-primary" id="modal-prop-save">Add Property</button>
        </div>
      </div>
    </div>`;
    document.body.appendChild(backdrop);

    backdrop.querySelector('#modal-prop-cancel')?.addEventListener('click', () => backdrop.remove());
    backdrop.querySelector('#modal-prop-save')?.addEventListener('click', () => {
      const name = (backdrop.querySelector<HTMLInputElement>('#modal-prop-name')?.value || '').trim();
      const type = (backdrop.querySelector<HTMLSelectElement>('#modal-prop-type')?.value || 'select') as DbPropertyType;
      const opts = (backdrop.querySelector<HTMLInputElement>('#modal-prop-opts')?.value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const formulaExpr = (backdrop.querySelector<HTMLInputElement>('#modal-prop-formula')?.value || '').trim();

      if (!name) return;
      const propId = uid('prop');
      db.properties.push({
        id: propId,
        name,
        type,
        options: ['select', 'status', 'priority'].includes(type) ? opts : undefined,
        formulaExpr: type === 'formula' ? formulaExpr : undefined,
        aggregation: type === 'number' ? 'avg' : type === 'checkbox' ? 'percent_done' : 'none',
      });
      for (const r of db.rows) {
        r.cells[propId] = type === 'checkbox' ? false : type === 'number' || type === 'rating' ? 0 : '';
      }
      saveSuiteState(state);
      backdrop.remove();
      ctx.onToast(`Added ${type} property "${name}"`);
      rerender();
    });
  };

  host.querySelector('#not-open-prop-modal')?.addEventListener('click', openAddPropertyModal);
  host.querySelector('#not-add-prop-btn')?.addEventListener('click', openAddPropertyModal);

  // CSV / Markdown / JSON Export & Import
  host.querySelector('#not-export-csv')?.addEventListener('click', () => {
    const safe = db.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerTextDownload(`${safe}.csv`, exportDbToCsv(db, visibleRows), 'text/csv;charset=utf-8');
    ctx.onToast(`Exported ${visibleRows.length} rows to ${safe}.csv`);
  });

  host.querySelector('#not-export-md')?.addEventListener('click', () => {
    const safe = db.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerTextDownload(`${safe}.md`, exportDbToMarkdownTable(db, visibleRows), 'text/markdown');
    ctx.onToast(`Exported Markdown table ${safe}.md`);
  });

  host.querySelector('#not-export-json')?.addEventListener('click', () => {
    const safe = db.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerTextDownload(`${safe}.json`, JSON.stringify(db, null, 2), 'application/json');
    ctx.onToast(`Exported database JSON ${safe}.json`);
  });

  host.querySelector('#not-import-data')?.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,.json';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      const raw = await file.text();
      if (file.name.toLowerCase().endsWith('.json')) {
        try {
          const parsed = JSON.parse(raw) as Partial<ResearchDatabase> | Record<string, DbCellValue>[];
          if (Array.isArray(parsed)) {
            for (const obj of parsed) {
              db.rows.push(createBlankRow(obj));
            }
            ctx.onToast(`Imported ${parsed.length} JSON rows into "${db.name}".`);
          } else if (parsed.properties && parsed.rows) {
            const importedDb: ResearchDatabase = {
              ...(db as ResearchDatabase),
              ...parsed,
              id: uid('importdb'),
              name: parsed.name || file.name.replace(/\.json$/i, ''),
            };
            notState.databases.push(importedDb);
            notState.activeDbId = importedDb.id;
            ctx.onToast(`Imported database "${importedDb.name}"`);
          }
          saveSuiteState(state);
          rerender();
        } catch {
          ctx.onToast('Failed to parse JSON file.');
        }
        return;
      }

      // CSV Import
      const matrix = parseRfc4180Csv(raw);
      if (matrix.length < 2) {
        ctx.onToast('CSV file requires a header row and at least 1 data row.');
        return;
      }
      const headers = matrix[0].map((h) => h.trim().toLowerCase());
      let added = 0;
      for (let rIdx = 1; rIdx < matrix.length; rIdx++) {
        const vals = matrix[rIdx];
        const preset: Record<string, DbCellValue> = {};
        headers.forEach((h, cIdx) => {
          const prop = db.properties.find(
            (p) => p.name.toLowerCase() === h || p.id.toLowerCase() === h
          );
          if (!prop || prop.type === 'formula') return;
          const cellStr = (vals[cIdx] ?? '').trim();
          if (prop.type === 'number' || prop.type === 'rating') {
            preset[prop.id] = parseFloat(cellStr) || 0;
          } else if (prop.type === 'checkbox') {
            preset[prop.id] = /^(true|1|yes|x)$/i.test(cellStr);
          } else if (prop.type === 'tags') {
            preset[prop.id] = cellStr.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
          } else {
            preset[prop.id] = cellStr;
          }
        });
        db.rows.push(createBlankRow(preset));
        added++;
      }
      saveSuiteState(state);
      ctx.onToast(`Imported ${added} CSV rows into "${db.name}".`);
      rerender();
    });
    input.click();
  });
}

// ============================================================================
// 8. SUB-SUITE 3: ANKI & FSRS-6 SPACED-REPETITION MASTERY STUDIO
// ============================================================================

const FSRS6_WEIGHTS: readonly number[] = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];

type FsrsRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

interface FsrsScheduleOutcome {
  nextStability: number;
  nextDifficulty: number;
  intervalDays: number; // < 1 means intraday learning minutes
  nextDueMs: number;
  nextState: number; // 1=Learning, 2=Review, 3=Relearning
  nextLapses: number;
  label: string;
}

function fsrs6Retrievability(elapsedDays: number, stability: number): number {
  const w20 = FSRS6_WEIGHTS[20];
  const factor = Math.pow(0.9, -1 / w20) - 1;
  const s = Math.max(0.15, stability);
  const t = Math.max(0, elapsedDays);
  return Math.pow(1 + (factor * t) / s, -w20);
}

function fsrs6OptimalIntervalDays(stability: number, desiredRetention: number): number {
  const w20 = FSRS6_WEIGHTS[20];
  const factor = Math.pow(0.9, -1 / w20) - 1;
  const r = Math.max(0.75, Math.min(0.97, desiredRetention));
  const raw = (Math.max(0.2, stability) / factor) * (Math.pow(r, -1 / w20) - 1);
  return Math.max(1, Math.round(raw));
}

function formatIntervalBadge(days: number): string {
  if (days < 0.02) return '<10m';
  if (days < 1) return `${Math.max(10, Math.round(days * 1440))}m`;
  if (days >= 365) return `${(days / 365).toFixed(1)}y`;
  if (days >= 30) return `${(days / 30).toFixed(1)}mo`;
  return `${Math.round(days)}d`;
}

function computeFsrs6PreviewAllRatings(
  card: SrsCardItem,
  meta: AnkiCardExtraMeta | undefined,
  desiredRetention: number
): Record<FsrsRating, FsrsScheduleOutcome> {
  const w = FSRS6_WEIGHTS;
  const now = Date.now();
  const isNew = (card.reps ?? 0) === 0 || (card.stability ?? 0) <= 0.05;
  const curD = Math.max(1, Math.min(10, card.difficulty || 5.0));
  const curS = Math.max(0.2, card.stability || 1.0);
  const curLapses = card.lapses ?? 0;

  const initD = (g: FsrsRating): number =>
    Math.max(1, Math.min(10, w[4] - Math.exp(w[5] * (g - 1)) + 1));

  if (isNew) {
    const sAgain = w[0];
    const sHard = w[1];
    const sGood = w[2];
    const sEasy = w[3];
    const dHard = Math.max(1, fsrs6OptimalIntervalDays(sHard, desiredRetention));
    const dGood = Math.max(dHard + 1, fsrs6OptimalIntervalDays(sGood, desiredRetention));
    const dEasy = Math.max(dGood + 2, fsrs6OptimalIntervalDays(sEasy, desiredRetention));

    return {
      1: {
        nextStability: +sAgain.toFixed(2),
        nextDifficulty: +initD(1).toFixed(2),
        intervalDays: 10 / 1440,
        nextDueMs: now + 10 * 60_000,
        nextState: 1,
        nextLapses: curLapses,
        label: '<10m',
      },
      2: {
        nextStability: +sHard.toFixed(2),
        nextDifficulty: +initD(2).toFixed(2),
        intervalDays: dHard,
        nextDueMs: now + dHard * 86_400_000,
        nextState: 2,
        nextLapses: curLapses,
        label: formatIntervalBadge(dHard),
      },
      3: {
        nextStability: +sGood.toFixed(2),
        nextDifficulty: +initD(3).toFixed(2),
        intervalDays: dGood,
        nextDueMs: now + dGood * 86_400_000,
        nextState: 2,
        nextLapses: curLapses,
        label: formatIntervalBadge(dGood),
      },
      4: {
        nextStability: +sEasy.toFixed(2),
        nextDifficulty: +initD(4).toFixed(2),
        intervalDays: dEasy,
        nextDueMs: now + dEasy * 86_400_000,
        nextState: 2,
        nextLapses: curLapses,
        label: formatIntervalBadge(dEasy),
      },
    };
  }

  const elapsedDays = meta?.lastReviewMs
    ? Math.max(0.25, (now - meta.lastReviewMs) / 86_400_000)
    : curS;
  const retr = fsrs6Retrievability(elapsedDays, curS);

  const nextDiff = (g: FsrsRating): number => {
    const delta = -w[6] * (g - 3);
    const damped = curD + (delta * (10 - curD)) / 9;
    const reverted = w[7] * initD(4) + (1 - w[7]) * damped;
    return +Math.max(1, Math.min(10, reverted)).toFixed(2);
  };

  // Post-lapse stability
  const sForget = Math.max(
    0.25,
    w[11] * Math.pow(curD, -w[12]) * (Math.pow(curS + 1, w[13]) - 1) * Math.exp(w[14] * (1 - retr))
  );

  const recallS = (g: 2 | 3 | 4): number => {
    const hardPen = g === 2 ? w[15] : 1;
    const easyBon = g === 4 ? w[16] : 1;
    const inc =
      Math.exp(w[8]) *
      (11 - curD) *
      Math.pow(curS, -w[9]) *
      (Math.exp(w[10] * (1 - retr)) - 1) *
      hardPen *
      easyBon;
    return Math.max(curS * (g === 2 ? 1.05 : 1.2), curS * (1 + inc));
  };

  const s2 = recallS(2);
  const s3 = Math.max(s2 + 0.6, recallS(3));
  const s4 = Math.max(s3 + 1.5, recallS(4));

  const i2 = Math.max(1, fsrs6OptimalIntervalDays(s2, desiredRetention));
  const i3 = Math.max(i2 + 1, fsrs6OptimalIntervalDays(s3, desiredRetention));
  const i4 = Math.max(i3 + 2, fsrs6OptimalIntervalDays(s4, desiredRetention));

  return {
    1: {
      nextStability: +sForget.toFixed(2),
      nextDifficulty: nextDiff(1),
      intervalDays: 10 / 1440,
      nextDueMs: now + 10 * 60_000,
      nextState: 3,
      nextLapses: curLapses + 1,
      label: '<10m',
    },
    2: {
      nextStability: +s2.toFixed(2),
      nextDifficulty: nextDiff(2),
      intervalDays: i2,
      nextDueMs: now + i2 * 86_400_000,
      nextState: 2,
      nextLapses: curLapses,
      label: formatIntervalBadge(i2),
    },
    3: {
      nextStability: +s3.toFixed(2),
      nextDifficulty: nextDiff(3),
      intervalDays: i3,
      nextDueMs: now + i3 * 86_400_000,
      nextState: 2,
      nextLapses: curLapses,
      label: formatIntervalBadge(i3),
    },
    4: {
      nextStability: +s4.toFixed(2),
      nextDifficulty: nextDiff(4),
      intervalDays: i4,
      nextDueMs: now + i4 * 86_400_000,
      nextState: 2,
      nextLapses: curLapses,
      label: formatIntervalBadge(i4),
    },
  };
}

// --- Cloze & Occlusion Visual Renderers ---

function renderAnkiClozeMarkdown(
  rawText: string,
  revealed: boolean,
  vaultNotes: VaultNote[],
  docs: DocRecord[]
): string {
  const mdHtml = renderObsidianMarkdownToHtml(rawText, vaultNotes, docs, 1);
  return mdHtml.replace(
    /\{\{c(\d+)::([^}:]+)(?:::([^}]+))?\}\}/g,
    (_m, _cNum: string, answer: string, hint?: string) => {
      if (!revealed) {
        return `<span class="fks-cloze-blank">[…${hint ? `: ${hint}` : ''}]</span>`;
      }
      return `<span class="fks-cloze-reveal">${answer}</span>`;
    }
  );
}

function buildOcclusionBackdropSvg(
  preset: OcclusionDiagramPreset,
  customImageUrl?: string
): string {
  if (preset === 'custom_image' && customImageUrl) {
    return `<img src="${escapeHtml(customImageUrl)}" alt="Occlusion Diagram" style="width:100%;height:100%;object-fit:contain;pointer-events:none;" />`;
  }
  if (preset === 'transformer_attention') {
    return `<svg viewBox="0 0 560 315" style="width:100%;height:100%;pointer-events:none;">
      <rect width="560" height="315" fill="var(--q-surface,#f8f5ee)" />
      <text x="280" y="28" text-anchor="middle" font-weight="700" font-size="14" fill="var(--q-text)">Scaled Dot-Product Multi-Head Attention</text>
      <rect x="45" y="130" width="110" height="55" rx="8" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
      <text x="100" y="162" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a">MatMul Q·Kᵀ</text>
      <rect x="195" y="130" width="120" height="55" rx="8" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>
      <text x="255" y="162" text-anchor="middle" font-size="12" font-weight="700" fill="#92400e">Scale 1 / √dₖ</text>
      <rect x="355" y="130" width="150" height="55" rx="8" fill="#d1fae5" stroke="#059669" stroke-width="2"/>
      <text x="430" y="162" text-anchor="middle" font-size="12" font-weight="700" fill="#065f46">Softmax(·) · V</text>
      <line x1="155" y1="157" x2="195" y2="157" stroke="#475569" stroke-width="2.5" />
      <line x1="315" y1="157" x2="355" y2="157" stroke="#475569" stroke-width="2.5" />
    </svg>`;
  }
  if (preset === 'euler_bellman') {
    return `<svg viewBox="0 0 560 315" style="width:100%;height:100%;pointer-events:none;">
      <rect width="560" height="315" fill="var(--q-surface,#f8f5ee)" />
      <text x="280" y="32" text-anchor="middle" font-weight="700" font-size="14" fill="var(--q-text)">Stochastic Bellman &amp; Euler Optimality</text>
      <rect x="40" y="85" width="480" height="75" rx="8" fill="#ede9fe" stroke="#6d28d9" stroke-width="2"/>
      <text x="280" y="128" text-anchor="middle" font-size="15" font-weight="700" fill="#4c1d95">V(x) = max_a { u(x, a) + β · E[ V(x') | x, a ] }</text>
      <rect x="70" y="195" width="420" height="70" rx="8" fill="#e0f2fe" stroke="#0284c7" stroke-width="2"/>
      <text x="280" y="236" text-anchor="middle" font-size="14" font-weight="700" fill="#075985">u'(c_t) = β · E_t [ (1 + r_{t+1}) · u'(c_{t+1}) ]</text>
    </svg>`;
  }
  if (preset === 'prisma_flow') {
    return `<svg viewBox="0 0 560 315" style="width:100%;height:100%;pointer-events:none;">
      <rect width="560" height="315" fill="var(--q-surface,#f8f5ee)" />
      <text x="280" y="26" text-anchor="middle" font-weight="700" font-size="14" fill="var(--q-text)">PRISMA 2020 Systematic Screening Stages</text>
      <rect x="180" y="45" width="200" height="46" rx="6" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
      <text x="280" y="73" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a">1. Identification (Deduplicated)</text>
      <rect x="180" y="125" width="200" height="46" rx="6" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>
      <text x="280" y="153" text-anchor="middle" font-size="12" font-weight="700" fill="#92400e">2. Title &amp; Abstract Screening</text>
      <rect x="180" y="205" width="200" height="46" rx="6" fill="#d1fae5" stroke="#059669" stroke-width="2"/>
      <text x="280" y="233" text-anchor="middle" font-size="12" font-weight="700" fill="#065f46">3. Full-Text Synthesis Cohort</text>
      <line x1="280" y1="91" x2="280" y2="125" stroke="#475569" stroke-width="2"/>
      <line x1="280" y1="171" x2="280" y2="205" stroke="#475569" stroke-width="2"/>
    </svg>`;
  }
  // Default: iv_causal_dag
  return `<svg viewBox="0 0 560 315" style="width:100%;height:100%;pointer-events:none;">
    <rect width="560" height="315" fill="var(--q-surface,#f8f5ee)" />
    <text x="280" y="26" text-anchor="middle" font-weight="700" font-size="14" fill="var(--q-text)">Instrumental Variables Causal DAG</text>
    <rect x="305" y="42" width="135" height="52" rx="8" fill="#fee2e2" stroke="#dc2626" stroke-width="2"/>
    <text x="372" y="72" text-anchor="middle" font-size="12" font-weight="700" fill="#991b1b">Confounder U</text>
    <rect x="48" y="142" width="120" height="58" rx="8" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
    <text x="108" y="176" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a">Instrument Z</text>
    <rect x="225" y="142" width="130" height="58" rx="8" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>
    <text x="290" y="176" text-anchor="middle" font-size="12" font-weight="700" fill="#92400e">Treatment D</text>
    <rect x="415" y="142" width="110" height="58" rx="8" fill="#d1fae5" stroke="#059669" stroke-width="2"/>
    <text x="470" y="176" text-anchor="middle" font-size="12" font-weight="700" fill="#065f46">Outcome Y</text>
    <line x1="168" y1="171" x2="225" y2="171" stroke="#1e293b" stroke-width="2.5"/>
    <line x1="355" y1="171" x2="415" y2="171" stroke="#1e293b" stroke-width="2.5"/>
    <line x1="345" y1="94" x2="305" y2="142" stroke="#dc2626" stroke-width="2" stroke-dasharray="4,3"/>
    <line x1="400" y1="94" x2="455" y2="142" stroke="#dc2626" stroke-width="2" stroke-dasharray="4,3"/>
  </svg>`;
}

function renderOcclusionCardStageHtml(
  meta: AnkiCardExtraMeta,
  revealed: boolean
): string {
  const preset = meta.occlusionPreset || 'iv_causal_dag';
  const rects = meta.occlusionRects || [];
  const targetId = meta.activeMaskId || rects[0]?.id || '';
  const hideAll = meta.hideAllGuessOne !== false;

  const masksHtml = rects
    .map((r) => {
      const isTarget = r.id === targetId;
      if (revealed && isTarget) {
        return `<div style="position:absolute;left:${r.x}%;top:${r.y}%;width:${r.w}%;height:${r.h}%;border:2.5px dashed #059669;background:rgba(16,185,129,0.14);border-radius:6px;display:flex;align-items:flex-end;justify-content:center;padding:2px;box-sizing:border-box;">
          <span style="font-size:10px;font-weight:700;background:#059669;color:#fff;padding:0 5px;border-radius:3px;">✓ ${escapeHtml(r.label)}</span>
        </div>`;
      }
      if (!isTarget && !hideAll) return '';
      const bg = isTarget ? '#ea580c' : '#334155';
      const label = isTarget ? '? GUESS THIS' : 'MASKED';
      return `<div style="position:absolute;left:${r.x}%;top:${r.y}%;width:${r.w}%;height:${r.h}%;background:${bg};color:#fff;border:2px solid #fff;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,0.22);box-sizing:border-box;">
        ${label}
      </div>`;
    })
    .join('');

  return `<div class="fks-occlusion-stage">
    ${buildOcclusionBackdropSvg(preset, meta.occlusionImageDataUrl)}
    ${masksHtml}
  </div>`;
}

// --- Deck Hierarchy Helpers ---

function cardBelongsToDeckFilter(card: SrsCardItem, selectedDeck: string): boolean {
  if (!selectedDeck || selectedDeck === 'ALL') return true;
  const d = card.deck_id || 'Research::Core Claims';
  return d === selectedDeck || d.startsWith(`${selectedDeck}::`);
}

function getAllDeckPaths(anki: AnkiSuiteState): string[] {
  const set = new Set<string>(anki.decks);
  for (const c of anki.cards) {
    if (c.deck_id) set.add(c.deck_id);
  }
  // Ensure parent prefixes exist so Parent::Child renders hierarchically
  for (const path of Array.from(set)) {
    const parts = path.split('::');
    for (let i = 1; i < parts.length; i++) {
      set.add(parts.slice(0, i).join('::'));
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function computeDeckCounts(
  anki: AnkiSuiteState,
  deckPath: string
): { newCnt: number; learnCnt: number; dueCnt: number; total: number } {
  let newCnt = 0;
  let learnCnt = 0;
  let dueCnt = 0;
  let total = 0;
  const now = Date.now();
  const today = todayIsoDate();

  for (const c of anki.cards) {
    if (!cardBelongsToDeckFilter(c, deckPath)) continue;
    total++;
    const meta = anki.cardMeta[c.id];
    if (meta?.suspended) continue;
    if (meta?.buriedUntilDay && meta.buriedUntilDay >= today) continue;

    if ((c.reps ?? 0) === 0 || (c.state ?? 0) === 0) {
      newCnt++;
    } else if ((c.state ?? 0) === 1 || (c.state ?? 0) === 3) {
      if ((c.due_at_ms ?? 0) <= now) learnCnt++;
    } else if ((c.due_at_ms ?? 0) <= now) {
      dueCnt++;
    }
  }
  return { newCnt, learnCnt, dueCnt, total };
}

// --- Analytics SVG Builders (365-Day Heatmap, 30-Day Forecast, Retrievability Curve) ---

function build365ReviewHeatmapHtml(historyByDay: Record<string, number>): string {
  // 53 columns (weeks) x 7 rows (days), ending today
  const cells: string[] = [];
  let totalReviewsYear = 0;
  let longestStreak = 0;
  let running = 0;

  for (let d = 364; d >= 0; d--) {
    const iso = offsetIsoDate(-d);
    const cnt = historyByDay[iso] ?? 0;
    totalReviewsYear += cnt;
    if (cnt > 0) {
      running++;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
    const idx = 364 - d;
    const col = Math.floor(idx / 7);
    const row = idx % 7;
    const fill =
      cnt === 0
        ? 'color-mix(in srgb,var(--q-veryverydark) 10%,var(--q-surface))'
        : cnt < 6
          ? '#86efac'
          : cnt < 14
            ? '#22c55e'
            : '#15803d';
    cells.push(
      `<rect x="${col * 13 + 4}" y="${row * 13 + 4}" width="10" height="10" rx="2" fill="${fill}"><title>${iso}: ${cnt} reviews</title></rect>`
    );
  }

  const currentStreak = computeAnkiStreakDays(historyByDay);

  return `<div style="padding:12px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 22%,transparent);">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
      <strong>🟩 365-Day Review Contribution Heatmap</strong>
      <div style="display:flex;gap:6px;">
        <span class="fks-badge fks-badge-ok">🔥 Active Streak: ${currentStreak}d</span>
        <span class="fks-badge">🏆 Best Streak: ${longestStreak}d</span>
        <span class="fks-badge">${totalReviewsYear.toLocaleString()} reviews / 365d</span>
      </div>
    </div>
    <div style="overflow-x:auto;">
      <svg viewBox="0 0 698 98" style="width:100%;min-width:560px;height:auto;">
        ${cells.join('')}
      </svg>
    </div>
  </div>`;
}

function build30DayDueForecastSvgHtml(anki: AnkiSuiteState): string {
  const buckets = new Array<number>(30).fill(0);
  const nowStartMs = new Date(`${todayIsoDate()}T00:00:00`).getTime();

  for (const c of anki.cards) {
    const meta = anki.cardMeta[c.id];
    if (meta?.suspended) continue;
    const dueMs = c.due_at_ms ?? nowStartMs;
    const dayOffset = Math.max(0, Math.floor((dueMs - nowStartMs) / 86_400_000));
    if (dayOffset < 30) {
      buckets[dayOffset]++;
    }
  }

  const maxCnt = Math.max(4, ...buckets);
  const bars = buckets
    .map((cnt, d) => {
      const h = Math.round((cnt / maxCnt) * 115);
      const x = 34 + d * 21;
      const y = 135 - h;
      const color = d === 0 ? '#ea580c' : 'var(--q-link,#2c4f9e)';
      return `<g>
        <rect x="${x}" y="${y}" width="15" height="${Math.max(2, h)}" rx="3" fill="${color}">
          <title>Day +${d} (${offsetIsoDate(d)}): ${cnt} due card(s)</title>
        </rect>
        ${cnt > 0 ? `<text x="${x + 7.5}" y="${y - 4}" text-anchor="middle" font-size="9" fill="var(--q-text)">${cnt}</text>` : ''}
        ${d % 5 === 0 ? `<text x="${x + 7.5}" y="150" text-anchor="middle" font-size="9" fill="var(--q-muted)">+${d}d</text>` : ''}
      </g>`;
    })
    .join('');

  return `<div style="padding:12px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 22%,transparent);">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <strong>📅 30-Day Due Forecast Bar Chart</strong>
      <span class="fks-badge">Next 30d Total: ${buckets.reduce((a, b) => a + b, 0)} cards</span>
    </div>
    <svg viewBox="0 0 675 162" style="width:100%;height:auto;">
      <line x1="28" y1="135" x2="665" y2="135" stroke="var(--q-muted)" stroke-width="1" />
      ${bars}
    </svg>
  </div>`;
}

function buildRetrievabilityCurveSvgHtml(anki: AnkiSuiteState): string {
  const reviewedStabilities = anki.cards
    .map((c) => c.stability)
    .filter((s) => s > 0.2);
  const avgS =
    reviewedStabilities.length > 0
      ? reviewedStabilities.reduce((a, b) => a + b, 0) / reviewedStabilities.length
      : 6.0;
  const rTarget = anki.desiredRetention;
  const optDay = fsrs6OptimalIntervalDays(avgS, rTarget);

  const pts: string[] = [];
  for (let day = 0; day <= 60; day++) {
    const r = fsrs6Retrievability(day, avgS);
    const x = 42 + (day / 60) * 590;
    const y = 140 - ((r - 0.5) / 0.5) * 120; // maps 0.5..1.0 -> 140..20
    pts.push(`${x.toFixed(1)},${Math.max(18, Math.min(145, y)).toFixed(1)}`);
  }
  const threshY = 140 - ((rTarget - 0.5) / 0.5) * 120;
  const optX = 42 + (Math.min(60, optDay) / 60) * 590;

  return `<div style="padding:12px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 22%,transparent);">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px;">
      <strong>📉 FSRS-6 Power-Law Retrievability Curve R(t, S=${avgS.toFixed(1)}d)</strong>
      <span class="fks-badge fks-badge-ok">Target Retention ${Math.round(rTarget * 100)}% → Optimal Interval ${optDay}d</span>
    </div>
    <svg viewBox="0 0 660 165" style="width:100%;height:auto;">
      <line x1="42" y1="20" x2="42" y2="140" stroke="var(--q-muted)" stroke-width="1" />
      <line x1="42" y1="140" x2="632" y2="140" stroke="var(--q-muted)" stroke-width="1" />
      <text x="36" y="24" text-anchor="end" font-size="9.5" fill="var(--q-muted)">100%</text>
      <text x="36" y="${threshY + 3}" text-anchor="end" font-size="9.5" fill="#dc2626">${Math.round(rTarget * 100)}%</text>
      <text x="36" y="142" text-anchor="end" font-size="9.5" fill="var(--q-muted)">50%</text>
      <line x1="42" y1="${threshY.toFixed(1)}" x2="632" y2="${threshY.toFixed(1)}" stroke="#dc2626" stroke-dasharray="4,4" stroke-width="1.3" />
      <line x1="${optX.toFixed(1)}" y1="20" x2="${optX.toFixed(1)}" y2="140" stroke="#059669" stroke-dasharray="3,3" stroke-width="1.3" />
      <polyline fill="none" stroke="var(--q-link,#2c4f9e)" stroke-width="2.6" points="${pts.join(' ')}" />
      <circle cx="${optX.toFixed(1)}" cy="${threshY.toFixed(1)}" r="4.5" fill="#059669" />
      <text x="42" y="156" font-size="9.5" fill="var(--q-muted)">t = 0d</text>
      <text x="${optX.toFixed(1)}" y="156" text-anchor="middle" font-size="9.5" font-weight="700" fill="#059669">Review @ ${optDay}d</text>
      <text x="632" y="156" text-anchor="end" font-size="9.5" fill="var(--q-muted)">60d</text>
    </svg>
  </div>`;
}

// --- Module-Scoped Interactive State for Anki Study Answer Reveal & Occlusion Creator ---
let studyAnswerRevealedCardId: string | null = null;
let creatorOcclusionPreset: OcclusionDiagramPreset = 'iv_causal_dag';
let creatorCustomImageUrl = '';
let creatorHideAllGuessOne = true;
let creatorOcclusionMasks: OcclusionMaskRect[] = [
  { id: 'cmask-1', x: 8, y: 44, w: 22, h: 20, label: 'Instrument Z' },
  { id: 'cmask-2', x: 40, y: 44, w: 24, h: 20, label: 'Treatment D' },
];

function renderAnkiSubSuite(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  const anki = state.anki;
  const allDecks = getAllDeckPaths(anki);
  const allCounts = computeDeckCounts(anki, 'ALL');
  const leechCards = anki.cards.filter((c) => (c.lapses ?? 0) >= 4);

  // Determine active study queue (either Custom Cram Mode or FSRS Scheduled Due Queue)
  const activeQueue: SrsCardItem[] = anki.cramActive
    ? anki.cramQueueIds
        .map((id) => anki.cards.find((c) => c.id === id))
        .filter((c): c is SrsCardItem => Boolean(c))
    : anki.cards.filter(
        (c) =>
          cardBelongsToDeckFilter(c, anki.selectedDeck) &&
          isCardDueToday(c, anki.cardMeta[c.id])
      );

  const currentStudyCard = activeQueue[0] ?? null;
  if (currentStudyCard && studyAnswerRevealedCardId !== currentStudyCard.id) {
    studyAnswerRevealedCardId = null;
  }
  const isRevealed =
    currentStudyCard !== null && studyAnswerRevealedCardId === currentStudyCard.id;

  const applyRatingToCurrentCard = (rating: FsrsRating) => {
    if (!currentStudyCard) return;
    const existingMeta: AnkiCardExtraMeta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    const today = todayIsoDate();

    // Push Undo Snapshot
    ankiUndoStack.push({
      cardSnapshot: { ...currentStudyCard },
      metaSnapshot: {
        ...existingMeta,
        tags: [...existingMeta.tags],
      },
      dayIso: today,
      prevDayCount: anki.reviewHistoryByDay[today] ?? 0,
    });

    const previews = computeFsrs6PreviewAllRatings(
      currentStudyCard,
      existingMeta,
      anki.desiredRetention
    );
    const chosen = previews[rating];

    currentStudyCard.stability = chosen.nextStability;
    currentStudyCard.difficulty = chosen.nextDifficulty;
    currentStudyCard.reps = (currentStudyCard.reps ?? 0) + 1;
    currentStudyCard.lapses = chosen.nextLapses;
    currentStudyCard.state = chosen.nextState;
    currentStudyCard.due_at_ms = chosen.nextDueMs;

    existingMeta.lastReviewMs = Date.now();
    anki.cardMeta[currentStudyCard.id] = existingMeta;
    anki.reviewHistoryByDay[today] = (anki.reviewHistoryByDay[today] ?? 0) + 1;

    if (anki.cramActive) {
      if (rating === 1) {
        // Re-append missed card to end of cram session
        anki.cramQueueIds = [...anki.cramQueueIds.slice(1), currentStudyCard.id];
      } else {
        anki.cramQueueIds = anki.cramQueueIds.slice(1);
        if (anki.cramQueueIds.length === 0) {
          anki.cramActive = false;
          ctx.onToast('Completed Custom Cram / Exam Session!');
        }
      }
    }

    studyAnswerRevealedCardId = null;
    saveSuiteState(state);
    ctx.onMutateSrsCards?.([...anki.cards]);
    if (chosen.nextLapses >= 4 && rating === 1) {
      ctx.onToast(`🩸 Leech Alert: card reached ${chosen.nextLapses} lapses! Consider rewriting as simpler Cloze.`);
    }
    rerender();
  };

  const undoLastAnkiRating = () => {
    const snap = ankiUndoStack.pop();
    if (!snap) {
      ctx.onToast('Nothing to undo.');
      return;
    }
    const idx = anki.cards.findIndex((c) => c.id === snap.cardSnapshot.id);
    if (idx >= 0) {
      anki.cards[idx] = snap.cardSnapshot;
      anki.cardMeta[snap.cardSnapshot.id] = snap.metaSnapshot;
    }
    anki.reviewHistoryByDay[snap.dayIso] = snap.prevDayCount;
    studyAnswerRevealedCardId = null;
    saveSuiteState(state);
    ctx.onMutateSrsCards?.([...anki.cards]);
    ctx.onToast('Undid last FSRS-6 review rating.');
    rerender();
  };

  // Build Center Sub-View HTML
  let mainSubHtml = '';

  if (anki.subView === 'study') {
    if (!currentStudyCard) {
      mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:24px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;">
        <div class="fks-anki-card-box" style="text-align:center;">
          <h2 style="margin-top:0;">🎉 Deck Caught Up!</h2>
          <p style="color:var(--q-muted);">Zero scheduled cards remain due right now in <b>${escapeHtml(anki.selectedDeck === 'ALL' ? 'All Decks' : anki.selectedDeck)}</b>.</p>
          <div style="display:flex;justify-content:center;gap:8px;margin-top:12px;flex-wrap:wrap;">
            <button class="fks-btn fks-btn-primary" id="ank-empty-start-cram">🔥 Launch Custom Cram / Exam Mode</button>
            <button class="fks-btn" id="ank-empty-go-create">+ Create or Auto-Generate Cards</button>
            ${ankiUndoStack.length > 0 ? `<button class="fks-btn" id="ank-undo-btn">↶ Undo Last Rating (Z)</button>` : ''}
          </div>
        </div>
      </div>`;
    } else {
      const meta: AnkiCardExtraMeta = anki.cardMeta[currentStudyCard.id] ?? {
        tags: [],
        flag: 'none',
        suspended: false,
        buriedUntilDay: null,
        createdAtMs: Date.now(),
      };
      const isLeech = (currentStudyCard.lapses ?? 0) >= 4;
      const previews = computeFsrs6PreviewAllRatings(
        currentStudyCard,
        meta,
        anki.desiredRetention
      );

      // Source PDF link check
      let sourceDocId = meta.docId;
      let sourcePage = meta.docPage;
      if (!sourceDocId && currentStudyCard.source_anchor_id) {
        const [dPart, pPart] = currentStudyCard.source_anchor_id.split('#p=');
        if (dPart) sourceDocId = dPart;
        if (pPart) sourcePage = parseInt(pPart, 10) || undefined;
      }
      const matchedDoc = sourceDocId
        ? ctx.docs.find((d) => d.id === sourceDocId)
        : undefined;

      const flagColors: Record<AnkiFlagColor, string> = {
        none: 'transparent',
        red: '#ef4444',
        orange: '#f97316',
        green: '#10b981',
        blue: '#3b82f6',
      };

      const frontRendered =
        currentStudyCard.card_kind === 'cloze'
          ? renderAnkiClozeMarkdown(currentStudyCard.front, isRevealed, state.obsidian.notes, ctx.docs)
          : renderObsidianMarkdownToHtml(currentStudyCard.front, state.obsidian.notes, ctx.docs, 1);

      const occlusionHtml =
        currentStudyCard.card_kind === 'image_occlusion'
          ? renderOcclusionCardStageHtml(meta, isRevealed)
          : '';

      const backRendered = renderObsidianMarkdownToHtml(
        currentStudyCard.back,
        state.obsidian.notes,
        ctx.docs,
        1
      );

      mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:12px 20px;">
        <div class="fks-anki-card-box" style="${meta.flag !== 'none' ? `border-top:4px solid ${flagColors[meta.flag]};` : ''}">
          <!-- Card Header Metadata & Provenance -->
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid color-mix(in srgb,var(--q-veryverydark) 16%,transparent);">
            <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
              ${anki.cramActive ? `<span class="fks-badge fks-badge-warn">🔥 Cram Mode (${activeQueue.length} left)</span>` : `<span class="fks-badge">${activeQueue.length} due</span>`}
              <span class="fks-badge">${escapeHtml(currentStudyCard.deck_id || 'Research::Core Claims')}</span>
              <span class="fks-badge">${escapeHtml(currentStudyCard.card_kind)}</span>
              ${isLeech ? `<span class="fks-badge fks-badge-danger" title="lapses >= 4">🩸 Leech (${currentStudyCard.lapses} lapses)</span>` : ''}
            </div>
            <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
              ${
                matchedDoc || sourceDocId
                  ? `<button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-open-source-pdf">↗ Open Source PDF${sourcePage ? ` (p. ${sourcePage})` : ''}</button>`
                  : ''
              }
              <select class="fks-select" id="ank-flag-select" style="font-size:11px;padding:2px 5px;" title="Card Flag Color">
                <option value="none" ${meta.flag === 'none' ? 'selected' : ''}>🏳️ No Flag</option>
                <option value="red" ${meta.flag === 'red' ? 'selected' : ''}>🚩 Red Flag</option>
                <option value="orange" ${meta.flag === 'orange' ? 'selected' : ''}>🟧 Orange Flag</option>
                <option value="green" ${meta.flag === 'green' ? 'selected' : ''}>🟩 Green Flag</option>
                <option value="blue" ${meta.flag === 'blue' ? 'selected' : ''}>🟦 Blue Flag</option>
              </select>
              <button class="fks-btn fks-btn-xs" id="ank-bury-btn" title="Bury Until Tomorrow (B)">Bury (B)</button>
              <button class="fks-btn fks-btn-xs" id="ank-suspend-btn" title="Suspend Card (S)">Suspend (S)</button>
              ${ankiUndoStack.length > 0 ? `<button class="fks-btn fks-btn-xs" id="ank-undo-btn" title="Undo Last Rating (Z)">↶ Undo (Z)</button>` : ''}
            </div>
          </div>

          <!-- Front Prompt & Occlusion Canvas -->
          <div style="font-size:15px;line-height:1.6;">
            ${frontRendered}
            ${occlusionHtml}
          </div>

          ${
            !isRevealed
              ? `<div style="margin-top:22px;text-align:center;">
                  <button class="fks-btn fks-btn-primary" id="ank-show-answer" style="padding:9px 28px;font-size:13.5px;">Show Answer (Space)</button>
                </div>`
              : `<div style="margin-top:16px;padding-top:14px;border-top:2px dashed color-mix(in srgb,var(--q-veryverydark) 22%,transparent);">
                  <div style="font-size:14px;line-height:1.6;">${backRendered}</div>
                  <div style="margin-top:10px;font-size:11px;color:var(--q-muted);display:flex;justify-content:space-between;">
                    <span>FSRS-6 State: S = ${(currentStudyCard.stability || 0).toFixed(2)}d · D = ${(currentStudyCard.difficulty || 5).toFixed(2)} · Reps = ${currentStudyCard.reps} · Lapses = ${currentStudyCard.lapses ?? 0}</span>
                    <span>Desired Retention: ${Math.round(anki.desiredRetention * 100)}%</span>
                  </div>
                  <div class="fks-rating-bar">
                    <button class="fks-rate-btn" data-ank-rate="1" style="border-color:#dc2626;">
                      <span style="font-size:11px;color:#dc2626;">${escapeHtml(previews[1].label)}</span>
                      <span>Again (1)</span>
                    </button>
                    <button class="fks-rate-btn" data-ank-rate="2" style="border-color:#d97706;">
                      <span style="font-size:11px;color:#d97706;">${escapeHtml(previews[2].label)}</span>
                      <span>Hard (2)</span>
                    </button>
                    <button class="fks-rate-btn" data-ank-rate="3" style="border-color:#059669;">
                      <span style="font-size:11px;color:#059669;">${escapeHtml(previews[3].label)}</span>
                      <span>Good (3)</span>
                    </button>
                    <button class="fks-rate-btn" data-ank-rate="4" style="border-color:#2563eb;">
                      <span style="font-size:11px;color:#2563eb;">${escapeHtml(previews[4].label)}</span>
                      <span>Easy (4)</span>
                    </button>
                  </div>
                </div>`
          }
        </div>
      </div>`;
    }
  } else if (anki.subView === 'create') {
    const deckOptionsHtml = allDecks
      .map(
        (d) =>
          `<option value="${escapeHtml(d)}" ${d === (anki.selectedDeck === 'ALL' ? 'Research::Core Claims' : anki.selectedDeck) ? 'selected' : ''}>${escapeHtml(d)}</option>`
      )
      .join('');

    mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:14px 18px;display:flex;flex-direction:column;gap:14px;">
      <!-- 1-Click Auto-Generate Deck from Library Paper -->
      <div style="padding:12px 14px;border-radius:8px;background:color-mix(in srgb,var(--q-link) 9%,var(--q-surface));border:1px solid color-mix(in srgb,var(--q-link) 35%,transparent);">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div>
            <strong>⚡ 1-Click Auto-Generate FSRS Deck from Library Paper</strong>
            <div style="font-size:11.5px;color:var(--q-muted);">Extracts anchored Reader highlights, abstract claims &amp; portal equations with live <code>↗ Open Source PDF</code> provenance.</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <select class="fks-select" id="ank-autogen-doc" style="max-width:280px;">
              ${
                ctx.docs.length === 0
                  ? `<option value="">No papers in Library yet</option>`
                  : ctx.docs
                      .map(
                        (d) =>
                          `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 40))}</option>`
                      )
                      .join('')
              }
            </select>
            <button class="fks-btn fks-btn-primary" id="ank-autogen-run">⚡ Generate Cards</button>
          </div>
        </div>
      </div>

      <!-- 4 Card Creators Tabs -->
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="fks-btn ${anki.creatorKind === 'basic' ? 'fks-btn-primary' : ''}" data-ank-creator="basic">1. Basic Card</button>
        <button class="fks-btn ${anki.creatorKind === 'bidirectional' ? 'fks-btn-primary' : ''}" data-ank-creator="bidirectional">2. Bidirectional (Forward + Reverse)</button>
        <button class="fks-btn ${anki.creatorKind === 'cloze' ? 'fks-btn-primary' : ''}" data-ank-creator="cloze">3. Cloze Deletion ({{c1::…}})</button>
        <button class="fks-btn ${anki.creatorKind === 'occlusion' ? 'fks-btn-primary' : ''}" data-ank-creator="occlusion">4. Visual Image / Formula Occlusion</button>
      </div>

      ${
        anki.creatorKind === 'occlusion'
          ? `<div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);display:flex;flex-direction:column;gap:10px;">
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <label>Target Deck: <select class="fks-select" id="ank-occ-deck">${deckOptionsHtml}</select></label>
                <label>Diagram / Formula Canvas:
                  <select class="fks-select" id="ank-occ-preset">
                    <option value="iv_causal_dag" ${creatorOcclusionPreset === 'iv_causal_dag' ? 'selected' : ''}>Instrumental Variables Causal DAG</option>
                    <option value="transformer_attention" ${creatorOcclusionPreset === 'transformer_attention' ? 'selected' : ''}>Transformer Scaled Dot-Product Attention</option>
                    <option value="euler_bellman" ${creatorOcclusionPreset === 'euler_bellman' ? 'selected' : ''}>Bellman &amp; Stochastic Euler Equations</option>
                    <option value="prisma_flow" ${creatorOcclusionPreset === 'prisma_flow' ? 'selected' : ''}>PRISMA Systematic Review Flow</option>
                    <option value="custom_image" ${creatorOcclusionPreset === 'custom_image' ? 'selected' : ''}>Custom Uploaded Image</option>
                  </select>
                </label>
                <button class="fks-btn fks-btn-xs" id="ank-occ-upload">🖼️ Upload Image…</button>
                <label style="display:inline-flex;align-items:center;gap:4px;font-weight:600;">
                  <input type="checkbox" id="ank-occ-hideall" ${creatorHideAllGuessOne ? 'checked' : ''} /> "Hide All, Guess One"
                </label>
              </div>
              <div style="font-size:11.5px;color:var(--q-muted);">
                <b>Drag anywhere on the canvas below</b> to draw new occlusion mask rectangles over formulas or nodes:
              </div>
              <div class="fks-occlusion-stage" id="ank-occ-editor-stage" style="cursor:crosshair;">
                ${buildOcclusionBackdropSvg(creatorOcclusionPreset, creatorCustomImageUrl)}
                ${creatorOcclusionMasks
                  .map(
                    (m, i) => `<div style="position:absolute;left:${m.x}%;top:${m.y}%;width:${m.w}%;height:${m.h}%;background:rgba(234,88,12,0.82);color:#fff;border:2px solid #fff;border-radius:5px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;pointer-events:none;">
                      #${i + 1}: ${escapeHtml(m.label)}
                    </div>`
                  )
                  .join('')}
                <div id="ank-occ-rubberband" style="display:none;position:absolute;border:2px dashed #ea580c;background:rgba(234,88,12,0.28);pointer-events:none;"></div>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                ${creatorOcclusionMasks
                  .map(
                    (m, idx) => `<span class="fks-badge">Mask #${idx + 1}: <input class="fks-input" data-occ-mask-label="${escapeHtml(m.id)}" value="${escapeHtml(m.label)}" style="width:110px;padding:1px 4px;font-size:11px;margin:0 4px;" /> <span data-occ-mask-del="${escapeHtml(m.id)}" style="cursor:pointer;">×</span></span>`
                  )
                  .join('')}
                <button class="fks-btn fks-btn-xs" id="ank-occ-add-box">+ Mask Box</button>
              </div>
              <input class="fks-input" id="ank-occ-prompt" value="Identify the highlighted masked component in the diagram:" placeholder="Prompt / Title" />
              <div style="display:flex;justify-content:flex-end;">
                <button class="fks-btn fks-btn-primary" id="ank-occ-save">Create ${creatorOcclusionMasks.length} Occlusion Card(s)</button>
              </div>
            </div>`
          : `<div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);display:flex;flex-direction:column;gap:10px;">
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                <label>Deck: <select class="fks-select" id="ank-new-deck">${deckOptionsHtml}</select></label>
                <label>Link @Paper:
                  <select class="fks-select" id="ank-new-doc">
                    <option value="">None</option>
                    ${ctx.docs.map((d) => `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 30))}</option>`).join('')}
                  </select>
                </label>
                <label>Page: <input type="number" class="fks-input" id="ank-new-page" value="1" min="1" style="width:58px;" /></label>
                <label>Tags: <input class="fks-input" id="ank-new-tags" placeholder="econometrics, theorem" style="width:140px;" /></label>
              </div>

              ${
                anki.creatorKind === 'cloze'
                  ? `<div style="display:flex;justify-content:space-between;align-items:center;">
                      <span style="font-weight:700;">Cloze Text (select phrase &amp; click Wrap Cloze):</span>
                      <div style="display:flex;gap:5px;">
                        <input class="fks-input" id="ank-cloze-hint" placeholder="Optional hint" style="width:115px;font-size:11px;" />
                        <button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-wrap-cloze-btn">[Wrap Cloze {{c1::…}}]</button>
                      </div>
                    </div>`
                  : `<div style="font-weight:700;">${anki.creatorKind === 'bidirectional' ? 'Concept / Term (Side A — generates A→B and B→A):' : 'Front (Question / Equation Prompt):'}</div>`
              }
              <textarea class="fks-textarea" id="ank-new-front" rows="3" placeholder="${anki.creatorKind === 'cloze' ? 'The Gauss-Markov theorem establishes that OLS is {{c1::BLUE::optimality}} under spherical errors.' : 'Enter prompt with Markdown or $KaTeX$ math…'}"></textarea>

              <div style="font-weight:700;">${anki.creatorKind === 'cloze' ? 'Back Extra / Commentary:' : anki.creatorKind === 'bidirectional' ? 'Definition / Counterpart (Side B):' : 'Back (Answer & Proof):'}</div>
              <textarea class="fks-textarea" id="ank-new-back" rows="3" placeholder="Supporting explanation, citation, or $$display equation$$…"></textarea>

              <div style="display:flex;justify-content:flex-end;">
                <button class="fks-btn fks-btn-primary" id="ank-save-card-btn">
                  ${anki.creatorKind === 'bidirectional' ? '+ Add Forward & Reverse Cards (2)' : '+ Add Card to Deck'}
                </button>
              </div>
            </div>`
      }
    </div>`;
  } else if (anki.subView === 'browse') {
    const bq = anki.browserQuery.trim().toLowerCase();
    const filteredCards = anki.cards.filter((c) => {
      if (!cardBelongsToDeckFilter(c, anki.selectedDeck)) return false;
      const m = anki.cardMeta[c.id];
      if (anki.browserFilter === 'due' && !isCardDueToday(c, m)) return false;
      if (anki.browserFilter === 'new' && (c.reps ?? 0) > 0) return false;
      if (anki.browserFilter === 'leech' && (c.lapses ?? 0) < 4) return false;
      if (anki.browserFilter === 'suspended' && !m?.suspended) return false;
      if (anki.browserFilter === 'flagged' && (!m || m.flag === 'none')) return false;
      if (anki.browserFilter === 'cloze' && c.card_kind !== 'cloze') return false;
      if (anki.browserFilter === 'occlusion' && c.card_kind !== 'image_occlusion') return false;
      if (!bq) return true;
      return (
        c.front.toLowerCase().includes(bq) ||
        c.back.toLowerCase().includes(bq) ||
        (c.deck_id || '').toLowerCase().includes(bq) ||
        (m?.tags || []).some((t) => t.toLowerCase().includes(bq))
      );
    });

    mainSubHtml = `<div style="flex:1;overflow:auto;padding:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <input class="fks-input" id="ank-browse-q" value="${escapeHtml(anki.browserQuery)}" placeholder="Search front, back, #tags…" style="width:210px;" />
          <select class="fks-select" id="ank-browse-filter">
            <option value="all" ${anki.browserFilter === 'all' ? 'selected' : ''}>All Cards (${anki.cards.length})</option>
            <option value="due" ${anki.browserFilter === 'due' ? 'selected' : ''}>Due Today</option>
            <option value="new" ${anki.browserFilter === 'new' ? 'selected' : ''}>New Unseen</option>
            <option value="leech" ${anki.browserFilter === 'leech' ? 'selected' : ''}>🩸 Leeches (lapses ≥ 4) (${leechCards.length})</option>
            <option value="suspended" ${anki.browserFilter === 'suspended' ? 'selected' : ''}>Suspended</option>
            <option value="flagged" ${anki.browserFilter === 'flagged' ? 'selected' : ''}>Flagged</option>
            <option value="cloze" ${anki.browserFilter === 'cloze' ? 'selected' : ''}>Cloze Only</option>
            <option value="occlusion" ${anki.browserFilter === 'occlusion' ? 'selected' : ''}>Occlusion Only</option>
          </select>
        </div>
        <span class="fks-badge">${filteredCards.length} matching cards</span>
      </div>
      <table class="fks-table">
        <thead>
          <tr>
            <th>Deck</th>
            <th>Kind</th>
            <th>Front Prompt</th>
            <th>FSRS (S / D / Lapses)</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${filteredCards
            .map((c) => {
              const m = anki.cardMeta[c.id];
              const leech = (c.lapses ?? 0) >= 4;
              return `<tr>
                <td>${escapeHtml(c.deck_id || 'Research::Core Claims')}</td>
                <td><span class="fks-badge">${escapeHtml(c.card_kind)}</span></td>
                <td style="max-width:300px;">${escapeHtml(c.front.slice(0, 95))}${c.front.length > 95 ? '…' : ''}</td>
                <td>S=${(c.stability || 0).toFixed(1)}d · D=${(c.difficulty || 5).toFixed(1)} · L=${c.lapses ?? 0} ${leech ? '<span class="fks-badge fks-badge-danger">🩸 Leech</span>' : ''}</td>
                <td>${m?.suspended ? '<span class="fks-badge fks-badge-warn">Suspended</span>' : isCardDueToday(c, m) ? '<span class="fks-badge fks-badge-ok">Due</span>' : 'Scheduled'}</td>
                <td style="white-space:nowrap;">
                  ${m?.docId ? `<button class="fks-btn fks-btn-xs" data-fks-open-doc="${escapeHtml(m.docId)}" data-fks-doc-page="${m.docPage ?? 1}">↗ PDF</button>` : ''}
                  <button class="fks-btn fks-btn-xs" data-ank-toggle-susp="${escapeHtml(c.id)}">${m?.suspended ? 'Unsuspend' : 'Suspend'}</button>
                  <button class="fks-btn fks-btn-xs" data-ank-del-card="${escapeHtml(c.id)}">×</button>
                </td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
  } else if (anki.subView === 'stats') {
    mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:14px;">
      ${build365ReviewHeatmapHtml(anki.reviewHistoryByDay)}
      ${build30DayDueForecastSvgHtml(anki)}
      ${buildRetrievabilityCurveSvgHtml(anki)}
    </div>`;
  } else {
    // Export / Import & AnkiConnect (127.0.0.1:8765) Push ('sync')
    mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:14px;">
      <div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);">
        <h3 style="margin-top:0;">📦 Anki Tab-Separated (.txt) &amp; JSON .apkg-Manifest Export / Import</h3>
        <p style="font-size:12px;color:var(--q-muted);">Export decks as standard Anki Desktop tab-separated files or full FSRS-6 + Occlusion <code>.apkg.json</code> manifests.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-primary" id="ank-export-tsv">⬇ Export Anki Tab-Separated (.txt)</button>
          <button class="fks-btn fks-btn-primary" id="ank-export-apkg">⬇ Export .apkg-Manifest (.apkg.json)</button>
          <button class="fks-btn" id="ank-import-tsv">⬆ Import TSV (.txt)</button>
          <button class="fks-btn" id="ank-import-apkg">⬆ Import .apkg-Manifest (.json)</button>
        </div>
      </div>

      <div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);">
        <h3 style="margin-top:0;">🔌 AnkiConnect (127.0.0.1:8765) Live JSON-RPC v6 Push</h3>
        <p style="font-size:12px;color:var(--q-muted);">Pushes cards in the selected deck directly to a local Anki Desktop instance running the AnkiConnect add-on (<code>2055492159</code>).</p>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input class="fks-input" id="ank-connect-url" value="${escapeHtml(anki.ankiConnectUrl)}" style="width:230px;" />
          <button class="fks-btn" id="ank-connect-ping">Ping AnkiConnect</button>
          <button class="fks-btn fks-btn-primary" id="ank-connect-push">🚀 Push "${escapeHtml(anki.selectedDeck === 'ALL' ? 'All Decks' : anki.selectedDeck)}" to Anki</button>
        </div>
        <pre style="margin-top:10px;padding:8px 10px;border-radius:6px;background:color-mix(in srgb,var(--q-veryverydark) 8%,var(--q-surface));font-size:11.5px;white-space:pre-wrap;">${escapeHtml(anki.lastAnkiConnectLog)}</pre>
      </div>
    </div>`;
  }

  // Collect all unique card tags for Cram filter
  const allAnkiTags = Array.from(
    new Set(Object.values(anki.cardMeta).flatMap((m) => m.tags))
  ).sort();

  host.innerHTML = `
    <!-- Left Hierarchical Deck Explorer & FSRS Controls -->
    <aside class="fks-sidebar" style="width:272px;">
      <div class="fks-section-title">
        <span>🗂️ Deck Hierarchy</span>
        <button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-new-subdeck">+ Subdeck</button>
      </div>

      <!-- All Decks Root -->
      <div class="fks-note-item ${anki.selectedDeck === 'ALL' ? 'is-active' : ''}" data-ank-select-deck="ALL">
        <span>📚 All Decks</span>
        <span style="display:inline-flex;gap:4px;font-size:10.5px;font-weight:700;">
          <span style="color:#2563eb;" title="New">${allCounts.newCnt}</span>
          <span style="color:#d97706;" title="Learning">${allCounts.learnCnt}</span>
          <span style="color:#059669;" title="Due">${allCounts.dueCnt}</span>
        </span>
      </div>

      <div style="display:flex;flex-direction:column;gap:2px;">
        ${allDecks
          .map((deckPath) => {
            const depth = deckPath.split('::').length - 1;
            const shortName = deckPath.split('::').pop() || deckPath;
            const c = computeDeckCounts(anki, deckPath);
            return `<div class="fks-note-item ${anki.selectedDeck === deckPath ? 'is-active' : ''}" data-ank-select-deck="${escapeHtml(deckPath)}" style="padding-left:${8 + depth * 14}px;">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${depth > 0 ? '↳ ' : '📁 '}${escapeHtml(shortName)}</span>
              <span style="display:inline-flex;gap:4px;font-size:10.5px;font-weight:700;">
                <span style="color:#2563eb;">${c.newCnt}</span>
                <span style="color:#d97706;">${c.learnCnt}</span>
                <span style="color:#059669;">${c.dueCnt}</span>
              </span>
            </div>`;
          })
          .join('')}
      </div>

      <!-- Desired Retention Slider (75% .. 97%) -->
      <div style="margin-top:6px;padding:8px;border-radius:6px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);">
        <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:700;">
          <span>🎯 Desired Retention</span>
          <span style="color:var(--q-link);">${Math.round(anki.desiredRetention * 100)}%</span>
        </div>
        <input type="range" id="ank-retention-slider" min="75" max="97" step="1" value="${Math.round(anki.desiredRetention * 100)}" style="width:100%;margin-top:4px;cursor:pointer;" />
        <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--q-muted);">
          <span>75% (Fewer reps)</span>
          <span>90% Default</span>
          <span>97% (Exam)</span>
        </div>
      </div>

      <!-- Custom Cram / Filtered Exam Mode -->
      <div style="padding:8px;border-radius:6px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);display:flex;flex-direction:column;gap:5px;">
        <div class="fks-section-title"><span>🔥 Custom Cram / Exam Mode</span></div>
        <select class="fks-select" id="ank-cram-tag" style="font-size:11px;">
          <option value="">Any Tag</option>
          ${allAnkiTags.map((t) => `<option value="${escapeHtml(t)}" ${t === anki.cramTag ? 'selected' : ''}>#${escapeHtml(t)}</option>`).join('')}
        </select>
        <label style="font-size:11.5px;display:flex;align-items:center;gap:5px;cursor:pointer;">
          <input type="checkbox" id="ank-cram-leeches" ${anki.cramLeechesOnly ? 'checked' : ''} /> Leeches Only (${leechCards.length})
        </label>
        ${
          anki.cramActive
            ? `<button class="fks-btn fks-btn-xs" id="ank-stop-cram">⏹ Exit Cram Session</button>`
            : `<button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-start-cram">▶ Start Cram Regardless of Due</button>`
        }
      </div>
    </aside>

    <!-- Main Anki Workspace -->
    <section class="fks-main">
      <div class="fks-subbar">
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-xs ${anki.subView === 'study' ? 'fks-btn-primary' : ''}" data-ank-view="study">🧠 FSRS-6 Study (${activeQueue.length})</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'create' ? 'fks-btn-primary' : ''}" data-ank-view="create">✚ Create &amp; Occlusion (4)</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'browse' ? 'fks-btn-primary' : ''}" data-ank-view="browse">🔎 Browser &amp; Leeches</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'stats' ? 'fks-btn-primary' : ''}" data-ank-view="stats">📈 Heatmap &amp; Forecast</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'sync' ? 'fks-btn-primary' : ''}" data-ank-view="sync">🔌 Export &amp; AnkiConnect</button>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <span class="fks-badge fks-badge-ok">🔥 Streak: ${computeAnkiStreakDays(anki.reviewHistoryByDay)}d</span>
          ${leechCards.length > 0 ? `<span class="fks-badge fks-badge-danger">🩸 ${leechCards.length} Leech${leechCards.length > 1 ? 'es' : ''}</span>` : ''}
        </div>
      </div>
      ${mainSubHtml}
    </section>
  `;

  // --- Wire Anki Studio Event Handlers & Keyboard Shortcuts ---

  if (cleanupWindowKeydown) {
    cleanupWindowKeydown();
    cleanupWindowKeydown = null;
  }

  if (anki.subView === 'study') {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (!host.isConnected || state.activeSubSuite !== 'anki' || anki.subView !== 'study') return;
      const activeTag = (document.activeElement?.tagName || '').toUpperCase();
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) return;

      if ((ev.key === ' ' || ev.key === 'Enter') && currentStudyCard && !isRevealed) {
        ev.preventDefault();
        studyAnswerRevealedCardId = currentStudyCard.id;
        rerender();
      } else if (isRevealed && ['1', '2', '3', '4'].includes(ev.key)) {
        ev.preventDefault();
        applyRatingToCurrentCard(parseInt(ev.key, 10) as FsrsRating);
      } else if (ev.key.toLowerCase() === 'z' && ankiUndoStack.length > 0) {
        ev.preventDefault();
        undoLastAnkiRating();
      } else if (ev.key.toLowerCase() === 'b' && currentStudyCard) {
        ev.preventDefault();
        host.querySelector<HTMLButtonElement>('#ank-bury-btn')?.click();
      } else if (ev.key.toLowerCase() === 's' && currentStudyCard) {
        ev.preventDefault();
        host.querySelector<HTMLButtonElement>('#ank-suspend-btn')?.click();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    cleanupWindowKeydown = () => window.removeEventListener('keydown', onKeyDown);
  }

  // Deck Tree & Sub-Views
  host.querySelectorAll<HTMLElement>('[data-ank-select-deck]').forEach((el) => {
    el.addEventListener('click', () => {
      anki.selectedDeck = el.dataset.ankSelectDeck || 'ALL';
      studyAnswerRevealedCardId = null;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector('#ank-new-subdeck')?.addEventListener('click', () => {
    const path = window.prompt(
      'Enter Deck or Hierarchical Subdeck Name (use Parent::Child):',
      'Research::Causal Inference::IV'
    );
    if (path?.trim()) {
      const clean = path.trim();
      if (!anki.decks.includes(clean)) anki.decks.push(clean);
      anki.selectedDeck = clean;
      saveSuiteState(state);
      ctx.onToast(`Created deck "${clean}"`);
      rerender();
    }
  });

  host.querySelectorAll<HTMLElement>('[data-ank-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      anki.subView = btn.dataset.ankView as AnkiSubView;
      saveSuiteState(state);
      rerender();
    });
  });

  // Desired Retention Slider
  const retSlider = host.querySelector<HTMLInputElement>('#ank-retention-slider');
  retSlider?.addEventListener('change', () => {
    anki.desiredRetention = Math.max(0.75, Math.min(0.97, parseInt(retSlider.value, 10) / 100));
    saveSuiteState(state);
    rerender();
  });

  // Cram / Filtered Exam Mode
  const launchCramSession = () => {
    const tagSel = host.querySelector<HTMLSelectElement>('#ank-cram-tag')?.value ?? anki.cramTag;
    const leechOnly =
      host.querySelector<HTMLInputElement>('#ank-cram-leeches')?.checked ?? anki.cramLeechesOnly;
    anki.cramTag = tagSel;
    anki.cramLeechesOnly = leechOnly;

    const matching = anki.cards.filter((c) => {
      if (!cardBelongsToDeckFilter(c, anki.selectedDeck)) return false;
      const m = anki.cardMeta[c.id];
      if (leechOnly && (c.lapses ?? 0) < 4) return false;
      if (tagSel && !(m?.tags || []).includes(tagSel)) return false;
      return true;
    });

    if (matching.length === 0) {
      ctx.onToast('No cards match those Cram filters.');
      return;
    }
    anki.cramQueueIds = matching.map((c) => c.id);
    anki.cramActive = true;
    anki.subView = 'study';
    studyAnswerRevealedCardId = null;
    saveSuiteState(state);
    ctx.onToast(`Started Custom Cram Session with ${matching.length} card(s)!`);
    rerender();
  };

  host.querySelector('#ank-start-cram')?.addEventListener('click', launchCramSession);
  host.querySelector('#ank-empty-start-cram')?.addEventListener('click', launchCramSession);
  host.querySelector('#ank-stop-cram')?.addEventListener('click', () => {
    anki.cramActive = false;
    anki.cramQueueIds = [];
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#ank-empty-go-create')?.addEventListener('click', () => {
    anki.subView = 'create';
    saveSuiteState(state);
    rerender();
  });

  // Study Session Buttons
  host.querySelector('#ank-show-answer')?.addEventListener('click', () => {
    if (currentStudyCard) {
      studyAnswerRevealedCardId = currentStudyCard.id;
      rerender();
    }
  });

  host.querySelectorAll<HTMLElement>('[data-ank-rate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const r = parseInt(btn.dataset.ankRate || '3', 10) as FsrsRating;
      applyRatingToCurrentCard(r);
    });
  });

  host.querySelector('#ank-undo-btn')?.addEventListener('click', undoLastAnkiRating);

  host.querySelector('#ank-bury-btn')?.addEventListener('click', () => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    meta.buriedUntilDay = todayIsoDate();
    anki.cardMeta[currentStudyCard.id] = meta;
    if (anki.cramActive) {
      anki.cramQueueIds = anki.cramQueueIds.filter((id) => id !== currentStudyCard.id);
    }
    studyAnswerRevealedCardId = null;
    saveSuiteState(state);
    ctx.onToast('Buried card until tomorrow.');
    rerender();
  });

  host.querySelector('#ank-suspend-btn')?.addEventListener('click', () => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    meta.suspended = true;
    anki.cardMeta[currentStudyCard.id] = meta;
    if (anki.cramActive) {
      anki.cramQueueIds = anki.cramQueueIds.filter((id) => id !== currentStudyCard.id);
    }
    studyAnswerRevealedCardId = null;
    saveSuiteState(state);
    ctx.onToast('Suspended card (can be unsuspended in Browser).');
    rerender();
  });

  host.querySelector<HTMLSelectElement>('#ank-flag-select')?.addEventListener('change', (ev) => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    meta.flag = (ev.target as HTMLSelectElement).value as AnkiFlagColor;
    anki.cardMeta[currentStudyCard.id] = meta;
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#ank-open-source-pdf')?.addEventListener('click', () => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id];
    let docId = meta?.docId;
    let page = meta?.docPage;
    if (!docId && currentStudyCard.source_anchor_id) {
      const [dPart, pPart] = currentStudyCard.source_anchor_id.split('#p=');
      docId = dPart;
      page = pPart ? parseInt(pPart, 10) : undefined;
    }
    if (docId) ctx.onOpenDoc(docId, page);
  });

  // --- Card Creators & Auto-Generator ---
  host.querySelectorAll<HTMLElement>('[data-ank-creator]').forEach((btn) => {
    btn.addEventListener('click', () => {
      anki.creatorKind = btn.dataset.ankCreator as AnkiCreatorKind;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelector('#ank-autogen-run')?.addEventListener('click', () => {
    const docId = host.querySelector<HTMLSelectElement>('#ank-autogen-doc')?.value || '';
    const doc = ctx.docs.find((d) => d.id === docId);
    if (!doc) {
      ctx.onToast('Select a library paper first.');
      return;
    }
    const highlights = ctx.getDocHighlights ? ctx.getDocHighlights(doc.id) : [];
    const generated = autoGenerateAnkiDeckFromDocHighlights(doc, highlights);
    ctx.onToast(
      `Auto-generated ${generated.length} new FSRS-6 card(s) from @${doc.citekey || doc.id.slice(0, 8)}!`
    );
  });

  // Wrap Cloze Button
  host.querySelector('#ank-wrap-cloze-btn')?.addEventListener('click', () => {
    const frontTa = host.querySelector<HTMLTextAreaElement>('#ank-new-front');
    const hintInp = host.querySelector<HTMLInputElement>('#ank-cloze-hint');
    if (!frontTa) return;
    const start = frontTa.selectionStart;
    const end = frontTa.selectionEnd;
    const selected = frontTa.value.slice(start, end) || 'answer';
    const existingNums = Array.from(frontTa.value.matchAll(/\{\{c(\d+)::/g)).map((m) =>
      parseInt(m[1], 10)
    );
    const nextIdx = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
    const hint = (hintInp?.value || '').trim();
    const wrapped = `{{c${nextIdx}::${selected}${hint ? `::${hint}` : ''}}}`;
    frontTa.value = frontTa.value.slice(0, start) + wrapped + frontTa.value.slice(end);
    frontTa.focus();
  });

  host.querySelector('#ank-save-card-btn')?.addEventListener('click', () => {
    const deck = host.querySelector<HTMLSelectElement>('#ank-new-deck')?.value || 'Research::Core Claims';
    const docId = host.querySelector<HTMLSelectElement>('#ank-new-doc')?.value || '';
    const docPage = parseInt(host.querySelector<HTMLInputElement>('#ank-new-page')?.value || '1', 10) || 1;
    const tags = (host.querySelector<HTMLInputElement>('#ank-new-tags')?.value || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const front = (host.querySelector<HTMLTextAreaElement>('#ank-new-front')?.value || '').trim();
    const back = (host.querySelector<HTMLTextAreaElement>('#ank-new-back')?.value || '').trim();

    if (!front) {
      ctx.onToast('Card Front cannot be empty.');
      return;
    }

    const now = Date.now();
    const anchor = docId ? `${docId}#p=${docPage}` : null;
    const kind: SrsCardItem['card_kind'] =
      anki.creatorKind === 'cloze'
        ? 'cloze'
        : front.includes('$') || back.includes('$')
          ? 'math_formula'
          : 'basic';

    const c1Id = uid('srs');
    anki.cards.unshift({
      id: c1Id,
      deck_id: deck,
      source_anchor_id: anchor,
      card_kind: kind,
      source_label: docId ? `Paper p.${docPage}` : 'Manual Studio',
      front: anki.creatorKind === 'cloze' ? clozeifySentence(front) : front,
      back: back || '—',
      stability: 0,
      difficulty: 5.0,
      reps: 0,
      lapses: 0,
      state: 0,
      due_at_ms: now,
    });
    anki.cardMeta[c1Id] = {
      tags,
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      docId: docId || undefined,
      docPage: docId ? docPage : undefined,
      createdAtMs: now,
    };

    if (anki.creatorKind === 'bidirectional' && back) {
      const c2Id = uid('srs-rev');
      anki.cards.unshift({
        id: c2Id,
        deck_id: deck,
        source_anchor_id: anchor,
        card_kind: kind,
        source_label: 'Bidirectional Reverse',
        front: back,
        back: front,
        stability: 0,
        difficulty: 5.0,
        reps: 0,
        lapses: 0,
        state: 0,
        due_at_ms: now,
      });
      anki.cardMeta[c2Id] = {
        tags: [...tags, 'reverse'],
        flag: 'none',
        suspended: false,
        buriedUntilDay: null,
        docId: docId || undefined,
        docPage: docId ? docPage : undefined,
        createdAtMs: now,
      };
      ctx.onToast('Created both Forward and Reverse cards!');
    } else {
      ctx.onToast('Added card to FSRS-6 deck!');
    }

    saveSuiteState(state);
    ctx.onMutateSrsCards?.([...anki.cards]);
    rerender();
  });

  // Visual Image / Formula Occlusion Creator Interactive Drawing
  if (anki.subView === 'create' && anki.creatorKind === 'occlusion') {
    host.querySelector<HTMLSelectElement>('#ank-occ-preset')?.addEventListener('change', (ev) => {
      creatorOcclusionPreset = (ev.target as HTMLSelectElement).value as OcclusionDiagramPreset;
      rerender();
    });

    host.querySelector<HTMLInputElement>('#ank-occ-hideall')?.addEventListener('change', (ev) => {
      creatorHideAllGuessOne = (ev.target as HTMLInputElement).checked;
    });

    host.querySelector('#ank-occ-upload')?.addEventListener('click', () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'image/*';
      inp.addEventListener('change', () => {
        const file = inp.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          creatorCustomImageUrl = String(reader.result || '');
          creatorOcclusionPreset = 'custom_image';
          rerender();
        };
        reader.readAsDataURL(file);
      });
      inp.click();
    });

    host.querySelector('#ank-occ-add-box')?.addEventListener('click', () => {
      creatorOcclusionMasks.push({
        id: uid('cmask'),
        x: 15 + (creatorOcclusionMasks.length * 12) % 55,
        y: 25 + (creatorOcclusionMasks.length * 10) % 45,
        w: 22,
        h: 18,
        label: `Region ${creatorOcclusionMasks.length + 1}`,
      });
      rerender();
    });

    host.querySelectorAll<HTMLInputElement>('[data-occ-mask-label]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const mask = creatorOcclusionMasks.find((m) => m.id === inp.dataset.occMaskLabel);
        if (mask) mask.label = inp.value;
      });
    });

    host.querySelectorAll<HTMLElement>('[data-occ-mask-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        creatorOcclusionMasks = creatorOcclusionMasks.filter(
          (m) => m.id !== btn.dataset.occMaskDel
        );
        rerender();
      });
    });

    // Rubber-band rectangle drawing on #ank-occ-editor-stage
    const occStage = host.querySelector<HTMLElement>('#ank-occ-editor-stage');
    const rubber = host.querySelector<HTMLElement>('#ank-occ-rubberband');
    let drawStart: { xPct: number; yPct: number } | null = null;

    occStage?.addEventListener('mousedown', (ev) => {
      const rect = occStage.getBoundingClientRect();
      drawStart = {
        xPct: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100,
        yPct: ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100,
      };
      if (rubber) {
        rubber.style.display = 'block';
        rubber.style.left = `${drawStart.xPct}%`;
        rubber.style.top = `${drawStart.yPct}%`;
        rubber.style.width = '1%';
        rubber.style.height = '1%';
      }
    });

    occStage?.addEventListener('mousemove', (ev) => {
      if (!drawStart || !occStage || !rubber) return;
      const rect = occStage.getBoundingClientRect();
      const curX = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100));
      const curY = Math.max(0, Math.min(100, ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100));
      const x = Math.min(drawStart.xPct, curX);
      const y = Math.min(drawStart.yPct, curY);
      const w = Math.abs(curX - drawStart.xPct);
      const h = Math.abs(curY - drawStart.yPct);
      rubber.style.left = `${x}%`;
      rubber.style.top = `${y}%`;
      rubber.style.width = `${w}%`;
      rubber.style.height = `${h}%`;
    });

    const finishOccDraw = (ev: MouseEvent) => {
      if (!drawStart || !occStage) return;
      const rect = occStage.getBoundingClientRect();
      const curX = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100));
      const curY = Math.max(0, Math.min(100, ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100));
      const x = Math.round(Math.min(drawStart.xPct, curX));
      const y = Math.round(Math.min(drawStart.yPct, curY));
      const w = Math.round(Math.abs(curX - drawStart.xPct));
      const h = Math.round(Math.abs(curY - drawStart.yPct));
      drawStart = null;
      if (rubber) rubber.style.display = 'none';
      if (w >= 4 && h >= 4) {
        creatorOcclusionMasks.push({
          id: uid('cmask'),
          x,
          y,
          w,
          h,
          label: `Concept ${creatorOcclusionMasks.length + 1}`,
        });
        rerender();
      }
    };
    occStage?.addEventListener('mouseup', finishOccDraw);

    host.querySelector('#ank-occ-save')?.addEventListener('click', () => {
      if (creatorOcclusionMasks.length === 0) {
        ctx.onToast('Draw at least 1 mask rectangle on the diagram.');
        return;
      }
      const deck = host.querySelector<HTMLSelectElement>('#ank-occ-deck')?.value || 'Research::Definitions & Equations';
      const promptText =
        host.querySelector<HTMLInputElement>('#ank-occ-prompt')?.value ||
        'Identify the highlighted masked node:';
      const now = Date.now();
      const rectsCopy = creatorOcclusionMasks.map((m) => ({ ...m }));

      // Generate 1 card per mask ("Hide All, Guess One" or "Hide One, Guess One")
      for (const mask of rectsCopy) {
        const cid = uid('srs-occ');
        anki.cards.unshift({
          id: cid,
          deck_id: deck,
          source_anchor_id: null,
          card_kind: 'image_occlusion',
          source_label: 'Visual Occlusion',
          front: promptText,
          back: `**Answer**: ${mask.label}`,
          stability: 0,
          difficulty: 5.2,
          reps: 0,
          lapses: 0,
          state: 0,
          due_at_ms: now,
          occlusion_labels: rectsCopy.map((r) => r.label),
        });
        anki.cardMeta[cid] = {
          tags: ['image-occlusion', creatorOcclusionPreset],
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          occlusionPreset: creatorOcclusionPreset,
          occlusionImageDataUrl:
            creatorOcclusionPreset === 'custom_image' ? creatorCustomImageUrl : undefined,
          occlusionRects: rectsCopy,
          activeMaskId: mask.id,
          hideAllGuessOne: creatorHideAllGuessOne,
          createdAtMs: now,
        };
      }

      saveSuiteState(state);
      ctx.onMutateSrsCards?.([...anki.cards]);
      ctx.onToast(`Generated ${rectsCopy.length} Visual Occlusion card(s)!`);
      anki.subView = 'study';
      rerender();
    });
  }

  // Browser Controls
  const bqInput = host.querySelector<HTMLInputElement>('#ank-browse-q');
  bqInput?.addEventListener('input', () => {
    anki.browserQuery = bqInput.value;
    saveSuiteState(state);
    const pos = bqInput.selectionStart ?? bqInput.value.length;
    rerender();
    const next = host.querySelector<HTMLInputElement>('#ank-browse-q');
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  host.querySelector<HTMLSelectElement>('#ank-browse-filter')?.addEventListener('change', (ev) => {
    anki.browserFilter = (ev.target as HTMLSelectElement).value as AnkiSuiteState['browserFilter'];
    saveSuiteState(state);
    rerender();
  });

  host.querySelectorAll<HTMLElement>('[data-ank-toggle-susp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.ankToggleSusp || '';
      const meta = anki.cardMeta[id] ?? {
        tags: [],
        flag: 'none',
        suspended: false,
        buriedUntilDay: null,
        createdAtMs: Date.now(),
      };
      meta.suspended = !meta.suspended;
      anki.cardMeta[id] = meta;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-ank-del-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.ankDelCard || '';
      anki.cards = anki.cards.filter((c) => c.id !== id);
      delete anki.cardMeta[id];
      saveSuiteState(state);
      ctx.onMutateSrsCards?.([...anki.cards]);
      rerender();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-fks-open-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const docId = btn.dataset.fksOpenDoc;
      const p = btn.dataset.fksDocPage ? parseInt(btn.dataset.fksDocPage, 10) : undefined;
      if (docId) ctx.onOpenDoc(docId, p);
    });
  });

  // --- Export / Import & AnkiConnect Push ---
  host.querySelector('#ank-export-tsv')?.addEventListener('click', () => {
    const cardsToExport = anki.cards.filter((c) => cardBelongsToDeckFilter(c, anki.selectedDeck));
    const lines = [
      '#separator:tab',
      '#html:false',
      '#deck column:1',
      '#tags column:4',
      ...cardsToExport.map((c) => {
        const tags = (anki.cardMeta[c.id]?.tags || []).join(' ');
        const clean = (s: string) => s.replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
        return `${clean(c.deck_id || 'Research::Core Claims')}\t${clean(c.front)}\t${clean(c.back)}\t${clean(tags)}`;
      }),
    ];
    triggerTextDownload(`folio-anki-deck-${todayIsoDate()}.txt`, lines.join('\n'));
    ctx.onToast(`Exported ${cardsToExport.length} cards as Anki Tab-Separated .txt`);
  });

  host.querySelector('#ank-export-apkg')?.addEventListener('click', () => {
    const manifest = {
      format: 'folio-apkg-manifest-v1',
      exportedAt: new Date().toISOString(),
      desiredRetention: anki.desiredRetention,
      decks: anki.decks,
      cards: anki.cards,
      cardMeta: anki.cardMeta,
      reviewHistoryByDay: anki.reviewHistoryByDay,
    };
    triggerTextDownload(
      `folio-anki-package-${todayIsoDate()}.apkg.json`,
      JSON.stringify(manifest, null, 2),
      'application/json'
    );
    ctx.onToast('Exported JSON .apkg-manifest package.');
  });

  host.querySelector('#ank-import-tsv')?.addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.txt,.tsv';
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return;
      const lines = (await file.text()).split(/\r?\n/);
      let added = 0;
      const now = Date.now();
      for (const line of lines) {
        if (!line.trim() || line.startsWith('#')) continue;
        const cols = line.split('\t');
        if (cols.length < 2) continue;
        const hasDeckCol = cols.length >= 3;
        const deck = hasDeckCol ? cols[0].trim() : 'Research::Core Claims';
        const front = (hasDeckCol ? cols[1] : cols[0]).replace(/<br>/gi, '\n').trim();
        const back = (hasDeckCol ? cols[2] : cols[1]).replace(/<br>/gi, '\n').trim();
        const tags = (cols[3] || '').split(/\s+/).filter(Boolean);
        if (!anki.decks.includes(deck)) anki.decks.push(deck);
        const cid = uid('srs-imp');
        anki.cards.unshift({
          id: cid,
          deck_id: deck,
          source_anchor_id: null,
          card_kind: front.includes('{{c') ? 'cloze' : 'basic',
          source_label: file.name,
          front,
          back,
          stability: 0,
          difficulty: 5.0,
          reps: 0,
          lapses: 0,
          state: 0,
          due_at_ms: now,
        });
        anki.cardMeta[cid] = {
          tags,
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          createdAtMs: now,
        };
        added++;
      }
      saveSuiteState(state);
      ctx.onMutateSrsCards?.([...anki.cards]);
      ctx.onToast(`Imported ${added} TSV cards!`);
      rerender();
    });
    inp.click();
  });

  host.querySelector('#ank-import-apkg')?.addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json';
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text()) as {
          decks?: string[];
          cards?: SrsCardItem[];
          cardMeta?: Record<string, AnkiCardExtraMeta>;
        };
        if (Array.isArray(parsed.decks)) {
          for (const d of parsed.decks) {
            if (!anki.decks.includes(d)) anki.decks.push(d);
          }
        }
        let added = 0;
        if (Array.isArray(parsed.cards)) {
          const existingIds = new Set(anki.cards.map((c) => c.id));
          for (const c of parsed.cards) {
            if (!existingIds.has(c.id)) {
              anki.cards.push(c);
              added++;
            }
          }
        }
        if (parsed.cardMeta) {
          Object.assign(anki.cardMeta, parsed.cardMeta);
        }
        saveSuiteState(state);
        ctx.onMutateSrsCards?.([...anki.cards]);
        ctx.onToast(`Imported ${added} card(s) from .apkg-manifest!`);
        rerender();
      } catch {
        ctx.onToast('Invalid .apkg.json manifest file.');
      }
    });
    inp.click();
  });

  // AnkiConnect (127.0.0.1:8765) JSON-RPC v6
  const urlInp = host.querySelector<HTMLInputElement>('#ank-connect-url');
  urlInp?.addEventListener('change', () => {
    anki.ankiConnectUrl = urlInp.value.trim() || 'http://127.0.0.1:8765';
    saveSuiteState(state);
  });

  host.querySelector('#ank-connect-ping')?.addEventListener('click', async () => {
    const endpoint = anki.ankiConnectUrl || 'http://127.0.0.1:8765';
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'version', version: 6 }),
      });
      const data = (await resp.json()) as { result?: number; error?: string | null };
      anki.lastAnkiConnectLog = `Connected to AnkiConnect at ${endpoint} — API version ${data.result ?? 6}`;
      ctx.onToast(anki.lastAnkiConnectLog);
    } catch (err) {
      anki.lastAnkiConnectLog = `AnkiConnect unreachable at ${endpoint} (${err instanceof Error ? err.message : 'offline'}). Ensure Anki Desktop + add-on 2055492159 is running.`;
      ctx.onToast('AnkiConnect offline (start Anki Desktop on 127.0.0.1:8765).');
    }
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#ank-connect-push')?.addEventListener('click', async () => {
    const endpoint = anki.ankiConnectUrl || 'http://127.0.0.1:8765';
    const subset = anki.cards.filter((c) => cardBelongsToDeckFilter(c, anki.selectedDeck));
    const uniqueDecks = Array.from(
      new Set(subset.map((c) => c.deck_id || 'Research::Core Claims'))
    );
    const notesPayload = subset.map((c) => ({
      deckName: c.deck_id || 'Research::Core Claims',
      modelName: c.card_kind === 'cloze' ? 'Cloze' : 'Basic',
      fields:
        c.card_kind === 'cloze'
          ? { Text: c.front, 'Back Extra': c.back }
          : { Front: c.front, Back: c.back },
      tags: anki.cardMeta[c.id]?.tags || ['folio-studio'],
      options: { allowDuplicate: false },
    }));

    try {
      for (const dk of uniqueDecks) {
        await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'createDeck', version: 6, params: { deck: dk } }),
        });
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'addNotes', version: 6, params: { notes: notesPayload } }),
      });
      const json = (await res.json()) as { result?: (number | null)[]; error?: string | null };
      const createdCnt = (json.result || []).filter((x) => x !== null).length;
      anki.lastAnkiConnectLog = `Pushed ${notesPayload.length} card(s) across ${uniqueDecks.length} deck(s) → ${createdCnt} newly added in Anki Desktop.`;
      ctx.onToast(`Pushed ${createdCnt} new note(s) to AnkiConnect!`);
    } catch {
      anki.lastAnkiConnectLog = `Prepared ${notesPayload.length} JSON-RPC v6 note payload(s) for ${endpoint}, but local Anki Desktop is currently closed. Export as TSV/.apkg.json or launch Anki.`;
      ctx.onToast('Anki Desktop not running on 127.0.0.1:8765 — logged RPC payload.');
    }
    saveSuiteState(state);
    rerender();
  });
}

// ============================================================================
// 9. TOP-LEVEL SUITE SHELL & INTERACTIVE 108-FEATURE CATALOG MODAL
// ============================================================================

function openFeatureCatalogModal(): void {
  const backdrop = document.createElement('div');
  backdrop.className = 'fks-modal-backdrop';
  const categories = Array.from(
    new Set(KNOWLEDGE_SUITE_FEATURE_CATALOG.map((f) => f.category))
  );

  const renderCatalogList = (filterCat: string, query: string): string => {
    const q = query.trim().toLowerCase();
    const items = KNOWLEDGE_SUITE_FEATURE_CATALOG.filter((f) => {
      if (filterCat !== 'ALL' && f.category !== filterCat) return false;
      if (!q) return true;
      return f.title.toLowerCase().includes(q) || f.id.toLowerCase().includes(q);
    });
    return items
      .map(
        (f) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 8px;border-bottom:1px solid color-mix(in srgb,var(--q-veryverydark) 12%,transparent);font-size:12px;">
          <span><code>${escapeHtml(f.id)}</code> — ${escapeHtml(f.title)}</span>
          <span class="fks-badge">${escapeHtml(f.category)}</span>
        </div>`
      )
      .join('');
  };

  backdrop.innerHTML = `<div class="fks-modal">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <h3 style="margin:0;">✨ Knowledge &amp; Productivity Suites — ${KNOWLEDGE_SUITE_FEATURE_CATALOG.length} Live Features</h3>
      <button class="fks-btn fks-btn-xs" id="fks-cat-close">Close ×</button>
    </div>
    <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;">
      <input class="fks-input" id="fks-cat-search" placeholder="Filter ${KNOWLEDGE_SUITE_FEATURE_CATALOG.length} features…" style="flex:1;" />
      <select class="fks-select" id="fks-cat-select">
        <option value="ALL">All Categories (${KNOWLEDGE_SUITE_FEATURE_CATALOG.length})</option>
        ${categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
      </select>
    </div>
    <div id="fks-cat-list" style="max-height:56vh;overflow-y:auto;border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);border-radius:6px;">
      ${renderCatalogList('ALL', '')}
    </div>
  </div>`;
  document.body.appendChild(backdrop);

  const listEl = backdrop.querySelector<HTMLElement>('#fks-cat-list');
  const searchInp = backdrop.querySelector<HTMLInputElement>('#fks-cat-search');
  const catSel = backdrop.querySelector<HTMLSelectElement>('#fks-cat-select');
  const refresh = () => {
    if (listEl) {
      listEl.innerHTML = renderCatalogList(catSel?.value || 'ALL', searchInp?.value || '');
    }
  };
  searchInp?.addEventListener('input', refresh);
  catSel?.addEventListener('change', refresh);
  backdrop.querySelector('#fks-cat-close')?.addEventListener('click', () => backdrop.remove());
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) backdrop.remove();
  });
}

export function renderKnowledgeProductivitySuiteTab(
  container: HTMLElement,
  ctx: KnowledgeSuiteCtx,
  initialSubSuite?: KnowledgeSubSuite
): void {
  ensureKnowledgeSuiteStyles();
  const state = loadSuiteState();
  activeMount = { container, ctx };

  // Apply initialSubSuite when explicitly passed on fresh navigation
  if (initialSubSuite && container.dataset.fksLastInitSuite !== initialSubSuite) {
    state.activeSubSuite = initialSubSuite;
    container.dataset.fksLastInitSuite = initialSubSuite;
    saveSuiteState(state);
  }

  // Merge any external bridge ctx.srsCards into state.anki.cards idempotently
  if (Array.isArray(ctx.srsCards) && ctx.srsCards.length > 0) {
    const knownIds = new Set(state.anki.cards.map((c) => c.id));
    let mergedAny = false;
    for (const extCard of ctx.srsCards) {
      if (!knownIds.has(extCard.id)) {
        state.anki.cards.push({ ...extCard });
        if (extCard.deck_id && !state.anki.decks.includes(extCard.deck_id)) {
          state.anki.decks.push(extCard.deck_id);
        }
        state.anki.cardMeta[extCard.id] = {
          tags: ['bridge-sync'],
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          createdAtMs: Date.now(),
        };
        knownIds.add(extCard.id);
        mergedAny = true;
      }
    }
    if (mergedAny) saveSuiteState(state);
  }

  const rerender = () => {
    renderKnowledgeProductivitySuiteTab(container, ctx);
  };

  const metrics = getKnowledgeSuiteSummaryMetrics();

  container.innerHTML = `
    <div class="fks-root">
      <!-- Unified Cross-Suite Header & Quick Capture Bar -->
      <header class="fks-topbar">
        <div class="fks-suite-tabs">
          <button class="fks-suite-tab ${state.activeSubSuite === 'obsidian' ? 'is-active' : ''}" data-fks-suite="obsidian">
            <span>🔮 Obsidian Vault &amp; Dataview</span>
            <span class="fks-badge">${metrics.noteCount} notes · ${metrics.wikiLinkCount} links</span>
          </button>
          <button class="fks-suite-tab ${state.activeSubSuite === 'notion' ? 'is-active' : ''}" data-fks-suite="notion">
            <span>🗂️ Notion / AFFiNE Databases</span>
            <span class="fks-badge">${state.notion.databases.length} DBs · ${metrics.dbRowCount} rows</span>
          </button>
          <button class="fks-suite-tab ${state.activeSubSuite === 'anki' ? 'is-active' : ''}" data-fks-suite="anki">
            <span>🧠 Anki &amp; FSRS-6 Studio</span>
            <span class="fks-badge ${metrics.dueAnkiCount > 0 ? 'fks-badge-warn' : 'fks-badge-ok'}">${metrics.dueAnkiCount} due · 🔥${metrics.streakDays}d</span>
          </button>
        </div>

        <div class="fks-quickbar">
          <input class="fks-input" id="fks-quick-input" placeholder="Quick capture thought, task, or Front :: Back…" style="width:210px;" />
          <select class="fks-select" id="fks-quick-kind">
            <option value="fleeting_note">→ Fleeting Note</option>
            <option value="kanban_task">→ Kanban Task</option>
            <option value="anki_card">→ Anki Card</option>
          </select>
          <button class="fks-btn fks-btn-primary" id="fks-quick-submit">Capture ⏎</button>
          <button class="fks-btn fks-btn-xs" id="fks-open-catalog" title="Inspect All Implemented Suite Features">✨ ${KNOWLEDGE_SUITE_FEATURE_CATALOG.length} Features</button>
          <button class="fks-btn fks-btn-xs" id="fks-backup-export" title="Export Complete Vault + DBs + FSRS Snapshot">⬇ Backup</button>
          <button class="fks-btn fks-btn-xs" id="fks-backup-restore" title="Restore Complete Vault + DBs + FSRS Snapshot">⬆ Restore</button>
        </div>
      </header>

      <!-- Active Sub-Suite Body -->
      <div class="fks-body" id="fks-subsuite-host"></div>
    </div>
  `;

  // Wire Topbar Suite Tabs & Quick Capture
  container.querySelectorAll<HTMLElement>('[data-fks-suite]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const nextSuite = tab.dataset.fksSuite as KnowledgeSubSuite;
      state.activeSubSuite = nextSuite;
      saveSuiteState(state);
      rerender();
    });
  });

  const submitQuickCapture = () => {
    const qInp = container.querySelector<HTMLInputElement>('#fks-quick-input');
    const qKind = container.querySelector<HTMLSelectElement>('#fks-quick-kind');
    if (!qInp || !qInp.value.trim()) return;
    const kind = (qKind?.value || 'fleeting_note') as 'fleeting_note' | 'kanban_task' | 'anki_card';
    appendQuickCaptureToVault(qInp.value, kind);
    ctx.onToast(
      kind === 'fleeting_note'
        ? 'Captured into 00 Inbox / Fleeting!'
        : kind === 'kanban_task'
          ? 'Added task into active Relational Database!'
          : 'Created FSRS-6 flashcard in Research::Core Claims!'
    );
  };

  container.querySelector('#fks-quick-submit')?.addEventListener('click', submitQuickCapture);
  container.querySelector<HTMLInputElement>('#fks-quick-input')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      submitQuickCapture();
    }
  });

  container.querySelector('#fks-open-catalog')?.addEventListener('click', openFeatureCatalogModal);

  container.querySelector('#fks-backup-export')?.addEventListener('click', () => {
    triggerTextDownload(
      `folio-knowledge-suites-backup-${todayIsoDate()}.json`,
      JSON.stringify(state, null, 2),
      'application/json'
    );
    ctx.onToast('Exported complete Knowledge Suites JSON backup.');
  });

  container.querySelector('#fks-backup-restore')?.addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json';
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text()) as Partial<PersistedKnowledgeSuitesState>;
        if (parsed.obsidian && parsed.notion && parsed.anki) {
          cachedSuiteState = null;
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, ...parsed, version: 1 }));
          const restored = loadSuiteState();
          ctx.onMutateSrsCards?.([...restored.anki.cards]);
          ctx.onToast('Restored complete Knowledge Suites snapshot!');
          rerender();
        } else {
          ctx.onToast('Invalid Knowledge Suites backup JSON.');
        }
      } catch {
        ctx.onToast('Failed to parse backup JSON.');
      }
    });
    inp.click();
  });

  // Mount Active Sub-Suite
  const subHost = container.querySelector<HTMLElement>('#fks-subsuite-host');
  if (!subHost) return;

  if (state.activeSubSuite === 'obsidian') {
    renderObsidianSubSuite(subHost, state, ctx, rerender);
  } else if (state.activeSubSuite === 'notion') {
    renderNotionSubSuite(subHost, state, ctx, rerender);
  } else {
    renderAnkiSubSuite(subHost, state, ctx, rerender);
  }
}
