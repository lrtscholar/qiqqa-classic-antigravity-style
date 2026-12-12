import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { base64ToBytes, invokeDesktop } from './bridge';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface LoadedPdfHandle {
  doc: pdfjsLib.PDFDocumentProxy;
  numPages: number;
  destroy: () => Promise<void>;
}

export interface OcrWordBox {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface OcrPageData {
  text: string;
  words: OcrWordBox[];
}

const MAX_CACHED_PDF_DOCS = 16;
const pdfDocCache = new Map<string, pdfjsLib.PDFDocumentProxy>();
const pdfBuffers = new WeakMap<Uint8Array, number>();
let nextBuffer = 0;
const activeCanvasRenderTasks = new WeakMap<HTMLCanvasElement, pdfjsLib.RenderTask>();

function touchPdfCache(key: string, doc: pdfjsLib.PDFDocumentProxy) {
  if (pdfDocCache.has(key)) pdfDocCache.delete(key);
  pdfDocCache.set(key, doc);
  while (pdfDocCache.size > MAX_CACHED_PDF_DOCS) {
    const oldestKey = pdfDocCache.keys().next().value;
    if (!oldestKey) break;
    const oldestDoc = pdfDocCache.get(oldestKey);
    pdfDocCache.delete(oldestKey);
    void oldestDoc?.cleanup();
  }
}

/// Opens a PDF document from either a raw `Uint8Array` buffer or a `studio-pdf://` URL,
/// automatically falling back to `read_cas_blob_base64` IPC in Tauri WebView2 if custom-scheme
/// worker streaming encounters CORS/origin restrictions.
export async function loadPdfDocument(
  cacheKey: string,
  source: { data?: Uint8Array; url?: string; blake3?: string | null; ext?: string; password?: string }
): Promise<LoadedPdfHandle> {
  // An item ID identifies a paper, not a file. Reader, previews, snapshots and
  // search can all receive different primary bytes for the same paper ID.
  if (source.data) {
    if (!pdfBuffers.has(source.data)) pdfBuffers.set(source.data, ++nextBuffer);
    cacheKey += ':bytes-' + pdfBuffers.get(source.data);
  } else if (source.url) {
    cacheKey = JSON.stringify([cacheKey, source.blake3, source.url, source.ext]);
  }
  let doc = pdfDocCache.get(cacheKey);
  if (!doc) {
    if (source.data) {
      const task = pdfjsLib.getDocument({ data: source.data.slice(), password: source.password });
      doc = await task.promise;
    } else if (source.url) {
      try {
        const task = pdfjsLib.getDocument({ url: source.url, password: source.password });
        doc = await task.promise;
      } catch (primaryErr) {
        if (source.blake3) {
          const b64 = await invokeDesktop<string>('read_cas_blob_base64', {
            blake3: source.blake3,
            ext: source.ext || 'pdf',
          });
          if (b64) {
            const rawBytes = base64ToBytes(b64);
            doc = await pdfjsLib.getDocument({ data: rawBytes, password: source.password }).promise;
          } else {
            throw primaryErr;
          }
        } else {
          throw primaryErr;
        }
      }
    } else {
      throw new Error('Missing PDF byte buffer or CAS URL');
    }
    touchPdfCache(cacheKey, doc);
  } else {
    touchPdfCache(cacheKey, doc);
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

function wireTextLayerSelectingGuard(host: HTMLElement) {
  if (host.dataset.selectingWired === '1') return;
  host.dataset.selectingWired = '1';
  host.addEventListener('pointerdown', () => {
    host.classList.add('selecting');
    const clear = () => {
      host.classList.remove('selecting');
      window.removeEventListener('pointerup', clear, true);
      window.removeEventListener('pointercancel', clear, true);
    };
    window.addEventListener('pointerup', clear, true);
    window.addEventListener('pointercancel', clear, true);
  });
}

export function injectOcrWordsIntoTextLayer(
  textLayerHost: HTMLElement,
  ocrPage: OcrPageData,
  viewportWidth: number,
  viewportHeight: number
) {
  textLayerHost.removeAttribute('data-main-rotation');
  textLayerHost.replaceChildren();
  textLayerHost.dataset.ocrLayer = '1';
  textLayerHost.style.width = `${Math.floor(viewportWidth)}px`;
  textLayerHost.style.height = `${Math.floor(viewportHeight)}px`;
  textLayerHost.style.setProperty('--user-unit', '1');
  textLayerHost.style.setProperty('--scale-factor', '1');
  textLayerHost.style.setProperty('--total-scale-factor', '1');
  textLayerHost.style.setProperty('--scale-round-x', '1px');
  textLayerHost.style.setProperty('--scale-round-y', '1px');

  const measureCtx = document.createElement('canvas').getContext('2d');

  for (const w of ocrPage.words) {
    if (!w.text.trim()) continue;
    const sp = document.createElement('span');
    const pxW = Math.max(4, w.width * viewportWidth);
    const pxH = Math.max(8, w.height * viewportHeight);
    sp.textContent = `${w.text} `;
    sp.style.left = `${(w.left * 100).toFixed(3)}%`;
    sp.style.top = `${(w.top * 100).toFixed(3)}%`;
    sp.style.fontFamily = 'sans-serif';
    sp.style.setProperty('--font-height', `${pxH.toFixed(2)}px`);
    let scaleX = 1;
    if (measureCtx) {
      measureCtx.font = `${pxH.toFixed(2)}px sans-serif`;
      const natW = measureCtx.measureText(w.text).width;
      if (natW > 1) scaleX = Math.max(0.45, Math.min(2.4, pxW / natW));
    }
    sp.style.setProperty('--scale-x', `${scaleX.toFixed(4)}`);
    textLayerHost.appendChild(sp);
  }
  const endDiv = document.createElement('div');
  endDiv.className = 'endOfContent';
  textLayerHost.appendChild(endDiv);
  wireTextLayerSelectingGuard(textLayerHost);
}

/// Renders a pixel-accurate PDF page onto `canvas` + selectable `pdfjs-dist@6.5.438` text layer
/// (or persisted local OCR word-box layer for scanned pages).
export async function renderPdfPageToCanvas(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNumber1Based: number,
  canvas: HTMLCanvasElement,
  opts: {
    scale?: number;
    rotation?: number;
    textLayerHost?: HTMLElement | null;
    ocrOverride?: OcrPageData | null;
    /** Leave the PDF's own annotations off the page (print draws its own versions). */
    withoutAnnotations?: boolean;
  } = {}
): Promise<{ width: number; height: number; pageNumber: number; textItemCount: number }> {
  const prevTask = activeCanvasRenderTasks.get(canvas);
  if (prevTask) {
    try {
      prevTask.cancel();
    } catch {
      // ignore cancelled task error
    }
    activeCanvasRenderTasks.delete(canvas);
  }

  const safePage = Math.max(1, Math.min(doc.numPages, pageNumber1Based));
  const page = await doc.getPage(safePage);
  const scale = opts.scale ?? 1.35;
  const baseRotation = page.rotate || 0;
  const totalRotation = (baseRotation + (opts.rotation ?? 0)) % 360;
  const viewport = page.getViewport({ scale, rotation: totalRotation });
  const dpr = window.devicePixelRatio || 1;
  const cssW = Math.floor(viewport.width);
  const cssH = Math.floor(viewport.height);

  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  // The canvas takes its new on-screen size together with its text layer (below), so the
  // selectable text never sits over a page drawn at another size while the text is laid out.
  const commitCanvasSize = () => {
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
  };
  if (!opts.textLayerHost) commitCanvasSize();

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.save();
    ctx.scale(dpr, dpr);
    const renderTask = page.render({
      canvas,
      canvasContext: ctx,
      viewport,
      ...(opts.withoutAnnotations ? { annotationMode: pdfjsLib.AnnotationMode.DISABLE } : {}),
    });
    activeCanvasRenderTasks.set(canvas, renderTask);
    try {
      await renderTask.promise;
    } finally {
      if (activeCanvasRenderTasks.get(canvas) === renderTask) {
        activeCanvasRenderTasks.delete(canvas);
      }
      ctx.restore();
    }
  }

  let textItemCount = 0;
  if (opts.textLayerHost) {
    const host = opts.textLayerHost;
    const applyScaleVars = (el: HTMLElement) => {
      el.style.setProperty('--user-unit', `${viewport.userUnit || 1}`);
      el.style.setProperty('--scale-factor', `${viewport.scale}`);
      el.style.setProperty('--total-scale-factor', `${viewport.scale * (viewport.userUnit || 1)}`);
      el.style.setProperty('--scale-round-x', '1px');
      el.style.setProperty('--scale-round-y', '1px');
      el.style.width = `${cssW}px`;
      el.style.height = `${cssH}px`;
    };

    try {
      const textContent = await page.getTextContent();
      textItemCount = textContent.items.filter(
        (it) => 'str' in it && typeof it.str === 'string' && it.str.trim().length > 0
      ).length;

      if (textItemCount > 0) {
        const staging = document.createElement('div');
        applyScaleVars(staging);
        const textLayer = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container: staging,
          viewport,
        });
        await textLayer.render();
        const endDiv = document.createElement('div');
        endDiv.className = 'endOfContent';
        staging.appendChild(endDiv);

        const commitSwap = () => {
          commitCanvasSize();
          delete host.dataset.ocrLayer;
          const minFs = staging.style.getPropertyValue('--min-font-size');
          if (minFs) host.style.setProperty('--min-font-size', minFs);
          applyScaleVars(host);
          // Rotated view: PDF.js lays the spans out on the unrotated page and marks the layer with
          // data-main-rotation; reader_v2.css turns it. The layer box must be the unrotated size.
          const mainRotation = staging.getAttribute('data-main-rotation');
          if (mainRotation && mainRotation !== '0') {
            host.setAttribute('data-main-rotation', mainRotation);
            if (Number(mainRotation) % 180 !== 0) {
              host.style.width = `${cssH}px`;
              host.style.height = `${cssW}px`;
            }
          } else {
            host.removeAttribute('data-main-rotation');
          }
          host.replaceChildren(...Array.from(staging.childNodes));
          wireTextLayerSelectingGuard(host);
        };
        if (host.classList.contains('selecting')) {
          window.addEventListener('pointerup', () => window.setTimeout(commitSwap, 40), { once: true });
        } else {
          commitSwap();
        }
      } else if (opts.ocrOverride && opts.ocrOverride.words.length > 0) {
        commitCanvasSize();
        injectOcrWordsIntoTextLayer(host, opts.ocrOverride, cssW, cssH);
        textItemCount = opts.ocrOverride.words.length;
      } else {
        commitCanvasSize();
        delete host.dataset.ocrLayer;
        applyScaleVars(host);
        host.removeAttribute('data-main-rotation');
        host.replaceChildren();
      }
    } catch {
      commitCanvasSize();
      if (opts.ocrOverride && opts.ocrOverride.words.length > 0) {
        injectOcrWordsIntoTextLayer(host, opts.ocrOverride, cssW, cssH);
        textItemCount = opts.ocrOverride.words.length;
      }
    }
  }

  return {
    width: cssW,
    height: cssH,
    pageNumber: safePage,
    textItemCount,
  };
}

let sharedTesseractWorkerPromise: Promise<import('tesseract.js').Worker> | null = null;

/// Runs 100% local, air-gapped CPU OCR on a rendered PDF `<canvas>`:
/// 1. On Windows 10/11 Desktop, invokes built-in offline `Windows.Media.Ocr.OcrEngine` via Rust IPC.
/// 2. Cross-platform / WebView fallback uses local bundled WASM SIMD `tesseract.js` (`Apache-2.0`)
///    served directly from `/ocr/*` with zero external CDN requests!
export async function runLocalCanvasOcr(canvas: HTMLCanvasElement): Promise<OcrPageData> {
  const cW = Math.max(1, canvas.width);
  const cH = Math.max(1, canvas.height);
  const dataUrl = canvas.toDataURL('image/png');
  const pngBase64 = dataUrl.replace(/^data:image\/png;base64,/, '');

  // Tier 1: Native OS Offline Neural OCR (Windows 10/11 WinRT OcrEngine)
  const nativeWords = await invokeDesktop<OcrWordBox[] | null>('run_native_page_ocr', {
    pngBase64,
  });
  if (nativeWords && nativeWords.length > 0) {
    return {
      text: nativeWords.map((w) => w.text).join(' '),
      words: nativeWords,
    };
  }

  // Tier 2: 100% Local Bundled WASM CPU OCR via Apache-2.0 tesseract.js v7 + MIT eng.traineddata.gz
  const Tesseract = await import('tesseract.js');
  if (!sharedTesseractWorkerPromise) {
    const originBase =
      typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
        ? window.location.origin
        : '';
    sharedTesseractWorkerPromise = new Promise<import('tesseract.js').Worker>((resolve, reject) => {
      Tesseract.createWorker('eng', 1, {
        workerPath: `${originBase}/ocr/worker.min.js`,
        // Start the worker from its own URL, not a blob: wrapper, so the CSP needs no blob: scripts.
        workerBlobURL: false,
        corePath: `${originBase}/ocr/tesseract-core-simd-lstm.wasm.js`,
        langPath: `${originBase}/ocr`,
        gzip: true,
        cacheMethod: 'none',
        errorHandler: (err: unknown) => {
          sharedTesseractWorkerPromise = null;
          reject(err instanceof Error ? err : new Error(String(err)));
        },
      })
        .then(resolve)
        .catch((err) => {
          sharedTesseractWorkerPromise = null;
          reject(err);
        });
    });
  }

  let worker: import('tesseract.js').Worker;
  try {
    worker = await sharedTesseractWorkerPromise;
  } catch (err) {
    sharedTesseractWorkerPromise = null;
    throw err;
  }

  const result = await worker.recognize(canvas, {}, { blocks: true });
  const words: OcrWordBox[] = [];
  for (const block of result.data.blocks ?? []) {
    for (const para of block.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        for (const word of line.words ?? []) {
          const txt = (word.text || '').trim();
          if (!txt) continue;
          const b = word.bbox;
          const left = Math.max(0, Math.min(0.99, b.x0 / cW));
          const top = Math.max(0, Math.min(0.99, b.y0 / cH));
          const width = Math.max(0.005, Math.min(1 - left, (b.x1 - b.x0) / cW));
          const height = Math.max(0.008, Math.min(1 - top, (b.y1 - b.y0) / cH));
          words.push({
            text: txt,
            left: Number(left.toFixed(4)),
            top: Number(top.toFixed(4)),
            width: Number(width.toFixed(4)),
            height: Number(height.toFixed(4)),
          });
        }
      }
    }
  }
  return {
    text: (result.data.text || words.map((w) => w.text).join(' ')).trim(),
    words,
  };
}
