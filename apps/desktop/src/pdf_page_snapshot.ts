// Renders one page of a library PDF to a PNG data URL (for image-occlusion cards). Only real PDF
// bytes are used: a record with no PDF yields an error, never a made-up page.
import type { DocRecord } from './bridge';
import { isTauriRuntime, studioCasUrl } from './bridge';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';

export type PageSnapshot = { ok: true; dataUrl: string; page: number; numPages: number } | { ok: false; error: string };

export async function snapshotDocPage(doc: DocRecord, page: number, scale = 1.6): Promise<PageSnapshot> {
  if (doc.doc_kind && doc.doc_kind !== 'pdf') return { ok: false, error: 'this item is not a PDF' };
  let handle;
  try {
    if (doc.localPdfBytes && doc.localPdfBytes.byteLength > 0) {
      handle = await loadPdfDocument(`snap:${doc.id}`, { data: doc.localPdfBytes });
    } else if (doc.content_blake3 && isTauriRuntime()) {
      handle = await loadPdfDocument(`snap:${doc.id}`, { url: studioCasUrl(doc.content_blake3, 'pdf'), blake3: doc.content_blake3, ext: 'pdf' });
    } else {
      return { ok: false, error: 'this library item has no PDF file attached' };
    }
    const safe = Math.max(1, Math.min(handle.numPages, Math.round(page) || 1));
    const canvas = document.createElement('canvas');
    await renderPdfPageToCanvas(handle.doc, safe, canvas, { scale });
    return { ok: true, dataUrl: canvas.toDataURL('image/png'), page: safe, numPages: handle.numPages };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
