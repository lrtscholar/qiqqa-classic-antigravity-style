import type { WordBlockDto } from './bridge';
import type { WriterState } from './office_types';
import { writingLines } from './writing_citations';
import { sliceCaptures, verifiedCaptures, type TextRange } from './writing_ranges';

export function writerToWord(w: WriterState): WordBlockDto[] {
  const blocks: WordBlockDto[] = [];
  if (w.title.trim()) blocks.push({ kind: 'heading', level: 1, text: w.title });
  const details = [w.authors, w.affiliation].filter((s) => s?.trim()).join(' · ');
  if (details) blocks.push({ kind: 'paragraph', text: details, captured: [{ start: 0, text: details }] });
  if (w.abstractText?.trim()) {
    const prefix = 'Abstract: ';
    const captured = verifiedCaptures(w.abstractText, w.abstractCaptured).map((r) => ({ ...r, start: r.start + prefix.length }));
    blocks.push({ kind: 'paragraph', text: prefix + w.abstractText, ...(captured.length && { captured }) });
  }

  const protectedText = verifiedCaptures(w.bodyMarkdown, w.captured);
  for (const { raw, syntax, start, code } of writingLines(w.bodyMarkdown, protectedText)) {
    if (!syntax.trim()) continue;
    const heading = !code && /^ {0,3}(#{1,6})[ \t]+/.exec(syntax);
    const quote = !code && /^\s*>[ \t]?/.exec(syntax);
    const bullet = !code && /^\s*[-+*][ \t]+/.exec(syntax);
    const prefix = heading || quote || bullet;
    const left = prefix ? prefix[0].length : 0;
    const text = raw.slice(left);
    const captured = code ? [{ start: 0, text }] : sliceCaptures(protectedText, start + left, start + raw.length);
    const origins = captured.length ? { captured } : {};
    if (heading) blocks.push({ kind: 'heading', level: heading[1].length, text, ...origins });
    else if (quote) blocks.push({ kind: 'quote', text });
    else if (bullet) blocks.push({ kind: 'bullet', text, ...origins });
    else blocks.push({ kind: 'paragraph', text, ...origins });
  }
  return blocks;
}

/** A clip's quote and its generated attribution can have the same text.
 * Slice by emitted position. Never search for the first matching sentence. */
export function clipWordBlocks(md: string, format: string, entries: TextRange[]): WordBlockDto[] {
  if (format === 'tsv' || format === 'mdtable') {
    const rows = format === 'tsv'
      ? md.split('\n').map((l) => l.split('\t'))
      : md.split('\n').filter((l) => l.startsWith('|') && !/^\|\s*-/.test(l))
        .map((l) => l.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|')));
    return [{ kind: 'table', rows }];
  }
  const captures = verifiedCaptures(md, entries);
  const blocks: WordBlockDto[] = [];
  const piece = (text: string, start: number) => {
    const captured = sliceCaptures(captures, start, start + text.length);
    return captured.length ? { text, captured } : { text };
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
