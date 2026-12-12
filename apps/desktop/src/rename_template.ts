// File-name templates: how Folio names attachment files from their item's metadata.
//
// Syntax (Folio's own):
//   {variable|option|option=value}   a value from the item; options shape it
//   [ ... ]                          an optional group: dropped whole when any variable in it is empty
//   any other text                   copied as is; write \{ \} \[ \] \| \\ for the characters themselves
//
// Variables: author (first author; "Smith and Jones" for two, "Smith et al." for more),
// authors (all authors), editors, creators (authors, else editors), authorcount, year, title,
// shorttitle, journal, journalabbr, publisher, volume, issue, pages, citekey, itemtype, doi.
//
// Options for every variable: case=lower|upper|title|sentence|snake|kebab|camel,
// prefix=TEXT, suffix=TEXT (only when the value is not empty), words=N, chars=N (truncate),
// sep=TEXT (replace spaces inside the value).
// Options for author/authors/editors/creators: max=N (names before "et al."), etal=TEXT
// (default " et al."; etal= with nothing drops it), join=TEXT (default ", "), and=TEXT (before
// the last name, default " and " for author, the join otherwise), form=family|initials|full|
// family-initials ("Smith", "JS"-style initial of the family name, "Jane Smith", "Smith J").
//
// Default: {author|suffix= - }{year|suffix= - }{title|words=12}
//   → "Smith and Jones - 2020 - Learning to rank with partial labels.pdf"

import type { DocRecord } from './bridge';
import { creatorsOf, fieldText, itemOf, itemTypeLabel, yearOfItemDate, type Creator, type CslItem } from './csl_item';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';

export const DEFAULT_RENAME_TEMPLATE = '{author|suffix= - }{year|suffix= - }{title|words=12}';

/** The metadata a template can use. */
export interface RenameFields {
  creators: Creator[];
  year: string;
  title: string;
  shortTitle: string;
  journal: string;
  journalAbbr: string;
  publisher: string;
  volume: string;
  issue: string;
  pages: string;
  citekey: string;
  itemType: string;
  doi: string;
}

export const RENAME_VARIABLES = [
  'author',
  'authors',
  'editors',
  'creators',
  'authorcount',
  'year',
  'title',
  'shorttitle',
  'journal',
  'journalabbr',
  'publisher',
  'volume',
  'issue',
  'pages',
  'citekey',
  'itemtype',
  'doi',
] as const;

const COMMON_OPTIONS = ['case', 'prefix', 'suffix', 'words', 'chars', 'sep'];
const NAME_OPTIONS = ['max', 'etal', 'join', 'and', 'form'];
const NAME_VARS = new Set(['author', 'authors', 'editors', 'creators']);
const CASES = ['lower', 'upper', 'title', 'sentence', 'snake', 'kebab', 'camel'];
const FORMS = ['family', 'initials', 'full', 'family-initials'];

type Part = { kind: 'text'; text: string } | { kind: 'var'; name: string; opts: Map<string, string> } | { kind: 'group'; parts: Part[] };

export type ParsedTemplate = { ok: true; parts: Part[] } | { ok: false; error: string };

/** Parses a template; the error says what is wrong in plain words. */
export function parseRenameTemplate(src: string): ParsedTemplate {
  let i = 0;
  const stack: Part[][] = [[]];
  let text = '';
  const flush = () => {
    if (text) stack[stack.length - 1].push({ kind: 'text', text });
    text = '';
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '\\' && i + 1 < src.length) {
      text += src[i + 1];
      i += 2;
      continue;
    }
    if (c === '[') {
      flush();
      stack.push([]);
      i++;
      continue;
    }
    if (c === ']') {
      flush();
      if (stack.length === 1) return { ok: false, error: `"]" at position ${i + 1} closes no group` };
      const parts = stack.pop()!;
      stack[stack.length - 1].push({ kind: 'group', parts });
      i++;
      continue;
    }
    if (c === '}') return { ok: false, error: `"}" at position ${i + 1} closes no variable` };
    if (c === '{') {
      flush();
      // Read up to the matching unescaped "}".
      let j = i + 1;
      let body = '';
      const segs: string[] = [];
      while (j < src.length && src[j] !== '}') {
        if (src[j] === '\\' && j + 1 < src.length) {
          body += src[j + 1];
          j += 2;
          continue;
        }
        if (src[j] === '{') return { ok: false, error: `"{" inside a variable at position ${j + 1}` };
        if (src[j] === '|') {
          segs.push(body);
          body = '';
        } else body += src[j];
        j++;
      }
      if (j >= src.length) return { ok: false, error: `the variable starting at position ${i + 1} is not closed with "}"` };
      segs.push(body);
      const name = segs[0].trim().toLowerCase();
      if (!(RENAME_VARIABLES as readonly string[]).includes(name)) {
        return { ok: false, error: name ? `unknown variable "${name}" (use one of: ${RENAME_VARIABLES.join(', ')})` : `empty variable at position ${i + 1}` };
      }
      const opts = new Map<string, string>();
      for (const seg of segs.slice(1)) {
        const eq = seg.indexOf('=');
        const key = (eq < 0 ? seg : seg.slice(0, eq)).trim().toLowerCase();
        const value = eq < 0 ? '' : seg.slice(eq + 1);
        const allowed = COMMON_OPTIONS.includes(key) || (NAME_VARS.has(name) && NAME_OPTIONS.includes(key));
        if (!allowed) return { ok: false, error: `"${key}" is not an option of {${name}}` };
        if ((key === 'words' || key === 'chars' || key === 'max') && !/^\d{1,4}$/.test(value.trim())) {
          return { ok: false, error: `${key}= needs a whole number in {${name}}` };
        }
        if (key === 'case' && !CASES.includes(value.trim())) return { ok: false, error: `case= must be one of ${CASES.join(', ')}` };
        if (key === 'form' && !FORMS.includes(value.trim())) return { ok: false, error: `form= must be one of ${FORMS.join(', ')}` };
        opts.set(key, key === 'prefix' || key === 'suffix' || key === 'etal' || key === 'join' || key === 'and' || key === 'sep' ? value : value.trim());
      }
      stack[stack.length - 1].push({ kind: 'var', name, opts });
      i = j + 1;
      continue;
    }
    text += c;
    i++;
  }
  flush();
  if (stack.length > 1) return { ok: false, error: 'a "[" group is not closed with "]"' };
  return { ok: true, parts: stack[0] };
}

function nameForm(c: Creator, form: string): string {
  if (c.literal) return c.literal.trim();
  const family = c.family.trim();
  const given = c.given.trim();
  const initials = given
    .split(/[\s.-]+/)
    .filter(Boolean)
    .map((g) => g[0].toUpperCase())
    .join('');
  switch (form) {
    case 'initials':
      return family ? family[0].toUpperCase() : initials;
    case 'full':
      return [given, family].filter(Boolean).join(' ');
    case 'family-initials':
      return [family, initials].filter(Boolean).join(' ');
    default:
      return family || given;
  }
}

function namesValue(name: string, f: RenameFields, opts: Map<string, string>): string {
  const role = (r: string) => f.creators.filter((c) => c.role === r);
  const authors = role('author');
  const list = name === 'editors' ? role('editor') : name === 'creators' ? (authors.length ? authors : role('editor')) : authors.length ? authors : name === 'author' ? role('editor') : authors;
  const form = opts.get('form') ?? 'family';
  const names = list.map((c) => nameForm(c, form)).filter(Boolean);
  if (!names.length) return '';
  const isFirst = name === 'author';
  const max = opts.has('max') ? Math.max(1, Number(opts.get('max'))) : isFirst ? 2 : names.length;
  const etal = opts.has('etal') ? opts.get('etal')! : ' et al.';
  const join = opts.get('join') ?? ', ';
  const and = opts.get('and') ?? (isFirst ? ' and ' : join);
  if (names.length > max) {
    // "Smith et al.": with the default first-author form, more than two names show one.
    const keep = isFirst && !opts.has('max') ? 1 : max;
    return names.slice(0, keep).join(join) + etal;
  }
  if (names.length === 1) return names[0];
  return names.slice(0, -1).join(join) + and + names[names.length - 1];
}

function rawValue(name: string, f: RenameFields, opts: Map<string, string>): string {
  switch (name) {
    case 'author':
    case 'authors':
    case 'editors':
    case 'creators':
      return namesValue(name, f, opts);
    case 'authorcount': {
      const n = f.creators.filter((c) => c.role === 'author').length;
      return n ? String(n) : '';
    }
    case 'year':
      return f.year;
    case 'title':
      return f.title;
    case 'shorttitle':
      return f.shortTitle || f.title.split(/[:.?!]\s/)[0];
    case 'journal':
      return f.journal;
    case 'journalabbr':
      return f.journalAbbr;
    case 'publisher':
      return f.publisher;
    case 'volume':
      return f.volume;
    case 'issue':
      return f.issue;
    case 'pages':
      return f.pages;
    case 'citekey':
      return f.citekey;
    case 'itemtype':
      return f.itemType;
    case 'doi':
      return f.doi;
    default:
      return '';
  }
}

function applyCase(v: string, mode: string): string {
  const words = v.split(/\s+/).filter(Boolean);
  switch (mode) {
    case 'lower':
      return v.toLowerCase();
    case 'upper':
      return v.toUpperCase();
    case 'title':
      return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
    case 'sentence':
      return v ? v[0].toUpperCase() + v.slice(1).toLowerCase() : v;
    case 'snake':
      return words.map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')).filter(Boolean).join('_');
    case 'kebab':
      return words.map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')).filter(Boolean).join('-');
    case 'camel':
      return words
        .map((w) => w.replace(/[^\p{L}\p{N}]+/gu, ''))
        .filter(Boolean)
        .map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
        .join('');
    default:
      return v;
  }
}

function shaped(name: string, f: RenameFields, opts: Map<string, string>): string {
  // Characters that cannot be in a file name never come from the data.
  let v = rawValue(name, f, opts)
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!v) return '';
  if (opts.has('words')) {
    const n = Number(opts.get('words'));
    const w = v.split(' ');
    if (w.length > n) v = w.slice(0, n).join(' ').replace(/[,;:.\-–—]+$/, '');
  }
  if (opts.has('chars')) {
    const n = Number(opts.get('chars'));
    if (v.length > n) {
      const cut = v.slice(0, n);
      const sp = cut.lastIndexOf(' ');
      v = (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[,;:.\-–—\s]+$/, '');
    }
  }
  if (opts.has('case')) v = applyCase(v, opts.get('case')!);
  if (opts.has('sep')) v = v.replace(/ /g, opts.get('sep')!);
  return (opts.get('prefix') ?? '') + v + (opts.get('suffix') ?? '');
}

function render(parts: Part[], f: RenameFields): { text: string; missing: boolean } {
  let out = '';
  let missing = false;
  for (const p of parts) {
    if (p.kind === 'text') out += p.text;
    else if (p.kind === 'var') {
      const v = shaped(p.name, f, p.opts);
      if (!v) missing = true;
      out += v;
    } else {
      const g = render(p.parts, f);
      if (!g.missing) out += g.text;
    }
  }
  return { text: out, missing };
}

/** Makes a name safe on Windows, macOS and Linux: no reserved characters, no leading dots,
 * no trailing dots or spaces, at most `max` characters. Empty stays empty. */
export function cleanFileStem(s: string, max = 150): string {
  let v = s
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  if (v.length > max) v = v.slice(0, max);
  return v.replace(/[.\s]+$/, '');
}

/** The file name for an item from a parsed template (without extension); '' when nothing is left. */
export function renderRenameTemplate(t: ParsedTemplate, f: RenameFields): string {
  if (!t.ok) return '';
  return cleanFileStem(render(t.parts, f).text);
}

/** The metadata of a library record, as the template sees it. */
export function renameFieldsOf(doc: DocRecord, extra?: DocExtraUserMeta | null, item: CslItem = itemOf(doc, extra)): RenameFields {
  const y = yearOfItemDate(item.issued) ?? doc.year;
  return {
    creators: creatorsOf(item),
    year: y ? String(y) : '',
    title: fieldText(item, 'title') || doc.title,
    shortTitle: fieldText(item, 'title-short'),
    journal: fieldText(item, 'container-title') || doc.venue,
    journalAbbr: fieldText(item, 'container-title-short'),
    publisher: fieldText(item, 'publisher'),
    volume: fieldText(item, 'volume'),
    issue: fieldText(item, 'issue'),
    pages: fieldText(item, 'page'),
    citekey: doc.citekey || '',
    itemType: itemTypeLabel(item.type),
    doi: (doc.doi || fieldText(item, 'DOI') || '').replace(/\//g, '_'),
  };
}

/** `name.ext`, keeping the extension lower-case; the stem falls back to `fallback`. */
export function withExtension(stem: string, ext: string, fallback = 'attachment'): string {
  const e = ext.replace(/^\./, '').toLowerCase();
  const s = cleanFileStem(stem) || fallback;
  return e ? `${s}.${e}` : s;
}
