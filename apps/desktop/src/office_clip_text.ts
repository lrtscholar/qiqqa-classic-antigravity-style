// Convert only markup produced by the selected format. Never infer a
// citation, table, heading, quote or minus sign from the evidence itself.
import type { DocRecord, WordBlockDto } from './bridge';
import { CLIP_TABLE_HEADER, linkedClips, type Clip, type LinkedClip, type PasteFormatId } from './clip_stack_core';
import { officeOwner, passage, type OfficePassage } from './office_citations';

export function officeClipText(clips: Clip[], formatted: string, format: PasteFormatId, docs: DocRecord[], libraryId: string) {
  const parts = linkedClips(clips, format);
  const owner = officeOwner(docs, libraryId);
  const style = format === 'obsidian' || format === 'bulleted' ? format : undefined;
  function capture(p: LinkedClip, text: string, start: number, at: number, writer = false) {
    const { clip, tag } = p;
    const source = { libraryId: clip.sourceLibraryId ?? '', docId: clip.sourceDocId ?? '', key: clip.citekey };
    const link = tag && owner(source) && text.startsWith(tag, at) ? { ...source, at, text: tag } : undefined;
    return passage(text, start, link, writer ? style : undefined);
  }

  const literal = () => ({
    passages: [passage(formatted)],
    blocks: [{ kind: 'paragraph', text: formatted, passages: [passage(formatted)] }] as WordBlockDto[],
  });
  if (format === 'tsv') {
    const rows = formatted.split('\n').map((row) => row.split('\t'));
    return { passages: [passage(formatted)], blocks: [{ kind: 'table', rows }] as WordBlockDto[] };
  }
  if (!parts) return literal();

  const passages: OfficePassage[] = [];
  const blocks: WordBlockDto[] = [];
  const rows = [['Paper', 'Page', 'Excerpt', 'Note']];
  const sourceCells: Record<string, OfficePassage[]> = {};
  let markdown = format === 'mdtable' ? CLIP_TABLE_HEADER : '';
  if (markdown) passages.push(passage(markdown));
  for (const [i, p] of parts.entries()) {
    if (i) markdown += format === 'obsidian' ? '\n\n' : '\n';
    const raw = p.before + p.tag + p.after;
    passages.push(capture(p, raw, markdown.length, p.before.length, true));
    markdown += raw;
    if (p.cells) {
      const label = p.cells[0];
      const span = capture(p, label, 0, label.length - p.tag.length);
      if (span.tag) sourceCells[`${rows.length}:0`] = [span];
      rows.push(p.cells);
    } else {
      const strip = (text: string) => format === 'bulleted' ? text.slice(2) :
        format === 'obsidian' ? text.replace(/^> /gm, '') : text;
      const text = strip(raw);
      const kind = format === 'bulleted' ? 'bullet' : format === 'obsidian' ? 'quote' : 'paragraph';
      blocks.push({ kind, text, passages: [capture(p, text, 0, strip(p.before).length)] });
    }
  }
  // The visible preview is authoritative, even if another edit changed a clip.
  if (markdown !== formatted) return literal();
  if (format === 'mdtable') blocks.push({ kind: 'table', rows, sourceCells });
  return { passages, blocks };
}
