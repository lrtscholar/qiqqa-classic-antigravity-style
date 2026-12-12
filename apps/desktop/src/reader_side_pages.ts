// Reader sidebar tabs: Pages (lazily rendered thumbnails, click to go, view rotation) and Outline
// (the PDF's own outline, searchable, plus outline entries the user adds, edits and removes;
// these are stored with the document's extra data).
import type * as pdfjsLib from 'pdfjs-dist';
import { html, setHtml, type SafeHtml } from './html_util';
import { newId } from './new_id';
import { renderPdfPageToCanvas } from './pdf_reader';
import { scrollReaderToPage } from './qiqqa_reader_nav';
import type { ReaderSession, StageCleanupGroup } from './qiqqa_reader_types';
import {
  addUserOutlineEntry,
  countOutline,
  filterOutline,
  indentUserOutlineEntry,
  normalizeUserOutline,
  removeUserOutlineEntry,
  updateUserOutlineEntry,
  userOutlineTree,
  type OutlineNode,
} from './reader_annot_core';
import { paintAnnotationsOnCanvas } from './reader_annot_paint';

const THUMB_CSS_WIDTH = 84;

/** Rendered thumbnails per loaded PDF, keyed by `page@rotation`. */
const thumbCache = new WeakMap<pdfjsLib.PDFDocumentProxy, Map<string, HTMLCanvasElement>>();

function cachedThumbs(pdfDoc: pdfjsLib.PDFDocumentProxy): Map<string, HTMLCanvasElement> {
  let m = thumbCache.get(pdfDoc);
  if (!m) {
    m = new Map();
    thumbCache.set(pdfDoc, m);
  }
  return m;
}

/** Thumbnails show annotations too, so they are drawn again after annotations change. */
let annotationsVersion = 0;
export function invalidateThumbnails(): void {
  annotationsVersion++;
}

async function renderThumb(rv: ReaderSession, pdfDoc: pdfjsLib.PDFDocumentProxy, page: number): Promise<HTMLCanvasElement> {
  const key = `${page}@${rv.rs.rotationDeg}@${annotationsVersion}`;
  const cache = cachedThumbs(pdfDoc);
  const hit = cache.get(key);
  if (hit) return hit;
  const p = await pdfDoc.getPage(page);
  const vp = p.getViewport({ scale: 1, rotation: ((p.rotate || 0) + rv.rs.rotationDeg) % 360 });
  const cv = document.createElement('canvas');
  await renderPdfPageToCanvas(pdfDoc, page, cv, { scale: THUMB_CSS_WIDTH / Math.max(1, vp.width), rotation: rv.rs.rotationDeg });
  // Annotation positions are stored for the unrotated view, so they are drawn only there.
  const g = cv.getContext('2d');
  if (g && rv.rs.rotationDeg === 0) paintAnnotationsOnCanvas(g, rv.extra, page, cv.width, cv.height);
  cv.setAttribute('aria-hidden', 'true');
  cache.set(key, cv);
  return cv;
}

export function renderPagesTab(rv: ReaderSession, panel: HTMLElement, pdfDoc: pdfjsLib.PDFDocumentProxy | null, cleanup: StageCleanupGroup | null): void {
  const { ctx, rs } = rv;
  if (!pdfDoc) {
    setHtml(panel, html`<p class="rsp-note">Pages appear here once the PDF has loaded.</p>`);
    return;
  }
  const pages = Array.from({ length: pdfDoc.numPages }, (_, i) => i + 1);
  setHtml(
    panel,
    html`<div class="rsp-row" role="group" aria-label="View rotation">
        <button type="button" class="aug-small-btn rsp-btn" id="rsp-rot-left">Rotate view left</button>
        <button type="button" class="aug-small-btn rsp-btn" id="rsp-rot-right">Rotate view right</button>
        ${rs.rotationDeg ? html`<span class="rsp-muted">${rs.rotationDeg}°</span>` : ''}
      </div>
      <p class="rsp-note">Rotation changes how pages are shown here and in the reader; the PDF file is not changed.</p>
      <div class="rsp-thumbs" id="rsp-thumbs" role="list" aria-label="Page thumbnails">
        ${pages.map(
          (p) => html`<div role="listitem"><button type="button" class="rsp-thumb" data-rsp-thumb="${p}" aria-label="Go to page ${p}" ${p === rs.page ? html`aria-current="page"` : ''}>
            <span class="rsp-thumb-ph" data-rsp-thumb-slot="${p}"></span><span class="rsp-muted">${p}</span></button></div>`
        )}
      </div>`
  );
  const rotate = (delta: number) => {
    rs.rotationDeg = (((rs.rotationDeg + delta) % 360) + 360) % 360;
    ctx.onRerender();
  };
  panel.querySelector('#rsp-rot-left')?.addEventListener('click', () => rotate(-90));
  panel.querySelector('#rsp-rot-right')?.addEventListener('click', () => rotate(90));
  panel.querySelectorAll<HTMLButtonElement>('[data-rsp-thumb]').forEach((b) =>
    b.addEventListener('click', () => {
      scrollReaderToPage(rv, Number(b.dataset.rspThumb));
      panel.querySelectorAll('[data-rsp-thumb]').forEach((x) => x.removeAttribute('aria-current'));
      b.setAttribute('aria-current', 'page');
    })
  );

  const grid = panel.querySelector<HTMLElement>('#rsp-thumbs')!;
  const fill = (slot: HTMLElement) => {
    const p = Number(slot.dataset.rspThumbSlot);
    void renderThumb(rv, pdfDoc, p)
      .then((cv) => {
        if (slot.isConnected) slot.replaceWith(cv);
      })
      .catch(() => {
        // A page that fails to render keeps its numbered placeholder; the reader shows the error.
      });
  };
  if (typeof IntersectionObserver === 'undefined') {
    grid.querySelectorAll<HTMLElement>('[data-rsp-thumb-slot]').forEach(fill);
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        fill(e.target as HTMLElement);
      }
    },
    { root: grid, rootMargin: '200px 0px' }
  );
  grid.querySelectorAll<HTMLElement>('[data-rsp-thumb-slot]').forEach((s) => io.observe(s));
  cleanup?.observers.push(io);
  // Bring the current page into view.
  grid.querySelector<HTMLElement>(`[data-rsp-thumb="${rs.page}"]`)?.scrollIntoView({ block: 'nearest' });
}

// ---------------------------------------------------------------------------
// Outline
// ---------------------------------------------------------------------------

const outlineCache = new WeakMap<pdfjsLib.PDFDocumentProxy, Promise<OutlineNode[]>>();

type RawOutlineItem = { title: string; dest: string | unknown[] | null; items: RawOutlineItem[] };

async function resolveDestPage(pdfDoc: pdfjsLib.PDFDocumentProxy, dest: RawOutlineItem['dest']): Promise<number | null> {
  try {
    const arr = typeof dest === 'string' ? await pdfDoc.getDestination(dest) : dest;
    if (!Array.isArray(arr) || !arr.length) return null;
    const target = arr[0];
    if (typeof target === 'number') return target + 1;
    if (target && typeof target === 'object' && 'num' in target) return (await pdfDoc.getPageIndex(target as { num: number; gen: number })) + 1;
    return null;
  } catch {
    // An entry whose destination is broken is listed without a page.
    return null;
  }
}

export function loadPdfOutline(pdfDoc: pdfjsLib.PDFDocumentProxy): Promise<OutlineNode[]> {
  let p = outlineCache.get(pdfDoc);
  if (!p) {
    p = (async () => {
      const raw = ((await pdfDoc.getOutline()) ?? []) as unknown as RawOutlineItem[];
      const walk = async (items: RawOutlineItem[]): Promise<OutlineNode[]> =>
        Promise.all(items.map(async (it) => ({ title: (it.title || '').trim() || '(untitled)', page: await resolveDestPage(pdfDoc, it.dest), children: await walk(it.items ?? []) })));
      return walk(raw);
    })();
    outlineCache.set(pdfDoc, p);
  }
  return p;
}

function treeHtml(nodes: OutlineNode[], editingId: string | null): SafeHtml {
  return html`<ul role="group">${nodes.map(
    (n) => html`<li role="treeitem" ${n.children.length ? html`aria-expanded="true"` : ''}>
      ${n.userId && n.userId === editingId
        ? html`<div class="rsp-row">
            <input type="text" id="rsp-ol-edit-title" value="${n.title}" aria-label="Entry title" />
            <input type="number" id="rsp-ol-edit-page" min="1" value="${n.page ?? 1}" aria-label="Page" />
            <button type="button" class="aug-small-btn rsp-btn primary" data-rsp-ol-save="${n.userId}">Save</button>
            <button type="button" class="aug-small-btn rsp-btn" data-rsp-ol-cancel="1">Cancel</button>
          </div>`
        : html`<div class="rsp-ol-item">
            <button type="button" class="rsp-ol-go" data-rsp-ol-page="${n.page ?? ''}" ${n.page ? '' : 'disabled'}>${n.title}</button>
            <span class="rsp-ol-page">${n.page ? `p. ${n.page}` : ''}</span>
            ${n.userId
              ? html`<button type="button" class="aug-small-btn rsp-btn" data-rsp-ol-out="${n.userId}" aria-label="Move ${n.title} one level up" title="Outdent">←</button>
                <button type="button" class="aug-small-btn rsp-btn" data-rsp-ol-in="${n.userId}" aria-label="Move ${n.title} one level down" title="Indent">→</button>
                <button type="button" class="aug-small-btn rsp-btn" data-rsp-ol-edit="${n.userId}" aria-label="Edit ${n.title}">Edit</button>
                <button type="button" class="aug-small-btn rsp-btn" data-rsp-ol-del="${n.userId}" aria-label="Remove ${n.title}">Remove</button>`
              : ''}
          </div>`}
      ${n.children.length ? treeHtml(n.children, editingId) : ''}
    </li>`
  )}</ul>`;
}

export function renderOutlineTab(rv: ReaderSession, panel: HTMLElement, pdfDoc: pdfjsLib.PDFDocumentProxy | null): void {
  const { ctx, doc, extra, rs } = rv;
  const st = rs.sidePanel!;
  const draw = (pdfTree: OutlineNode[] | null, loadError: string | null) => {
    const userList = normalizeUserOutline(extra.userOutline);
    const userTree = filterOutline(userOutlineTree(userList), st.outlineQuery);
    const pdfShown = pdfTree ? filterOutline(pdfTree, st.outlineQuery) : null;
    // A redraw (the PDF's outline arriving, another entry saved) keeps a new entry being typed.
    const oldTitle = panel.querySelector<HTMLInputElement>('#rsp-ol-new-title');
    const oldPage = panel.querySelector<HTMLInputElement>('#rsp-ol-new-page');
    const draft = oldTitle ? { title: oldTitle.value, page: oldPage?.value ?? '', focused: document.activeElement === oldTitle } : null;
    setHtml(
      panel,
      html`<div class="rsp-row">
          <input type="search" id="rsp-ol-q" value="${st.outlineQuery}" placeholder="Search the outline" aria-label="Search the outline" autocomplete="off" />
        </div>
        ${pdfTree === null && !loadError ? html`<p class="rsp-note">${pdfDoc ? 'Reading the outline…' : 'The outline appears once the PDF has loaded.'}</p>` : ''}
        ${loadError ? html`<p class="rsp-note" role="alert">Could not read this PDF's outline (${loadError}).</p>` : ''}
        ${pdfTree && pdfTree.length
          ? html`<h4 class="rsp-muted">From the PDF (${countOutline(pdfTree)})</h4>
            <div class="rsp-outline" role="tree" aria-label="PDF outline">${pdfShown && pdfShown.length ? treeHtml(pdfShown, null) : html`<p class="rsp-note">No entry matches.</p>`}</div>`
          : ''}
        ${pdfTree && !pdfTree.length ? html`<p class="rsp-note">This PDF has no outline of its own. Add your own entries below; they are saved with this document.</p>` : ''}
        <h4 class="rsp-muted">Your outline (${userList.length})</h4>
        ${userList.length
          ? html`<div class="rsp-outline" role="tree" aria-label="Your outline">${userTree.length ? treeHtml(userTree, st.editingOutlineId) : html`<p class="rsp-note">No entry matches.</p>`}</div>`
          : ''}
        <form class="rsp-row" id="rsp-ol-add" aria-label="Add an outline entry">
          <input type="text" id="rsp-ol-new-title" placeholder="Entry title" aria-label="New entry title" />
          <input type="number" id="rsp-ol-new-page" min="1" max="${rv.totalPages}" value="${rs.page}" aria-label="Page" />
          <button type="submit" class="aug-small-btn rsp-btn">Add</button>
        </form>`
    );

    if (draft) {
      const t = panel.querySelector<HTMLInputElement>('#rsp-ol-new-title')!;
      t.value = draft.title;
      if (draft.page) panel.querySelector<HTMLInputElement>('#rsp-ol-new-page')!.value = draft.page;
      if (draft.focused) t.focus();
    }
    const save = (list: typeof userList) => {
      extra.userOutline = list;
      ctx.onMutateDoc(doc);
      draw(pdfTree, loadError);
    };
    const q = panel.querySelector<HTMLInputElement>('#rsp-ol-q')!;
    q.addEventListener('input', () => {
      st.outlineQuery = q.value;
      const caret = q.selectionStart ?? q.value.length;
      draw(pdfTree, loadError);
      const nq = panel.querySelector<HTMLInputElement>('#rsp-ol-q');
      nq?.focus();
      nq?.setSelectionRange(caret, caret);
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-rsp-ol-page]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = Number(b.dataset.rspOlPage);
        if (p) scrollReaderToPage(rv, p);
      })
    );
    const clampPage = (v: string) => Math.max(1, Math.min(rv.totalPages, Math.round(Number(v) || rs.page)));
    panel.querySelector<HTMLFormElement>('#rsp-ol-add')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = panel.querySelector<HTMLInputElement>('#rsp-ol-new-title')!.value.trim();
      const page = clampPage(panel.querySelector<HTMLInputElement>('#rsp-ol-new-page')!.value);
      if (!title) {
        ctx.onToast('Type a title for the outline entry first.');
        panel.querySelector<HTMLInputElement>('#rsp-ol-new-title')?.focus();
        return;
      }
      panel.querySelector<HTMLInputElement>('#rsp-ol-new-title')!.value = '';
      panel.querySelector<HTMLInputElement>('#rsp-ol-new-page')!.value = '';
      save(addUserOutlineEntry(userList, { id: newId('ol'), title, page, level: 0 }));
      panel.querySelector<HTMLInputElement>('#rsp-ol-new-title')?.focus();
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-rsp-ol-del]').forEach((b) =>
      b.addEventListener('click', () => save(removeUserOutlineEntry(userList, b.dataset.rspOlDel!)))
    );
    panel.querySelectorAll<HTMLButtonElement>('[data-rsp-ol-in]').forEach((b) =>
      b.addEventListener('click', () => save(indentUserOutlineEntry(userList, b.dataset.rspOlIn!, 1)))
    );
    panel.querySelectorAll<HTMLButtonElement>('[data-rsp-ol-out]').forEach((b) =>
      b.addEventListener('click', () => save(indentUserOutlineEntry(userList, b.dataset.rspOlOut!, -1)))
    );
    panel.querySelectorAll<HTMLButtonElement>('[data-rsp-ol-edit]').forEach((b) =>
      b.addEventListener('click', () => {
        st.editingOutlineId = b.dataset.rspOlEdit!;
        draw(pdfTree, loadError);
        panel.querySelector<HTMLInputElement>('#rsp-ol-edit-title')?.focus();
      })
    );
    panel.querySelector('[data-rsp-ol-cancel]')?.addEventListener('click', () => {
      st.editingOutlineId = null;
      draw(pdfTree, loadError);
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-rsp-ol-save]').forEach((b) =>
      b.addEventListener('click', () => {
        const title = panel.querySelector<HTMLInputElement>('#rsp-ol-edit-title')!.value.trim();
        const page = clampPage(panel.querySelector<HTMLInputElement>('#rsp-ol-edit-page')!.value);
        st.editingOutlineId = null;
        save(updateUserOutlineEntry(userList, b.dataset.rspOlSave!, { title: title || `Page ${page}`, page }));
      })
    );
  };

  if (!pdfDoc) {
    draw(null, null);
    return;
  }
  draw(null, null);
  loadPdfOutline(pdfDoc)
    .then((tree) => {
      if (panel.isConnected && rs.sidePanel?.tab === 'outline') draw(tree, null);
    })
    .catch((err) => {
      if (panel.isConnected && rs.sidePanel?.tab === 'outline') draw(null, err instanceof Error ? err.message : String(err));
    });
}
