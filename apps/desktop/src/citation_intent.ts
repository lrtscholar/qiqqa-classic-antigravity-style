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
  /\b(contrary to|in contrast (?:to|with)|unlike|at odds with|contradict\w*|counter to|runs counter|fail(?:s|ed)? to (?:replicate|reproduce)|(?:did|could) not (?:replicate|reproduce)|challeng(?:e|es|ed|ing) (?:the|this|these|that|those|their|his|her|its|such|prior|previous|earlier|existing|conventional|received|common|much)\b|refut\w*|disput\w*|call(?:s|ed)? into question|question(?:s|ed)? (?:the|this|their|whether)|disagree\w*|diverg\w*|differ(?:s|ed)? from|critici[sz]\w*|critique\w*|opposite (?:of|to)|cast(?:s)? doubt)\b/;

const SUPPORTING =
  /\b(consistent with|in line with|in keeping with|in agreement with|agree(?:s|d)? with|accord(?:s)? with|aligns? with|corroborat\w*|confirm(?:s|ed|ing)?|replicat(?:e|es|ed|ing)|reproduce[sd]?|support(?:s|ed|ing)?|echo(?:es|ed|ing)?|mirror(?:s|ed|ing)?|similar to|as (?:predicted|proposed|argued|suggested) by|lends? support)\b/;

function allMatches(re: RegExp, s: string): string[] {
  const g = new RegExp(re.source, 'g');
  return [...s.matchAll(g)].map((m) => m[0]);
}

/** "not only consistent with" adds support; it does not negate it. */
const NOT_ONLY = /\bnot (?:only|just|merely|simply)\b/g;

/** Funding and thanks ("support from the NSF", "supported by grant 123") say nothing about the cited work. */
const FUNDING =
  /\b(?:financial(?:ly)? |generous(?:ly)? |partial(?:ly)? |partly )?support(?:s|ed)? (?:from|by|through|of) (?:the |a |an |our )?(?:[\w.&'-]+ ){0,4}?(?:grants?|fund(?:s|ing)?|foundations?|councils?|ministry|agency|award|fellowships?|scholarships?|nsf|nih|erc|nserc|sshrc|esrc|dfg|nsfc)\b|\b(?:grant|award|contract) (?:no\.? ?)?[a-z]*-?\d[\w-]*/g;

/** The intent one sentence suggests by its cue phrases. */
export function classifyCitationSentence(sentence: string): SentenceIntent {
  const s = sentence.toLowerCase().replace(/\s+/g, ' ').replace(NOT_ONLY, 'also').replace(FUNDING, ' ');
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

const PARTICLES = new Set(['van', 'von', 'der', 'den', 'de', 'del', 'della', 'di', 'da', 'du', 'la', 'le', 'ten', 'ter', 'dos', 'das', 'bin', 'al', 'el', 'st', 'st.']);

/** Initials as Vancouver writes them after the family name ("J", "JA", "J.A."). */
function isInitials(w: string): boolean {
  return /^(?:[A-Z]\.?-?){1,3}$/.test(w);
}

/** Placeholder author fields that name nobody. */
const NO_AUTHOR = /^(?:unknown|anonymous|anon\.?|n\/?a|none|no authors?|various|et al\.?|\[?no author\]?)(?:\s+authors?)?$/i;

/**
 * The first author's family name. Handles "Kim, Peter H.; Doe, Jane", "Peter H. Kim and Jane Doe",
 * "Peter Kim, Jane Doe" (full names separated by commas) and "van der Berg, Anna". Empty for
 * placeholders such as "Unknown authors".
 */
export function firstAuthorFamily(authors: string): string {
  const entry = (authors.split(/;|\band\b|&/)[0] ?? '').trim();
  if (!entry || NO_AUTHOR.test(entry)) return '';
  let fam: string;
  if (entry.includes(',')) {
    const before = entry.split(',')[0].trim().split(/\s+/);
    if (before.length > 1 && isInitials(before[before.length - 1])) {
      // Vancouver with commas between authors: "Smith JA, Doe B".
      fam = before.slice(0, -1).join(' ');
    } else {
      // "Family, Given": one word, or particles then one word. Otherwise "Given Family, Given Family".
      const familyFirst = before.slice(0, -1).every((w) => PARTICLES.has(w.toLowerCase()));
      fam = familyFirst ? before.join(' ') : before[before.length - 1];
    }
  } else {
    const words = entry.split(/\s+/);
    // Vancouver "Smith J" / "van der Berg AM": the initials come last.
    fam = words.length > 1 && isInitials(words[words.length - 1]) ? words.slice(0, -1).join(' ') : (words.pop() ?? '');
  }
  return fold(fam).replace(/[^A-Za-z' -]/g, '').trim();
}

/**
 * A heading that starts the reference list: capitalised as a heading (no i flag, so "references
 * to earlier work" in body text never matches), then a line break, wide gap, the end, or the first
 * entry ("Kim, P. H."). The last such heading in the text counts.
 */
const REFERENCE_HEADING =
  /(?:^|\n|\s{2,}|[.!?]\s)(References|REFERENCES|Bibliography|BIBLIOGRAPHY|Works Cited|WORKS CITED|Literature Cited|LITERATURE CITED|Reference List|REFERENCE LIST)(?=\s*(?:\n|$)|\s{2,}|\s+[A-Z][\p{L}'’-]+,\s*[A-Z]\.)/gu;

/** The body text, without the reference list when a heading for one appears in the last 60%. */
export function bodyBeforeReferences(text: string): string {
  let cut = -1;
  for (const m of text.matchAll(REFERENCE_HEADING)) {
    if ((m.index ?? 0) > text.length * 0.4) cut = m.index ?? -1;
  }
  return cut >= 0 ? text.slice(0, cut) : text;
}

/** A reference-list entry rather than a sentence that cites ("Kim, P. H. (2004). Title. Journal, 89(1), 104–118."). */
export function looksLikeReferenceEntry(s: string): boolean {
  if (/\bdoi\s*:|doi\.org\/|\bhttps?:\/\//i.test(s)) return true;
  if (/\b\d{1,4}\s*\(\d{1,4}\)\s*[,:]\s*(?:pp?\.\s*)?\d+\s*[-–]\s*\d+/.test(s)) return true;
  const authorList = /^[A-Z][\p{L}'’-]+(?:\s[A-Z][\p{L}'’-]+)?,\s*(?:[A-Z]\.\s*-?)+/u.test(s);
  return authorList && /\(\d{4}[a-z]?\)\s*\./.test(s);
}

/** Sentences that cite the work author-year style: its first author's family name, then its year. */
export function citingSentences(text: string, cited: CitedWork): string[] {
  const family = firstAuthorFamily(cited.authors);
  if (family.length < 2 || !cited.year) return [];
  const name = family.split(/\s+/).map(escapeRe).join('\\s+');
  const re = new RegExp(`\\b${name}\\b.{0,80}?\\b${cited.year}[a-z]?\\b`, 'i');
  return splitSentences(bodyBeforeReferences(text)).filter((s) => !looksLikeReferenceEntry(s) && re.test(fold(s)));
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
