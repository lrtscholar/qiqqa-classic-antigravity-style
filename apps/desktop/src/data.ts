import type { CanvasBoardEdge, CanvasBoardNode, DocRecord, ScreeningDoc, SrsCardItem } from './bridge';

export const SEED_DOCUMENTS: DocRecord[] = [
  {
    id: 'doc-fsrs',
    doc_kind: 'pdf',
    title: 'A Stochastic Shortest Path Algorithm for Optimizing Spaced Repetition Scheduling',
    authors_display: 'Ye, Jarrett; Su, Jingyong; Cao, Yilong',
    year: 2022,
    venue: 'Proceedings of the 28th ACM SIGKDD Conference on Knowledge Discovery and Data Mining',
    reading_stage: 'Read',
    rating: 5,
    is_favourite: true,
    page_or_spine_cnt: 11,
    citekey: 'ye2022stochastic',
    doi: '10.1145/3534678.3539081',
    tags: ['spaced-repetition', 'fsrs', 'active-recall', 'memory-stability', 'retrievability', 'markov-decision'],
    // Sample records: the app has not analysed these, so their topic words are ordinary tags, not automatic tags.
    auto_tags: [],
    abstract_text:
      'Treats spaced-repetition scheduling as a stochastic shortest-path problem over a model of each learner’s memory, to cut the cost of reaching a memory target. (Summary written for this sample library, not the published abstract.)',
    excerpt_html: `
      <p>Sample note: a spaced-repetition scheduler decides when to show a card again. Later FSRS versions model forgetting with a power-law curve (<span class="smart-jump-ref" data-portal="p-eq1">sample formula</span>); this is background, not the paper’s own equation.</p>
      <p><span class="hl-span" data-hl="hl-1">Sample note: the paper treats review scheduling as a stochastic shortest-path problem over a memory model of difficulty, stability and retrievability.</span> Check the published paper for its data and results (<span class="smart-jump-ref" data-portal="p-fig2">Figure 2</span> in this sample PDF is a placeholder).</p>
      <p>Sample note: in Folio Studio, highlights can become cloze or image-occlusion cards that keep a link to the PDF page (see also <span class="smart-jump-ref" data-portal="p-ref4">Wozniak &amp; Gorzelanczyk, 1994</span>).</p>
    `,
    portals: [
      {
        id: 'p-eq1',
        label: 'Sample formula — power-law forgetting curve (from later FSRS versions)',
        target: 'Sample PDF page 4',
        caption: 'Sample note, not taken from this paper: the forgetting curve used by later FSRS versions, shown to try formula portals.',
        formula: 'R(t, S) = (1 + F · t / S)^C,   where F = 19/81, C = −0.5',
      },
      {
        id: 'p-fig2',
        label: 'Sample figure portal',
        target: 'Sample PDF page 7',
        caption: 'Placeholder figure in the sample PDF. See the published paper for its actual results.',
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
    tags: ['systematic-review', 'active-learning', 'screening', 'tf-idf', 'linear-svm', 'double-balance'],
    // Sample records: the app has not analysed these, so their topic words are ordinary tags, not automatic tags.
    auto_tags: [],
    abstract_text:
      'Presents ASReview, open-source software that uses active learning to show reviewers the records most likely to be relevant first during title and abstract screening. (Summary written for this sample library, not the published abstract.)',
    excerpt_html: `
      <p>Sample note: ASReview ranks unscreened records with active learning, so reviewers see likely-relevant abstracts first. Simple models such as TF-IDF features with a linear classifier (<span class="smart-jump-ref" data-portal="p-elas">Table 1</span> in this sample PDF) run quickly on a desktop CPU.</p>
      <p><span class="hl-span" data-hl="hl-2">Sample note: balancing the training data matters because relevant records are usually a small share of the pool.</span></p>
    `,
    portals: [
      {
        id: 'p-elas',
        label: 'Sample table portal',
        target: 'Sample PDF page 5',
        caption: 'Placeholder table in the sample PDF. See the published paper for the models it actually compares.',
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
    tags: ['zettelkasten', 'writing', 'notes', 'slip-box', 'backlinks', 'literature-notes'],
    // Sample records: the app has not analysed these, so their topic words are ordinary tags, not automatic tags.
    auto_tags: [],
    abstract_text:
      'A guide to the slip-box (Zettelkasten) note-taking method of Niklas Luhmann, applied to reading and writing. (Summary written for this sample library, not the published abstract.)',
    excerpt_html: `
      <p><strong>EPUB CFI Anchor:</strong> <code>epubcfi(/6/14[ch04]!/4/2/8,/1:0,/1:142)</code></p>
      <p><span class="hl-span" data-hl="hl-3">Sample note (not a quote from the book): keep each literature note linked to its source and page so you can check it while drafting.</span></p>
      <p>Sample note: highlights in reflowable EPUB chapters are stored as an EPUB CFI plus a text quote, so they survive font-size changes (<span class="smart-jump-ref" data-portal="p-cfi">how anchors work</span>).</p>
    `,
    portals: [
      {
        id: 'p-cfi',
        label: 'Sample note: how EPUB highlights are anchored',
        target: 'Spine Item 4 · Chapter 4',
        caption: 'Folio Studio help, not text from the book: each EPUB highlight stores a CFI path plus the quoted text with some words before and after, so it can be found again after the text reflows.',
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
    tags: ['pdf-layout', 'reading-order', 'xy-cut', 'multi-column', 'bounding-box'],
    // Sample records: the app has not analysed these, so their topic words are ordinary tags, not automatic tags.
    auto_tags: [],
    abstract_text:
      'Recovers the reading order of multi-column pages by masking blocks that span columns before recursive XY-Cut splitting, and introduces a benchmark. (Summary written for this sample library, not the published abstract.)',
    excerpt_html: `
      <p>Classic recursive XY-Cut struggles when full-width banners, footnotes, or floating two-column figures bridge column gutters. <span class="hl-span" data-hl="hl-4">Masking wide spanning blocks before recursive X/Y slicing keeps the reading order of multi-column pages deterministic.</span> (Sample excerpt written for this demo library, not quoted from the paper.)</p>
    `,
    portals: [],
  },
  {
    id: 'doc-citnet',
    doc_kind: 'vanilla',
    title: 'Local Citation Network',
    authors_display: 'Wölfle, Tim',
    year: 2019,
    venue: 'Web application, localcitationnetwork.github.io',
    reading_stage: 'Unread',
    rating: 4,
    is_favourite: false,
    page_or_spine_cnt: 0,
    citekey: 'woelfle2019local',
    doi: null,
    tags: ['citations', 'bibliometrics', 'openalex', 'citation-network', 'seed-papers', 'open-metadata'],
    // Sample records: the app has not analysed these, so their topic words are ordinary tags, not automatic tags.
    auto_tags: [],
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
    title: 'The Visual Display of Quantitative Information',
    authors_display: 'Tufte, Edward R.',
    year: 2001,
    venue: 'Graphics Press (2nd ed.)',
    reading_stage: 'Cited',
    rating: 5,
    is_favourite: true,
    page_or_spine_cnt: 197,
    citekey: 'tufte2001visual',
    doi: null,
    tags: ['visualization', 'hardcopy', 'chartjunk', 'data-ink-ratio'],
    // Sample records: the app has not analysed these, so their topic words are ordinary tags, not automatic tags.
    auto_tags: [],
    abstract_text:
      'Sample reference with no attached file (a printed book on your shelf). You can cite it, take notes and make cards without a PDF.',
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
    source_label: 'Sample card · ye2022stochastic',
    front: 'Sample card: name the three variables of the DSR memory model (click the hidden badges to reveal):',
    back: 'Difficulty (D ∈ [1,10]), Stability (S = interval in days for R to fall from 100% to 90%), and Retrievability (R = probability of recall).',
    stability: 4.8,
    difficulty: 4.9,
    reps: 2,
    occlusion_labels: ['Difficulty (D)', 'Stability (S)', 'Retrievability (R)'],
  },
  {
    id: 'card-2',
    card_kind: 'cloze',
    source_label: 'Sample card · vandeschoot2021open',
    front: 'Sample card: what does ASReview use active learning for?',
    back: 'To rank unscreened records so that likely-relevant ones are shown to the reviewer first.',
    stability: 2.3,
    difficulty: 5.2,
    reps: 1,
  },
  {
    id: 'card-3',
    card_kind: 'basic',
    source_label: 'Sample card · Folio Studio help',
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
    abstract_text: 'Fictional practice abstract: compares stopping rules for active-learning screening in a made-up review.',
    score: 0.94,
    decision: 0,
  },
  {
    id: 'scr-2',
    title: 'SimHash Band Indexing for Sub-Millisecond Near-Duplicate Academic Paper Deduplication',
    authors: 'Fictional sample record',
    year: 2023,
    venue: 'Sample screening record',
    abstract_text: 'Fictional practice abstract: describes a near-duplicate index for a document database.',
    score: 0.87,
    decision: 0,
  },
  {
    id: 'scr-3',
    title: 'Deterministic Hybrid BM25F and Static Token Embeddings for Offline Scholarly Search',
    authors: 'Fictional sample record',
    year: 2025,
    venue: 'Sample screening record',
    abstract_text: 'Fictional practice abstract: compares keyword and word-vector search on technical queries.',
    score: 0.81,
    decision: 0,
  },
  {
    id: 'scr-4',
    title: 'Comparative Lithology of Devonian Carbonate Reefs in the Canning Basin',
    authors: 'Fictional sample record',
    year: 2019,
    venue: 'Sample screening record',
    abstract_text: 'Fictional practice abstract: a geology study, included as an obviously irrelevant record.',
    score: 0.14,
    decision: 0,
  },
  {
    id: 'scr-5',
    title: 'Optimizing Spaced Repetition Flashcard Creation from PDF Margin Annotations',
    authors: 'Fictional sample record',
    year: 2024,
    venue: 'Sample screening record',
    abstract_text: 'Fictional practice abstract: links reading notes to flashcard scheduling.',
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
    text: 'Sample card · van de Schoot et al. (2021)\nASReview ranks unread abstracts with active learning (by default TF-IDF features and a naive Bayes classifier).',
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

/** Sample manuscript text shown before the user writes; Home does not count its words. */
export const INITIAL_MANUSCRIPT_BODY =
  '= Introduction\n\nModern academic libraries routinely exceed 10,000 PDFs and EPUBs. Combining deterministic BM25F retrieval with FSRS spaced repetition and active-learning abstract screening enables a single subscription-free desktop studio.\n\n= Bidirectional Anchoring\n\nFollowing Zettelkasten principles, every PDF region and EPUB CFI links directly to flashcards, notes, vector ink strokes, and local citation graphs.';

export const INITIAL_NOTE_MARKDOWN = `# Local-First Research Synthesis

## Active Recall & Reading Loop
- Convert key PDF highlights from [[ye2022stochastic]] into atomic FSRS cards using retrievability $R(t, S) = (1 + F \\cdot t / S)^C$.
- Pair with [[ahrens2022smart]] literature notes so every excerpt retains its exact anchor ((anchor-hl-1)).
- Prioritized reading queue via [[vandeschoot2021open]] active-learning screening (sample note).

## Excerpt Clipped from Reader
> Example block: select a passage in the Reader and choose Clip to Note to replace this with a real quotation and its page anchor.
> — [[ye2022stochastic]] · #spaced-repetition #fsrs

## Open Questions for Manuscript
1. Verify multi-column [[liu2025xycutpp]] XY-Cut++ ordering on IEEE two-column PDFs.
2. Export final section directly to Typst using Hayagriva CSL APA 7th edition.
`;
