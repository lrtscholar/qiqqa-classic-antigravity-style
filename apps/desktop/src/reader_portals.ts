// Sioyek-style hover reference portals and smart jump for the PDF reader.
// Hovering an in-text citation ([12], Smith et al. (2020)), "Figure 3", "Table 2", "Eq. (4)" or
// "Section 2.1" shows a preview of the reference entry or a rendered crop of the target region.
// Clicking the token jumps there (Alt+Left or Backspace returns), and a preview can be pinned to
// the paper's portal list.
import type * as pdfjsLib from 'pdfjs-dist';
import { html, setHtml } from './html_util';
import { activePdfId } from './pdf_file_details';
import { copyReaderText, makeReaderClip } from './reader_copy';
import {
  buildReferenceList,
  figureSideOfCaption,
  findCaptionTarget,
  groupItemsIntoLines,
  matchLibraryDoc,
  resolveCitation,
  tokenAt,
  type PageTextModel,
  type RefEntry,
  type RefToken,
  type TextItemBox,
} from './reader_ref_index';
import { pushVisitedPage, refreshAnnotationMinimapInPlace } from './qiqqa_reader_nav';
import type { ReaderSession, StageCleanupGroup } from './qiqqa_reader_types';

interface DocIndex {
  pages: PageTextModel[];
  refs: RefEntry[];
}

const indexCache = new WeakMap<pdfjsLib.PDFDocumentProxy, Promise<DocIndex>>();
/** Exact scroll positions to return to after smart jumps (Sioyek-style back), per reader tab. */
const jumpBack = new WeakMap<object, number[]>();

/** Returns to the exact spot before the last smart jump. False when there is none. */
export function popJumpBack(rv: ReaderSession): boolean {
  const stack = jumpBack.get(rv.rs);
  const stage = rv.container.querySelector<HTMLElement>('#pr-stage');
  const top = stack?.pop();
  if (top === undefined || !stage) return false;
  stage.scrollTo({ top, behavior: 'auto' });
  return true;
}

/** Reads every page's text once per loaded PDF and builds the reference list. */
export function getDocIndex(pdfDoc: pdfjsLib.PDFDocumentProxy): Promise<DocIndex> {
  let p = indexCache.get(pdfDoc);
  if (!p) {
    p = (async () => {
      const pages: PageTextModel[] = [];
      for (let n = 1; n <= pdfDoc.numPages; n++) {
        try {
          const page = await pdfDoc.getPage(n);
          const vp = page.getViewport({ scale: 1, rotation: 0 });
          const tc = await page.getTextContent();
          const items: TextItemBox[] = [];
          for (const it of tc.items) {
            if (!('str' in it) || !it.str) continue;
            const t = it.transform as number[];
            // PDF user space has y up from the page bottom; viewBox may not start at 0.
            items.push({ str: it.str, x: t[4] - vp.viewBox[0], y: t[5] - vp.viewBox[1], w: it.width, h: it.height || Math.abs(t[3]) || 10 });
          }
          pages.push({ page: n, lines: groupItemsIntoLines(n, items, vp.height) });
        } catch {
          pages.push({ page: n, lines: [] });
        }
      }
      return { pages, refs: buildReferenceList(pages) };
    })();
    indexCache.set(pdfDoc, p);
  }
  return p;
}

interface HoverHit {
  token: RefToken;
  page: number;
  span: HTMLElement;
}

/** Finds the token under the pointer by measuring text-layer spans (works in every tool mode). */
function hitTestToken(sheet: HTMLElement, x: number, y: number): HoverHit | null {
  const spans = sheet.querySelectorAll<HTMLElement>('[data-pdf-text-layer] span');
  for (const sp of spans) {
    const r = sp.getBoundingClientRect();
    if (r.width <= 0 || x < r.left - 1 || x > r.right + 1 || y < r.top - 1 || y > r.bottom + 1) continue;
    const own = sp.textContent ?? '';
    if (!own.trim()) continue;
    const prev = sp.previousElementSibling?.textContent ?? '';
    const next = sp.nextElementSibling?.textContent ?? '';
    const idx = Math.min(own.length - 1, Math.max(0, Math.floor(((x - r.left) / r.width) * own.length)));
    const tok = tokenAt(prev + own + next, prev.length + idx);
    if (tok) return { token: tok, page: Number(sheet.dataset.pageSheet) || 1, span: sp };
    return null;
  }
  return null;
}

function tokenKey(h: HoverHit): string {
  return `${h.page}|${h.token.kind}|${h.token.label}`;
}

export function closePortalPopup() {
  document.getElementById('reader-portal-pop')?.remove();
}

/** Scrolls the primary stage so `top` (page fraction) of `page` is in view and flashes it. */
export function jumpToPageRegion(rv: ReaderSession, page: number, top: number, height: number) {
  const { container, rs } = rv;
  const stage = container.querySelector<HTMLElement>('#pr-stage');
  const sheet = stage?.querySelector<HTMLElement>(`[data-page-sheet="${page}"]`);
  if (!stage || !sheet) return;
  const stack = jumpBack.get(rs) ?? [];
  stack.push(stage.scrollTop);
  jumpBack.set(rs, stack.slice(-30));
  pushVisitedPage(rv, rs.page);
  pushVisitedPage(rv, page);
  rs.page = page;
  const y = sheet.offsetTop + (rs.rotationDeg === 0 ? top * sheet.offsetHeight : 0) - Math.min(140, stage.clientHeight * 0.25);
  stage.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  const pageIn = container.querySelector<HTMLInputElement>('#pr-page-input');
  if (pageIn) pageIn.value = String(page);
  refreshAnnotationMinimapInPlace(rv);
  if (rs.rotationDeg !== 0) return;
  sheet.querySelectorAll('.reader-jump-flash').forEach((f) => f.remove());
  const flash = document.createElement('div');
  flash.className = 'reader-jump-flash';
  flash.style.top = `${Math.max(0, (top - 0.006) * 100).toFixed(2)}%`;
  flash.style.height = `${Math.max(1.6, (height + 0.012) * 100).toFixed(2)}%`;
  sheet.appendChild(flash);
  window.setTimeout(() => flash.remove(), 3200);
}

function previewWindow(kind: RefToken['kind'], top: number, height: number, linesOnPage: { top: number; height: number; text: string }[] = []): [number, number] {
  if (kind === 'figure') {
    const side = figureSideOfCaption(top, height, linesOnPage);
    if (side === 'below') return [Math.max(0, top - 0.02), Math.min(1, top + 0.22)];
    return [Math.max(0, top - 0.42), Math.min(1, top + height + 0.05)];
  }
  if (kind === 'table') return [Math.max(0, top - 0.02), Math.min(1, top + 0.36)];
  if (kind === 'equation') return [Math.max(0, top - 0.05), Math.min(1, top + height + 0.05)];
  return [Math.max(0, top - 0.01), Math.min(1, top + 0.26)];
}

async function renderRegionPreview(pdfDoc: pdfjsLib.PDFDocumentProxy, page: number, y0: number, y1: number, cssWidth: number): Promise<HTMLCanvasElement | null> {
  try {
    const p = await pdfDoc.getPage(page);
    const unit = p.getViewport({ scale: 1, rotation: 0 });
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const scale = (cssWidth / unit.width) * dpr;
    const vp = p.getViewport({ scale, rotation: 0 });
    const full = document.createElement('canvas');
    full.width = Math.ceil(vp.width);
    full.height = Math.ceil(vp.height);
    const fctx = full.getContext('2d');
    if (!fctx) return null;
    fctx.fillStyle = '#fff';
    fctx.fillRect(0, 0, full.width, full.height);
    await p.render({ canvas: full, canvasContext: fctx, viewport: vp }).promise;
    const sy = Math.floor(y0 * full.height);
    const sh = Math.max(12, Math.floor((y1 - y0) * full.height));
    const out = document.createElement('canvas');
    out.width = full.width;
    out.height = sh;
    out.getContext('2d')?.drawImage(full, 0, sy, full.width, sh, 0, 0, full.width, sh);
    out.style.width = `${cssWidth}px`;
    out.style.height = `${Math.round(sh / dpr)}px`;
    return out;
  } catch {
    return null;
  }
}

function positionPopup(pop: HTMLElement, anchor: DOMRect) {
  const r = pop.getBoundingClientRect();
  let top = anchor.bottom + 8;
  if (top + r.height > window.innerHeight - 8) top = Math.max(8, anchor.top - r.height - 8);
  const left = Math.max(8, Math.min(anchor.left - 20, window.innerWidth - r.width - 8));
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}

async function showPortal(
  rv: ReaderSession, pdfDoc: pdfjsLib.PDFDocumentProxy, hit: HoverHit, onEnter: () => void, onLeave: () => void,
  stillCurrent: () => boolean
) {
  const { ctx, doc, isEpub } = rv;
  const displayed = { ...doc };
  const idx = await getDocIndex(pdfDoc);
  if (!stillCurrent() || !hit.span.isConnected || activePdfId(doc) !== rv.source.pdfId) return;
  closePortalPopup();
  const pop = document.createElement('div');
  pop.id = 'reader-portal-pop';
  pop.className = 'reader-portal-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', `Preview of ${hit.token.label}`);
  pop.addEventListener('pointerenter', onEnter);
  pop.addEventListener('pointerleave', onLeave);
  pop.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    closePortalPopup();
    rv.container.querySelector<HTMLElement>('#pr-root-focus')?.focus();
  });
  const t = hit.token;

  if (t.kind === 'cite-num' || t.kind === 'cite-ay') {
    const entries = resolveCitation(t, idx.refs);
    const lib = ctx.allDocs.map((d) => ({ id: d.id, title: d.title, doi: d.doi, year: d.year }));
    setHtml(
      pop,
      html`<div class="rp-head"><span>${t.label}</span><button class="aug-small-btn" data-rp-close aria-label="Close preview" title="Close (Esc)">✕</button></div>
        ${
          entries.length === 0
            ? html`<div class="rp-muted">${idx.refs.length === 0 ? 'No reference list was found in this paper.' : 'No matching entry in this paper’s reference list.'}</div>
                <div class="rp-actions"><button class="aug-small-btn" data-rp-web="${t.label}">Search the web</button></div>`
            : entries.map((e, i) => {
                const m = matchLibraryDoc(e, lib);
                return html`<div class="rp-entry">${e.text}
                  <div class="rp-actions">
                    <button class="aug-small-btn primary" data-rp-jump-ref="${i}" title="Jump to this entry on page ${e.page} (Alt+Left returns)">Jump to p.${e.page}</button>
                    ${m ? html`<button class="aug-small-btn" data-rp-open="${m.id}" title="Open the paper from your library">Open in Library</button>` : ''}
                    <button class="aug-small-btn" data-rp-copy="${i}">Copy reference</button>
                    <button class="aug-small-btn" data-rp-web="${e.text.slice(0, 180)}">Find online</button>
                  </div></div>`;
              })
        }`
    );
    pop.querySelectorAll<HTMLButtonElement>('[data-rp-jump-ref]').forEach((b) =>
      b.addEventListener('click', () => {
        const e = entries[Number(b.dataset.rpJumpRef)];
        closePortalPopup();
        if (e) jumpToPageRegion(rv, e.page, e.top, 0.03);
      })
    );
    pop.querySelectorAll<HTMLButtonElement>('[data-rp-copy]').forEach((b) =>
      b.addEventListener('click', () => {
        const e = entries[Number(b.dataset.rpCopy)];
        if (!e) return;
        copyReaderText(makeReaderClip(displayed, isEpub, e.text, e.page, 'cite', { sourceLibraryId: rv.source.libraryId }), e.text, 'Copied reference entry', ctx.onToast);
      })
    );
    pop.querySelectorAll<HTMLButtonElement>('[data-rp-open]').forEach((b) =>
      b.addEventListener('click', () => {
        closePortalPopup();
        ctx.onOpenOtherDoc(b.dataset.rpOpen!);
      })
    );
  } else {
    const target = findCaptionTarget(t, idx.pages);
    const kindName = t.kind === 'figure' ? 'Figure' : t.kind === 'table' ? 'Table' : t.kind === 'equation' ? 'Equation' : 'Section';
    setHtml(
      pop,
      html`<div class="rp-head"><span>${kindName} ${t.id}${target ? html` · p.${target.page}` : ''}</span><button class="aug-small-btn" data-rp-close aria-label="Close preview" title="Close (Esc)">✕</button></div>
        ${
          target
            ? html`<div class="rp-muted" style="margin-bottom:4px;">${target.text}</div><div data-rp-canvas class="rp-muted">Rendering preview…</div>
                <div class="rp-actions">
                  <button class="aug-small-btn primary" data-rp-jump title="Jump there (Alt+Left returns)">Jump to p.${target.page}</button>
                  <button class="aug-small-btn" data-rp-pin title="Keep this target in the paper's Portal list">Pin as Portal</button>
                </div>`
            : html`<div class="rp-muted">Could not find where ${kindName.toLowerCase()} ${t.id} is defined in this paper.</div>`
        }`
    );
    if (target) {
      pop.querySelector('[data-rp-jump]')?.addEventListener('click', () => {
        closePortalPopup();
        jumpToPageRegion(rv, target.page, target.top, target.height);
      });
      const pin = pop.querySelector<HTMLButtonElement>('[data-rp-pin]')!;
      pin.addEventListener('click', async () => {
        const label = `${kindName} ${t.id}`;
        pin.disabled = true;
        try {
          if (!await ctx.onPinPortal(hit.page, target.page, label, target.text)) return;
          closePortalPopup();
          ctx.onToast(`Pinned ${label} to this paper’s portals`);
          ctx.onRerender();
        } catch (error) {
          ctx.onToast(`Could not pin ${label}. ${String(error)}`);
        } finally {
          pin.disabled = false;
        }
      });
      const [y0, y1] = previewWindow(t.kind, target.top, target.height, idx.pages.find((p) => p.page === target.page)?.lines);
      void renderRegionPreview(pdfDoc, target.page, y0, y1, 430).then((cv) => {
        const slot = pop.querySelector<HTMLElement>('[data-rp-canvas]');
        if (!slot || !pop.isConnected) return;
        if (cv) {
          cv.setAttribute('role', 'img');
          cv.setAttribute('aria-label', `${kindName} ${t.id} on page ${target.page}`);
          slot.replaceWith(cv);
        } else {
          slot.textContent = 'Preview unavailable.';
        }
        positionPopup(pop, hit.span.getBoundingClientRect());
      });
    }
  }
  pop.querySelectorAll<HTMLButtonElement>('[data-rp-web]').forEach((b) =>
    b.addEventListener('click', () => {
      closePortalPopup();
      ctx.onOpenWebSearch(b.dataset.rpWeb || t.label, 'scholar');
    })
  );
  pop.querySelector('[data-rp-close]')?.addEventListener('click', () => {
    closePortalPopup();
    rv.container.querySelector<HTMLElement>('#pr-root-focus')?.focus({ preventScroll: true });
  });
  document.body.appendChild(pop);
  positionPopup(pop, hit.span.getBoundingClientRect());
  return pop;
}

type PdfDest = unknown[];

/**
 * The document's own internal link under a point (page fractions), if the PDF has one.
 * Publisher PDFs often link citations and figure refs; following those beats our text index.
 */
async function linkTargetAt(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  page: number,
  fx: number,
  fy: number
): Promise<{ page: number; top: number } | null> {
  try {
    const p = await pdfDoc.getPage(page);
    const [vx0, vy0, vx1, vy1] = p.view;
    const x = vx0 + fx * (vx1 - vx0);
    const y = vy1 - fy * (vy1 - vy0);
    const annots = (await p.getAnnotations({ intent: 'display' })) as { subtype?: string; rect?: number[]; dest?: string | PdfDest | null }[];
    const link = annots.find((a) => {
      if (a.subtype !== 'Link' || !a.dest || !a.rect) return false;
      const [ax0, ay0, ax1, ay1] = a.rect;
      return x >= Math.min(ax0, ax1) - 1 && x <= Math.max(ax0, ax1) + 1 && y >= Math.min(ay0, ay1) - 1 && y <= Math.max(ay0, ay1) + 1;
    });
    if (!link) return null;
    const dest = typeof link.dest === 'string' ? await pdfDoc.getDestination(link.dest) : link.dest;
    if (!Array.isArray(dest) || !dest[0]) return null;
    const ref = dest[0];
    const targetPage =
      typeof ref === 'number' ? ref + 1 : (await pdfDoc.getPageIndex(ref as Parameters<pdfjsLib.PDFDocumentProxy['getPageIndex']>[0])) + 1;
    const tp = await pdfDoc.getPage(targetPage);
    const [, ty0, , ty1] = tp.view;
    const kind = (dest[1] as { name?: string } | undefined)?.name;
    const destTop = kind === 'XYZ' ? dest[3] : kind === 'FitH' || kind === 'FitBH' ? dest[2] : kind === 'FitR' ? dest[5] : null;
    const top = typeof destTop === 'number' ? Math.min(1, Math.max(0, (ty1 - destTop) / Math.max(1, ty1 - ty0))) : 0;
    return { page: targetPage, top };
  } catch {
    return null;
  }
}

/** Jumps straight to a token's target (used by click on a token). Returns false if unresolved. */
async function smartJump(
  rv: ReaderSession,
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  t: RefToken,
  at?: { page: number; fx: number; fy: number }
): Promise<boolean> {
  if (at && rv.rs.rotationDeg === 0) {
    const link = await linkTargetAt(pdfDoc, at.page, at.fx, at.fy);
    if (link) {
      jumpToPageRegion(rv, link.page, link.top, 0.04);
      return true;
    }
  }
  const idx = await getDocIndex(pdfDoc);
  if (t.kind === 'cite-num' || t.kind === 'cite-ay') {
    const e = resolveCitation(t, idx.refs)[0];
    if (!e) return false;
    jumpToPageRegion(rv, e.page, e.top, 0.03);
    return true;
  }
  const target = findCaptionTarget(t, idx.pages);
  if (!target) return false;
  jumpToPageRegion(rv, target.page, target.top, target.height);
  return true;
}

function pointOnSheet(sheet: HTMLElement, x: number, y: number): { page: number; fx: number; fy: number } {
  const r = sheet.getBoundingClientRect();
  return {
    page: Number(sheet.dataset.pageSheet) || 1,
    fx: (x - r.left) / Math.max(1, r.width),
    fy: (y - r.top) / Math.max(1, r.height),
  };
}

export function wireReaderPortals(rv: ReaderSession, pdfDoc: pdfjsLib.PDFDocumentProxy, cleanup: StageCleanupGroup) {
  const { container, rs, ctx } = rv;
  const stage = container.querySelector<HTMLElement>('#pr-stage');
  if (!stage) return;
  const signal = cleanup.abort.signal;
  cleanup.disposers.push(closePortalPopup);
  // Warm the index in the background so the first hover is instant.
  const warm = window.setTimeout(() => void getDocIndex(pdfDoc), 1200);
  cleanup.timers.push(warm);

  let current: HoverHit | null = null;
  let dwell = 0;
  let leaveTimer = 0;
  // An explicit keyboard preview owns focus while the pointer crosses
  // the gap between the PDF stage and the popup mounted under body.
  let keyboardPopup: HTMLElement | undefined;
  let request = 0;
  const keepOpen = () => keyboardPopup?.contains(document.activeElement)
    || document.getElementById('reader-portal-pop')?.matches(':hover');
  let raf = 0;
  let lastXY = { x: 0, y: 0 };

  const cancelLeave = () => {
    if (leaveTimer) window.clearTimeout(leaveTimer);
    leaveTimer = 0;
  };
  const scheduleClose = () => {
    cancelLeave();
    leaveTimer = window.setTimeout(() => {
      if (!keepOpen()) {
        closePortalPopup();
        current?.span.classList.remove('reader-portal-token-hover');
        current = null;
      }
    }, 260);
  };

  const evaluate = () => {
    raf = 0;
    if (cleanup.disposed || !stage.isConnected || keepOpen()) return;
    if (!rs.hoverPortals || rs.toolMode === 'ink' || rs.toolMode === 'annotation' || rs.toolMode === 'camera') return;
    const el = document.elementFromPoint(lastXY.x, lastXY.y);
    const sheet = el?.closest<HTMLElement>('[data-page-sheet]');
    const hit = sheet && stage.contains(sheet) ? hitTestToken(sheet, lastXY.x, lastXY.y) : null;
    if (hit && current && tokenKey(hit) === tokenKey(current)) {
      cancelLeave();
      return;
    }
    if (dwell) window.clearTimeout(dwell);
    dwell = 0;
    current?.span.classList.remove('reader-portal-token-hover');
    if (!hit) {
      current = null;
      if (document.getElementById('reader-portal-pop')) scheduleClose();
      return;
    }
    current = hit;
    hit.span.classList.add('reader-portal-token-hover');
    cancelLeave();
    dwell = window.setTimeout(() => {
      if (current !== hit || cleanup.disposed) return;
      const id = ++request;
      void showPortal(rv, pdfDoc, hit, cancelLeave, scheduleClose,
        () => id === request && current === hit && !cleanup.disposed && !keepOpen());
    }, 320);
  };

  stage.addEventListener(
    'pointermove',
    (e) => {
      if (e.buttons !== 0) return;
      lastXY = { x: e.clientX, y: e.clientY };
      if (!raf) raf = window.requestAnimationFrame(evaluate);
    },
    { passive: true, signal }
  );
  stage.addEventListener('pointerleave', () => {
    if (dwell) window.clearTimeout(dwell);
    dwell = 0;
    if (document.getElementById('reader-portal-pop')) scheduleClose();
  }, { signal });
  stage.addEventListener('scroll', () => {
    if (!keepOpen()) {
      request++;
      closePortalPopup();
    }
  }, { passive: true, signal });

  // Smart jump: a plain click (no drag-selection) on a token follows it.
  let downAt = { x: 0, y: 0 };
  stage.addEventListener('pointerdown', (e) => {
    downAt = { x: e.clientX, y: e.clientY };
  }, { signal });
  stage.addEventListener('click', (e) => {
    if (!rs.hoverPortals || e.button !== 0 || e.shiftKey || e.altKey) return;
    if (rs.toolMode === 'ink' || rs.toolMode === 'annotation' || rs.toolMode === 'camera') return;
    if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 1) return;
    if ((e.target as HTMLElement).closest('[data-hl-id], .pdf-box-annotation, button, input, textarea')) return;
    const sheet = (e.target as HTMLElement).closest<HTMLElement>('[data-page-sheet]');
    const hit = sheet ? hitTestToken(sheet, e.clientX, e.clientY) : null;
    if (!sheet || !hit) return;
    closePortalPopup();
    void smartJump(rv, pdfDoc, hit.token, pointOnSheet(sheet, e.clientX, e.clientY)).then((ok) => {
      ctx.onToast(ok ? `Jumped to ${hit.token.label} — Alt+← or Backspace to go back` : `Could not find ${hit.token.label} in this paper`);
    });
  }, { signal });

  /** The reference token at the start of the current text selection, for keyboard users. */
  const selectionHit = (): { hit: HoverHit; sheet: HTMLElement; x: number; y: number } | null => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
    const node = range.startContainer instanceof HTMLElement ? range.startContainer : range.startContainer.parentElement;
    const sheet = node?.closest<HTMLElement>('[data-page-sheet]');
    if (!rect || !sheet || !stage.contains(sheet)) return null;
    const x = rect.left + Math.min(rect.width / 2, 6);
    const y = rect.top + rect.height / 2;
    const hit = hitTestToken(sheet, x, y);
    return hit ? { hit, sheet, x, y } : null;
  };

  // Keyboard: select a citation or "Figure 2" and press Alt+Enter to preview it,
  // Alt+Shift+Enter to jump to it. Escape closes the preview.
  container.querySelector<HTMLElement>('#pr-root-focus')?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.getElementById('reader-portal-pop')) {
      e.stopPropagation();
      closePortalPopup();
      return;
    }
    if (e.key !== 'Enter' || !e.altKey || e.ctrlKey || e.metaKey) return;
    const found = selectionHit();
    if (!found) {
      ctx.onToast('Select a citation, figure, table or equation reference first, then press Alt+Enter to preview it.');
      e.preventDefault();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey) {
      closePortalPopup();
      void smartJump(rv, pdfDoc, found.hit.token, pointOnSheet(found.sheet, found.x, found.y)).then((ok) => {
        ctx.onToast(ok ? `Jumped to ${found.hit.token.label} — Alt+← or Backspace to go back` : `Could not find ${found.hit.token.label} in this paper`);
      });
      return;
    }
    if (dwell) window.clearTimeout(dwell);
    dwell = 0;
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
    cancelLeave();
    current?.span.classList.remove('reader-portal-token-hover');
    current = null;
    const id = ++request;
    void showPortal(rv, pdfDoc, found.hit, cancelLeave, scheduleClose, () => id === request && !cleanup.disposed).then((pop) => {
      if (!pop?.isConnected) return;
      keyboardPopup = pop;
      pop.addEventListener('focusout', (event) => {
        if (!pop.contains(event.relatedTarget as Node | null)) scheduleClose();
      });
      pop.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    });
  }, { signal });
}
