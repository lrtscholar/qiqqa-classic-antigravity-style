// Fills a custom synthesis-matrix column (Elicit-style) from each paper's own text. The built-in fill
// picks the sentence that best answers the column's question by shared words; an optional local model
// can answer instead, but its answer is kept only with a quote that really occurs in the paper's text.
// No imports: pure functions, unit-tested in tests/unit/matrix_column_fill.test.ts.

export interface FillSource {
  text: string;
  page: number;
  /** Where the text came from, shown next to the cell ("abstract", "highlight p. 4", …). */
  kind: string;
}

export interface FillResult {
  value: string;
  quote: string;
  page: number;
  sourceKind: string;
  /**
   * Share (0–100) of key words found in the quote: the question's key words for a sentence fill,
   * the model answer's key words for a model fill.
   */
  matchPct: number;
}

const STOP = new Set(
  'a an and are as at be by did do does for from has have how in into is it its of on or that the their them these this those to was were what when where which who whom whose why with within without paper study studies authors author use used using report reported'.split(
    ' '
  )
);

/** Lower-case content words with a light suffix strip, so "firms"/"firm" and "studied"/"study" meet. */
export function keyTerms(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 3 || STOP.has(raw)) continue;
    out.push(raw.replace(/(ies|ied)$/, 'y').replace(/(ing|ed|es|s)$/, '') || raw);
  }
  return out;
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9("'])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20 && s.length <= 600);
}

interface ScoredSentence {
  sentence: string;
  page: number;
  kind: string;
  hits: number;
  matchPct: number;
}

/** Sentences ranked by how many of the question's key terms they contain (ties: shorter first). */
export function rankSentences(question: string, sources: FillSource[]): ScoredSentence[] {
  const q = Array.from(new Set(keyTerms(question)));
  if (q.length === 0) return [];
  const out: ScoredSentence[] = [];
  for (const src of sources) {
    for (const sentence of splitSentences(src.text)) {
      const terms = new Set(keyTerms(sentence));
      let hits = 0;
      for (const t of q) if (terms.has(t)) hits++;
      if (hits > 0) out.push({ sentence, page: src.page, kind: src.kind, hits, matchPct: Math.round((hits / q.length) * 100) });
    }
  }
  return out.sort((a, b) => b.hits - a.hits || a.sentence.length - b.sentence.length);
}

/**
 * Built-in fill: the best sentence for the question, or null when no sentence shares at least
 * two key terms (one when the question has only one or two), so a cell is never filled with noise.
 */
export function fillColumnFromSources(question: string, sources: FillSource[]): FillResult | null {
  const qTerms = new Set(keyTerms(question));
  const need = qTerms.size <= 2 ? 1 : 2;
  const best = rankSentences(question, sources)[0];
  if (!best || best.hits < need) return null;
  return { value: best.sentence, quote: best.sentence, page: best.page, sourceKind: best.kind, matchPct: best.matchPct };
}

/** Prompt for the optional local-model fill: answer plus a verbatim quote, or NOT FOUND. */
export function buildColumnFillPrompt(label: string, question: string, sources: FillSource[]): { system: string; user: string } {
  const ranked = rankSentences(`${label} ${question}`, sources).slice(0, 8);
  const passages = (ranked.length ? ranked.map((r) => `(p. ${r.page}) ${r.sentence}`) : sources.slice(0, 3).map((s) => `(p. ${s.page}) ${s.text.slice(0, 700)}`)).join('\n');
  return {
    system:
      'You extract one fact from one research paper. Use only the passages given. Reply in exactly two lines:\nANSWER: <answer in at most 25 words>\nQUOTE: <the one sentence you used, copied word for word from the passages>\nIf the passages do not answer the question, reply exactly: NOT FOUND',
    user: `Column: ${label}\nQuestion: ${question || label}\n\nPassages:\n${passages}`,
  };
}

function squash(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Reads the model's reply. The answer is accepted only if its QUOTE occurs in the sources (ignoring
 * case and punctuation); otherwise it is returned as `unverified` so the UI can say so.
 */
export function parseColumnFillReply(
  reply: string,
  sources: FillSource[]
): { kind: 'answer'; result: FillResult } | { kind: 'not_found' } | { kind: 'unverified'; answer: string } {
  const text = reply.trim();
  if (/^not found\.?$/i.test(text) || /^answer:\s*not found/i.test(text)) return { kind: 'not_found' };
  const answer = /ANSWER:\s*([\s\S]*?)(?:\n\s*QUOTE:|$)/i.exec(text)?.[1]?.trim() ?? '';
  const quote = /QUOTE:\s*([\s\S]*)$/i.exec(text)?.[1]?.trim().replace(/^["“]|["”]$/g, '') ?? '';
  if (!answer) return { kind: 'unverified', answer: text.slice(0, 300) };
  const q = squash(quote);
  const answerTerms = new Set(keyTerms(answer));
  const quoteTerms = new Set(keyTerms(quote));
  let hits = 0;
  for (const t of answerTerms) if (quoteTerms.has(t)) hits++;
  // A real supporting quote is a sentence (6+ words) that shares at least one key word with the answer.
  if (q.split(' ').length >= 6 && hits > 0) {
    for (const src of sources) {
      // Pad with spaces so the quote must start and end on word boundaries.
      if (` ${squash(src.text)} `.includes(` ${q} `)) {
        return {
          kind: 'answer',
          result: { value: answer, quote, page: src.page, sourceKind: src.kind, matchPct: answerTerms.size ? Math.round((hits / answerTerms.size) * 100) : 0 },
        };
      }
    }
  }
  return { kind: 'unverified', answer };
}
