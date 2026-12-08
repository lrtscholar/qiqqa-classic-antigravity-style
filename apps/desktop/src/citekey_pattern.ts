// JabRef-style key patterns for citekeys and PDF file names, e.g. "[auth][year][shorttitle]" or
// "[auth:upper]_[year]_[veryshorttitle]". Pure module (unit-tested in Node).

export interface KeyPatternFields {
  authors: string;
  year: number | null;
  title: string;
  venue: string;
  pages?: string;
  volume?: string;
  doi?: string | null;
  citekey?: string;
}

export const KEY_PATTERN_PRESETS: { pattern: string; label: string }[] = [
  { pattern: '[auth][year][shorttitle]', label: 'smith2026CausalInferenceScale' },
  { pattern: '[auth][year]', label: 'smith2026' },
  { pattern: '[auth]_[year]_[venue]', label: 'smith_2026_AMJ' },
  { pattern: '[auth:upper][year][veryshorttitle]', label: 'SMITH2026Causal' },
  { pattern: '[authEtAl][year]', label: 'smithetal2026 / smithjones2026' },
  { pattern: '[authors2][shortyear]', label: 'smithjones26' },
];

export const FILE_NAME_PRESETS: { pattern: string; label: string }[] = [
  { pattern: '[auth] - [year] - [title]', label: 'Smith - 2026 - Causal inference at scale' },
  { pattern: '[auth]_[year]_[shorttitle]', label: 'Smith_2026_Causal inference scale' },
  { pattern: '[citekey]', label: 'smith2026causal' },
  { pattern: '[year] [venue] [auth]', label: '2026 AMJ Smith' },
];

export const KEY_PATTERN_TOKENS = [
  '[auth]', '[authors]', '[authEtAl]', '[authors2]', '[authorsN]', '[year]', '[shortyear]', '[title]',
  '[shorttitle]', '[veryshorttitle]', '[venue]', '[journal]', '[firstpage]', '[volume]', '[citekey]',
];

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'for', 'with', 'from', 'into', 'over', 'under', 'across', 'towards',
  'using', 'on', 'in', 'at', 'to', 'by', 'as', 'is', 'are', 'its', 'via', 'how', 'why', 'what', 'when',
]);

function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[øØ]/g, 'o');
}

/** Family names from "Family, Given; Family, Given" or "Given Family and Given Family". */
export function familyNames(authors: string): string[] {
  const raw = authors.trim();
  if (!raw) return [];
  let parts: string[];
  if (raw.includes(';')) parts = raw.split(';');
  else if (/\s(and|&)\s/i.test(raw)) parts = raw.split(/\s+(?:and|&)\s+/i);
  else {
    const bits = raw.split(',').map((b) => b.trim()).filter(Boolean);
    // "Ada Lovelace, Alan Turing" (every part has two or more words) vs "Lovelace, Ada".
    parts = bits.every((b) => b.split(/\s+/).length >= 2) ? bits : [raw];
  }
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (p.includes(',')) return p.split(',')[0].trim();
      const words = p.split(/\s+/);
      // Keep particles such as "van der" with the surname.
      let i = words.length - 1;
      while (i > 0 && /^(van|von|der|de|den|del|della|di|da|du|la|le)$/i.test(words[i - 1])) i--;
      return words.slice(i).join(' ');
    })
    .map((f) => fold(f).replace(/[^A-Za-z0-9]/g, ''))
    .filter(Boolean);
}

function titleWords(title: string): string[] {
  return fold(title)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

function applyModifier(v: string, mod: string): string {
  switch (mod) {
    case 'lower':
      return v.toLowerCase();
    case 'upper':
      return v.toUpperCase();
    case 'capitalize':
      return v.replace(/\b\w/g, (c) => c.toUpperCase());
    case 'abbr':
      return v
        .split(/[\s_]+/)
        .filter(Boolean)
        .map((w) => w[0])
        .join('');
    default:
      return v;
  }
}

function tokenValue(token: string, f: KeyPatternFields, forFileName: boolean): string | null {
  const fam = familyNames(f.authors);
  const words = titleWords(f.title);
  const sig = words.filter((w) => !STOP_WORDS.has(w.toLowerCase()));
  const joinWords = (ws: string[]) => (forFileName ? ws.join(' ') : ws.join(''));
  const m = /^authors(\d+)$/.exec(token);
  if (m) {
    const n = Number(m[1]);
    return fam.slice(0, n).join('') + (fam.length > n ? 'EtAl' : '');
  }
  switch (token) {
    case 'auth':
      return fam[0] ?? 'Anon';
    case 'authors':
      return fam.join('');
    case 'authEtAl':
      return fam.length === 0 ? 'Anon' : fam.length === 1 ? fam[0] : fam.length === 2 ? fam[0] + fam[1] : `${fam[0]}EtAl`;
    case 'year':
      return f.year ? String(f.year) : 'nd';
    case 'shortyear':
      return f.year ? String(f.year).slice(-2) : 'nd';
    case 'title':
      return forFileName ? fold(f.title).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() : words.map((w) => w[0].toUpperCase() + w.slice(1)).join('');
    case 'shorttitle':
      return joinWords(sig.slice(0, 3).map((w, i) => (forFileName || i === 0 ? w : w[0].toUpperCase() + w.slice(1))));
    case 'veryshorttitle':
      return sig[0] ?? words[0] ?? 'untitled';
    case 'venue':
    case 'journal': {
      const vw = titleWords(f.venue).filter((w) => !STOP_WORDS.has(w.toLowerCase()));
      return vw.length > 1 ? vw.map((w) => w[0]).join('') : (vw[0] ?? '');
    }
    case 'firstpage':
      return (f.pages ?? '').split(/[-–—]/)[0].trim();
    case 'volume':
      return (f.volume ?? '').trim();
    case 'citekey':
      return f.citekey ?? '';
    default:
      return null;
  }
}

/** Unknown tokens in a pattern, so the UI can flag typos before applying. */
export function unknownPatternTokens(pattern: string): string[] {
  const bad: string[] = [];
  for (const m of pattern.matchAll(/\[([^\]]+)\]/g)) {
    const [name] = m[1].split(':');
    if (tokenValue(name, { authors: 'A', year: 2000, title: 'T', venue: 'V' }, false) === null) bad.push(m[0]);
  }
  return bad;
}

/**
 * Expands a pattern. Citekeys keep only [A-Za-z0-9_:-]; file names keep spaces and most
 * punctuation but never path separators or characters Windows forbids.
 */
export function expandKeyPattern(pattern: string, f: KeyPatternFields, opts: { forFileName?: boolean } = {}): string {
  const forFileName = !!opts.forFileName;
  const out = pattern.replace(/\[([^\]]+)\]/g, (whole, inner: string) => {
    const [name, ...mods] = inner.split(':');
    const v = tokenValue(name, f, forFileName);
    if (v === null) return whole;
    // Citekey default: the first author lower-case, as JabRef does for [auth] in most presets.
    const base = !forFileName && mods.length === 0 && /^(auth|authors|authEtAl|authors\d+)$/.test(name) ? v.toLowerCase() : v;
    return mods.reduce(applyModifier, base);
  });
  if (forFileName) {
    return out
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 150)
      .replace(/[. ]+$/, '');
  }
  return out.replace(/[^A-Za-z0-9_:-]/g, '');
}

/** Makes `key` unique against `used` (case-insensitive) with JabRef's a, b, c… suffixes. */
export function uniqueKey(key: string, used: Set<string>): string {
  const base = key || 'ref';
  let candidate = base;
  for (let i = 0; used.has(candidate.toLowerCase()); i++) {
    candidate = base + (i < 26 ? String.fromCharCode(97 + i) : `${Math.floor(i / 26)}${String.fromCharCode(97 + (i % 26))}`);
  }
  used.add(candidate.toLowerCase());
  return candidate;
}
