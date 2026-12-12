// A Word block (or one table cell) owns its own text offsets. Moving a
// paragraph never changes the origins of any other paragraph.
import type { DocRecord, WordBlockDto, WordDocumentModelDto } from './bridge';
import { buildCitationKeyLookup } from './citation_keys';
import {
  checkedPassages, editedPassages, officeOwner, officeParts, renameOfficeText, shiftPassages,
  type OfficeInsertion, type OfficePart, type OfficePassage, type OfficeRename, type OfficeScope,
} from './office_citations';

type TextBlock = Exclude<WordBlockDto, { kind: 'table' }>;
type Table = Extract<WordBlockDto, { kind: 'table' }>;

export function editWordBlock(block: TextBlock, text: string, inserted?: OfficeInsertion) {
  block.passages = editedPassages(block.text, text, block.passages, inserted);
  block.text = text;
}

export function editWordCell(block: Table, row: number, column: number, text: string, inserted?: OfficeInsertion) {
  const key = `${row}:${column}`;
  if (inserted || block.sourceCells?.[key]) {
    block.sourceCells ??= {};
    const spans = editedPassages(block.rows[row][column], text, block.sourceCells[key], inserted);
    if (spans) block.sourceCells[key] = spans;
    else delete block.sourceCells[key];
  }
  block.rows[row][column] = text;
}

export function renameWordSources(doc: WordDocumentModelDto, libraryId: string, rename: OfficeRename) {
  let count = 0;
  for (const block of doc.blocks) {
    if (block.kind === 'table') {
      for (const [r, row] of block.rows.entries()) for (const [c, cell] of row.entries()) {
        const key = `${r}:${c}`;
        const passages = block.sourceCells?.[key];
        if (!passages) continue;
        const next = renameOfficeText(cell, { passages, libraryId, verbatim: true }, rename);
        if (next.count) {
          row[c] = next.text;
          block.sourceCells![key] = next.passages!;
          count += next.count;
        }
      }
    } else {
      const next = renameOfficeText(block.text, { passages: block.passages, libraryId, verbatim: block.kind === 'quote' }, rename);
      if (next.count) {
        block.text = next.text;
        block.passages = next.passages;
        count += next.count;
      }
    }
  }
  return count;
}

/** Resolve once for the preview and a detached native export. Rust's legacy
 * Word command otherwise scans the entire document a second time by key. */
export function wordCitationPlan(doc: WordDocumentModelDto, docs: DocRecord[], libraryId: string) {
  const lookup = buildCitationKeyLookup(docs);
  const owners = officeOwner(docs, libraryId);
  const cited = new Set<string>();
  let protectedText = false;
  function plan(text: string, scope: OfficeScope) {
    const parts = officeParts(text, docs, { libraryId, ...scope }, owners);
    if (scope.passages || parts.some((p) => (!p.keys && p.text.includes('@')) || p.keys?.some((k) => k.includes('.')))) {
      protectedText = true;
    }
    for (const part of parts) {
      if (!part.keys) continue;
      const records = part.keys.map((k) => lookup(k).doc);
      if (records.some((d) => !d)) {
        protectedText = true;
        delete part.keys;
        continue;
      }
      part.keys = records.map((d) => d!.citekey);
      for (const key of part.keys) cited.add(key);
    }
    return parts;
  }
  const blocks = doc.blocks.map((block) => {
    if (block.kind === 'table') {
      const rows = block.rows.map((row, r) => row.map((cell, c) =>
        plan(cell, { verbatim: true, passages: block.sourceCells?.[`${r}:${c}`] })));
      return (format: (runs: OfficePart[]) => string): WordBlockDto =>
        ({ kind: 'table', rows: rows.map((row) => row.map(format)) });
    }
    const { passages, ...dto } = block;
    const parts = plan(dto.text, { passages, verbatim: dto.kind === 'quote' });
    return (format: (runs: OfficePart[]) => string): WordBlockDto => ({ ...dto, text: format(parts) });
  });
  const keys = Array.from(cited);
  return {
    keys, protectedText,
    document(labels: string[] = [], references: string[] = []): WordDocumentModelDto {
      const byKey = new Map(keys.map((k, i) => [k, labels[i]]));
      const render = (parts: OfficePart[]) => parts.map((p) => {
        if (!p.keys || !p.keys.every((key) => byKey.get(key))) return p.text;
        return p.keys.map((key) => byKey.get(key)).join(' ') + (p.locator ? ' ' + p.locator : '');
      }).join('');
      const result = blocks.map((b) => b(render));
      if (references.length) {
        result.push({ kind: 'heading', level: 2, text: 'References' });
        for (const text of references) result.push({ kind: 'paragraph', text });
      }
      return { title: doc.title, blocks: result };
    },
  };
}

/** Keep Writer's authored headings, without reparsing a pasted line that
 * merely begins with '#'. Ranges stay relative to the receiving paragraph. */
export function writerWordBlocks(w: {
  title: string; authors: string; affiliation: string; abstractText: string; bodyMarkdown: string; passages?: OfficePassage[];
}): WordBlockDto[] {
  const blocks: WordBlockDto[] = [
    { kind: 'heading', level: 2, text: w.title },
    { kind: 'paragraph', text: `${w.authors} (${w.affiliation})\n\nAbstract: ${w.abstractText}` },
  ];
  const md = w.bodyMarkdown;
  const spans = checkedPassages(md, w.passages);
  let start = 0;
  function addBody(end: number) {
    const text = md.slice(start, end);
    if (!text.trim()) return;
    const passages = shiftPassages(spans.filter((s) => start <= s.start && s.end <= end), -start);
    blocks.push({ kind: 'paragraph', text, ...(passages.length && { passages }) });
  }
  for (const m of md.matchAll(/^(#{1,3})[ \t]+(.+)$/gm)) {
    if (spans.some((s) => s.start < m.index + m[0].length && s.end > m.index)) continue;
    addBody(m.index);
    blocks.push({ kind: 'heading', level: m[1].length, text: m[2] });
    start = m.index + m[0].length + 1;
  }
  addBody(md.length);
  return blocks;
}
