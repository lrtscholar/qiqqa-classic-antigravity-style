// Advanced search (pure, unit-tested): a tree of conditions in nested all/any groups, the filter
// that applies it to library records, a compiler to the library's query language, and a parser
// that turns a query (or an old saved search) back into conditions for the builder.
//
// What the query language can express (and so what "Search" puts in the search box):
//   - text fields with "contains" / "does not contain": title, creator, publication, DOI,
//     citation key, tag, comment, annotation, any field;
//   - year "is", "before", "after";
//   - one group joined by "all" (AND), or by "any" (OR) when it has no negative conditions.
// Everything else (nested groups, "is" / "is not" on text, date added, item type, collection,
// attachments, notes, annotations present, retracted, reading stage, rating, favourite) is applied
// by the filter function and saved with the smart collection as the condition tree itself.

import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { foldForSearch } from './quick_search_core';

export type AdvFieldId =
  | 'any'
  | 'title'
  | 'creator'
  | 'year'
  | 'publication'
  | 'doi'
  | 'citekey'
  | 'abstract'
  | 'tag'
  | 'comment'
  | 'annotation'
  | 'date_added'
  | 'item_type'
  | 'collection'
  | 'reading_stage'
  | 'rating'
  | 'has_attachment'
  | 'has_notes'
  | 'has_annotations'
  | 'favourite'
  | 'retracted';

export type AdvOp = 'is' | 'is_not' | 'contains' | 'not_contains' | 'before' | 'after' | 'in_last_days' | 'is_true' | 'is_false';

export interface AdvCondition {
  kind: 'cond';
  field: AdvFieldId;
  op: AdvOp;
  value: string;
}

export interface AdvGroup {
  kind: 'group';
  join: 'all' | 'any';
  children: AdvNode[];
}

export type AdvNode = AdvCondition | AdvGroup;

export type AdvValueKind = 'text' | 'year' | 'date' | 'days' | 'choice' | 'none' | 'number';

export interface AdvFieldDef {
  id: AdvFieldId;
  label: string;
  ops: AdvOp[];
  /** Value input for each operator (by default `value`). */
  value: AdvValueKind;
  /** Query-language field name when the field can be written as a query. */
  queryField?: string;
}

const TEXT_OPS: AdvOp[] = ['contains', 'not_contains', 'is', 'is_not'];
const FLAG_OPS: AdvOp[] = ['is_true', 'is_false'];

export const ADV_FIELDS: AdvFieldDef[] = [
  { id: 'any', label: 'Any field', ops: ['contains', 'not_contains'], value: 'text', queryField: 'all' },
  { id: 'title', label: 'Title', ops: TEXT_OPS, value: 'text', queryField: 'title' },
  { id: 'creator', label: 'Creator', ops: TEXT_OPS, value: 'text', queryField: 'author' },
  { id: 'year', label: 'Year', ops: ['is', 'is_not', 'before', 'after'], value: 'year', queryField: 'year' },
  { id: 'publication', label: 'Publication', ops: TEXT_OPS, value: 'text', queryField: 'venue' },
  { id: 'doi', label: 'DOI', ops: TEXT_OPS, value: 'text', queryField: 'doi' },
  { id: 'citekey', label: 'Citation key', ops: TEXT_OPS, value: 'text', queryField: 'citekey' },
  { id: 'abstract', label: 'Abstract', ops: ['contains', 'not_contains'], value: 'text' },
  { id: 'tag', label: 'Tag', ops: TEXT_OPS, value: 'text', queryField: 'tag' },
  { id: 'comment', label: 'Comment', ops: ['contains', 'not_contains'], value: 'text', queryField: 'comment' },
  { id: 'annotation', label: 'Annotation text', ops: ['contains', 'not_contains'], value: 'text', queryField: 'annotation' },
  { id: 'date_added', label: 'Date added', ops: ['before', 'after', 'in_last_days'], value: 'date' },
  { id: 'item_type', label: 'Item type', ops: ['is', 'is_not'], value: 'choice' },
  { id: 'collection', label: 'Collection', ops: ['is', 'is_not'], value: 'choice' },
  { id: 'reading_stage', label: 'Reading stage', ops: ['is', 'is_not'], value: 'choice' },
  { id: 'rating', label: 'Rating', ops: ['is', 'before', 'after'], value: 'number' },
  { id: 'has_attachment', label: 'Has a PDF or EPUB', ops: FLAG_OPS, value: 'none' },
  { id: 'has_notes', label: 'Has notes', ops: FLAG_OPS, value: 'none' },
  { id: 'has_annotations', label: 'Has annotations', ops: FLAG_OPS, value: 'none' },
  { id: 'favourite', label: 'Starred', ops: FLAG_OPS, value: 'none' },
  { id: 'retracted', label: 'Retracted or with a concern', ops: FLAG_OPS, value: 'none' },
];

export const ADV_OP_LABELS: Record<AdvOp, string> = {
  is: 'is',
  is_not: 'is not',
  contains: 'contains',
  not_contains: 'does not contain',
  before: 'is before',
  after: 'is after',
  in_last_days: 'is in the last (days)',
  is_true: 'yes',
  is_false: 'no',
};

/** Operator labels that read better for numbers ("less than" rather than "before"). */
export function opLabel(field: AdvFieldId, op: AdvOp): string {
  if (field === 'rating' && op === 'before') return 'is less than';
  if (field === 'rating' && op === 'after') return 'is more than';
  return ADV_OP_LABELS[op];
}

export function fieldDef(id: AdvFieldId): AdvFieldDef {
  return ADV_FIELDS.find((f) => f.id === id) ?? ADV_FIELDS[0];
}

/** The value input an operator needs. */
export function valueKind(c: Pick<AdvCondition, 'field' | 'op'>): AdvValueKind {
  if (c.op === 'is_true' || c.op === 'is_false') return 'none';
  if (c.op === 'in_last_days') return 'days';
  return fieldDef(c.field).value;
}

export function newCondition(field: AdvFieldId = 'title'): AdvCondition {
  return { kind: 'cond', field, op: fieldDef(field).ops[0], value: '' };
}

export function newGroup(join: 'all' | 'any' = 'all', children: AdvNode[] = [newCondition()]): AdvGroup {
  return { kind: 'group', join, children };
}

/** Keeps only well-formed nodes (saved data may be old or edited by hand). */
export function normalizeGroup(raw: unknown, depth = 0): AdvGroup | null {
  const g = raw as Partial<AdvGroup> | null;
  if (!g || g.kind !== 'group' || !Array.isArray(g.children) || depth > 8) return null;
  const children: AdvNode[] = [];
  for (const c of g.children) {
    const n = c as { kind?: string; field?: unknown; op?: unknown; value?: unknown } | null;
    if (n?.kind === 'group') {
      const sub = normalizeGroup(n, depth + 1);
      if (sub) children.push(sub);
    } else if (n?.kind === 'cond' && ADV_FIELDS.some((f) => f.id === n.field)) {
      const def = fieldDef(n.field as AdvFieldId);
      if (def.ops.includes(n.op as AdvOp)) children.push({ kind: 'cond', field: def.id, op: n.op as AdvOp, value: String(n.value ?? '') });
    }
  }
  return { kind: 'group', join: g.join === 'any' ? 'any' : 'all', children };
}

/** True when a condition has the value its operator needs. */
export function conditionComplete(c: AdvCondition): boolean {
  const k = valueKind(c);
  if (k === 'none') return true;
  const v = c.value.trim();
  if (!v) return false;
  if (k === 'year') return /^-?\d{1,4}$/.test(v);
  if (k === 'days' || k === 'number') return /^\d+$/.test(v);
  if (k === 'date') return !Number.isNaN(Date.parse(v));
  return true;
}

/** Drops incomplete conditions and empty groups; a group of one group is unwrapped. */
export function pruneGroup(g: AdvGroup): AdvGroup {
  const children: AdvNode[] = [];
  for (const c of g.children) {
    if (c.kind === 'cond') {
      if (conditionComplete(c)) children.push(c);
    } else {
      const sub = pruneGroup(c);
      if (sub.children.length === 1) children.push(sub.children[0]);
      else if (sub.children.length > 1) children.push(sub);
    }
  }
  return { kind: 'group', join: g.join, children };
}

// ------------------------------------------------------------------------------------------
// Filter function
// ------------------------------------------------------------------------------------------

/** What the filter needs to know beyond the record itself. */
export interface AdvContext {
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  /** Collection ids the record is in. */
  collectionIds: (docId: string) => string[];
  /** Linked notes for the record. */
  notesCount: (docId: string) => number;
  /** 'retracted' | 'concern' | 'clear' | 'unchecked'. */
  retraction: (doi: string | null) => string;
  /** CSL item type of the record (article-journal, book…). */
  itemType: (d: DocRecord, extra: DocExtraUserMeta) => string;
  now?: number;
}

function textOf(field: AdvFieldId, d: DocRecord, ex: DocExtraUserMeta): string | string[] {
  switch (field) {
    case 'title':
      return d.title;
    case 'creator':
      return d.authors_display;
    case 'publication':
      return d.venue;
    case 'doi':
      return d.doi ?? '';
    case 'citekey':
      return d.citekey;
    case 'abstract':
      return d.abstract_text;
    case 'tag':
      return [...d.tags, ...d.auto_tags];
    case 'comment':
      return ex.comments ?? '';
    case 'annotation':
      return [...(ex.highlights ?? []).map((h) => `${h.text} ${h.comment} ${h.tags.join(' ')}`), ...(ex.boxAnnotations ?? []).map((b) => `${b.text} ${b.extractedText ?? ''} ${b.tags.join(' ')}`)].join(' ');
    default:
      return [d.title, d.authors_display, String(d.year ?? ''), d.venue, d.citekey, d.doi ?? '', d.abstract_text, ...d.tags, ...d.auto_tags, ex.comments ?? '', ex.publisher ?? ''].join(' ');
  }
}

function textMatch(op: AdvOp, hay: string | string[], value: string): boolean {
  const v = foldForSearch(value.trim());
  if (Array.isArray(hay)) {
    // Tags: "is" means one tag equals the value; "contains" one tag holds it.
    const items = hay.map(foldForSearch);
    switch (op) {
      case 'is':
        return items.includes(v);
      case 'is_not':
        return !items.includes(v);
      case 'contains':
        return items.some((t) => t.includes(v));
      case 'not_contains':
        return !items.some((t) => t.includes(v));
      default:
        return false;
    }
  }
  const h = foldForSearch(hay.trim());
  switch (op) {
    case 'is':
      return h === v;
    case 'is_not':
      return h !== v;
    case 'contains':
      return h.includes(v);
    case 'not_contains':
      return !h.includes(v);
    default:
      return false;
  }
}

const DAY = 864e5;

function dateAddedMs(ex: DocExtraUserMeta): number | null {
  const t = Date.parse(ex.dateAdded || '');
  return Number.isFinite(t) ? t : null;
}

/** True when `d` meets the condition. */
export function matchCondition(c: AdvCondition, d: DocRecord, ctx: AdvContext): boolean {
  const ex = ctx.getExtra(d);
  const flag = (yes: boolean) => (c.op === 'is_true' ? yes : !yes);
  switch (c.field) {
    case 'year': {
      const want = Number(c.value);
      if (d.year === null || d.year === undefined) return c.op === 'is_not';
      if (c.op === 'is') return d.year === want;
      if (c.op === 'is_not') return d.year !== want;
      if (c.op === 'before') return d.year < want;
      if (c.op === 'after') return d.year > want;
      return false;
    }
    case 'rating': {
      const want = Number(c.value);
      if (c.op === 'is') return d.rating === want;
      if (c.op === 'before') return d.rating < want;
      if (c.op === 'after') return d.rating > want;
      return false;
    }
    case 'date_added': {
      const t = dateAddedMs(ex);
      if (t === null) return false;
      if (c.op === 'in_last_days') return t >= (ctx.now ?? Date.now()) - Number(c.value) * DAY;
      const ref = Date.parse(c.value);
      if (!Number.isFinite(ref)) return false;
      // "Before 2024-03-01" excludes that day; "after" starts the day after.
      return c.op === 'before' ? t < ref : t >= ref + DAY;
    }
    case 'item_type': {
      const is = ctx.itemType(d, ex) === c.value;
      return c.op === 'is' ? is : !is;
    }
    case 'collection': {
      const is = ctx.collectionIds(d.id).includes(c.value);
      return c.op === 'is' ? is : !is;
    }
    case 'reading_stage': {
      const stage = (d.reading_stage || '').trim().toLowerCase();
      const is = stage === c.value.trim().toLowerCase();
      return c.op === 'is' ? is : !is;
    }
    case 'has_attachment':
      return flag(d.doc_kind !== 'vanilla');
    case 'has_notes':
      return flag(ctx.notesCount(d.id) > 0 || Boolean(ex.comments?.trim()));
    case 'has_annotations':
      return flag((ex.highlights?.length ?? 0) + (ex.boxAnnotations?.length ?? 0) > 0);
    case 'favourite':
      return flag(d.is_favourite);
    case 'retracted': {
      const s = ctx.retraction(d.doi);
      return flag(s === 'retracted' || s === 'concern');
    }
    default:
      return textMatch(c.op, textOf(c.field, d, ex), c.value);
  }
}

/** True when `d` meets the group (an empty group matches everything). */
export function matchGroup(g: AdvGroup, d: DocRecord, ctx: AdvContext): boolean {
  const kids = g.children.filter((c) => c.kind === 'group' || conditionComplete(c));
  if (kids.length === 0) return true;
  const test = (n: AdvNode) => (n.kind === 'group' ? matchGroup(n, d, ctx) : matchCondition(n, d, ctx));
  return g.join === 'all' ? kids.every(test) : kids.some(test);
}

// ------------------------------------------------------------------------------------------
// Query language
// ------------------------------------------------------------------------------------------

function quoteValue(v: string): string | null {
  const t = v.trim();
  if (!t || t.includes('"')) return null;
  return `"${t}"`;
}

function compileCondition(c: AdvCondition): { text: string; negative: boolean } | null {
  const def = fieldDef(c.field);
  if (def.queryField === undefined) return null;
  const prefix = def.queryField ? `${def.queryField}:` : '';
  if (c.field === 'year') {
    const y = Number(c.value);
    if (!Number.isInteger(y)) return null;
    if (c.op === 'is') return { text: `year:${y}`, negative: false };
    if (c.op === 'is_not') return { text: `year:${y}`, negative: true };
    if (c.op === 'before') return { text: `year:{0 TO ${y}}`, negative: false };
    if (c.op === 'after') return { text: `year:{${y} TO 9999}`, negative: false };
    return null;
  }
  if (c.op !== 'contains' && c.op !== 'not_contains') return null;
  const q = quoteValue(c.value);
  if (!q) return null;
  return { text: `${prefix}${q}`, negative: c.op === 'not_contains' };
}

/**
 * The query-language form of a (pruned) group, or null when the language cannot express it
 * (then the condition tree is applied by `matchGroup`).
 */
export function compileToQuery(raw: AdvGroup): string | null {
  const g = pruneGroup(raw);
  if (g.children.length === 0) return '';
  if (g.children.some((c) => c.kind === 'group')) return null;
  const parts = (g.children as AdvCondition[]).map(compileCondition);
  if (parts.some((p) => p === null)) return null;
  const ok = parts as { text: string; negative: boolean }[];
  // A query of only exclusions matches nothing in the query language.
  if (ok.every((p) => p.negative)) return null;
  if (g.join === 'any') {
    if (ok.some((p) => p.negative)) return null;
    return ok.length === 1 ? ok[0].text : ok.map((p) => p.text).join(' OR ');
  }
  if (ok.length === 1) return ok[0].text;
  return ok.map((p) => `${p.negative ? '-' : '+'}${p.text}`).join(' ');
}

const QUERY_FIELD_TO_ADV: Record<string, AdvFieldId> = {
  all: 'any',
  title: 'title',
  author: 'creator',
  authors: 'creator',
  venue: 'publication',
  journal: 'publication',
  publication: 'publication',
  doi: 'doi',
  citekey: 'citekey',
  key: 'citekey',
  tag: 'tag',
  tags: 'tag',
  comment: 'comment',
  comments: 'comment',
  annotation: 'annotation',
  annotations: 'annotation',
  year: 'year',
};

/**
 * Turns a query back into conditions for the builder, or null when it uses syntax the builder
 * cannot show (proximity, fuzzy terms, wildcards, boosts, open ranges, unknown fields).
 */
export function parseQueryToGroup(query: string): AdvGroup | null {
  const q = query.trim();
  if (!q) return newGroup('all', []);
  const re = /([+-]?)(?:([a-zA-Z_]+):)?(?:"([^"]*)"|([[{][^\]}]*[\]}])|([^\s()]+))/g;
  const conds: AdvCondition[] = [];
  let sawAnd = false;
  let sawOr = false;
  let sawPlus = false;
  let pendingNot = false;
  let consumed = '';
  for (const m of q.matchAll(re)) {
    consumed += m[0];
    const [, sign, field, phrase, range, bare] = m;
    if (!field && !phrase && !range && bare) {
      if (bare === 'AND' || bare === '&&') {
        sawAnd = true;
        continue;
      }
      if (bare === 'OR' || bare === '||') {
        sawOr = true;
        continue;
      }
      if (bare === 'NOT' || bare === '!') {
        pendingNot = true;
        continue;
      }
    }
    if (sign === '+') sawPlus = true;
    const negative = sign === '-' || pendingNot;
    pendingNot = false;
    const adv: AdvFieldId | undefined = field ? QUERY_FIELD_TO_ADV[field.toLowerCase()] : 'any';
    if (!adv) return null;
    if (adv === 'year') {
      if (range) {
        const r = /^([[{])\s*(\d+)\s+TO\s+(\d+)\s*([\]}])$/i.exec(range);
        if (!r || r[1] !== '{' || r[4] !== '}' || negative) return null;
        if (r[2] === '0') conds.push({ kind: 'cond', field: 'year', op: 'before', value: r[3] });
        else if (r[3] === '9999') conds.push({ kind: 'cond', field: 'year', op: 'after', value: r[2] });
        else return null;
        continue;
      }
      const v = phrase ?? bare ?? '';
      if (!/^\d{1,4}$/.test(v)) return null;
      conds.push({ kind: 'cond', field: 'year', op: negative ? 'is_not' : 'is', value: v });
      continue;
    }
    if (range) return null;
    const value = phrase ?? bare ?? '';
    // Fuzzy, proximity, wildcard and boost syntax have no condition form.
    if (phrase === undefined && /[~*?^]/.test(value)) return null;
    if (phrase !== undefined && /"~/.test(m[0])) return null;
    if (!value.trim()) continue;
    conds.push({ kind: 'cond', field: adv, op: negative ? 'not_contains' : 'contains', value });
  }
  // Anything the pattern skipped (parentheses, proximity suffixes) means the query had more.
  if (consumed.replace(/\s+/g, '').length !== q.replace(/[\s()]+/g, '').length || /[()]/.test(q)) return null;
  if (sawOr && (sawAnd || sawPlus || conds.some((c) => c.op === 'not_contains' || c.op === 'is_not'))) return null;
  return newGroup(sawOr ? 'any' : 'all', conds);
}

/** Short words for a condition ("Title contains "graph""). */
export function describeCondition(c: AdvCondition, choiceLabel: (field: AdvFieldId, value: string) => string = (_f, v) => v): string {
  const def = fieldDef(c.field);
  const k = valueKind(c);
  if (k === 'none') return `${def.label}: ${c.op === 'is_true' ? 'yes' : 'no'}`;
  const v = k === 'choice' ? choiceLabel(c.field, c.value) : c.value.trim();
  return `${def.label} ${opLabel(c.field, c.op)} "${v}"`;
}

/** Words for a whole group, with brackets around nested groups. */
export function describeGroup(g: AdvGroup, choiceLabel?: (field: AdvFieldId, value: string) => string): string {
  const p = pruneGroup(g);
  if (p.children.length === 0) return 'all items';
  const join = p.join === 'all' ? ' and ' : ' or ';
  return p.children.map((c) => (c.kind === 'group' ? `(${describeGroup(c, choiceLabel)})` : describeCondition(c, choiceLabel))).join(join);
}
