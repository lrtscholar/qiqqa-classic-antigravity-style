// Captured prose is evidence. Only a tag emitted by the formatter for one
// verified library record can participate in a citation refresh. Offsets are
// UTF-16, like the textarea selection API. A digest avoids storing another
// full copy of every passage in the document.
import type { DocRecord } from './bridge';
import { stableHash } from './import_merge_core';

export interface OfficeTag {
  at: number; // Relative to the passage.
  text: string;
  key: string;
  libraryId: string;
  docId: string;
}

export interface OfficePassage {
  start: number;
  end: number;
  digest: string;
  tag?: OfficeTag;
  format?: 'obsidian' | 'bulleted';
}

export interface OfficeScope {
  passages?: OfficePassage[];
  libraryId?: string;
  verbatim?: boolean;
}

export interface OfficeInsertion {
  start: number;
  end: number;
  passages: OfficePassage[];
}

/** A later paste of the same string must not inherit an earlier identity. */
export const officeInsertion = new WeakMap<Event, OfficeInsertion>();

export function passage(text: string, start = 0, tag?: OfficeTag, format?: OfficePassage['format']): OfficePassage {
  return { start, end: start + text.length, digest: stableHash(text), ...(tag && { tag }), ...(format && { format }) };
}

export function shiftPassages(spans: OfficePassage[], by: number): OfficePassage[] {
  return spans.map((s) => ({ ...s, start: s.start + by, end: s.end + by }));
}

export function checkedPassages(text: string, spans?: OfficePassage[]): OfficePassage[] {
  if (spans === undefined) return [];
  let end = 0;
  if (!Array.isArray(spans)) return [passage(text)];
  for (const s of spans) {
    if (!Number.isSafeInteger(s?.start) || !Number.isSafeInteger(s.end) || s.start < end ||
        s.end <= s.start || s.end > text.length || stableHash(text.slice(s.start, s.end)) !== s.digest) {
      // Keep damaged imports editable and printable without guessing ownership.
      return [passage(text)];
    }
    end = s.end;
  }
  return spans;
}

export function verifiedTag(text: string, s: OfficePassage): OfficeTag | undefined {
  const t = s.tag;
  if (!t || !Number.isSafeInteger(t.at) || t.at < 0 || typeof t.text !== 'string' ||
      typeof t.key !== 'string' || !/^[A-Za-z0-9_:-]+(?:\.[A-Za-z0-9_:-]+)*$/.test(t.key) ||
      !t.docId || !t.libraryId || t.at + t.text.length > s.end - s.start ||
      !text.startsWith(t.text, s.start + t.at)) return;
  if (t.text === `[[@${t.key}]]` || t.text === `[@${t.key}]` ||
      (t.text.startsWith(`[@${t.key}, `) && /^pp?\. \d+(?:–\d+)?\]$/.test(t.text.slice(t.key.length + 4)))) return t;
}

/** Match both ID and unique key, including after a switch of library, a
 * deletion, an ambiguous rename or reuse of the old key by another paper. */
export function officeOwner(docs: readonly DocRecord[], libraryId?: string) {
  const ids = new Map<string, DocRecord | null>();
  const keys = new Map<string, DocRecord | null>();
  for (const d of docs) {
    const key = d.citekey.toLowerCase();
    ids.set(d.id, ids.has(d.id) ? null : d);
    keys.set(key, keys.has(key) ? null : d);
  }
  return (source: Pick<OfficeTag, 'libraryId' | 'docId' | 'key'>) => {
    if (!libraryId || source.libraryId !== libraryId || !source.docId || !source.key) return;
    const doc = ids.get(source.docId);
    return doc && doc === keys.get(source.key.toLowerCase()) ? doc : undefined;
  };
}

/** Move an untouched marker with a single edit. When the edit changes the
 * marker itself, preserve the user's text but retire the old identity. */
export function editedPassages(before: string, next: string, spans?: OfficePassage[], inserted?: OfficeInsertion): OfficePassage[] | undefined {
  if (inserted) {
    const { start, end, passages } = inserted;
    const delta = next.length - before.length;
    const kept: OfficePassage[] = [];
    for (const s of checkedPassages(before, spans)) {
      const tag = verifiedTag(before, s);
      // Keep both halves of a split passage. Only a complete tag may survive.
      const keep = (a: number, b: number, shift: number) => {
        if (a >= b) return;
        const at = s.start + (tag?.at ?? 0);
        const source = tag && at >= a && at + tag.text.length <= b ? { ...tag, at: at - a } : undefined;
        kept.push(passage(before.slice(a, b), a + shift, source, s.format));
      };
      keep(s.start, Math.min(start, s.end), 0);
      keep(Math.max(end, s.start), s.end, delta);
    }
    kept.push(...shiftPassages(checkedPassages(next.slice(start, end + delta), passages), start));
    return checkedPassages(next, kept.sort((a, b) => a.start - b.start));
  }
  if (spans === undefined || before === next) return spans;
  let left = 0;
  while (left < before.length && left < next.length && before[left] === next[left]) left++;
  let right = before.length;
  const delta = next.length - before.length;
  while (right > left && right + delta > left && before[right - 1] === next[right + delta - 1]) right--;
  const result: OfficePassage[] = [];
  for (const s of checkedPassages(before, spans)) {
    if (s.end <= left) result.push(s);
    else if (s.start >= right) result.push(...shiftPassages([s], delta));
    else {
      const start = Math.min(s.start, left);
      const end = Math.max(s.end, right) + delta;
      if (end <= start) continue;
      let tag = verifiedTag(before, s);
      if (tag) {
        const at = s.start + tag.at;
        if (at >= right) tag = { ...tag, at: at + delta - start };
        else if (at + tag.text.length > left) tag = undefined;
      }
      const prev = result.at(-1);
      if (prev && prev.end > start) {
        // A multi-passage replacement has no unambiguous interior boundaries.
        result[result.length - 1] = passage(next.slice(prev.start, end), prev.start);
      } else result.push(passage(next.slice(start, end), start, tag, s.format));
    }
  }
  return result.length ? result : undefined;
}

export function editWriterBody(w: { bodyMarkdown: string; passages?: OfficePassage[] }, next: string, inserted?: OfficeInsertion) {
  w.passages = editedPassages(w.bodyMarkdown, next, w.passages, inserted);
  w.bodyMarkdown = next;
}

export interface OfficePart {
  text: string;
  keys?: string[];
  locator?: string;
  literal?: boolean;
  format?: OfficePassage['format'];
}

const keyPattern = /@([A-Za-z0-9_:-]+(?:\.[A-Za-z0-9_:-]+)*)/g;
// Match whole tokens, never an address, an escaped @ or the prefix of a dotted
// key. Quoted and code passages in existing manuscripts also stay verbatim.
const syntax = /(?:^|\n)[ \t]*>[^\n]*|```[\s\S]*?```|`[^`\n]*`|“[^”]*”|"[^"]*"|‘[^’]*’|(?<!\w)'[^'\n]*'(?!\w)|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\[\[@[A-Za-z0-9_:.-]+\]\]|\[@[A-Za-z0-9_:.-]+(?:[ \t]*[;,][ \t]*@[A-Za-z0-9_:.-]+)*(?:, pp?\. \d+(?:–\d+)?)?\]|(?<![^\s[(;])@[A-Za-z0-9_:-]+(?:\.[A-Za-z0-9_:-]+)*/g;

function citation(text: string, keys: string[]): OfficePart {
  const locator = text.match(/, (pp?\. \d+(?:–\d+)?)\]$/)?.[1];
  return { text, keys, ...(locator && { locator }) };
}

function proseParts(text: string, verbatim: boolean, dottedKey: (key: string) => boolean): OfficePart[] {
  if (verbatim) return [{ text, literal: true }];
  const parts: OfficePart[] = [];
  let cursor = 0;
  for (const m of text.matchAll(syntax)) {
    if (m.index > cursor) parts.push({ text: text.slice(cursor, m.index) });
    const raw = m[0];
    const keys = /^(\[{1,2})?@/.test(raw) ? Array.from(raw.matchAll(keyPattern), (k) => k[1]) : [];
    if (keys.length && keys.every((key) => !key.includes('.') || dottedKey(key))) parts.push(citation(raw, keys));
    else parts.push({ text: raw, literal: !raw.startsWith('$'), ...(/^\s*>/.test(raw) && { format: 'obsidian' as const }) });
    cursor = m.index + raw.length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}

/** One interpretation feeds previews, reference ordering, native calls and
 * downloads. Never scan formatted markup or data returned by a formatter. */
export function officeParts(text: string, docs: DocRecord[], scope: OfficeScope = {}, owners?: ReturnType<typeof officeOwner>): OfficePart[] {
  const parts: OfficePart[] = [];
  const owner = owners ?? (scope.passages ? officeOwner(docs, scope.libraryId) : undefined);
  const dottedKey = (key: string) => docs.some((d) => d.citekey === key);
  let cursor = 0;
  for (const s of checkedPassages(text, scope.passages)) {
    if (cursor < s.start) parts.push(...proseParts(text.slice(cursor, s.start), !!scope.verbatim, dottedKey));
    const tag = verifiedTag(text, s);
    const raw = text.slice(s.start, s.end);
    const literal = (text: string) => { if (text) parts.push({ text, literal: true, format: s.format }); };
    const doc = tag && owner?.(tag);
    if (doc && tag) {
      literal(raw.slice(0, tag.at));
      parts.push(citation(tag.text, [doc.citekey]));
      literal(raw.slice(tag.at + tag.text.length));
    } else literal(raw);
    cursor = s.end;
  }
  if (cursor < text.length) parts.push(...proseParts(text.slice(cursor), !!scope.verbatim, dottedKey));
  return parts;
}

/** Parse only the leading markup generated by the selected clip format. */
export function officeLines(parts: OfficePart[]) {
  const lines: OfficePart[][] = [[]];
  for (const p of parts) {
    const pieces = p.text.split('\n');
    pieces.forEach((text, i) => {
      if (i) lines.push([]);
      if (text) lines.at(-1)!.push({ ...p, text });
    });
  }
  return lines.map((runs) => {
    const first = runs[0];
    const prefix = !first ? '' : first.literal
      ? (first.format === 'obsidian' ? first.text.match(/^[ \t]*> /)?.[0] : first.format === 'bulleted' ? first.text.match(/^- /)?.[0] : '')
      : first.text.match(/^[ \t]*(?:#{1,3}|>|[-*]) /)?.[0];
    if (prefix) first.text = first.text.slice(prefix.length);
    return { kind: prefix?.trim() ?? '', runs };
  });
}

export interface OfficeRename { docId: string; from: string; to: string }

/** The bus verifies ownership against both snapshots. Never search and
 * replace the serialized Office record, captured prose, or review history. */
export function renameOfficeText(text: string, scope: OfficeScope, ev: OfficeRename) {
  const spans: OfficePassage[] = [];
  let count = 0, cursor = 0, out = '';
  function renameProse(raw: string) {
    return proseParts(raw, !!scope.verbatim, (key) => key === ev.from).map((p) => p.keys
      ? p.text.replace(keyPattern, (token, key: string) => {
        if (key !== ev.from) return token;
        count++;
        return '@' + ev.to;
      }) : p.text).join('');
  }
  for (const s of checkedPassages(text, scope.passages)) {
    out += renameProse(text.slice(cursor, s.start));
    let raw = text.slice(s.start, s.end);
    let tag = verifiedTag(text, s);
    if (tag && tag.libraryId === scope.libraryId && tag.docId === ev.docId && tag.key.toLowerCase() === ev.from.toLowerCase()) {
      const marker = tag.text.replace('@' + tag.key, '@' + ev.to);
      raw = raw.slice(0, tag.at) + marker + raw.slice(tag.at + tag.text.length);
      tag = { ...tag, text: marker, key: ev.to };
      count++;
    }
    spans.push(passage(raw, out.length, tag, s.format));
    out += raw;
    cursor = s.end;
  }
  out += renameProse(text.slice(cursor));
  return { text: out, count, passages: spans.length ? spans : undefined };
}
