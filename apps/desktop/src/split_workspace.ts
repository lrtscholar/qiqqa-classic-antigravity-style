import { checkCitationLink } from './citation_link';
// Fully Customizable Multi-Pane Split Workspace (Halves, 3-Pane, Quarters 2x2)
// with Pointer/Touch Drag-to-Resize Dividers, Multi-Monitor Pop-Out Windows,
// Same-Doc Reference Split, Embedded Word (.docx) & IronCalc Excel (.xlsx) Panes,
// Stylus Ink Pad + Searchable Ink Retrieval, and Interactive Citation Map + Citing.

import {
  invokeDesktop,
  invokeDesktopOrThrow,
  desktopStep,
  invokeDesktopReporting,
  isTauriRuntime,
  studioCasUrl,
  type CitationNetworkDto,
  type DocRecord,
  type InkNoteHitDto,
  type InkNotebookRecord,
  type InkStrokeItem,
  type NativeDocDetailPayload,
  type NoteRecord,
  type SpreadsheetWorkbookDto,
  type WordDocumentModelDto,
} from './bridge';
import { drawLiveCitationNetwork, type RenderedGraphNode } from './discovery';
import { renderEpubChapterHtml } from './epub_reader';
import { renderInkCanvasSurface } from './ink';
import {
  mountSpreadsheetPane,
  mountWordEditorPane,
} from './office_panes';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';

export type SplitLayoutPreset = 'single' | 'split-v' | 'split-h' | 'triple' | 'quarters';
export type PaneContentKind = 'doc' | 'word' | 'sheet' | 'note' | 'ink' | 'citnet';

export interface SplitPaneConfig {
  id: string;
  kind: PaneContentKind;
  docId: string;
  page: number;
  zoom: number;
  noteId: string;
  notebookId: string;
  inkPage: number;
  penOnly: boolean;
  citEdgeFilter: 'all' | 'backward' | 'forward';
}

export interface SplitWorkspaceState {
  preset: SplitLayoutPreset;
  splitX: number; // 18..82 (%)
  splitYLeft: number; // 18..82 (%)
  splitYRight: number; // 18..82 (%)
  panes: SplitPaneConfig[];
}

export interface SplitWorkspaceHostCtx {
  libraryId: string;
  theme: 'light' | 'dark';
  touchMode: boolean;
  docs: DocRecord[];
  notes: NoteRecord[];
  notebooks: InkNotebookRecord[];
  wordDoc: WordDocumentModelDto;
  workbook: SpreadsheetWorkbookDto;
  citationNet: CitationNetworkDto | null;
  wsState: SplitWorkspaceState;
  onWordChange: (next: WordDocumentModelDto) => void;
  onWorkbookChange: (next: SpreadsheetWorkbookDto) => void;
  onCitationNetChange: (next: CitationNetworkDto) => void;
  onNoteSaved: (note: NoteRecord) => void;
  onToast: (msg: string) => void;
  onPersistState: () => void;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function createDefaultSplitWorkspaceState(
  docs: DocRecord[],
  notes: NoteRecord[],
  notebooks: InkNotebookRecord[]
): SplitWorkspaceState {
  const d0 = docs[0]?.id || '';
  const d1 = docs[1]?.id || d0;
  const n0 = notes[0]?.id || '';
  const nb0 = notebooks[0]?.id || 'nb-default';
  return {
    preset: 'split-v',
    splitX: 52,
    splitYLeft: 52,
    splitYRight: 52,
    panes: [
      {
        id: 'pane-1',
        kind: 'doc',
        docId: d0,
        page: 1,
        zoom: 1.1,
        noteId: n0,
        notebookId: nb0,
        inkPage: 0,
        penOnly: false,
        citEdgeFilter: 'all',
      },
      {
        id: 'pane-2',
        kind: 'word',
        docId: d1,
        page: 1,
        zoom: 1.1,
        noteId: n0,
        notebookId: nb0,
        inkPage: 0,
        penOnly: false,
        citEdgeFilter: 'all',
      },
      {
        id: 'pane-3',
        kind: 'sheet',
        docId: d0,
        page: 1,
        zoom: 1.0,
        noteId: n0,
        notebookId: nb0,
        inkPage: 0,
        penOnly: false,
        citEdgeFilter: 'all',
      },
      {
        id: 'pane-4',
        kind: 'citnet',
        docId: d1,
        page: 1,
        zoom: 1.0,
        noteId: n0,
        notebookId: nb0,
        inkPage: 0,
        penOnly: false,
        citEdgeFilter: 'all',
      },
    ],
  };
}

function visiblePaneCount(preset: SplitLayoutPreset): number {
  switch (preset) {
    case 'single':
      return 1;
    case 'split-v':
    case 'split-h':
      return 2;
    case 'triple':
      return 3;
    case 'quarters':
      return 4;
  }
}

/// Mounts the customizable Split Studio workspace (Halves / 3-Pane / Quarters 2x2) inside `host`.
export function mountSplitWorkspace(host: HTMLElement, ctx: SplitWorkspaceHostCtx) {
  const ws = ctx.wsState;
  const ensurePaneDefaults = () => {
    const fallbackDoc = ctx.docs[0]?.id || '';
    const fallbackNote = ctx.notes[0]?.id || '';
    const fallbackNb = ctx.notebooks[0]?.id || 'nb-default';
    for (const p of ws.panes) {
      if (!p.docId && fallbackDoc) p.docId = fallbackDoc;
      if (!p.noteId && fallbackNote) p.noteId = fallbackNote;
      if (!p.notebookId && fallbackNb) p.notebookId = fallbackNb;
    }
  };
  ensurePaneDefaults();

  const render = () => {
    const activeCount = visiblePaneCount(ws.preset);
    const panes = ws.panes.slice(0, activeCount);

    let gridHtml = '';
    if (ws.preset === 'single') {
      gridHtml = `<div class="split-slot" data-slot="0"></div>`;
    } else if (ws.preset === 'split-v') {
      gridHtml = `
        <div class="split-row-flex" id="split-root-h">
          <div class="split-slot" data-slot="0" style="width:${ws.splitX}%;"></div>
          <div class="split-divider vertical" id="div-x" title="Drag to resize · Double-click to reset 50/50"></div>
          <div class="split-slot" data-slot="1" style="flex:1;"></div>
        </div>`;
    } else if (ws.preset === 'split-h') {
      gridHtml = `
        <div class="split-col-flex" id="split-root-v">
          <div class="split-slot" data-slot="0" style="height:${ws.splitYLeft}%;"></div>
          <div class="split-divider horizontal" id="div-yl" title="Drag to resize · Double-click to reset 50/50"></div>
          <div class="split-slot" data-slot="1" style="flex:1;"></div>
        </div>`;
    } else if (ws.preset === 'triple') {
      gridHtml = `
        <div class="split-row-flex" id="split-root-h">
          <div class="split-slot" data-slot="0" style="width:${ws.splitX}%;"></div>
          <div class="split-divider vertical" id="div-x" title="Drag to resize"></div>
          <div class="split-col-flex" style="flex:1;" id="split-right-v">
            <div class="split-slot" data-slot="1" style="height:${ws.splitYRight}%;"></div>
            <div class="split-divider horizontal" id="div-yr" title="Drag to resize"></div>
            <div class="split-slot" data-slot="2" style="flex:1;"></div>
          </div>
        </div>`;
    } else {
      // quarters (2x2)
      gridHtml = `
        <div class="split-row-flex" id="split-root-h">
          <div class="split-col-flex" style="width:${ws.splitX}%;" id="split-left-v">
            <div class="split-slot" data-slot="0" style="height:${ws.splitYLeft}%;"></div>
            <div class="split-divider horizontal" id="div-yl" title="Drag to resize"></div>
            <div class="split-slot" data-slot="2" style="flex:1;"></div>
          </div>
          <div class="split-divider vertical" id="div-x" title="Drag to resize"></div>
          <div class="split-col-flex" style="flex:1;" id="split-right-v">
            <div class="split-slot" data-slot="1" style="height:${ws.splitYRight}%;"></div>
            <div class="split-divider horizontal" id="div-yr" title="Drag to resize"></div>
            <div class="split-slot" data-slot="3" style="flex:1;"></div>
          </div>
        </div>`;
    }

    host.innerHTML = `
      <div class="split-studio-shell">
        <div class="subbar split-preset-bar">
          <span style="font-weight:700;font-size:12px;color:var(--ink-primary);">Split Studio</span>
          <div class="split-preset-group">
            <button class="btn ${ws.preset === 'single' ? 'btn-primary' : ''}" data-preset="single">1 Pane</button>
            <button class="btn ${ws.preset === 'split-v' ? 'btn-primary' : ''}" data-preset="split-v">Half L | R</button>
            <button class="btn ${ws.preset === 'split-h' ? 'btn-primary' : ''}" data-preset="split-h">Half T / B</button>
            <button class="btn ${ws.preset === 'triple' ? 'btn-primary' : ''}" data-preset="triple">3-Pane (1 | 2)</button>
            <button class="btn ${ws.preset === 'quarters' ? 'btn-primary' : ''}" data-preset="quarters">Quarters 2×2</button>
          </div>
          <button class="btn" id="btn-split-same-refs" title="Open the same document side-by-side with Pane 2 jumped to References">Same Doc + Refs</button>
          <button class="btn" id="btn-split-pdf-word" title="PDF/EPUB on Left + Word (.docx) Manuscript on Right">PDF + Word</button>
          <button class="btn" id="btn-split-pdf-sheet" title="PDF/EPUB on Left + IronCalc Excel Matrix on Right">PDF + Excel</button>
          <button class="btn" id="btn-split-pdf-ink" title="PDF/EPUB on Left + Stylus Handwriting Pad on Right">PDF + Stylus Ink</button>
          <button class="btn" id="btn-split-reset-ratios" style="margin-left:auto;">Reset 50/50</button>
        </div>
        <div class="split-grid-stage">
          ${gridHtml}
        </div>
      </div>
    `;

    // Wire preset & quick-workflow buttons
    host.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ws.preset = btn.dataset.preset as SplitLayoutPreset;
        ctx.onPersistState();
        render();
      });
    });

    host.querySelector('#btn-split-same-refs')?.addEventListener('click', async () => {
      const primaryDoc = ws.panes[0].docId || ctx.docs[0]?.id || '';
      ws.preset = 'split-v';
      ws.panes[0].kind = 'doc';
      ws.panes[0].docId = primaryDoc;
      ws.panes[1].kind = 'doc';
      ws.panes[1].docId = primaryDoc;
      let refPage = Math.max(1, (ctx.docs.find((d) => d.id === primaryDoc)?.page_or_spine_cnt || 1));
      if (isTauriRuntime() && primaryDoc) {
        const detected = await invokeDesktop<number | null>('detect_references_page', {
          docId: primaryDoc,
        });
        if (detected && detected >= 1) refPage = detected;
      }
      ws.panes[1].page = refPage;
      ctx.onPersistState();
      ctx.onToast(`Opened same document side-by-side · Pane 2 jumped to References (p.${refPage})`);
      render();
    });

    host.querySelector('#btn-split-pdf-word')?.addEventListener('click', () => {
      ws.preset = 'split-v';
      ws.panes[0].kind = 'doc';
      ws.panes[1].kind = 'word';
      ctx.onPersistState();
      render();
    });

    host.querySelector('#btn-split-pdf-sheet')?.addEventListener('click', () => {
      ws.preset = 'split-v';
      ws.panes[0].kind = 'doc';
      ws.panes[1].kind = 'sheet';
      ctx.onPersistState();
      render();
    });

    host.querySelector('#btn-split-pdf-ink')?.addEventListener('click', () => {
      ws.preset = 'split-v';
      ws.panes[0].kind = 'doc';
      ws.panes[1].kind = 'ink';
      ctx.onPersistState();
      render();
    });

    host.querySelector('#btn-split-reset-ratios')?.addEventListener('click', () => {
      ws.splitX = 50;
      ws.splitYLeft = 50;
      ws.splitYRight = 50;
      ctx.onPersistState();
      render();
    });

    // Wire Pointer-Events resizable dividers (works with Mouse, Finger Touch & Stylus!)
    wireDivider(
      host.querySelector('#div-x'),
      host.querySelector('#split-root-h'),
      'horizontal-drag',
      (pct) => {
        ws.splitX = pct;
        const leftChild = host.querySelector('#split-root-h')?.firstElementChild as HTMLElement | null;
        if (leftChild) leftChild.style.width = `${pct}%`;
      },
      () => {
        ws.splitX = 50;
        ctx.onPersistState();
        render();
      },
      ctx.onPersistState
    );

    wireDivider(
      host.querySelector('#div-yl'),
      host.querySelector('#split-left-v') || host.querySelector('#split-root-v'),
      'vertical-drag',
      (pct) => {
        ws.splitYLeft = pct;
        const parent = host.querySelector('#split-left-v') || host.querySelector('#split-root-v');
        const topChild = parent?.firstElementChild as HTMLElement | null;
        if (topChild) topChild.style.height = `${pct}%`;
      },
      () => {
        ws.splitYLeft = 50;
        ctx.onPersistState();
        render();
      },
      ctx.onPersistState
    );

    wireDivider(
      host.querySelector('#div-yr'),
      host.querySelector('#split-right-v'),
      'vertical-drag',
      (pct) => {
        ws.splitYRight = pct;
        const topChild = host.querySelector('#split-right-v')?.firstElementChild as HTMLElement | null;
        if (topChild) topChild.style.height = `${pct}%`;
      },
      () => {
        ws.splitYRight = 50;
        ctx.onPersistState();
        render();
      },
      ctx.onPersistState
    );

    // Mount each active pane independently
    panes.forEach((paneCfg, slotIdx) => {
      const slotEl = host.querySelector<HTMLElement>(`.split-slot[data-slot="${slotIdx}"]`);
      if (slotEl) {
        mountSingleWorkspacePane(slotEl, paneCfg, slotIdx, ctx, render);
      }
    });
  };

  render();
}

function wireDivider(
  divider: HTMLElement | null,
  container: HTMLElement | null,
  axis: 'horizontal-drag' | 'vertical-drag',
  onMovePct: (pct: number) => void,
  onReset: () => void,
  onDone: () => void
) {
  if (!divider || !container) return;
  let dragging = false;

  divider.addEventListener('dblclick', onReset);
  divider.addEventListener('pointerdown', (e) => {
    dragging = true;
    divider.setPointerCapture(e.pointerId);
    divider.classList.add('dragging');
    e.preventDefault();
  });
  divider.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const rect = container.getBoundingClientRect();
    const raw =
      axis === 'horizontal-drag'
        ? ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100
        : ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
    const clamped = Math.max(18, Math.min(82, Math.round(raw * 10) / 10));
    onMovePct(clamped);
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    divider.classList.remove('dragging');
    onDone();
  };
  divider.addEventListener('pointerup', end);
  divider.addEventListener('pointercancel', end);
}

/// Mounts a single self-contained pane (used BOTH inside Split Studio slots AND inside popped-out OS windows!).
export function mountSingleWorkspacePane(
  slotEl: HTMLElement,
  pane: SplitPaneConfig,
  slotIdx: number,
  ctx: SplitWorkspaceHostCtx,
  rerenderWorkspace: () => void,
  isPopOutWindow = false
) {
  const kindLabels: Record<PaneContentKind, string> = {
    doc: 'PDF / EPUB',
    word: 'Word (.docx)',
    sheet: 'Spreadsheet (.xlsx)',
    note: 'Notes (MD)',
    ink: 'Stylus Ink',
    citnet: 'Citation Map',
  };

  slotEl.innerHTML = `
    <div class="split-pane-card">
      <div class="split-pane-header">
        <span class="split-pane-num">P${slotIdx + 1}</span>
        <select class="inline-select split-kind-select" data-pkind>
          ${(Object.keys(kindLabels) as PaneContentKind[])
            .map(
              (k) =>
                `<option value="${k}" ${pane.kind === k ? 'selected' : ''}>${kindLabels[k]}</option>`
            )
            .join('')}
        </select>
        <div class="split-pane-extra-controls" data-pcontrols></div>
        ${
          !isPopOutWindow
            ? `<button class="btn split-popout-btn" data-popout title="Pop this pane out into an independent OS window for another monitor">↗ Pop Out</button>`
            : `<span class="pill">Popped-Out Window</span>`
        }
      </div>
      <div class="split-pane-body" data-pbody></div>
    </div>
  `;

  const kindSel = slotEl.querySelector<HTMLSelectElement>('[data-pkind]');
  kindSel?.addEventListener('change', () => {
    pane.kind = kindSel.value as PaneContentKind;
    ctx.onPersistState();
    mountSingleWorkspacePane(slotEl, pane, slotIdx, ctx, rerenderWorkspace, isPopOutWindow);
  });

  slotEl.querySelector('[data-popout]')?.addEventListener('click', async () => {
    const title = `${kindLabels[pane.kind]} (Pane ${slotIdx + 1})`;
    if (isTauriRuntime()) {
      const opened = await invokeDesktopReporting('open_workspace_pane_window', {
        paneId: `${pane.id}_${pane.kind}_${Date.now() % 10000}`,
        kind: pane.kind,
        title,
        libraryId: ctx.libraryId,
        docId: pane.docId || null,
        page: pane.page,
        noteId: pane.noteId || null,
        notebookId: pane.notebookId || null,
      }, ctx.onToast);
      if (opened !== null) ctx.onToast(`Opened ${title} in its own window.`);
    } else {
      const q = new URLSearchParams({
        view: 'pane',
        kind: pane.kind,
        lib: ctx.libraryId,
        doc: pane.docId,
        page: String(pane.page),
        note: pane.noteId,
        notebook: pane.notebookId,
      });
      const win = window.open(`${window.location.pathname}?${q.toString()}`, '_blank', 'width=920,height=820');
      ctx.onToast(win ? `Opened ${title} in a new browser window.` : 'The browser blocked the new window. Allow pop-ups for this page and try again.');
    }
  });

  const controlsEl = slotEl.querySelector<HTMLElement>('[data-pcontrols]');
  const bodyEl = slotEl.querySelector<HTMLElement>('[data-pbody]');
  if (!controlsEl || !bodyEl) return;

  if (pane.kind === 'doc') {
    mountDocSplitPane(controlsEl, bodyEl, pane, slotIdx, ctx, rerenderWorkspace);
  } else if (pane.kind === 'word') {
    mountWordEditorPane(bodyEl, {
      libraryId: ctx.libraryId,
      docs: ctx.docs,
      docModel: ctx.wordDoc,
      onChange: ctx.onWordChange,
      onToast: ctx.onToast,
    });
  } else if (pane.kind === 'sheet') {
    mountSpreadsheetPane(bodyEl, {
      libraryId: ctx.libraryId,
      workbook: ctx.workbook,
      getLibraryDocs: () => ctx.docs,
      onChange: ctx.onWorkbookChange,
      onToast: ctx.onToast,
    });
  } else if (pane.kind === 'note') {
    mountNoteSplitPane(controlsEl, bodyEl, pane, ctx);
  } else if (pane.kind === 'ink') {
    mountInkSplitPane(controlsEl, bodyEl, pane, ctx);
  } else if (pane.kind === 'citnet') {
    mountCitationMapSplitPane(controlsEl, bodyEl, pane, ctx, rerenderWorkspace);
  }
}

// ── 1. Independent PDF / EPUB Document Split Pane (with Pinch-to-Zoom + Same-Doc Refs Jump) ──
function mountDocSplitPane(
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
      <button class="btn" data-dprev>←</button>
      <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));min-width:54px;text-align:center;" data-dpagelbl>p.${pane.page}/${total}</span>
      <button class="btn" data-dnext>→</button>
      <button class="btn" data-dzout>−</button>
      <span style="font-family:var(--font-mono);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">${Math.round(pane.zoom * 100)}%</span>
      <button class="btn" data-dzin>+</button>
      <button class="btn" data-drefs title="Jump to this document's References / Bibliography section">Refs</button>
      <button class="btn" data-dclone title="Open this same document in the next pane jumped to References">Clone Refs →</button>
    `;

    controlsEl.querySelector<HTMLSelectElement>('[data-doc-sel]')?.addEventListener('change', (e) => {
      pane.docId = (e.target as HTMLSelectElement).value;
      pane.page = 1;
      ctx.onPersistState();
      void renderDoc();
    });
    controlsEl.querySelector('[data-dprev]')?.addEventListener('click', () => {
      pane.page = Math.max(1, pane.page - 1);
      ctx.onPersistState();
      void renderDoc();
    });
    controlsEl.querySelector('[data-dnext]')?.addEventListener('click', () => {
      pane.page = Math.min(total, pane.page + 1);
      ctx.onPersistState();
      void renderDoc();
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
      let target = total;
      if (isTauriRuntime()) {
        const detected = await invokeDesktop<number | null>('detect_references_page', {
          docId: doc.id,
        });
        if (detected && detected >= 1) target = detected;
      }
      pane.page = target;
      ctx.onPersistState();
      ctx.onToast(`Jumped to References section (p.${target})`);
      void renderDoc();
    });
    controlsEl.querySelector('[data-dclone]')?.addEventListener('click', async () => {
      const nextSlot = slotIdx === 0 ? 1 : 0;
      if (ctx.wsState.preset === 'single') ctx.wsState.preset = 'split-v';
      ctx.wsState.panes[nextSlot].kind = 'doc';
      ctx.wsState.panes[nextSlot].docId = doc.id;
      let target = total;
      if (isTauriRuntime()) {
        const detected = await invokeDesktop<number | null>('detect_references_page', {
          docId: doc.id,
        });
        if (detected && detected >= 1) target = detected;
      }
      ctx.wsState.panes[nextSlot].page = target;
      ctx.onPersistState();
      ctx.onToast(`Cloned "${doc.title.slice(0, 28)}" into Pane ${nextSlot + 1} at References (p.${target})`);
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
function mountNoteSplitPane(
  controlsEl: HTMLElement,
  bodyEl: HTMLElement,
  pane: SplitPaneConfig,
  ctx: SplitWorkspaceHostCtx
) {
  let activeNote = ctx.notes.find((n) => n.id === pane.noteId) || ctx.notes[0];
  if (!activeNote) {
    activeNote = { id: '', title: 'Side-by-Side Research Notes', markdown_cache: '# Reading Notes\n\n' };
  }

  controlsEl.innerHTML = `
    <select class="inline-select" data-nsel style="max-width:170px;">
      ${ctx.notes
        .map(
          (n) =>
            `<option value="${escapeHtml(n.id)}" ${n.id === activeNote.id ? 'selected' : ''}>${escapeHtml(n.title.slice(0, 28))}</option>`
        )
        .join('')}
      <option value="__new__">+ New Note…</option>
    </select>
    <select class="inline-select" data-ncite style="max-width:135px;">
      <option value="">+ Cite @key</option>
      ${ctx.docs
        .map((d) => `<option value="${escapeHtml(d.citekey)}">@${escapeHtml(d.citekey)}</option>`)
        .join('')}
    </select>
    <button class="btn btn-primary" data-nsave>Save Note</button>
  `;

  bodyEl.innerHTML = `
    <div style="display:flex;flex-direction:column;height:100%;padding:12px;gap:8px;">
      <input class="search-input" data-ntitle style="border:1px solid var(--border-hairline);border-radius:4px;padding:6px 10px;font-family:var(--font-serif);font-size:16px;font-weight:600;" value="${escapeHtml(activeNote.title)}" />
      <textarea data-nbody style="flex:1;width:100%;resize:none;border:1px solid var(--border-hairline);border-radius:6px;padding:12px;background:var(--bg-surface);color:var(--ink-primary);font-family:var(--font-mono);font-size:13px;line-height:1.6;">${escapeHtml(activeNote.markdown_cache)}</textarea>
    </div>
  `;

  const titleEl = bodyEl.querySelector<HTMLInputElement>('[data-ntitle]');
  const textEl = bodyEl.querySelector<HTMLTextAreaElement>('[data-nbody]');

  controlsEl.querySelector<HTMLSelectElement>('[data-nsel]')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    if (val === '__new__') {
      pane.noteId = '';
      activeNote = { id: '', title: `Notes ${new Date().toLocaleTimeString()}`, markdown_cache: '# Reading Notes\n\n' };
      if (titleEl) titleEl.value = activeNote.title;
      if (textEl) textEl.value = activeNote.markdown_cache;
      return;
    }
    pane.noteId = val;
    const found = ctx.notes.find((n) => n.id === val);
    if (found) {
      activeNote = found;
      if (titleEl) titleEl.value = found.title;
      if (textEl) textEl.value = found.markdown_cache;
    }
  });

  controlsEl.querySelector<HTMLSelectElement>('[data-ncite]')?.addEventListener('change', (e) => {
    const key = (e.target as HTMLSelectElement).value;
    if (!key || !textEl) return;
    textEl.value += `\n- Linked paper: [[${key}]] ([@${key}])`;
    (e.target as HTMLSelectElement).value = '';
  });

  controlsEl.querySelector('[data-nsave]')?.addEventListener('click', async () => {
    const title = titleEl?.value.trim() || 'Untitled Note';
    const md = textEl?.value || '';
    if (isTauriRuntime()) {
      const res = await desktopStep<NoteRecord>(
        'save_note_markdown',
        { noteId: activeNote.id || null, libraryId: ctx.libraryId, title, markdown: md },
        'save the note',
        ctx.onToast
      );
      if (!res.ok) return;
      activeNote = res.value;
      pane.noteId = res.value.id;
      ctx.onNoteSaved(res.value);
      ctx.onToast(`Saved note "${res.value.title}".`);
      return;
    }
    const localNote: NoteRecord = { id: activeNote.id || `note-${Date.now()}`, title, markdown_cache: md };
    ctx.onNoteSaved(localNote);
    ctx.onToast(`Saved note "${title}" in this browser session.`);
  });
}

// ── 3. Independent Touchscreen / Stylus Vector Ink Split Pane with Searchable Retrieval ──
function mountInkSplitPane(
  controlsEl: HTMLElement,
  bodyEl: HTMLElement,
  pane: SplitPaneConfig,
  ctx: SplitWorkspaceHostCtx
) {
  let strokes: InkStrokeItem[] = [];
  let penColor = '#1c1917';
  let penWidth = 3.0;
  let currentTranscript = '';
  let searchHits: InkNoteHitDto[] = [];

  const loadPage = async () => {
    if (isTauriRuntime()) {
      const loaded = await invokeDesktop<
        {
          id: string;
          tool_kind: string;
          color_argb: number;
          base_width: number;
          layer_id: string;
          audio_offset_ms?: number | null;
          points: { x: number; y: number; pressure: number; tilt_x: number; tilt_y: number; dt_ms: number }[];
        }[]
      >('list_notebook_page_strokes', {
        notebookId: pane.notebookId,
        pageIndex: pane.inkPage,
      });
      if (loaded) {
        strokes = loaded.map((s) => ({
          id: s.id,
          tool: (s.tool_kind === 'highlighter' ? 'highlighter' : 'fountain') as InkStrokeItem['tool'],
          color: `#${(s.color_argb & 0xffffff).toString(16).padStart(6, '0')}`,
          width: s.base_width,
          layerId: s.layer_id || 'layer-main',
          audioOffsetMs: s.audio_offset_ms ?? 0,
          points: s.points,
        }));
      }
      const tr = await invokeDesktop<string>('get_ink_page_transcript', {
        notebookId: pane.notebookId,
        pageIndex: pane.inkPage,
      });
      currentTranscript = tr ?? '';
    }
    renderInkPane();
  };

  const renderInkPane = () => {
    controlsEl.innerHTML = `
      <select class="inline-select" data-inbsel style="max-width:140px;">
        ${ctx.notebooks
          .map(
            (n) =>
              `<option value="${escapeHtml(n.id)}" ${n.id === pane.notebookId ? 'selected' : ''}>${escapeHtml(n.title.slice(0, 22))}</option>`
          )
          .join('')}
      </select>
      <button class="btn" data-iprev>←</button>
      <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));">p.${pane.inkPage + 1}</span>
      <button class="btn" data-inext>→</button>
      <button class="btn ${pane.penOnly ? 'btn-primary' : ''}" data-ipenonly title="When ON, only Stylus/Pen writes while finger touches scroll/pan (Palm Rejection)">
        ${pane.penOnly ? 'Pen-Only ON' : 'Pen + Touch'}
      </button>
      <input type="color" data-icolor value="${penColor}" style="width:26px;height:24px;border:none;background:none;cursor:pointer;" />
    `;

    bodyEl.innerHTML = `
      <div style="display:flex;flex-direction:column;height:100%;">
        <div style="display:flex;gap:6px;padding:6px 10px;border-bottom:1px solid var(--border-hairline);background:var(--bg-surface-2);align-items:center;flex-wrap:wrap;">
          <input class="search-input" data-isearch style="flex:1;min-width:140px;border:1px solid var(--border-hairline);border-radius:4px;padding:4px 8px;font-size:12px;" placeholder="Search handwritten notes & transcripts…" />
          <button class="btn" data-isearch-btn>Find Ink</button>
        </div>
        ${
          searchHits.length > 0
            ? `<div style="padding:6px 10px;background:var(--accent-primary-soft);border-bottom:1px solid var(--border-hairline);display:flex;flex-wrap:wrap;gap:6px;">
                ${searchHits
                  .slice(0, 5)
                  .map(
                    (h) =>
                      `<button class="btn" data-ijump-nb="${escapeHtml(h.notebook_id)}" data-ijump-pg="${h.page_index}" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:2px 8px;">${escapeHtml(h.notebook_title)} p.${h.page_index + 1}: "${escapeHtml(h.snippet.slice(0, 34))}"</button>`
                  )
                  .join('')}
              </div>`
            : ''
        }
        <div style="flex:1;position:relative;overflow:hidden;touch-action:${pane.penOnly ? 'pan-y pinch-zoom' : 'none'};">
          <canvas data-icanvas style="width:100%;height:100%;display:block;cursor:crosshair;"></canvas>
        </div>
        <div style="display:flex;gap:6px;padding:6px 10px;border-top:1px solid var(--border-hairline);background:var(--bg-surface);align-items:center;">
          <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--ink-muted);white-space:nowrap;">Index / OCR:</span>
          <input class="search-input" data-itranscript style="flex:1;border:1px solid var(--border-hairline);border-radius:4px;padding:4px 8px;font-size:12px;" value="${escapeHtml(currentTranscript)}" placeholder="Type keywords or OCR transcript for this ink page so you can retrieve it later…" />
          <button class="btn btn-primary" data-isave-tr>Index Page</button>
        </div>
      </div>
    `;

    controlsEl.querySelector<HTMLSelectElement>('[data-inbsel]')?.addEventListener('change', (e) => {
      pane.notebookId = (e.target as HTMLSelectElement).value;
      pane.inkPage = 0;
      void loadPage();
    });
    controlsEl.querySelector('[data-iprev]')?.addEventListener('click', () => {
      pane.inkPage = Math.max(0, pane.inkPage - 1);
      void loadPage();
    });
    controlsEl.querySelector('[data-inext]')?.addEventListener('click', () => {
      pane.inkPage += 1;
      void loadPage();
    });
    controlsEl.querySelector('[data-ipenonly]')?.addEventListener('click', () => {
      pane.penOnly = !pane.penOnly;
      ctx.onPersistState();
      ctx.onToast(
        pane.penOnly
          ? 'Pen-Only Palm Rejection ON — stylus writes while fingers pan/scroll'
          : 'Pen + Touch drawing enabled'
      );
      renderInkPane();
    });
    controlsEl.querySelector<HTMLInputElement>('[data-icolor]')?.addEventListener('input', (e) => {
      penColor = (e.target as HTMLInputElement).value;
    });

    const searchInput = bodyEl.querySelector<HTMLInputElement>('[data-isearch]');
    const runSearch = async () => {
      const q = searchInput?.value.trim() || '';
      if (isTauriRuntime()) {
        const res = await invokeDesktop<InkNoteHitDto[]>('search_ink_notes', {
          libraryId: ctx.libraryId,
          query: q,
        });
        if (res) {
          searchHits = res;
          ctx.onToast(`Found ${res.length} indexed handwritten page(s)`);
          renderInkPane();
          return;
        }
      }
      ctx.onToast('Enter a transcript below and click Index Page to make ink searchable');
    };
    bodyEl.querySelector('[data-isearch-btn]')?.addEventListener('click', () => void runSearch());
    searchInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void runSearch();
    });

    bodyEl.querySelectorAll<HTMLButtonElement>('[data-ijump-nb]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pane.notebookId = btn.dataset.ijumpNb || pane.notebookId;
        pane.inkPage = Number(btn.dataset.ijumpPg || '0');
        void loadPage();
      });
    });

    bodyEl.querySelector('[data-isave-tr]')?.addEventListener('click', async () => {
      const trEl = bodyEl.querySelector<HTMLInputElement>('[data-itranscript]');
      currentTranscript = trEl?.value.trim() || '';
      if (!currentTranscript) return;
      if (isTauriRuntime()) {
        const saved = await desktopStep(
          'upsert_ink_page_transcript',
          { libraryId: ctx.libraryId, notebookId: pane.notebookId, pageIndex: pane.inkPage, transcript: currentTranscript },
          'save the page transcript',
          ctx.onToast
        );
        if (!saved.ok) return;
        ctx.onToast(`Saved the transcript of page ${pane.inkPage + 1}; it is now searchable.`);
      } else {
        ctx.onToast(`Kept the transcript of page ${pane.inkPage + 1} for this browser session.`);
      }
    });

    const canvas = bodyEl.querySelector<HTMLCanvasElement>('[data-icanvas]');
    if (!canvas) return;
    const draw = () => {
      renderInkCanvasSurface(canvas, {
        strokes,
        layers: [{ id: 'layer-main', name: 'Ink', visible: true, locked: false }],
        selectedStrokeIds: new Set(),
        lassoPolygon: [],
        template: 'dot_grid',
        paperMode: 'fixed',
        theme: ctx.theme,
        smartDarkInvert: true,
        audioPlayheadMs: 999999,
      });
    };
    requestAnimationFrame(draw);

    let activeStroke: InkStrokeItem | null = null;
    let strokeStart = 0;
    canvas.addEventListener('pointerdown', (e) => {
      // Palm rejection + Pen-Only touchscreen lock
      if (pane.penOnly && e.pointerType === 'touch') return;
      if (e.pointerType === 'touch' && (e.width > 34 || e.height > 34)) return;
      canvas.setPointerCapture(e.pointerId);
      const r = canvas.getBoundingClientRect();
      strokeStart = performance.now();
      const nextStroke: InkStrokeItem = {
        id: `sp-${Date.now()}`,
        tool: 'fountain',
        color: penColor,
        width: penWidth,
        layerId: 'layer-main',
        audioOffsetMs: 0,
        points: [
          {
            x: e.clientX - r.left,
            y: e.clientY - r.top,
            pressure: e.pressure || 0.55,
            tilt_x: e.tiltX ?? 0,
            tilt_y: e.tiltY ?? 0,
            dt_ms: 0,
          },
        ],
      };
      activeStroke = nextStroke;
      strokes.push(nextStroke);
      draw();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!activeStroke) return;
      const r = canvas.getBoundingClientRect();
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of events) {
        activeStroke.points.push({
          x: ev.clientX - r.left,
          y: ev.clientY - r.top,
          pressure: ev.pressure || 0.55,
          tilt_x: ev.tiltX ?? 0,
          tilt_y: ev.tiltY ?? 0,
          dt_ms: Math.max(0, Math.round(performance.now() - strokeStart)),
        });
      }
      draw();
    });
    const finish = async () => {
      if (!activeStroke) return;
      const finished = activeStroke;
      activeStroke = null;
      if (isTauriRuntime() && finished.points.length >= 2) {
        const argb = (0xff000000 | parseInt(finished.color.replace('#', ''), 16)) >>> 0;
        await invokeDesktopReporting('save_ink_stroke_points', {
          libraryId: ctx.libraryId,
          notebookId: pane.notebookId,
          pageIndex: pane.inkPage,
          layerId: finished.layerId,
          tool: finished.tool,
          colorArgb: argb,
          baseWidth: finished.width,
          audioOffsetMs: null,
          points: finished.points,
        }, ctx.onToast);
      }
    };
    canvas.addEventListener('pointerup', () => void finish());
    canvas.addEventListener('pointercancel', () => void finish());
  };

  void loadPage();
}

// ── 4. Independent Interactive Citation Map Split Pane (with Relationship Linking & 1-Click Citing) ──
function mountCitationMapSplitPane(
  controlsEl: HTMLElement,
  bodyEl: HTMLElement,
  pane: SplitPaneConfig,
  ctx: SplitWorkspaceHostCtx,
  rerenderWorkspace: () => void
) {
  let selectedKey: string | null = null;
  let renderedNodes: RenderedGraphNode[] = [];

  const renderMap = () => {
    controlsEl.innerHTML = `
      <select class="inline-select" data-cfilter>
        <option value="all" ${pane.citEdgeFilter === 'all' ? 'selected' : ''}>All Citations</option>
        <option value="backward" ${pane.citEdgeFilter === 'backward' ? 'selected' : ''}>Backward Refs</option>
        <option value="forward" ${pane.citEdgeFilter === 'forward' ? 'selected' : ''}>Forward Cited-By</option>
      </select>
      <button class="btn" data-clink-btn>+ Link Papers</button>
    `;

    const selNode = renderedNodes.find((n) => n.work_key === selectedKey) || null;
    bodyEl.innerHTML = `
      <div style="display:flex;flex-direction:column;height:100%;">
        <div style="display:flex;gap:6px;padding:6px 10px;border-bottom:1px solid var(--border-hairline);background:var(--bg-surface-2);align-items:center;flex-wrap:wrap;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
          ${
            selNode
              ? `<span><strong>${escapeHtml(selNode.label)}</strong> · PR ${(selNode.pagerank * 100).toFixed(1)}% · In ${selNode.in_degree} / Out ${selNode.out_degree}</span>
                 <button class="btn btn-primary" data-ccite style="padding:2px 8px;font-size:max(11px, calc(11px * var(--q-fs, 1)));margin-left:auto;">Cite in Word/Notes</button>
                 <button class="btn" data-copen style="padding:2px 8px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">Open in P1</button>`
              : `<span style="color:var(--ink-muted);">Click any node to inspect citation links, open in Pane 1, or insert a citation into your Word doc.</span>`
          }
        </div>
        <div style="flex:1;position:relative;overflow:hidden;">
          <canvas data-ccanvas style="width:100%;height:100%;display:block;cursor:pointer;"></canvas>
        </div>
      </div>
    `;

    controlsEl.querySelector<HTMLSelectElement>('[data-cfilter]')?.addEventListener('change', (e) => {
      pane.citEdgeFilter = (e.target as HTMLSelectElement).value as SplitPaneConfig['citEdgeFilter'];
      renderMap();
    });

    controlsEl.querySelector('[data-clink-btn]')?.addEventListener('click', async () => {
      const citing = window.prompt('Citing paper (citekey or DOI):', '');
      if (!citing || !citing.trim()) return;
      const cited = window.prompt('Cited paper (citekey or DOI):', '');
      if (!cited || !cited.trim()) return;
      const check = checkCitationLink(ctx.docs, citing, cited);
      if (!check.ok) {
        ctx.onToast(check.message);
        return;
      }
      if (!isTauriRuntime()) {
        ctx.onToast('Citation links are saved by the desktop app. Nothing was saved in this browser preview.');
        return;
      }
      try {
        const net = await invokeDesktopOrThrow<CitationNetworkDto>('add_manual_citation_edge', {
          libraryId: ctx.libraryId,
          citingKey: check.citing.citekey,
          citedKey: check.cited.citekey,
        });
        ctx.citationNet = net;
        ctx.onCitationNetChange(net);
        ctx.onToast(`Saved citation link: @${check.citing.citekey} cites @${check.cited.citekey}`);
        renderMap();
      } catch (err) {
        ctx.onToast(`Could not save the citation link: ${String(err)}`);
      }
    });

    bodyEl.querySelector('[data-ccite]')?.addEventListener('click', () => {
      if (!selNode) return;
      const matchDoc = ctx.docs.find(
        (d) =>
          d.citekey.toLowerCase() === selNode.work_key.toLowerCase() ||
          (d.doi && d.doi.toLowerCase() === selNode.work_key.toLowerCase()) ||
          d.id === selNode.work_key
      );
      const citekey = matchDoc?.citekey || selNode.work_key.replace(/[^a-zA-Z0-9_:-]/g, '_');
      ctx.wordDoc.blocks.push({
        kind: 'paragraph',
        text: `Citation added from Citation Map: [@${citekey}] (${selNode.label}).`,
      });
      ctx.onWordChange(ctx.wordDoc);
      if (navigator.clipboard) {
        void navigator.clipboard.writeText(`[@${citekey}]`).catch(() => {});
      }
      ctx.onToast(`Inserted [@${citekey}] into Word document & copied to clipboard.`);
      rerenderWorkspace();
    });

    bodyEl.querySelector('[data-copen]')?.addEventListener('click', () => {
      if (!selNode) return;
      const matchDoc = ctx.docs.find(
        (d) =>
          d.citekey.toLowerCase() === selNode.work_key.toLowerCase() ||
          (d.doi && d.doi.toLowerCase() === selNode.work_key.toLowerCase()) ||
          d.id === selNode.work_key
      );
      if (matchDoc) {
        ctx.wsState.panes[0].kind = 'doc';
        ctx.wsState.panes[0].docId = matchDoc.id;
        ctx.wsState.panes[0].page = 1;
        ctx.onPersistState();
        ctx.onToast(`Opened "${matchDoc.title.slice(0, 32)}" in Pane 1`);
        rerenderWorkspace();
      } else {
        ctx.onToast(`Paper "${selNode.label}" is an external reference — import its PDF/DOI to read locally`);
      }
    });

    const canvas = bodyEl.querySelector<HTMLCanvasElement>('[data-ccanvas]');
    if (!canvas) return;
    // Filter edges if Backward/Forward selected around selectedKey
    let netView = ctx.citationNet;
    if (netView && selectedKey && pane.citEdgeFilter !== 'all') {
      const filteredEdges = netView.edges.filter((e) =>
        pane.citEdgeFilter === 'backward'
          ? e.citing_work_key === selectedKey
          : e.cited_work_key === selectedKey
      );
      netView = { ...netView, edges: filteredEdges };
    }

    requestAnimationFrame(() => {
      renderedNodes = drawLiveCitationNetwork(canvas, netView, selectedKey);
    });

    canvas.addEventListener('click', (e) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const hit = renderedNodes.find((n) => Math.hypot(n.x - x, n.y - y) <= n.rad + 6);
      selectedKey = hit ? hit.work_key : null;
      renderMap();
    });
  };

  renderMap();
}
