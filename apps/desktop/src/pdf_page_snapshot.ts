// Renders one page of a library PDF to a PNG data URL (for image-occlusion cards). Only real PDF
// bytes are used: a record with no PDF yields an error, never a made-up page.
import type { DocRecord } from './bridge';
import { isTauriRuntime, studioCasUrl } from './bridge';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import { snapshotSize } from './snapshot_size';

export type PageSnapshot = { ok: true; dataUrl: string; page: number; numPages: number } | { ok: false; error: string };

// Card snapshots are stored in the knowledge store, so cap the pixel size and use JPEG for big pages.
function snapshotDataUrl(canvas: HTMLCanvasElement): string {
  const size = snapshotSize(canvas.width, canvas.height);
  if (size.width === canvas.width && size.height === canvas.height) return canvas.toDataURL('image/png');
  const out = document.createElement('canvas');
  out.width = size.width;
  out.height = size.height;
  const ctx = out.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/png');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(canvas, 0, 0, size.width, size.height);
  return out.toDataURL('image/jpeg', 0.85);
}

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
    return { ok: true, dataUrl: snapshotDataUrl(canvas), page: safe, numPages: handle.numPages };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
