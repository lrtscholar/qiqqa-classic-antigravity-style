// Split workspace document pane: PDF/EPUB reader mounted in a split pane.

import {
  invokeDesktop,
  isTauriRuntime,
  studioCasUrl,
  type NativeDocDetailPayload,
  describeReferencesJump,
  findReferencesPage,
} from './bridge';
import { renderEpubChapterHtml } from './epub_reader';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import { type SplitPaneConfig, type SplitWorkspaceHostCtx } from './split_workspace_state';
import { escapeHtml } from './html_util';

export function mountDocSplitPane(
  controlsEl: HTMLElement,
  bodyEl: HTMLElement,
  pane: SplitPaneConfig,
  slotIdx: number,
  ctx: SplitWorkspaceHostCtx,
  rerenderWorkspace: () => void
) {
  const renderDoc = async () => {
    const doc = ctx.docs.find((d) => d.id === pane.docId) || ctx.docs[0];
    if (!doc) {
      controlsEl.innerHTML = '';
      bodyEl.innerHTML = `<div style="padding:24px;color:var(--ink-muted);font-size:13px;">Import a PDF or EPUB in the Library tab to open it here.</div>`;
      return;
    }
    pane.docId = doc.id;
    const total = Math.max(1, doc.page_or_spine_cnt || 1);
    pane.page = Math.max(1, Math.min(total, pane.page));

    controlsEl.innerHTML = `
      <select class="inline-select" data-doc-sel style="max-width:190px;">
        ${ctx.docs
          .map(
            (d) =>
              `<option value="${escapeHtml(d.id)}" ${d.id === doc.id ? 'selected' : ''}>[${d.doc_kind.toUpperCase()}] ${escapeHtml(d.title.slice(0, 32))}</option>`
          )
          .join('')}
      </select>
      <button class="btn" data-dprev aria-label="Previous page" title="Previous page">←</button>
      <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));min-width:54px;text-align:center;" data-dpagelbl>p.${pane.page}/${total}</span>
      <button class="btn" data-dnext aria-label="Next page" title="Next page">→</button>
      <button class="btn" data-dzout aria-label="Zoom out" title="Zoom out">−</button>
      <span style="font-family:var(--font-mono);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${Math.round(pane.zoom * 100)}%</span>
      <button class="btn" data-dzin aria-label="Zoom in" title="Zoom in">+</button>
      <button class="btn" data-drefs title="Jump to this document's References / Bibliography section">Refs</button>
      <button class="btn" data-dclone title="Open this same document in the next pane jumped to References">Clone Refs →</button>
    `;

    // Every page change in this pane goes through here, so Link Pages moves the other panes too.
    const afterPageChange = () => {
      ctx.onPersistState();
      if (ctx.wsState.linkPages) rerenderWorkspace();
      else void renderDoc();
    };

    controlsEl.querySelector<HTMLSelectElement>('[data-doc-sel]')?.addEventListener('change', (e) => {
      pane.docId = (e.target as HTMLSelectElement).value;
      pane.page = 1;
      ctx.onPersistState();
      void renderDoc();
    });
    controlsEl.querySelector('[data-dprev]')?.addEventListener('click', () => {
      pane.page = Math.max(1, pane.page - 1);
      afterPageChange();
    });
    controlsEl.querySelector('[data-dnext]')?.addEventListener('click', () => {
      pane.page = Math.min(total, pane.page + 1);
      afterPageChange();
    });
    controlsEl.querySelector('[data-dzout]')?.addEventListener('click', () => {
      pane.zoom = Math.max(0.6, Number((pane.zoom - 0.15).toFixed(2)));
      ctx.onPersistState();
      void renderDoc();
    });
    controlsEl.querySelector('[data-dzin]')?.addEventListener('click', () => {
      pane.zoom = Math.min(2.6, Number((pane.zoom + 0.15).toFixed(2)));
      ctx.onPersistState();
      void renderDoc();
    });
    controlsEl.querySelector('[data-drefs]')?.addEventListener('click', async () => {
      const lookup = await findReferencesPage(doc.id, total);
      pane.page = lookup.page;
      ctx.onToast(describeReferencesJump(lookup, 'This pane'));
      afterPageChange();
    });
    controlsEl.querySelector('[data-dclone]')?.addEventListener('click', async () => {
      const nextSlot = slotIdx === 0 ? 1 : 0;
      if (ctx.wsState.preset === 'single') ctx.wsState.preset = 'split-v';
      ctx.wsState.panes[nextSlot].kind = 'doc';
      ctx.wsState.panes[nextSlot].docId = doc.id;
      const lookup = await findReferencesPage(doc.id, total);
      ctx.wsState.panes[nextSlot].page = lookup.page;
      ctx.onPersistState();
      ctx.onToast(`Cloned "${doc.title.slice(0, 28)}" · ${describeReferencesJump(lookup, `Pane ${nextSlot + 1}`)}`);
      rerenderWorkspace();
    });

    // Attach two-finger pinch-to-zoom for touchscreen computers!
    let pinchStartDist = 0;
    let pinchStartZoom = pane.zoom;
    bodyEl.ontouchstart = (e) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDist = Math.hypot(dx, dy);
        pinchStartZoom = pane.zoom;
      }
    };
    bodyEl.ontouchmove = (e) => {
      if (e.touches.length === 2 && pinchStartDist > 10) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const ratio = Math.hypot(dx, dy) / pinchStartDist;
        pane.zoom = Math.max(0.6, Math.min(2.6, Number((pinchStartZoom * ratio).toFixed(2))));
        e.preventDefault();
      }
    };
    bodyEl.ontouchend = () => {
      if (pinchStartDist > 0) {
        pinchStartDist = 0;
        void renderDoc();
      }
    };

    const isEpub = doc.doc_kind === 'epub_reflow' || doc.doc_kind === 'epub_fixed';
    if (isEpub) {
      let chTitle = `Chapter ${pane.page}`;
      let chText = doc.abstract_text;
      let chCfi = `/6/${pane.page * 2}!`;
      if (isTauriRuntime()) {
        const detail = await invokeDesktop<NativeDocDetailPayload>('get_document_detail', {
          docId: doc.id,
        });
        if (detail && detail.epub_chapters.length > 0) {
          const ch = detail.epub_chapters[Math.min(pane.page - 1, detail.epub_chapters.length - 1)];
          chTitle = ch.title;
          chText = ch.plain_text;
          chCfi = ch.cfi_prefix;
        }
      }
      bodyEl.innerHTML = `
        <div class="split-doc-scroll">
          <div class="paper-sheet" style="margin:10px auto;">
            <div class="eyebrow">${escapeHtml(doc.title)} · ${escapeHtml(doc.authors_display)} · Ch.${pane.page}/${total}</div>
            ${renderEpubChapterHtml(
              {
                spine_index: pane.page - 1,
                href: `ch${pane.page}.xhtml`,
                title: chTitle,
                plain_text: chText,
                cfi_prefix: chCfi,
              },
              {
                fontFamily: 'serif',
                fontSizePx: Math.round(16 * pane.zoom),
                lineHeight: 1.72,
              }
            )}
          </div>
        </div>`;
      return;
    }

    if (doc.content_blake3 && isTauriRuntime()) {
      bodyEl.innerHTML = `
        <div class="split-doc-scroll" style="text-align:center;">
          <div class="pdf-page-frame" style="margin:10px auto;">
            <canvas class="pdf-canvas-el" data-pdf-canvas></canvas>
            <div class="pdf-text-layer" data-pdf-text></div>
          </div>
        </div>`;
      const canvas = bodyEl.querySelector<HTMLCanvasElement>('[data-pdf-canvas]');
      const textHost = bodyEl.querySelector<HTMLElement>('[data-pdf-text]');
      if (canvas) {
        try {
          const handle = await loadPdfDocument(`split-${pane.id}-${doc.id}`, {
            url: studioCasUrl(doc.content_blake3, 'pdf'),
          });
          const realTotal = handle.numPages;
          const lbl = controlsEl.querySelector('[data-dpagelbl]');
          if (lbl) lbl.textContent = `p.${Math.min(pane.page, realTotal)}/${realTotal}`;
          await renderPdfPageToCanvas(handle.doc, Math.min(pane.page, realTotal), canvas, {
            scale: pane.zoom,
            textLayerHost: textHost,
          });
        } catch {
          bodyEl.innerHTML = `<div class="paper-sheet" style="margin:14px auto;"><h2>${escapeHtml(doc.title)}</h2><p>${escapeHtml(doc.abstract_text)}</p></div>`;
        }
      }
      return;
    }

    bodyEl.innerHTML = `
      <div class="split-doc-scroll">
        <div class="paper-sheet" style="margin:12px auto;font-size:${Math.round(14.5 * pane.zoom)}px;">
          <div class="eyebrow">${escapeHtml(doc.venue)} · ${doc.year} · @${escapeHtml(doc.citekey)} · Page ${pane.page}/${total}</div>
          <h1 style="font-size:20px;">${escapeHtml(doc.title)}</h1>
          <div class="authors">${escapeHtml(doc.authors_display)}</div>
          <p>${escapeHtml(doc.abstract_text)}</p>
          <p style="font-size:12px;color:var(--ink-muted);border-top:1px solid var(--border-hairline);padding-top:10px;">
            Import or attach a local PDF/EPUB file to stream high-DPI pages and selectable text layers directly inside this split pane.
          </p>
        </div>
      </div>`;
  };

  void renderDoc();
}

// ── 2. Independent Notes Split Pane ──
