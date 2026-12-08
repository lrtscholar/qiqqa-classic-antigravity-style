// Auto Margin Crop (KOReader / Sioyek style): detects the blank margins of the document by
// rendering sample pages small and scanning for ink, then clips them away so Fit Width fills the
// screen with text. Sheets keep their full-page geometry, so highlights, ink, boxes and the
// calibrated text layer stay aligned.
import type * as pdfjsLib from 'pdfjs-dist';
import { detectContentMargins, samplePages, unionMarginCrop, type MarginCrop } from './reader_view_core';

export { samplePages };

/** Crops by document id (detected, or narrowed by the per-page check), so reopening skips detection. */
const cropByDoc = new Map<string, MarginCrop | null>();

export function knownDocCrop(docId: string): MarginCrop | null | undefined {
  return cropByDoc.get(docId);
}

export function rememberDocCrop(docId: string, crop: MarginCrop | null): void {
  if (cropByDoc.size > 200 && !cropByDoc.has(docId)) cropByDoc.clear();
  cropByDoc.set(docId, crop);
}

const cropCache = new WeakMap<pdfjsLib.PDFDocumentProxy, Promise<MarginCrop | null>>();

/** Detects the document-wide blank margins once per loaded PDF (null when there is nothing to trim). */
export function detectDocumentMarginCrop(pdfDoc: pdfjsLib.PDFDocumentProxy): Promise<MarginCrop | null> {
  let p = cropCache.get(pdfDoc);
  if (!p) {
    p = (async () => {
      const found: (MarginCrop | null)[] = [];
      for (const n of samplePages(pdfDoc.numPages)) {
        try {
          const page = await pdfDoc.getPage(n);
          const unit = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: 220 / Math.max(1, unit.width) });
          const cv = document.createElement('canvas');
          cv.width = Math.ceil(vp.width);
          cv.height = Math.ceil(vp.height);
          const c2 = cv.getContext('2d', { willReadFrequently: true });
          if (!c2) continue;
          c2.fillStyle = '#fff';
          c2.fillRect(0, 0, cv.width, cv.height);
          await page.render({ canvas: cv, canvasContext: c2, viewport: vp }).promise;
          found.push(detectContentMargins(c2.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height));
        } catch {
          found.push(null);
        }
      }
      return unionMarginCrop(found);
    })();
    cropCache.set(pdfDoc, p);
  }
  return p;
}

/** Ink margins of an already-rendered page canvas, measured on a small copy (null if unreadable). */
export function pageInkMarginsFromCanvas(cv: HTMLCanvasElement): MarginCrop | null {
  if (cv.width < 8 || cv.height < 8) return null;
  try {
    const w = 200;
    const h = Math.max(8, Math.round((cv.height / cv.width) * w));
    const small = document.createElement('canvas');
    small.width = w;
    small.height = h;
    const c2 = small.getContext('2d', { willReadFrequently: true });
    if (!c2) return null;
    c2.fillStyle = '#fff';
    c2.fillRect(0, 0, w, h);
    c2.drawImage(cv, 0, 0, w, h);
    return detectContentMargins(c2.getImageData(0, 0, w, h).data, w, h);
  } catch {
    return null;
  }
}

/** Clips a sheet's margins (or removes the clip when `crop` is null). w/h are the sheet's CSS size. */
export function applySheetCrop(sheet: HTMLElement, w: number, h: number, crop: MarginCrop | null): void {
  if (!crop) {
    if (!sheet.classList.contains('margin-cropped')) return;
    sheet.classList.remove('margin-cropped');
    sheet.style.margin = '';
    sheet.style.clipPath = '';
    sheet.style.removeProperty('--crop-r');
    sheet.style.removeProperty('--crop-b');
    return;
  }
  const L = Math.round(crop.l * w);
  const R = Math.round(crop.r * w);
  const T = Math.round(crop.t * h);
  const B = Math.round(crop.b * h);
  sheet.classList.add('margin-cropped');
  sheet.style.margin = `${-T}px ${-R}px ${-B}px ${-L}px`;
  sheet.style.clipPath = `inset(${T}px ${R}px ${B}px ${L}px)`;
  sheet.style.setProperty('--crop-r', `${R}px`);
  sheet.style.setProperty('--crop-b', `${B}px`);
}
