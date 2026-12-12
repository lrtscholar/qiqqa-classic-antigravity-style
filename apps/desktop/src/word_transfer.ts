import type { WordBlockDto } from './bridge';
import type { WriterState } from './office_types';
import { importedCitationRanges } from './word_citation_plan';
import { bindingIndex } from './writing_bindings';
import { writingCitationGroups, writingInlineParts, writingLines, writingProtection } from './writing_citations';
import {
  compactCaptures, moveBindings, moveCaptures, overlaps, sliceCaptures, verifiedCaptures, wordSpellings,
  type CitationBinding, type GeneratedReference, type Replacement, type TextRange,
} from './writing_ranges';

/** A soft break becomes a Word block boundary. Keep examples and TeX
 * arguments literal even if their first block moves. Previously linked
 * citations are only temporarily inactive: Word must see their delimiters
 * and recheck their original owners as soon as the author unquotes them. */
function protectedLines(text: string, captures: TextRange[], index: Map<number, CitationBinding>) {
  const { quotes, commands } = writingProtection(text, captures);
  const permanent = commands.filter((range) => range.text.includes('\n'));
  const temporary: TextRange[] = [];
  for (const quote of quotes) {
    if (!quote.text.includes('\n')) continue;
    const spellings = index.size ? importedCitationRanges({ kind: 'paragraph', text: quote.text }) : [];
    const examples = spellings.filter((span) => {
      const tokens = Array.from(span.text.matchAll(/@[A-Za-z0-9_:-]+/g));
      return !tokens.length || tokens.some((m) => index.get(quote.start + span.start + m.index!)?.text !== m[0]);
    });
    if (examples.length === spellings.length) permanent.push(quote);
    else {
      temporary.push(quote);
      // A neighbor in the same quotation may have never been cited.
      for (const span of examples) permanent.push({ start: quote.start + span.start, text: span.text });
    }
  }
  const protectedText = [...captures];
  for (const quote of compactCaptures(text, permanent.sort((a, b) => a.start - b.start))) {
    const end = quote.start + quote.text.length;
    let cursor = quote.start;
    for (const span of sliceCaptures(captures, quote.start, end)) {
      const start = quote.start + span.start;
      if (cursor < start) protectedText.push({ start: cursor, text: text.slice(cursor, start) });
      cursor = start + span.text.length;
    }
    if (cursor < end) protectedText.push({ start: cursor, text: text.slice(cursor, end) });
  }
  protectedText.sort((a, b) => a.start - b.start);
  // Suppress Markdown structure inside either kind of multiline literal.
  const syntax = temporary.length ? compactCaptures(text, [...protectedText, ...temporary].sort((a, b) => a.start - b.start)) : protectedText;
  return { syntax, protectedText };
}

/** Pin a whole authored group, using block-relative offsets. Quick Word
 * verifies the exact syntax and ordered IDs before it formats the group. */
function wordOrigins(text: string, captured: TextRange[], index: Map<number, CitationBinding>, offset: number, evidence = captured) {
  const formatted: GeneratedReference[] = [];
  const grouped = new Set<number>();
  if (index.size) for (const group of writingCitationGroups(text, captured)) {
    const tokens = group.citations!;
    const refs = tokens.map((c) => index.get(offset + c.start));
    if (!refs.every((b, i) => b && b.text === '@' + tokens[i].key)) continue;
    if (refs.length > 1 && refs.some((b) => b?.pdfId || b?.page)) continue;
    const b = refs[0]!;
    for (const token of tokens) grouped.add(token.start);
    formatted.push({
      start: group.start, text: group.text, markerOnly: true,
      keys: tokens.map((c) => c.key), docIds: refs.map((r) => r!.docId ?? ''),
      ...(refs.length === 1 && b.docId && { source: { docId: b.docId, libraryId: b.libraryId, page: b.page, pdfId: b.pdfId } }),
    });
  }
  // A local line may contain only part of a quoted passage or a group
  // with just one linked token. Recover only exact, previously saved pins.
  if (index.size) for (const { start, text: spelling, key } of wordSpellings(text)) {
    const b = index.get(offset + start);
    if (grouped.has(start) || b?.text !== spelling || overlaps(evidence, start, start + b.text.length)) continue;
    formatted.push({ start, text: b.text, keys: [key], markerOnly: true, docIds: [b.docId ?? ''],
      ...(b.docId && { source: { docId: b.docId, libraryId: b.libraryId, page: b.page, pdfId: b.pdfId } }) });
  }
  formatted.sort((a, b) => a.start - b.start);
  return { ...(captured.length && { captured }), ...(formatted.length && { formatted }) };
}

export function wordPasteReferences(text: string, captured: TextRange[], bindings?: CitationBinding[]) {
  return wordOrigins(text, captured, bindingIndex(bindings), 0).formatted ?? [];
}

/** Quick Word edits plain text. Restore portable punctuation only
 * where the Markdown parser rendered it. A restored mark stays literal
 * and every later source or citation keeps its original owner. */
function wordManuscript(text: string, captured?: TextRange[], bindings?: CitationBinding[]) {
  if (!text.includes('&#') && !text.includes('\\')) return { text, captured, bindings };
  const { lines, opaque, literals, commands } = writingProtection(text, captured);
  const edits: Replacement[] = [];
  const restored: TextRange[] = [];
  let output = '', cursor = 0, command = 0;
  for (const { raw, start, code } of lines) {
    if (code || !raw.includes('&#') && !raw.includes('\\')) continue;
    for (const part of writingInlineParts(raw, start, opaque, literals)) {
      if (part.kind !== 'literal' || part.text.length === part.end - part.start) continue;
      while (command < commands.length && commands[command].start + commands[command].text.length <= part.start) command++;
      if (command < commands.length && commands[command].start < part.end) continue;
      output += text.slice(cursor, part.start);
      restored.push({ start: output.length, text: part.text });
      edits.push({ start: part.start, end: part.end, replacement: part.text });
      output += part.text;
      cursor = part.end;
    }
  }
  if (!edits.length) return { text, captured, bindings };
  output += text.slice(cursor);
  const retained = moveCaptures(text, output, captured, edits) ?? [];
  const ranges = compactCaptures(output, [...retained, ...restored].sort((a, b) => a.start - b.start));
  return { text: output, captured: ranges, bindings: moveBindings(text, output, bindings, edits) };
}

export function writerToWord(w: WriterState): WordBlockDto[] {
  const blocks: WordBlockDto[] = [];
  if (w.title.trim()) blocks.push({ kind: 'heading', level: 1, text: w.title, captured: [{ start: 0, text: w.title }] });
  const details = [w.authors, w.affiliation].filter((s) => s?.trim()).join(' · ');
  if (details) blocks.push({ kind: 'paragraph', text: details, captured: [{ start: 0, text: details }] });
  if (w.abstractText?.trim()) {
    const prefix = 'Abstract: ';
    const abstract = wordManuscript(w.abstractText, w.abstractCaptured, w.abstractBindings);
    const captured = verifiedCaptures(abstract.text, abstract.captured).map((r) => ({ ...r, start: r.start + prefix.length }));
    const text = prefix + abstract.text;
    blocks.push({ kind: 'paragraph', text, ...wordOrigins(text, captured, bindingIndex(abstract.bindings), -prefix.length) });
  }

  const body = wordManuscript(w.bodyMarkdown, w.captured, w.bindings);
  const index = bindingIndex(body.bindings);
  const evidence = verifiedCaptures(body.text, body.captured);
  const { protectedText, syntax: masked } = protectedLines(body.text, evidence, index);
  for (const { raw, syntax, start, code } of writingLines(body.text, masked)) {
    if (!syntax.trim()) continue;
    const heading = !code && /^ {0,3}(#{1,9})[ \t]+/.exec(syntax);
    const quote = !code && /^\s*>[ \t]?/.exec(syntax);
    const bullet = !code && /^\s*[-+*][ \t]+/.exec(syntax);
    const prefix = heading || quote || bullet;
    const left = prefix ? prefix[0].length : 0;
    const text = raw.slice(left);
    const captured = code ? [{ start: 0, text }] : sliceCaptures(protectedText, start + left, start + raw.length);
    const originals = code || !index.size ? captured : sliceCaptures(evidence, start + left, start + raw.length);
    const origins = wordOrigins(text, captured, index, start + left, originals);
    if (heading) blocks.push({ kind: 'heading', level: heading[1].length, text, ...origins });
    else if (quote) blocks.push({ kind: 'quote', text, ...origins });
    else if (bullet) blocks.push({ kind: 'bullet', text, ...origins });
    else blocks.push({ kind: 'paragraph', text, ...origins });
  }
  return blocks;
}

/** A clip's quote and its generated attribution can have the same text.
 * Slice by emitted position. Never search for the first matching sentence. */
export function clipWordBlocks(md: string, format: string, entries: TextRange[], bindings?: CitationBinding[]): WordBlockDto[] {
  if (format === 'tsv' || format === 'mdtable') {
    const rows = format === 'tsv'
      ? md.split('\n').map((l) => l.split('\t'))
      : md.split('\n').filter((l) => l.startsWith('|') && !/^\|\s*-/.test(l))
        .map((l) => l.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|')));
    return [{ kind: 'table', rows }];
  }
  const captures = verifiedCaptures(md, entries);
  const index = bindingIndex(bindings);
  const blocks: WordBlockDto[] = [];
  const piece = (text: string, start: number) => {
    const captured = sliceCaptures(captures, start, start + text.length);
    return { text, ...wordOrigins(text, captured, index, start) };
  };
  for (const match of md.matchAll(/[^\n]+(?:\n(?!\n)[^\n]+)*/g)) {
    const para = match[0];
    let start = match.index!;
    const lines = para.split('\n');
    if (format === 'bulleted' && lines.every((l) => l.startsWith('- '))) {
      for (const line of lines) {
        blocks.push({ kind: 'bullet', ...piece(line.slice(2), start + 2) });
        start += line.length + 1;
      }
    } else if (format === 'obsidian' && lines.every((l) => l.startsWith('>'))) {
      blocks.push({ kind: 'quote', text: lines.map((l) => l.replace(/^>\s?/, '')).join('\n') });
    } else if (format !== 'plain' && para.trim() === 'References') blocks.push({ kind: 'heading', level: 3, text: 'References' });
    else blocks.push({ kind: 'paragraph', ...piece(para, start) });
  }
  return blocks;
}
