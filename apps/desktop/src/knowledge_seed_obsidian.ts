// First-run sample vault notes and canvas for the Obsidian-style suite.

import type { JsonCanvasBoard, ObsidianVaultState, VaultNote } from './knowledge_types';
import { BUILTIN_VAULT_FOLDERS, currentMonthIso, todayIsoDate } from './knowledge_util';

export function buildSeedObsidianState(): ObsidianVaultState {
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
