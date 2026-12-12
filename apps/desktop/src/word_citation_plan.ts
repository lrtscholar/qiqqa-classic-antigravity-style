// The editor knows which text came from a source. Build exact UTF-16 ranges
// here, before those origins disappear in the Rust WordDocumentModel.
import type { DocRecord, WordBlockDto, WordDocumentModelDto } from './bridge';
import { writingInlineParts, writingLines, WRITER_KEY } from './writing_citations';
import { overlaps, quotedText, verifiedCaptures, wordMarkerTokens, type TextRange, type WordCluster } from './writing_ranges';

export interface WordCitationSpan extends TextRange {
  block: number;
  keys: string[];
  docIds: string[];
  keepLabel?: string;
  cluster?: WordCluster;
}
export interface WordSite extends TextRange {
  kind: 'author' | 'generated' | 'placeholder';
  keys: string[];
  docIds?: string[];
  owners?: (string | undefined)[];
  damaged?: boolean;
  keepLabel?: string;
  cluster?: WordCluster;
}
export interface WordCitationPlan {
  cited: DocRecord[];
  issues: string[];
  unresolved: (WordSite & { block: number; name: string })[];
  spans: (WordCitationSpan & { kind: WordSite['kind'] })[];
  order: Map<string, number>;
}

/** Standalone {key} is InCite syntax. TeX arguments, including nested
 * braces, optional arguments and starred commands, belong to the author. */
function commandArguments(body: string): TextRange[] {
  const ranges: TextRange[] = [];
  const command = /\\[A-Za-z@]+\*?[ \t]*/g;
  for (let m = command.exec(body); m; m = command.exec(body)) {
    let pos = command.lastIndex;
    while (body[pos] === '[' || body[pos] === '{') {
      const open = body[pos++], close = open === '{' ? '}' : ']';
      let depth = 1;
      while (depth && pos < body.length && body[pos] !== '\n') {
        const token = body[pos++];
        if (token === '\\' && pos < body.length) pos++;
        else if (token === open) depth++;
        else if (token === close) depth--;
      }
      if (open === '[') while (body[pos] === ' ' || body[pos] === '\t') pos++;
    }
    if (pos > command.lastIndex) ranges.push({ start: m.index, text: body.slice(m.index, pos) });
    command.lastIndex = pos;
  }
  return ranges;
}

function candidates(block: WordBlockDto, placeholders: boolean) {
  if (block.kind === 'quote' || block.kind === 'table' || block.generatedList) return [];
  const body = block.text;
  const captured = verifiedCaptures(body, block.captured);
  const frozen: TextRange[] = [...captured, ...quotedText(body), ...commandArguments(body)];
  const hits: WordSite[] = [];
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
  const generated: WordSite[] = [];
  const pinned = new Map<string, string>();
  if (Array.isArray(block.formatted)) for (const ref of block.formatted) {
    if (!Number.isSafeInteger(ref?.start) || ref.start < 0 || typeof ref.text !== 'string' ||
        !ref.text || !body.startsWith(ref.text, ref.start) || !Array.isArray(ref.keys) || !ref.keys.length ||
        ref.keys.some((name) => typeof name !== 'string' || !WRITER_KEY.test(name))) continue;
    if (ref.damaged) {
      generated.push({ start: ref.start, text: ref.text, keys: ref.keys, docIds: ref.docIds,
        cluster: ref.cluster, damaged: true, kind: 'generated' });
      frozen.push(ref);
      continue;
    }
    if (ref.markerOnly) {
      for (const token of wordMarkerTokens(ref)) {
        const id = token.docIds![0];
        const name = token.start + token.text;
        const existing = pinned.get(name);
        pinned.set(name, existing !== undefined && existing !== id ? '' : id);
      }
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
  for (const hit of hits) if (hit.kind === 'author' && pinned.size) {
    hit.owners = wordMarkerTokens(hit).map((token) => pinned.get(token.start + token.text));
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
      if (site.kind !== 'author' || site.owners?.every((id) => id !== undefined)) continue;
      const ids = site.keys.map((key) => byKey.get(key.toLowerCase())?.id);
      if (!site.owners?.some((id) => id !== undefined) && ids.every((id): id is string => !!id)) {
        (block.formatted ??= []).push({ start: site.start, text: site.text, keys: site.keys, docIds: ids, markerOnly: true });
      } else {
        for (const [i, token] of wordMarkerTokens(site).entries()) {
          const id = ids[i];
          if (id && site.owners?.[i] === undefined) (block.formatted ??= []).push({ ...token, docIds: [id] });
        }
      }
    }
  }
}

/** Make an editable exchange copy. Only verified generated clusters own a
 * display label. Untracked text, even a neighboring "[1]", is author prose. */
export function wordMarkerCopy(model: WordDocumentModelDto) {
  const stripped = wordWithoutList(model);
  // With no remaining markers the list cannot be rebuilt by the recipient.
  const copy = structuredClone(stripped && stripped !== model && stripped.blocks.some((b) => candidates(b, false).some((s) => !s.damaged))
    ? stripped : model);
  for (const block of copy.blocks) {
    if (block.kind === 'table' || block.kind === 'quote') continue;
    for (const site of candidates(block, false).reverse()) {
      if (site.kind !== 'generated' || site.damaged) continue;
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
        const owner = site.owners?.[i];
        if (!doc || site.damaged || owner !== undefined && owner !== doc.id ||
            site.docIds && (site.docIds.length !== site.keys.length || site.docIds[i] !== doc.id)) {
          unresolved.push({ ...site, block: index, name });
          issues.add(name);
        } else found.push(doc);
      }
      if (found.length !== site.keys.length) continue;
      for (const doc of found) {
        if (order.has(doc.id)) continue;
        cited.push(doc);
        order.set(doc.id, cited.length);
      }
      const { owners: _owners, ...span } = site;
      spans.push({ ...span, block: index, docIds: found.map((doc) => doc.id) });
    }
  });
  return { cited, spans, order, unresolved, issues: [...issues] };
}

export function wordReferenceWarning(issues: string[]) {
  const extra = issues.length > 3 ? ` and ${issues.length - 3} more` : '';
  return `Check ${issues.slice(0, 3).map((x) => '@' + x).join(', ')}${extra}. A source is missing, ambiguous or has changed. You can save the current text with Format Citations off.`;
}

export function wordReviewWarning(plan: WordCitationPlan) {
  if (plan.unresolved.some((site) => site.damaged)) {
    return 'A citation label was edited. Choose Review in the Cited panel to check its locator, or save an exact text copy.';
  }
  if (plan.issues.length) return wordReferenceWarning(plan.issues);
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
