// Lossless mapping between structured item data (CSL-JSON, see csl_item.ts) and BibTeX/BibLaTeX
// and RIS. Item types, creator roles, full dates and the extra fields survive a round trip:
//
// - BibTeX: the closest entry type, with `entrysubtype` holding the CSL type when several CSL
//   types share one entry type; authors, editors and translators in their own fields, book
//   authors in `bookauthor`; the other CSL roles (series editor, director, interviewer,
//   recipient, composer…) in `editora`/`editorb`/`editorc` with their `editor?type`, and past
//   three in a field named after the role; the date as EDTF text in `date` (plus `year`); access
//   date in `urldate`. Case-protected words ({DNA}) become CSL `<span class="nocase">` and back.
// - RIS: the closest TY; types RIS has no tag for use GEN with the CSL type in M3; fields and
//   roles RIS has no tag for are written as "CSL: key: value" lines in N1 and only those lines
//   are read back, so a note of the user's own ("volume: 99") stays a note.
//
// The desktop exporter (crates/folio-citations/src/csl_export.rs) writes the same mapping.
//
// Pure functions, no DOM.

import { balanceBraces, latexToText, type ParsedBibRecord } from './bib_formats';
import {
  CREATOR_ROLES,
  DATE_FIELDS,
  NOCASE_CLOSE,
  NOCASE_OPEN,
  isCreatorRole,
  stripNocase,
  ITEM_FIELDS,
  creatorsOf,
  fieldText,
  formatItemDate,
  isCslItem,
  normalizeItemType,
  parseCreatorName,
  parseItemDate,
  setCreators,
  type Creator,
  type CreatorRole,
  type CslItem,
} from './csl_item';

// ---------------------------------------------------------------------------------------------
// BibTeX
// ---------------------------------------------------------------------------------------------

const CSL_TO_BIB: Record<string, string> = {
  'article-journal': 'article',
  'article-magazine': 'article',
  'article-newspaper': 'article',
  review: 'review',
  book: 'book',
  chapter: 'incollection',
  'paper-conference': 'inproceedings',
  thesis: 'phdthesis',
  report: 'techreport',
  webpage: 'online',
  dataset: 'dataset',
  software: 'software',
  patent: 'patent',
  manuscript: 'unpublished',
  article: 'misc',
  legal_case: 'jurisdiction',
  legislation: 'legislation',
  speech: 'misc',
  interview: 'misc',
  motion_picture: 'movie',
  map: 'misc',
  'entry-encyclopedia': 'inreference',
  'entry-dictionary': 'inreference',
  personal_communication: 'letter',
  standard: 'standard',
  broadcast: 'misc',
  document: 'misc',
};

const BIB_TO_CSL: Record<string, string> = {
  article: 'article-journal',
  review: 'review',
  book: 'book',
  mvbook: 'book',
  booklet: 'book',
  incollection: 'chapter',
  inbook: 'chapter',
  inproceedings: 'paper-conference',
  conference: 'paper-conference',
  phdthesis: 'thesis',
  mastersthesis: 'thesis',
  thesis: 'thesis',
  techreport: 'report',
  report: 'report',
  online: 'webpage',
  www: 'webpage',
  electronic: 'webpage',
  dataset: 'dataset',
  software: 'software',
  patent: 'patent',
  unpublished: 'manuscript',
  jurisdiction: 'legal_case',
  legislation: 'legislation',
  movie: 'motion_picture',
  video: 'motion_picture',
  inreference: 'entry-encyclopedia',
  letter: 'personal_communication',
  standard: 'standard',
  misc: 'document',
};

const ARTICLE_LIKE = new Set(['article-journal', 'article-magazine', 'article-newspaper', 'review', 'legal_case', 'legislation', 'broadcast', 'webpage']);
const IN_BOOK = new Set(['chapter', 'paper-conference', 'entry-encyclopedia', 'entry-dictionary']);
const SERIES_NUMBER = new Set(['book', 'chapter', 'entry-encyclopedia', 'entry-dictionary', 'map']);

/** The CSL field written to BibTeX `number` for this type. */
function bibNumberSource(type: string): string {
  if (ARTICLE_LIKE.has(type) && type !== 'legislation' && type !== 'legal_case' && type !== 'broadcast') return 'issue';
  if (SERIES_NUMBER.has(type)) return 'collection-number';
  return 'number';
}

/** The BibTeX field holding the publisher for this type. */
function bibPublisherKey(type: string): string {
  return type === 'thesis' ? 'school' : type === 'report' ? 'institution' : 'publisher';
}

/** Simple one-to-one string fields (CSL name → BibTeX name). */
const BIB_SIMPLE: [string, string][] = [
  ['title', 'title'],
  ['title-short', 'shorttitle'],
  ['container-title-short', 'shortjournal'],
  ['collection-title', 'series'],
  ['volume', 'volume'],
  ['number-of-pages', 'pagetotal'],
  ['number-of-volumes', 'volumes'],
  ['edition', 'edition'],
  ['publisher-place', 'address'],
  ['genre', 'type'],
  ['medium', 'howpublished'],
  ['version', 'version'],
  ['status', 'pubstate'],
  ['event', 'eventtitle'],
  ['event-place', 'venue'],
  ['ISBN', 'isbn'],
  ['ISSN', 'issn'],
  ['DOI', 'doi'],
  ['URL', 'url'],
  ['language', 'language'],
  ['note', 'note'],
  ['abstract', 'abstract'],
  ['PMID', 'pmid'],
  ['PMCID', 'pmcid'],
];

/** Roles with a BibTeX field of their own. Every other role goes to editora/b/c (then to a field named after the role). */
const BIB_ROLE_FIELDS: [CreatorRole, string][] = [
  ['author', 'author'],
  ['editor', 'editor'],
  ['translator', 'translator'],
  ['container-author', 'bookauthor'],
];
const EDITOR_SLOTS = ['editora', 'editorb', 'editorc'];

/** The `editor?type` label for a role: the CSL name without hyphens ("collectioneditor"). */
export function bibRoleLabel(role: CreatorRole): string {
  return role.replace(/-/g, '');
}

/** The role an `editor?type` label names (BibLaTeX's own "collaborator" reads as contributor). */
function roleFromBibLabel(label: string): CreatorRole {
  const l = label.trim().toLowerCase();
  if (l === 'editor') return 'editor';
  if (l === 'collaborator') return 'contributor';
  return CREATOR_ROLES.find((r) => bibRoleLabel(r.id) === l)?.id ?? 'contributor';
}

/** Title-like fields where BibTeX braces protect case. */
const PROTECTED_FIELDS = new Set(['title', 'shorttitle', 'booktitle', 'journal', 'journaltitle', 'series', 'eventtitle']);

/** CSL case protection as BibTeX braces: `<span class="nocase">DNA</span>` → `{DNA}`. */
function nocaseToBraces(v: string): string {
  return v.split(NOCASE_OPEN).join('{').split(NOCASE_CLOSE).join('}');
}

/**
 * Reads a BibTeX title, keeping case protection: a brace group that is not a command argument
 * or an accent ({DNA}, {Bayes}) becomes `<span class="nocase">DNA</span>`; the rest is plain text.
 */
export function bibTitleToCsl(raw: string): string {
  const groups: string[] = [];
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\') {
      out += ch + (raw[i + 1] ?? '');
      i++;
      continue;
    }
    if (ch !== '{' || /\\[A-Za-z]+\s*$|\\[`'"^~cv=.]\s*$/.test(out)) {
      out += ch;
      continue;
    }
    let depth = 0;
    let j = i;
    for (; j < raw.length; j++) {
      if (raw[j] === '\\') {
        j++;
        continue;
      }
      if (raw[j] === '{') depth++;
      else if (raw[j] === '}' && --depth === 0) break;
    }
    const inner = raw.slice(i + 1, j);
    // An accent or command group ({\"o}, {\ss}) is a character, not protection.
    if (inner.startsWith('\\') || j >= raw.length) {
      out += raw.slice(i, j + 1);
    } else {
      groups.push(latexToText(inner));
      out += `\u0000${groups.length - 1}\u0000`;
    }
    i = j;
  }
  return latexToText(out).replace(/\u0000(\d+)\u0000/g, (_m, n: string) => `${NOCASE_OPEN}${groups[Number(n)]}${NOCASE_CLOSE}`);
}

/** Fields written under their CSL name (no BibTeX equivalent). */
const BIB_RAW = ['section', 'authority', 'dimensions', 'scale', 'archive', 'archive_location', 'call-number', 'license'];

function bibName(c: Creator): string {
  if (c.literal) return `{${c.literal}}`;
  return c.given ? `${c.family}, ${c.given}` : c.family;
}

const field = (k: string, v: string) => `  ${k} = {${balanceBraces(nocaseToBraces(v))}},`;

/** Writes an item as one BibTeX/BibLaTeX entry. */
export function cslToBibtex(item: CslItem, citekey: string, opts: { keywords?: string[] } = {}): string {
  const type = normalizeItemType(item.type);
  let bibType = CSL_TO_BIB[type] ?? 'misc';
  const genre = fieldText(item, 'genre');
  if (type === 'thesis' && /master/i.test(genre)) bibType = 'mastersthesis';
  const lines = [`@${bibType}{${citekey},`];
  if ((BIB_TO_CSL[bibType] ?? 'document') !== type) lines.push(field('entrysubtype', type));
  const done = new Set<string>(['type']);
  for (const [csl, bib] of BIB_SIMPLE) {
    const v = fieldText(item, csl);
    if (v) lines.push(field(bib, v));
    done.add(csl);
  }
  const creators = creatorsOf(item);
  for (const [role, key] of BIB_ROLE_FIELDS) {
    const names = creators.filter((c) => c.role === role).map(bibName);
    if (names.length) lines.push(field(key, names.join(' and ')));
  }
  let slot = 0;
  for (const { id: role } of CREATOR_ROLES) {
    if (BIB_ROLE_FIELDS.some(([r]) => r === role)) continue;
    const names = creators.filter((c) => c.role === role).map(bibName);
    if (!names.length) continue;
    const key = EDITOR_SLOTS[slot];
    if (key) {
      lines.push(field(key, names.join(' and ')), field(`${key}type`, bibRoleLabel(role)));
      slot++;
    } else lines.push(field(role, names.join(' and ')));
  }
  const container = fieldText(item, 'container-title');
  if (container) lines.push(field(IN_BOOK.has(type) ? 'booktitle' : 'journal', container));
  const pages = fieldText(item, 'page');
  if (pages) lines.push(field('pages', pages.replace(/[–-]+/g, '--')));
  const pub = fieldText(item, 'publisher');
  if (pub) lines.push(field(bibPublisherKey(type), pub));
  const numSrc = bibNumberSource(type);
  for (const k of ['issue', 'number', 'collection-number']) {
    const v = fieldText(item, k);
    if (!v) continue;
    lines.push(field(k === numSrc ? 'number' : k === 'number' ? 'csl-number' : k, v));
  }
  const date = formatItemDate(item.issued);
  if (date) {
    lines.push(field('date', date));
    const y = /^-?\d{1,4}/.exec(date);
    if (y && item.issued?.['date-parts']) lines.push(field('year', y[0]));
  }
  const accessed = formatItemDate(item.accessed);
  if (accessed) lines.push(field('urldate', accessed));
  for (const k of BIB_RAW) {
    const v = fieldText(item, k);
    if (v) lines.push(field(k, v));
  }
  if (opts.keywords?.length) lines.push(field('keywords', opts.keywords.join(', ')));
  lines.push('}');
  return lines.join('\n');
}

/** Splits a BibTeX name list on top-level "and", keeping {Literal Names} whole. */
export function splitBibNamesKeepingBraces(raw: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const w of raw.split(/(\s+)/)) {
    if (depth === 0 && /^and$/i.test(w) && cur.trim()) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    for (const ch of w) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
    cur += w;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter((n) => n.toLowerCase() !== 'others');
}

function bibCreators(raw: string | undefined, role: CreatorRole): Creator[] {
  if (!raw) return [];
  return splitBibNamesKeepingBraces(raw)
    .map((n) => {
      const t = n.trim();
      // A whole-name group ({World Health Organization}) is one literal name.
      if (/^\{[^{}]*\}$/.test(t)) return { family: '', given: '', literal: latexToText(t), role };
      return parseCreatorName(latexToText(t), role);
    })
    .filter((c): c is Creator => c !== null);
}

/** Reads one BibTeX entry (type and its lower-case raw fields) into an item. */
export function bibtexFieldsToCsl(entryType: string, f: Record<string, string>): CslItem {
  const bt = entryType.toLowerCase();
  const sub = (f.entrysubtype ?? '').trim();
  const subType = normalizeItemType(sub);
  const type = sub && subType === sub ? subType : normalizeItemType(BIB_TO_CSL[bt] ?? 'document');
  let item: CslItem = { type };
  const used = new Set(['entrysubtype', 'year', 'month', 'date', 'urldate', 'keywords', 'number', 'pages', 'journal', 'journaltitle', 'booktitle']);
  const txt = (k: string) => (PROTECTED_FIELDS.has(k) ? bibTitleToCsl(f[k] ?? '') : latexToText(f[k] ?? ''));
  for (const [csl, bib] of BIB_SIMPLE) {
    used.add(bib);
    const v = bib === 'url' || bib === 'doi' ? (f[bib] ?? '').trim() : txt(bib);
    if (v) item[csl] = v;
  }
  if (!item.genre && bt === 'mastersthesis') item.genre = "Master's thesis";
  if (!item['publisher-place'] && f.location) {
    item['publisher-place'] = txt('location');
    used.add('location');
  }
  const container = txt('journal') || txt('journaltitle') || txt('booktitle');
  if (container) item['container-title'] = container;
  if (f.pages) item.page = latexToText(f.pages.replace(/-{1,3}/g, '-')).replace(/–/g, '-');
  for (const k of ['publisher', 'institution', 'school', 'organization']) {
    used.add(k);
    if (!item.publisher && f[k]) item.publisher = txt(k);
  }
  if (f.number) item[bibNumberSource(type)] = txt('number');
  for (const [k, csl] of [['issue', 'issue'], ['collection-number', 'collection-number'], ['csl-number', 'number']]) {
    if (f[k] && !item[csl]) item[csl] = txt(k);
    used.add(k);
  }
  if (f.note) item.note = f.note.split('\n').map(latexToText).join('\n');
  const date = parseItemDate(f.date ? latexToText(f.date) : f.year ? latexToText(f.year) + (f.month ? `-${monthNumber(f.month)}` : '') : '');
  if (date) item.issued = date;
  const accessed = parseItemDate(f.urldate ?? '');
  if (accessed) item.accessed = accessed;
  const creators: Creator[] = [];
  for (const [role, key] of BIB_ROLE_FIELDS) {
    used.add(key);
    creators.push(...bibCreators(f[key], role));
  }
  for (const key of EDITOR_SLOTS) {
    used.add(key).add(`${key}type`);
    if (!f[key]) continue;
    creators.push(...bibCreators(f[key], roleFromBibLabel(f[`${key}type`] ?? '')));
  }
  // Roles past the three editor slots are written under their CSL name.
  for (const { id } of CREATOR_ROLES) {
    if (BIB_ROLE_FIELDS.some(([r]) => r === id) || !f[id]) continue;
    used.add(id);
    creators.push(...bibCreators(f[id], id));
  }
  if (creators.length) item = setCreators(item, creators);
  for (const k of BIB_RAW) {
    used.add(k);
    if (f[k]) item[k] = txt(k);
  }
  // Other fields named like an item field are taken as such.
  for (const [k, v] of Object.entries(f)) {
    if (used.has(k) || !v.trim()) continue;
    const csl = Object.keys(ITEM_FIELDS).find((x) => x.toLowerCase() === k);
    if (csl && !item[csl]) item[csl] = latexToText(v);
  }
  return item;
}

function monthNumber(m: string): string {
  const s = latexToText(m).trim().toLowerCase();
  const i = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].findIndex((x) => s.startsWith(x));
  if (i >= 0) return String(i + 1).padStart(2, '0');
  const n = Number(s);
  return n >= 1 && n <= 12 ? String(n).padStart(2, '0') : '';
}

// ---------------------------------------------------------------------------------------------
// RIS
// ---------------------------------------------------------------------------------------------

const CSL_TO_RIS: Record<string, string> = {
  'article-journal': 'JOUR',
  'article-magazine': 'MGZN',
  'article-newspaper': 'NEWS',
  book: 'BOOK',
  chapter: 'CHAP',
  'paper-conference': 'CPAPER',
  thesis: 'THES',
  report: 'RPRT',
  webpage: 'ELEC',
  dataset: 'DATA',
  software: 'COMP',
  patent: 'PAT',
  manuscript: 'MANSCPT',
  article: 'UNPB',
  legal_case: 'CASE',
  legislation: 'STAT',
  speech: 'SLIDE',
  motion_picture: 'MPCT',
  map: 'MAP',
  'entry-encyclopedia': 'ENCYC',
  'entry-dictionary': 'DICT',
  personal_communication: 'PCOMM',
  standard: 'STAND',
};

const RIS_TO_CSL: Record<string, string> = {
  ...Object.fromEntries(Object.entries(CSL_TO_RIS).map(([c, r]) => [r, c])),
  JFULL: 'article-journal',
  EJOUR: 'article-journal',
  EBOOK: 'book',
  EDBOOK: 'book',
  ECHAP: 'chapter',
  CONF: 'paper-conference',
  WEB: 'webpage',
  BLOG: 'webpage',
  INPR: 'article',
  VIDEO: 'motion_picture',
  GEN: 'document',
};

/** RIS tags read and written directly (CSL field → tag). */
const RIS_SIMPLE: [string, string][] = [
  ['title', 'TI'],
  ['title-short', 'ST'],
  ['container-title', 'T2'],
  ['container-title-short', 'J2'],
  ['collection-title', 'T3'],
  ['volume', 'VL'],
  ['issue', 'IS'],
  ['edition', 'ET'],
  ['publisher', 'PB'],
  ['publisher-place', 'CY'],
  ['number', 'M1'],
  ['number-of-volumes', 'NV'],
  ['URL', 'UR'],
  ['DOI', 'DO'],
  ['language', 'LA'],
  ['call-number', 'CN'],
  ['abstract', 'AB'],
];

const RIS_ROLES: [CreatorRole, string][] = [
  ['author', 'AU'],
  ['editor', 'A2'],
  ['collection-editor', 'A3'],
  ['translator', 'A4'],
];

/** Note lines written for fields and roles RIS has no tag for; only these are read back. */
export const RIS_NOTE_PREFIX = 'CSL: ';
const NOTE_LINE = /^CSL:\s+([a-zA-Z][a-zA-Z_-]*):\s+(.+)$/;
const ISSN_RE = /^\d{4}-?\d{3}[\dXx]$/;

/** Writes an item as one RIS record. */
export function cslToRis(item: CslItem, opts: { keywords?: string[] } = {}): string {
  const type = normalizeItemType(item.type);
  const ty = CSL_TO_RIS[type] ?? 'GEN';
  const lines: string[] = [`TY  - ${ty}`];
  const noteLines: string[] = [];
  if (ty === 'GEN' && type !== 'document') lines.push(`M3  - ${type}`);
  const done = new Set<string>(['type', 'page', 'ISBN', 'ISSN', 'genre', 'issued', 'accessed', 'note']);
  for (const [csl, tag] of RIS_SIMPLE) {
    done.add(csl);
    const v = fieldText(item, csl);
    if (v) lines.push(`${tag}  - ${stripNocase(v).replace(/\s*\n\s*/g, ' ')}`);
  }
  const genre = fieldText(item, 'genre');
  if (genre) {
    if (ty === 'GEN') noteLines.push(`${RIS_NOTE_PREFIX}genre: ${genre}`);
    else lines.push(`M3  - ${genre}`);
  }
  const creators = creatorsOf(item);
  for (const [role, tag] of RIS_ROLES) {
    // Two-field names always carry a comma, so a name without one reads back as one field.
    for (const c of creators.filter((x) => x.role === role)) lines.push(`${tag}  - ${c.literal ? c.literal : `${c.family}, ${c.given}`.replace(/, $/, ',')}`);
  }
  for (const c of creators.filter((x) => !RIS_ROLES.some(([r]) => r === x.role))) {
    noteLines.push(`${RIS_NOTE_PREFIX}${c.role}: ${c.literal ? c.literal : c.given ? `${c.family} || ${c.given}` : c.family}`);
  }
  const page = fieldText(item, 'page');
  if (page) {
    const [sp, ep] = page.split(/\s*[–-]+\s*/);
    lines.push(`SP  - ${sp}`);
    if (ep) lines.push(`EP  - ${ep}`);
  }
  for (const k of ['ISBN', 'ISSN']) {
    const v = fieldText(item, k);
    if (v) lines.push(`SN  - ${v}`);
  }
  const date = formatItemDate(item.issued);
  if (date) {
    const y = /^-?\d{1,4}/.exec(date);
    if (y) lines.push(`PY  - ${y[0]}`);
    lines.push(`DA  - ${date}`);
  }
  const accessed = formatItemDate(item.accessed);
  if (accessed) lines.push(`Y2  - ${accessed}`);
  for (const k of Object.keys(ITEM_FIELDS)) {
    if (done.has(k)) continue;
    const v = fieldText(item, k);
    if (v) noteLines.push(`${RIS_NOTE_PREFIX}${k}: ${stripNocase(v).replace(/\s*\n\s*/g, ' ')}`);
  }
  for (const kw of opts.keywords ?? []) lines.push(`KW  - ${kw}`);
  const note = fieldText(item, 'note');
  const n1 = [...noteLines, ...(note ? [note] : [])].join('\n');
  if (n1) lines.push(...n1.split('\n').map((l) => `N1  - ${l}`));
  lines.push('ER  - ');
  return lines.join('\n');
}

/** Reads one RIS record (tags → values, in order) into an item. */
export function risTagsToCsl(tags: Record<string, string[]>): CslItem {
  const g = (t: string) => (tags[t] ?? []).map((v) => v.trim()).find(Boolean) ?? '';
  const ty = g('TY').toUpperCase();
  let type = normalizeItemType(RIS_TO_CSL[ty] ?? 'document');
  const m3 = g('M3');
  if (ty === 'GEN' && m3 && normalizeItemType(m3) === m3) type = m3;
  let item: CslItem = { type };
  for (const [csl, tag] of RIS_SIMPLE) {
    const v = g(tag);
    if (v) item[csl] = v;
  }
  if (!item.title) {
    const t = g('T1') || g('CT') || g('BT');
    if (t) item.title = t;
  }
  if (!item['container-title']) {
    const c = g('JO') || g('JF') || g('JA');
    if (c) item['container-title'] = c;
  }
  if (m3 && !(ty === 'GEN' && m3 === type)) item.genre = m3;
  const sp = g('SP');
  const ep = g('EP');
  if (sp) item.page = ep && ep !== sp ? `${sp}-${ep}` : sp;
  for (const sn of tags.SN ?? []) {
    const v = sn.trim();
    if (!v) continue;
    if (ISSN_RE.test(v)) item.ISSN ??= v;
    else item.ISBN ??= v;
  }
  const date = parseItemDate(g('DA').replace(/\/+$/, '').replace(/^(\d{4})\/(\d{2})\/(\d{2})$/, '$1-$2-$3').replace(/^(\d{4})\/(\d{2})$/, '$1-$2') || g('PY') || g('Y1'));
  if (date) item.issued = date;
  const accessed = parseItemDate(g('Y2'));
  if (accessed) item.accessed = accessed;
  const creators: Creator[] = [];
  for (const [role, tag] of RIS_ROLES) {
    const vals = tag === 'AU' ? [...(tags.AU ?? []), ...(tags.A1 ?? [])] : (tags[tag] ?? []);
    for (const v of vals) {
      const c = parseCreatorName(v, role);
      if (c) creators.push(v.includes(',') ? c : { family: '', given: '', literal: v.trim(), role });
    }
  }
  const noteRest: string[] = [];
  for (const line of tags.N1 ?? []) {
    const m = NOTE_LINE.exec(line.trim());
    if (m && isCreatorRole(m[1])) {
      const [fam, giv] = m[2].split(' || ');
      creators.push(giv !== undefined ? { family: fam.trim(), given: giv.trim(), role: m[1] } : { family: '', given: '', literal: fam.trim(), role: m[1] });
    } else if (m && (m[1] in ITEM_FIELDS || m[1] === 'genre') && !(m[1] in DATE_FIELDS) && !item[m[1]] && m[1] !== 'note') {
      item[m[1]] = m[2].trim();
    } else noteRest.push(line);
  }
  if (noteRest.length) item.note = noteRest.join('\n');
  if (creators.length) item = setCreators(item, creators);
  return item;
}

// ---------------------------------------------------------------------------------------------
// Import records
// ---------------------------------------------------------------------------------------------

/** Cleans a CSL-JSON item from a file: single-valued title fields, a known type. */
export function normalizeCslJsonItem(raw: Record<string, unknown>): CslItem {
  const item: CslItem = { ...(raw as CslItem), type: normalizeItemType(raw.type) };
  for (const k of ['title', 'container-title', 'container-title-short', 'title-short', 'ISBN', 'ISSN']) {
    if (Array.isArray(item[k])) item[k] = (item[k] as unknown[]).map(String).find((s) => s.trim()) ?? undefined;
    if (item[k] === undefined) delete item[k];
  }
  for (const k of ['volume', 'issue', 'page', 'number', 'edition']) {
    if (typeof item[k] === 'number') item[k] = String(item[k]);
  }
  delete item.id;
  return item;
}

/**
 * The item data for an imported record: from the file's own structure when the parser kept it
 * (BibTeX fields, RIS tags, CSL-JSON), else from the record's flat fields.
 */
export function recordToCsl(r: ParsedBibRecord): CslItem {
  if (r.bibFields && r.entryType) return bibtexFieldsToCsl(r.entryType, r.bibFields);
  if (r.risTags) return risTagsToCsl(r.risTags);
  if (r.cslRaw && isCslItem(r.cslRaw)) return normalizeCslJsonItem(r.cslRaw);
  let item: CslItem = { type: normalizeItemType(BIB_TO_CSL[(r.entryType ?? '').toLowerCase()] ?? r.entryType ?? 'article-journal'), title: r.title };
  item = setCreators(item, r.authors.map((a) => parseCreatorName(a)).filter((c): c is Creator => c !== null));
  if (r.year) item.issued = { 'date-parts': [[r.year]] };
  const pairs: [string, string | undefined][] = [
    ['container-title', r.venue], ['DOI', r.doi], ['volume', r.volume], ['issue', r.issue], ['page', r.pages],
    ['publisher', r.publisher], ['ISBN', r.isbn], ['PMID', r.pmid], ['URL', r.url],
  ];
  for (const [k, v] of pairs) if (v && v.trim()) item[k] = v.trim();
  return item;
}

export { CREATOR_ROLES };
