// Pure core for Sioyek-style reference portals (unit-tested, no DOM): finds in-text citation,
// figure, table, equation and section tokens; builds the paper's reference list from page text;
// and resolves a token to its reference entry or to the page line that holds its caption.

export interface TextItemBox {
  str: string;
  /** Left edge in PDF points. */
  x: number;
  /** Baseline in PDF points, measured from the page bottom (PDF.js transform[5]). */
  y: number;
  w: number;
  h: number;
}

export interface PageLine {
  page: number;
  text: string;
  /** Top of the line as a fraction of page height (0 = top). */
  top: number;
  /** Line height as a fraction of page height. */
  height: number;
}

export interface PageTextModel {
  page: number;
  lines: PageLine[];
}

export type RefToken =
  | { kind: 'cite-num'; nums: number[]; start: number; end: number; label: string }
  | { kind: 'cite-ay'; author: string; year: string; start: number; end: number; label: string }
  | { kind: 'figure' | 'table' | 'equation' | 'section'; id: string; start: number; end: number; label: string };

export interface RefEntry {
  num: number | null;
  text: string;
  page: number;
  top: number;
  firstAuthor: string;
  year: string;
}

export interface CaptionTarget {
  page: number;
  top: number;
  height: number;
  text: string;
}

/** Groups PDF.js text items into reading-order lines with page-relative geometry. */
export function groupItemsIntoLines(page: number, items: TextItemBox[], pageH: number): PageLine[] {
  const usable = items.filter((it) => it.str && it.str.trim().length > 0);
  usable.sort((a, b) => (Math.abs(b.y - a.y) > Math.max(2, Math.min(a.h, b.h) * 0.45) ? b.y - a.y : a.x - b.x));
  const lines: { y: number; h: number; parts: TextItemBox[] }[] = [];
  for (const it of usable) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) <= Math.max(2, Math.min(last.h, it.h || last.h) * 0.45)) {
      last.parts.push(it);
      last.h = Math.max(last.h, it.h);
    } else {
      lines.push({ y: it.y, h: it.h || 10, parts: [it] });
    }
  }
  const H = Math.max(1, pageH);
  return lines.map((ln) => {
    ln.parts.sort((a, b) => a.x - b.x);
    let text = '';
    let prevEnd = -Infinity;
    for (const p of ln.parts) {
      const gap = p.x - prevEnd;
      if (text && gap > Math.max(1.5, p.h * 0.18) && !/\s$/.test(text) && !/^\s/.test(p.str)) text += ' ';
      text += p.str;
      prevEnd = p.x + p.w;
    }
    return {
      page,
      text: text.replace(/\s+/g, ' ').trim(),
      top: Math.max(0, Math.min(1, (H - ln.y - ln.h) / H)),
      height: Math.max(0.004, Math.min(0.2, (ln.h * 1.25) / H)),
    };
  });
}

const NAME = "[A-Z\\u00C0-\\u024F][\\p{L}'’\\-]+";
const YEAR = '(?:19|20)\\d{2}[a-z]?';

function expandNums(body: string): number[] {
  const out: number[] = [];
  for (const part of body.split(',')) {
    const m = /^\s*(\d{1,3})\s*(?:[–—-]\s*(\d{1,3}))?\s*$/.exec(part);
    if (!m) return [];
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (b < a || b - a > 30) return [];
    for (let n = a; n <= b; n++) out.push(n);
  }
  return out;
}

/** Every citation / cross-reference token in `text`, in order. */
export function findTokens(text: string): RefToken[] {
  const out: RefToken[] = [];
  const push = (t: RefToken) => {
    if (!out.some((o) => t.start < o.end && o.start < t.end)) out.push(t);
  };

  for (const m of text.matchAll(/\[(\d{1,3}(?:\s*[–—,-]\s*\d{1,3})*)\]/g)) {
    const nums = expandNums(m[1]);
    if (nums.length > 0) push({ kind: 'cite-num', nums, start: m.index!, end: m.index! + m[0].length, label: m[0] });
  }

  const narrative = new RegExp(`(${NAME})(?:\\s+et\\s+al\\.?|\\s+(?:and|&)\\s+${NAME})?,?\\s+\\((${YEAR})\\)`, 'gu');
  for (const m of text.matchAll(narrative)) {
    push({ kind: 'cite-ay', author: m[1], year: m[2], start: m.index!, end: m.index! + m[0].length, label: m[0] });
  }

  const partRe = new RegExp(`(?:e\\.g\\.,?\\s*|see\\s+|cf\\.\\s*)?(${NAME})(?:[^;,()]{0,60}?)?,\\s*(${YEAR})`, 'u');
  for (const m of text.matchAll(/\(([^()]{4,240})\)/g)) {
    let offset = m.index! + 1;
    for (const part of m[1].split(';')) {
      const pm = partRe.exec(part);
      if (pm) {
        const lead = part.indexOf(pm[0]);
        const start = offset + Math.max(0, lead);
        push({ kind: 'cite-ay', author: pm[1], year: pm[2], start, end: start + pm[0].length, label: pm[0].trim() });
      }
      offset += part.length + 1;
    }
  }

  const xref: [RegExp, 'figure' | 'table' | 'equation' | 'section'][] = [
    [/\b(?:Figures?|Figs?\.)\s*(\d{1,3}[a-z]?)\b/g, 'figure'],
    [/\b(?:Tables?|Tab\.)\s*(\d{1,3}|[IVX]{1,6})\b/g, 'table'],
    [/\b(?:Equations?|Eqs?\.)\s*\(?(\d{1,3})\)?/g, 'equation'],
    [/(?:\bSections?|\bSec\.|§)\s*(\d{1,2}(?:\.\d{1,2})*)/g, 'section'],
  ];
  for (const [re, kind] of xref) {
    for (const m of text.matchAll(re)) {
      push({ kind, id: m[1], start: m.index!, end: m.index! + m[0].length, label: m[0] });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The token covering character `offset` of `text`, if any. */
export function tokenAt(text: string, offset: number): RefToken | null {
  return findTokens(text).find((t) => offset >= t.start && offset < t.end) ?? null;
}

const REF_HEADING = /^\s*(?:\d+\.?\s*)?(?:References|Bibliography|Works Cited|Literature Cited|Reference List|Sample reference list)\b/i;
const STOP_HEADING = /^\s*(?:Appendix|Appendices|Supplementary|Acknowledg)/i;

function leadingSurname(s: string): string {
  const m = new RegExp(`^(?:(?:van|von|de|der|den|da|di|le|la|du)\\s+)*(${NAME})`, 'u').exec(s.trim());
  return m ? m[1] : '';
}

/** Splits the reference section (last "References" heading to the end) into entries. */
export function buildReferenceList(pages: PageTextModel[]): RefEntry[] {
  const flat: PageLine[] = pages.flatMap((p) => p.lines);
  let startIdx = -1;
  for (let i = flat.length - 1; i >= 0; i--) {
    if (flat[i].text.length < 90 && REF_HEADING.test(flat[i].text)) {
      startIdx = i + 1;
      break;
    }
  }
  if (startIdx < 0) return [];
  const body: PageLine[] = [];
  for (let i = startIdx; i < flat.length; i++) {
    if (STOP_HEADING.test(flat[i].text) && flat[i].text.length < 60) break;
    if (/^Page \d+ of \d+$/.test(flat[i].text)) continue;
    body.push(flat[i]);
  }
  const numbered = body.filter((l) => /^\s*(?:\[\d{1,3}\]|\d{1,3}\.)\s+\S/.test(l.text)).length;
  const useNums = numbered >= Math.max(2, Math.floor(body.length * 0.15));
  const entries: RefEntry[] = [];
  const authorStart = new RegExp(`^(?:(?:van|von|de|der|den|da|di|le|la|du)\\s+)*${NAME},\\s+(?:[A-Z]\\.|[A-Z][a-z]+)`, 'u');
  for (const ln of body) {
    const numM = /^\s*(?:\[(\d{1,3})\]|(\d{1,3})\.)\s+(.*)$/.exec(ln.text);
    const startsNew = useNums ? Boolean(numM) : authorStart.test(ln.text) && (entries.length === 0 || /\b(?:19|20)\d{2}/.test(entries[entries.length - 1].text));
    if (startsNew) {
      const rest = useNums && numM ? numM[3] : ln.text;
      entries.push({
        num: useNums && numM ? Number(numM[1] ?? numM[2]) : null,
        text: ln.text,
        page: ln.page,
        top: ln.top,
        firstAuthor: leadingSurname(rest),
        year: '',
      });
    } else if (entries.length > 0) {
      const last = entries[entries.length - 1];
      last.text = /-$/.test(last.text) ? last.text.slice(0, -1) + ln.text : `${last.text} ${ln.text}`;
    }
  }
  for (const e of entries) e.year = /\b((?:19|20)\d{2}[a-z]?)\b/.exec(e.text)?.[1] ?? '';
  return entries;
}

function fold(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function resolveCitation(token: RefToken, refs: RefEntry[]): RefEntry[] {
  if (token.kind === 'cite-num') return token.nums.map((n) => refs.find((r) => r.num === n)).filter((r): r is RefEntry => Boolean(r));
  if (token.kind === 'cite-ay') {
    const a = fold(token.author);
    const byAuthor = refs.filter((r) => fold(r.firstAuthor) === a || fold(r.text).startsWith(a));
    const exact = byAuthor.filter((r) => r.year === token.year);
    if (exact.length > 0) return exact;
    return byAuthor.filter((r) => r.year.slice(0, 4) === token.year.slice(0, 4));
  }
  return [];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Finds the caption / heading / numbered line a figure, table, equation or section token points to. */
export function findCaptionTarget(
  token: Extract<RefToken, { kind: 'figure' | 'table' | 'equation' | 'section' }>,
  pages: PageTextModel[]
): CaptionTarget | null {
  const id = escapeRe(token.id);
  const lines = pages.flatMap((p) => p.lines);
  const tests: RegExp[] =
    token.kind === 'figure'
      ? [new RegExp(`^(?:Figure|Fig\\.?)\\s*${id}\\b\\s*[.:|—–-]`, 'i'), new RegExp(`^(?:Figure|Fig\\.?)\\s*${id}\\b`, 'i')]
      : token.kind === 'table'
        ? [new RegExp(`^(?:Table|Tab\\.)\\s*${id}\\b\\s*[.:|—–-]`, 'i'), new RegExp(`^(?:Table|Tab\\.)\\s*${id}\\b`, 'i')]
        : token.kind === 'equation'
          ? [new RegExp(`\\(\\s*${id}\\s*\\)\\s*$`)]
          : [new RegExp(`^${id}\\.?\\s+[A-Z\\u00C0-\\u024F]`)];
  for (const re of tests) {
    const hit = lines.find((l) => re.test(l.text) && (token.kind !== 'section' || l.text.length < 90));
    if (hit) return { page: hit.page, top: hit.top, height: hit.height, text: hit.text };
  }
  return null;
}

export interface LibraryDocLite {
  id: string;
  title: string;
  doi?: string | null;
  year?: number | null;
}

/** The library paper a reference entry points to (DOI match, else most title words + year). */
export function matchLibraryDoc(entry: RefEntry, docs: LibraryDocLite[]): LibraryDocLite | null {
  const doiM = /\b(10\.\d{4,9}\/[^\s,;]+[^\s,;.)])/i.exec(entry.text);
  if (doiM) {
    const want = doiM[1].toLowerCase();
    const hit = docs.find((d) => d.doi && d.doi.toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '') === want);
    if (hit) return hit;
  }
  const words = (s: string) => fold(s).match(/[a-z0-9]{3,}/g) ?? [];
  const entryWords = new Set(words(entry.text));
  let best: { d: LibraryDocLite; score: number } | null = null;
  for (const d of docs) {
    const tw = words(d.title);
    if (tw.length < 3) continue;
    const share = tw.filter((w) => entryWords.has(w)).length / tw.length;
    const yearOk = !d.year || !entry.year || String(d.year) === entry.year.slice(0, 4);
    if (share >= 0.8 && yearOk && (!best || share > best.score)) best = { d, score: share };
  }
  return best?.d ?? null;
}

/**
 * Decides whether a figure sits above or below its caption. Figures are graphics, so the
 * figure's side is the one with the larger text-free vertical gap next to the caption
 * (within `reach` of the page height). Ties go to "above", the common layout.
 */
export function figureSideOfCaption(
  captionTop: number,
  captionHeight: number,
  lines: { top: number; height: number }[],
  reach = 0.4,
): 'above' | 'below' {
  const captionBottom = captionTop + captionHeight;
  const aboveEdges = lines.filter((l) => l.top + l.height <= captionTop + 0.002).map((l) => l.top + l.height);
  const belowEdges = lines.filter((l) => l.top >= captionBottom - 0.002).map((l) => l.top);
  const gap = (edges: number[], from: number, dir: 1 | -1): number => {
    const sorted = edges.sort((a, b) => dir * (a - b));
    let prev = from;
    let best = 0;
    for (const e of sorted) {
      const d = Math.abs(e - prev);
      if (Math.abs(e - from) > reach) break;
      best = Math.max(best, d);
      prev = e;
    }
    return best;
  };
  const above = gap(aboveEdges, captionTop, -1);
  const below = gap(belowEdges, captionBottom, 1);
  return below > above + 0.01 ? 'below' : 'above';
}
