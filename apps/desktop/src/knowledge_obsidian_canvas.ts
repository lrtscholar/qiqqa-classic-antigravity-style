// Obsidian sub-suite JSON Canvas 1.0 interactive controls.

import { persistSuiteView } from './knowledge_state';
import type {
  JsonCanvasBoard,
  JsonCanvasEdge,
  JsonCanvasNode,
  KnowledgeSuiteCtx,
  ObsidianVaultState,
  PersistedKnowledgeSuitesState,
  VaultNote,
} from './knowledge_types';
import { canvasNodesFromDrop, readCanvasDrop } from './knowledge_canvas_drop';
import { triggerTextDownload, uid } from './knowledge_util';

export function wireObsidianCanvasControls({
  activeNote,
  ctx,
  host,
  obs,
  rerender,
  state,
}: {
  activeNote: VaultNote | undefined;
  ctx: KnowledgeSuiteCtx;
  host: HTMLElement;
  obs: ObsidianVaultState;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}) {
  // --- JSONCanvas 1.0 Interactive Controls ---
  if (obs.workspaceMode === 'canvas') {
    const activeBoard =
      obs.canvases.find((c) => c.id === obs.activeCanvasId) ?? obs.canvases[0];

    host.querySelector<HTMLSelectElement>('#obs-canvas-select')?.addEventListener('change', async (ev) => {
      obs.activeCanvasId = (ev.target as HTMLSelectElement).value;
      if (!await persistSuiteView(state)) return;
      rerender();
    });

    host.querySelector('#obs-canvas-new-board')?.addEventListener('click', async () => {
      const title = window.prompt('New JSONCanvas Board Title:', 'Hypothesis Mapping Board');
      if (!title?.trim()) return;
      const b: JsonCanvasBoard = { id: uid('canvas'), title: title.trim(), nodes: [], edges: [] };
      obs.canvases.push(b);
      obs.activeCanvasId = b.id;
      if (!await persistSuiteView(state)) return;
      rerender();
    });

    host.querySelector('#obs-canvas-add-sticky')?.addEventListener('click', async () => {
      activeBoard.nodes.push({
        id: uid('cnode'),
        type: 'text',
        x: 120 + (activeBoard.nodes.length % 5) * 35,
        y: 100 + (activeBoard.nodes.length % 4) * 35,
        width: 240,
        height: 125,
        text: 'New synthesis sticky note…',
        color: '2',
      });
      if (!await persistSuiteView(state)) return;
      rerender();
    });

    host.querySelector('#obs-canvas-add-note')?.addEventListener('click', async () => {
      if (!activeNote) return;
      activeBoard.nodes.push({
        id: uid('cnode'),
        type: 'file',
        x: 160 + (activeBoard.nodes.length % 4) * 40,
        y: 120 + (activeBoard.nodes.length % 4) * 35,
        width: 245,
        height: 145,
        noteId: activeNote.id,
        file: activeNote.title,
        color: '5',
      });
      if (!await persistSuiteView(state)) return;
      rerender();
    });

    host.querySelector<HTMLSelectElement>('#obs-canvas-add-paper')?.addEventListener('change', async (ev) => {
      const sel = ev.target as HTMLSelectElement;
      const doc = ctx.docs.find((d) => d.id === sel.value);
      sel.value = '';
      if (!doc) return;
      activeBoard.nodes.push({
        id: uid('cnode'),
        type: 'link',
        x: 220 + (activeBoard.nodes.length % 4) * 40,
        y: 140 + (activeBoard.nodes.length % 4) * 35,
        width: 250,
        height: 135,
        docId: doc.id,
        citationLibraryId: ctx.libraryId,
        url: `folio://doc/${doc.id}`,
        color: '6',
      });
      if (!await persistSuiteView(state)) return;
      rerender();
    });

    // Drops from the Library, the Clipboard Manager, the vault sidebar, a browser or another app.
    const dropViewport = host.querySelector<HTMLElement>('#obs-canvas-viewport');
    dropViewport?.addEventListener('dragover', (ev) => {
      if (!ev.dataTransfer) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'copy';
      dropViewport.classList.add('is-drop-target');
    });
    dropViewport?.addEventListener('dragleave', (ev) => {
      if (ev.target === dropViewport) dropViewport.classList.remove('is-drop-target');
    });
    dropViewport?.addEventListener('drop', async (ev) => {
      dropViewport.classList.remove('is-drop-target');
      if (!ev.dataTransfer) return;
      ev.preventDefault();
      const rect = dropViewport.getBoundingClientRect();
      const scale = obs.canvasZoom || 1;
      const x = (ev.clientX - rect.left - obs.canvasPanX) / scale;
      const y = (ev.clientY - rect.top - obs.canvasPanY) / scale;
      const nodes = canvasNodesFromDrop(readCanvasDrop(ev.dataTransfer), ctx.docs, obs.notes, x, y, ctx.libraryId);
      if (nodes.length === 0) {
        ctx.onToast('Nothing on the canvas can be made from that drop. Drag papers, clips, notes, links or text.');
        return;
      }
      for (const node of nodes) if (node.docId) node.citationLibraryId = ctx.libraryId;
      activeBoard.nodes.push(...nodes);
      if (!await persistSuiteView(state)) return;
      ctx.onToast(`Added ${nodes.length} card${nodes.length === 1 ? '' : 's'} to "${activeBoard.title}".`);
      rerender();
    });

    host.querySelector('#obs-canvas-add-group')?.addEventListener('click', async () => {
      const label = window.prompt('Group Region Label:', 'Empirical Evidence Cluster') || 'Cluster';
      activeBoard.nodes.unshift({
        id: uid('cgroup'),
        type: 'group',
        x: 80,
        y: 70,
        width: 440,
        height: 290,
        label,
        color: '4',
      });
      if (!await persistSuiteView(state)) return;
      rerender();
    });

    host.querySelector('#obs-canvas-zoom-in')?.addEventListener('click', async () => {
      obs.canvasZoom = Math.min(2.0, +(obs.canvasZoom + 0.15).toFixed(2));
      if (!await persistSuiteView(state)) return;
      rerender();
    });
    host.querySelector('#obs-canvas-zoom-out')?.addEventListener('click', async () => {
      obs.canvasZoom = Math.max(0.35, +(obs.canvasZoom - 0.15).toFixed(2));
      if (!await persistSuiteView(state)) return;
      rerender();
    });
    host.querySelector('#obs-canvas-reset-view')?.addEventListener('click', async () => {
      obs.canvasZoom = 1;
      obs.canvasPanX = 20;
      obs.canvasPanY = 20;
      if (!await persistSuiteView(state)) return;
      rerender();
    });

    // Export / Import JSONCanvas 1.0 (.canvas)
    host.querySelector('#obs-canvas-export')?.addEventListener('click', () => {
      const specPayload = {
        nodes: activeBoard.nodes,
        edges: activeBoard.edges,
      };
      const safe = activeBoard.title.replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerTextDownload(`${safe}.canvas`, JSON.stringify(specPayload, null, 2), 'application/json');
      ctx.onToast(`Exported JSONCanvas 1.0 file: ${safe}.canvas`);
    });

    host.querySelector('#obs-canvas-import')?.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.canvas,.json';
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text()) as {
            nodes?: JsonCanvasNode[];
            edges?: JsonCanvasEdge[];
          };
          const importedBoard: JsonCanvasBoard = {
            id: uid('canvas'),
            title: file.name.replace(/\.(canvas|json)$/i, ''),
            nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
            edges: Array.isArray(parsed.edges) ? parsed.edges : [],
          };
          obs.canvases.push(importedBoard);
          obs.activeCanvasId = importedBoard.id;
          if (!await persistSuiteView(state)) return;
          ctx.onToast(`Imported JSONCanvas "${importedBoard.title}" (${importedBoard.nodes.length} nodes)`);
          rerender();
        } catch {
          ctx.onToast('Invalid .canvas JSON file.');
        }
      });
      input.click();
    });

    // Sticky text edits
    host.querySelectorAll<HTMLTextAreaElement>('[data-cnode-text]').forEach((ta) => {
      ta.addEventListener('change', async () => {
        const node = activeBoard.nodes.find((n) => n.id === ta.dataset.cnodeText);
        if (node) {
          node.text = ta.value;
          if (!await persistSuiteView(state)) return;
        }
      });
    });

    // Cycle color, Delete node, Connect arrow, Edit edge label
    host.querySelectorAll<HTMLElement>('[data-cnode-color]').forEach((btn) => {
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const node = activeBoard.nodes.find((n) => n.id === btn.dataset.cnodeColor);
        if (node) {
          const cur = parseInt(node.color || '1', 10) || 1;
          node.color = String((cur % 6) + 1);
          if (!await persistSuiteView(state)) return;
          rerender();
        }
      });
    });

    host.querySelectorAll<HTMLElement>('[data-cnode-del]').forEach((btn) => {
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const id = btn.dataset.cnodeDel;
        activeBoard.nodes = activeBoard.nodes.filter((n) => n.id !== id);
        activeBoard.edges = activeBoard.edges.filter((e) => e.fromNode !== id && e.toNode !== id);
        if (!await persistSuiteView(state)) return;
        rerender();
      });
    });

    let pendingConnectFromId: string | null = null;
    const connectBanner = host.querySelector<HTMLElement>('#obs-canvas-connect-banner');

    host.querySelectorAll<HTMLElement>('[data-cnode-connect]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        pendingConnectFromId = btn.dataset.cnodeConnect || null;
        if (connectBanner) connectBanner.style.display = 'block';
      });
    });

    host.querySelectorAll<SVGGElement>('[data-canvas-edge]').forEach((g) => {
      g.addEventListener('click', async () => {
        const edge = activeBoard.edges.find((e) => e.id === g.dataset.canvasEdge);
        if (!edge) return;
        const nextLabel = window.prompt(
          'Edit Edge Relation Label (or type DELETE to remove arrow):',
          edge.label || 'supports'
        );
        if (nextLabel === null) return;
        if (nextLabel.trim().toUpperCase() === 'DELETE') {
          activeBoard.edges = activeBoard.edges.filter((e) => e.id !== edge.id);
        } else {
          edge.label = nextLabel.trim();
        }
        if (!await persistSuiteView(state)) return;
        rerender();
      });
    });

    // Pointer Drag, Resize & Canvas Panning
    const viewport = host.querySelector<HTMLElement>('#obs-canvas-viewport');
    let dragState:
      | { kind: 'move'; node: JsonCanvasNode; el: HTMLElement; startX: number; startY: number; origX: number; origY: number }
      | { kind: 'resize'; node: JsonCanvasNode; el: HTMLElement; startX: number; startY: number; origW: number; origH: number }
      | { kind: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
      | null = null;

    host.querySelectorAll<HTMLElement>('[data-cnode-drag]').forEach((hdr) => {
      hdr.addEventListener('mousedown', async (ev) => {
        if ((ev.target as HTMLElement).closest('button')) return;
        const nodeId = hdr.dataset.cnodeDrag || '';
        const node = activeBoard.nodes.find((n) => n.id === nodeId);
        if (!node) return;

        if (pendingConnectFromId && pendingConnectFromId !== nodeId) {
          const label = window.prompt('Arrow Relation Label:', 'supports') || 'relates';
          activeBoard.edges.push({
            id: uid('cedge'),
            fromNode: pendingConnectFromId,
            toNode: nodeId,
            label,
          });
          pendingConnectFromId = null;
          if (connectBanner) connectBanner.style.display = 'none';
          if (!await persistSuiteView(state)) return;
          rerender();
          return;
        }

        const cardEl = hdr.closest<HTMLElement>('.fks-cnode');
        if (!cardEl) return;
        ev.preventDefault();
        ev.stopPropagation();
        dragState = {
          kind: 'move',
          node,
          el: cardEl,
          startX: ev.clientX,
          startY: ev.clientY,
          origX: node.x,
          origY: node.y,
        };
      });
    });

    host.querySelectorAll<HTMLElement>('[data-cnode-resize]').forEach((handle) => {
      handle.addEventListener('mousedown', (ev) => {
        const nodeId = handle.dataset.cnodeResize || '';
        const node = activeBoard.nodes.find((n) => n.id === nodeId);
        const cardEl = handle.closest<HTMLElement>('.fks-cnode');
        if (!node || !cardEl) return;
        ev.preventDefault();
        ev.stopPropagation();
        dragState = {
          kind: 'resize',
          node,
          el: cardEl,
          startX: ev.clientX,
          startY: ev.clientY,
          origW: node.width,
          origH: node.height,
        };
      });
    });

    viewport?.addEventListener('mousedown', (ev) => {
      if ((ev.target as HTMLElement).closest('.fks-cnode, [data-canvas-edge]')) return;
      if (pendingConnectFromId) {
        pendingConnectFromId = null;
        if (connectBanner) connectBanner.style.display = 'none';
        return;
      }
      dragState = {
        kind: 'pan',
        startX: ev.clientX,
        startY: ev.clientY,
        origPanX: obs.canvasPanX,
        origPanY: obs.canvasPanY,
      };
    });

    viewport?.addEventListener('mousemove', (ev) => {
      if (!dragState) return;
      const scale = obs.canvasZoom || 1;
      if (dragState.kind === 'move') {
        dragState.node.x = Math.max(0, Math.round(dragState.origX + (ev.clientX - dragState.startX) / scale));
        dragState.node.y = Math.max(0, Math.round(dragState.origY + (ev.clientY - dragState.startY) / scale));
        dragState.el.style.left = `${dragState.node.x}px`;
        dragState.el.style.top = `${dragState.node.y}px`;
      } else if (dragState.kind === 'resize') {
        dragState.node.width = Math.max(140, Math.round(dragState.origW + (ev.clientX - dragState.startX) / scale));
        dragState.node.height = Math.max(85, Math.round(dragState.origH + (ev.clientY - dragState.startY) / scale));
        dragState.el.style.width = `${dragState.node.width}px`;
        dragState.el.style.height = `${dragState.node.height}px`;
      } else {
        obs.canvasPanX = Math.round(dragState.origPanX + (ev.clientX - dragState.startX));
        obs.canvasPanY = Math.round(dragState.origPanY + (ev.clientY - dragState.startY));
        const stage = host.querySelector<HTMLElement>('#obs-canvas-stage');
        if (stage) {
          stage.style.transform = `translate(${obs.canvasPanX}px, ${obs.canvasPanY}px) scale(${obs.canvasZoom})`;
        }
      }
    });

    const finishCanvasPointer = async () => {
      if (!dragState) return;
      const shouldRerender = dragState.kind !== 'pan';
      dragState = null;
      if (!await persistSuiteView(state)) return;
      if (shouldRerender) rerender();
    };
    viewport?.addEventListener('mouseup', finishCanvasPointer);
    viewport?.addEventListener('mouseleave', finishCanvasPointer);
  }
}
