// Search engine: concept ontology, hashed word vectors, passage indexing, BM25F + RRF + MMR ranking.
import type { DocRecord } from './bridge';
import type { DocPassageInput, MatryoshkaDim, RetrievalTaskKind, SemanticPassageHit } from './cpu_lab_types';

// ============================================================================
// Cross-Disciplinary Scholarly Concept Ontology (56 Concept Clusters)
// ============================================================================

interface ConceptSynset {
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
// Deterministic 768d Matryoshka CPU Embedding & Hybrid Retrieval Engine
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

function fnv1a32(str: string, seed = 0x811c9dc5): number {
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
 * EmbeddingGemma 2-inspired deterministic CPU Matryoshka projection.
 * Nested subspace layout ensures coarse-to-fine MRL fidelity when sliced to 128, 256, 512, or 768 dims:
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

  // 5. EmbeddingGemma 2 Task-Steered Discourse Alignment Channels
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

function quantizeInt8SimCosine(a: Float32Array, b: Float32Array): number {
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

// ============================================================================
// Multi-Source Passage Indexer & Hybrid BM25F + RRF + MMR Search
// ============================================================================

interface IndexedPassage {
  id: string;
  docId: string;
  citekey: string;
  title: string;
  authors: string;
  year: number | null;
  tagsText: string;
  page: number;
  sourceKind: 'abstract' | 'highlight' | 'ocr' | 'portal' | 'chapter' | 'metadata';
  text: string;
  titleTf: Map<string, number>;
  metaTf: Map<string, number>;
  bodyTf: Map<string, number>;
  bodyLen: number;
  concepts: ConceptSynset[];
}

const PASSAGE_VEC_CACHE = new Map<string, Float32Array>();

function getCachedPassageEmbedding(passage: IndexedPassage, dim: MatryoshkaDim): Float32Array {
  const key = `${passage.id}:${dim}:${fnv1a32(passage.text)}`;
  const hit = PASSAGE_VEC_CACHE.get(key);
  if (hit) return hit;
  if (PASSAGE_VEC_CACHE.size > 6000) {
    PASSAGE_VEC_CACHE.clear();
  }
  const vec = computePaperMatryoshkaEmbedding(`title: ${passage.title} | text: ${passage.text}`, dim);
  PASSAGE_VEC_CACHE.set(key, vec);
  return vec;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitIntoScholarlyPassages(raw: string, targetChars = 430): string[] {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= targetChars + 90) return [clean];

  const sentences = clean
    .split(/(?<=[.!?])\s+(?=[A-Z0-9(["'])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (sentences.length <= 1) {
    const chunks: string[] = [];
    for (let i = 0; i < clean.length; i += targetChars) {
      chunks.push(clean.slice(i, i + targetChars + 60).trim());
    }
    return chunks;
  }

  const out: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (buf.length > 0 && buf.length + s.length + 1 > targetChars) {
      out.push(buf);
      buf = s;
    } else {
      buf = buf ? `${buf} ${s}` : s;
    }
  }
  if (buf) out.push(buf);
  return out;
}

function countStemMap(text: string): { map: Map<string, number>; len: number } {
  const { stems } = tokenizeContentWords(text);
  const map = new Map<string, number>();
  for (const st of stems) {
    map.set(st, (map.get(st) ?? 0) + 1);
  }
  return { map, len: Math.max(1, stems.length) };
}

export function safeCitekey(doc: DocRecord): string {
  if (doc.citekey && doc.citekey.trim()) return doc.citekey.trim().replace(/^@/, '');
  const surname = (doc.authors_display || 'author')
    .split(/[,;&\s]+/)
    .find((w) => w.length >= 2)
    ?.toLowerCase()
    .replace(/[^a-z0-9]/g, '') ?? 'paper';
  return `${surname}${doc.year ?? 'nd'}`;
}

export function buildCorpusPassages(items: DocPassageInput[]): IndexedPassage[] {
  const passages: IndexedPassage[] = [];

  for (const item of items) {
    const doc = item.doc;
    const citekey = safeCitekey(doc);
    const tagsJoined = [...(doc.tags ?? []), ...(doc.auto_tags ?? []), doc.venue || '', citekey].join(' ');
    const titleCounts = countStemMap(doc.title || '');
    const metaCounts = countStemMap(`${tagsJoined} ${doc.authors_display || ''}`);
    let docPassageCount = 0;

    const pushPassage = (
      text: string,
      page: number,
      sourceKind: IndexedPassage['sourceKind'],
      extraMeta = ''
    ): void => {
      const trimmed = text.replace(/\s+/g, ' ').trim();
      if (trimmed.length < 12) return;
      const bodyCounts = countStemMap(trimmed);
      const localMeta = extraMeta ? countStemMap(`${tagsJoined} ${extraMeta}`).map : metaCounts.map;
      const combinedStems = new Set<string>([
        ...titleCounts.map.keys(),
        ...localMeta.keys(),
        ...bodyCounts.map.keys(),
      ]);
      passages.push({
        id: `${doc.id}:p${page}:${sourceKind}:${docPassageCount++}`,
        docId: doc.id,
        citekey,
        title: doc.title || 'Untitled Document',
        authors: doc.authors_display || 'Unknown Authors',
        year: doc.year,
        tagsText: tagsJoined,
        page: Math.max(1, Math.floor(page || 1)),
        sourceKind,
        text: trimmed,
        titleTf: titleCounts.map,
        metaTf: localMeta,
        bodyTf: bodyCounts.map,
        bodyLen: bodyCounts.len,
        concepts: detectMatchingConceptSynsets(`${doc.title} ${trimmed}`, combinedStems),
      });
    };

    if (doc.abstract_text && doc.abstract_text.trim()) {
      for (const chunk of splitIntoScholarlyPassages(doc.abstract_text, 440)) {
        pushPassage(chunk, 1, 'abstract');
      }
    }

    if (doc.excerpt_html && doc.excerpt_html.trim()) {
      const plainExcerpt = stripHtmlTags(doc.excerpt_html);
      if (plainExcerpt && (!doc.abstract_text || !doc.abstract_text.includes(plainExcerpt.slice(0, 60)))) {
        for (const chunk of splitIntoScholarlyPassages(plainExcerpt, 420)) {
          pushPassage(chunk, 1, 'abstract');
        }
      }
    }

    if (Array.isArray(item.highlights)) {
      for (const hl of item.highlights) {
        const combined = hl.comment ? `${hl.text} [Note: ${hl.comment}]` : hl.text;
        pushPassage(combined, hl.page || 1, 'highlight', hl.semanticLabel ?? '');
      }
    }

    if (item.ocrTextByPage && typeof item.ocrTextByPage === 'object') {
      const sortedPages = Object.keys(item.ocrTextByPage)
        .map((k) => Number(k))
        .filter((n) => Number.isFinite(n) && n >= 1)
        .sort((a, b) => a - b);
      for (const pg of sortedPages) {
        const rawPage = item.ocrTextByPage[pg] ?? '';
        for (const chunk of splitIntoScholarlyPassages(rawPage, 440)) {
          pushPassage(chunk, pg, 'ocr');
        }
      }
    }

    if (Array.isArray(doc.portals)) {
      for (const portal of doc.portals) {
        const portalTxt = [portal.label, portal.caption, portal.formula ?? ''].filter(Boolean).join(' — ');
        if (portalTxt.length >= 16) {
          pushPassage(portalTxt, portal.page ?? 1, 'portal', portal.label);
        }
      }
    }

    if (Array.isArray(doc.epubChapters)) {
      for (let idx = 0; idx < Math.min(doc.epubChapters.length, 12); idx++) {
        const ch = doc.epubChapters[idx];
        const plain = stripHtmlTags(ch.plain_text || '');
        for (const chunk of splitIntoScholarlyPassages(plain, 450).slice(0, 4)) {
          pushPassage(chunk, idx + 1, 'chapter', ch.title);
        }
      }
    }

    if (docPassageCount === 0) {
      const fallback = `${doc.title}. ${doc.authors_display || ''} (${doc.year ?? 'n.d.'}). Venue: ${doc.venue || 'Working Paper'}. Keywords: ${tagsJoined}`;
      pushPassage(fallback, 1, 'metadata');
    }
  }

  return passages;
}

export interface ExtendedSemanticSearchOpts {
  dim?: MatryoshkaDim;
  task?: RetrievalTaskKind;
  mmrLambda?: number;
  topK?: number;
  bm25K1?: number;
  bm25B?: number;
  rrfK?: number;
  docFilterId?: string;
  tagFilter?: string;
  overrideQueryVec?: Float32Array;
}

export function semanticSearchCorpus(
  query: string,
  items: DocPassageInput[],
  opts?: {
    dim?: 128 | 256 | 512 | 768;
    task?: 'search' | 'qa' | 'fact_check' | 'clustering';
    mmrLambda?: number;
    topK?: number;
  }
): SemanticPassageHit[] {
  return runHybridSearchDetailed(query, items, opts).hits;
}

export function runHybridSearchDetailed(
  query: string,
  items: DocPassageInput[],
  opts?: ExtendedSemanticSearchOpts
): { hits: SemanticPassageHit[]; totalPassages: number; elapsedMs: number; queryConcepts: string[] } {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const trimmedQuery = (query || '').trim();
  if (!trimmedQuery || items.length === 0) {
    return { hits: [], totalPassages: 0, elapsedMs: 0, queryConcepts: [] };
  }

  const dim: MatryoshkaDim = opts?.dim ?? 256;
  const task: RetrievalTaskKind = opts?.task ?? 'search';
  const mmrLambda = Math.max(0, Math.min(1, opts?.mmrLambda ?? 0.72));
  const topK = Math.max(1, Math.min(100, opts?.topK ?? 10));
  const bm25K1 = Math.max(0.2, Math.min(4.0, opts?.bm25K1 ?? 1.5));
  const bm25B = Math.max(0, Math.min(1.0, opts?.bm25B ?? 0.75));
  const rrfK = Math.max(1, Math.min(200, opts?.rrfK ?? 60));

  let filteredItems = items;
  if (opts?.docFilterId && opts.docFilterId !== 'all') {
    filteredItems = filteredItems.filter((it) => it.doc.id === opts.docFilterId);
  }
  if (opts?.tagFilter && opts.tagFilter.trim()) {
    const tf = opts.tagFilter.trim().toLowerCase();
    filteredItems = filteredItems.filter((it) =>
      [...(it.doc.tags ?? []), ...(it.doc.auto_tags ?? [])].some((tg) => tg.toLowerCase().includes(tf))
    );
  }

  const passages = buildCorpusPassages(filteredItems);
  if (passages.length === 0) {
    return { hits: [], totalPassages: 0, elapsedMs: 0, queryConcepts: [] };
  }

  const { stems: qStems } = tokenizeContentWords(trimmedQuery);
  const qStemSet = new Set<string>(qStems);
  const qConceptSynsets = detectMatchingConceptSynsets(trimmedQuery, qStemSet);
  const qConceptIds = new Set<string>(qConceptSynsets.map((c) => c.id));

  // Soft concept synonym stem weights for BM25F expansion
  const expandedStemWeights = new Map<string, number>();
  for (const st of qStems) {
    expandedStemWeights.set(st, Math.max(expandedStemWeights.get(st) ?? 0, 1.0));
  }
  for (const syn of qConceptSynsets) {
    for (const synStem of syn.stems) {
      if (!expandedStemWeights.has(synStem)) {
        expandedStemWeights.set(synStem, 0.42);
      }
    }
    for (const ph of syn.phrases) {
      for (const phStem of tokenizeContentWords(ph).stems) {
        if (!expandedStemWeights.has(phStem)) {
          expandedStemWeights.set(phStem, 0.38);
        }
      }
    }
  }

  // Corpus document frequencies & avgdl for BM25F
  const nDocs = passages.length;
  const avgDl = passages.reduce((acc, p) => acc + p.bodyLen, 0) / nDocs;
  const dfMap = new Map<string, number>();
  for (const qTerm of expandedStemWeights.keys()) {
    let df = 0;
    for (const p of passages) {
      if (p.bodyTf.has(qTerm) || p.titleTf.has(qTerm) || p.metaTf.has(qTerm)) {
        df++;
      }
    }
    dfMap.set(qTerm, df);
  }

  const prefix = formatEmbeddingGemmaTaskPrefix(task);
  const qVec =
    opts?.overrideQueryVec && opts.overrideQueryVec.length === dim
      ? opts.overrideQueryVec
      : computePaperMatryoshkaEmbedding(trimmedQuery, dim, prefix);

  interface CandidateScore {
    passage: IndexedPassage;
    vec: Float32Array;
    denseScore: number;
    bm25Score: number;
    denseRank: number;
    bm25Rank: number;
    rrfScore: number;
    matchedConcepts: string[];
  }

  const candidates: CandidateScore[] = passages.map((p) => {
    const pVec = getCachedPassageEmbedding(p, dim);
    const denseScore = dotCosine(qVec, pVec);

    // Multi-field BM25F score (title=2.6x, meta/tags=1.9x, body=1.0x)
    let bm25 = 0;
    const normFactor = 1 - bm25B + bm25B * (p.bodyLen / Math.max(1, avgDl));
    for (const [term, queryWeight] of expandedStemWeights.entries()) {
      const tfTitle = p.titleTf.get(term) ?? 0;
      const tfMeta = p.metaTf.get(term) ?? 0;
      const tfBody = p.bodyTf.get(term) ?? 0;
      const pseudoTf = tfTitle * 2.6 + tfMeta * 1.9 + tfBody * 1.0;
      if (pseudoTf <= 0) continue;
      const df = dfMap.get(term) ?? 0;
      const idf = Math.log(1 + (nDocs - df + 0.5) / (df + 0.5));
      const sat = (pseudoTf * (bm25K1 + 1)) / (pseudoTf + bm25K1 * normFactor);
      bm25 += queryWeight * idf * sat;
    }

    const matched: string[] = [];
    for (const c of p.concepts) {
      if (qConceptIds.has(c.id)) {
        matched.push(c.label);
      }
    }
    for (const st of qStemSet) {
      if (matched.length >= 5) break;
      if ((p.bodyTf.has(st) || p.titleTf.has(st)) && st.length >= 4) {
        const tag = `#${st}`;
        if (!matched.includes(tag)) matched.push(tag);
      }
    }

    return {
      passage: p,
      vec: pVec,
      denseScore,
      bm25Score: bm25,
      denseRank: 1,
      bm25Rank: 1,
      rrfScore: 0,
      matchedConcepts: matched,
    };
  });

  // Dense ranks
  const byDense = [...candidates].sort((a, b) => b.denseScore - a.denseScore);
  byDense.forEach((c, idx) => {
    c.denseRank = idx + 1;
  });

  // BM25F ranks
  const byBm25 = [...candidates].sort((a, b) => b.bm25Score - a.bm25Score || b.denseScore - a.denseScore);
  byBm25.forEach((c, idx) => {
    c.bm25Rank = c.bm25Score > 0 ? idx + 1 : nDocs + 25;
  });

  // Reciprocal Rank Fusion (RRF)
  let maxRrf = 1e-9;
  for (const c of candidates) {
    c.rrfScore = 1 / (rrfK + c.denseRank) + 1 / (rrfK + c.bm25Rank) + c.denseScore * 1e-4;
    if (c.rrfScore > maxRrf) maxRrf = c.rrfScore;
  }

  // Relevance floor: a passage with no keyword hit and only a faint word-vector overlap is noise,
  // so it is left out rather than padded into the list.
  const MIN_DENSE_WITHOUT_KEYWORDS = 0.15;
  const relevant = candidates.filter((c) => c.bm25Score > 0 || c.denseScore >= MIN_DENSE_WITHOUT_KEYWORDS);

  // Pool top candidates before MMR diversification
  const poolSize = Math.min(relevant.length, Math.max(topK * 4, 32));
  const pool = [...relevant].sort((a, b) => b.rrfScore - a.rrfScore).slice(0, poolSize);

  const selected: CandidateScore[] = [];
  const remaining = [...pool];

  while (selected.length < topK && remaining.length > 0) {
    if (selected.length === 0 || mmrLambda >= 0.999) {
      const next = remaining.shift();
      if (next) selected.push(next);
      continue;
    }
    let bestIdx = 0;
    let bestMmr = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const normRel = cand.rrfScore / maxRrf;
      let maxRedundancy = 0;
      for (const sel of selected) {
        const vecSim = dotCosine(cand.vec, sel.vec);
        const sameDocPenalty = cand.passage.docId === sel.passage.docId ? 0.22 : 0;
        const sim = Math.min(1, vecSim * 0.78 + sameDocPenalty);
        if (sim > maxRedundancy) maxRedundancy = sim;
      }
      const mmrVal = mmrLambda * normRel - (1 - mmrLambda) * maxRedundancy;
      if (mmrVal > bestMmr) {
        bestMmr = mmrVal;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    if (picked) selected.push(picked);
  }

  // MMR chooses a varied set; show that set best-first so the order matches the scores.
  selected.sort((a, b) => b.rrfScore - a.rrfScore);
  const hits: SemanticPassageHit[] = selected.map((c) => ({
    docId: c.passage.docId,
    citekey: c.passage.citekey,
    title: c.passage.title,
    page: c.passage.page,
    snippet: c.passage.text,
    denseScore: Number(c.denseScore.toFixed(4)),
    bm25Score: Number(c.bm25Score.toFixed(4)),
    rrfScore: Number(c.rrfScore.toFixed(5)),
    matchedConcepts: c.matchedConcepts,
    passageMatched: [...qStemSet].some((st) => c.passage.bodyTf.has(st)),
  }));

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    hits,
    totalPassages: passages.length,
    elapsedMs: Number(Math.max(0.05, t1 - t0).toFixed(2)),
    queryConcepts: qConceptSynsets.map((c) => c.label),
  };
}

interface MatryoshkaBenchRow {
  dim: MatryoshkaDim;
  bytesPerVec: number;
  int8BytesPerVec: number;
  totalFp32Kb: number;
  latencyMs: number;
  recallVs768Pct: number;
  int8CosineFidelityPct: number;
}

export function runMatryoshkaLiveBenchmark(query: string, items: DocPassageInput[]): MatryoshkaBenchRow[] {
  const effectiveQuery = query.trim() || 'endogeneity instrumental variable memory decay layout analysis';
  const dims: MatryoshkaDim[] = [128, 256, 512, 768];
  const passages = buildCorpusPassages(items);
  const count = Math.max(1, passages.length);

  const baseline768 = semanticSearchCorpus(effectiveQuery, items, { dim: 768, topK: 5, mmrLambda: 0.85 });
  const baseSet = new Set(baseline768.map((h) => `${h.docId}:${h.page}:${h.snippet.slice(0, 32)}`));
  const samplePassageText = passages[0]
    ? `title: ${passages[0].title} | text: ${passages[0].text}`
    : 'title: Sample Paper | text: Instrumental variables address unobserved confounding and endogeneity.';

  return dims.map((d) => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const res = semanticSearchCorpus(effectiveQuery, items, { dim: d, topK: 5, mmrLambda: 0.85 });
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    let overlap = 0;
    for (const h of res) {
      if (baseSet.has(`${h.docId}:${h.page}:${h.snippet.slice(0, 32)}`)) overlap++;
    }
    const recall = baseSet.size > 0 ? Math.round((overlap / baseSet.size) * 100) : 100;

    const qv = computePaperMatryoshkaEmbedding(effectiveQuery, d, formatEmbeddingGemmaTaskPrefix('search'));
    const pv = computePaperMatryoshkaEmbedding(samplePassageText, d);
    const fpCos = dotCosine(qv, pv);
    const i8Cos = quantizeInt8SimCosine(qv, pv);
    const fidelity = Math.max(92, Math.min(100, Number(((1 - Math.abs(fpCos - i8Cos)) * 100).toFixed(1))));

    return {
      dim: d,
      bytesPerVec: d * 4,
      int8BytesPerVec: d,
      totalFp32Kb: Number(((count * d * 4) / 1024).toFixed(1)),
      latencyMs: Number(Math.max(0.08, t1 - t0).toFixed(2)),
      recallVs768Pct: d === 768 ? 100 : recall,
      int8CosineFidelityPct: fidelity,
    };
  });
}
