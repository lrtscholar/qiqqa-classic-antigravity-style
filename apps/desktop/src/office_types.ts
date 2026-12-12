// Data types for the Academic Office & Stats Lab (stored under folio_office_stats_lab_v1).
import type { DocRecord, WordBlockDto } from './bridge';

export type OfficeStatsSubSuite = 'writer' | 'calc' | 'slides' | 'prisma_stats';

export interface AcademicOfficeStatsCtx {
  libraryId: string;
  libraryTitle: string;
  isCurrent: () => boolean;
  docs: DocRecord[];
  onOpenDoc: (docId: string, page?: number) => void;
  onExportToMainWord?: (blocks: WordBlockDto[]) => void;
  onToast: (msg: string) => void;
  /** The Synthesis Matrix as saved (meta-analysis imports effect sizes typed into it). */
  /** Effect-size fields from Review → Extraction, one entry per included study (same shape as matrix papers). */
  getExtractionEffects?: () => { docId: string; label: string; year: number | null; cells: { column: string; text: string }[] }[];
  /** Per-paper extra fields (volume, pages, …) for CSL rendering. */
  getExtra?: (d: DocRecord) => import('./qiqqa_doc_extra').DocExtraUserMeta | null;
  getSynthesisMatrix?: () => {
    columns: { id: string; label: string }[];
    cells: Record<string, Record<string, { value: string }>>;
    includedDocIds: string[];
  };
  /** Reader highlights of one paper (the Gioia coding matrix links codes to them). */
  getDocHighlights?: (docId: string) => { id: string; page: number; text: string; tags: string[]; comment: string; semanticLabel: string }[];
  /** Title/abstract screening counts and exclusion reasons (PRISMA flow sync). */
  getScreeningSummary?: () => ScreeningSummary | null;
}

export interface ScreeningSummary {
  /** Every record in the screening pool, decided or not. */
  records: number;
  included: number;
  excluded: number;
  maybe: number;
  unscreened: number;
  /** Exclusion reasons with counts, for excluded records that have one. */
  reasons: { reason: string; count: number }[];
  /** True when the records are made-up practice records rather than library papers. */
  practice: boolean;
  /** Full-text stage counts, when any record has been assessed in full text. */
  fullText?: FullTextTally;
  /** Two-reviewer agreement on include/exclude votes (Cohen's 2×2: a both include, b R1 include R2 exclude, c R1 exclude R2 include, d both exclude). */
  dual?: { a: number; b: number; c: number; d: number };
}

export interface FullTextTally {
  /** Records sought for full text (included at title/abstract). */
  sought: number;
  notRetrieved: number;
  assessed: number;
  included: number;
  excluded: number;
  /** Full-text exclusion reasons with counts. */
  reasons: { reason: string; count: number }[];
  /** Included records still waiting for a full-text decision. */
  pending: number;
}
// ============================================================================
// Complete State Interfaces & Persistent Storage (folio_office_stats_lab_v1)
// ============================================================================

export type WriterTemplateId = 'abdc_amj' | 'apa7' | 'aer' | 'ieee' | 'nature' | 'misq' | 'phd_chapter';
export type CitationStyleId = 'apa7' | 'amj' | 'chicago' | 'harvard' | 'ieee' | 'nature' | 'biblatex';
export type WriterModeTab = 'manuscript' | 'rr_letter' | 'preview';

export interface TrackedChangeItem {
  id: string;
  kind: 'insert' | 'delete';
  text: string;
  beforeContext: string;
  author: string;
  createdAt: string;
  status: 'pending' | 'accepted' | 'rejected';
  /**
   * True for keystroke-level changes recorded while typing. A live insertion is already in the
   * text; a live deletion has already been removed from it, and `beforeContext`/`afterContext`
   * hold the same-line text on either side so Reject can put it back and exports can place it.
   */
  live?: boolean;
  afterContext?: string;
  /** Exact range start in the current manuscript, including manually marked selections. */
  offset?: number;
  /** Another edit crossed this range. Review it instead of guessing a new location. */
  unplaced?: boolean;
  /** A deliberate headings-only insert is independent of the comparison snapshot. */
  sectionHeadings?: boolean;
  /** Offsets refer to the stored deletion, before it was removed. */
  removedBindings?: import('./writing_ranges').CitationBinding[];
  removedCaptures?: import('./writing_ranges').TextRange[];
}

export interface MarginCommentReply {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface MarginCommentThread {
  id: string;
  anchorQuote: string;
  /** Absolute UTF-16 position in the manuscript. Legacy threads lack one. */
  offset?: number;
  unplaced?: boolean;
  author: string;
  comment: string;
  createdAt: string;
  resolved: boolean;
  replies: MarginCommentReply[];
}

export interface ReviewerResponseRow {
  id: string;
  reviewer: 'Editor' | 'Reviewer #1' | 'Reviewer #2' | 'Reviewer #3';
  code: string;
  priority: 'Critical' | 'Major' | 'Minor';
  comment: string;
  response: string;
  revisedExcerpt: string;
  manuscriptLocation: string;
  status: 'Addressed' | 'Partial' | 'Pending';
}

export interface WriterState {
  mode: WriterModeTab;
  templateId: WriterTemplateId;
  citationStyle: CitationStyleId;
  /** Installed CSL style for the Word (.docx) export (desktop); unset = the citation style above. */
  docxCslStyle?: string;
  title: string;
  subtitle: string;
  authors: string;
  affiliation: string;
  abstractText: string;
  bindings?: import('./writing_ranges').CitationBinding[];
  abstractBindings?: import('./writing_ranges').CitationBinding[];
  baselineBindings?: import('./writing_ranges').CitationBinding[];
  abstractCaptured?: import('./writing_ranges').TextRange[];
  keywords: string;
  targetWords: number;
  bodyMarkdown: string;
  captured?: import('./writing_ranges').TextRange[];
  baselineCaptured?: import('./writing_ranges').TextRange[];
  baselineSnapshot: string;
  trackChangesEnabled: boolean;
  currentAuthor: string;
  trackedChanges: TrackedChangeItem[];
  marginComments: MarginCommentThread[];
  katexDraft: string;
  selectedPhraseCategory: number;
  rrManuscriptId: string;
  rrJournalName: string;
  rrEditorName: string;
  rrRound: string;
  rrIntroNote: string;
  rrRows: ReviewerResponseRow[];
}

export type ColorScaleId = 'none' | 'viridis' | 'coolwarm' | 'gyr';
export type CalcChartKind = 'scatter_ols' | 'grouped_bar' | 'line_trend' | 'histogram' | 'boxplot';

export interface CalcState {
  sheetName: string;
  rowCount: number;
  colCount: number;
  cells: Record<string, string>; // key "R:C" (1-indexed) -> raw string or =FORMULA
  selectedRow: number;
  selectedCol: number;
  colorScale: ColorScaleId;
  colorScaleCol: number; // 0 = all numeric cols, >0 = specific col
  pivotGroupCol: number;
  pivotValueCol: number;
  chartKind: CalcChartKind;
  chartXCol: number;
  chartYCol: number;
  chartGroupCol: number;
  histBins: number;
  chartTitle: string;
}

export type SlideDeckPresetId = 'conf_12' | 'jmp_seminar' | 'thesis_defense' | 'poster_3col';
export type SlideLayoutId = 'title' | 'bullets' | 'two_col' | 'equation' | 'figure' | 'references';
export type SlideThemeId = 'looseleaf_paper' | 'oxford_navy' | 'eth_minimal' | 'midnight_keynote';

export interface SlideItem {
  id: string;
  layout: SlideLayoutId;
  title: string;
  subtitle: string;
  bullets: string[];
  rightColTitle: string;
  rightColBullets: string[];
  equationTex: string;
  equationCaption: string;
  figureSvg: string;
  figureCaption: string;
  speakerNotes: string;
  targetSec: number;
  recordedSec: number;
}

export interface PosterData {
  title: string;
  authors: string;
  institution: string;
  conference: string;
  doiOrUrl: string;
  col1Intro: string;
  col1Theory: string;
  col2Method: string;
  col2EquationTex: string;
  col2Identification: string;
  col3Results: string;
  col3Takeaways: string;
  embeddedSvg: string;
}

export interface SlidesState {
  presetId: SlideDeckPresetId;
  viewMode: 'deck' | 'poster';
  themeId: SlideThemeId;
  activeSlideIndex: number;
  slides: SlideItem[];
  poster: PosterData;
}

export type PrismaSubTab = 'prisma_flow' | 'screening_rob2' | 'meta_analysis' | 'statcheck_power';
export type ProtocolFrameworkId = 'PICO' | 'SPIDER' | 'CIMO';
export type RoBJudgment = 'Low' | 'SomeConcerns' | 'High';

/** ROBINS-I judgements; NI = no information. */
export type RobinsIJudgment = 'NI' | 'Low' | 'Moderate' | 'Serious' | 'Critical';

export interface RobinsIRow {
  id: string;
  study: string;
  domains: {
    confounding: RobinsIJudgment;
    selection: RobinsIJudgment;
    classification: RobinsIJudgment;
    deviations: RobinsIJudgment;
    missing: RobinsIJudgment;
    measurement: RobinsIJudgment;
    reporting: RobinsIJudgment;
  };
  /** A more severe overall judgement than the worst domain, set by hand; null follows the domains. */
  overallOverride: RobinsIJudgment | null;
}

export interface PrismaExclusionReason {
  reason: string;
  count: number;
}

export interface PrismaCounts {
  dbCount: number;
  regCount: number;
  /** Records identified via other methods (websites, organisations, citation searching): PRISMA 2020 right-hand column. */
  otherSourceCount: number;
  /** Other-methods reports not retrieved / excluded after full-text assessment. Optional for older saved states. */
  otherNotRetrieved?: number;
  otherExcluded?: number;
  dupRemoved: number;
  autoRemoved: number;
  otherPreRemoved: number;
  screenExcluded: number;
  notRetrieved: number;
  exclusionReasons: PrismaExclusionReason[];
  studiesIncluded: number;
  reportsIncluded: number;
}

export interface RoB2StudyRow {
  id: string;
  study: string;
  d1Randomization: RoBJudgment;
  d2Deviations: RoBJudgment;
  d3MissingData: RoBJudgment;
  d4Measurement: RoBJudgment;
  d5Reporting: RoBJudgment;
  overall: RoBJudgment;
}

export type MetaModel = 'random_dl' | 'random_reml' | 'fixed_iv';

export interface MetaStudyRow {
  id: string;
  studyLabel: string;
  /** Publication year; 0 when unknown (shown as "n.d."). */
  year: number;
  subgroup: string;
  included: boolean;
  /** direct = yi and SE typed in; raw_means = two-group means → Hedges' g; binary_2x2 = events/totals → log odds ratio. */
  inputMode: 'direct' | 'raw_means' | 'binary_2x2';
  yi: number;
  sei: number;
  m1: number;
  sd1: number;
  n1: number;
  m2: number;
  sd2: number;
  n2: number;
  /** Events in the treatment and control arms (binary_2x2 rows; n1 and n2 are the arm totals). */
  e1?: number;
  e2?: number;
  /** Study-level moderator for meta-regression (for example mean age or latitude); unset when unknown. */
  moderator?: number;
  /** Where the numbers came from (for rows imported from the Synthesis Matrix). */
  source?: string;
}

export interface AxialCodeRow {
  id: string;
  firstOrderConcept: string;
  secondOrderTheme: string;
  aggregateDimension: string;
  caseHits: number[]; // counts across 5 cases/sources
  /** Reader highlights coded to this first-order concept (quotes kept so exports work offline). */
  evidence?: GioiaEvidence[];
}

export interface GioiaEvidence {
  docId: string;
  highlightId: string;
  citekey: string;
  page: number;
  quote: string;
}

export interface PrismaStatsState {
  subTab: PrismaSubTab;
  prisma: PrismaCounts;
  protocolFramework: ProtocolFrameworkId;
  protocolTitle: string;
  protocolRegId: string;
  protocolFields: Record<string, string>;
  kappaA: number; // R1 Inc, R2 Inc
  kappaB: number; // R1 Inc, R2 Exc
  kappaC: number; // R1 Exc, R2 Inc
  kappaD: number; // R1 Exc, R2 Exc
  rob2Rows: RoB2StudyRow[];
  /** ROBINS-I rows for non-randomised studies (absent in older saved states). */
  robinsRows?: RobinsIRow[];
  /** random_dl = DerSimonian–Laird τ², random_reml = restricted maximum-likelihood τ², fixed_iv = fixed effect. */
  metaModel: MetaModel;
  /** Confidence interval for the random-effects mean: z (Wald) or Knapp–Hartung t. */
  metaCi?: 'z' | 'hk';
  /** Name of the meta-regression moderator column. */
  metaModeratorLabel?: string;
  metaMeasureLabel: string;
  metaNullValue: number;
  metaStudies: MetaStudyRow[];
  grimN: number;
  grimItems: number;
  grimMean: string;
  grimBatchText: string;
  statCheckInput: string;
  powerTestKind: 'ttest2' | 'correl' | 'mult_reg';
  powerEffect: number;
  powerAlpha: number;
  powerTarget: number;
  powerPredictors: number;
  convSourceKind: 'd' | 'g' | 'r' | 'r2' | 'or' | 'logor';
  convSourceVal: number;
  convSampleN: number;
  axialCaseNames: string[];
  axialRows: AxialCodeRow[];
}

export interface OfficeStatsPersistedState {
  /** Absent only on legacy data and unsaved templates. */
  libraryId?: string;
  version: number;
  activeSubSuite: OfficeStatsSubSuite;
  writer: WriterState;
  calc: CalcState;
  slides: SlidesState;
  prismaStats: PrismaStatsState;
  /**
   * True while the tools hold the shipped sample content. Only the user clears it (or restoring
   * the samples sets it again); editing the text does not, so exports stay marked as samples.
   */
  sampleContent: boolean;
}
