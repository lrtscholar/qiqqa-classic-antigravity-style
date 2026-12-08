// Qiqqa PDFAnnotationEditorControl dialog ("Edit Annotation").

import { type DocRecord } from './bridge';
import { escapeHtml, safeUrl } from './html_util';
import type { PdfBoxAnnotationItem } from './qiqqa_doc_extra';
import { QIQQA_HIGHLIGHT_COLOURS } from './qiqqa_widgets_core';

// ============================================================================
// Qiqqa Exhibit `image014` PDFAnnotationEditorControl Dialog ("Edit Annotation")
// ============================================================================

export function openQiqqaAnnotationEditorDialog(opts: {
  doc: DocRecord;
  box: PdfBoxAnnotationItem;
  onSave: () => void;
  onDelete: () => void;
  onCreateFlashcard?: (front: string, back: string) => void;
}) {
  document.getElementById('qiqqa-box-annot-editor')?.remove();
  const { doc, box } = opts;
  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-box-annot-editor';
  wrap.className = 'qiqqa-modal-backdrop';

  const syncFieldsFromDom = () => {
    box.text = (wrap.querySelector('#qae-comment') as HTMLTextAreaElement | null)?.value ?? box.text;
    box.commentAlwaysVisible = Boolean(
      (wrap.querySelector('#qae-always-vis') as HTMLInputElement | null)?.checked
    );
    box.suppressImage = Boolean((wrap.querySelector('#qae-sup-img') as HTMLInputElement | null)?.checked);
    box.suppressText = Boolean((wrap.querySelector('#qae-sup-txt') as HTMLInputElement | null)?.checked);
    box.rating = Number((wrap.querySelector('#qae-rating') as HTMLSelectElement | null)?.value || 0);
    box.followUpDate = (wrap.querySelector('#qae-date') as HTMLInputElement | null)?.value || '';
  };

  const cleanupAndRemove = () => {
    window.removeEventListener('keydown', onEscEditor, true);
    wrap.remove();
  };

  const finishAndClose = () => {
    syncFieldsFromDom();
    opts.onSave();
    cleanupAndRemove();
  };

  const onEscEditor = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      finishAndClose();
    }
  };
  window.addEventListener('keydown', onEscEditor, true);

  const renderModalContent = (focusTagInput = false) => {
    wrap.innerHTML = `
      <div class="qiqqa-annot-editor-win">
        <div class="qiqqa-annot-editor-titlebar">
          <span>Edit Annotation (Page ${box.page} · @${escapeHtml(doc.citekey || 'paper')})</span>
          <button aria-label="Close &amp; Save" class="qiqqa-annot-close-btn" id="qae-close" title="Close &amp; Save (Esc)">✕</button>
        </div>
        <div class="qiqqa-annot-editor-body">
          <div class="qae-section">
            <div class="qae-label">Comment</div>
            <textarea id="qae-comment" rows="3" placeholder="Type notes, equations, or synthesis about this boxed region...">${escapeHtml(box.text)}</textarea>
            <label class="qae-check-row" style="margin-top:5px;">
              <input type="checkbox" id="qae-always-vis" ${box.commentAlwaysVisible ? 'checked' : ''} />
              <span>Comment always visible? (Keep visible even when reading in Hand/Select mode)</span>
            </label>
          </div>

          <div class="qae-section">
            <div class="qae-label">Annotation Tags <span style="font-weight:400;color:var(--q-muted);">(filters Annotation Reports independently of Document Tags)</span></div>
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:5px;">
              ${box.tags
                .map(
                  (t) =>
                    `<span class="qae-tag-pill">${escapeHtml(t)} <button data-qae-rmtag="${escapeHtml(t)}" aria-label="Remove tag ${escapeHtml(t)}" title="Remove tag ${escapeHtml(t)}">×</button></span>`
                )
                .join('')}
              ${box.tags.length === 0 ? `<span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">No annotation tags yet</span>` : ''}
            </div>
            <div style="display:flex;gap:4px;">
              <input id="qae-tag-in" placeholder="Add annotation tag (e.g. cite this!; key-figure; method) + Enter" style="flex:1;padding:4px 7px;border:1px solid var(--q-veryverydark);border-radius:3px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" />
              <button class="aug-small-btn" id="qae-tag-add">+ Add</button>
            </div>
          </div>

          <div class="qae-section">
            <div class="qae-label">Color (12 Semantic Swatches + Custom)</div>
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;">
              ${QIQQA_HIGHLIGHT_COLOURS.map(
                (c) =>
                  `<button
                    class="q-hl-swatch ${box.color.toLowerCase() === c.hex.toLowerCase() || box.color.toLowerCase() === c.borderHex.toLowerCase() ? 'active' : ''}"
                    data-qae-col="${c.borderHex}"
                    style="background:${c.hex};border-color:${c.borderHex};"
                    title="${escapeHtml(c.name)} — ${escapeHtml(c.semanticLabel)}"
                  ></button>`
              ).join('')}
              <input type="color" id="qae-custom-col" value="${box.color.startsWith('#') ? box.color : '#0284c7'}" title="Custom Box Color" style="width:28px;height:24px;padding:0;border:1px solid var(--q-veryverydark);cursor:pointer;" />
            </div>
          </div>

          <div class="qae-section">
            <div class="qae-label">Annotation Report Options &amp; Captured Region</div>
            <div style="display:flex;gap:18px;margin-bottom:6px;">
              <label class="qae-check-row"><input type="checkbox" id="qae-sup-img" ${box.suppressImage ? 'checked' : ''} /> <span>Suppress image</span></label>
              <label class="qae-check-row"><input type="checkbox" id="qae-sup-txt" ${box.suppressText ? 'checked' : ''} /> <span>Suppress text</span></label>
            </div>
            ${
              box.imageDataUrl || box.extractedText
                ? `<div style="display:grid;grid-template-columns:${box.imageDataUrl ? '120px 1fr' : '1fr'};gap:8px;padding:6px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:3px;max-height:96px;overflow:auto;">
                    ${box.imageDataUrl ? `<img src="${escapeHtml(safeUrl(box.imageDataUrl, true))}" alt="Box crop" style="max-width:116px;max-height:80px;border:1px solid #94a3b8;object-fit:contain;background:#fff;" />` : ''}
                    <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);line-height:1.4;">${escapeHtml((box.extractedText || '(No underlying text detected in box)').slice(0, 260))}</div>
                  </div>`
                : ''
            }
          </div>

          <div class="qae-section" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div>
              <div class="qae-label">Rating</div>
              <select id="qae-rating" style="width:100%;padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;">
                <option value="0" ${!box.rating ? 'selected' : ''}>(Unrated)</option>
                ${[1, 2, 3, 4, 5].map((r) => `<option value="${r}" ${box.rating === r ? 'selected' : ''}>${r} ${'★'.repeat(r)}</option>`).join('')}
              </select>
            </div>
            <div>
              <div class="qae-label">Follow-up date</div>
              <input type="date" id="qae-date" value="${escapeHtml(box.followUpDate || '')}" style="width:100%;padding:3px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;" />
            </div>
          </div>

          <div class="qae-section" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);line-height:1.45;">
            <div><strong>Creator:</strong> ${escapeHtml(box.creator || 'Local Researcher')} · <strong>Created:</strong> ${escapeHtml(box.createdAt || 'Today')}</div>
            <div style="margin-top:3px;">To move an annotation, drag its header/body. To resize it, drag any of its 8 corner/edge handles (or hold <code>SHIFT</code> while dragging).</div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:4px;">
            <button class="aug-small-btn" id="qae-del" style="color:var(--accent-danger, #b91c1c);">✖ Delete annotation</button>
            <div style="display:flex;gap:6px;">
              ${opts.onCreateFlashcard ? `<button class="aug-small-btn" id="qae-fsrs">+ FSRS Card</button>` : ''}
              <button class="aug-small-btn primary" id="qae-done" style="padding:4px 14px;">Save &amp; Close</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const addTag = () => {
      syncFieldsFromDom();
      const inp = wrap.querySelector<HTMLInputElement>('#qae-tag-in');
      const raw = inp?.value.trim() || '';
      if (!raw) return;
      for (const part of raw.split(';').map((s) => s.trim()).filter(Boolean)) {
        if (!box.tags.includes(part)) box.tags.push(part);
      }
      opts.onSave();
      renderModalContent(true);
    };

    wrap.querySelector('#qae-tag-add')?.addEventListener('click', addTag);
    wrap.querySelector<HTMLInputElement>('#qae-tag-in')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addTag();
      }
    });
    wrap.querySelectorAll<HTMLButtonElement>('[data-qae-rmtag]').forEach((b) =>
      b.addEventListener('click', () => {
        syncFieldsFromDom();
        box.tags = box.tags.filter((t) => t !== b.dataset.qaeRmtag);
        opts.onSave();
        renderModalContent(false);
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-qae-col]').forEach((b) =>
      b.addEventListener('click', () => {
        syncFieldsFromDom();
        box.color = b.dataset.qaeCol!;
        opts.onSave();
        renderModalContent(false);
      })
    );
    wrap.querySelector<HTMLInputElement>('#qae-custom-col')?.addEventListener('change', (e) => {
      syncFieldsFromDom();
      box.color = (e.target as HTMLInputElement).value;
      opts.onSave();
      renderModalContent(false);
    });
    wrap.querySelector('#qae-fsrs')?.addEventListener('click', () => {
      syncFieldsFromDom();
      opts.onSave();
      opts.onCreateFlashcard?.(
        box.text || `Explain boxed region on p.${box.page} of @${doc.citekey}:`,
        box.extractedText || doc.title
      );
      cleanupAndRemove();
    });
    wrap.querySelector('#qae-del')?.addEventListener('click', () => {
      opts.onDelete();
      cleanupAndRemove();
    });
    wrap.querySelector('#qae-close')?.addEventListener('click', finishAndClose);
    wrap.querySelector('#qae-done')?.addEventListener('click', finishAndClose);

    if (focusTagInput) {
      wrap.querySelector<HTMLInputElement>('#qae-tag-in')?.focus();
    }
  };

  renderModalContent();
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) finishAndClose();
  });
  document.body.appendChild(wrap);
}
