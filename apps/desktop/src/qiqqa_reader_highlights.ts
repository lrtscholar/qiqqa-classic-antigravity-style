// Persistent 12-colour page highlights, the click inspector and the eraser.
import { activePdfId } from './pdf_file_details';
import type { QiqqaReaderCtx } from './qiqqa_reader_types';
import { QIQQA_HIGHLIGHT_COLOURS, escapeHtml } from './qiqqa_widgets';
import type { DocExtraUserMeta, PdfHighlightItem } from './qiqqa_widgets';
import type { PdfMarkupStyle } from './qiqqa_doc_extra';
import { setSynthesisCellValue } from './research_power_tools';
import { html, setHtml } from './html_util';

// ============================================================================
// Persistent 12-Colour Visual Page Highlights + Click Inspector + Eraser
// ============================================================================

export function paintPageHighlightsInPlace(
  sheet: HTMLElement,
  pageNum: number,
  ctx: QiqqaReaderCtx,
  extra: DocExtraUserMeta,
  refreshRightMetadataInPlace: () => void
) {
  const layer = sheet.querySelector<HTMLElement>(`[data-pdf-hl-layer="${pageNum}"]`);
  if (!layer) return;
  const pdfId = activePdfId(ctx.doc);
  const pageHighlights = (extra.highlights ?? []).filter((h) => h.page === pageNum);

  layer.innerHTML = pageHighlights
    .map((hl) =>
      hl.rects
        .map(
          (r, rIdx) => `
        <div
          class="pdf-hl-rect${hl.style && hl.style !== 'highlight' ? ` pdf-mark-${hl.style}` : ''}"
          data-hl-id="${escapeHtml(hl.id)}"
          data-mark-style="${escapeHtml(hl.style || 'highlight')}"
          style="left:${(r.left * 100).toFixed(2)}%;top:${(r.top * 100).toFixed(2)}%;width:${(r.width * 100).toFixed(2)}%;height:${(r.height * 100).toFixed(2)}%;${hl.style && hl.style !== 'highlight' ? '--mark-col' : 'background'}:${escapeHtml(hl.color)};"
          title="${escapeHtml(hl.semanticLabel || 'Highlight')}: &quot;${escapeHtml(hl.text.slice(0, 90))}&quot;${hl.comment ? ` — Note: ${escapeHtml(hl.comment)}` : ''} (Click to recolor, note, send to Matrix, FSRS, or erase)"
        >${rIdx === 0 && hl.comment ? `<span class="pdf-hl-note-dot" title="${escapeHtml(hl.comment)}">💬</span>` : ''}</div>`
        )
        .join('')
    )
    .join('');

  layer.querySelectorAll<HTMLElement>('[data-hl-id]').forEach((rectEl) => {
    rectEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const hlId = rectEl.dataset.hlId!;
      const hl = (extra.highlights ?? []).find((x) => x.id === hlId);
      if (!hl) return;
      const remove = async (message: string) => {
        if (!await ctx.onChangeAnnotations(['hl:' + hlId])) return false;
        if (sheet.isConnected) {
          paintPageHighlightsInPlace(sheet, pageNum, ctx, extra, refreshRightMetadataInPlace);
          refreshRightMetadataInPlace();
        }
        ctx.onToast(message);
        return true;
      };
      if (ctx.rState.toolMode === 'highlight' && ctx.rState.highlightEraseMode) {
        void remove('Erased highlight');
        return;
      }

      openHighlightInspectorPopover(ev.clientX, ev.clientY, hl, {
        onRecolor: (hex, semLabel) => {
          hl.color = hex;
          hl.semanticLabel = semLabel;
          ctx.onMutateDoc(ctx.doc);
          paintPageHighlightsInPlace(sheet, pageNum, ctx, extra, refreshRightMetadataInPlace);
          refreshRightMetadataInPlace();
        },
        onRestyle: (style) => {
          if (style === 'highlight') delete hl.style;
          else hl.style = style;
          ctx.onMutateDoc(ctx.doc);
          paintPageHighlightsInPlace(sheet, pageNum, ctx, extra, refreshRightMetadataInPlace);
          refreshRightMetadataInPlace();
        },
        onUpdateMeta: (comment, tags) => {
          hl.comment = comment;
          hl.tags = tags;
          ctx.onMutateDoc(ctx.doc);
          paintPageHighlightsInPlace(sheet, pageNum, ctx, extra, refreshRightMetadataInPlace);
          refreshRightMetadataInPlace();
        },
        onSendMatrixSlot: async (colId, colName) => {
          const passage = { page: hl.page, quote: hl.text, pdfId };
          if (await setSynthesisCellValue(ctx.doc.id, colId, `[p.${hl.page}] ${hl.text}`, true, ctx.libraryId, passage) !== 'saved') return;
          ctx.onToast(`Saved passage to Synthesis Matrix → "${colName}" (✓ Verified)`);
        },
        onMakeCard: () =>
          ctx.onCreateFlashcard(
            ctx.doc,
            hl.comment || `Key insight on p.${hl.page} of @${ctx.doc.citekey}:`,
            hl.text
          ),
        onClipNote: () => ctx.onClipToNote(ctx.doc, hl.text, `p.${hl.page}`),
        onDelete: () => remove('Deleted highlight'),
      });
    });
  });
}

export function openHighlightInspectorPopover(
  x: number,
  y: number,
  hl: PdfHighlightItem,
  cb: {
    onRecolor: (hex: string, label: string) => void;
    onRestyle: (style: PdfMarkupStyle) => void;
    onUpdateMeta: (comment: string, tags: string[]) => void;
    onSendMatrixSlot: (colId: string, colName: string) => void;
    onMakeCard: () => void;
    onClipNote: () => void;
    onDelete: () => Promise<boolean>;
  }
) {
  document.getElementById('qiqqa-hl-popover')?.remove();
  const pop = document.createElement('div');
  pop.id = 'qiqqa-hl-popover';
  pop.className = 'aug-popup-menu';
  pop.style.width = '330px';
  pop.style.padding = '8px';
  setHtml(pop, html`
    <div class="is-02617c9">
      <strong class="is-f1974a4">Highlight (p.${hl.page} · ${hl.semanticLabel})</strong>
      <button aria-label="Save &amp; Close" class="dtl-tab-close" id="hlp-close" title="Save &amp; Close (Esc)">✕</button>
    </div>
    <div class="is-c6b006f">
      ${QIQQA_HIGHLIGHT_COLOURS.map(
        (c) =>
          html`<button class="q-hl-swatch ${hl.color.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}" data-hlp-col="${c.hex}" data-hlp-lbl="${c.semanticLabel}" style="background:${c.hex};border-color:${c.borderHex};width:20px;height:20px;" title="${c.name} — ${c.semanticLabel}"></button>`
      )}
    </div>
    <div style="display:flex;gap:4px;margin-bottom:7px;" role="group" aria-label="Markup style">
      ${(['highlight', 'underline', 'strike', 'squiggly'] as const).map(
        (st) =>
          html`<button class="aug-small-btn ${(hl.style || 'highlight') === st ? 'primary' : ''}" data-hlp-style="${st}" aria-pressed="${String((hl.style || 'highlight') === st)}">${st === 'highlight' ? 'Highlight' : st === 'underline' ? 'Underline' : st === 'strike' ? 'Strike' : 'Squiggly'}</button>`
      )}
    </div>
    <input id="hlp-comment" value="${hl.comment}" placeholder="Add highlight note / comment..." style="width:100%;padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:5px;" />
    <input id="hlp-tags" value="${hl.tags.join('; ')}" placeholder="Annotation tags (semicolon-separated)..." style="width:100%;padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:3px;font-size:max(11px, calc(11px * var(--q-fs, 1)));margin-bottom:6px;" />
    <div style="display:flex;align-items:center;gap:4px;margin-bottom:7px;">
      <select id="hlp-matrix-col" style="flex:1;font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:3px 5px;border:1px solid var(--q-veryverydark);border-radius:3px;">
        <option value="objective">Matrix: Research Objective</option>
        <option value="methodology">Matrix: Methodology / Design</option>
        <option value="dataset">Matrix: Dataset / Sample</option>
        <option value="metric">Matrix: Key Quantitative Metric</option>
        <option value="limitations">Matrix: Limitations &amp; Risks</option>
        <option value="artifacts">Matrix: Code / Open Artifacts</option>
      </select>
      <button class="aug-small-btn" id="hlp-send-matrix" title="Send highlighted quote directly into this Synthesis Matrix column">→ Matrix</button>
    </div>
    <div class="is-bcb2069">
      <button class="aug-small-btn" id="hlp-card">+ FSRS Card</button>
      <button class="aug-small-btn" id="hlp-clip">Clip to Note</button>
      <button class="is-0db23d2 aug-small-btn" id="hlp-del">Erase</button>
      <button class="aug-small-btn primary" id="hlp-save">Save</button>
    </div>
  `);
  document.body.appendChild(pop);
  const r = pop.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(x - 40, window.innerWidth - r.width - 10))}px`;
  pop.style.top = `${Math.max(8, Math.min(y + 10, window.innerHeight - r.height - 10))}px`;

  const saveMeta = () => {
    const cmt = (pop.querySelector('#hlp-comment') as HTMLInputElement | null)?.value.trim() ?? hl.comment;
    const rawTags = (pop.querySelector('#hlp-tags') as HTMLInputElement | null)?.value ?? '';
    const tags = rawTags
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    cb.onUpdateMeta(cmt, tags);
  };

  const cleanupPop = () => {
    window.removeEventListener('mousedown', onOutside, true);
    window.removeEventListener('keydown', onEscPop, true);
    pop.remove();
  };

  const onOutside = (e: MouseEvent) => {
    if (!pop.contains(e.target as Node)) {
      saveMeta();
      cleanupPop();
    }
  };
  const onEscPop = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      saveMeta();
      cleanupPop();
    }
  };
  window.setTimeout(() => window.addEventListener('mousedown', onOutside, true), 0);
  window.addEventListener('keydown', onEscPop, true);

  pop.querySelectorAll<HTMLButtonElement>('[data-hlp-col]').forEach((b) =>
    b.addEventListener('click', () => {
      saveMeta();
      cb.onRecolor(b.dataset.hlpCol!, b.dataset.hlpLbl!);
      cleanupPop();
    })
  );
  pop.querySelectorAll<HTMLButtonElement>('[data-hlp-style]').forEach((b) =>
    b.addEventListener('click', () => {
      saveMeta();
      cb.onRestyle(b.dataset.hlpStyle as PdfMarkupStyle);
      cleanupPop();
    })
  );
  pop.querySelector('#hlp-send-matrix')?.addEventListener('click', () => {
    saveMeta();
    const sel = pop.querySelector<HTMLSelectElement>('#hlp-matrix-col');
    if (sel) {
      const lbl = sel.options[sel.selectedIndex]?.text.replace(/^Matrix:\s*/, '') || sel.value;
      cb.onSendMatrixSlot(sel.value, lbl);
    }
    cleanupPop();
  });
  pop.querySelector('#hlp-card')?.addEventListener('click', () => {
    saveMeta();
    cb.onMakeCard();
    cleanupPop();
  });
  pop.querySelector('#hlp-clip')?.addEventListener('click', () => {
    saveMeta();
    cb.onClipNote();
    cleanupPop();
  });
  const erase = pop.querySelector<HTMLButtonElement>('#hlp-del')!;
  erase.addEventListener('click', async () => {
    erase.disabled = true;
    if (await cb.onDelete()) cleanupPop();
    else {
      // A refused erase must not discard unsaved comments or tags.
      erase.disabled = false;
      erase.focus();
    }
  });
  pop.querySelector('#hlp-save')?.addEventListener('click', () => {
    saveMeta();
    cleanupPop();
  });
  pop.querySelector('#hlp-close')?.addEventListener('click', () => {
    saveMeta();
    cleanupPop();
  });
}
