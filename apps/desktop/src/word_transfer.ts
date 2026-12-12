import type { WordBlockDto } from './bridge';
import type { WriterState } from './office_types';
import { bindingIndex } from './writing_bindings';
import { commandArguments, writingCitationGroups, writingLines, writingQuotes } from './writing_citations';
import { compactCaptures, overlaps, sliceCaptures, verifiedCaptures, type CitationBinding, type GeneratedReference, type TextRange } from './writing_ranges';

/** A line break becomes a block boundary. Preserve a quoted example even
 * if someone later moves the block containing its opening quotation mark.
 * Keep exact pasted origins intact where the quoted text crosses a clip. */
function protectedLines(text: string, captures: TextRange[]) {
  const protectedText = [...captures];
  const spans = [...writingQuotes(text, captures), ...commandArguments(text)]
    .filter((r) => r.text.includes('\n')).sort((a, b) => a.start - b.start);
  for (const quote of compactCaptures(text, spans)) {
    const end = quote.start + quote.text.length;
    let cursor = quote.start;
    for (const span of sliceCaptures(captures, quote.start, end)) {
      const start = quote.start + span.start;
      if (cursor < start) protectedText.push({ start: cursor, text: text.slice(cursor, start) });
      cursor = start + span.text.length;
    }
    if (cursor < end) protectedText.push({ start: cursor, text: text.slice(cursor, end) });
  }
  return protectedText.sort((a, b) => a.start - b.start);
}

/** Pin a whole authored group, using block-relative offsets. Quick Word
 * verifies the exact syntax and ordered IDs before it formats the group. */
function wordOrigins(text: string, captured: TextRange[], index: Map<number, CitationBinding>, offset: number) {
  const formatted: GeneratedReference[] = [];
  if (index.size) for (const group of writingCitationGroups(text, captured)) {
    const tokens = group.citations!;
    const refs = tokens.map((c) => index.get(offset + c.start));
    if (!refs.every((b, i) => b && b.text === '@' + tokens[i].key)) continue;
    const b = refs[0]!;
    formatted.push({
      start: group.start, text: group.text, markerOnly: true,
      keys: tokens.map((c) => c.key), docIds: refs.map((r) => r!.docId ?? ''),
      ...(refs.length === 1 && b.docId && { source: { docId: b.docId, libraryId: b.libraryId, page: b.page, pdfId: b.pdfId } }),
    });
  }
  // Preserve a previously linked citation while a surrounding quotation
  // keeps it inactive. A never-linked example stays entirely unbound.
  if (index.size) for (const quote of writingQuotes(text, captured)) {
    for (const match of quote.text.matchAll(/@([A-Za-z0-9_:-]+)/g)) {
      const start = quote.start + match.index!;
      const b = index.get(offset + start);
      if (b?.text !== match[0] || overlaps(captured, start, start + b.text.length)) continue;
      formatted.push({ start, text: b.text, keys: [match[1]], markerOnly: true, docIds: [b.docId ?? ''],
        ...(b.docId && { source: { docId: b.docId, libraryId: b.libraryId, page: b.page, pdfId: b.pdfId } }) });
    }
  }
  formatted.sort((a, b) => a.start - b.start);
  return { ...(captured.length && { captured }), ...(formatted.length && { formatted }) };
}

export function wordPasteReferences(text: string, captured: TextRange[], bindings?: CitationBinding[]) {
  return wordOrigins(text, captured, bindingIndex(bindings), 0).formatted ?? [];
}

export function writerToWord(w: WriterState): WordBlockDto[] {
  const blocks: WordBlockDto[] = [];
  if (w.title.trim()) blocks.push({ kind: 'heading', level: 1, text: w.title, captured: [{ start: 0, text: w.title }] });
  const details = [w.authors, w.affiliation].filter((s) => s?.trim()).join(' · ');
  if (details) blocks.push({ kind: 'paragraph', text: details, captured: [{ start: 0, text: details }] });
  if (w.abstractText?.trim()) {
    const prefix = 'Abstract: ';
    const captured = verifiedCaptures(w.abstractText, w.abstractCaptured).map((r) => ({ ...r, start: r.start + prefix.length }));
    const text = prefix + w.abstractText;
    blocks.push({ kind: 'paragraph', text, ...wordOrigins(text, captured, bindingIndex(w.abstractBindings), -prefix.length) });
  }

  const index = bindingIndex(w.bindings);
  const protectedText = protectedLines(w.bodyMarkdown, verifiedCaptures(w.bodyMarkdown, w.captured));
  for (const { raw, syntax, start, code } of writingLines(w.bodyMarkdown, protectedText)) {
    if (!syntax.trim()) continue;
    const heading = !code && /^ {0,3}(#{1,9})[ \t]+/.exec(syntax);
    const quote = !code && /^\s*>[ \t]?/.exec(syntax);
    const bullet = !code && /^\s*[-+*][ \t]+/.exec(syntax);
    const prefix = heading || quote || bullet;
    const left = prefix ? prefix[0].length : 0;
    const text = raw.slice(left);
    const captured = code ? [{ start: 0, text }] : sliceCaptures(protectedText, start + left, start + raw.length);
    const origins = wordOrigins(text, captured, index, start + left);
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
