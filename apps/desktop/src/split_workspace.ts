// Fully Customizable Multi-Pane Split Workspace (Halves, 3-Pane, Quarters 2x2)
// with Pointer/Touch Drag-to-Resize Dividers, Multi-Monitor Pop-Out Windows,
// Same-Doc Reference Split, Embedded Word (.docx) & IronCalc Excel (.xlsx) Panes,
// Stylus Ink Pad + Searchable Ink Retrieval, and Interactive Citation Map + Citing.

import { invokeDesktopReporting, isTauriRuntime, describeReferencesJump, findReferencesPage } from './bridge';
import { mountSpreadsheetPane, mountWordEditorPane } from './office_panes';
import { mountCitationMapSplitPane } from './split_pane_citnet';
import { mountDocSplitPane } from './split_pane_doc';
import { mountInkSplitPane } from './split_pane_ink';
import { mountNoteSplitPane } from './split_pane_note';
import {
  type PaneContentKind,
  type SplitLayoutPreset,
  type SplitPaneConfig,
  type SplitWorkspaceHostCtx,
  visiblePaneCount,
} from './split_workspace_state';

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
      const lastPage = Math.max(1, ctx.docs.find((d) => d.id === primaryDoc)?.page_or_spine_cnt || 1);
      const lookup = primaryDoc
        ? await findReferencesPage(primaryDoc, lastPage)
        : ({ found: false, page: lastPage, reason: 'no document is open' } as const);
      ws.panes[1].page = lookup.page;
      ctx.onPersistState();
      ctx.onToast(`Opened same document side-by-side · ${describeReferencesJump(lookup, 'Pane 2')}`);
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

export * from './split_workspace_state';
export * from './split_pane_doc';
export * from './split_pane_note';
export * from './split_pane_ink';
export * from './split_pane_citnet';
