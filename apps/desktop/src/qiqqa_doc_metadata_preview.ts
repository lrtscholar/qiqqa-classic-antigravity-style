// DocumentMetadataControlsPanel Preview tab: lazy multi-page PDF.js grid (1-, 2- and 4-up) and page jumps.

import { studioCasUrl, isTauriRuntime } from './bridge';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import { escapeHtml, html, setHtml } from './html_util';
import { getOrBuildSyntheticPdfBytes } from './synthetic_pdf';
import type { DmPanelCtx } from './qiqqa_doc_metadata_panel';

export function wireDmPreviewTab(dc: DmPanelCtx) {
  const { host, doc, pState, cb, hostWithCleanup, renderToken, previewCols, extra, docHighlights, annotatedPageSet, estTotalPages } = dc;
  const scrollGrid = host.querySelector<HTMLElement>('#dm-preview-scroll-grid');
  const jumpIn = host.querySelector<HTMLInputElement>('#dm-prev-jump');
  const totalLbl = host.querySelector<HTMLElement>('#dm-prev-total-lbl');

  if (scrollGrid) {
    let currentTotalPages = estTotalPages;

    const setActiveCardInPlace = (p: number, notifySelect = false) => {
      const clamped = Math.max(1, Math.min(currentTotalPages, p));
      pState.previewPage = clamped;
      if (jumpIn && document.activeElement !== jumpIn) {
        jumpIn.value = String(clamped);
      }
      scrollGrid.querySelectorAll<HTMLElement>('[data-dm-page-card]').forEach((c) => {
        c.classList.toggle('active', Number(c.dataset.dmPageCard) === clamped);
      });
      if (notifySelect) {
        cb.onSelectPreviewPage?.(clamped);
      }
    };

    const scrollToPreviewCard = (p: number, smooth = true) => {
      const clamped = Math.max(1, Math.min(currentTotalPages, p));
      setActiveCardInPlace(clamped, true);
      const card = scrollGrid.querySelector<HTMLElement>(`[data-dm-page-card="${clamped}"]`);
      if (card) {
        card.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
      }
    };

    const commitJumpInput = () => {
      if (!jumpIn) return;
      const n = Number(jumpIn.value);
      if (Number.isFinite(n) && n >= 1) {
        scrollToPreviewCard(Math.round(n), true);
      } else {
        jumpIn.value = String(pState.previewPage || 1);
      }
    };
    jumpIn?.addEventListener('change', commitJumpInput);
    jumpIn?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitJumpInput();
      }
    });

    const buildPageList = (totalP: number): number[] => {
      if (pState.previewFilterAnnotated && annotatedPageSet.size > 0) {
        return Array.from(annotatedPageSet)
          .filter((p) => p >= 1 && p <= totalP)
          .sort((a, b) => a - b);
      }
      const arr: number[] = [];
      for (let p = 1; p <= totalP; p++) arr.push(p);
      return arr;
    };

    const renderCardsIntoGrid = (totalP: number, kind: 'pdf' | 'epub') => {
      currentTotalPages = Math.max(1, totalP);
      if (totalLbl) totalLbl.textContent = `/ ${currentTotalPages}`;
      const pages = buildPageList(currentTotalPages);

      scrollGrid.innerHTML = pages
        .map((p) => {
          const pHls = docHighlights.filter((h) => h.page === p);
          const pBoxes = extra.boxAnnotations.filter((b) => b.page === p);
          const pInks = extra.inkStrokes?.[p]?.length ?? 0;
          const annCnt = pHls.length + pBoxes.length + (pInks > 0 ? 1 : 0);
          const hlOverlays = pHls
            .flatMap((h) =>
              h.rects.map(
                (r) =>
                  `<div class="dm-preview-mini-hl" style="left:${(r.left * 100).toFixed(1)}%;top:${(r.top * 100).toFixed(1)}%;width:${(r.width * 100).toFixed(1)}%;height:${(r.height * 100).toFixed(1)}%;background:${escapeHtml(h.color)};"></div>`
              )
            )
            .join('');
          const boxOverlays = pBoxes
            .map(
              (b) =>
                `<div class="dm-preview-mini-box" style="left:${(b.left * 100).toFixed(1)}%;top:${(b.top * 100).toFixed(1)}%;width:${(b.width * 100).toFixed(1)}%;height:${(b.height * 100).toFixed(1)}%;border-color:${escapeHtml(b.color)};"></div>`
            )
            .join('');

          return `
            <div
              class="dm-preview-page-card ${p === (pState.previewPage || 1) ? 'active' : ''}"
              data-dm-page-card="${p}"
              title="${kind === 'epub' ? 'Chapter' : 'Page'} ${p} of ${currentTotalPages} — Click to select/jump, Double-click (or click Open ↗) to open in Reader"
            >
              <div class="dm-preview-canvas-stage">
                ${
                  kind === 'pdf'
                    ? `<canvas data-dm-page-canvas="${p}"></canvas>${hlOverlays}${boxOverlays}`
                    : `<div style="padding:10px 8px;text-align:left;font-size:${previewCols === 4 ? '8.5px' : '10.5px'};line-height:1.35;color:#1e293b;width:100%;height:100%;overflow:hidden;background:#fffdf8;">
                        <div style="font-weight:700;color:#0f172a;margin-bottom:4px;border-bottom:1px solid #e2e8f0;padding-bottom:3px;">Ch. ${p}</div>
                        <div style="font-weight:600;margin-bottom:4px;">${escapeHtml(doc.title.slice(0, 48))}</div>
                        <div style="color:#475569;">${escapeHtml((doc.abstract_text || 'Reflowable EPUB 3 chapter section.').slice(0, previewCols === 4 ? 55 : 140))}</div>
                      </div>`
                }
              </div>
              <div class="dm-preview-card-footer">
                <span>${kind === 'epub' ? `ch.${p}` : `p.${p}`}${annCnt > 0 ? ` · ★${annCnt}` : ''}</span>
                <button class="dm-preview-open-pill" data-dm-open-p="${p}" title="Open Reader at ${kind === 'epub' ? 'chapter' : 'page'} ${p}">Open ↗</button>
              </div>
            </div>`;
        })
        .join('');

      scrollGrid.querySelectorAll<HTMLElement>('[data-dm-page-card]').forEach((card) => {
        const p = Number(card.dataset.dmPageCard) || 1;
        card.addEventListener('click', (ev) => {
          if ((ev.target as HTMLElement).closest('[data-dm-open-p]')) return;
          setActiveCardInPlace(p, true);
        });
        card.addEventListener('dblclick', () => {
          setActiveCardInPlace(p, false);
          cb.onOpenDocAtPage?.(doc.id, p);
        });
      });

      scrollGrid.querySelectorAll<HTMLButtonElement>('[data-dm-open-p]').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const p = Number(btn.dataset.dmOpenP) || 1;
          setActiveCardInPlace(p, false);
          cb.onOpenDocAtPage?.(doc.id, p);
        });
      });

      if ((pState.previewPage || 1) > 1) {
        const initCard = scrollGrid.querySelector<HTMLElement>(
          `[data-dm-page-card="${pState.previewPage}"]`
        );
        if (initCard) {
          scrollGrid.scrollTop = Math.max(0, initCard.offsetTop - 8);
        }
      }
    };

    // Scroll-spy so scrolling down through pages automatically tracks the current visible page
    let rafScroll = false;
    scrollGrid.addEventListener(
      'scroll',
      () => {
        if (rafScroll) return;
        rafScroll = true;
        window.requestAnimationFrame(() => {
          rafScroll = false;
          if (!scrollGrid.isConnected) return;
          const gRect = scrollGrid.getBoundingClientRect();
          const probeY = gRect.top + Math.min(90, gRect.height * 0.25);
          let bestP = pState.previewPage || 1;
          let bestDist = Infinity;
          scrollGrid.querySelectorAll<HTMLElement>('[data-dm-page-card]').forEach((c) => {
            const r = c.getBoundingClientRect();
            const d =
              probeY >= r.top && probeY <= r.bottom
                ? 0
                : Math.min(Math.abs(r.top - probeY), Math.abs(r.bottom - probeY));
            if (d < bestDist) {
              bestDist = d;
              bestP = Number(c.dataset.dmPageCard) || 1;
            }
          });
          if (bestP !== pState.previewPage) {
            setActiveCardInPlace(bestP, false);
          }
        });
      },
      { passive: true }
    );

    const isSeedDemo = doc.id.startsWith('doc-');
    const hasPdfBytes =
      doc.doc_kind === 'pdf' &&
      Boolean(doc.localPdfBytes || (isTauriRuntime() && doc.content_blake3) || isSeedDemo);

    if (hasPdfBytes) {
      renderCardsIntoGrid(estTotalPages, 'pdf');
      const src = doc.localPdfBytes
        ? { data: doc.localPdfBytes, password: extra.pdfPassword }
        : isTauriRuntime() && doc.content_blake3
          ? {
              url: studioCasUrl(doc.content_blake3, 'pdf'),
              blake3: doc.content_blake3,
              ext: 'pdf',
              password: extra.pdfPassword,
            }
          : { data: getOrBuildSyntheticPdfBytes(doc), password: extra.pdfPassword };

      let disposed = false;
      let io: IntersectionObserver | null = null;
      hostWithCleanup.__dmPrevCleanup = () => {
        disposed = true;
        io?.disconnect();
        io = null;
      };

      void loadPdfDocument(`mini-${doc.id}`, src)
        .then((h) => {
          if (disposed || hostWithCleanup.__dmPrevToken !== renderToken || !scrollGrid.isConnected) {
            return;
          }
          if (h.numPages !== currentTotalPages) {
            renderCardsIntoGrid(h.numPages, 'pdf');
          }
          const targetScale = previewCols === 1 ? 0.62 : previewCols === 2 ? 0.38 : 0.25;
          const renderedSet = new Set<number>();
          const renderingSet = new Set<number>();

          const hydrateThumb = async (pNum: number) => {
            if (disposed || renderedSet.has(pNum) || renderingSet.has(pNum)) return;
            const cv = scrollGrid.querySelector<HTMLCanvasElement>(`[data-dm-page-canvas="${pNum}"]`);
            if (!cv) return;
            renderingSet.add(pNum);
            try {
              await renderPdfPageToCanvas(h.doc, pNum, cv, { scale: targetScale });
              renderedSet.add(pNum);
            } catch {
              // ignore cancelled canvas render
            } finally {
              renderingSet.delete(pNum);
            }
          };

          // Immediately render initial visible batch for instant perceived speed
          const eagerCount = previewCols === 4 ? 12 : previewCols === 2 ? 6 : 3;
          const startPage = Math.max(1, pState.previewPage || 1);
          const allCards = Array.from(scrollGrid.querySelectorAll<HTMLElement>('[data-dm-page-card]'));
          const startIdx = Math.max(
            0,
            allCards.findIndex((c) => Number(c.dataset.dmPageCard) >= startPage)
          );
          for (const c of allCards.slice(startIdx, startIdx + eagerCount)) {
            void hydrateThumb(Number(c.dataset.dmPageCard) || 1);
          }

          if (typeof IntersectionObserver !== 'undefined') {
            io = new IntersectionObserver(
              (entries) => {
                for (const ent of entries) {
                  if (ent.isIntersecting) {
                    const pNum = Number((ent.target as HTMLElement).dataset.dmPageCard) || 1;
                    void hydrateThumb(pNum);
                  }
                }
              },
              { root: scrollGrid, rootMargin: '420px 0px' }
            );
            allCards.forEach((c) => io?.observe(c));
          }
        })
        .catch((err: unknown) => {
          if (disposed) return;
          // Say why the page previews stay blank instead of leaving empty cards.
          const note = document.createElement('p');
          note.setAttribute('role', 'status');
          note.className = 'dm-preview-error';
          note.style.cssText = 'margin:6px;font-size:12px;color:var(--accent-danger);';
          note.textContent = `Could not open this PDF for page previews: ${err instanceof Error ? err.message : String(err)}`;
          scrollGrid.prepend(note);
        });
    } else if (doc.doc_kind.startsWith('epub')) {
      renderCardsIntoGrid(estTotalPages, 'epub');
    } else {
      scrollGrid.className = 'dm-preview-scroll-grid cols-1';
      setHtml(scrollGrid, html`
        <div style="padding:14px;background:var(--q-surface);border:1px solid var(--q-veryverydark);border-radius:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.5;">
          <div style="font-weight:700;margin-bottom:4px;">${doc.title}</div>
          <div style="color:var(--q-muted);margin-bottom:8px;">${doc.authors_display} (${doc.year ?? 'n.d.'})</div>
          <div style="margin-bottom:10px;">${doc.abstract_text || 'Bibliographic reference record without an attached local PDF yet.'}</div>
          ${
            cb.onAttachFileToVanilla
              ? html`<button class="aug-small-btn primary" id="dm-prev-attach-vanilla" style="width:100%;">Attach Local PDF / EPUB…</button>`
              : ''
          }
        </div>`);
      scrollGrid.querySelector('#dm-prev-attach-vanilla')?.addEventListener('click', () => {
        cb.onAttachFileToVanilla?.(doc);
      });
    }
  }
}
