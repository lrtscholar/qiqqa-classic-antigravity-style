// Local CPU OCR for scanned PDF pages: the scanned-page banner, the OCR run and the toolbar OCR menu.
import { loadDeepOcrSettings } from './deep_ocr';
import { injectOcrWordsIntoTextLayer, renderPdfPageToCanvas, runLocalCanvasOcr } from './pdf_reader';
import { openPopupBelowButton } from './qiqqa_widgets';
import { openDeepOcrDialog } from './qiqqa_reader_deep_ocr';
import type { ReaderSession } from './qiqqa_reader_types';

export function renderOcrBannerIfNeeded(rv: ReaderSession) {
  const { container, ctx, rs, extra, isEpub, hasPdfPayload } = rv;
  const slot = container.querySelector<HTMLElement>('#pr-ocr-banner-slot');
  if (!slot) return;
  const hasOcrForCurrent = Boolean(extra.ocrPages?.[rs.page]?.words?.length);
  const currentIsScanned = rv.zeroTextPages.has(rs.page) || (rs.detectedScannedPdf && !hasOcrForCurrent);
  if (!currentIsScanned || hasOcrForCurrent || isEpub || !hasPdfPayload) {
    slot.innerHTML = '';
    return;
  }
  slot.innerHTML = `
    <div class="pdf-ocr-banner">
      <span><strong>Scanned / Image-Only Page Detected</strong> — No embedded text layer on Page ${rs.page}. Run 100% local CPU OCR to enable text highlighting &amp; search.</span>
      <div style="display:inline-flex;gap:6px;flex-wrap:wrap;">
        <button class="aug-small-btn primary" id="pr-banner-ocr-page">${rs.ocrRunning ? 'Running Local OCR…' : `Run Local OCR (Page ${rs.page})`}</button>
        <button class="aug-small-btn" id="pr-banner-ocr-all" ${rs.ocrRunning ? 'disabled' : ''}>OCR Entire PDF (${rv.totalPages}p)</button>
        <button class="aug-small-btn" id="pr-banner-box-tool">Switch to Box Note</button>
      </div>
    </div>
  `;
  slot.querySelector('#pr-banner-ocr-page')?.addEventListener('click', () => void triggerLocalOcr(rv, 'page'));
  slot.querySelector('#pr-banner-ocr-all')?.addEventListener('click', () => void triggerLocalOcr(rv, 'all'));
  slot.querySelector('#pr-banner-box-tool')?.addEventListener('click', () => {
    rs.toolMode = 'annotation';
    ctx.onRerender();
  });
}

export async function triggerLocalOcr(rv: ReaderSession, scope: 'page' | 'all') {
  const { container, ctx, doc, rs, extra } = rv;
  if (!rv.loadedPdfProxy || rs.ocrRunning) return;
  rs.ocrRunning = true;
  renderOcrBannerIfNeeded(rv);
  const ocrBtnCap = container.querySelector('#pr-btn-ocr .aug-btn-caption');
  if (ocrBtnCap) ocrBtnCap.textContent = 'OCR…';

  try {
    const pagesToRun =
      scope === 'all'
        ? Array.from({ length: rv.loadedPdfProxy.numPages }, (_, i) => i + 1)
        : [rs.page];
    let totalRecognizedWords = 0;

    for (const pNum of pagesToRun) {
      ctx.onToast(`Running local CPU OCR on Page ${pNum} of ${rv.loadedPdfProxy.numPages}…`);
      // Render crisp 2.0x offscreen canvas so small academic fonts recognize cleanly!
      const offCanvas = document.createElement('canvas');
      await renderPdfPageToCanvas(rv.loadedPdfProxy, pNum, offCanvas, {
        scale: 2.0,
        rotation: rs.rotationDeg,
      });
      const ocrData = await runLocalCanvasOcr(offCanvas);
      extra.ocrPages = extra.ocrPages ?? {};
      extra.ocrPages[pNum] = ocrData;
      totalRecognizedWords += ocrData.words.length;

      // Immediately inject selectable OCR words into all live page sheets (primary & split secondary)!
      container
        .querySelectorAll<HTMLElement>(`[data-page-sheet="${pNum}"]`)
        .forEach((liveSheet) => {
          const liveTl = liveSheet.querySelector<HTMLElement>(`[data-pdf-text-layer="${pNum}"]`);
          if (liveTl) {
            const sr = liveSheet.getBoundingClientRect();
            injectOcrWordsIntoTextLayer(liveTl, ocrData, sr.width || 612, sr.height || 792);
            liveTl.style.pointerEvents =
              (rs.toolMode === 'select' || rs.toolMode === 'highlight') && !rs.highlightEraseMode
                ? 'auto'
                : 'none';
          }
        });
    }

    const cumulativePages = Object.keys(extra.ocrPages ?? {})
      .map((k) => Number(k))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
    const cumulativeOcrText = cumulativePages
      .map((p) => extra.ocrPages?.[p]?.text || '')
      .filter(Boolean)
      .join('\n\n');

    if (scope === 'all' || cumulativePages.length >= rv.loadedPdfProxy.numPages) {
      doc.ocr_status = 'ocr_done';
    }
    ctx.onMutateDoc(doc);
    if (cumulativeOcrText) {
      ctx.onMarkOcrComplete?.(doc, cumulativeOcrText);
    }
    ctx.onToast(
      totalRecognizedWords > 0
        ? `✓ Local OCR recognized ${totalRecognizedWords} words — select any text to highlight or search.`
        : 'Local OCR finished (0 printed words detected on page image)'
    );
  } catch (err) {
    ctx.onToast(`Local OCR error: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    rs.ocrRunning = false;
    if (ocrBtnCap) ocrBtnCap.textContent = 'OCR';
    renderOcrBannerIfNeeded(rv);
  }
}

// Optional Deep OCR (local PaddleOCR-VL via llama.cpp / Ollama); listed only once turned on.
export function deepOcrMenuItems(rv: ReaderSession) {
  const { ctx, doc, rs, extra } = rv;
  if (!loadDeepOcrSettings().enabled || !rv.loadedPdfProxy) return [];
  const pdf = rv.loadedPdfProxy;
  return [
    {
      label: `Deep OCR Page ${rs.page} to Markdown (tables, formulas, charts)…`,
      iconName: 'sparkles' as const,
      onClick: () =>
        openDeepOcrDialog({
          doc,
          extra,
          pdf,
          page: rs.page,
          rotationDeg: rs.rotationDeg,
          onMutateDoc: (d) => ctx.onMutateDoc(d),
          onClipToNote: ctx.onClipToNote,
          onToast: ctx.onToast,
        }),
    },
  ];
}

export function wireOcrButton(rv: ReaderSession) {
  const { container, ctx, rs, isEpub, hasPdfPayload } = rv;
  const btnOcr = container.querySelector<HTMLElement>('#pr-btn-ocr');
  btnOcr?.addEventListener('click', () => {
    if (isEpub || !hasPdfPayload) {
      ctx.onToast('Local OCR applies to PDF pages.');
      return;
    }
    openPopupBelowButton(btnOcr, [
      { kind: 'header', label: 'Local CPU Optical Character Recognition (OCR)' },
      {
        label: `Run Local OCR on Current Page (p.${rs.page})`,
        iconName: 'sparkles',
        onClick: () => void triggerLocalOcr(rv, 'page'),
      },
      {
        label: `Run Local OCR on Entire PDF (${rv.totalPages} pages)`,
        iconName: 'sparkles',
        onClick: () => void triggerLocalOcr(rv, 'all'),
      },
      ...deepOcrMenuItems(rv),
    ]);
  });
}
