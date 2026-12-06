import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface LoadedPdfHandle {
  doc: pdfjsLib.PDFDocumentProxy;
  numPages: number;
  destroy: () => Promise<void>;
}

const pdfDocCache = new Map<string, pdfjsLib.PDFDocumentProxy>();

/// Opens a PDF document from either a raw `Uint8Array` buffer or a `studio-pdf://` URL.
export async function loadPdfDocument(
  cacheKey: string,
  source: { data?: Uint8Array; url?: string }
): Promise<LoadedPdfHandle> {
  let doc = pdfDocCache.get(cacheKey);
  if (!doc) {
    const task = source.data
      ? pdfjsLib.getDocument({ data: source.data.slice() })
      : pdfjsLib.getDocument({ url: source.url });
    doc = await task.promise;
    pdfDocCache.set(cacheKey, doc);
  }
  return {
    doc,
    numPages: doc.numPages,
    destroy: async () => {
      pdfDocCache.delete(cacheKey);
      await doc.cleanup();
    },
  };
}

/// Renders a real pixel-accurate PDF page onto `canvas` + optional selectable transparent
/// text layer into `textLayerHost` using Apache-2.0 `pdfjs-dist`.
export async function renderPdfPageToCanvas(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNumber1Based: number,
  canvas: HTMLCanvasElement,
  opts: {
    scale?: number;
    columnCrop?: boolean;
    textLayerHost?: HTMLElement | null;
  } = {}
): Promise<{ width: number; height: number; pageNumber: number }> {
  const safePage = Math.max(1, Math.min(doc.numPages, pageNumber1Based));
  const page = await doc.getPage(safePage);
  const scale = (opts.scale ?? 1.35) * (opts.columnCrop ? 1.18 : 1.0);
  const viewport = page.getViewport({ scale });
  const dpr = window.devicePixelRatio || 1;

  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { width: viewport.width, height: viewport.height, pageNumber: safePage };
  }
  ctx.save();
  ctx.scale(dpr, dpr);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  ctx.restore();

  if (opts.textLayerHost) {
    opts.textLayerHost.innerHTML = '';
    opts.textLayerHost.style.width = `${Math.floor(viewport.width)}px`;
    opts.textLayerHost.style.height = `${Math.floor(viewport.height)}px`;
    opts.textLayerHost.style.setProperty('--scale-factor', `${viewport.scale}`);
    try {
      const textContent = await page.getTextContent();
      const textLayer = new pdfjsLib.TextLayer({
        textContentSource: textContent,
        container: opts.textLayerHost,
        viewport,
      });
      await textLayer.render();
    } catch {
      // Fallback gracefully if a scanned page has no embedded text layer
    }
  }

  return {
    width: Math.floor(viewport.width),
    height: Math.floor(viewport.height),
    pageNumber: safePage,
  };
}
