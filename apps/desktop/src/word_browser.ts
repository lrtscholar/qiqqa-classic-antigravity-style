// Browser Quick Word reads only the document text. Do not follow any Office
// relationship, load external content or place markup from a DOCX in the DOM.
import type { DocRecord, WordBlockDto, WordDocumentModelDto } from './bridge';
import { html, type SafeHtml } from './html_util';
import { readZip, xmlText } from './ooxml_zip';
import { packageWordDocument } from './word_package';
import type { WordCitationPlan } from './word_citation_plan';
import { plainWordLabel, wordFormattingReview } from './word_citations';

const MAIN = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const STRICT = 'http://purl.oclc.org/ooxml/wordprocessingml/main';

export function plainReferences(docs: DocRecord[], numeric: boolean) {
  return docs.map((doc, index) => {
    const prefix = numeric ? `[${index + 1}] ` : '';
    const venue = doc.venue?.trim() ? ` ${doc.venue.trim()}.` : '';
    return `${prefix}${doc.authors_display || doc.citekey} (${doc.year ?? 'n.d.'}). ${doc.title}.${venue}`;
  });
}

function renderedBlocks(model: WordDocumentModelDto, plan: WordCitationPlan, numeric: boolean) {
  if (plan.issues.length) throw new Error('Check missing or changed citations first.');
  const blocks = structuredClone(model.blocks);
  const warning = wordFormattingReview(plan, numeric);
  if (warning) throw new Error(warning);
  const papers = new Map(plan.cited.map((doc) => [doc.id, doc]));
  // Substitutions run backwards so the exact UTF-16 positions remain valid.
  for (const span of [...plan.spans].reverse()) {
    const block = blocks[span.block];
    if (!block || block.kind === 'table' || block.kind === 'quote' || !block.text.startsWith(span.text, span.start)) {
      throw new Error('The document changed. Check the citations before saving.');
    }
    const label = plainWordLabel(span, span.docIds.map((id) => papers.get(id)!), plan, numeric);
    block.text = block.text.slice(0, span.start) + label + block.text.slice(span.start + span.text.length);
  }
  if (plan.cited.length) {
    blocks.push({ kind: 'heading', level: 2, text: 'References' });
    for (const text of plainReferences(plan.cited, numeric)) blocks.push({ kind: 'paragraph', text });
  }
  return blocks;
}

function paragraph(text: string, paragraphStyle = 'Normal', bold = false, italic = false) {
  const lines = xmlText(text).split(/(\r\n?|\n|\t)/);
  return html`<w:p><w:pPr><w:pStyle w:val="${paragraphStyle}"/></w:pPr><w:r>
    <w:rPr>${bold && html`<w:b/>`}${italic && html`<w:i/>`}</w:rPr>
    ${lines.map((line, i) => i % 2 === 0 ? html`<w:t xml:space="preserve">${line}</w:t>`
      : line === '\t' ? html`<w:tab/>` : html`<w:br/>`)}
  </w:r></w:p>`;
}

function blockXml(block: WordBlockDto): SafeHtml {
  switch (block.kind) {
    case 'paragraph': return paragraph(block.text, 'Normal', block.bold, block.italic);
    case 'heading': return paragraph(block.text, `Heading${Math.min(9, Math.max(1, block.level))}`);
    case 'quote': return paragraph(block.text, 'Quote');
    case 'bullet': return paragraph('• ' + block.text, 'FolioListBullet');
    case 'table': {
      const columns = block.rows.reduce((max, row) => Math.max(max, row.length), 1);
      const edges = html`<w:top w:val="single" w:sz="4" w:color="888888"/><w:bottom w:val="single" w:sz="4" w:color="888888"/>
        <w:left w:val="single" w:sz="4" w:color="888888"/><w:right w:val="single" w:sz="4" w:color="888888"/>
        <w:insideH w:val="single" w:sz="4" w:color="BBBBBB"/><w:insideV w:val="single" w:sz="4" w:color="BBBBBB"/>`;
      return html`<w:tbl><w:tblPr><w:tblBorders>${edges}</w:tblBorders></w:tblPr>
        <w:tblGrid>${Array.from({ length: columns }, () => html`<w:gridCol w:w="${Math.floor(9360 / columns)}"/>`)}</w:tblGrid>
        ${block.rows.map((row, i) => html`<w:tr>${row.map((cell) => html`<w:tc>${paragraph(cell, 'Normal', i === 0)}</w:tc>`)}</w:tr>`)}
        </w:tbl>`;
    }
  }
}

export function buildQuickWordFile(model: WordDocumentModelDto, plan?: WordCitationPlan, numeric = false) {
  const blocks = plan ? renderedBlocks(model, plan, numeric) : model.blocks;
  const body = blocks.map(blockXml);
  if (model.title) body.unshift(paragraph(model.title, 'Title'));
  return packageWordDocument(body, model.title);
}

function mainElements(root: Element, ns: string, name: string) {
  return Array.from(root.getElementsByTagNameNS(ns, name));
}

function readParagraph(node: Element, ns: string) {
  let text = '';
  for (const part of mainElements(node, ns, '*')) {
    if (part.localName === 't') text += part.textContent ?? '';
    else if (part.localName === 'tab') text += '\t';
    else if (part.localName === 'br' || part.localName === 'cr') text += '\n';
  }
  return text;
}

function blockFromParagraph(node: Element, ns: string, text: string, style: string): WordBlockDto {
  const level = /^heading\s*([1-9])$/i.exec(style);
  if (level) return { kind: 'heading', level: Number(level[1]), text };
  if (/quote/i.test(style)) return { kind: 'quote', text };
  if (/^FolioListBullet$/i.test(style)) {
    return { kind: 'bullet', text: text.replace(/^• /, '') };
  }
  if (/^list/i.test(style) || mainElements(node, ns, 'numPr').length) return { kind: 'bullet', text };
  const runs = mainElements(node, ns, 'r').filter((run) => mainElements(run, ns, 't').length);
  const enabled = (prop: string) => !!runs.length && runs.every((run) => {
    const value = mainElements(run, ns, prop)[0];
    return value && !/^(?:0|false|off)$/.test(value.getAttributeNS(ns, 'val') ?? '');
  });
  return { kind: 'paragraph', text, bold: enabled('b'), italic: enabled('i') };
}

/** Import the supported block structure into a new draft, never modify the file. */
export async function readQuickWordFile(file: File): Promise<WordDocumentModelDto> {
  if (!/\.docx$/i.test(file.name)) throw new Error('Choose a .docx file.');
  if (file.size > 64 * 1024 * 1024) throw new Error('This file is over 64 MB. Try a copy without images.');
  const parts = await readZip(new Uint8Array(await file.arrayBuffer()), new Map([['word/document.xml', 12 * 1024 * 1024]]));
  const raw = parts.get('word/document.xml');
  if (!raw) throw new Error('The file has no Word document text.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(raw);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Unsupported XML declarations in this file.');
  const xml = new DOMParser().parseFromString(source, 'application/xml');
  // Chromium can retain the Word root and insert a parsererror in a partial
  // subtree. Never preview that fragment as a replacement for the draft.
  if (xml.getElementsByTagNameNS('*', 'parsererror').length || xml.doctype) {
    throw new Error('The document XML is damaged. No text was imported.');
  }
  const root = xml.documentElement;
  const ns = root.namespaceURI;
  const bodies = Array.from(root.children).filter((node) => node.namespaceURI === ns && node.localName === 'body');
  if ((ns !== MAIN && ns !== STRICT) || root.localName !== 'document' || bodies.length !== 1) {
    throw new Error('The document text is unreadable.');
  }
  const body = bodies[0];
  if (root.getElementsByTagName('*').length > 250_000) throw new Error('The document has too many XML elements.');
  const blocks: WordBlockDto[] = [];
  let supported = false;
  let cells = 0;
  let title: string | undefined;
  for (const item of Array.from(body.children)) {
    if (item.namespaceURI !== ns) continue;
    if (item.localName === 'p') {
      const text = readParagraph(item, ns);
      supported ||= !!text || !!item.getElementsByTagNameNS(ns, 't').length;
      const style = mainElements(item, ns, 'pStyle')[0]?.getAttributeNS(ns, 'val') || '';
      if (title === undefined && !blocks.length && style.toLowerCase() === 'title') title = text;
      else blocks.push(blockFromParagraph(item, ns, text, style));
    } else if (item.localName === 'tbl') {
      cells += item.getElementsByTagNameNS(ns, 'tc').length;
      if (cells > 10000) throw new Error('This document has more than 10,000 table cells.');
      const rows = Array.from(item.children).filter((row) => row.namespaceURI === ns && row.localName === 'tr')
        .map((row) => Array.from(row.children).filter((c) => c.namespaceURI === ns && c.localName === 'tc')
          .map((c) => mainElements(c, ns, 'p').map((p) => readParagraph(p, ns)).join('\n')))
        .filter((row) => row.length > 0);
      if (rows.length) {
        blocks.push({ kind: 'table', rows });
        supported = true;
      }
    }
    if (blocks.length > 5000) throw new Error('This document exceeds the 5,000 block browser editor limit.');
  }
  if (!supported) throw new Error('No supported paragraphs or tables were found.');
  return { title: title ?? '', blocks };
}
