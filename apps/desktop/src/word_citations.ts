// InCite refreshes only explicit {key} placeholders and exact clusters it
// previously emitted. A parenthesis, data value or adjacent token proves nothing.
import type { DocRecord, WordDocumentModelDto } from './bridge';
import { writingInlineParts, writingLines, WRITER_KEY } from './writing_citations';
import { overlaps, quotedText, setWordText, verifiedCaptures, type GeneratedReference, type TextRange } from './writing_ranges';

export function reformatWordReferences(model: WordDocumentModelDto, docs: DocRecord[], style: string): number {
  const keys = new Map<string, number | null>();
  docs.forEach((doc, i) => {
    const key = doc.citekey?.trim().toLowerCase();
    if (key) keys.set(key, keys.has(key) ? null : i);
  });
  function formatted(names: string[], ids?: string[]) {
    if (!names.length || names.some((name) => typeof name !== 'string' || !WRITER_KEY.test(name))) return;
    const indices = names.map((name) => keys.get(name.toLowerCase()));
    const papers: DocRecord[] = [];
    for (const idx of indices) {
      if (idx == null || ids && ids[papers.length] !== docs[idx].id) return;
      papers.push(docs[idx]);
    }
    const label = style === 'ieee' || style === 'nature'
      ? `[${indices.map((i) => i! + 1).join(', ')}]`
      : `(${papers.map((d) => `${(d.authors_display?.split(/[,;]/)[0] || d.citekey).trim()}, ${d.year ?? 'n.d.'}`).join('; ')})`;
    return {
      keys: papers.map((doc) => doc.citekey),
      docIds: papers.map((doc) => doc.id),
      text: label + ' ' + papers.map((d) => `[@${d.citekey}]`).join(' '),
    };
  }

  let total = 0;
  for (const block of model.blocks) {
    if (block.kind === 'quote' || block.kind === 'table') continue;
    const prior = block.text;
    const frozen: TextRange[] = [...verifiedCaptures(prior, block.captured), ...quotedText(prior)];
    const replacements: { start: number; end: number; replacement: string; reference: GeneratedReference }[] = [];
    function propose(at: number, original: string, names: string[], ids?: string[]) {
      const end = at + original.length;
      if (overlaps(frozen, at, end)) return;
      const next = formatted(names, ids);
      if (!next || next.text === original) return;
      replacements.push({ start: at, end, replacement: next.text, reference: { ...next, start: at } });
    }
    const placeholders: { at: number; original: string; key: string }[] = [];
    for (const { start, raw, code } of writingLines(prior)) {
      if (code || /^\s*>/.test(raw)) {
        frozen.push({ start, text: raw });
        continue;
      }
      for (const part of writingInlineParts(raw, start)) {
        if (part.kind === 'code' || part.kind === 'math' || part.kind === 'literal') {
          frozen.push({ start: part.start, text: prior.slice(part.start, part.end) });
        } else if (part.kind === 'text') {
          for (const hit of part.text.matchAll(/(?<![\\{])\{(@?)([A-Za-z0-9_:-]+)\}(?!\})/g)) {
            if (!hit[1] && /^\d+$/.test(hit[2])) continue;
            placeholders.push({ at: part.start + hit.index!, original: hit[0], key: hit[2] });
          }
        }
      }
    }
    if (Array.isArray(block.formatted)) for (const ref of block.formatted) {
      if (!Number.isSafeInteger(ref?.start) || ref.start < 0 || typeof ref.text !== 'string' ||
          !ref.text || !prior.startsWith(ref.text, ref.start) || !Array.isArray(ref.keys) || !ref.keys.length) continue;
      const tokens = ref.keys.map((name) => `[@${name}]`).join(' ');
      if (ref.text !== tokens && !ref.text.endsWith(' ' + tokens)) continue;
      propose(ref.start, ref.text, ref.keys, ref.docIds);
      frozen.push(ref);
    }
    for (const { at, original, key } of placeholders) propose(at, original, [key]);
    if (!replacements.length) continue;
    replacements.sort((a, b) => a.start - b.start);
    let cursor = 0, next = '';
    for (const edit of replacements) {
      next += prior.slice(cursor, edit.start);
      edit.reference.start = next.length;
      next += edit.replacement;
      cursor = edit.end;
    }
    setWordText(block, next + prior.slice(cursor), replacements);
    (block.formatted ??= []).push(...replacements.map((edit) => edit.reference));
    total += replacements.length;
  }
  return total;
}
