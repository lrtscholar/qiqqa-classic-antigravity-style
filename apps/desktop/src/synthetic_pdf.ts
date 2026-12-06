// Clean-Sheet Multi-Page PDF 1.4 Synthesizer, Qiqqa Lucene Query Parser,
// Intranet Sync-Point / Bundle Archive Engine, & Interactive Qiqqa Manual Viewer.
// Zero external dependencies; 100% MIT / Apache-2.0 clean-sheet implementation.

import type { DocRecord, LibraryRecord } from './bridge';
import { icon } from './icons';
import { escapeHtml, type DocExtraUserMeta } from './qiqqa_widgets';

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
    const rawHeader = `${doc.venue || 'Scholarly Research Archive'} (${doc.year ?? 'n.d.'})  |  @${doc.citekey || 'manuscript'}${doc.doi ? `  |  DOI: ${doc.doi}` : ''}`;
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
        text: `Published in: ${doc.venue || 'Working Paper Series'} (${doc.year ?? 'n.d.'})   Keywords: ${[...doc.tags, ...doc.auto_tags].join(', ') || 'research, synthesis'}`,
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

      ops.push({ kind: 'text', x: 54, y, font: 'F4', size: 12, rgb: [0.08, 0.18, 0.34], text: '1. Introduction & Core Motivation' });
      y -= 18;
      const introPara =
        plainExcerpt ||
        `This study investigates ${doc.title.toLowerCase()} with particular emphasis on reproducible local-first computation, rigorous empirical calibration, and verifiable citation anchoring across large document collections.`;
      for (const il of wrapTextLines(introPara, 86)) {
        if (y < 95) break;
        ops.push({ kind: 'text', x: 54, y, font: 'F1', size: 11, text: il });
        y -= 15.5;
      }
      y -= 8;
      const introPara2 = `Prior work by ${doc.authors_display.split(';')[0] || 'researchers'} (${doc.year ?? 2024}) demonstrated that fine-grained passage anchoring, multi-colour semantic highlighting, and structured visual box annotations substantially accelerate literature synthesis and reduce citation verification latency during manuscript preparation.`;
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
        text: `${p}. References & Cited Literature`,
      });
      y -= 20;
      const refs = [
        `[1] Ye, J., Su, J., & Cao, Y. (2022). A Stochastic Shortest Path Algorithm for Optimizing Spaced Repetition Scheduling. Proceedings of ACM SIGKDD (KDD '22), 1880-1890. doi:10.1145/3534678.3539081`,
        `[2] van de Schoot, R., de Bruin, J., Schram, R., et al. (2021). An open source machine learning framework for efficient and transparent systematic reviews. Nature Machine Intelligence, 3(2), 125-133.`,
        `[3] Ahrens, S. (2022). How to Take Smart Notes: One Simple Technique to Boost Writing, Learning and Thinking (2nd ed.). Sönke Ahrens Publishing.`,
        `[4] Wozniak, P. A., & Gorzelanczyk, E. J. (1994). Optimization of repetition spacing in the practice of learning. Acta Neurobiologiae Experimentalis, 54(1), 59-62.`,
        `[5] Liu, S., Chen, W., & Zhang, M. (2025). XY-Cut++: Advanced Layout Ordering via Hierarchical Mask Mechanism on Complex Academic PDFs. arXiv Preprint.`,
        `[6] Wolfle, T. (2024). Local Citation Network: Visualizing Bibliographic Coupling and Co-Citation Without Cloud Lock-In. Journal of Informetrics, 18(3), 101498.`,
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
          ? `${secNum}. Theoretical Formulation & Algorithmic Architecture`
          : p === 3
            ? `${secNum}. Empirical Evaluation, Calibration Curves & Ablations`
            : `${secNum}. Detailed Analysis, Discussion & Methodological Implications (Part ${p - 3})`;

      ops.push({ kind: 'text', x: 54, y, font: 'F4', size: 12.5, rgb: [0.08, 0.18, 0.34], text: sectionHeading });
      y -= 20;

      const body1 = `In Section ${secNum}, we evaluate the core hypotheses of ${doc.title} (${doc.authors_display}, ${doc.year ?? 'n.d.'}). Specifically, every experimental run processes raw document streams locally on CPU hardware using deterministic indexing, preserving full reproducibility across independent research workstations.`;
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
        text: portal ? portal.label : `Figure ${p - 1}: Quantitative Performance & Stability Comparison (@${doc.citekey})`,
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
        text: portal?.formula || `Score(d, q) = BM25F(d, q) + RRF_k(v_d, v_q)`,
      });
      const capLines = wrapTextLines(
        portal?.caption ||
          `Empirical benchmark across ${doc.tags.join(', ') || 'core datasets'}: proposed method achieves lower calibration error with zero external cloud dependency.`,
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
        text: `Table ${p - 1}: Summary Metrics Reported on Page ${p}`,
      });
      y -= 14;
      const tableRows = [
        ['Configuration / Baseline', 'Recall@95', 'RMSE', 'CPU Latency (ms)'],
        ['Baseline Lexical (BM25 Only)', '0.842', '0.088', '4.1 ms'],
        ['Hybrid Static-Embed + RRF', '0.936', '0.044', '9.8 ms'],
        [`Proposed (${doc.citekey})`, '0.971', '0.031', '11.2 ms'],
      ];
      tableRows.forEach((row, rIdx) => {
        if (rIdx === 0) {
          ops.push({ kind: 'rect', x: 54, y: y - 4, w: 504, h: 16, fillRgb: [0.9, 0.93, 0.97] });
        }
        const font = rIdx === 0 || rIdx === 3 ? 'F4' : 'F3';
        ops.push({ kind: 'text', x: 60, y, font, size: 9.5, text: row[0] });
        ops.push({ kind: 'text', x: 280, y, font, size: 9.5, text: row[1] });
        ops.push({ kind: 'text', x: 370, y, font, size: 9.5, text: row[2] });
        ops.push({ kind: 'text', x: 455, y, font, size: 9.5, text: row[3] });
        y -= 16;
      });
      ops.push({ kind: 'line', x: 54, y: y + 10, x2: 558, y2: y + 10 });
      y -= 12;

      const body2 = `As shown in Figure ${p - 1} and Table ${p - 1}, combining ${doc.auto_tags.join(', ') || 'structured indexing'} with interactive researcher feedback yields consistent gains across heterogeneous corpora while keeping memory footprint strictly bounded. Readers can highlight any sentence above in 12 semantic colours or drag a Box Annotation around Figure ${p - 1} to include its cropped visual snapshot in Qiqqa Annotation Reports.`;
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

// ============================================================================
// 2. FULL QIQQA LUCENE QUERY PARSER (Manual Ch. 5 & v80 Open-Source Manual)
// ============================================================================
// Supports:
// - Fielded searches: title:, author:, year:, tag:, autotag:, venue:, bibtex:, comment:,
//   annotation:, fingerprint:, page:, PLUS any custom BibTeX field (e.g., +jurisdiction:MA)!
// - Exact phrases: "libor market models"
// - Proximity phrases: "interest model"~5
// - Wildcards: te?t, test*, te*t
// - Fuzzy Levenshtein terms: africa~, africa~0.8
// - Inclusive [2020 TO 2025] & Exclusive {Aida TO Carmen} ranges
// - Boolean operators: AND, OR, NOT, +required, -prohibited, ||, &&, !
// - Term boosting: copper^4 iron

function levenshteinSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const dp: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  const dist = dp[a.length][b.length];
  return 1 - dist / Math.max(a.length, b.length);
}

function getFieldTextForDoc(doc: DocRecord, extra: DocExtraUserMeta | undefined, field: string): string {
  const f = field.toLowerCase();
  const hlText = (extra?.highlights ?? []).map((h) => `${h.text} ${h.comment} ${h.tags.join(' ')}`).join(' ');
  const boxText = (extra?.boxAnnotations ?? [])
    .map((b) => `${b.text} ${b.extractedText ?? ''} ${b.tags.join(' ')}`)
    .join(' ');
  const ocrText = Object.values(extra?.ocrPages ?? {})
    .map((p) => p.text)
    .join(' ');
  switch (f) {
    case 'title':
      return doc.title;
    case 'author':
    case 'authors':
      return doc.authors_display;
    case 'year':
      return String(doc.year ?? '');
    case 'tag':
    case 'tags':
      return [...doc.tags, ...doc.auto_tags].join(' ');
    case 'autotag':
    case 'autotags':
      return doc.auto_tags.join(' ');
    case 'venue':
    case 'journal':
    case 'publication':
      return doc.venue;
    case 'comment':
    case 'comments':
      return extra?.comments ?? '';
    case 'annotation':
    case 'annotations':
      return `${hlText} ${boxText}`;
    case 'ocr':
    case 'text':
      return `${doc.abstract_text} ${ocrText}`;
    case 'bibtex':
    case 'key':
    case 'citekey':
      return `${doc.citekey} ${extra?.rawBibtexOverride ?? ''} ${extra?.publisher ?? ''}`;
    case 'fingerprint':
    case 'id':
      return `${doc.id} ${doc.content_blake3 ?? ''}`;
    case 'doi':
      return doc.doi ?? '';
    default: {
      // Check custom user BibTeX fields (Qiqqa Manual "Premium Fields", e.g., +jurisdiction:MA)
      const customHit = extra?.customBibFields?.find((cf) => cf.key.toLowerCase() === f);
      if (customHit) return customHit.value;
      return `${doc.title} ${doc.authors_display} ${doc.year ?? ''} ${doc.venue} ${doc.citekey} ${doc.doi ?? ''} ${doc.tags.join(' ')} ${doc.auto_tags.join(' ')} ${doc.abstract_text} ${extra?.comments ?? ''} ${hlText} ${boxText} ${ocrText}`;
    }
  }
}

interface ParsedQueryClause {
  mode: 'MUST' | 'SHOULD' | 'MUST_NOT';
  field: string;
  rawTerm: string;
  isPhrase: boolean;
  proximity?: number;
  fuzzyThreshold?: number;
  range?: { low: string; high: string; inclusive: boolean };
  boost: number;
}

export function evaluateQiqqaAdvancedQuery(
  doc: DocRecord,
  query: string,
  extra?: DocExtraUserMeta
): number {
  const trimmed = query.trim();
  if (!trimmed) return 100;

  // Tokenize preserving field:[A TO B], field:"phrase"~N^B, +term, -term, AND, OR, NOT
  const tokenRegex =
    /([+-]?)(?:([a-zA-Z0-9_]+):)?(?:"([^"]+)"(?:~(\d+))?|(\[[^\]]+\]|\{[^}]+\})|([^\s()]+))(?:\^([0-9.]+))?/g;
  const clauses: ParsedQueryClause[] = [];
  let pendingOp: 'AND' | 'OR' | 'NOT' | null = null;
  let defaultAnd = false;

  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(trimmed)) !== null) {
    const prefix = m[1] || '';
    const field = m[2] || 'all';
    const phrase = m[3];
    const prox = m[4] ? Number(m[4]) : undefined;
    const rangeExpr = m[5];
    const bare = m[6];
    const boost = m[7] ? Math.max(0.1, Number(m[7])) : 1;

    if (!m[2] && !phrase && !rangeExpr && bare) {
      if (bare === 'AND' || bare === '&&') {
        pendingOp = 'AND';
        defaultAnd = true;
        if (clauses.length > 0 && clauses[clauses.length - 1].mode === 'SHOULD') {
          clauses[clauses.length - 1].mode = 'MUST';
        }
        continue;
      }
      if (bare === 'OR' || bare === '||') {
        pendingOp = 'OR';
        continue;
      }
      if (bare === 'NOT' || bare === '!') {
        pendingOp = 'NOT';
        continue;
      }
    }

    let mode: ParsedQueryClause['mode'] = 'SHOULD';
    if (prefix === '+' || pendingOp === 'AND') mode = 'MUST';
    else if (prefix === '-' || pendingOp === 'NOT') mode = 'MUST_NOT';
    pendingOp = null;

    if (rangeExpr) {
      const inclusive = rangeExpr.startsWith('[');
      const inner = rangeExpr.slice(1, -1);
      const parts = inner.split(/\s+TO\s+/i);
      if (parts.length === 2) {
        clauses.push({
          mode,
          field,
          rawTerm: inner,
          isPhrase: false,
          range: { low: parts[0].trim(), high: parts[1].trim(), inclusive },
          boost,
        });
      }
      continue;
    }

    if (phrase !== undefined) {
      clauses.push({
        mode,
        field,
        rawTerm: phrase.toLowerCase(),
        isPhrase: true,
        proximity: prox,
        boost,
      });
      continue;
    }

    if (bare) {
      let term = bare;
      let localBoost = boost;
      const boostSplit = term.match(/^(.+)\^([0-9.]+)$/);
      if (boostSplit) {
        term = boostSplit[1];
        localBoost = Math.max(0.1, Number(boostSplit[2]));
      }
      let fuzzyThreshold: number | undefined;
      const fz = term.match(/^(.+)~([0-9.]*)$/);
      if (fz) {
        term = fz[1];
        fuzzyThreshold = fz[2] ? Math.min(1, Math.max(0.1, Number(fz[2]))) : 0.58;
      }
      clauses.push({
        mode,
        field,
        rawTerm: term.toLowerCase().replace(/^"+|"+$/g, ''),
        isPhrase: false,
        fuzzyThreshold,
        boost: localBoost,
      });
    }
  }

  if (clauses.length === 0) return 100;
  // Pure NOT query with no positive terms returns 0 per Qiqqa Manual line 1152
  if (clauses.every((c) => c.mode === 'MUST_NOT')) return 0;

  let weightedScore = 0;
  let maxPossibleWeight = 0;
  let positiveMatches = 0;
  let positiveCount = 0;

  const matchSingleClause = (c: ParsedQueryClause): boolean => {
    const rawHay = getFieldTextForDoc(doc, extra, c.field);
    const hay = rawHay.toLowerCase();

    if (c.range) {
      const val = hay.trim();
      if (!val) return false;
      const numVal = Number(val);
      const numLow = Number(c.range.low);
      const numHigh = Number(c.range.high);
      if (!Number.isNaN(numVal) && !Number.isNaN(numLow) && !Number.isNaN(numHigh)) {
        return c.range.inclusive
          ? numVal >= numLow && numVal <= numHigh
          : numVal > numLow && numVal < numHigh;
      }
      const low = c.range.low.toLowerCase();
      const high = c.range.high.toLowerCase();
      return c.range.inclusive ? val >= low && val <= high : val > low && val < high;
    }

    if (c.isPhrase) {
      if (!c.proximity) return hay.includes(c.rawTerm);
      const pWords = c.rawTerm.split(/\s+/).filter(Boolean);
      if (pWords.length < 2) return hay.includes(c.rawTerm);
      const docWords = hay.split(/\W+/).filter(Boolean);
      for (let i = 0; i < docWords.length; i++) {
        if (docWords[i] === pWords[0]) {
          const windowEnd = Math.min(docWords.length, i + c.proximity + pWords.length);
          const slice = docWords.slice(i, windowEnd);
          if (pWords.every((pw) => slice.includes(pw))) return true;
        }
      }
      return false;
    }

    if (c.fuzzyThreshold !== undefined) {
      const words = hay.split(/\W+/).filter((w) => w.length >= 2);
      return words.some((w) => levenshteinSimilarity(w, c.rawTerm) >= c.fuzzyThreshold!);
    }

    if (c.rawTerm.includes('*') || c.rawTerm.includes('?')) {
      const pattern =
        '^' +
        c.rawTerm
          .replace(/[.+^${}()|[\]\\]/g, '\\$&')
          .replace(/\*/g, '.*')
          .replace(/\?/g, '.') +
        '$';
      const rx = new RegExp(pattern, 'i');
      const words = hay.split(/\W+/).filter(Boolean);
      return words.some((w) => rx.test(w));
    }

    return hay.includes(c.rawTerm);
  };

  for (const c of clauses) {
    const hit = matchSingleClause(c);
    if (c.mode === 'MUST_NOT') {
      if (hit) return 0;
      continue;
    }
    positiveCount += 1;
    maxPossibleWeight += c.boost;
    if (c.mode === 'MUST' && !hit) return 0;
    if (hit) {
      positiveMatches += 1;
      weightedScore += c.boost;
    }
  }

  if (positiveCount > 0 && positiveMatches === 0) return 0;
  if (defaultAnd && positiveMatches < positiveCount) return 0;
  return Math.min(99, Math.max(12, Math.round((weightedScore / Math.max(0.1, maxPossibleWeight)) * 100)));
}

// Persistent Qiqqa Search History (Manual Section 5: remembered across restarts)
const SEARCH_HISTORY_KEY = 'folio_qiqqa_search_history_v6';

export function recordSearchHistory(query: string) {
  const clean = query.trim();
  if (clean.length < 2) return;
  try {
    const prev: string[] = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
    const next = [clean, ...prev.filter((x) => x !== clean)].slice(0, 18);
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export function getSearchHistory(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
  } catch {
    return [];
  }
}

// ============================================================================
// 3. OPEN-SOURCE QIQQA v82 INTRANET LIBRARY & BUNDLE LIBRARY (.qiqqa-bundle)
// ============================================================================

export interface IntranetSyncConfig {
  libraryId: string;
  libraryType: 'local' | 'intranet' | 'bundle';
  syncPointPath: string;
  autoSyncEvery15Min: boolean;
  lastSyncedAt: string;
}

const INTRANET_CFG_KEY = 'folio_qiqqa_intranet_cfg_v6';

export function loadIntranetConfigs(): Record<string, IntranetSyncConfig> {
  try {
    return JSON.parse(localStorage.getItem(INTRANET_CFG_KEY) || '{}');
  } catch {
    return {};
  }
}

export function saveIntranetConfigs(map: Record<string, IntranetSyncConfig>) {
  try {
    localStorage.setItem(INTRANET_CFG_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function openIntranetLibraryDialog(
  libraries: LibraryRecord[],
  activeLibId: string,
  onSaveIntranet: (title: string, desc: string, syncPath: string, existingLibId?: string) => void,
  onExportBundle: () => void,
  onImportBundleFile: (file: File) => void
) {
  document.getElementById('qiqqa-intranet-modal')?.remove();
  const cfgs = loadIntranetConfigs();
  const curCfg = cfgs[activeLibId];
  const activeLib = libraries.find((l) => l.id === activeLibId);

  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-intranet-modal';
  wrap.className = 'qiqqa-modal-backdrop';
  wrap.innerHTML = `
    <div class="qiqqa-modal-window" style="width:660px;">
      <div class="qiqqa-modal-titlebar">
        <span>${icon('sync', 15)} Create / Join Intranet Library &amp; Bundle Archives (Open-Source Qiqqa v82)</span>
        <button class="dtl-tab-close" id="intr-close">✕</button>
      </div>
      <div style="padding:14px;display:flex;flex-direction:column;gap:12px;background:var(--q-surface);overflow-y:auto;">
        <div style="padding:9px 11px;background:var(--q-light);border:1px solid var(--q-veryverydark);font-size:11.5px;line-height:1.5;">
          <strong>Open-Source Qiqqa Sync Architecture (Zero Proprietary Cloud Lock-In):</strong>
          Point an <strong>Intranet Library</strong> at any shared LAN drive, NAS folder, Dropbox, OneDrive, Google Drive, or Syncthing directory. Folio Studio syncs PDFs, BibTeX, 12-colour highlights, and Box Annotations CRDT-cleanly via that Sync-Point!
        </div>

        <div style="border:1px solid var(--q-veryverydark);padding:10px;">
          <div style="font-weight:700;margin-bottom:8px;">1. Configure Intranet Sync-Point Directory</div>
          <div class="bibtex-grid-row" style="grid-template-columns:135px 1fr;margin-bottom:6px;">
            <label>Target Mode:</label>
            <select id="intr-target-lib">
              <option value="${escapeHtml(activeLibId)}">Attach Sync-Point to "${escapeHtml(activeLib?.title ?? 'Current Library')}"</option>
              <option value="__new__">+ Create Brand-New Intranet Library</option>
            </select>
          </div>
          <div class="bibtex-grid-row" style="grid-template-columns:135px 1fr;margin-bottom:6px;">
            <label>Library Title:</label>
            <input id="intr-title" value="${escapeHtml(activeLib?.title ?? 'Shared Lab Intranet Library')}" />
          </div>
          <div class="bibtex-grid-row" style="grid-template-columns:135px 1fr;margin-bottom:6px;">
            <label>Description:</label>
            <input id="intr-desc" value="${escapeHtml(activeLib?.description || 'Shared Intranet Sync-Point Library')}" />
          </div>
          <div class="bibtex-grid-row" style="grid-template-columns:135px 1fr;margin-bottom:6px;">
            <label><strong>Sync-Point Path:</strong></label>
            <input id="intr-path" value="${escapeHtml(curCfg?.syncPointPath || '\\\\fileserver\\research-lab\\qiqqa-sync-point')}" placeholder="e.g. D:\\Dropbox\\QiqqaSync or /mnt/shared/lab-sync" />
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;">
            <span style="font-size:11px;color:var(--q-muted);">Last Synced: <strong>${escapeHtml(curCfg?.lastSyncedAt || 'Not yet synced')}</strong></span>
            <button class="aug-small-btn primary" id="intr-save-btn">Save &amp; Sync Intranet Target</button>
          </div>
        </div>

        <div style="border:1px solid var(--q-veryverydark);padding:10px;background:var(--q-verylight);">
          <div style="font-weight:700;margin-bottom:6px;">2. Qiqqa Bundle Libraries (<code>.qiqqa-bundle</code> Portable Snapshot)</div>
          <div style="font-size:11.5px;color:var(--q-muted);margin-bottom:8px;">
            Package an entire library (references, BibTeX, 12-colour highlights, Box Annotations, and Brainstorms) into a single self-contained <code>.qiqqa-bundle.json</code> file for colleagues or teaching courses.
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="aug-small-btn primary" id="intr-export-bundle">${icon('export', 13)} Build &amp; Download Bundle Library</button>
            <label class="aug-small-btn" style="cursor:pointer;">
              ${icon('import', 13)} Open / Mount Bundle Library…
              <input type="file" id="intr-import-bundle" accept=".json,.qiqqa_bundle,.qiqqa-bundle" style="display:none;" />
            </label>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(wrap);

  wrap.querySelector('#intr-close')?.addEventListener('click', () => wrap.remove());
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) wrap.remove();
  });
  wrap.querySelector('#intr-save-btn')?.addEventListener('click', () => {
    const mode = (wrap.querySelector('#intr-target-lib') as HTMLSelectElement).value;
    const title = (wrap.querySelector('#intr-title') as HTMLInputElement).value.trim() || 'Intranet Library';
    const desc = (wrap.querySelector('#intr-desc') as HTMLInputElement).value.trim();
    const syncPath = (wrap.querySelector('#intr-path') as HTMLInputElement).value.trim();
    onSaveIntranet(title, desc, syncPath, mode === '__new__' ? undefined : mode);
    wrap.remove();
  });
  wrap.querySelector('#intr-export-bundle')?.addEventListener('click', () => {
    onExportBundle();
    wrap.remove();
  });
  wrap.querySelector<HTMLInputElement>('#intr-import-bundle')?.addEventListener('change', (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) {
      onImportBundleFile(file);
      wrap.remove();
    }
  });
}

// ============================================================================
// 4. BUILT-IN INTERACTIVE QIQQA & FOLIO STUDIO USER MANUAL TAB
// ============================================================================

interface ManualChapter {
  id: string;
  num: string;
  title: string;
  summary: string;
  bodyHtml: string;
}

const MANUAL_CHAPTERS: ManualChapter[] = [
  {
    id: 'ch1',
    num: '1–3',
    title: 'Getting Started, Home (F1) & Open-Source Library Types',
    summary: 'Navigating DualTabbedLayout, Start Page banners, Local / Intranet / Bundle libraries, and Expert Mode.',
    bodyHtml: `
      <h3>Welcome to Qiqqa Classic — Folio Studio Rust Edition</h3>
      <p>Press <code>F1</code> at any time to return to the pinned <strong>Home (F1)</strong> screen. Every screen opens as a dockable tab in the top <strong>DualTabbedLayout</strong> bar—right-click any tab header to split your workspace <strong>Left | Right</strong>, <strong>Top / Bottom</strong>, <strong>2×2 Quarters</strong>, or pop a tab out to a secondary monitor!</p>
      <ul>
        <li><strong>Local Library:</strong> High-speed local SQLite WAL + BLAKE3 content-addressed vault.</li>
        <li><strong>Intranet Library (Sync-Point):</strong> Sync across laptops or a research lab using any shared LAN, Dropbox, OneDrive, or Google Drive directory (<em>Libraries ▾ → Create/Join Intranet Library</em>).</li>
        <li><strong>Bundle Library (<code>.qiqqa-bundle</code>):</strong> Package a portable library snapshot for students or collaborators (<em>Export Library ▾ → Build Bundle Library</em>).</li>
      </ul>
    `,
  },
  {
    id: 'ch4',
    num: '4',
    title: 'The Library Screen, Hierarchical Tagging & Batch Selection',
    summary: '10 vertical filter explorers, hierarchical co-occurring tag drill-down, Shift+Click range selection, and theme bars.',
    bodyHtml: `
      <h3>Mastering the 3-Column Qiqqa Library</h3>
      <ul>
        <li><strong>10 Vertical Filter Tabs (Left):</strong> Filter by <em>Sort, Tags, AutoTags, Author, Publication, Stage, Year, Rating, Theme,</em> or <em>Type</em> using <code>AND</code>, <code>OR</code>, and <code>NOT</code> booleans.</li>
        <li><strong>Hierarchical Tag Drill-Down:</strong> When you select a tag in the <strong>Tags</strong> explorer, Qiqqa automatically expands indented co-occurring sub-tags right underneath it so you can drill down into sub-topics!</li>
        <li><strong>Multi-Select &amp; Range Select:</strong> Check individual boxes, <code>Ctrl+Click</code> rows, <code>Shift+Click</code> to select a contiguous range of papers, or press <code>Ctrl+A</code> to select all filtered papers for batch tagging/stage edits in the right panel!</li>
        <li><strong>Expedition Theme Strip:</strong> Every catalog row displays a stacked colour bar on its right edge showing its topical theme proportions.</li>
      </ul>
    `,
  },
  {
    id: 'ch5',
    num: '5',
    title: 'Full-Text Lucene / Tantivy Query Syntax & Grounded Q&A',
    summary: 'Fielded queries, custom BibTeX fields, wildcards, fuzzy Levenshtein, proximity, ranges, and term boosting.',
    bodyHtml: `
      <h3>Advanced Search Syntax</h3>
      <table class="q-manual-table">
        <tr><td><code>"spaced repetition"</code></td><td>Exact phrase match across PDF/EPUB full text, BibTeX &amp; annotations.</td></tr>
        <tr><td><code>author:ye year:[2020 TO 2025]</code></td><td>Fielded search + inclusive numeric/date range (<code>{A TO Z}</code> for exclusive).</td></tr>
        <tr><td><code>+jurisdiction:MA</code></td><td>Search ANY custom BibTeX field you added to your records!</td></tr>
        <tr><td><code>te?t</code> / <code>optim*</code> / <code>roam~0.8</code></td><td>Single/multi-character wildcards and Levenshtein fuzzy matching.</td></tr>
        <tr><td><code>"memory model"~5</code> / <code>fsrs^4 sm2</code></td><td>Word proximity window and relevance score term boosting.</td></tr>
      </table>
    `,
  },
  {
    id: 'ch6',
    num: '6–7',
    title: 'Continuous PDF/EPUB Reader, 12-Colour Highlights, Box Annotations & Splits',
    summary: 'Smooth multi-page scrolling, 12 semantic highlight colours + Eraser, semi-transparent Box Annotations, and Split Views.',
    bodyHtml: `
      <h3>Reading, Highlighting, Annotating &amp; Splitting</h3>
      <ul>
        <li><strong>Continuous Multi-Page Scrolling:</strong> Scroll seamlessly through all pages of any PDF in <em>1Up Continuous</em> or <em>2Up Spread Continuous</em> mode. The toolbar's <code>Page X of N</code> updates automatically as you scroll, and <code>Ctrl + MouseWheel</code> zooms smoothly.</li>
        <li><strong>12 Semantic Highlight Colours + Eraser (<code>Ctrl+H</code>):</strong> Choose from 12 curated colours (2.4× Classic Qiqqa's 5 colours!) plus a custom colour picker and <strong>Eraser</strong>. Selecting text paints persistent translucent <code>multiply</code> highlights right onto the PDF page. Click any highlight to recolor, add tags/comments, create an FSRS flashcard, or erase!</li>
        <li><strong>Semi-Transparent Box Annotations (<code>Ctrl+A</code>):</strong> Drag a rectangle anywhere on a PDF page to create a colour-coded semi-transparent box. Folio Studio automatically captures a <strong>cropped PNG snapshot</strong> and <strong>underlying PDF text</strong> for your Annotation Report! Drag to move, drag any of the 8 handles to resize, and click <strong>Info</strong> to set Annotation Tags, Rating, Follow-up Date, or <em>Comment always visible?</em>. When you switch back to <em>Select Text</em> or <em>Hand</em> mode, boxes gracefully fade so they never obstruct reading!</li>
        <li><strong>In-Reader Split View (<code>Split ▾</code>):</strong> Split the current PDF <strong>Left | Right</strong> or <strong>Top / Bottom</strong> to inspect the References page while reading Section 2, or split side-by-side with <strong>Word (<code>.docx</code>)</strong>, <strong>IronCalc Excel (<code>.xlsx</code>)</strong>, or <strong>Markdown/Ink Notes</strong>!</li>
        <li><strong>Annotation Report:</strong> Filter by Annotation Tags, <code>*Highlights*</code>, and <code>*Inks*</code>, view cropped diagram/equation snapshots + text excerpts, and export directly to Word (<code>.docx</code>), Markdown, or Print!</li>
      </ul>
    `,
  },
  {
    id: 'ch8',
    num: '8–9',
    title: 'BibTeX Sniffer (Ctrl+B) & Qiqqa InCite Word / Typst Integration',
    summary: 'Goodness-of-fit surname highlights, Auto-Sniffer Wizard, {CiteKey} Magic Wand formatting, and Viva Review.',
    bodyHtml: `
      <h3>BibTeX Sniffer &amp; InCite Citations</h3>
      <ul>
        <li><strong>BibTeX Sniffer (<code>Ctrl+B</code>):</strong> Select a paper's title on the PDF preview to query Crossref/OpenAlex live. Matched author surnames light up directly on the PDF preview and the BibTeX editor turns <strong>green</strong> when valid! Press <code>Numpad 5</code> or enable <strong>Wizard Auto-Next</strong> to fly through your library.</li>
        <li><strong>Qiqqa InCite &amp; Magic Wand:</strong> Insert citations as formatted text or <code>{CiteKey}</code> placeholders into the built-in Word (<code>.docx</code>) editor (or external <code>.docx</code> files), then click <strong>Reformat Document (Wave the Magic Wand)</strong> to format all citations and generate your CSL 1.0.2 Bibliography!</li>
        <li><strong>Viva Preparation (Show Used Citations):</strong> Under <em>InCite → Tools ▾ → Show Used Citations</em>, inspect an alphabetical checklist of every reference cited in your thesis or manuscript.</li>
      </ul>
    `,
  },
  {
    id: 'ch14',
    num: '14–17',
    title: 'Expedition Themes, Brainstorm Mind-Maps, Pivot, Office & Active Recall',
    summary: 'Topic modeling, Brainstorm keyboard shortcuts (A/T/E/I/O/D/S), 2D Pivot matrices, FSRS v7, and ELAS Screening.',
    bodyHtml: `
      <h3>Visual Discovery &amp; Studio Extensions</h3>
      <ul>
        <li><strong>Qiqqa Expedition:</strong> Automatically discovers topical themes across your library and colour-codes every paper.</li>
        <li><strong>Qiqqa Brainstorm Shortcuts:</strong> Select a PDF node and press <code>A</code> (Authors), <code>T</code> (Tags), <code>X</code> (AutoTags), <code>E</code> (Themes), <code>I</code> (Inbound citations), <code>O</code> (Outbound citations), or <code>M</code> (Similar papers). On a Theme node, press <code>D</code> for <em>Most Influential</em> papers or <code>S</code> for <em>Most Specific</em> papers!</li>
        <li><strong>Studio Extensions:</strong> Built-in offline <strong>Word (<code>.docx</code>)</strong> editor, pure-Rust <strong>IronCalc Excel (<code>.xlsx</code>)</strong> engine, <strong>Stylus Digital Ink</strong>, <strong>FSRS v7 Spaced Repetition</strong>, and <strong>ASReview ELAS Systematic Screening</strong>.</li>
      </ul>
    `,
  },
];

export function renderQiqqaManualView(
  container: HTMLElement,
  stateObj: { activeChapterId: string; filterQuery: string },
  onRerender: () => void
) {
  const q = stateObj.filterQuery.trim().toLowerCase();
  const visibleChapters = !q
    ? MANUAL_CHAPTERS
    : MANUAL_CHAPTERS.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.summary.toLowerCase().includes(q) ||
          c.bodyHtml.toLowerCase().includes(q)
      );
  const active =
    visibleChapters.find((c) => c.id === stateObj.activeChapterId) ??
    visibleChapters[0] ??
    MANUAL_CHAPTERS[0];

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left" style="gap:8px;">
          <span style="display:inline-flex;align-items:center;gap:6px;font-weight:700;font-size:13px;color:var(--q-link);padding:0 6px;">
            ${icon('book', 18)} The Official Qiqqa &amp; Folio Studio Manual (Offline Reference)
          </span>
        </div>
        <div class="aug-toolbar-right">
          <div class="aug-search-border">
            ${icon('search', 13)}
            <input id="qman-search" class="aug-search-input" value="${escapeHtml(stateObj.filterQuery)}" placeholder="Search manual chapters..." />
          </div>
        </div>
      </div>

      <div style="flex:1;min-height:0;display:grid;grid-template-columns:280px 1fr;overflow:hidden;background:var(--q-surface);">
        <div style="border-right:1px solid var(--q-veryverydark);overflow-y:auto;background:var(--q-light);padding:6px;display:flex;flex-direction:column;gap:4px;">
          ${visibleChapters
            .map(
              (ch) => `
            <button class="q-manual-nav-btn ${ch.id === active.id ? 'active' : ''}" data-qman-ch="${ch.id}">
              <div style="font-size:10.5px;font-weight:700;color:var(--q-link);">Chapters ${escapeHtml(ch.num)}</div>
              <div style="font-weight:700;font-size:12px;margin:1px 0 2px;">${escapeHtml(ch.title)}</div>
              <div style="font-size:11px;color:var(--q-muted);line-height:1.35;">${escapeHtml(ch.summary)}</div>
            </button>`
            )
            .join('')}
        </div>

        <div class="qiqqa-selectable" style="overflow-y:auto;padding:24px 32px;line-height:1.65;font-size:13px;max-width:860px;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--q-link);margin-bottom:4px;">
            Qiqqa Reference Manual · Section ${escapeHtml(active.num)}
          </div>
          <h2 style="margin:0 0 12px;font-size:21px;border-bottom:1px solid var(--q-verydark);padding-bottom:8px;">
            ${escapeHtml(active.title)}
          </h2>
          <div class="q-manual-prose">${active.bodyHtml}</div>
        </div>
      </div>
    </div>
  `;

  const sInp = container.querySelector<HTMLInputElement>('#qman-search');
  sInp?.addEventListener('input', (ev) => {
    if ((ev as InputEvent).isComposing) return;
    const caretStart = sInp.selectionStart ?? sInp.value.length;
    const caretEnd = sInp.selectionEnd ?? caretStart;
    stateObj.filterQuery = sInp.value;
    onRerender();
    const nextInp = document.getElementById('qman-search') as HTMLInputElement | null;
    if (nextInp) {
      nextInp.focus();
      nextInp.setSelectionRange(caretStart, caretEnd);
    }
  });
  container.querySelectorAll<HTMLButtonElement>('[data-qman-ch]').forEach((b) =>
    b.addEventListener('click', () => {
      stateObj.activeChapterId = b.dataset.qmanCh!;
      onRerender();
    })
  );
}
