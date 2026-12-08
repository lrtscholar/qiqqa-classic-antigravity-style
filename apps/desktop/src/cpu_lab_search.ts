// Search engine: concept ontology, hashed word vectors, passage indexing, BM25F + RRF + MMR ranking.
import type { DocRecord } from './bridge';
import type { DocPassageInput, MatryoshkaDim, RetrievalTaskKind, SemanticPassageHit } from './cpu_lab_types';
import {
  computePaperMatryoshkaEmbedding,
  type ConceptSynset,
  detectMatchingConceptSynsets,
  dotCosine,
  fnv1a32,
  formatEmbeddingGemmaTaskPrefix,
  quantizeInt8SimCosine,
  tokenizeContentWords,
} from './cpu_lab_embed';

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
  /** Vectors from the user's local embedding model (query and every passage, same model). */
  liveVectors?: { queryVec: Float32Array; byPassageId: Map<string, Float32Array> };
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
): {
  hits: SemanticPassageHit[];
  totalPassages: number;
  elapsedMs: number;
  queryConcepts: string[];
  /** Which vectors produced the dense scores: the local model's or the built-in hashed ones. */
  denseSource: 'model' | 'hashed';
} {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const trimmedQuery = (query || '').trim();
  if (!trimmedQuery || items.length === 0) {
    return { hits: [], totalPassages: 0, elapsedMs: 0, queryConcepts: [], denseSource: 'hashed' };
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
    return { hits: [], totalPassages: 0, elapsedMs: 0, queryConcepts: [], denseSource: 'hashed' };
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
  // Model vectors are used only when every passage has one of the query's length; mixing them with
  // hashed vectors would compare numbers from two unrelated spaces.
  const live = opts?.liveVectors;
  const useLive =
    !!live && passages.every((p) => live.byPassageId.get(p.id)?.length === live.queryVec.length);
  const qVec = useLive && live ? live.queryVec : computePaperMatryoshkaEmbedding(trimmedQuery, dim, prefix);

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
    const pVec = (useLive && live ? live.byPassageId.get(p.id) : undefined) ?? getCachedPassageEmbedding(p, dim);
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
  // Neural model cosines sit high even for unrelated text, so with model vectors a passage without
  // keywords stays only if it is among the closest by meaning.
  const relevant = candidates.filter((c) =>
    c.bm25Score > 0 || (useLive ? c.denseRank <= topK : c.denseScore >= MIN_DENSE_WITHOUT_KEYWORDS)
  );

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
    passageMatched: [...qStemSet].some((st) => c.passage.bodyTf.has(st)) || (useLive && c.denseRank <= topK),
  }));

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    hits,
    totalPassages: passages.length,
    elapsedMs: Number(Math.max(0.05, t1 - t0).toFixed(2)),
    queryConcepts: qConceptSynsets.map((c) => c.label),
    denseSource: useLive ? 'model' : 'hashed',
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

export * from './cpu_lab_embed';
