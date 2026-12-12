// Writer and Quick Word share the same Office document parts and relationships.
// Only the callers know which text and tracked edits form the document body.
import { html, rawHtml, type SafeHtml } from './html_util';
import { buildZip, xmlText } from './ooxml_zip';

const W_NS = rawHtml(
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
);

export function packageWordDocument(
  bodyXml: SafeHtml[], title: string, authors = '', commentXml: SafeHtml[] = [],
): Uint8Array {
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
${Array.from({ length: 7 }, (_, i) => pStyle(`Heading${i + 3}`, `heading ${i + 3}`,
  html`<w:pPr><w:keepNext/><w:outlineLvl w:val="${i + 2}"/></w:pPr><w:rPr><w:b/><w:i/></w:rPr>`))}
${pStyle('Quote', 'Quote', html`<w:pPr><w:ind w:left="720" w:right="720"/></w:pPr><w:rPr><w:i/></w:rPr>`)}
${pStyle('Equation', 'Equation', html`<w:pPr><w:jc w:val="center"/></w:pPr>`)}
${pStyle('ListBullet', 'List Bullet', html`<w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>`)}
${pStyle('FolioListBullet', 'Folio List Bullet', html`<w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>`)}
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
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlText(title)}</dc:title><dc:creator>${xmlText(authors)}</dc:creator></cp:coreProperties>`.toString(),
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
