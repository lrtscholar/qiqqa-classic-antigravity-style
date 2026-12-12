// Parse the source before formatting or injecting metadata. Keep absolute UTF-16
// offsets so diagnostics, one-key repairs, renames and exports agree with the textarea.
import { citationGroupPattern, citationKeyAt, compactCaptures, quotedText, sliceCaptures, verifiedCaptures, type TextRange } from './writing_ranges';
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
  locator?: NonNullable<ReturnType<typeof citationLocator>>;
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

/** The same spellings that the Inspector can rename must be protected
 * when an external Word document is imported without citation matching. */
export function* texCitationCalls(text: string) {
  for (const m of text.matchAll(/\\(?:cite[a-zA-Z]*|parencite|textcite|autocite)(?:\[[^\]]*\])*\{([^{}]+)\}/g)) {
    yield { start: m.index!, text: m[0], keys: m[1] };
  }
}

/** A standalone {key} is InCite syntax. TeX commands may separate any of
 * their arguments with spaces, comments or a soft break. Read balanced
 * groups in order, without interpreting arbitrary TeX or expanding macros. */
function scanCommands(
  body: string, captured: TextRange[] | undefined, quotes: TextRange[], lines: WritingLine[],
  quotedNames?: ReadonlyMap<number, number>,
): TextRange[] {
  if (!body.includes('\\')) return [];
  const verbatimOnly = !!quotedNames;
  // A copied or quoted command name, code sample or URL cannot consume
  // an independently authored placeholder in the following prose.
  const skip = [...quotes];
  for (const { raw, start, code } of lines) {
    if (!raw.includes('\\')) continue;
    if (code) { skip.push({ start, text: raw }); continue; }
    for (const part of parseParts(raw, start, captured)) {
      if (part.kind !== 'text' && part.kind !== 'citation') skip.push({ start: part.start, text: body.slice(part.start, part.end) });
    }
  }
  skip.sort((a, b) => a.start - b.start);
  let cursor = 0, verbatimEnd = 0;
  const ranges: TextRange[] = [];
  const command = /\\(?:([A-Za-z@]+)\*?|[\s\S])/g;
  function skipSpace(at: number) {
    let breaks = 0;
    while (at < body.length) {
      const c = body[at];
      if (c === '%') {
        const next = body.indexOf('\n', at);
        if (next < 0) return body.length;
        at = next + 1;
        continue;
      }
      if (!/\s/.test(c) || c === '\n' && ++breaks === 2) break;
      ++at;
    }
    return at;
  }
  for (let m = command.exec(body); m; m = command.exec(body)) {
    if (!m[1]) continue; // Includes an escaped backslash.
    if (verbatimOnly && !/^(?:[vV]erb|begin|lstinline|mintinline)$/.test(m[1])) continue;
    // A backtick or dollar inside a previous verbatim body cannot start
    // a Markdown span that hides a later command.
    while (cursor < skip.length && (skip[cursor].start < verbatimEnd || skip[cursor].start + skip[cursor].text.length <= m.index)) cursor++;
    if (cursor < skip.length && skip[cursor].start < command.lastIndex) continue;
    const limit = /^(?:text(?:tt|it|bf|rm|sf|sc|sl|up|normal)|emph|url|label|ref|cite[pt]?|parencite|autocite|textcite|end|lstinline)$/.test(m[1])
      ? 1 : /^(?:href|frac|textcolor)$/.test(m[1]) ? 2 : Infinity;
    const verb = /^[vV]erb$/.test(m[1]);
    let args = 0, pos = command.lastIndex, completeVerbatim = false;
    while (args < limit) {
      const start = verb ? pos : skipSpace(pos);
      const open = body[start];
      // TeX's inline verbatim form takes a delimiter selected by the
      // author. It must close on this line, even when the example contains
      // literal braces, backslashes or a command that takes more arguments.
      // FancyVerb's \Verb accepts options first. Lowercase \verb can
      // instead use '[' as its actual delimiter.
      const optional = m[1] === 'Verb' && open === '[';
      if (open && !/\s/.test(open) && (verb && !optional ||
          (m[1] === 'lstinline' || m[1] === 'mintinline' && args === 1) && open !== '[' && open !== '{')) {
        pos = start + 1;
        while (pos < body.length && body[pos] !== open && !/[\r\n]/.test(body[pos])) pos++;
        if (body[pos] === open) { pos++; completeVerbatim = true; }
        break;
      }
      if (open !== '[' && open !== '{') break;
      if (open === '{') args++;
      const closes = [open === '[' ? ']' : '}'];
      pos = start + 1;
      while (pos < body.length && closes.length) {
        const token = body[pos++];
        const close = closes.at(-1);
        if (token === '\n' && /^[ \t]*\r?\n/.test(body.slice(pos))) break;
        if (token === '\\' && pos < body.length) pos++;
        else if (token === '%' && !/^(?:href|url)$/.test(m[1])) {
          while (pos < body.length && body[pos] !== '\n') pos++;
        } else if (token === '{') closes.push('}');
        else if (token === '[' && close === ']') closes.push(']');
        else if (token === close) closes.pop();
      }
      if (closes.length) break;
      if (m[1] === 'lstinline' && args === 1 || m[1] === 'mintinline' && args === 2) {
        completeVerbatim = true;
        break;
      }
      if (m[1] === 'begin' && args === 1) {
        const environment = body.slice(start, pos);
        if (/^\{(?:[vV]erbatim\*?|lstlisting|minted)\}$/.test(environment)) {
          const closing = '\\end' + environment;
          const finish = body.indexOf(closing, pos);
          // Separate quoted instructions can each name a delimiter. Keep
          // parsing their intervening prose, including real verbatim calls.
          const opener = quotedNames?.get(m.index), closer = quotedNames?.get(finish);
          if (opener !== undefined && closer !== undefined && opener !== closer) break;
          completeVerbatim = finish >= 0;
          pos = finish < 0 ? body.length : finish + closing.length;
          break;
        }
        if (verbatimOnly || environment === '{document}') break;
      }
    }
    if (pos > command.lastIndex && (!verbatimOnly || completeVerbatim)) {
      ranges.push({ start: m.index, text: body.slice(m.index, pos) });
    }
    if (completeVerbatim) verbatimEnd = pos;
    command.lastIndex = pos;
  }
  return ranges;
}

/** Pair prose quotes only after masking complete verbatim examples. A
 * quoted command name with no body cannot eat the closing quotation mark.
 * Keep the outer command positions so a nested \cite cannot claim a rename. */
export function writingProtection(body: string, captured?: TextRange[], lines = writingLines(body, captured), paired?: TextRange[],
  uncertain?: TextRange[]) {
  let opaque = verifiedCaptures(body, captured);
  let verbatim: TextRange[] = [];
  if (/\\(?:[vV]erb|begin|lstinline|mintinline)/.test(body)) {
    // “\begin{verbatim}” and “\end{verbatim}” can themselves be examples.
    // Do not turn the prose between two quoted names into a code sample.
    const provisional = quoteRanges(body, opaque, lines);
    const names = provisional.filter((q) => /\\(?:begin\s*\{[^}\r\n]+\}|[vV]erb\*?)[ \t]*.$/u.test(q.text));
    const quotedNames = new Map<number, number>();
    for (const q of provisional) for (const name of q.text.matchAll(/\\(?:begin|end)\s*\{/g)) {
      quotedNames.set(q.start + name.index!, q.start);
    }
    verbatim = scanCommands(body, opaque, names, lines, quotedNames);
    if (verbatim.length) {
      opaque = compactCaptures(body, [...opaque, ...verbatim].sort((a, b) => a.start - b.start));
      // A Markdown fence in a verbatim example has no effect on later lines.
      lines = writingLines(body, opaque);
    }
  }
  const quotes = paired ?? quoteRanges(body, opaque, lines, uncertain);
  const outer = scanCommands(body, opaque, quotes, lines);
  const commands = verbatim.length ? outer.concat(verbatim).sort((a, b) => a.start - b.start) : outer;
  const literals = commands.length ? compactCaptures(body, [...quotes, ...commands].sort((a, b) => a.start - b.start)) : quotes;
  return { quotes, commands, literals, opaque, lines };
}

export function writingQuotes(body: string, captured?: TextRange[], lines?: WritingLine[]) {
  return writingProtection(body, captured, lines).quotes;
}

export function commandArguments(body: string, captured?: TextRange[], quotes?: TextRange[], lines?: WritingLine[]) {
  return writingProtection(body, captured, lines, quotes).commands;
}

/** Use the same literal spans for the source list, preview and export. */
export function writingLiterals(body: string, captured?: TextRange[], lines?: WritingLine[], quotes?: TextRange[]) {
  return writingProtection(body, captured, lines, quotes).literals;
}

/** Parse the end of one authored citation. Studio appends a parenthetical
 * locator, whereas Clipboard Stack puts it inside the closing bracket.
 * Offsets include that bracket, so neither a bare key nor a cluster can
 * acquire an unrelated location. A page range opens at its first page. */
export function citationLocator(suffix: string) {
  const inside = suffix.startsWith(',');
  const match = inside ? /^, (p|ch|pp)\. ([1-9]\d*)(?:–([1-9]\d*))?\]/.exec(suffix)
    : /^\] \((p|ch)\. ([1-9]\d*)\)/.exec(suffix);
  if (!match || (match[1] === 'pp') !== !!match[3]) return null;
  const page = Number(match[2]);
  const last = Number(match[3] ?? match[2]);
  if (!Number.isSafeInteger(page) || !Number.isSafeInteger(last) || last < page) return null;
  return { page, last, chapter: match[1] === 'ch', inside, length: match[0].length };
}

export function locatorValue({ page, last }: NonNullable<WritingPart['locator']>) {
  return page === last ? String(page) : page + '–' + last;
}

export function locatorText(locator: NonNullable<WritingPart['locator']>) {
  return (locator.chapter ? 'ch. ' : locator.last !== locator.page ? 'pp. ' : 'p. ') + locatorValue(locator);
}

/** Add one parsed numeric locator to the rendered cluster, including for
 * styles whose output has no enclosing parentheses or square brackets. */
export function locatedLabel(label: string, locator: WritingPart['locator']) {
  if (!locator) return label;
  const value = locatorText(locator);
  if (!locator.inside) return label + ' (' + value + ')';
  return label.startsWith('[') && label.endsWith(']') || label.startsWith('(') && label.endsWith(')')
    ? label.slice(0, -1) + ', ' + value + label.slice(-1) : label + ' (' + value + ')';
}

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
  citationGroupPattern,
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

/** Pair quotation marks before splitting a manuscript into renderable lines.
 * Quotes inside copied passages, code, links and math belong to those parts.
 * Keep original offsets including CRLF and UTF-16 surrogate pairs. */
function quoteRanges(markdown: string, captured: TextRange[], lines: WritingLine[], uncertain?: TextRange[]): TextRange[] {
  if (!/["'“‘«「『]/.test(markdown)) return [];
  let source = '', cursor = 0;
  function mask(start: number, end: number) {
    source += markdown.slice(cursor, start) + ' '.repeat(end - start);
    cursor = end;
  }
  for (const { raw, start, code } of lines) {
    if (!/["'“”‘’«»「」『』]/.test(raw)) continue;
    if (code) { mask(start, start + raw.length); continue; }
    for (const part of parseParts(raw, start, captured)) {
      if (part.kind !== 'citation' && part.kind !== 'text') mask(part.start, part.end);
    }
  }
  const review = uncertain && ((start: number, end: number) => {
    if (end > start) uncertain.push({ start, text: markdown.slice(start, end) });
  });
  return quotedText(source + markdown.slice(cursor), review).map(({ start, text }) =>
    ({ start, text: markdown.slice(start, start + text.length) }));
}

/** Tokenize one non-code line. Escaped mentions, addresses, inline code, links, and
 * formulas are never reparsed as citations, even when a renderer removes their delimiters. */
export function writingInlineParts(raw: string, offset = 0, captured?: TextRange[], quotes?: TextRange[]): WritingPart[] {
  if (!quotes) {
    const ranges = captured && sliceCaptures(captured, offset, offset + raw.length);
    const syntax = writingProtection(raw, ranges);
    quotes = syntax.literals.map((q) => ({ ...q, start: offset + q.start }));
    captured = syntax.opaque.map((q) => ({ ...q, start: offset + q.start }));
  }
  const parts = parseParts(raw, offset, captured);
  if (!raw.includes('@')) return parts;
  let q = 0, high = quotes.length;
  while (q < high) {
    const mid = (q + high) >>> 1;
    if (quotes[mid].start + quotes[mid].text.length <= offset) q = mid + 1;
    else high = mid;
  }
  for (const part of parts) {
    if (part.kind !== 'citation') continue;
    while (q < quotes.length && quotes[q].start + quotes[q].text.length <= part.start) q++;
    if (q < quotes.length && quotes[q].start < part.end) {
      part.kind = 'literal';
      delete part.citations;
    }
  }
  return parts;
}

function parseParts(raw: string, offset: number, captured?: TextRange[]): WritingPart[] {
  const parts: WritingPart[] = [];
  // Split first so a source delimiter cannot consume an authored citation or
  // let surrounding Markdown reformat measured values or quoted examples.
  if (captured?.length) {
    let at = offset;
    let low = 0, high = captured.length;
    while (low < high) {
      const i = (low + high) >>> 1;
      if (captured[i].start + captured[i].text.length <= offset) low = i + 1;
      else high = i;
    }
    for (let i = low; i < captured.length; i++) {
      const span = captured[i];
      if (span.start >= offset + raw.length) break;
      const left = Math.max(at, span.start);
      const end = Math.min(offset + raw.length, span.start + span.text.length);
      if (end <= left) continue;
      if (left > at) parts.push(...parseParts(raw.slice(at - offset, left - offset), at));
      parts.push({ kind: 'literal', text: raw.slice(left - offset, end - offset), start: left, end });
      at = end;
    }
    if (at < offset + raw.length) parts.push(...parseParts(raw.slice(at - offset), at));
    return parts;
  }
  let cursor = 0;
  function textUntil(end: number) {
    if (end > cursor) parts.push({ kind: 'text', text: raw.slice(cursor, end), start: offset + cursor, end: offset + end });
  }
  for (const match of raw.matchAll(INLINE)) {
    let at = match.index!;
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
      const inner = parseParts(g.bold || g.italic, start + (g.bold ? 2 : 1));
      for (const piece of inner) parts.push({ ...piece, bold: !!g.bold, italic: !!g.italic });
      cursor = end - offset;
      continue;
    } else if (g.group) {
      const citations = Array.from(match[0].matchAll(/@([A-Za-z0-9_:-]+)/g), (m) => tokenAt(m[1], start + m.index!));
      part = { kind: 'citation', text: match[0], start, end, citations };
    } else {
      if (!atBoundary(raw, at)) continue;
      const key = citationKeyAt(raw, at, g.key);
      if (!key) continue;
      const citation = tokenAt(key, start);
      end = citation.end;
      part = { kind: 'citation', text: `@${key}`, start, end, citations: [citation] };
    }
    // Only a single, bracketed key can own a locator. Parse within this
    // uncaptured run, so an adjoining pasted page number is never consumed.
    const token = part.citations?.length === 1 && part.citations[0];
    if (token && token.supported && raw[token.start - offset - 1] === '[') {
      const suffix = raw.slice(token.end - offset, token.end - offset + 48);
      const locator = citationLocator(suffix);
      if (locator && (locator.inside ? part.start === token.start : part.start === token.start - 1)) {
        at = token.start - offset - 1;
        end = token.end + locator.length;
        part = { ...part, start: at + offset, end, text: raw.slice(at, end - offset), locator };
      } else if (!locator && /^,\s*(?:pp?|ch)\./.test(suffix)) {
        // A malformed locator is authored text, not a recoverable bare
        // citation. Replacing just the key would leave a misleading label.
        continue;
      }
    }
    textUntil(at);
    parts.push(part);
    cursor = end - offset;
  }
  textUntil(raw.length);
  return parts;
}

export function writingCitationGroups(markdown: string, captured?: TextRange[], uncertain?: TextRange[]): WritingPart[] {
  const groups: WritingPart[] = [];
  const { opaque, lines, literals } = writingProtection(markdown, captured, undefined, undefined, uncertain);
  for (const { raw, start, code } of lines) {
    if (code || !raw.includes('@')) continue;
    for (const part of writingInlineParts(raw, start, opaque, literals)) {
      if (part.citations) groups.push(part);
    }
  }
  return groups;
}

export function writingCitations(markdown: string, captured?: TextRange[]): WritingCitation[] {
  return writingCitationGroups(markdown, captured).flatMap((part) => part.citations!);
}
