// Bibliography file parsers for import by drop, picker or paste: BibTeX/BibLaTeX, RIS, CSL-JSON,
// PubMed MEDLINE (.nbib) and EndNote XML. Pure functions with no DOM, so unit tests run in Node.
// Fields a file does not carry stay empty: nothing is guessed or filled in.

export type BibFormat = 'bibtex' | 'ris' | 'csl-json' | 'nbib' | 'endnote-xml';

export interface ParsedBibRecord {
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  doi: string;
  abstract_text: string;
  entryType?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  publisher?: string;
  isbn?: string;
  pmid?: string;
  url?: string;
  keywords?: string[];
  citekey?: string;
  /** BibTeX: the entry's raw fields (lower-case names), kept for lossless item data (csl_formats.ts). */
  bibFields?: Record<string, string>;
  /** RIS: the record's tags and values, kept for lossless item data. */
  risTags?: Record<string, string[]>;
  /** CSL-JSON: the item as read from the file. */
  cslRaw?: Record<string, unknown>;
}

export const BIB_FORMAT_LABELS: Record<BibFormat, string> = {
  bibtex: 'BibTeX',
  ris: 'RIS',
  'csl-json': 'CSL-JSON',
  nbib: 'PubMed (.nbib)',
  'endnote-xml': 'EndNote XML',
};

/** File extensions the library accepts as bibliography files (lower case, no dot). */
export const BIB_FILE_EXTENSIONS = ['bib', 'bibtex', 'ris', 'json', 'nbib', 'medline', 'xml', 'txt'];

function cleanDoi(raw: string): string {
  const m = /(10\.\d{4,9}\/\S+)/i.exec(raw.trim());
  return m ? m[1].replace(/[.,;]+$/, '') : '';
}

function yearOf(raw: string | number | null | undefined): number | null {
  const m = /(\d{4})/.exec(String(raw ?? ''));
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 1000 && y <= 2999 ? y : null;
}

function nonEmpty(v: string | undefined): string | undefined {
  const t = (v ?? '').trim();
  return t ? t : undefined;
}

/** Picks the format from the file name first, then from the text itself. */
export function detectBibFormat(text: string, fileName = ''): BibFormat | null {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  const t = text.trimStart();
  if (ext === 'bib' || ext === 'bibtex') return 'bibtex';
  if (ext === 'ris') return 'ris';
  if (ext === 'nbib' || ext === 'medline') return 'nbib';
  if (ext === 'json' && (t.startsWith('[') || t.startsWith('{'))) return 'csl-json';
  if (ext === 'xml' && /<records?\b|<xml>/i.test(t)) return 'endnote-xml';
  if (t.startsWith('[') || t.startsWith('{')) return 'csl-json';
  if (/^(<\?xml[^>]*>\s*)?<xml>\s*<records>/i.test(t) || /<record>[\s\S]*<ref-type/i.test(t)) return 'endnote-xml';
  if (/^PMID-\s*\d+/m.test(t)) return 'nbib';
  if (/^TY\s{1,2}-/m.test(t)) return 'ris';
  if (/@\w+\s*[{(]/.test(t)) return 'bibtex';
  return null;
}

/** Parses any supported format; returns the format found and its records. */
export function parseBibliographyText(text: string, fileName = ''): { format: BibFormat | null; records: ParsedBibRecord[] } {
  const format = detectBibFormat(text, fileName);
  switch (format) {
    case 'bibtex':
      return { format, records: parseBibtexRecords(text) };
    case 'ris':
      return { format, records: parseRisRecords(text) };
    case 'csl-json':
      return { format, records: parseCslJsonRecords(text) };
    case 'nbib':
      return { format, records: parseNbibRecords(text) };
    case 'endnote-xml':
      return { format, records: parseEndnoteXmlRecords(text) };
    default:
      return { format: null, records: [] };
  }
}

// ---------------------------------------------------------------------------- BibTeX

const LATEX_ACCENTS: Record<string, Record<string, string>> = {
  "'": { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', y: 'ý', c: 'ć', n: 'ń', s: 'ś', z: 'ź', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú' },
  '`': { a: 'à', e: 'è', i: 'ì', o: 'ò', u: 'ù', A: 'À', E: 'È' },
  '"': { a: 'ä', e: 'ë', i: 'ï', o: 'ö', u: 'ü', y: 'ÿ', A: 'Ä', E: 'Ë', O: 'Ö', U: 'Ü' },
  '^': { a: 'â', e: 'ê', i: 'î', o: 'ô', u: 'û', A: 'Â', E: 'Ê' },
  '~': { a: 'ã', n: 'ñ', o: 'õ', A: 'Ã', N: 'Ñ', O: 'Õ' },
  c: { c: 'ç', C: 'Ç', s: 'ş', S: 'Ş' },
  v: { c: 'č', s: 'š', z: 'ž', r: 'ř', e: 'ě', C: 'Č', S: 'Š', Z: 'Ž' },
};

/** Turns common LaTeX escapes into Unicode and drops protective braces. */
export function latexToText(s: string): string {
  return s
    .replace(/\\([`'"^~cv])\s*\{?\\?([A-Za-z])\}?/g, (m, acc: string, ch: string) => LATEX_ACCENTS[acc]?.[ch] ?? m)
    .replace(/\\(ss)\b\s*/g, 'ß')
    .replace(/\\(o|O)\b\s*/g, (_m, c: string) => (c === 'o' ? 'ø' : 'Ø'))
    .replace(/\\(aa|AA)\b\s*/g, (_m, c: string) => (c === 'aa' ? 'å' : 'Å'))
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\\_/g, '_')
    .replace(/\\textendash\b\s*|--/g, '–')
    .replace(/\\(?:emph|textit|textbf|textsc|mkbibemph)\s*\{([^{}]*)\}/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Reads `key = value` pairs from the body of one BibTeX entry, honouring nested braces and quotes. */
function readBibFields(body: string, strings: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  let i = 0;
  const n = body.length;
  const skipWs = () => {
    while (i < n && /[\s,]/.test(body[i])) i++;
  };
  while (i < n) {
    skipWs();
    const km = /^([A-Za-z][\w:.+-]*)\s*=\s*/.exec(body.slice(i));
    if (!km) break;
    const key = km[1].toLowerCase();
    i += km[0].length;
    const parts: string[] = [];
    for (;;) {
      while (i < n && /\s/.test(body[i])) i++;
      if (body[i] === '{') {
        let depth = 0;
        const start = i + 1;
        for (; i < n; i++) {
          if (body[i] === '\\') {
            i++;
            continue;
          }
          if (body[i] === '{') depth++;
          else if (body[i] === '}' && --depth === 0) break;
        }
        parts.push(body.slice(start, i));
        i++;
      } else if (body[i] === '"') {
        let depth = 0;
        const start = ++i;
        for (; i < n; i++) {
          if (body[i] === '\\') {
            i++;
            continue;
          }
          if (body[i] === '{') depth++;
          else if (body[i] === '}') depth--;
          else if (body[i] === '"' && depth === 0) break;
        }
        parts.push(body.slice(start, i));
        i++;
      } else {
        const m = /^[\w.:-]+/.exec(body.slice(i));
        if (!m) break;
        parts.push(strings[m[0].toLowerCase()] ?? m[0]);
        i += m[0].length;
      }
      while (i < n && /\s/.test(body[i])) i++;
      if (body[i] === '#') {
        i++;
        continue;
      }
      break;
    }
    out[key] = parts.join('');
  }
  return out;
}

/** Splits a BibTeX `author` field into display names ("Family, Given"). */
export function splitBibtexNames(raw: string): string[] {
  const names: string[] = [];
  let depth = 0;
  let cur = '';
  const words = raw.split(/(\s+)/);
  for (const w of words) {
    for (const ch of w) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
    if (depth === 0 && /^and$/i.test(w.trim()) && cur.trim()) {
      names.push(cur.trim());
      cur = '';
      continue;
    }
    cur += w;
  }
  if (cur.trim()) names.push(cur.trim());
  return names.map((n) => latexToText(n)).filter((n) => n && n.toLowerCase() !== 'others');
}

export function parseBibtexRecords(text: string): ParsedBibRecord[] {
  const out: ParsedBibRecord[] = [];
  const strings: Record<string, string> = {
    jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June',
    jul: 'July', aug: 'August', sep: 'September', oct: 'October', nov: 'November', dec: 'December',
  };
  const re = /@(\w+)\s*([{(])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const type = m[1].toLowerCase();
    const open = m[2];
    // Find the matching close: braces always nest; for @type( ... ) the outer ")" counts only
    // outside braces.
    let braces = open === '{' ? 1 : 0;
    let parens = open === '(' ? 1 : 0;
    let j = re.lastIndex;
    for (; j < text.length && braces + parens > 0; j++) {
      const ch = text[j];
      if (ch === '\\') {
        j++;
        continue;
      }
      if (ch === '{') braces++;
      else if (ch === '}') braces--;
      else if (open === '(' && braces === 0 && ch === '(') parens++;
      else if (open === '(' && braces === 0 && ch === ')') parens--;
    }
    const inner = text.slice(re.lastIndex, j - 1);
    re.lastIndex = j;
    if (type === 'comment' || type === 'preamble') continue;
    if (type === 'string') {
      Object.assign(strings, readBibFields(inner, strings));
      continue;
    }
    const comma = inner.indexOf(',');
    const citekey = comma >= 0 ? inner.slice(0, comma).trim() : '';
    const f = readBibFields(comma >= 0 ? inner.slice(comma + 1) : inner, strings);
    const title = latexToText(f.title ?? '');
    if (!title) continue;
    const authorsRaw = f.author ?? f.editor ?? '';
    out.push({
      title,
      authors: authorsRaw ? splitBibtexNames(authorsRaw) : [],
      year: yearOf(f.year ?? f.date),
      venue: latexToText(f.journal ?? f.journaltitle ?? f.booktitle ?? f.series ?? ''),
      doi: cleanDoi(f.doi ?? ''),
      abstract_text: latexToText(f.abstract ?? ''),
      entryType: type,
      volume: nonEmpty(f.volume),
      issue: nonEmpty(f.number ?? f.issue),
      pages: nonEmpty(f.pages ? latexToText(f.pages) : undefined),
      publisher: nonEmpty(latexToText(f.publisher ?? f.institution ?? f.school ?? '')),
      isbn: nonEmpty(f.isbn),
      pmid: nonEmpty(f.pmid),
      url: nonEmpty(f.url),
      keywords: f.keywords
        ? latexToText(f.keywords)
            .split(/[;,]/)
            .map((k) => k.trim())
            .filter(Boolean)
        : undefined,
      citekey: citekey || undefined,
      bibFields: f,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------- RIS

const RIS_TYPES: Record<string, string> = {
  JOUR: 'article', JFULL: 'article', MGZN: 'article', NEWS: 'article', BOOK: 'book', EBOOK: 'book',
  CHAP: 'incollection', ECHAP: 'incollection', CONF: 'inproceedings', CPAPER: 'inproceedings',
  THES: 'phdthesis', RPRT: 'techreport', ELEC: 'misc', GEN: 'misc',
};

export function parseRisRecords(text: string): ParsedBibRecord[] {
  const out: ParsedBibRecord[] = [];
  let cur: Record<string, string[]> | null = null;
  let lastTag = '';
  const flush = () => {
    if (!cur) return;
    const g = (...tags: string[]) => tags.map((t) => cur![t]?.[0]).find((v) => v && v.trim())?.trim() ?? '';
    const title = g('TI', 'T1', 'CT', 'BT');
    if (title) {
      const sp = g('SP');
      const ep = g('EP');
      out.push({
        title,
        authors: [...(cur.AU ?? []), ...(cur.A1 ?? [])].map((a) => a.trim()).filter(Boolean),
        year: yearOf(g('PY', 'Y1', 'DA')),
        venue: g('JO', 'JF', 'T2', 'JA', 'J2', 'SE'),
        doi: cleanDoi(g('DO') || (cur.UR ?? []).find((u) => /doi\.org\//i.test(u)) || ''),
        abstract_text: g('AB', 'N2'),
        entryType: RIS_TYPES[g('TY')] ?? 'misc',
        volume: nonEmpty(g('VL')),
        issue: nonEmpty(g('IS')),
        pages: sp ? (ep && ep !== sp ? `${sp}–${ep}` : sp) : undefined,
        publisher: nonEmpty(g('PB')),
        isbn: nonEmpty(g('SN')),
        url: nonEmpty(g('UR', 'L2')),
        keywords: (cur.KW ?? []).map((k) => k.trim()).filter(Boolean),
        risTags: cur,
      });
    }
    cur = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/.exec(raw);
    if (m) {
      const [, tag, val] = m;
      if (tag === 'TY') {
        flush();
        cur = { TY: [val.trim()] };
      } else if (tag === 'ER') {
        flush();
      } else if (cur) {
        (cur[tag] ??= []).push(val);
      }
      lastTag = tag;
    } else if (cur && lastTag && raw.trim() && cur[lastTag]) {
      // Continuation line (some exporters wrap long abstracts).
      const arr = cur[lastTag];
      arr[arr.length - 1] = `${arr[arr.length - 1]} ${raw.trim()}`;
    }
  }
  flush();
  return out;
}

// ---------------------------------------------------------------------------- CSL-JSON

function cslName(a: Record<string, unknown>): string {
  const family = String(a.family ?? '').trim();
  const given = String(a.given ?? '').trim();
  if (family && given) return `${family}, ${given}`;
  return family || String(a.literal ?? '').trim();
}

export function cslItemToRecord(it: Record<string, unknown>): ParsedBibRecord | null {
  const titleRaw = Array.isArray(it.title) ? it.title[0] : it.title;
  const title = String(titleRaw ?? '').trim();
  if (!title) return null;
  const venueRaw = Array.isArray(it['container-title']) ? it['container-title'][0] : it['container-title'];
  const issued = (it.issued ?? it['published-print'] ?? it['published-online']) as
    | { 'date-parts'?: (number | string)[][]; raw?: string; literal?: string }
    | undefined;
  const year = yearOf(issued?.['date-parts']?.[0]?.[0] ?? issued?.raw ?? issued?.literal);
  const authors = (Array.isArray(it.author) ? (it.author as Record<string, unknown>[]) : []).map(cslName).filter(Boolean);
  const kw = typeof it.keyword === 'string' ? it.keyword.split(/[;,]/).map((k) => k.trim()).filter(Boolean) : undefined;
  const isbnRaw = Array.isArray(it.ISBN) ? it.ISBN[0] : it.ISBN;
  return {
    title: title.replace(/\s+/g, ' '),
    authors,
    year,
    venue: String(venueRaw ?? '').trim(),
    doi: cleanDoi(String(it.DOI ?? '')),
    abstract_text: String(it.abstract ?? '').replace(/<[^>]+>/g, '').trim(),
    entryType: String(it.type ?? '') || undefined,
    volume: nonEmpty(it.volume == null ? '' : String(it.volume)),
    issue: nonEmpty(it.issue == null ? '' : String(it.issue)),
    pages: nonEmpty(String(it.page ?? '').replace(/-/g, '–')),
    publisher: nonEmpty(String(it.publisher ?? '')),
    isbn: nonEmpty(String(isbnRaw ?? '')),
    pmid: nonEmpty(String(it.PMID ?? '')),
    url: nonEmpty(String(it.URL ?? '')),
    keywords: kw,
    citekey: nonEmpty(String(it['citation-key'] ?? it.id ?? '')),
    cslRaw: it,
  };
}

export function parseCslJsonRecords(text: string): ParsedBibRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const items = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : [];
  return items
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map(cslItemToRecord)
    .filter((r): r is ParsedBibRecord => r !== null);
}

// ---------------------------------------------------------------------------- PubMed MEDLINE (.nbib)

export function parseNbibRecords(text: string): ParsedBibRecord[] {
  const out: ParsedBibRecord[] = [];
  const blocks = text.split(/\r?\n\s*\r?\n(?=PMID-)/);
  for (const block of blocks) {
    const fields: [string, string][] = [];
    for (const raw of block.split(/\r?\n/)) {
      const m = /^([A-Z]{2,4})\s*-\s(.*)$/.exec(raw);
      if (m) fields.push([m[1], m[2].trim()]);
      else if (/^\s{4,}\S/.test(raw) && fields.length) fields[fields.length - 1][1] += ` ${raw.trim()}`;
    }
    if (!fields.length) continue;
    const all = (tag: string) => fields.filter(([t]) => t === tag).map(([, v]) => v);
    const one = (...tags: string[]) => tags.map((t) => all(t)[0]).find(Boolean) ?? '';
    const title = one('TI', 'BTI').replace(/\.$/, '');
    if (!title) continue;
    const ids = [...all('LID'), ...all('AID')];
    const doiId = ids.find((v) => /\[doi\]/i.test(v)) ?? '';
    const fau = all('FAU');
    out.push({
      title,
      authors: fau.length ? fau : all('AU'),
      year: yearOf(one('DP', 'DEP')),
      venue: one('JT', 'TA'),
      doi: cleanDoi(doiId.replace(/\s*\[doi\]/i, '')),
      abstract_text: one('AB'),
      entryType: 'article',
      volume: nonEmpty(one('VI')),
      issue: nonEmpty(one('IP')),
      pages: nonEmpty(one('PG').replace(/-/g, '–')),
      publisher: nonEmpty(one('PB')),
      isbn: nonEmpty(one('ISBN')),
      pmid: nonEmpty(one('PMID')),
      keywords: [...all('OT'), ...all('MH').map((h) => h.replace(/^\*/, '').split('/')[0])].filter(Boolean),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------- EndNote XML

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function xmlAll(src: string, tag: string): string[] {
  const re = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'gi');
  return Array.from(src.matchAll(re), (m) => m[1]);
}

function xmlFirst(src: string, tag: string): string {
  const v = xmlAll(src, tag)[0];
  return v === undefined ? '' : decodeXml(v);
}

const ENDNOTE_TYPES: Record<string, string> = {
  'Journal Article': 'article', Book: 'book', 'Book Section': 'incollection', 'Conference Proceedings': 'inproceedings',
  'Conference Paper': 'inproceedings', Thesis: 'phdthesis', Report: 'techreport',
};

export function parseEndnoteXmlRecords(text: string): ParsedBibRecord[] {
  const out: ParsedBibRecord[] = [];
  for (const rec of xmlAll(text, 'record')) {
    const titles = xmlAll(rec, 'titles')[0] ?? '';
    const title = xmlFirst(titles, 'title');
    if (!title) continue;
    const contributors = xmlAll(rec, 'authors')[0] ?? '';
    const authors = xmlAll(contributors, 'author').map(decodeXml).filter(Boolean);
    const periodical = xmlAll(rec, 'periodical')[0] ?? '';
    const dates = xmlAll(rec, 'dates')[0] ?? '';
    const typeName = /<ref-type[^>]*\bname="([^"]+)"/i.exec(rec)?.[1] ?? '';
    const keywords = xmlAll(xmlAll(rec, 'keywords')[0] ?? '', 'keyword').map(decodeXml).filter(Boolean);
    out.push({
      title,
      authors,
      year: yearOf(xmlFirst(dates, 'year')),
      venue: xmlFirst(titles, 'secondary-title') || xmlFirst(periodical, 'full-title') || xmlFirst(periodical, 'abbr-1'),
      doi: cleanDoi(xmlFirst(rec, 'electronic-resource-num')),
      abstract_text: xmlFirst(rec, 'abstract'),
      entryType: ENDNOTE_TYPES[typeName] ?? 'misc',
      volume: nonEmpty(xmlFirst(rec, 'volume')),
      issue: nonEmpty(xmlFirst(rec, 'number') || xmlFirst(rec, 'issue')),
      pages: nonEmpty(xmlFirst(rec, 'pages').replace(/-/g, '–')),
      publisher: nonEmpty(xmlFirst(rec, 'publisher')),
      isbn: nonEmpty(xmlFirst(rec, 'isbn')),
      url: nonEmpty(xmlFirst(xmlAll(rec, 'urls')[0] ?? '', 'url')),
      keywords: keywords.length ? keywords : undefined,
      citekey: nonEmpty(xmlFirst(rec, 'label')),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------- EndNote XML writer

const ENDNOTE_TYPE_IDS: Record<string, [number, string]> = {
  article: [17, 'Journal Article'], book: [6, 'Book'], incollection: [5, 'Book Section'],
  inproceedings: [47, 'Conference Paper'], phdthesis: [32, 'Thesis'], techreport: [27, 'Report'], misc: [13, 'Generic'],
};

function xmlText(s: string): string {
  // XML 1.0 forbids most control characters even when escaped, so they are dropped.
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function xmlEl(tag: string, value: string | null | undefined): string {
  // EndNote wraps every value in a <style> element; readers that ignore it still get the text.
  return value ? '<' + tag + '><style face="normal" font="default" size="100%">' + xmlText(value) + '</style></' + tag + '>' : '';
}

/** Writes records as EndNote XML (the format EndNote, Zotero and Mendeley import). */
export function recordsToEndnoteXml(records: ParsedBibRecord[]): string {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<xml><records>'];
  records.forEach((r, i) => {
    const [typeId, typeName] = ENDNOTE_TYPE_IDS[r.entryType ?? 'article'] ?? ENDNOTE_TYPE_IDS.misc;
    const parts = [
      '<record>',
      '<rec-number>' + (i + 1) + '</rec-number>',
      '<ref-type name="' + typeName + '">' + typeId + '</ref-type>',
      r.authors.length ? '<contributors><authors>' + r.authors.map((a) => xmlEl('author', a)).join('') + '</authors></contributors>' : '',
      '<titles>' + xmlEl('title', r.title) + xmlEl('secondary-title', r.venue) + '</titles>',
      r.venue ? '<periodical>' + xmlEl('full-title', r.venue) + '</periodical>' : '',
      xmlEl('pages', r.pages),
      xmlEl('volume', r.volume),
      xmlEl('number', r.issue),
      r.keywords?.length ? '<keywords>' + r.keywords.map((k) => xmlEl('keyword', k)).join('') + '</keywords>' : '',
      r.year ? '<dates>' + xmlEl('year', String(r.year)) + '</dates>' : '',
      xmlEl('publisher', r.publisher),
      xmlEl('isbn', r.isbn),
      xmlEl('abstract', r.abstract_text),
      xmlEl('electronic-resource-num', r.doi),
      r.url ? '<urls><related-urls>' + xmlEl('url', r.url) + '</related-urls></urls>' : '',
      xmlEl('label', r.citekey),
      '</record>',
    ];
    out.push(parts.filter(Boolean).join(''));
  });
  out.push('</records></xml>');
  return out.join('\n');
}

// ---------------------------------------------------------------------------- BibTeX writer

/** Writes one record back as BibTeX (used to keep volume/issue/pages on desktop imports). */
/** Keeps balanced braces (case protection such as {DNA}) and drops any that would break the entry. */
export function balanceBraces(s: string): string {
  const out: string[] = [];
  const open: number[] = [];
  let escaped = false;
  for (const ch of s) {
    // An escaped brace (\{ or \}) is literal text, not grouping.
    if (escaped) {
      out.push(ch);
      escaped = false;
    } else if (ch === '\\') {
      out.push(ch);
      escaped = true;
    } else if (ch === '{') {
      open.push(out.length);
      out.push(ch);
    } else if (ch === '}') {
      if (open.length) {
        open.pop();
        out.push(ch);
      }
    } else out.push(ch);
  }
  for (const i of open) out[i] = '';
  // A trailing lone backslash would escape the field's closing brace.
  if (escaped) out.pop();
  return out.join('');
}

export function recordToBibtex(r: ParsedBibRecord, citekey: string): string {
  const type = r.entryType && /^[a-z]+$/.test(r.entryType) && !/^(article-journal|chapter|paper-conference)$/.test(r.entryType)
    ? r.entryType
    : r.entryType === 'chapter'
      ? 'incollection'
      : r.entryType === 'paper-conference'
        ? 'inproceedings'
        : 'article';
  const venueField = type === 'inproceedings' || type === 'incollection' ? 'booktitle' : 'journal';
  const esc = balanceBraces;
  const lines = [`@${type}{${citekey},`, `  title = {${esc(r.title)}},`];
  if (r.authors.length) lines.push(`  author = {${esc(r.authors.join(' and '))}},`);
  if (r.year) lines.push(`  year = {${r.year}},`);
  if (r.venue) lines.push(`  ${venueField} = {${esc(r.venue)}},`);
  if (r.volume) lines.push(`  volume = {${esc(r.volume)}},`);
  if (r.issue) lines.push(`  number = {${esc(r.issue)}},`);
  if (r.pages) lines.push(`  pages = {${esc(r.pages).replace(/–/g, '--')}},`);
  if (r.publisher) lines.push(`  publisher = {${esc(r.publisher)}},`);
  if (r.doi) lines.push(`  doi = {${esc(r.doi)}},`);
  if (r.isbn) lines.push(`  isbn = {${esc(r.isbn)}},`);
  if (r.pmid) lines.push(`  pmid = {${esc(r.pmid)}},`);
  if (r.url) lines.push(`  url = {${esc(r.url)}},`);
  if (r.keywords?.length) lines.push(`  keywords = {${esc(r.keywords.join(', '))}},`);
  if (r.abstract_text) lines.push(`  abstract = {${esc(r.abstract_text)}},`);
  lines.push('}');
  return lines.join('\n');
}
