// The editor knows which text came from a source. Build exact UTF-16 ranges
// here, before those origins disappear in the Rust WordDocumentModel.
import type { DocRecord, WordBlockDto, WordDocumentModelDto } from './bridge';
import { locatorValue, texCitationCalls, writingInlineParts, writingLines, writingProtection, WRITER_KEY } from './writing_citations';
import { isChapterSource } from './source_metadata';
import { compactCaptures, overlaps, sliceCaptures, verifiedCaptures, wordMarkerRanges, wordMarkerTokens, wordSpellings, type TextRange, type WordCluster } from './writing_ranges';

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
  possibleQuote?: boolean;
  damaged?: boolean;
  checkExtent?: boolean;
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

/** An InCite display label is data. A quotation mark, backtick, TeX
 * command or @name inside an affix cannot change the surrounding grammar.
 * Keep the final markers and UTF-16 offsets available for verified renames. */
function wordProse(block: WordBlockDto) {
  if (block.kind === 'table' || block.kind === 'quote' || block.generatedList) return '';
  const { text, formatted } = block;
  if (!Array.isArray(formatted)) return text;
  let result = '', cursor = 0;
  for (const r of [...formatted].sort((a, b) => a?.start - b?.start)) {
    if (!Number.isSafeInteger(r?.start) || r.start < cursor || r.markerOnly ||
        !Array.isArray(r.keys) || !r.keys.length || typeof r.text !== 'string' || !text.startsWith(r.text, r.start)) continue;
    const markers = r.keys.map((key) => '[@' + key + ']').join(' ');
    if (!r.damaged && !r.text.endsWith(' ' + markers)) continue;
    const end = r.start + r.text.length - (r.damaged ? 0 : markers.length);
    result += text.slice(cursor, r.start) + text.slice(r.start, end).replace(/[^\r\n]/g, 'x');
    cursor = end;
  }
  return result + text.slice(cursor);
}

/** The parser masks a damaged label together with its marker. For review
 * only, count its saved keys alongside visible markers and literal examples. */
export function wordOccurrence(block: WordBlockDto, site: WordSite, key = site.keys[0]) {
  const name = key.toLowerCase();
  const positions = new Set<number>();
  for (const token of wordSpellings(wordProse(block))) {
    if (token.key.toLowerCase() === name) positions.add(token.start);
  }
  if (block.kind !== 'table' && Array.isArray(block.formatted)) for (const ref of block.formatted) {
    if (!ref?.damaged || ref.markerOnly || !Number.isSafeInteger(ref.start) || ref.start < 0 ||
        typeof ref.text !== 'string' || !ref.text || !block.text.startsWith(ref.text, ref.start) ||
        !Array.isArray(ref.keys) || !ref.keys.some((k) => typeof k === 'string' && k.toLowerCase() === name)) continue;
    positions.add(ref.start);
  }
  let index = 1;
  for (const start of positions) if (start < site.start) index++;
  return positions.size > 1 && index <= positions.size ? `occurrence ${index} of ${positions.size}` : '';
}

/** Quotations and verbatim environments can span Word paragraphs. Parse
 * once and slice the protection back to block offsets. Only a true outer
 * command start can authorize a TeX rename, never a clipped continuation. */
export function wordContexts(blocks: WordBlockDto[]) {
  const texts = blocks.map(wordProse);
  const spans: TextRange[] = [];
  let at = 0;
  const contexts = texts.map((text, i) => {
    const start = at;
    const block = blocks[i];
    const captures = block.kind === 'table' || !text ? [] : verifiedCaptures(block.text, block.captured);
    for (const range of captures) spans.push({ start: start + range.start, text: text.slice(range.start, range.start + range.text.length) });
    at += text.length + 2;
    return { start, text, captures };
  });
  const body = texts.join('\n\n');
  const uncertain: TextRange[] = [];
  const { quotes, commands, literals, opaque, lines } = writingProtection(body, spans, undefined, undefined, uncertain);
  const tentative = compactCaptures(body, uncertain.sort((a, b) => a.start - b.start));
  const code = lines.flatMap(({ code, raw, start }) => code && raw ? [{ start, text: raw }] : []);
  const protectedText = code.length ? compactCaptures(body, [...opaque, ...code].sort((a, b) => a.start - b.start)) : opaque;
  const commandStarts = new Set(commands.map((c) => c.start));
  return contexts.map(({ start, text, captures }) => ({
    start, text, captures, commandStarts, quotes: sliceCaptures(quotes, start, start + text.length),
    opaque: sliceCaptures(protectedText, start, start + text.length),
    literals: sliceCaptures(literals, start, start + text.length),
    uncertain: sliceCaptures(tentative, start, start + text.length),
  }));
}

function candidates(block: WordBlockDto, placeholders: boolean, context = wordContexts([block])[0]) {
  if (block.kind === 'quote' || block.kind === 'table' || block.generatedList) return [];
  const body = block.text;
  const { text, opaque: captured, literals } = context;
  const inspectPlaceholders = placeholders || Array.isArray(block.formatted) && block.formatted.some((r) => r?.markerOnly);
  const lines = writingLines(text, captured);
  const frozen: TextRange[] = [...captured, ...literals];
  const hits: WordSite[] = [];
  for (const { raw, syntax, start, code } of lines) {
    if (code || /^\s*>/.test(syntax)) {
      frozen.push({ start, text: raw });
      continue;
    }
    for (const part of writingInlineParts(raw, start, captured, literals)) {
      if (part.citations) {
        if (part.citations.every((c) => c.supported)) {
          const cluster = part.locator && { narrative: false, items: [{
            locatorType: part.locator.chapter ? 'chapter' : 'page', locatorValue: locatorValue(part.locator),
            prefix: '', suffix: '', suppressAuthor: false,
          }] };
          hits.push({ kind: 'author', start: part.start, text: body.slice(part.start, part.end),
            keys: part.citations.map((c) => c.key), ...(cluster && { cluster }) });
        }
      } else if (part.kind === 'text') {
        if (!inspectPlaceholders) continue;
        for (const match of part.text.matchAll(/(?<![\p{L}\p{N}_\\{])\{(@?)([A-Za-z0-9_:-]+)\}(?![\p{L}\p{N}_}])/gu)) {
          if (!match[1] && /^\d+$/.test(match[2])) continue;
          hits.push({ kind: 'placeholder', start: part.start + match.index!, text: match[0], keys: [match[2]] });
        }
      } else if (part.kind !== 'literal') {
        frozen.push({ start: part.start, text: body.slice(part.start, part.end) });
      }
    }
  }
  const generated: WordSite[] = [];
  const pinned = new Map<string, { id: string; source?: TextRange['source']; quoteApproved?: boolean }>();
  if (Array.isArray(block.formatted)) for (const ref of block.formatted) {
    if (!Number.isSafeInteger(ref?.start) || ref.start < 0 || typeof ref.text !== 'string' ||
        !ref.text || !body.startsWith(ref.text, ref.start) || !Array.isArray(ref.keys) || !ref.keys.length ||
        ref.keys.some((name) => typeof name !== 'string' || !WRITER_KEY.test(name))) continue;
    const tokens = ref.keys.map((name) => '[@' + name + ']').join(' ');
    const label = ref.text.endsWith(' ' + tokens) ? ref.text.slice(0, -tokens.length - 1) : '';
    // Match the native DOCX validator. Affixes may quote prose or contain
    // @names, but never add a second raw marker or span paragraphs.
    if (ref.damaged || !ref.markerOnly && /\[@|[\r\n]/.test(label)) {
      generated.push({ start: ref.start, text: ref.text, keys: ref.keys, docIds: ref.docIds,
        cluster: ref.cluster, damaged: true, checkExtent: ref.checkExtent, kind: 'generated',
        ...(ref.source && { source: ref.source }) });
      frozen.push(ref);
      continue;
    }
    if (ref.markerOnly || !ref.cluster && ref.text === '[@' + ref.keys[0] + ']' &&
        hits.some((h) => h.start === ref.start && h.cluster)) {
      for (const token of wordMarkerTokens(ref)) {
        const id = token.docIds![0];
        const name = token.start + token.text;
        const existing = pinned.get(name);
        pinned.set(name, existing && existing.id !== id ? { id: '' } :
          { id, source: token.source, quoteApproved: token.quoteApproved });
      }
      continue;
    }
    if (ref.text !== tokens && !ref.text.endsWith(' ' + tokens)) continue;
    if (!overlaps(frozen, ref.start, ref.start + ref.text.length)) {
      generated.push({ kind: 'generated', start: ref.start, text: ref.text, keys: ref.keys, docIds: ref.docIds,
        ...(ref.source && { source: ref.source }),
        ...(ref.cluster && { cluster: ref.cluster }),
        ...(ref.keepLabel && label && { keepLabel: label }) });
    }
    // Never treat the markers in an old generated cluster as a second, new
    // citation after one of its document ids has been removed or reassigned.
    frozen.push(ref);
  }
  for (const hit of hits) {
    const uncertain = overlaps(context.uncertain, hit.start, hit.start + hit.text.length);
    if (!pinned.size && !uncertain) continue;
    const owners = wordMarkerTokens(hit).map((token) => pinned.get(token.start + token.text));
    if (pinned.size) hit.owners = owners.map((entry) => entry?.id);
    if (owners.length === 1 && owners[0]?.source) hit.source = owners[0].source;
    // A later keystroke can turn an apparent closing quote into an inch
    // mark. An automatically saved source has never approved that reading.
    if (uncertain && !owners.every((entry) => entry?.id && entry.quoteApproved)) hit.possibleQuote = true;
  }
  return [...generated, ...hits.filter((hit) =>
    (placeholders || hit.kind !== 'placeholder' || hit.owners?.[0] !== undefined) &&
    !overlaps(frozen, hit.start, hit.start + hit.text.length))]
    .sort((a, b) => a.start - b.start);
}

/** Imported files have no stable Folio IDs. Save every recognized spelling,
 * including a bare key, as literal text until the user opts into matching. */
export function importedCitationRanges(block: WordBlockDto): TextRange[] {
  if (block.kind === 'table' || block.kind === 'quote') return [];
  // Scan spellings independently of the Markdown lexer. Removing an external
  // quotation mark, escape, code fence or URL prefix must not opt into matching.
  const ranges = [...wordMarkerRanges(block.text)];
  const commands = Array.from(texCitationCalls(block.text), ({ start, text }) => ({ start, text }));
  return commands.length ? compactCaptures(block.text, [...ranges, ...commands].sort((a, b) => a.start - b.start)) : ranges;
}

/** Persist the document ids at the point of matching. The next opening of a
 * draft must not silently bind an old key to a different paper. */
export function pinWordReferences(model: WordDocumentModelDto, library: DocRecord[] | ReturnType<typeof wordSourceIndex>) {
  const byKey = Array.isArray(library) ? wordSourceIndex(library) : library;
  const contexts = wordContexts(model.blocks);
  for (const [i, block] of model.blocks.entries()) {
    if (block.formatted !== undefined && !Array.isArray(block.formatted)) continue;
    for (const site of candidates(block, true, contexts[i])) {
      if (site.kind === 'generated' || site.owners?.every((id) => id !== undefined)) continue;
      // An empty ID is an explicit unresolved owner. Unlike an absent pin,
      // it cannot be filled in automatically when the collision disappears.
      // Leave incomplete bare keys alone while the author is typing.
      const ids = site.keys.map((key) => {
        if (site.possibleQuote) return '';
        const doc = byKey.get(key.toLowerCase());
        return doc === undefined && site.kind === 'author' && !site.text.startsWith('[') ? undefined : doc?.id ?? '';
      });
      if (!site.owners?.some((id) => id !== undefined) && ids.every((id): id is string => id !== undefined)) {
        (block.formatted ??= []).push({ start: site.start, text: site.text, keys: site.keys, docIds: ids, markerOnly: true });
      } else {
        for (const [i, token] of wordMarkerTokens(site).entries()) {
          const id = ids[i];
          if (id !== undefined && site.owners?.[i] === undefined) (block.formatted ??= []).push({ ...token, docIds: [id] });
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
  const contexts = wordContexts(model.blocks);
  const sites = model.blocks.map((b, i) => candidates(b, false, contexts[i]));
  const copy = structuredClone(model);
  for (const [i, block] of copy.blocks.entries()) {
    if (block.kind === 'table' || block.kind === 'quote') continue;
    for (const site of sites[i].reverse()) {
      if (site.kind !== 'generated' || site.damaged) continue;
      const markers = '[' + site.keys.map((key) => '@' + key).join('; ') + ']';
      block.text = block.text.slice(0, site.start) + markers + block.text.slice(site.start + site.text.length);
    }
    delete block.formatted;
    delete block.captured;
  }
  return stripped && stripped !== model && sites.some((s) => s.some((site) =>
    !site.damaged && site.kind !== 'placeholder')) ? wordWithoutList(copy)! : copy;
}

export function canFormatWordReference(block: WordBlockDto, start: number, text: string, context?: ReturnType<typeof wordContexts>[number]) {
  return candidates(block, false, context).some((site) => site.kind === 'generated' && site.start === start && site.text === text && !site.damaged);
}

export function insideWordReference(block: WordBlockDto, offset: number, context?: ReturnType<typeof wordContexts>[number]) {
  return candidates(block, false, context).some((site) => site.start < offset && offset < site.start + site.text.length);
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
  const contexts = wordContexts(model.blocks);
  model.blocks.forEach((block, index) => {
    for (const site of candidates(block, placeholders, contexts[index])) {
      if (site.possibleQuote) site.owners = site.keys.map((_, i) => site.owners?.[i] ?? '');
      // A still-valid placeholder is not a formatted citation until the
      // author chooses Reformat. A changed owner must be reviewable here.
      if (!placeholders && site.kind === 'placeholder') {
        const id = site.owners?.[0];
        const current = byKey.get(site.keys[0].toLowerCase())?.id;
        if (!site.possibleQuote && (id === undefined || (current ?? '') === id)) continue;
      }
      const found: DocRecord[] = [];
      for (const [i, name] of site.keys.entries()) {
        const doc = byKey.get(name.toLowerCase());
        const owner = site.owners?.[i];
        if (!doc || site.damaged || site.possibleQuote || owner !== undefined && owner !== doc.id ||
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
      if (span.kind === 'author' && span.cluster && isChapterSource(found[0])) span.cluster.items[0].locatorType = 'chapter';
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
  if (plan.unresolved.some((site) => site.possibleQuote)) {
    return 'A marker may be part of a quotation. Choose Review in the Cited panel before formatting it.';
  }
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
