// Linter fixes (pure, unit-tested): sentence case and title case that keep {protected} text and
// acronyms, journal abbreviations from the user's own list, page ranges with an en dash, and DOI
// cleaning. Written for Folio from the general rules of English titling; no third-party rule data.

/** A run of title text: protected runs ({…} in BibTeX) are never changed. */
interface TitleRun {
  text: string;
  protectedRun: boolean;
}

/** Splits a title into plain and {protected} runs (braces kept in the protected text). */
export function splitProtected(title: string): TitleRun[] {
  const runs: TitleRun[] = [];
  let buf = '';
  let depth = 0;
  let start = 0;
  for (let i = 0; i < title.length; i++) {
    const ch = title[i];
    if (ch === '\\' && depth > 0) {
      i++;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) {
        if (buf) runs.push({ text: buf, protectedRun: false });
        buf = '';
        start = i;
      }
      depth++;
    } else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0) {
        runs.push({ text: title.slice(start, i + 1), protectedRun: true });
        continue;
      }
    }
    if (depth === 0) buf += ch;
  }
  if (buf) runs.push({ text: buf, protectedRun: false });
  if (depth > 0) {
    // An unclosed brace protects nothing: the rest stays plain text.
    const tail = title.slice(start);
    const last = runs[runs.length - 1];
    if (last && !last.protectedRun) last.text += tail;
    else runs.push({ text: tail, protectedRun: false });
  }
  return runs;
}

const MINOR_WORDS = new Set([
  'a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for', 'so', 'yet', 'as', 'at', 'by', 'in', 'of', 'off', 'on',
  'per', 'to', 'up', 'via', 'vs', 'vs.', 'from', 'into', 'onto', 'with', 'over', 'than', 'upon',
]);

/** Words whose casing carries meaning: acronyms (CEO, COVID-19), inner capitals (iPhone, ASReview), digits mixed with letters. */
export function isCasingSignificant(word: string): boolean {
  const core = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (core === 'I') return true;
  const letters = core.replace(/[^\p{L}]/gu, '');
  if (letters.length >= 2 && letters === letters.toUpperCase()) return true;
  // Plural acronyms (CEOs), inner capitals (iPhone, ASReview, McDonald, LaTeX) and letter-digit mixes (H2O, COVID-19).
  if (/^\p{Lu}{2,}s$/u.test(core)) return true;
  if (/\p{Ll}\p{Lu}/u.test(core) || /\p{Lu}{2}\p{Ll}/u.test(core)) return true;
  return /\p{L}/u.test(core) && /\p{N}/u.test(core);
}

interface CaseOptions {
  /** Words (any case) to keep exactly as written in the title, e.g. proper nouns. */
  keep?: string[];
}

function transformTitle(title: string, word: (w: string, ctx: { first: boolean; last: boolean; afterColon: boolean }) => string): string {
  const runs = splitProtected(title);
  // Index every word across plain runs so "first" and "last" are known.
  type Tok = { run: number; idx: number; text: string };
  const words: Tok[] = [];
  const pieces = runs.map((r, ri) => {
    if (r.protectedRun) {
      words.push({ run: ri, idx: -1, text: r.text });
      return [r.text];
    }
    const parts = r.text.split(/(\s+)/);
    parts.forEach((p, pi) => {
      if (p && !/^\s+$/.test(p)) words.push({ run: ri, idx: pi, text: p });
    });
    return parts;
  });
  let afterColon = false;
  words.forEach((w, wi) => {
    const isProtected = w.idx === -1;
    if (!isProtected) {
      pieces[w.run][w.idx] = word(w.text, { first: wi === 0, last: wi === words.length - 1, afterColon });
    }
    afterColon = /[:?!.—]$/.test(w.text) || /^[—–]$/.test(w.text);
  });
  return pieces.map((p) => p.join('')).join('');
}

function capFirst(w: string): string {
  return w.replace(/\p{L}/u, (c) => c.toUpperCase());
}

/**
 * Sentence case: lowercases ordinary words, keeps the first word, the first word after a colon,
 * {protected} runs, acronyms and inner-capital words, and the words in `keep`.
 */
export function toSentenceCaseProtected(title: string, opts: CaseOptions = {}): string {
  const keep = new Set((opts.keep ?? []).map((k) => k.toLowerCase()));
  const allCaps = !/\p{Ll}/u.test(title.replace(/\{[^}]*\}/g, '')) && /\p{Lu}{3}/u.test(title);
  return transformTitle(title, (w, ctx) => {
    const core = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (keep.has(core.toLowerCase())) return w;
    // An all-caps title has no reliable acronyms: treat every word as ordinary text.
    if (!allCaps && isCasingSignificant(w)) return w;
    const lower = w.toLowerCase();
    return ctx.first || ctx.afterColon ? capFirst(lower) : lower;
  });
}

/**
 * Title case: capitalises major words and hyphenated parts, keeps minor words (a, of, the, in…)
 * lowercase unless first, last or after a colon, and never touches protected runs or acronyms.
 */
export function toTitleCaseProtected(title: string, opts: CaseOptions = {}): string {
  const keep = new Set((opts.keep ?? []).map((k) => k.toLowerCase()));
  return transformTitle(title, (w, ctx) => {
    const core = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (keep.has(core.toLowerCase()) || isCasingSignificant(w)) return w;
    const lower = w.toLowerCase();
    if (!ctx.first && !ctx.last && !ctx.afterColon && MINOR_WORDS.has(core.toLowerCase())) return lower;
    return lower
      .split('-')
      .map((part, i) => (i > 0 && MINOR_WORDS.has(part.replace(/[^\p{L}]/gu, '')) ? part : capFirst(part)))
      .join('-');
  });
}

export interface JournalAbbreviation {
  full: string;
  abbr: string;
}

function journalKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Parses the user's list: one "Full Journal Name = Abbrev. J. Name" per line; # starts a comment. */
export function parseAbbreviationList(text: string): { entries: JournalAbbreviation[]; badLines: number[] } {
  const entries: JournalAbbreviation[] = [];
  const badLines: number[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    const eq = t.indexOf('=');
    const full = eq > 0 ? t.slice(0, eq).trim() : '';
    const abbr = eq > 0 ? t.slice(eq + 1).trim() : '';
    if (!full || !abbr) badLines.push(i + 1);
    else entries.push({ full, abbr });
  });
  return { entries, badLines };
}

export function formatAbbreviationList(entries: JournalAbbreviation[]): string {
  return entries.map((e) => `${e.full} = ${e.abbr}`).join('\n');
}

/** The abbreviation for a journal from the user's list (matching ignores case, accents, "&"/"and" and a leading "The"). */
export function abbreviateJournal(name: string, list: JournalAbbreviation[]): string | null {
  const k = journalKey(name);
  if (!k) return null;
  const hit = list.find((e) => journalKey(e.full) === k);
  return hit ? hit.abbr : null;
}

/** Normalises page ranges to an en dash ("101-118", "101 -- 118" → "101–118"); lists keep their commas. */
export function normalizePageRange(pages: string): string {
  const t = pages.trim();
  if (!t) return t;
  return t
    .split(/\s*,\s*/)
    .map((part) => part.replace(/^([A-Za-z]{0,3}\d+[A-Za-z]?)\s*(?:-{1,3}|[–—‒−])\s*([A-Za-z]{0,3}\d+[A-Za-z]?)$/, '$1–$2'))
    .join(', ');
}

const DOI_RE = /^10\.\d+(?:\.\d+)*\/\S+$/;

/**
 * Cleans a DOI: drops doi: / https://doi.org/ / dx.doi.org prefixes, URL escapes, spaces and
 * trailing punctuation. Returns null when what is left is not a DOI.
 */
export function cleanDoi(raw: string): string | null {
  let s = (raw || '').trim();
  if (!s) return null;
  try {
    if (/%[0-9a-f]{2}/i.test(s)) s = decodeURIComponent(s);
  } catch {
    // A stray "%" that is not an escape: keep the text as typed.
  }
  s = s
    .replace(/\s+/g, '')
    .replace(/^(?:doi:?|https?:\/\/(?:dx\.|www\.)?doi\.org\/|(?:dx\.|www\.)?doi\.org\/)/i, '')
    .replace(/^doi:/i, '')
    .replace(/[.,;:)\]}>'"]+$/, '');
  // Keep a closing parenthesis that belongs to the DOI, e.g. 10.1016/0006-2952(85)90001-2
  const opened = (raw.match(/\(/g) ?? []).length;
  const closed = (s.match(/\)/g) ?? []).length;
  if (opened > closed && /\)[.,;]*$/.test(raw.trim())) s += ')';
  return DOI_RE.test(s) ? s : null;
}
