// Reviewer #2 draft critic: heuristic checks on clarity, causal claims, hedging and citations.

import type { DocRecord } from './bridge';
import { ACRONYM_STOP_SET, extractAcronymGlossaryFromText, extractFirstSurname } from './cpu_lab_extractors';
import { runHybridSearchDetailed, safeCitekey } from './cpu_lab_search';
import type { DocPassageInput, MatryoshkaDim } from './cpu_lab_types';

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
  /** Cosine similarity (0–1) of hashed word vectors between the draft and the passage. */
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
        relevanceScore: Number(Math.max(0, h.denseScore).toFixed(2)),
        reason: h.matchedConcepts.length > 0
          ? `Shares core concepts (${h.matchedConcepts.slice(0, 2).join(', ')}) — p.${h.page}`
          : `Similar wording to the draft (hashed word vectors) — p.${h.page}`,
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

export interface RelatedWorkThemeCluster {
  clusterIndex: number;
  themeLabel: string;
  docs: DocRecord[];
  paragraph: string;
}
