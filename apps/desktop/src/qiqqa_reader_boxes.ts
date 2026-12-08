// Draggable, resizable Qiqqa box annotations, region snapshots and per-page ink overlays.
import { newId } from './new_id';
import { getActiveBoxBorderColor } from './qiqqa_reader_scale';
import { localYmd } from './date_local';
import type { QiqqaReaderCtx } from './qiqqa_reader_types';
import { openCameraActionChooserDialog } from './qiqqa_reader_epub';
import { placeCalloutBox, renderCalloutLeaders, syncCalloutLeader } from './reader_callout';
import { escapeHtml, hexToRgba, openQiqqaAnnotationEditorDialog } from './qiqqa_widgets';
import type { DocExtraUserMeta, PdfBoxAnnotationItem } from './qiqqa_widgets';

// ============================================================================
// Semi-Transparent Draggable / 8-Handle Resizable Qiqqa Box Annotations
// ============================================================================

function capturePdfRegionSnapshotAndText(
  sheet: HTMLElement,
  pageNum: number,
  rect: { left: number; top: number; width: number; height: number }
): { imageDataUrl: string; extractedText: string; tableRows: string[][] } {
  let imageDataUrl = '';
  const pdfCanvas = sheet.querySelector<HTMLCanvasElement>(`[data-pdf-page-canvas="${pageNum}"]`);
  if (pdfCanvas && pdfCanvas.width > 0 && pdfCanvas.height > 0) {
    const sx = Math.max(0, Math.floor(rect.left * pdfCanvas.width));
    const sy = Math.max(0, Math.floor(rect.top * pdfCanvas.height));
    const sw = Math.max(24, Math.min(pdfCanvas.width - sx, Math.floor(rect.width * pdfCanvas.width)));
    const sh = Math.max(20, Math.min(pdfCanvas.height - sy, Math.floor(rect.height * pdfCanvas.height)));
    try {
      const tmp = document.createElement('canvas');
      tmp.width = sw;
      tmp.height = sh;
      tmp.getContext('2d')?.drawImage(pdfCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      imageDataUrl = tmp.toDataURL('image/png');
    } catch {
      imageDataUrl = '';
    }
  }

  const sheetBounds = sheet.getBoundingClientRect();
  const bx1 = sheetBounds.left + rect.left * sheetBounds.width;
  const by1 = sheetBounds.top + rect.top * sheetBounds.height;
  const bx2 = bx1 + rect.width * sheetBounds.width;
  const by2 = by1 + rect.height * sheetBounds.height;
  const hitSpans: { x: number; y: number; txt: string }[] = [];
  sheet.querySelectorAll<HTMLElement>(`[data-pdf-text-layer="${pageNum}"] span`).forEach((sp) => {
    const sr = sp.getBoundingClientRect();
    if (sr.width <= 0 || sr.height <= 0) return;
    const cx = (sr.left + sr.right) / 2;
    const cy = (sr.top + sr.bottom) / 2;
    if (cx >= bx1 - 4 && cx <= bx2 + 4 && cy >= by1 - 4 && cy <= by2 + 4) {
      const txt = sp.textContent?.trim();
      if (txt) hitSpans.push({ x: sr.left, y: cy, txt });
    }
  });

  // Group into visual rows & columns so Snapshot Camera extracts REAL tables into Excel!
  hitSpans.sort((a, b) => (Math.abs(a.y - b.y) < 7 ? a.x - b.x : a.y - b.y));
  const tableRows: string[][] = [];
  let curRow: { x: number; y: number; txt: string }[] = [];
  for (const hs of hitSpans) {
    if (curRow.length === 0 || Math.abs(hs.y - curRow[0].y) < 8) {
      curRow.push(hs);
    } else {
      curRow.sort((a, b) => a.x - b.x);
      tableRows.push(curRow.map((c) => c.txt));
      curRow = [hs];
    }
  }
  if (curRow.length > 0) {
    curRow.sort((a, b) => a.x - b.x);
    tableRows.push(curRow.map((c) => c.txt));
  }

  return {
    imageDataUrl,
    extractedText: hitSpans.map((h) => h.txt).join(' ').replace(/\s+/g, ' ').trim(),
    tableRows,
  };
}

export function paintPageBoxesInPlace(
  sheet: HTMLElement,
  pageNum: number,
  ctx: QiqqaReaderCtx,
  extra: DocExtraUserMeta,
  refreshRightMetadataInPlace: () => void,
  autoFocusBoxId?: string
) {
  const layer = sheet.querySelector<HTMLElement>(`[data-pdf-box-layer="${pageNum}"]`);
  if (!layer) return;
  const rs = ctx.rState;
  const inAnnotMode = rs.toolMode === 'annotation';
  const boxes = extra.boxAnnotations.filter((b) => b.page === pageNum);

  layer.innerHTML = boxes
    .map((b) => {
      const showInteractive = inAnnotMode || Boolean(b.commentAlwaysVisible);
      const bgAlpha = showInteractive ? 0.16 : 0.11;
      const borderCol = b.color || '#0284c7';
      const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
        .map((dir) => `<span class="pdf-box-handle handle-${dir}" data-box-resize="${dir}" data-box-id="${escapeHtml(b.id)}"></span>`)
        .join('');
      return `
        <div
          class="pdf-box-annotation ${showInteractive ? 'interactive' : 'faded-read-mode'}"
          data-box-id="${escapeHtml(b.id)}"
          style="left:${(b.left * 100).toFixed(2)}%;top:${(b.top * 100).toFixed(2)}%;width:${(b.width * 100).toFixed(2)}%;height:${(b.height * 100).toFixed(2)}%;border-color:${escapeHtml(borderCol)};background:${hexToRgba(borderCol, bgAlpha)};"
        >
          ${
            showInteractive
              ? `
            <div class="pdf-box-header" data-box-drag="${escapeHtml(b.id)}" style="border-bottom-color:${hexToRgba(borderCol, 0.45)};">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                p.${b.page}${b.tags.length > 0 ? ` · #${b.tags.map(escapeHtml).join(' #')}` : ''}${b.rating ? ` · ${'★'.repeat(b.rating)}` : ''}
              </span>
              <span style="display:inline-flex;gap:2px;">
                <button class="pdf-box-mini-btn" data-box-pin="${escapeHtml(b.id)}" aria-pressed="${b.commentAlwaysVisible ? 'true' : 'false'}" aria-label="Keep comment visible" title="Toggle Comment always visible">${b.commentAlwaysVisible ? '📌' : '📍'}</button>
                <button class="pdf-box-mini-btn" data-box-info="${escapeHtml(b.id)}" title="Open Qiqqa Edit Annotation Dialog (Tags, 12 Colours, Rating, Follow-up Date)">Info</button>
                <button aria-label="Delete Box Annotation" class="pdf-box-mini-btn danger" data-box-del="${escapeHtml(b.id)}" title="Delete Box Annotation">✕</button>
              </span>
            </div>
            <textarea
              data-box-txt="${escapeHtml(b.id)}"
              style="background:rgba(255,255,255,0.92);color:#0f172a;"
              placeholder="Type notes inside this box (auto-saved)..."
            >${escapeHtml(b.text)}</textarea>
            ${handles}`
              : `
            <button
              class="pdf-box-faded-pill"
              data-box-info="${escapeHtml(b.id)}"
              style="background:${escapeHtml(borderCol)};"
              title="${escapeHtml(b.text || 'Click to view/edit Box Annotation')}"
            >📝${b.text ? ` ${escapeHtml(b.text.slice(0, 18))}` : ''}</button>`
          }
        </div>`;
    })
    .join('');

  renderCalloutLeaders(layer, boxes, inAnnotMode, () => {
    ctx.onMutateDoc(ctx.doc);
    refreshRightMetadataInPlace();
  });

  if (autoFocusBoxId) {
    const ta = layer.querySelector<HTMLTextAreaElement>(`[data-box-txt="${autoFocusBoxId}"]`);
    ta?.focus();
  }

  layer.querySelectorAll<HTMLTextAreaElement>('[data-box-txt]').forEach((ta) => {
    ta.addEventListener('pointerdown', (e) => e.stopPropagation());
    ta.addEventListener('input', () => {
      const b = extra.boxAnnotations.find((x) => x.id === ta.dataset.boxTxt);
      if (b) {
        b.text = ta.value;
        ctx.onMutateDoc(ctx.doc);
      }
    });
    ta.addEventListener('blur', () => refreshRightMetadataInPlace());
  });

  layer.querySelectorAll<HTMLButtonElement>('[data-box-pin]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = extra.boxAnnotations.find((x) => x.id === btn.dataset.boxPin);
      if (b) {
        b.commentAlwaysVisible = !b.commentAlwaysVisible;
        ctx.onMutateDoc(ctx.doc);
        paintPageBoxesInPlace(sheet, pageNum, ctx, extra, refreshRightMetadataInPlace);
      }
    })
  );

  layer.querySelectorAll<HTMLButtonElement>('[data-box-info]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = extra.boxAnnotations.find((x) => x.id === btn.dataset.boxInfo);
      if (!b) return;
      openQiqqaAnnotationEditorDialog({
        doc: ctx.doc,
        box: b,
        onSave: () => {
          ctx.onMutateDoc(ctx.doc);
          paintPageBoxesInPlace(sheet, pageNum, ctx, extra, refreshRightMetadataInPlace);
          refreshRightMetadataInPlace();
        },
        onDelete: () => {
          extra.boxAnnotations = extra.boxAnnotations.filter((x) => x.id !== b.id);
          ctx.onMutateDoc(ctx.doc);
          paintPageBoxesInPlace(sheet, pageNum, ctx, extra, refreshRightMetadataInPlace);
          refreshRightMetadataInPlace();
          ctx.onToast('Deleted Box Annotation');
        },
        onCreateFlashcard: (front, back) => ctx.onCreateFlashcard(ctx.doc, front, back),
      });
    })
  );

  layer.querySelectorAll<HTMLButtonElement>('[data-box-del]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      extra.boxAnnotations = extra.boxAnnotations.filter((x) => x.id !== btn.dataset.boxDel);
      ctx.onMutateDoc(ctx.doc);
      paintPageBoxesInPlace(sheet, pageNum, ctx, extra, refreshRightMetadataInPlace);
      refreshRightMetadataInPlace();
      ctx.onToast('Deleted Box Annotation');
    })
  );

  layer.querySelectorAll<HTMLElement>('[data-box-drag]').forEach((hdr) => {
    hdr.addEventListener('pointerdown', (ev) => {
      if ((ev.target as HTMLElement).closest('button')) return;
      ev.preventDefault();
      ev.stopPropagation();
      const box = extra.boxAnnotations.find((x) => x.id === hdr.dataset.boxDrag);
      const boxEl = hdr.closest<HTMLElement>('.pdf-box-annotation');
      if (!box || !boxEl) return;

      hdr.setPointerCapture(ev.pointerId);
      const sr = sheet.getBoundingClientRect();
      const startX = ev.clientX;
      const startY = ev.clientY;
      const orig = { left: box.left, top: box.top, width: box.width, height: box.height };

      const onMove = (me: PointerEvent) => {
        const dx = (me.clientX - startX) / Math.max(1, sr.width);
        const dy = (me.clientY - startY) / Math.max(1, sr.height);
        if (me.shiftKey) {
          box.width = Math.max(0.06, Math.min(1 - box.left, orig.width + dx));
          box.height = Math.max(0.04, Math.min(1 - box.top, orig.height + dy));
        } else {
          box.left = Math.max(0, Math.min(1 - box.width, orig.left + dx));
          box.top = Math.max(0, Math.min(1 - box.height, orig.top + dy));
        }
        boxEl.style.left = `${(box.left * 100).toFixed(2)}%`;
        boxEl.style.top = `${(box.top * 100).toFixed(2)}%`;
        boxEl.style.width = `${(box.width * 100).toFixed(2)}%`;
        boxEl.style.height = `${(box.height * 100).toFixed(2)}%`;
        syncCalloutLeader(layer, box);
      };
      const onDone = () => {
        hdr.removeEventListener('pointermove', onMove);
        hdr.removeEventListener('pointerup', onDone);
        hdr.removeEventListener('pointercancel', onDone);
        hdr.removeEventListener('lostpointercapture', onDone);
        const snap = capturePdfRegionSnapshotAndText(sheet, pageNum, box);
        if (snap.imageDataUrl) box.imageDataUrl = snap.imageDataUrl;
        if (snap.extractedText) box.extractedText = snap.extractedText;
        ctx.onMutateDoc(ctx.doc);
        refreshRightMetadataInPlace();
      };
      hdr.addEventListener('pointermove', onMove);
      hdr.addEventListener('pointerup', onDone);
      hdr.addEventListener('pointercancel', onDone);
      hdr.addEventListener('lostpointercapture', onDone);
    });
  });

  layer.querySelectorAll<HTMLElement>('[data-box-resize]').forEach((hEl) => {
    hEl.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const dir = hEl.dataset.boxResize!;
      const box = extra.boxAnnotations.find((x) => x.id === hEl.dataset.boxId);
      const boxEl = hEl.closest<HTMLElement>('.pdf-box-annotation');
      if (!box || !boxEl) return;

      hEl.setPointerCapture(ev.pointerId);
      const sr = sheet.getBoundingClientRect();
      const startX = ev.clientX;
      const startY = ev.clientY;
      const orig = { left: box.left, top: box.top, width: box.width, height: box.height };

      const onMove = (me: PointerEvent) => {
        const dx = (me.clientX - startX) / Math.max(1, sr.width);
        const dy = (me.clientY - startY) / Math.max(1, sr.height);
        if (dir.includes('e')) box.width = Math.max(0.05, Math.min(1 - orig.left, orig.width + dx));
        if (dir.includes('s')) box.height = Math.max(0.04, Math.min(1 - orig.top, orig.height + dy));
        if (dir.includes('w')) {
          const nextLeft = Math.max(0, Math.min(orig.left + orig.width - 0.05, orig.left + dx));
          box.width = orig.width + (orig.left - nextLeft);
          box.left = nextLeft;
        }
        if (dir.includes('n')) {
          const nextTop = Math.max(0, Math.min(orig.top + orig.height - 0.04, orig.top + dy));
          box.height = orig.height + (orig.top - nextTop);
          box.top = nextTop;
        }
        boxEl.style.left = `${(box.left * 100).toFixed(2)}%`;
        boxEl.style.top = `${(box.top * 100).toFixed(2)}%`;
        boxEl.style.width = `${(box.width * 100).toFixed(2)}%`;
        boxEl.style.height = `${(box.height * 100).toFixed(2)}%`;
        syncCalloutLeader(layer, box);
      };
      const onDone = () => {
        hEl.removeEventListener('pointermove', onMove);
        hEl.removeEventListener('pointerup', onDone);
        hEl.removeEventListener('pointercancel', onDone);
        hEl.removeEventListener('lostpointercapture', onDone);
        const snap = capturePdfRegionSnapshotAndText(sheet, pageNum, box);
        if (snap.imageDataUrl) box.imageDataUrl = snap.imageDataUrl;
        if (snap.extractedText) box.extractedText = snap.extractedText;
        ctx.onMutateDoc(ctx.doc);
        refreshRightMetadataInPlace();
      };
      hEl.addEventListener('pointermove', onMove);
      hEl.addEventListener('pointerup', onDone);
      hEl.addEventListener('pointercancel', onDone);
      hEl.addEventListener('lostpointercapture', onDone);
    });
  });
}

export function wireSingleSheetOverlayEvents(
  sheet: HTMLElement,
  pNum: number,
  ctx: QiqqaReaderCtx,
  extra: DocExtraUserMeta,
  refreshRightMetadataInPlace: () => void
) {
  const rs = ctx.rState;
  const ov = sheet.querySelector<HTMLCanvasElement>(`[data-pdf-ink-overlay="${pNum}"]`);
  if (!ov || ov.dataset.bound === '1') return;
  ov.dataset.bound = '1';

  let dragging = false;
  let startNorm = { x: 0, y: 0 };
  let curPoints: { x: number; y: number }[] = [];
  let previewBoxEl: HTMLDivElement | null = null;

  const normPt = (e: PointerEvent) => {
    const r = ov.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height))),
    };
  };

  ov.addEventListener('pointerdown', (e) => {
    if (rs.toolMode !== 'ink' && rs.toolMode !== 'annotation' && rs.toolMode !== 'camera') return;
    e.preventDefault();
    dragging = true;
    ov.setPointerCapture(e.pointerId);
    startNorm = normPt(e);
    curPoints = [startNorm];

    if (rs.toolMode === 'annotation' || rs.toolMode === 'camera') {
      previewBoxEl?.remove();
      previewBoxEl = document.createElement('div');
      const col = rs.toolMode === 'camera' ? '#16a34a' : getActiveBoxBorderColor(rs);
      previewBoxEl.className = 'pdf-rubberband-preview';
      previewBoxEl.style.borderColor = col;
      previewBoxEl.style.background = hexToRgba(col, 0.22);
      sheet.appendChild(previewBoxEl);
    }
  });

  ov.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const pt = normPt(e);
    if (rs.toolMode === 'ink') {
      curPoints.push(pt);
      const cssW = ov.clientWidth || sheet.clientWidth || 612;
      const cssH = ov.clientHeight || sheet.clientHeight || 792;
      drawPageInkOverlayInSheet(sheet, extra, pNum, cssW, cssH);
      const dpr = window.devicePixelRatio || 1;
      const c2 = ov.getContext('2d');
      if (c2 && curPoints.length > 1) {
        c2.save();
        c2.scale(dpr, dpr);
        c2.strokeStyle = rs.inkEraseMode ? '#94a3b8' : rs.inkColor;
        c2.lineWidth = rs.inkWidth || 2.6;
        c2.lineCap = 'round';
        c2.lineJoin = 'round';
        c2.beginPath();
        c2.moveTo(curPoints[0].x * cssW, curPoints[0].y * cssH);
        for (const p of curPoints) c2.lineTo(p.x * cssW, p.y * cssH);
        c2.stroke();
        c2.restore();
      }
    } else if (previewBoxEl) {
      const left = Math.min(startNorm.x, pt.x);
      const top = Math.min(startNorm.y, pt.y);
      const width = Math.abs(pt.x - startNorm.x);
      const height = Math.abs(pt.y - startNorm.y);
      previewBoxEl.style.left = `${(left * 100).toFixed(2)}%`;
      previewBoxEl.style.top = `${(top * 100).toFixed(2)}%`;
      previewBoxEl.style.width = `${(width * 100).toFixed(2)}%`;
      previewBoxEl.style.height = `${(height * 100).toFixed(2)}%`;
    }
  });

  const finishOverlayGesture = (e: PointerEvent, cancelled: boolean) => {
    if (!dragging) return;
    dragging = false;
    previewBoxEl?.remove();
    previewBoxEl = null;
    if (cancelled) return;
    const endNorm = normPt(e);
    const cssW = ov.clientWidth || sheet.clientWidth || 612;
    const cssH = ov.clientHeight || sheet.clientHeight || 792;

    if (rs.toolMode === 'ink') {
      extra.inkStrokes = extra.inkStrokes ?? {};
      const list = extra.inkStrokes[pNum] ?? [];
      const eraseSamples = curPoints.length > 0 ? curPoints : [endNorm];
      if (rs.inkEraseMode) {
        extra.inkStrokes[pNum] = list.filter(
          (st) =>
            !st.points.some((p) =>
              eraseSamples.some((ep) => Math.hypot(p.x - ep.x, p.y - ep.y) < 0.036)
            )
        );
      } else if (curPoints.length > 1) {
        list.push({ color: rs.inkColor, width: rs.inkWidth, points: curPoints });
        extra.inkStrokes[pNum] = list;
        rs.page = pNum;
      }
      ctx.onMutateDoc(ctx.doc);
      drawPageInkOverlayInSheet(sheet, extra, pNum, cssW, cssH);
    } else if (rs.toolMode === 'annotation' && rs.boxStyle === 'callout') {
      const anchor = startNorm;
      const moved = Math.hypot(endNorm.x - startNorm.x, endNorm.y - startNorm.y) > 0.03;
      const geom = placeCalloutBox(anchor, moved ? endNorm : null);
      const around = {
        left: Math.max(0, anchor.x - 0.12),
        top: Math.max(0, anchor.y - 0.04),
        width: Math.min(0.24, 1 - Math.max(0, anchor.x - 0.12)),
        height: Math.min(0.08, 1 - Math.max(0, anchor.y - 0.04)),
      };
      const snap = capturePdfRegionSnapshotAndText(sheet, pNum, around);
      const boxId = newId('box');
      extra.boxAnnotations.push({
        id: boxId,
        page: pNum,
        ...geom,
        color: getActiveBoxBorderColor(rs),
        text: '',
        tags: ['callout'],
        commentAlwaysVisible: true,
        suppressImage: false,
        suppressText: false,
        rating: 0,
        followUpDate: '',
        creator: 'Local Researcher',
        extractedText: snap.extractedText,
        imageDataUrl: snap.imageDataUrl,
        createdAt: localYmd(),
        calloutAnchor: { x: anchor.x, y: anchor.y },
      });
      ctx.onMutateDoc(ctx.doc);
      paintPageBoxesInPlace(sheet, pNum, ctx, extra, refreshRightMetadataInPlace, boxId);
      refreshRightMetadataInPlace();
      ctx.onToast(`Added a callout on page ${pNum}. Type the note; drag the dot to re-point it.`);
    } else if (rs.toolMode === 'annotation') {
      const rawW = Math.abs(endNorm.x - startNorm.x);
      const rawH = Math.abs(endNorm.y - startNorm.y);
      const left = Math.min(startNorm.x, endNorm.x);
      const top = Math.min(startNorm.y, endNorm.y);
      const width = rawW < 0.03 ? 0.28 : Math.min(1 - left, rawW);
      const height = rawH < 0.025 ? 0.14 : Math.min(1 - top, rawH);
      const snap = capturePdfRegionSnapshotAndText(sheet, pNum, { left, top, width, height });
      const boxId = newId('box');
      const newBox: PdfBoxAnnotationItem = {
        id: boxId,
        page: pNum,
        left,
        top,
        width,
        height,
        color: getActiveBoxBorderColor(rs),
        text: '',
        tags: [],
        commentAlwaysVisible: false,
        suppressImage: false,
        suppressText: false,
        rating: 0,
        followUpDate: '',
        creator: 'Local Researcher',
        extractedText: snap.extractedText,
        imageDataUrl: snap.imageDataUrl,
        createdAt: localYmd(),
      };
      extra.boxAnnotations.push(newBox);
      ctx.onMutateDoc(ctx.doc);
      paintPageBoxesInPlace(sheet, pNum, ctx, extra, refreshRightMetadataInPlace, boxId);
      refreshRightMetadataInPlace();
      ctx.onToast(`Added a box annotation on page ${pNum}. Type a note inside it or click Info.`);
    } else if (rs.toolMode === 'camera') {
      const rect = {
        left: Math.min(startNorm.x, endNorm.x),
        top: Math.min(startNorm.y, endNorm.y),
        width: Math.max(0.05, Math.abs(endNorm.x - startNorm.x)),
        height: Math.max(0.04, Math.abs(endNorm.y - startNorm.y)),
      };
      const snap = capturePdfRegionSnapshotAndText(sheet, pNum, rect);
      openCameraActionChooserDialog(ctx.doc, pNum, snap, ctx);
    }
  };

  ov.addEventListener('pointerup', (e) => finishOverlayGesture(e, false));
  ov.addEventListener('pointercancel', (e) => finishOverlayGesture(e, true));
}

export function drawPageInkOverlayInSheet(
  sheet: HTMLElement,
  extra: DocExtraUserMeta,
  pageNum: number,
  cssW: number,
  cssH: number
) {
  const ov = sheet.querySelector<HTMLCanvasElement>(`[data-pdf-ink-overlay="${pageNum}"]`);
  if (!ov || cssW <= 0 || cssH <= 0) return;
  const dpr = window.devicePixelRatio || 1;
  ov.width = Math.floor(cssW * dpr);
  ov.height = Math.floor(cssH * dpr);
  ov.style.width = `${Math.floor(cssW)}px`;
  ov.style.height = `${Math.floor(cssH)}px`;
  const ctx2d = ov.getContext('2d');
  if (!ctx2d) return;
  ctx2d.save();
  ctx2d.scale(dpr, dpr);
  ctx2d.clearRect(0, 0, cssW, cssH);
  const strokes = extra.inkStrokes?.[pageNum] ?? [];
  for (const st of strokes) {
    if (st.points.length < 2) continue;
    ctx2d.strokeStyle = st.color;
    ctx2d.lineWidth = st.width || 2.6;
    ctx2d.lineCap = 'round';
    ctx2d.lineJoin = 'round';
    ctx2d.beginPath();
    ctx2d.moveTo(st.points[0].x * cssW, st.points[0].y * cssH);
    for (let i = 1; i < st.points.length; i++) {
      ctx2d.lineTo(st.points[i].x * cssW, st.points[i].y * cssH);
    }
    ctx2d.stroke();
  }
  ctx2d.restore();
}
