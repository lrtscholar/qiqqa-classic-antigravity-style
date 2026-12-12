// Academic Writer ↔ Word: builds a real Office Open XML .docx (styles, comments, tracked
// changes) from the manuscript, and reads paragraphs and headings back from a .docx file.
import type { DocRecord } from './bridge';
import type { CitationStyleId, TrackedChangeItem, WriterState } from './office_types';
import {
  formatBibliographyEntryHtml,
  formatInlineCitationCluster,
  writerReferenceOrder,
} from './office_writer_core';
import { checkedWriter, citationScope } from './writing_bindings';
import { packageWordDocument } from './word_package';
import { visibleWordParagraph, wordParagraphs } from './word_xml';
import { html, type SafeHtml } from './html_util';
import { readZip, xmlText, xmlUnescape } from './ooxml_zip';
import { locatedLabel, writingCitationGroups, writingInlineParts, writingProtection } from './writing_citations';
import { changeRange, commentRange } from './writing_changes';
import { overlaps, verifiedCaptures, type TextRange } from './writing_ranges';

interface Seg {
  text: string;
  bold?: boolean;
  italic?: boolean;
  sup?: boolean;
  math?: boolean;
}

/** Strips markup that the HTML citation formatters add, keeping plain text. */
function htmlToPlain(h: string): string {
  return xmlUnescape(
    h
      .replace(/<[^>]+>/g, '')
      .replace(/&ldquo;/g, '“')
      .replace(/&rdquo;/g, '”')
      .replace(/&lsquo;/g, '‘')
      .replace(/&rsquo;/g, '’')
      .replace(/&nbsp;/g, ' ')
  );
}

/** Citations and bibliography already rendered with an installed CSL style (desktop). */
export interface DocxCslOutput {
  /** Rendered text per cluster, keyed by the cluster's citekeys joined with ";". */
  citations: Map<string, string>;
  /** Bibliography entries as plain text, in the style's order. */
  entries: string[];
}

/** Every citation cluster in a writer text, as citekey lists (same syntax as inlineSegments). */
export function citationClustersOf(text: string, captured?: TextRange[]): string[][] {
  return writingCitationGroups(text, captured).flatMap((part) => part.citations?.every((c) => c.supported)
    ? [part.citations.map((c) => c.key)] : []);
}

function citationSeg(keys: string[], style: CitationStyleId, docs: DocRecord[], order: Map<string, number>, csl?: DocxCslOutput): Seg {
  const pre = csl?.citations.get(keys.join(';'));
  if (pre) return { text: pre };
  const raw = formatInlineCitationCluster(keys, style, docs, order);
  return { text: htmlToPlain(raw), sup: raw.startsWith('<sup>') };
}

/** Turns one markdown line into formatted runs: **bold**, *italic*, $math$ and [@citations]. */
export function inlineSegments(line: string, style: CitationStyleId, docs: DocRecord[], order: Map<string, number>,
  csl?: DocxCslOutput, start?: number, captured?: TextRange[], quotes?: TextRange[]): Seg[] {
  return writingInlineParts(line, start, captured, quotes).map((piece) => {
    const seg: Seg = piece.citations?.every((c) => c.supported)
      ? citationSeg(piece.citations.map((c) => c.key), style, docs, order, csl)
      : { text: piece.text };
    if (piece.citations) seg.text = locatedLabel(seg.text, piece.locator);
    if (piece.kind === 'math') { seg.math = true; seg.italic = true; }
    if (piece.bold) seg.bold = true;
    if (piece.italic) seg.italic = true;
    return seg;
  });
}

const headingKinds = ['Heading1', 'Heading2', 'Heading3', 'Heading4', 'Heading5', 'Heading6', 'Heading7', 'Heading8', 'Heading9'] as const;
type ParaKind = 'Title' | 'Subtitle' | typeof headingKinds[number] | 'Quote' | 'Equation' | 'FolioListBullet' | 'Bibliography' | 'Normal';

interface Para {
  kind: ParaKind;
  segs: Seg[];
}

// XML is built with the escaping html`` template: every interpolated value is escaped
// (XML and HTML share the same five entities) unless it is itself built with html``.
interface Mark {
  pos: number;
  /** Order at the same position: ends before starts, deletions in between. */
  rank: number;
  xml: SafeHtml;
}

function runProps(s: Seg): SafeHtml {
  if (!s.math && !s.bold && !s.italic && !s.sup) return html``;
  return html`<w:rPr>${s.math && html`<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>`}${s.bold && html`<w:b/>`}${s.italic && html`<w:i/>`}${s.sup && html`<w:vertAlign w:val="superscript"/>`}</w:rPr>`;
}

function textRun(s: Seg, tag: 't' | 'delText' = 't'): SafeHtml {
  const t = xmlText(s.text);
  return tag === 't'
    ? html`<w:r>${runProps(s)}<w:t xml:space="preserve">${t}</w:t></w:r>`
    : html`<w:r>${runProps(s)}<w:delText xml:space="preserve">${t}</w:delText></w:r>`;
}

/** Revision attributes (w:id, w:author, w:date) for <w:ins> and <w:del>. */
interface Rev {
  id: number;
  author: string;
  date: string;
}

/**
 * Writes one paragraph, splitting runs where comments and tracked changes start and end.
 * `insRanges` wrap existing text in <w:ins>; `delRanges` wrap existing text in <w:del>.
 */
function paraXml(p: Para, marks: Mark[], insRanges: [number, number, Rev][], delRanges: [number, number, Rev][]): SafeHtml {
  const cuts = new Set<number>();
  for (const mk of marks) cuts.add(mk.pos);
  for (const [a, b] of [...insRanges, ...delRanges]) {
    cuts.add(a);
    cuts.add(b);
  }
  // Split segments at every cut point.
  const pieces: { seg: Seg; start: number }[] = [];
  let pos = 0;
  for (const s of p.segs) {
    let local = 0;
    const inner = [...cuts].filter((c) => c > pos && c < pos + s.text.length).sort((a, b) => a - b);
    for (const c of inner) {
      pieces.push({ seg: { ...s, text: s.text.slice(local, c - pos) }, start: pos + local });
      local = c - pos;
    }
    pieces.push({ seg: { ...s, text: s.text.slice(local) }, start: pos + local });
    pos += s.text.length;
  }
  const total = pos;
  const sortedMarks = [...marks].sort((a, b) => a.pos - b.pos || a.rank - b.rank);
  let mi = 0;
  const body: SafeHtml[] = [];
  const flushMarks = (upTo: number) => {
    while (mi < sortedMarks.length && sortedMarks[mi].pos <= upTo) body.push(sortedMarks[mi++].xml);
  };
  for (const pc of pieces) {
    flushMarks(pc.start);
    const ins = insRanges.find(([a, b]) => pc.start >= a && pc.start < b);
    const del = delRanges.find(([a, b]) => pc.start >= a && pc.start < b);
    if (ins) body.push(html`<w:ins w:id="${ins[2].id}" w:author="${xmlText(ins[2].author)}" w:date="${ins[2].date}">${textRun(pc.seg)}</w:ins>`);
    else if (del) body.push(html`<w:del w:id="${del[2].id}" w:author="${xmlText(del[2].author)}" w:date="${del[2].date}">${textRun(pc.seg, 'delText')}</w:del>`);
    else body.push(textRun(pc.seg));
  }
  flushMarks(total);
  while (mi < sortedMarks.length) body.push(sortedMarks[mi++].xml);
  return html`<w:p>${p.kind !== 'Normal' && html`<w:pPr><w:pStyle w:val="${p.kind}"/></w:pPr>`}${body}</w:p>`;
}

function plain(segs: Seg[]): string {
  return segs.map((s) => s.text).join('');
}

function isoDate(createdAt: string): string {
  const d = new Date(createdAt.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '2026-01-01T00:00:00Z' : d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export interface DocxBuildResult {
  bytes: Uint8Array;
  comments: number;
  insertions: number;
  deletions: number;
  /** Comments and tracked changes whose anchor text is no longer in the manuscript. */
  unplaced: number;
}

// Package the Library's formatted references directly. An open manuscript
// and its revision history must never be part of this download.
export function buildReferenceDocx(entries: string[], sample: boolean): Uint8Array {
  const title = sample ? 'Sample library' : 'Research library';
  const paragraph = (kind: ParaKind, text: string) => paraXml({ kind, segs: [{ text }] }, [], [], []);
  return packageWordDocument([
    paragraph('Title', title), paragraph('Heading1', 'References'),
    ...entries.map((entry) => paragraph('Bibliography', entry)),
  ], title, '', []);
}

/** Builds a Word .docx of the manuscript with its open comments and pending tracked changes. */
export function buildWriterDocx(w: WriterState, docs: DocRecord[], sampleNote = '', csl?: DocxCslOutput): DocxBuildResult {
  w = checkedWriter(w, docs).writer;
  const { opaque: captures, literals: quotes, lines } = writingProtection(w.bodyMarkdown, w.captured);
  const { opaque: abstract, literals: abstractQuotes, lines: abstractLines } = writingProtection(w.abstractText, w.abstractCaptured);
  const { entries, order } = writerReferenceOrder(w.bodyMarkdown, docs, w.abstractText, captures, abstract);
  const style = w.citationStyle;
  const seg = (line: string, start?: number) => inlineSegments(line, style, docs, order, csl, start,
    start === undefined ? undefined : captures, start === undefined ? undefined : quotes);

  const paras: Para[] = [];
  if (sampleNote) paras.push({ kind: 'Normal', segs: [{ text: sampleNote, bold: true }] });
  paras.push({ kind: 'Title', segs: [{ text: w.title }] });
  if (w.subtitle.trim()) paras.push({ kind: 'Subtitle', segs: [{ text: w.subtitle }] });
  if (w.authors.trim()) paras.push({ kind: 'Normal', segs: [{ text: w.authors, bold: true }] });
  if (w.affiliation.trim()) paras.push({ kind: 'Normal', segs: [{ text: w.affiliation, italic: true }] });
  if (w.abstractText.trim()) {
    paras.push({ kind: 'Heading1', segs: [{ text: 'Abstract' }] });
    for (const { raw, code, start } of abstractLines) {
      if (code !== 'fence' && raw.trim()) paras.push({ kind: 'Normal',
        segs: code ? [{ text: raw }] : inlineSegments(raw, style, docs, order, csl, start, abstract, abstractQuotes) });
    }
  }
  if (w.keywords.trim()) paras.push({ kind: 'Normal', segs: [{ text: 'Keywords: ', bold: true }, { text: w.keywords, italic: true }] });
  const sources: { pi: number; markerStart?: number; start: number; raw: string; bullet: boolean; code?: boolean }[] = [];
  for (const { raw, syntax, code, start } of lines) {
    if (code === 'fence') continue;
    if (code === 'content') {
      sources.push({ pi: paras.length, start, raw, bullet: false, code: true });
      paras.push({ kind: 'Normal', segs: [{ text: raw }] });
      continue;
    }
    const marker = syntax.trim();
    if (!marker) continue;
    const leading = syntax.indexOf(marker);
    const t = raw.slice(leading, leading + marker.length);
    const prefix = /^(?:#{1,9}|>|[-*]) /.exec(marker)?.[0] ?? '';
    const at = start + leading + prefix.length;
    sources.push({ pi: paras.length, start: at, markerStart: start + leading,
      raw: t.slice(prefix.length), bullet: /^[-*] /.test(marker) });
    if (marker === t && t.startsWith('$$') && t.endsWith('$$') && t.length > 4) paras.push({ kind: 'Equation', segs: [{ text: t.slice(2, -2).trim(), math: true, italic: true }] });
    else if (prefix.startsWith('#')) paras.push({ kind: headingKinds[prefix.length - 2], segs: seg(t.slice(prefix.length), at) });
    else if (prefix === '> ') paras.push({ kind: 'Quote', segs: seg(t.slice(2), at) });
    else if (prefix) paras.push({ kind: 'FolioListBullet', segs: [{ text: '•\t' }, ...seg(t.slice(2), at)] });
    else paras.push({ kind: 'Normal', segs: seg(t, at) });
  }
  if (style === 'apa7' || style === 'amj' || style === 'chicago' || style === 'harvard') entries.sort((a, b) => a.authors.localeCompare(b.authors));
  if (csl && csl.entries.length) {
    paras.push({ kind: 'Heading1', segs: [{ text: 'References' }] });
    for (const text of csl.entries) paras.push({ kind: 'Bibliography', segs: [{ text }] });
  } else if (entries.length > 0) {
    paras.push({ kind: 'Heading1', segs: [{ text: 'References' }] });
    entries.forEach((e, i) => paras.push({ kind: 'Bibliography', segs: [{ text: htmlToPlain(formatBibliographyEntryHtml(e, i + 1, style)) }] }));
  }

  const marks: Mark[][] = paras.map(() => []);
  const ins: [number, number, Rev][][] = paras.map(() => []);
  const dels: [number, number, Rev][][] = paras.map(() => []);
  const texts = paras.map((p) => plain(p.segs));
  let unplaced = 0;
  let revId = 1;
  // Map original ranges to actual runs. Emphasis, citations and bullets can
  // change offsets. Never search for the first matching rendered phrase.
  function wordPosition(at: number) {
    const src = sources.find((s) => (s.markerStart ?? s.start) <= at && at <= s.start + s.raw.length);
    if (!src) return;
    const { pi, start, raw } = src;
    if (at < start) return { pi, pos: 0 };
    if (src.code) return { pi, pos: at - start };
    const parts = writingInlineParts(raw, start, captures, quotes);
    const runs = paras[pi].segs;
    let pos = src.bullet ? 2 : 0;
    if (parts.length + Number(src.bullet) !== runs.length) return;
    for (const [index, part] of parts.entries()) {
      if (at <= part.start) return { pi, pos };
      const rendered = runs[index + Number(src.bullet)].text;
      if (at < part.end) {
        if (rendered === w.bodyMarkdown.slice(part.start, part.end)) return { pi, pos: pos + at - part.start };
        const cite = part.citations?.length === 1 && part.citations[0];
        if (cite && at === cite.start) return { pi, pos };
        if (cite && at === cite.end) return { pi, pos: pos + rendered.length };
        return;
      }
      pos += rendered.length;
    }
    return { pi, pos };
  }

  // Margin comments become Word comments anchored on their quoted text.
  const commentXml: SafeHtml[] = [];
  const openComments = w.marginComments.filter((c) => !c.resolved);
  openComments.forEach((c) => {
    const range = commentRange(c, w.bodyMarkdown);
    const first = range && wordPosition(range.start);
    const last = range && wordPosition(range.end);
    if (!first || !last || first.pi === last.pi && first.pos >= last.pos) { unplaced++; return; }
    const ci = commentXml.length;
    marks[first.pi].push({ pos: first.pos, rank: 2, xml: html`<w:commentRangeStart w:id="${ci}"/>` });
    marks[last.pi].push({
      pos: last.pos,
      rank: 0,
      xml: html`<w:commentRangeEnd w:id="${ci}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${ci}"/></w:r>`,
    });
    const body = [c.comment, ...c.replies.map((r) => `${r.author}: ${r.text}`)]
      .filter((t) => t.trim())
      .map((t) => html`<w:p><w:pPr><w:pStyle w:val="CommentText"/></w:pPr><w:r><w:t xml:space="preserve">${xmlText(t)}</w:t></w:r></w:p>`);
    const initials = c.author.split(/\s+/).map((x) => x[0] ?? '').join('').slice(0, 3);
    commentXml.push(
      html`<w:comment w:id="${ci}" w:author="${xmlText(c.author)}" w:date="${isoDate(c.createdAt)}" w:initials="${xmlText(initials)}">${body.length ? body : html`<w:p/>`}</w:comment>`
    );
  });

  // Pending tracked changes become Word revisions.
  let insertions = 0;
  let deletions = 0;
  const pending = w.trackedChanges.filter((tc: TrackedChangeItem) => tc.status === 'pending');
  for (const tc of pending) {
    const attrs = (): Rev => ({ id: 100 + revId++, author: tc.author, date: isoDate(tc.createdAt) });
    const range = changeRange(tc, w.bodyMarkdown);
    // Map the exact Markdown range into one rendered Word paragraph. If
    // splitting it changes the formatting or citation, leave it unplaced.
    const src = range && sources.find((s) => s.start <= range.start && range.end <= s.start + s.raw.length);
    if (!src || !range) { unplaced++; continue; }
    const format = (text: string, at = src.start) => src.code ? text : plain(seg(text, at));
    const before = (src.bullet ? '•\t' : '') + format(src.raw.slice(0, range.start - src.start));
    const selected = format(src.raw.slice(range.start - src.start, range.end - src.start), range.start);
    const after = format(src.raw.slice(range.end - src.start), range.end);
    if (texts[src.pi] !== before + selected + after) { unplaced++; continue; }
    if (tc.kind === 'delete' && tc.live) {
      const rv = attrs();
      marks[src.pi].push({
        pos: before.length, rank: 1,
        xml: html`<w:del w:id="${rv.id}" w:author="${xmlText(rv.author)}" w:date="${rv.date}">${textRun({ text: tc.text }, 'delText')}</w:del>`,
      });
      deletions++;
      continue;
    }
    if (!selected) { unplaced++; continue; }
    const span: [number, number, Rev] = [before.length, before.length + selected.length, attrs()];
    if (tc.kind === 'insert') {
      ins[src.pi].push(span);
      insertions++;
    } else {
      dels[src.pi].push(span);
      deletions++;
    }
  }

  const bodyXml = paras.map((p, i) => paraXml(p, marks[i], ins[i], dels[i]));
  return { bytes: packageWordDocument(bodyXml, w.title, w.authors, commentXml), comments: commentXml.length, insertions, deletions, unplaced };
}

export interface DocxImport {
  title: string;
  markdown: string;
  paragraphs: number;
  captured: TextRange[];
}

type WordParagraph = { styleId: string; text: string };

/** Webviews supply a namespace-aware XML parser. Word processors may
 * choose any namespace prefix, split a number across runs or encode it as
 * character references. Preserve visible content, excluding deleted runs. */
function* visibleParagraphs(parsed: Document): Generator<WordParagraph> {
  const root = parsed.documentElement;
  const ns = root.namespaceURI;
  if (root.localName !== 'document' || parsed.querySelector('parsererror') ||
      (ns !== 'http://schemas.openxmlformats.org/wordprocessingml/2006/main' &&
       ns !== 'http://purl.oclc.org/ooxml/wordprocessingml/main')) throw new Error('invalid Word document XML');
  const bodies = Array.from(root.children).filter((node) => node.namespaceURI === ns && node.localName === 'body');
  if (bodies.length !== 1 || root.getElementsByTagName('*').length > 250_000) throw new Error('invalid or oversized Word document body');
  for (const p of wordParagraphs(bodies[0], ns)) yield visibleWordParagraph(p, ns);
}

/** Also support reading our own serialized paragraphs without a DOM. */
function* serializedParagraphs(xml: string): Generator<WordParagraph> {
  for (const pm of xml.match(/<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g) ?? []) {
    const styleId = /<w:pStyle w:val="([^"]+)"/.exec(pm)?.[1] ?? '';
    const content = pm.replace(/<w:(del|moveFrom)\b[^>]*>[\s\S]*?<\/w:\1>/g, '');
    const controls: Record<string, string> = { tab: '\t', ptab: '\t', br: '\n', cr: '\n', noBreakHyphen: '\u2011', softHyphen: '\u00ad' };
    let text = '';
    for (const run of content.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
      for (const m of run[1].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|ptab|br|cr|noBreakHyphen|softHyphen)\b[^>]*\/>/g)) {
        text += m[2] ? controls[m[2]] : xmlUnescape(m[1] ?? '');
      }
    }
    yield { styleId, text };
  }
}

export function docxXmlToMarkdown(xml: string): DocxImport {
  return paragraphsToMarkdown(serializedParagraphs(xml));
}

function paragraphsToMarkdown(content: Iterable<WordParagraph>): DocxImport {
  const captured: TextRange[] = [];
  let markdown = '';
  let title = '';
  let paragraphs = 0;
  for (const { styleId, text } of content) {
    if (!text.trim()) continue;
    paragraphs++;
    const lvl = /^heading\s?([1-9])$/i.exec(styleId)?.[1];
    if (/^Title$/i.test(styleId) && !title) { title = text; continue; }
    const prefix = lvl ? '#'.repeat(Number(lvl)) + ' ' :
      /quote/i.test(styleId) ? '> ' : /list/i.test(styleId) ? '- ' : '';
    const literal = styleId === 'FolioListBullet' ? text.replace(/^•[ \t]/, '') : text;
    markdown += (markdown ? '\n\n' : '') + prefix;
    if (literal) captured.push({ start: markdown.length, text: literal, ...(prefix !== '> ' && { imported: 'docx' as const }) });
    markdown += literal;
  }
  return { title, markdown, paragraphs, captured };
}

/** Unlock only explicitly selected, unambiguous Word citations. */
export function matchImportedKeys(w: WriterState, docs: DocRecord[], start: number, end: number,
  verify?: (passage: string, papers: string) => boolean) {
  const scope = citationScope(docs, '');
  const captures = verifiedCaptures(w.bodyMarkdown, w.captured);
  // Parse the complete manuscript with only the imported prose unlocked.
  // Selection boundaries, earlier matches and Word paragraphs cannot cut a
  // quotation or a verbatim environment in half. Other evidence stays opaque.
  const uncertain: TextRange[] = [];
  const groups = writingCitationGroups(w.bodyMarkdown, captures.filter((r) => r.imported !== 'docx'), uncertain);
  const retained: TextRange[] = [];
  let count = 0, next = 0;
  for (const span of captures) {
    const until = span.start + span.text.length;
    if (span.imported !== 'docx' || span.start >= end || until <= start) { retained.push(span); continue; }
    let cursor = span.start;
    function keep(to: number) {
      if (to > cursor) retained.push({ ...span, start: cursor, text: w.bodyMarkdown.slice(cursor, to) });
    }
    while (next < groups.length && groups[next].start < until) {
      const part = groups[next++];
      if (part.start < span.start || part.end > until || !part.citations?.every((c) =>
          c.start >= start && c.end <= end && c.supported && scope.resolve(c.key))) continue;
      if (overlaps(uncertain, part.start, part.end)) {
        const passage = w.bodyMarkdown.slice(Math.max(0, part.start - 80), part.end + 40);
        const papers = part.citations.map((c) => '@' + c.key + ' — ' + scope.resolve(c.key)!.title).join('\n');
        if (!verify?.(passage, papers)) continue;
      }
      keep(part.start);
      cursor = part.end;
      count += part.citations.length;
    }
    keep(until);
  }
  if (count) w.captured = retained.length ? retained : undefined;
  return count;
}

export async function readDocxFile(bytes: Uint8Array): Promise<DocxImport> {
  if (bytes.length > 64 * 1024 * 1024) throw new Error('the Word file exceeds 64 MB');
  const zip = await readZip(bytes, new Map([['word/document.xml', 32 * 1024 * 1024]]));
  const doc = zip.get('word/document.xml');
  if (!doc) throw new Error('this file has no word/document.xml, so it is not a Word document');
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(doc);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('unsupported declarations in the document XML');
  if (typeof DOMParser !== 'undefined') {
    const parsed = new DOMParser().parseFromString(xml, 'application/xml');
    return paragraphsToMarkdown(visibleParagraphs(parsed));
  }
  return docxXmlToMarkdown(xml);
}
