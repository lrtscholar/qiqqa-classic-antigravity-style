// Shared helpers: effective document records, colours, and the lazy PDF cover renderer.
import { isTauriRuntime, studioCasUrl } from './bridge';
import type { DocRecord } from './bridge';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import { saveState } from './shelf3d_state';
import type { DocLocalOverride, Shelf3dGalaxyState } from './shelf3d_state';
import { getOrBuildSyntheticPdfBytes } from './synthetic_pdf';
import { coverRenderScale } from './shelf3d_geometry';

// ============================================================================
// UTILITIES, EFFECTIVE DOC RECORD & LAZY PDF COVER RENDERER
// ============================================================================

export function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function xmlEsc(raw: string): string {
  return esc(raw);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const bytes = new TextEncoder().encode(content);
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 3500);
}

export function downloadDataUrl(filename: string, dataUrl: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

export function effectiveDoc(doc: DocRecord, state: Shelf3dGalaxyState): DocRecord {
  const ov = state.docOverrides[doc.id];
  if (!ov) return doc;
  return {
    ...doc,
    reading_stage: ov.reading_stage ?? doc.reading_stage,
    rating: ov.rating ?? doc.rating,
    is_favourite: ov.is_favourite ?? doc.is_favourite,
  };
}

export function applyOverrideToDoc(doc: DocRecord, state: Shelf3dGalaxyState, patch: DocLocalOverride): void {
  const cur = state.docOverrides[doc.id] ?? {};
  const next: DocLocalOverride = { ...cur, ...patch };
  state.docOverrides[doc.id] = next;
  if (patch.reading_stage !== undefined) doc.reading_stage = patch.reading_stage;
  if (patch.rating !== undefined) doc.rating = patch.rating;
  if (patch.is_favourite !== undefined) doc.is_favourite = patch.is_favourite;
  saveState(state);
}

export function stageRibbonColor(stage: string): string {
  const s = (stage || '').toLowerCase();
  if (s.includes('read') && !s.includes('unread')) return '#16a34a';
  if (s.includes('review')) return '#7c3aed';
  if (s.includes('skim')) return '#d97706';
  if (s.includes('citing') || s.includes('core')) return '#dc2626';
  return '#2563eb';
}

export function deterministicHash(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

const coverDataUrlCache = new Map<string, string>();
const coverInflight = new Map<string, Promise<string | null>>();

function drawFallbackStylizedCover(canvas: HTMLCanvasElement, doc: DocRecord, pixelScale = 1, withText = true): void {
  const w = 180;
  const h = 242;
  canvas.width = Math.round(w * pixelScale);
  canvas.height = Math.round(h * pixelScale);
  const g = canvas.getContext('2d');
  if (!g) return;
  g.scale(pixelScale, pixelScale);
  const hue = deterministicHash(doc.id + doc.title) % 360;
  const grad = g.createLinearGradient(0, 0, w, h);
  if (doc.doc_kind === 'epub_reflow' || doc.doc_kind === 'epub_fixed') {
    grad.addColorStop(0, `hsl(${hue}, 42%, 26%)`);
    grad.addColorStop(1, `hsl(${(hue + 28) % 360}, 48%, 16%)`);
  } else {
    grad.addColorStop(0, '#fbfaf6');
    grad.addColorStop(1, '#ebe6da');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);

  const darkCover = doc.doc_kind === 'epub_reflow' || doc.doc_kind === 'epub_fixed';
  g.fillStyle = darkCover ? `hsl(${hue}, 65%, 62%)` : `hsl(${hue}, 55%, 36%)`;
  g.fillRect(0, 0, w, 24);
  if (!withText) {
    drawCoverDecoration(g, doc, w, darkCover, hue);
    return;
  }
  g.fillStyle = '#ffffff';
  g.font = 'bold 9px sans-serif';
  g.fillText((doc.venue || doc.doc_kind.toUpperCase()).slice(0, 26), 10, 15);

  g.fillStyle = darkCover ? '#f8fafc' : '#1e293b';
  g.font = 'bold 11px serif';
  const words = doc.title.split(/\s+/);
  let line = '';
  let y = 46;
  for (const word of words) {
    if ((line + ' ' + word).trim().length > 22) {
      g.fillText(line.trim(), 12, y);
      line = word;
      y += 14;
      if (y > 128) break;
    } else {
      line = `${line} ${word}`;
    }
  }
  if (line.trim() && y <= 128) {
    g.fillText(line.trim(), 12, y);
    y += 16;
  }

  g.fillStyle = darkCover ? '#cbd5e1' : '#475569';
  g.font = '9.5px sans-serif';
  g.fillText((doc.authors_display || 'Unknown').slice(0, 28), 12, y + 4);
  g.fillText(`${doc.year ?? 'n.d.'} · @${doc.citekey.slice(0, 14)}`, 12, y + 18);

  drawCoverDecoration(g, doc, w, darkCover, hue);
}

function drawCoverDecoration(g: CanvasRenderingContext2D, doc: DocRecord, w: number, darkCover: boolean, hue: number): void {
  // Decorative mini abstract lines + figure box
  g.strokeStyle = darkCover ? 'rgba(255,255,255,0.22)' : 'rgba(30,41,59,0.18)';
  g.strokeRect(12, 156, w - 24, 58);
  for (let i = 0; i < 4; i++) {
    const bh = 14 + ((deterministicHash(`${doc.id}:${i}`) % 30) | 0);
    g.fillStyle = darkCover ? 'rgba(148,197,255,0.55)' : `hsla(${hue}, 55%, 45%, 0.65)`;
    g.fillRect(22 + i * 34, 206 - bh, 20, bh);
  }
}

export interface CoverRenderOpts {
  /** Displayed cover width in CSS px; the page is rendered sharp for this size on this screen. */
  coverW?: number;
  /** Draw the title on the stylized cover (off when an HTML title label sits on the cover). */
  withText?: boolean;
}

export async function renderLazyPaperCover(canvas: HTMLCanvasElement, doc: DocRecord, opts: CoverRenderOpts = {}): Promise<void> {
  const coverW = opts.coverW ?? 190;
  const withText = opts.withText ?? true;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  // US Letter width as the planning width (real pages differ by a few percent, which the stepped scale absorbs).
  // renderPdfPageToCanvas multiplies by devicePixelRatio itself.
  const pageScale = coverRenderScale(coverW, 1, 612);
  const cacheKey = `cover3d:${doc.id}:${doc.content_blake3 ?? ''}:${doc.title}:${pageScale}:${doc.doc_kind === 'pdf' ? '' : withText ? 't' : 'n'}`;
  const cachedUrl = coverDataUrlCache.get(cacheKey);
  if (cachedUrl) {
    const img = new Image();
    img.onload = () => {
      canvas.width = img.naturalWidth || 180;
      canvas.height = img.naturalHeight || 242;
      const g = canvas.getContext('2d');
      g?.drawImage(img, 0, 0);
    };
    img.src = cachedUrl;
    return;
  }

  // Paint crisp immediate placeholder first so 3D animations never pop blank frames
  drawFallbackStylizedCover(canvas, doc, Math.max(1, (coverW * dpr) / 180), withText || doc.doc_kind === 'pdf');

  if (doc.doc_kind !== 'pdf') {
    coverDataUrlCache.set(cacheKey, canvas.toDataURL('image/png'));
    return;
  }
  let promise = coverInflight.get(cacheKey);
  if (!promise) {
    promise = (async (): Promise<string | null> => {
      try {
        const offscreen = document.createElement('canvas');
        let handle;
        if (doc.localPdfBytes && doc.localPdfBytes.byteLength > 0) {
          handle = await loadPdfDocument(`cover:${doc.id}`, { data: doc.localPdfBytes });
        } else if (doc.content_blake3 && isTauriRuntime()) {
          handle = await loadPdfDocument(`cover:${doc.id}`, {
            url: studioCasUrl(doc.content_blake3, 'pdf'),
            blake3: doc.content_blake3,
            ext: 'pdf',
          });
        } else {
          const synth = getOrBuildSyntheticPdfBytes(doc);
          handle = await loadPdfDocument(`cover:synth:${doc.id}`, { data: synth });
        }
        await renderPdfPageToCanvas(handle.doc, 1, offscreen, { scale: pageScale });
        // JPEG keeps large, sharp covers small in memory; pages are paper-white so artefacts stay invisible.
        const url = offscreen.toDataURL('image/jpeg', 0.9);
        coverDataUrlCache.set(cacheKey, url);
        return url;
      } catch {
        return null;
      } finally {
        coverInflight.delete(cacheKey);
      }
    })();
    coverInflight.set(cacheKey, promise);
  }

  const dataUrl = await promise;
  if (dataUrl && canvas.isConnected) {
    const img = new Image();
    img.onload = () => {
      canvas.width = img.naturalWidth || 180;
      canvas.height = img.naturalHeight || 242;
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      const g = canvas.getContext('2d');
      g?.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = dataUrl;
  }
}
