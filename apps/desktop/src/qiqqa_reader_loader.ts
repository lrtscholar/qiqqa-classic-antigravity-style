// Loads the PDF stream into the primary and split stages and tracks observers/timers per render.
import { isTauriRuntime, studioCasUrl } from './bridge';
import { pdfPageWarning, pdfRevision, recordPdfPages } from './pdf_file_details';
import { clearPendingEvidence, evidenceTarget } from './reader_evidence';
import { loadPdfDocument } from './pdf_reader';
import { escapeHtml } from './qiqqa_widgets';
import { getOrBuildSyntheticPdfBytes } from './synthetic_pdf';
import { refreshRightMetadataInPlace } from './qiqqa_reader_nav';
import { renderOcrBannerIfNeeded } from './qiqqa_reader_ocr';
import { paintSearchHighlightsOnSheet } from './qiqqa_reader_search';
import { renderContinuousPdfPlaceholdersHtml, setupLazyPdfViewport } from './qiqqa_reader_stage';
import { wireReaderPdfExtras } from './reader_pdf_extras';
import type { QiqqaReaderCtx, ReaderSession, StageCleanupGroup } from './qiqqa_reader_types';

const activeReaderCleanupGroups = new Set<StageCleanupGroup>();

function disposeCleanupGroup(grp: StageCleanupGroup) {
  grp.disposed = true;
  for (const ob of grp.observers) ob.disconnect();
  for (const ro of grp.resizeObservers) ro.disconnect();
  for (const tm of grp.timers) window.clearTimeout(tm);
  grp.abort.abort();
  for (const fn of grp.disposers.splice(0)) {
    try {
      fn();
    } catch {
      // a failing disposer must not keep the others from running
    }
  }
  activeReaderCleanupGroups.delete(grp);
}

export function cleanupStageObservers(container: HTMLElement) {
  for (const grp of Array.from(activeReaderCleanupGroups)) {
    if (grp.container === container || !grp.container.isConnected) {
      disposeCleanupGroup(grp);
    }
  }
}

/** A source jump can precede loading the PDF page tree or EPUB spine.
 * Never substitute the last page or chapter for the requested location. */
export function showMissingReaderLocation(container: HTMLElement, ctx: QiqqaReaderCtx) {
  const target = evidenceTarget(ctx.libraryId, ctx.doc);
  const message = pdfPageWarning(ctx.doc, { page: ctx.rState.page, pdfId: target.pdfId });
  if (!message) return false;
  clearPendingEvidence(target);
  const warning = document.createElement('p');
  warning.setAttribute('role', 'alert');
  warning.textContent = message;
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'aug-small-btn';
  open.textContent = ctx.doc.doc_kind.startsWith('epub') ? 'Open EPUB at chapter 1' : 'Open PDF at page 1';
  open.addEventListener('click', () => {
    ctx.rState.page = 1;
    ctx.rState.epubChapterIdx = 0;
    ctx.rState.visitedHistory = [1];
    ctx.rState.visitedCursor = 0;
    ctx.onRerender();
  });
  container.replaceChildren(warning, open);
  return true;
}

export function mountPdfStream(rv: ReaderSession) {
  const { container, ctx, doc, rs, extra } = rv;
  const revision = pdfRevision(ctx.libraryId, doc);
  const current = () => revision === rs.browserPdfRevision && revision === pdfRevision(ctx.libraryId, doc);
  // The CAS hash is authoritative even if an earlier tool populated a byte buffer.
  const pdfSource = isTauriRuntime() && doc.content_blake3
    ? { url: studioCasUrl(doc.content_blake3, 'pdf'), blake3: doc.content_blake3, ext: 'pdf', password: extra.pdfPassword }
    : { data: doc.localPdfBytes ?? getOrBuildSyntheticPdfBytes(doc), password: extra.pdfPassword };

  const cleanupGroup: StageCleanupGroup = {
    container,
    disposed: false,
    observers: [],
    resizeObservers: [],
    timers: [],
    abort: new AbortController(),
    disposers: [],
  };
  activeReaderCleanupGroups.add(cleanupGroup);

  void loadPdfDocument(`reader-v8-${doc.id}-${extra.pdfPassword || ''}`, pdfSource)
    .then(async (handle) => {
      if (cleanupGroup.disposed || !container.isConnected || !current()) return;
      rv.loadedPdfProxy = handle.doc;
      if (revision) {
        rs.browserPdfPages = handle.numPages;
        recordPdfPages(doc, handle.numPages);
        if (showMissingReaderLocation(container, ctx)) return;
        rs.page = Math.max(1, rs.page);
        rs.secondaryPage = Math.min(handle.numPages, Math.max(1, rs.secondaryPage));
        const page = container.querySelector<HTMLInputElement>('#pr-page-input');
        if (page) page.value = String(rs.page);
      }
      if (rv.totalPages !== handle.numPages) {
        // Rendering a stored PDF must not turn a passive reader into a catalog writer.
        if (!doc.browserStoredPdf) doc.page_or_spine_cnt = handle.numPages;
        rv.totalPages = handle.numPages;
        const totLbl = container.querySelector('#pr-total-pages-lbl');
        if (totLbl) totLbl.textContent = `/ ${handle.numPages}`;
        const hostEl = container.querySelector<HTMLElement>('#pr-pages-host');
        if (hostEl && rs.continuousScroll && hostEl.querySelectorAll('[data-page-sheet]').length !== handle.numPages) {
          hostEl.innerHTML = renderContinuousPdfPlaceholdersHtml(rs, handle.numPages, 'primary');
        }
        const secHostEl = container.querySelector<HTMLElement>('#pr-pages-host-secondary');
        if (secHostEl && secHostEl.querySelectorAll('[data-page-sheet]').length !== handle.numPages) {
          secHostEl.innerHTML = renderContinuousPdfPlaceholdersHtml(rs, handle.numPages, 'secondary');
        }
      }

      const priStage = container.querySelector<HTMLElement>('#pr-stage');
      if (priStage) {
        rv.primaryViewportCtrl = await setupLazyPdfViewport({
          stageEl: priStage,
          pdfDoc: handle.doc,
          pane: 'primary',
          ctx,
          extra,
          cleanupGroup,
          refreshRightMetadataInPlace: () => refreshRightMetadataInPlace(rv),
          paintSearchHighlightsOnSheet: (sheet, pageNum) => paintSearchHighlightsOnSheet(rv, sheet, pageNum),
          onPageChanged: (p) => {
            renderOcrBannerIfNeeded(rv);
            rv.onPageShown?.(p);
          },
          onPageHydratedInfo: (pNum, textItemCount) => {
            if (textItemCount === 0 && !extra.ocrPages?.[pNum]?.words?.length) {
              rv.zeroTextPages.add(pNum);
              if (pNum === rs.page) {
                rs.detectedScannedPdf = true;
                renderOcrBannerIfNeeded(rv);
              }
            }
          },
          onScaleUpdated: (appliedScale) => {
            const lbl = container.querySelector('#pr-zoom-pct-lbl');
            if (lbl) lbl.textContent = `${Math.round(appliedScale * 100)}%`;
          },
          initialPage: rs.page,
        });
      }

      const secStage = container.querySelector<HTMLElement>('#pr-stage-secondary');
      if (current() && secStage && !cleanupGroup.disposed && container.isConnected) {
        rv.secondaryViewportCtrl = await setupLazyPdfViewport({
          stageEl: secStage,
          pdfDoc: handle.doc,
          pane: 'secondary',
          ctx,
          extra,
          cleanupGroup,
          refreshRightMetadataInPlace: () => refreshRightMetadataInPlace(rv),
          paintSearchHighlightsOnSheet: (sheet, pageNum) => paintSearchHighlightsOnSheet(rv, sheet, pageNum),
          initialPage: rs.secondaryPage,
        });
      }
      if (current() && !cleanupGroup.disposed && container.isConnected) wireReaderPdfExtras(rv, handle.doc, cleanupGroup);
    })
    .catch((err) => {
      if (cleanupGroup.disposed || !container.isConnected || !current()) return;
      const hostEl = container.querySelector<HTMLElement>('#pr-pages-host');
      if (hostEl) {
        const msg = err instanceof Error ? err.message : String(err);
        const isPwd = /password/i.test(msg);
        hostEl.innerHTML = `
          <div class="is-a48d02f">
            <h3 class="is-770b15b">${isPwd ? '🔒 Password-Protected PDF' : '⚠ Could Not Render PDF Stream'}</h3>
            <p class="is-03bfbe1">${escapeHtml(msg)}</p>
            ${
              isPwd
                ? `<div class="is-612952c">
                    <input type="password" id="pr-err-pwd" placeholder="Enter PDF password…" class="is-b6a32d6" />
                    <button class="aug-small-btn primary" id="pr-err-unlock">Unlock PDF</button>
                  </div>`
                : ''
            }
            <div class="is-3de8f98">
              <button class="aug-small-btn primary" id="pr-err-retry">Retry Loading PDF</button>
              ${ctx.onAttachFileToVanilla ? `<button class="aug-small-btn" id="pr-err-attach">Attach / Re-link Local PDF…</button>` : ''}
            </div>
          </div>
        `;
        hostEl.querySelector('#pr-err-unlock')?.addEventListener('click', () => {
          const pw = (hostEl.querySelector('#pr-err-pwd') as HTMLInputElement | null)?.value || '';
          extra.pdfPassword = pw;
          ctx.onMutateDoc(doc);
          ctx.onRerender();
        });
        hostEl.querySelector('#pr-err-retry')?.addEventListener('click', () => ctx.onRerender());
        hostEl.querySelector('#pr-err-attach')?.addEventListener('click', () => ctx.onAttachFileToVanilla?.(doc));
      }
    });
}
