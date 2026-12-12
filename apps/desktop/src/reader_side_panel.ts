// Reader sidebar with tabs: Annotations (search, colour/tag/type filters, multi-select, add to
// note, Clipboard Stack, copy link, import from the PDF, save a copy with annotations, print),
// Pages (thumbnails), Outline (the PDF's outline and the user's own entries) and References.
// State lives in rs.sidePanel so a full reader re-render keeps the tab, filters and selection.
import type * as pdfjsLib from 'pdfjs-dist';
import { isTauriRuntime } from './bridge';
import { copyTextReporting } from './copy_text';
import { html, setHtml, type SafeHtml } from './html_util';
import { scrollReaderToPage } from './qiqqa_reader_nav';
import type { ReaderSession, ReaderSidePanelState, StageCleanupGroup } from './qiqqa_reader_types';
import {
  ANNOT_KIND_LABELS,
  annotationDeepLink,
  annotationFacets,
  annotationsToNoteMarkdown,
  collectReaderAnnotations,
  deleteAnnotationsWithUndo,
  emptyAnnotFilter,
  filterReaderAnnotations,
  toggleFacet,
  undoAnnotationDeletion,
  type ReaderAnnot,
  type ReaderAnnotKind,
} from './reader_annot_core';
import { colourNameOf } from './reader_zotero_palette';
import { exportAnnotatedPdf, importAnnotationsFromPdf, planImportFromPdf, printWithAnnotations } from './reader_annot_io';
import { planCount } from './reader_annot_pdf_core';
import { emitReaderClip, readerProvenanceUrl } from './reader_clip_events';
import { activePdfId } from './pdf_file_details';
import { jumpToPageRegion } from './reader_portals';
import { invalidateThumbnails, renderOutlineTab, renderPagesTab } from './reader_side_pages';
import { renderRefsTab } from './reader_side_refs';
import { ensureReaderSideStyles } from './reader_side_styles';

export const SIDE_PANEL_SECTION = { id: 'navigator', label: 'Annotations, pages & outline' };

const TABS: { id: ReaderSidePanelState['tab']; label: string }[] = [
  { id: 'annotations', label: 'Annotations' },
  { id: 'pages', label: 'Pages' },
  { id: 'outline', label: 'Outline' },
  { id: 'refs', label: 'References' },
];

export function sidePanelState(rv: ReaderSession): ReaderSidePanelState {
  if (!rv.rs.sidePanel) {
    rv.rs.sidePanel = { tab: 'annotations', filter: emptyAnnotFilter(), showFilters: false, selected: [], outlineQuery: '', editingOutlineId: null };
  }
  return rv.rs.sidePanel;
}

/** Static host markup placed in the left sidebar; mountReaderSidePanel fills it. */
export function sidePanelHostHtml(): string {
  return '<div class="infobar-item rsp-host" id="rsp-host" aria-label="Annotations, pages, outline and references"></div>';
}

/** Per-render data the tabs share (the PDF arrives after the first paint). */
interface PanelRuntime {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  cleanup: StageCleanupGroup | null;
  importable: number | null;
  /** Anchor for shift-click range selection. */
  lastClicked: string | null;
}

const runtimes = new WeakMap<ReaderSession, PanelRuntime>();

function runtime(rv: ReaderSession): PanelRuntime {
  let r = runtimes.get(rv);
  if (!r) {
    r = { pdfDoc: null, cleanup: null, importable: null, lastClicked: null };
    runtimes.set(rv, r);
  }
  return r;
}

export function mountReaderSidePanel(rv: ReaderSession): void {
  if (!rv.container.querySelector('#rsp-host')) return;
  ensureReaderSideStyles();
  rv.onAnnotationsChanged = () => {
    invalidateThumbnails();
    const st = sidePanelState(rv);
    if (st.tab === 'annotations') renderSidePanel(rv);
  };
  renderSidePanel(rv);
}

/** Called once the PDF is loaded (reader_pdf_extras). */
export function wireReaderSidePanelPdf(rv: ReaderSession, pdfDoc: pdfjsLib.PDFDocumentProxy, cleanup: StageCleanupGroup): void {
  const r = runtime(rv);
  r.pdfDoc = pdfDoc;
  r.cleanup = cleanup;
  rv.onPageShown = (page) => {
    const host = rv.container.querySelector<HTMLElement>('#rsp-host');
    host?.querySelectorAll<HTMLElement>('[data-rsp-thumb]').forEach((b) => {
      if (Number(b.dataset.rspThumb) === page) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
  };
  void refreshImportable(rv);
  renderSidePanel(rv);
}

async function refreshImportable(rv: ReaderSession): Promise<void> {
  const r = runtime(rv);
  try {
    const plan = await planImportFromPdf(rv);
    r.importable = plan ? planCount(plan) : null;
  } catch {
    // The count is a hint only; importing reports read errors when the user asks for it.
    r.importable = null;
  }
  if (sidePanelState(rv).tab === 'annotations' && !r.cleanup?.disposed) renderSidePanel(rv);
}

export function renderSidePanel(rv: ReaderSession): void {
  const host = rv.container.querySelector<HTMLElement>('#rsp-host');
  if (!host) return;
  const st = sidePanelState(rv);
  const count = collectReaderAnnotations(rv.extra).length;
  setHtml(
    host,
    html`<div class="rsp-tabs" role="tablist" aria-label="Reader sidebar">
        ${TABS.map(
          (t) => html`<button type="button" role="tab" class="rsp-tab" id="rsp-tab-${t.id}" data-rsp-tab="${t.id}"
            aria-selected="${String(st.tab === t.id)}" aria-controls="rsp-panel" tabindex="${st.tab === t.id ? '0' : '-1'}">${t.id === 'annotations' ? `${t.label} (${count})` : t.label}</button>`
        )}
      </div>
      <div id="rsp-panel" role="tabpanel" aria-labelledby="rsp-tab-${st.tab}"></div>`
  );
  host.querySelectorAll<HTMLButtonElement>('[data-rsp-tab]').forEach((b) => {
    b.addEventListener('click', () => {
      st.tab = b.dataset.rspTab as ReaderSidePanelState['tab'];
      renderSidePanel(rv);
      host.querySelector<HTMLElement>(`#rsp-tab-${st.tab}`)?.focus();
    });
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const i = TABS.findIndex((t) => t.id === st.tab);
      st.tab = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length].id;
      renderSidePanel(rv);
      host.querySelector<HTMLElement>(`#rsp-tab-${st.tab}`)?.focus();
    });
  });
  const panel = host.querySelector<HTMLElement>('#rsp-panel')!;
  const r = runtime(rv);
  if (st.tab === 'annotations') renderAnnotationsTab(rv, panel);
  else if (st.tab === 'pages') renderPagesTab(rv, panel, r.pdfDoc, r.cleanup);
  else if (st.tab === 'outline') renderOutlineTab(rv, panel, r.pdfDoc);
  else renderRefsTab(rv, panel, r.pdfDoc);
}

/** Scrolls to the annotation and flashes its area. */
export function jumpToAnnotation(rv: ReaderSession, a: Pick<ReaderAnnot, 'page' | 'bbox'>): void {
  const sheet = rv.container.querySelector(`#pr-stage [data-page-sheet="${a.page}"]`);
  if (sheet && a.bbox) jumpToPageRegion(rv, a.page, a.bbox.top, a.bbox.height);
  else scrollReaderToPage(rv, a.page);
}

function kindIcon(k: ReaderAnnotKind): string {
  return { highlight: '▮', underline: 'U̲', strike: 'S̶', squiggly: '〰', box: '▢', callout: '◰', ink: '✎' }[k];
}

function renderAnnotationsTab(rv: ReaderSession, panel: HTMLElement): void {
  const { ctx, doc, extra } = rv;
  const st = sidePanelState(rv);
  const r = runtime(rv);
  const all = collectReaderAnnotations(extra);
  const keys = new Set(all.map((a) => a.key));
  st.selected = st.selected.filter((k) => keys.has(k));
  const shown = filterReaderAnnotations(all, st.filter);
  const facets = annotationFacets(all);
  const selected = all.filter((a) => st.selected.includes(a.key));
  const activeFilters = st.filter.colors.length + st.filter.tags.length + st.filter.kinds.length;
  const allShownSelected = shown.length > 0 && shown.every((a) => st.selected.includes(a.key));

  const facetHtml: SafeHtml | '' = st.showFilters
    ? html`<div class="rsp-facets" id="rsp-facets">
        ${facets.colors.length
          ? html`<h4>Colour</h4><div class="rsp-row">${facets.colors.map(
              (c) => html`<button type="button" class="rsp-swatch" data-rsp-color="${c.color}" aria-pressed="${String(st.filter.colors.includes(c.color))}"
                aria-label="${colourNameOf(c.color)} (${c.count})" title="${colourNameOf(c.color)} (${c.count})"></button>`
            )}</div>`
          : ''}
        <h4>Type</h4>
        <div class="rsp-row">${facets.kinds.map(
          (k) => html`<button type="button" class="rsp-chip" data-rsp-kind="${k.kind}" aria-pressed="${String(st.filter.kinds.includes(k.kind))}">${ANNOT_KIND_LABELS[k.kind]} (${k.count})</button>`
        )}</div>
        ${facets.tags.length
          ? html`<h4>Tag</h4><div class="rsp-row">${facets.tags.map(
              (t) => html`<button type="button" class="rsp-chip" data-rsp-tagf="${t.tag}" aria-pressed="${String(st.filter.tags.includes(t.tag))}">#${t.tag} (${t.count})</button>`
            )}</div>`
          : ''}
        ${activeFilters ? html`<button type="button" class="aug-small-btn rsp-btn" id="rsp-clear-filters">Clear filters</button>` : ''}
      </div>`
    : '';

  setHtml(
    panel,
    html`
      <div class="rsp-row">
        <input type="search" id="rsp-annot-q" value="${st.filter.query}" placeholder="Search annotations" aria-label="Search annotations" autocomplete="off" />
        <button type="button" class="aug-small-btn rsp-btn" id="rsp-filter-toggle" aria-expanded="${String(st.showFilters)}" aria-controls="rsp-facets">Filter${activeFilters ? ` (${activeFilters})` : ''}</button>
      </div>
      ${facetHtml}
      <div class="rsp-row">
        <button type="button" class="aug-small-btn rsp-btn" id="rsp-sel-all" ${shown.length ? '' : 'disabled'}>${allShownSelected ? 'Select none' : `Select all (${shown.length})`}</button>
        <span class="rsp-muted" aria-live="polite">${selected.length ? `${selected.length} selected` : `${shown.length} of ${all.length} shown`}</span>
      </div>
      <div class="rsp-row" role="group" aria-label="Actions on selected annotations">
        <button type="button" class="aug-small-btn rsp-btn" id="rsp-add-note" ${selected.length ? '' : 'disabled'} title="Create a note with the selected annotations, their pages, comments and links">Add to note</button>
        <button type="button" class="aug-small-btn rsp-btn" id="rsp-add-stack" ${selected.length ? '' : 'disabled'} title="Send the selected annotations to the Clipboard Stack">Add to Clipboard Stack</button>
        <button type="button" class="aug-small-btn rsp-btn" id="rsp-copy-links" ${selected.length ? '' : 'disabled'} title="Copy folio:// links that open this paper at each annotation">Copy link${selected.length > 1 ? 's' : ''}</button>
        <button type="button" class="aug-small-btn rsp-btn" id="rsp-delete" ${selected.length ? '' : 'disabled'}>Delete</button>
        ${st.lastDeletion?.count && st.lastDeletion.docId === doc.id
          ? html`<button type="button" class="aug-small-btn rsp-btn" id="rsp-undo-delete" title="Put back the annotations you just deleted">Undo delete (${String(st.lastDeletion.count)})</button>`
          : ''}
      </div>
      <div class="rsp-list" role="list" aria-label="Annotations">
        ${shown.length
          ? shown.map((a) => {
              const isSel = st.selected.includes(a.key);
              const body = a.text.trim() || (a.kind === 'ink' ? 'Drawing' : '(no text)');
              return html`<div role="listitem" class="rsp-card ${isSel ? 'is-selected' : ''}" data-rsp-card="${a.key}">
                  <input type="checkbox" data-rsp-sel="${a.key}" aria-label="Select ${ANNOT_KIND_LABELS[a.kind]} on page ${a.page}" ${isSel ? 'checked' : ''} />
                  <button type="button" class="rsp-card-main" data-rsp-go="${a.key}" title="Go to page ${a.page}">
                    <span class="rsp-card-head"><span aria-hidden="true">${kindIcon(a.kind)}</span><span>${ANNOT_KIND_LABELS[a.kind]}</span><span>p. ${a.page}</span></span>
                    <span class="rsp-card-text">${body}</span>
                    ${a.comment.trim() ? html`<span class="rsp-card-comment">${a.comment}</span>` : ''}
                    ${a.tags.length ? html`<span class="rsp-card-tags">${a.tags.map((t) => `#${t}`).join(' ')}</span>` : ''}
                  </button>
                </div>`;
            })
          : html`<p class="rsp-note">${all.length ? 'No annotation matches the search or filters.' : 'No annotations yet. Highlight text, draw a box note or use Ink; they are listed here.'}</p>`}
      </div>
      <div class="rsp-row" role="group" aria-label="Annotations in the PDF file">
        ${r.importable
          ? html`<button type="button" class="aug-small-btn rsp-btn" id="rsp-import">Import ${r.importable} annotation${r.importable === 1 ? '' : 's'} from this PDF</button>`
          : ''}
        ${isTauriRuntime() ? html`<button type="button" class="aug-small-btn rsp-btn" id="rsp-export" ${all.length ? '' : 'disabled'}>Save PDF with annotations…</button>` : ''}
        <button type="button" class="aug-small-btn rsp-btn" id="rsp-print" ${r.pdfDoc ? '' : 'disabled'}>Print with annotations…</button>
      </div>
      ${isTauriRuntime() ? '' : html`<p class="rsp-note">Saving a PDF copy with annotations needs the Folio desktop app.</p>`}
    `
  );

  // Paint each card's colour bar (CSSOM, not an inline style attribute).
  panel.querySelectorAll<HTMLElement>('[data-rsp-card]').forEach((el) => {
    const a = all.find((x) => x.key === el.dataset.rspCard);
    if (a) el.style.borderLeftColor = a.color || 'transparent';
  });
  panel.querySelectorAll<HTMLElement>('[data-rsp-color]').forEach((el) => {
    el.style.background = el.dataset.rspColor || '';
  });

  const rerender = (focusSel?: string) => {
    renderAnnotationsTab(rv, panel);
    if (focusSel) panel.querySelector<HTMLElement>(focusSel)?.focus();
  };

  const q = panel.querySelector<HTMLInputElement>('#rsp-annot-q')!;
  q.addEventListener('input', () => {
    st.filter.query = q.value;
    const caret = q.selectionStart ?? q.value.length;
    rerender('#rsp-annot-q');
    const nq = panel.querySelector<HTMLInputElement>('#rsp-annot-q');
    nq?.setSelectionRange(caret, caret);
  });
  panel.querySelector('#rsp-filter-toggle')?.addEventListener('click', () => {
    st.showFilters = !st.showFilters;
    rerender('#rsp-filter-toggle');
  });
  panel.querySelectorAll<HTMLButtonElement>('[data-rsp-color]').forEach((b) =>
    b.addEventListener('click', () => {
      st.filter.colors = toggleFacet(st.filter.colors, b.dataset.rspColor!);
      rerender(`[data-rsp-color="${b.dataset.rspColor}"]`);
    })
  );
  panel.querySelectorAll<HTMLButtonElement>('[data-rsp-kind]').forEach((b) =>
    b.addEventListener('click', () => {
      st.filter.kinds = toggleFacet(st.filter.kinds, b.dataset.rspKind as ReaderAnnotKind);
      rerender(`[data-rsp-kind="${b.dataset.rspKind}"]`);
    })
  );
  panel.querySelectorAll<HTMLButtonElement>('[data-rsp-tagf]').forEach((b) =>
    b.addEventListener('click', () => {
      st.filter.tags = toggleFacet(st.filter.tags, b.dataset.rspTagf!);
      rerender();
    })
  );
  panel.querySelector('#rsp-clear-filters')?.addEventListener('click', () => {
    st.filter = { ...emptyAnnotFilter(), query: st.filter.query };
    rerender('#rsp-filter-toggle');
  });
  panel.querySelector('#rsp-sel-all')?.addEventListener('click', () => {
    const shownKeys = shown.map((a) => a.key);
    st.selected = allShownSelected ? st.selected.filter((k) => !shownKeys.includes(k)) : [...new Set([...st.selected, ...shownKeys])];
    rerender('#rsp-sel-all');
  });
  panel.querySelectorAll<HTMLInputElement>('[data-rsp-sel]').forEach((cb) =>
    cb.addEventListener('click', (e) => {
      const key = cb.dataset.rspSel!;
      const order = shown.map((a) => a.key);
      if ((e as MouseEvent).shiftKey && r.lastClicked && order.includes(r.lastClicked)) {
        const [i, j] = [order.indexOf(r.lastClicked), order.indexOf(key)].sort((x, y) => x - y);
        st.selected = [...new Set([...st.selected, ...order.slice(i, j + 1)])];
      } else {
        st.selected = cb.checked ? [...st.selected, key] : st.selected.filter((k) => k !== key);
      }
      r.lastClicked = key;
      rerender(`[data-rsp-sel="${key}"]`);
    })
  );
  panel.querySelectorAll<HTMLButtonElement>('[data-rsp-go]').forEach((b) =>
    b.addEventListener('click', () => {
      const a = all.find((x) => x.key === b.dataset.rspGo);
      if (a) jumpToAnnotation(rv, a);
    })
  );

  panel.querySelector('#rsp-add-note')?.addEventListener('click', () => {
    if (!selected.length) return;
    const md = annotationsToNoteMarkdown(doc, selected, ctx.libraryId);
    if (ctx.onCreateNoteFromMarkdown) ctx.onCreateNoteFromMarkdown(doc, md);
    else ctx.onClipToNote(doc, md, `${selected.length} annotation${selected.length === 1 ? '' : 's'}`);
  });
  panel.querySelector('#rsp-add-stack')?.addEventListener('click', () => {
    let taken = 0;
    for (const a of selected) {
      const text = a.text.trim() || `${ANNOT_KIND_LABELS[a.kind]} on p. ${a.page}`;
      const ok = emitReaderClip({
        text,
        contentType: a.text.trim() ? 'quote' : 'text',
        origin: 'Reader',
        sourceDocId: doc.id,
        sourceLibraryId: ctx.libraryId,
        sourcePdfId: activePdfId(doc),
        citekey: doc.citekey,
        authors: doc.authors_display,
        year: doc.year ?? null,
        page: a.page,
        highlightColor: a.color || undefined,
        note: [a.comment.trim(), a.tags.map((t) => `#${t}`).join(' ')].filter(Boolean).join(' '),
        provenanceUrl: a.bbox ? annotationDeepLink(doc.id, a, ctx.libraryId, activePdfId(doc)) : readerProvenanceUrl(doc.id, a.page, activePdfId(doc)),
        createdAt: new Date().toISOString(),
      });
      if (!ok) break;
      taken++;
    }
    if (taken === selected.length) ctx.onToast(`Added ${taken} annotation${taken === 1 ? '' : 's'} to the Clipboard Stack.`);
    else {
      const md = annotationsToNoteMarkdown(doc, selected, ctx.libraryId);
      void copyTextReporting(md, `The Clipboard Stack took ${taken} of ${selected.length}; copied all ${selected.length} as Markdown to the system clipboard instead.`, ctx.onToast);
    }
  });
  panel.querySelector('#rsp-copy-links')?.addEventListener('click', () => {
    const links = selected.map((a) => annotationDeepLink(doc.id, a, ctx.libraryId, activePdfId(doc))).join('\n');
    void copyTextReporting(
      links,
      `Copied ${selected.length === 1 ? 'a link' : `${selected.length} links`} to ${selected.length === 1 ? 'the annotation' : 'the annotations'}. Paste into a note: clicking it opens this paper there.`,
      ctx.onToast
    );
  });
  panel.querySelector('#rsp-delete')?.addEventListener('click', () => {
    if (!selected.length) return;
    if (!window.confirm(`Delete ${selected.length} annotation${selected.length === 1 ? '' : 's'}? You can undo this from the sidebar.`)) return;
    const del = deleteAnnotationsWithUndo(extra, selected.map((a) => a.key));
    st.selected = [];
    st.lastDeletion = { ...del, docId: doc.id };
    ctx.onMutateDoc(doc);
    ctx.onToast(`Deleted ${del.count} annotation${del.count === 1 ? '' : 's'}. Press Undo delete in the sidebar to put ${del.count === 1 ? 'it' : 'them'} back.`);
    ctx.onRerender();
  });
  panel.querySelector('#rsp-undo-delete')?.addEventListener('click', () => {
    const del = st.lastDeletion;
    if (!del || del.docId !== doc.id) return;
    st.lastDeletion = null;
    const n = undoAnnotationDeletion(extra, del);
    ctx.onMutateDoc(doc);
    ctx.onToast(`Restored ${n} annotation${n === 1 ? '' : 's'}.`);
    ctx.onRerender();
  });
  panel.querySelector('#rsp-import')?.addEventListener('click', () => {
    void importAnnotationsFromPdf(rv);
  });
  panel.querySelector('#rsp-export')?.addEventListener('click', () => {
    void exportAnnotatedPdf(rv);
  });
  panel.querySelector('#rsp-print')?.addEventListener('click', () => {
    void printWithAnnotations(rv);
  });
}
