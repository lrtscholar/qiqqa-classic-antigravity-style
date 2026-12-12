// Moves annotations between Folio and PDF files: import the annotations already in the PDF,
// save a copy of the PDF with Folio's annotations written as standard PDF annotations (desktop:
// crates/folio-pdf annot_export.rs), and print the document with its annotations.
import type * as pdfjsLib from 'pdfjs-dist';
import { bytesToBase64, desktopStep, isTauriRuntime, listenDesktopEvent, pickNativeSavePath } from './bridge';
import { newId } from './new_id';
import { renderPdfPageToCanvas } from './pdf_reader';
import { paintAnnotationsOnCanvas } from './reader_annot_paint';
import {
  applyPdfAnnotationImport,
  exportReportText,
  planAnnotatedExport,
  planCount,
  importedOriginals,
  keptAnnotationRects,
  pagesWithReplacedOriginals,
  withoutUntouchedOriginals,
  planPdfAnnotationImport,
  type ImportPlan,
  type PdfJsAnnotLike,
  type PdfPageAnnots,
} from './reader_annot_pdf_core';
import { ensureReaderSideStyles } from './reader_side_styles';
import type { ReaderSession } from './qiqqa_reader_types';

const scanCache = new WeakMap<pdfjsLib.PDFDocumentProxy, Promise<PdfPageAnnots[]>>();

/** Reads every page's embedded annotations once per loaded PDF. */
export function scanPdfAnnotations(pdfDoc: pdfjsLib.PDFDocumentProxy): Promise<PdfPageAnnots[]> {
  let p = scanCache.get(pdfDoc);
  if (!p) {
    p = (async () => {
      const out: PdfPageAnnots[] = [];
      for (let n = 1; n <= pdfDoc.numPages; n++) {
        const page = await pdfDoc.getPage(n);
        const annots = (await page.getAnnotations({ intent: 'display' })) as PdfJsAnnotLike[];
        if (annots.length) out.push({ page: n, geom: { view: page.view as [number, number, number, number], rotate: page.rotate }, annots });
      }
      return out;
    })();
    scanCache.set(pdfDoc, p);
    // A failed read is reported by the caller; drop it so the next try reads again.
    p.catch(() => scanCache.delete(pdfDoc));
  }
  return p;
}

/** What importing now would add (0 when everything is already in Folio). */
export async function planImportFromPdf(rv: ReaderSession): Promise<ImportPlan | null> {
  if (!rv.loadedPdfProxy) return null;
  const pages = await scanPdfAnnotations(rv.loadedPdfProxy);
  return planPdfAnnotationImport(pages, rv.extra, new Date().toISOString());
}

export async function importAnnotationsFromPdf(rv: ReaderSession): Promise<void> {
  const { ctx, doc, extra } = rv;
  let plan: ImportPlan | null;
  try {
    plan = await planImportFromPdf(rv);
  } catch (err) {
    ctx.onToast(`Could not read the annotations in this PDF (${err instanceof Error ? err.message : String(err)}). Nothing was imported.`);
    return;
  }
  if (!plan) {
    ctx.onToast('The PDF is still loading; try again in a moment.');
    return;
  }
  const n = planCount(plan);
  if (n === 0) {
    ctx.onToast(
      plan.duplicates
        ? `All ${plan.duplicates} annotation${plan.duplicates === 1 ? '' : 's'} in this PDF ${plan.duplicates === 1 ? 'is' : 'are'} already in Folio.`
        : 'This PDF has no highlights, notes or drawings to import.'
    );
    return;
  }
  const added = applyPdfAnnotationImport(extra, plan, (prefix) => newId(prefix));
  ctx.onMutateDoc(doc);
  const notes = [
    plan.duplicates ? `${plan.duplicates} already in Folio` : '',
    plan.unsupported ? `${plan.unsupported} of a kind Folio does not import (such as stamps or attachments)` : '',
  ].filter(Boolean);
  ctx.onToast(`Imported ${added} annotation${added === 1 ? '' : 's'} from the PDF${notes.length ? `; skipped ${notes.join(' and ')}` : ''}.`);
  ctx.onRerender();
}

function fileStem(rv: ReaderSession): string {
  const base = (rv.doc.citekey || rv.doc.title || 'document').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 80);
  return base || 'document';
}

/** Desktop: writes a copy of the PDF with Folio's annotations as standard PDF annotations. */
export async function exportAnnotatedPdf(rv: ReaderSession): Promise<void> {
  const { ctx, extra } = rv;
  if (!isTauriRuntime()) {
    ctx.onToast('Saving a PDF copy with annotations needs the Folio desktop app. Print with annotations works here.');
    return;
  }
  if (!rv.loadedPdfProxy) {
    ctx.onToast('The PDF is still loading; try again in a moment.');
    return;
  }
  const { records, removeRefs, keptOriginals } = planAnnotatedExport(extra, '');
  if (!records.length && !removeRefs.length) {
    ctx.onToast(
      keptOriginals
        ? 'All annotations of this document came from the PDF unchanged, so the file already has them.'
        : 'This document has no highlights, box notes or ink to write into a PDF yet.'
    );
    return;
  }
  const outputPath = await pickNativeSavePath({ title: 'Save a copy of the PDF with annotations', defaultPath: `${fileStem(rv)} (annotated).pdf`, extensions: ['pdf'] });
  if (!outputPath) return;
  if (exporting) {
    ctx.onToast('Already saving an annotated copy; wait for it to finish.');
    return;
  }
  exporting = true;
  ctx.onToast('Reading the PDF…');
  let bytes: Uint8Array;
  try {
    bytes = await rv.loadedPdfProxy.getData();
  } catch (err) {
    exporting = false;
    ctx.onToast(`Could not read the PDF to copy it (${err instanceof Error ? err.message : String(err)}).`);
    return;
  }
  // The desktop writes the copy on a worker and reports each stage.
  const stageText: Record<string, string> = {
    reading: 'Preparing the PDF…',
    writing: `Writing ${records.length} annotation${records.length === 1 ? '' : 's'}…`,
    saving: 'Saving the copy…',
  };
  const unlisten = await listenDesktopEvent<{ stage: string }>('folio://annotated-pdf-progress', (p) => {
    const msg = stageText[p.stage];
    if (msg) ctx.onToast(msg);
  });
  const res = await desktopStep<{ written: number; skipped: number; removed?: number }>(
    'export_annotated_pdf',
    { pdfBase64: bytesToBase64(bytes), annotations: records, removeRefs, outputPath },
    'save the annotated PDF',
    ctx.onToast
  );
  unlisten?.();
  exporting = false;
  if (!res.ok) return;
  ctx.onToast(exportReportText(res.value, keptOriginals, outputPath));
}

let exporting = false;

let printing = false;

/** Copies the areas of the annotations that still print from a render with annotations. */
async function copyKeptAnnotations(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNo: number,
  g: CanvasRenderingContext2D,
  target: HTMLCanvasElement,
  scale: number,
  rects: [number, number, number, number][]
): Promise<void> {
  if (!rects.length) return;
  const full = document.createElement('canvas');
  await renderPdfPageToCanvas(pdfDoc, pageNo, full, { scale });
  const page = await pdfDoc.getPage(pageNo);
  const viewport = page.getViewport({ scale, rotation: page.rotate || 0 });
  const k = target.width / viewport.width;
  for (const r of rects) {
    const [ax, ay] = viewport.convertToViewportPoint(r[0], r[1]) as [number, number];
    const [bx, by] = viewport.convertToViewportPoint(r[2], r[3]) as [number, number];
    // A little margin for borders and anti-aliasing drawn just outside the rectangle.
    const x = Math.max(0, Math.floor(Math.min(ax, bx) * k) - 2);
    const y = Math.max(0, Math.floor(Math.min(ay, by) * k) - 2);
    const w = Math.min(target.width - x, Math.ceil(Math.abs(bx - ax) * k) + 4);
    const h = Math.min(target.height - y, Math.ceil(Math.abs(by - ay) * k) + 4);
    if (w > 0 && h > 0) g.drawImage(full, x, y, w, h, x, y, w, h);
  }
}

/** Renders every page with Folio's annotations drawn on it and opens the print dialog. */
export async function printWithAnnotations(rv: ReaderSession): Promise<void> {
  const { ctx, extra } = rv;
  const pdfDoc = rv.loadedPdfProxy;
  if (!pdfDoc) {
    ctx.onToast('The PDF is still loading; try again in a moment.');
    return;
  }
  if (printing) {
    ctx.onToast('Already preparing the pages for printing.');
    return;
  }
  printing = true;
  ensureReaderSideStyles();
  document.getElementById('rsp-print-root')?.remove();
  const root = document.createElement('div');
  root.id = 'rsp-print-root';
  // The page shows the PDF's own annotations, including imports the user left unchanged; Folio
  // draws its own marks and its version of edited imports over it. On pages where an imported
  // original was edited or deleted, the page is rendered without annotations and every other
  // annotation's area is copied back from a normal render, so the original does not print.
  const origin = importedOriginals(extra);
  const overlay = withoutUntouchedOriginals(extra, origin);
  const replacedPages = pagesWithReplacedOriginals(origin);
  try {
    // A failure here is reported below like any other page-preparation error.
    const scanned = replacedPages.size ? await scanPdfAnnotations(pdfDoc) : [];
    for (let p = 1; p <= pdfDoc.numPages; p++) {
      if (p === 1 || p % 10 === 0) ctx.onToast(`Preparing page ${p} of ${pdfDoc.numPages} for printing…`);
      const cv = document.createElement('canvas');
      // About 150 dpi on paper; the device pixel ratio is applied by renderPdfPageToCanvas.
      const scale = 2 / (window.devicePixelRatio || 1);
      const replaced = replacedPages.has(p);
      await renderPdfPageToCanvas(pdfDoc, p, cv, { scale, withoutAnnotations: replaced });
      const g = cv.getContext('2d');
      if (g && replaced) await copyKeptAnnotations(pdfDoc, p, g, cv, scale, keptAnnotationRects(p, scanned.find((x) => x.page === p)?.annots ?? [], origin));
      if (g) paintAnnotationsOnCanvas(g, overlay, p, cv.width, cv.height);
      const img = document.createElement('img');
      img.className = 'rsp-print-page';
      img.alt = `Page ${p}`;
      img.src = cv.toDataURL('image/jpeg', 0.9);
      root.appendChild(img);
    }
  } catch (err) {
    printing = false;
    ctx.onToast(`Could not prepare the pages for printing (${err instanceof Error ? err.message : String(err)}).`);
    return;
  }
  document.body.appendChild(root);
  document.body.classList.add('rsp-printing');
  const done = () => {
    document.body.classList.remove('rsp-printing');
    root.remove();
    printing = false;
  };
  window.addEventListener('afterprint', done, { once: true });
  try {
    window.print();
  } finally {
    // print() blocks until the dialog closes in desktop web views; clean up if afterprint never came.
    window.setTimeout(() => {
      if (root.isConnected) done();
    }, 1500);
  }
}
