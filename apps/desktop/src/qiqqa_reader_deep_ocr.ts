// Reader dialog for the optional Deep OCR: renders one PDF page, sends it to the user's local
// PaddleOCR-VL server, and shows the Markdown it returns (tables, formulas, charts, text).
// The result is stored per page beside, not instead of, the Tesseract text layer.
import type * as pdfjsLib from 'pdfjs-dist';
import type { DocRecord } from './bridge';
import { loadDeepOcrSettings, runDeepOcrOnImage } from './deep_ocr';
import {
  DEEP_OCR_TASK_LABELS,
  deepOcrRenderScale,
  type DeepOcrTask,
  type PersistedDeepOcrPage,
} from './deep_ocr_core';
import { renderPdfPageToCanvas } from './pdf_reader';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { escapeHtml, openStudioModal } from './ui_modal';

export interface DeepOcrDialogCtx {
  doc: DocRecord;
  extra: DocExtraUserMeta;
  pdf: pdfjsLib.PDFDocumentProxy;
  page: number;
  rotationDeg: number;
  onMutateDoc: (doc: DocRecord) => void;
  onClipToNote: (doc: DocRecord, passage: string, loc: string) => void;
  onToast: (msg: string) => void;
}

const TASKS: DeepOcrTask[] = ['ocr', 'table', 'formula', 'chart'];

async function renderPageAsPng(ctx: DeepOcrDialogCtx): Promise<string> {
  const page = await ctx.pdf.getPage(ctx.page);
  const vp = page.getViewport({ scale: 1, rotation: ctx.rotationDeg });
  const canvas = document.createElement('canvas');
  await renderPdfPageToCanvas(ctx.pdf, ctx.page, canvas, {
    scale: deepOcrRenderScale(vp.width, vp.height),
    rotation: ctx.rotationDeg,
  });
  return canvas.toDataURL('image/png');
}

export function openDeepOcrDialog(ctx: DeepOcrDialogCtx): void {
  const settings = loadDeepOcrSettings();
  let task: DeepOcrTask = ctx.extra.deepOcrPages?.[ctx.page]?.task ?? 'ocr';
  let running: AbortController | null = null;
  let status = '';
  let statusIsError = false;

  openStudioModal({
    id: 'deep-ocr-dialog',
    title: `Deep OCR · Page ${ctx.page}`,
    width: '780px',
    onClose: () => running?.abort(),
    render: (body, handle) => {
      const saved: PersistedDeepOcrPage | undefined = ctx.extra.deepOcrPages?.[ctx.page];
      if (!settings.enabled) {
        body.innerHTML = `
          <p style="margin:0 0 8px;">Deep OCR is off. It is an optional extra that uses a PaddleOCR-VL model you run yourself in llama.cpp or Ollama.</p>
          <p style="margin:0;color:var(--q-muted);">Turn it on in Configuration (Shift+F1), section 4. The built-in OCR (Tesseract) does not need it.</p>`;
        return;
      }
      body.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:10px;">
          <div style="font-size:max(12px, calc(12px * var(--q-fs, 1)));color:var(--q-muted);">
            Sends an image of page ${ctx.page} to <code>${escapeHtml(settings.endpointUrl)}</code> (${escapeHtml(settings.model)}) on this computer and returns Markdown.
            It does not change the selectable text layer; use OCR on the toolbar for that.
          </div>
          <div role="radiogroup" aria-label="What to recognize" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <span style="font-weight:600;">Recognize:</span>
            ${TASKS.map(
              (t) =>
                `<button type="button" class="aug-small-btn ${t === task ? 'primary' : ''}" role="radio" aria-checked="${t === task}" data-deep-ocr-task="${t}">${DEEP_OCR_TASK_LABELS[t]}</button>`
            ).join('')}
            <button type="button" class="aug-small-btn primary" id="deep-ocr-run" ${running ? 'disabled' : ''}>${running ? 'Running…' : saved ? 'Run again' : 'Run Deep OCR'}</button>
            ${running ? '<button type="button" class="aug-small-btn" id="deep-ocr-cancel">Cancel</button>' : ''}
          </div>
          <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">
            Table, Formula and Chart work best when the page is mostly that element.
          </div>
          <div id="deep-ocr-status" role="status" aria-live="polite" style="min-height:1.2em;${statusIsError ? 'color:var(--q-danger-text);font-weight:600;' : ''}">${escapeHtml(status)}</div>
          ${
            saved
              ? `<label for="deep-ocr-output" style="font-weight:600;">Result (${escapeHtml(DEEP_OCR_TASK_LABELS[saved.task])}, ${escapeHtml(saved.model)}, ${escapeHtml(saved.createdAt.slice(0, 16).replace('T', ' '))})</label>
                 <textarea id="deep-ocr-output" readonly rows="10" style="width:100%;height:min(36vh, 340px);resize:vertical;box-sizing:border-box;font-family:var(--font-mono, monospace);font-size:12.5px;padding:8px;border:1px solid var(--q-veryverydark);background:var(--q-surface);color:var(--q-text);">${escapeHtml(saved.markdown)}</textarea>
                 <div style="display:flex;gap:6px;flex-wrap:wrap;">
                   <button type="button" class="aug-small-btn" id="deep-ocr-copy">Copy Markdown</button>
                   <button type="button" class="aug-small-btn" id="deep-ocr-clip">Clip to note</button>
                   <button type="button" class="aug-small-btn" id="deep-ocr-clear">Delete result</button>
                 </div>`
              : ''
          }
        </div>`;

      body.querySelectorAll<HTMLElement>('[data-deep-ocr-task]').forEach((b) =>
        b.addEventListener('click', () => {
          task = b.dataset.deepOcrTask as DeepOcrTask;
          handle.rerender();
        })
      );
      body.querySelector('#deep-ocr-cancel')?.addEventListener('click', () => running?.abort());
      body.querySelector('#deep-ocr-copy')?.addEventListener('click', () => {
        if (!saved) return;
        navigator.clipboard
          ?.writeText(saved.markdown)
          .then(() => ctx.onToast('Deep OCR Markdown copied.'))
          .catch(() => ctx.onToast('Could not copy. Select the text and press Ctrl+C.'));
      });
      body.querySelector('#deep-ocr-clip')?.addEventListener('click', () => {
        if (saved) ctx.onClipToNote(ctx.doc, saved.markdown, `p. ${ctx.page}`);
      });
      body.querySelector('#deep-ocr-clear')?.addEventListener('click', () => {
        if (ctx.extra.deepOcrPages) delete ctx.extra.deepOcrPages[ctx.page];
        ctx.onMutateDoc(ctx.doc);
        status = 'Result deleted.';
        statusIsError = false;
        handle.rerender();
      });
      body.querySelector('#deep-ocr-run')?.addEventListener('click', () => {
        if (running) return;
        const ctrl = new AbortController();
        running = ctrl;
        status = `Rendering page ${ctx.page} and waiting for ${settings.model}. On a CPU this can take a minute or more.`;
        statusIsError = false;
        handle.rerender();
        void (async () => {
          try {
            const png = await renderPageAsPng(ctx);
            const res = await runDeepOcrOnImage(settings, png, task, ctrl.signal);
            if (res.ok) {
              ctx.extra.deepOcrPages = ctx.extra.deepOcrPages ?? {};
              ctx.extra.deepOcrPages[ctx.page] = {
                markdown: res.markdown,
                task,
                model: settings.model,
                createdAt: new Date().toISOString(),
              };
              ctx.onMutateDoc(ctx.doc);
              status = `Done. ${res.markdown.length.toLocaleString()} characters.`;
              statusIsError = false;
            } else {
              status = res.error;
              statusIsError = !res.cancelled;
            }
          } catch (err) {
            status = `Could not render page ${ctx.page}: ${err instanceof Error ? err.message : String(err)}`;
            statusIsError = true;
          } finally {
            running = null;
            if (handle.root.isConnected) handle.rerender();
            else if (statusIsError) ctx.onToast(`Deep OCR: ${status}`);
          }
        })();
      });
    },
  });
}
