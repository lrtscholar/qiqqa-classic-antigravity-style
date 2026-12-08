// Ink notebook actions added for v2.0: lasso selection → copy as SVG, recognise handwriting with
// local OCR, or send to Notes; and handwritten-note search across every library.
import { desktopStep, type InkNoteHitDto, type InkStrokeItem, type LibraryRecord } from './bridge';
import { copyTextReporting } from './copy_text';
import { exportInkStrokesSvg } from './ink';
import { runLocalCanvasOcr } from './pdf_reader';

export interface InkHitWithLibrary extends InkNoteHitDto {
  library_id?: string;
  library_title?: string;
}

/** Bounding box of the strokes in canvas units, padded. */
export function strokesBounds(strokes: InkStrokeItem[], pad = 12): { x: number; y: number; w: number; h: number } | null {
  const pts = strokes.flatMap((s) => s.points);
  if (pts.length === 0) return null;
  const maxW = Math.max(...strokes.map((s) => s.width || 2));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs) - pad - maxW;
  const y = Math.min(...ys) - pad - maxW;
  return { x, y, w: Math.max(...xs) - x + pad + maxW, h: Math.max(...ys) - y + pad + maxW };
}

/** SVG of only the selected strokes, cropped to their bounds. */
export function selectionSvg(strokes: InkStrokeItem[]): string {
  const b = strokesBounds(strokes);
  const svg = exportInkStrokesSvg(strokes);
  if (!b) return svg;
  return svg.replace(
    'viewBox="0 0 1200 800"',
    `viewBox="${b.x.toFixed(1)} ${b.y.toFixed(1)} ${b.w.toFixed(1)} ${b.h.toFixed(1)}" width="${Math.round(b.w)}" height="${Math.round(b.h)}"`
  );
}

/** Draws strokes black-on-white, scaled so handwriting is tall enough for OCR. */
export function rasterizeStrokes(strokes: InkStrokeItem[]): HTMLCanvasElement | null {
  const b = strokesBounds(strokes, 16);
  if (!b) return null;
  const scale = Math.max(1, Math.min(4, 140 / Math.max(1, b.h)));
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(b.w * scale);
  cv.height = Math.ceil(b.h * scale);
  const c = cv.getContext('2d');
  if (!c) return null;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, cv.width, cv.height);
  c.strokeStyle = '#000';
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const s of strokes) {
    if (s.points.length < 2) continue;
    c.lineWidth = Math.max(2, (s.width || 2) * scale * 1.2);
    c.beginPath();
    s.points.forEach((p, i) => {
      const x = (p.x - b.x) * scale;
      const y = (p.y - b.y) * scale;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.stroke();
  }
  return cv;
}

export async function copySelectionSvg(strokes: InkStrokeItem[], toast: (m: string) => void) {
  if (strokes.length === 0) return toast('Lasso some strokes first.');
  await copyTextReporting(selectionSvg(strokes), `Copied ${strokes.length} stroke(s) as SVG`, toast);
}

/** Runs local OCR on the selection; returns the recognised text ('' when nothing was read). */
export async function recognizeSelection(strokes: InkStrokeItem[], toast: (m: string) => void): Promise<string> {
  const cv = rasterizeStrokes(strokes);
  if (!cv) {
    toast('Lasso some strokes first.');
    return '';
  }
  toast('Running local text OCR on the selection…');
  try {
    const res = await runLocalCanvasOcr(cv);
    const text = res.text.replace(/\s+/g, ' ').trim();
    toast(text ? `Recognised: “${text.slice(0, 60)}” — check it before saving` : 'OCR found no readable text in the selection.');
    return text;
  } catch (e) {
    toast(`Local OCR failed: ${e instanceof Error ? e.message : String(e)}`);
    return '';
  }
}

/** Markdown for a lasso selection sent to Notes: recognised text plus the strokes as an SVG image. */
export function selectionNoteMarkdown(strokes: InkStrokeItem[], source: string, text: string): string {
  const svg = selectionSvg(strokes);
  const b64 = btoa(unescape(encodeURIComponent(svg)));
  return `> [!ink] Handwritten selection · ${source}\n> ${text || '(not transcribed)'}\n\n![Handwritten selection](data:image/svg+xml;base64,${b64})`;
}

/** Searches ink transcripts in every library and tags each hit with its library. */
export async function searchInkAllLibraries(
  libraries: LibraryRecord[],
  query: string,
  report: (m: string) => void
): Promise<InkHitWithLibrary[]> {
  const all: InkHitWithLibrary[] = [];
  for (const lib of libraries) {
    const res = await desktopStep<InkNoteHitDto[]>('search_ink_notes', { libraryId: lib.id, query }, `search handwritten notes in "${lib.title}"`, report);
    if (!res.ok) continue;
    for (const h of res.value) all.push({ ...h, library_id: lib.id, library_title: lib.title });
  }
  return all.sort((a, b) => b.score - a.score);
}
