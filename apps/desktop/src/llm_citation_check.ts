// Checks a local model's answer against the passages it was given. Pure: unit-tested.

export interface GivenPassage {
  citekey: string;
  page: number;
  snippet: string;
}

export type SentenceCheckStatus = 'supported' | 'weak' | 'no-citation' | 'unknown-source';

export interface SentenceCheck {
  sentence: string;
  status: SentenceCheckStatus;
  /** Share of the sentence's content words that appear in the cited passage(s), 0–100. */
  overlapPct: number;
}

const STOP = new Set(
  'the a an and or of to in on for with by from as at is are was were be been it its this that these those which who whom than then there their they we our not no but also can may might into over under between about such more most less very per'.split(' ')
);

function contentWords(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9]+(?:[-'][a-z0-9]+)*/g) || []).filter((w) => w.length > 2 && !STOP.has(w));
}

const NEGATION_RE = /\b(?:not|no|never|none|neither|nor|without|cannot|fails? to|failed to|unable to)\b|n't\b/gi;
/** Number of negation words, so "X does not improve Y" is not matched to "X improves Y". */
function negations(s: string): number {
  return (s.match(NEGATION_RE) || []).length;
}

const CITE_RE = /\[@([A-Za-z0-9_:-]+)(?:,\s*p\.?\s*(\d+))?\]/g;

/** Splits the answer into sentences and checks each one's citations against the given passages. */
export function checkModelCitations(answer: string, passages: GivenPassage[], supportedAt = 50): SentenceCheck[] {
  const sentences = answer
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9[(“"])/)
    .map((s) => s.trim())
    .filter((s) => contentWords(s.replace(CITE_RE, '')).length > 0);
  return sentences.map((sentence) => {
    const cites = Array.from(sentence.matchAll(CITE_RE)).map((m) => ({ key: m[1].toLowerCase(), page: m[2] ? Number(m[2]) : null }));
    if (cites.length === 0) return { sentence, status: 'no-citation', overlapPct: 0 };
    const cited = passages.filter((p) => cites.some((c) => c.key === p.citekey.toLowerCase() && (c.page === null || c.page === p.page)));
    if (cited.length === 0) return { sentence, status: 'unknown-source', overlapPct: 0 };
    const claim = contentWords(sentence.replace(CITE_RE, ''));
    const source = new Set(cited.flatMap((p) => contentWords(p.snippet)));
    const overlapPct = Math.round((100 * claim.filter((w) => source.has(w)).length) / Math.max(1, claim.length));
    // A sentence whose negation differs from every cited passage cannot count as supported.
    const claimNeg = negations(sentence.replace(CITE_RE, '')) % 2;
    const polarityMatches = cited.some((p) => negations(p.snippet) % 2 === claimNeg);
    return { sentence, status: overlapPct >= supportedAt && polarityMatches ? 'supported' : 'weak', overlapPct };
  });
}
