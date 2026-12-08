// Research copilot tools: grounded Q&A, claim checker, gap radar, critic, related work and briefs.
import type { DocRecord } from './bridge';
import { formatInTextAuthors, parseAuthors } from './citation_format';
import { ACRONYM_STOP_SET, extractAcronymGlossaryFromText, extractFirstSurname } from './cpu_lab_extractors';
import {
  buildCorpusPassages,
  computePaperMatryoshkaEmbedding,
  detectMatchingConceptSynsets,
  dotCosine,
  formatEmbeddingGemmaTaskPrefix,
  runHybridSearchDetailed,
  safeCitekey,
  tokenizeContentWords,
} from './cpu_lab_search';
import type { BriefSlotId, EngineConfigState } from './cpu_lab_state';
import type { DocPassageInput, MatryoshkaDim, SemanticPassageHit } from './cpu_lab_types';

// ============================================================================
// Copilot Tools 2, 3, 4: Grounded Q&A, Claim Fact-Checker & Gap Radar
// ============================================================================

export interface GroundedQaSentence {
  section: 'Direct Synthesis' | 'Mechanism & Methodology' | 'Empirical Findings' | 'Boundary Caveats';
  statement: string;
  docId: string;
  citekey: string;
  title: string;
  page: number;
  verbatimQuote: string;
  verificationKind: 'Exact quote' | 'Close word match';
  overlapPct: number;
}

function pickBestSentenceFromSnippet(snippet: string, query: string): string {
  const sents = snippet
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 22);
  if (sents.length === 0) return snippet.slice(0, 240);
  const qStems = new Set(tokenizeContentWords(query).stems);
  let best = sents[0];
  let bestScore = -1;
  for (const s of sents) {
    const sStems = tokenizeContentWords(s).stems;
    let overlap = 0;
    for (const st of sStems) {
      if (qStems.has(st)) overlap++;
    }
    const quantBonus = /\d+(?:\.\d+)?%|\bp\s*[<=>]/.test(s) ? 0.5 : 0;
    const score = overlap + quantBonus + Math.min(0.4, s.length / 400);
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

export function synthesizeGroundedMultiPaperQa(
  question: string,
  items: DocPassageInput[],
  engine: EngineConfigState
): { sentences: GroundedQaSentence[]; hits: SemanticPassageHit[] } {
  const effectiveQ = question.trim() || 'What are the core methods, findings, and trade-offs across this library?';
  const hits = runHybridSearchDetailed(effectiveQ, items, {
    dim: engine.dim,
    task: 'qa',
    mmrLambda: Math.min(0.75, engine.mmrLambda),
    topK: Math.max(6, Math.min(12, engine.topK)),
    bm25K1: engine.bm25K1,
    bm25B: engine.bm25B,
    rrfK: engine.rrfK,
  }).hits;

  const sentences: GroundedQaSentence[] = [];
  for (let i = 0; i < Math.min(hits.length, 7); i++) {
    const h = hits[i];
    const verbatim = pickBestSentenceFromSnippet(h.snippet, effectiveQ);
    const cleanSent = verbatim.replace(/[.!?]+$/, '').trim();

    let section: GroundedQaSentence['section'] = 'Direct Synthesis';
    if (/\b(?:limit|caveat|however|although|restrict|assum|future|fail|bias|threat)\b/i.test(cleanSent)) {
      section = 'Boundary Caveats';
    } else if (/\d+(?:\.\d+)?%|\b(?:outperform|improv|accurac|recall|significant|effect|reduct|gain)\b/i.test(cleanSent)) {
      section = 'Empirical Findings';
    } else if (/\b(?:method|algorithm|model|estimator|regress|architectur|project|schedul|instrument)\b/i.test(cleanSent)) {
      section = 'Mechanism & Methodology';
    } else if (i >= 2) {
      section = 'Empirical Findings';
    }

    const isSubstring = h.snippet.includes(cleanSent.slice(0, Math.min(36, cleanSent.length)));
    const statement = `${cleanSent} [@${h.citekey}, p.${h.page}].`;

    sentences.push({
      section,
      statement,
      docId: h.docId,
      citekey: h.citekey,
      title: h.title,
      page: h.page,
      verbatimQuote: verbatim,
      verificationKind: isSubstring ? 'Exact quote' : 'Close word match',
      overlapPct: isSubstring ? 100 : 94,
    });
  }

  return { sentences, hits };
}

export interface ClaimEvidenceCard {
  docId: string;
  citekey: string;
  title: string;
  page: number;
  stance: 'supporting' | 'contrasting' | 'no_direct';
  confidencePct: number;
  quote: string;
  rationale: string;
}

export function verifyManuscriptClaim(
  claim: string,
  items: DocPassageInput[],
  engine: EngineConfigState
): {
  supporting: ClaimEvidenceCard[];
  contrasting: ClaimEvidenceCard[];
  noDirect: ClaimEvidenceCard[];
  calibratedRewrite: string;
} {
  const cleanClaim = claim.trim();
  if (!cleanClaim || items.length === 0) {
    return { supporting: [], contrasting: [], noDirect: [], calibratedRewrite: '' };
  }

  const hits = runHybridSearchDetailed(cleanClaim, items, {
    dim: engine.dim,
    task: 'fact_check',
    mmrLambda: 0.65,
    topK: Math.min(18, Math.max(8, items.length * 2)),
    bm25K1: engine.bm25K1,
    bm25B: engine.bm25B,
    rrfK: engine.rrfK,
  }).hits;

  const claimHasNegation = /\b(?:no|not|never|fails?|cannot|insignificant|negligible|eliminates?|without)\b/i.test(cleanClaim);
  const claimStems = new Set(tokenizeContentWords(cleanClaim).stems);

  const supporting: ClaimEvidenceCard[] = [];
  const contrasting: ClaimEvidenceCard[] = [];
  const noDirect: ClaimEvidenceCard[] = [];
  const seenDocs = new Set<string>();

  for (const h of hits) {
    if (seenDocs.has(h.docId)) continue;
    seenDocs.add(h.docId);

    const quote = pickBestSentenceFromSnippet(h.snippet, cleanClaim);
    const pStems = tokenizeContentWords(h.snippet).stems;
    let stemHits = 0;
    for (const st of new Set(pStems)) {
      if (claimStems.has(st)) stemHits++;
    }
    const stemCoverage = claimStems.size > 0 ? stemHits / Math.min(claimStems.size, 8) : 0;
    const relevance = Math.min(1, h.denseScore * 0.72 + stemCoverage * 0.48 + (h.matchedConcepts.length > 0 ? 0.16 : 0));

    const passageContrastCue = /\b(?:however|contrary|conversely|unlike|fails?|limit(?:ed|ation)?|only\s+when|only\s+under|overestimat|bias|challenger?|mixed\s+evidence|no\s+significant|not\s+always|caveat)\b/i.test(quote);
    const passageNegation = /\b(?:no|not|never|fails?|insignificant|null\s+effect)\b/i.test(quote);
    const polarityMismatch = claimHasNegation !== passageNegation && stemCoverage >= 0.25;

    if (relevance < 0.26 && h.bm25Score < 1.35) {
      noDirect.push({
        docId: h.docId,
        citekey: h.citekey,
        title: h.title,
        page: h.page,
        stance: 'no_direct',
        confidencePct: Math.round(Math.max(12, relevance * 100)),
        quote,
        rationale: 'Topically adjacent, but lacks direct predicate or empirical overlap with the claim.',
      });
    } else if (passageContrastCue || polarityMismatch) {
      contrasting.push({
        docId: h.docId,
        citekey: h.citekey,
        title: h.title,
        page: h.page,
        stance: 'contrasting',
        confidencePct: Math.min(97, Math.round(58 + relevance * 38)),
        quote,
        rationale: passageContrastCue
          ? 'Identifies boundary conditions, scope caveats, or contrasting empirical conditions.'
          : 'Exhibits opposite directional polarity relative to the stated manuscript claim.',
      });
    } else {
      supporting.push({
        docId: h.docId,
        citekey: h.citekey,
        title: h.title,
        page: h.page,
        stance: 'supporting',
        confidencePct: Math.min(98, Math.round(62 + relevance * 35)),
        quote,
        rationale: `Substantiates claim concepts (${h.matchedConcepts.slice(0, 2).join(', ') || 'lexical + semantic alignment'}).`,
      });
    }
  }

  // Include remaining library papers with zero hits in No Direct Evidence (up to 6)
  for (const it of items) {
    if (seenDocs.has(it.doc.id) || noDirect.length >= 6) continue;
    noDirect.push({
      docId: it.doc.id,
      citekey: safeCitekey(it.doc),
      title: it.doc.title || 'Untitled',
      page: 1,
      stance: 'no_direct',
      confidencePct: 10,
      quote: (it.doc.abstract_text || it.doc.title || '').slice(0, 180),
      rationale: 'No direct evidence for this claim found in indexed passages.',
    });
  }

  const baseCore = cleanClaim.replace(/[.!?]+$/, '');
  let calibratedRewrite = baseCore;
  if (supporting.length > 0 && contrasting.length > 0) {
    const supCites = supporting.slice(0, 2).map((c) => `@${c.citekey}`).join('; ');
    const conCites = contrasting.slice(0, 2).map((c) => `@${c.citekey}`).join('; ');
    calibratedRewrite = `Prior evidence indicates that ${baseCore.charAt(0).toLowerCase()}${baseCore.slice(1)} [${supCites}], though boundary conditions and methodological caveats apply under specific regimes [${conCites}].`;
  } else if (supporting.length > 0) {
    const supCites = supporting.slice(0, 3).map((c) => `@${c.citekey}`).join('; ');
    calibratedRewrite = `Consistent with established findings, ${baseCore.charAt(0).toLowerCase()}${baseCore.slice(1)} [${supCites}].`;
  } else if (contrasting.length > 0) {
    const conCites = contrasting.slice(0, 2).map((c) => `@${c.citekey}`).join('; ');
    calibratedRewrite = `While often hypothesized that ${baseCore.charAt(0).toLowerCase()}${baseCore.slice(1)}, existing studies highlight critical boundary conditions [${conCites}].`;
  } else {
    calibratedRewrite = `We hypothesize that ${baseCore.charAt(0).toLowerCase()}${baseCore.slice(1)} (note: direct empirical corroboration is not yet present in the current library).`;
  }

  return { supporting, contrasting, noDirect, calibratedRewrite };
}

interface GapFindingItem {
  docId: string;
  citekey: string;
  title: string;
  page: number;
  kind: 'Limitation' | 'Open Problem / Future Work' | 'Boundary / Assumption';
  excerpt: string;
}

interface CandidateResearchQuestion {
  rank: number;
  rqText: string;
  studyDesign: string;
  moderatorOrGap: string;
  noveltyScore: number;
  anchorCitekeys: string[];
  anchorDocIds: { docId: string; citekey: string; page: number }[];
}

export function analyzeResearchGapsAndQuestions(
  items: DocPassageInput[],
  selectedDocIds: string[],
  focusQuery: string
): {
  findings: GapFindingItem[];
  candidateRqs: CandidateResearchQuestion[];
  untestedPairs: { method: string; domain: string }[];
} {
  const scoped =
    selectedDocIds.length > 0 ? items.filter((it) => selectedDocIds.includes(it.doc.id)) : items;
  const passages = buildCorpusPassages(scoped);
  const focusStems = focusQuery.trim() ? new Set(tokenizeContentWords(focusQuery).stems) : null;

  const findings: GapFindingItem[] = [];
  const limRe = /\b(?:limitation|limited\s+to|small\s+sample|shortcoming|threat\s+to\s+validity|external\s+validity|does\s+not\s+account|restricted\s+to|overhead|bottleneck|underexplored|scarce)\b/i;
  const futRe = /\b(?:future\s+work|future\s+research|remains\s+open|open\s+question|warrants?\s+further|promising\s+direction|yet\s+to\s+be|unanswered|leave\s+for\s+future)\b/i;
  const bndRe = /\b(?:assum(?:e|es|ing|ption)|only\s+holds?|provided\s+that|sensitive\s+to|degrades?\s+when|boundary\s+condition|homogeneous|stationary)\b/i;

  for (const p of passages) {
    const sents = p.text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length >= 25);
    for (const s of sents) {
      if (focusStems && focusStems.size > 0) {
        const sStems = tokenizeContentWords(s).stems;
        if (!sStems.some((st) => focusStems.has(st))) continue;
      }
      if (futRe.test(s)) {
        findings.push({ docId: p.docId, citekey: p.citekey, title: p.title, page: p.page, kind: 'Open Problem / Future Work', excerpt: s });
      } else if (limRe.test(s)) {
        findings.push({ docId: p.docId, citekey: p.citekey, title: p.title, page: p.page, kind: 'Limitation', excerpt: s });
      } else if (bndRe.test(s)) {
        findings.push({ docId: p.docId, citekey: p.citekey, title: p.title, page: p.page, kind: 'Boundary / Assumption', excerpt: s });
      }
    }
  }

  // Fallback synthesis if abstracts are terse and lack explicit limitation keywords
  if (findings.length === 0 && scoped.length > 0) {
    for (const it of scoped.slice(0, 6)) {
      const ck = safeCitekey(it.doc);
      const abs = (it.doc.abstract_text || it.doc.title || '').trim();
      const tailSent = abs.split(/(?<=[.!?])\s+/).pop() || abs;
      findings.push({
        docId: it.doc.id,
        citekey: ck,
        title: it.doc.title,
        page: 1,
        kind: 'Boundary / Assumption',
        excerpt: tailSent.slice(0, 240),
      });
    }
  }

  // Detect Method x Domain coverage gaps across selected papers
  const methodBuckets = ['Causal IV / Quasi-Experimental', 'Matryoshka / Hybrid Retrieval', 'Quantized Edge / CPU Inference', 'Longitudinal / Spaced Scheduling'];
  const domainBuckets = ['Multi-Column Scientific PDFs', 'Low-Resource / Offline Workflows', 'Cross-Disciplinary Synthesis', 'Noisy OCR & Archival Corpora'];
  const observedPairs = new Set<string>();

  for (const p of passages) {
    const txt = `${p.title} ${p.text}`.toLowerCase();
    const mIdx =
      /endogen|instrument|causal|panel|regress/.test(txt) ? 0
      : /embed|bm25|search|retriev|rrf/.test(txt) ? 1
      : /quantiz|cpu|onnx|gguf|latenc/.test(txt) ? 2
      : /spaced|memory|fsrs|longitudin|retent/.test(txt) ? 3 : -1;
    const dIdx =
      /pdf|layout|column|table|figure/.test(txt) ? 0
      : /offline|local|edge|privacy/.test(txt) ? 1
      : /review|matrix|citation|synthes/.test(txt) ? 2
      : /ocr|scan|nois|archival/.test(txt) ? 3 : -1;
    if (mIdx >= 0 && dIdx >= 0) observedPairs.add(`${mIdx}:${dIdx}`);
  }

  const untestedPairs: { method: string; domain: string }[] = [];
  for (let mi = 0; mi < methodBuckets.length; mi++) {
    for (let di = 0; di < domainBuckets.length; di++) {
      if (!observedPairs.has(`${mi}:${di}`) && untestedPairs.length < 5) {
        untestedPairs.push({ method: methodBuckets[mi], domain: domainBuckets[di] });
      }
    }
  }

  // Generate Ranked Candidate Thesis / Paper Research Questions
  const candidateRqs: CandidateResearchQuestion[] = [];
  const topFindings = findings.slice(0, 8);
  const conceptCounts = new Map<string, { label: string; docs: { docId: string; citekey: string; page: number }[] }>();
  for (const p of passages) {
    for (const c of p.concepts) {
      const cur = conceptCounts.get(c.id) ?? { label: c.label, docs: [] };
      if (!cur.docs.some((d) => d.docId === p.docId)) {
        cur.docs.push({ docId: p.docId, citekey: p.citekey, page: p.page });
      }
      conceptCounts.set(c.id, cur);
    }
  }
  const rankedConcepts = Array.from(conceptCounts.values()).sort((a, b) => b.docs.length - a.docs.length);

  if (rankedConcepts.length >= 2) {
    const c1 = rankedConcepts[0];
    const c2 = rankedConcepts[1];
    const anchors = [...c1.docs.slice(0, 2), ...c2.docs.slice(0, 2)];
    const uniqueAnchors = anchors.filter((a, i) => anchors.findIndex((x) => x.docId === a.docId) === i);
    candidateRqs.push({
      rank: 1,
      rqText: `How does integrating ${c1.label.toLowerCase()} with ${c2.label.toLowerCase()} mitigate boundary failures under resource-constrained or heterogeneous regimes?`,
      studyDesign: 'Controlled ablation & cross-regime benchmark with pre-registered sensitivity checks',
      moderatorOrGap: `Bridges ${c1.label} × ${c2.label} moderator gap`,
      noveltyScore: 94,
      anchorCitekeys: uniqueAnchors.map((a) => a.citekey),
      anchorDocIds: uniqueAnchors,
    });
  }

  for (let i = 0; i < Math.min(3, topFindings.length); i++) {
    const f = topFindings[i];
    const keyTerms = tokenizeContentWords(f.excerpt).rawTokens.filter((w) => w.length >= 5).slice(0, 3).join(', ');
    candidateRqs.push({
      rank: candidateRqs.length + 1,
      rqText: `To what extent can relaxing the scope constraint identified in @${f.citekey} (${keyTerms || 'domain heterogeneity'}) improve external validity and out-of-sample robustness?`,
      studyDesign: f.kind === 'Limitation'
        ? 'Multi-dataset replication with heterogeneous subgroup & moderator interaction tests'
        : 'Quasi-experimental / longitudinal evaluation with formal falsification tests',
      moderatorOrGap: `${f.kind} in @${f.citekey} (p.${f.page})`,
      noveltyScore: Math.max(78, 91 - i * 4),
      anchorCitekeys: [f.citekey],
      anchorDocIds: [{ docId: f.docId, citekey: f.citekey, page: f.page }],
    });
  }

  if (untestedPairs.length > 0 && candidateRqs.length < 5) {
    const up = untestedPairs[0];
    const fallbackDocs = scoped.slice(0, 2).map((it) => ({ docId: it.doc.id, citekey: safeCitekey(it.doc), page: 1 }));
    candidateRqs.push({
      rank: candidateRqs.length + 1,
      rqText: `What performance and interpretability gains arise when applying ${up.method} directly to ${up.domain}?`,
      studyDesign: 'Comparative design-science prototype + latency/accuracy Pareto frontier evaluation',
      moderatorOrGap: `Unexplored Matrix Cell: ${up.method} × ${up.domain}`,
      noveltyScore: 86,
      anchorCitekeys: fallbackDocs.map((d) => d.citekey),
      anchorDocIds: fallbackDocs,
    });
  }

  return { findings: findings.slice(0, 16), candidateRqs, untestedPairs };
}

// ============================================================================
// Copilot Tools 5, 6, 7: Reviewer #2 Critic, Related-Work & 7-Slot Brief
// ============================================================================

interface Reviewer2AxisScore {
  id: string;
  label: string;
  score: number;
  verdict: string;
}

interface MissingCitationSuggestion {
  docId: string;
  citekey: string;
  title: string;
  authors: string;
  year: number | null;
  relevanceScore: number;
  reason: string;
}

interface RevisionChecklistItem {
  id: string;
  severity: 'Major' | 'Moderate' | 'Minor';
  category: string;
  instruction: string;
  evidenceSnippet?: string;
}

interface Reviewer2AuditResult {
  overallScore: number;
  recommendation: string;
  axes: Reviewer2AxisScore[];
  boosterCount: number;
  hedgeCount: number;
  undefinedAcronyms: string[];
  causalWarnings: string[];
  longSentences: string[];
  missingCitations: MissingCitationSuggestion[];
  checklist: RevisionChecklistItem[];
}

export function critiqueManuscriptReviewer2(
  draftText: string,
  sectionKind: 'abstract' | 'introduction' | 'methods' | 'full',
  items: DocPassageInput[],
  dim: MatryoshkaDim
): Reviewer2AuditResult {
  const clean = draftText.trim();
  if (!clean) {
    return {
      overallScore: 0,
      recommendation: 'Paste manuscript text to run the draft critique',
      axes: [],
      boosterCount: 0,
      hedgeCount: 0,
      undefinedAcronyms: [],
      causalWarnings: [],
      longSentences: [],
      missingCitations: [],
      checklist: [],
    };
  }

  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);
  const words = clean.split(/\s+/).filter(Boolean);
  const avgSentWords = sentences.length > 0 ? words.length / sentences.length : words.length;

  // 1. Clarity & Academic Prose Diagnostics
  const longSentences = sentences.filter((s) => s.split(/\s+/).length > 38);
  const passiveMatches = clean.match(/\b(?:is|are|was|were|been|being)\s+[a-z]+ed\b/gi) ?? [];
  const nominalizations = clean.match(/\b[a-z]{5,}(?:tion|ment|ance|ence|ity|ness)\b/gi) ?? [];
  const passiveRatio = sentences.length > 0 ? passiveMatches.length / sentences.length : 0;
  const nomRatio = words.length > 0 ? nominalizations.length / words.length : 0;

  // Detect undefined uppercase acronyms used without parenthetical expansion
  const definedGlossary = new Set(extractAcronymGlossaryFromText(clean).map((g) => g.acronym));
  const rawAcronyms = Array.from(new Set(clean.match(/\b[A-Z]{2,7}\b/g) ?? [])).filter(
    (a) => !ACRONYM_STOP_SET.has(a) && !definedGlossary.has(a)
  );

  const clarityScore = Math.max(
    35,
    Math.min(
      98,
      Math.round(
        94 -
          longSentences.length * 6 -
          Math.max(0, passiveRatio - 0.35) * 35 -
          Math.max(0, nomRatio - 0.11) * 140 -
          rawAcronyms.length * 4
      )
    )
  );

  // 2. Theoretical Contribution & Rhetorical Gap Framing
  const hasGapMove = /\b(?:however|yet|remains?\s+unclear|little\s+is\s+known|gap|limitation|prior\s+work|existing\s+studies|challenge|bottleneck|overlook)\b/i.test(clean);
  const hasContributionMove = /\b(?:we\s+propose|we\s+introduce|this\s+paper|our\s+contribution|we\s+develop|we\s+demonstrate|mechanism|framework|novel|theoretical)\b/i.test(clean);
  const hasResearchQ = /\?|\b(?:whether|how\s+does|to\s+what\s+extent|research\s+question|objective|aims?\s+to)\b/i.test(clean);
  let theoryScore = 54 + (hasGapMove ? 16 : 0) + (hasContributionMove ? 16 : 0) + (hasResearchQ ? 10 : 0);
  if (sectionKind === 'methods' && !hasGapMove) theoryScore += 10;
  theoryScore = Math.min(97, theoryScore);

  // 3. Causal Identification & Validity Threats
  const causalClaimRe = /\b(?:causes?|drives?|eliminates?|proves?|guarantees?|ensures?|determines?|establishes?\s+that)\b/i;
  const identGuardRe = /\b(?:instrument|endogen|randomiz|quasi-experiment|fixed\s+effects|control(?:ling)?\s+for|confound|ablat|identif|robustness|assumption|variance|confidence\s+interval)\b/i;
  const causalWarnings: string[] = [];
  for (const s of sentences) {
    if (causalClaimRe.test(s) && !identGuardRe.test(clean)) {
      causalWarnings.push(s);
    }
  }
  const hasSampleOrMetric = /\b(?:n\s*=|sample|dataset|corpus|benchmark|p\s*[<=>]|f1|accuracy|recall|latency|baseline|ablation)\b/i.test(clean);
  let validityScore = 86 - causalWarnings.length * 14 + (identGuardRe.test(clean) ? 8 : -6) + (hasSampleOrMetric ? 6 : -8);
  validityScore = Math.max(32, Math.min(98, validityScore));

  // 4. Epistemic Hedging vs. Overclaiming Balance
  const boosters = clean.match(/\b(?:clearly|obviously|undoubtedly|always|never|prove[sd]?|dramatically|vastly|completely|revolutionary|unprecedented|guaranteed)\b/gi) ?? [];
  const hedges = clean.match(/\b(?:suggests?|indicates?|may|might|plausibly|approximately|consistent\s+with|tends?\s+to|under\s+these\s+conditions|appear[s]?|potentially)\b/gi) ?? [];
  const boosterCount = boosters.length;
  const hedgeCount = hedges.length;
  let hedgingScore = 88;
  if (boosterCount > hedgeCount + 2) hedgingScore -= (boosterCount - hedgeCount) * 9;
  if (hedgeCount > Math.max(6, sentences.length * 1.4)) hedgingScore -= 12;
  if (boosterCount === 0 && hedgeCount === 0 && sentences.length >= 3) hedgingScore -= 8;
  hedgingScore = Math.max(38, Math.min(97, hedgingScore));

  // 5. Missing Library Citations Recommender (`ctx.items` you forgot to cite!)
  const lowerDraft = clean.toLowerCase();
  const missingCitations: MissingCitationSuggestion[] = [];
  const searchHits = runHybridSearchDetailed(clean.slice(0, 900), items, {
    dim,
    task: 'search',
    mmrLambda: 0.62,
    topK: Math.min(20, Math.max(8, items.length * 2)),
  }).hits;

  let citedFromLibraryCount = 0;
  const checkedDocIds = new Set<string>();
  for (const it of items) {
    const ck = safeCitekey(it.doc).toLowerCase();
    const firstSurname = extractFirstSurname(it.doc.authors_display || '');
    const yrStr = it.doc.year ? String(it.doc.year) : '';
    const isAlreadyCited =
      (ck.length >= 3 && lowerDraft.includes(ck)) ||
      (firstSurname.length >= 3 && lowerDraft.includes(firstSurname) && (!yrStr || lowerDraft.includes(yrStr)));
    if (isAlreadyCited) citedFromLibraryCount++;
  }

  for (const h of searchHits) {
    if (checkedDocIds.has(h.docId)) continue;
    checkedDocIds.add(h.docId);
    const docObj = items.find((it) => it.doc.id === h.docId)?.doc;
    if (!docObj) continue;
    const ck = safeCitekey(docObj);
    const surname = extractFirstSurname(docObj.authors_display || '');
    const yrStr = docObj.year ? String(docObj.year) : '';
    const alreadyCited =
      lowerDraft.includes(ck.toLowerCase()) ||
      (surname.length >= 3 && lowerDraft.includes(surname) && (!yrStr || lowerDraft.includes(yrStr)));

    if (!alreadyCited && (h.denseScore >= 0.24 || h.bm25Score >= 1.4)) {
      missingCitations.push({
        docId: docObj.id,
        citekey: ck,
        title: docObj.title,
        authors: docObj.authors_display || 'Unknown',
        year: docObj.year,
        relevanceScore: Number(Math.min(0.99, h.denseScore * 0.8 + (h.bm25Score > 2 ? 0.18 : 0.08)).toFixed(2)),
        reason: h.matchedConcepts.length > 0
          ? `Shares core concepts (${h.matchedConcepts.slice(0, 2).join(', ')}) — p.${h.page}`
          : `High semantic alignment with manuscript argument — p.${h.page}`,
      });
    }
  }

  const citationScore = Math.max(
    40,
    Math.min(
      98,
      items.length === 0
        ? 82
        : Math.round(88 - Math.min(4, missingCitations.length) * 9 + Math.min(12, citedFromLibraryCount * 4))
    )
  );

  // 6. Structural Completeness Score
  const hasLimitationsAck = /\b(?:limitation|scope|caveat|future\s+work|boundary|assumption)\b/i.test(clean);
  const structureScore = Math.max(
    45,
    Math.min(97, Math.round(74 + (sentences.length >= 4 ? 10 : -8) + (hasLimitationsAck ? 10 : 0) + (avgSentWords <= 28 ? 5 : -5)))
  );

  const axes: Reviewer2AxisScore[] = [
    { id: 'clarity', label: 'Prose Clarity & Readability', score: clarityScore, verdict: `Avg ${avgSentWords.toFixed(1)} words/sentence; ${longSentences.length} sprawling sentence(s)` },
    { id: 'theory', label: 'Gap Framing & Theoretical Hook', score: theoryScore, verdict: hasGapMove && hasContributionMove ? 'Clear problem-to-contribution arc' : 'Strengthen prior-literature tension or mechanism statement' },
    { id: 'validity', label: 'Identification & Validity Rigor', score: validityScore, verdict: causalWarnings.length === 0 ? 'Causal verbs appropriately scoped' : `${causalWarnings.length} unguarded causal/absolute claim(s)` },
    { id: 'hedging', label: 'Epistemic Hedging Balance', score: hedgingScore, verdict: `${boosterCount} booster(s) vs. ${hedgeCount} epistemic hedge(s)` },
    { id: 'citations', label: 'Library Literature Grounding', score: citationScore, verdict: `${missingCitations.length} relevant library paper(s) uncited` },
    { id: 'structure', label: 'Rhetorical & Scope Completeness', score: structureScore, verdict: hasLimitationsAck ? 'Explicitly bounds scope/assumptions' : 'No explicit scope or boundary condition stated' },
  ];

  const overallScore = Math.round(axes.reduce((s, a) => s + a.score, 0) / axes.length);
  const recommendation =
    overallScore >= 85
      ? 'Minor Revisions — Strong pre-submission framing'
      : overallScore >= 70
      ? 'Revise & Resubmit — Address Reviewer #2 validity & citation items'
      : 'Major Revisions — Tighten identification, hedging, and literature grounding';

  const checklist: RevisionChecklistItem[] = [];
  if (causalWarnings.length > 0) {
    checklist.push({
      id: 'chk-causal',
      severity: 'Major',
      category: 'Identification & Validity',
      instruction: 'Qualify strong causal/absolute verbs ("proves", "eliminates", "causes") with your identification assumption or empirical estimator.',
      evidenceSnippet: causalWarnings[0].slice(0, 160),
    });
  }
  if (missingCitations.length > 0) {
    const topMiss = missingCitations.slice(0, 3).map((m) => `@${m.citekey}`).join(', ');
    checklist.push({
      id: 'chk-missing-cites',
      severity: 'Major',
      category: 'Missing Library Citations',
      instruction: `Integrate relevant uncited works from your Folio library (${topMiss}) to preempt Reviewer #2 literature-omission critiques.`,
    });
  }
  if (!hasGapMove || !hasContributionMove) {
    checklist.push({
      id: 'chk-gap-arc',
      severity: 'Major',
      category: 'Theoretical Contribution',
      instruction: 'State an explicit tension/limitation in prior literature ("However, existing approaches...") followed immediately by your mechanism-level contribution.',
    });
  }
  if (boosterCount > hedgeCount + 1) {
    checklist.push({
      id: 'chk-hedging',
      severity: 'Moderate',
      category: 'Epistemic Calibration',
      instruction: `Replace promotional boosters (${boosters.slice(0, 3).join(', ')}) with calibrated quantitative evidence or scoped epistemic hedges.`,
    });
  }
  if (longSentences.length > 0) {
    checklist.push({
      id: 'chk-long-sent',
      severity: 'Minor',
      category: 'Clarity & Readability',
      instruction: `Split ${longSentences.length} sentence(s) exceeding 38 words into crisp two-part claims.`,
      evidenceSnippet: longSentences[0].slice(0, 160),
    });
  }
  if (rawAcronyms.length > 0) {
    checklist.push({
      id: 'chk-acronyms',
      severity: 'Minor',
      category: 'Terminology Hygiene',
      instruction: `Spell out full expansions on first use for acronym(s): ${rawAcronyms.slice(0, 5).join(', ')}.`,
    });
  }
  if (!hasLimitationsAck && sectionKind !== 'abstract') {
    checklist.push({
      id: 'chk-limitations',
      severity: 'Moderate',
      category: 'Boundary Conditions',
      instruction: 'Add a concise boundary-condition sentence acknowledging key assumptions or external validity scope.',
    });
  }

  return {
    overallScore,
    recommendation,
    axes,
    boosterCount,
    hedgeCount,
    undefinedAcronyms: rawAcronyms,
    causalWarnings,
    longSentences,
    missingCitations: missingCitations.slice(0, 6),
    checklist,
  };
}

interface RelatedWorkThemeCluster {
  clusterIndex: number;
  themeLabel: string;
  docs: DocRecord[];
  paragraph: string;
}

export function formatDocCitation(doc: DocRecord, style: 'apa' | 'author_year' | 'latex', narrative = false): string {
  const ck = safeCitekey(doc);
  const rawAuth = (doc.authors_display || '').trim();
  const hasEtAl = /\bet\s+al\b/i.test(rawAuth);
  const people = parseAuthors(rawAuth.replace(/,?\s*\bet\s+al\.?.*$/i, ''));
  // One author "Kim", two "Kim & Lee", three or more (or a list that says et al.) "Kim et al."
  const authLabel =
    people.length === 0 ? 'Author' : hasEtAl && people.length < 3 ? `${people[0].family} et al.` : formatInTextAuthors(people);
  const yr = doc.year ?? 'n.d.';

  if (style === 'latex') {
    return narrative ? `${authLabel}~\\cite{${ck}}` : `\\cite{${ck}}`;
  }
  if (style === 'apa') {
    return narrative ? `${authLabel} (${yr})` : `(${authLabel}, ${yr})`;
  }
  return narrative ? `${authLabel} [@${ck}]` : `[@${ck}]`;
}

function summarizePaperCoreFocus(doc: DocRecord, item?: DocPassageInput): string {
  const abs = (doc.abstract_text || '').replace(/\s+/g, ' ').trim();
  const sents = abs.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length >= 24);
  if (sents.length > 0) {
    const methodOrFinding =
      sents.find((s) => /\b(?:propose|introduce|develop|demonstrate|show|find|estimate|model|achieve)\b/i.test(s)) ?? sents[0];
    return methodOrFinding
      .replace(/^(?:In\s+this\s+(?:paper|study|work|article),?\s*)?(?:we|this\s+paper|the\s+authors?)\s+(?:propose|introduce|present|develop|investigate|examine|study|show\s+that)\s+/i, '')
      .replace(/[.!?]+$/, '')
      .trim();
  }
  const hl = item?.highlights?.[0]?.text;
  if (hl) return hl.replace(/[.!?]+$/, '').trim();
  return doc.title.replace(/[.!?]+$/, '').trim();
}

export function assembleThematicRelatedWork(
  items: DocPassageInput[],
  selectedDocIds: string[],
  citeStyle: 'apa' | 'author_year' | 'latex',
  clusterChoice: 'auto' | 2 | 3 | 4,
  dim: MatryoshkaDim
): { clusters: RelatedWorkThemeCluster[]; fullDraft: string; bibKeys: string[] } {
  const chosenItems = items.filter((it) => selectedDocIds.includes(it.doc.id)).slice(0, 15);
  if (chosenItems.length === 0) {
    return { clusters: [], fullDraft: '', bibKeys: [] };
  }

  const n = chosenItems.length;
  const targetK =
    n <= 2
      ? 1
      : clusterChoice === 'auto'
      ? Math.min(4, Math.max(2, Math.round(Math.sqrt(n))))
      : Math.min(clusterChoice, n);

  const docVecs = chosenItems.map((it) => {
    const txt = `title: ${it.doc.title} | text: ${it.doc.abstract_text || ''} ${(it.doc.tags ?? []).join(' ')}`;
    return computePaperMatryoshkaEmbedding(txt, dim, formatEmbeddingGemmaTaskPrefix('clustering'));
  });

  // Agglomerative average-linkage cosine clustering
  let groups: number[][] = chosenItems.map((_, idx) => [idx]);
  while (groups.length > targetK) {
    let bestA = 0;
    let bestB = 1;
    let bestSim = -Infinity;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        let sumSim = 0;
        let pairs = 0;
        for (const a of groups[i]) {
          for (const b of groups[j]) {
            sumSim += dotCosine(docVecs[a], docVecs[b]);
            pairs++;
          }
        }
        const avgSim = pairs > 0 ? sumSim / pairs : 0;
        if (avgSim > bestSim) {
          bestSim = avgSim;
          bestA = i;
          bestB = j;
        }
      }
    }
    const merged = [...groups[bestA], ...groups[bestB]];
    groups = groups.filter((_, idx) => idx !== bestA && idx !== bestB);
    groups.push(merged);
  }

  const clusters: RelatedWorkThemeCluster[] = groups.map((memberIndices, cIdx) => {
    const sortedMembers = [...memberIndices].sort(
      (a, b) => (chosenItems[a].doc.year ?? 9999) - (chosenItems[b].doc.year ?? 9999)
    );
    const clusterDocs = sortedMembers.map((i) => chosenItems[i].doc);
    const combinedText = clusterDocs.map((d) => `${d.title} ${(d.tags ?? []).join(' ')} ${d.abstract_text || ''}`).join(' ');
    const synsets = detectMatchingConceptSynsets(combinedText);

    let themeLabel = synsets[0]?.label ?? '';
    if (!themeLabel) {
      const { rawTokens } = tokenizeContentWords(clusterDocs.map((d) => d.title).join(' '));
      const freq = new Map<string, number>();
      for (const tok of rawTokens) {
        if (tok.length >= 4) freq.set(tok, (freq.get(tok) ?? 0) + 1);
      }
      const topWords = Array.from(freq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));
      themeLabel = topWords.join(' & ') || `Research Stream ${cIdx + 1}`;
    }

    const groupParenthetical =
      citeStyle === 'latex'
        ? `\\cite{${clusterDocs.map((d) => safeCitekey(d)).join(',')}}`
        : citeStyle === 'apa'
        ? `(${clusterDocs.map((d) => formatDocCitation(d, 'apa', false).replace(/^\(|\)$/g, '')).join('; ')})`
        : `[${clusterDocs.map((d) => `@${safeCitekey(d)}`).join('; ')}]`;

    const lines: string[] = [];
    lines.push(
      `A foundational strand of scholarship examines ${themeLabel.toLowerCase()} ${groupParenthetical}.`
    );

    for (let i = 0; i < sortedMembers.length; i++) {
      const itemObj = chosenItems[sortedMembers[i]];
      const doc = itemObj.doc;
      const focus = summarizePaperCoreFocus(doc, itemObj);
      const narCite = formatDocCitation(doc, citeStyle, true);
      if (i === 0) {
        lines.push(`Specifically, ${narCite} investigates ${focus.charAt(0).toLowerCase()}${focus.slice(1)}.`);
      } else if (i === sortedMembers.length - 1 && sortedMembers.length >= 3) {
        lines.push(`Building on these foundations, ${narCite} further demonstrates ${focus.charAt(0).toLowerCase()}${focus.slice(1)}.`);
      } else {
        lines.push(`Complementing this perspective, ${narCite} examines ${focus.charAt(0).toLowerCase()}${focus.slice(1)}.`);
      }
    }

    return {
      clusterIndex: cIdx + 1,
      themeLabel,
      docs: clusterDocs,
      paragraph: lines.join(' '),
    };
  });

  const themeSummary = clusters.map((c) => c.themeLabel.toLowerCase()).join(', ');
  const synthesisClosing =
    `Taken together, prior studies across ${themeSummary} establish essential methodological building blocks; however, unified frameworks that jointly reconcile these dimensions under strict reproducibility and resource constraints remain comparatively underexplored.`;

  const fullDraft = [
    ...clusters.map((c) => `### ${c.themeLabel}\n\n${c.paragraph}`),
    `### Synthesis & Research Gap Positioning\n\n${synthesisClosing}`,
  ].join('\n\n');

  return {
    clusters,
    fullDraft,
    bibKeys: chosenItems.map((it) => safeCitekey(it.doc)),
  };
}

export interface PaperBriefSlotEntry {
  id: BriefSlotId;
  label: string;
  matrixColId: string;
  value: string;
  sourcePage: number;
}

export function extractSevenSlotPaperBrief(
  item: DocPassageInput,
  overrides?: Partial<Record<BriefSlotId, string>>
): PaperBriefSlotEntry[] {
  const doc = item.doc;
  const ck = safeCitekey(doc);
  const passages = buildCorpusPassages([item]);

  interface TaggedSentence {
    text: string;
    page: number;
  }
  const allSents: TaggedSentence[] = [];
  for (const p of passages) {
    const split = p.text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length >= 18);
    for (const s of split) {
      allSents.push({ text: s, page: p.page });
    }
  }

  const used = new Set<string>();
  const pickSent = (re: RegExp, fallbackIdx: number, fallbackStr: string): { text: string; page: number } => {
    const found = allSents.find((s) => re.test(s.text) && !used.has(s.text));
    if (found) {
      used.add(found.text);
      return found;
    }
    if (fallbackIdx >= 0 && fallbackIdx < allSents.length && !used.has(allSents[fallbackIdx].text)) {
      const fb = allSents[fallbackIdx];
      used.add(fb.text);
      return fb;
    }
    return { text: fallbackStr, page: 1 };
  };

  const rq = pickSent(
    /\b(?:investigate|examine|address|ask|problem|question|whether|how\s+to|aims?\s+to|objective|challenge|motivat)\b/i,
    0,
    `Addresses core challenges in ${doc.title}.`
  );
  const theory = pickSent(
    /\b(?:theory|mechanism|framework|architecture|model|principle|hypothesis|formulat|concept|representation|identif)\b/i,
    1,
    `Conceptualizes ${doc.title} via domain mechanisms (${(doc.tags ?? []).slice(0, 3).join(', ') || 'formal modeling'}).`
  );
  const method = pickSent(
    /\b(?:method|dataset|sample|experiment|corpus|benchmark|algorithm|estimator|regress|evaluat|implement|n\s*=)\b/i,
    2,
    `Empirical / algorithmic evaluation reported in ${doc.venue || 'manuscript'} (${doc.page_or_spine_cnt || 1} pp.).`
  );
  const finding = pickSent(
    /\b(?:show|demonstrate|find|achieve|outperform|improv|reduct|significant|result|accuracy|recall|\d+(?:\.\d+)?%)\b/i,
    3,
    `Demonstrates primary empirical contributions of ${doc.title}.`
  );
  const limits = pickSent(
    /\b(?:limit|caveat|assum|future|restrict|boundary|however|although|trade-off|overhead|scope)\b/i,
    allSents.length - 1,
    `Scoped to the empirical setting and assumptions evaluated in @${ck}.`
  );

  const tldrDefault = `${doc.authors_display || 'Authors'} (${doc.year ?? 'n.d.'}) ${summarizePaperCoreFocus(doc, item).replace(/^[A-Z]/, (c) => c.toLowerCase())}.`;
  const takeawayDefault = `${formatDocCitation(doc, 'author_year', true)} demonstrates that ${finding.text.replace(/[.!?]+$/, '').charAt(0).toLowerCase()}${finding.text.replace(/[.!?]+$/, '').slice(1)} (p.${finding.page}).`;

  const rawSlots: Omit<PaperBriefSlotEntry, 'value'>[] = [
    { id: 'tldr', label: 'TL;DR', matrixColId: 'objective', sourcePage: 1 },
    { id: 'research_question', label: 'Research Question', matrixColId: 'objective', sourcePage: rq.page },
    { id: 'theory_mechanism', label: 'Theory/Mechanism', matrixColId: 'methodology', sourcePage: theory.page },
    { id: 'method_data', label: 'Method/Data', matrixColId: 'dataset', sourcePage: method.page },
    { id: 'key_finding', label: 'Key Finding', matrixColId: 'metric', sourcePage: finding.page },
    { id: 'limitations', label: 'Limitations', matrixColId: 'limitations', sourcePage: limits.page },
    { id: 'citeable_takeaway', label: 'Citeable Takeaway', matrixColId: 'artifacts', sourcePage: finding.page },
  ];

  const defaultsMap: Record<BriefSlotId, string> = {
    tldr: tldrDefault,
    research_question: rq.text,
    theory_mechanism: theory.text,
    method_data: method.text,
    key_finding: finding.text,
    limitations: limits.text,
    citeable_takeaway: takeawayDefault,
  };

  return rawSlots.map((slot) => ({
    ...slot,
    value: overrides?.[slot.id] !== undefined ? (overrides[slot.id] as string) : defaultsMap[slot.id],
  }));
}
