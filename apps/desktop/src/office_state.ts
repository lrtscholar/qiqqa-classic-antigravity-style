// Sample content, sample-data marking, and loading/saving the Office & Stats Lab state.
import type { DocRecord } from './bridge';
import type { OfficeStatsPersistedState, SlideDeckPresetId, SlideItem } from './office_types';
import { uid } from './office_util';
import { asRecord, preserveUnreadable, readLocal, reportLocalStoreProblem, saveLocalJson } from './local_store';
import { LEGACY_OFFICE_KEY, officeLibraryKey } from './studio_vault_core';
import { writingInProgress, writingWrite } from './writing_store_lock';
import { releaseWritingDraft, retainWritingDraft, writingDraft } from './writing_recovery';
import { changedParts } from './writing_versions';
import { newId } from './new_id';

export const STORAGE_KEY = LEGACY_OFFICE_KEY;
// A visible pane must not undo an append, rename or edit saved by another window.
interface OfficeVersion {
  libraryId: string;
  raw: string | null;
  normalized?: string;
  changed?: string[];
  pending?: Promise<boolean>;
}
const savedVersions = new WeakMap<OfficeStatsPersistedState, OfficeVersion>();
const pendingEditors = new Map<string, OfficeStatsPersistedState>();
// ============================================================================
// Default Scholarly Seed Factories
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

export function createSlideBlueprint(preset: SlideDeckPresetId, docs: DocRecord[]): SlideItem[] {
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
        title: 'Motivation & Central Research Question',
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
        title: 'Staggered Difference-in-Differences Identification',
        subtitle: 'Event-study dynamic specification across institutional cohorts',
        bullets: [], rightColTitle: '', rightColBullets: [],
        equationTex: 'Y_{it} = \\alpha_i + \\lambda_{gt} + \\sum_{k = -5, k \\neq -1}^{6} \\delta_k \\cdot \\mathbb{1}[t - E_i = k] + \\mathbf{X}^\\prime_{it}\\boldsymbol{\\beta} + \\varepsilon_{it}',
        equationCaption: 'Standard errors two-way clustered at university (i) and field-year (gt) levels; pre-trend joint F-test p = 0.74.',
        figureSvg: '', figureCaption: '',
        speakerNotes: 'Point to k < 0 flat pre-trends and explain why staggered rollout stems from IT procurement cycles.', targetSec: 210, recordedSec: 0,
      },
      {
        id: uid('sl'), layout: 'two_col',
        title: 'Mechanism: Search Breadth vs. Verification Depth',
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
      title: 'Research Motivation',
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
      title: 'Literature Gap & Positioning',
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
      title: 'Theoretical Framework & Hypotheses',
      subtitle: 'Two complementary organizational mechanisms',
      bullets: ['H1 (Main Effect): Structured evidence synthesis positively moderates R&D-to-patent elasticity.', 'Reduces duplicate dead-end experiments'],
      rightColTitle: 'H2 (Boundary Condition)',
      rightColBullets: ['Effect is amplified under high technological turbulence ($\\sigma^2_{\\text{tech}}$).', 'Cross-unit codification spillovers'],
      equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Walk through H1 and H2 cleanly.', targetSec: 90, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'bullets',
      title: 'Empirical Setting & Panel Dataset',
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
      title: 'Econometric Specification',
      subtitle: 'Two-way fixed effects panel regression',
      bullets: [], rightColTitle: '', rightColBullets: [],
      equationTex: '\\ln(\\text{Patents}_{it}) = \\alpha_i + \\lambda_t + \\beta_1 \\text{RD}_{it} + \\beta_2 (\\text{RD}_{it} \\times \\text{Synth}_{it}) + \\mathbf{Z}^\\prime_{it}\\boldsymbol{\\gamma} + \\varepsilon_{it}',
      equationCaption: 'Cluster-robust standard errors at firm level; Oster (2019) coefficient stability δ = 2.84.',
      figureSvg: '', figureCaption: '',
      speakerNotes: 'Point directly to beta_2 as our key interaction parameter of interest.', targetSec: 90, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'figure',
      title: 'Main Empirical Result: R&D Elasticity',
      subtitle: 'Positive, statistically significant slope across sectors',
      bullets: ['Slope β̂ = +0.184 (SE = 0.014, t = 13.1, p < 0.0001)', 'Explains R² = 94% of cross-unit variance in benchmark subsample'],
      rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '',
      figureSvg: '',
      figureCaption: 'Tip: Click "Push Chart to Slide Deck" in Calc or Forest Plot in PRISMA Lab to embed live SVG here!',
      speakerNotes: 'Walk the audience through axes first, then slope and confidence band.', targetSec: 90, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'bullets',
      title: 'Meta-Analytic Replication Across 8 Sub-Studies',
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
      title: 'Mechanism & Heterogeneity Tests',
      subtitle: 'Where does synthesis matter most?',
      bullets: ['Multi-site distributed R&D labs: β₂ = +0.26***', 'High prior-literature volume fields: β₂ = +0.29***'],
      rightColTitle: 'Placebo & Falsification',
      rightColBullets: ['Routine process maintenance patents: β₂ = +0.02 (n.s.)', 'Pre-adoption lead terms statistically indistinguishable from zero'],
      equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'The null placebo on routine maintenance rules out general management halo effects.', targetSec: 80, recordedSec: 0,
    },
    {
      id: uid('sl'), layout: 'bullets',
      title: 'Robustness & Diagnostic Audits',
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
      title: 'Theoretical & Managerial Contributions',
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
      title: 'References & Contact',
      subtitle: 'Auto-formatted from @citekey citations in this presentation',
      bullets: [], rightColTitle: '', rightColBullets: [], equationTex: '', equationCaption: '', figureSvg: '', figureCaption: '',
      speakerNotes: 'Thank the audience and open the floor for Q&A.', targetSec: 40, recordedSec: 0,
    },
  ];
}

// --- Sample-data marking: figures and exports made from the untouched sample data say so. ---
export const SAMPLE_MARK_TEXT = 'Sample data: made-up example from Folio Studio, not real results';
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
  // Grow the canvas by one line so the mark never sits on top of the figure. 13 units stays >= 11px in
  // figures that shrink to 940px without the label scaler (PRISMA).
  const H = h + 22;
  return svg
    .replace(/\bheight="[\d.]+"/, `height="${H}"`)
    .replace(/viewBox="0 0 ([\d.]+) [\d.]+"/, `viewBox="0 0 $1 ${H}"`)
    .replace(
      /<\/svg>\s*$/,
      `<text x="${w - 10}" y="${H - 7}" text-anchor="end" font-size="13" font-weight="700" fill="#b91c1c">${SAMPLE_MARK_TEXT}</text></svg>`
    );
}
/** File-name prefix for spreadsheet exports while the sheet still holds the sample cells. */
export function calcFilePrefix(): string {
  return isSampleContent() ? 'SAMPLE_DATA_' : '';
}
export const SAMPLE_MARK_HTML = `<div class="is-8a87820">${SAMPLE_MARK_TEXT}</div>`;

export function createDefaultState(docs: DocRecord[]): OfficeStatsPersistedState {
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
      axialCaseNames: ['Sample case A', 'Sample case B', 'Sample case C', 'Sample case D', 'Sample case E'],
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
export function getWriterProSnapshot(docs: DocRecord[], libraryId: string) {
  if (previousOfficeFile(libraryId)) return null;
  return writerSnapshot(loadState(docs, libraryId));
}

export function writerSnapshot(st: OfficeStatsPersistedState) {
  const w = st.writer;
  const raw = savedVersions.get(st)?.raw;
  const revision = raw ? JSON.parse(raw).revision as string | undefined : undefined;
  return { revision, isSample: st.sampleContent, title: w.title, authors: w.authors, affiliation: w.affiliation,
    abstractText: w.abstractText, abstractCaptured: w.abstractCaptured, captured: w.captured,
    bindings: w.bindings, abstractBindings: w.abstractBindings,
    keywords: w.keywords, bodyMarkdown: w.bodyMarkdown, targetWords: w.targetWords };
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

export function editorState(docs: DocRecord[], libraryId: string): OfficeStatsPersistedState {
  const pending = pendingEditors.get(libraryId);
  if (pending) return pending;
  const recovered = writingDraft('office', libraryId);
  if (!recovered) return loadState(docs, libraryId);
  const state = decodeOfficeState(docs, recovered.snapshot, libraryId);
  state.libraryId = libraryId;
  savedVersions.set(state, { libraryId, raw: recovered.base, normalized: recovered.snapshot, changed: recovered.changed });
  pendingEditors.set(libraryId, state);
  return state;
}

export function officeRecovery(state: OfficeStatsPersistedState, libraryId: string, reopen: () => void) {
  return {
    key: officeLibraryKey(libraryId),
    retry: () => saveState(state),
    busy: () => writingInProgress(officeLibraryKey(libraryId)),
    discard: () => {
      const old = pendingEditors.get(libraryId);
      if (old) savedVersions.delete(old);
      pendingEditors.delete(libraryId);
      releaseWritingDraft('office', libraryId);
      reopen();
    },
  };
}

export function loadState(docs: DocRecord[], libraryId: string): OfficeStatsPersistedState {
  const key = officeLibraryKey(libraryId);
  const raw = readLocal(key);
  if (raw === null && previousOfficeFile(libraryId)) throw new Error('Choose an Office file for this library first.');
  const state = decodeOfficeState(docs, raw, libraryId);
  state.libraryId = libraryId;
  savedVersions.set(state, { libraryId, raw, normalized: JSON.stringify(state) });
  return state;
}

function decodeOfficeState(docs: DocRecord[], raw: string | null, libraryId?: string): OfficeStatsPersistedState {
  const fallback = createDefaultState(docs);
  try {
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw) as Partial<OfficeStatsPersistedState>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a saved Office state');
    if (parsed.libraryId !== libraryId) throw new Error('Office ownership does not match this library');
    if (!parsed.writer || typeof parsed.writer.bodyMarkdown !== 'string') throw new Error('not a manuscript');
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
    throw new Error('This Office file is unreadable or belongs to another library. It is left unchanged.');
  }
}

/** Only call inside the lock for this Office file. */
function commitOffice(state: OfficeStatsPersistedState): boolean {
  const version = savedVersions.get(state);
  if (!version || !state.libraryId || version.libraryId !== state.libraryId) {
    reportLocalStoreProblem('Choose an Office file for this library before saving.');
    return false;
  }
  const key = officeLibraryKey(state.libraryId);
  if (version.raw !== readLocal(key)) {
    reportLocalStoreProblem('The saved Office file changed. Copy your edits and reopen Office before continuing.');
    return false;
  }
  setCurrentSampleContent(state.sampleContent);
  const stamped = { ...state, revision: newId('office') };
  const saved = saveLocalJson(key, stamped, 'the Writer, Calc, Slides and PRISMA data');
  if (saved) {
    version.raw = JSON.stringify(stamped);
    version.normalized = version.raw;
    version.changed = undefined;
  }
  return saved;
}

/** Coalesce input events until the writer receives its turn. A later event
 * after the synchronous commit gets a new turn, even before IDB completes. */
export async function saveState(state: OfficeStatsPersistedState): Promise<boolean> {
  const version = savedVersions.get(state);
  if (!version || version.libraryId !== state.libraryId) {
    reportLocalStoreProblem('Choose an Office file for this library before saving.');
    return false;
  }
  if (version.pending) return version.pending;
  const { libraryId } = version;
  pendingEditors.set(libraryId, state);
  const save = writingWrite(officeLibraryKey(libraryId), 'your Office file', () => {
    version.pending = undefined;
    return commitOffice(state);
  }, false);
  version.pending = save;
  const ok = await save;
  if (version.pending === save) version.pending = undefined;
  if (!version.pending && pendingEditors.get(libraryId) === state) {
    if (ok) {
      pendingEditors.delete(libraryId);
      releaseWritingDraft('office', libraryId);
    } else {
      const snapshot = JSON.stringify(state);
      retainWritingDraft('office', libraryId, version.raw, snapshot,
        changedParts('office', version.normalized ?? snapshot, snapshot, version.changed));
      // Headless callers have no active recovery panel.
      if (!writingDraft('office', libraryId)) pendingEditors.delete(libraryId);
    }
  }
  return ok;
}

/** Load and check the actual destination under the same lock as all editor
 * changes and library citation renames. No optimistic success notification. */
export function changeOfficeState<T>(
  docs: DocRecord[], libraryId: string, edit: (state: OfficeStatsPersistedState) => T | undefined, failure: T,
  verify?: (commit: () => boolean) => Promise<boolean>,
): Promise<T> {
  return writingWrite(officeLibraryKey(libraryId), 'your Office file', () => {
    if (writingDraft('office', libraryId)) {
      reportLocalStoreProblem('Open Office to resolve your unsaved edits before appending to Writer.');
      return failure;
    }
    const state = loadState(docs, libraryId);
    const result = edit(state);
    return result !== undefined && commitOffice(state) ? result : failure;
  }, failure, verify);
}

/** A legacy Office file has no reliable source library. Offer a read-only preview.
 * No citations are resolved, no keys are rewritten, and the old file stays intact. */
export function previousOfficeFile(libraryId: string) {
  if (readLocal(officeLibraryKey(libraryId)) !== null) return null;
  const raw = readLocal(STORAGE_KEY);
  if (!raw) return null;
  try {
    const old = asRecord(JSON.parse(raw));
    const writer = asRecord(old?.writer);
    if (!old || old.libraryId !== undefined || !writer || typeof writer.bodyMarkdown !== 'string') throw new Error();
    return { raw, title: typeof writer.title === 'string' ? writer.title : 'Untitled manuscript', excerpt: writer.bodyMarkdown.slice(0, 450) };
  } catch {
    preserveUnreadable(STORAGE_KEY, 'the previous Office file');
    return null;
  }
}

/** Only the explicit copy/start buttons call this. Recheck both files at the time of the click. */
export function chooseOfficeFile(
  docs: DocRecord[], libraryId: string, expectedRaw: string, copy: boolean, isCurrent = () => true,
): Promise<boolean> {
  return writingWrite(officeLibraryKey(libraryId), 'your Office file', () => {
    if (!isCurrent() || previousOfficeFile(libraryId)?.raw !== expectedRaw) return false;
    const state = copy ? decodeOfficeState(docs, expectedRaw) : createDefaultState(docs);
    state.libraryId = libraryId;
    savedVersions.set(state, { libraryId, raw: null });
    return commitOffice(state);
  }, false);
}

export function isSampleContent(): boolean {
  return currentSampleContent;
}

export function setCurrentSampleContent(isSample: boolean): void {
  currentSampleContent = isSample;
}
