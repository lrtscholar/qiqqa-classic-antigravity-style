import { localYmdHm } from './date_local';
import { getBibDetails } from './bib_details';
// ============================================================================
// Academic Office Pro & PRISMA / Meta-Analysis / Econometrics Lab
// Self-contained scholarly workbench integrating:
//   1. LibreOffice-Class Academic Writer Pro (7 Journal Templates, Track Changes,
//      Margin Comment Threads, 8-Category Phrasebank, 7 Citation Styles, KaTeX
//      Equation Palette, Readability/Passive/Hedging Diagnostics, R&R Letter
//      Builder, .fodt / .doc / .tex / .typ / .md exports)
//   2. Calc Statistical & Empirical Sheet (12+ Live Formulas, CSV/TSV/.fods I/O,
//      Viridis/Cool-Warm/GYR Conditional Color Scales, Pivot Grouping, 5-Mode
//      Publication SVG/PNG Chart Studio with OLS Regression & 95% CI Band)
//   3. Impress Academic Slide Deck & 3-Column Research Poster Studio (4 Deck
//      Generators, 6 Slide Layouts, KaTeX & Chart Embeds, @citekey Auto-Bib,
//      Speaker Notes, Live Presenter Rehearsal Pace Timer, HTML5 & Handout Export)
//   4. PRISMA 2020, DerSimonian-Laird Meta-Analysis & StatCheck Lab (Official
//      PRISMA 2020 SVG Flowchart, PICO/SPIDER/CIMO Protocol, Dual-Reviewer
//      Cohen's Kappa & PABAK, Cochrane RoB 2 Traffic-Light SVG, Forest &
//      Contour-Enhanced Funnel Plots, Egger's Test, Leave-One-Out Sensitivity,
//      GRIM, Exact Lanczos Incomplete-Beta/Gamma StatCheck Auditor, A-Priori
//      Power Curve SVG, Universal Effect-Size Converter, Axial Coding Matrix)
// ============================================================================

import { niceTicks, tickDecimals } from './chart_ticks';
import { formatInTextAuthors, formatReferenceAuthors, inferBibType, parseAuthors, toSentenceCase, type PersonName } from './citation_format';
import { countWords as countWordsShared } from './submission_desk_core';
import type { DocRecord } from './bridge';
import katex from 'katex';
import { OFFICE_STATS_FEATURE_CATALOG } from './suite_catalogs';

// ============================================================================
// 1. Required Public Exports & 96-Feature Catalog
// ============================================================================

export type OfficeStatsSubSuite = 'writer' | 'calc' | 'slides' | 'prisma_stats';

export interface AcademicOfficeStatsCtx {
  docs: DocRecord[];
  onOpenDoc: (docId: string, page?: number) => void;
  onExportToMainWord?: (blocks: { heading?: string; body: string }[]) => void;
  onToast: (msg: string) => void;
}

export { OFFICE_STATS_FEATURE_CATALOG };

// ============================================================================
// 2. Complete State Interfaces & Persistent Storage (folio_office_stats_lab_v1)
// ============================================================================

type WriterTemplateId = 'abdc_amj' | 'apa7' | 'aer' | 'ieee' | 'nature' | 'misq' | 'phd_chapter';
type CitationStyleId = 'apa7' | 'amj' | 'chicago' | 'harvard' | 'ieee' | 'nature' | 'biblatex';
type WriterModeTab = 'manuscript' | 'rr_letter' | 'preview';

interface TrackedChangeItem {
  id: string;
  kind: 'insert' | 'delete';
  text: string;
  beforeContext: string;
  author: string;
  createdAt: string;
  status: 'pending' | 'accepted' | 'rejected';
}

interface MarginCommentReply {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

interface MarginCommentThread {
  id: string;
  anchorQuote: string;
  author: string;
  comment: string;
  createdAt: string;
  resolved: boolean;
  replies: MarginCommentReply[];
}

interface ReviewerResponseRow {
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

interface WriterState {
  mode: WriterModeTab;
  templateId: WriterTemplateId;
  citationStyle: CitationStyleId;
  title: string;
  subtitle: string;
  authors: string;
  affiliation: string;
  abstractText: string;
  keywords: string;
  targetWords: number;
  bodyMarkdown: string;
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

type ColorScaleId = 'none' | 'viridis' | 'coolwarm' | 'gyr';
type CalcChartKind = 'scatter_ols' | 'grouped_bar' | 'line_trend' | 'histogram' | 'boxplot';

interface CalcState {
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

type SlideDeckPresetId = 'conf_12' | 'jmp_seminar' | 'thesis_defense' | 'poster_3col';
type SlideLayoutId = 'title' | 'bullets' | 'two_col' | 'equation' | 'figure' | 'references';
type SlideThemeId = 'looseleaf_paper' | 'oxford_navy' | 'eth_minimal' | 'midnight_keynote';

interface SlideItem {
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

interface PosterData {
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

interface SlidesState {
  presetId: SlideDeckPresetId;
  viewMode: 'deck' | 'poster';
  themeId: SlideThemeId;
  activeSlideIndex: number;
  slides: SlideItem[];
  poster: PosterData;
}

type PrismaSubTab = 'prisma_flow' | 'screening_rob2' | 'meta_analysis' | 'statcheck_power';
type ProtocolFrameworkId = 'PICO' | 'SPIDER' | 'CIMO';
type RoBJudgment = 'Low' | 'SomeConcerns' | 'High';

interface PrismaExclusionReason {
  reason: string;
  count: number;
}

interface PrismaCounts {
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

interface RoB2StudyRow {
  id: string;
  study: string;
  d1Randomization: RoBJudgment;
  d2Deviations: RoBJudgment;
  d3MissingData: RoBJudgment;
  d4Measurement: RoBJudgment;
  d5Reporting: RoBJudgment;
  overall: RoBJudgment;
}

interface MetaStudyRow {
  id: string;
  studyLabel: string;
  year: number;
  subgroup: string;
  included: boolean;
  inputMode: 'direct' | 'raw_means';
  yi: number;
  sei: number;
  m1: number;
  sd1: number;
  n1: number;
  m2: number;
  sd2: number;
  n2: number;
}

interface AxialCodeRow {
  id: string;
  firstOrderConcept: string;
  secondOrderTheme: string;
  aggregateDimension: string;
  caseHits: number[]; // counts across 5 cases/sources
}

interface PrismaStatsState {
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
  metaModel: 'random_dl' | 'fixed_iv';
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

interface OfficeStatsPersistedState {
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

const STORAGE_KEY = 'folio_office_stats_lab_v1';

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(s: string): string {
  return escapeHtml(s).replace(/'/g, '&apos;');
}

// ============================================================================
// 3. Default Scholarly Seed Factories
// ============================================================================

export function createDefaultCalcCells(): Record<string, string> {
  const headers = ['Sector', 'Firm_Code', 'RD_Intensity', 'Log_Patents', 'ROA_Pct', 'Firm_Age', 'CashFlow_M', 'Policy_Treat'];
  const rows: (string | number)[][] = [
    ['Semiconductors', 'SMC-01', 14.2, 4.35, 16.8, 18, 42.5, 1],
    ['Semiconductors', 'SMC-02', 16.8, 4.72, 18.4, 22, 55.0, 1],
    ['Biotech', 'BIO-01', 21.5, 5.10, 12.1, 11, -18.0, 1],
    ['Biotech', 'BIO-02', 19.1, 4.88, 14.6, 14, 28.4, 1],
    ['CleanTech', 'CLN-01', 11.4, 3.62, 11.9, 9, 19.2, 1],
    ['CleanTech', 'CLN-02', 9.8, 3.31, 10.4, 12, 24.8, 0],
    ['EnterpriseSaaS', 'SAS-01', 15.6, 4.18, 19.2, 8, 61.0, 1],
    ['EnterpriseSaaS', 'SAS-02', 12.9, 3.89, 17.5, 10, 49.5, 0],
    ['IndustrialAI', 'IAI-01', 8.4, 2.95, 9.8, 27, 31.0, 0],
    ['IndustrialAI', 'IAI-02', 7.2, 2.74, 8.9, 31, 27.6, 0],
    ['CleanTech', 'CLN-03', 13.3, 3.98, 13.7, 15, 36.4, 1],
    ['Semiconductors', 'SMC-03', 18.0, 4.91, 20.1, 25, 68.2, 1],
  ];
  const cells: Record<string, string> = {};
  headers.forEach((h, idx) => {
    cells[`1:${idx + 1}`] = h;
  });
  rows.forEach((r, rIdx) => {
    r.forEach((val, cIdx) => {
      cells[`${rIdx + 2}:${cIdx + 1}`] = String(val);
    });
  });
  // Live formula summary block (rows 14-18). Every row label states exactly what its cells compute.
  const cols = ['C', 'D', 'E', 'F', 'G', 'H'];
  cells['14:1'] = 'Mean';
  cells['19:1'] = 'N (data rows)';
  cells['19:2'] = '=COUNT(C2:C13)';
  cells['15:1'] = 'SD';
  cells['16:1'] = 'Median';
  cols.forEach((c, i) => {
    cells[`14:${i + 3}`] = `=AVERAGE(${c}2:${c}13)`;
    cells[`15:${i + 3}`] = `=STDEV(${c}2:${c}13)`;
    cells[`16:${i + 3}`] = `=MEDIAN(${c}2:${c}13)`;
  });
  cells['17:1'] = 'Regression: Log_Patents on RD';
  cells['17:2'] = 'C: r · D: slope · E: intercept · F: R²';
  cells['17:3'] = '=CORREL(C2:C13, D2:D13)';
  cells['17:4'] = '=SLOPE(D2:D13, C2:C13)';
  cells['17:5'] = '=INTERCEPT(D2:D13, C2:C13)';
  cells['17:6'] = '=RSQ(C2:C13, D2:D13)';
  cells['18:1'] = 'Tests & finance';
  cells['18:2'] = 'Welch t-test p, two-tailed (RD rows 2-6 vs 9-11)';
  cells['18:3'] = '=T.TEST(C2:C6, C9:C11, 2, 3)';
  cells['18:4'] = 'NPV @8% of CashFlow';
  cells['18:5'] = '=NPV(0.08, G2:G13)';
  cells['18:6'] = 'Treated firms';
  cells['18:7'] = '=SUM(H2:H13)';
  return cells;
}

function createSlideBlueprint(preset: SlideDeckPresetId, docs: DocRecord[]): SlideItem[] {
  // Sample slides carry fictional results, so they cite no papers from the user's library.
  void docs;

  if (preset === 'jmp_seminar') {
    return [
      {
        id: uid('sl'), layout: 'title',
        title: 'Algorithmic Knowledge Synthesis & Scientific Productivity',
        subtitle: 'Job Market Paper Seminar — Quasi-Experimental Evidence from 14,200 Research Labs',
        bullets: ['Sample Author A • Sample Department', '60-Minute Seminar • Questions welcome on clarification throughout'],
        rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
        speakerNotes: 'Thank the seminar organizer and state the central causal question within the first 60 seconds.', targetSec: 90, recordedSec: 0,
      },
      {
        id: uid('sl'), layout: 'bullets',
        title: '1. Motivation & Central Research Question',
        subtitle: 'Why knowledge synthesis bottlenecks slow cumulative science',
        bullets: [
          `Scientific output doubles every 9 years, creating severe screening overload.`,
          'How does structured evidence synthesis affect downstream citation quality and replication fidelity?',
          'Preview of main finding: +0.34 SD increase in novel cross-disciplinary recombinations (p < 0.001).',
        ],
        rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
        speakerNotes: 'Emphasize economic magnitude of the +0.34 SD gain before diving into institutional details.', targetSec: 180, recordedSec: 0,
      },
      {
        id: uid('sl'), layout: 'equation',
        title: '2. Staggered Difference-in-Differences Identification',
        subtitle: 'Event-study dynamic specification across institutional cohorts',
        bullets: [], rightColTitle: '', rightColBullets: [],
        equationTex: 'Y_{it} = \\alpha_i + \\lambda_{gt} + \\sum_{k = -5, k \\neq -1}^{6} \\delta_k \\cdot \\mathbb{1}[t - E_i = k] + \\mathbf{X}^\\prime_{it}\\boldsymbol{\\beta} + \\varepsilon_{it}',
        equationCaption: 'Standard errors two-way clustered at university (i) and field-year (gt) levels; pre-trend joint F-test p = 0.74.',
        figureSvg: '', figureCaption: '',
        speakerNotes: 'Point to k < 0 flat pre-trends and explain why staggered rollout stems from IT procurement cycles.', targetSec: 210, recordedSec: 0,
      },
      {
        id: uid('sl'), layout: 'two_col',
        title: '3. Mechanism: Search Breadth vs. Verification Depth',
        subtitle: 'Decomposing the productivity effect',
        bullets: ['Search Breadth Channel (+41%)', `Cross-field citation diversity rises sharply`, 'Strongest among early-career PIs'],
        rightColTitle: 'Verification Rigor Channel (+59%)',
        rightColBullets: [`StatCheck reporting errors drop by 48%`, 'Pre-registered protocol adherence rises 29 pp', 'Zero dilution in top-decile journal hit rate'],
        equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
        speakerNotes: 'Contrast pure speed gains with verification rigor—the latter drives long-run impact.', targetSec: 180, recordedSec: 0,
      },
      {
        id: uid('sl'), layout: 'references',
        title: 'Selected Seminar References',
        subtitle: 'Auto-compiled from deck @citekey mentions',
        bullets: [], rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
        speakerNotes: 'Leave backup slides ready for Callaway-Sant’Anna estimator questions.', targetSec: 60, recordedSec: 0,
      },
    ];
  }

  if (preset === 'thesis_defense') {
    return [
      {
        id: uid('sl'), layout: 'title',
        title: 'Doctoral Dissertation Defense: Three Essays on Empirical Synthesis & R&D',
        subtitle: 'Submitted in Partial Fulfillment of the PhD • Committee Examination',
        bullets: ['Candidate: Sample Author A', 'Committee: Chair and two members (sample names)'],
        rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
        speakerNotes: 'Acknowledge committee advisors and outline the 3-chapter arc.', targetSec: 90, recordedSec: 0,
      },
      {
        id: uid('sl'), layout: 'two_col',
        title: 'Unified Theoretical Arc Across Three Chapters',
        subtitle: 'From micro-level researcher cognition to macro-level R&D allocation',
        bullets: [`Chapter 1: Meta-Analytic Heterogeneity & Publication Bias`, `Chapter 2: Quasi-Experimental R&D Spillovers`],
        rightColTitle: 'Chapter 3 & Synthesis',
        rightColBullets: [`Chapter 3: Organizational Routines in Knowledge-Intensive Firms`, 'Unified contribution: verified synthesis lowers epistemic friction'],
        equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
        speakerNotes: 'Highlight how Chapter 1 builds the measurement tool used in Chapters 2 and 3.', targetSec: 150, recordedSec: 0,
      },
      {
        id: uid('sl'), layout: 'equation',
        title: 'Core Random-Effects Structural Estimator (Chapter 1)',
        subtitle: 'DerSimonian–Laird between-study variance & precision weighting',
        bullets: [], rightColTitle: '', rightColBullets: [],
        equationTex: '\\hat{\\theta}_{\\text{RE}} = \\frac{\\sum_{i=1}^{k} w_i^* y_i}{\\sum_{i=1}^{k} w_i^*}, \\quad w_i^* = \\left(\\text{SE}_i^2 + \\hat{\\tau}^2_{\\text{DL}}\\right)^{-1}',
        equationCaption: 'Accounts for true effect dispersion across institutional contexts alongside sampling error.',
        figureSvg: '', figureCaption: '',
        speakerNotes: 'Explain prediction intervals vs confidence intervals for the committee.', targetSec: 150, recordedSec: 0,
      },
      {
        id: uid('sl'), layout: 'references',
        title: 'Dissertation Defense Bibliography',
        subtitle: 'Key foundational works cited in defense',
        bullets: [], rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
        speakerNotes: 'Invite committee questions.', targetSec: 60, recordedSec: 0,
      },
    ];
  }

  // Default: 12-Slide Conference Talk
  return [
    {
      id: uid('sl'), layout: 'title',
      title: 'R&D Intensity, Organizational Synthesis & Patent Quality',
      subtitle: '12-Slide Annual Academy / Econometric Society Conference Presentation',
      bullets: ['Sample Author A & co-authors • Sample Department'],
      rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Welcome audience; hook with the paradox of rising R&D spend vs declining ideas-per-dollar.', targetSec: 60, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'bullets',
      title: '1. Research Motivation',
      subtitle: 'The productivity puzzle in knowledge-intensive industries',
      bullets: [
        `Global R&D intensity reached historic highs while breakthrough patent yield plateaued.`,
        'Firms struggle to synthesize fragmented prior findings before launching costly trials.',
        'Core question: Does structured internal meta-analysis raise R&D elasticity?',
      ],
      rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Keep slide 2 crisp: 1 minute on the empirical puzzle.', targetSec: 75, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'bullets',
      title: '2. Literature Gap & Positioning',
      subtitle: 'Bridging innovation strategy and meta-science',
      bullets: [
        `Prior strategy work treats absorptive capacity as a black-box R&D stock.`,
        `Econometric evaluations rarely measure internal evidence-synthesis practices.`,
        'We introduce direct audit metrics of synthesis rigor across 420 R&D business units.',
      ],
      rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Position clearly between two literatures without critiquing harshly.', targetSec: 75, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'two_col',
      title: '3. Theoretical Framework & Hypotheses',
      subtitle: 'Two complementary organizational mechanisms',
      bullets: ['H1 (Main Effect): Structured evidence synthesis positively moderates R&D-to-patent elasticity.', 'Reduces duplicate dead-end experiments'],
      rightColTitle: 'H2 (Boundary Condition)',
      rightColBullets: ['Effect is amplified under high technological turbulence ($\\sigma^2_{\\text{tech}}$).', 'Cross-unit codification spillovers'],
      equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Walk through H1 and H2 cleanly.', targetSec: 90, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'bullets',
      title: '4. Empirical Setting & Panel Dataset',
      subtitle: 'Balanced 10-year firm-unit panel (2015–2025)',
      bullets: [
        'N = 4,200 unit-year observations across Semiconductors, Biotech, CleanTech & Enterprise SaaS.',
        ' USPTO forward-citation-weighted patent counts + audited R&D lab protocols.',
        'Rich controls: firm fixed effects, sector-by-year shocks, cash flow, firm age.',
      ],
      rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Highlight forward-citation weighting so patents measure quality, not mere volume.', targetSec: 75, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'equation',
      title: '5. Econometric Specification',
      subtitle: 'Two-way fixed effects panel regression',
      bullets: [], rightColTitle: '', rightColBullets: [],
      equationTex: '\\ln(\\text{Patents}_{it}) = \\alpha_i + \\lambda_t + \\beta_1 \\text{RD}_{it} + \\beta_2 (\\text{RD}_{it} \\times \\text{Synth}_{it}) + \\mathbf{Z}^\\prime_{it}\\boldsymbol{\\gamma} + \\varepsilon_{it}',
      equationCaption: 'Cluster-robust standard errors at firm level; Oster (2019) coefficient stability δ = 2.84.',
      figureSvg: '', figureCaption: '',
      speakerNotes: 'Point directly to beta_2 as our key interaction parameter of interest.', targetSec: 90, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'figure',
      title: '6. Main Empirical Result: R&D Elasticity',
      subtitle: 'Positive, statistically significant slope across sectors',
      bullets: ['Slope β̂ = +0.184 (SE = 0.014, t = 13.1, p < 0.0001)', 'Explains R² = 94% of cross-unit variance in benchmark subsample'],
      rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '',
      figureSvg: '',
      figureCaption: 'Tip: Click "Push Chart to Slide Deck" in Calc or Forest Plot in PRISMA Lab to embed live SVG here!',
      speakerNotes: 'Walk the audience through axes first, then slope and confidence band.', targetSec: 90, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'bullets',
      title: '7. Meta-Analytic Replication Across 8 Sub-Studies',
      subtitle: 'Synthesizing internal & external replications',
      bullets: [
        `DerSimonian–Laird pooled Hedges’ g = 0.46 [95% CI: 0.31, 0.61], p < 0.0001.`,
        'Moderate heterogeneity (I² = 38.4%), consistent positive direction in all cohorts.',
        'Egger funnel asymmetry p = 0.62 — no evidence of small-study bias.',
      ],
      rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Connect single-study econometrics to cumulative meta-analysis.', targetSec: 80, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'two_col',
      title: '8. Mechanism & Heterogeneity Tests',
      subtitle: 'Where does synthesis matter most?',
      bullets: ['Multi-site distributed R&D labs: β₂ = +0.26***', 'High prior-literature volume fields: β₂ = +0.29***'],
      rightColTitle: 'Placebo & Falsification',
      rightColBullets: ['Routine process maintenance patents: β₂ = +0.02 (n.s.)', 'Pre-adoption lead terms statistically indistinguishable from zero'],
      equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'The null placebo on routine maintenance rules out general management halo effects.', targetSec: 80, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'bullets',
      title: '9. Robustness & Diagnostic Audits',
      subtitle: 'Instrumental variables, leave-one-out & StatCheck verification',
      bullets: [
        'R&D tax-credit IV 2SLS confirms causal direction (Kleibergen-Paap F = 34.8).',
        'Leave-one-sector-out sensitivity preserves p < 0.001 in every specification.',
        'All reported test statistics verified via exact incomplete-beta StatCheck audit.',
      ],
      rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Reassure reviewers on endogeneity and statistical reporting integrity.', targetSec: 70, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'bullets',
      title: '10. Theoretical & Managerial Contributions',
      subtitle: 'Key takeaways for scholars and R&D leaders',
      bullets: [
        'Opens the cognitive & procedural micro-foundations of R&D absorptive capacity.',
        'Demonstrates that rigorous literature synthesis yields measurable patent quality returns.',
        'Actionable protocol: embed PRISMA-grade evidence tables prior to Stage-Gate capital commitment.',
      ],
      rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'End on strong, memorable implications before flashing references.', targetSec: 75, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'references',
      title: '11. References & Contact',
      subtitle: 'Auto-formatted from @citekey citations in this presentation',
      bullets: [], rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Thank the audience and open the floor for Q&A.', targetSec: 40, recordedSec: 0,
    },
  ];
}

// --- Sample-data marking: figures and exports made from the untouched sample data say so. ---
const SAMPLE_MARK_TEXT = 'Sample data: made-up example from Folio Studio, not real results';
function sameAsSample<T>(value: T, sample: T): boolean {
  return JSON.stringify(value) === JSON.stringify(sample);
}
/** Mirrors the open state's `sampleContent`, so figure and export helpers can read it. */
let currentSampleContent = true;
/** Adds a visible "sample data" line at the bottom-right of an SVG figure. */
export function markSampleSvg(svg: string, isSample: boolean): string {
  if (!isSample) return svg;
  const w = Number(/\bwidth="([\d.]+)"/.exec(svg)?.[1] ?? 600);
  const h = Number(/\bheight="([\d.]+)"/.exec(svg)?.[1] ?? 400);
  // Grow the canvas by one line so the mark never sits on top of the figure.
  const H = h + 22;
  return svg
    .replace(/\bheight="[\d.]+"/, `height="${H}"`)
    .replace(/viewBox="0 0 ([\d.]+) [\d.]+"/, `viewBox="0 0 $1 ${H}"`)
    .replace(
      /<\/svg>\s*$/,
      `<text x="${w - 10}" y="${H - 7}" text-anchor="end" font-size="12" font-weight="700" fill="#b91c1c">${SAMPLE_MARK_TEXT}</text></svg>`
    );
}
/** File-name prefix for spreadsheet exports while the sheet still holds the sample cells. */
function calcFilePrefix(): string {
  return currentSampleContent ? 'SAMPLE_DATA_' : '';
}
const SAMPLE_MARK_HTML = `<div style="position:fixed;bottom:6px;right:10px;z-index:9;padding:3px 8px;border:1px solid #b91c1c;border-radius:4px;background:#fff;color:#b91c1c;font:700 12px system-ui,sans-serif;">${SAMPLE_MARK_TEXT}</div>`;

function createDefaultState(docs: DocRecord[]): OfficeStatsPersistedState {
  // Cite a sample paper only for what it is actually about, and only when it is in the library.
  const cite = (key: string) => (docs.some((d) => d.citekey === key) ? ` [@${key}]` : '');
  const cAsr = cite('vandeschoot2021open');
  const cZk = cite('ahrens2022smart');
  const cSrs = cite('ye2022stochastic');

  const initialBody = [
    '# 1. Introduction',
    '',
    `Research teams now have tools that change how prior evidence is gathered and kept. Active-learning software ranks records during systematic-review screening so that likely-relevant studies are read first${cAsr}, note-taking methods such as the slip-box aim to turn reading into reusable written notes${cZk}, and spaced-repetition schedulers decide when to review what has been learned${cSrs}. Surprisingly little attention has been paid to whether such routines change what research teams go on to produce.`,
    '',
    'It might possibly seem that digital search engines have arguably resolved literature discovery bottlenecks. However, fragmented screening routines frequently lead teams to overlook contradictory findings or replicate underpowered designs. This sample study asks whether structured evidence-synthesis routines improve downstream R&D productivity.',
    '',
    '# 2. Theoretical Background & Hypotheses',
    '',
    'We theorize that codified evidence-appraisal protocols reduce epistemic uncertainty across distributed teams. Specifically, when prior empirical estimates are weighted by precision rather than narrative salience, false-positive dead ends are pruned early in the discovery pipeline.',
    '',
    '**Hypothesis 1 (H1):** *Structured evidence-synthesis intensity is positively associated with forward-citation-weighted patent output, holding total R&D expenditure constant.*',
    '',
    '# 3. Empirical Strategy & Econometric Specification',
    '',
    'We estimate a two-way fixed-effects panel model across 420 R&D units observed over ten years (sample data):',
    '',
    '$$Y_{it} = \\alpha_i + \\lambda_t + \\beta D_{it} + \\mathbf{X}^\\prime_{it}\\boldsymbol{\\gamma} + \\varepsilon_{it}$$',
    '',
    'Standard errors are clustered at the firm level, and dynamic event-study leads check for pre-adoption trends.',
    '',
    '# 4. Results & Discussion',
    '',
    'In this fictional example, units adopting structured synthesis show a 0.34 standard-deviation increase in citation-weighted output ($t(419) = 4.62, p < .001$), and random-effects pooling across replication cohorts gives $g = 0.46$. Several limitations warrant consideration and open fruitful avenues for future inquiry.',
  ].join('\n');

  return {
    version: 1,
    activeSubSuite: 'writer',
    sampleContent: true,
    writer: {
      mode: 'manuscript',
      templateId: 'abdc_amj',
      citationStyle: 'apa7',
      title: 'Structured Evidence Synthesis and R&D Productivity: Panel & Meta-Analytic Evidence',
      subtitle: 'Micro-Foundations of Absorptive Capacity in Science-Based Firms',
      authors: 'Sample Author A, Sample Author B, & Sample Author C',
      affiliation: 'Sample Department, Sample University',
      abstractText:
        'Sample abstract with fictional study details: replace it with your own. Why do organizations with comparable R&D budgets see different scientific returns? This made-up example pairs an imaginary panel of R&D labs with a meta-analysis to show how the Writer handles an abstract.',
      keywords: 'R&D productivity; systematic review; absorptive capacity; panel econometrics; meta-analysis',
      targetWords: 8000,
      bodyMarkdown: initialBody,
      baselineSnapshot: initialBody,
      trackChangesEnabled: true,
      currentAuthor: 'Sample Author A',
      trackedChanges: [
        {
          id: uid('tc'),
          kind: 'insert',
          text: 'holding total R&D expenditure constant',
          beforeContext: 'citation-weighted patent output, ',
          author: 'Sample Author B (co-author)',
          createdAt: '2026-12-06 14:20',
          status: 'pending',
        },
        {
          id: uid('tc'),
          kind: 'delete',
          text: 'It might possibly seem that digital search engines have arguably resolved',
          beforeContext: 'Paragraph 2 opening hedge',
          author: 'Sample Author A',
          createdAt: '2026-12-06 16:05',
          status: 'pending',
        },
      ],
      marginComments: [
        {
          id: uid('mc'),
          anchorQuote: 'clustered at the firm level, and dynamic event-study leads',
          author: 'Reviewer #2 (Econometrics)',
          comment: 'Please clarify whether two-way clustering by sector-year alters the precision of beta.',
          createdAt: '2026-12-05 11:15',
          resolved: false,
          replies: [
            {
              id: uid('mcr'),
              author: 'Sample Author A',
              text: 'Verified in Table A3: two-way clustered SE increases from 0.073 to 0.078 (p < .001 unchanged).',
              createdAt: '2026-12-06 09:40',
            },
          ],
        },
        {
          id: uid('mc'),
          anchorQuote: 'Hypothesis 1 (H1): Structured evidence-synthesis intensity',
          author: 'Associate Editor',
          comment: 'Strong theoretical tension here—link explicitly to absorptive capacity routines in Discussion.',
          createdAt: '2026-12-05 11:30',
          resolved: false,
          replies: [],
        },
      ],
      katexDraft: 'Y_{it} = \\alpha_i + \\lambda_t + \\beta D_{it} + \\mathbf{X}^\\prime_{it}\\boldsymbol{\\gamma} + \\varepsilon_{it}',
      selectedPhraseCategory: 0,
      rrManuscriptId: 'AMJ-2026-1482.R1',
      rrJournalName: 'Academy of Management Journal',
      rrEditorName: 'Associate Editor (sample)',
      rrRound: 'Major Revision — Round 1',
      rrIntroNote:
        'Sample response letter: the reviewers, comments and all numbers below are fictional examples showing the layout. We thank the Associate Editor and the three anonymous reviewers for their comments. Below we respond point by point.',
      rrRows: [
        {
          id: uid('rr'),
          reviewer: 'Editor',
          code: 'ED.1',
          priority: 'Critical',
          comment: 'Tighten the core theoretical mechanism distinguishing codified synthesis from generic knowledge sharing.',
          response:
            'We appreciate this guidance. In Section 2 (pp. 6–9), we now distinguish precision-weighted synthesis from informal knowledge sharing along three dimensions: (1) explicit inclusion criteria, (2) effect-size weighting, and (3) bias auditing.',
          revisedExcerpt:
            'Unlike informal knowledge exchange, codified synthesis disciplines collective inference by weighting prior findings inversely by their sampling variance.',
          manuscriptLocation: 'Section 2.1, pp. 6–8',
          status: 'Addressed',
        },
        {
          id: uid('rr'),
          reviewer: 'Reviewer #1',
          code: 'R1.1',
          priority: 'Major',
          comment: 'Could high-performing labs adopt synthesis tools endogenously due to slack cash flow?',
          response:
            'Thank you for raising this important identification concern. We added time-varying cash-flow controls and estimated an R&D tax-credit IV 2SLS model (Kleibergen-Paap F = 34.8), confirming a causal effect (β_IV = 0.31, p = .002).',
          revisedExcerpt:
            'To address potential selection on financial slack, Column (5) instruments synthesis adoption using staggered state R&D documentation credits.',
          manuscriptLocation: 'Section 3.3 & Table 4, p. 19',
          status: 'Addressed',
        },
        {
          id: uid('rr'),
          reviewer: 'Reviewer #2',
          code: 'R2.1',
          priority: 'Minor',
          comment: 'Report exact I² and prediction intervals alongside pooled Hedges’ g in Section 4.',
          response:
            'Agreed. We now report Cochran’s Q, I² = 38.4%, DerSimonian–Laird τ², and the 95% prediction interval in Section 4.2.',
          revisedExcerpt:
            'Random-effects pooling yields Hedges’ g = 0.46 (95% CI [0.31, 0.61], I² = 38.4%, τ² = 0.018).',
          manuscriptLocation: 'Section 4.2, p. 23',
          status: 'Pending',
        },
      ],
    },
    calc: {
      sheetName: 'Panel_RD_Productivity',
      rowCount: 18,
      colCount: 8,
      cells: createDefaultCalcCells(),
      selectedRow: 14,
      selectedCol: 3,
      colorScale: 'viridis',
      colorScaleCol: 0,
      pivotGroupCol: 1,
      pivotValueCol: 4,
      chartKind: 'scatter_ols',
      chartXCol: 3,
      chartYCol: 4,
      chartGroupCol: 1,
      histBins: 6,
      chartTitle: 'Sample data: R&D intensity (%) vs. log patent count',
    },
    slides: {
      presetId: 'conf_12',
      viewMode: 'deck',
      themeId: 'looseleaf_paper',
      activeSlideIndex: 0,
      slides: createSlideBlueprint('conf_12', docs),
      poster: {
        title: 'Structured Evidence Synthesis & Scientific R&D Productivity: Multi-Cohort Evidence',
        authors: 'Sample Author A, Sample Author B, & Sample Author C',
        institution: 'Sample University • Sample Department',
        conference: 'Sample conference • Poster board number',
        doiOrUrl: '',
        col1Intro:
          'Organizations invest trillions in R&D yet suffer high trial attrition when prior literature is screened narratively rather than quantitatively. We test whether PRISMA-grade internal synthesis lifts patent quality.',
        col1Theory:
          `Building on prior syntheses, precision-weighted evidence tables curb confirmation bias and reallocate lab hours toward high-prior-probability hypotheses.`,
        col2Method:
          'Fictional example: 10-year panel of R&D labs paired with a small replication meta-analysis.',
        col2EquationTex: 'Y_{it} = \\alpha_i + \\lambda_t + \\beta (\\text{RD}_{it} \\times \\text{Synth}_{it}) + \\varepsilon_{it}',
        col2Identification:
          `Two-way fixed effects + staggered event-study pre-trend verification; Oster δ = 2.84 (sample).`,
        col3Results:
          'Fictional example results (replace with yours):\n• +0.34 SD gain in citation-weighted patents (p < .001)\n• Pooled Hedges’ g = 0.46 [0.31, 0.61]',
        col3Takeaways:
          '1. Mandate structured effect-size tables prior to Stage-Gate R&D capital approval.\n2. Pair qualitative domain expertise with random-effects uncertainty bounds.',
        embeddedSvg: '',
      },
    },
    prismaStats: {
      subTab: 'prisma_flow',
      prisma: {
        dbCount: 1840,
        regCount: 165,
        otherSourceCount: 42,
        otherNotRetrieved: 3,
        otherExcluded: 33,
        dupRemoved: 512,
        autoRemoved: 98,
        otherPreRemoved: 27,
        screenExcluded: 1152,
        notRetrieved: 14,
        exclusionReasons: [
          { reason: 'Non-empirical / conceptual commentary only', count: 68 },
          { reason: 'No comparison or control condition', count: 44 },
          { reason: 'Insufficient variance / SE statistics for pooling', count: 29 },
          { reason: 'Overlapping cohort with primary report', count: 13 },
        ],
        studiesIncluded: 46,
        reportsIncluded: 54,
      },
      protocolFramework: 'CIMO',
      protocolTitle: 'Structured Knowledge Synthesis Interventions and R&D Innovation Outcomes',
      protocolRegId: '',
      protocolFields: {
        P: 'Industrial and academic R&D teams in technology-intensive sectors',
        I: 'Structured systematic review, meta-analysis, or codified evidence-table protocols',
        C: 'Traditional ad-hoc narrative literature review or unstandardized discovery',
        O: 'Forward-citation-weighted patents, replication fidelity, and trial success rate',
        S: 'R&D project teams and scientific laboratories (N >= 10 researchers)',
        PI: 'Adoption of structured literature synthesis and quantitative evidence pooling',
        D: 'Longitudinal panel econometrics, RCTs, and quasi-experimental cohort studies',
        E: 'Measured lab productivity, discovery lead-time, and decision quality',
        R: 'Quantitative, mixed-methods, and multi-case comparative designs',
        Context: 'Science-based R&D business units operating under high technological uncertainty',
        Intervention: 'Mandatory pre-project evidence synthesis & meta-analytic appraisal gates',
        Mechanisms: 'Variance-weighted belief updating, pruning of false-positive leads, shared mental models',
        Outcomes: 'Higher R&D patent elasticity, lower late-stage project termination, reproducible findings',
      },
      kappaA: 78,
      kappaB: 7,
      kappaC: 5,
      kappaD: 160,
      rob2Rows: [
        { id: uid('rob'), study: 'Sample study A (2021)', d1Randomization: 'Low', d2Deviations: 'Low', d3MissingData: 'Low', d4Measurement: 'Low', d5Reporting: 'Low', overall: 'Low' },
        { id: uid('rob'), study: 'Sample study B (2022)', d1Randomization: 'SomeConcerns', d2Deviations: 'Low', d3MissingData: 'Low', d4Measurement: 'Low', d5Reporting: 'SomeConcerns', overall: 'SomeConcerns' },
        { id: uid('rob'), study: 'Sample study E (2022)', d1Randomization: 'Low', d2Deviations: 'Low', d3MissingData: 'Low', d4Measurement: 'Low', d5Reporting: 'Low', overall: 'Low' },
        { id: uid('rob'), study: 'Sample study C (2023)', d1Randomization: 'Low', d2Deviations: 'SomeConcerns', d3MissingData: 'High', d4Measurement: 'Low', d5Reporting: 'SomeConcerns', overall: 'High' },
        { id: uid('rob'), study: 'Sample study D (2024)', d1Randomization: 'Low', d2Deviations: 'Low', d3MissingData: 'Low', d4Measurement: 'Low', d5Reporting: 'Low', overall: 'Low' },
        { id: uid('rob'), study: 'Sample study F (2025)', d1Randomization: 'SomeConcerns', d2Deviations: 'Low', d3MissingData: 'Low', d4Measurement: 'SomeConcerns', d5Reporting: 'Low', overall: 'SomeConcerns' },
      ],
      metaModel: 'random_dl',
      metaMeasureLabel: "Hedges' g (SMD)",
      metaNullValue: 0,
      metaStudies: [
        { id: uid('ms'), studyLabel: 'Sample study A', year: 2020, subgroup: 'Biotech', included: true, inputMode: 'raw_means', yi: 0.52, sei: 0.16, m1: 6.42, sd1: 1.48, n1: 84, m2: 5.64, sd2: 1.52, n2: 82 },
        { id: uid('ms'), studyLabel: 'Sample study B', year: 2021, subgroup: 'Semiconductors', included: true, inputMode: 'direct', yi: 0.38, sei: 0.12, m1: 0, sd1: 1, n1: 120, m2: 0, sd2: 1, n2: 120 },
        { id: uid('ms'), studyLabel: 'Sample study E', year: 2022, subgroup: 'Semiconductors', included: true, inputMode: 'raw_means', yi: 0.61, sei: 0.18, m1: 4.95, sd1: 1.21, n1: 65, m2: 4.19, sd2: 1.26, n2: 63 },
        { id: uid('ms'), studyLabel: 'Sample study C', year: 2023, subgroup: 'CleanTech', included: true, inputMode: 'direct', yi: 0.22, sei: 0.15, m1: 0, sd1: 1, n1: 90, m2: 0, sd2: 1, n2: 90 },
        { id: uid('ms'), studyLabel: 'Sample study D', year: 2024, subgroup: 'EnterpriseSaaS', included: true, inputMode: 'direct', yi: 0.59, sei: 0.11, m1: 0, sd1: 1, n1: 165, m2: 0, sd2: 1, n2: 160 },
        { id: uid('ms'), studyLabel: 'Sample study F', year: 2024, subgroup: 'Biotech', included: true, inputMode: 'raw_means', yi: 0.44, sei: 0.19, m1: 7.12, sd1: 1.65, n1: 58, m2: 6.38, sd2: 1.69, n2: 56 },
        { id: uid('ms'), studyLabel: 'Sample study G', year: 2025, subgroup: 'CleanTech', included: true, inputMode: 'direct', yi: 0.31, sei: 0.21, m1: 0, sd1: 1, n1: 48, m2: 0, sd2: 1, n2: 48 },
        { id: uid('ms'), studyLabel: 'Sample study H', year: 2025, subgroup: 'EnterpriseSaaS', included: true, inputMode: 'direct', yi: 0.68, sei: 0.14, m1: 0, sd1: 1, n1: 105, m2: 0, sd2: 1, n2: 102 },
      ],
      grimN: 24,
      grimItems: 1,
      grimMean: '4.27',
      grimBatchText: 'N=24, items=1, mean=4.25\nN=24, items=1, mean=4.27\nN=18, items=1, mean=5.19\nN=35, items=2, mean=3.60',
      statCheckInput: [
        'In Study 1, structured synthesis significantly increased discovery accuracy, t(48) = 2.41, p = .020.',
        'An omnibus ANOVA across three industry cohorts confirmed significant divergence, F(2, 95) = 4.12, p = .019.',
        'Bivariate association with patent citations was reported as r(62) = .31, p < .01 in the preliminary draft.',
        'Subgroup replication claimed marginal significance at α = .05: t(38) = 1.89, p = .041.',
        'Categorical protocol compliance differed across arms, χ²(3) = 9.84, p = .020, and z = 2.58, p = .010.',
      ].join('\n'),
      powerTestKind: 'ttest2',
      powerEffect: 0.5,
      powerAlpha: 0.05,
      powerTarget: 0.8,
      powerPredictors: 4,
      convSourceKind: 'd',
      convSourceVal: 0.52,
      convSampleN: 120,
      axialCaseNames: ['Case A (BioLab)', 'Case B (SemiFab)', 'Case C (CleanGrid)', 'Case D (CloudAI)', 'Case E (MedTech)'],
      axialRows: [
        { id: uid('ax'), firstOrderConcept: 'Engineers skip contradictory preprints under deadline pressure', secondOrderTheme: 'Informal Screening Myopia', aggregateDimension: 'Epistemic Search Friction', caseHits: [6, 4, 5, 3, 5] },
        { id: uid('ax'), firstOrderConcept: 'Spreadsheet tracking of prior effect sizes & sample sizes', secondOrderTheme: 'Precision-Weighted Appraisal', aggregateDimension: 'Codified Synthesis Routines', caseHits: [8, 9, 4, 7, 6] },
        { id: uid('ax'), firstOrderConcept: 'Mandatory pre-mortem review of null / failed replications', secondOrderTheme: 'Disconfirmatory Gatekeeping', aggregateDimension: 'Codified Synthesis Routines', caseHits: [7, 6, 3, 5, 8] },
        { id: uid('ax'), firstOrderConcept: 'Reallocating wet-lab hours away from low-power hypotheses', secondOrderTheme: 'Portfolio Pruning Efficiency', aggregateDimension: 'Downstream R&D Elasticity', caseHits: [9, 8, 5, 6, 7] },
      ],
    },
  };
}

/** Current Writer Pro manuscript (saved state, or the built-in template when never opened). */
export function getWriterProSnapshot(docs: DocRecord[]) {
  const st = loadState(docs);
  const w = st.writer;
  return { isSample: st.sampleContent, title: w.title, authors: w.authors, affiliation: w.affiliation, abstractText: w.abstractText, keywords: w.keywords, bodyMarkdown: w.bodyMarkdown, targetWords: w.targetWords };
}

/** v1.0 seeded rows 14-16 with mislabelled summaries (e.g. COUNT under "MEAN"); replace them if untouched. */
function migrateSummaryRows(cells: Record<string, string>): Record<string, string> {
  if (cells['14:1'] !== 'MEAN' || cells['14:2'] !== '=COUNT(C2:C13)' || cells['15:1'] !== 'MEDIAN / SD') return cells;
  const fresh = createDefaultCalcCells();
  const out = { ...cells };
  for (let r = 14; r <= 18; r++) for (let c = 1; c <= 8; c++) {
    const k = `${r}:${c}`;
    if (fresh[k] !== undefined) out[k] = fresh[k];
    else delete out[k];
  }
  return out;
}

function loadState(docs: DocRecord[]): OfficeStatsPersistedState {
  const fallback = createDefaultState(docs);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<OfficeStatsPersistedState>;
    if (!parsed || typeof parsed !== 'object') return fallback;
    // Older saves have no flag: treat them as samples if any tool still holds sample text.
    const legacySample =
      parsed.writer?.title === fallback.writer.title ||
      parsed.slides?.poster?.title === fallback.slides.poster.title ||
      sameAsSample(parsed.prismaStats?.prisma, fallback.prismaStats.prisma);
    return {
      version: 1,
      sampleContent: typeof parsed.sampleContent === 'boolean' ? parsed.sampleContent : legacySample,
      activeSubSuite: parsed.activeSubSuite ?? fallback.activeSubSuite,
      writer: { ...fallback.writer, ...(parsed.writer ?? {}) },
      calc: { ...fallback.calc, ...(parsed.calc ?? {}), cells: migrateSummaryRows(parsed.calc?.cells ?? fallback.calc.cells) },
      slides: {
        ...fallback.slides,
        ...(parsed.slides ?? {}),
        slides: Array.isArray(parsed.slides?.slides) && parsed.slides.slides.length > 0 ? parsed.slides.slides : fallback.slides.slides,
        poster: { ...fallback.slides.poster, ...(parsed.slides?.poster ?? {}) },
      },
      prismaStats: {
        ...fallback.prismaStats,
        ...(parsed.prismaStats ?? {}),
        prisma: { ...fallback.prismaStats.prisma, ...(parsed.prismaStats?.prisma ?? {}) },
        protocolFields: { ...fallback.prismaStats.protocolFields, ...(parsed.prismaStats?.protocolFields ?? {}) },
      },
    };
  } catch {
    return fallback;
  }
}

function saveState(state: OfficeStatsPersistedState): void {
  currentSampleContent = state.sampleContent;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

// ============================================================================
// 4. Idempotent Theme-Adaptive CSS Injection
// ============================================================================

function ensureOfficeStatsStyles(): void {
  if (document.getElementById('folio-academic-office-stats-styles')) return;
  const style = document.createElement('style');
  style.id = 'folio-academic-office-stats-styles';
  style.textContent = `
    .aos-root {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
      background: var(--q-surface);
      color: var(--q-text);
      font-family: inherit;
      font-size: 13px;
      line-height: 1.45;
      box-sizing: border-box;
    }
    .aos-root *, .aos-root *::before, .aos-root *::after {
      box-sizing: border-box;
    }
    .aos-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 8px 14px;
      background: var(--q-light);
      border-bottom: 1px solid color-mix(in srgb, var(--q-text) 16%, transparent);
    }
    .aos-suite-tabs {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .aos-suite-tab {
      appearance: none;
      border: 1px solid color-mix(in srgb, var(--q-text) 20%, transparent);
      background: var(--q-surface);
      color: var(--q-text);
      padding: 6px 12px;
      border-radius: 6px;
      font-weight: 600;
      font-size: 12.5px;
      cursor: pointer;
      transition: background 0.14s ease, border-color 0.14s ease;
    }
    .aos-suite-tab:hover {
      background: color-mix(in srgb, var(--q-base) 32%, var(--q-surface));
    }
    .aos-suite-tab.active {
      background: var(--q-link);
      color: var(--q-on-link, #ffffff);
      border-color: var(--q-link);
    }
    .aos-btn {
      min-height: 24px;
      min-width: 24px;
      white-space: nowrap;
      appearance: none;
      border: 1px solid color-mix(in srgb, var(--q-text) 22%, transparent);
      background: var(--q-surface);
      color: var(--q-text);
      padding: 5px 10px;
      border-radius: 5px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .aos-btn:hover {
      background: color-mix(in srgb, var(--q-base) 35%, var(--q-surface));
    }
    .aos-btn-primary {
      background: var(--q-link);
      color: var(--q-on-link, #ffffff);
      border-color: var(--q-link);
      font-weight: 600;
    }
    .aos-btn-primary:hover {
      filter: brightness(1.08);
      background: var(--q-link);
    }
    .aos-btn-sm {
      padding: 3px 7px;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
    }
    .aos-input, .aos-select, .aos-textarea {
      background: var(--q-surface);
      color: var(--q-text);
      border: 1px solid color-mix(in srgb, var(--q-text) 24%, transparent);
      border-radius: 5px;
      padding: 5px 8px;
      font-size: 12.5px;
      font-family: inherit;
    }
    .aos-input:focus, .aos-select:focus, .aos-textarea:focus {
      outline: 2px solid color-mix(in srgb, var(--q-link) 55%, transparent);
      border-color: var(--q-link);
    }
    .aos-body {
      flex: 1;
      min-height: 0;
      overflow: auto;
      padding: 12px 14px 24px;
    }
    .aos-figure-wrap { container-type: inline-size; }
    .aos-fig-scroll-hint { display: none; margin: 4px 0 0; }
    @container (max-width: 1010px) { .aos-fig-scroll-hint { display: block; } }
    /* Dark themes: show white publication figures with inverted colours on screen (downloads keep the original colours). */
    :root[data-color-scheme='dark'] .aos-svg-figure svg { filter: invert(0.9) hue-rotate(180deg); }
    .aos-grid-2 {
      display: grid;
      grid-template-columns: minmax(0, 1.55fr) minmax(310px, 1fr);
      gap: 12px;
      align-items: start;
    }
    @media (max-width: 1080px) {
      .aos-grid-2 {
        grid-template-columns: 1fr;
      }
    }
    /* Placed after .aos-grid-2 so it wins: the PRISMA figure needs about 940px for 11px labels, so below a
       two-column fit the box counts move underneath it. */
    @container (max-width: 1900px) {
      .aos-grid-2.aos-grid-figure { grid-template-columns: 1fr; }
    }
    .aos-card {
      background: color-mix(in srgb, var(--q-light) 48%, var(--q-surface));
      border: 1px solid color-mix(in srgb, var(--q-text) 16%, transparent);
      border-radius: 8px;
      padding: 11px 13px;
      margin-bottom: 11px;
    }
    .aos-card-title {
      font-weight: 700;
      font-size: 13px;
      margin: 0 0 8px 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      color: var(--q-text);
    }
    .aos-muted {
      color: var(--q-muted);
      font-size: max(11px, calc(11.5px * var(--q-fs, 1)));
    }
    .aos-badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: max(11px, calc(11px * var(--q-fs, 1)));
      font-weight: 600;
      background: color-mix(in srgb, var(--q-base) 45%, var(--q-surface));
      color: var(--q-text);
      border: 1px solid color-mix(in srgb, var(--q-text) 16%, transparent);
    }
    .aos-badge-ok {
      background: rgba(22, 163, 74, 0.16);
      color: var(--q-text);
      border-color: rgba(22, 163, 74, 0.45);
    }
    .aos-badge-warn {
      background: rgba(217, 119, 6, 0.18);
      color: var(--q-text);
      border-color: rgba(217, 119, 6, 0.5);
    }
    .aos-badge-err {
      background: rgba(220, 38, 38, 0.18);
      color: var(--q-text);
      border-color: rgba(220, 38, 38, 0.52);
    }
    .aos-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      padding: 7px 9px;
      background: var(--q-light);
      border: 1px solid color-mix(in srgb, var(--q-text) 15%, transparent);
      border-radius: 7px;
      margin-bottom: 10px;
    }
    .aos-ms-editor {
      width: 100%;
      min-height: 410px;
      resize: vertical;
      line-height: 1.65;
      font-size: 13.5px;
      padding: 14px 16px;
      background: var(--q-surface);
      color: var(--q-text);
      border: 1px solid color-mix(in srgb, var(--q-text) 22%, transparent);
      border-radius: 7px;
    }
    .aos-paper-preview {
      background: var(--q-surface);
      color: var(--q-text);
      border: 1px solid color-mix(in srgb, var(--q-text) 22%, transparent);
      border-radius: 8px;
      padding: 28px 34px;
      max-width: 920px;
      margin: 0 auto;
      box-shadow: 0 4px 18px rgba(0,0,0,0.07);
    }
    .aos-paper-preview.tpl-ieee .aos-paper-columns {
      column-count: 2;
      column-gap: 26px;
      text-align: justify;
    }
    .aos-paper-preview.tpl-abdc_amj, .aos-paper-preview.tpl-apa7, .aos-paper-preview.tpl-phd_chapter {
      line-height: 1.85;
      font-family: Georgia, "Times New Roman", serif;
    }
    .aos-paper-preview.tpl-aer {
      font-family: "Palatino Linotype", Georgia, serif;
      line-height: 1.65;
    }
    .aos-ins {
      background: rgba(22, 163, 74, 0.2);
      text-decoration: underline;
      padding: 0 2px;
      border-radius: 2px;
    }
    .aos-del {
      background: rgba(220, 38, 38, 0.2);
      text-decoration: line-through;
      padding: 0 2px;
      border-radius: 2px;
    }
    .aos-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .aos-table th, .aos-table td {
      border: 1px solid color-mix(in srgb, var(--q-text) 18%, transparent);
      padding: 5px 7px;
      text-align: left;
      vertical-align: top;
    }
    .aos-table th {
      background: var(--q-light);
      font-weight: 700;
    }
    .aos-calc-wrap {
      overflow-x: auto;
      border: 1px solid color-mix(in srgb, var(--q-text) 22%, transparent);
      border-radius: 6px;
      background: var(--q-surface);
    }
    .aos-calc-table {
      border-collapse: collapse;
      width: 100%;
      min-width: 720px;
      font-size: 12px;
    }
    .aos-calc-table th {
      background: var(--q-light);
      color: var(--q-text);
      border: 1px solid color-mix(in srgb, var(--q-text) 20%, transparent);
      padding: 4px 6px;
      text-align: center;
      font-weight: 700;
      user-select: none;
    }
    .aos-calc-table td {
      border: 1px solid color-mix(in srgb, var(--q-text) 16%, transparent);
      padding: 0;
      min-width: 92px;
      height: 26px;
    }
    .aos-calc-cell {
      width: 100%;
      height: 100%;
      padding: 4px 6px;
      cursor: cell;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .aos-calc-cell.selected {
      outline: 2px solid var(--q-link);
      outline-offset: -2px;
    }
    .aos-prisma-warn, .aos-prisma-ok {
      margin: 0 0 8px;
      padding: 6px 8px;
      border-radius: 6px;
      color: var(--q-text);
      font-size: max(12px, calc(12px * var(--q-fs, 1)));
    }
    .aos-prisma-warn { background: color-mix(in srgb, #dc2626 12%, var(--q-surface)); border: 1px solid #dc2626; }
    .aos-prisma-warn ul { margin: 4px 0 0 18px; padding: 0; }
    .aos-prisma-ok { background: color-mix(in srgb, #16a34a 10%, var(--q-surface)); border: 1px solid #16a34a; }
    .aos-nowrap { white-space: nowrap; flex-shrink: 0; }
    .aos-sample-notice {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 14px;
      background: color-mix(in srgb, var(--q-star, #b45309) 14%, var(--q-surface));
      color: var(--q-text);
      border-bottom: 1px solid color-mix(in srgb, var(--q-text) 20%, transparent);
      font-size: max(12px, calc(12.5px * var(--q-fs, 1)));
    }
    .aos-svg-frame {
      background: var(--q-surface);
      border: 1px solid color-mix(in srgb, var(--q-text) 18%, transparent);
      border-radius: 7px;
      padding: 8px;
      overflow-x: auto;
      text-align: center;
    }
    .aos-svg-frame svg {
      max-width: 100%;
      height: auto;
    }
    /* Publication figures shrink to fit down to 940px, where the 13px labels are still 11px; below that they scroll. */
    .aos-svg-figure svg {
      max-width: none;
      width: clamp(940px, 100%, 1300px);
    }
    @container (max-width: 1000px) {
      .aos-svg-figure { padding: 4px; }
    }
    .aos-slide-stage {
      border-radius: 10px;
      padding: 28px 34px;
      min-height: 390px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      border: 2px solid color-mix(in srgb, var(--q-text) 22%, transparent);
      box-shadow: 0 6px 22px rgba(0,0,0,0.09);
    }
    .aos-slide-theme-looseleaf_paper {
      background: var(--q-light);
      color: var(--q-text);
    }
    .aos-slide-theme-oxford_navy {
      background: #13294b;
      color: #f8fafc;
    }
    .aos-slide-theme-eth_minimal {
      background: #ffffff;
      color: #111827;
    }
    .aos-slide-theme-midnight_keynote {
      background: #0f172a;
      color: #e2e8f0;
    }
    .aos-poster-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      margin-top: 12px;
    }
    @media (max-width: 980px) {
      .aos-poster-grid {
        grid-template-columns: 1fr;
      }
    }
    .aos-kpi-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
      gap: 8px;
      margin-bottom: 10px;
    }
    .aos-kpi {
      background: var(--q-surface);
      border: 1px solid color-mix(in srgb, var(--q-text) 16%, transparent);
      border-radius: 6px;
      padding: 7px 9px;
    }
    .aos-kpi-val {
      font-size: 16px;
      font-weight: 700;
      color: var(--q-link);
    }
    .aos-pill-list {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
  `;
  document.head.appendChild(style);
}

// ============================================================================
// 5. Pure Mathematical, Econometric & Exact Special-Function Engine
// ============================================================================

const LANCZOS_COEFFS: readonly number[] = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

function lnGamma(z: number): number {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  }
  const zm = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    x += LANCZOS_COEFFS[i] / (zm + i);
  }
  const t = zm + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

function erfcApprox(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? ans : 2 - ans;
}

function normCdf(z: number): number {
  return 0.5 * erfcApprox(-z / Math.SQRT2);
}

function normTwoTailedP(z: number): number {
  return Math.min(1, Math.max(0, erfcApprox(Math.abs(z) / Math.SQRT2)));
}

// Acklam's rational approximation for standard normal quantile
function normInv(p: number): number {
  const pc = Math.min(1 - 1e-12, Math.max(1e-12, p));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (pc < pLow) {
    const q = Math.sqrt(-2 * Math.log(pc));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (pc <= pHigh) {
    const q = pc - 0.5;
    const r = q * q;
    return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - pc));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

// Regularized upper incomplete gamma Q(a, x) for exact Chi-Square p-values
function regUpperGammaQ(a: number, x: number): number {
  if (x <= 0 || a <= 0) return 1;
  const fpMin = 1e-30;
  const gln = lnGamma(a);
  if (x < a + 1) {
    let ap = a;
    let del = 1 / a;
    let sum = del;
    for (let n = 1; n <= 220; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 3e-14) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - gln);
    return Math.min(1, Math.max(0, 1 - p));
  }
  let b = x + 1 - a;
  let c = 1 / fpMin;
  let d = Math.abs(b) < fpMin ? 1 / fpMin : 1 / b;
  let h = d;
  for (let i = 1; i <= 220; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = b + an / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-14) break;
  }
  return Math.min(1, Math.max(0, Math.exp(-x + a * Math.log(x) - gln) * h));
}

function chi2PValue(chi2: number, df: number): number {
  if (chi2 <= 0 || df <= 0) return 1;
  return regUpperGammaQ(df / 2, chi2 / 2);
}

function betacf(a: number, b: number, x: number): number {
  const fpMin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 220; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;

    aa = -((a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-14) break;
  }
  return h;
}

// Regularized incomplete beta I_x(a, b) via Lanczos + Lentz continued fraction
function regIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) {
    return Math.min(1, Math.max(0, (bt * betacf(a, b, x)) / a));
  }
  return Math.min(1, Math.max(0, 1 - (bt * betacf(b, a, 1 - x)) / b));
}

function tDistTwoTailedP(tVal: number, df: number): number {
  if (df <= 0 || !Number.isFinite(tVal)) return 1;
  const x = df / (df + tVal * tVal);
  return regIncompleteBeta(x, df / 2, 0.5);
}

function fDistPValue(fVal: number, df1: number, df2: number): number {
  if (fVal <= 0 || df1 <= 0 || df2 <= 0) return 1;
  const x = df2 / (df2 + df1 * fVal);
  return regIncompleteBeta(x, df2 / 2, df1 / 2);
}

function correlTwoTailedP(r: number, df: number): number {
  if (df <= 0) return 1;
  const rc = Math.max(-0.9999999, Math.min(0.9999999, r));
  const t = (rc * Math.sqrt(df)) / Math.sqrt(1 - rc * rc);
  return tDistTwoTailedP(t, df);
}

function tCritTwoTailed(alpha: number, df: number): number {
  if (df <= 0) return 1.959964;
  if (df > 5000) return Math.abs(normInv(1 - alpha / 2));
  const z = Math.abs(normInv(1 - alpha / 2));
  let t = z + (z * z * z + z) / (4 * df);
  for (let iter = 0; iter < 12; iter++) {
    const pCur = tDistTwoTailedP(t, df);
    const err = pCur - alpha;
    if (Math.abs(err) < 1e-11) break;
    // Two-tailed density: 2 * Gamma((df+1)/2) / (sqrt(df*pi)*Gamma(df/2)) * (1 + t^2/df)^(-(df+1)/2)
    const logPdf =
      Math.log(2) +
      lnGamma((df + 1) / 2) -
      0.5 * Math.log(df * Math.PI) -
      lnGamma(df / 2) -
      ((df + 1) / 2) * Math.log(1 + (t * t) / df);
    const pdf = Math.exp(logPdf);
    if (pdf <= 1e-20) break;
    t = Math.max(0.001, t + err / pdf);
  }
  return t;
}

function fmtNum(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

function fmtP(p: number): string {
  if (!Number.isFinite(p)) return '—';
  if (p < 0.0001) return '< .0001';
  if (p < 0.001) return '< .001';
  return p.toFixed(4).replace(/^0\./, '.');
}

interface DescriptiveSummary {
  n: number;
  mean: number;
  sd: number;
  se: number;
  median: number;
  q1: number;
  q3: number;
  iqr: number;
  min: number;
  max: number;
  skew: number;
}

function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[Math.min(sorted.length - 1, base + 1)];
  return sorted[base] + rest * (next - sorted[base]);
}

function computeDescriptives(vals: number[]): DescriptiveSummary {
  const clean = vals.filter((v) => Number.isFinite(v));
  const n = clean.length;
  if (n === 0) {
    return { n: 0, mean: 0, sd: 0, se: 0, median: 0, q1: 0, q3: 0, iqr: 0, min: 0, max: 0, skew: 0 };
  }
  const sorted = [...clean].sort((a, b) => a - b);
  const mean = clean.reduce((acc, v) => acc + v, 0) / n;
  const ss = clean.reduce((acc, v) => acc + (v - mean) * (v - mean), 0);
  const sd = n > 1 ? Math.sqrt(ss / (n - 1)) : 0;
  const se = n > 0 ? sd / Math.sqrt(n) : 0;
  const median = quantileSorted(sorted, 0.5);
  const q1 = quantileSorted(sorted, 0.25);
  const q3 = quantileSorted(sorted, 0.75);
  const m3 = clean.reduce((acc, v) => acc + Math.pow(v - mean, 3), 0) / n;
  const skew = sd > 1e-12 ? m3 / Math.pow(sd, 3) : 0;
  return {
    n,
    mean,
    sd,
    se,
    median,
    q1,
    q3,
    iqr: q3 - q1,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    skew,
  };
}

interface OlsResult {
  n: number;
  alpha: number;
  beta: number;
  seAlpha: number;
  seBeta: number;
  tStat: number;
  pValue: number;
  r: number;
  r2: number;
  adjR2: number;
  fStat: number;
  sResid: number;
  meanX: number;
  sxx: number;
  df: number;
}

export function computeOlsRegression(xs: number[], ys: number[]): OlsResult | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const meanX = xs.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const meanY = ys.slice(0, n).reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx <= 1e-14) return null;
  const beta = sxy / sxx;
  const alpha = meanY - beta * meanX;
  let ssr = 0;
  for (let i = 0; i < n; i++) {
    const u = ys[i] - (alpha + beta * xs[i]);
    ssr += u * u;
  }
  const df = n - 2;
  const s2 = Math.max(0, ssr / df);
  const sResid = Math.sqrt(s2);
  const seBeta = Math.sqrt(s2 / sxx);
  const seAlpha = Math.sqrt(s2 * (1 / n + (meanX * meanX) / sxx));
  const tStat = seBeta > 1e-14 ? beta / seBeta : 0;
  const pValue = seBeta > 1e-14 ? tDistTwoTailedP(tStat, df) : 1;
  const r2 = syy > 1e-14 ? Math.max(0, Math.min(1, 1 - ssr / syy)) : 0;
  const r = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  const adjR2 = n > 2 ? 1 - ((1 - r2) * (n - 1)) / (n - 2) : r2;
  const fStat = tStat * tStat;
  return { n, alpha, beta, seAlpha, seBeta, tStat, pValue, r, r2, adjR2, fStat, sResid, meanX, sxx, df };
}

function welchTwoSampleTTestP(g1: number[], g2: number[]): { t: number; df: number; p: number } {
  const s1 = computeDescriptives(g1);
  const s2 = computeDescriptives(g2);
  if (s1.n < 2 || s2.n < 2) return { t: 0, df: 1, p: 1 };
  const v1 = (s1.sd * s1.sd) / s1.n;
  const v2 = (s2.sd * s2.sd) / s2.n;
  const denom = Math.sqrt(v1 + v2);
  if (denom <= 1e-14) return { t: 0, df: s1.n + s2.n - 2, p: 1 };
  const t = (s1.mean - s2.mean) / denom;
  const dfNum = (v1 + v2) * (v1 + v2);
  const dfDen = (v1 * v1) / (s1.n - 1) + (v2 * v2) / (s2.n - 1);
  const df = dfDen > 1e-14 ? dfNum / dfDen : s1.n + s2.n - 2;
  return { t, df, p: tDistTwoTailedP(t, df) };
}

/**
 * Spreadsheet T.TEST(array1, array2, tails, type): tails 1 or 2; type 1 = paired, 2 = equal variance, 3 = Welch.
 * Returns null when the arguments are invalid (the cell then shows #NUM!).
 */
export function spreadsheetTTest(g1: number[], g2: number[], tails: number, type: number): number | null {
  if (tails !== 1 && tails !== 2) return null;
  let t: number;
  let df: number;
  if (type === 1) {
    if (g1.length !== g2.length || g1.length < 2) return null;
    const d = computeDescriptives(g1.map((v, i) => v - g2[i]));
    if (d.sd <= 1e-14) return null;
    t = d.mean / (d.sd / Math.sqrt(d.n));
    df = d.n - 1;
  } else if (type === 2) {
    const a = computeDescriptives(g1);
    const b = computeDescriptives(g2);
    if (a.n < 2 || b.n < 2) return null;
    const sp2 = ((a.n - 1) * a.sd * a.sd + (b.n - 1) * b.sd * b.sd) / (a.n + b.n - 2);
    const se = Math.sqrt(sp2 * (1 / a.n + 1 / b.n));
    if (se <= 1e-14) return null;
    t = (a.mean - b.mean) / se;
    df = a.n + b.n - 2;
  } else if (type === 3) {
    const w = welchTwoSampleTTestP(g1, g2);
    t = w.t;
    df = w.df;
    if (g1.length < 2 || g2.length < 2) return null;
  } else {
    return null;
  }
  const two = tDistTwoTailedP(t, df);
  return tails === 2 ? two : two / 2;
}

// ============================================================================
// 6. Calc Spreadsheet Formula Engine
// ============================================================================

function colIdxToLabel(col: number): string {
  let n = col;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s || 'A';
}

function labelToColIdx(lbl: string): number {
  let col = 0;
  const up = lbl.toUpperCase().trim();
  for (let i = 0; i < up.length; i++) {
    col = col * 26 + (up.charCodeAt(i) - 64);
  }
  return col;
}

function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  return { col: labelToColIdx(m[1]), row: parseInt(m[2], 10) };
}

function splitTopLevelArgs(argStr: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inQuotes = false;
  let cur = '';
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === '"') inQuotes = !inQuotes;
    if (!inQuotes) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if ((ch === ',' || ch === ';') && depth === 0) {
        out.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim().length > 0) out.push(cur.trim());
  return out;
}

export function evaluateSpreadsheetGrid(state: CalcState): Record<string, string> {
  const memo: Record<string, string> = {};
  const visiting = new Set<string>();

  const evalCell = (r: number, c: number): string => {
    const key = `${r}:${c}`;
    if (key in memo) return memo[key];
    if (visiting.has(key)) return '#CYCLE!';
    const raw = (state.cells[key] ?? '').trim();
    if (!raw.startsWith('=')) {
      memo[key] = raw;
      return raw;
    }
    visiting.add(key);
    const res = evalExpr(raw.slice(1).trim());
    visiting.delete(key);
    memo[key] = res;
    return res;
  };

  const expandNumericRange = (token: string): number[] => {
    const parts = token.split(':');
    if (parts.length === 2) {
      const a = parseCellRef(parts[0]);
      const b = parseCellRef(parts[1]);
      if (a && b) {
        const r1 = Math.min(a.row, b.row);
        const r2 = Math.max(a.row, b.row);
        const c1 = Math.min(a.col, b.col);
        const c2 = Math.max(a.col, b.col);
        const nums: number[] = [];
        for (let rr = r1; rr <= r2; rr++) {
          for (let cc = c1; cc <= c2; cc++) {
            const v = Number(evalCell(rr, cc));
            if (Number.isFinite(v) && evalCell(rr, cc) !== '') nums.push(v);
          }
        }
        return nums;
      }
    }
    const single = parseCellRef(token);
    if (single) {
      const sv = evalCell(single.row, single.col);
      const nv = Number(sv);
      return sv !== '' && Number.isFinite(nv) ? [nv] : [];
    }
    const val = Number(evalExpr(token));
    return Number.isFinite(val) ? [val] : [];
  };

  const evalArith = (expr: string): number => {
    // Replace cell references with their evaluated numeric values
    const substituted = expr.replace(/\$?[A-Za-z]+\$?\d+/g, (match) => {
      const ref = parseCellRef(match);
      if (!ref) return '0';
      const v = Number(evalCell(ref.row, ref.col));
      return Number.isFinite(v) ? String(v) : '0';
    });
    // Safe recursive-descent arithmetic parser (+, -, *, /, ^, parentheses)
    let pos = 0;
    const s = substituted.replace(/\s+/g, '');
    const parseAddSub = (): number => {
      let left = parseMulDiv();
      while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
        const op = s[pos++];
        const right = parseMulDiv();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };
    const parseMulDiv = (): number => {
      let left = parsePow();
      while (pos < s.length && (s[pos] === '*' || s[pos] === '/')) {
        const op = s[pos++];
        const right = parsePow();
        left = op === '*' ? left * right : Math.abs(right) > 1e-15 ? left / right : NaN;
      }
      return left;
    };
    const parsePow = (): number => {
      let base = parseUnary();
      if (pos < s.length && s[pos] === '^') {
        pos++;
        const exp = parsePow();
        base = Math.pow(base, exp);
      }
      return base;
    };
    const parseUnary = (): number => {
      if (s[pos] === '+') {
        pos++;
        return parseUnary();
      }
      if (s[pos] === '-') {
        pos++;
        return -parseUnary();
      }
      if (s[pos] === '(') {
        pos++;
        const val = parseAddSub();
        if (s[pos] === ')') pos++;
        return val;
      }
      const start = pos;
      while (pos < s.length && /[0-9.eE]/.test(s[pos])) {
        pos++;
        if ((s[pos - 1] === 'e' || s[pos - 1] === 'E') && (s[pos] === '+' || s[pos] === '-')) pos++;
      }
      return parseFloat(s.slice(start, pos));
    };
    return parseAddSub();
  };

  const evalCondition = (cond: string): boolean => {
    const ops = ['>=', '<=', '<>', '!=', '=', '>', '<'];
    for (const op of ops) {
      const idx = cond.indexOf(op);
      if (idx > 0) {
        const lhsRaw = evalExpr(cond.slice(0, idx).trim());
        const rhsRaw = evalExpr(cond.slice(idx + op.length).trim());
        const ln = Number(lhsRaw);
        const rn = Number(rhsRaw);
        const bothNum = lhsRaw !== '' && rhsRaw !== '' && Number.isFinite(ln) && Number.isFinite(rn);
        switch (op) {
          case '>=': return bothNum ? ln >= rn : lhsRaw >= rhsRaw;
          case '<=': return bothNum ? ln <= rn : lhsRaw <= rhsRaw;
          case '<>':
          case '!=': return bothNum ? Math.abs(ln - rn) > 1e-12 : lhsRaw !== rhsRaw;
          case '=': return bothNum ? Math.abs(ln - rn) <= 1e-12 : lhsRaw === rhsRaw;
          case '>': return bothNum ? ln > rn : lhsRaw > rhsRaw;
          case '<': return bothNum ? ln < rn : lhsRaw < rhsRaw;
          default: return false;
        }
      }
    }
    return Boolean(Number(evalExpr(cond)));
  };

  const evalExpr = (expr: string): string => {
    const trimmed = expr.trim();
    if (/^".*"$/.test(trimmed)) return trimmed.slice(1, -1);

    // Check top-level function call FUNC(...)
    const fnMatch = /^([A-Za-z][A-Za-z0-9._]*)\(([\s\S]*)\)$/.exec(trimmed);
    if (fnMatch) {
      // Verify parentheses balance to end
      const body = fnMatch[2];
      let depth = 0;
      let balanced = true;
      for (let i = 0; i < body.length; i++) {
        if (body[i] === '(') depth++;
        else if (body[i] === ')') {
          depth--;
          if (depth < 0) {
            balanced = false;
            break;
          }
        }
      }
      if (balanced && depth === 0) {
        const fn = fnMatch[1].toUpperCase();
        const args = splitTopLevelArgs(body);
        const allNums = () => args.flatMap((a) => expandNumericRange(a));

        switch (fn) {
          case 'SUM': {
            const ns = allNums();
            const total = ns.reduce((a, b) => a + b, 0);
            return Number.isInteger(total) ? String(total) : fmtNum(total, 3);
          }
          case 'COUNT':
          case 'COUNTA': {
            return String(allNums().length);
          }
          case 'AVERAGE':
          case 'MEAN': {
            const d = computeDescriptives(allNums());
            return d.n > 0 ? fmtNum(d.mean, 3) : '#DIV/0!';
          }
          case 'MEDIAN': {
            const d = computeDescriptives(allNums());
            return d.n > 0 ? fmtNum(d.median, 3) : '#N/A';
          }
          case 'STDEV':
          case 'STDEV.S': {
            const d = computeDescriptives(allNums());
            return d.n > 1 ? fmtNum(d.sd, 3) : '#DIV/0!';
          }
          case 'SE': {
            const d = computeDescriptives(allNums());
            return d.n > 1 ? fmtNum(d.se, 3) : '#DIV/0!';
          }
          case 'MIN': {
            const d = computeDescriptives(allNums());
            return d.n > 0 ? fmtNum(d.min, 3) : '#N/A';
          }
          case 'MAX': {
            const d = computeDescriptives(allNums());
            return d.n > 0 ? fmtNum(d.max, 3) : '#N/A';
          }
          case 'CORREL': {
            if (args.length < 2) return '#ARG!';
            const xs = expandNumericRange(args[0]);
            const ys = expandNumericRange(args[1]);
            const ols = computeOlsRegression(xs, ys);
            return ols ? fmtNum(ols.r, 4) : '#N/A';
          }
          case 'SLOPE': {
            if (args.length < 2) return '#ARG!';
            // Excel/Calc syntax: SLOPE(known_y's, known_x's)
            const ys = expandNumericRange(args[0]);
            const xs = expandNumericRange(args[1]);
            const ols = computeOlsRegression(xs, ys);
            return ols ? fmtNum(ols.beta, 4) : '#N/A';
          }
          case 'INTERCEPT': {
            if (args.length < 2) return '#ARG!';
            const ys = expandNumericRange(args[0]);
            const xs = expandNumericRange(args[1]);
            const ols = computeOlsRegression(xs, ys);
            return ols ? fmtNum(ols.alpha, 4) : '#N/A';
          }
          case 'RSQ': {
            if (args.length < 2) return '#ARG!';
            const xs = expandNumericRange(args[0]);
            const ys = expandNumericRange(args[1]);
            const ols = computeOlsRegression(xs, ys);
            return ols ? fmtNum(ols.r2, 4) : '#N/A';
          }
          case 'T.TEST':
          case 'TTEST': {
            // Same signature as Excel and LibreOffice: T.TEST(array1, array2, tails, type).
            if (args.length !== 4) return '#ARG!';
            const g1 = expandNumericRange(args[0]);
            const g2 = expandNumericRange(args[1]);
            const p = spreadsheetTTest(g1, g2, Number(evalExpr(args[2])), Number(evalExpr(args[3])));
            return p === null ? '#NUM!' : fmtNum(p, 4);
          }
          case 'NPV': {
            if (args.length < 2) return '#ARG!';
            const rate = Number(evalExpr(args[0]));
            const cfs = args.slice(1).flatMap((a) => expandNumericRange(a));
            if (!Number.isFinite(rate) || rate <= -1) return '#VALUE!';
            let npv = 0;
            for (let t = 0; t < cfs.length; t++) {
              npv += cfs[t] / Math.pow(1 + rate, t + 1);
            }
            return fmtNum(npv, 2);
          }
          case 'IF': {
            if (args.length < 2) return '#ARG!';
            const ok = evalCondition(args[0]);
            const branch = ok ? args[1] : args[2] ?? '""';
            return evalExpr(branch);
          }
          default:
            return `#NAME?(${fn})`;
        }
      }
    }

    const singleRef = parseCellRef(trimmed);
    if (singleRef) return evalCell(singleRef.row, singleRef.col);

    const numVal = evalArith(trimmed);
    return Number.isFinite(numVal) ? fmtNum(numVal, 3).replace(/\.?0+$/, '') || '0' : '#ERR!';
  };

  for (let r = 1; r <= state.rowCount; r++) {
    for (let c = 1; c <= state.colCount; c++) {
      evalCell(r, c);
    }
  }
  return memo;
}

// ============================================================================
// 7. Meta-Analysis (DerSimonian-Laird & Fixed), Egger, GRIM, StatCheck, Kappa & Power
// ============================================================================

interface ResolvedMetaStudy {
  id: string;
  label: string;
  subgroup: string;
  yi: number;
  sei: number;
  ciLow: number;
  ciHigh: number;
  weightPct: number;
}

interface MetaAnalysisOutput {
  k: number;
  studies: ResolvedMetaStudy[];
  pooled: number;
  sePooled: number;
  ciLow: number;
  ciHigh: number;
  zStat: number;
  pValue: number;
  qStat: number;
  qDf: number;
  qPValue: number;
  i2Pct: number;
  tau2: number;
  predLow: number;
  predHigh: number;
  eggerIntercept: number;
  eggerSe: number;
  eggerT: number;
  eggerP: number;
  leaveOneOut: { omittedLabel: string; pooled: number; ciLow: number; ciHigh: number; pValue: number; i2Pct: number; tau2: number }[];
}

function resolveHedgesGFromRaw(s: MetaStudyRow): { yi: number; sei: number } {
  if (s.inputMode === 'direct') {
    return { yi: s.yi, sei: Math.max(0.001, s.sei) };
  }
  const n1 = Math.max(2, s.n1);
  const n2 = Math.max(2, s.n2);
  const df = n1 + n2 - 2;
  const sp = Math.sqrt(((n1 - 1) * s.sd1 * s.sd1 + (n2 - 1) * s.sd2 * s.sd2) / df);
  if (sp <= 1e-12) return { yi: 0, sei: 0.2 };
  const d = (s.m1 - s.m2) / sp;
  const jCorr = 1 - 3 / (4 * df - 1);
  const g = jCorr * d;
  const varD = (n1 + n2) / (n1 * n2) + (d * d) / (2 * (n1 + n2));
  const seG = Math.sqrt(Math.max(1e-8, jCorr * jCorr * varD));
  return { yi: g, sei: seG };
}

export function runPoolCore(
  items: { id: string; label: string; subgroup: string; yi: number; sei: number }[],
  model: 'random_dl' | 'fixed_iv',
  nullValue: number
): Omit<MetaAnalysisOutput, 'eggerIntercept' | 'eggerSe' | 'eggerT' | 'eggerP' | 'leaveOneOut'> {
  const k = items.length;
  if (k === 0) {
    return {
      k: 0, studies: [], pooled: 0, sePooled: 0, ciLow: 0, ciHigh: 0, zStat: 0, pValue: 1,
      qStat: 0, qDf: 0, qPValue: 1, i2Pct: 0, tau2: 0, predLow: 0, predHigh: 0,
    };
  }
  const zCrit = 1.959964;
  const wFixed = items.map((it) => 1 / (it.sei * it.sei));
  const sumWF = wFixed.reduce((a, b) => a + b, 0);
  const sumWF2 = wFixed.reduce((a, b) => a + b * b, 0);
  const thetaFE = items.reduce((acc, it, idx) => acc + wFixed[idx] * it.yi, 0) / sumWF;

  const qStat = items.reduce((acc, it, idx) => acc + wFixed[idx] * Math.pow(it.yi - thetaFE, 2), 0);
  const qDf = Math.max(0, k - 1);
  const qPValue = qDf > 0 ? chi2PValue(qStat, qDf) : 1;
  const i2Pct = qStat > qDf && qStat > 0 ? ((qStat - qDf) / qStat) * 100 : 0;
  const cConst = sumWF - sumWF2 / sumWF;
  const tau2DL = qDf > 0 && cConst > 1e-12 ? Math.max(0, (qStat - qDf) / cConst) : 0;

  const tau2Used = model === 'random_dl' ? tau2DL : 0;
  const wStar = items.map((it) => 1 / (it.sei * it.sei + tau2Used));
  const sumWStar = wStar.reduce((a, b) => a + b, 0);
  const pooled = items.reduce((acc, it, idx) => acc + wStar[idx] * it.yi, 0) / sumWStar;
  const sePooled = 1 / Math.sqrt(sumWStar);
  const ciLow = pooled - zCrit * sePooled;
  const ciHigh = pooled + zCrit * sePooled;
  const zStat = (pooled - nullValue) / sePooled;
  const pValue = normTwoTailedP(zStat);

  const tPred = k >= 3 ? tCritTwoTailed(0.05, k - 2) : zCrit;
  const sdPred = Math.sqrt(sePooled * sePooled + tau2DL);
  const predLow = pooled - tPred * sdPred;
  const predHigh = pooled + tPred * sdPred;

  const studies: ResolvedMetaStudy[] = items.map((it, idx) => ({
    id: it.id,
    label: it.label,
    subgroup: it.subgroup,
    yi: it.yi,
    sei: it.sei,
    ciLow: it.yi - zCrit * it.sei,
    ciHigh: it.yi + zCrit * it.sei,
    weightPct: (wStar[idx] / sumWStar) * 100,
  }));

  return {
    k, studies, pooled, sePooled, ciLow, ciHigh, zStat, pValue,
    qStat, qDf, qPValue, i2Pct, tau2: tau2DL, predLow, predHigh,
  };
}

function computeMetaAnalysis(state: PrismaStatsState): MetaAnalysisOutput {
  const active = state.metaStudies
    .filter((s) => s.included)
    .map((s) => {
      const r = resolveHedgesGFromRaw(s);
      return {
        id: s.id,
        label: `${s.studyLabel} (${s.year})`,
        subgroup: s.subgroup,
        yi: r.yi,
        sei: r.sei,
      };
    });

  const core = runPoolCore(active, state.metaModel, state.metaNullValue);

  // Egger's funnel asymmetry regression: SND_i = yi/sei regressed on Prec_i = 1/sei
  // Intercept alpha tests asymmetry!
  let eggerIntercept = 0;
  let eggerSe = 0;
  let eggerT = 0;
  let eggerP = 1;
  if (active.length >= 3) {
    const prec = active.map((it) => 1 / it.sei);
    const snd = active.map((it) => it.yi / it.sei);
    const ols = computeOlsRegression(prec, snd);
    if (ols) {
      eggerIntercept = ols.alpha;
      eggerSe = ols.seAlpha;
      eggerT = eggerSe > 1e-12 ? eggerIntercept / eggerSe : 0;
      eggerP = eggerSe > 1e-12 ? tDistTwoTailedP(eggerT, ols.df) : 1;
    }
  }

  // Leave-one-out sensitivity
  const leaveOneOut = active.length >= 2
    ? active.map((omitted, idx) => {
        const subset = active.filter((_, j) => j !== idx);
        const subRes = runPoolCore(subset, state.metaModel, state.metaNullValue);
        return {
          omittedLabel: omitted.label,
          pooled: subRes.pooled,
          ciLow: subRes.ciLow,
          ciHigh: subRes.ciHigh,
          pValue: subRes.pValue,
          i2Pct: subRes.i2Pct,
          tau2: subRes.tau2,
        };
      })
    : [];

  return { ...core, eggerIntercept, eggerSe, eggerT, eggerP, leaveOneOut };
}

// --- GRIM Granularity Checker (Brown & Heathers 2017) ---
interface GrimAuditResult {
  n: number;
  items: number;
  reportedMean: string;
  decimals: number;
  applicable: boolean;
  consistent: boolean;
  matchingSums: number[];
  nearestPossible: string[];
}

export function checkGrim(n: number, items: number, meanStr: string): GrimAuditResult {
  const clean = meanStr.trim();
  const dotIdx = clean.indexOf('.');
  const decimals = dotIdx >= 0 ? clean.length - dotIdx - 1 : 0;
  const val = parseFloat(clean);
  const denom = Math.max(1, Math.round(n) * Math.max(1, Math.round(items)));
  const scale = Math.pow(10, decimals);
  const applicable = denom <= scale;
  if (!Number.isFinite(val) || n < 1) {
    return { n, items, reportedMean: clean, decimals, applicable: false, consistent: false, matchingSums: [], nearestPossible: [] };
  }
  const centerSum = Math.round(val * denom);
  const matchingSums: number[] = [];
  const nearestSet = new Set<string>();
  for (let s = Math.max(0, centerSum - 2); s <= centerSum + 2; s++) {
    const exactMean = s / denom;
    const roundedHalfUp = (Math.round((exactMean + 1e-12) * scale) / scale).toFixed(decimals);
    const roundedHalfDown = (Math.ceil(exactMean * scale - 0.5 - 1e-12) / scale).toFixed(decimals);
    nearestSet.add(roundedHalfUp);
    if (roundedHalfUp === val.toFixed(decimals) || roundedHalfDown === val.toFixed(decimals)) {
      matchingSums.push(s);
    }
  }
  return {
    n,
    items,
    reportedMean: val.toFixed(decimals),
    decimals,
    applicable,
    consistent: matchingSums.length > 0,
    matchingSums,
    nearestPossible: Array.from(nearestSet).slice(0, 4),
  };
}

// --- StatCheck Exact p-Value Consistency Auditor ---
interface StatCheckHit {
  rawMatch: string;
  testType: 't' | 'F' | 'r' | 'χ²' | 'z';
  dfLabel: string;
  statVal: number;
  reportedOp: '=' | '<' | '>';
  reportedP: number;
  exactP: number;
  minBoundP: number;
  maxBoundP: number;
  verdict: 'Consistent' | 'Minor Discrepancy' | 'GROSS DECISION ERROR';
}

function countDecimals(numStr: string): number {
  const clean = numStr.trim().replace(/^[+-]/, '');
  const idx = clean.indexOf('.');
  return idx >= 0 ? clean.length - idx - 1 : 0;
}

function runStatCheckOnText(text: string): StatCheckHit[] {
  const hits: StatCheckHit[] = [];
  const alpha = 0.05;

  const evaluateHit = (
    rawMatch: string,
    testType: StatCheckHit['testType'],
    dfLabel: string,
    statStr: string,
    opStr: string,
    pStr: string,
    computeP: (statAbs: number) => number
  ) => {
    const statVal = parseFloat(statStr);
    const reportedP = parseFloat(pStr);
    if (!Number.isFinite(statVal) || !Number.isFinite(reportedP)) return;
    const dec = countDecimals(statStr);
    const halfUnit = 0.5 * Math.pow(10, -dec);
    const absS = Math.abs(statVal);
    const exactP = computeP(absS);
    const pLowStat = computeP(Math.max(0, absS - halfUnit));
    const pHighStat = computeP(absS + halfUnit);
    const minBoundP = Math.min(pLowStat, pHighStat);
    const maxBoundP = Math.max(pLowStat, pHighStat);

    const pDec = countDecimals(pStr);
    const pHalf = 0.5 * Math.pow(10, -pDec);
    const reportedOp: '=' | '<' | '>' = opStr === '<' ? '<' : opStr === '>' ? '>' : '=';

    let isConsistent = false;
    if (reportedOp === '=') {
      isConsistent = reportedP + pHalf >= minBoundP - 1e-6 && reportedP - pHalf <= maxBoundP + 1e-6;
    } else if (reportedOp === '<') {
      isConsistent = minBoundP < reportedP + 1e-6;
    } else {
      isConsistent = maxBoundP > reportedP - 1e-6;
    }

    const claimedSig =
      (reportedOp === '<' && reportedP <= alpha) ||
      (reportedOp === '=' && reportedP < alpha);
    const trulySig = exactP < alpha;
    const decisionFlip = !isConsistent && claimedSig !== trulySig;

    hits.push({
      rawMatch,
      testType,
      dfLabel,
      statVal,
      reportedOp,
      reportedP,
      exactP,
      minBoundP,
      maxBoundP,
      verdict: isConsistent ? 'Consistent' : decisionFlip ? 'GROSS DECISION ERROR' : 'Minor Discrepancy',
    });
  };

  // 1. t(df) = val, p [=< >] pval
  const tRe = /\bt\s*\(\s*(\d+(?:\.\d+)?)\s*\)\s*=\s*([+-]?\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(\d*\.?\d+)/gi;
  let m: RegExpExecArray | null;
  while ((m = tRe.exec(text)) !== null) {
    const df = parseFloat(m[1]);
    evaluateHit(m[0], 't', String(df), m[2], m[3], m[4], (s) => tDistTwoTailedP(s, df));
  }

  // 2. F(df1, df2) = val, p [=< >] pval
  const fRe = /\bF\s*\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)\s*=\s*(\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(\d*\.?\d+)/gi;
  while ((m = fRe.exec(text)) !== null) {
    const df1 = parseFloat(m[1]);
    const df2 = parseFloat(m[2]);
    evaluateHit(m[0], 'F', `${df1}, ${df2}`, m[3], m[4], m[5], (s) => fDistPValue(s, df1, df2));
  }

  // 3. r(df) = val, p [=< >] pval
  const rRe = /\br\s*\(\s*(\d+)\s*\)\s*=\s*([+-]?\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(\d*\.?\d+)/gi;
  while ((m = rRe.exec(text)) !== null) {
    const df = parseInt(m[1], 10);
    evaluateHit(m[0], 'r', String(df), m[2], m[3], m[4], (s) => correlTwoTailedP(Math.min(0.9999, s), df));
  }

  // 4. chi2 / χ²(df) = val, p [=< >] pval
  const chiRe = /(?:χ²|χ2|chi2|chi-square)\s*\(\s*(\d+)(?:\s*,\s*N\s*=\s*\d+)?\s*\)\s*=\s*(\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(\d*\.?\d+)/gi;
  while ((m = chiRe.exec(text)) !== null) {
    const df = parseInt(m[1], 10);
    evaluateHit(m[0], 'χ²', String(df), m[2], m[3], m[4], (s) => chi2PValue(s, df));
  }

  // 5. z = val, p [=< >] pval
  const zRe = /\bz\s*=\s*([+-]?\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(\d*\.?\d+)/gi;
  while ((m = zRe.exec(text)) !== null) {
    evaluateHit(m[0], 'z', '∞', m[1], m[2], m[3], (s) => normTwoTailedP(s));
  }

  return hits;
}

// --- Cohen's Kappa & PABAK ---
interface KappaStats {
  total: number;
  po: number;
  pe: number;
  kappa: number;
  seKappa: number;
  ciLow: number;
  ciHigh: number;
  pabak: number;
  prevalenceIdx: number;
  biasIdx: number;
  benchmark: string;
}

export function computeCohensKappa(a: number, b: number, c: number, d: number): KappaStats {
  const total = Math.max(1, a + b + c + d);
  const po = (a + d) / total;
  const pR1Inc = (a + b) / total;
  const pR2Inc = (a + c) / total;
  const pR1Exc = (c + d) / total;
  const pR2Exc = (b + d) / total;
  const pe = pR1Inc * pR2Inc + pR1Exc * pR2Exc;
  const denom = Math.max(1e-9, 1 - pe);
  const kappa = pe >= 0.999999 ? 1 : (po - pe) / denom;
  const seKappa = Math.sqrt(Math.max(0, (po * (1 - po)) / (total * denom * denom)));
  const ciLow = Math.max(-1, kappa - 1.959964 * seKappa);
  const ciHigh = Math.min(1, kappa + 1.959964 * seKappa);
  const pabak = 2 * po - 1;
  const prevalenceIdx = Math.abs(a - d) / total;
  const biasIdx = Math.abs(b - c) / total;
  const benchmark =
    kappa >= 0.81 ? 'Almost Perfect (0.81–1.00)' :
    kappa >= 0.61 ? 'Substantial (0.61–0.80)' :
    kappa >= 0.41 ? 'Moderate (0.41–0.60)' :
    kappa >= 0.21 ? 'Fair (0.21–0.40)' : 'Slight / Poor (< 0.21)';
  return { total, po, pe, kappa, seKappa, ciLow, ciHigh, pabak, prevalenceIdx, biasIdx, benchmark };
}

// --- Statistical Power & A-Priori Sample Size ---
function computePowerAtN(
  kind: 'ttest2' | 'correl' | 'mult_reg',
  totalN: number,
  effect: number,
  alpha: number,
  predictors: number
): number {
  const eff = Math.max(0.01, Math.abs(effect));
  if (kind === 'ttest2') {
    const nPerGroup = totalN / 2;
    if (nPerGroup <= 2) return alpha;
    const df = Math.max(2, totalN - 2);
    const tCrit = tCritTwoTailed(alpha, df);
    const ncp = eff * Math.sqrt(nPerGroup / 2);
    return Math.min(0.9999, Math.max(alpha, 1 - normCdf(tCrit - ncp) + normCdf(-tCrit - ncp)));
  }
  if (kind === 'correl') {
    if (totalN <= 4) return alpha;
    const rc = Math.min(0.99, eff);
    const zr = 0.5 * Math.log((1 + rc) / (1 - rc));
    const zCrit = Math.abs(normInv(1 - alpha / 2));
    const ncp = zr * Math.sqrt(totalN - 3);
    return Math.min(0.9999, Math.max(alpha, 1 - normCdf(zCrit - ncp) + normCdf(-zCrit - ncp)));
  }
  // Multiple regression Cohen's f^2 with u predictors
  const u = Math.max(1, Math.round(predictors));
  const df2 = totalN - u - 1;
  if (df2 <= 2) return alpha;
  const lambda = eff * totalN;
  // Normal approximation to noncentral F(u, df2, lambda)
  const zCrit = Math.abs(normInv(1 - alpha));
  const meanApprox = Math.sqrt(Math.max(0, 2 * (u + lambda) - (u + 2 * lambda) / (u + lambda)));
  const critApprox = Math.sqrt(Math.max(0, 2 * u - 1)) + zCrit;
  return Math.min(0.9999, Math.max(alpha, normCdf(meanApprox - critApprox)));
}

function solveRequiredSampleSize(
  kind: 'ttest2' | 'correl' | 'mult_reg',
  effect: number,
  alpha: number,
  targetPower: number,
  predictors: number
): number {
  const minN = kind === 'mult_reg' ? predictors + 6 : 8;
  for (let n = minN; n <= 5000; n += kind === 'ttest2' ? 2 : 1) {
    if (computePowerAtN(kind, n, effect, alpha, predictors) >= targetPower) {
      return n;
    }
  }
  return 5000;
}

// --- Universal Effect-Size Converter ---
interface ConvertedEffects {
  d: number;
  g: number;
  r: number;
  r2: number;
  or: number;
  logOr: number;
  cles: number;
  nnt: number;
}

function convertEffectSizes(
  sourceKind: PrismaStatsState['convSourceKind'],
  val: number,
  sampleN: number
): ConvertedEffects {
  const n = Math.max(6, sampleN);
  const jCorr = 1 - 3 / (4 * (n - 2) - 1);
  const piOverRoot3 = Math.PI / Math.sqrt(3);
  let d = 0;
  switch (sourceKind) {
    case 'd':
      d = val;
      break;
    case 'g':
      d = val / jCorr;
      break;
    case 'r': {
      const rc = Math.max(-0.995, Math.min(0.995, val));
      d = (2 * rc) / Math.sqrt(1 - rc * rc);
      break;
    }
    case 'r2': {
      const r2c = Math.max(0, Math.min(0.99, val));
      const rPos = Math.sqrt(r2c);
      d = (2 * rPos) / Math.sqrt(1 - r2c);
      break;
    }
    case 'or': {
      const orc = Math.max(0.001, val);
      d = Math.log(orc) / piOverRoot3;
      break;
    }
    case 'logor':
      d = val / piOverRoot3;
      break;
  }
  const g = d * jCorr;
  const r = d / Math.sqrt(d * d + 4);
  const r2 = r * r;
  const logOr = d * piOverRoot3;
  const or = Math.exp(Math.max(-10, Math.min(10, logOr)));
  const cles = normCdf(d / Math.SQRT2);
  const cer = 0.2;
  const eer = normCdf(d + normInv(cer));
  const ard = Math.abs(eer - cer);
  const nnt = ard > 1e-5 ? 1 / ard : 999;
  return { d, g, r, r2, or, logOr, cles, nnt };
}

// ============================================================================
// 8. Browser File Download & 2x PNG Rasterization Utilities
// ============================================================================

function triggerBlobDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function downloadSvgAsPng(svgMarkup: string, filename: string, onToast: (msg: string) => void): void {
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const scale = 2;
    const w = (img.naturalWidth || 760) * scale;
    const h = (img.naturalHeight || 440) * scale;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    if (g) {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h);
      g.drawImage(img, 0, 0, w, h);
      canvas.toBlob((pngBlob) => {
        if (!pngBlob) return;
        const pngUrl = URL.createObjectURL(pngBlob);
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(pngUrl), 1500);
        onToast(`Exported 2x Retina PNG: ${filename}`);
      }, 'image/png');
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    onToast('PNG rasterization unavailable in headless frame; use SVG download.');
  };
  img.src = url;
}

// ============================================================================
// 9. Academic Writer Pro: Templates, Phrasebank, Citations, Diagnostics & Exports
// ============================================================================

interface WriterTemplateMeta {
  id: WriterTemplateId;
  label: string;
  defaultTargetWords: number;
  defaultCiteStyle: CitationStyleId;
  latexClass: string;
  summary: string;
  starterSections: (c1: string, c2: string) => string;
}

const WRITER_TEMPLATES: readonly WriterTemplateMeta[] = [
  {
    id: 'abdc_amj',
    label: 'Academy of Management style (AMJ / AMR)',
    defaultTargetWords: 10000,
    defaultCiteStyle: 'amj',
    latexClass: '\\documentclass[12pt,letterpaper]{article}\n\\usepackage{setspace}\\doublespacing',
    summary: 'Double-spaced serif, strong theoretical tension, explicit H1–H3 hypotheses & managerial implications.',
    starterSections: (_c1, _c2) =>
      `# 1. Introduction\n\nWhy do firms with similar strategic resources diverge in innovation yield [@citekey]? Addressing this tension...\n\n# 2. Theory and Hypotheses\n\n**Hypothesis 1:** *Codified synthesis intensity positively moderates R&D productivity.*\n\n# 3. Methods & Empirical Sample\n\nFollowing longitudinal panel conventions [@citekey], we analyze...\n\n# 4. Results\n\n$$Y_{it} = \\alpha_i + \\lambda_t + \\beta D_{it} + \\varepsilon_{it}$$\n\n# 5. Discussion & Managerial Implications\n\nOur findings advance organizational learning theory in three ways.`,
  },
  {
    id: 'apa7',
    label: 'APA 7th Edition Psychology',
    defaultTargetWords: 7500,
    defaultCiteStyle: 'apa7',
    latexClass: '\\documentclass[man,floatsintext]{apa7}',
    summary: 'APA 7th IMRaD structure (Participants, Design, Materials, Procedure, Transparency & Openness).',
    starterSections: (_c1, _c2) =>
      `# Introduction\n\nCognitive load during complex evidence evaluation shapes judgment accuracy [@citekey].\n\n# Method\n\n## Participants and Power Justification\nA-priori power analysis ($d = 0.50, \\alpha = .05, 1-\\beta = .80$) indicated $N = 128$ [@citekey].\n\n## Measures and Procedure\nParticipants completed two counterbalanced synthesis tasks.\n\n# Results\n\nStructured tables reduced judgment error, $t(126) = 3.42, p < .001, d = 0.61$.\n\n# Discussion\n\n Constraints on generality and boundary conditions are discussed.`,
  },
  {
    id: 'aer',
    label: 'American Economic Review (AER)',
    defaultTargetWords: 11000,
    defaultCiteStyle: 'chicago',
    latexClass: '\\documentclass[AER]{AEA}',
    summary: 'Identification-first economics structure: Institutional Background, Econometric Model, Main Estimates, Mechanisms.',
    starterSections: (_c1, _c2) =>
      `# I. Introduction\n\nEstimating causal returns to organizational practices requires exogenous variation [@citekey].\n\n# II. Institutional Setting and Data\n\nWe merge administrative patent records with staggered R&D tax-documentation mandates.\n\n# III. Empirical Framework\n\n$$Y_{it} = \\alpha_i + \\lambda_t + \\sum_{k \\neq -1} \\delta_k \\mathbb{1}[t - E_i = k] + \\varepsilon_{it}$$\n\n# IV. Main Estimates and Event-Study Pre-Trends\n\nPre-treatment coefficients are jointly indistinguishable from zero ($F = 0.48, p = .79$).\n\n# V. Conclusion`,
  },
  {
    id: 'ieee',
    label: 'IEEE Two-Column Conference / Transactions',
    defaultTargetWords: 6000,
    defaultCiteStyle: 'ieee',
    latexClass: '\\documentclass[conference]{IEEEtran}',
    summary: 'Live two-column conference layout, Roman section headings, bracketed [1] numbered citations.',
    starterSections: (_c1, _c2) =>
      `# I. Introduction\n\nHigh-throughput literature synthesis pipelines require calibrated retrieval and verification [@citekey].\n\n# II. System Architecture & Formulation\n\nLet precision weight $w_i = (\\sigma_i^2 + \\hat{\\tau}^2)^{-1}$ [@citekey]:\n\n$$\\hat{\\theta} = \\frac{\\sum_{i=1}^{k} w_i y_i}{\\sum_{i=1}^{k} w_i}$$\n\n# III. Experimental Evaluation\n\nAcross 12 benchmark corpora, recall@50 improves by 18.4%.\n\n# IV. Conclusion`,
  },
  {
    id: 'nature',
    label: 'Nature / Science Brief',
    defaultTargetWords: 3000,
    defaultCiteStyle: 'nature',
    latexClass: '\\documentclass[10pt]{article} % Nature Brief',
    summary: 'High-impact concise report: bold summary lead, streamlined main findings, superscript references, Methods last.',
    starterSections: (_c1, _c2) =>
      `# Main Report\n\n**Scientific output expands exponentially, yet quantitative synthesis remains largely manual [@citekey]. Here we show across 420 laboratories that precision-weighted synthesis protocols elevate citation-weighted discovery yield by 34%.**\n\nAcross eight replication cohorts, pooled transfer effects remain robust [@citekey].\n\n$$g = J(df) \\cdot \\frac{\\bar{X}_1 - \\bar{X}_2}{s_p}$$\n\n# Methods\n\nLongitudinal fixed-effects and DerSimonian–Laird estimators were pre-registered prior to data lock.`,
  },
  {
    id: 'misq',
    label: 'MIS Quarterly (Senior Scholars’ Basket IS)',
    defaultTargetWords: 9500,
    defaultCiteStyle: 'apa7',
    latexClass: '\\documentclass[12pt]{article} % MISQ Submission',
    summary: 'Sociotechnical IT artifact theorizing, research model, empirical validation & IS design principles.',
    starterSections: (_c1, _c2) =>
      `# 1. Introduction\n\nHow do epistemic IT artifacts reshape collective sensemaking in R&D organizations [@citekey]?\n\n# 2. Sociotechnical Theoretical Model\n\nWe conceptualize verification-aware synthesis systems as boundary objects [@citekey].\n\n# 3. Mixed-Methods Research Design\n\nStudy 1 analyzes panel telemetry; Study 2 conducts axial coding across five field sites.\n\n# 4. Implications for IS Theory and Design`,
  },
  {
    id: 'phd_chapter',
    label: 'PhD Dissertation Monograph Chapter',
    defaultTargetWords: 14000,
    defaultCiteStyle: 'harvard',
    latexClass: '\\documentclass[12pt,oneside]{book}',
    summary: 'Comprehensive doctoral chapter with Chapter Overview, Exhaustive Literature Matrix, Analytical Model & Chapter Bridge.',
    starterSections: (_c1, _c2) =>
      `# Chapter 2: Quantitative Synthesis and Organizational Absorptive Capacity\n\n> *"Cumulative science depends not merely on generating observations, but on disciplined synthesis."*\n\n## 2.1 Chapter Overview\nThis chapter develops the formal bridge between meta-analytic estimation [@citekey] and R&D resource allocation [@citekey].\n\n## 2.2 Critical Synthesis of Prior Streams\nWe synthesize 42 empirical studies spanning 1995–2026.\n\n## 2.3 Formal Analytical Model\n$$Y_{it} = \\alpha_i + \\lambda_t + \\beta D_{it} + \\varepsilon_{it}$$\n\n## 2.4 Summary and Bridge to Chapter 3`,
  },
];

const ACADEMIC_PHRASEBANK: readonly { category: string; phrases: readonly string[] }[] = [
  {
    category: '1. Establishing Research Territory',
    phrases: [
      'A central question in contemporary strategic and empirical scholarship concerns why organizations vary systematically in ',
      'Over the past two decades, a burgeoning stream of research has examined the institutional determinants of ',
      'Recent advances in quasi-experimental econometrics have renewed scholarly interest in the micro-foundations of ',
      'Understanding how decision-makers aggregate noisy signals lies at the heart of ',
      'Across science-based industries, resource allocation under epistemic uncertainty represents a foundational challenge.',
    ],
  },
  {
    category: '2. Identifying a Gap',
    phrases: [
      'Despite substantial progress, extant literature remains largely silent on the mechanisms through which ',
      'However, prior empirical investigations have predominantly relied on cross-sectional proxies, leaving unresolved whether ',
      'Surprisingly little empirical attention has been devoted to disentangling selection effects from causal treatment gains in ',
      'Whereas theoretical accounts emphasize variance-weighted updating, empirical studies rarely observe internal synthesis routines directly.',
      'Consequently, an important tension persists between macro-level productivity trends and micro-level laboratory practices.',
    ],
  },
  {
    category: '3. Stating Contribution',
    phrases: [
      'This study makes three primary contributions to the intersection of innovation strategy and quantitative methodology.',
      'First, we advance theory by isolating the cognitive and procedural mechanisms linking codified synthesis to ',
      'Empirically, we assemble a novel longitudinal dataset that overcomes endogeneity limitations in prior work by ',
      'Our findings Bound and qualify prevailing assumptions by demonstrating when synthesis routines yield diminishing vs. super-additive returns.',
      'Methodologically, we introduce a reproducible verification protocol combining random-effects pooling with exact test-statistic auditing.',
    ],
  },
  {
    category: '4. Theorizing & Hypotheses',
    phrases: [
      'Building on this logic, we theorize that precision-weighted evidence synthesis attenuates confirmation bias during project selection.',
      'When environmental turbulence rises, the option value of pruning false-positive research leads increases correspondingly.',
      'Taken together, these arguments suggest a positive baseline relationship that is amplified in multi-site teams:',
      'Formally, holding total R&D expenditure and time-invariant firm heterogeneity constant, we hypothesize:',
      'Conversely, under routine incremental tasks, formalized synthesis overhead may yield negligible marginal benefit.',
    ],
  },
  {
    category: '5. Describing Empirical Strategy',
    phrases: [
      'To identify causal effects net of time-invariant unit heterogeneity and common macroeconomic shocks, we estimate a two-way fixed-effects specification:',
      'Standard errors are clustered at the firm level to accommodate arbitrary serial correlation within panels.',
      'We verify the plausibility of the parallel-trends assumption by estimating dynamic event-study leads and lags around adoption.',
      'To guard against omitted-variable bias from time-varying slack, we instrument adoption using staggered regulatory mandates.',
      'For meta-analytic pooling across heterogeneous cohorts, we employ the DerSimonian–Laird random-effects estimator alongside 95% prediction intervals.',
    ],
  },
  {
    category: '6. Discussing Findings',
    phrases: [
      'Consistent with Hypothesis 1, the estimated coefficient on synthesis intensity is positive, economically meaningful, and statistically precise.',
      'In practical terms, a one-standard-deviation increase in synthesis rigor corresponds to a 34% rise in forward-citation-weighted output.',
      'Notably, placebo regressions on routine administrative filings yield near-zero estimates, bolstering confidence against halo confounds.',
      'Viewed alongside prior findings, our estimates reconcile why raw R&D spending alone exhibits heterogeneous elasticity.',
      'Leave-one-out sensitivity checks confirm that no single cohort or industry drives the pooled inference.',
    ],
  },
  {
    category: '7. Acknowledging Limitations',
    phrases: [
      'Several boundary conditions warrant careful interpretation and point toward promising avenues for future inquiry.',
      'First, because our panel focuses on research-intensive enterprises, caution is warranted when extrapolating to service-oriented SMEs.',
      'Second, although our instrumental-variable estimates mitigate reverse causality, unobservable managerial foresight cannot be ruled out entirely.',
      'Future field experiments could fruitfully randomize synthesis templates at the project-intake stage to isolate behavioral micro-mechanisms.',
      'Finally, extending our protocol to multimodal clinical and qualitative corpora remains an exciting frontier.',
    ],
  },
  {
    category: '8. Responding Diplomatically to Reviewers',
    phrases: [
      'We sincerely thank the Reviewer for this constructive observation, which prompted us to sharpen both our theoretical framing and empirical checks.',
      'We agree that alternative explanations warrant rigorous testing. Accordingly, in Section 3.4 (Table 5), we estimated ',
      'Thank you for highlighting this ambiguity. We have rewritten Paragraphs 2–3 on p. 8 to define the construct boundaries explicitly.',
      'While archival constraints preclude observing individual lab hours directly, we constructed two complementary proxies that corroborate our main result.',
      'Following your helpful suggestion, we now report exact heterogeneity diagnostics (Q, I², τ², and 95% prediction intervals) across all specifications.',
    ],
  },
];

const KATEX_PALETTE_GROUPS: readonly { group: string; items: readonly { label: string; tex: string }[] }[] = [
  {
    group: 'Greek & Inference',
    items: [
      { label: 'α β γ θ', tex: '\\alpha, \\beta, \\gamma, \\theta' },
      { label: 'ε_it', tex: '\\varepsilon_{it}' },
      { label: 'σ² / τ²', tex: '\\sigma^2 + \\hat{\\tau}^2_{\\text{DL}}' },
      { label: 'β̂ ± 1.96 SE', tex: '\\hat{\\beta} \\pm 1.96 \\cdot \\text{SE}(\\hat{\\beta})' },
      { label: 'Φ(z)', tex: '\\Phi\\left(\\frac{x - \\mu}{\\sigma}\\right)' },
    ],
  },
  {
    group: 'Sums, Integrals & Matrix',
    items: [
      { label: '∑ w_i y_i', tex: '\\frac{\\sum_{i=1}^{k} w_i^* y_i}{\\sum_{i=1}^{k} w_i^*}' },
      { label: '∫ Density', tex: '\\int_{0}^{\\infty} f(x; \\theta)\\,dx = 1' },
      { label: 'E[Y | X]', tex: '\\mathbb{E}[Y_{it} \\mid D_{it}, \\mathbf{X}_{it}]' },
      { label: '2×2 Matrix', tex: '\\boldsymbol{\\Sigma} = \\begin{bmatrix} \\sigma_1^2 & \\rho\\sigma_1\\sigma_2 \\\\ \\rho\\sigma_1\\sigma_2 & \\sigma_2^2 \\end{bmatrix}' },
    ],
  },
  {
    group: 'Econometric Specifications',
    items: [
      { label: 'TWFE DiD', tex: 'Y_{it} = \\alpha_i + \\lambda_t + \\beta D_{it} + \\mathbf{X}^\\prime_{it}\\boldsymbol{\\gamma} + \\varepsilon_{it}' },
      { label: 'Event-Study', tex: 'Y_{it} = \\alpha_i + \\lambda_t + \\sum_{k \\neq -1} \\delta_k \\mathbb{1}[t - E_i = k] + \\varepsilon_{it}' },
      { label: '2SLS IV', tex: 'D_i = \\pi_0 + \\pi_1 Z_i + v_i, \\quad Y_i = \\beta_0 + \\beta_{\\text{2SLS}}\\widehat{D}_i + u_i' },
      { label: 'Hedges’ g', tex: 'g = \\left(1 - \\frac{3}{4(n_1 + n_2 - 2) - 1}\\right)\\frac{\\bar{X}_1 - \\bar{X}_2}{s_p}' },
      { label: 'Logit Odds', tex: '\\ln\\left(\\frac{P_i}{1 - P_i}\\right) = \\beta_0 + \\sum_{j=1}^{p} \\beta_j X_{ij}' },
    ],
  },
];

interface ResolvedBibEntry {
  citekey: string;
  docId: string | null;
  /** Parsed names when known; formatters use these. `authors` is the fallback text. */
  people?: PersonName[];
  /** True when the citekey is not in the library and nothing is known about it. */
  missing?: boolean;
  authors: string;
  shortAuthor: string;
  year: string;
  title: string;
  venue: string;
  doi: string | null;
  volume?: string;
  issue?: string;
  pages?: string;
}

const FALLBACK_SCHOLARLY_REFS: Record<string, Omit<ResolvedBibEntry, 'citekey' | 'docId'>> = {
  bloom2013management: {
    authors: 'Bloom, N., Eifert, B., Mahajan, A., McKenzie, D., & Roberts, J.',
    shortAuthor: 'Bloom et al.',
    year: '2013',
    title: 'Does Management Matter? Evidence from India',
    venue: 'Quarterly Journal of Economics',
    volume: '128',
    issue: '1',
    pages: '1–51',
    doi: '10.1093/qje/qjs044',
  },
  angrist2009mostly: {
    authors: 'Angrist, J. D., & Pischke, J.-S.',
    shortAuthor: 'Angrist & Pischke',
    year: '2009',
    title: 'Mostly Harmless Econometrics: An Empiricist’s Companion',
    venue: 'Princeton University Press',
    doi: '10.1515/9781400829828',
  },
  dersimonian1986meta: {
    authors: 'DerSimonian, R., & Laird, N.',
    shortAuthor: 'DerSimonian & Laird',
    year: '1986',
    title: 'Meta-Analysis in Clinical Trials',
    venue: 'Controlled Clinical Trials',
    volume: '7',
    issue: '3',
    pages: '177–188',
    doi: '10.1016/0197-2456(86)90046-2',
  },
};

function resolveCitekeyEntry(citekey: string, docs: DocRecord[]): ResolvedBibEntry {
  const cleanKey = citekey.replace(/^@/, '').trim();
  const found = docs.find((d) => d.citekey.toLowerCase() === cleanKey.toLowerCase());
  if (found) {
    const people = parseAuthors(found.authors_display);
    return {
      citekey: found.citekey,
      docId: found.id,
      people,
      authors: found.authors_display,
      shortAuthor: formatInTextAuthors(people) || found.title.split(/\s+/).slice(0, 3).join(' '),
      year: String(found.year ?? 'n.d.'),
      title: found.title,
      venue: found.venue,
      doi: found.doi,
      ...(getBibDetails(found.id) ?? {}),
    };
  }
  const fb = FALLBACK_SCHOLARLY_REFS[cleanKey];
  if (fb) {
    return { citekey: cleanKey, docId: null, ...fb };
  }
  // Unknown key: say so instead of inventing a reference.
  return {
    citekey: cleanKey,
    docId: null,
    missing: true,
    authors: '',
    shortAuthor: `@${cleanKey}?`,
    year: '',
    title: `Reference not found in your library: @${cleanKey}`,
    venue: '',
    doi: null,
  };
}

function extractCitedKeysInOrder(text: string): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  // A citekey follows "[@", "; @" or a space-preceded "@"; e-mail addresses (name@host) are skipped.
  const re = /(?:^|[\s[;(])@([A-Za-z0-9_:-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const k = m[1];
    if (!seen.has(k)) {
      seen.add(k);
      ordered.push(k);
    }
  }
  return ordered;
}

function formatInlineCitationCluster(
  keys: string[],
  style: CitationStyleId,
  docs: DocRecord[],
  keyOrderMap: Map<string, number>
): string {
  const entries = keys.map((k) => resolveCitekeyEntry(k, docs));
  switch (style) {
    case 'apa7':
      return `(${entries.map((e) => (e.missing ? e.shortAuthor : `${e.shortAuthor}, ${e.year || 'n.d.'}`)).join('; ')})`;
    case 'harvard':
      return `(${entries.map((e) => (e.missing ? e.shortAuthor : `${e.people ? formatInTextAuthors(e.people, 'and') : e.shortAuthor} ${e.year || 'n.d.'}`)).join('; ')})`;
    case 'amj':
      return `(${entries.map((e) => `${e.shortAuthor}, ${e.year}`).join('; ')})`;
    case 'chicago':
      return `(${entries.map((e) => `${e.shortAuthor} ${e.year}`).join('; ')})`;
    case 'ieee':
      return `[${entries.map((e) => keyOrderMap.get(e.citekey) ?? 1).join(', ')}]`;
    case 'nature':
      return `<sup>${entries.map((e) => keyOrderMap.get(e.citekey) ?? 1).join(',')}</sup>`;
    case 'biblatex':
      return `<code>\\autocite{${entries.map((e) => e.citekey).join(',')}}</code>`;
  }
}

function formatBibliographyEntryHtml(entry: ResolvedBibEntry, idx: number, style: CitationStyleId): string {
  if (entry.missing) return `<span class="aos-ref-missing">${escapeHtml(entry.title)}</span>`;
  const doiUrl = entry.doi ? `https://doi.org/${escapeHtml(entry.doi)}` : '';
  const nameStyle = style === 'biblatex' ? 'apa7' : style;
  const who = entry.people && entry.people.length ? formatReferenceAuthors(entry.people, nameStyle) : entry.authors;
  const a = escapeHtml(who);
  const t = escapeHtml(entry.title);
  const v = entry.venue ? `<em>${escapeHtml(entry.venue)}</em>` : '';
  const y = escapeHtml(entry.year || 'n.d.');
  const end = (s: string) => (/[.?!]$/.test(s) ? s : `${s}.`);
  const vol = escapeHtml(entry.volume || '');
  const iss = escapeHtml(entry.issue || '');
  const pg = escapeHtml(entry.pages || '');
  // APA / Harvard / AMJ: "Venue, 12(3), 45–67"
  const apaLoc = `${vol ? `, <em>${vol}</em>` : ''}${iss ? `(${iss})` : ''}${pg ? `, ${pg}` : ''}`;
  const plainLoc = `${vol ? `, ${vol}` : ''}${iss ? `(${iss})` : ''}${pg ? `, ${pg}` : ''}`;
  switch (style) {
    case 'apa7':
      return `${a ? `${end(a)} ` : ''}(${y}). ${end(escapeHtml(toSentenceCase(entry.title)))}${v ? ` ${v}${apaLoc}.` : ''}${doiUrl ? ` ${doiUrl}` : ''}`;
    case 'amj':
      return `${a ? `${end(a)} ` : ''}${y}. ${end(t)}${v ? ` ${v}${plainLoc}.` : ''}${doiUrl ? ` ${doiUrl}` : ''}`;
    case 'chicago':
      return `${a ? `${end(a)} ` : ''}${y}. &ldquo;${end(t)}&rdquo;${v ? ` ${v}${vol ? ` ${vol}` : ''}${iss ? ` (${iss})` : ''}${pg ? `: ${pg}` : ''}.` : ''}${doiUrl ? ` ${doiUrl}.` : ''}`;
    case 'harvard':
      return `${a ? `${a} ` : ''}(${y}) &lsquo;${t}&rsquo;${v ? `, ${v}${plainLoc}` : ''}.${doiUrl ? ` doi:${escapeHtml(entry.doi!)}.` : ''}`;
    case 'ieee':
      return `[${idx}] ${a ? `${a}, ` : ''}&ldquo;${t},&rdquo; ${v ? `${v}, ` : ''}${vol ? `vol. ${vol}, ` : ''}${iss ? `no. ${iss}, ` : ''}${pg ? `pp. ${pg}, ` : ''}${y}${entry.doi ? `, doi: ${escapeHtml(entry.doi)}` : ''}.`;
    case 'nature':
      return `${idx}. ${a ? `${a} ` : ''}${end(t)}${v ? ` ${v}` : ''}${vol ? ` <strong>${vol}</strong>` : ''}${pg ? `, ${pg}` : ''} (${y}).${doiUrl ? ` ${doiUrl}` : ''}`;
    case 'biblatex':
      {
        const type = inferBibType(entry.venue || '', '');
        const venueField = type === 'article' ? 'journaltitle' : type === 'inproceedings' ? 'booktitle' : type === 'book' ? 'publisher' : 'howpublished';
        const author = (entry.people ?? []).map((p) => (p.given ? `${p.family}, ${p.given}` : p.family)).join(' and ') || entry.authors;
        return `<code>@${type}{${escapeHtml(entry.citekey)}, author={${escapeHtml(author)}}, title={${t}}, ${venueField}={${escapeHtml(entry.venue)}}, date={${escapeHtml(entry.year)}}${vol ? `, volume={${vol}}` : ''}${iss ? `, number={${iss}}` : ''}${pg ? `, pages={${pg.replace('–', '--')}}` : ''}${entry.doi ? `, doi={${escapeHtml(entry.doi)}}` : ''}}</code>`;
      }
  }
}

function safeRenderKatex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), { displayMode, throwOnError: false, output: 'htmlAndMathml' });
  } catch {
    return `<code>${escapeHtml(tex)}</code>`;
  }
}

function renderRichScholarlyMarkdown(
  md: string,
  style: CitationStyleId,
  docs: DocRecord[],
  trackedChanges: TrackedChangeItem[]
): { bodyHtml: string; referencesHtml: string; orderedEntries: ResolvedBibEntry[] } {
  const keys = extractCitedKeysInOrder(md);
  const orderMap = new Map<string, number>();
  keys.forEach((k, idx) => orderMap.set(k, idx + 1));
  const orderedEntries = keys.map((k) => resolveCitekeyEntry(k, docs));
  if (style === 'apa7' || style === 'amj' || style === 'chicago' || style === 'harvard') {
    orderedEntries.sort((a, b) => a.authors.localeCompare(b.authors));
  }

  const formatLineInline = (rawLine: string): string => {
    // Protect math segments first
    const mathPlaceholders: string[] = [];
    const withMathTokens = rawLine.replace(/\$([^$\n]+)\$/g, (_, expr: string) => {
      const idx = mathPlaceholders.length;
      mathPlaceholders.push(safeRenderKatex(expr, false));
      return `@@MATH_${idx}@@`;
    });

    let html = escapeHtml(withMathTokens);
    // Bold & Italic
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

    // Bracketed citation clusters [@k1; @k2]
    html = html.replace(/\[((?:@[A-Za-z0-9_:-]+(?:\s*[;,]\s*)?)+)\]/g, (_, inner: string) => {
      const clusterKeys = Array.from(inner.matchAll(/@([A-Za-z0-9_:-]+)/g)).map((mm) => mm[1]);
      return formatInlineCitationCluster(clusterKeys, style, docs, orderMap);
    });
    // Bare @citekey
    html = html.replace(/@([A-Za-z0-9_:-]+)/g, (_, key: string) =>
      formatInlineCitationCluster([key], style, docs, orderMap)
    );

    // Highlight pending tracked insertions/deletions inline
    for (const tc of trackedChanges) {
      if (tc.status !== 'pending' || tc.text.length < 4) continue;
      const escapedTarget = escapeHtml(tc.text);
      if (tc.kind === 'insert' && html.includes(escapedTarget)) {
        html = html.replace(escapedTarget, `<span class="aos-ins" title="Inserted by ${escapeHtml(tc.author)}">${escapedTarget}</span>`);
      } else if (tc.kind === 'delete' && html.includes(escapedTarget)) {
        html = html.replace(escapedTarget, `<span class="aos-del" title="Marked for deletion by ${escapeHtml(tc.author)}">${escapedTarget}</span>`);
      }
    }

    // Restore math tokens
    html = html.replace(/@@MATH_(\d+)@@/g, (_, idxStr: string) => mathPlaceholders[Number(idxStr)] ?? '');
    return html;
  };

  // Handle display math blocks $$...$$
  const lines = md.split('\n');
  const outBlocks: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
      outBlocks.push(`<div style="margin:12px 0;text-align:center;">${safeRenderKatex(trimmed.slice(2, -2), true)}</div>`);
    } else if (trimmed.startsWith('### ')) {
      outBlocks.push(`<h4 style="margin:14px 0 6px;">${formatLineInline(trimmed.slice(4))}</h4>`);
    } else if (trimmed.startsWith('## ')) {
      outBlocks.push(`<h3 style="margin:16px 0 7px;">${formatLineInline(trimmed.slice(3))}</h3>`);
    } else if (trimmed.startsWith('# ')) {
      outBlocks.push(`<h2 style="margin:18px 0 8px;border-bottom:1px solid rgba(128,128,128,0.25);padding-bottom:3px;">${formatLineInline(trimmed.slice(2))}</h2>`);
    } else if (trimmed.startsWith('> ')) {
      outBlocks.push(`<blockquote style="margin:10px 0;padding:6px 12px;border-left:3px solid var(--q-link);opacity:0.92;">${formatLineInline(trimmed.slice(2))}</blockquote>`);
    } else {
      outBlocks.push(`<p style="margin:0 0 10px;">${formatLineInline(trimmed)}</p>`);
    }
  }

  const referencesHtml =
    orderedEntries.length === 0
      ? '<p class="aos-muted">No @citekey citations detected yet in manuscript body.</p>'
      : orderedEntries
          .map(
            (e, i) =>
              `<div style="margin-bottom:7px;padding-left:22px;text-indent:-22px;font-size:12.5px;">${formatBibliographyEntryHtml(e, i + 1, style)}</div>`
          )
          .join('');

  return { bodyHtml: outBlocks.join('\n'), referencesHtml, orderedEntries };
}

// --- Academic Style, Readability, Passive Voice & Hedging Diagnostics ---
interface ProseDiagnostics {
  words: number;
  chars: number;
  pagesEst: number;
  sentences: number;
  fleschEase: number;
  fkGrade: number;
  passiveSentences: string[];
  hedgingHits: { term: string; count: number; advice: string }[];
  sentenceWordCounts: number[];
}

function countEnglishSyllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const matches = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, matches ? matches.length : 1);
}

const HEDGING_LEXICON: readonly { term: string; re: RegExp; advice: string }[] = [
  { term: 'arguably', re: /\barguably\b/gi, advice: 'State the empirical basis directly instead of "arguably".' },
  { term: 'might possibly', re: /\bmight\s+possibly\b/gi, advice: 'Double hedge—use a single calibrated modal ("may").' },
  { term: 'somewhat', re: /\bsomewhat\b/gi, advice: 'Quantify the effect size rather than "somewhat".' },
  { term: 'it seems that', re: /\bit\s+seems\s+that\b/gi, advice: 'Replace with direct evidence ("Estimates indicate that...").' },
  { term: 'clearly / obviously', re: /\b(?:clearly|obviously)\b/gi, advice: 'Avoid rhetorical boosters; let test statistics speak.' },
  { term: 'very', re: /\bvery\b/gi, advice: 'Replace "very" with precise academic adjectives or magnitudes.' },
  { term: 'virtually', re: /\bvirtually\b/gi, advice: 'Specify exact coverage percentage.' },
];

function analyzeAcademicProse(markdown: string): ProseDiagnostics {
  const stripped = markdown
    .replace(/\$\$[\s\S]*?\$\$/g, ' equation ')
    .replace(/\$[^$\n]+\$/g, ' formula ')
    .replace(/^#+\s+/gm, '')
    .replace(/\[@[A-Za-z0-9_;:\s@-]+\]/g, '');
  const wordTokens = stripped.match(/[A-Za-z0-9'-]+/g) ?? [];
  // One shared counter with the Submission Desk so every surface reports the same word count.
  const words = countWordsShared(markdown);
  const chars = markdown.length;
  const pagesEst = Math.max(1, Math.ceil(words / 250));

  // Headings, list markers and blank lines end a sentence; headings are not prose and are skipped.
  const rawSentences = markdown
    .replace(/\$\$[\s\S]*?\$\$/g, ' equation ')
    .replace(/\$[^$\n]+\$/g, ' formula ')
    .replace(/^#+\s+.*$/gm, '\n')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '\n')
    .replace(/\[@[A-Za-z0-9_;:\s@-]+\]/g, '')
    .split(/(?<=[.!?])\s+|\n\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 6);
  const sentences = Math.max(1, rawSentences.length);
  const syllables = wordTokens.reduce((acc, w) => acc + countEnglishSyllables(w), 0);
  const wps = words / Math.max(1, sentences);
  const spw = syllables / Math.max(1, words);
  const fleschEase = words > 0 ? 206.835 - 1.015 * wps - 84.6 * spw : 0;
  const fkGrade = words > 0 ? Math.max(0, 0.39 * wps + 11.8 * spw - 15.59) : 0;

  const passiveRe = /\b(?:is|are|was|were|been|being|be)\s+(?:\w+ly\s+)?(?:\w+ed|paid|known|shown|found|held|made|given|taken|driven|seen|written)\b/i;
  const passiveSentences = rawSentences.filter((s) => passiveRe.test(s));

  const hedgingHits: { term: string; count: number; advice: string }[] = [];
  for (const h of HEDGING_LEXICON) {
    const matches = stripped.match(h.re);
    if (matches && matches.length > 0) {
      hedgingHits.push({ term: h.term, count: matches.length, advice: h.advice });
    }
  }

  const sentenceWordCounts = rawSentences.slice(0, 36).map((s) => (s.match(/\S+/g) ?? []).length);
  return { words, chars, pagesEst, sentences, fleschEase, fkGrade, passiveSentences, hedgingHits, sentenceWordCounts };
}

function renderTargetRingSvg(words: number, targetWords: number): string {
  const pct = Math.min(1, words / Math.max(100, targetWords));
  const r = 28;
  const circ = 2 * Math.PI * r;
  const dash = pct * circ;
  return `<svg width="74" height="74" viewBox="0 0 74 74" aria-label="Word Target Ring">
    <circle cx="37" cy="37" r="${r}" fill="none" stroke="rgba(128,128,128,0.22)" stroke-width="6"/>
    <circle cx="37" cy="37" r="${r}" fill="none" stroke="var(--q-link)" stroke-width="6"
      stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 37 37)"/>
    <text x="37" y="41" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">${Math.round(pct * 100)}%</text>
  </svg>`;
}

function renderSentenceSparklineSvg(counts: number[]): string {
  if (counts.length === 0) return '<div class="aos-muted">Write sentences to view rhythm sparkline.</div>';
  const w = 270;
  const h = 48;
  const maxC = Math.max(32, ...counts);
  const barW = Math.max(4, Math.floor((w - 8) / counts.length) - 2);
  const bars = counts
    .map((c, idx) => {
      const bh = Math.max(3, Math.round((c / maxC) * (h - 10)));
      const x = 4 + idx * (barW + 2);
      const y = h - 4 - bh;
      const color = c > 30 ? '#d97706' : c < 12 ? '#0ea5e9' : '#16a34a';
      return `<rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="1.5" fill="${color}"><title>Sentence ${idx + 1}: ${c} words</title></rect>`;
    })
    .join('');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Sentence length sparkline">${bars}</svg>`;
}

// --- Multi-Format Exporters (.fodt, .doc/.html, .tex, .typ, .md & R&R Letter) ---
function buildWriterFodtXml(w: WriterState, docs: DocRecord[]): string {
  const rendered = renderRichScholarlyMarkdown(w.bodyMarkdown, w.citationStyle, docs, w.trackedChanges);
  const paraBlocks = w.bodyMarkdown
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((line) => {
      const t = line.trim();
      if (t.startsWith('# ')) return `<text:h text:style-name="Heading_20_1" text:outline-level="1">${escapeXml(t.slice(2))}</text:h>`;
      if (t.startsWith('## ')) return `<text:h text:style-name="Heading_20_2" text:outline-level="2">${escapeXml(t.slice(3))}</text:h>`;
      return `<text:p text:style-name="Text_20_body">${escapeXml(t)}</text:p>`;
    })
    .join('\n      ');

  const bibParas = rendered.orderedEntries
    .map((e) => `<text:p text:style-name="Text_20_body">${escapeXml(`${e.authors} (${e.year}). ${e.title}. ${e.venue}.`)}</text:p>`)
    .join('\n      ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
  xmlns:dc="http://purl.org/dc/elements/1.1/"
  office:version="1.3"
  office:mimetype="application/vnd.oasis.opendocument.text">
  <office:meta>
    <dc:title>${escapeXml(w.title)}</dc:title>
    <dc:creator>${escapeXml(w.authors)}</dc:creator>
  </office:meta>
  <office:styles>
    <style:style style:name="Title" style:family="paragraph">
      <style:text-properties fo:font-size="18pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Heading_20_1" style:family="paragraph">
      <style:text-properties fo:font-size="14pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Heading_20_2" style:family="paragraph">
      <style:text-properties fo:font-size="12pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Text_20_body" style:family="paragraph">
      <style:paragraph-properties fo:line-height="180%" fo:margin-bottom="0.12in"/>
      <style:text-properties fo:font-family="Liberation Serif" fo:font-size="12pt"/>
    </style:style>
  </office:styles>
  <office:body>
    <office:text>
      <text:p text:style-name="Title">${escapeXml(w.title)}</text:p>
      <text:p text:style-name="Text_20_body">${escapeXml(w.authors)} — ${escapeXml(w.affiliation)}</text:p>
      <text:h text:style-name="Heading_20_2" text:outline-level="2">Abstract</text:h>
      <text:p text:style-name="Text_20_body">${escapeXml(w.abstractText)}</text:p>
      <text:p text:style-name="Text_20_body">Keywords: ${escapeXml(w.keywords)}</text:p>
      ${paraBlocks}
      <text:h text:style-name="Heading_20_1" text:outline-level="1">References</text:h>
      ${bibParas}
    </office:text>
  </office:body>
</office:document>`;
}

function buildWriterLatex(w: WriterState, docs: DocRecord[]): string {
  const tpl = WRITER_TEMPLATES.find((t) => t.id === w.templateId) ?? WRITER_TEMPLATES[0];
  const keys = extractCitedKeysInOrder(w.bodyMarkdown);
  const entries = keys.map((k) => resolveCitekeyEntry(k, docs));
  const texBody = w.bodyMarkdown
    .replace(/^# (.+)$/gm, '\\section{$1}')
    .replace(/^## (.+)$/gm, '\\subsection{$1}')
    .replace(/^### (.+)$/gm, '\\subsubsection{$1}')
    .replace(/\*\*([^*]+)\*\*/g, '\\textbf{$1}')
    .replace(/\*([^*]+)\*/g, '\\emph{$1}')
    .replace(/\[((?:@[A-Za-z0-9_:-]+(?:\s*[;,]\s*)?)+)\]/g, (_, inner: string) => {
      const ks = Array.from(inner.matchAll(/@([A-Za-z0-9_:-]+)/g)).map((m) => m[1]);
      return `\\cite{${ks.join(',')}}`;
    })
    .replace(/@([A-Za-z0-9_:-]+)/g, '\\cite{$1}');

  const bibItems = entries
    .map((e) => `\\bibitem{${e.citekey}} ${e.authors} (${e.year}). ${e.title}. \\emph{${e.venue}}.`)
    .join('\n');

  return `${tpl.latexClass}
\\usepackage{amsmath,amssymb,booktabs}
\\title{${w.title}}
\\author{${w.authors} \\\\ \\small ${w.affiliation}}
\\date{\\today}
\\begin{document}
\\maketitle
\\begin{abstract}
${w.abstractText}
\\end{abstract}
\\noindent\\textbf{Keywords:} ${w.keywords}

${texBody}

\\begin{thebibliography}{99}
${bibItems}
\\end{thebibliography}
\\end{document}
`;
}

function buildWriterTypst(w: WriterState, docs: DocRecord[]): string {
  const keys = extractCitedKeysInOrder(w.bodyMarkdown);
  const entries = keys.map((k) => resolveCitekeyEntry(k, docs));
  const typBody = w.bodyMarkdown
    .replace(/^# (.+)$/gm, '= $1')
    .replace(/^## (.+)$/gm, '== $1')
    .replace(/^### (.+)$/gm, '=== $1')
    .replace(/\$\$([\s\S]*?)\$\$/g, '$ $1 $')
    .replace(/\*\*([^*]+)\*\*/g, '*$1*');

  const refs = entries.map((e) => `- *[@${e.citekey}]* ${e.authors} (${e.year}). "${e.title}." _${e.venue}_.`).join('\n');
  return `#set page(paper: "us-letter", margin: 1in)
#set text(font: "Linux Libertine", size: 11pt)
#set par(justify: true, leading: 0.78em)

#align(center)[
  #text(17pt, weight: "bold")[${w.title}] \\
  #v(0.4em)
  ${w.authors} \\
  _${w.affiliation}_
]

*Abstract:* ${w.abstractText}

*Keywords:* ${w.keywords}

${typBody}

= References
${refs}
`;
}

function buildRrResponseExports(w: WriterState, format: 'md' | 'html' | 'tex' | 'fodt'): string {
  if (format === 'md') {
    const items = w.rrRows
      .map(
        (r) =>
          `### [${r.code}] ${r.reviewer} (${r.priority} — ${r.status})\n> **Reviewer Comment:** ${r.comment}\n\n**Author Response:** ${r.response}\n\n*Revised Manuscript Excerpt (${r.manuscriptLocation}):*\n> "${r.revisedExcerpt}"\n`
      )
      .join('\n---\n\n');
    return `# Point-by-Point Response to Reviewers\n**Manuscript ID:** ${w.rrManuscriptId}  \n**Journal:** ${w.rrJournalName}  \n**Editor:** ${w.rrEditorName} (${w.rrRound})\n\n${w.rrIntroNote}\n\n---\n\n${items}`;
  }
  if (format === 'tex') {
    const items = w.rrRows
      .map(
        (r) =>
          `\\subsection*{[${r.code}] ${r.reviewer} (${r.priority} --- ${r.status})}\n\\begin{quote}\\itshape ${r.comment}\\end{quote}\n\\textbf{Response:} ${r.response}\n\n\\noindent\\textbf{Revised Text (${r.manuscriptLocation}):} \\emph{\`\`${r.revisedExcerpt}''}\n`
      )
      .join('\n\\bigskip\n');
    return `\\documentclass[11pt]{article}\n\\usepackage[margin=1in]{geometry}\n\\begin{document}\n\\section*{Response to Reviewers: ${w.rrManuscriptId}}\n\\textbf{Journal:} ${w.rrJournalName} \\quad \\textbf{Editor:} ${w.rrEditorName}\n\n\\medskip\n${w.rrIntroNote}\n\n${items}\n\\end{document}\n`;
  }
  if (format === 'fodt') {
    const paras = w.rrRows
      .map(
        (r) =>
          `<text:h text:style-name="Heading_20_2" text:outline-level="2">[${escapeXml(r.code)}] ${escapeXml(r.reviewer)} (${escapeXml(r.status)})</text:h>
      <text:p text:style-name="Text_20_body">Comment: ${escapeXml(r.comment)}</text:p>
      <text:p text:style-name="Text_20_body">Author Response: ${escapeXml(r.response)}</text:p>
      <text:p text:style-name="Text_20_body">Revised Excerpt (${escapeXml(r.manuscriptLocation)}): "${escapeXml(r.revisedExcerpt)}"</text:p>`
      )
      .join('\n      ');
    return `<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.text">
  <office:body><office:text>
    <text:h text:outline-level="1">Response to Reviewers — ${escapeXml(w.rrManuscriptId)}</text:h>
    <text:p>${escapeXml(w.rrJournalName)} • ${escapeXml(w.rrEditorName)}</text:p>
    <text:p>${escapeXml(w.rrIntroNote)}</text:p>
    ${paras}
  </office:text></office:body>
</office:document>`;
  }
  const rowsHtml = w.rrRows
    .map(
      (r) => `<div style="border:1px solid #cbd5e1;border-radius:6px;padding:12px 15px;margin-bottom:14px;">
        <div style="font-weight:700;color:#1e3a8a;margin-bottom:6px;">[${escapeHtml(r.code)}] ${escapeHtml(r.reviewer)} • ${escapeHtml(r.priority)} • Status: ${escapeHtml(r.status)}</div>
        <blockquote style="margin:6px 0;padding:8px 12px;background:#f8fafc;border-left:3px solid #64748b;"><strong>Comment:</strong> ${escapeHtml(r.comment)}</blockquote>
        <p style="margin:8px 0;"><strong>Author Response:</strong> ${escapeHtml(r.response)}</p>
        <div style="background:#f0fdf4;padding:8px 12px;border-left:3px solid #16a34a;font-size:13px;"><strong>Revised Excerpt (${escapeHtml(r.manuscriptLocation)}):</strong> &ldquo;${escapeHtml(r.revisedExcerpt)}&rdquo;</div>
      </div>`
    )
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>R&R ${escapeHtml(w.rrManuscriptId)}</title></head><body style="font-family:Georgia,serif;max-width:860px;margin:32px auto;line-height:1.6;color:#111827;">
    <h1>Point-by-Point Response to Reviewers (${escapeHtml(w.rrManuscriptId)})</h1>
    <p><strong>${escapeHtml(w.rrJournalName)}</strong> — ${escapeHtml(w.rrEditorName)} (${escapeHtml(w.rrRound)})</p>
    <p>${escapeHtml(w.rrIntroNote)}</p><hr/>${rowsHtml}</body></html>`;
}

// ============================================================================
// 10. Sub-Workbench 1 UI: Academic Writer Pro
// ============================================================================

function renderWriterSubSuite(
  host: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const w = state.writer;
  const tplMeta = WRITER_TEMPLATES.find((t) => t.id === w.templateId) ?? WRITER_TEMPLATES[0];
  const diag = analyzeAcademicProse(w.bodyMarkdown);
  const renderedPreview = renderRichScholarlyMarkdown(w.bodyMarkdown, w.citationStyle, ctx.docs, w.trackedChanges);
  const pendingChanges = w.trackedChanges.filter((c) => c.status === 'pending');
  const openComments = w.marginComments.filter((c) => !c.resolved);
  const addressedRr = w.rrRows.filter((r) => r.status === 'Addressed').length;

  const vaultDocsList: { id: string | null; citekey: string; label: string }[] =
    ctx.docs.length > 0
      ? ctx.docs.slice(0, 24).map((d) => ({
          id: d.id,
          citekey: d.citekey,
          label: `@${d.citekey} — ${d.title} (${d.year ?? 'n.d.'})`,
        }))
      : Object.entries(FALLBACK_SCHOLARLY_REFS).map(([k, v]) => ({
          id: null,
          citekey: k,
          label: `@${k} — ${v.title} (${v.year})`,
        }));

  host.innerHTML = `
    <div class="aos-toolbar">
      <strong>Mode:</strong>
      <button class="aos-btn ${w.mode === 'manuscript' ? 'aos-btn-primary' : ''}" data-wmode="manuscript">Manuscript &amp; Redlines</button>
      <button class="aos-btn ${w.mode === 'rr_letter' ? 'aos-btn-primary' : ''}" data-wmode="rr_letter">R&amp;R Point-by-Point (${addressedRr}/${w.rrRows.length})</button>
      <button class="aos-btn ${w.mode === 'preview' ? 'aos-btn-primary' : ''}" data-wmode="preview">Typeset &amp; Print Preview</button>
      <span style="flex:1"></span>
      <span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;"><label class="aos-muted" for="aos-w-tpl">Journal template:</label>
      <select class="aos-select" id="aos-w-tpl">
        ${WRITER_TEMPLATES.map((t) => `<option value="${t.id}" ${t.id === w.templateId ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
      </select>
      <button class="aos-btn aos-btn-sm" id="aos-w-apply-tpl" title="Insert the template's section headings">Load Scaffold</button></span>
      <span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;"><label class="aos-muted" for="aos-w-cstyle">Citation style:</label>
      <select class="aos-select" id="aos-w-cstyle">
        <option value="apa7" ${w.citationStyle === 'apa7' ? 'selected' : ''}>APA 7th</option>
        <option value="amj" ${w.citationStyle === 'amj' ? 'selected' : ''}>Academy of Management</option>
        <option value="chicago" ${w.citationStyle === 'chicago' ? 'selected' : ''}>Chicago Author-Date</option>
        <option value="harvard" ${w.citationStyle === 'harvard' ? 'selected' : ''}>Harvard</option>
        <option value="ieee" ${w.citationStyle === 'ieee' ? 'selected' : ''}>IEEE [1]</option>
        <option value="nature" ${w.citationStyle === 'nature' ? 'selected' : ''}>Nature Superscript</option>
        <option value="biblatex" ${w.citationStyle === 'biblatex' ? 'selected' : ''}>BibLaTeX \\autocite{}</option>
      </select></span>
    </div>

    <div class="aos-toolbar" style="justify-content:space-between;">
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
        <button class="aos-btn ${w.trackChangesEnabled ? 'aos-btn-primary' : ''}" id="aos-w-toggle-tc">
          Track Changes: ${w.trackChangesEnabled ? 'ON' : 'OFF'} (${pendingChanges.length} pending)
        </button>
        <input class="aos-input" id="aos-w-author" value="${escapeHtml(w.currentAuthor)}" style="width:145px;" title="Reviewer / Co-Author Name" />
        <button class="aos-btn aos-btn-sm" id="aos-w-snap-diff" title="Compare edits against baseline snapshot & record tracked change">Detect Diff vs Snapshot</button>
        <button class="aos-btn aos-btn-sm" id="aos-w-add-comment">+ Margin Comment</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center;">
        <span class="aos-muted">Export:</span>
        <button class="aos-btn aos-btn-sm" data-wexp="fodt">LibreOffice .fodt</button>
        <button class="aos-btn aos-btn-sm" data-wexp="doc">Word .doc</button>
        <button class="aos-btn aos-btn-sm" data-wexp="tex">LaTeX .tex</button>
        <button class="aos-btn aos-btn-sm" data-wexp="typ">Typst .typ</button>
        <button class="aos-btn aos-btn-sm" data-wexp="md">Markdown .md</button>
        ${ctx.onExportToMainWord ? '<button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-push-word" title="Copy this manuscript into the Word (.docx) editor tab">Copy to Word editor</button>' : ''}
      </div>
    </div>

    <div id="aos-w-stage"></div>
  `;

  const stage = host.querySelector<HTMLElement>('#aos-w-stage');
  if (!stage) return;

  // Mode buttons
  host.querySelectorAll<HTMLButtonElement>('[data-wmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.wmode as WriterModeTab | undefined;
      if (m) {
        w.mode = m;
        saveState(state);
        rerenderAll();
      }
    });
  });

  // Template & Citation style selectors
  host.querySelector<HTMLSelectElement>('#aos-w-tpl')?.addEventListener('change', (ev) => {
    const val = (ev.target as HTMLSelectElement).value as WriterTemplateId;
    w.templateId = val;
    const found = WRITER_TEMPLATES.find((t) => t.id === val);
    if (found) {
      w.targetWords = found.defaultTargetWords;
      w.citationStyle = found.defaultCiteStyle;
    }
    saveState(state);
    ctx.onToast(`Switched layout & citation profile to ${found?.label ?? val}`);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-w-apply-tpl')?.addEventListener('click', () => {
    const c1 = ctx.docs[0]?.citekey || 'bloom2013management';
    const c2 = ctx.docs[1]?.citekey || 'angrist2009mostly';
    w.bodyMarkdown = tplMeta.starterSections(c1, c2);
    w.baselineSnapshot = w.bodyMarkdown;
    saveState(state);
    ctx.onToast(`Loaded ${tplMeta.label} manuscript structure`);
    rerenderAll();
  });

  host.querySelector<HTMLSelectElement>('#aos-w-cstyle')?.addEventListener('change', (ev) => {
    w.citationStyle = (ev.target as HTMLSelectElement).value as CitationStyleId;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-w-toggle-tc')?.addEventListener('click', () => {
    w.trackChangesEnabled = !w.trackChangesEnabled;
    if (w.trackChangesEnabled) w.baselineSnapshot = w.bodyMarkdown;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLInputElement>('#aos-w-author')?.addEventListener('change', (ev) => {
    w.currentAuthor = (ev.target as HTMLInputElement).value.trim() || 'Author';
    saveState(state);
  });

  // Snapshot diff detector
  host.querySelector<HTMLButtonElement>('#aos-w-snap-diff')?.addEventListener('click', () => {
    const oldLines = new Set(w.baselineSnapshot.split('\n').map((s) => s.trim()).filter(Boolean));
    const newLines = new Set(w.bodyMarkdown.split('\n').map((s) => s.trim()).filter(Boolean));
    let added = 0;
    const nowStr = localYmdHm();
    for (const nl of newLines) {
      if (!oldLines.has(nl)) {
        w.trackedChanges.unshift({
          id: uid('tc'),
          kind: 'insert',
          text: nl.slice(0, 120),
          beforeContext: 'Manuscript diff',
          author: w.currentAuthor,
          createdAt: nowStr,
          status: 'pending',
        });
        added++;
      }
    }
    for (const ol of oldLines) {
      if (!newLines.has(ol)) {
        w.trackedChanges.unshift({
          id: uid('tc'),
          kind: 'delete',
          text: ol.slice(0, 120),
          beforeContext: 'Removed paragraph/sentence',
          author: w.currentAuthor,
          createdAt: nowStr,
          status: 'pending',
        });
        added++;
      }
    }
    w.baselineSnapshot = w.bodyMarkdown;
    saveState(state);
    ctx.onToast(added > 0 ? `Recorded ${added} tracked redline change(s).` : 'No paragraph diffs since last baseline snapshot.');
    rerenderAll();
  });

  // Add margin comment from current selection
  host.querySelector<HTMLButtonElement>('#aos-w-add-comment')?.addEventListener('click', () => {
    const ta = host.querySelector<HTMLTextAreaElement>('#aos-w-body-ta');
    const selected = ta && ta.selectionStart !== ta.selectionEnd
      ? w.bodyMarkdown.slice(ta.selectionStart, ta.selectionEnd).trim()
      : w.title.slice(0, 52);
    w.marginComments.unshift({
      id: uid('mc'),
      anchorQuote: selected.slice(0, 80) || 'General Manuscript Note',
      author: w.currentAuthor,
      comment: 'Verify construct validity and cross-check table numbers prior to submission.',
      createdAt: localYmdHm(),
      resolved: false,
      replies: [],
    });
    saveState(state);
    ctx.onToast('Anchored new reviewer margin comment thread.');
    rerenderAll();
  });

  // Manuscript exporters
  host.querySelectorAll<HTMLButtonElement>('[data-wexp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fmt = btn.dataset.wexp;
      const isSample = currentSampleContent;
      const slug = `${isSample ? 'SAMPLE_' : ''}${w.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 36) || 'manuscript'}`;
      if (fmt === 'fodt') {
        triggerBlobDownload(`${slug}.fodt`, buildWriterFodtXml(w, ctx.docs), 'application/vnd.oasis.opendocument.text+xml');
        ctx.onToast('Exported LibreOffice Writer Flat OpenDocument (.fodt)');
      } else if (fmt === 'doc') {
        const htmlDoc = `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${escapeHtml(w.title)}</title></head><body style="font-family:Georgia,serif;line-height:1.8;max-width:760px;margin:32px auto;">${isSample ? `<p style="color:#b91c1c;font-weight:700;">${SAMPLE_MARK_TEXT}</p>` : ''}<h1>${escapeHtml(w.title)}</h1><p><strong>${escapeHtml(w.authors)}</strong><br/><em>${escapeHtml(w.affiliation)}</em></p><h3>Abstract</h3><p>${escapeHtml(w.abstractText)}</p><hr/>${renderedPreview.bodyHtml}<h2>References</h2>${renderedPreview.referencesHtml}</body></html>`;
        triggerBlobDownload(`${slug}.doc`, htmlDoc, 'application/msword');
        ctx.onToast('Exported Word-compatible .doc manuscript');
      } else if (fmt === 'tex') {
        triggerBlobDownload(`${slug}.tex`, `${isSample ? `% ${SAMPLE_MARK_TEXT}\n` : ''}${buildWriterLatex(w, ctx.docs)}`, 'application/x-tex');
        ctx.onToast('Exported journal-formatted LaTeX (.tex)');
      } else if (fmt === 'typ') {
        triggerBlobDownload(`${slug}.typ`, `${isSample ? `// ${SAMPLE_MARK_TEXT}\n` : ''}${buildWriterTypst(w, ctx.docs)}`, 'text/plain;charset=utf-8');
        ctx.onToast('Exported Typst (.typ) manuscript');
      } else if (fmt === 'md') {
        const mdOut = `${isSample ? `> **${SAMPLE_MARK_TEXT}**\n\n` : ''}# ${w.title}\n\n**${w.authors}**  \n*${w.affiliation}*\n\n## Abstract\n${w.abstractText}\n\n**Keywords:** ${w.keywords}\n\n${w.bodyMarkdown}\n`;
        triggerBlobDownload(`${slug}.md`, mdOut, 'text/markdown;charset=utf-8');
        ctx.onToast('Exported Markdown (.md) manuscript');
      }
    });
  });

  host.querySelector<HTMLButtonElement>('#aos-w-push-word')?.addEventListener('click', () => {
    if (!ctx.onExportToMainWord) return;
    const blocks: { heading?: string; body: string }[] = [
      { heading: w.title, body: `${w.authors} (${w.affiliation})\n\nAbstract: ${w.abstractText}` },
    ];
    let curHeading: string | undefined = 'Introduction';
    let curLines: string[] = [];
    for (const line of w.bodyMarkdown.split('\n')) {
      if (line.startsWith('#')) {
        if (curLines.length > 0) {
          blocks.push({ heading: curHeading, body: curLines.join('\n').trim() });
          curLines = [];
        }
        curHeading = line.replace(/^#+\s*/, '').trim();
      } else {
        curLines.push(line);
      }
    }
    if (curLines.length > 0) blocks.push({ heading: curHeading, body: curLines.join('\n').trim() });
    ctx.onExportToMainWord(blocks);
    ctx.onToast('Sent manuscript sections to Main Folio Word Studio.');
  });

  // --- Sub-view A: R&R Point-by-Point Letter Builder ---
  if (w.mode === 'rr_letter') {
    stage.innerHTML = `
      <div class="aos-card">
        <div class="aos-card-title">
          <span>Response-to-Reviewers (R&amp;R) Point-by-Point Letter Studio</span>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button class="aos-btn aos-btn-sm" id="aos-rr-add">+ Add Reviewer Point</button>
            <button class="aos-btn aos-btn-sm" data-rrexp="fodt">Export R&amp;R .fodt</button>
            <button class="aos-btn aos-btn-sm" data-rrexp="html">Export R&amp;R .html</button>
            <button class="aos-btn aos-btn-sm" data-rrexp="md">Export R&amp;R .md</button>
            <button class="aos-btn aos-btn-sm" data-rrexp="tex">Export R&amp;R .tex</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin-bottom:8px;">
          <label>Manuscript ID<br/><input class="aos-input" style="width:100%" id="aos-rr-msid" value="${escapeHtml(w.rrManuscriptId)}"/></label>
          <label>Journal<br/><input class="aos-input" style="width:100%" id="aos-rr-jnl" value="${escapeHtml(w.rrJournalName)}"/></label>
          <label>Action Editor<br/><input class="aos-input" style="width:100%" id="aos-rr-ed" value="${escapeHtml(w.rrEditorName)}"/></label>
          <label>Revision Round<br/><input class="aos-input" style="width:100%" id="aos-rr-rnd" value="${escapeHtml(w.rrRound)}"/></label>
        </div>
        <label>Opening Cover Note to Editor &amp; Reviewers<br/>
          <textarea class="aos-textarea" id="aos-rr-intro" rows="2" style="width:100%">${escapeHtml(w.rrIntroNote)}</textarea>
        </label>
      </div>

      <div style="display:flex;flex-direction:column;gap:10px;">
        ${w.rrRows
          .map(
            (r, idx) => `
          <div class="aos-card" style="margin-bottom:0;">
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px;">
              <input class="aos-input" style="width:72px;font-weight:700;" data-rr-idx="${idx}" data-rr-field="code" value="${escapeHtml(r.code)}" />
              <select class="aos-select" data-rr-idx="${idx}" data-rr-field="reviewer">
                ${(['Editor', 'Reviewer #1', 'Reviewer #2', 'Reviewer #3'] as const)
                  .map((rv) => `<option value="${rv}" ${r.reviewer === rv ? 'selected' : ''}>${rv}</option>`)
                  .join('')}
              </select>
              <select class="aos-select" data-rr-idx="${idx}" data-rr-field="priority">
                ${(['Critical', 'Major', 'Minor'] as const)
                  .map((pr) => `<option value="${pr}" ${r.priority === pr ? 'selected' : ''}>${pr}</option>`)
                  .join('')}
              </select>
              <select class="aos-select" data-rr-idx="${idx}" data-rr-field="status">
                ${(['Addressed', 'Partial', 'Pending'] as const)
                  .map((st) => `<option value="${st}" ${r.status === st ? 'selected' : ''}>${st}</option>`)
                  .join('')}
              </select>
              <input class="aos-input" style="width:170px;" placeholder="Location (e.g. Sec 3.2, p.14)" data-rr-idx="${idx}" data-rr-field="manuscriptLocation" value="${escapeHtml(r.manuscriptLocation)}" />
              <span class="aos-badge ${r.status === 'Addressed' ? 'aos-badge-ok' : r.status === 'Partial' ? 'aos-badge-warn' : 'aos-badge-err'}">${r.status}</span>
              <span style="flex:1"></span>
              <button class="aos-btn aos-btn-sm" data-rr-polite="${idx}" title="Insert diplomatic scholarly response stem">+ Diplomatic Stem</button>
              <button class="aos-btn aos-btn-sm" data-rr-del="${idx}">Remove</button>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:8px;">
              <label class="aos-muted">Reviewer Comment<br/>
                <textarea class="aos-textarea" rows="3" style="width:100%" data-rr-idx="${idx}" data-rr-field="comment">${escapeHtml(r.comment)}</textarea>
              </label>
              <label class="aos-muted">Author Diplomatic Response<br/>
                <textarea class="aos-textarea" rows="3" style="width:100%" data-rr-idx="${idx}" data-rr-field="response">${escapeHtml(r.response)}</textarea>
              </label>
              <label class="aos-muted">Revised Manuscript Excerpt<br/>
                <textarea class="aos-textarea" rows="3" style="width:100%" data-rr-idx="${idx}" data-rr-field="revisedExcerpt">${escapeHtml(r.revisedExcerpt)}</textarea>
              </label>
            </div>
          </div>`
          )
          .join('')}
      </div>
    `;

    stage.querySelector<HTMLInputElement>('#aos-rr-msid')?.addEventListener('change', (e) => { w.rrManuscriptId = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelector<HTMLInputElement>('#aos-rr-jnl')?.addEventListener('change', (e) => { w.rrJournalName = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelector<HTMLInputElement>('#aos-rr-ed')?.addEventListener('change', (e) => { w.rrEditorName = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelector<HTMLInputElement>('#aos-rr-rnd')?.addEventListener('change', (e) => { w.rrRound = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelector<HTMLTextAreaElement>('#aos-rr-intro')?.addEventListener('change', (e) => { w.rrIntroNote = (e.target as HTMLTextAreaElement).value; saveState(state); });

    stage.querySelector<HTMLButtonElement>('#aos-rr-add')?.addEventListener('click', () => {
      const n = w.rrRows.length + 1;
      w.rrRows.push({
        id: uid('rr'),
        reviewer: 'Reviewer #3',
        code: `R3.${n}`,
        priority: 'Major',
        comment: 'Clarify subgroup robustness and potential attrition.',
        response: 'We thank Reviewer #3 for this suggestion and have added Subgroup Table A4.',
        revisedExcerpt: 'Across all industry subsamples, estimates remain statistically significant (p < .01).',
        manuscriptLocation: 'Appendix A4, p. 31',
        status: 'Pending',
      });
      saveState(state);
      rerenderAll();
    });

    stage.querySelectorAll<HTMLElement>('[data-rr-field]').forEach((el) => {
      el.addEventListener('change', () => {
        const idx = Number(el.dataset.rrIdx);
        const field = el.dataset.rrField as keyof ReviewerResponseRow | undefined;
        const row = w.rrRows[idx];
        if (!row || !field) return;
        const val = (el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
        if (field === 'reviewer') row.reviewer = val as ReviewerResponseRow['reviewer'];
        else if (field === 'priority') row.priority = val as ReviewerResponseRow['priority'];
        else if (field === 'status') {
          row.status = val as ReviewerResponseRow['status'];
          saveState(state);
          rerenderAll();
          return;
        } else if (field === 'code') row.code = val;
        else if (field === 'comment') row.comment = val;
        else if (field === 'response') row.response = val;
        else if (field === 'revisedExcerpt') row.revisedExcerpt = val;
        else if (field === 'manuscriptLocation') row.manuscriptLocation = val;
        saveState(state);
      });
    });

    stage.querySelectorAll<HTMLButtonElement>('[data-rr-polite]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.rrPolite);
        const row = w.rrRows[idx];
        if (!row) return;
        const phrases = ACADEMIC_PHRASEBANK[7].phrases;
        const pick = phrases[idx % phrases.length];
        row.response = `${pick} ${row.response}`.trim();
        saveState(state);
        rerenderAll();
      });
    });

    stage.querySelectorAll<HTMLButtonElement>('[data-rr-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.rrDel);
        w.rrRows.splice(idx, 1);
        saveState(state);
        rerenderAll();
      });
    });

    stage.querySelectorAll<HTMLButtonElement>('[data-rrexp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fmt = btn.dataset.rrexp as 'md' | 'html' | 'tex' | 'fodt';
        const out = buildRrResponseExports(w, fmt);
        triggerBlobDownload(`RR_${w.rrManuscriptId.replace(/[^A-Za-z0-9_-]/g, '_')}.${fmt}`, out);
        ctx.onToast(`Exported Point-by-Point R&R Letter (.${fmt})`);
      });
    });
    return;
  }

  // --- Sub-view B: Live Typeset & Print Preview ---
  if (w.mode === 'preview') {
    stage.innerHTML = `
      <div class="aos-paper-preview tpl-${w.templateId}">
        <div style="text-align:center;margin-bottom:20px;">
          <div class="aos-badge" style="margin-bottom:6px;">${escapeHtml(tplMeta.label)} • ${w.citationStyle.toUpperCase()}</div>
          <h1 style="margin:4px 0 6px;font-size:22px;">${escapeHtml(w.title)}</h1>
          <div style="font-size:14px;opacity:0.88;">${escapeHtml(w.subtitle)}</div>
          <div style="margin-top:8px;font-weight:600;">${escapeHtml(w.authors)}</div>
          <div class="aos-muted">${escapeHtml(w.affiliation)}</div>
        </div>
        <div style="border:1px solid rgba(128,128,128,0.28);padding:12px 16px;border-radius:6px;margin-bottom:18px;">
          <strong>Abstract.</strong> ${escapeHtml(w.abstractText)}
          <div style="margin-top:6px;font-size:12px;"><strong>Keywords:</strong> <em>${escapeHtml(w.keywords)}</em></div>
        </div>
        <div class="aos-paper-columns">
          ${renderedPreview.bodyHtml}
          <h2 style="margin:20px 0 8px;border-bottom:1px solid rgba(128,128,128,0.25);">References</h2>
          ${renderedPreview.referencesHtml}
        </div>
      </div>
    `;
    return;
  }

  // --- Sub-view C: Main Scholarly Writer & Diagnostics Workbench ---
  const phraseCat = ACADEMIC_PHRASEBANK[w.selectedPhraseCategory] ?? ACADEMIC_PHRASEBANK[0];

  stage.innerHTML = `
    <div class="aos-grid-2">
      <div>
        <div class="aos-card">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
            <label style="grid-column:1 / -1;">Manuscript Title<br/>
              <input class="aos-input" id="aos-w-title" style="width:100%;font-weight:700;font-size:14px;" value="${escapeHtml(w.title)}" />
            </label>
            <label>Authors<br/><input class="aos-input" id="aos-w-authors" style="width:100%" value="${escapeHtml(w.authors)}" /></label>
            <label>Affiliation &amp; Grant Note<br/><input class="aos-input" id="aos-w-affil" style="width:100%" value="${escapeHtml(w.affiliation)}" /></label>
            <label style="grid-column:1 / -1;">Structured Abstract<br/>
              <textarea class="aos-textarea" id="aos-w-abs" rows="2" style="width:100%;resize:vertical;line-height:1.45;">${escapeHtml(w.abstractText)}</textarea>
            </label>
          </div>
          <div class="aos-muted" style="margin-bottom:5px;">${escapeHtml(tplMeta.summary)}</div>
          <textarea class="aos-ms-editor" id="aos-w-body-ta" spellcheck="true">${escapeHtml(w.bodyMarkdown)}</textarea>
        </div>

        <!-- Visual KaTeX Equation Builder Palette -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Visual KaTeX Equation Builder Palette</span>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-ins-eq">Insert $$Equation$$ at Cursor</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
            ${KATEX_PALETTE_GROUPS.map((grp) =>
              grp.items
                .map(
                  (it) =>
                    `<button class="aos-btn aos-btn-sm" data-ktex="${escapeHtml(it.tex)}" title="${escapeHtml(grp.group)}">${escapeHtml(it.label)}</button>`
                )
                .join('')
            ).join('')}
          </div>
          <input class="aos-input" id="aos-w-ktex-in" aria-label="LaTeX equation source" style="width:100%;font-family:monospace;margin-bottom:8px;" value="${escapeHtml(w.katexDraft)}" />
          <div id="aos-w-ktex-prev" style="padding:8px;background:var(--q-surface);border-radius:6px;text-align:center;overflow-x:auto;">
            ${safeRenderKatex(w.katexDraft, true)}
          </div>
        </div>

        <!-- Live Formatted References from Vault -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Auto-Formatted References (${renderedPreview.orderedEntries.length} cited • ${w.citationStyle.toUpperCase()})</span>
          </div>
          ${renderedPreview.referencesHtml}
        </div>
      </div>

      <!-- Right Scholarly Tools Column -->
      <div>
        <!-- Style, Readability, Passive & Hedging Diagnostics -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Academic Style, Readability &amp; Rhythm</span>
            <label class="aos-muted">Target:
              <input type="number" class="aos-input" id="aos-w-target" value="${w.targetWords}" style="width:74px;padding:2px 5px;" /> w
            </label>
          </div>
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">
            ${renderTargetRingSvg(diag.words, w.targetWords)}
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;font-size:12px;flex:1;">
              <div><strong>${diag.words}</strong> words</div>
              <div><strong>~${diag.pagesEst}</strong> pages</div>
              <div>Flesch Ease: <strong>${fmtNum(diag.fleschEase, 1)}</strong></div>
              <div>FK Grade: <strong>${fmtNum(diag.fkGrade, 1)}</strong></div>
              <div>Passive: <strong>${diag.passiveSentences.length}</strong> sent.</div>
              <div>Hedges: <strong>${diag.hedgingHits.reduce((a, b) => a + b.count, 0)}</strong> flags</div>
            </div>
          </div>
          <div class="aos-muted" style="margin-bottom:3px;">Sentence-Length Rhythm Sparkline (blue &lt;12w, green 12–30w, amber &gt;30w):</div>
          ${renderSentenceSparklineSvg(diag.sentenceWordCounts)}
          ${
            diag.passiveSentences.length > 0
              ? `<div style="margin-top:7px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"><strong>Passive-Voice Highlights:</strong>
                  <ul style="margin:3px 0 0 16px;padding:0;">
                    ${diag.passiveSentences.slice(0, 3).map((raw) => raw.replace(/[*_`#>]+/g, '').replace(/\[@[^\]]+\]/g, '').replace(/\s+/g, ' ').trim()).map((s) => `<li>${escapeHtml(s.slice(0, 95))}${s.length > 95 ? '…' : ''}</li>`).join('')}
                  </ul></div>`
              : ''
          }
          ${
            diag.hedgingHits.length > 0
              ? `<div style="margin-top:7px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"><strong>Weasel / Over-Hedging Detector:</strong>
                  ${diag.hedgingHits.map((h) => `<div class="aos-muted">• <span class="aos-badge aos-badge-warn">${escapeHtml(h.term)} ×${h.count}</span> ${escapeHtml(h.advice)}</div>`).join('')}
                </div>`
              : '<div class="aos-muted" style="margin-top:6px;">Zero over-hedging or weasel expressions detected.</div>'
          }
        </div>

        <!-- Live Citation Cluster Picker -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Live Citation Cluster Picker</span>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-w-ins-cite">Insert Cluster [@...]</button>
          </div>
          <div style="max-height:135px;overflow-y:auto;margin-bottom:6px;display:flex;flex-direction:column;gap:4px;">
            ${vaultDocsList
              .map(
                (d, idx) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                <label style="display:flex;align-items:center;gap:5px;cursor:pointer;min-width:0;flex:1;" title="${escapeHtml(d.label)}">
                  <input type="checkbox" class="aos-cite-chk" value="${escapeHtml(d.citekey)}" ${idx === 0 ? 'checked' : ''} />
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;">${escapeHtml(d.label)}</span>
                </label>
                ${d.id ? `<button class="aos-btn aos-btn-sm" data-open-doc="${escapeHtml(d.id)}" title="Open PDF in Reader">PDF</button>` : ''}
              </div>`
              )
              .join('')}
          </div>
        </div>

        <!-- 8-Category Academic Phrasebank -->
        <div class="aos-card">
          <div class="aos-card-title"><span>Academic Phrasebank (8 Categories)</span></div>
          <select class="aos-select" id="aos-w-phrase-cat" style="width:100%;margin-bottom:7px;">
            ${ACADEMIC_PHRASEBANK.map((c, idx) => `<option value="${idx}" ${idx === w.selectedPhraseCategory ? 'selected' : ''}>${escapeHtml(c.category)}</option>`).join('')}
          </select>
          <div style="display:flex;flex-direction:column;gap:5px;max-height:165px;overflow-y:auto;">
            ${phraseCat.phrases
              .map(
                (p) =>
                  `<button class="aos-btn" style="text-align:left;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.35;" data-phrase="${escapeHtml(p)}">+ ${escapeHtml(p)}</button>`
              )
              .join('')}
          </div>
        </div>

        <!-- Track Changes Redline Queue -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Track Changes (${pendingChanges.length} pending)</span>
            <div style="display:flex;gap:4px;">
              <button class="aos-btn aos-btn-sm" id="aos-tc-accept-all">Accept All</button>
              <button class="aos-btn aos-btn-sm" id="aos-tc-reject-all">Reject All</button>
            </div>
          </div>
          <div style="display:flex;gap:4px;margin-bottom:7px;">
            <button class="aos-btn aos-btn-sm" id="aos-tc-rec-ins" title="Mark selected manuscript text as tracked insertion">+ Mark Selection Insert</button>
            <button class="aos-btn aos-btn-sm" id="aos-tc-rec-del" title="Mark selected manuscript text as tracked deletion">− Mark Selection Delete</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;max-height:185px;overflow-y:auto;">
            ${
              pendingChanges.length === 0
                ? '<div class="aos-muted">All tracked changes resolved.</div>'
                : pendingChanges
                    .map(
                      (tc) => `
                  <div style="border:1px solid rgba(128,128,128,0.22);border-radius:5px;padding:6px 8px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
                    <div style="display:flex;justify-content:space-between;gap:4px;">
                      <strong>${tc.kind === 'insert' ? 'INSERT' : 'DELETE'} • ${escapeHtml(tc.author)}</strong>
                      <span class="aos-muted">${escapeHtml(tc.createdAt)}</span>
                    </div>
                    <div class="${tc.kind === 'insert' ? 'aos-ins' : 'aos-del'}" style="margin:4px 0;">${escapeHtml(tc.text)}</div>
                    <div style="display:flex;gap:5px;">
                      <button class="aos-btn aos-btn-sm" data-tc-act="accept" data-tc-id="${tc.id}">Accept</button>
                      <button class="aos-btn aos-btn-sm" data-tc-act="reject" data-tc-id="${tc.id}">Reject</button>
                    </div>
                  </div>`
                    )
                    .join('')
            }
          </div>
        </div>

        <!-- Anchored Margin Comment Threads -->
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Reviewer Margin Comments (${openComments.length} open)</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;max-height:240px;overflow-y:auto;">
            ${w.marginComments
              .map(
                (mc) => `
              <div style="border:1px solid rgba(128,128,128,0.24);border-radius:6px;padding:7px 9px;opacity:${mc.resolved ? '0.62' : '1'};">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                  <strong>${escapeHtml(mc.author)}</strong>
                  <button class="aos-btn aos-btn-sm" data-mc-toggle="${mc.id}">${mc.resolved ? 'Reopen' : 'Resolve'}</button>
                </div>
                <div class="aos-muted" style="font-style:italic;margin:3px 0;">&ldquo;${escapeHtml(mc.anchorQuote)}&rdquo;</div>
                <div style="margin-bottom:5px;">${escapeHtml(mc.comment)}</div>
                ${mc.replies
                  .map(
                    (rp) =>
                      `<div style="padding-left:8px;border-left:2px solid var(--q-link);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:4px;"><strong>${escapeHtml(rp.author)}:</strong> ${escapeHtml(rp.text)}</div>`
                  )
                  .join('')}
                <div style="display:flex;gap:4px;margin-top:4px;">
                  <input class="aos-input" style="flex:1;padding:3px 6px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" placeholder="Reply to thread…" aria-label="Reply to this comment thread" data-mc-reply-in="${mc.id}" />
                  <button class="aos-btn aos-btn-sm" data-mc-reply-btn="${mc.id}">Reply</button>
                </div>
              </div>`
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  // Wire manuscript inputs
  const bodyTa = stage.querySelector<HTMLTextAreaElement>('#aos-w-body-ta');
  const insertAtCursor = (snippet: string) => {
    if (!bodyTa) {
      w.bodyMarkdown += `\n${snippet}`;
    } else {
      const start = bodyTa.selectionStart ?? w.bodyMarkdown.length;
      const end = bodyTa.selectionEnd ?? start;
      w.bodyMarkdown = w.bodyMarkdown.slice(0, start) + snippet + w.bodyMarkdown.slice(end);
    }
    if (w.trackChangesEnabled) {
      w.trackedChanges.unshift({
        id: uid('tc'),
        kind: 'insert',
        text: snippet.trim().slice(0, 100),
        beforeContext: 'Inserted in editor',
        author: w.currentAuthor,
        createdAt: localYmdHm(),
        status: 'pending',
      });
    }
    saveState(state);
    rerenderAll();
  };

  bodyTa?.addEventListener('input', () => {
    w.bodyMarkdown = bodyTa.value;
    saveState(state);
  });
  bodyTa?.addEventListener('blur', () => rerenderAll());

  stage.querySelector<HTMLInputElement>('#aos-w-title')?.addEventListener('change', (e) => { w.title = (e.target as HTMLInputElement).value; saveState(state); });
  stage.querySelector<HTMLInputElement>('#aos-w-authors')?.addEventListener('change', (e) => { w.authors = (e.target as HTMLInputElement).value; saveState(state); });
  stage.querySelector<HTMLInputElement>('#aos-w-affil')?.addEventListener('change', (e) => { w.affiliation = (e.target as HTMLInputElement).value; saveState(state); });
  const absTa = stage.querySelector<HTMLTextAreaElement>('#aos-w-abs');
  if (absTa) {
    // Grow the abstract box to whole lines of its text (up to 10), so no line is ever cut in half.
    const fitAbstract = () => {
      const cs = getComputedStyle(absTa);
      const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4;
      const chrome = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
      absTa.style.height = 'auto';
      const lines = Math.min(10, Math.max(2, Math.ceil((absTa.scrollHeight - chrome + 1) / line)));
      absTa.style.height = `${Math.round(lines * line + chrome)}px`;
    };
    fitAbstract();
    absTa.addEventListener('input', fitAbstract);
    absTa.addEventListener('change', () => { w.abstractText = absTa.value; saveState(state); });
  }
  stage.querySelector<HTMLInputElement>('#aos-w-target')?.addEventListener('change', (e) => {
    w.targetWords = Math.max(250, Number((e.target as HTMLInputElement).value) || 8000);
    saveState(state);
    rerenderAll();
  });

  // KaTeX palette
  const ktexIn = stage.querySelector<HTMLInputElement>('#aos-w-ktex-in');
  const ktexPrev = stage.querySelector<HTMLElement>('#aos-w-ktex-prev');
  stage.querySelectorAll<HTMLButtonElement>('[data-ktex]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tex = btn.dataset.ktex ?? '';
      w.katexDraft = tex;
      if (ktexIn) ktexIn.value = tex;
      if (ktexPrev) ktexPrev.innerHTML = safeRenderKatex(tex, true);
      saveState(state);
    });
  });
  ktexIn?.addEventListener('input', () => {
    w.katexDraft = ktexIn.value;
    if (ktexPrev) ktexPrev.innerHTML = safeRenderKatex(w.katexDraft, true);
    saveState(state);
  });
  stage.querySelector<HTMLButtonElement>('#aos-w-ins-eq')?.addEventListener('click', () => {
    insertAtCursor(`\n\n$$${w.katexDraft}$$\n\n`);
    ctx.onToast('Inserted KaTeX display equation into manuscript');
  });

  // Citation cluster insert & Open PDF
  stage.querySelector<HTMLButtonElement>('#aos-w-ins-cite')?.addEventListener('click', () => {
    const checked = Array.from(stage.querySelectorAll<HTMLInputElement>('.aos-cite-chk:checked')).map((c) => `@${c.value}`);
    if (checked.length === 0) {
      ctx.onToast('Select at least one paper in the Citation Cluster Picker.');
      return;
    }
    insertAtCursor(` [${checked.join('; ')}]`);
    ctx.onToast(`Inserted citation cluster [${checked.join('; ')}]`);
  });
  stage.querySelectorAll<HTMLButtonElement>('[data-open-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.openDoc;
      if (id) ctx.onOpenDoc(id, 1);
    });
  });

  // Phrasebank
  stage.querySelector<HTMLSelectElement>('#aos-w-phrase-cat')?.addEventListener('change', (e) => {
    w.selectedPhraseCategory = Number((e.target as HTMLSelectElement).value) || 0;
    saveState(state);
    rerenderAll();
  });
  stage.querySelectorAll<HTMLButtonElement>('[data-phrase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.phrase ?? '';
      insertAtCursor(p);
      ctx.onToast('Inserted scholarly phrase at cursor');
    });
  });

  // Track changes actions
  const applyTcDecision = (tc: TrackedChangeItem, decision: 'accept' | 'reject') => {
    tc.status = decision === 'accept' ? 'accepted' : 'rejected';
    if (tc.kind === 'insert' && decision === 'reject') {
      w.bodyMarkdown = w.bodyMarkdown.replace(tc.text, '');
    } else if (tc.kind === 'delete' && decision === 'accept') {
      w.bodyMarkdown = w.bodyMarkdown.replace(tc.text, '');
    } else if (tc.kind === 'delete' && decision === 'reject' && !w.bodyMarkdown.includes(tc.text)) {
      w.bodyMarkdown += `\n${tc.text}`;
    }
    w.baselineSnapshot = w.bodyMarkdown;
  };

  stage.querySelectorAll<HTMLButtonElement>('[data-tc-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.tcId;
      const act = btn.dataset.tcAct as 'accept' | 'reject';
      const item = w.trackedChanges.find((c) => c.id === id);
      if (item) {
        applyTcDecision(item, act);
        saveState(state);
        rerenderAll();
      }
    });
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-accept-all')?.addEventListener('click', () => {
    for (const tc of w.trackedChanges) {
      if (tc.status === 'pending') applyTcDecision(tc, 'accept');
    }
    saveState(state);
    ctx.onToast('Accepted all pending tracked changes.');
    rerenderAll();
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-reject-all')?.addEventListener('click', () => {
    for (const tc of w.trackedChanges) {
      if (tc.status === 'pending') applyTcDecision(tc, 'reject');
    }
    saveState(state);
    ctx.onToast('Rejected and reverted all pending tracked changes.');
    rerenderAll();
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-rec-ins')?.addEventListener('click', () => {
    if (!bodyTa || bodyTa.selectionStart === bodyTa.selectionEnd) {
      ctx.onToast('Select text in the manuscript editor first.');
      return;
    }
    const txt = w.bodyMarkdown.slice(bodyTa.selectionStart, bodyTa.selectionEnd).trim();
    w.trackedChanges.unshift({
      id: uid('tc'), kind: 'insert', text: txt, beforeContext: 'Manual selection',
      author: w.currentAuthor, createdAt: localYmdHm(), status: 'pending',
    });
    saveState(state);
    rerenderAll();
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-rec-del')?.addEventListener('click', () => {
    if (!bodyTa || bodyTa.selectionStart === bodyTa.selectionEnd) {
      ctx.onToast('Select text in the manuscript editor to mark for deletion.');
      return;
    }
    const txt = w.bodyMarkdown.slice(bodyTa.selectionStart, bodyTa.selectionEnd).trim();
    w.trackedChanges.unshift({
      id: uid('tc'), kind: 'delete', text: txt, beforeContext: 'Marked deletion',
      author: w.currentAuthor, createdAt: localYmdHm(), status: 'pending',
    });
    saveState(state);
    rerenderAll();
  });

  // Margin comments resolve & reply
  stage.querySelectorAll<HTMLButtonElement>('[data-mc-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mc = w.marginComments.find((m) => m.id === btn.dataset.mcToggle);
      if (mc) {
        mc.resolved = !mc.resolved;
        saveState(state);
        rerenderAll();
      }
    });
  });

  stage.querySelectorAll<HTMLButtonElement>('[data-mc-reply-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.mcReplyBtn ?? '';
      const inp = stage.querySelector<HTMLInputElement>(`[data-mc-reply-in="${id}"]`);
      const text = inp?.value.trim() ?? '';
      const mc = w.marginComments.find((m) => m.id === id);
      if (mc && text) {
        mc.replies.push({
          id: uid('mcr'),
          author: w.currentAuthor,
          text,
          createdAt: localYmdHm(),
        });
        saveState(state);
        rerenderAll();
      }
    });
  });
}

// ============================================================================
// 11. Sub-Workbench 2: Calc Statistical Sheet & Publication SVG Chart Studio
// ============================================================================

function computeScaleColor(norm01: number, scale: ColorScaleId): { bg: string; fg: string } | null {
  if (scale === 'none' || !Number.isFinite(norm01)) return null;
  const t = Math.max(0, Math.min(1, norm01));
  if (scale === 'viridis') {
    // 5-stop Viridis interpolation (#440154 -> #3b528b -> #21918c -> #5ec962 -> #fde725)
    const stops: [number, number, number][] = [
      [68, 1, 84],
      [59, 82, 139],
      [33, 145, 140],
      [94, 201, 98],
      [253, 231, 37],
    ];
    const pos = t * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(pos));
    const f = pos - i;
    const r = Math.round(stops[i][0] + f * (stops[i + 1][0] - stops[i][0]));
    const g = Math.round(stops[i][1] + f * (stops[i + 1][1] - stops[i][1]));
    const b = Math.round(stops[i][2] + f * (stops[i + 1][2] - stops[i][2]));
    return { bg: `rgba(${r},${g},${b},0.34)`, fg: 'inherit' };
  }
  if (scale === 'coolwarm') {
    const r = Math.round(59 + t * (220 - 59));
    const g = Math.round(130 + (1 - Math.abs(t - 0.5) * 2) * 95 - t * 40);
    const b = Math.round(246 - t * (246 - 48));
    return { bg: `rgba(${r},${g},${b},0.30)`, fg: 'inherit' };
  }
  // Green-Yellow-Red
  const r = t < 0.5 ? Math.round(34 + t * 2 * (234 - 34)) : 234;
  const g = t < 0.5 ? 197 : Math.round(179 - (t - 0.5) * 2 * (179 - 55));
  const b = 65;
  return { bg: `rgba(${r},${g},${b},0.30)`, fg: 'inherit' };
}

function buildCalcFodsXml(c: CalcState, evaluated: Record<string, string>): string {
  let rowsXml = '';
  for (let r = 1; r <= c.rowCount; r++) {
    let cellsXml = '';
    for (let col = 1; col <= c.colCount; col++) {
      const raw = c.cells[`${r}:${col}`] ?? '';
      const disp = evaluated[`${r}:${col}`] ?? '';
      const numVal = Number(disp);
      const isNum = disp !== '' && Number.isFinite(numVal);
      const formulaAttr = raw.startsWith('=') ? ` table:formula="of:${escapeXml(raw)}"` : '';
      const valAttr = isNum
        ? ` office:value-type="float" office:value="${numVal}"`
        : ` office:value-type="string"`;
      cellsXml += `<table:table-cell${valAttr}${formulaAttr}><text:p>${escapeXml(disp)}</text:p></table:table-cell>`;
    }
    rowsXml += `<table:table-row>${cellsXml}</table:table-row>\n        `;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2"
  office:version="1.3"
  office:mimetype="application/vnd.oasis.opendocument.spreadsheet">
  <office:body>
    <office:spreadsheet>
      <table:table table:name="${escapeXml(c.sheetName)}">
        ${rowsXml}
      </table:table>
    </office:spreadsheet>
  </office:body>
</office:document>`;
}

function buildDelimitedFromCalc(c: CalcState, evaluated: Record<string, string>, sep: ',' | '\t'): string {
  const lines: string[] = [];
  for (let r = 1; r <= c.rowCount; r++) {
    const rowVals: string[] = [];
    let anyNonEmpty = false;
    for (let col = 1; col <= c.colCount; col++) {
      const v = evaluated[`${r}:${col}`] ?? '';
      if (v !== '') anyNonEmpty = true;
      rowVals.push(sep === ',' && (v.includes(',') || v.includes('"')) ? `"${v.replace(/"/g, '""')}"` : v);
    }
    if (anyNonEmpty) lines.push(rowVals.join(sep));
  }
  return lines.join('\n');
}

const SUMMARY_LABEL_RE = /^(?:(?:MEAN|MEDIAN|SD|STDEV|OLS|REGRESSION|SUMMARY|TOTAL|TESTS)\b|N \()/i;

/**
 * Last data row of the sheet. The data block ends at the first summary row: a row whose first cell is a
 * summary label, or whose remaining non-empty cells are all formulas.
 */
/** Groups the data rows by the pivot column and summarises the value column (summary rows are excluded). */
export function computeCalcPivot(
  c: Pick<CalcState, 'cells' | 'rowCount' | 'colCount' | 'pivotGroupCol' | 'pivotValueCol'>,
  evaluated: Record<string, string>
) {
  const endDataRow = detectDataEndRow(c);
  const pivotMap = new Map<string, number[]>();
  for (let r = 2; r <= endDataRow; r++) {
    const grp = (evaluated[`${r}:${c.pivotGroupCol}`] ?? '').trim() || '(Blank)';
    const valStr = evaluated[`${r}:${c.pivotValueCol}`] ?? '';
    const val = Number(valStr);
    if (valStr !== '' && Number.isFinite(val)) {
      const arr = pivotMap.get(grp) ?? [];
      arr.push(val);
      pivotMap.set(grp, arr);
    }
  }
  return Array.from(pivotMap.entries()).map(([grp, vals]) => ({ grp, d: computeDescriptives(vals) }));
}

export function detectDataEndRow(c: Pick<CalcState, 'cells' | 'rowCount' | 'colCount'>): number {
  let maxRow = 1;
  for (let r = 2; r <= c.rowCount; r++) {
    const col1 = (c.cells[`${r}:1`] ?? '').trim();
    if (SUMMARY_LABEL_RE.test(col1)) break;
    const rest: string[] = [];
    for (let col = 2; col <= c.colCount; col++) {
      const raw = (c.cells[`${r}:${col}`] ?? '').trim();
      if (raw !== '') rest.push(raw);
    }
    if (col1 !== '' && rest.length > 0 && rest.every((v) => v.startsWith('='))) break;
    let hasRawData = false;
    for (let col = 1; col <= c.colCount; col++) {
      const raw = (c.cells[`${r}:${col}`] ?? '').trim();
      if (raw !== '' && !raw.startsWith('=')) hasRawData = true;
    }
    if (hasRawData) maxRow = r;
  }
  return Math.max(2, maxRow);
}

function buildCalcChartSvg(c: CalcState, evaluated: Record<string, string>): { svg: string; olsSummary: OlsResult | null } {
  const w = 680;
  const h = 380;
  const padL = 62;
  const padR = 26;
  const padT = 48;
  const padB = 52;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const endRow = detectDataEndRow(c);

  const xHeader = evaluated[`1:${c.chartXCol}`] || colIdxToLabel(c.chartXCol);
  const yHeader = evaluated[`1:${c.chartYCol}`] || colIdxToLabel(c.chartYCol);
  const gHeader = evaluated[`1:${c.chartGroupCol}`] || colIdxToLabel(c.chartGroupCol);

  const pairs: { xNum: number; yNum: number; xCat: string; group: string }[] = [];
  for (let r = 2; r <= endRow; r++) {
    const xv = evaluated[`${r}:${c.chartXCol}`] ?? '';
    const yv = evaluated[`${r}:${c.chartYCol}`] ?? '';
    const gv = (evaluated[`${r}:${c.chartGroupCol}`] ?? '').trim() || 'All';
    const yn = Number(yv);
    if (yv !== '' && Number.isFinite(yn)) {
      pairs.push({ xNum: Number(xv), yNum: yn, xCat: xv || `R${r}`, group: gv });
    }
  }

  const svgHeader = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#1e293b;">`;

  if (pairs.length === 0) {
    return {
      olsSummary: null,
      svg: `${svgHeader}<text x="${w / 2}" y="${h / 2}" text-anchor="middle" fill="#64748b" font-size="14">Select numeric Y column with at least 2 observations.</text></svg>`,
    };
  }

  // 1. Scatter Plot + OLS Line + Curved 95% Confidence Band
  if (c.chartKind === 'scatter_ols') {
    const numPairs = pairs.filter((p) => Number.isFinite(p.xNum));
    const xs = numPairs.map((p) => p.xNum);
    const ys = numPairs.map((p) => p.yNum);
    const ols = computeOlsRegression(xs, ys);
    if (numPairs.length < 2) {
      return {
        olsSummary: null,
        svg: `${svgHeader}<text x="${w / 2}" y="${h / 2}" text-anchor="middle" fill="#64748b">Selected X column (${escapeXml(xHeader)}) needs numeric values for OLS Scatter.</text></svg>`,
      };
    }
    const xMinRaw = Math.min(...xs);
    const xMaxRaw = Math.max(...xs);
    const yMinRaw = Math.min(...ys);
    const yMaxRaw = Math.max(...ys);
    const xSpan = Math.max(1e-6, xMaxRaw - xMinRaw);
    const ySpan = Math.max(1e-6, yMaxRaw - yMinRaw);
    const xMin = xMinRaw - 0.08 * xSpan;
    const xMax = xMaxRaw + 0.08 * xSpan;
    const yMin = yMinRaw - 0.16 * ySpan;
    const yMax = yMaxRaw + 0.16 * ySpan;

    const sx = (v: number) => padL + ((v - xMin) / (xMax - xMin)) * plotW;
    const sy = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

    let bandMarkup = '';
    let lineMarkup = '';
    let subtitle = `${escapeXml(xHeader)} vs ${escapeXml(yHeader)} (N = ${numPairs.length})`;
    if (ols) {
      const tCrit = tCritTwoTailed(0.05, ols.df);
      const steps = 36;
      const upperPts: string[] = [];
      const lowerPts: string[] = [];
      for (let i = 0; i <= steps; i++) {
        const x0 = xMinRaw + (i / steps) * xSpan;
        const yHat = ols.alpha + ols.beta * x0;
        const seFit = ols.sResid * Math.sqrt(1 / ols.n + Math.pow(x0 - ols.meanX, 2) / ols.sxx);
        upperPts.push(`${sx(x0).toFixed(1)},${sy(yHat + tCrit * seFit).toFixed(1)}`);
        lowerPts.unshift(`${sx(x0).toFixed(1)},${sy(yHat - tCrit * seFit).toFixed(1)}`);
      }
      bandMarkup = `<polygon points="${[...upperPts, ...lowerPts].join(' ')}" fill="rgba(37,99,235,0.15)" stroke="none"/>`;
      const y1 = ols.alpha + ols.beta * xMinRaw;
      const y2 = ols.alpha + ols.beta * xMaxRaw;
      lineMarkup = `<line x1="${sx(xMinRaw).toFixed(1)}" y1="${sy(y1).toFixed(1)}" x2="${sx(xMaxRaw).toFixed(1)}" y2="${sy(y2).toFixed(1)}" stroke="#1d4ed8" stroke-width="2.3"/>`;
      subtitle = `OLS: Ŷ = ${fmtNum(ols.alpha, 2)} + ${fmtNum(ols.beta, 3)}·X | R² = ${fmtNum(ols.r2, 3)} | t(${ols.df}) = ${fmtNum(ols.tStat, 2)}, p ${fmtP(ols.pValue)}`;
    }

    const xTicks = niceTicks(xMin, xMax, 6);
    const yTicks = niceTicks(yMin, yMax, 6);
    const xDec = tickDecimals(xTicks);
    const yDec = tickDecimals(yTicks);
    const gridMarkup =
      xTicks
        .map(
          (xv) => `
          <line x1="${sx(xv).toFixed(1)}" y1="${padT}" x2="${sx(xv).toFixed(1)}" y2="${padT + plotH}" stroke="#e2e8f0" stroke-dasharray="3 3"/>
          <text x="${sx(xv).toFixed(1)}" y="${padT + plotH + 17}" text-anchor="middle" font-size="11" fill="#475569">${xv.toFixed(xDec)}</text>`
        )
        .join('') +
      yTicks
        .map(
          (yv) => `
          <line x1="${padL}" y1="${sy(yv).toFixed(1)}" x2="${padL + plotW}" y2="${sy(yv).toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3 3"/>
          <text x="${padL - 8}" y="${sy(yv).toFixed(1)}" dominant-baseline="middle" text-anchor="end" font-size="11" fill="#475569">${yv.toFixed(yDec)}</text>`
        )
        .join('');

    const dots = numPairs
      .map(
        (p) =>
          `<circle cx="${sx(p.xNum).toFixed(1)}" cy="${sy(p.yNum).toFixed(1)}" r="4.8" fill="#0f766e" fill-opacity="0.88" stroke="#ffffff" stroke-width="1.2"><title>${escapeXml(p.group)}: (${p.xNum}, ${p.yNum})</title></circle>`
      )
      .join('');

    return {
      olsSummary: ols,
      svg: `${svgHeader}
        <text x="${w / 2}" y="22" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0f172a">${escapeXml(c.chartTitle || `${xHeader} vs ${yHeader}`)}</text>
        <text x="${w / 2}" y="39" text-anchor="middle" font-size="11.5" fill="#334155">${escapeXml(subtitle)}</text>
        ${gridMarkup}
        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#94a3b8" stroke-width="1.2"/>
        ${bandMarkup}
        ${lineMarkup}
        ${dots}
        <text x="${padL + plotW / 2}" y="${h - 10}" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b">${escapeXml(xHeader)}</text>
        <text x="16" y="${padT + plotH / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b" transform="rotate(-90 16 ${padT + plotH / 2})">${escapeXml(yHeader)}</text>
      </svg>`,
    };
  }

  // 2. Grouped Bar Chart with ±1 SE Error Whiskers
  if (c.chartKind === 'grouped_bar') {
    const groups = new Map<string, number[]>();
    for (const p of pairs) {
      const key = p.group || p.xCat;
      const arr = groups.get(key) ?? [];
      arr.push(p.yNum);
      groups.set(key, arr);
    }
    const stats = Array.from(groups.entries()).map(([gName, vals]) => ({ gName, d: computeDescriptives(vals) }));
    const yMax = Math.max(1, ...stats.map((s) => s.d.mean + s.d.se)) * 1.18;
    const yMin = Math.min(0, ...stats.map((s) => s.d.mean - s.d.se));
    const sy = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
    const zeroY = sy(0);
    const slotW = plotW / Math.max(1, stats.length);
    const barW = Math.min(58, slotW * 0.56);
    const palette = ['#2563eb', '#0d9488', '#d97706', '#7c3aed', '#db2777', '#059669'];

    const bars = stats
      .map((st, idx) => {
        const cx = padL + idx * slotW + slotW / 2;
        const topY = Math.min(zeroY, sy(st.d.mean));
        const bh = Math.max(2, Math.abs(zeroY - sy(st.d.mean)));
        const hiY = sy(st.d.mean + st.d.se);
        const loY = sy(st.d.mean - st.d.se);
        const col = palette[idx % palette.length];
        return `
          <rect x="${(cx - barW / 2).toFixed(1)}" y="${topY.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${col}" fill-opacity="0.82" rx="3"/>
          <line x1="${cx.toFixed(1)}" y1="${hiY.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${loY.toFixed(1)}" stroke="#0f172a" stroke-width="1.8"/>
          <line x1="${(cx - 7).toFixed(1)}" y1="${hiY.toFixed(1)}" x2="${(cx + 7).toFixed(1)}" y2="${hiY.toFixed(1)}" stroke="#0f172a" stroke-width="1.8"/>
          <line x1="${(cx - 7).toFixed(1)}" y1="${loY.toFixed(1)}" x2="${(cx + 7).toFixed(1)}" y2="${loY.toFixed(1)}" stroke="#0f172a" stroke-width="1.8"/>
          <text x="${cx.toFixed(1)}" y="${(hiY - 6).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#1e293b">${fmtNum(st.d.mean, 2)} (±${fmtNum(st.d.se, 2)})</text>
          <text x="${cx.toFixed(1)}" y="${padT + plotH + 18}" text-anchor="middle" font-size="11" fill="#334155">${escapeXml(st.gName.slice(0, 14))} (n=${st.d.n})</text>
        `;
      })
      .join('');

    return {
      olsSummary: null,
      svg: `${svgHeader}
        <text x="${w / 2}" y="24" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0f172a">Group Means ± 1 SE: ${escapeXml(yHeader)} by ${escapeXml(gHeader)}</text>
        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#94a3b8"/>
        <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${padL + plotW}" y2="${zeroY.toFixed(1)}" stroke="#64748b"/>
        ${bars}
        <text x="16" y="${padT + plotH / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b" transform="rotate(-90 16 ${padT + plotH / 2})">${escapeXml(yHeader)}</text>
      </svg>`,
    };
  }

  // 3. Line Trend Chart
  if (c.chartKind === 'line_trend') {
    const ys = pairs.map((p) => p.yNum);
    const d = computeDescriptives(ys);
    const ySpan = Math.max(1e-6, d.max - d.min);
    const yMin = d.min - 0.12 * ySpan;
    const yMax = d.max + 0.12 * ySpan;
    const sx = (idx: number) => padL + (idx / Math.max(1, pairs.length - 1)) * plotW;
    const sy = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
    const pts = pairs.map((p, idx) => `${sx(idx).toFixed(1)},${sy(p.yNum).toFixed(1)}`).join(' ');
    const meanY = sy(d.mean);

    const markers = pairs
      .map(
        (p, idx) => `
        <circle cx="${sx(idx).toFixed(1)}" cy="${sy(p.yNum).toFixed(1)}" r="4" fill="#2563eb" stroke="#fff" stroke-width="1.2"/>
        <text x="${sx(idx).toFixed(1)}" y="${padT + plotH + 17}" text-anchor="middle" font-size="10" fill="#475569">${escapeXml(p.xCat.slice(0, 8))}</text>`
      )
      .join('');

    return {
      olsSummary: null,
      svg: `${svgHeader}
        <text x="${w / 2}" y="24" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0f172a">Series Trend: ${escapeXml(yHeader)} (Mean = ${fmtNum(d.mean, 2)})</text>
        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#94a3b8"/>
        <line x1="${padL}" y1="${meanY.toFixed(1)}" x2="${padL + plotW}" y2="${meanY.toFixed(1)}" stroke="#dc2626" stroke-dasharray="5 4"/>
        <polyline fill="none" stroke="#2563eb" stroke-width="2.4" points="${pts}"/>
        ${markers}
      </svg>`,
    };
  }

  // 4. Histogram + Fitted Normal Curve
  if (c.chartKind === 'histogram') {
    const ys = pairs.map((p) => p.yNum);
    const d = computeDescriptives(ys);
    const kBins = Math.max(3, Math.min(18, c.histBins || 6));
    const span = Math.max(1e-6, d.max - d.min);
    const binWidth = span / kBins;
    const counts = new Array<number>(kBins).fill(0);
    for (const v of ys) {
      const idx = Math.min(kBins - 1, Math.max(0, Math.floor((v - d.min) / binWidth)));
      counts[idx]++;
    }
    const maxCnt = Math.max(1, ...counts) * 1.2;
    const sx = (v: number) => padL + ((v - d.min) / span) * plotW;
    const sy = (cnt: number) => padT + plotH - (cnt / maxCnt) * plotH;

    const bars = counts
      .map((cnt, idx) => {
        const x0 = d.min + idx * binWidth;
        const bx = sx(x0);
        const bw = Math.max(4, plotW / kBins - 3);
        const by = sy(cnt);
        return `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${(padT + plotH - by).toFixed(1)}" fill="#0d9488" fill-opacity="0.72" stroke="#0f766e"/>
          <text x="${(bx + bw / 2).toFixed(1)}" y="${padT + plotH + 16}" text-anchor="middle" font-size="10" fill="#475569">${fmtNum(x0 + binWidth / 2, 1)}</text>`;
      })
      .join('');

    // Normal overlay scaled to count units: N * binWidth * normalPdf(x)
    let curvePts = '';
    if (d.sd > 1e-9) {
      const pts: string[] = [];
      for (let s = 0; s <= 48; s++) {
        const xv = d.min + (s / 48) * span;
        const pdf = (1 / (d.sd * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * Math.pow((xv - d.mean) / d.sd, 2));
        const expectedCnt = d.n * binWidth * pdf;
        pts.push(`${sx(xv).toFixed(1)},${sy(expectedCnt).toFixed(1)}`);
      }
      curvePts = `<polyline fill="none" stroke="#dc2626" stroke-width="2.2" points="${pts.join(' ')}"/>`;
    }

    return {
      olsSummary: null,
      svg: `${svgHeader}
        <text x="${w / 2}" y="24" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0f172a">Distribution &amp; Normal Fit: ${escapeXml(yHeader)} (μ = ${fmtNum(d.mean, 2)}, SD = ${fmtNum(d.sd, 2)}, Skew = ${fmtNum(d.skew, 2)})</text>
        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#94a3b8"/>
        ${bars}
        ${curvePts}
      </svg>`,
    };
  }

  // 5. Tukey Box-and-Whisker Plot (grouped by categorical Group column)
  const groups = new Map<string, number[]>();
  for (const p of pairs) {
    const arr = groups.get(p.group) ?? [];
    arr.push(p.yNum);
    groups.set(p.group, arr);
  }
  const allY = pairs.map((p) => p.yNum);
  const allDesc = computeDescriptives(allY);
  const span = Math.max(1e-6, allDesc.max - allDesc.min);
  const yMin = allDesc.min - 0.12 * span;
  const yMax = allDesc.max + 0.12 * span;
  const sy = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
  const entries = Array.from(groups.entries());
  const slotW = plotW / Math.max(1, entries.length);
  const boxW = Math.min(64, slotW * 0.48);

  const boxes = entries
    .map(([gName, vals], idx) => {
      const sorted = [...vals].sort((a, b) => a - b);
      const d = computeDescriptives(sorted);
      const lowFence = d.q1 - 1.5 * d.iqr;
      const highFence = d.q3 + 1.5 * d.iqr;
      const inliers = sorted.filter((v) => v >= lowFence && v <= highFence);
      const wLow = inliers.length > 0 ? inliers[0] : d.min;
      const wHigh = inliers.length > 0 ? inliers[inliers.length - 1] : d.max;
      const outliers = sorted.filter((v) => v < lowFence || v > highFence);
      const cx = padL + idx * slotW + slotW / 2;
      const q3Y = sy(d.q3);
      const q1Y = sy(d.q1);
      const medY = sy(d.median);

      const jitterDots = sorted
        .map((v, j) => {
          const jx = cx + (((j * 37) % 19) - 9) * 1.4;
          const isOut = outliers.includes(v);
          return `<circle cx="${jx.toFixed(1)}" cy="${sy(v).toFixed(1)}" r="${isOut ? 4.2 : 2.8}" fill="${isOut ? '#dc2626' : '#1e40af'}" fill-opacity="0.7"/>`;
        })
        .join('');

      return `
        <line x1="${cx.toFixed(1)}" y1="${sy(wHigh).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${q3Y.toFixed(1)}" stroke="#334155" stroke-width="1.6"/>
        <line x1="${cx.toFixed(1)}" y1="${q1Y.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${sy(wLow).toFixed(1)}" stroke="#334155" stroke-width="1.6"/>
        <line x1="${(cx - 10).toFixed(1)}" y1="${sy(wHigh).toFixed(1)}" x2="${(cx + 10).toFixed(1)}" y2="${sy(wHigh).toFixed(1)}" stroke="#334155" stroke-width="1.6"/>
        <line x1="${(cx - 10).toFixed(1)}" y1="${sy(wLow).toFixed(1)}" x2="${(cx + 10).toFixed(1)}" y2="${sy(wLow).toFixed(1)}" stroke="#334155" stroke-width="1.6"/>
        <rect x="${(cx - boxW / 2).toFixed(1)}" y="${q3Y.toFixed(1)}" width="${boxW.toFixed(1)}" height="${Math.max(2, q1Y - q3Y).toFixed(1)}" fill="rgba(59,130,246,0.22)" stroke="#1d4ed8" stroke-width="1.7"/>
        <line x1="${(cx - boxW / 2).toFixed(1)}" y1="${medY.toFixed(1)}" x2="${(cx + boxW / 2).toFixed(1)}" y2="${medY.toFixed(1)}" stroke="#0f172a" stroke-width="2.4"/>
        ${jitterDots}
        <text x="${cx.toFixed(1)}" y="${padT + plotH + 18}" text-anchor="middle" font-size="11" fill="#334155">${escapeXml(gName.slice(0, 14))}</text>
      `;
    })
    .join('');

  return {
    olsSummary: null,
    svg: `${svgHeader}
      <text x="${w / 2}" y="24" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0f172a">Tukey Box-and-Whisker Plot: ${escapeXml(yHeader)} by ${escapeXml(gHeader)}</text>
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#94a3b8"/>
      ${boxes}
      <text x="16" y="${padT + plotH / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="#1e293b" transform="rotate(-90 16 ${padT + plotH / 2})">${escapeXml(yHeader)}</text>
    </svg>`,
  };
}

function renderCalcSubSuite(
  host: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const c = state.calc;
  const evaluated = evaluateSpreadsheetGrid(c);
  const endDataRow = detectDataEndRow(c);

  // Per-column min/max across data rows for conditional color scale
  const colMinMax = new Map<number, { min: number; max: number }>();
  for (let col = 1; col <= c.colCount; col++) {
    const nums: number[] = [];
    for (let r = 2; r <= endDataRow; r++) {
      const v = Number(evaluated[`${r}:${col}`]);
      if (evaluated[`${r}:${col}`] !== '' && Number.isFinite(v)) nums.push(v);
    }
    if (nums.length >= 2) {
      colMinMax.set(col, { min: Math.min(...nums), max: Math.max(...nums) });
    }
  }

  // Summary Pivot Grouping (data rows only)
  const pivotRows = computeCalcPivot(c, evaluated);

  // Chart SVG & OLS diagnostics
  const chartOut = buildCalcChartSvg(c, evaluated);

  const selAddr = `${colIdxToLabel(c.selectedCol)}${c.selectedRow}`;
  const selRaw = c.cells[`${c.selectedRow}:${c.selectedCol}`] ?? '';
  const selEval = evaluated[`${c.selectedRow}:${c.selectedCol}`] ?? '';

  const colOptions = (selected: number) =>
    Array.from({ length: c.colCount }, (_, idx) => {
      const col = idx + 1;
      const hdr = evaluated[`1:${col}`] || colIdxToLabel(col);
      return `<option value="${col}" ${col === selected ? 'selected' : ''}>${colIdxToLabel(col)}: ${escapeHtml(hdr.slice(0, 18))}</option>`;
    }).join('');

  host.innerHTML = `
    <div class="aos-toolbar">
      <span class="aos-badge" style="font-family:monospace;font-size:12.5px;">${selAddr}</span>
      <input class="aos-input" id="aos-c-fbar" aria-label="Cell formula" style="flex:1;min-width:220px;font-family:monospace;" placeholder="Enter value or =SUM(C2:C13), =SLOPE(D2:D13, C2:C13), =T.TEST(A, B, 2, 3)" value="${escapeHtml(selRaw)}" />
      <span class="aos-muted">Value: <strong>${escapeHtml(selEval)}</strong></span>
      <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-c-apply-cell">Apply</button>
      <button class="aos-btn aos-btn-sm" id="aos-c-add-row">+ Row</button>
      <button class="aos-btn aos-btn-sm" id="aos-c-add-col">+ Col</button>
    </div>

    <div class="aos-toolbar" style="justify-content:space-between;">
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
        <label class="aos-muted">Color Scale:</label>
        <select class="aos-select" id="aos-c-scale">
          <option value="none" ${c.colorScale === 'none' ? 'selected' : ''}>None</option>
          <option value="viridis" ${c.colorScale === 'viridis' ? 'selected' : ''}>Viridis Perceptual</option>
          <option value="coolwarm" ${c.colorScale === 'coolwarm' ? 'selected' : ''}>Cool–Warm Diverging</option>
          <option value="gyr" ${c.colorScale === 'gyr' ? 'selected' : ''}>Green–Yellow–Red Heatmap</option>
        </select>
        <button class="aos-btn aos-btn-sm" id="aos-c-load-panel">Dataset: R&amp;D Panel</button>
        <button class="aos-btn aos-btn-sm" id="aos-c-load-vault">Populate from Vault Docs (${ctx.docs.length})</button>
        <button class="aos-btn aos-btn-sm" id="aos-c-paste-btn">Paste CSV/TSV</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center;">
        <button class="aos-btn aos-btn-sm" id="aos-c-exp-fods">LibreOffice .fods</button>
        <button class="aos-btn aos-btn-sm" id="aos-c-exp-csv">Export .csv</button>
        <button class="aos-btn aos-btn-sm" id="aos-c-exp-tsv">Export .tsv</button>
      </div>
    </div>

    <div id="aos-c-paste-drawer" class="aos-card" style="display:none;">
      <div class="aos-card-title"><span>Paste CSV or Tab-Separated Data</span></div>
      <textarea class="aos-textarea" id="aos-c-paste-ta" rows="4" style="width:100%;font-family:monospace;" placeholder="Group,X,Y&#10;Control,10.2,4.1&#10;Treat,15.8,6.4"></textarea>
      <div style="margin-top:6px;display:flex;gap:6px;">
        <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-c-paste-commit">Import into Sheet</button>
        <label class="aos-btn aos-btn-sm">Load .csv/.tsv File <input type="file" id="aos-c-file-in" accept=".csv,.tsv,.txt" style="display:none;"/></label>
      </div>
    </div>

    <div class="aos-calc-wrap" style="margin-bottom:12px;">
      <table class="aos-calc-table">
        <thead>
          <tr>
            <th style="width:38px;">#</th>
            ${Array.from({ length: c.colCount }, (_, i) => `<th>${colIdxToLabel(i + 1)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${Array.from({ length: c.rowCount }, (_, rIdx) => {
            const r = rIdx + 1;
            const tds = Array.from({ length: c.colCount }, (__, cIdx) => {
              const col = cIdx + 1;
              const disp = evaluated[`${r}:${col}`] ?? '';
              const raw = c.cells[`${r}:${col}`] ?? '';
              const isSel = r === c.selectedRow && col === c.selectedCol;
              const isHeader = r === 1;
              const isFormula = raw.startsWith('=');
              let styleStr = isHeader ? 'font-weight:700;background:var(--q-light);' : isFormula ? 'font-weight:600;' : '';
              if (r >= 2 && r <= endDataRow && c.colorScale !== 'none' && (c.colorScaleCol === 0 || c.colorScaleCol === col)) {
                const mm = colMinMax.get(col);
                const nv = Number(disp);
                if (mm && disp !== '' && Number.isFinite(nv) && mm.max > mm.min) {
                  const tint = computeScaleColor((nv - mm.min) / (mm.max - mm.min), c.colorScale);
                  if (tint) styleStr += `background:${tint.bg};`;
                }
              }
              return `<td><div class="aos-calc-cell ${isSel ? 'selected' : ''}" style="${styleStr}" data-cr="${r}" data-cc="${col}" title="${escapeHtml(raw || disp)}">${escapeHtml(disp)}</div></td>`;
            }).join('');
            return `<tr><th style="width:38px;">${r}</th>${tds}</tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>

    <div class="aos-grid-2">
      <!-- Publication SVG Chart Studio -->
      <div class="aos-card">
        <div class="aos-card-title">
          <span>Publication SVG Chart &amp; Econometric Fit Studio</span>
          <div style="display:flex;gap:5px;">
            <button class="aos-btn aos-btn-sm" id="aos-c-dl-svg">Download .svg</button>
            <button class="aos-btn aos-btn-sm" id="aos-c-dl-png">Download 2x .png</button>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-c-push-slide">Embed in Slide Deck</button>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;align-items:center;">
          <select class="aos-select" id="aos-c-ckind">
            <option value="scatter_ols" ${c.chartKind === 'scatter_ols' ? 'selected' : ''}>Scatter + OLS Line + 95% Band</option>
            <option value="grouped_bar" ${c.chartKind === 'grouped_bar' ? 'selected' : ''}>Grouped Bar ± 1 SE Whiskers</option>
            <option value="line_trend" ${c.chartKind === 'line_trend' ? 'selected' : ''}>Empirical Line Trend</option>
            <option value="histogram" ${c.chartKind === 'histogram' ? 'selected' : ''}>Histogram + Normal Curve</option>
            <option value="boxplot" ${c.chartKind === 'boxplot' ? 'selected' : ''}>Tukey Box-and-Whisker Plot</option>
          </select>
          <label class="aos-muted">X: <select class="aos-select" id="aos-c-cx">${colOptions(c.chartXCol)}</select></label>
          <label class="aos-muted">Y: <select class="aos-select" id="aos-c-cy">${colOptions(c.chartYCol)}</select></label>
          <label class="aos-muted">Group: <select class="aos-select" id="aos-c-cg">${colOptions(c.chartGroupCol)}</select></label>
        </div>
        <div class="aos-svg-frame">${chartOut.svg}</div>
        ${
          chartOut.olsSummary
            ? `<div class="aos-kpi-strip" style="margin-top:8px;margin-bottom:0;">
                <div class="aos-kpi"><div class="aos-muted">Slope β̂ (SE)</div><div class="aos-kpi-val">${fmtNum(chartOut.olsSummary.beta, 4)} (${fmtNum(chartOut.olsSummary.seBeta, 4)})</div></div>
                <div class="aos-kpi"><div class="aos-muted">Intercept α̂</div><div class="aos-kpi-val">${fmtNum(chartOut.olsSummary.alpha, 3)}</div></div>
                <div class="aos-kpi"><div class="aos-muted">R² / Adj. R²</div><div class="aos-kpi-val">${fmtNum(chartOut.olsSummary.r2, 3)} / ${fmtNum(chartOut.olsSummary.adjR2, 3)}</div></div>
                <div class="aos-kpi"><div class="aos-muted">t(${chartOut.olsSummary.df}) &amp; Exact p</div><div class="aos-kpi-val">${fmtNum(chartOut.olsSummary.tStat, 2)}, p ${fmtP(chartOut.olsSummary.pValue)}</div></div>
              </div>`
            : ''
        }
      </div>

      <!-- Summary Pivot Grouping -->
      <div class="aos-card">
        <div class="aos-card-title">
          <span>Summary Pivot Grouping</span>
          <button class="aos-btn aos-btn-sm" id="aos-c-pivot-tex">Copy LaTeX booktabs</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
          <label class="aos-muted">Group By:<br/><select class="aos-select" id="aos-c-pgrp">${colOptions(c.pivotGroupCol)}</select></label>
          <label class="aos-muted">Numeric Value:<br/><select class="aos-select" id="aos-c-pval">${colOptions(c.pivotValueCol)}</select></label>
        </div>
        <table class="aos-table">
          <thead>
            <tr><th>Category</th><th>N</th><th>Mean</th><th>SD</th><th>Median</th><th>SE</th></tr>
          </thead>
          <tbody>
            ${pivotRows
              .map(
                (pr) =>
                  `<tr><td><strong>${escapeHtml(pr.grp)}</strong></td><td>${pr.d.n}</td><td>${fmtNum(pr.d.mean, 2)}</td><td>${fmtNum(pr.d.sd, 2)}</td><td>${fmtNum(pr.d.median, 2)}</td><td>${fmtNum(pr.d.se, 2)}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
        <div class="aos-muted" style="margin-top:8px;">
          Supported Formulas: <code>=SUM</code>, <code>=AVERAGE</code>, <code>=MEDIAN</code>, <code>=STDEV</code>, <code>=SE</code>, <code>=CORREL</code>, <code>=SLOPE</code>, <code>=INTERCEPT</code>, <code>=RSQ</code>, <code>=T.TEST</code>, <code>=MIN</code>, <code>=MAX</code>, <code>=IF</code>, <code>=NPV</code>.
        </div>
      </div>
    </div>
  `;

  // Wire formula bar & cells
  const fbar = host.querySelector<HTMLInputElement>('#aos-c-fbar');
  const commitFormulaBar = () => {
    if (!fbar) return;
    c.cells[`${c.selectedRow}:${c.selectedCol}`] = fbar.value;
    saveState(state);
    rerenderAll();
  };
  host.querySelector<HTMLButtonElement>('#aos-c-apply-cell')?.addEventListener('click', commitFormulaBar);
  fbar?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      commitFormulaBar();
    }
  });

  host.querySelectorAll<HTMLElement>('[data-cr]').forEach((cellEl) => {
    cellEl.addEventListener('click', () => {
      c.selectedRow = Number(cellEl.dataset.cr) || 1;
      c.selectedCol = Number(cellEl.dataset.cc) || 1;
      saveState(state);
      rerenderAll();
      setTimeout(() => host.querySelector<HTMLInputElement>('#aos-c-fbar')?.focus(), 0);
    });
  });

  host.querySelector<HTMLButtonElement>('#aos-c-add-row')?.addEventListener('click', () => {
    c.rowCount += 1;
    saveState(state);
    rerenderAll();
  });
  host.querySelector<HTMLButtonElement>('#aos-c-add-col')?.addEventListener('click', () => {
    c.colCount += 1;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLSelectElement>('#aos-c-scale')?.addEventListener('change', (e) => {
    c.colorScale = (e.target as HTMLSelectElement).value as ColorScaleId;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-c-load-panel')?.addEventListener('click', () => {
    c.cells = createDefaultCalcCells();
    c.rowCount = 18;
    c.colCount = 8;
    saveState(state);
    ctx.onToast('Loaded Firm R&D Productivity Panel dataset.');
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-c-load-vault')?.addEventListener('click', () => {
    if (ctx.docs.length === 0) {
      ctx.onToast('Vault has 0 documents; keeping sample empirical dataset.');
      return;
    }
    const nextCells: Record<string, string> = {
      '1:1': 'Stage',
      '1:2': 'Citekey',
      '1:3': 'Year',
      '1:4': 'Pages',
      '1:5': 'Rating',
      '1:6': 'Title_Len',
    };
    const slice = ctx.docs.slice(0, 20);
    slice.forEach((d, idx) => {
      const r = idx + 2;
      nextCells[`${r}:1`] = d.reading_stage || 'unread';
      nextCells[`${r}:2`] = `@${d.citekey}`;
      nextCells[`${r}:3`] = String(d.year ?? 2024);
      nextCells[`${r}:4`] = String(d.page_or_spine_cnt || 14);
      nextCells[`${r}:5`] = String(d.rating || 4);
      nextCells[`${r}:6`] = String(d.title.length);
    });
    const sr = slice.length + 2;
    nextCells[`${sr}:1`] = 'MEAN';
    nextCells[`${sr}:2`] = `=COUNT(C2:C${sr - 1})`;
    nextCells[`${sr}:3`] = `=AVERAGE(C2:C${sr - 1})`;
    nextCells[`${sr}:4`] = `=AVERAGE(D2:D${sr - 1})`;
    nextCells[`${sr}:5`] = `=AVERAGE(E2:E${sr - 1})`;
    nextCells[`${sr}:6`] = `=CORREL(D2:D${sr - 1}, E2:E${sr - 1})`;
    c.cells = nextCells;
    c.rowCount = sr + 1;
    c.colCount = 6;
    c.chartXCol = 4;
    c.chartYCol = 5;
    c.pivotGroupCol = 1;
    c.pivotValueCol = 4;
    saveState(state);
    ctx.onToast(`Populated spreadsheet from ${slice.length} vault documents.`);
    rerenderAll();
  });

  // CSV / TSV paste & file import
  const pasteDrawer = host.querySelector<HTMLElement>('#aos-c-paste-drawer');
  host.querySelector<HTMLButtonElement>('#aos-c-paste-btn')?.addEventListener('click', () => {
    if (pasteDrawer) pasteDrawer.style.display = pasteDrawer.style.display === 'none' ? 'block' : 'none';
  });

  const applyCsvText = (rawText: string) => {
    const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return;
    const sep = lines[0].includes('\t') ? '\t' : ',';
    const nextCells: Record<string, string> = {};
    let maxC = 1;
    lines.forEach((ln, rIdx) => {
      const cols = ln.split(sep).map((s) => s.trim().replace(/^"|"$/g, ''));
      maxC = Math.max(maxC, cols.length);
      cols.forEach((v, cIdx) => {
        nextCells[`${rIdx + 1}:${cIdx + 1}`] = v;
      });
    });
    c.cells = nextCells;
    c.rowCount = Math.max(12, lines.length + 2);
    c.colCount = Math.max(4, maxC);
    saveState(state);
    ctx.onToast(`Imported ${lines.length} rows × ${maxC} columns.`);
    rerenderAll();
  };

  host.querySelector<HTMLButtonElement>('#aos-c-paste-commit')?.addEventListener('click', () => {
    const txt = host.querySelector<HTMLTextAreaElement>('#aos-c-paste-ta')?.value ?? '';
    applyCsvText(txt);
  });

  host.querySelector<HTMLInputElement>('#aos-c-file-in')?.addEventListener('change', (ev) => {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => applyCsvText(String(reader.result ?? ''));
    reader.readAsText(f);
  });

  // Exports
  host.querySelector<HTMLButtonElement>('#aos-c-exp-fods')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}.fods`, buildCalcFodsXml(c, evaluated), 'application/vnd.oasis.opendocument.spreadsheet+xml');
    ctx.onToast('Exported LibreOffice Calc (.fods) spreadsheet with live formulas');
  });
  host.querySelector<HTMLButtonElement>('#aos-c-exp-csv')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}.csv`, buildDelimitedFromCalc(c, evaluated, ','), 'text/csv;charset=utf-8');
    ctx.onToast('Exported .csv spreadsheet');
  });
  host.querySelector<HTMLButtonElement>('#aos-c-exp-tsv')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}.tsv`, buildDelimitedFromCalc(c, evaluated, '\t'), 'text/tab-separated-values;charset=utf-8');
    ctx.onToast('Exported .tsv spreadsheet');
  });

  // Chart & Pivot controls
  host.querySelector<HTMLSelectElement>('#aos-c-ckind')?.addEventListener('change', (e) => { c.chartKind = (e.target as HTMLSelectElement).value as CalcChartKind; saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-cx')?.addEventListener('change', (e) => { c.chartXCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-cy')?.addEventListener('change', (e) => { c.chartYCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-cg')?.addEventListener('change', (e) => { c.chartGroupCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-pgrp')?.addEventListener('change', (e) => { c.pivotGroupCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });
  host.querySelector<HTMLSelectElement>('#aos-c-pval')?.addEventListener('change', (e) => { c.pivotValueCol = Number((e.target as HTMLSelectElement).value); saveState(state); rerenderAll(); });

  host.querySelector<HTMLButtonElement>('#aos-c-dl-svg')?.addEventListener('click', () => {
    triggerBlobDownload(`${calcFilePrefix()}${c.sheetName}_${c.chartKind}.svg`, chartOut.svg, 'image/svg+xml;charset=utf-8');
    ctx.onToast('Downloaded vector SVG chart');
  });
  host.querySelector<HTMLButtonElement>('#aos-c-dl-png')?.addEventListener('click', () => {
    downloadSvgAsPng(chartOut.svg, `${c.sheetName}_${c.chartKind}.png`, ctx.onToast);
  });
  host.querySelector<HTMLButtonElement>('#aos-c-push-slide')?.addEventListener('click', () => {
    let figSlide = state.slides.slides.find((s) => s.layout === 'figure');
    if (!figSlide) {
      figSlide = {
        id: uid('sl'), layout: 'figure', title: 'Empirical Chart from Calc Sheet',
        subtitle: c.chartTitle, bullets: [], rightColTitle: '', rightColBullets: [],
        equationTex: '', equationCaption: '', figureSvg: chartOut.svg, figureCaption: `Generated from ${c.sheetName}`,
        speakerNotes: 'Discuss empirical distribution and regression slope.', targetSec: 90, recordedSec: 0,
      };
      state.slides.slides.push(figSlide);
    } else {
      figSlide.figureSvg = chartOut.svg;
    }
    state.slides.poster.embeddedSvg = chartOut.svg;
    saveState(state);
    ctx.onToast('Embedded SVG chart into Impress Slide Deck & Research Poster.');
  });

  host.querySelector<HTMLButtonElement>('#aos-c-pivot-tex')?.addEventListener('click', () => {
    const texRows = pivotRows
      .map((r) => `${r.grp} & ${r.d.n} & ${fmtNum(r.d.mean, 2)} & ${fmtNum(r.d.sd, 2)} & ${fmtNum(r.d.median, 2)} \\\\`)
      .join('\n');
    const tex = `\\begin{tabular}{lrrrr}\n\\toprule\nGroup & $N$ & Mean & SD & Median \\\\\n\\midrule\n${texRows}\n\\bottomrule\n\\end{tabular}`;
    navigator.clipboard?.writeText(tex).catch(() => {});
    triggerBlobDownload(`${c.sheetName}_pivot.tex`, tex, 'application/x-tex');
    ctx.onToast('Exported LaTeX booktabs summary pivot table.');
  });
}

// ============================================================================
// 12. Sub-Workbench 3: Impress Academic Slide Deck & 3-Column Poster Studio
// ============================================================================

let rehearsalIntervalId: number | null = null;
let rehearsalRunning = false;
let rehearsalSlideSec = 0;
let rehearsalTotalSec = 0;

function stopRehearsalTimer(): void {
  if (rehearsalIntervalId !== null) {
    window.clearInterval(rehearsalIntervalId);
    rehearsalIntervalId = null;
  }
  rehearsalRunning = false;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatSlideInlineText(text: string, docs: DocRecord[]): string {
  const mathSegs: string[] = [];
  const tokenized = text.replace(/\$([^$\n]+)\$/g, (_, expr: string) => {
    const i = mathSegs.length;
    mathSegs.push(safeRenderKatex(expr, false));
    return `@@SM_${i}@@`;
  });
  let html = escapeHtml(tokenized);
  html = html.replace(/@([A-Za-z0-9_:-]+)/g, (_, key: string) => {
    const e = resolveCitekeyEntry(key, docs);
    return `<span style="font-weight:600;opacity:0.9;">(${escapeHtml(e.shortAuthor)}, ${escapeHtml(e.year)})</span>`;
  });
  html = html.replace(/@@SM_(\d+)@@/g, (_, idx: string) => mathSegs[Number(idx)] ?? '');
  return html;
}

function collectDeckCitedEntries(slides: SlideItem[], docs: DocRecord[]): ResolvedBibEntry[] {
  const blob = slides
    .map((s) => [s.title, s.subtitle, ...s.bullets, ...s.rightColBullets, s.equationCaption, s.figureCaption].join(' '))
    .join('\n');
  const keys = extractCitedKeysInOrder(blob);
  return keys.map((k) => resolveCitekeyEntry(k, docs));
}

function renderSingleSlideCanvasHtml(slide: SlideItem, idx: number, total: number, allSlides: SlideItem[], docs: DocRecord[]): string {
  const header = `
    <div>
      <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));opacity:0.7;text-transform:uppercase;letter-spacing:0.06em;">Slide ${idx + 1} of ${total} • ${slide.layout.toUpperCase()}</div>
      <h2 style="margin:4px 0 4px;font-size:23px;line-height:1.25;">${formatSlideInlineText(slide.title, docs)}</h2>
      ${slide.subtitle ? `<div style="font-size:14px;opacity:0.82;margin-bottom:14px;">${formatSlideInlineText(slide.subtitle, docs)}</div>` : ''}
    </div>
  `;

  let body = '';
  if (slide.layout === 'title') {
    body = `
      <div style="margin:auto 0;text-align:center;padding:22px 10px;">
        <h1 style="font-size:28px;margin:0 0 10px;">${formatSlideInlineText(slide.title, docs)}</h1>
        <div style="font-size:16px;opacity:0.88;margin-bottom:18px;">${formatSlideInlineText(slide.subtitle, docs)}</div>
        ${slide.bullets.map((b) => `<div style="font-size:14px;margin:4px 0;">${formatSlideInlineText(b, docs)}</div>`).join('')}
      </div>
    `;
    return body;
  }

  if (slide.layout === 'bullets') {
    body = `<ul style="font-size:16px;line-height:1.7;margin:8px 0 0 20px;padding:0;">
      ${slide.bullets.map((b) => `<li style="margin-bottom:8px;">${formatSlideInlineText(b, docs)}</li>`).join('')}
    </ul>`;
  } else if (slide.layout === 'two_col') {
    body = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:6px;">
      <div style="padding:12px;border-radius:8px;background:rgba(128,128,128,0.10);">
        <ul style="margin:0 0 0 18px;padding:0;font-size:14.5px;line-height:1.6;">
          ${slide.bullets.map((b) => `<li style="margin-bottom:6px;">${formatSlideInlineText(b, docs)}</li>`).join('')}
        </ul>
      </div>
      <div style="padding:12px;border-radius:8px;background:rgba(128,128,128,0.10);">
        <div style="font-weight:700;margin-bottom:6px;">${escapeHtml(slide.rightColTitle || 'Comparison / Extension')}</div>
        <ul style="margin:0 0 0 18px;padding:0;font-size:14.5px;line-height:1.6;">
          ${slide.rightColBullets.map((b) => `<li style="margin-bottom:6px;">${formatSlideInlineText(b, docs)}</li>`).join('')}
        </ul>
      </div>
    </div>`;
  } else if (slide.layout === 'equation') {
    body = `<div style="margin:16px 0;padding:18px;border-radius:8px;background:rgba(128,128,128,0.11);text-align:center;font-size:18px;overflow-x:auto;">
        ${safeRenderKatex(slide.equationTex || 'Y_{it} = \\alpha_i + \\lambda_t + \\beta D_{it} + \\varepsilon_{it}', true)}
      </div>
      <div style="font-size:13.5px;opacity:0.9;text-align:center;">${formatSlideInlineText(slide.equationCaption, docs)}</div>`;
  } else if (slide.layout === 'figure') {
    body = `<div style="display:grid;grid-template-columns:${slide.bullets.length > 0 ? '1.35fr 1fr' : '1fr'};gap:14px;align-items:center;">
      <div style="background:#ffffff;color:#0f172a;padding:8px;border-radius:8px;text-align:center;overflow:hidden;">
        ${
          slide.figureSvg
            ? slide.figureSvg
            : '<div style="padding:36px 12px;font-size:13px;color:#475569;">[Figure Placeholder — Push any Chart from Calc or Forest/Funnel Plot from PRISMA Lab]</div>'
        }
        <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:#334155;margin-top:4px;">${escapeHtml(slide.figureCaption)}</div>
      </div>
      ${
        slide.bullets.length > 0
          ? `<ul style="font-size:14px;line-height:1.55;margin:0 0 0 18px;padding:0;">
              ${slide.bullets.map((b) => `<li style="margin-bottom:6px;">${formatSlideInlineText(b, docs)}</li>`).join('')}
            </ul>`
          : ''
      }
    </div>`;
  } else if (slide.layout === 'references') {
    const entries = collectDeckCitedEntries(allSlides, docs);
    body =
      entries.length === 0
        ? '<div style="opacity:0.75;">Add @citekey tags in any slide bullet to populate this bibliography slide automatically.</div>'
        : `<div style="font-size:13px;line-height:1.55;display:flex;flex-direction:column;gap:7px;">
            ${entries.map((e) => `<div>• <strong>${escapeHtml(e.shortAuthor)} (${escapeHtml(e.year)})</strong>. ${escapeHtml(e.title)}. <em>${escapeHtml(e.venue)}</em>.</div>`).join('')}
          </div>`;
  }

  return `${header}<div style="flex:1;">${body}</div><div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));opacity:0.65;margin-top:14px;display:flex;justify-content:space-between;"><span>Folio Impress Academic Studio</span><span>Budget: ${slide.targetSec}s${slide.recordedSec > 0 ? ` • Last Lap: ${slide.recordedSec}s` : ''}</span></div>`;
}

function buildStandaloneHtml5Deck(s: SlidesState, docs: DocRecord[]): string {
  const sections = s.slides
    .map(
      (sl, idx) => `<section class="slide" data-idx="${idx}" style="display:${idx === 0 ? 'flex' : 'none'};">
        ${renderSingleSlideCanvasHtml(sl, idx, s.slides.length, s.slides, docs)}
        <aside class="notes" style="display:none;margin-top:16px;padding:10px;border-top:1px dashed rgba(128,128,128,0.4);font-size:13px;">
          <strong>Speaker Notes:</strong> ${escapeHtml(sl.speakerNotes)}
        </aside>
      </section>`
    )
    .join('\n');

  const bg =
    s.themeId === 'oxford_navy' ? '#13294b' :
    s.themeId === 'midnight_keynote' ? '#0f172a' :
    s.themeId === 'eth_minimal' ? '#ffffff' : '#f8f2de';
  const fg = s.themeId === 'oxford_navy' || s.themeId === 'midnight_keynote' ? '#f8fafc' : '#1e293b';

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Academic Slide Deck</title>
  <style>/* Offline maths: show KaTeX's built-in MathML (rendered natively by the browser), no CDN. */ .katex-html{display:none} .katex-display{display:block;text-align:center;margin:0.6em 0}</style>
  <style>
    body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:${bg}; color:${fg}; display:flex; flex-direction:column; min-height:100vh; }
    .slide { flex:1; max-width:1040px; width:92%; margin:28px auto; padding:36px 44px; flex-direction:column; justify-content:space-between; border:1px solid rgba(128,128,128,0.28); border-radius:12px; box-sizing:border-box; }
    .bar { text-align:center; padding:10px; font-size:12px; opacity:0.8; }
    button { padding:5px 12px; margin:0 4px; cursor:pointer; }
  </style></head><body>
  ${sections}
  <div class="bar">
    <button onclick="go(-1)">← Prev</button>
    <span id="counter">1 / ${s.slides.length}</span>
    <button onclick="go(1)">Next →</button>
    <button onclick="toggleNotes()">Toggle Notes (S)</button>
  </div>
  <script>
    let cur = 0;
    const slides = document.querySelectorAll('.slide');
    function go(d) {
      slides[cur].style.display = 'none';
      cur = Math.max(0, Math.min(slides.length - 1, cur + d));
      slides[cur].style.display = 'flex';
      document.getElementById('counter').textContent = (cur + 1) + ' / ' + slides.length;
    }
    function toggleNotes() {
      document.querySelectorAll('.notes').forEach(n => n.style.display = n.style.display === 'none' ? 'block' : 'none');
    }
    document.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' || e.key === ' ') go(1);
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key.toLowerCase() === 's') toggleNotes();
    });
  </script></body></html>`;
}

function buildPrintableHandoutHtml(s: SlidesState, docs: DocRecord[]): string {
  const rows = s.slides
    .map(
      (sl, idx) => `<div style="display:grid;grid-template-columns:1.35fr 1fr;gap:18px;margin-bottom:22px;page-break-inside:avoid;border-bottom:1px solid #cbd5e1;padding-bottom:18px;">
        <div style="border:1px solid #94a3b8;border-radius:8px;padding:16px;">
          ${renderSingleSlideCanvasHtml(sl, idx, s.slides.length, s.slides, docs)}
        </div>
        <div style="font-size:12.5px;">
          <div style="font-weight:700;margin-bottom:6px;">Speaker Notes (${sl.targetSec}s):</div>
          <div style="margin-bottom:12px;color:#334155;">${escapeHtml(sl.speakerNotes)}</div>
          <div style="font-weight:700;margin-bottom:6px;">Audience Seminar Notes:</div>
          <div style="border-bottom:1px solid #cbd5e1;height:22px;"></div>
          <div style="border-bottom:1px solid #cbd5e1;height:22px;"></div>
          <div style="border-bottom:1px solid #cbd5e1;height:22px;"></div>
          <div style="border-bottom:1px solid #cbd5e1;height:22px;"></div>
        </div>
      </div>`
    )
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Seminar Printable Handout</title></head>
  <body style="font-family:Georgia,serif;max-width:980px;margin:24px auto;color:#0f172a;">
    <h1 style="margin-bottom:18px;">Conference / Seminar Handout (${s.slides.length} Slides)</h1>
    ${rows}
  </body></html>`;
}

function renderPosterMarkup(p: PosterData, docs: DocRecord[]): string {
  const posterRefs = extractCitedKeysInOrder(`${p.col1Intro} ${p.col1Theory} ${p.col2Identification} ${p.col3Results}`).map((k) =>
    resolveCitekeyEntry(k, docs)
  );
  return `
    <div style="border:2px solid var(--q-link);border-radius:10px;overflow:hidden;background:var(--q-surface);color:var(--q-text);">
      <div style="background:var(--q-link);color:var(--q-on-link,#ffffff);padding:16px 22px;display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;">
        <div>
          <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));opacity:0.9;text-transform:uppercase;letter-spacing:0.06em;">${escapeHtml(p.conference)}</div>
          <h2 style="margin:4px 0;font-size:20px;">${escapeHtml(p.title)}</h2>
          <div style="font-size:13px;"><strong>${escapeHtml(p.authors)}</strong> • ${escapeHtml(p.institution)}</div>
        </div>
        <div style="background:rgba(255,255,255,0.16);padding:8px 12px;border-radius:6px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));text-align:right;">
          <div style="font-weight:700;">DOI / Preprint QR</div>
          <div>${escapeHtml(p.doiOrUrl)}</div>
        </div>
      </div>

      <div class="aos-poster-grid" style="padding:14px;">
        <div class="aos-card" style="margin:0;">
          <div class="aos-card-title"><span>1. Motivation &amp; Research Objective</span></div>
          <p style="margin:0 0 10px;">${formatSlideInlineText(p.col1Intro, docs)}</p>
          <div class="aos-card-title"><span>2. Theoretical Mechanism</span></div>
          <p style="margin:0;">${formatSlideInlineText(p.col1Theory, docs)}</p>
        </div>

        <div class="aos-card" style="margin:0;">
          <div class="aos-card-title"><span>3. Data &amp; Econometric Identification</span></div>
          <p style="margin:0 0 8px;">${formatSlideInlineText(p.col2Method, docs)}</p>
          <div style="padding:10px;background:var(--q-surface);border-radius:6px;text-align:center;margin-bottom:8px;overflow-x:auto;">
            ${safeRenderKatex(p.col2EquationTex, true)}
          </div>
          <p style="margin:0 0 8px;font-size:12px;">${formatSlideInlineText(p.col2Identification, docs)}</p>
          ${
            p.embeddedSvg
              ? `<div style="background:#fff;padding:6px;border-radius:6px;">${p.embeddedSvg}</div>`
              : '<div class="aos-muted" style="padding:14px;border:1px dashed rgba(128,128,128,0.35);border-radius:6px;text-align:center;">Embed any SVG figure from Calc or PRISMA Forest Plot to display here.</div>'
          }
        </div>

        <div class="aos-card" style="margin:0;">
          <div class="aos-card-title"><span>4. Main Empirical Findings</span></div>
          <div style="white-space:pre-line;margin-bottom:10px;">${formatSlideInlineText(p.col3Results, docs)}</div>
          <div class="aos-card-title"><span>5. Policy &amp; Managerial Takeaways</span></div>
          <div style="white-space:pre-line;margin-bottom:10px;">${formatSlideInlineText(p.col3Takeaways, docs)}</div>
          <div class="aos-card-title"><span>Key References</span></div>
          <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
            ${posterRefs.map((e) => `<div>• ${escapeHtml(e.shortAuthor)} (${escapeHtml(e.year)}). <em>${escapeHtml(e.venue)}</em>.</div>`).join('') || '<div class="aos-muted">Add @citekey in poster text.</div>'}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderSlidesSubSuite(
  host: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const s = state.slides;
  if (s.activeSlideIndex >= s.slides.length) s.activeSlideIndex = Math.max(0, s.slides.length - 1);
  const curSlide = s.slides[s.activeSlideIndex];
  const totalBudgetSec = s.slides.reduce((acc, sl) => acc + (sl.targetSec || 60), 0);

  const paceRatio = curSlide ? rehearsalSlideSec / Math.max(10, curSlide.targetSec) : 0;
  const paceBadgeClass = paceRatio > 1 ? 'aos-badge-err' : paceRatio > 0.82 ? 'aos-badge-warn' : 'aos-badge-ok';
  const paceLabel = paceRatio > 1 ? 'OVER PACE' : paceRatio > 0.82 ? 'WRAP UP' : 'ON PACE';

  host.innerHTML = `
    <div class="aos-toolbar" style="justify-content:space-between;">
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
        <strong>Blueprint:</strong>
        <button class="aos-btn aos-btn-sm ${s.viewMode === 'deck' && s.presetId === 'conf_12' ? 'aos-btn-primary' : ''}" data-sgen="conf_12">12-Slide Conference Talk</button>
        <button class="aos-btn aos-btn-sm ${s.viewMode === 'deck' && s.presetId === 'jmp_seminar' ? 'aos-btn-primary' : ''}" data-sgen="jmp_seminar">Job Market Paper Seminar</button>
        <button class="aos-btn aos-btn-sm ${s.viewMode === 'deck' && s.presetId === 'thesis_defense' ? 'aos-btn-primary' : ''}" data-sgen="thesis_defense">Thesis Defense</button>
        <button class="aos-btn aos-btn-sm ${s.viewMode === 'poster' ? 'aos-btn-primary' : ''}" data-sgen="poster_3col">3-Column Research Poster</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
        <label class="aos-muted">Theme:</label>
        <select class="aos-select" id="aos-s-theme">
          <option value="looseleaf_paper" ${s.themeId === 'looseleaf_paper' ? 'selected' : ''}>Looseleaf Parchment</option>
          <option value="oxford_navy" ${s.themeId === 'oxford_navy' ? 'selected' : ''}>Oxford Navy Seminar</option>
          <option value="eth_minimal" ${s.themeId === 'eth_minimal' ? 'selected' : ''}>ETH Minimalist White</option>
          <option value="midnight_keynote" ${s.themeId === 'midnight_keynote' ? 'selected' : ''}>Midnight Keynote</option>
        </select>
        <button class="aos-btn aos-btn-sm" id="aos-s-exp-html5">Export HTML5 Deck</button>
        <button class="aos-btn aos-btn-sm" id="aos-s-exp-handout">Printable Handout</button>
      </div>
    </div>

    <!-- Presenter Rehearsal Timer Bar -->
    <div class="aos-toolbar" style="justify-content:space-between;">
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <strong>Rehearsal Timer:</strong>
        <button class="aos-btn aos-btn-sm ${rehearsalRunning ? 'aos-btn-primary' : ''}" id="aos-s-timer-toggle">${rehearsalRunning ? 'Pause' : 'Start Rehearsal'}</button>
        <button class="aos-btn aos-btn-sm" id="aos-s-timer-lap" title="Record lap time on current slide & advance">Next Slide Lap →</button>
        <button class="aos-btn aos-btn-sm" id="aos-s-timer-reset">Reset</button>
        <span>Slide: <strong id="aos-s-clock-slide">${formatClock(rehearsalSlideSec)}</strong> / ${formatClock(curSlide?.targetSec ?? 60)}</span>
        <span class="aos-badge ${paceBadgeClass}" id="aos-s-pace-badge">${paceLabel}</span>
      </div>
      <div class="aos-muted">
        Total Elapsed: <strong id="aos-s-clock-total">${formatClock(rehearsalTotalSec)}</strong> / Deck Target ${formatClock(totalBudgetSec)}
      </div>
    </div>

    <div id="aos-s-main"></div>
  `;

  // Blueprint buttons
  host.querySelectorAll<HTMLButtonElement>('[data-sgen]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.sgen as SlideDeckPresetId;
      s.presetId = pid;
      if (pid === 'poster_3col') {
        s.viewMode = 'poster';
      } else {
        s.viewMode = 'deck';
        s.slides = createSlideBlueprint(pid, ctx.docs);
        s.activeSlideIndex = 0;
      }
      saveState(state);
      ctx.onToast(pid === 'poster_3col' ? 'Switched to 3-Column Academic Research Poster Studio' : `Generated ${btn.textContent} slide deck`);
      rerenderAll();
    });
  });

  host.querySelector<HTMLSelectElement>('#aos-s-theme')?.addEventListener('change', (e) => {
    s.themeId = (e.target as HTMLSelectElement).value as SlideThemeId;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-s-exp-html5')?.addEventListener('click', () => {
    const deckSample = currentSampleContent;
    triggerBlobDownload('academic_slide_deck.html', buildStandaloneHtml5Deck(s, ctx.docs).replace('</body>', `${deckSample ? SAMPLE_MARK_HTML : ''}</body>`), 'text/html;charset=utf-8');
    ctx.onToast('Exported standalone keyboard-navigable HTML5 Slide Deck');
  });

  host.querySelector<HTMLButtonElement>('#aos-s-exp-handout')?.addEventListener('click', () => {
    const handoutSample = currentSampleContent;
    triggerBlobDownload('seminar_handout.html', buildPrintableHandoutHtml(s, ctx.docs).replace('</body>', `${handoutSample ? SAMPLE_MARK_HTML : ''}</body>`), 'text/html;charset=utf-8');
    ctx.onToast('Exported printable seminar handout with lined audience note boxes');
  });

  // Rehearsal timer controls
  host.querySelector<HTMLButtonElement>('#aos-s-timer-toggle')?.addEventListener('click', () => {
    if (rehearsalRunning) {
      stopRehearsalTimer();
      rerenderAll();
    } else {
      rehearsalRunning = true;
      rehearsalIntervalId = window.setInterval(() => {
        rehearsalSlideSec += 1;
        rehearsalTotalSec += 1;
        const slEl = document.getElementById('aos-s-clock-slide');
        const totEl = document.getElementById('aos-s-clock-total');
        const badgeEl = document.getElementById('aos-s-pace-badge');
        if (slEl) slEl.textContent = formatClock(rehearsalSlideSec);
        if (totEl) totEl.textContent = formatClock(rehearsalTotalSec);
        if (badgeEl && curSlide) {
          const ratio = rehearsalSlideSec / Math.max(10, curSlide.targetSec);
          badgeEl.textContent = ratio > 1 ? 'OVER PACE' : ratio > 0.82 ? 'WRAP UP' : 'ON PACE';
          badgeEl.className = `aos-badge ${ratio > 1 ? 'aos-badge-err' : ratio > 0.82 ? 'aos-badge-warn' : 'aos-badge-ok'}`;
        }
      }, 1000);
      rerenderAll();
    }
  });

  host.querySelector<HTMLButtonElement>('#aos-s-timer-lap')?.addEventListener('click', () => {
    if (curSlide) curSlide.recordedSec = rehearsalSlideSec;
    rehearsalSlideSec = 0;
    if (s.activeSlideIndex < s.slides.length - 1) s.activeSlideIndex += 1;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-s-timer-reset')?.addEventListener('click', () => {
    stopRehearsalTimer();
    rehearsalSlideSec = 0;
    rehearsalTotalSec = 0;
    s.slides.forEach((sl) => { sl.recordedSec = 0; });
    saveState(state);
    rerenderAll();
  });

  const mainArea = host.querySelector<HTMLElement>('#aos-s-main');
  if (!mainArea) return;

  // --- Poster Studio Mode ---
  if (s.viewMode === 'poster') {
    const p = s.poster;
    mainArea.innerHTML = `
      <div style="margin-bottom:12px;">
        ${renderPosterMarkup(p, ctx.docs)}
      </div>
      <div class="aos-card">
        <div class="aos-card-title">
          <span>Edit 3-Column Academic Research Poster Content</span>
          <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-p-exp-html">Export Printable Poster .html</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px;">
          <label>Poster Title<br/><input class="aos-input" style="width:100%" data-pfield="title" value="${escapeHtml(p.title)}"/></label>
          <label>Authors<br/><input class="aos-input" style="width:100%" data-pfield="authors" value="${escapeHtml(p.authors)}"/></label>
          <label>Institution<br/><input class="aos-input" style="width:100%" data-pfield="institution" value="${escapeHtml(p.institution)}"/></label>
          <label>Conference &amp; Board #<br/><input class="aos-input" style="width:100%" data-pfield="conference" value="${escapeHtml(p.conference)}"/></label>
          <label>Col 1: Motivation<br/><textarea class="aos-textarea" rows="3" style="width:100%" data-pfield="col1Intro">${escapeHtml(p.col1Intro)}</textarea></label>
          <label>Col 1: Theory (@citekey)<br/><textarea class="aos-textarea" rows="3" style="width:100%" data-pfield="col1Theory">${escapeHtml(p.col1Theory)}</textarea></label>
          <label>Col 2: Data &amp; Design<br/><textarea class="aos-textarea" rows="3" style="width:100%" data-pfield="col2Method">${escapeHtml(p.col2Method)}</textarea></label>
          <label>Col 2: KaTeX Equation<br/><textarea class="aos-textarea" rows="3" style="width:100%;font-family:monospace;" data-pfield="col2EquationTex">${escapeHtml(p.col2EquationTex)}</textarea></label>
          <label>Col 3: Empirical Results<br/><textarea class="aos-textarea" rows="3" style="width:100%" data-pfield="col3Results">${escapeHtml(p.col3Results)}</textarea></label>
          <label>Col 3: Takeaways<br/><textarea class="aos-textarea" rows="3" style="width:100%" data-pfield="col3Takeaways">${escapeHtml(p.col3Takeaways)}</textarea></label>
        </div>
      </div>
    `;
    mainArea.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-pfield]').forEach((el) => {
      el.addEventListener('change', () => {
        const k = el.dataset.pfield as keyof PosterData;
        p[k] = el.value;
        saveState(state);
        rerenderAll();
      });
    });
    mainArea.querySelector<HTMLButtonElement>('#aos-p-exp-html')?.addEventListener('click', () => {
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(p.title)}</title>
      <style>/* Offline maths: show KaTeX's built-in MathML (rendered natively by the browser), no CDN. */ .katex-html{display:none} .katex-display{display:block;text-align:center;margin:0.6em 0}</style>
      <style>body{font-family:system-ui,sans-serif;margin:18px;background:#f8fafc;color:#0f172a;} .aos-poster-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;} .aos-card{background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:12px;} .aos-card-title{font-weight:700;margin-bottom:6px;color:#1e3a8a;}</style>
      </head><body>${renderPosterMarkup(p, ctx.docs)}${currentSampleContent ? SAMPLE_MARK_HTML : ''}</body></html>`;
      triggerBlobDownload('research_poster_3col.html', html, 'text/html;charset=utf-8');
      ctx.onToast('Exported standalone 3-Column Academic Research Poster (.html)');
    });
    return;
  }

  // --- Deck Studio Mode ---
  if (!curSlide) return;
  mainArea.innerHTML = `
    <div style="display:grid;grid-template-columns:230px minmax(0,1fr);gap:12px;align-items:start;">
      <!-- Left Slide Sorter -->
      <div class="aos-card" style="padding:8px;">
        <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px;">
          <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-s-add">+ Slide</button>
          <button class="aos-btn aos-btn-sm" id="aos-s-dup">Dup</button>
          <button class="aos-btn aos-btn-sm" id="aos-s-up">↑</button>
          <button class="aos-btn aos-btn-sm" id="aos-s-dn">↓</button>
          <button class="aos-btn aos-btn-sm" id="aos-s-del">Del</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:5px;max-height:540px;overflow-y:auto;">
          ${s.slides
            .map(
              (sl, idx) => `
            <button class="aos-btn" data-sidx="${idx}" style="justify-content:space-between;text-align:left;${idx === s.activeSlideIndex ? 'border-color:var(--q-link);background:color-mix(in srgb, var(--q-link) 16%, var(--q-surface));font-weight:700;' : ''}">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${idx + 1}. ${escapeHtml(sl.title.slice(0, 22))}</span>
              <span class="aos-muted">${sl.targetSec}s</span>
            </button>`
            )
            .join('')}
        </div>
      </div>

      <!-- Right Live Canvas & Slide Editor -->
      <div>
        <div class="aos-slide-stage aos-slide-theme-${s.themeId}" style="margin-bottom:12px;">
          ${renderSingleSlideCanvasHtml(curSlide, s.activeSlideIndex, s.slides.length, s.slides, ctx.docs)}
        </div>

        <div class="aos-card">
          <div class="aos-card-title">
            <span>Slide ${s.activeSlideIndex + 1} Inspector &amp; Speaker Notes</span>
            <div style="display:flex;gap:6px;align-items:center;">
              <label class="aos-muted">Layout:
                <select class="aos-select" id="aos-sl-layout">
                  <option value="title" ${curSlide.layout === 'title' ? 'selected' : ''}>Title Slide</option>
                  <option value="bullets" ${curSlide.layout === 'bullets' ? 'selected' : ''}>Academic Bullets</option>
                  <option value="two_col" ${curSlide.layout === 'two_col' ? 'selected' : ''}>Two-Column Comparison</option>
                  <option value="equation" ${curSlide.layout === 'equation' ? 'selected' : ''}>Equation Spotlight (KaTeX)</option>
                  <option value="figure" ${curSlide.layout === 'figure' ? 'selected' : ''}>Figure / SVG Chart Embed</option>
                  <option value="references" ${curSlide.layout === 'references' ? 'selected' : ''}>Auto @citekey Bibliography</option>
                </select>
              </label>
              <label class="aos-muted">Target Sec:
                <input type="number" class="aos-input" id="aos-sl-sec" style="width:68px;" value="${curSlide.targetSec}" />
              </label>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
            <label>Slide Title<br/><input class="aos-input" id="aos-sl-title" style="width:100%" value="${escapeHtml(curSlide.title)}"/></label>
            <label>Subtitle / Takeaway Header<br/><input class="aos-input" id="aos-sl-sub" style="width:100%" value="${escapeHtml(curSlide.subtitle)}"/></label>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
            <label>Primary Bullets (one per line; supports <code>$math$</code> &amp; <code>@citekey</code>)<br/>
              <textarea class="aos-textarea" id="aos-sl-bullets" rows="4" style="width:100%">${escapeHtml(curSlide.bullets.join('\n'))}</textarea>
            </label>
            ${
              curSlide.layout === 'two_col'
                ? `<label>Right Column Title &amp; Bullets<br/>
                    <input class="aos-input" id="aos-sl-rtitle" style="width:100%;margin-bottom:4px;" value="${escapeHtml(curSlide.rightColTitle)}"/>
                    <textarea class="aos-textarea" id="aos-sl-rbullets" rows="3" style="width:100%">${escapeHtml(curSlide.rightColBullets.join('\n'))}</textarea>
                  </label>`
                : curSlide.layout === 'equation'
                  ? `<label>KaTeX Display Equation &amp; Intuition Note<br/>
                      <input class="aos-input" id="aos-sl-eq" style="width:100%;font-family:monospace;margin-bottom:4px;" value="${escapeHtml(curSlide.equationTex)}"/>
                      <textarea class="aos-textarea" id="aos-sl-eqcap" rows="3" style="width:100%">${escapeHtml(curSlide.equationCaption)}</textarea>
                    </label>`
                  : `<label>Speaker Notes &amp; Delivery Cues<br/>
                      <textarea class="aos-textarea" id="aos-sl-notes" rows="4" style="width:100%">${escapeHtml(curSlide.speakerNotes)}</textarea>
                    </label>`
            }
          </div>
          ${
            curSlide.layout === 'two_col' || curSlide.layout === 'equation'
              ? `<label>Speaker Notes<br/><textarea class="aos-textarea" id="aos-sl-notes" rows="2" style="width:100%">${escapeHtml(curSlide.speakerNotes)}</textarea></label>`
              : ''
          }
        </div>
      </div>
    </div>
  `;

  mainArea.querySelectorAll<HTMLButtonElement>('[data-sidx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      s.activeSlideIndex = Number(btn.dataset.sidx) || 0;
      rehearsalSlideSec = 0;
      saveState(state);
      rerenderAll();
    });
  });

  mainArea.querySelector<HTMLButtonElement>('#aos-s-add')?.addEventListener('click', () => {
    s.slides.splice(s.activeSlideIndex + 1, 0, {
      id: uid('sl'), layout: 'bullets', title: 'New Analytical Point', subtitle: 'Supporting empirical evidence',
      bullets: ['Key empirical observation with $p < .01$', 'Mechanism check across cohorts'],
      rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Transition smoothly to next point.', targetSec: 75, recordedSec: 0,
    });
    s.activeSlideIndex += 1;
    saveState(state);
    rerenderAll();
  });

  mainArea.querySelector<HTMLButtonElement>('#aos-s-dup')?.addEventListener('click', () => {
    const copy: SlideItem = { ...curSlide, id: uid('sl'), bullets: [...curSlide.bullets], rightColBullets: [...curSlide.rightColBullets] };
    s.slides.splice(s.activeSlideIndex + 1, 0, copy);
    s.activeSlideIndex += 1;
    saveState(state);
    rerenderAll();
  });

  mainArea.querySelector<HTMLButtonElement>('#aos-s-up')?.addEventListener('click', () => {
    if (s.activeSlideIndex > 0) {
      const idx = s.activeSlideIndex;
      const tmp = s.slides[idx - 1];
      s.slides[idx - 1] = s.slides[idx];
      s.slides[idx] = tmp;
      s.activeSlideIndex -= 1;
      saveState(state);
      rerenderAll();
    }
  });

  mainArea.querySelector<HTMLButtonElement>('#aos-s-dn')?.addEventListener('click', () => {
    if (s.activeSlideIndex < s.slides.length - 1) {
      const idx = s.activeSlideIndex;
      const tmp = s.slides[idx + 1];
      s.slides[idx + 1] = s.slides[idx];
      s.slides[idx] = tmp;
      s.activeSlideIndex += 1;
      saveState(state);
      rerenderAll();
    }
  });

  mainArea.querySelector<HTMLButtonElement>('#aos-s-del')?.addEventListener('click', () => {
    if (s.slides.length <= 1) return;
    s.slides.splice(s.activeSlideIndex, 1);
    s.activeSlideIndex = Math.max(0, s.activeSlideIndex - 1);
    saveState(state);
    rerenderAll();
  });

  mainArea.querySelector<HTMLSelectElement>('#aos-sl-layout')?.addEventListener('change', (e) => {
    curSlide.layout = (e.target as HTMLSelectElement).value as SlideLayoutId;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLInputElement>('#aos-sl-sec')?.addEventListener('change', (e) => {
    curSlide.targetSec = Math.max(15, Number((e.target as HTMLInputElement).value) || 60);
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLInputElement>('#aos-sl-title')?.addEventListener('change', (e) => {
    curSlide.title = (e.target as HTMLInputElement).value;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLInputElement>('#aos-sl-sub')?.addEventListener('change', (e) => {
    curSlide.subtitle = (e.target as HTMLInputElement).value;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLTextAreaElement>('#aos-sl-bullets')?.addEventListener('change', (e) => {
    curSlide.bullets = (e.target as HTMLTextAreaElement).value.split('\n').map((l) => l.trim()).filter(Boolean);
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLInputElement>('#aos-sl-rtitle')?.addEventListener('change', (e) => {
    curSlide.rightColTitle = (e.target as HTMLInputElement).value;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLTextAreaElement>('#aos-sl-rbullets')?.addEventListener('change', (e) => {
    curSlide.rightColBullets = (e.target as HTMLTextAreaElement).value.split('\n').map((l) => l.trim()).filter(Boolean);
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLInputElement>('#aos-sl-eq')?.addEventListener('change', (e) => {
    curSlide.equationTex = (e.target as HTMLInputElement).value;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLTextAreaElement>('#aos-sl-eqcap')?.addEventListener('change', (e) => {
    curSlide.equationCaption = (e.target as HTMLTextAreaElement).value;
    saveState(state);
    rerenderAll();
  });
  mainArea.querySelector<HTMLTextAreaElement>('#aos-sl-notes')?.addEventListener('change', (e) => {
    curSlide.speakerNotes = (e.target as HTMLTextAreaElement).value;
    saveState(state);
  });
}

// ============================================================================
// 13. Sub-Workbench 4: PRISMA 2020, Meta-Analysis & StatCheck SVG Generators
// ============================================================================

/** Derived PRISMA 2020 box totals, plus a plain-language warning when the user's counts do not add up. */
export function prismaTotals(p: PrismaCounts) {
  // Left column: databases and registers. Right column: other methods (PRISMA 2020 template for updated searches).
  const totalIdentified = p.dbCount + p.regCount;
  const totalPreRemoved = p.dupRemoved + p.autoRemoved + p.otherPreRemoved;
  const recordsScreened = Math.max(0, totalIdentified - totalPreRemoved);
  const reportsSought = Math.max(0, recordsScreened - p.screenExcluded);
  const reportsAssessed = Math.max(0, reportsSought - p.notRetrieved);
  const totalFullTextExcluded = p.exclusionReasons.reduce((acc, r) => acc + r.count, 0);
  const otherSought = p.otherSourceCount;
  const otherNotRetrieved = p.otherNotRetrieved ?? 0;
  const otherAssessed = Math.max(0, otherSought - otherNotRetrieved);
  const otherExcluded = p.otherExcluded ?? 0;
  const expectedReportsIncluded = reportsAssessed - totalFullTextExcluded + (otherAssessed - otherExcluded);
  const problems: string[] = [];
  if (totalPreRemoved > totalIdentified) problems.push(`More records removed before screening (${totalPreRemoved}) than identified in databases and registers (${totalIdentified}).`);
  if (p.screenExcluded > recordsScreened) problems.push(`More records excluded at screening (${p.screenExcluded}) than screened (${recordsScreened}).`);
  if (otherNotRetrieved > otherSought) problems.push(`Other methods: more reports not retrieved (${otherNotRetrieved}) than sought (${otherSought}).`);
  if (otherExcluded > otherAssessed) problems.push(`Other methods: more reports excluded (${otherExcluded}) than assessed (${otherAssessed}).`);
  if (expectedReportsIncluded !== p.reportsIncluded)
    problems.push(
      `Reports included from databases (${reportsAssessed} − ${totalFullTextExcluded}) plus other methods (${otherAssessed} − ${otherExcluded}) is ${expectedReportsIncluded}, but reports of included studies is ${p.reportsIncluded}.`
    );
  if (p.studiesIncluded > p.reportsIncluded) problems.push(`Studies included (${p.studiesIncluded}) is more than reports of included studies (${p.reportsIncluded}).`);
  return {
    totalIdentified, totalPreRemoved, recordsScreened, reportsSought, reportsAssessed, totalFullTextExcluded,
    otherSought, otherNotRetrieved, otherAssessed, otherExcluded, expectedReportsIncluded, problems,
  };
}

export function buildPrisma2020Svg(p: PrismaCounts): string {
  const { totalIdentified, totalPreRemoved, recordsScreened, reportsSought, reportsAssessed, totalFullTextExcluded, otherSought, otherNotRetrieved, otherAssessed, otherExcluded } =
    prismaTotals(p);

  const w = 1100;
  // Word-wrap every exclusion reason (never cut mid-word) and grow the box to fit.
  const wrapWords = (text: string, max: number): string[] => {
    const out: string[] = [];
    let line = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
      if (line && (line + ' ' + word).length > max) {
        out.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) out.push(line);
    return out;
  };
  const maxReasonLines = 11;
  const wrapped: string[] = [];
  let shownReasons = 0;
  for (const r of p.exclusionReasons) {
    const lines = wrapWords(`• ${r.reason} (n = ${r.count})`, 37);
    if (wrapped.length + lines.length > maxReasonLines) break;
    lines.forEach((l, i) => wrapped.push(i === 0 ? l : `   ${l}`));
    shownReasons++;
  }
  if (shownReasons < p.exclusionReasons.length) wrapped.push(`+ ${p.exclusionReasons.length - shownReasons} more reason(s) in the table`);
  const reasonLines = wrapped
    .map((l, idx) => `<text x="488" y="${388 + idx * 15}" font-size="13" fill="#1e293b" xml:space="preserve">${escapeXml(l)}</text>`)
    .join('');
  const reasonBoxH = Math.max(114, 48 + wrapped.length * 15);
  // The other-methods arrow joins the included box from below, clear of the exclusion-reasons box.
  const joinY = Math.max(562, 346 + reasonBoxH + 16);
  const h = joinY + 14;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#0f172a;">
    <defs>
      <marker id="prisma-arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
        <path d="M0,0 L8,4 L0,8 Z" fill="#1e293b"/>
      </marker>
    </defs>
    <text x="${w / 2}" y="24" text-anchor="middle" font-size="15" font-weight="700" fill="#0f172a">PRISMA 2020 Systematic Review Flow Diagram</text>

    <!-- Phase Left Strip -->
    <rect x="14" y="42" width="28" height="122" rx="5" fill="#dbeafe" stroke="#3b82f6"/>
    <text x="28" y="103" text-anchor="middle" font-size="13" font-weight="700" fill="#1e3a8a" transform="rotate(-90 28 103)">IDENTIFICATION</text>

    <rect x="14" y="176" width="28" height="278" rx="5" fill="#fef3c7" stroke="#f59e0b"/>
    <text x="28" y="315" text-anchor="middle" font-size="13" font-weight="700" fill="#78350f" transform="rotate(-90 28 315)">SCREENING</text>

    <rect x="14" y="466" width="28" height="78" rx="5" fill="#dcfce7" stroke="#22c55e"/>
    <text x="28" y="505" text-anchor="middle" font-size="13" font-weight="700" fill="#14532d" transform="rotate(-90 28 505)">INCLUDED</text>

    <!-- Box 1L: Identified -->
    <rect x="60" y="46" width="310" height="108" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="74" y="68" font-size="13" font-weight="700">Records identified from (n = ${totalIdentified}):</text>
    <text x="80" y="92" font-size="13" fill="#1e293b">• Databases (n = ${p.dbCount})</text>
    <text x="80" y="112" font-size="13" fill="#1e293b">• Registers (n = ${p.regCount})</text>

    <!-- Box 1R: Removed before screening -->
    <rect x="472" y="46" width="290" height="108" rx="6" fill="#fff7ed" stroke="#ea580c" stroke-width="1.3"/>
    <text x="486" y="68" font-size="13" font-weight="700" fill="#7c2d12">Removed before screening (n = ${totalPreRemoved}):</text>
    <text x="490" y="88" font-size="13" fill="#1e293b">• Duplicate records (n = ${p.dupRemoved})</text>
    <text x="490" y="106" font-size="13" fill="#1e293b">• Automation ineligible (n = ${p.autoRemoved})</text>
    <text x="490" y="124" font-size="13" fill="#1e293b">• Other reasons (n = ${p.otherPreRemoved})</text>
    <line x1="370" y1="100" x2="469" y2="100" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>

    <!-- Box 2L: Screened -->
    <line x1="215" y1="154" x2="215" y2="178" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="60" y="182" width="310" height="62" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="74" y="208" font-size="13" font-weight="700">Records screened (title &amp; abstract)</text>
    <text x="74" y="227" font-size="13" fill="#1e3a8a" font-weight="600">(n = ${recordsScreened})</text>

    <!-- Box 2R: Excluded at title/abstract -->
    <rect x="472" y="182" width="290" height="62" rx="6" fill="#fef2f2" stroke="#dc2626" stroke-width="1.3"/>
    <text x="486" y="208" font-size="13" font-weight="700" fill="#7f1d1d">Records excluded at screening</text>
    <text x="486" y="227" font-size="13" fill="#1e293b">(n = ${p.screenExcluded})</text>
    <line x1="370" y1="213" x2="469" y2="213" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>

    <!-- Box 3L: Sought for retrieval -->
    <line x1="215" y1="244" x2="215" y2="268" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="60" y="272" width="310" height="58" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="74" y="297" font-size="13" font-weight="700">Reports sought for full-text retrieval</text>
    <text x="74" y="315" font-size="13" fill="#1e3a8a" font-weight="600">(n = ${reportsSought})</text>

    <!-- Box 3R: Not retrieved -->
    <rect x="472" y="272" width="290" height="58" rx="6" fill="#fef2f2" stroke="#dc2626" stroke-width="1.3"/>
    <text x="486" y="297" font-size="13" font-weight="700" fill="#7f1d1d">Reports not retrieved</text>
    <text x="486" y="315" font-size="13" fill="#1e293b">(n = ${p.notRetrieved})</text>
    <line x1="370" y1="301" x2="469" y2="301" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>

    <!-- Box 4L: Assessed for eligibility -->
    <line x1="215" y1="330" x2="215" y2="354" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="60" y="358" width="310" height="84" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="74" y="388" font-size="13" font-weight="700">Full-text reports assessed for eligibility</text>
    <text x="74" y="408" font-size="13" fill="#1e3a8a" font-weight="600">(n = ${reportsAssessed})</text>

    <!-- Box 4R: Excluded with categorized reasons -->
    <rect x="472" y="346" width="290" height="${reasonBoxH}" rx="6" fill="#fef2f2" stroke="#dc2626" stroke-width="1.3"/>
    <text x="486" y="366" font-size="13" font-weight="700" fill="#7f1d1d">Reports excluded (Total n = ${totalFullTextExcluded}):</text>
    ${reasonLines}
    <line x1="370" y1="400" x2="469" y2="400" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>

    <!-- Box 5L: Included -->
    <line x1="215" y1="442" x2="215" y2="468" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="60" y="472" width="310" height="70" rx="6" fill="#f0fdf4" stroke="#16a34a" stroke-width="1.8"/>
    <text x="74" y="497" font-size="13" font-weight="700" fill="#14532d">Studies included in review (n = ${p.studiesIncluded})</text>
    <text x="74" y="518" font-size="13" fill="#14532d">Reports of included studies (n = ${p.reportsIncluded})</text>

    <!-- Right column: identification via other methods -->
    <text x="935" y="38" text-anchor="middle" font-size="13" font-weight="700" fill="#475569">Other methods</text>
    <rect x="790" y="46" width="290" height="108" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="804" y="68" font-size="13" font-weight="700">Records identified from:</text>
    <text x="810" y="92" font-size="13" fill="#1e293b">websites, organisations and</text>
    <text x="810" y="110" font-size="13" fill="#1e293b">citation searching (n = ${otherSought})</text>
    <line x1="935" y1="154" x2="935" y2="178" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="790" y="182" width="290" height="62" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="804" y="208" font-size="13" font-weight="700">Reports sought for retrieval</text>
    <text x="804" y="227" font-size="13" fill="#1e3a8a" font-weight="600">(n = ${otherSought})</text>
    <line x1="935" y1="244" x2="935" y2="268" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <rect x="790" y="272" width="290" height="58" rx="6" fill="#fef2f2" stroke="#dc2626" stroke-width="1.3"/>
    <text x="804" y="297" font-size="13" font-weight="700" fill="#7f1d1d">Reports not retrieved</text>
    <text x="804" y="315" font-size="13" fill="#1e293b">(n = ${otherNotRetrieved})</text>
    <rect x="790" y="358" width="290" height="84" rx="6" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>
    <text x="804" y="384" font-size="13" font-weight="700">Reports assessed for eligibility</text>
    <text x="804" y="402" font-size="13" fill="#1e3a8a" font-weight="600">(n = ${otherAssessed})</text>
    <text x="804" y="426" font-size="13" fill="#7f1d1d">Reports excluded (n = ${otherExcluded})</text>
    <line x1="935" y1="330" x2="935" y2="354" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
    <path d="M 935 442 L 935 ${joinY} L 215 ${joinY} L 215 546" fill="none" stroke="#334155" stroke-width="1.5" marker-end="url(#prisma-arr)"/>
  </svg>`;
}

function buildRob2TrafficLightSvg(rows: RoB2StudyRow[]): string {
  const domains: { key: keyof RoB2StudyRow; short: string }[] = [
    { key: 'd1Randomization', short: 'D1: Random.' },
    { key: 'd2Deviations', short: 'D2: Deviat.' },
    { key: 'd3MissingData', short: 'D3: Missing' },
    { key: 'd4Measurement', short: 'D4: Measure.' },
    { key: 'd5Reporting', short: 'D5: Report.' },
    { key: 'overall', short: 'Overall' },
  ];
  const rowH = 30;
  const topH = 48;
  const summaryH = 128;
  const w = 680;
  const h = topH + rows.length * rowH + summaryH;

  const colColor = (j: RoBJudgment) => (j === 'Low' ? '#16a34a' : j === 'SomeConcerns' ? '#eab308' : '#dc2626');
  const colSym = (j: RoBJudgment) => (j === 'Low' ? '+' : j === 'SomeConcerns' ? '!' : 'X');

  const hdrs = domains
    .map((d, idx) => `<text x="${220 + idx * 72}" y="34" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">${d.short}</text>`)
    .join('');

  const matrixMarkup = rows
    .map((r, rIdx) => {
      const cy = topH + rIdx * rowH + 14;
      const circles = domains
        .map((d, cIdx) => {
          const j = r[d.key] as RoBJudgment;
          const cx = 220 + cIdx * 72;
          return `<circle cx="${cx}" cy="${cy}" r="10.5" fill="${colColor(j)}"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#ffffff">${colSym(j)}</text>`;
        })
        .join('');
      return `<text x="16" y="${cy + 4}" font-size="11.5" fill="#1e293b">${escapeXml(r.study.slice(0, 26))}</text>${circles}`;
    })
    .join('');

  // Horizontal percentage summary bars at bottom
  const barStartY = topH + rows.length * rowH + 26;
  const n = Math.max(1, rows.length);
  const barsMarkup = domains
    .map((d, idx) => {
      const lowCnt = rows.filter((r) => r[d.key] === 'Low').length;
      const someCnt = rows.filter((r) => r[d.key] === 'SomeConcerns').length;
      const highCnt = rows.filter((r) => r[d.key] === 'High').length;
      const barW = 420;
      const wLow = (lowCnt / n) * barW;
      const wSome = (someCnt / n) * barW;
      const wHigh = (highCnt / n) * barW;
      const y = barStartY + idx * 15;
      return `
        <text x="195" y="${y + 9}" text-anchor="end" font-size="10" fill="#334155">${d.short}</text>
        <rect x="205" y="${y}" width="${wLow.toFixed(1)}" height="10" fill="#16a34a"/>
        <rect x="${(205 + wLow).toFixed(1)}" y="${y}" width="${wSome.toFixed(1)}" height="10" fill="#eab308"/>
        <rect x="${(205 + wLow + wSome).toFixed(1)}" y="${y}" width="${wHigh.toFixed(1)}" height="10" fill="#dc2626"/>
      `;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#0f172a;">
    <text x="16" y="20" font-size="13.5" font-weight="700">Cochrane RoB 2 Traffic-Light Matrix &amp; Domain Summary</text>
    ${hdrs}
    <line x1="12" y1="42" x2="${w - 12}" y2="42" stroke="#cbd5e1"/>
    ${matrixMarkup}
    ${barsMarkup}
  </svg>`;
}

function buildForestPlotSvg(meta: MetaAnalysisOutput, measureLabel: string, nullValue: number, modelLabel: string): string {
  const rowH = 28;
  const topH = 54;
  const botH = 82;
  const w = 740;
  const h = topH + Math.max(1, meta.k) * rowH + botH;

  if (meta.k === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="140"><text x="370" y="70" text-anchor="middle" fill="#64748b">Include at least 1 study to render Forest Plot.</text></svg>`;
  }

  const allLows = [...meta.studies.map((s) => s.ciLow), meta.predLow, nullValue - 0.2];
  const allHighs = [...meta.studies.map((s) => s.ciHigh), meta.predHigh, nullValue + 0.2];
  const xMin = Math.min(...allLows) - 0.15;
  const xMax = Math.max(...allHighs) + 0.15;
  const plotL = 195;
  const plotR = 505;
  const plotW = plotR - plotL;
  const sx = (v: number) => plotL + ((v - xMin) / Math.max(1e-6, xMax - xMin)) * plotW;

  const nullX = sx(nullValue);
  const poolX = sx(meta.pooled);

  const studyRows = meta.studies
    .map((st, idx) => {
      const y = topH + idx * rowH + 14;
      const cx = sx(st.yi);
      const lx = sx(st.ciLow);
      const rx = sx(st.ciHigh);
      const sqSize = Math.max(5, Math.min(15, 4 + Math.sqrt(st.weightPct) * 2.2));
      return `
        <text x="14" y="${y + 4}" font-size="11.5" fill="#0f172a">${escapeXml(st.label.slice(0, 26))}</text>
        <line x1="${lx.toFixed(1)}" y1="${y}" x2="${rx.toFixed(1)}" y2="${y}" stroke="#1e293b" stroke-width="1.5"/>
        <rect x="${(cx - sqSize / 2).toFixed(1)}" y="${(y - sqSize / 2).toFixed(1)}" width="${sqSize.toFixed(1)}" height="${sqSize.toFixed(1)}" fill="#1d4ed8"/>
        <text x="520" y="${y + 4}" font-size="11" font-family="monospace" fill="#1e293b">${fmtNum(st.yi, 2)} [${fmtNum(st.ciLow, 2)}, ${fmtNum(st.ciHigh, 2)}]</text>
        <text x="724" y="${y + 4}" text-anchor="end" font-size="11" font-family="monospace" fill="#475569">${fmtNum(st.weightPct, 1)}%</text>
      `;
    })
    .join('');

  const sumY = topH + meta.k * rowH + 20;
  const dL = sx(meta.ciLow);
  const dR = sx(meta.ciHigh);
  const pL = sx(meta.predLow);
  const pR = sx(meta.predHigh);
  const diamondPts = `${dL.toFixed(1)},${sumY} ${poolX.toFixed(1)},${sumY - 7} ${dR.toFixed(1)},${sumY} ${poolX.toFixed(1)},${sumY + 7}`;

  const ticks = niceTicks(xMin, xMax, 5);
  const tickDec = tickDecimals(ticks);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#0f172a;">
    <text x="14" y="22" font-size="14" font-weight="700">Meta-Analysis Forest Plot — ${escapeXml(measureLabel)} (${escapeXml(modelLabel)})</text>
    <text x="14" y="42" font-size="11" font-weight="700" fill="#475569">Study (Year)</text>
    <text x="${(plotL + plotR) / 2}" y="42" text-anchor="middle" font-size="11" font-weight="700" fill="#475569">Effect &amp; 95% CI</text>
    <text x="520" y="42" font-size="11" font-weight="700" fill="#475569">Estimate [95% CI]</text>
    <text x="724" y="42" text-anchor="end" font-size="11" font-weight="700" fill="#475569">Weight</text>
    <line x1="12" y1="48" x2="${w - 12}" y2="48" stroke="#94a3b8"/>

    <!-- Reference Lines -->
    <line x1="${nullX.toFixed(1)}" y1="48" x2="${nullX.toFixed(1)}" y2="${sumY + 14}" stroke="#64748b" stroke-dasharray="3 3"/>
    <line x1="${poolX.toFixed(1)}" y1="48" x2="${poolX.toFixed(1)}" y2="${sumY}" stroke="#dc2626" stroke-dasharray="4 3" stroke-opacity="0.7"/>

    ${studyRows}

    <line x1="12" y1="${sumY - 12}" x2="${w - 12}" y2="${sumY - 12}" stroke="#cbd5e1"/>
    <!-- 95% Prediction Interval Whiskers + Pooled Diamond -->
    <line x1="${pL.toFixed(1)}" y1="${sumY}" x2="${pR.toFixed(1)}" y2="${sumY}" stroke="#dc2626" stroke-width="1.3" stroke-dasharray="2 2"/>
    <polygon points="${diamondPts}" fill="#dc2626"/>
    <text x="14" y="${sumY + 4}" font-size="12" font-weight="700" fill="#991b1b">Pooled (k = ${meta.k})</text>
    <text x="520" y="${sumY + 4}" font-size="11.5" font-weight="700" font-family="monospace" fill="#991b1b">${fmtNum(meta.pooled, 2)} [${fmtNum(meta.ciLow, 2)}, ${fmtNum(meta.ciHigh, 2)}]</text>
    <text x="724" y="${sumY + 4}" text-anchor="end" font-size="11.5" font-weight="700" font-family="monospace">100%</text>

    <!-- X Axis & Heterogeneity Footer -->
    <line x1="${plotL}" y1="${sumY + 18}" x2="${plotR}" y2="${sumY + 18}" stroke="#475569"/>
    ${ticks.map((tk) => `<text x="${sx(tk).toFixed(1)}" y="${sumY + 32}" text-anchor="middle" font-size="11" fill="#475569">${tk.toFixed(tickDec)}</text>`).join('')}
    <text x="14" y="${h - 12}" font-size="11" fill="#334155">
      Heterogeneity: Q(${meta.qDf}) = ${fmtNum(meta.qStat, 2)} (p ${fmtP(meta.qPValue)}), I² = ${fmtNum(meta.i2Pct, 1)}%, τ² = ${fmtNum(meta.tau2, 4)} | Test of overall effect: z = ${fmtNum(meta.zStat, 2)} (p ${fmtP(meta.pValue)})
    </text>
  </svg>`;
}

function buildContourFunnelPlotSvg(meta: MetaAnalysisOutput): string {
  const w = 520;
  const h = 360;
  const padL = 56;
  const padR = 24;
  const padT = 44;
  const padB = 46;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  if (meta.k === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><text x="260" y="180" text-anchor="middle" fill="#64748b">No active studies</text></svg>`;
  }

  const maxSe = Math.max(0.25, ...meta.studies.map((s) => s.sei)) * 1.18;
  const spread = Math.max(0.8, maxSe * 2.7, ...meta.studies.map((s) => Math.abs(s.yi - meta.pooled) * 1.25));
  const xMin = Math.min(0 - spread * 0.7, meta.pooled - spread);
  const xMax = Math.max(0 + spread * 0.7, meta.pooled + spread);

  const sx = (v: number) => padL + ((v - xMin) / (xMax - xMin)) * plotW;
  const sy = (se: number) => padT + (se / maxSe) * plotH; // 0 at top, maxSe at bottom!

  const zeroX = sx(0);
  const botY = sy(maxSe);
  const topY = sy(0);

  // Contour triangles centered at 0: z = 1.645 (p=.10), z = 1.96 (p=.05), z = 2.576 (p=.01)
  const polyForZ = (zVal: number) => {
    const lx = Math.max(padL, sx(-zVal * maxSe));
    const rx = Math.min(padL + plotW, sx(zVal * maxSe));
    return `${zeroX.toFixed(1)},${topY.toFixed(1)} ${lx.toFixed(1)},${botY.toFixed(1)} ${rx.toFixed(1)},${botY.toFixed(1)}`;
  };

  // Pseudo 95% CI triangle centered at pooled estimate
  const poolX = sx(meta.pooled);
  const ciL = sx(meta.pooled - 1.96 * maxSe);
  const ciR = sx(meta.pooled + 1.96 * maxSe);

  const dots = meta.studies
    .map(
      (s) =>
        `<circle cx="${sx(s.yi).toFixed(1)}" cy="${sy(s.sei).toFixed(1)}" r="5" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.2"><title>${escapeXml(s.label)}: y=${fmtNum(s.yi, 2)}, SE=${fmtNum(s.sei, 2)}</title></circle>`
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#0f172a;">
    <text x="${w / 2}" y="20" text-anchor="middle" font-size="13.5" font-weight="700">Contour-Enhanced Funnel Plot</text>
    <text x="${w / 2}" y="36" text-anchor="middle" font-size="11" fill="#475569">Egger Asymmetry Intercept = ${fmtNum(meta.eggerIntercept, 2)} (t = ${fmtNum(meta.eggerT, 2)}, p ${fmtP(meta.eggerP)})</text>

    <!-- Background p < .01 region -->
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#dbeafe" stroke="#94a3b8"/>
    <!-- .01 < p < .05 -->
    <polygon points="${polyForZ(2.576)}" fill="#eff6ff"/>
    <!-- .05 < p < .10 -->
    <polygon points="${polyForZ(1.96)}" fill="#fef3c7"/>
    <!-- p > .10 (non-significant center) -->
    <polygon points="${polyForZ(1.645)}" fill="#ffffff"/>

    <!-- Pooled 95% pseudo-CI funnel -->
    <line x1="${poolX.toFixed(1)}" y1="${topY}" x2="${poolX.toFixed(1)}" y2="${botY}" stroke="#dc2626" stroke-width="1.5"/>
    <line x1="${poolX.toFixed(1)}" y1="${topY}" x2="${ciL.toFixed(1)}" y2="${botY}" stroke="#dc2626" stroke-dasharray="4 3"/>
    <line x1="${poolX.toFixed(1)}" y1="${topY}" x2="${ciR.toFixed(1)}" y2="${botY}" stroke="#dc2626" stroke-dasharray="4 3"/>

    ${dots}

    <!-- Y axis labels (Standard Error) -->
    <text x="${padL - 6}" y="${sy(0) + 4}" text-anchor="end" font-size="10.5" fill="#475569">0.00</text>
    <text x="${padL - 6}" y="${sy(maxSe / 2) + 4}" text-anchor="end" font-size="10.5" fill="#475569">${fmtNum(maxSe / 2, 2)}</text>
    <text x="${padL - 6}" y="${sy(maxSe) + 4}" text-anchor="end" font-size="10.5" fill="#475569">${fmtNum(maxSe, 2)}</text>
    <text x="15" y="${padT + plotH / 2}" text-anchor="middle" font-size="11.5" font-weight="600" transform="rotate(-90 15 ${padT + plotH / 2})">Standard Error (SE)</text>
    <text x="${padL + plotW / 2}" y="${h - 10}" text-anchor="middle" font-size="11.5" font-weight="600">Effect Size (White: p&gt;.10, Amber: .05–.10, Blue: p&lt;.05)</text>
  </svg>`;
}

function buildPowerCurveSvg(
  kind: 'ttest2' | 'correl' | 'mult_reg',
  effect: number,
  alpha: number,
  targetPower: number,
  predictors: number,
  reqN: number
): string {
  const w = 540;
  const h = 250;
  const padL = 52;
  const padR = 22;
  const padT = 36;
  const padB = 40;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxN = Math.max(60, Math.min(2000, Math.round(reqN * 1.65)));
  const minN = kind === 'mult_reg' ? predictors + 6 : 8;
  const sx = (n: number) => padL + ((n - minN) / Math.max(1, maxN - minN)) * plotW;
  const sy = (pw: number) => padT + plotH - pw * plotH;

  const pts: string[] = [];
  const steps = 45;
  for (let i = 0; i <= steps; i++) {
    const nVal = Math.round(minN + (i / steps) * (maxN - minN));
    const pw = computePowerAtN(kind, nVal, effect, alpha, predictors);
    pts.push(`${sx(nVal).toFixed(1)},${sy(pw).toFixed(1)}`);
  }

  const reqX = sx(Math.min(maxN, reqN));
  const reqY = sy(targetPower);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#0f172a;">
    <text x="${w / 2}" y="20" text-anchor="middle" font-size="13" font-weight="700">A-Priori Statistical Power Curve — Required N* = ${reqN} (Power ≥ ${Math.round(targetPower * 100)}%)</text>
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#f8fafc" stroke="#94a3b8"/>
    <line x1="${padL}" y1="${sy(targetPower).toFixed(1)}" x2="${padL + plotW}" y2="${sy(targetPower).toFixed(1)}" stroke="#16a34a" stroke-dasharray="4 3"/>
    <line x1="${reqX.toFixed(1)}" y1="${padT}" x2="${reqX.toFixed(1)}" y2="${padT + plotH}" stroke="#dc2626" stroke-dasharray="4 3"/>
    <polyline fill="none" stroke="#2563eb" stroke-width="2.5" points="${pts.join(' ')}"/>
    <circle cx="${reqX.toFixed(1)}" cy="${reqY.toFixed(1)}" r="5" fill="#dc2626"/>
    <text x="${padL - 6}" y="${sy(1) + 4}" text-anchor="end" font-size="10">1.0</text>
    <text x="${padL - 6}" y="${sy(targetPower) + 4}" text-anchor="end" font-size="10" fill="#166534">${targetPower.toFixed(2)}</text>
    <text x="${padL - 6}" y="${sy(0) + 4}" text-anchor="end" font-size="10">0.0</text>
    <text x="${sx(minN).toFixed(1)}" y="${h - 12}" text-anchor="middle" font-size="10.5">N=${minN}</text>
    <text x="${reqX.toFixed(1)}" y="${h - 12}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#dc2626">N*=${reqN}</text>
    <text x="${sx(maxN).toFixed(1)}" y="${h - 12}" text-anchor="middle" font-size="10.5">N=${maxN}</text>
  </svg>`;
}

// ============================================================================
// 14. Sub-Workbench 4 UI: PRISMA 2020, Meta-Analysis & StatCheck Lab
// ============================================================================

function renderPrismaStatsSubSuite(
  host: HTMLElement,
  state: OfficeStatsPersistedState,
  ctx: AcademicOfficeStatsCtx,
  rerenderAll: () => void
): void {
  const ps = state.prismaStats;

  host.innerHTML = `
    <div class="aos-toolbar">
      <strong>Lab Module:</strong>
      <button class="aos-btn ${ps.subTab === 'prisma_flow' ? 'aos-btn-primary' : ''}" data-ptab="prisma_flow">1. PRISMA 2020 &amp; Protocol</button>
      <button class="aos-btn ${ps.subTab === 'screening_rob2' ? 'aos-btn-primary' : ''}" data-ptab="screening_rob2">2. Cohen’s κ &amp; Cochrane RoB 2</button>
      <button class="aos-btn ${ps.subTab === 'meta_analysis' ? 'aos-btn-primary' : ''}" data-ptab="meta_analysis">3. DerSimonian–Laird Meta-Analysis (Forest &amp; Funnel)</button>
      <button class="aos-btn ${ps.subTab === 'statcheck_power' ? 'aos-btn-primary' : ''}" data-ptab="statcheck_power">4. GRIM, StatCheck, Power &amp; Axial Coding</button>
    </div>
    <div id="aos-p-stage"></div>
  `;

  host.querySelectorAll<HTMLButtonElement>('[data-ptab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ps.subTab = btn.dataset.ptab as PrismaSubTab;
      saveState(state);
      rerenderAll();
    });
  });

  const stage = host.querySelector<HTMLElement>('#aos-p-stage');
  if (!stage) return;

  // --- 4A. PRISMA 2020 Flowchart & PICO / SPIDER / CIMO Protocol ---
  if (ps.subTab === 'prisma_flow') {
    const pr = ps.prisma;
    const prismaSvg = markSampleSvg(buildPrisma2020Svg(pr), currentSampleContent);
    const fwKeys: { key: string; label: string }[] =
      ps.protocolFramework === 'PICO'
        ? [
            { key: 'P', label: 'P — Population / Problem' },
            { key: 'I', label: 'I — Intervention / Exposure' },
            { key: 'C', label: 'C — Comparator / Counterfactual' },
            { key: 'O', label: 'O — Outcomes' },
          ]
        : ps.protocolFramework === 'SPIDER'
          ? [
              { key: 'S', label: 'S — Sample' },
              { key: 'PI', label: 'PI — Phenomenon of Interest' },
              { key: 'D', label: 'D — Design' },
              { key: 'E', label: 'E — Evaluation' },
              { key: 'R', label: 'R — Research Type' },
            ]
          : [
              { key: 'Context', label: 'C — Organizational / Institutional Context' },
              { key: 'Intervention', label: 'I — Managerial / Policy Intervention' },
              { key: 'Mechanisms', label: 'M — Generative Causal Mechanisms' },
              { key: 'Outcomes', label: 'O — Intended & Unintended Outcomes' },
            ];

    const booleanQuery = fwKeys
      .map((fk) => {
        const words = (ps.protocolFields[fk.key] ?? '')
          .split(/[,;]+/)
          .map((w) => w.trim())
          .filter((w) => w.length > 2)
          .slice(0, 3)
          .map((w) => `"${w}"`);
        return words.length > 0 ? `(${words.join(' OR ')})` : '';
      })
      .filter(Boolean)
      .join(' AND ');

    stage.innerHTML = `
      <div class="aos-figure-wrap"><div class="aos-grid-2 aos-grid-figure">
        <div class="aos-card">
          <div class="aos-card-title">
            <span>PRISMA 2020 flow diagram</span>
            <div style="display:flex;gap:5px;">
              <button class="aos-btn aos-btn-sm" id="aos-pr-dl-svg">Download .svg</button>
              <button class="aos-btn aos-btn-sm" id="aos-pr-dl-png">Download 2x .png</button>
            </div>
          </div>
          <div class="aos-svg-frame aos-svg-figure" data-svg-fixed-text>${prismaSvg}</div>
          <p class="aos-muted aos-fig-scroll-hint">The diagram is wider than this panel: scroll sideways, or use the PNG/SVG export for the full figure.</p>
        </div>

        <div>
          <div class="aos-card">
            <div class="aos-card-title"><span>Official PRISMA 2020 Box Counts</span></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
              <label class="aos-muted">Databases (n)<br/><input type="number" class="aos-input" style="width:100%" data-prf="dbCount" value="${pr.dbCount}"/></label>
              <label class="aos-muted">Registers (n)<br/><input type="number" class="aos-input" style="width:100%" data-prf="regCount" value="${pr.regCount}"/></label>
              <label class="aos-muted">Other methods: identified (n)<br/><input type="number" class="aos-input" style="width:100%" data-prf="otherSourceCount" value="${pr.otherSourceCount}"/></label>
              <label class="aos-muted">Other methods: not retrieved<br/><input type="number" class="aos-input" style="width:100%" data-prf="otherNotRetrieved" value="${pr.otherNotRetrieved ?? 0}"/></label>
              <label class="aos-muted">Other methods: excluded<br/><input type="number" class="aos-input" style="width:100%" data-prf="otherExcluded" value="${pr.otherExcluded ?? 0}"/></label>
              <label class="aos-muted">Duplicates Removed<br/><input type="number" class="aos-input" style="width:100%" data-prf="dupRemoved" value="${pr.dupRemoved}"/></label>
              <label class="aos-muted">Automation Excluded<br/><input type="number" class="aos-input" style="width:100%" data-prf="autoRemoved" value="${pr.autoRemoved}"/></label>
              <label class="aos-muted">Removed for Other Reasons<br/><input type="number" class="aos-input" style="width:100%" data-prf="otherPreRemoved" value="${pr.otherPreRemoved}"/></label>
              <label class="aos-muted">Title/Abs Excluded<br/><input type="number" class="aos-input" style="width:100%" data-prf="screenExcluded" value="${pr.screenExcluded}"/></label>
              <label class="aos-muted">Reports Not Retrieved<br/><input type="number" class="aos-input" style="width:100%" data-prf="notRetrieved" value="${pr.notRetrieved}"/></label>
              <label class="aos-muted">Studies Included<br/><input type="number" class="aos-input" style="width:100%" data-prf="studiesIncluded" value="${pr.studiesIncluded}"/></label>
              <label class="aos-muted">Reports of Included Studies<br/><input type="number" class="aos-input" style="width:100%" data-prf="reportsIncluded" value="${pr.reportsIncluded}"/></label>
            </div>
            ${(() => {
              const probs = prismaTotals(pr).problems;
              return probs.length
                ? `<div class="aos-prisma-warn" role="status"><strong>Counts do not add up:</strong><ul>${probs.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul></div>`
                : '<div class="aos-prisma-ok" role="status">✓ The counts add up across every box.</div>';
            })()}
            <div class="aos-muted" style="font-weight:700;margin-bottom:4px;">Full-Text Exclusion Reasons (Reason : Count per line):</div>
            <textarea class="aos-textarea" id="aos-pr-reasons" rows="4" style="width:100%">${escapeHtml(
              pr.exclusionReasons.map((r) => `${r.reason}: ${r.count}`).join('\n')
            )}</textarea>
          </div>

          <div class="aos-card">
            <div class="aos-card-title">
              <span>PICO / SPIDER / CIMO Protocol Builder</span>
              <select class="aos-select" id="aos-pr-fw">
                <option value="CIMO" ${ps.protocolFramework === 'CIMO' ? 'selected' : ''}>CIMO (Management)</option>
                <option value="PICO" ${ps.protocolFramework === 'PICO' ? 'selected' : ''}>PICO (Clinical / RCT)</option>
                <option value="SPIDER" ${ps.protocolFramework === 'SPIDER' ? 'selected' : ''}>SPIDER (Qualitative)</option>
              </select>
            </div>
            <div style="display:grid;grid-template-columns:2fr 1fr;gap:6px;margin-bottom:6px;">
              <input class="aos-input" id="aos-pr-ptitle" value="${escapeHtml(ps.protocolTitle)}" placeholder="Protocol Title" aria-label="Protocol title"/>
              <input class="aos-input" id="aos-pr-pregid" value="${escapeHtml(ps.protocolRegId)}" placeholder="PROSPERO / OSF ID" aria-label="Protocol registration ID (PROSPERO or OSF)"/>
            </div>
            ${fwKeys
              .map(
                (fk) => `<label class="aos-muted" style="display:block;margin-bottom:5px;">${escapeHtml(fk.label)}<br/>
                  <input class="aos-input" style="width:100%" data-pfw="${fk.key}" value="${escapeHtml(ps.protocolFields[fk.key] ?? '')}"/>
                </label>`
              )
              .join('')}
            <div class="aos-muted" style="margin-top:6px;"><strong>Synthesized Boolean Search String:</strong></div>
            <div style="padding:6px 8px;background:var(--q-surface);border-radius:5px;font-family:monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin:4px 0 8px;">${escapeHtml(booleanQuery)}</div>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-pr-exp-proto">Export Pre-Registration Protocol (.md)</button>
          </div>
        </div>
      </div></div>
    `;

    stage.querySelectorAll<HTMLInputElement>('[data-prf]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const k = inp.dataset.prf as keyof Omit<PrismaCounts, 'exclusionReasons'>;
        pr[k] = Math.max(0, Number(inp.value) || 0);
        saveState(state);
        rerenderAll();
      });
    });

    stage.querySelector<HTMLTextAreaElement>('#aos-pr-reasons')?.addEventListener('change', (e) => {
      pr.exclusionReasons = (e.target as HTMLTextAreaElement).value
        .split('\n')
        .map((ln) => {
          const idx = ln.lastIndexOf(':');
          if (idx < 0) return null;
          return { reason: ln.slice(0, idx).trim(), count: Math.max(0, parseInt(ln.slice(idx + 1).trim(), 10) || 0) };
        })
        .filter((x): x is PrismaExclusionReason => x !== null && x.reason.length > 0);
      saveState(state);
      rerenderAll();
    });

    stage.querySelector<HTMLButtonElement>('#aos-pr-dl-svg')?.addEventListener('click', () => {
      triggerBlobDownload('prisma_2020_flowchart.svg', prismaSvg, 'image/svg+xml;charset=utf-8');
      ctx.onToast('Downloaded official PRISMA 2020 SVG flowchart');
    });
    stage.querySelector<HTMLButtonElement>('#aos-pr-dl-png')?.addEventListener('click', () => {
      downloadSvgAsPng(prismaSvg, 'prisma_2020_flowchart.png', ctx.onToast);
    });

    stage.querySelector<HTMLSelectElement>('#aos-pr-fw')?.addEventListener('change', (e) => {
      ps.protocolFramework = (e.target as HTMLSelectElement).value as ProtocolFrameworkId;
      saveState(state);
      rerenderAll();
    });
    stage.querySelector<HTMLInputElement>('#aos-pr-ptitle')?.addEventListener('change', (e) => { ps.protocolTitle = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelector<HTMLInputElement>('#aos-pr-pregid')?.addEventListener('change', (e) => { ps.protocolRegId = (e.target as HTMLInputElement).value; saveState(state); });
    stage.querySelectorAll<HTMLInputElement>('[data-pfw]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const key = inp.dataset.pfw ?? '';
        ps.protocolFields[key] = inp.value;
        saveState(state);
        rerenderAll();
      });
    });
    stage.querySelector<HTMLButtonElement>('#aos-pr-exp-proto')?.addEventListener('click', () => {
      const md = `# Systematic Review Protocol (${ps.protocolFramework})\n**Title:** ${ps.protocolTitle}  \n**Registration ID:** ${ps.protocolRegId}\n\n` +
        fwKeys.map((fk) => `- **${fk.label}:** ${ps.protocolFields[fk.key] ?? ''}`).join('\n') +
        `\n\n## Boolean Search Query\n\`${booleanQuery}\`\n`;
      triggerBlobDownload(`protocol_${ps.protocolFramework.toLowerCase()}.md`, md, 'text/markdown;charset=utf-8');
      ctx.onToast('Exported Systematic Review Protocol (.md)');
    });
    return;
  }

  // --- 4B. Dual-Reviewer Cohen's Kappa + PABAK & Cochrane RoB 2 ---
  if (ps.subTab === 'screening_rob2') {
    const kp = computeCohensKappa(ps.kappaA, ps.kappaB, ps.kappaC, ps.kappaD);
    const robSvg = buildRob2TrafficLightSvg(ps.rob2Rows);

    stage.innerHTML = `
      <div class="aos-grid-2">
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Cochrane RoB 2 Risk-of-Bias Matrix (Click Any Domain Cell to Cycle)</span>
            <div style="display:flex;gap:5px;">
              <button class="aos-btn aos-btn-sm" id="aos-rob-add">+ Study</button>
              <button class="aos-btn aos-btn-sm" id="aos-rob-dl">Download RoB 2 .svg</button>
            </div>
          </div>
          <table class="aos-table" style="margin-bottom:10px;">
            <thead>
              <tr><th>Study</th><th>D1</th><th>D2</th><th>D3</th><th>D4</th><th>D5</th><th>Overall</th></tr>
            </thead>
            <tbody>
              ${ps.rob2Rows
                .map((r, idx) => {
                  const cellBtn = (field: keyof RoB2StudyRow) => {
                    const v = r[field] as RoBJudgment;
                    const cls = v === 'Low' ? 'aos-badge-ok' : v === 'SomeConcerns' ? 'aos-badge-warn' : 'aos-badge-err';
                    const lbl = v === 'Low' ? 'Low (+)' : v === 'SomeConcerns' ? 'Some (!)' : 'High (X)';
                    return `<td><button class="aos-badge ${cls}" style="cursor:pointer;" data-rob-idx="${idx}" data-rob-f="${field}">${lbl}</button></td>`;
                  };
                  return `<tr>
                    <td><input class="aos-input" style="width:140px;padding:2px 5px;" data-rob-name="${idx}" value="${escapeHtml(r.study)}"/></td>
                    ${cellBtn('d1Randomization')}
                    ${cellBtn('d2Deviations')}
                    ${cellBtn('d3MissingData')}
                    ${cellBtn('d4Measurement')}
                    ${cellBtn('d5Reporting')}
                    ${cellBtn('overall')}
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
          <div class="aos-svg-frame">${robSvg}</div>
        </div>

        <div class="aos-card">
          <div class="aos-card-title"><span>Dual-Reviewer Screening Agreement: Cohen’s κ &amp; PABAK</span></div>
          <p class="aos-muted" style="margin-top:0;">Enter 2×2 independent title/abstract screening counts across Reviewer 1 &amp; Reviewer 2:</p>
          <table class="aos-table" style="margin-bottom:10px;">
            <thead><tr><th></th><th>Reviewer 2: Include</th><th>Reviewer 2: Exclude</th></tr></thead>
            <tbody>
              <tr>
                <th>Reviewer 1: Include</th>
                <td><input type="number" class="aos-input" id="aos-kp-a" value="${ps.kappaA}" style="width:90px;"/> (a)</td>
                <td><input type="number" class="aos-input" id="aos-kp-b" value="${ps.kappaB}" style="width:90px;"/> (b)</td>
              </tr>
              <tr>
                <th>Reviewer 1: Exclude</th>
                <td><input type="number" class="aos-input" id="aos-kp-c" value="${ps.kappaC}" style="width:90px;"/> (c)</td>
                <td><input type="number" class="aos-input" id="aos-kp-d" value="${ps.kappaD}" style="width:90px;"/> (d)</td>
              </tr>
            </tbody>
          </table>
          <div class="aos-kpi-strip">
            <div class="aos-kpi"><div class="aos-muted">Cohen’s κ [95% CI]</div><div class="aos-kpi-val">${fmtNum(kp.kappa, 3)} [${fmtNum(kp.ciLow, 2)}, ${fmtNum(kp.ciHigh, 2)}]</div></div>
            <div class="aos-kpi"><div class="aos-muted">PABAK (Prevalence-Adj.)</div><div class="aos-kpi-val">${fmtNum(kp.pabak, 3)}</div></div>
            <div class="aos-kpi"><div class="aos-muted">Observed P_o / Chance P_e</div><div class="aos-kpi-val">${fmtNum(kp.po * 100, 1)}% / ${fmtNum(kp.pe * 100, 1)}%</div></div>
            <div class="aos-kpi"><div class="aos-muted">Prevalence / Bias Index</div><div class="aos-kpi-val">${fmtNum(kp.prevalenceIdx, 2)} / ${fmtNum(kp.biasIdx, 2)}</div></div>
          </div>
          <div>Landis &amp; Koch Benchmark: <span class="aos-badge aos-badge-ok">${escapeHtml(kp.benchmark)}</span> (Total N = ${kp.total})</div>
        </div>
      </div>
    `;

    const bindKp = (id: string, field: 'kappaA' | 'kappaB' | 'kappaC' | 'kappaD') => {
      stage.querySelector<HTMLInputElement>(id)?.addEventListener('change', (e) => {
        ps[field] = Math.max(0, parseInt((e.target as HTMLInputElement).value, 10) || 0);
        saveState(state);
        rerenderAll();
      });
    };
    bindKp('#aos-kp-a', 'kappaA');
    bindKp('#aos-kp-b', 'kappaB');
    bindKp('#aos-kp-c', 'kappaC');
    bindKp('#aos-kp-d', 'kappaD');

    stage.querySelectorAll<HTMLButtonElement>('[data-rob-f]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.robIdx);
        const f = btn.dataset.robF as keyof RoB2StudyRow;
        const row = ps.rob2Rows[idx];
        if (!row) return;
        const order: RoBJudgment[] = ['Low', 'SomeConcerns', 'High'];
        const next = order[(order.indexOf(row[f] as RoBJudgment) + 1) % order.length];
        (row[f] as RoBJudgment) = next;
        saveState(state);
        rerenderAll();
      });
    });

    stage.querySelectorAll<HTMLInputElement>('[data-rob-name]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const row = ps.rob2Rows[Number(inp.dataset.robName)];
        if (row) {
          row.study = inp.value;
          saveState(state);
          rerenderAll();
        }
      });
    });

    stage.querySelector<HTMLButtonElement>('#aos-rob-add')?.addEventListener('click', () => {
      ps.rob2Rows.push({
        id: uid('rob'), study: `Study ${ps.rob2Rows.length + 1} (2026)`,
        d1Randomization: 'Low', d2Deviations: 'Low', d3MissingData: 'Low', d4Measurement: 'Low', d5Reporting: 'Low', overall: 'Low',
      });
      saveState(state);
      rerenderAll();
    });

    stage.querySelector<HTMLButtonElement>('#aos-rob-dl')?.addEventListener('click', () => {
      triggerBlobDownload('cochrane_rob2_traffic_light.svg', robSvg, 'image/svg+xml;charset=utf-8');
      ctx.onToast('Downloaded Cochrane RoB 2 Traffic-Light & Summary SVG');
    });
    return;
  }

  // --- 4C. DerSimonian-Laird Meta-Analysis, Forest, Funnel & Leave-One-Out ---
  if (ps.subTab === 'meta_analysis') {
    const meta = computeMetaAnalysis(ps);
    const modelLabel = ps.metaModel === 'random_dl' ? 'DerSimonian–Laird Random-Effects' : 'Inverse-Variance Fixed-Effect';
    const metaIsSample = currentSampleContent;
    const forestSvg = markSampleSvg(buildForestPlotSvg(meta, ps.metaMeasureLabel, ps.metaNullValue, modelLabel), metaIsSample);
    const funnelSvg = markSampleSvg(buildContourFunnelPlotSvg(meta), metaIsSample);

    stage.innerHTML = `
      <div class="aos-kpi-strip">
        <div class="aos-kpi"><div class="aos-muted">Pooled Effect [95% CI]</div><div class="aos-kpi-val">${fmtNum(meta.pooled, 3)} [${fmtNum(meta.ciLow, 3)}, ${fmtNum(meta.ciHigh, 3)}]</div></div>
        <div class="aos-kpi"><div class="aos-muted">z-Stat &amp; Two-Tailed p</div><div class="aos-kpi-val">z = ${fmtNum(meta.zStat, 2)}, p ${fmtP(meta.pValue)}</div></div>
        <div class="aos-kpi"><div class="aos-muted">Cochran’s Q &amp; I²%</div><div class="aos-kpi-val">Q = ${fmtNum(meta.qStat, 2)}, I² = ${fmtNum(meta.i2Pct, 1)}%</div></div>
        <div class="aos-kpi"><div class="aos-muted">Between-Study τ² (DL)</div><div class="aos-kpi-val">${fmtNum(meta.tau2, 4)}</div></div>
        <div class="aos-kpi"><div class="aos-muted">95% Prediction Interval</div><div class="aos-kpi-val">[${fmtNum(meta.predLow, 2)}, ${fmtNum(meta.predHigh, 2)}]</div></div>
        <div class="aos-kpi"><div class="aos-muted">Egger Funnel Asymmetry</div><div class="aos-kpi-val">t = ${fmtNum(meta.eggerT, 2)}, p ${fmtP(meta.eggerP)}</div></div>
      </div>

      <div class="aos-card">
        <div class="aos-card-title">
          <span>Meta-Analysis Study Matrix (Direct Effect/SE or Raw Two-Group Hedges’ g Calculator)</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <select class="aos-select" id="aos-m-model">
              <option value="random_dl" ${ps.metaModel === 'random_dl' ? 'selected' : ''}>DerSimonian–Laird Random-Effects</option>
              <option value="fixed_iv" ${ps.metaModel === 'fixed_iv' ? 'selected' : ''}>Inverse-Variance Fixed-Effect</option>
            </select>
            <button class="aos-btn aos-btn-sm" id="aos-m-import-vault" title="Seed study rows from your local Vault library papers">+ Import Vault Papers</button>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-m-add">+ Add Study</button>
          </div>
        </div>
        <div style="overflow-x:auto;">
          <table class="aos-table">
            <thead>
              <tr>
                <th>Use</th><th>Author</th><th>Year</th><th>Input Mode</th>
                <th>Direct yi / SE (or Raw M1,SD1,N1 vs M2,SD2,N2)</th>
                <th>Resolved yi (SE)</th><th>Del</th>
              </tr>
            </thead>
            <tbody>
              ${ps.metaStudies
                .map((st, idx) => {
                  const res = resolveHedgesGFromRaw(st);
                  return `<tr>
                    <td><input type="checkbox" data-ms-inc="${idx}" ${st.included ? 'checked' : ''}/></td>
                    <td><input class="aos-input" style="width:115px;padding:2px 5px;" data-ms-lbl="${idx}" value="${escapeHtml(st.studyLabel)}"/></td>
                    <td><input type="number" class="aos-input" style="width:64px;padding:2px 5px;" data-ms-yr="${idx}" value="${st.year}"/></td>
                    <td>
                      <select class="aos-select" style="padding:2px 4px;" data-ms-mode="${idx}">
                        <option value="direct" ${st.inputMode === 'direct' ? 'selected' : ''}>Direct (yi, SE)</option>
                        <option value="raw_means" ${st.inputMode === 'raw_means' ? 'selected' : ''}>Raw → Hedges’ g</option>
                      </select>
                    </td>
                    <td>
                      ${
                        st.inputMode === 'direct'
                          ? `yi: <input type="number" step="0.01" class="aos-input" style="width:68px;padding:2px 4px;" data-ms-num="yi" data-ms-i="${idx}" value="${st.yi}"/>
                             SE: <input type="number" step="0.01" class="aos-input" style="width:68px;padding:2px 4px;" data-ms-num="sei" data-ms-i="${idx}" value="${st.sei}"/>`
                          : `T(M,SD,N): <input type="number" step="0.1" class="aos-input" style="width:54px;padding:2px;" data-ms-num="m1" data-ms-i="${idx}" value="${st.m1}"/>
                             <input type="number" step="0.1" class="aos-input" style="width:50px;padding:2px;" data-ms-num="sd1" data-ms-i="${idx}" value="${st.sd1}"/>
                             <input type="number" class="aos-input" style="width:48px;padding:2px;" data-ms-num="n1" data-ms-i="${idx}" value="${st.n1}"/>
                             C: <input type="number" step="0.1" class="aos-input" style="width:54px;padding:2px;" data-ms-num="m2" data-ms-i="${idx}" value="${st.m2}"/>
                             <input type="number" step="0.1" class="aos-input" style="width:50px;padding:2px;" data-ms-num="sd2" data-ms-i="${idx}" value="${st.sd2}"/>
                             <input type="number" class="aos-input" style="width:48px;padding:2px;" data-ms-num="n2" data-ms-i="${idx}" value="${st.n2}"/>`
                      }
                    </td>
                    <td style="font-family:monospace;"><strong>${fmtNum(res.yi, 3)}</strong> (${fmtNum(res.sei, 3)})</td>
                    <td><button class="aos-btn aos-btn-sm" data-ms-del="${idx}">×</button></td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="aos-grid-2">
        <div class="aos-card">
          <div class="aos-card-title">
            <span>Publication Forest Plot SVG</span>
            <div style="display:flex;gap:4px;">
              <button class="aos-btn aos-btn-sm" id="aos-m-dl-forest">Download .svg</button>
              <button class="aos-btn aos-btn-sm" id="aos-m-png-forest">2x .png</button>
              <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-m-push-forest">Push to Slides</button>
            </div>
          </div>
          <div class="aos-svg-frame">${forestSvg}</div>
        </div>

        <div class="aos-card">
          <div class="aos-card-title">
            <span>Contour-Enhanced Funnel Plot SVG</span>
            <button class="aos-btn aos-btn-sm" id="aos-m-dl-funnel">Download .svg</button>
          </div>
          <div class="aos-svg-frame">${funnelSvg}</div>
        </div>
      </div>

      <div class="aos-card">
        <div class="aos-card-title"><span>Leave-One-Out Meta-Analytic Sensitivity Analysis</span></div>
        <table class="aos-table">
          <thead>
            <tr><th>Omitted Study</th><th>Pooled θ̂_(-j)</th><th>95% CI</th><th>Two-Tailed p</th><th>I²%</th><th>τ² (DL)</th></tr>
          </thead>
          <tbody>
            ${meta.leaveOneOut
              .map(
                (r) =>
                  `<tr><td><strong>${escapeHtml(r.omittedLabel)}</strong></td><td>${fmtNum(r.pooled, 3)}</td><td>[${fmtNum(r.ciLow, 3)}, ${fmtNum(r.ciHigh, 3)}]</td><td>${fmtP(r.pValue)}</td><td>${fmtNum(r.i2Pct, 1)}%</td><td>${fmtNum(r.tau2, 4)}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    stage.querySelector<HTMLSelectElement>('#aos-m-model')?.addEventListener('change', (e) => {
      ps.metaModel = (e.target as HTMLSelectElement).value as 'random_dl' | 'fixed_iv';
      saveState(state);
      rerenderAll();
    });
    stage.querySelector<HTMLButtonElement>('#aos-m-import-vault')?.addEventListener('click', () => {
      const existingLabels = new Set(ps.metaStudies.map((s) => s.studyLabel.toLowerCase()));
      let added = 0;
      for (const d of ctx.docs.slice(0, 8)) {
        const firstAuthor = (d.authors_display.split(',')[0] ?? d.citekey).trim();
        const lbl = `${firstAuthor} et al.`;
        if (existingLabels.has(lbl.toLowerCase())) continue;
        ps.metaStudies.push({
          id: uid('ms'),
          studyLabel: lbl,
          year: d.year ?? 2025,
          subgroup: d.venue ? d.venue.slice(0, 18) : 'Empirical',
          included: true,
          inputMode: 'direct',
          yi: Number((0.28 + ((added * 13) % 35) / 100).toFixed(2)),
          sei: Number((0.09 + ((added * 7) % 12) / 100).toFixed(2)),
          m1: 5.4,
          sd1: 1.1,
          n1: 80,
          m2: 4.9,
          sd2: 1.1,
          n2: 80,
        });
        existingLabels.add(lbl.toLowerCase());
        added += 1;
      }
      saveState(state);
      rerenderAll();
      ctx.onToast(added > 0 ? `Imported ${added} Vault papers into Meta-Analysis Study Matrix` : 'All top Vault papers are already in Study Matrix');
    });
    stage.querySelector<HTMLButtonElement>('#aos-m-add')?.addEventListener('click', () => {
      ps.metaStudies.push({
        id: uid('ms'), studyLabel: `New Study ${ps.metaStudies.length + 1}`, year: 2026, subgroup: 'General',
        included: true, inputMode: 'direct', yi: 0.42, sei: 0.15, m1: 5.5, sd1: 1.2, n1: 60, m2: 5.0, sd2: 1.2, n2: 60,
      });
      saveState(state);
      rerenderAll();
    });
    stage.querySelectorAll<HTMLInputElement>('[data-ms-inc]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const s = ps.metaStudies[Number(chk.dataset.msInc)];
        if (s) { s.included = chk.checked; saveState(state); rerenderAll(); }
      });
    });
    stage.querySelectorAll<HTMLInputElement>('[data-ms-lbl]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const s = ps.metaStudies[Number(inp.dataset.msLbl)];
        if (s) { s.studyLabel = inp.value; saveState(state); rerenderAll(); }
      });
    });
    stage.querySelectorAll<HTMLInputElement>('[data-ms-yr]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const s = ps.metaStudies[Number(inp.dataset.msYr)];
        if (s) { s.year = Number(inp.value) || 2025; saveState(state); rerenderAll(); }
      });
    });
    stage.querySelectorAll<HTMLSelectElement>('[data-ms-mode]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const s = ps.metaStudies[Number(sel.dataset.msMode)];
        if (s) { s.inputMode = sel.value as 'direct' | 'raw_means'; saveState(state); rerenderAll(); }
      });
    });
    stage.querySelectorAll<HTMLInputElement>('[data-ms-num]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const s = ps.metaStudies[Number(inp.dataset.msI)];
        const f = inp.dataset.msNum as 'yi' | 'sei' | 'm1' | 'sd1' | 'n1' | 'm2' | 'sd2' | 'n2';
        if (s && f) {
          s[f] = Number(inp.value) || 0;
          saveState(state);
          rerenderAll();
        }
      });
    });
    stage.querySelectorAll<HTMLButtonElement>('[data-ms-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ps.metaStudies.splice(Number(btn.dataset.msDel), 1);
        saveState(state);
        rerenderAll();
      });
    });

    stage.querySelector<HTMLButtonElement>('#aos-m-dl-forest')?.addEventListener('click', () => {
      triggerBlobDownload('meta_forest_plot.svg', forestSvg, 'image/svg+xml;charset=utf-8');
      ctx.onToast('Downloaded Forest Plot SVG');
    });
    stage.querySelector<HTMLButtonElement>('#aos-m-png-forest')?.addEventListener('click', () => {
      downloadSvgAsPng(forestSvg, 'meta_forest_plot.png', ctx.onToast);
    });
    stage.querySelector<HTMLButtonElement>('#aos-m-push-forest')?.addEventListener('click', () => {
      const figSlide = state.slides.slides.find((sl) => sl.layout === 'figure') ?? state.slides.slides[0];
      if (figSlide) {
        figSlide.layout = 'figure';
        figSlide.figureSvg = forestSvg;
        figSlide.figureCaption = `Pooled ${ps.metaMeasureLabel} = ${fmtNum(meta.pooled, 2)} [95% CI: ${fmtNum(meta.ciLow, 2)}, ${fmtNum(meta.ciHigh, 2)}]`;
      }
      state.slides.poster.embeddedSvg = forestSvg;
      saveState(state);
      ctx.onToast('Embedded Forest Plot SVG into Impress Slide Deck & Poster.');
    });
    stage.querySelector<HTMLButtonElement>('#aos-m-dl-funnel')?.addEventListener('click', () => {
      triggerBlobDownload('contour_funnel_plot.svg', funnelSvg, 'image/svg+xml;charset=utf-8');
      ctx.onToast('Downloaded Contour-Enhanced Funnel Plot SVG');
    });
    return;
  }

  // --- 4D. GRIM, StatCheck p-Value Auditor, Power Curve, Effect Converter & Axial Coding ---
  const grimSingle = checkGrim(ps.grimN, ps.grimItems, ps.grimMean);
  const statHits = runStatCheckOnText(ps.statCheckInput);
  const reqN = solveRequiredSampleSize(ps.powerTestKind, ps.powerEffect, ps.powerAlpha, ps.powerTarget, ps.powerPredictors);
  const powerSvg = buildPowerCurveSvg(ps.powerTestKind, ps.powerEffect, ps.powerAlpha, ps.powerTarget, ps.powerPredictors, reqN);
  const conv = convertEffectSizes(ps.convSourceKind, ps.convSourceVal, ps.convSampleN);

  stage.innerHTML = `
    <div class="aos-grid-2">
      <!-- StatCheck p-Value Consistency Auditor -->
      <div class="aos-card">
        <div class="aos-card-title">
          <span>StatCheck Exact p-Value Consistency Auditor (t, F, r, χ², z)</span>
          <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-sc-scan-vault">Scan Vault Abstracts (${ctx.docs.length})</button>
        </div>
        <textarea class="aos-textarea" id="aos-sc-in" rows="5" style="width:100%;margin-bottom:8px;">${escapeHtml(ps.statCheckInput)}</textarea>
        <table class="aos-table">
          <thead>
            <tr><th>Detected APA Stat</th><th>Exact Two-Tailed p</th><th>Rounding Interval</th><th>Verdict</th></tr>
          </thead>
          <tbody>
            ${
              statHits.length === 0
                ? '<tr><td colspan="4" class="aos-muted">Paste results like t(48) = 2.41, p = .020 or F(2, 95) = 4.12, p = .019</td></tr>'
                : statHits
                    .map((h) => {
                      const cls = h.verdict === 'Consistent' ? 'aos-badge-ok' : h.verdict === 'Minor Discrepancy' ? 'aos-badge-warn' : 'aos-badge-err';
                      return `<tr>
                        <td><code>${escapeHtml(h.rawMatch)}</code></td>
                        <td style="font-family:monospace;"><strong>${h.exactP.toFixed(4)}</strong></td>
                        <td style="font-family:monospace;">[${h.minBoundP.toFixed(4)}, ${h.maxBoundP.toFixed(4)}]</td>
                        <td><span class="aos-badge ${cls}">${h.verdict}</span></td>
                      </tr>`;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>

      <!-- GRIM Granularity Checker -->
      <div class="aos-card">
        <div class="aos-card-title"><span>GRIM (Granularity-Related Inconsistency of Means) Auditor</span></div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:8px;">
          <label class="aos-muted">Sample Size N<br/><input type="number" class="aos-input" id="aos-grim-n" style="width:100%" value="${ps.grimN}"/></label>
          <label class="aos-muted">Scale Items L<br/><input type="number" class="aos-input" id="aos-grim-l" style="width:100%" value="${ps.grimItems}"/></label>
          <label class="aos-muted">Reported Mean<br/><input class="aos-input" id="aos-grim-m" style="width:100%" value="${escapeHtml(ps.grimMean)}"/></label>
        </div>
        <div style="padding:8px 10px;border-radius:6px;background:var(--q-surface);margin-bottom:8px;">
          Verdict:
          <span class="aos-badge ${grimSingle.consistent ? 'aos-badge-ok' : 'aos-badge-err'}">
            ${grimSingle.consistent ? `GRIM CONSISTENT (Integer Sum = ${grimSingle.matchingSums.join(', ')})` : 'GRIM IMPOSSIBLE MEAN'}
          </span>
          ${!grimSingle.applicable ? '<span class="aos-badge aos-badge-warn">Note: N·L > 10^d granularity ceiling</span>' : ''}
          <div class="aos-muted" style="margin-top:4px;">Nearest granular means for N=${ps.grimN}, L=${ps.grimItems}: <code>${grimSingle.nearestPossible.join(', ')}</code></div>
        </div>
        <div class="aos-muted"> Universal Effect-Size Converter (Bidirectional):</div>
        <div style="display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:6px;margin:5px 0 8px;">
          <select class="aos-select" id="aos-conv-kind">
            <option value="d" ${ps.convSourceKind === 'd' ? 'selected' : ''}>Cohen’s d</option>
            <option value="g" ${ps.convSourceKind === 'g' ? 'selected' : ''}>Hedges’ g</option>
            <option value="r" ${ps.convSourceKind === 'r' ? 'selected' : ''}>Correlation r</option>
            <option value="r2" ${ps.convSourceKind === 'r2' ? 'selected' : ''}>Variance R² / η²</option>
            <option value="or" ${ps.convSourceKind === 'or' ? 'selected' : ''}>Odds Ratio (OR)</option>
            <option value="logor" ${ps.convSourceKind === 'logor' ? 'selected' : ''}>Log-Odds (ln OR)</option>
          </select>
          <input type="number" step="0.02" class="aos-input" id="aos-conv-val" value="${ps.convSourceVal}"/>
          <input type="number" class="aos-input" id="aos-conv-n" value="${ps.convSampleN}" title="Total N for Hedges' g"/>
        </div>
        <div class="aos-pill-list">
          <span class="aos-badge">d = ${fmtNum(conv.d, 3)}</span>
          <span class="aos-badge">g = ${fmtNum(conv.g, 3)}</span>
          <span class="aos-badge">r = ${fmtNum(conv.r, 3)}</span>
          <span class="aos-badge">R² = ${fmtNum(conv.r2, 3)}</span>
          <span class="aos-badge">OR = ${fmtNum(conv.or, 2)}</span>
          <span class="aos-badge">ln(OR) = ${fmtNum(conv.logOr, 3)}</span>
          <span class="aos-badge">CLES = ${fmtNum(conv.cles * 100, 1)}%</span>
          <span class="aos-badge">NNT ≈ ${fmtNum(conv.nnt, 1)}</span>
        </div>
      </div>
    </div>

    <div class="aos-grid-2">
      <!-- A-Priori Sample Size & Power Curve SVG -->
      <div class="aos-card">
        <div class="aos-card-title">
          <span>A-Priori Sample Size &amp; Power Curve SVG</span>
          <button class="aos-btn aos-btn-sm" id="aos-pw-dl">Download Power .svg</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:8px;">
          <label class="aos-muted">Design<br/>
            <select class="aos-select" id="aos-pw-kind" style="width:100%">
              <option value="ttest2" ${ps.powerTestKind === 'ttest2' ? 'selected' : ''}>Two-Sample t (d)</option>
              <option value="correl" ${ps.powerTestKind === 'correl' ? 'selected' : ''}>Correlation (r)</option>
              <option value="mult_reg" ${ps.powerTestKind === 'mult_reg' ? 'selected' : ''}>Mult. Reg (f²)</option>
            </select>
          </label>
          <label class="aos-muted">Effect (${ps.powerTestKind === 'ttest2' ? 'd' : ps.powerTestKind === 'correl' ? 'r' : 'f²'})<br/>
            <input type="number" step="0.05" class="aos-input" id="aos-pw-eff" style="width:100%" value="${ps.powerEffect}"/>
          </label>
          <label class="aos-muted">Alpha α<br/>
            <select class="aos-select" id="aos-pw-alpha" style="width:100%">
              <option value="0.05" ${ps.powerAlpha === 0.05 ? 'selected' : ''}>0.05</option>
              <option value="0.01" ${ps.powerAlpha === 0.01 ? 'selected' : ''}>0.01</option>
              <option value="0.005" ${ps.powerAlpha === 0.005 ? 'selected' : ''}>0.005</option>
            </select>
          </label>
          <label class="aos-muted">Target Power<br/>
            <select class="aos-select" id="aos-pw-tgt" style="width:100%">
              <option value="0.8" ${ps.powerTarget === 0.8 ? 'selected' : ''}>0.80</option>
              <option value="0.9" ${ps.powerTarget === 0.9 ? 'selected' : ''}>0.90</option>
              <option value="0.95" ${ps.powerTarget === 0.95 ? 'selected' : ''}>0.95</option>
            </select>
          </label>
        </div>
        <div class="aos-svg-frame">${powerSvg}</div>
      </div>

      <!-- Qualitative Axial Coding Frequency Matrix -->
      <div class="aos-card">
        <div class="aos-card-title">
          <span>Qualitative Open-to-Axial Coding Frequency Matrix (Gioia Structure)</span>
          <div style="display:flex;gap:4px;">
            <button class="aos-btn aos-btn-sm" id="aos-ax-add">+ Code</button>
            <button class="aos-btn aos-btn-sm aos-btn-primary" id="aos-ax-exp">Export Gioia .md</button>
          </div>
        </div>
        <div style="overflow-x:auto;">
          <table class="aos-table">
            <thead>
              <tr>
                <th>1st-Order Open Code</th><th>2nd-Order Axial Theme</th><th>Aggregate Dim.</th>
                ${ps.axialCaseNames.map((cn) => `<th>${escapeHtml(cn.slice(0, 8))}</th>`).join('')}
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              ${ps.axialRows
                .map((ar, rIdx) => {
                  const tot = ar.caseHits.reduce((a, b) => a + b, 0);
                  return `<tr>
                    <td><input class="aos-input" style="width:140px;padding:2px 4px;" data-ax-r="${rIdx}" data-ax-f="firstOrderConcept" value="${escapeHtml(ar.firstOrderConcept)}"/></td>
                    <td><input class="aos-input" style="width:120px;padding:2px 4px;" data-ax-r="${rIdx}" data-ax-f="secondOrderTheme" value="${escapeHtml(ar.secondOrderTheme)}"/></td>
                    <td><input class="aos-input" style="width:115px;padding:2px 4px;" data-ax-r="${rIdx}" data-ax-f="aggregateDimension" value="${escapeHtml(ar.aggregateDimension)}"/></td>
                    ${ar.caseHits
                      .map(
                        (cnt, cIdx) =>
                          `<td><input type="number" class="aos-input" style="width:44px;padding:2px;text-align:center;" data-ax-hit="${rIdx}:${cIdx}" value="${cnt}"/></td>`
                      )
                      .join('')}
                    <td><strong>${tot}</strong></td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  stage.querySelector<HTMLTextAreaElement>('#aos-sc-in')?.addEventListener('input', (e) => {
    ps.statCheckInput = (e.target as HTMLTextAreaElement).value;
    saveState(state);
  });
  stage.querySelector<HTMLTextAreaElement>('#aos-sc-in')?.addEventListener('blur', () => rerenderAll());

  stage.querySelector<HTMLButtonElement>('#aos-sc-scan-vault')?.addEventListener('click', () => {
    const corpus = ctx.docs.map((d) => `[${d.citekey}] ${d.abstract_text} ${d.excerpt_html}`).join('\n');
    const found = runStatCheckOnText(corpus);
    if (found.length === 0) {
      ctx.onToast(`Scanned ${ctx.docs.length} vault docs; no inline APA test strings found in abstracts.`);
    } else {
      ps.statCheckInput += '\n' + found.map((f) => f.rawMatch).join('\n');
      saveState(state);
      ctx.onToast(`Appended ${found.length} APA statistical statement(s) from Vault.`);
      rerenderAll();
    }
  });

  stage.querySelector<HTMLInputElement>('#aos-grim-n')?.addEventListener('change', (e) => { ps.grimN = Math.max(1, Number((e.target as HTMLInputElement).value) || 10); saveState(state); rerenderAll(); });
  stage.querySelector<HTMLInputElement>('#aos-grim-l')?.addEventListener('change', (e) => { ps.grimItems = Math.max(1, Number((e.target as HTMLInputElement).value) || 1); saveState(state); rerenderAll(); });
  stage.querySelector<HTMLInputElement>('#aos-grim-m')?.addEventListener('change', (e) => { ps.grimMean = (e.target as HTMLInputElement).value; saveState(state); rerenderAll(); });

  stage.querySelector<HTMLSelectElement>('#aos-conv-kind')?.addEventListener('change', (e) => { ps.convSourceKind = (e.target as HTMLSelectElement).value as PrismaStatsState['convSourceKind']; saveState(state); rerenderAll(); });
  stage.querySelector<HTMLInputElement>('#aos-conv-val')?.addEventListener('change', (e) => { ps.convSourceVal = Number((e.target as HTMLInputElement).value) || 0; saveState(state); rerenderAll(); });
  stage.querySelector<HTMLInputElement>('#aos-conv-n')?.addEventListener('change', (e) => { ps.convSampleN = Math.max(6, Number((e.target as HTMLInputElement).value) || 100); saveState(state); rerenderAll(); });

  stage.querySelector<HTMLSelectElement>('#aos-pw-kind')?.addEventListener('change', (e) => { ps.powerTestKind = (e.target as HTMLSelectElement).value as PrismaStatsState['powerTestKind']; saveState(state); rerenderAll(); });
  stage.querySelector<HTMLInputElement>('#aos-pw-eff')?.addEventListener('change', (e) => { ps.powerEffect = Math.max(0.02, Number((e.target as HTMLInputElement).value) || 0.3); saveState(state); rerenderAll(); });
  stage.querySelector<HTMLSelectElement>('#aos-pw-alpha')?.addEventListener('change', (e) => { ps.powerAlpha = Number((e.target as HTMLSelectElement).value) || 0.05; saveState(state); rerenderAll(); });
  stage.querySelector<HTMLSelectElement>('#aos-pw-tgt')?.addEventListener('change', (e) => { ps.powerTarget = Number((e.target as HTMLSelectElement).value) || 0.8; saveState(state); rerenderAll(); });
  stage.querySelector<HTMLButtonElement>('#aos-pw-dl')?.addEventListener('click', () => {
    triggerBlobDownload('power_curve.svg', powerSvg, 'image/svg+xml;charset=utf-8');
    ctx.onToast('Downloaded Statistical Power Curve SVG');
  });

  stage.querySelectorAll<HTMLInputElement>('[data-ax-f]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const row = ps.axialRows[Number(inp.dataset.axR)];
      const f = inp.dataset.axF as 'firstOrderConcept' | 'secondOrderTheme' | 'aggregateDimension';
      if (row && f) {
        row[f] = inp.value;
        saveState(state);
      }
    });
  });
  stage.querySelectorAll<HTMLInputElement>('[data-ax-hit]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const [rStr, cStr] = (inp.dataset.axHit ?? '0:0').split(':');
      const row = ps.axialRows[Number(rStr)];
      if (row) {
        row.caseHits[Number(cStr)] = Math.max(0, parseInt(inp.value, 10) || 0);
        saveState(state);
        rerenderAll();
      }
    });
  });
  stage.querySelector<HTMLButtonElement>('#aos-ax-add')?.addEventListener('click', () => {
    ps.axialRows.push({
      id: uid('ax'), firstOrderConcept: 'New informant in-vivo open code',
      secondOrderTheme: 'Emergent Axial Category', aggregateDimension: 'Theoretical Dimension',
      caseHits: [2, 1, 3, 2, 1],
    });
    saveState(state);
    rerenderAll();
  });
  stage.querySelector<HTMLButtonElement>('#aos-ax-exp')?.addEventListener('click', () => {
    const md = `# Gioia Qualitative Data Structure & Axial Frequency Matrix\n\n` +
      ps.axialRows
        .map(
          (r) =>
            `- **1st-Order:** ${r.firstOrderConcept} → **2nd-Order Theme:** *${r.secondOrderTheme}* → **Aggregate Dimension:** **${r.aggregateDimension}** (Total Mentions = ${r.caseHits.reduce((a, b) => a + b, 0)})`
        )
        .join('\n');
    triggerBlobDownload('gioia_axial_coding_matrix.md', md, 'text/markdown;charset=utf-8');
    ctx.onToast('Exported Gioia Qualitative Axial Coding Structure (.md)');
  });
}

// ============================================================================
// 15. Main Entry Point: renderAcademicOfficeAndStatsLabTab
// ============================================================================

export function renderAcademicOfficeAndStatsLabTab(
  container: HTMLElement,
  ctx: AcademicOfficeStatsCtx,
  initialSubSuite?: OfficeStatsSubSuite
): void {
  ensureOfficeStatsStyles();
  const state = loadState(ctx.docs);
  currentSampleContent = state.sampleContent;
  if (initialSubSuite) {
    state.activeSubSuite = initialSubSuite;
    saveState(state);
  }

  let catalogOpen = false;
  let catalogQuery = '';

  const renderShell = () => {
    if (state.activeSubSuite !== 'slides') {
      stopRehearsalTimer();
    }

    const filteredCatalog = OFFICE_STATS_FEATURE_CATALOG.filter(
      (f) =>
        !catalogQuery ||
        f.title.toLowerCase().includes(catalogQuery.toLowerCase()) ||
        f.category.toLowerCase().includes(catalogQuery.toLowerCase())
    );

    container.innerHTML = `
      <div class="aos-root">
        <div class="aos-topbar">
          <div class="aos-suite-tabs">
            <button class="aos-suite-tab ${state.activeSubSuite === 'writer' ? 'active' : ''}" data-suite="writer">
              1. Academic Writer Pro
            </button>
            <button class="aos-suite-tab ${state.activeSubSuite === 'calc' ? 'active' : ''}" data-suite="calc">
              2. Calc Statistical Sheet
            </button>
            <button class="aos-suite-tab ${state.activeSubSuite === 'slides' ? 'active' : ''}" data-suite="slides">
              3. Impress Slides &amp; Poster
            </button>
            <button class="aos-suite-tab ${state.activeSubSuite === 'prisma_stats' ? 'active' : ''}" data-suite="prisma_stats">
              4. PRISMA, Meta-Analysis &amp; StatCheck Lab
            </button>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button class="aos-btn aos-btn-sm" id="aos-toggle-catalog">
              Feature guide
            </button>
            <button class="aos-btn aos-btn-sm" id="aos-reset-defaults" title="Replace everything in these four tools with the original sample data">
              Restore sample data
            </button>
          </div>
        </div>
        ${
          state.sampleContent
            ? `<div class="aos-sample-notice" role="note">
                <span><strong>Sample data.</strong> These tools open with made-up examples so you can try them: the authors, studies, registration ID, counts and results are fictional. Figures and exports carry a "Sample data" mark until you replace the examples and remove the marks.</span>
                <button class="aos-btn aos-btn-sm aos-nowrap" id="aos-sample-clear" title="Use this once Writer, Calc, Slides and PRISMA hold your own work">Remove sample marks</button>
              </div>`
            : ''
        }

        ${
          catalogOpen
            ? `<div style="padding:10px 14px;background:var(--q-light);border-bottom:1px solid rgba(128,128,128,0.2);max-height:220px;overflow-y:auto;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
                  <strong>Feature guide (${filteredCatalog.length} shown)</strong>
                  <input class="aos-input" id="aos-cat-q" placeholder="Filter features…" value="${escapeHtml(catalogQuery)}" style="width:240px;"/>
                </div>
                <div class="aos-pill-list">
                  ${filteredCatalog
                    .map((f) => {
                      const targetSuite: OfficeStatsSubSuite =
                        f.category.startsWith('Academic Writer') ? 'writer' :
                        f.category.startsWith('Calc') ? 'calc' :
                        f.category.startsWith('Impress') ? 'slides' : 'prisma_stats';
                      return `<button class="aos-btn aos-btn-sm" data-jump-suite="${targetSuite}" title="${escapeHtml(f.category)}">${escapeHtml(f.title)}</button>`;
                    })
                    .join('')}
                </div>
              </div>`
            : ''
        }

        <div class="aos-body" id="aos-subsuite-host"></div>
      </div>
    `;

    container.querySelectorAll<HTMLButtonElement>('[data-suite]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.suite as OfficeStatsSubSuite;
        state.activeSubSuite = next;
        saveState(state);
        renderShell();
      });
    });

    container.querySelector<HTMLButtonElement>('#aos-toggle-catalog')?.addEventListener('click', () => {
      catalogOpen = !catalogOpen;
      renderShell();
    });

    container.querySelector<HTMLInputElement>('#aos-cat-q')?.addEventListener('input', (e) => {
      catalogQuery = (e.target as HTMLInputElement).value;
      renderShell();
      const qEl = container.querySelector<HTMLInputElement>('#aos-cat-q');
      if (qEl) {
        qEl.focus();
        qEl.setSelectionRange(catalogQuery.length, catalogQuery.length);
      }
    });

    container.querySelectorAll<HTMLButtonElement>('[data-jump-suite]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeSubSuite = btn.dataset.jumpSuite as OfficeStatsSubSuite;
        catalogOpen = false;
        saveState(state);
        renderShell();
      });
    });

    container.querySelector<HTMLButtonElement>('#aos-sample-clear')?.addEventListener('click', () => {
      const ok = window.confirm(
        'Remove the "Sample data" marks from figures and exports? Do this only after you have replaced the example authors, text and numbers with your own work.'
      );
      if (!ok) return;
      state.sampleContent = false;
      saveState(state);
      ctx.onToast('Sample marks removed. Restore sample data brings the examples and marks back.');
      renderShell();
    });

    container.querySelector<HTMLButtonElement>('#aos-reset-defaults')?.addEventListener('click', () => {
      stopRehearsalTimer();
      const fresh = createDefaultState(ctx.docs);
      fresh.activeSubSuite = state.activeSubSuite;
      Object.assign(state, fresh);
      saveState(state);
      ctx.onToast('Restored the sample data in Writer, Calc, Slides and PRISMA.');
      renderShell();
    });

    const subHost = container.querySelector<HTMLElement>('#aos-subsuite-host');
    if (!subHost) return;

    if (state.activeSubSuite === 'writer') {
      renderWriterSubSuite(subHost, state, ctx, renderShell);
    } else if (state.activeSubSuite === 'calc') {
      renderCalcSubSuite(subHost, state, ctx, renderShell);
    } else if (state.activeSubSuite === 'slides') {
      renderSlidesSubSuite(subHost, state, ctx, renderShell);
    } else {
      renderPrismaStatsSubSuite(subHost, state, ctx, renderShell);
    }
  };

  renderShell();
}
