// One pass over the source, before formatting or injecting metadata. Keep absolute UTF-16
// offsets so diagnostics, one-key repairs, renames and exports agree with the textarea.
import { verifiedCaptures, type TextRange } from './writing_ranges';
export interface WritingCitation {
  key: string;
  /** Includes the @ sign. The end offset is exclusive. */
  start: number;
  end: number;
  supported: boolean;
}

export interface WritingPart {
  kind: 'text' | 'literal' | 'code' | 'math' | 'citation';
  text: string;
  start: number;
  end: number;
  citations?: WritingCitation[];
  bold?: boolean;
  italic?: boolean;
}

export interface WritingLine {
  raw: string;
  /** Same offsets as raw. A captured '>' or '*' can never act as Markdown. */
  syntax: string;
  start: number;
  code?: 'fence' | 'content';
}

export const WRITER_KEY = /^[A-Za-z0-9_:-]+$/;

/** Fenced and indented code must be recognized before a line is trimmed for display. */
export function writingLines(markdown: string, captured?: TextRange[]): WritingLine[] {
  const lines: WritingLine[] = [];
  const spans = verifiedCaptures(markdown, captured);
  let index = 0;
  let fence = '';
  let start = 0;
  for (const source of markdown.split('\n')) {
    const raw = source.replace(/\r$/, '');
    const end = start + raw.length;
    while (index < spans.length && spans[index].start + spans[index].text.length <= start) index++;
    let cursor = start, masked = '';
    for (let i = index; i < spans.length && spans[i].start < end; i++) {
      const span = spans[i];
      const left = Math.max(start, span.start);
      masked += markdown.slice(cursor, left);
      cursor = Math.min(end, span.start + span.text.length);
      masked += 'x'.repeat(cursor - left);
    }
    const syntax = masked ? masked + markdown.slice(cursor, end) : raw;
    const trimmed = syntax.trim();
    let code: WritingLine['code'];
    if (fence) {
      if (trimmed.startsWith(fence) && !trimmed.slice(fence.length).replaceAll(fence[0], '')) {
        code = 'fence';
        fence = '';
      } else code = 'content';
    } else if (/^(?: {4}| *\t)/.test(syntax)) {
      code = 'content';
    } else {
      const marker = trimmed.match(/^(`{3,}|~{3,})/);
      if (marker) {
        fence = marker[0];
        code = 'fence';
      }
    }
    lines.push({ raw, syntax, start, code });
    start += source.length + 1;
  }
  return lines;
}

// The bracketed form consumes an entire simple cluster. The bare form keeps unsupported
// punctuation inside a key so a prefix can never silently become a different paper.
const INLINE = new RegExp([
  /\\(?<escaped>[\\@`*_[\]<>$])/,
  /``(?<doubleCode>[^`\n]+)``|`(?<code>[^`\n]+)`/,
  // A closing math delimiter must touch the expression and cannot start another
  // price. In "$10 [@A] and $20" both dollar signs are prose.
  /\$\$(?<display>[^$\n]+)\$\$|\$(?!\s)(?<math>[^$\n]+)(?<!\s)\$(?!\d)/,
  /(?<link>\]\((?:[^()\r\n]|\([^()\r\n]*\))*\)|\b(?:https?:\/\/|mailto:)\S+)/,
  /\*\*(?!\s)(?<bold>[^*\n]+)(?<!\s)\*\*|\*(?!\s)(?<italic>[^*\n]+)(?<!\s)\*/,
  /\[(?<group>\s*@[A-Za-z0-9_:-]+(?:\s*[,;]\s*@[A-Za-z0-9_:-]+)*\s*)\]/,
  /@(?<key>[^\s[\](),;!?`*"'“”‘’]+)/,
].map((pattern) => pattern.source).join('|'), 'gu');

function tokenAt(key: string, start: number): WritingCitation {
  return { key, start, end: start + key.length + 1, supported: WRITER_KEY.test(key) };
}

function atBoundary(raw: string, at: number): boolean {
  const previous = raw[at - 1];
  if (previous === '[' && raw[at - 2] === '\\') return false;
  return !at || /[\s[;(,]/.test(previous) || (previous === '-' && /[\s[;]/.test(raw[at - 2] ?? ''));
}

/** Tokenize one non-code line. Escaped mentions, addresses, inline code, links, and
 * formulas are never reparsed as citations, even when a renderer removes their delimiters. */
export function writingInlineParts(raw: string, offset = 0, captured?: TextRange[]): WritingPart[] {
  const parts: WritingPart[] = [];
  // Split first so a source delimiter cannot consume an authored citation or
  // let surrounding Markdown reformat measured values or quoted examples.
  if (captured?.length) {
    let at = offset;
    for (const span of captured) {
      if (span.start >= offset + raw.length) break;
      const left = Math.max(at, span.start);
      const end = Math.min(offset + raw.length, span.start + span.text.length);
      if (end <= left) continue;
      if (left > at) parts.push(...writingInlineParts(raw.slice(at - offset, left - offset), at));
      parts.push({ kind: 'literal', text: raw.slice(left - offset, end - offset), start: left, end });
      at = end;
    }
    if (at < offset + raw.length) parts.push(...writingInlineParts(raw.slice(at - offset), at));
    return parts;
  }
  let cursor = 0;
  function textUntil(end: number) {
    if (end > cursor) parts.push({ kind: 'text', text: raw.slice(cursor, end), start: offset + cursor, end: offset + end });
  }
  for (const match of raw.matchAll(INLINE)) {
    const at = match.index!;
    const g = match.groups!;
    const start = offset + at;
    let end = start + match[0].length;
    let part: WritingPart;
    if (g.escaped || g.link) {
      part = { kind: 'literal', text: g.escaped || g.link, start, end };
    } else if (g.code || g.doubleCode) {
      part = { kind: 'code', text: g.code || g.doubleCode, start, end };
    } else if (g.display || g.math) {
      part = { kind: 'math', text: g.display || g.math, start, end };
    } else if (g.bold || g.italic) {
      textUntil(at);
      // Emphasis has no inner asterisks, so this recursion is limited to one level.
      const inner = writingInlineParts(g.bold || g.italic, start + (g.bold ? 2 : 1), captured);
      for (const piece of inner) parts.push({ ...piece, bold: !!g.bold, italic: !!g.italic });
      cursor = end - offset;
      continue;
    } else if (g.group) {
      const citations = Array.from(match[0].matchAll(/@([A-Za-z0-9_:-]+)/g), (m) => tokenAt(m[1], start + m.index!));
      part = { kind: 'citation', text: match[0], start, end, citations };
    } else {
      if (!atBoundary(raw, at)) continue;
      const bracketed = raw[at - 1] === '[' && raw[end - offset] === ']';
      const key = bracketed ? g.key : g.key.replace(/[.:]+$/, '');
      if (!key) continue;
      const citation = tokenAt(key, start);
      end = citation.end;
      part = { kind: 'citation', text: `@${key}`, start, end, citations: [citation] };
    }
    textUntil(at);
    parts.push(part);
    cursor = end - offset;
  }
  textUntil(raw.length);
  return parts;
}

export function writingCitationGroups(markdown: string, captured?: TextRange[]): WritingPart[] {
  const groups: WritingPart[] = [];
  const protectedText = verifiedCaptures(markdown, captured);
  for (const { raw, start, code } of writingLines(markdown, protectedText)) {
    if (code || !raw.includes('@')) continue;
    for (const part of writingInlineParts(raw, start, protectedText)) {
      if (part.citations) groups.push(part);
    }
  }
  return groups;
}

export function writingCitations(markdown: string, captured?: TextRange[]): WritingCitation[] {
  return writingCitationGroups(markdown, captured).flatMap((part) => part.citations!);
}
