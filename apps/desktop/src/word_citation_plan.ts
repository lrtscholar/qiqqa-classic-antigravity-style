// The editor knows which text came from a source. Build exact UTF-16 ranges
// here, before those origins disappear in the Rust WordDocumentModel.
import type { DocRecord, WordBlockDto, WordDocumentModelDto } from './bridge';
import { writingInlineParts, writingLines, WRITER_KEY } from './writing_citations';
import { overlaps, quotedText, verifiedCaptures, type TextRange, type WordCluster } from './writing_ranges';

export interface WordCitationSpan extends TextRange {
  block: number;
  keys: string[];
  docIds: string[];
  keepLabel?: string;
  cluster?: WordCluster;
}
interface Site extends TextRange {
  kind: 'author' | 'generated' | 'placeholder';
  keys: string[];
  docIds?: string[];
  keepLabel?: string;
  cluster?: WordCluster;
}
export interface WordCitationPlan {
  cited: DocRecord[];
  issues: string[];
  unresolved: (TextRange & { block: number; name: string })[];
  spans: (WordCitationSpan & { kind: Site['kind'] })[];
  order: Map<string, number>;
}

function candidates(block: WordBlockDto, placeholders: boolean) {
  if (block.kind === 'quote' || block.kind === 'table' || block.generatedList) return [];
  const body = block.text;
  const captured = verifiedCaptures(body, block.captured);
  const frozen: TextRange[] = [...captured, ...quotedText(body)];
  const hits: Site[] = [];
  for (const { raw, syntax, start, code } of writingLines(body, captured)) {
    if (code || /^\s*>/.test(syntax)) {
      frozen.push({ start, text: raw });
      continue;
    }
    for (const part of writingInlineParts(raw, start, captured)) {
      if (part.citations) {
        if (part.citations.every((c) => c.supported)) {
          hits.push({ kind: 'author', start: part.start, text: body.slice(part.start, part.end),
            keys: part.citations.map((c) => c.key) });
        }
      } else if (part.kind === 'text') {
        if (!placeholders) continue;
        for (const match of part.text.matchAll(/(?<![\\{])\{(@?)([A-Za-z0-9_:-]+)\}(?!\})/g)) {
          if (!match[1] && /^\d+$/.test(match[2])) continue;
          hits.push({ kind: 'placeholder', start: part.start + match.index!, text: match[0], keys: [match[2]] });
        }
      } else if (part.kind !== 'literal') {
        frozen.push({ start: part.start, text: body.slice(part.start, part.end) });
      }
    }
  }
  const generated: Site[] = [];
  const byStart = new Map(hits.map((hit) => [hit.start, hit]));
  if (Array.isArray(block.formatted)) for (const ref of block.formatted) {
    if (!Number.isSafeInteger(ref?.start) || ref.start < 0 || typeof ref.text !== 'string' ||
        !ref.text || !body.startsWith(ref.text, ref.start) || !Array.isArray(ref.keys) || !ref.keys.length ||
        ref.keys.some((name) => typeof name !== 'string' || !WRITER_KEY.test(name))) continue;
    if (ref.markerOnly) {
      // A pinned bare or grouped marker must still parse at its exact location.
      // Quoting or escaping it suppresses formatting without discarding its id.
      const hit = byStart.get(ref.start);
      if (hit?.text === ref.text && hit.keys.length === ref.keys.length &&
          hit.keys.every((name, index) => name === ref.keys[index])) hit.docIds = ref.docIds;
      continue;
    }
    const tokens = ref.keys.map((name) => `[@${name}]`).join(' ');
    if (ref.text !== tokens && !ref.text.endsWith(' ' + tokens)) continue;
    if (!overlaps(frozen, ref.start, ref.start + ref.text.length)) {
      const label = ref.text === tokens ? '' : ref.text.slice(0, -tokens.length - 1);
      generated.push({ kind: 'generated', start: ref.start, text: ref.text, keys: ref.keys, docIds: ref.docIds,
        ...(ref.cluster && { cluster: ref.cluster }),
        ...(ref.keepLabel && label && { keepLabel: label }) });
    }
    // Never treat the markers in an old generated cluster as a second, new
    // citation after one of its document ids has been removed or reassigned.
    frozen.push(ref);
  }
  return [...generated, ...hits.filter((hit) => !overlaps(frozen, hit.start, hit.start + hit.text.length))]
    .sort((a, b) => a.start - b.start);
}

/** Imported files have no stable Folio IDs. Save every recognized spelling,
 * including a bare key, as literal text until the user opts into matching. */
export function importedCitationRanges(block: WordBlockDto): TextRange[] {
  if (block.kind === 'table' || block.kind === 'quote') return [];
  // Scan spellings independently of the Markdown lexer. Removing an external
  // quotation mark, escape, code fence or URL prefix must not opt into matching.
  const marker = /\[[ \t]*@[A-Za-z0-9_:-]+(?:[ \t]*[,;][ \t]*@[A-Za-z0-9_:-]+)*[ \t]*\]|\{@?[A-Za-z0-9_:-]+\}|@[A-Za-z0-9_:-]+/g;
  return Array.from(block.text.matchAll(marker), (match) => ({ start: match.index!, text: match[0] }));
}

/** Persist the document ids at the point of matching. The next opening of a
 * draft must not silently bind an old key to a different paper. */
export function pinWordReferences(model: WordDocumentModelDto, library: DocRecord[] | ReturnType<typeof wordSourceIndex>) {
  const byKey = Array.isArray(library) ? wordSourceIndex(library) : library;
  for (const block of model.blocks) {
    if (block.formatted !== undefined && !Array.isArray(block.formatted)) continue;
    for (const site of candidates(block, false)) {
      if (site.kind !== 'author' || site.docIds) continue;
      const ids = site.keys.map((key) => byKey.get(key.toLowerCase())?.id);
      if (!ids.every((id): id is string => !!id)) continue;
      (block.formatted ??= []).push({ start: site.start, text: site.text, keys: site.keys, docIds: ids, markerOnly: true });
    }
  }
}

/** Make an editable exchange copy. Only verified generated clusters own a
 * display label. Untracked text, even a neighboring "[1]", is author prose. */
export function wordMarkerCopy(model: WordDocumentModelDto) {
  const stripped = wordWithoutList(model);
  // With no remaining markers the list cannot be rebuilt by the recipient.
  const copy = structuredClone(stripped && stripped !== model && stripped.blocks.some((b) => candidates(b, false).length)
    ? stripped : model);
  for (const block of copy.blocks) {
    if (block.kind === 'table' || block.kind === 'quote') continue;
    for (const site of candidates(block, false).reverse()) {
      if (site.kind !== 'generated') continue;
      const markers = '[' + site.keys.map((key) => '@' + key).join('; ') + ']';
      block.text = block.text.slice(0, site.start) + markers + block.text.slice(site.start + site.text.length);
    }
    delete block.formatted;
    delete block.captured;
  }
  return copy;
}

export function canFormatWordReference(block: WordBlockDto, start: number, text: string) {
  return candidates(block, false).some((site) => site.kind === 'generated' && site.start === start && site.text === text);
}

export function insideWordReference(block: WordBlockDto, offset: number) {
  return candidates(block, false).some((site) => site.start < offset && offset < site.start + site.text.length);
}

/** Resolve unambiguous keys in first-use order. The library sort is irrelevant. */
export function wordSourceIndex(library: DocRecord[]) {
  const byKey = new Map<string, DocRecord | null>();
  for (const doc of library) {
    const key = doc.citekey?.trim().toLowerCase();
    if (key) byKey.set(key, byKey.has(key) ? null : doc);
  }
  return byKey;
}

export function wordCitationPlan(
  model: WordDocumentModelDto, library: DocRecord[] | ReturnType<typeof wordSourceIndex>, placeholders = false,
): WordCitationPlan {
  const byKey = Array.isArray(library) ? wordSourceIndex(library) : library;
  const unresolved: WordCitationPlan['unresolved'] = [];
  const order = new Map<string, number>();
  const cited: DocRecord[] = [];
  const issues = new Set<string>();
  const spans: WordCitationPlan['spans'] = [];
  model.blocks.forEach((block, index) => {
    for (const site of candidates(block, placeholders)) {
      const found: DocRecord[] = [];
      for (const [i, name] of site.keys.entries()) {
        const doc = byKey.get(name.toLowerCase());
        if (!doc || site.docIds && (site.docIds.length !== site.keys.length || site.docIds[i] !== doc.id)) {
          unresolved.push({ block: index, start: site.start, text: site.text, name });
          issues.add(name);
        } else found.push(doc);
      }
      if (found.length !== site.keys.length) continue;
      for (const doc of found) {
        if (order.has(doc.id)) continue;
        cited.push(doc);
        order.set(doc.id, cited.length);
      }
      spans.push({ ...site, block: index, docIds: found.map((doc) => doc.id) });
    }
  });
  return { cited, spans, order, unresolved, issues: [...issues] };
}

export function wordReferenceWarning(issues: string[]) {
  const extra = issues.length > 3 ? ` and ${issues.length - 3} more` : '';
  return `Check ${issues.slice(0, 3).map((x) => '@' + x).join(', ')}${extra}. A source is missing, ambiguous or has changed. You can save the current text with Format Citations off.`;
}

/** Only a complete, unchanged, explicitly generated list can be refreshed
 * automatically. An author-created heading called "References" proves nothing. */
export function wordWithoutList(model: WordDocumentModelDto): WordDocumentModelDto | undefined {
  const owned = model.blocks.filter((b) => b.generatedList);
  if (!owned.length) return model;
  const start = model.blocks.indexOf(owned[0]);
  if (!owned.every((block, index) => {
    const mark = block.generatedList!;
    const shape = index === 0 ? block.kind === 'heading' && block.level === 2 && block.text === 'References'
      : block.kind === 'paragraph' && !block.bold && !block.italic;
    return shape && model.blocks[start + index] === block && block.kind !== 'table' && mark.text === block.text &&
      mark.index === index && mark.count === owned.length;
  })) return;
  return { ...model, blocks: model.blocks.filter((b) => !b.generatedList) };
}

export function wordWithList(model: WordDocumentModelDto, entries: string[]) {
  const doc = wordWithoutList(model);
  if (!doc || !entries.length) return;
  const blocks: WordBlockDto[] = ['References', ...entries].map((text, index) => {
    const generatedList = { text, index, count: entries.length + 1 };
    return index === 0 ? { kind: 'heading', level: 2, text, generatedList }
      : { kind: 'paragraph', text, generatedList, captured: [{ start: 0, text }] };
  });
  const index = model.blocks.findIndex((b) => b.generatedList);
  const at = index < 0 ? doc.blocks.length : index;
  return { ...doc, blocks: [...doc.blocks.slice(0, at), ...blocks, ...doc.blocks.slice(at)] };
}
