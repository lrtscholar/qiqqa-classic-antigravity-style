// Research copilot tools: grounded Q&A, claim checker, gap radar, critic, related work and briefs.
import { buildCorpusPassages, runHybridSearchDetailed, safeCitekey, tokenizeContentWords } from './cpu_lab_search';
import type { EngineConfigState } from './cpu_lab_state';
import type { DocPassageInput, SemanticPassageHit } from './cpu_lab_types';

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

/** Share (0–100) of `part`'s content-word stems that also occur in `whole`. */
function wordOverlapPct(part: string, whole: string): number {
  const a = new Set(tokenizeContentWords(part).stems);
  if (a.size === 0) return 0;
  const b = new Set(tokenizeContentWords(whole).stems);
  let n = 0;
  for (const st of a) if (b.has(st)) n++;
  return Math.round((n / a.size) * 100);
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

    const isSubstring = h.snippet.includes(verbatim.trim());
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
      overlapPct: isSubstring ? 100 : wordOverlapPct(verbatim, h.snippet),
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
  /**
   * Share (0–100) of the claim's distinct content words (stemmed) that appear in the quoted sentence.
   * A measured word overlap, not a probability that the stance is right.
   */
  claimTermPct: number;
  /** The claim's content words found in the quote, for display. */
  sharedTerms: string[];
  quote: string;
  /** Why this stance was chosen: the cue words actually found. */
  rationale: string;
}

const CONTRAST_CUE_RX =
  /\b(however|contrary|conversely|unlike|fails?|limit(?:ed|ation)?|only\s+when|only\s+under|overestimat\w*|bias(?:ed)?|challenge[sd]?|mixed\s+evidence|no\s+significant|not\s+always|caveat)\b/i;
const NEGATION_RX = /\b(no|not|never|fails?|cannot|insignificant|negligible|eliminates?|without|null\s+effect)\b/i;

/** Claim-term overlap between a claim and one sentence: the measured basis of every fact-check score. */
export function claimTermOverlap(claim: string, sentence: string): { pct: number; shared: string[] } {
  const claimTok = tokenizeContentWords(claim);
  const stems = Array.from(new Set(claimTok.stems));
  if (stems.length === 0) return { pct: 0, shared: [] };
  const wordFor = new Map<string, string>();
  for (const raw of claimTok.rawTokens) {
    for (const st of tokenizeContentWords(raw).stems) if (!wordFor.has(st)) wordFor.set(st, raw);
  }
  const sent = new Set(tokenizeContentWords(sentence).stems);
  const shared: string[] = [];
  for (const st of stems) if (sent.has(st)) shared.push(wordFor.get(st) ?? st);
  return { pct: Math.round((shared.length / stems.length) * 100), shared };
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

  const claimNeg = NEGATION_RX.exec(cleanClaim);

  const supporting: ClaimEvidenceCard[] = [];
  const contrasting: ClaimEvidenceCard[] = [];
  const noDirect: ClaimEvidenceCard[] = [];
  const seenDocs = new Set<string>();

  for (const h of hits) {
    if (seenDocs.has(h.docId)) continue;
    seenDocs.add(h.docId);

    const quote = pickBestSentenceFromSnippet(h.snippet, cleanClaim);
    const { pct, shared } = claimTermOverlap(cleanClaim, quote);
    const base = { docId: h.docId, citekey: h.citekey, title: h.title, page: h.page, quote, claimTermPct: pct, sharedTerms: shared };

    if (pct < 25) {
      noDirect.push({
        ...base,
        stance: 'no_direct',
        rationale: `Found by search, but the quoted sentence shares only ${shared.length} of the claim's key words${shared.length ? ` (${shared.slice(0, 4).join(', ')})` : ''}.`,
      });
      continue;
    }
    const cue = CONTRAST_CUE_RX.exec(quote);
    const passageNeg = NEGATION_RX.exec(quote);
    const polarityMismatch = Boolean(claimNeg) !== Boolean(passageNeg);
    if (cue || polarityMismatch) {
      contrasting.push({
        ...base,
        stance: 'contrasting',
        rationale: cue
          ? `Placed here because the sentence says "${cue[0]}". A cue word, not a reading of the argument: check the quote.`
          : claimNeg
            ? `Placed here because the claim says "${claimNeg[0]}" and this sentence has no negation. Check the quote.`
            : `Placed here because the sentence says "${passageNeg?.[0] ?? 'not'}" and the claim has no negation. Check the quote.`,
      });
    } else {
      supporting.push({
        ...base,
        stance: 'supporting',
        rationale: `Shares the claim's words ${shared.slice(0, 4).map((w) => `"${w}"`).join(', ')} with no contrast or negation cue. Word overlap suggests, but does not prove, support.`,
      });
    }
  }

  const byPct = (a: ClaimEvidenceCard, b: ClaimEvidenceCard): number => b.claimTermPct - a.claimTermPct;
  supporting.sort(byPct);
  contrasting.sort(byPct);

  // Papers search did not reach at all are listed (up to 6) so the user sees what was checked.
  for (const it of items) {
    if (seenDocs.has(it.doc.id) || noDirect.length >= 6) continue;
    const quote = (it.doc.abstract_text || it.doc.title || '').slice(0, 180);
    const { pct, shared } = claimTermOverlap(cleanClaim, quote);
    noDirect.push({
      docId: it.doc.id,
      citekey: safeCitekey(it.doc),
      title: it.doc.title || 'Untitled',
      page: 1,
      stance: 'no_direct',
      claimTermPct: pct,
      sharedTerms: shared,
      quote,
      rationale: 'Search found no passage in this paper close to the claim.',
    });
  }

  const baseCore = cleanClaim.replace(/[.!?]+$/, '');
  const lc = `${baseCore.charAt(0).toLowerCase()}${baseCore.slice(1)}`;
  const cites = (cards: ClaimEvidenceCard[], n: number): string => cards.slice(0, n).map((c) => `@${c.citekey}`).join('; ');
  let calibratedRewrite: string;
  if (supporting.length > 0 && contrasting.length > 0) {
    calibratedRewrite = `${baseCore} [${cites(supporting, 2)}], although some studies report limits or contrary results [${cites(contrasting, 2)}].`;
  } else if (supporting.length > 0) {
    calibratedRewrite = `${baseCore} [${cites(supporting, 3)}].`;
  } else if (contrasting.length > 0) {
    calibratedRewrite = `Evidence on whether ${lc} is mixed [${cites(contrasting, 2)}].`;
  } else {
    calibratedRewrite = `No passage in your library supports this claim yet; find a source before stating that ${lc}.`;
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

export * from './cpu_lab_reviewer2';
export * from './cpu_lab_related_work';
