// Deterministic multi-page sample PDF generator (pure: no DOM or pdf.js imports, so it is unit-tested).
import type { DocRecord } from './bridge';

// ============================================================================
// 1. DETERMINISTIC MULTI-PAGE PDF 1.4 GENERATOR FOR SEED / TEXT-ONLY PAPERS
// ============================================================================
// Ensures every paper in the library has a genuine multi-page scrollable PDF
// with selectable text layers, equations, tables, and a final References page
// so continuous scrolling, 12-color Range highlights, cropped Box Annotation
// snapshots, Sniffer surname highlights, and Same-PDF Reference splits work
// identically out-of-the-box!

const syntheticPdfCache = new Map<string, Uint8Array>();

function pdfEscape(raw: string): string {
  // Normalize common Unicode punctuation/math and encode WinAnsi Latin-1 (0xA0..0xFF) as 7-bit PDF octal escapes (\366 = ö)
  const clean = raw
    .replace(/[—–]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/•/g, '*')
    .replace(/×/g, 'x')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/≈/g, '~=')
    .replace(/∈/g, 'in')
    .replace(/−/g, '-');
  let out = '';
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    const ch = clean[i];
    if (ch === '\\') out += '\\\\';
    else if (ch === '(') out += '\\(';
    else if (ch === ')') out += '\\)';
    else if (code >= 0x20 && code <= 0x7e) out += ch;
    else if (code >= 0xa0 && code <= 0xff) out += `\\${code.toString(8).padStart(3, '0')}`;
    else out += ' ';
  }
  return out;
}

function wrapTextLines(text: string, maxChars: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ` ${w}`;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

interface PdfDrawOp {
  kind: 'text' | 'rect' | 'line';
  x: number;
  y: number;
  w?: number;
  h?: number;
  x2?: number;
  y2?: number;
  font?: 'F1' | 'F2' | 'F3' | 'F4'; // F1=Times, F2=Times-Bold, F3=Helvetica, F4=Helvetica-Bold
  size?: number;
  text?: string;
  rgb?: [number, number, number];
  fillRgb?: [number, number, number];
}

function compilePageStream(ops: PdfDrawOp[]): string {
  const chunks: string[] = [];
  for (const op of ops) {
    if (op.kind === 'rect' && op.w !== undefined && op.h !== undefined) {
      chunks.push('q');
      if (op.fillRgb) {
        chunks.push(`${op.fillRgb[0].toFixed(3)} ${op.fillRgb[1].toFixed(3)} ${op.fillRgb[2].toFixed(3)} rg`);
      }
      if (op.rgb) {
        chunks.push(`${op.rgb[0].toFixed(3)} ${op.rgb[1].toFixed(3)} ${op.rgb[2].toFixed(3)} RG`);
        chunks.push('0.8 w');
      }
      const paint = op.fillRgb && op.rgb ? 'B' : op.fillRgb ? 'f' : 'S';
      chunks.push(`${op.x.toFixed(1)} ${op.y.toFixed(1)} ${op.w.toFixed(1)} ${op.h.toFixed(1)} re ${paint}`);
      chunks.push('Q');
    } else if (op.kind === 'line' && op.x2 !== undefined && op.y2 !== undefined) {
      chunks.push('q');
      const [r, g, b] = op.rgb ?? [0.65, 0.7, 0.78];
      chunks.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG 0.6 w`);
      chunks.push(`${op.x.toFixed(1)} ${op.y.toFixed(1)} m ${op.x2.toFixed(1)} ${op.y2.toFixed(1)} l S`);
      chunks.push('Q');
    } else if (op.kind === 'text' && op.text) {
      const [r, g, b] = op.rgb ?? [0.08, 0.1, 0.14];
      const font = op.font ?? 'F1';
      const size = op.size ?? 11;
      const lineText = op.text.endsWith(' ') ? op.text : `${op.text} `;
      chunks.push('BT');
      chunks.push(`/${font} ${size} Tf`);
      chunks.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
      chunks.push(`1 0 0 1 ${op.x.toFixed(1)} ${op.y.toFixed(1)} Tm`);
      chunks.push(`(${pdfEscape(lineText)}) Tj`);
      chunks.push('ET');
    }
  }
  return chunks.join('\n');
}

export function getOrBuildSyntheticPdfBytes(doc: DocRecord): Uint8Array {
  const cacheKey = `${doc.id}:${doc.title}:${doc.authors_display}:${doc.year ?? ''}:${doc.page_or_spine_cnt}`;
  const cached = syntheticPdfCache.get(cacheKey);
  if (cached) return cached;

  const numPages = Math.max(4, Math.min(16, doc.page_or_spine_cnt || 6));
  const plainExcerpt = (doc.excerpt_html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

  const pageStreams: string[] = [];

  for (let p = 1; p <= numPages; p++) {
    const ops: PdfDrawOp[] = [];
    // Running header + subtle divider rule (clamped so it never collides with Page X of Y at x=500)
    // Every page says plainly that this is placeholder text, not the published work.
    const rawHeader = `Sample text made by Folio Studio, not the published work  |  @${doc.citekey || 'manuscript'}`;
    ops.push({
      kind: 'text',
      x: 54,
      y: 754,
      font: 'F3',
      size: 8.5,
      rgb: [0.38, 0.44, 0.52],
      text: rawHeader.length > 74 ? `${rawHeader.slice(0, 71)}...` : rawHeader,
    });
    ops.push({
      kind: 'text',
      x: 500,
      y: 754,
      font: 'F4',
      size: 8.5,
      rgb: [0.22, 0.32, 0.48],
      text: `Page ${p} of ${numPages}`,
    });
    ops.push({ kind: 'line', x: 54, y: 746, x2: 558, y2: 746 });

    let y = 716;

    if (p === 1) {
      // Page 1: Title Banner, Authors, Keywords, Abstract, & Section 1 Introduction
      const titleLines = wrapTextLines(doc.title, 58);
      for (const tl of titleLines) {
        ops.push({ kind: 'text', x: 54, y, font: 'F2', size: 16.5, rgb: [0.06, 0.14, 0.28], text: tl });
        y -= 21;
      }
      y -= 4;
      for (const al of wrapTextLines(doc.authors_display || 'Anonymous Authors', 78)) {
        ops.push({ kind: 'text', x: 54, y, font: 'F4', size: 10.5, rgb: [0.16, 0.28, 0.45], text: al });
        y -= 15;
      }
      ops.push({
        kind: 'text',
        x: 54,
        y,
        font: 'F3',
        size: 9.5,
        rgb: [0.35, 0.4, 0.48],
        text: `Reference: ${doc.venue || 'venue not set'} (${doc.year ?? 'n.d.'})   Keywords: ${[...doc.tags, ...doc.auto_tags].join(', ') || 'none'}`,
      });
      y -= 22;

      // Shaded Abstract Box
      const absLines = wrapTextLines(`Abstract - ${doc.abstract_text || 'No abstract provided.'}`, 82);
      const boxH = absLines.length * 14 + 18;
      ops.push({
        kind: 'rect',
        x: 54,
        y: y - boxH + 10,
        w: 504,
        h: boxH,
        fillRgb: [0.955, 0.97, 0.99],
        rgb: [0.74, 0.81, 0.9],
      });
      let ay = y - 4;
      for (const al of absLines) {
        ops.push({ kind: 'text', x: 64, y: ay, font: 'F1', size: 10.5, rgb: [0.1, 0.14, 0.2], text: al });
        ay -= 14;
      }
      y = y - boxH - 18;

      ops.push({ kind: 'text', x: 54, y, font: 'F4', size: 12, rgb: [0.08, 0.18, 0.34], text: '1. Sample text for trying the Reader' });
      y -= 18;
      const introPara =
        plainExcerpt ||
        `This page holds sample text so you can try highlighting, notes and search before importing your own PDFs. It is not the text of the work named above.`;
      for (const il of wrapTextLines(introPara, 86)) {
        if (y < 95) break;
        ops.push({ kind: 'text', x: 54, y, font: 'F1', size: 11, text: il });
        y -= 15.5;
      }
      y -= 8;
      const introPara2 = `To read the real work, open its DOI or publisher page from the Document Inspector. Import the published PDF to replace this sample, and your tags, notes and reading stage stay attached to the record.`;
      for (const il of wrapTextLines(introPara2, 86)) {
        if (y < 76) break;
        ops.push({ kind: 'text', x: 54, y, font: 'F1', size: 11, text: il });
        y -= 15.5;
      }
    } else if (p === numPages) {
      // Final Page: References & Bibliographic Cross-Links (ideal for Same-PDF Left|Right Split!)
      ops.push({
        kind: 'text',
        x: 54,
        y,
        font: 'F4',
        size: 13,
        rgb: [0.08, 0.18, 0.34],
        text: `${p}. Sample reference list (real works, for trying citation tools)`,
      });
      y -= 20;
      const refs = [
        `[1] Ye, J., Su, J., & Cao, Y. (2022). A Stochastic Shortest Path Algorithm for Optimizing Spaced Repetition Scheduling. In Proceedings of the 28th ACM SIGKDD Conference on Knowledge Discovery and Data Mining. doi:10.1145/3534678.3539081`,
        `[2] van de Schoot, R., de Bruin, J., Schram, R., et al. (2021). An open source machine learning framework for efficient and transparent systematic reviews. Nature Machine Intelligence, 3(2), 125-133.`,
        `[3] Ahrens, S. (2022). How to Take Smart Notes: One Simple Technique to Boost Writing, Learning and Thinking (2nd ed.). Sönke Ahrens Publishing.`,
        `[4] Wozniak, P. A., & Gorzelanczyk, E. J. (1994). Optimization of repetition spacing in the practice of learning. Acta Neurobiologiae Experimentalis, 54(1), 59-62.`,
        `[5] Liu, S., Li, Y., & Wei, J. (2025). XY-Cut++: Advanced Layout Ordering via Hierarchical Mask Mechanism on a Novel Benchmark. arXiv:2504.10258.`,
        `[6] Wolfle, T. (2019). Local Citation Network [Web application]. https://localcitationnetwork.github.io/`,
        `[7] Jardine, J. G., & Teufel, S. (2014). Topical PageRank: A Model of Scientific Expertise for Bibliographic Search. Proceedings of EACL, 501-510.`,
        `[8] Tufte, E. R. (2001). The Visual Display of Quantitative Information (2nd ed.). Cheshire, CT: Graphics Press.`,
      ];
      for (const r of refs) {
        for (const rl of wrapTextLines(r, 86)) {
          if (y < 76) break;
          ops.push({ kind: 'text', x: 54, y, font: 'F1', size: 10.5, text: rl });
          y -= 14;
        }
        y -= 6;
      }
    } else {
      // Middle Pages: Formal Model, Equations, Diagrams/Figures, & Empirical Tables
      const secNum = p;
      const portal = doc.portals[(p - 2) % Math.max(1, doc.portals.length)];
      const sectionHeading =
        p === 2
          ? `${secNum}. Sample page: figures and formulas`
          : p === 3
            ? `${secNum}. Sample page: tables`
            : `${secNum}. Sample page ${p} for scrolling and 2-Up / 4-Up views`;

      ops.push({ kind: 'text', x: 54, y, font: 'F4', size: 12.5, rgb: [0.08, 0.18, 0.34], text: sectionHeading });
      y -= 20;

      const body1 = `Sample page ${secNum}. The box below is a placeholder drawing, not a figure from the work named on page 1. Drag a Box Annotation around it to try cropped snapshots in the Annotation Report. Hover a sample citation such as [1] or [2], or Figure ${p - 1}, to preview it; click to jump.`;
      for (const bl of wrapTextLines(body1, 86)) {
        ops.push({ kind: 'text', x: 54, y, font: 'F1', size: 11, text: bl });
        y -= 15.5;
      }
      y -= 10;

      // Render a crisp Vector Figure / Equation Callout Box (awesome for Box Annotation & Camera Snapshot!)
      ops.push({
        kind: 'rect',
        x: 64,
        y: y - 118,
        w: 484,
        h: 124,
        fillRgb: [0.97, 0.98, 1.0],
        rgb: [0.22, 0.42, 0.68],
      });
      ops.push({
        kind: 'text',
        x: 78,
        y: y - 14,
        font: 'F4',
        size: 10.5,
        rgb: [0.1, 0.25, 0.48],
        text: `Figure ${p - 1}. Placeholder drawing (sample, not data)`,
      });

      // Mini bar/curve schematic inside the figure box so cropped PNG snapshots look genuinely visual!
      const bars = [0.42, 0.68, 0.85, 0.94, 0.77];
      bars.forEach((bh, idx) => {
        const bx = 86 + idx * 42;
        const barHeight = Math.round(bh * 52);
        ops.push({
          kind: 'rect',
          x: bx,
          y: y - 84,
          w: 24,
          h: barHeight,
          fillRgb: idx === 3 ? [0.15, 0.48, 0.82] : [0.62, 0.76, 0.92],
          rgb: [0.18, 0.34, 0.56],
        });
      });
      ops.push({
        kind: 'text',
        x: 310,
        y: y - 46,
        font: 'F2',
        size: 11,
        rgb: [0.12, 0.16, 0.24],
        text: portal?.formula || `y = a + b x`,
      });
      const capLines = wrapTextLines(
        'The bars have arbitrary heights. They exist only so snapshots and box annotations have something visual to capture.',
        46
      );
      let cy = y - 66;
      for (const cl of capLines.slice(0, 3)) {
        ops.push({ kind: 'text', x: 310, y: cy, font: 'F3', size: 8.8, rgb: [0.3, 0.36, 0.44], text: cl });
        cy -= 12;
      }
      y -= 142;

      // Benchmark Summary Table
      ops.push({
        kind: 'text',
        x: 54,
        y,
        font: 'F4',
        size: 10.5,
        rgb: [0.12, 0.2, 0.32],
        text: `Placeholder table ${p - 1} (sample layout, not results)`,
      });
      y -= 14;
      const tableRows = [
        ['Row label', 'Column A', 'Column B', 'Column C'],
        ['Sample row 1', 'A1', 'B1', 'C1'],
        ['Sample row 2', 'A2', 'B2', 'C2'],
        ['Sample row 3', 'A3', 'B3', 'C3'],
      ];
      tableRows.forEach((row, rIdx) => {
        if (rIdx === 0) {
          ops.push({ kind: 'rect', x: 54, y: y - 4, w: 504, h: 16, fillRgb: [0.9, 0.93, 0.97] });
        }
        const font = rIdx === 0 ? 'F4' : 'F3';
        ops.push({ kind: 'text', x: 60, y, font, size: 9.5, text: row[0] });
        ops.push({ kind: 'text', x: 280, y, font, size: 9.5, text: row[1] });
        ops.push({ kind: 'text', x: 370, y, font, size: 9.5, text: row[2] });
        ops.push({ kind: 'text', x: 455, y, font, size: 9.5, text: row[3] });
        y -= 16;
      });
      ops.push({ kind: 'line', x: 54, y: y + 10, x2: 558, y2: y + 10 });
      y -= 12;

      const body2 = `This sentence is sample text for highlighting. Select it and pick one of the 12 highlight colours, or add a sticky note. Highlights and notes on sample pages work the same way as on your own PDFs.`;
      for (const bl of wrapTextLines(body2, 86)) {
        if (y < 72) break;
        ops.push({ kind: 'text', x: 54, y, font: 'F1', size: 11, text: bl });
        y -= 15.5;
      }
    }

    // Bottom footer rule
    ops.push({ kind: 'line', x: 54, y: 52, x2: 558, y2: 52 });
    ops.push({
      kind: 'text',
      x: 54,
      y: 38,
      font: 'F3',
      size: 8,
      rgb: [0.45, 0.5, 0.58],
      text: `Folio Studio Local Vault  |  ${doc.title.slice(0, 68)}  |  Page ${p}/${numPages}`,
    });

    pageStreams.push(compilePageStream(ops));
  }

  // Assemble PDF 1.4 object table
  // Obj 1: Catalog, Obj 2: Pages, Obj 3..6: Base14 Fonts, Obj 7+: Page + Content Stream pairs
  const objects: string[] = [];
  const pageObjNums: number[] = [];
  let nextObjNum = 7;
  for (let i = 0; i < numPages; i++) {
    pageObjNums.push(nextObjNum);
    nextObjNum += 2;
  }

  objects[1] = `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`;
  objects[2] = `2 0 obj\n<< /Type /Pages /Count ${numPages} /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] >>\nendobj\n`;
  objects[3] = `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>\nendobj\n`;
  objects[4] = `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`;
  objects[5] = `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`;
  objects[6] = `6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`;

  for (let i = 0; i < numPages; i++) {
    const pObj = pageObjNums[i];
    const sObj = pObj + 1;
    const streamData = pageStreams[i];
    objects[pObj] =
      `${pObj} 0 obj\n` +
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> ` +
      `/Contents ${sObj} 0 R >>\nendobj\n`;
    objects[sObj] =
      `${sObj} 0 obj\n<< /Length ${streamData.length} >>\nstream\n${streamData}\nendstream\nendobj\n`;
  }

  const totalObjs = nextObjNum;
  let pdfText = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let id = 1; id < totalObjs; id++) {
    offsets[id] = pdfText.length;
    pdfText += objects[id];
  }
  const xrefStart = pdfText.length;
  pdfText += `xref\n0 ${totalObjs}\n`;
  pdfText += `0000000000 65535 f \n`;
  for (let id = 1; id < totalObjs; id++) {
    pdfText += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  pdfText += `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const bytes = new TextEncoder().encode(pdfText);
  syntheticPdfCache.set(cacheKey, bytes);
  return bytes;
}
