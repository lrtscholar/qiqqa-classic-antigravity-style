// Split workspace document pane: PDF/EPUB reader mounted in a split pane.

import {
  invokeDesktopOrThrow,
  isTauriRuntime,
  type NativeDocDetailPayload,
  describeReferencesJump,
  findReferencesPage,
} from './bridge';
import { renderEpubChapterHtml } from './epub_reader';
import { renderPdfPageToCanvas, type LoadedPdfHandle } from './pdf_reader';
import { activePdfId, pdfRevision, recordPdfPages } from './pdf_file_details';
import { loadSavedReaderPdf } from './saved_reader_pdf';
import { type SplitPaneConfig, type SplitWorkspaceHostCtx } from './split_workspace_state';
import { html, rawHtml, setHtml } from './html_util';

export function mountDocSplitPane(
  controlsEl: HTMLElement,
  bodyEl: HTMLElement,
  pane: SplitPaneConfig,
  slotIdx: number,
  ctx: SplitWorkspaceHostCtx,
  rerenderWorkspace: () => void,
  isPopOutWindow = false,
) {
  let rendering = 0;
  let loaded: { revision: string; handle: LoadedPdfHandle } | undefined;
  const renderDoc = async () => {
    const version = ++rendering;
    const current = () => version === rendering && bodyEl.isConnected;
    const doc = ctx.docs.find((d) => d.id === pane.docId) || ctx.docs[0];
    if (!doc) {
      controlsEl.replaceChildren();
      setHtml(bodyEl, html`<div class="is-784f86b">Import a PDF or EPUB in the Library tab to open it here.</div>`);
      return;
    }
    pane.docId = doc.id;
    const isEpub = doc.doc_kind === 'epub_reflow' || doc.doc_kind === 'epub_fixed';
    const file = activePdfId(doc), revision = pdfRevision(ctx.libraryId, doc);
    let chapters = doc.epubChapters;
    let pdf: LoadedPdfHandle | undefined;
    let failure = '';
    try {
      if (file && revision) {
        if (loaded?.revision !== revision) {
          setHtml(bodyEl, html`<p role="status">Opening the selected PDF…</p>`);
          const { handle } = await loadSavedReaderPdf(ctx.libraryId, doc.id, file, ctx.passwordFor);
          if (!current()) return;
          if (revision !== pdfRevision(ctx.libraryId, doc)) return void renderDoc();
          loaded = { revision, handle };
          recordPdfPages(doc, handle.numPages);
        }
        pdf = loaded.handle;
      } else if (isEpub && !chapters?.length && isTauriRuntime()) {
        setHtml(bodyEl, html`<p role="status">Loading chapters…</p>`);
        const detail = await invokeDesktopOrThrow<NativeDocDetailPayload>('get_document_detail', { docId: doc.id });
        if (!current()) return;
        if (detail?.document?.id === doc.id && detail.document.library_id === ctx.libraryId &&
            detail.document.content_blake3 === doc.content_blake3) chapters = detail.epub_chapters;
      }
    } catch (error) {
      if (!current()) return;
      failure = error instanceof Error ? error.message : 'The saved file could not be read.';
    }
    if (isEpub && !chapters?.length && !failure) failure = 'This book has no readable chapters. Reopen it in the library.';
    const total = pdf?.numPages ?? chapters?.length ?? Math.max(1, doc.page_or_spine_cnt || 1);
    if (pane.page > total && !failure) {
      if (pdf) failure = `Page ${pane.page} is outside this PDF. The last page is ${total}.`;
      else if (isEpub) failure = `Chapter ${pane.page} is outside this EPUB. The last chapter is ${total}.`;
      else pane.page = total;
    }
    const focused = controlsEl.contains(document.activeElement)
      ? ['doc-sel', 'dprev', 'dnext', 'dzout', 'dzin', 'drefs'].find((d) => document.activeElement?.hasAttribute('data-' + d))
      : undefined;

    setHtml(controlsEl, html`
      <select class="is-2089d52 inline-select" data-doc-sel aria-label="Document in pane ${slotIdx + 1}" title="${doc.title}">
        ${ctx.docs
          .map(
            (d) =>
              html`<option value="${d.id}" ${d.id === doc.id ? 'selected' : ''}>[${d.doc_kind.toUpperCase()}] ${d.title.slice(0, 32)}</option>`
          )
          }
      </select>
      <button class="btn" data-dprev aria-label="Previous page" title="Previous page" ${pane.page <= 1 || failure ? 'disabled' : ''}>←</button>
      <span class="is-848d040" role="status" data-dpagelbl>${failure ? 'Unavailable' : `${isEpub ? 'Ch.' : 'p.'}${pane.page}/${total}`}</span>
      <button class="btn" data-dnext aria-label="Next page" title="Next page" ${pane.page >= total || failure ? 'disabled' : ''}>→</button>
      <button class="btn" data-dzout aria-label="Zoom out" title="Zoom out">−</button>
      <span class="is-bdc0df8">${Math.round(pane.zoom * 100)}%</span>
      <button class="btn" data-dzin aria-label="Zoom in" title="Zoom in">+</button>
      ${!failure && html`<button class="btn" data-drefs title="Jump to this document's References / Bibliography section">Refs</button>`}
      ${!failure && !isPopOutWindow && html`<button class="btn" data-dclone title="Open this same document in the next pane jumped to References">Clone Refs →</button>`}
    `);
    if (focused) {
      const element = controlsEl.querySelector<HTMLElement>(`[data-${focused}]`);
      (element?.matches(':disabled')
        ? controlsEl.querySelector<HTMLElement>(focused === 'dprev' ? '[data-dnext]' : '[data-dprev]')
        : element)?.focus({ preventScroll: true });
    }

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
      if (!current()) return;
      pane.page = lookup.page;
      ctx.onToast(describeReferencesJump(lookup, 'This pane'));
      afterPageChange();
    });
    controlsEl.querySelector('[data-dclone]')?.addEventListener('click', async () => {
      const lookup = await findReferencesPage(doc.id, total);
      if (!current()) return;
      const nextSlot = slotIdx === 0 ? 1 : 0;
      if (ctx.wsState.preset === 'single') ctx.wsState.preset = 'split-v';
      ctx.wsState.panes[nextSlot].kind = 'doc';
      ctx.wsState.panes[nextSlot].docId = doc.id;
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

    if (failure) {
      setHtml(bodyEl, html`<section class="paper-sheet" role="alert">
        <h2>Could not open this page</h2><p>${failure}</p>
        ${(pdf || chapters?.length) && pane.page > total
          ? html`<button class="btn" data-first-page>Open ${isEpub ? 'chapter' : 'page'} 1</button>`
          : html`<p>Return to the library and reopen the document.</p>`}
      </section>`);
      bodyEl.querySelector('[data-first-page]')?.addEventListener('click', () => {
        pane.page = 1;
        afterPageChange();
      });
      return;
    }
    if (isEpub && chapters?.length) {
      setHtml(bodyEl, html`
        <div class="split-doc-scroll">
          <div class="is-bf8be55 paper-sheet">
            <div class="eyebrow">${doc.title} · ${doc.authors_display} · Ch.${pane.page}/${total}</div>
            ${rawHtml(renderEpubChapterHtml(chapters[pane.page - 1], {
              fontFamily: 'serif', fontSizePx: Math.round(16 * pane.zoom), lineHeight: 1.72,
            }))}
          </div>
        </div>`);
      return;
    }

    if (pdf) {
      setHtml(bodyEl, html`
        <div class="is-91a8701 split-doc-scroll">
          <div class="is-bf8be55 pdf-page-frame">
            <canvas class="pdf-canvas-el" data-pdf-canvas aria-label="${doc.title}, page ${pane.page}"></canvas>
            <div class="pdf-text-layer" data-pdf-text></div>
          </div>
        </div>`);
      const canvas = bodyEl.querySelector<HTMLCanvasElement>('[data-pdf-canvas]')!;
      try {
        await renderPdfPageToCanvas(pdf.doc, pane.page, canvas, {
          scale: pane.zoom,
          textLayerHost: bodyEl.querySelector<HTMLElement>('[data-pdf-text]'),
        });
      } catch (error) {
        if (current()) setHtml(bodyEl, html`<p role="alert">${error instanceof Error ? error.message : 'The PDF page could not be rendered.'}</p>`);
      }
      return;
    }
    setHtml(bodyEl, html`
      <div class="split-doc-scroll">
        <div class="paper-sheet" style="margin:12px auto;font-size:${Math.round(14.5 * pane.zoom)}px;">
          <div class="eyebrow">${doc.venue} · ${doc.year} · @${doc.citekey} · Page ${pane.page}/${total}</div>
          <h1 class="is-b9199e2">${doc.title}</h1>
          <div class="authors">${doc.authors_display}</div>
          <p>${doc.abstract_text}</p>
          <p class="is-a55fb35">
            Import or attach a local PDF/EPUB file to stream high-DPI pages and selectable text layers directly inside this split pane.
          </p>
        </div>
      </div>`);
  };

  void renderDoc();
}

// ── 2. Independent Notes Split Pane ──
