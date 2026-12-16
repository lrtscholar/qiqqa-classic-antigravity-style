// Fully Customizable Multi-Pane Split Workspace (Halves, 3-Pane, Quarters 2x2)
// with Pointer/Touch Drag-to-Resize Dividers, Multi-Monitor Pop-Out Windows,
// Same-Doc Reference Split, Embedded Word (.docx) & IronCalc Excel (.xlsx) Panes,
// Stylus Ink Pad + Searchable Ink Retrieval, and Interactive Citation Map + Citing.

import { invokeDesktopReporting, isTauriRuntime, describeReferencesJump, findReferencesPage } from './bridge';
import { mountSpreadsheetPane, mountWordEditorPane } from './office_panes';
import { mountCitationMapSplitPane } from './split_pane_citnet';
import { mountDocSplitPane } from './split_pane_doc';
import { activePdfId } from './pdf_file_details';
import { mountInkSplitPane } from './split_pane_ink';
import { mountNoteSplitPane } from './split_pane_note';
import {
  type PaneContentKind,
  type SplitLayoutPreset,
  type SplitPaneConfig,
  type SplitWorkspaceHostCtx,
  type SplitWorkspaceState,
  visiblePaneCount,
} from './split_workspace_state';
import { html, setHtml } from './html_util';
import {
  applyLayout,
  loadSplitLayouts,
  propagatePageDelta,
  removeLayout,
  saveSplitLayouts,
  snapshotLayout,
  upsertLayout,
  type NamedSplitLayout,
} from './split_presets_core';
/** The last deleted layout, kept briefly so Delete can be undone. */
let recentlyDeletedLayout: { layout: NamedSplitLayout; at: number } | null = null;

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

  let lastPages: Record<string, number> = {};
  const render = () => {
    const activeCount = visiblePaneCount(ws.preset);
    const panes = ws.panes.slice(0, activeCount);
    if (ws.linkPages) {
      const moved = propagatePageDelta(panes, lastPages, (id) => Math.max(1, ctx.docs.find((d) => d.id === id)?.page_or_spine_cnt || 1));
      if (moved.length > 0) ctx.onPersistState();
    }
    lastPages = Object.fromEntries(panes.filter((p) => p.kind === 'doc').map((p) => [p.id, p.page]));

    let gridHtml = '';
    if (ws.preset === 'single') {
      gridHtml = `<div class="split-slot" data-slot="0"></div>`;
    } else if (ws.preset === 'split-v') {
      gridHtml = `
        <div class="split-row-flex" id="split-root-h">
          <div class="split-slot" data-slot="0" style="width:${ws.splitX}%;"></div>
          <div class="split-divider vertical" id="div-x" title="Drag to resize · Double-click to reset 50/50"></div>
          <div class="is-97445a8 split-slot" data-slot="1"></div>
        </div>`;
    } else if (ws.preset === 'split-h') {
      gridHtml = `
        <div class="split-col-flex" id="split-root-v">
          <div class="split-slot" data-slot="0" style="height:${ws.splitYLeft}%;"></div>
          <div class="split-divider horizontal" id="div-yl" title="Drag to resize · Double-click to reset 50/50"></div>
          <div class="is-97445a8 split-slot" data-slot="1"></div>
        </div>`;
    } else if (ws.preset === 'triple') {
      gridHtml = `
        <div class="split-row-flex" id="split-root-h">
          <div class="split-slot" data-slot="0" style="width:${ws.splitX}%;"></div>
          <div class="split-divider vertical" id="div-x" title="Drag to resize"></div>
          <div class="is-97445a8 split-col-flex" id="split-right-v">
            <div class="split-slot" data-slot="1" style="height:${ws.splitYRight}%;"></div>
            <div class="split-divider horizontal" id="div-yr" title="Drag to resize"></div>
            <div class="is-97445a8 split-slot" data-slot="2"></div>
          </div>
        </div>`;
    } else {
      // quarters (2x2)
      gridHtml = `
        <div class="split-row-flex" id="split-root-h">
          <div class="split-col-flex" style="width:${ws.splitX}%;" id="split-left-v">
            <div class="split-slot" data-slot="0" style="height:${ws.splitYLeft}%;"></div>
            <div class="split-divider horizontal" id="div-yl" title="Drag to resize"></div>
            <div class="is-97445a8 split-slot" data-slot="2"></div>
          </div>
          <div class="split-divider vertical" id="div-x" title="Drag to resize"></div>
          <div class="is-97445a8 split-col-flex" id="split-right-v">
            <div class="split-slot" data-slot="1" style="height:${ws.splitYRight}%;"></div>
            <div class="split-divider horizontal" id="div-yr" title="Drag to resize"></div>
            <div class="is-97445a8 split-slot" data-slot="3"></div>
          </div>
        </div>`;
    }

    host.innerHTML = `
      <div class="split-studio-shell">
        <div class="subbar split-preset-bar">
          <span class="is-515eae3">Split Studio</span>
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
          <button class="btn" id="btn-split-link-pages" aria-pressed="false" title="Linked navigation: turning a page in one document pane turns the other document panes by the same amount">🔗 Link Pages</button>
          <span id="split-layouts-slot" class="split-layouts-slot"></span>
          <button class="is-6d00061 btn" id="btn-split-reset-ratios">Reset 50/50</button>
        </div>
        <div class="split-grid-stage">
          ${gridHtml}
        </div>
      </div>
    `;

    wireSplitLayoutControls(host, ws, ctx, render);

    // Wire preset & quick-workflow buttons
    host.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.preset === ws.preset));
      btn.addEventListener('click', () => {
        ws.preset = btn.dataset.preset as SplitLayoutPreset;
        ctx.onPersistState();
        render();
        host.querySelector<HTMLButtonElement>('[data-preset][aria-pressed="true"]')?.focus({ preventScroll: true });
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

  wireLinkedScroll(host, ws);
  render();
}

/** With Link Pages on, scrolling inside one document pane scrolls the others to the same depth. */
function wireLinkedScroll(host: HTMLElement, ws: SplitWorkspaceState) {
  let mirroring = false;
  host.addEventListener(
    'scroll',
    (e) => {
      const src = e.target;
      if (!ws.linkPages || mirroring || !(src instanceof HTMLElement) || !src.classList.contains('split-doc-scroll')) return;
      const ratio = src.scrollTop / Math.max(1, src.scrollHeight - src.clientHeight);
      mirroring = true;
      host.querySelectorAll<HTMLElement>('.split-doc-scroll').forEach((el) => {
        if (el !== src) el.scrollTop = Math.round(ratio * Math.max(0, el.scrollHeight - el.clientHeight));
      });
      window.requestAnimationFrame(() => {
        mirroring = false;
      });
    },
    true
  );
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
        <select class="inline-select split-kind-select" data-pkind aria-label="Content in pane ${slotIdx + 1}">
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
    const doc = pane.kind === 'doc' && ctx.docs.find((d) => d.id === pane.docId);
    const fileId = doc ? activePdfId(doc) : undefined;
    if (isTauriRuntime()) {
      const opened = await invokeDesktopReporting('open_workspace_pane_window', {
        paneId: `${pane.id}_${pane.kind}_${Date.now() % 10000}`,
        kind: pane.kind,
        title,
        libraryId: ctx.libraryId,
        docId: pane.docId || null,
        fileId: fileId ?? null,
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
        folioLibrary: ctx.libraryId,
        doc: pane.docId,
        page: String(pane.page),
        note: pane.noteId,
        notebook: pane.notebookId,
      });
      if (fileId) q.set('file', fileId);
      const win = window.open(`${window.location.pathname}?${q.toString()}`, '_blank', 'width=920,height=820');
      ctx.onToast(win ? `Opened ${title} in a new browser window.` : 'The browser blocked the new window. Allow pop-ups for this page and try again.');
    }
  });

  const controlsEl = slotEl.querySelector<HTMLElement>('[data-pcontrols]');
  const bodyEl = slotEl.querySelector<HTMLElement>('[data-pbody]');
  if (!controlsEl || !bodyEl) return;

  if (pane.kind === 'doc') {
    mountDocSplitPane(controlsEl, bodyEl, pane, slotIdx, ctx, rerenderWorkspace, isPopOutWindow);
  } else if (pane.kind === 'word') {
    mountWordEditorPane(bodyEl, {
      libraryId: ctx.libraryId,
      docs: ctx.docs,
      docModel: ctx.wordDoc,
      onChange: ctx.onWordChange,
      onMount: ctx.onWordMount,
      numeric: ctx.numeric,
      isCurrent: ctx.isWordCurrent,
      onOpenDoc: ctx.onWordOpenSource,
      onReplace: ctx.onWordReplace,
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

/** Link Pages toggle and the named-layout picker (save, load, delete) in the Split Studio bar. */
function wireSplitLayoutControls(host: HTMLElement, ws: SplitWorkspaceState, ctx: SplitWorkspaceHostCtx, render: () => void) {
  const linkBtn = host.querySelector<HTMLButtonElement>('#btn-split-link-pages');
  if (linkBtn) {
    linkBtn.classList.toggle('btn-primary', Boolean(ws.linkPages));
    linkBtn.setAttribute('aria-pressed', String(Boolean(ws.linkPages)));
    linkBtn.addEventListener('click', () => {
      ws.linkPages = !ws.linkPages;
      ctx.onPersistState();
      ctx.onToast(ws.linkPages ? 'Document panes now turn pages together' : 'Document panes turn pages independently');
      render();
    });
  }
  const slot = host.querySelector<HTMLElement>('#split-layouts-slot');
  if (!slot) return;
  const layouts = loadSplitLayouts();
  const undo = recentlyDeletedLayout && Date.now() - recentlyDeletedLayout.at < 15000 ? recentlyDeletedLayout.layout : null;
  setHtml(
    slot,
    html`<select id="split-layout-sel" class="inline-select" aria-label="Saved layouts" title="Saved Split Studio layouts">
        <option value="">${layouts.length === 0 ? 'No saved layouts' : `Saved layouts (${layouts.length})`}</option>
        ${layouts.map((l) => html`<option value="${l.name}">${l.name}</option>`)}
      </select>
      <button class="btn" id="btn-split-layout-load" title="Open the selected layout">Load</button>
      <button class="btn" id="btn-split-layout-del" title="Delete the selected layout (you can undo for 15 seconds)">Delete</button>
      ${undo ? html`<button class="btn btn-primary" id="btn-split-layout-undo" title="Restore the layout you just deleted">Undo delete “${undo.name}”</button>` : ''}
      <input id="split-layout-name" class="search-input" style="width:130px;" placeholder="Name this layout" aria-label="Layout name" maxlength="60" />
      <button class="btn" id="btn-split-layout-save" title="Save the panes, their content and divider positions under this name">Save Layout</button>`
  );
  const sel = slot.querySelector<HTMLSelectElement>('#split-layout-sel')!;
  const nameIn = slot.querySelector<HTMLInputElement>('#split-layout-name')!;
  const save = () => {
    const name = nameIn.value.trim();
    if (!name) {
      ctx.onToast('Type a name for this layout first.');
      nameIn.focus();
      return;
    }
    const existed = layouts.some((l) => l.name.toLowerCase() === name.toLowerCase());
    if (saveSplitLayouts(upsertLayout(layouts, snapshotLayout(ws, name)))) {
      ctx.onToast(`${existed ? 'Updated' : 'Saved'} layout "${name}"`);
      render();
    }
  };
  slot.querySelector('#btn-split-layout-save')?.addEventListener('click', save);
  nameIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') save();
  });
  slot.querySelector('#btn-split-layout-load')?.addEventListener('click', () => {
    const l = layouts.find((x) => x.name === sel.value);
    if (!l) {
      ctx.onToast('Pick a saved layout to load.');
      return;
    }
    const replaced = applyLayout(ws, l, {
      doc: (id) => ctx.docs.some((d) => d.id === id),
      note: (id) => ctx.notes.some((n) => n.id === id),
      notebook: (id) => ctx.notebooks.some((n) => n.id === id),
    });
    ctx.onPersistState();
    ctx.onToast(`Loaded layout "${l.name}"${replaced > 0 ? ` (${replaced} missing item${replaced === 1 ? '' : 's'} kept as before)` : ''}`);
    render();
  });
  slot.querySelector('#btn-split-layout-del')?.addEventListener('click', () => {
    if (!sel.value) {
      ctx.onToast('Pick a saved layout to delete.');
      return;
    }
    const name = sel.value;
    const removed = layouts.find((l) => l.name === name);
    if (removed && saveSplitLayouts(removeLayout(layouts, name))) {
      recentlyDeletedLayout = { layout: removed, at: Date.now() };
      ctx.onToast(`Deleted layout "${name}" — press Undo delete to restore it`);
      render();
      slot.ownerDocument.querySelector<HTMLElement>('#btn-split-layout-undo')?.focus();
    }
  });
  slot.querySelector('#btn-split-layout-undo')?.addEventListener('click', () => {
    if (!undo) return;
    if (saveSplitLayouts(upsertLayout(loadSplitLayouts(), undo))) {
      recentlyDeletedLayout = null;
      ctx.onToast(`Restored layout "${undo.name}"`);
      render();
    }
  });
}
export * from './split_pane_doc';
export * from './split_pane_note';
export * from './split_pane_ink';
export * from './split_pane_citnet';
