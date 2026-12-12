// Equation Crop: turns a Snapshot Camera region into editable LaTeX with a live KaTeX preview.
// The draft comes from a local formula model (Deep OCR "Formula Recognition") when the user has
// turned Deep OCR on, else from the region's text layer or local OCR; the dialog says which.
import type { DocRecord } from './bridge';
import { loadDeepOcrSettings, runDeepOcrOnImage } from './deep_ocr';
import { html, rawHtml, safeUrl, setHtml } from './html_util';
import { runLocalCanvasOcr } from './pdf_reader';
import { emitReaderClip } from './reader_clip_events';
import { checkCrop, copyReaderText, makeReaderClip } from './reader_copy';
import { cleanModelLatex, latexDraftFromText } from './reader_equation_core';
import type { QiqqaReaderCtx } from './qiqqa_reader_types';

async function imageToCanvas(dataUrl: string): Promise<HTMLCanvasElement | null> {
  if (!dataUrl) return null;
  const img = new Image();
  img.src = dataUrl;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const cv = document.createElement('canvas');
  cv.width = img.naturalWidth;
  cv.height = img.naturalHeight;
  cv.getContext('2d')?.drawImage(img, 0, 0);
  return cv;
}

export function openEquationCropDialog(
  doc: DocRecord,
  page: number,
  snap: { imageDataUrl: string; extractedText: string },
  ctx: QiqqaReaderCtx
) {
  document.getElementById('reader-eq-modal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'reader-eq-modal';
  modal.className = 'qiqqa-modal-backdrop';
  const deep = loadDeepOcrSettings();
  setHtml(
    modal,
    html`<div class="qiqqa-modal-window" style="width:min(640px, calc(100vw - 24px));" role="dialog" aria-label="Equation crop">
      <div class="qiqqa-modal-titlebar">
        <span>Equation Crop → LaTeX (page ${page})</span>
        <button class="aug-small-btn" id="eq-close" aria-label="Close" title="Close (Esc)">✕</button>
      </div>
      <div style="padding:12px;display:flex;flex-direction:column;gap:8px;background:var(--q-surface);overflow-y:auto;">
        ${snap.imageDataUrl ? html`<img src="${safeUrl(snap.imageDataUrl, true)}" alt="Cropped equation" style="max-width:100%;max-height:150px;align-self:center;border:1px solid #64748b;background:#fff;" />` : ''}
        <label for="eq-latex" style="font-weight:700;">LaTeX</label>
        <textarea id="eq-latex" rows="3" spellcheck="false" style="width:100%;font-family:Consolas,monospace;padding:6px;border:1px solid var(--q-veryverydark);border-radius:4px;"></textarea>
        <div id="eq-source" role="status" class="rp-muted" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">Preparing a draft…</div>
        <div id="eq-preview" aria-live="polite" style="min-height:48px;padding:8px;border:1px dashed var(--q-verydark);background:var(--q-verylight);overflow-x:auto;text-align:center;"></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="aug-small-btn primary" id="eq-copy">Copy LaTeX</button>
          <button class="aug-small-btn" id="eq-copy-md">Copy as $$…$$</button>
          <button class="aug-small-btn" id="eq-clip-note">Clip to Note</button>
          <button class="aug-small-btn" id="eq-stack">Add to Clipboard Stack</button>
          ${deep.enabled ? html`<button class="aug-small-btn" id="eq-deep">Recognize with Deep OCR (local)</button>` : ''}
        </div>
      </div>
    </div>`
  );
  document.body.appendChild(modal);
  const cropReady = checkCrop(modal, '#eq-stack', snap.imageDataUrl);
  const ta = modal.querySelector<HTMLTextAreaElement>('#eq-latex')!;
  const src = modal.querySelector<HTMLElement>('#eq-source')!;
  const preview = modal.querySelector<HTMLElement>('#eq-preview')!;

  let katexMod: typeof import('katex') | null = null;
  const renderPreview = () => {
    const tex = ta.value.trim();
    if (!tex) {
      preview.textContent = 'Type or paste LaTeX to see a preview.';
      return;
    }
    if (!katexMod) {
      preview.textContent = tex;
      return;
    }
    try {
      setHtml(preview, rawHtml(katexMod.default.renderToString(tex, { displayMode: true, throwOnError: false, output: 'htmlAndMathml' })));
    } catch {
      preview.textContent = tex;
    }
  };
  void Promise.all([import('katex'), import('katex/dist/katex.min.css')])
    .then(([k]) => {
      katexMod = k;
      renderPreview();
    })
    .catch(() => {
      src.textContent += ' (Preview unavailable: the math renderer did not load.)';
    });
  let revision = 0;
  ta.addEventListener('input', () => {
    revision++;
    src.textContent = 'Your edited LaTeX. Check it against the image.';
    renderPreview();
  });

  const setDraft = (tex: string, how: string) => {
    revision++;
    ta.value = tex;
    src.textContent = how;
    renderPreview();
  };

  const runDeep = async () => {
    if (!snap.imageDataUrl) return;
    const requested = ++revision;
    src.textContent = 'Asking the local formula model…';
    const res = await runDeepOcrOnImage(deep, snap.imageDataUrl, 'formula');
    if (!modal.isConnected || revision !== requested) return;
    if (res.ok) setDraft(cleanModelLatex(res.markdown), 'Draft from the local Deep OCR formula model. Check it against the image.');
    else src.textContent = `Deep OCR: ${res.error}`;
  };

  if (deep.enabled && snap.imageDataUrl) void runDeep();
  else if (snap.extractedText.trim()) {
    setDraft(latexDraftFromText(snap.extractedText), 'Draft converted from the PDF text layer. Check it against the image.');
  } else {
    src.textContent = 'No text layer here; running local OCR…';
    void imageToCanvas(snap.imageDataUrl)
      .then((cv) => (cv ? runLocalCanvasOcr(cv) : null))
      .then((ocr) => {
        if (!modal.isConnected || revision !== 0) return;
        if (ocr && ocr.text.trim()) setDraft(latexDraftFromText(ocr.text), 'Draft from local OCR (text OCR, not a formula model): check symbols carefully.');
        else setDraft('', 'No text found. Type the LaTeX, or turn on Deep OCR in Configuration for formula recognition.');
      })
      .catch((e: unknown) => {
        if (modal.isConnected && revision === 0) setDraft('', `Local OCR failed (${e instanceof Error ? e.message : String(e)}). Type the LaTeX.`);
      });
  }

  const close = () => {
    window.removeEventListener('keydown', onEsc, true);
    modal.remove();
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  window.addEventListener('keydown', onEsc, true);
  modal.querySelector('#eq-close')?.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
  const clip = () =>
    makeReaderClip(doc, false, ta.value.trim(), page, 'equation', { sourceLibraryId: ctx.libraryId, latex: ta.value.trim(), imageDataUrl: snap.imageDataUrl || undefined });
  const needTex = () => {
    if (ta.value.trim()) return true;
    ctx.onToast('Type or recognise the LaTeX first.');
    ta.focus();
    return false;
  };
  modal.querySelector('#eq-copy')?.addEventListener('click', () => {
    if (!needTex()) return;
    copyReaderText(cropReady() ? clip() : null, ta.value.trim(), 'Copied LaTeX', ctx.onToast);
  });
  modal.querySelector('#eq-copy-md')?.addEventListener('click', () => {
    if (!needTex()) return;
    copyReaderText(cropReady() ? clip() : null, `$$${ta.value.trim()}$$`, 'Copied $$LaTeX$$ for Markdown', ctx.onToast);
  });
  const toNote = modal.querySelector<HTMLButtonElement>('#eq-clip-note')!;
  toNote.addEventListener('click', async () => {
    if (toNote.disabled || !needTex()) return;
    const submitted = ++revision;
    toNote.disabled = true;
    src.textContent = 'Saving the equation to Notes…';
    try {
      const saved = await ctx.onClipToNote(doc, `$$${ta.value.trim()}$$`, `p.${page}`);
      if (!modal.isConnected) return;
      if (!saved) src.textContent = 'Equation not saved. Check storage and retry. Your edits are still here.';
      else if (revision !== submitted) src.textContent = 'Earlier equation saved. Your latest edits are still here.';
      else close();
    } catch {
      src.textContent = 'Could not confirm the save. Check Notes before trying again.';
    } finally {
      toNote.disabled = false;
    }
  });
  modal.querySelector('#eq-stack')?.addEventListener('click', () => {
    if (!needTex()) return;
    if (!cropReady()) {
      ctx.onToast('Equation not saved. The image could not be read. Copy the LaTeX or try another crop.');
      return;
    }
    const accepted = emitReaderClip(clip());
    ctx.onToast(accepted ? `Added equation (p.${page}) to the Clipboard Stack` : 'Equation not saved to the stack. Use Copy LaTeX or retry.');
  });
  modal.querySelector('#eq-deep')?.addEventListener('click', () => void runDeep());
  ta.focus();
}
