// Academic Writer ↔ Word: builds a real Office Open XML .docx (styles, comments, tracked
// changes) from the manuscript, and reads paragraphs and headings back from a .docx file.
import type { DocRecord } from './bridge';
import type { CitationStyleId, TrackedChangeItem, WriterState } from './office_types';
import {
  formatBibliographyEntryHtml,
  formatInlineCitationCluster,
  writerReferenceOrder,
} from './office_writer_core';
import { packageWordDocument } from './word_package';
import { html, type SafeHtml } from './html_util';
import { readZip, xmlText, xmlUnescape } from './ooxml_zip';
import { writingCitationGroups, writingInlineParts, writingLines } from './writing_citations';
import { changeRange } from './writing_changes';
import { verifiedCaptures, type TextRange } from './writing_ranges';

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
  csl?: DocxCslOutput, start?: number, captured?: TextRange[]): Seg[] {
  return writingInlineParts(line, start, captured).map((piece) => {
    const seg: Seg = piece.citations?.every((c) => c.supported)
      ? citationSeg(piece.citations.map((c) => c.key), style, docs, order, csl)
      : { text: piece.text };
    if (piece.kind === 'math') { seg.math = true; seg.italic = true; }
    if (piece.bold) seg.bold = true;
    if (piece.italic) seg.italic = true;
    return seg;
  });
}

type ParaKind = 'Title' | 'Subtitle' | 'Heading1' | 'Heading2' | 'Heading3' | 'Quote' | 'Equation' | 'ListBullet' | 'Bibliography' | 'Normal';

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

/** Builds a Word .docx of the manuscript with its open comments and pending tracked changes. */
export function buildWriterDocx(w: WriterState, docs: DocRecord[], sampleNote = '', csl?: DocxCslOutput): DocxBuildResult {
  const captures = verifiedCaptures(w.bodyMarkdown, w.captured);
  const abstract = verifiedCaptures(w.abstractText, w.abstractCaptured);
  const { entries, order } = writerReferenceOrder(w.bodyMarkdown, docs, w.abstractText, captures, abstract);
  const style = w.citationStyle;
  const seg = (line: string, start?: number) => inlineSegments(line, style, docs, order, csl, start, start === undefined ? undefined : captures);

  const paras: Para[] = [];
  if (sampleNote) paras.push({ kind: 'Normal', segs: [{ text: sampleNote, bold: true }] });
  paras.push({ kind: 'Title', segs: [{ text: w.title }] });
  if (w.subtitle.trim()) paras.push({ kind: 'Subtitle', segs: [{ text: w.subtitle }] });
  if (w.authors.trim()) paras.push({ kind: 'Normal', segs: [{ text: w.authors, bold: true }] });
  if (w.affiliation.trim()) paras.push({ kind: 'Normal', segs: [{ text: w.affiliation, italic: true }] });
  if (w.abstractText.trim()) {
    paras.push({ kind: 'Heading1', segs: [{ text: 'Abstract' }] });
    for (const { raw, code, start } of writingLines(w.abstractText, abstract)) {
      if (code !== 'fence' && raw.trim()) paras.push({ kind: 'Normal',
        segs: code ? [{ text: raw }] : inlineSegments(raw, style, docs, order, csl, start, abstract) });
    }
  }
  if (w.keywords.trim()) paras.push({ kind: 'Normal', segs: [{ text: 'Keywords: ', bold: true }, { text: w.keywords, italic: true }] });
  const bodyStart = paras.length;
  const sources: { pi: number; start: number; raw: string; bullet: boolean; code?: boolean }[] = [];
  for (const { raw, syntax, code, start } of writingLines(w.bodyMarkdown, captures)) {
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
    const prefix = /^(?:#{1,3}|>|[-*]) /.exec(marker)?.[0] ?? '';
    const at = start + leading + prefix.length;
    sources.push({ pi: paras.length, start: at,
      raw: t.slice(prefix.length), bullet: /^[-*] /.test(marker) });
    if (marker === t && t.startsWith('$$') && t.endsWith('$$') && t.length > 4) paras.push({ kind: 'Equation', segs: [{ text: t.slice(2, -2).trim(), math: true, italic: true }] });
    else if (prefix === '### ') paras.push({ kind: 'Heading3', segs: seg(t.slice(4), at) });
    else if (prefix === '## ') paras.push({ kind: 'Heading2', segs: seg(t.slice(3), at) });
    else if (prefix === '# ') paras.push({ kind: 'Heading1', segs: seg(t.slice(2), at) });
    else if (prefix === '> ') paras.push({ kind: 'Quote', segs: seg(t.slice(2), at) });
    else if (prefix) paras.push({ kind: 'ListBullet', segs: [{ text: '•\t' }, ...seg(t.slice(2), at)] });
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
  const findIn = (needle: string, from = bodyStart): { pi: number; at: number } | null => {
    if (!needle) return null;
    for (let pi = from; pi < paras.length; pi++) {
      const at = texts[pi].indexOf(needle);
      if (at >= 0) return { pi, at };
    }
    return null;
  };

  // Margin comments become Word comments anchored on their quoted text.
  const commentXml: SafeHtml[] = [];
  const openComments = w.marginComments.filter((c) => !c.resolved);
  openComments.forEach((c, ci) => {
    const needle = plain(seg(c.anchorQuote.trim()));
    let hit = findIn(needle) ?? findIn(needle, 0);
    let len = needle.length;
    if (!hit) {
      unplaced++;
      hit = { pi: 0, at: 0 };
      len = texts[hit.pi].length;
    }
    marks[hit.pi].push({ pos: hit.at, rank: 2, xml: html`<w:commentRangeStart w:id="${ci}"/>` });
    marks[hit.pi].push({
      pos: hit.at + len,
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
}

/** Reads the paragraphs of word/document.xml as manuscript markdown (headings, quotes, text). */
export function docxXmlToMarkdown(xml: string): DocxImport {
  const lines: string[] = [];
  let title = '';
  let paragraphs = 0;
  const paraRe = /<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g;
  for (const pm of xml.match(paraRe) ?? []) {
    const styleId = /<w:pStyle w:val="([^"]+)"/.exec(pm)?.[1] ?? '';
    // Deleted text (w:delText) is skipped; inserted text counts as text.
    const text = Array.from(pm.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g))
      .map((m) => (m[0].startsWith('<w:tab') ? '\t' : m[0].startsWith('<w:br') ? ' ' : xmlUnescape(m[1] ?? '')))
      .join('')
      .trim();
    if (!text) continue;
    paragraphs++;
    const lvl = /^(?:Heading|heading)\s?([1-6])$/.exec(styleId)?.[1];
    if (/^Title$/i.test(styleId) && !title) title = text;
    else if (lvl) lines.push(`${'#'.repeat(Math.min(3, Number(lvl)))} ${text}`);
    else if (/quote/i.test(styleId)) lines.push(`> ${text}`);
    else if (/list/i.test(styleId)) lines.push(`- ${text.replace(/^[••]\s*/, '')}`);
    else lines.push(text);
  }
  return { title, markdown: lines.join('\n\n'), paragraphs };
}

export async function readDocxFile(bytes: Uint8Array): Promise<DocxImport> {
  const zip = await readZip(bytes, new Map([['word/document.xml', 32 * 1024 * 1024]]));
  const doc = zip.get('word/document.xml');
  if (!doc) throw new Error('this file has no word/document.xml, so it is not a Word document');
  return docxXmlToMarkdown(new TextDecoder().decode(doc));
}
