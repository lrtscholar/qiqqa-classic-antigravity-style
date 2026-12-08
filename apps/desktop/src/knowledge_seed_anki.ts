// First-run sample decks and cards for the Anki-style suite.

import type { SrsCardItem } from './bridge';
import type { AnkiCardExtraMeta, AnkiSuiteState } from './knowledge_types';

export function buildSeedAnkiState(): AnkiSuiteState {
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
