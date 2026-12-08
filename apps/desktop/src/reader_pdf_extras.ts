// Wires the v2.0 Reader features that need the loaded PDF: hover reference portals and smart
// jump, synced scroll for the same-PDF split, and Auto Margin Crop detection.
import type * as pdfjsLib from 'pdfjs-dist';
import { detectDocumentMarginCrop } from './reader_crop';
import type { MarginCrop } from './reader_view_core';
import { wireReaderPortals } from './reader_portals';
import { wireSyncScroll } from './reader_sync_scroll';
import type { ReaderSession, StageCleanupGroup } from './qiqqa_reader_types';

/** Detected crops by document id, so reopening a paper (new tab, reload of the stage) skips detection. */
const cropByDoc = new Map<string, MarginCrop | null>();

export function wireReaderPdfExtras(rv: ReaderSession, pdfDoc: pdfjsLib.PDFDocumentProxy, cleanup: StageCleanupGroup) {
  wireReaderPortals(rv, pdfDoc, cleanup);
  wireSyncScroll(rv);
  const { rs, ctx, doc } = rv;
  if (rs.columnCrop && !rs.marginCrop) {
    const known = cropByDoc.get(doc.id);
    const detect = known !== undefined ? Promise.resolve(known) : detectDocumentMarginCrop(pdfDoc);
    void detect.then((crop) => {
      if (cropByDoc.size > 200) cropByDoc.clear();
      cropByDoc.set(doc.id, crop);
      if (cleanup.disposed || !rv.container.isConnected || !rs.columnCrop) return;
      if (!crop) {
        rs.columnCrop = false;
        ctx.onToast('Auto Margin Crop found no blank margins to trim in this PDF.');
        ctx.onRerender();
        return;
      }
      rs.marginCrop = crop;
      rs.marginCropDocId = doc.id;
      const pct = (n: number) => Math.round(n * 100);
      ctx.onToast(`Auto Margin Crop: trimmed ${pct(crop.l)}% left, ${pct(crop.r)}% right, ${pct(crop.t)}% top, ${pct(crop.b)}% bottom`);
      ctx.onRerender();
    });
  }
}
