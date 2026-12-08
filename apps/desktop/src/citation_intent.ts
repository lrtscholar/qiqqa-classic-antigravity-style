// Suggests how a paper cites another (supporting, contrasting or just mentioning) from the
// sentences in the citing paper's PDF text that name the cited work (author-year citations).
// It reads cue phrases ("consistent with", "contrary to", "fails to replicate"), all on this
// device. A cue phrase is a hint, not a reading of the argument: the result is always shown as
// a suggestion the user confirms or changes.

export type CitationIntent = 'supporting' | 'contrasting' | 'mentioning';

export interface SentenceIntent {
  intent: CitationIntent;
  /** The cue phrases found (empty for 'mentioning'). */
  cues: string[];
}

export interface IntentSuggestion {
  intent: CitationIntent;
  /** Citing sentences found, and how many leaned each way. */
  sentences: number;
  supporting: number;
  contrasting: number;
  /** The sentence that best shows the suggestion, and its cue phrases. */
  evidence: string;
  cues: string[];
  /** Cues pointed both ways as often: shown as 'mentioning', marked mixed. */
  mixed: boolean;
}

/** Negated support reads as contrast ("not consistent with", "did not confirm"). */
const NEGATED_SUPPORT =
  /\b(not|never|no longer|fail(?:s|ed)? to|did not|does not|do not|could not|cannot|can't|didn't|doesn't|don't)\s+(?:\w+\s+){0,2}?(consistent with|in line with|support(?:s|ed|ing)?|confirm(?:s|ed|ing)?|corroborat\w*|replicat\w*|agree with|align with|reproduce[sd]?)\b|\bno (?:support|evidence) for\b|\binconsistent with\b/;

const CONTRASTING =
  /\b(contrary to|in contrast (?:to|with)|unlike|at odds with|contradict\w*|counter to|runs counter|fail(?:s|ed)? to (?:replicate|reproduce)|(?:did|could) not (?:replicate|reproduce)|challeng(?:e|es|ed|ing)|refut\w*|disput\w*|call(?:s|ed)? into question|question(?:s|ed)? (?:the|this|their|whether)|disagree\w*|diverg\w*|differ(?:s|ed)? from|critici[sz]\w*|critique\w*|opposite (?:of|to)|cast(?:s)? doubt)\b/;

const SUPPORTING =
  /\b(consistent with|in line with|in keeping with|in agreement with|agree(?:s|d)? with|accord(?:s)? with|aligns? with|corroborat\w*|confirm(?:s|ed|ing)?|replicat(?:e|es|ed|ing)|reproduce[sd]?|support(?:s|ed|ing)?|echo(?:es|ed|ing)?|mirror(?:s|ed|ing)?|similar to|as (?:predicted|proposed|argued|suggested) by|lends? support)\b/;

function allMatches(re: RegExp, s: string): string[] {
  const g = new RegExp(re.source, 'g');
  return [...s.matchAll(g)].map((m) => m[0]);
}

/** The intent one sentence suggests by its cue phrases. */
export function classifyCitationSentence(sentence: string): SentenceIntent {
  const s = sentence.toLowerCase().replace(/\s+/g, ' ');
  const negated = allMatches(NEGATED_SUPPORT, s);
  if (negated.length) return { intent: 'contrasting', cues: negated };
  const contra = allMatches(CONTRASTING, s);
  if (contra.length) return { intent: 'contrasting', cues: contra };
  const support = allMatches(SUPPORTING, s);
  if (support.length) return { intent: 'supporting', cues: support };
  return { intent: 'mentioning', cues: [] };
}

const ABBREVIATIONS = /\b(et al|e\.g|i\.e|cf|pp|p|vs|fig|figs|eq|no|vol|ed|eds|ch|sec|resp|approx|ca)\./gi;

/** Splits PDF text into sentences (line breaks and hyphenation joined, common abbreviations kept). */
export function splitSentences(text: string): string[] {
  const joined = text
    .replace(/(\w)-\s*\n\s*(\w)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .replace(ABBREVIATIONS, (m) => m.replace(/\./g, '․'));
  return joined
    .split(/(?<=[.!?])\s+(?=[A-Z(“"[])/)
    .map((s) => s.replace(/․/g, '.').trim())
    .filter((s) => s.length > 20);
}

export interface CitedWork {
  authors: string;
  year: number | null;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Accents and case dropped, so "Müller" in the record matches "Muller" in a PDF. */
function fold(s: string): string {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

/** The first author's family name as written ("Kim, Peter H.; ..." or "Peter H. Kim and ..."). */
export function firstAuthorFamily(authors: string): string {
  const first = (authors.split(/;|\band\b|&/)[0] ?? '').trim();
  const fam = first.includes(',') ? first.split(',')[0] : (first.split(/\s+/).pop() ?? '');
  return fold(fam).replace(/[^A-Za-z' -]/g, '').trim();
}

/** Sentences that cite the work author-year style: its first author's family name, then its year. */
export function citingSentences(text: string, cited: CitedWork): string[] {
  const family = firstAuthorFamily(cited.authors);
  if (family.length < 2 || !cited.year) return [];
  const name = family.split(/\s+/).map(escapeRe).join('\\s+');
  const re = new RegExp(`\\b${name}\\b.{0,80}?\\b${cited.year}[a-z]?\\b`, 'i');
  return splitSentences(text).filter((s) => re.test(fold(s)));
}

/**
 * Suggests the intent from every sentence of `citingText` that cites `cited`. Null when no
 * citing sentence is found (the PDF may use numbered citations, or not cite the work in its text).
 */
export function suggestCitationIntent(citingText: string, cited: CitedWork): IntentSuggestion | null {
  const sentences = citingSentences(citingText, cited);
  if (!sentences.length) return null;
  const rated = sentences.map((s) => ({ s, r: classifyCitationSentence(s) }));
  const supporting = rated.filter((x) => x.r.intent === 'supporting').length;
  const contrasting = rated.filter((x) => x.r.intent === 'contrasting').length;
  const mixed = supporting > 0 && supporting === contrasting;
  const intent: CitationIntent = mixed ? 'mentioning' : contrasting > supporting ? 'contrasting' : supporting > 0 ? 'supporting' : 'mentioning';
  const best = rated.find((x) => x.r.intent === intent) ?? rated[0];
  return {
    intent,
    sentences: sentences.length,
    supporting,
    contrasting,
    evidence: best.s.length > 320 ? `${best.s.slice(0, 317)}…` : best.s,
    cues: mixed ? [...new Set(rated.flatMap((x) => x.r.cues))] : best.r.cues,
    mixed,
  };
}

/** The galaxy's link type for an intent ('mentioning' is a plain citation). */
export function relationForIntent(intent: CitationIntent): 'supports' | 'contrasts' | 'cites' {
  return intent === 'supporting' ? 'supports' : intent === 'contrasting' ? 'contrasts' : 'cites';
}

/** One line for the user, worded as a suggestion. */
export function describeSuggestion(s: IntentSuggestion): string {
  const lean =
    s.intent === 'mentioning'
      ? s.mixed
        ? `cue phrases point both ways (${s.supporting} supporting, ${s.contrasting} contrasting)`
        : 'no supporting or contrasting cue phrase'
      : `cue phrase "${s.cues[0]}"`;
  return `Suggested: ${s.intent} (${lean}; ${s.sentences} citing sentence${s.sentences === 1 ? '' : 's'}). A guess from wording; check the sentence and change it if needed.`;
}
