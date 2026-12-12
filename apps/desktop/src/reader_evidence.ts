// Evidence spans for "jump to the evidence": a tool (the research copilot, fact-checker, brief…) asks
// the Reader to open a page and mark the exact sentence it quoted. The Reader paints the span when
// that page's text layer is ready and says so if the sentence cannot be found on the page.
import type { DocRecord } from './bridge';
import { activePdfId } from './pdf_file_details';

export interface EvidenceTarget {
  readonly libraryId: string;
  readonly docId: string;
  readonly pdfId?: string;
}

export function evidenceTarget(libraryId: string, doc: DocRecord): EvidenceTarget {
  return { libraryId, docId: doc.id, pdfId: activePdfId(doc) };
}

export interface PendingEvidence extends EvidenceTarget {
  page: number;
  quote: string;
  /** Set once the Reader has painted or reported the span, so it scrolls and toasts only once. */
  reported: boolean;
}

const pending = new Map<string, PendingEvidence>();

export function setPendingEvidence(target: EvidenceTarget, page: number, quote: string): void {
  const q = quote.replace(/\s+/g, ' ').trim();
  pending.delete(target.docId);
  if (!target.libraryId || !target.docId || !q) return;
  pending.set(target.docId, { ...target, page: Math.max(1, Math.floor(page) || 1), quote: q, reported: false });
}

/** A late paint callback must neither read nor clear a newer Reader's quote. */
export function getPendingEvidence(target: EvidenceTarget): PendingEvidence | undefined {
  const mark = pending.get(target.docId);
  if (mark && mark.libraryId === target.libraryId && mark.pdfId === target.pdfId) return mark;
}

export function clearPendingEvidence(target: EvidenceTarget): void {
  if (getPendingEvidence(target)) pending.delete(target.docId);
}

export function discardSupersededEvidence(target: EvidenceTarget): void {
  if (!getPendingEvidence(target)) pending.delete(target.docId);
}

export type EvidenceMatchKind = 'exact' | 'approximate' | 'partial';

export interface EvidenceSpan {
  /** Offsets into the original page text (end exclusive). */
  start: number;
  end: number;
  kind: EvidenceMatchKind;
}

interface NormText {
  text: string;
  /** map[i] = index in the original string of normalised char i. */
  map: number[];
}

const FUNCTION_WORDS = new Set(['that', 'this', 'these', 'those', 'with', 'from', 'have', 'were', 'which', 'their', 'there', 'than', 'then', 'into', 'when', 'where', 'while', 'also', 'such', 'been', 'being', 'they', 'them', 'what', 'about']);

const LIGATURES: Record<string, string> = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl' };

/**
 * Lower-cases, folds ligatures and curly quotes, joins words hyphenated across a line break, drops
 * punctuation and collapses whitespace, keeping a map back to the original offsets.
 */
export function normalizeForMatch(src: string): NormText {
  const out: string[] = [];
  const map: number[] = [];
  let lastSpace = true;
  for (let i = 0; i < src.length; i++) {
    let ch = src[i];
    // "infor- mation" / "infor-\nmation": drop the hyphen and the break.
    if ((ch === '-' || ch === '­') && i > 0 && /[a-z]/i.test(src[i - 1])) {
      let j = i + 1;
      let sawBreak = false;
      while (j < src.length && /\s/.test(src[j])) {
        sawBreak = true;
        j++;
      }
      if (sawBreak && j < src.length && /[a-z]/.test(src[j])) {
        i = j - 1;
        continue;
      }
      if (ch === '­') continue;
    }
    const lig = LIGATURES[ch];
    if (lig) {
      for (const c of lig) {
        out.push(c);
        map.push(i);
      }
      lastSpace = false;
      continue;
    }
    ch = ch.toLowerCase();
    if (/[‘’“”"'`]/.test(ch)) continue;
    if (/[\s.,;:!?()[\]{}–—…-]/.test(ch)) {
      if (!lastSpace) {
        out.push(' ');
        map.push(i);
        lastSpace = true;
      }
      continue;
    }
    out.push(ch);
    map.push(i);
    lastSpace = false;
  }
  while (out.length && out[out.length - 1] === ' ') {
    out.pop();
    map.pop();
  }
  return { text: out.join(''), map };
}

function toOriginal(n: NormText, nStart: number, nEnd: number): { start: number; end: number } {
  const start = n.map[nStart] ?? 0;
  const end = (n.map[Math.max(nStart, nEnd - 1)] ?? start) + 1;
  return { start, end };
}

/** Finds `words` as a whole-word phrase in `hay` (normalised), from `from`. */
function findPhrase(hay: string, words: string[], from = 0): number {
  const phrase = words.join(' ');
  let pos = hay.indexOf(phrase, from);
  while (pos >= 0) {
    const before = pos === 0 || hay[pos - 1] === ' ';
    const after = pos + phrase.length === hay.length || hay[pos + phrase.length] === ' ';
    if (before && after) return pos;
    pos = hay.indexOf(phrase, pos + 1);
  }
  return -1;
}

/**
 * Locates a quoted sentence in a page's text. Tries an exact (normalised) match first; then anchors
 * the quote's first and last few words and spans between them ("approximate"); finally falls back to
 * the longest run of 4+ consecutive quote words found on the page ("partial"). Returns null when not
 * even 4 consecutive words match, so callers never mark a made-up location.
 */
export function locateEvidenceSpan(pageText: string, quote: string): EvidenceSpan | null {
  const page = normalizeForMatch(pageText);
  const q = normalizeForMatch(quote.replace(/^[\s….]+|[\s…]+$/g, ''));
  if (!page.text || !q.text) return null;

  const exact = findPhrase(page.text, q.text.split(' '));
  if (exact >= 0) return { ...toOriginal(page, exact, exact + q.text.length), kind: 'exact' };

  const words = q.text.split(' ').filter(Boolean);
  if (words.length < 4) return null;

  const k = Math.min(6, Math.max(4, Math.floor(words.length / 3)));
  const headPos = findPhrase(page.text, words.slice(0, k));
  if (headPos >= 0) {
    const tail = words.slice(-k);
    const tailPos = findPhrase(page.text, tail, headPos);
    const tailEnd = tailPos + tail.join(' ').length;
    if (tailPos >= 0 && tailEnd - headPos <= q.text.length * 1.6 + 40) {
      return { ...toOriginal(page, headPos, tailEnd), kind: 'approximate' };
    }
  }

  for (let len = Math.min(words.length - 1, 14); len >= 4; len--) {
    for (let i = 0; i + len <= words.length; i++) {
      const run = words.slice(i, i + len);
      // A partial mark needs at least two content words, so "and the results of the" never counts.
      if (run.filter((w) => w.length >= 4 && !FUNCTION_WORDS.has(w)).length < 2) continue;
      const pos = findPhrase(page.text, run);
      if (pos >= 0) return { ...toOriginal(page, pos, pos + run.join(' ').length), kind: 'partial' };
    }
  }
  return null;
}
