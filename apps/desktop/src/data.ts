import type { CanvasBoardEdge, CanvasBoardNode, DocRecord, ScreeningDoc, SrsCardItem } from './bridge';

export const SEED_DOCUMENTS: DocRecord[] = [
  {
    id: 'doc-fsrs',
    doc_kind: 'pdf',
    title: 'A Stochastic Shortest Path Algorithm for Optimizing Spaced Repetition Scheduling',
    authors_display: 'Ye, Jarrett; Su, Jingyong; Cao, Yilong',
    year: 2022,
    venue: 'KDD 2022',
    reading_stage: 'Read',
    rating: 5,
    is_favourite: true,
    page_or_spine_cnt: 11,
    citekey: 'ye2022stochastic',
    doi: '10.1145/3534678.3539081',
    tags: ['spaced-repetition', 'fsrs', 'active-recall'],
    auto_tags: ['memory-stability', 'retrievability', 'markov-decision'],
    abstract_text:
      'Models human long-term memory using Three-Component Memory theory (Difficulty, Stability, Retrievability) and derives optimal review intervals via dynamic programming.',
    excerpt_html: `
      <p>Spaced repetition schedules determine when a learner revisits an item to maximize long-term retention under a finite daily review budget. Building on the DSR model (<span class="smart-jump-ref" data-portal="p-eq1">Equation 1</span>), we express retrievability $R(t, S)$ as a power-law decay governed by stability $S$ and elapsed interval $t$.</p>
      <p><span class="hl-span" data-hl="hl-1">Sample note: the paper treats review scheduling as a stochastic shortest-path problem over a memory model of difficulty, stability and retrievability.</span> Check the published paper for its data and results (<span class="smart-jump-ref" data-portal="p-fig2">Figure 2</span> in this sample PDF is a placeholder).</p>
      <p>To integrate with incremental reading (<span class="smart-jump-ref" data-portal="p-ref4">Wozniak &amp; Gorzelanczyk, 1994</span>), highlights can be converted directly into atomic cloze or image-occlusion prompts while retaining immutable anchor coordinates to the original PDF page or EPUB CFI.</p>
    `,
    portals: [
      {
        id: 'p-eq1',
        label: 'Equation 1 — DSR Power-Law Retrievability',
        target: 'Page 4 · Section 3.1',
        caption: 'Retrievability decay as a function of elapsed days t and stability S (in days):',
        formula: 'R(t, S) = (1 + F · t / S)^C,   where F = 19/81, C = −0.5',
      },
      {
        id: 'p-fig2',
        label: 'Figure 2 — Calibration Error (FSRS vs SM-2)',
        target: 'Page 7 · Experiments',
        caption: 'RMSE(bins) across 10,000 learners: FSRS-5/6 achieves 0.031 vs SM-2 at 0.088 with zero GPU requirement.',
      },
      {
        id: 'p-ref4',
        label: 'Reference [4] — Wozniak & Gorzelanczyk (1994)',
        target: 'Page 11 · References',
        caption: 'Optimization of repetition spacing in the practice of learning. Acta Neurobiologiae Experimentalis, 54(1), 59–62.',
      },
    ],
  },
  {
    id: 'doc-asreview',
    doc_kind: 'pdf',
    title: 'An Open Source Machine Learning Framework for Efficient and Transparent Systematic Reviews',
    authors_display: 'van de Schoot, Rens; de Bruin, Jonathan; Schram, Raoul',
    year: 2021,
    venue: 'Nature Machine Intelligence',
    reading_stage: 'Reviewed',
    rating: 5,
    is_favourite: true,
    page_or_spine_cnt: 9,
    citekey: 'vandeschoot2021open',
    doi: '10.1038/s42256-020-00287-7',
    tags: ['systematic-review', 'active-learning', 'screening'],
    auto_tags: ['tf-idf', 'linear-svm', 'double-balance'],
    abstract_text:
      'Introduces active-learning-aided systematic literature screening using classical TF-IDF + Naive Bayes / Linear SVM models that identify 95% of relevant papers after screening only 8–33% of abstracts.',
    excerpt_html: `
      <p>Sample note: ASReview ranks unscreened records with active learning, so reviewers see likely-relevant abstracts first. Simple models such as TF-IDF features with a linear classifier (<span class="smart-jump-ref" data-portal="p-elas">Table 1</span> in this sample PDF) run quickly on a desktop CPU.</p>
      <p><span class="hl-span" data-hl="hl-2">Sample note: balancing the training data matters because relevant records are usually a small share of the pool.</span></p>
    `,
    portals: [
      {
        id: 'p-elas',
        label: 'Table 1 — ELAS-Ultra Classical CPU Feature/Classifier Benchmarks',
        target: 'Page 5 · Evaluation',
        caption: 'TF-IDF (uni+bigram, sublinear TF) + Linear SVM (C=0.11, Double Balance) achieves top WSS@95% across SYNERGY datasets on CPU.',
      },
    ],
  },
  {
    id: 'doc-epub-book',
    doc_kind: 'epub_reflow',
    title: 'How to Take Smart Notes: One Simple Technique to Boost Writing, Learning and Thinking',
    authors_display: 'Ahrens, Sönke',
    year: 2022,
    venue: 'Self-published (2nd ed.)',
    reading_stage: 'Read',
    rating: 4,
    is_favourite: false,
    page_or_spine_cnt: 18,
    citekey: 'ahrens2022smart',
    doi: null,
    tags: ['zettelkasten', 'writing', 'notes'],
    auto_tags: ['slip-box', 'backlinks', 'literature-notes'],
    abstract_text:
      'Applies Niklas Luhmann’s Zettelkasten method to scholarly reading, linking atomic literature excerpts bidirectionally into a compounding research graph.',
    excerpt_html: `
      <p><strong>EPUB CFI Anchor:</strong> <code>epubcfi(/6/14[ch04]!/4/2/8,/1:0,/1:142)</code></p>
      <p><span class="hl-span" data-hl="hl-3">Every literature note should point directly back to its bibliographic source and durable passage anchor so insights remain verifiable during manuscript drafting.</span></p>
      <p>Reflowable EPUB chapters adapt typography, margins, and warm sepia/dark themes without invalidating W3C TextQuoteSelector + EPUB CFI highlights (<span class="smart-jump-ref" data-portal="p-cfi">CFI Spec</span>).</p>
    `,
    portals: [
      {
        id: 'p-cfi',
        label: 'EPUB CFI 1.1 Durable Re-Anchoring Strategy',
        target: 'Spine Item 4 · Chapter 4',
        caption: 'Primary structural CFI path paired with fuzzy TextQuoteSelector (prefix + exact + suffix) guarantees survival across font-size reflows.',
      },
    ],
  },
  {
    id: 'doc-xycut',
    doc_kind: 'pdf',
    title: 'XY-Cut++: Advanced Layout Ordering via Hierarchical Mask Mechanism on a Novel Benchmark',
    authors_display: 'Liu, Shuai; Li, Youmeng; Wei, Jizeng',
    year: 2025,
    venue: 'arXiv preprint arXiv:2504.10258',
    reading_stage: 'Skimmed',
    rating: 4,
    is_favourite: false,
    page_or_spine_cnt: 14,
    citekey: 'liu2025xycutpp',
    doi: '10.48550/arXiv.2504.10258',
    tags: ['pdf-layout', 'reading-order'],
    auto_tags: ['xy-cut', 'multi-column', 'bounding-box'],
    abstract_text:
      'Deterministic multi-column reading order recovery that isolates spanning titles, tables, and figures prior to recursive projection-profile slicing.',
    excerpt_html: `
      <p>Classic recursive XY-Cut struggles when full-width banners, footnotes, or floating two-column figures bridge column gutters. <span class="hl-span" data-hl="hl-4">Masking wide spanning blocks before recursive X/Y slicing keeps the reading order of multi-column pages deterministic.</span> (Sample excerpt written for this demo library, not quoted from the paper.)</p>
    `,
    portals: [],
  },
  {
    id: 'doc-citnet',
    doc_kind: 'pdf',
    title: 'Local Citation Network',
    authors_display: 'Wölfle, Tim',
    year: 2019,
    venue: 'Web application, localcitationnetwork.github.io',
    reading_stage: 'Unread',
    rating: 4,
    is_favourite: false,
    page_or_spine_cnt: 12,
    citekey: 'woelfle2019local',
    doi: null,
    tags: ['citations', 'bibliometrics', 'openalex'],
    auto_tags: ['co-citation', 'pagerank', 'leiden-clustering'],
    abstract_text:
      'Open-source web app that builds a citation network around a set of seed papers from open metadata, to surface foundational works and follow-up studies. (Summary written for this sample library.)',
    excerpt_html: `
      <p>Sample note: building a citation network around seed papers helps surface related work that keyword search can miss.</p>
    `,
    portals: [],
  },
  {
    id: 'doc-vanilla',
    doc_kind: 'vanilla',
    title: 'The Visual Display of Quantitative Information (2nd Ed. — Hardcopy Desk Reference)',
    authors_display: 'Tufte, Edward R.',
    year: 2001,
    venue: 'Graphics Press',
    reading_stage: 'Cited',
    rating: 5,
    is_favourite: true,
    page_or_spine_cnt: 197,
    citekey: 'tufte2001visual',
    doi: null,
    tags: ['visualization', 'hardcopy'],
    auto_tags: ['chartjunk', 'data-ink-ratio'],
    abstract_text:
      'Vanilla bibliographic reference (physical hardcopy on shelf) fully indexed for BibTeX/CSL citations, notes, Brainstorm nodes, and flashcards without requiring an attached PDF.',
    excerpt_html: `
      <p><em>Vanilla Reference — No attached PDF/EPUB yet. Drop a scanned PDF onto this record anytime to upgrade while keeping all existing notes, backlinks, and citekeys intact.</em></p>
    `,
    portals: [],
  },
];

export const SEED_SRS_CARDS: SrsCardItem[] = [
  {
    id: 'card-1',
    card_kind: 'image_occlusion',
    source_label: 'ye2022stochastic · PDF p.4 · Equation 1',
    front: 'Identify the three state variables in the FSRS DSR memory model (click occluded badges to reveal):',
    back: 'Difficulty (D ∈ [1,10]), Stability (S = interval in days for R to fall from 100% to 90%), and Retrievability (R = probability of recall).',
    stability: 4.8,
    difficulty: 4.9,
    reps: 2,
    occlusion_labels: ['Difficulty (D)', 'Stability (S)', 'Retrievability (R)'],
  },
  {
    id: 'card-2',
    card_kind: 'cloze',
    source_label: 'vandeschoot2021open · PDF p.5 · ELAS-Ultra',
    front: 'Which feature + classifier stack powers ASReview ELAS-Ultra active learning purely on CPU?',
    back: 'Sublinear TF-IDF (unigrams + bigrams) paired with L2-regularized Linear SVM (Pegasos / hinge loss) and Double-Dynamic class balancing.',
    stability: 2.3,
    difficulty: 5.2,
    reps: 1,
  },
  {
    id: 'card-3',
    card_kind: 'basic',
    source_label: 'ahrens2022smart · EPUB CFI /6/14[ch04]!/4/2/8',
    front: 'How does Folio Studio guarantee EPUB highlights survive typography and margin reflows?',
    back: 'Each anchor stores a structural EPUB CFI 1.1 path paired with a W3C TextQuoteSelector (exact + prefix + suffix) for deterministic fuzzy fallback.',
    stability: 0,
    difficulty: 0,
    reps: 0,
  },
];

/** Made-up records for trying title/abstract screening. They are not real papers and name no real authors. */
export const SEED_SCREENING_POOL: ScreeningDoc[] = [
  {
    id: 'scr-1',
    title: 'Evaluating Double-Balanced Active Learning Stopping Criteria in Biomedical Systematic Reviews',
    authors: 'Fictional sample record',
    year: 2024,
    venue: 'Sample screening record',
    abstract_text: 'Proposes the SAFE procedure combining random prior sampling, ELAS linear models, and consecutive-irrelevant stopping heuristics to achieve >95% recall.',
    score: 0.94,
    decision: 0,
  },
  {
    id: 'scr-2',
    title: 'SimHash Band Indexing for Sub-Millisecond Near-Duplicate Academic Paper Deduplication',
    authors: 'Fictional sample record',
    year: 2023,
    venue: 'Sample screening record',
    abstract_text: 'Demonstrates four 16-bit LSH band indexes guaranteeing exact recall for Hamming distance ≤ 3 across 100,000+ documents in SQLite.',
    score: 0.87,
    decision: 0,
  },
  {
    id: 'scr-3',
    title: 'Deterministic Hybrid BM25F and Static Token Embeddings for Offline Scholarly Search',
    authors: 'Fictional sample record',
    year: 2025,
    venue: 'Sample screening record',
    abstract_text: 'Shows that distilled 32M static token lookups fused via Reciprocal Rank Fusion (k=60) match transformer bi-encoders on technical queries at 500× CPU speed.',
    score: 0.81,
    decision: 0,
  },
  {
    id: 'scr-4',
    title: 'Comparative Lithology of Devonian Carbonate Reefs in the Canning Basin',
    authors: 'Fictional sample record',
    year: 2019,
    venue: 'Sample screening record',
    abstract_text: 'Stratigraphic analysis of reef margin facies and dolomitization sequences in Western Australia.',
    score: 0.14,
    decision: 0,
  },
  {
    id: 'scr-5',
    title: 'Optimizing Spaced Repetition Flashcard Creation from PDF Margin Annotations',
    authors: 'Fictional sample record',
    year: 2024,
    venue: 'Sample screening record',
    abstract_text: 'Directly links active reading marginalia and image occlusion masks to FSRS intervals, significantly raising delayed retention on technical diagrams.',
    score: 0.91,
    decision: 0,
  },
];

export const SEED_CANVAS_NODES: CanvasBoardNode[] = [
  {
    id: 'cn-1',
    type: 'text',
    x: 60,
    y: 65,
    width: 240,
    height: 112,
    text: 'Unified Anchor Graph\nEvery PDF quad, EPUB CFI, ink stroke & audio span shares UUIDv7 IDs.',
    kindTag: 'CORE THESIS',
    color: '#9a3412',
  },
  {
    id: 'cn-2',
    type: 'text',
    x: 375,
    y: 45,
    width: 235,
    height: 104,
    text: 'Ye et al. (2022) — FSRS\nDSR memory model drives 1-click active recall from highlights.',
    kindTag: 'PDF · ye2022stochastic',
    color: '#1d4ed8',
  },
  {
    id: 'cn-3',
    type: 'text',
    x: 375,
    y: 200,
    width: 235,
    height: 104,
    text: 'van de Schoot (2021) — ELAS\nTF-IDF + Linear SVM prioritizes unread abstracts offline on CPU.',
    kindTag: 'PDF · vandeschoot2021',
    color: '#166534',
  },
  {
    id: 'cn-4',
    type: 'text',
    x: 680,
    y: 120,
    width: 230,
    height: 110,
    text: 'Typst Manuscript Draft\nCompile live citations + annotation reports with zero cloud lock-in.',
    kindTag: 'PUBLISH · CSL 1.0.2',
    color: '#a16207',
  },
];

export const SEED_CANVAS_EDGES: CanvasBoardEdge[] = [
  { id: 'ce-1', fromNode: 'cn-1', toNode: 'cn-2', label: 'anchor → card' },
  { id: 'ce-2', fromNode: 'cn-1', toNode: 'cn-3', label: 'corpus → rank' },
  { id: 'ce-3', fromNode: 'cn-2', toNode: 'cn-4', label: 'synthesize' },
  { id: 'ce-4', fromNode: 'cn-3', toNode: 'cn-4', label: 'cite' },
];

export const INITIAL_NOTE_MARKDOWN = `# Local-First Research Synthesis

## Active Recall & Reading Loop
- Convert key PDF highlights from [[ye2022stochastic]] into atomic FSRS cards using retrievability $R(t, S) = (1 + F \\cdot t / S)^C$.
- Pair with [[ahrens2022smart]] literature notes so every excerpt retains its exact anchor ((anchor-hl-1)).
- Prioritized reading queue via [[vandeschoot2021open]] ELAS-Ultra Linear SVM screening.

## Excerpt Clipped from Reader
> Example block: select a passage in the Reader and choose Clip to Note to replace this with a real quotation and its page anchor.
> — [[ye2022stochastic]] · #spaced-repetition #fsrs

## Open Questions for Manuscript
1. Verify multi-column [[liu2025xycutpp]] XY-Cut++ ordering on IEEE two-column PDFs.
2. Export final section directly to Typst using Hayagriva CSL APA 7th edition.
`;
