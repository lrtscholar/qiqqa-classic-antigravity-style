// Academic Writer ↔ Word: builds a real Office Open XML .docx (styles, comments, tracked
// changes) from the manuscript, and reads paragraphs and headings back from a .docx file.
import type { DocRecord, WordDocumentModelDto } from './bridge';
import type { CitationStyleId, TrackedChangeItem, WriterState } from './office_types';
import {
  formatBibliographyEntryHtml,
  formatInlineCitationCluster,
  writerReferenceOrder,
} from './office_writer_core';
import { html, rawHtml, type SafeHtml } from './html_util';
import { buildZip, readZip, xmlText, xmlUnescape } from './ooxml_zip';
import { officeLines, officeParts, type OfficePart, type OfficeScope } from './office_citations';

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
export function citationClustersOf(text: string, docs: DocRecord[] = [], scope: OfficeScope = {}): string[][] {
  return officeParts(text, docs, scope).flatMap((p) => p.keys ? [p.keys] : []);
}

function citationSeg(keys: string[], style: CitationStyleId, docs: DocRecord[], order: Map<string, number>, csl?: DocxCslOutput): Seg {
  const pre = csl?.citations.get(keys.join(';'));
  if (pre) return { text: pre };
  const raw = formatInlineCitationCluster(keys, style, docs, order);
  return { text: htmlToPlain(raw), sup: raw.startsWith('<sup>') };
}

/** Turns one markdown line into formatted runs: **bold**, *italic*, $math$ and [@citations]. */
export function inlineSegments(line: string | OfficePart[], style: CitationStyleId, docs: DocRecord[], order: Map<string, number>, csl?: DocxCslOutput): Seg[] {
  const parts = typeof line === 'string' ? officeParts(line, docs) : line;
  return parts.flatMap((p) => {
    if (p.literal) return [{ text: p.text }];
    if (!p.keys) return proseSegments(p.text);
    const seg = citationSeg(p.keys, style, docs, order, csl);
    return p.locator ? [seg, { text: ' ' + p.locator }] : [seg];
  });
}

function proseSegments(line: string): Seg[] {
  const out: Seg[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|\$([^$\n]+)\$/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) out.push({ text: line.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ text: m[1], bold: true });
    else if (m[2] !== undefined) out.push({ text: m[2], italic: true });
    else if (m[3] !== undefined) out.push({ text: m[3], math: true, italic: true });
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push({ text: line.slice(last) });
  return out.filter((s) => s.text.length > 0);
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

const W_NS = rawHtml(
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
);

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

type DocumentFields = Pick<WriterState, 'title' | 'subtitle' | 'authors' | 'affiliation' | 'abstractText' | 'keywords'
  | 'bodyMarkdown' | 'passages' | 'citationStyle' | 'marginComments' | 'trackedChanges'>;

/** The Library export never needs to replace or read either open manuscript. */
export function buildReferenceDocx(entries: string[], sample: boolean): Uint8Array {
  return buildWriterDocx({
    title: sample ? 'Sample library' : 'Research library', subtitle: '', authors: '', affiliation: '',
    abstractText: '', keywords: '', bodyMarkdown: '', citationStyle: 'apa7', marginComments: [], trackedChanges: [],
  }, [], '', { citations: new Map(), entries }).bytes;
}

/** Builds a Word .docx of the manuscript with its open comments and pending tracked changes. */
export function buildWriterDocx(w: DocumentFields, docs: DocRecord[], sampleNote = '', csl?: DocxCslOutput, libraryId?: string): DocxBuildResult {
  const body = officeParts(w.bodyMarkdown, docs, { libraryId, passages: w.passages });
  const { entries, order } = writerReferenceOrder([...officeParts(w.abstractText, docs), ...body], docs);
  const style = w.citationStyle;
  const seg = (line: string | OfficePart[]) => inlineSegments(line, style, docs, order, csl);

  const paras: Para[] = [];
  if (sampleNote) paras.push({ kind: 'Normal', segs: [{ text: sampleNote, bold: true }] });
  paras.push({ kind: 'Title', segs: [{ text: w.title }] });
  if (w.subtitle.trim()) paras.push({ kind: 'Subtitle', segs: [{ text: w.subtitle }] });
  if (w.authors.trim()) paras.push({ kind: 'Normal', segs: [{ text: w.authors, bold: true }] });
  if (w.affiliation.trim()) paras.push({ kind: 'Normal', segs: [{ text: w.affiliation, italic: true }] });
  if (w.abstractText.trim()) {
    paras.push({ kind: 'Heading1', segs: [{ text: 'Abstract' }] });
    paras.push({ kind: 'Normal', segs: seg(w.abstractText) });
  }
  if (w.keywords.trim()) paras.push({ kind: 'Normal', segs: [{ text: 'Keywords: ', bold: true }, { text: w.keywords, italic: true }] });
  const bodyStart = paras.length;
  for (const { kind, runs } of officeLines(body)) {
    const t = runs.map((p) => p.text).join('').trim();
    if (!t) continue;
    if (!runs.some((p) => p.literal || p.keys) && t.startsWith('$$') && t.endsWith('$$') && t.length > 4) paras.push({ kind: 'Equation', segs: [{ text: t.slice(2, -2).trim(), math: true, italic: true }] });
    else if (kind === '###') paras.push({ kind: 'Heading3', segs: seg(runs) });
    else if (kind === '##') paras.push({ kind: 'Heading2', segs: seg(runs) });
    else if (kind === '#') paras.push({ kind: 'Heading1', segs: seg(runs) });
    else if (kind === '>') paras.push({ kind: 'Quote', segs: seg(runs) });
    else if (kind === '-' || kind === '*') paras.push({ kind: 'ListBullet', segs: [{ text: '•\t' }, ...seg(runs)] });
    else paras.push({ kind: 'Normal', segs: seg(runs) });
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
    const needle = findIn(c.anchorQuote.trim()) ? c.anchorQuote.trim() : plain(seg(c.anchorQuote.trim()));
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
    if (tc.kind === 'delete' && tc.live) {
      const before = plain(seg(tc.beforeContext ?? ''));
      const after = plain(seg(tc.afterContext ?? ''));
      let placed = false;
      for (let pi = bodyStart; pi < paras.length && !placed; pi++) {
        const joined = before + after;
        const at = joined ? texts[pi].indexOf(joined) : -1;
        if (at >= 0) {
          const rv = attrs();
          marks[pi].push({
            pos: at + before.length,
            rank: 1,
            xml: html`<w:del w:id="${rv.id}" w:author="${xmlText(rv.author)}" w:date="${rv.date}">${textRun({ text: tc.text }, 'delText')}</w:del>`,
          });
          placed = true;
        }
      }
      if (placed) deletions++;
      else unplaced++;
      continue;
    }
    const needle = findIn(tc.text.trim()) ? tc.text.trim() : plain(seg(tc.text.trim()));
    const hit = findIn(needle);
    if (!hit) {
      unplaced++;
      continue;
    }
    const range: [number, number, Rev] = [hit.at, hit.at + needle.length, attrs()];
    if (tc.kind === 'insert') {
      ins[hit.pi].push(range);
      insertions++;
    } else {
      dels[hit.pi].push(range);
      deletions++;
    }
  }

  const bodyXml = paras.map((p, i) => paraXml(p, marks[i], ins[i], dels[i]));
  const bytes = packageDocument(w, bodyXml, commentXml);
  return { bytes, comments: commentXml.length, insertions, deletions, unplaced };
}

/** Annotations are quoted material. Do not interpret their Markdown or citekeys. */
export function buildReportDocx(report: WordDocumentModelDto): Uint8Array {
  const paragraphs: Para[] = [{ kind: 'Title', segs: [{ text: report.title }] }];
  for (const block of report.blocks) {
    const kind = block.kind === 'heading' ? 'Heading1' : block.kind === 'quote' ? 'Quote' : 'Normal';
    const body = block.kind === 'table' ? block.rows.map((r) => r.join('\t')).join('\n') : block.text;
    const bold = block.kind === 'paragraph' && block.bold;
    for (const text of body.split(/\r\n?|\n/)) paragraphs.push({ kind, segs: [{ text, bold }] });
  }
  return packageDocument({ title: report.title, authors: '' }, paragraphs.map((p) => paraXml(p, [], [], [])), []);
}

function packageDocument(w: { title: string; authors: string }, bodyXml: SafeHtml[], commentXml: SafeHtml[]) {
  const documentXml = html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W_NS}><w:body>${bodyXml}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;

  const pStyle = (id: string, name: string, extra: SafeHtml) =>
    html`<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>${extra}</w:style>`;
  const stylesXml = html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W_NS}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="480" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
${pStyle('Title', 'Title', html`<w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr>`)}
${pStyle('Subtitle', 'Subtitle', html`<w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:i/></w:rPr>`)}
${pStyle('Heading1', 'heading 1', html`<w:pPr><w:keepNext/><w:spacing w:before="240"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr>`)}
${pStyle('Heading2', 'heading 2', html`<w:pPr><w:keepNext/><w:spacing w:before="200"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr>`)}
${pStyle('Heading3', 'heading 3', html`<w:pPr><w:keepNext/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:i/></w:rPr>`)}
${pStyle('Quote', 'Quote', html`<w:pPr><w:ind w:left="720" w:right="720"/></w:pPr><w:rPr><w:i/></w:rPr>`)}
${pStyle('Equation', 'Equation', html`<w:pPr><w:jc w:val="center"/></w:pPr>`)}
${pStyle('ListBullet', 'List Bullet', html`<w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>`)}
${pStyle('Bibliography', 'Bibliography', html`<w:pPr><w:ind w:left="720" w:hanging="720"/></w:pPr>`)}
${pStyle('CommentText', 'annotation text', html`<w:pPr><w:spacing w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr>`)}
<w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/></w:rPr></w:style>
</w:styles>`;

  const hasComments = commentXml.length > 0;
  const files = [
    {
      name: '[Content_Types].xml',
      data: html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${hasComments && html`<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>`}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`.toString(),
    },
    {
      name: '_rels/.rels',
      data: html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`.toString(),
    },
    {
      name: 'docProps/core.xml',
      data: html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlText(w.title)}</dc:title><dc:creator>${xmlText(w.authors)}</dc:creator></cp:coreProperties>`.toString(),
    },
    {
      name: 'word/_rels/document.xml.rels',
      data: html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${hasComments && html`<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>`}</Relationships>`.toString(),
    },
    { name: 'word/document.xml', data: documentXml.toString() },
    { name: 'word/styles.xml', data: stylesXml.toString() },
  ];
  if (hasComments) {
    files.push({ name: 'word/comments.xml', data: html`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:comments ${W_NS}>${commentXml}</w:comments>`.toString() });
  }
  return buildZip(files);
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
  const zip = await readZip(bytes);
  const doc = zip.get('word/document.xml');
  if (!doc) throw new Error('this file has no word/document.xml, so it is not a Word document');
  return docxXmlToMarkdown(new TextDecoder().decode(doc));
}
