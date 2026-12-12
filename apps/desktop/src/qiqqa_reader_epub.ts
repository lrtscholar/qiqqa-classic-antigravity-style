// EPUB reader card, safe EPUB highlights and the camera action chooser.
import { safeUrl } from './html_util';
import type { DocRecord } from './bridge';
import { renderEpubChapterHtml } from './epub_reader';
import type { EpubChapterPayload } from './epub_reader';
import type { PdfReaderTabState, QiqqaReaderCtx } from './qiqqa_reader_types';
import { openHighlightInspectorPopover } from './qiqqa_reader_highlights';
import { emitReaderClip } from './reader_clip_events';
import { checkCrop, copyReaderText, makeReaderClip } from './reader_copy';
import { openEquationCropDialog } from './reader_equation';
import { escapeHtml } from './qiqqa_widgets';
import type { DocExtraUserMeta, PdfHighlightItem } from './qiqqa_widgets';
import { setSynthesisCellValue } from './research_power_tools';
import { clipTableText } from './clip_stack_capture';

export function renderEpubReaderCardHtml(
  _doc: DocRecord,
  rs: PdfReaderTabState,
  chapters: EpubChapterPayload[]
): string {
  const ch = chapters[rs.epubChapterIdx] ?? chapters[0];
  const html = renderEpubChapterHtml(ch, rs.epubTypo);
  return `
    <div class="pdf-page-sheet qiqqa-selectable" id="pr-epub-host" style="max-width:860px;width:92%;min-height:740px;padding:32px 42px;">
      ${html}
    </div>
  `;
}

// Safely highlights text inside EPUB DOM Text nodes via TreeWalker without ever corrupting HTML attributes!
export function applySafeEpubHighlights(
  epubHost: HTMLElement,
  highlights: PdfHighlightItem[],
  chapterNum: number,
  ctx?: QiqqaReaderCtx,
  extra?: DocExtraUserMeta,
  refreshRightMetadataInPlace?: () => void
) {
  const chHighlights = highlights.filter((h) => h.page === chapterNum && h.text.trim().length >= 3);
  if (chHighlights.length === 0) return;

  for (const hl of chHighlights) {
    const needle = hl.text.trim();
    const walker = document.createTreeWalker(epubHost, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let cur = walker.nextNode();
    while (cur) {
      if (cur instanceof Text && cur.nodeValue && cur.nodeValue.includes(needle)) {
        textNodes.push(cur);
      }
      cur = walker.nextNode();
    }
    for (const tn of textNodes) {
      const val = tn.nodeValue || '';
      const idx = val.indexOf(needle);
      if (idx < 0) continue;
      const before = document.createTextNode(val.slice(0, idx));
      const mark = document.createElement('mark');
      mark.dataset.hlId = hl.id;
      const paintMark = () => {
        const st = hl.style || 'highlight';
        mark.dataset.markStyle = st;
        mark.style.background = st === 'highlight' ? hl.color : 'transparent';
        mark.style.textDecoration =
          st === 'underline' ? `underline 2px ${hl.color}` : st === 'strike' ? `line-through 2px ${hl.color}` : st === 'squiggly' ? `underline wavy 1.5px ${hl.color}` : '';
        mark.style.color = st === 'highlight' ? '#0f172a' : 'inherit';
      };
      paintMark();
      mark.style.padding = '1px 2px';
      mark.style.borderRadius = '2px';
      mark.style.cursor = 'pointer';
      mark.title = `${hl.semanticLabel || 'Highlight'} (click to edit or erase)`;
      mark.textContent = needle;
      if (ctx && extra) {
        mark.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (ctx.rState.highlightEraseMode) {
            extra.highlights = (extra.highlights ?? []).filter((x) => x.id !== hl.id);
            ctx.onMutateDoc(ctx.doc);
            mark.replaceWith(document.createTextNode(mark.textContent || ''));
            refreshRightMetadataInPlace?.();
            ctx.onToast('Erased EPUB highlight');
            return;
          }
          openHighlightInspectorPopover(ev.clientX, ev.clientY, hl, {
            onRecolor: (hex, label) => {
              hl.color = hex;
              hl.semanticLabel = label;
              paintMark();
              ctx.onMutateDoc(ctx.doc);
              refreshRightMetadataInPlace?.();
            },
            onRestyle: (style) => {
              if (style === 'highlight') delete hl.style;
              else hl.style = style;
              paintMark();
              ctx.onMutateDoc(ctx.doc);
              refreshRightMetadataInPlace?.();
            },
            onUpdateMeta: (comment, tags) => {
              hl.comment = comment;
              hl.tags = tags;
              ctx.onMutateDoc(ctx.doc);
              refreshRightMetadataInPlace?.();
              ctx.onToast('Saved EPUB highlight note & tags');
            },
            onSendMatrixSlot: async (colId, colName) => {
              const passage = { page: hl.page, quote: hl.text };
              if (await setSynthesisCellValue(ctx.doc.id, colId, `[ch.${hl.page}] ${hl.text}`, true, ctx.libraryId, passage) !== 'saved') return;
              ctx.onToast(`Saved passage to Synthesis Matrix → "${colName}" (✓ Verified)`);
            },
            onMakeCard: () =>
              ctx.onCreateFlashcard(
                ctx.doc,
                hl.comment || `Key insight in ch.${hl.page} of @${ctx.doc.citekey}:`,
                hl.text
              ),
            onClipNote: () => ctx.onClipToNote(ctx.doc, hl.text, `ch.${hl.page}`),
            onDelete: () => {
              extra.highlights = (extra.highlights ?? []).filter((x) => x.id !== hl.id);
              ctx.onMutateDoc(ctx.doc);
              mark.replaceWith(document.createTextNode(mark.textContent || ''));
              refreshRightMetadataInPlace?.();
              ctx.onToast('Deleted EPUB highlight');
            },
          });
        });
      }
      const after = document.createTextNode(val.slice(idx + needle.length));
      tn.parentNode?.replaceChild(after, tn);
      after.parentNode?.insertBefore(mark, after);
      after.parentNode?.insertBefore(before, mark);
      break;
    }
  }
}

export function openCameraActionChooserDialog(
  doc: DocRecord,
  page: number,
  snap: { imageDataUrl: string; extractedText: string; tableRows: string[][] },
  ctx: QiqqaReaderCtx
) {
  const realRows = snap.tableRows.length ? snap.tableRows : snap.extractedText.trim() ? [[snap.extractedText]] : [];
  const tsvText = clipTableText(realRows) ?? '';
  const rawText = snap.extractedText || `[Snapshot @${doc.citekey} p.${page}] ${doc.title}`;

  document.getElementById('qiqqa-camera-modal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'qiqqa-camera-modal';
  modal.className = 'qiqqa-modal-backdrop';
  modal.innerHTML = `
    <div class="qiqqa-modal-window" style="width:680px;">
      <div class="qiqqa-modal-titlebar">
        <span>What would you like to do with your snapshot? (Page ${page})</span>
        <button aria-label="Close" class="aug-small-btn" id="cam-close" title="Close (Esc)">✕</button>
      </div>
      <div style="padding:12px;display:flex;flex-direction:column;gap:10px;background:var(--q-surface);overflow-y:auto;">
        <div style="display:grid;grid-template-columns:1fr 220px;gap:10px;align-items:center;padding:8px;border:1px solid var(--q-verydark);">
          <div style="text-align:center;background:var(--q-light);padding:6px;">
            ${
              snap.imageDataUrl
                ? `<img src="${escapeHtml(safeUrl(snap.imageDataUrl, true))}" alt="Snapshot" style="max-width:100%;max-height:140px;border:1px solid #64748b;background:#fff;" />`
                : `<div style="padding:24px;color:var(--q-muted);">Region captured</div>`
            }
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            <button class="aug-small-btn primary" id="cam-copy-img">Save / Download snapshot PNG</button>
            <button class="aug-small-btn" id="cam-make-occ">+ Create Image-Occlusion FSRS Card</button>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 220px;gap:10px;align-items:center;padding:8px;border:1px solid var(--q-verydark);">
          <pre style="margin:0;padding:6px;background:var(--q-verylight);font-size:max(11px, calc(11px * var(--q-fs, 1)));overflow:auto;max-height:110px;">${escapeHtml(tsvText)}</pre>
          <div style="display:flex;flex-direction:column;gap:5px;">
            <button class="aug-small-btn" id="cam-copy-tsv">Copy tabulated text for Excel</button>
            <button class="aug-small-btn primary" id="cam-send-ironcalc">Send Table to IronCalc Excel</button>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 220px;gap:10px;align-items:center;padding:8px;border:1px solid var(--q-verydark);">
          <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));padding:6px;background:var(--q-verylight);max-height:90px;overflow:auto;">${escapeHtml(rawText)}</div>
          <button class="aug-small-btn" id="cam-copy-raw">Copy extracted text for Word</button>
        </div>

        <div style="display:grid;grid-template-columns:1fr 220px;gap:10px;align-items:center;padding:8px;border:1px solid var(--q-verydark);">
          <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">Equation crop: turn this region into LaTeX you can check, preview and paste into Writer, Notes or Anki.</div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            <button class="aug-small-btn primary" id="cam-equation">Equation → LaTeX…</button>
            <button class="aug-small-btn" id="cam-stack">Add snapshot to Clipboard Stack</button>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  const cropReady = checkCrop(modal, '#cam-stack', snap.imageDataUrl);
  if (!tsvText) {
    modal.querySelector('pre')!.textContent = 'No selectable rows in this crop.';
    for (const button of modal.querySelectorAll<HTMLButtonElement>('#cam-copy-tsv, #cam-send-ironcalc')) button.disabled = true;
  }
  modal.querySelector<HTMLButtonElement>('#cam-copy-raw')!.disabled = !snap.extractedText.trim();

  const closeCam = () => {
    window.removeEventListener('keydown', onEscCam, true);
    modal.remove();
  };
  const onEscCam = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeCam();
    }
  };
  window.addEventListener('keydown', onEscCam, true);

  modal.querySelector('#cam-close')?.addEventListener('click', closeCam);
  modal.querySelector('#cam-equation')?.addEventListener('click', () => {
    closeCam();
    openEquationCropDialog(doc, page, snap, ctx);
  });
  modal.querySelector('#cam-stack')?.addEventListener('click', () => {
    if (!cropReady()) {
      ctx.onToast('Snapshot not saved. The image could not be read. Copy the text or try another crop.');
      return;
    }
    const isTable = snap.tableRows.length > 1 && snap.tableRows.some((r) => r.length > 1);
    const accepted = emitReaderClip(
      makeReaderClip(doc, false, isTable ? tsvText : rawText, page, isTable ? 'table' : 'image', {
        sourceLibraryId: ctx.libraryId,
        imageDataUrl: snap.imageDataUrl || undefined,
        tableRows: isTable ? snap.tableRows : undefined,
      })
    );
    ctx.onToast(accepted ? `Added the page ${page} snapshot to the Clipboard Stack` : 'Snapshot not saved to the stack. Save the image or retry.');
  });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeCam();
  });
  modal.querySelector('#cam-copy-img')?.addEventListener('click', () => {
    if (snap.imageDataUrl) {
      const a = document.createElement('a');
      a.href = snap.imageDataUrl;
      a.download = `${doc.citekey}-p${page}-snapshot.png`;
      a.click();
    }
    ctx.onToast('Saved snapshot PNG');
    closeCam();
  });
  modal.querySelector('#cam-make-occ')?.addEventListener('click', () => {
    ctx.onCreateFlashcard(
      doc,
      `[Image Occlusion · @${doc.citekey} p.${page}] Identify components in captured figure:`,
      rawText
    );
    closeCam();
  });
  modal.querySelector('#cam-copy-tsv')?.addEventListener('click', () => {
    copyReaderText(makeReaderClip(doc, false, tsvText, page, 'table', { sourceLibraryId: ctx.libraryId, tableRows: realRows }),
      tsvText, 'Copied tabulated region text (ready to paste into Excel)', ctx.onToast);
    closeCam();
  });
  modal.querySelector('#cam-send-ironcalc')?.addEventListener('click', () => {
    ctx.onSendTableToExcel(doc, realRows);
    closeCam();
  });
  modal.querySelector('#cam-copy-raw')?.addEventListener('click', () => {
    copyReaderText(makeReaderClip(doc, false, rawText, page, 'quote', { sourceLibraryId: ctx.libraryId }),
      rawText, 'Copied extracted region text to clipboard', ctx.onToast);
    closeCam();
  });
}
