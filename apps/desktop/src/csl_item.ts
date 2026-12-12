// Structured item data in CSL-JSON: item types with their own field sets, creators with every
// CSL 1.0.2 name role (author, book author, editor, series editor, translator, director,
// interviewer, recipient, composer, illustrator…), full dates as
// EDTF-style strings, and the extra Zotero-style fields (URL, accessed, ISSN, language, edition,
// place, series, short title, journal abbreviation, archive, call number, rights, extra).
//
// Stored on the record as `doc.csl` (desktop: the Document's csl_json column, synced with the
// record; browser build: the IndexedDB record). The display fields (authors_display, year,
// venue) are derived from it so the rest of the app keeps working. Pure functions, no DOM.

import type { DocRecord } from './bridge';
import { richToPlain } from './csl_latex';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';

export type CslName = {
  family?: string;
  given?: string;
  literal?: string;
  'non-dropping-particle'?: string;
  'dropping-particle'?: string;
  'parse-names'?: boolean;
};

/**
 * The CSL 1.0.2 name variables. Zotero's creator types map onto these (its "book author" is
 * `container-author`; its "inventor", "cartographer", "programmer", "artist", "podcaster",
 * "presenter", "sponsor" and "cosponsor" are CSL `author`, so they are entered as authors).
 */
export type CreatorRole =
  | 'author'
  | 'container-author'
  | 'editor'
  | 'collection-editor'
  | 'editorial-director'
  | 'editor-translator'
  | 'translator'
  | 'contributor'
  | 'reviewed-author'
  | 'original-author'
  | 'director'
  | 'producer'
  | 'executive-producer'
  | 'script-writer'
  | 'series-creator'
  | 'host'
  | 'guest'
  | 'narrator'
  | 'performer'
  | 'composer'
  | 'illustrator'
  | 'interviewer'
  | 'recipient'
  | 'chair'
  | 'compiler'
  | 'curator'
  | 'organizer';

export interface Creator {
  family: string;
  given: string;
  /** A one-field name (an organisation, or a name that does not split). */
  literal?: string;
  role: CreatorRole;
}

export interface CslDate {
  'date-parts'?: (number | string)[][];
  raw?: string;
  literal?: string;
  circa?: boolean | string | number;
  season?: number | string;
}

/** A CSL-JSON item. Unknown keys are kept as they are. */
export interface CslItem {
  type: string;
  title?: string;
  issued?: CslDate;
  accessed?: CslDate;
  [key: string]: unknown;
}

/** Every role, in display order (the desktop exporter, folio-citations csl_export.rs, keeps the same list). */
export const CREATOR_ROLES: { id: CreatorRole; label: string }[] = [
  { id: 'author', label: 'Author' },
  { id: 'container-author', label: 'Book author' },
  { id: 'editor', label: 'Editor' },
  { id: 'translator', label: 'Translator' },
  { id: 'collection-editor', label: 'Series editor' },
  { id: 'contributor', label: 'Contributor' },
  { id: 'reviewed-author', label: 'Reviewed author' },
  { id: 'editorial-director', label: 'Editorial director' },
  { id: 'editor-translator', label: 'Editor and translator' },
  { id: 'original-author', label: 'Original author' },
  { id: 'director', label: 'Director' },
  { id: 'producer', label: 'Producer' },
  { id: 'executive-producer', label: 'Executive producer' },
  { id: 'script-writer', label: 'Scriptwriter' },
  { id: 'series-creator', label: 'Series creator' },
  { id: 'host', label: 'Host' },
  { id: 'guest', label: 'Guest' },
  { id: 'narrator', label: 'Narrator' },
  { id: 'performer', label: 'Performer' },
  { id: 'composer', label: 'Composer' },
  { id: 'illustrator', label: 'Illustrator' },
  { id: 'interviewer', label: 'Interviewer' },
  { id: 'recipient', label: 'Recipient' },
  { id: 'chair', label: 'Chair' },
  { id: 'compiler', label: 'Compiler' },
  { id: 'curator', label: 'Curator' },
  { id: 'organizer', label: 'Organizer' },
];

/** True for a CSL name variable the app knows. */
export function isCreatorRole(v: unknown): v is CreatorRole {
  return typeof v === 'string' && ROLE_IDS.has(v);
}

const ROLE_IDS = new Set<string>(CREATOR_ROLES.map((r) => r.id));

/** Text fields (CSL variable names) with their labels. */
export const ITEM_FIELDS: Record<string, string> = {
  title: 'Title',
  'title-short': 'Short title',
  'container-title': 'Publication',
  'container-title-short': 'Journal abbr',
  'collection-title': 'Series',
  'collection-number': 'Series number',
  volume: 'Volume',
  issue: 'Issue',
  page: 'Pages',
  'number-of-pages': '# of pages',
  'number-of-volumes': '# of volumes',
  edition: 'Edition',
  publisher: 'Publisher',
  'publisher-place': 'Place',
  number: 'Number',
  genre: 'Type',
  medium: 'Medium',
  section: 'Section',
  authority: 'Authority',
  dimensions: 'Running time / size',
  scale: 'Scale',
  version: 'Version',
  status: 'Status',
  event: 'Event',
  'event-place': 'Event place',
  ISBN: 'ISBN',
  ISSN: 'ISSN',
  DOI: 'DOI',
  URL: 'URL',
  language: 'Language',
  archive: 'Archive',
  archive_location: 'Loc. in archive',
  'call-number': 'Call number',
  license: 'Rights',
  note: 'Extra',
};

/** Date fields, edited as EDTF-style text ("2019-04-12", "2019/2020", "1850~"). */
export const DATE_FIELDS: Record<string, string> = { issued: 'Date', accessed: 'Accessed' };

const COMMON_TAIL = ['URL', 'accessed', 'language', 'archive', 'archive_location', 'call-number', 'license', 'note'];
const PUB = ['publisher', 'publisher-place'];

export interface ItemTypeDef {
  id: string;
  label: string;
  /** Field keys shown for this type, in order (text and date fields). */
  fields: string[];
}

function t(id: string, label: string, fields: string[]): ItemTypeDef {
  return { id, label, fields: ['title', ...fields, 'issued', 'title-short', ...COMMON_TAIL] };
}

export const ITEM_TYPES: ItemTypeDef[] = [
  t('article-journal', 'Journal article', ['container-title', 'container-title-short', 'volume', 'issue', 'page', 'collection-title', 'ISSN', 'DOI']),
  t('article-magazine', 'Magazine article', ['container-title', 'volume', 'issue', 'page', 'ISSN']),
  t('article-newspaper', 'Newspaper article', ['container-title', 'publisher-place', 'edition', 'section', 'page', 'ISSN']),
  t('book', 'Book', ['collection-title', 'collection-number', 'volume', 'number-of-volumes', 'edition', ...PUB, 'number-of-pages', 'ISBN']),
  t('chapter', 'Book section', ['container-title', 'collection-title', 'collection-number', 'volume', 'edition', ...PUB, 'page', 'ISBN']),
  t('paper-conference', 'Conference paper', ['container-title', 'event', 'event-place', 'volume', 'collection-title', ...PUB, 'page', 'ISBN', 'DOI']),
  t('thesis', 'Thesis', ['genre', 'publisher', 'publisher-place', 'number-of-pages']),
  t('report', 'Report', ['genre', 'number', 'collection-title', 'publisher', 'publisher-place', 'page', 'ISBN']),
  t('webpage', 'Web page', ['container-title', 'genre']),
  t('dataset', 'Dataset', ['publisher', 'version', 'number', 'medium', 'DOI']),
  t('software', 'Software', ['version', 'publisher', 'publisher-place', 'medium', 'genre']),
  t('patent', 'Patent', ['authority', 'number', 'status', 'publisher-place']),
  t('manuscript', 'Manuscript', ['genre', 'publisher-place', 'number-of-pages']),
  // CSL 1.0.2 "article": a preprint, working paper or other article outside a periodical.
  t('article', 'Preprint (posted content)', ['publisher', 'number', 'genre', 'DOI']),
  t('legal_case', 'Case', ['authority', 'container-title', 'volume', 'page', 'number']),
  t('legislation', 'Statute', ['container-title', 'number', 'volume', 'section', 'page']),
  t('speech', 'Presentation', ['genre', 'event', 'event-place']),
  t('interview', 'Interview', ['medium']),
  t('motion_picture', 'Film', ['publisher', 'genre', 'dimensions', 'medium']),
  t('map', 'Map', ['genre', 'scale', 'edition', ...PUB, 'ISBN']),
  t('entry-encyclopedia', 'Encyclopedia article', ['container-title', 'collection-title', 'volume', 'edition', ...PUB, 'page', 'ISBN']),
  t('entry-dictionary', 'Dictionary entry', ['container-title', 'collection-title', 'volume', 'edition', ...PUB, 'page', 'ISBN']),
  t('review', 'Review', ['container-title', 'volume', 'issue', 'page', 'ISSN', 'DOI']),
  t('personal_communication', 'Letter', ['genre']),
  t('standard', 'Standard', ['authority', 'number', 'version', 'status', 'publisher', 'publisher-place']),
  t('broadcast', 'Broadcast', ['container-title', 'number', 'publisher', 'publisher-place', 'dimensions', 'medium']),
  t('document', 'Document', ['publisher', 'publisher-place']),
];

/** Older and alternative CSL type names read as the type above. */
const TYPE_ALIASES: Record<string, string> = {
  'posted-content': 'article',
  preprint: 'article',
  'post-weblog': 'webpage',
  'entry': 'entry-encyclopedia',
  bill: 'legislation',
  regulation: 'legislation',
  'personal-communication': 'personal_communication',
  'motion-picture': 'motion_picture',
  'legal-case': 'legal_case',
  presentation: 'speech',
  'book-section': 'chapter',
};

const TYPE_BY_ID = new Map(ITEM_TYPES.map((d) => [d.id, d]));

export function normalizeItemType(type: unknown): string {
  const s = String(type ?? '').trim();
  if (TYPE_BY_ID.has(s)) return s;
  return TYPE_ALIASES[s] ?? (s ? 'document' : 'article-journal');
}

export function itemTypeDef(type: string): ItemTypeDef {
  return TYPE_BY_ID.get(normalizeItemType(type)) ?? TYPE_BY_ID.get('document')!;
}

export function itemTypeLabel(type: string): string {
  return itemTypeDef(type).label;
}

// ---------------------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------------------

const EDTF_PART = /^(-?\d{1,4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?([?~%]?)$/;

/**
 * Reads an EDTF-style date ("2019", "2019-04", "2019-04-12", "2019-04~", "2019/2020") into CSL.
 * Anything else is kept as `raw` text, so nothing the user typed is lost.
 */
export function parseItemDate(text: string): CslDate | undefined {
  const s = text.trim();
  if (!s) return undefined;
  const parts = s.split('/');
  if (parts.length <= 2) {
    const out: (number | string)[][] = [];
    let circa = false;
    for (const p of parts) {
      const m = EDTF_PART.exec(p.trim());
      if (!m) return { raw: s };
      const nums = [m[1], m[2], m[3]].filter((x) => x !== undefined).map(Number);
      if (nums.length > 1 && (nums[1] < 1 || nums[1] > 12)) return { raw: s };
      if (nums.length > 2 && (nums[2] < 1 || nums[2] > 31)) return { raw: s };
      if (m[4]) circa = true;
      out.push(nums);
    }
    const d: CslDate = { 'date-parts': out };
    if (circa) d.circa = true;
    return d;
  }
  return { raw: s };
}

const pad = (n: number | string) => String(n).padStart(2, '0');

/** CSL date → the EDTF-style text shown in the editor and the Date column. */
export function formatItemDate(d: CslDate | undefined | null): string {
  if (!d) return '';
  if (typeof d.raw === 'string' && d.raw.trim()) return d.raw.trim();
  if (typeof d.literal === 'string' && d.literal.trim()) return d.literal.trim();
  const dp = d['date-parts'];
  if (!Array.isArray(dp) || dp.length === 0) return '';
  const one = (p: (number | string)[]) => p.filter((x) => x !== '' && x !== null && x !== undefined).map((x, i) => (i === 0 ? String(x) : pad(x))).join('-');
  const txt = dp.filter(Array.isArray).map(one).filter(Boolean).join('/');
  return txt && d.circa ? `${txt}~` : txt;
}

/** The year of a CSL date (the first year in a range), or null. */
export function yearOfItemDate(d: CslDate | undefined | null): number | null {
  if (!d) return null;
  const first = d['date-parts']?.[0]?.[0];
  const n = Number(first);
  if (Number.isFinite(n) && n !== 0) return n;
  const m = /(\d{4})/.exec(String(d.raw ?? d.literal ?? ''));
  return m ? Number(m[1]) : null;
}

/** Sortable key for a CSL date: "2019-04-12" style with missing parts as 00. */
export function itemDateSortKey(d: CslDate | undefined | null): string {
  const dp = d?.['date-parts']?.[0];
  if (dp && dp.length) {
    const y = Number(dp[0]);
    return `${String(Math.abs(y)).padStart(4, '0')}-${pad(dp[1] ?? 0)}-${pad(dp[2] ?? 0)}`;
  }
  const y = yearOfItemDate(d);
  return y ? `${String(y).padStart(4, '0')}-00-00` : '';
}

// ---------------------------------------------------------------------------------------------
// Creators
// ---------------------------------------------------------------------------------------------

function toCreator(n: unknown, role: CreatorRole): Creator | null {
  if (!n || typeof n !== 'object') return null;
  const o = n as CslName;
  // Structured particles (from imported CSL-JSON) are folded back into the two fields the
  // editor keeps, so they are not lost: `van der` + `Berg`, `Ludwig` + `van`.
  const join = (a: unknown, b: unknown) => [String(a ?? '').trim(), String(b ?? '').trim()].filter(Boolean).join(' ');
  const family = join(o['non-dropping-particle'], o.family);
  const given = join(o.given, o['dropping-particle']);
  const literal = String(o.literal ?? '').trim();
  if (!family && !given && !literal) return null;
  return literal && !family && !given ? { family: '', given: '', literal, role } : { family, given, role };
}

/** The item's creators as one ordered list (grouped by role in the order of CREATOR_ROLES). */
export function creatorsOf(item: CslItem | null | undefined): Creator[] {
  if (!item) return [];
  const out: Creator[] = [];
  for (const { id } of CREATOR_ROLES) {
    const arr = item[id];
    if (!Array.isArray(arr)) continue;
    for (const n of arr) {
      const c = toCreator(n, id);
      if (c) out.push(c);
    }
  }
  return out;
}

/** Writes creators back into the item's role arrays (roles with nobody are removed). */
export function setCreators(item: CslItem, creators: Creator[]): CslItem {
  const next: CslItem = { ...item };
  for (const { id } of CREATOR_ROLES) delete next[id];
  for (const c of creators) {
    if (!ROLE_IDS.has(c.role)) continue;
    const name: CslName = c.literal?.trim() ? { literal: c.literal.trim() } : { family: c.family.trim(), given: c.given.trim() };
    if (!name.literal && !name.family && !name.given) continue;
    if (!name.literal && !name.given) delete name.given;
    const list = (next[c.role] as CslName[] | undefined) ?? [];
    list.push(name);
    next[c.role] = list;
  }
  return next;
}

// ---------------------------------------------------------------------------------------------
// Name particles
// ---------------------------------------------------------------------------------------------

/** Lowercase name particles (Dutch, German, French, Italian, Spanish, Portuguese, Arabic). */
const NAME_PARTICLES = new Set([
  'al', 'bin', 'da', 'dal', 'das', 'de', 'degli', 'dei', 'del', 'della', 'delle', 'den', 'der', 'des', 'di', 'do', 'dos', 'du',
  'el', 'het', 'ibn', 'la', 'las', 'le', 'les', 'lo', 'los', 'op', 'te', 'ten', 'ter', 'van', 'vom', 'von', 'y', 'zu', 'zum', 'zur',
]);

const isParticle = (w: string) => /^\p{Ll}/u.test(w) && NAME_PARTICLES.has(w);

/**
 * Splits name particles the way citeproc-js (and so Zotero) reads a two-field name: leading
 * lowercase particles of the family name become the `non-dropping-particle` (`van der Berg`
 * gives `van der` + `Berg`), trailing ones of the given name the `dropping-particle`
 * (`Ludwig van` gives `Ludwig` + `van`). Names that are already structured (a particle field,
 * a literal or `parse-names: false`), a family name made only of particles and one joined by an
 * apostrophe (`d'Alembert`) are returned unchanged. The Rust renderer applies the same rule.
 */
export function splitNameParticles(n: CslName): CslName {
  if (n.literal || n['non-dropping-particle'] !== undefined || n['dropping-particle'] !== undefined || n['parse-names'] === false) return n;
  const out: CslName = { ...n };
  const fam = String(n.family ?? '').trim().split(/\s+/).filter(Boolean);
  let lead = 0;
  while (lead < fam.length && isParticle(fam[lead])) lead++;
  if (lead > 0 && lead < fam.length && !/^\p{Ll}/u.test(fam[lead])) {
    out['non-dropping-particle'] = fam.slice(0, lead).join(' ');
    out.family = fam.slice(lead).join(' ');
  }
  const giv = String(n.given ?? '').trim().split(/\s+/).filter(Boolean);
  let tail = 0;
  while (tail < giv.length && isParticle(giv[giv.length - 1 - tail])) tail++;
  if (tail > 0 && tail < giv.length) {
    out['dropping-particle'] = giv.slice(giv.length - tail).join(' ');
    out.given = giv.slice(0, giv.length - tail).join(' ');
  }
  return out;
}

/** A copy of a CSL-JSON item with name particles split in every name variable (for rendering). */
export function withNameParticles<T extends Record<string, unknown>>(item: T): T {
  const out: Record<string, unknown> = { ...item };
  for (const { id } of CREATOR_ROLES) {
    const list = out[id];
    if (Array.isArray(list)) out[id] = list.map((n) => (n && typeof n === 'object' ? splitNameParticles(n as CslName) : n));
  }
  return out as T;
}

export function creatorName(c: Pick<Creator, 'family' | 'given' | 'literal'>): string {
  if (c.literal) return c.literal;
  return c.given ? `${c.family}, ${c.given}` : c.family;
}

/** Reads "Family, Given" or "Given Family" (or one word) into a creator. */
export function parseCreatorName(text: string, role: CreatorRole = 'author'): Creator | null {
  const s = text.replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (s.startsWith('{') && s.endsWith('}')) return { family: '', given: '', literal: s.slice(1, -1).trim(), role };
  const comma = s.indexOf(',');
  if (comma >= 0) return { family: s.slice(0, comma).trim(), given: s.slice(comma + 1).trim(), role };
  const words = s.split(' ');
  if (words.length === 1) return { family: s, given: '', role };
  return { family: words[words.length - 1], given: words.slice(0, -1).join(' '), role };
}

/**
 * The authors_display text for the library: the authors, or (for an edited book) the editors,
 * "Family, Given; Family, Given".
 */
export function creatorsDisplay(creators: Creator[]): string {
  const authors = creators.filter((c) => c.role === 'author');
  const lead = authors.length ? authors : creators.filter((c) => c.role === 'editor');
  return lead.map(creatorName).join('; ');
}

// ---------------------------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------------------------

/** True when the value looks like stored CSL item data (an object with a type). */
export function isCslItem(v: unknown): v is CslItem {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v) && typeof (v as { type?: unknown }).type === 'string' && (v as { type: string }).type);
}

const BIBTYPE_TO_CSL: Record<string, string> = {
  article: 'article-journal',
  book: 'book',
  incollection: 'chapter',
  inbook: 'chapter',
  inproceedings: 'paper-conference',
  conference: 'paper-conference',
  phdthesis: 'thesis',
  mastersthesis: 'thesis',
  techreport: 'report',
  misc: 'document',
  online: 'webpage',
  unpublished: 'manuscript',
};

/**
 * The record's item data: its stored CSL item, or one built from the fields the record has
 * (title, authors, year, venue, DOI and the volume/issue/pages/publisher kept in its extras).
 */
export function itemOf(doc: DocRecord, extra?: DocExtraUserMeta | null): CslItem {
  if (isCslItem(doc.csl)) return reconcileItem({ ...doc.csl, type: normalizeItemType(doc.csl.type) }, doc, extra);
  const type = normalizeItemType(BIBTYPE_TO_CSL[(extra?.bibType || '').toLowerCase()] ?? 'article-journal');
  const item: CslItem = { type, title: doc.title };
  const withCreators = setCreators(item, namesFromDisplay(doc.authors_display, 'author'));
  if (doc.year) withCreators.issued = { 'date-parts': [[doc.year]] };
  if (doc.venue && doc.venue !== 'Local Vault') {
    if (type === 'book' || type === 'thesis' || type === 'report') withCreators.publisher = doc.venue;
    else withCreators['container-title'] = doc.venue;
  }
  if (doc.doi) withCreators.DOI = doc.doi;
  return reconcileItem(withCreators, doc, extra);
}

function namesFromDisplay(display: string, role: CreatorRole): Creator[] {
  return display
    .split(/;|\band\b/i)
    .map((s) => parseCreatorName(s, role))
    .filter((c): c is Creator => c !== null && !/^unknown author$/i.test(creatorName(c)));
}

const PUBLISHER_VENUE = new Set(['book', 'thesis', 'report', 'software', 'dataset', 'map', 'manuscript', 'document', 'standard', 'article', 'motion_picture']);

const normName = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Brings stored item data in step with the record's display fields, which other parts of the
 * app edit directly: title, authors, year and DOI win when they differ; volume, issue, pages
 * and publisher from the record's extras fill fields the item lacks.
 */
function reconcileItem(item: CslItem, doc: DocRecord, extra?: DocExtraUserMeta | null): CslItem {
  let next: CslItem = { ...item };
  if (doc.title && stripNocase(fieldText(next, 'title')) !== doc.title) next.title = doc.title;
  const creators = creatorsOf(next);
  const shown = creatorsDisplay(creators);
  const display = /^unknown author$/i.test(doc.authors_display.trim()) ? '' : doc.authors_display;
  if (normName(shown) !== normName(display)) {
    const leadRole: CreatorRole = creators.some((c) => c.role === 'author') || !creators.some((c) => c.role === 'editor') ? 'author' : 'editor';
    next = setCreators(next, [...namesFromDisplay(display, leadRole), ...creators.filter((c) => c.role !== leadRole)]);
  }
  if (doc.year !== yearOfItemDate(next.issued)) {
    if (doc.year) next.issued = { 'date-parts': [[doc.year]] };
    else delete next.issued;
  }
  if ((doc.doi ?? '') !== fieldText(next, 'DOI')) next = withField(next, 'DOI', doc.doi ?? '');
  const venue = doc.venue && doc.venue !== 'Local Vault' ? doc.venue : '';
  if (venue && venue !== (fieldText(next, 'container-title') || fieldText(next, 'publisher'))) {
    next[fieldText(next, 'container-title') || !PUBLISHER_VENUE.has(next.type) ? 'container-title' : 'publisher'] = venue;
  }
  if (extra) {
    for (const [key, val] of [['volume', extra.volume], ['issue', extra.number], ['page', extra.pages], ['publisher', extra.publisher]] as const) {
      if (val && !fieldText(next, key)) next[key] = val;
    }
  }
  return next;
}

/** CSL case protection: text inside stays as written when a style changes title case. */
export const NOCASE_OPEN = '<span class="nocase">';
export const NOCASE_CLOSE = '</span>';

/** Plain text of a CSL rich-text value: case protection (`<span class="nocase">DNA</span>` → `DNA`) and every other tag removed by a parser. */
export function stripNocase(s: string): string {
  return richToPlain(s);
}

/** A text field's value ("" when absent). */
export function fieldText(item: CslItem, key: string): string {
  if (key in DATE_FIELDS) return formatItemDate(item[key] as CslDate | undefined);
  const v = item[key];
  return typeof v === 'string' || typeof v === 'number' ? String(v) : '';
}

/** Sets a text or date field; an empty value removes it. Returns a new item. */
export function withField(item: CslItem, key: string, value: string): CslItem {
  const next: CslItem = { ...item };
  const v = value.trim();
  if (key in DATE_FIELDS) {
    const d = parseItemDate(v);
    if (d) next[key] = d;
    else delete next[key];
    return next;
  }
  if (v) next[key] = v;
  else delete next[key];
  return next;
}

/** Changes the item type, keeping every field (fields the new type does not show stay stored). */
export function withItemType(item: CslItem, type: string): CslItem {
  return { ...item, type: normalizeItemType(type) };
}

/** The display fields the rest of the library reads, derived from the item. */
export function displayFieldsOf(item: CslItem): { title: string; authors_display: string; year: number | null; venue: string; doi: string | null } {
  const venue = fieldText(item, 'container-title') || fieldText(item, 'publisher') || '';
  return {
    title: stripNocase(fieldText(item, 'title')),
    authors_display: creatorsDisplay(creatorsOf(item)),
    year: yearOfItemDate(item.issued),
    venue,
    doi: fieldText(item, 'DOI') || null,
  };
}

/**
 * Applies an edited item to a record: stores it and keeps title, authors, year, venue and DOI
 * (and the volume/issue/pages/publisher extras used by older exports) in step with it.
 */
export function applyItemToDoc(doc: DocRecord, item: CslItem, extra?: DocExtraUserMeta | null): void {
  const d = displayFieldsOf(item);
  doc.csl = item;
  if (d.title) doc.title = d.title;
  doc.authors_display = d.authors_display;
  doc.year = d.year;
  doc.venue = d.venue;
  doc.doi = d.doi;
  if (extra) {
    extra.volume = fieldText(item, 'volume');
    extra.number = fieldText(item, 'issue');
    extra.pages = fieldText(item, 'page');
    extra.publisher = fieldText(item, 'publisher');
    extra.bibType = BIBTEX_FOR_EXTRA[item.type] ?? 'misc';
  }
}

const BIBTEX_FOR_EXTRA: Record<string, string> = {
  'article-journal': 'article',
  'article-magazine': 'article',
  'article-newspaper': 'article',
  review: 'article',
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

/** Natural ("human") comparison: "Vol 2" before "Vol 10", case-insensitive. */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}
