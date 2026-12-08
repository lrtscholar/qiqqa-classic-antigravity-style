// Auto Margin Crop (KOReader / Sioyek style): detects the blank margins of the document by
// rendering sample pages small and scanning for ink, then clips them away so Fit Width fills the
// screen with text. Sheets keep their full-page geometry, so highlights, ink, boxes and the
// calibrated text layer stay aligned.
import type * as pdfjsLib from 'pdfjs-dist';
import { detectContentMargins, unionMarginCrop, type MarginCrop } from './reader_view_core';

const cropCache = new WeakMap<pdfjsLib.PDFDocumentProxy, Promise<MarginCrop | null>>();

/** Pages to sample: up to 8 spread through the document, skipping a title page when possible. */
export function samplePages(numPages: number): number[] {
  const first = numPages > 3 ? 2 : 1;
  const span = numPages - first + 1;
  const n = Math.min(8, span);
  const out = new Set<number>();
  for (let i = 0; i < n; i++) out.add(first + Math.round((i * (span - 1)) / Math.max(1, n - 1)));
  return [...out];
}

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
