import type { GeneratedReference, TextRange } from './writing_ranges';

/** The same spellings that the Inspector can rename must be protected
 * when an external Word document is imported without citation matching. */
export function* texCitationCalls(text: string) {
  for (const m of text.matchAll(/\\(?:cite[a-zA-Z]*|parencite|textcite|autocite)(?:\[[^\]]*\])*\{([^{}]+)\}/g)) {
    yield { start: m.index!, text: m[0], keys: m[1] };
  }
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

export interface WordSpelling { start: number; text: string; key: string }

/** Share the renderer's token boundaries even when a quote, escape or
 * code fence temporarily hides the marker. Delimiters make keys exact. */
export const citationGroupPattern = /\[(?<group>[^\S\r\n]*@[A-Za-z0-9_:-]+(?:[^\S\r\n]*[,;][^\S\r\n]*@[A-Za-z0-9_:-]+)*[^\S\r\n]*)\]/;
export function citationKeyAt(body: string, start: number, key: string) {
  const end = start + key.length + 1;
  if (body[start - 1] === '[' && (body[end] === ']' || /^,\s*(?:pp?|ch)\./.test(body.slice(end, end + 48)))) return key;
  return key.replace(/[.:]+$/, '');
}

const markerPattern = new RegExp(citationGroupPattern.source + '|' + /\{@?[A-Za-z0-9_:-]+\}|@[A-Za-z0-9_:-]+/.source, 'gu');
export function* wordMarkerRanges(body: string, withLocators = false) {
  for (const m of body.matchAll(markerPattern)) {
    const text = m[0].startsWith('@') ? '@' + citationKeyAt(body, m.index!, m[0].slice(1)) : m[0];
    if (text === '@') continue;
    // Writer can unlock an imported marker later only when its whole
    // citation, including the surrounding brackets and locator, survived.
    if (withLocators) {
      const inside = text.startsWith('@') && body[m.index! - 1] === '[';
      if (inside || text.startsWith('[@') && !text.includes('@', 2)) {
        const start = inside ? m.index! - 1 : m.index!;
        const at = m.index! + text.length - (inside ? 0 : 1);
        const locator = citationLocator(body.slice(at, at + 48));
        if (locator && locator.inside === inside) {
          yield { start, text: body.slice(start, at + locator.length) };
          continue;
        }
      }
    }
    yield { start: m.index!, text };
  }
}

export function* wordSpellings(body: string): Generator<WordSpelling> {
  for (const { start, text } of wordMarkerRanges(body)) {
    if (text.startsWith('{') && text[1] !== '@') yield { start, text, key: text.slice(1, -1) };
    else for (const m of text.matchAll(/@([A-Za-z0-9_:-]+)/g)) {
      yield { start: start + m.index!, text: m[0], key: m[1] };
    }
  }
}

/** A grouped citation is a presentation choice. Its unchanged tokens own
 * the source IDs even while punctuation or quoting disables the group. */
export function wordMarkerTokens(ref: Pick<GeneratedReference, 'start' | 'text' | 'keys' | 'docIds' | 'source' | 'damaged' | 'quoteApproved'>): GeneratedReference[] {
  const suffix = ref.keys.map((key) => '[@' + key + ']').join(' ');
  const offset = ref.text.endsWith(' ' + suffix) ? ref.text.length - suffix.length : 0;
  // A detached token from a bracketed group has already been parsed.
  // Its final colon, if present, still belongs to that exact key.
  const all = ref.keys.length === 1 && ref.text === '@' + ref.keys[0]
    ? [{ start: 0, text: ref.text, key: ref.keys[0] }] : [...wordSpellings(ref.text.slice(offset))];
  // Even if the closing bracket was removed, an @name in the display
  // prefix cannot displace the saved key at the end of a damaged label.
  const matches = ref.damaged ? all.slice(-ref.keys.length) : all;
  if (matches.length !== ref.keys.length || !matches.every((m, i) => m.key === ref.keys[i])) return [];
  return matches.map((m, i) => ({
    start: ref.start + offset + m.start, text: m.text, markerOnly: true, keys: [ref.keys[i]],
    ...(ref.quoteApproved && { quoteApproved: true }),
    docIds: [ref.docIds?.[i] ?? ''], ...(ref.source && ref.keys.length === 1 && { source: ref.source }),
  }));
}

/** Extra protection for older user-entered quotes with no recorded ranges.
 * These spans can only suppress edits. They never authorize one. */
export function quotedText(body: string, uncertain?: (start: number, end: number) => void): TextRange[] {
  // Pair across soft breaks. Scan once even for a file containing many
  // unclosed quotation marks. Apostrophes in words never close a quotation.
  const ends: Record<string, string> = { '“': '”', '‘': '’', '«': '»', '「': '」', '『': '』', '"': '"', "'": "'" };
  const pending = new Map<string, number[]>();
  // Defer possessives and inch marks until a definite close or the next
  // opening mark. A later possessive cannot erase an earlier possible end.
  const possible = new Map<string, number[]>();
  const pairs: { start: number; end: number }[] = [];
  function close(mark: string, end: number) {
    const start = pending.get(mark)?.pop();
    if (start !== undefined) pairs.push({ start, end });
    possible.delete(mark);
  }
  function finish(mark: string, until: number) {
    const candidate = possible.get(mark);
    if (!candidate) return;
    const first = candidate[0];
    const start = pending.get(mark)!.at(-1)!;
    close(mark, first);
    if (!uncertain) return;
    // A locator such as "p. 4" and even a whole sentence can precede
    // another plausible end. Only a new opening mark rules that end out.
    const last = candidate.at(-1)!;
    if (last !== first) return uncertain(first, last);
    // Allow a lone chapter number or single-word heading to close normally.
    if (mark === '"' || /^[\p{L}\p{M}\p{N}-]+$/u.test(body.slice(start + 1, first - 1))) return;
    const stop = body.slice(first, until).search(/[.!?](?:["”’']|\s|$)/);
    uncertain(first, stop < 0 ? until : first + stop);
  }
  const letter = /[\p{L}\p{N}]/u;
  for (const m of body.matchAll(/\\[\s\S]|[“”‘’«»「」『』"']/gu)) {
    const mark = m[0], at = m.index!;
    if (mark.startsWith('\\')) continue;
    const left = letter.test(body[at - 1] ?? ''), right = letter.test(body[at + 1] ?? '');
    const single = mark === "'" || mark === '’';
    if (left && right && single) continue;
    if (mark === '‘' || (mark === "'" || mark === '"') &&
        /[\s([{—]/.test(body[at - 1] ?? '') && /\S/.test(body[at + 1] ?? '')) {
      finish(ends[mark], at);
    }
    const open = pending.get(mark);
    if (open?.length && (mark !== "'" || !right)) {
      const possessive = single && /[sS]/.test(body[at - 1] ?? '') && /\s/.test(body[at + 1] ?? '');
      const inches = mark === '"' && /\p{Nd}/u.test(body[at - 1] ?? '');
      if (possessive || inches) {
        const candidates = possible.get(mark) ?? [];
        candidates.push(at + 1);
        possible.set(mark, candidates);
      } else close(mark, at + 1);
    } else if (ends[mark] && (mark !== "'" || !left)) {
      // An inch mark cannot open a quotation. A quotation already open
      // can still end with a number, as in "see chapter 12".
      if (mark === '"' && /\p{Nd}/u.test(body[at - 1] ?? '')) continue;
      const starts = pending.get(ends[mark]) ?? [];
      starts.push(at);
      pending.set(ends[mark], starts);
    }
  }
  for (const mark of possible.keys()) finish(mark, body.length);
  const spans: TextRange[] = [];
  for (const { start, end } of pairs.sort((a, b) => a.start - b.start)) {
    const prev = spans.at(-1);
    if (prev && start < prev.start + prev.text.length) {
      if (end > prev.start + prev.text.length) prev.text = body.slice(prev.start, end);
    } else spans.push({ start, text: body.slice(start, end) });
  }
  return spans;
}
