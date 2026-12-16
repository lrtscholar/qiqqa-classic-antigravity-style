// Local, inspectable connections between the active library, a question and selected papers.
import { isChapterSource } from './source_metadata';
import type { DocRecord } from './bridge';
import { parseAuthors } from './citation_format';
import { isPlaceholder } from './metadata_resolve_core';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import type { ReportHighlight } from './reader_annotation_changes';
import { matrixParts } from './matrix_highlights';
import type { MatrixEntry } from './matrix_store';
import { NO_PDF, ORIGINAL_PDF, activePdfId } from './pdf_file_details';
import { isSampleDoc } from './sample_library';
import type { SynthesisMatrixPersistedState } from './synthesis_matrix';

const COMMON_WORDS = new Set(
  ('a an and are as at be been between by can could did do does during each for from had has have how if in into is it its ' +
    'may more new of on or our over paper papers research review should study studies such than that the their them these ' +
    'they this those through to towards under using via was we were what when where whether which who why will with within ' +
    'without would you your document untitled pdf epub').split(' ')
);

// Folio adds these during import and capture. They describe how a paper arrived, not its topic.
const WORKFLOW_TAGS = new Set(['imported', 'web-capture', 'journal-watch', 'intranet-sync', 'pdf', 'epub']);

function fold(text: string): string {
  const lower = text.toLowerCase();
  return /[^\x00-\x7f]/.test(lower)
    ? lower.normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC')
    : lower;
}

/** Preserve short domain terms such as AI and HR and ignore punctuation, standalone years and sentence glue. */
function words(text: string): string[] {
  const tokens = fold(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return [...new Set(tokens.filter((t) => t.length > 1 && !COMMON_WORDS.has(t) && /\p{L}/u.test(t)))];
}

function uniqueLabels(values: string[]): string[] {
  const labels = new Map<string, string>();
  for (const value of values) {
    const label = value.trim();
    const key = fold(label);
    if (key && !labels.has(key)) labels.set(key, label);
  }
  return [...labels.values()];
}

/** Compare recorded names, never infer the same author from a matching surname alone. */
function authorNames(doc: DocRecord): string[] {
  const raw = doc.authors_display?.trim();
  if (!raw || /^(?:unknown(?: authors?)?|anonymous|n\/a|no author)$/i.test(raw)) return [];
  return uniqueLabels(parseAuthors(raw).filter((p) => p.given && p.family).map((p) => `${p.given} ${p.family}`));
}

function placeholder(text: string): boolean {
  return isPlaceholder('abstract', text);
}

export function paperAbstract(doc: DocRecord): string {
  const text = doc.abstract_text?.trim() ?? '';
  return placeholder(text) ? '' : text;
}

export interface PaperEntry {
  doc: DocRecord;
  terms: string[];
  tags: string[];
  topicTags: string[];
  authors: string[];
  search: string;
}

/** Index metadata once per visit. Never hydrate annotations or PDF bytes while scanning the catalog. */
export function indexPapers(docs: DocRecord[]): PaperEntry[] {
  return docs.map((doc) => {
    const tags = uniqueLabels([...(doc.tags ?? []), ...(doc.auto_tags ?? [])]);
    const journalTag = tags.includes('journal-watch')
      ? doc.venue?.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) : undefined;
    const topicTags = tags.filter((tag) => tag !== journalTag && !WORKFLOW_TAGS.has(tag.toLowerCase()));
    const search = fold([doc.title, doc.authors_display, doc.venue, doc.year, doc.doi, `@${doc.citekey}`,
      doc.reading_stage, ...tags].join(' '));
    return { doc, terms: words([doc.title, ...topicTags].join(' ')), tags, topicTags, authors: authorNames(doc), search };
  });
}

export interface PaperMatch {
  entry: PaperEntry;
  score: number;
  reasons: string[];
}

function countKeys(entries: PaperEntry[], field: 'terms' | 'authors' | 'topicTags'): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    for (const key of entry[field].map(fold)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** Each seed contributes once per signal. A project paper cannot count itself as a related paper. */
export function matchPapers(entries: PaperEntry[], question: string, seeds: ReadonlySet<string>): PaperMatch[] {
  const questionTerms = new Set(words(question));
  const selected = entries.filter(({ doc }) => seeds.has(doc.id));
  const seedTerms = countKeys(selected, 'terms');
  const seedTags = countKeys(selected, 'topicTags');
  const seedNames = countKeys(selected, 'authors');
  return entries.map((entry) => {
    const self = seeds.has(entry.doc.id) ? 1 : 0;
    const fromQuestion = entry.terms.filter((t) => questionTerms.has(t));
    const tags = seedTags.size ? entry.topicTags.filter((tag) => (seedTags.get(fold(tag)) ?? 0) > self) : [];
    const names = seedNames.size ? entry.authors.filter((name) => (seedNames.get(fold(name)) ?? 0) > self) : [];
    const counted = tags.length ? new Set(words(tags.join(' '))) : undefined;
    const terms = seedTerms.size
      ? entry.terms.filter((t) => !questionTerms.has(t) && !counted?.has(t) && (seedTerms.get(t) ?? 0) > self)
      : [];
    const reasons: string[] = [];
    if (fromQuestion.length) reasons.push(`Question terms · ${fromQuestion.slice(0, 4).join(', ')}`);
    if (tags.length) reasons.push(`Shared tags · ${tags.slice(0, 3).join(', ')}`);
    if (names.length) reasons.push(`Author names · ${names.slice(0, 3).join(', ')}`);
    if (terms.length) reasons.push(`Shared terms · ${terms.slice(0, 4).join(', ')}`);
    // Weight explicit question terms and whole tags more heavily than incidental title overlap.
    const score = Math.min(fromQuestion.length, 4) * 6 + Math.min(tags.length, 3) * 4
      + Math.min(names.length, 3) * 3 + Math.min(terms.length, 4) * 2;
    return { entry, score, reasons };
  });
}

export interface PaperFilters {
  query: string;
  scope: 'library' | 'project' | 'discover';
  order: 'best' | 'newest' | 'oldest' | 'title' | 'rating';
  stage: string;
  favourites: boolean;
}

export function filterPapers(
  matches: PaperMatch[],
  members: ReadonlySet<string>,
  filters: PaperFilters,
  comparingWith?: string
): PaperMatch[] {
  const terms = fold(filters.query).trim().split(/\s+/u).filter(Boolean);
  const rows = matches.filter(({ entry, score }) => {
    const doc = entry.doc;
    if (doc.id === comparingWith) return false;
    if (filters.scope === 'project' && !members.has(doc.id)) return false;
    if (filters.scope === 'discover' && (!score || (!comparingWith && members.has(doc.id)))) return false;
    if (filters.favourites && !doc.is_favourite) return false;
    if (filters.stage && doc.reading_stage !== filters.stage) return false;
    return terms.every((term) => entry.search.includes(term));
  });
  return rows.sort((a, b) => {
    const left = a.entry.doc;
    const right = b.entry.doc;
    switch (filters.order) {
      case 'title': return left.title.localeCompare(right.title);
      case 'rating': return right.rating - left.rating;
      case 'newest':
      case 'oldest':
        if (!left.year || !right.year) return Number(!left.year) - Number(!right.year);
        return filters.order === 'newest' ? right.year - left.year : left.year - right.year;
      case 'best': return b.score - a.score;
    }
  });
}

export function compareTerms(first: PaperEntry, second: PaperEntry) {
  const firstTerms = new Set(first.terms);
  const secondTerms = new Set(second.terms);
  return {
    shared: first.terms.filter((term) => secondTerms.has(term)),
    firstOnly: first.terms.filter((term) => !secondTerms.has(term)),
    secondOnly: second.terms.filter((term) => !firstTerms.has(term)),
  };
}

/** Preserve the first paper's spelling while matching the same normalized names and whole tags as discovery. */
export function sharedPaperLabels(first: PaperEntry, second: PaperEntry) {
  const tags = new Set(second.topicTags.map(fold));
  const names = new Set(second.authors.map(fold));
  return {
    tags: first.topicTags.filter((label) => tags.has(fold(label))),
    names: first.authors.filter((label) => names.has(fold(label))),
  };
}

export interface PaperSource {
  docId: string;
  text: string;
  kind: string;
  page?: number;
  pdfId?: string;
  pdfName?: string;
  nativeDraft?: boolean;
  nativeAnnotation?: ReportHighlight['nativeAnnotation'];
  nativeFile?: string;
}

/** Recheck the identity and full displayed passage, even for a shorter selection.
 * Repeated text at the same location can come from different annotations. */
export function sameSavedPassage(shown: PaperSource, current: PaperSource) {
  const ref = shown.nativeAnnotation, live = current.nativeAnnotation;
  return !!ref && !!live && ref.id === live.id && ref.anchor_id === live.anchor_id &&
    ref.modified_at_ms === live.modified_at_ms && shown.docId === current.docId &&
    shown.pdfId === current.pdfId && shown.nativeFile === current.nativeFile && shown.page === current.page &&
    shown.kind === current.kind && shown.text === current.text;
}

export function paperSource(doc: DocRecord, text: string, kind: string, page?: number): PaperSource {
  const label = isSampleDoc(doc.id) ? `Sample · ${kind}` : kind;
  const hasPage = typeof page === 'number' && Number.isSafeInteger(page) && page > 0 && page <= 10_000_000;
  const pdfId = hasPage ? activePdfId(doc) : undefined;
  return { docId: doc.id, text, kind: label, ...(hasPage && { page }), ...(pdfId && { pdfId }) };
}

/** User notes, OCR text and source quotations remain independently selectable, even for a single annotation. */
export function annotationSources(doc: DocRecord, extra: DocExtraUserMeta, verified?: ReportHighlight[]): PaperSource[] {
  const out: PaperSource[] = [];
  if (extra.comments?.trim()) out.push(paperSource(doc, extra.comments, 'Reading note'));
  const addFile = (file: Partial<DocExtraUserMeta>, pdfId?: string, saved?: ReportHighlight[]) => {
    const add = (text: string | undefined, kind: string, page?: number, mark?: ReportHighlight) => {
      if (!text?.trim()) return;
      const source = paperSource(doc, text, kind, page);
      if (mark?.nativeDraft) source.nativeDraft = true;
      else if (saved && mark?.nativeAnnotation) {
        source.nativeAnnotation = mark.nativeAnnotation;
        source.nativeFile = doc.content_blake3 ?? undefined;
      }
      if (pdfId && !source.nativeAnnotation) source.pdfId = pdfId;
      if (pdfId && file.primaryFileName) source.pdfName = file.primaryFileName;
      out.push(source);
    };
    const local = file.highlights ?? [];
    // The vault list replaces only this file's confirmed overlays. Never match
    // an unconfirmed draft to a saved quote, even if the text is identical.
    const marks: ReportHighlight[] = saved ? [...saved, ...local.filter((h) => h.nativeDraft)] : local;
    for (const mark of marks) {
      add(mark.text, 'Highlight', mark.page, mark);
      add(mark.comment, 'Highlight comment', mark.page, mark);
      add(mark.libraryComment, 'Library comment', mark.page, mark);
    }
    for (const box of file.boxAnnotations ?? []) {
      add(box.text, 'Box note', box.page);
      add(box.extractedText, 'Box excerpt', box.page);
    }
  };
  // Unversioned desktop marks are historical. They have no verified mapping to the current hash.
  const unverified = doc.doc_kind === 'pdf' && doc.content_blake3 && !doc.browserStoredPdf;
  const owner = extra.browserPdfId ?? (unverified ? ORIGINAL_PDF : undefined);
  addFile(extra, owner === NO_PDF ? undefined : owner, verified);
  for (const [id, file] of Object.entries(extra.otherPdfFiles ?? {})) {
    addFile(file, id);
  }
  return out.sort((a, b) => (a.page ?? 0) - (b.page ?? 0));
}

export interface PaperMatrixCell {
  columnId: string;
  label: string;
  source: PaperSource;
  unsupported: boolean;
  quote?: PaperSource;
  sourceKind?: string;
}

/** The matrix's location field is shared by PDF pages and EPUB spine entries. */
function matrixSourceKind(doc: DocRecord, kind?: string): string | undefined {
  const origin = typeof kind === 'string' ? kind.trim() : '';
  if (!origin) return undefined;
  if (!isChapterSource(doc)) return origin;
  return origin.replace(/^(highlight|box) p\. (\d+)$/i, '$1 chapter $2')
    .replace(/^page (\d+) text$/i, 'chapter $1 text');
}

/** Read only saved rows. Opening this view never triggers matrix fills or verifies a suggestion. */
export function savedMatrixCells(doc: DocRecord, matrix: SynthesisMatrixPersistedState): PaperMatrixCell[] {
  const row = matrix.cells[doc.id];
  if (!row) return [];
  const cells: PaperMatrixCell[] = [];
  for (const column of matrix.columns) {
    if (!column || typeof column.id !== 'string') continue;
    const saved = row[column.id];
    if (typeof saved?.value !== 'string' || placeholder(saved.value)) continue;
    for (const cell of matrixParts(saved)) {
      if (!placeholder(cell.value)) cells.push(paperMatrixEntry(doc, column.id, column.label || column.id, cell));
    }
  }
  return cells;
}

function paperMatrixEntry(doc: DocRecord, columnId: string, label: string, cell: MatrixEntry): PaperMatrixCell {
  const status = cell.verified === true ? 'Verified matrix'
    : cell.autoExtracted === false ? 'Unchecked matrix' : 'Matrix suggestion';
  const fromModel = cell.fillMethod === 'local-model' || cell.unverifiedModelAnswer;
  const kind = fromModel ? `${status} · Local model answer` : status;
  // The matrix stores a synthetic page 1 on abstracts and unpaged notes.
  const sourceKind = matrixSourceKind(doc, cell.sourceKind);
  const page = /^(abstract|your notes)$/i.test(sourceKind ?? '') ? undefined : cell.sourcePage;
  const quote = typeof cell.sourceQuote === 'string' && !placeholder(cell.sourceQuote) ? cell.sourceQuote : undefined;
  const missingQuote = cell.unverifiedModelAnswer || (cell.fillMethod === 'local-model' && !quote);
  // A matrix can cite a reader's notes, a box or OCR. Preserve the recorded origin without
  // presenting every saved passage as a verified quotation from the published article.
  const origin = sourceKind ? `Saved matrix text · ${sourceKind}` : 'Saved matrix text';
  const linked = (text: string, label: string) => {
    const source = paperSource(doc, text, label, page);
    // Old matrix rows without a file key refer to the pre-swap original.
    if (source.page && cell.sourcePdfId) source.pdfId = cell.sourcePdfId;
    else delete source.pdfId;
    return source;
  };
  return {
    columnId, label,
    source: linked(cell.value, kind),
    unsupported: missingQuote && cell.verified !== true,
    quote: quote && !missingQuote ? linked(quote, origin) : undefined,
    sourceKind,
  };
}
