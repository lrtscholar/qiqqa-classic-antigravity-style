// Project writing uses the same word counter as Writer and Submission Desk. Source identity
// is always checked across the active library, including papers outside the current project.
import { isChapterSource } from './source_metadata';
import { locatorIssue, pdfSourceAvailable } from './pdf_file_details';
import type { DocRecord } from './bridge';
import { bindingIndex, citationScope, matchesBinding } from './writing_bindings';
import { noteSourceUrl } from './reader_clip_events';
import { attribution } from './literature_source';
import { countWords } from './submission_desk_core';
import { WRITER_KEY, citationLocator, writingCitations, writingLines } from './writing_citations';
import { moveBindings, type CitationBinding, moveCaptures, overlaps, portableMarkdown, verifiedCaptures, type TextRange } from './writing_ranges';

export interface WritingEvidence {
  id: string;
  docId: string;
  title?: string;
  checked?: boolean;
  text: string;
  kind: string;
  page?: number;
  pdfId?: string;
  pdfPageCount?: number;
  epubChapterCount?: number;
  locator?: 'page' | 'chapter';
  interpretation: string;
  stance: 'supports' | 'challenges' | 'context' | 'method';
  claim: string;
}

export const STANCE_LABELS = {
  supports: 'Supports',
  challenges: 'Challenges',
  context: 'Context',
  method: 'Method',
};

export type WritingCatalog = ReturnType<typeof citationScope>;

export function writingCatalog(docs: DocRecord[], libraryId = ''): WritingCatalog {
  return citationScope(docs, libraryId);
}

export function citationProblem(doc: DocRecord | undefined, catalog: WritingCatalog): string | null {
  if (!doc) return 'Source unavailable in this library';
  if (!doc.citekey?.trim()) return 'Missing citation key';
  if (!WRITER_KEY.test(doc.citekey)) return 'Key format unsupported in Writer';
  if (catalog.resolve(doc.citekey)?.id !== doc.id) return 'Ambiguous citation key';
  return null;
}

export function writingLocation(doc: DocRecord | undefined, page?: number, saved?: 'page' | 'chapter'): string {
  if (!page || !Number.isSafeInteger(page) || page < 1) return '';
  const chapter = doc ? isChapterSource(doc) : saved === 'chapter';
  return `${chapter ? 'ch.' : 'p.'} ${page}`;
}

/** Earlier drafts used p. for both formats. Show their EPUB location as a chapter while
 * preserving the draft. Never interpret a manuscript's chapter reference as a PDF page. */
export function writingLocator(source: string, doc: DocRecord) {
  const inside = source.startsWith(',');
  const match = citationLocator(inside ? source : ']' + source);
  if (!match || (match.chapter && !isChapterSource(doc))) return null;
  const { page, last } = match;
  const label = page === last ? writingLocation(doc, page)
    : `${isChapterSource(doc) ? 'chs.' : 'pp.'} ${page}–${last}`;
  return { page, label, inside, length: match.length - (inside ? 0 : 1) };
}

export function writingCitation(doc: DocRecord | undefined, catalog: WritingCatalog, page?: number): string {
  if (!doc || citationProblem(doc, catalog)) return '';
  const label = writingLocation(doc, page);
  return `[@${doc.citekey}]${label ? ` (${label})` : ''}`;
}

export interface WritingBlock {
  kind: 'heading' | 'paragraph' | 'item' | 'quote' | 'code';
  text: string;
  start: number;
  end: number;
}

/** Keep original textarea offsets even with repeated text, multiline paragraphs and CRLF. */
export function writingBlocks(markdown: string, captured?: TextRange[]): WritingBlock[] {
  const blocks: WritingBlock[] = [];
  let pending: WritingBlock | undefined;
  const flush = () => {
    if (!pending) return;
    pending.text = markdown.slice(pending.start, pending.end);
    blocks.push(pending);
    pending = undefined;
  };
  for (const { raw: line, syntax, start: offset, code } of writingLines(markdown, captured)) {
    const end = offset + line.length;
    const trimmed = syntax.trim();
    if (code === 'content') {
      if (pending?.kind !== 'code') flush();
      if (pending) pending.end = end;
      else pending = { kind: 'code', text: '', start: offset, end };
      continue;
    }
    if (pending?.kind === 'code') flush();
    if (code === 'fence' || !trimmed) {
      flush();
      continue;
    }
    const heading = trimmed.match(/^#{1,6}[ \t]+(.+)$/);
    if (heading) {
      flush();
      const start = offset + line.length - syntax.trimStart().length + trimmed.length - heading[1].length;
      blocks.push({ kind: 'heading', text: markdown.slice(start, start + heading[1].length), start, end });
      continue;
    }
    const marker = syntax.match(/^\s*(?:[-+*]|\d+[.)])\s+/);
    const quote = syntax.match(/^\s*>[ \t]?/);
    if (marker || Boolean(quote) !== (pending?.kind === 'quote')) flush();
    if (!pending) {
      const start = offset + (marker?.[0].length ?? quote?.[0].length ?? line.length - syntax.trimStart().length);
      pending = { kind: marker ? 'item' : quote ? 'quote' : 'paragraph', text: '', start, end };
    } else {
      pending.end = end;
    }
  }
  flush();
  return blocks;
}

export type CitationIssue = 'Unknown key' | 'Ambiguous key' | 'Unsupported key' | 'Source changed';
export interface DraftCitation {
  key: string;
  start: number;
  end: number;
  issue?: CitationIssue;
  doc?: DocRecord;
}

function draftCitations(markdown: string, catalog: WritingCatalog, captured?: TextRange[], bindings?: CitationBinding[]): DraftCitation[] {
  const byStart = bindingIndex(bindings);
  const citations: DraftCitation[] = [];
  for (const { key, start, end, supported } of writingCitations(markdown, captured)) {
    const doc = catalog.resolve(key);
    if (!supported) citations.push({ key, start, end, issue: 'Unsupported key' });
    else if (!doc) citations.push({ key, start, end, issue: doc === null ? 'Ambiguous key' : 'Unknown key' });
    else if (byStart.has(start) && !matchesBinding(byStart.get(start)!, key, doc, catalog.libraryId)) {
      citations.push({ key, start, end, issue: 'Source changed' });
    } else citations.push({ key, start, end, doc });
  }
  return citations;
}

const sentenceBreaks = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : null;

function openingSentence(text: string): string {
  const sample = text.replace(/\s+/g, ' ').trim();
  // A locator or scholarly abbreviation often fools the sentence segmenter. Mask its dot
  // without moving the boundary, then display the original wording.
  const masked = sample.replace(/\b(?:pp?|ch|fig|eq|vol|et al|e\.g|i\.e|vs)\.(?=\s+\S)/gi,
    (abbreviation) => abbreviation.replaceAll('.', '_'));
  const end = sentenceBreaks?.segment(masked).containing(0)?.segment.length;
  const start = sample.slice(0, end).trim();
  return start.length > 180 ? `${start.slice(0, 179)}…` : start;
}

export interface DraftParagraph {
  start: number;
  end: number;
  lead: string;
  words: number;
  heading: string;
  sources: number;
  issues: DraftCitation[];
}

export function analyzeDraft(markdown: string, catalog: WritingCatalog, captured?: TextRange[], bindings?: CitationBinding[]) {
  const paragraphs: DraftParagraph[] = [];
  const citedIds = new Set<string>();
  const mentions = new Map<string, DraftCitation[]>();
  const issues: DraftCitation[] = [];
  const citations = draftCitations(markdown, catalog, captured, bindings);
  let next = 0;
  let heading = '';
  for (const block of writingBlocks(markdown, captured)) {
    if (block.kind === 'code') continue;
    const sources = new Set<string>();
    const problems: DraftCitation[] = [];
    while (next < citations.length && citations[next].start < block.end) {
      const citation = citations[next++];
      if (citation.doc) {
        sources.add(citation.doc.id);
        citedIds.add(citation.doc.id);
        const locations = mentions.get(citation.doc.id) ?? [];
        locations.push(citation);
        mentions.set(citation.doc.id, locations);
      } else {
        problems.push(citation);
        issues.push(citation);
      }
    }
    if (block.kind === 'heading') {
      heading = block.text;
      continue;
    }
    paragraphs.push({
      start: block.start, end: block.end, lead: openingSentence(block.text),
      words: countWords(block.text), heading, sources: sources.size, issues: problems,
    });
  }
  return { words: countWords(markdown), paragraphs, citedIds, issues, mentions };
}

/** Citation links are added only for an explicit, uniquely resolved key and page or chapter.
 * The editable draft, downloaded Markdown, and Writer use the original citation text. */
export function markdownForNotes(markdown: string, catalog: WritingCatalog, libraryId?: string, captured?: TextRange[]): string {
  return draftForNotes(markdown, catalog, libraryId, captured).text;
}

export function draftForNotes(markdown: string, catalog: WritingCatalog, libraryId?: string, captured?: TextRange[], bindings?: CitationBinding[]) {
  const byStart = bindingIndex(bindings);
  const edits: { start: number; end: number; replacement: string }[] = [];
  const ranges = verifiedCaptures(markdown, captured);
  for (const cite of draftCitations(markdown, catalog, ranges, bindings)) {
    if (!cite.doc || markdown[cite.start - 1] !== '[') continue;
    const close = markdown[cite.end] === ']';
    if (close && libraryId && markdown[cite.start - 2] === '[' && markdown[cite.end + 1] === ']' &&
        !overlaps(ranges, cite.start - 2, cite.end + 2)) {
      edits.push({ start: cite.start - 2, end: cite.end + 2, replacement: attribution(cite.doc.id, libraryId, cite.key) });
      continue;
    }
    const at = cite.end + Number(close);
    const locator = writingLocator(markdown.slice(at, at + 48), cite.doc);
    if (!locator || locator.inside === close || overlaps(ranges, cite.start - 1, at + locator.length)) continue;
    const binding = byStart.get(cite.start);
    const pdfId = binding?.page === locator.page ? binding.pdfId : undefined;
    // A tagged link remains safe even when its PDF is no longer primary.
    // Untagged legacy pages are safe only on the original file.
    if (!pdfId && !pdfSourceAvailable(cite.doc, locator)) continue;
    const url = noteSourceUrl(cite.doc.id, locator.page, libraryId, pdfId);
    edits.push({ start: cite.end, end: at + locator.length, replacement: `] [${locator.label}](${url})` });
  }
  let output = '';
  let cursor = 0;
  for (const edit of edits) {
    output += markdown.slice(cursor, edit.start) + edit.replacement;
    cursor = edit.end;
  }
  const text = output + markdown.slice(cursor);
  return { text, captures: moveCaptures(markdown, text, ranges, edits), bindings: moveBindings(markdown, text, bindings, edits) };
}

export function isSourceExcerpt(kind: string): boolean {
  return kind === 'Highlight' || kind === 'Abstract' || kind === 'Direct quote';
}

// Compose each span at its emission offset. A copied passage may repeat the
// same marker as its genuine attribution or contain unbalanced quotes, braces,
// and TeX commands. Only the label emitted by writingCitation is a live key.
export interface WritingFragment {
  text: string;
  captured: TextRange[];
}

function singleLine(value: string) {
  return value.trim().replace(/[\r\n]+/g, ' ');
}

function appendLiteral(draft: WritingFragment, text: string) {
  if (text) draft.captured.push({ start: draft.text.length, text });
  draft.text += text;
}

function appendEvidence(draft: WritingFragment, item: WritingEvidence, catalog: WritingCatalog) {
  const doc = catalog.byId.get(item.docId);
  const unavailable = doc && !pdfSourceAvailable(doc, item);
  const cite = unavailable ? '' : writingCitation(doc, catalog, item.page);
  const text = singleLine(item.text);
  const source = isSourceExcerpt(item.kind) ? `“${text}”` : `${singleLine(item.kind) || 'Note'} · ${text}`;
  if (cite) {
    appendLiteral(draft, source);
    draft.text += ' ' + cite;
  } else {
    const title = singleLine(doc?.title || item.title || '');
    const page = writingLocation(doc, item.page, item.locator);
    const problem = doc && unavailable ? locatorIssue(doc, item)?.label ?? 'Original PDF unavailable' : 'Check source';
    appendLiteral(draft, `${source} (${[problem, title, page].filter(Boolean).join(' · ')})`);
  }
}

export function evidenceFragment(item: WritingEvidence, catalog: WritingCatalog): WritingFragment {
  const draft: WritingFragment = { text: '', captured: [] };
  appendEvidence(draft, item, catalog);
  return draft;
}

export function argumentFragment(question: string, evidence: WritingEvidence[], catalog: WritingCatalog): WritingFragment {
  const draft: WritingFragment = { text: '', captured: [] };
  if (!evidence.length) return draft;
  const groups = new Map<string, WritingEvidence[]>();
  for (const item of evidence) {
    const claim = item.claim.trim();
    if (!groups.has(claim)) groups.set(claim, []);
    groups.get(claim)!.push(item);
  }
  if (question.trim()) {
    draft.text = '## Research question\n\n';
    appendLiteral(draft, singleLine(question));
  }
  for (const [claim, items] of groups) {
    draft.text += draft.text ? '\n\n## ' : '## ';
    appendLiteral(draft, singleLine(claim) || 'Unassigned evidence');
    draft.text += '\n';
    for (const item of items) {
      draft.text += `\n- ${STANCE_LABELS[item.stance]} · `;
      appendEvidence(draft, item, catalog);
      if (item.interpretation.trim()) {
        draft.text += '\n  - My interpretation · ';
        appendLiteral(draft, singleLine(item.interpretation));
      }
    }
    const prompt = !claim ? 'What claim could these sources help you test?'
      : items.some((item) => item.stance === 'challenges')
        ? 'How does the counterevidence narrow this claim?'
        : 'What evidence would change your interpretation?';
    draft.text += `\n\n*${prompt}*`;
  }
  return draft;
}

// Standalone Markdown has no sidecar for literal spans.
export function evidenceMarkdown(item: WritingEvidence, catalog: WritingCatalog): string {
  const draft = evidenceFragment(item, catalog);
  return portableMarkdown(draft.text, draft.captured);
}

export function argumentPlan(question: string, evidence: WritingEvidence[], catalog: WritingCatalog): string {
  const draft = argumentFragment(question, evidence, catalog);
  return portableMarkdown(draft.text, draft.captured);
}

/** A jump can select just @key in a cluster. Keep a new source outside the closing
 * bracket and any generated page locator so the old source stays intact. */
export function sourceInsertionPoint(draft: string, at: number): number {
  if (!at) return at;
  const open = draft.lastIndexOf('[', at - 1);
  if (open < 0 || !/^-?@/.test(draft.slice(open + 1, open + 3))) return at;
  const close = draft.indexOf(']', open);
  if (close < 0 || close + 32 < at || /[\r\n\[]/.test(draft.slice(open + 1, close))) return at;
  const locator = draft.slice(close + 1, close + 32).match(/^ \((?:p|ch)\. [1-9]\d*\)/);
  return Math.max(at, close + 1 + (locator?.[0].length ?? 0));
}

/** A correction is explicit, scoped to one unresolved @key and requires a unique
 * destination in this library. Surrounding punctuation, locators and clusters stay put. */
export function keyCorrection(
  draft: string, issue: DraftCitation, doc: DocRecord | undefined, catalog: WritingCatalog,
): string {
  if (!issue.issue || !doc || citationProblem(doc, catalog)) return '';
  if (draft.slice(issue.start, issue.end) !== `@${issue.key}`) return '';
  return `@${doc.citekey}`;
}

/** Insert after any selected text. A source or scaffold must never replace the selection. */
export function insertionText(draft: string, at: number, text: string, block = false): string {
  const before = draft.slice(0, at);
  const after = draft.slice(at);
  if (block) {
    const left = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const right = !after || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    return left + text + right;
  }
  const lead = before && !/[\s[(“]$/.test(before) ? ' ' : '';
  const trail = after && !/^[\s.,;:!?)\]”]/.test(after) ? ' ' : '';
  return lead + text + trail;
}
