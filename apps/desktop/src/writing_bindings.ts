// A key is a mutable label. Once a citation is linked, an unrelated paper
// cannot inherit that link by adopting the label later.
import type { DocRecord } from './bridge';
import { buildCitationKeyLookup } from './citation_keys';
import type { WriterState } from './office_types';
import { activePdfId } from './pdf_file_details';
import { isChapterSource } from './source_metadata';
import { citationLocator, writingCitations, writingLiterals } from './writing_citations';
import { moveBindings, overlaps, verifiedCaptures, type CitationBinding, type Replacement, type TextRange } from './writing_ranges';

export function citationScope(docs: DocRecord[], libraryId: string) {
  const lookup = buildCitationKeyLookup(docs, true);
  const keys = new Map<string, string | null>();
  const byId = new Map<string, DocRecord>();
  for (const doc of docs) {
    const key = doc.citekey?.trim().toLowerCase();
    byId.set(doc.id, doc);
    if (!key) continue;
    const prior = keys.get(key);
    keys.set(key, prior === undefined || prior === doc.id ? doc.id : null);
  }
  function resolve(key: string) {
    if (keys.get(key.toLowerCase()) === null) return null;
    const match = lookup(key);
    return match.doc ?? (match.ambiguous ? null : undefined);
  }
  return { libraryId, resolve, byId };
}

type Scope = ReturnType<typeof citationScope>;

export function bindingIndex(entries?: CitationBinding[]) {
  return new Map((Array.isArray(entries) ? entries : []).filter((b) => b && Number.isSafeInteger(b.start))
    .map((b) => [b.start, b]));
}

/** Older files contain only the text. A verified change proves the owner
 * of each edited key. Record it now so replaying a swap in another window
 * cannot reverse it. LaTeX commands have no @ token and are left alone. */
export function renamedBindings(
  before: string, after: string, bindings: CitationBinding[] | undefined, edits: readonly Replacement[],
  libraryId: string, owners: ReadonlyMap<string, string | undefined>,
) {
  if (!edits.length) return bindings;
  const index = bindingIndex(bindings);
  for (const edit of edits) {
    const start = before[edit.start] === '@' ? edit.start : edit.start - 1;
    if (start < 0 || before[start] !== '@' || index.has(start)) continue;
    const text = before.slice(start, edit.end);
    const docId = owners.get(text.slice(1).toLowerCase());
    if (docId) index.set(start, { start, text, libraryId, docId });
  }
  return moveBindings(before, after, [...index.values()].sort((a, b) => a.start - b.start), edits, true);
}

export function matchesBinding(binding: CitationBinding, key: string, doc?: DocRecord | null, libraryId?: string) {
  return !!doc && binding.docId === doc.id && binding.text === '@' + key && (!libraryId || binding.libraryId === libraryId);
}

/** Newly authored tokens are resolved once. Never infer the original PDF
 * from a legacy, untagged page after another file has become primary. */
export function bindCitations(
  text: string, spans: TextRange[] | undefined, bindings: CitationBinding[] | undefined, scope: Scope, fresh = false,
) {
  const previous = bindingIndex(bindings);
  const invalid = bindings !== undefined && (!Array.isArray(bindings) || previous.size !== bindings.length ||
    bindings.some((b) => b.start < 0 || typeof b.text !== 'string' || !text.startsWith(b.text, b.start)));
  const out: CitationBinding[] = [];
  for (const token of writingCitations(text, spans)) {
    if (!token.supported) continue;
    const prior = previous.get(token.start);
    const doc = scope.resolve(token.key);
    const spelling = '@' + token.key;
    const kept = prior?.text === spelling ? prior : undefined;
    const { start, end } = token;
    const locator = text[start - 1] === '[' ? citationLocator(text.slice(end, end + 48)) : null;
    const page = locator && !(locator.chapter && doc && !isChapterSource(doc)) &&
      !overlaps(spans ?? [], start - 1, end + locator.length) ? locator.page : undefined;
    if (kept && kept.page === page) {
      out.push(kept);
      continue;
    }
    const bound: CitationBinding = kept ? { ...kept } : {
      start, text: spelling, libraryId: scope.libraryId, docId: invalid ? null : doc?.id ?? null,
    };
    if (page) {
      if (kept?.page !== page && !kept?.pdfId && fresh && doc && bound.docId === doc.id) bound.pdfId = activePdfId(doc);
      bound.page = page;
    } else delete bound.page;
    out.push(bound);
  }
  if (out.length && Array.isArray(bindings) && bindings.length === out.length && out.every((item, i) => item === bindings[i])) return bindings;
  return out.length ? out : undefined;
}

/** Preserve an existing pin while the author quotes that passage. Never
 * establish a new one inside the quotation. The renderer, source list and
 * notes still see only the active citations from writingCitations. */
export function bindDraftCitations(
  text: string, spans: TextRange[] | undefined, bindings: CitationBinding[] | undefined, scope: Scope, fresh = false,
) {
  const active = bindCitations(text, spans, bindings, scope, fresh);
  if (!Array.isArray(bindings) || !bindings.length || bindings === active) return active;
  const quotes = writingLiterals(text, spans);
  if (!quotes.length) return active;
  const captured = verifiedCaptures(text, spans);
  const byStart = bindingIndex(active);
  for (const pin of bindings) {
    if (!Number.isSafeInteger(pin?.start) || pin.start < 0 || typeof pin.text !== 'string' ||
        !/^@[A-Za-z0-9_:-]+$/.test(pin.text) || !text.startsWith(pin.text, pin.start) || byStart.has(pin.start)) continue;
    const end = pin.start + pin.text.length;
    if (overlaps(quotes, pin.start, end) && !overlaps(captured, pin.start, end)) byStart.set(pin.start, pin);
  }
  return byStart.size ? [...byStart.values()].sort((a, b) => a.start - b.start) : undefined;
}

export function bindWriter(w: WriterState, scope: Scope, fresh = false) {
  w.bindings = bindDraftCitations(w.bodyMarkdown, w.captured, w.bindings, scope, fresh);
  w.abstractBindings = bindDraftCitations(w.abstractText, w.abstractCaptured, w.abstractBindings, scope, fresh);
  w.baselineBindings = bindDraftCitations(w.baselineSnapshot, w.baselineCaptured, w.baselineBindings, scope);
}

/** The renderer and all export paths consume the same protected view.
 * Keep the original text and identity in storage for an explicit repair. */
export function checkedWriter(w: WriterState, docs: DocRecord[], libraryId?: string) {
  if (!w.bindings && !w.abstractBindings) return { writer: w, issues: 0 };
  const scope = citationScope(docs, libraryId ?? '');
  let issues = 0;
  function protect(body: string, captured?: TextRange[], bindings?: CitationBinding[]) {
    const index = bindingIndex(bindings);
    const spans = [...verifiedCaptures(body, captured)];
    for (const token of writingCitations(body, captured)) {
      const binding = index.get(token.start);
      if (!binding || matchesBinding(binding, token.key, scope.resolve(token.key), libraryId)) continue;
      issues++;
      spans.push({ start: token.start, text: body.slice(token.start, token.end) });
    }
    return spans.length ? spans.sort((a, b) => a.start - b.start) : undefined;
  }
  const captured = protect(w.bodyMarkdown, w.captured, w.bindings);
  const abstractCaptured = protect(w.abstractText, w.abstractCaptured, w.abstractBindings);
  return { writer: issues ? { ...w, captured, abstractCaptured } : w, issues };
}
