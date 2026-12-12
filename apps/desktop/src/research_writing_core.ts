// Project writing uses the same word counter as Writer and Submission Desk. Source identity
// is always checked across the active library, including papers outside the current project.
import type { DocRecord } from './bridge';
import { readerProvenanceUrl } from './reader_clip_events';
import { countWords } from './submission_desk_core';

export interface WritingEvidence {
  id: string;
  docId: string;
  title?: string;
  checked?: boolean;
  text: string;
  kind: string;
  page?: number;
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

export interface WritingCatalog {
  byId: Map<string, DocRecord>;
  byKey: Map<string, DocRecord | null>;
}

export function writingCatalog(docs: DocRecord[]): WritingCatalog {
  const byId = new Map<string, DocRecord>();
  const byKey = new Map<string, DocRecord | null>();
  for (const doc of docs) {
    byId.set(doc.id, doc);
    const key = doc.citekey?.toLowerCase();
    if (!key) continue;
    const previous = byKey.get(key);
    byKey.set(key, previous === undefined || previous?.id === doc.id ? doc : null);
  }
  return { byId, byKey };
}

// Match the complete key grammar in Writer's [@key] clusters. Do not truncate a key to a
// supported prefix, which could silently point at a different paper.
const WRITER_KEY = /^[A-Za-z0-9_:-]+$/;

export function citationProblem(doc: DocRecord | undefined, catalog: WritingCatalog): string | null {
  if (!doc) return 'Source unavailable in this library';
  if (!doc.citekey?.trim()) return 'Missing citation key';
  if (!WRITER_KEY.test(doc.citekey)) return 'Key format unsupported in Writer';
  if (catalog.byKey.get(doc.citekey.toLowerCase())?.id !== doc.id) return 'Ambiguous citation key';
  return null;
}

export function writingCitation(doc: DocRecord | undefined, catalog: WritingCatalog, page?: number): string {
  if (!doc || citationProblem(doc, catalog)) return '';
  const locator = page && Number.isSafeInteger(page) && page > 0 ? ` (p. ${page})` : '';
  return `[@${doc.citekey}]${locator}`;
}

export interface WritingBlock {
  kind: 'heading' | 'paragraph' | 'item' | 'quote' | 'code';
  text: string;
  start: number;
  end: number;
}

/** Keep original textarea offsets even with repeated text, multiline paragraphs and CRLF. */
export function writingBlocks(markdown: string): WritingBlock[] {
  const blocks: WritingBlock[] = [];
  let pending: WritingBlock | undefined;
  let fence = '';
  const flush = () => {
    if (!pending) return;
    pending.text = markdown.slice(pending.start, pending.end);
    blocks.push(pending);
    pending = undefined;
  };
  for (const match of markdown.matchAll(/[^\n]+/g)) {
    const line = match[0].replace(/\r$/, '');
    const offset = match.index!;
    const end = offset + line.length;
    const trimmed = line.trim();
    if (fence) {
      if (trimmed.startsWith(fence) && !trimmed.slice(fence.length).replaceAll(fence[0], '')) {
        flush();
        fence = '';
      } else if (pending) pending.end = end;
      else pending = { kind: 'code', text: '', start: offset, end };
      continue;
    }
    if (pending && markdown.indexOf('\n', pending.end) < offset - 1) flush();
    const startFence = trimmed.match(/^(`{3,}|~{3,})/);
    if (startFence) {
      flush();
      fence = startFence[0];
      continue;
    }
    if (!trimmed) {
      flush();
      continue;
    }
    const heading = trimmed.match(/^#{1,6}[ \t]+(.+)$/);
    if (heading) {
      flush();
      const start = offset + line.length - line.trimStart().length + trimmed.length - heading[1].length;
      blocks.push({ kind: 'heading', text: heading[1], start, end });
      continue;
    }
    const marker = line.match(/^\s*(?:[-+*]|\d+[.)])\s+/);
    const quote = line.match(/^\s*>[ \t]?/);
    if (marker || Boolean(quote) !== (pending?.kind === 'quote')) flush();
    if (!pending) {
      const start = offset + (marker?.[0].length ?? quote?.[0].length ?? line.length - line.trimStart().length);
      pending = { kind: marker ? 'item' : quote ? 'quote' : 'paragraph', text: '', start, end };
    } else {
      pending.end = end;
    }
  }
  flush();
  return blocks;
}

export type CitationIssue = 'Unknown key' | 'Ambiguous key' | 'Unsupported key';
export interface DraftCitation {
  key: string;
  start: number;
  end: number;
  issue?: CitationIssue;
  doc?: DocRecord;
}

function draftCitations(block: WritingBlock, catalog: WritingCatalog): DraftCitation[] {
  // Never interpret sample code or addresses as citations. A mask leaves offsets intact.
  const scan = block.text.replace(/`[^`\n]*`|\]\([^)\n]*\)/g, (s) => ' '.repeat(s.length));
  const citations: DraftCitation[] = [];
  for (const m of scan.matchAll(/(?:^|[\s[;(,]|(?:\[|; )-)@([^\s[\](),;!?`"“”]+)/gu)) {
    const bracketed = m[0].startsWith('[') && scan[m.index! + m[0].length] === ']';
    const key = bracketed ? m[1] : m[1].replace(/[.:]+$/, '');
    if (!key) continue;
    const start = block.start + m.index! + m[0].indexOf('@');
    const end = start + key.length + 1;
    const doc = catalog.byKey.get(key.toLowerCase());
    if (!WRITER_KEY.test(key)) citations.push({ key, start, end, issue: 'Unsupported key' });
    else if (!doc) citations.push({ key, start, end, issue: doc === null ? 'Ambiguous key' : 'Unknown key' });
    else citations.push({ key, start, end, doc });
  }
  return citations;
}

const sentenceBreaks = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : null;

function openingSentence(text: string): string {
  const sample = text.replace(/\s+/g, ' ').trim();
  // A locator or scholarly abbreviation often fools the sentence segmenter. Mask its dot
  // without moving the boundary, then display the original wording.
  const masked = sample.replace(/\b(?:pp?|fig|eq|vol|et al|e\.g|i\.e|vs)\.(?=\s+\S)/gi,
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

export function analyzeDraft(markdown: string, catalog: WritingCatalog) {
  const paragraphs: DraftParagraph[] = [];
  const citedIds = new Set<string>();
  const mentions = new Map<string, DraftCitation[]>();
  const issues: DraftCitation[] = [];
  let heading = '';
  for (const block of writingBlocks(markdown)) {
    if (block.kind === 'code') continue;
    const citations = draftCitations(block, catalog);
    const sources = new Set<string>();
    const problems: DraftCitation[] = [];
    for (const citation of citations) {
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

/** Citation links are added only for an explicit, uniquely resolved [@key] (p. N) pair.
 * The editable draft, downloaded Markdown, and Writer use the original citation text. */
export function markdownForNotes(markdown: string, catalog: WritingCatalog): string {
  const edits: { start: number; end: number; replacement: string }[] = [];
  for (const block of writingBlocks(markdown)) {
    if (block.kind === 'code') continue;
    for (const cite of draftCitations(block, catalog)) {
      if (!cite.doc || markdown[cite.start - 1] !== '[') continue;
      const locator = markdown.slice(cite.end, cite.end + 30).match(/^\] \(p\. ([1-9]\d*)\)/);
      if (!locator || !Number.isSafeInteger(Number(locator[1]))) continue;
      const page = Number(locator[1]);
      const url = readerProvenanceUrl(cite.doc.id, page).replaceAll('(', '%28').replaceAll(')', '%29');
      edits.push({ start: cite.end + 2, end: cite.end + locator[0].length, replacement: `[p. ${page}](${url})` });
    }
  }
  let output = '';
  let cursor = 0;
  for (const edit of edits) {
    output += markdown.slice(cursor, edit.start) + edit.replacement;
    cursor = edit.end;
  }
  return output + markdown.slice(cursor);
}

export function isSourceExcerpt(kind: string): boolean {
  return kind === 'Highlight' || kind === 'Abstract' || kind === 'Direct quote';
}

// A passage copied from a PDF or imported note is content, never raw Markdown instructions.
function singleLine(value: string): string {
  return value.trim().replace(/[\r\n]+/g, ' ').replace(/[\\`*_[\]<>]|(?<![\p{L}\p{N}])@/gu, '\\$&');
}

export function evidenceMarkdown(item: WritingEvidence, catalog: WritingCatalog): string {
  const doc = catalog.byId.get(item.docId);
  const cite = writingCitation(doc, catalog, item.page);
  const title = singleLine(doc?.title || item.title || '');
  const page = item.page && Number.isSafeInteger(item.page) && item.page > 0 ? `p. ${item.page}` : '';
  const citation = cite || `(${['Check source', title, page].filter(Boolean).join(' · ')})`;
  const text = singleLine(item.text);
  const source = isSourceExcerpt(item.kind) ? `“${text}”` : `${singleLine(item.kind) || 'Note'} · ${text}`;
  return `${source} ${citation}`;
}

export function argumentPlan(question: string, evidence: WritingEvidence[], catalog: WritingCatalog): string {
  if (!evidence.length) return '';
  const groups = new Map<string, WritingEvidence[]>();
  for (const item of evidence) {
    const claim = item.claim.trim();
    if (!groups.has(claim)) groups.set(claim, []);
    groups.get(claim)!.push(item);
  }
  const sections: string[] = [];
  if (question.trim()) sections.push(`## Research question\n\n${singleLine(question)}`);
  for (const [claim, items] of groups) {
    const lines = items.map((item) => {
      const explanation = item.interpretation.trim();
      const note = explanation ? `\n  - My interpretation · ${singleLine(explanation)}` : '';
      return `- ${STANCE_LABELS[item.stance]} · ${evidenceMarkdown(item, catalog)}${note}`;
    });
    const prompt = !claim ? 'What claim could these sources help you test?'
      : items.some((item) => item.stance === 'challenges')
        ? 'How does the counterevidence narrow this claim?'
        : 'What evidence would change your interpretation?';
    sections.push(`## ${singleLine(claim) || 'Unassigned evidence'}\n\n${lines.join('\n')}\n\n*${prompt}*`);
  }
  return sections.join('\n\n');
}

/** A jump can select just @key in a cluster. Keep a new source outside the closing
 * bracket and any generated page locator so the old source stays intact. */
export function sourceInsertionPoint(draft: string, at: number): number {
  if (!at) return at;
  const open = draft.lastIndexOf('[', at - 1);
  if (open < 0 || !/^-?@/.test(draft.slice(open + 1, open + 3))) return at;
  const close = draft.indexOf(']', open);
  if (close < 0 || close + 32 < at || /[\r\n\[]/.test(draft.slice(open + 1, close))) return at;
  const locator = draft.slice(close + 1, close + 32).match(/^ \(p\. [1-9]\d*\)/);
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
