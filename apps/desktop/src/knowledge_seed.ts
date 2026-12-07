// First-run sample content for the knowledge suites. Shown only until the user has their own data.
import type { SrsCardItem } from './bridge';
import type {
  AnkiCardExtraMeta,
  AnkiSuiteState,
  JsonCanvasBoard,
  NotionSuiteState,
  ObsidianVaultState,
  PersistedKnowledgeSuitesState,
  ResearchDatabase,
  VaultNote,
} from './knowledge_types';
import { BUILTIN_VAULT_FOLDERS, currentMonthIso, offsetIsoDate, todayIsoDate } from './knowledge_util';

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
      body: `# Sample literature note — Scaled dot-product attention

> [!note] Sample note. The citekey below is not in your sample library, so it shows as not found.

> [!evidence] Architectural Equation
> Multi-head attention projects queries $Q$, keys $K$, and values $V$ across $h$ subspaces with scaling factor $1 / \\sqrt{d_k}$:

$$\\mathrm{Attention}(Q, K, V) = \\mathrm{softmax}\\!\\left(\\frac{Q K^T}{\\sqrt{d_k}}\\right) V$$

## My comments (not claims from the paper)
- Idea to test: pairing keyword and vector search might make it easier to find the exact passage behind a citation.
- Connects to [[MOC — Scholarly Synthesis & Causal Inference]].`,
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

  // A fresh profile has no review history: streaks and heatmaps start empty and fill from real reviews.
  const reviewHistoryByDay: Record<string, number> = {};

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

export function createDefaultState(): PersistedKnowledgeSuitesState {
  return {
    version: 1,
    activeSubSuite: 'obsidian',
    obsidian: buildSeedObsidianState(),
    notion: buildSeedNotionDatabases(),
    anki: buildSeedAnkiState(),
  };
}
