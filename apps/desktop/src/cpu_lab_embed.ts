// CPU lab text features: scholarly concept ontology, academic tokenizer/stemmer and hashed Matryoshka word-vector embeddings.

import type { MatryoshkaDim, RetrievalTaskKind } from './cpu_lab_types';

// ============================================================================
// Cross-Disciplinary Scholarly Concept Ontology (56 Concept Clusters)
// ============================================================================

export interface ConceptSynset {
  readonly id: string;
  readonly label: string;
  readonly phrases: readonly string[];
  readonly stems: readonly string[];
}

const SCHOLARLY_CONCEPT_SYNSETS: readonly ConceptSynset[] = [
  {
    id: 'causal_endogeneity',
    label: 'Endogeneity & Instrumental Variables',
    phrases: ['instrumental variable', 'instrumental variables', 'two-stage least squares', 'omitted variable', 'unobserved confounding', 'exclusion restriction', 'reverse causality', 'exogenous variation', 'exogenous shock', 'weak instrument'],
    stems: ['endogen', 'exogen', '2sls', 'confound', 'instrument'],
  },
  {
    id: 'quasi_experimental',
    label: 'Quasi-Experimental Causal Design',
    phrases: ['difference-in-differences', 'diff-in-diff', 'regression discontinuity', 'synthetic control', 'parallel trends', 'natural experiment', 'staggered adoption', 'event study', 'propensity score'],
    stems: ['counterfactu', 'quasiexperiment', 'causal', 'identif'],
  },
  {
    id: 'spaced_memory',
    label: 'Spaced Repetition & Memory Decay',
    phrases: ['spaced repetition', 'memory decay', 'forgetting curve', 'interval scheduling', 'active recall', 'long-term retention', 'desirable difficulty', 'memory stability', 'retrieval practice', 'flashcard scheduling'],
    stems: ['fsrs', 'ebbinghaus', 'retrievabil', 'supermemo', 'flashcard', 'forgetting'],
  },
  {
    id: 'doc_layout_reading',
    label: 'Document Layout & Reading Order',
    phrases: ['layout analysis', 'reading order', 'page segmentation', 'bounding box', 'multi-column', 'xy-cut', 'table extraction', 'pdf parsing', 'optical character recognition', 'document understanding', 'figure extraction'],
    stems: ['layout', 'ocr', 'multicolumn', 'bbox', 'typeset'],
  },
  {
    id: 'dense_matryoshka_ir',
    label: 'Matryoshka Dense & Hybrid Retrieval',
    phrases: ['matryoshka representation', 'semantic search', 'dense retrieval', 'vector embedding', 'reciprocal rank fusion', 'maximal marginal relevance', 'cosine similarity', 'hybrid retrieval', 'lexical matching', 'approximate nearest'],
    stems: ['matryoshka', 'bm25', 'bm25f', 'rrf', 'mmr', 'embed', 'rerank'],
  },
  {
    id: 'rag_citation_grounding',
    label: 'Grounded Generation & Citation Faithfulness',
    phrases: ['retrieval-augmented', 'grounded generation', 'zero-hallucination', 'citation verification', 'fact verification', 'source attribution', 'claim verification', 'textual entailment', 'faithful synthesis'],
    stems: ['hallucin', 'grounding', 'entail', 'provenanc', 'attribut', 'factcheck'],
  },
  {
    id: 'cpu_quant_edge',
    label: 'CPU Quantization & Edge SLM Inference',
    phrases: ['model compression', 'scalar quantization', 'int8 quantization', 'int4 quantization', 'cpu inference', 'knowledge distillation', 'small language model', 'low-rank adaptation', 'edge deployment', 'simd acceleration'],
    stems: ['quantiz', 'gguf', 'onnx', 'llamacpp', 'lora', 'prun', 'distil'],
  },
  {
    id: 'transformer_attention',
    label: 'Transformer Attention & Context Scaling',
    phrases: ['self-attention', 'multi-head attention', 'kv cache', 'context window', 'rotary position', 'flash attention', 'positional encoding', 'autoregressive decoding', 'speculative decoding'],
    stems: ['transform', 'attent', 'tokeniz', 'rope', 'kvcache'],
  },
  {
    id: 'panel_econometrics',
    label: 'Panel Data & Variance Estimation',
    phrases: ['fixed effects', 'random effects', 'panel data', 'clustered standard errors', 'heteroskedasticity', 'selection bias', 'heckman correction', 'generalized method of moments', 'serial correlation'],
    stems: ['heteroskedast', 'econometr', 'panel', 'autokorrel', 'gmm'],
  },
  {
    id: 'bayesian_stats_power',
    label: 'Statistical Power, FDR & Bayesian Inference',
    phrases: ['confidence interval', 'statistical power', 'false discovery rate', 'multiple testing', 'markov chain monte carlo', 'variational inference', 'posterior distribution', 'bayes factor', 'effect size'],
    stems: ['bayesian', 'mcmc', 'pvalu', 'bonferroni', 'posterior', 'bootstrap'],
  },
  {
    id: 'clinical_meta_evidence',
    label: 'Systematic Review & Clinical Meta-Analysis',
    phrases: ['systematic review', 'meta-analysis', 'randomized controlled trial', 'hazard ratio', 'odds ratio', 'publication bias', 'funnel plot', 'inclusion criteria', 'active learning screening'],
    stems: ['prisma', 'cochran', 'rct', 'epidemiolog', 'cohort', 'metaanalysi'],
  },
  {
    id: 'scholarly_sensemaking',
    label: 'Scholarly Sensemaking, Annotation & PKM',
    phrases: ['literature review', 'synthesis matrix', 'citation graph', 'bibliographic coupling', 'co-citation', 'knowledge graph', 'bidirectional link', 'active reading', 'stylus annotation', 'cognitive load'],
    stems: ['zettelkasten', 'bibliometr', 'citekey', 'bibtex', 'sensemak', 'annotat'],
  },
  {
    id: 'local_first_sync',
    label: 'Local-First Storage, CRDTs & Content Hashing',
    phrases: ['local-first', 'conflict-free replicated', 'content-addressed', 'merkle tree', 'append-only log', 'write-ahead logging', 'zero-copy', 'offline-first'],
    stems: ['crdt', 'blake3', 'sqlite', 'fts5', 'localfirst'],
  },
  {
    id: 'ml_generalization_opt',
    label: 'Optimization, Regularization & Distribution Shift',
    phrases: ['out-of-distribution', 'domain adaptation', 'covariate shift', 'cross-validation', 'ablation study', 'gradient descent', 'weight decay', 'label smoothing', 'contrastive learning'],
    stems: ['overfit', 'regulariz', 'ablat', 'contrastiv', 'hyperparamet'],
  },
  {
    id: 'qualitative_discourse',
    label: 'Qualitative Coding & Scientific Discourse',
    phrases: ['grounded theory', 'thematic analysis', 'inter-rater reliability', 'cohen kappa', 'semi-structured interview', 'citation intent', 'rhetorical move', 'epistemic hedging'],
    stems: ['qualitativ', 'ethnograph', 'hedg', 'discours', 'triangul'],
  },
  {
    id: 'security_privacy_repro',
    label: 'Privacy, Differential Privacy & Reproducibility',
    phrases: ['differential privacy', 'federated learning', 'data leakage', 'reproducibility crisis', 'open science', 'replication study', 'pre-registration', 'artifact evaluation'],
    stems: ['reproducib', 'replicab', 'preregist', 'federat', 'anonymiz'],
  },
];

// ============================================================================
// Built-in hashed word vectors (768 numbers, nested so they can be cut to 128/256/512)
// ============================================================================

export const STOPWORDS = new Set<string>([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by', 'can', 'could',
  'did', 'do', 'does', 'doing', 'done', 'for', 'from', 'had', 'has', 'have', 'having',
  'he', 'her', 'here', 'hers', 'him', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it',
  'its', 'just', 'may', 'might', 'more', 'most', 'must', 'my', 'no', 'nor', 'not', 'now',
  'of', 'on', 'once', 'only', 'or', 'other', 'our', 'ours', 'out', 'over', 'own', 'same',
  'she', 'should', 'so', 'some', 'such', 'than', 'that', 'the', 'their', 'theirs', 'them',
  'then', 'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too', 'under',
  'until', 'up', 'very', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while',
  'who', 'whom', 'why', 'will', 'with', 'would', 'you', 'your', 'also', 'via', 'using',
  'used', 'use', 'paper', 'study', 'show', 'shows', 'shown', 'based', 'et', 'al',
]);

export function fnv1a32(str: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function mix32(x: number): number {
  let z = (x + 0x9e3779b9) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  return (z ^ (z >>> 16)) >>> 0;
}

function stemAcademicToken(raw: string): string {
  let w = raw.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 5) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('ves') && w.length > 5) w = `${w.slice(0, -3)}f`;
  else if (w.endsWith('es') && w.length > 5 && !w.endsWith('aes') && !w.endsWith('ees')) w = w.slice(0, -2);
  else if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is') && w.length > 4) w = w.slice(0, -1);

  const suffixes = [
    'ational', 'tional', 'ization', 'isation', 'fulness', 'ousness', 'iveness',
    'ically', 'ement', 'ities', 'bility', 'ation', 'ition', 'alism', 'aliti',
    'iviti', 'enci', 'anci', 'izer', 'iser', 'alli', 'blli', 'ness', 'ment',
    'able', 'ible', 'ance', 'ence', 'ship', 'less', 'ical', 'ings', 'ing', 'edly', 'ed', 'ly',
  ];
  for (const suf of suffixes) {
    if (w.length - suf.length >= 4 && w.endsWith(suf)) {
      w = w.slice(0, -suf.length);
      break;
    }
  }
  return w;
}

export function tokenizeContentWords(text: string): { rawTokens: string[]; stems: string[] } {
  const cleaned = text
    .toLowerCase()
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[^a-z0-9\-\s]/g, ' ');
  const parts = cleaned.split(/\s+/).filter((t) => t.length >= 2);
  const rawTokens: string[] = [];
  const stems: string[] = [];
  for (const p of parts) {
    if (STOPWORDS.has(p)) continue;
    rawTokens.push(p);
    const st = stemAcademicToken(p);
    if (st.length >= 2 && !STOPWORDS.has(st)) {
      stems.push(st);
    }
    if (p.includes('-')) {
      for (const sub of p.split('-')) {
        if (sub.length >= 3 && !STOPWORDS.has(sub)) {
          stems.push(stemAcademicToken(sub));
        }
      }
    }
  }
  return { rawTokens, stems };
}

export function detectMatchingConceptSynsets(text: string, stemsSet?: Set<string>): ConceptSynset[] {
  const lower = text.toLowerCase();
  const stSet = stemsSet ?? new Set(tokenizeContentWords(lower).stems);
  const hits: ConceptSynset[] = [];
  for (const syn of SCHOLARLY_CONCEPT_SYNSETS) {
    let matched = false;
    for (const ph of syn.phrases) {
      if (lower.includes(ph)) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      for (const stemPrefix of syn.stems) {
        for (const tokenStem of stSet) {
          if (tokenStem === stemPrefix || (stemPrefix.length >= 5 && tokenStem.startsWith(stemPrefix))) {
            matched = true;
            break;
          }
        }
        if (matched) break;
      }
    }
    if (matched) hits.push(syn);
  }
  return hits;
}

function priorScholarlyWeight(stem: string): number {
  // Smooth prior IDF-like specificity boost: longer technical stems carry higher discriminative weight
  if (/\d/.test(stem)) return 1.65;
  const len = stem.length;
  if (len >= 9) return 1.55;
  if (len >= 7) return 1.35;
  if (len >= 5) return 1.15;
  return 0.92;
}

function projectSignedFeature(
  buf: Float32Array,
  featureKey: string,
  weight: number,
  startDim: number,
  endDim: number,
  probes: number
): void {
  const span = endDim - startDim;
  if (span <= 0 || weight === 0) return;
  let h = fnv1a32(featureKey);
  for (let p = 0; p < probes; p++) {
    h = mix32(h + p * 0x27d4eb2d);
    const idx = startDim + (h % span);
    const sign = (h & 0x80000000) !== 0 ? -1 : 1;
    buf[idx] += sign * weight;
  }
}

export function formatEmbeddingGemmaTaskPrefix(task: RetrievalTaskKind): string {
  switch (task) {
    case 'search':
      return 'task: search result | query: ';
    case 'qa':
      return 'task: question answering | query: ';
    case 'fact_check':
      return 'task: fact verification | query: ';
    case 'clustering':
      return 'task: clustering | query: ';
  }
}

/**
 * Built-in hashed feature vector (feature hashing, not a trained neural model). Its layout borrows the
 * Matryoshka idea of nesting, so cutting it to 128, 256, 512 or 768 numbers keeps the coarse features first:
 *   [0..128):   Cross-disciplinary semantic concept synsets + highest-IDF root stems
 *   [128..256): Secondary stem projections + domain bigrams + task-steered discourse channels
 *   [256..512): Subword character 3-grams + morphological prefixes/suffixes + phrase shingles
 *   [512..768): Fine-grained lexical, numeric/quantitative & citation/structural probes
 */
export function computePaperMatryoshkaEmbedding(
  text: string,
  dim: 128 | 256 | 512 | 768 = 768,
  taskPrefix?: string
): Float32Array {
  const targetDim: MatryoshkaDim = dim === 128 || dim === 256 || dim === 512 || dim === 768 ? dim : 768;
  const full = new Float32Array(768);

  const fullPrompt = taskPrefix ? `${taskPrefix}${text}` : text;
  const lowerPrompt = fullPrompt.toLowerCase();

  // Extract body vs title/task steering metadata so prefix steering modulates subspaces cleanly
  let coreText = text;
  let titleText = '';
  let steeringMode: 'search' | 'qa' | 'fact_check' | 'clustering' | 'doc' = 'search';

  if (lowerPrompt.includes('task: question answering')) steeringMode = 'qa';
  else if (lowerPrompt.includes('task: fact verification')) steeringMode = 'fact_check';
  else if (lowerPrompt.includes('task: clustering')) steeringMode = 'clustering';
  else if (lowerPrompt.startsWith('title:')) steeringMode = 'doc';

  const titleMatch = /^(?:title:\s*)([^|]+)\|\s*text:\s*([\s\S]*)$/i.exec(fullPrompt);
  if (titleMatch) {
    titleText = titleMatch[1].trim();
    coreText = titleMatch[2].trim();
  } else {
    const queryMatch = /^task:\s*[^|]+\|\s*query:\s*([\s\S]*)$/i.exec(fullPrompt);
    if (queryMatch) {
      coreText = queryMatch[1].trim();
    }
  }

  const { rawTokens, stems } = tokenizeContentWords(`${titleText} ${coreText}`);
  const titleStems = titleText ? tokenizeContentWords(titleText).stems : [];
  const stemSet = new Set<string>(stems);

  // 1. Concept Synset Expansion -> heavy weight in [0..128) & [128..256) for cross-term recall
  const matchedSynsets = detectMatchingConceptSynsets(`${titleText} ${coreText}`, stemSet);
  const conceptBoost = steeringMode === 'clustering' ? 3.2 : 2.65;
  for (const syn of matchedSynsets) {
    projectSignedFeature(full, `concept:${syn.id}`, conceptBoost, 0, 128, 6);
    projectSignedFeature(full, `concept_mid:${syn.id}`, conceptBoost * 0.85, 128, 256, 4);
    projectSignedFeature(full, `concept_fine:${syn.id}`, conceptBoost * 0.5, 256, 512, 3);
  }

  // 2. Sublinear TF * Scholarly IDF Stems -> across all MRL bands
  const tfCounts = new Map<string, number>();
  for (const st of stems) {
    tfCounts.set(st, (tfCounts.get(st) ?? 0) + 1);
  }
  for (const tst of titleStems) {
    tfCounts.set(tst, (tfCounts.get(tst) ?? 0) + 1.6);
  }

  for (const [stem, rawTf] of tfCounts.entries()) {
    const subTf = 1 + Math.log(rawTf);
    const w = subTf * priorScholarlyWeight(stem);
    projectSignedFeature(full, `st0:${stem}`, w * 1.15, 0, 128, 3);
    projectSignedFeature(full, `st1:${stem}`, w * 1.1, 128, 256, 3);
    projectSignedFeature(full, `st2:${stem}`, w * 0.95, 256, 512, 3);
    projectSignedFeature(full, `st3:${stem}`, w * 0.85, 512, 768, 3);
  }

  // 3. Domain Bigrams (ordered stem pairs) -> [128..512) & [512..768)
  const maxBigrams = Math.min(stems.length - 1, 96);
  for (let i = 0; i < maxBigrams; i++) {
    const bg = `${stems[i]}_${stems[i + 1]}`;
    projectSignedFeature(full, `bg0:${bg}`, 0.75, 0, 128, 1);
    projectSignedFeature(full, `bg1:${bg}`, 1.05, 128, 256, 2);
    projectSignedFeature(full, `bg2:${bg}`, 1.15, 256, 512, 2);
    projectSignedFeature(full, `bg3:${bg}`, 1.1, 512, 768, 2);
  }

  // 4. Character 3-grams for subword/morphological resilience -> primarily [256..768), light in [0..256)
  const uniqueRaw = Array.from(new Set(rawTokens)).slice(0, 64);
  for (const tok of uniqueRaw) {
    if (tok.length < 4) continue;
    const padded = `#${tok}#`;
    for (let i = 0; i <= padded.length - 3; i++) {
      const tri = padded.slice(i, i + 3);
      projectSignedFeature(full, `tri_c:${tri}`, 0.16, 0, 256, 1);
      projectSignedFeature(full, `tri_m:${tri}`, 0.38, 256, 512, 2);
      projectSignedFeature(full, `tri_f:${tri}`, 0.45, 512, 768, 2);
    }
  }

  // 5. Hand-written task-steering features (search / Q&A / claim check), keyed off the task prefix
  const hasQuantSignal = /\b\d+(?:\.\d+)?%|\bp\s*[<=>]\s*0\.\d+|\b(?:significant|effect|accuracy|recall|f1|latency|improvement|outperform)/i.test(coreText);
  const hasMechanismSignal = /\b(?:because|mechanism|architecture|algorithm|propose|formulate|derive|estimate|model|framework|theorem)/i.test(coreText);
  if (steeringMode === 'qa' || (steeringMode === 'doc' && hasMechanismSignal)) {
    projectSignedFeature(full, 'steer:explanatory_answer', 0.95, 128, 256, 4);
  }
  if (steeringMode === 'fact_check' || (steeringMode === 'doc' && hasQuantSignal)) {
    projectSignedFeature(full, 'steer:empirical_evidence', 1.05, 128, 256, 4);
    projectSignedFeature(full, 'steer:empirical_fine', 0.85, 512, 768, 4);
  }

  // Slice to requested Matryoshka dimension & L2-normalize
  const sliced = new Float32Array(targetDim);
  let normSq = 0;
  for (let i = 0; i < targetDim; i++) {
    const v = full[i];
    sliced[i] = v;
    normSq += v * v;
  }

  if (normSq > 1e-12) {
    const invNorm = 1 / Math.sqrt(normSq);
    for (let i = 0; i < targetDim; i++) {
      sliced[i] *= invNorm;
    }
  } else if (text.trim().length > 0) {
    const fallbackIdx = fnv1a32(text) % targetDim;
    sliced[fallbackIdx] = 1;
  }

  return sliced;
}

export function dotCosine(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += a[i] * b[i];
  }
  if (!Number.isFinite(sum)) return 0;
  return Math.max(0, Math.min(1, sum));
}

export function quantizeInt8SimCosine(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let maxA = 1e-6;
  let maxB = 1e-6;
  for (let i = 0; i < n; i++) {
    const aa = Math.abs(a[i]);
    const bb = Math.abs(b[i]);
    if (aa > maxA) maxA = aa;
    if (bb > maxB) maxB = bb;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < n; i++) {
    const qa = Math.round((a[i] / maxA) * 127);
    const qb = Math.round((b[i] / maxB) * 127);
    dot += qa * qb;
    normA += qa * qa;
    normB += qb * qb;
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, Math.min(1, dot / Math.sqrt(normA * normB)));
}
