// The classic Qiqqa Brainstorm tab (`Qiqqa/Brainstorm/SceneRenderingControl.xaml`). Its board is
// the vault canvas "Brainstorm", so the same cards show in the vault's Canvas view.
import { setToast, state } from './app_state';
import { shell } from './app_shell';
import {
  desktopStep,
  invokeDesktopReporting,
  isTauriRuntime,
  pickNativeFiles,
  pickNativeSavePath,
  triggerBrowserDownload,
} from './bridge';
import { renderQiqqaBrainstormView } from './qiqqa_discovery_modules';
import { openAnnotationReportOptionsModal } from './qiqqa_incite_sniffer_config';
import { withSuite } from './suite_loader';
import { html, setHtml } from './html_util';
import { protectDraft } from './focus_draft_guard';

let brainstormLoaded = false;
let opening: Promise<void> | undefined;
type Board = { nodes: typeof state.canvasNodes; edges: typeof state.canvasEdges };
let displayed: Board = { nodes: [], edges: [] };
let lastWrite = Promise.resolve(true);
let staged: Board | undefined;
let failed = false;

function guardBoard(edit: Board, saving: boolean) {
  protectDraft('brainstorm', {
    text: JSON.stringify(edit), saving,
    discard: () => {
      failed = false;
      staged = undefined;
      brainstormLoaded = false;
      state.canvasNodes = [];
      state.canvasEdges = [];
      shell.renderWorkspace();
    },
  });
}

/** Capture each change before the route can be replaced. The next drag uses
 * the acknowledged projection as its base. It cannot delete unseen nodes. */
export async function persistCanvasToVault(retry = false): Promise<boolean> {
  if (!brainstormLoaded) {
    await loadBrainstormFromVault();
    return !failed;
  }
  const edit = structuredClone({ nodes: state.canvasNodes, edges: state.canvasEdges });
  staged = edit;
  guardBoard(edit, true);
  lastWrite = lastWrite.then(async () => {
    if (!failed || retry) {
      try {
        await withSuite('knowledge', (k) => k.saveBrainstormBoard(edit.nodes, edit.edges, displayed));
        displayed = edit;
        failed = false;
      } catch (err) {
        failed = true;
        setToast(`Could not save the Brainstorm board: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (staged === edit) {
      if (failed) guardBoard(edit, false);
      else {
        staged = undefined;
        protectDraft('brainstorm', undefined);
      }
      if ((failed || retry) && document.querySelector('#bs-canvas-viewport')) shell.renderWorkspace();
    }
    return !failed;
  });
  return lastWrite;
}

/** Loads the Brainstorm board from the vault once, before the tab first draws it. */
export async function loadBrainstormFromVault(): Promise<void> {
  if (brainstormLoaded) return;
  if (opening) return opening;
  opening = openBoard();
  try {
    await opening;
  } finally {
    opening = undefined;
  }
}

async function openBoard(): Promise<void> {
  const board = await withSuite('knowledge', (k) => k.loadBrainstormBoard());
  displayed = structuredClone(board);
  brainstormLoaded = true;
  // Cards added before the vault answered (for example "Show in Brainstorm") stay on the board.
  const ids = new Set(board.nodes.map((n) => n.id));
  const pendingNodes = state.canvasNodes.filter((n) => !ids.has(n.id));
  const edgeIds = new Set(board.edges.map((e) => e.id));
  const pendingEdges = state.canvasEdges.filter((e) => !edgeIds.has(e.id));
  state.canvasNodes = [...board.nodes, ...pendingNodes];
  state.canvasEdges = [...board.edges, ...pendingEdges];
  if (pendingNodes.length || pendingEdges.length) await persistCanvasToVault();
}

export function renderBrainstormTabView(container: HTMLElement) {
  if (!brainstormLoaded) {
    setHtml(container, html`<div class="workspace-subtitle" role="status" style="padding:24px;">Opening the Brainstorm board…</div>`);
    loadBrainstormFromVault().then(
      () => shell.renderWorkspace(),
      (err: unknown) => {
        container.replaceChildren();
        const msg = document.createElement('div');
        msg.setAttribute('role', 'alert');
        msg.style.padding = '24px';
        msg.textContent = `Could not open the Brainstorm board: ${err instanceof Error ? err.message : String(err)}`;
        container.append(msg);
      }
    );
    return;
  }
  renderQiqqaBrainstormView(container, {
    bState: state.brainstormState,
    nodes: state.canvasNodes,
    edges: state.canvasEdges,
    selectedNodeId: state.canvasSelectedNodeId,
    zoom: state.canvasZoom,
    panX: state.canvasPanX,
    panY: state.canvasPanY,
    docs: state.docs,
    themes: state.liveExpedition?.themes ?? [],
    citationNet: state.liveCitationNet,
    marginNotes: state.marginNotes,
    getExtra: shell.getDocExtra,

    onRerender: () => shell.renderWorkspace(),
    onSelectNode: (id) => {
      state.canvasSelectedNodeId = id;
    },
    onViewportChange: (zoom, panX, panY) => {
      state.canvasZoom = zoom;
      state.canvasPanX = panX;
      state.canvasPanY = panY;
    },
    onMutateGraph: () => {
      void persistCanvasToVault();
    },
    onImportCanvasFile: async () => {
      if (!isTauriRuntime()) {
        setToast('Native .canvas JSON file import runs inside Tauri Desktop');
        return;
      }
      const files = await pickNativeFiles({
        title: 'Import obsidianmd/jsoncanvas (.canvas)',
        multiple: false,
        extensions: ['canvas', 'json'],
      });
      if (!files || files.length === 0) return;
      const raw = await invokeDesktopReporting<string>('read_text_file', { inputPath: files[0] }, setToast);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.nodes)) state.canvasNodes = parsed.nodes;
        if (Array.isArray(parsed.edges)) state.canvasEdges = parsed.edges;
        const saved = await persistCanvasToVault();
        if (!saved) return;
        setToast(
          `Imported ${state.canvasNodes.length} nodes & ${state.canvasEdges.length} edges from ${files[0]}`
        );
        shell.renderWorkspace();
      } catch {
        setToast('Invalid .canvas JSON file');
      }
    },
    onSaveCanvasFile: async () => {
      const payload = JSON.stringify(
        { nodes: state.canvasNodes, edges: state.canvasEdges },
        null,
        2
      );
      if (isTauriRuntime()) {
        const outPath = await pickNativeSavePath({
          title: 'Save Brainstorm JSONCanvas 1.0 (.canvas)',
          defaultPath: 'research-brainstorm.canvas',
          extensions: ['canvas'],
        });
        if (!outPath) return;
        const wrote = await desktopStep<number>(
          'write_text_file',
          { outputPath: outPath, content: payload },
          'save the file',
          setToast
        );
        if (!wrote.ok) return;
        setToast(`Saved JSONCanvas 1.0 board -> ${outPath}`);
      } else {
        triggerBrowserDownload(
          'brainstorm.canvas',
          new TextEncoder().encode(payload),
          'application/json'
        );
        setToast(`Exported obsidianmd/jsoncanvas 1.0 (${state.canvasNodes.length} nodes)`);
      }
    },
    onOpenDocTab: (docId, page) => shell.openDocInReader(docId, page),
    onMutateDoc: (doc, addTags) => void shell.persistDocMutation(doc, addTags),
    onOpenSniffer: (doc) => shell.openSnifferForDoc(doc),
    onAutoFindBibtex: (doc) => void shell.handleEnrichDoi(doc),
    onOpenAnnotationReport: (doc) =>
      openAnnotationReportOptionsModal([doc], (filtered, cfg) => {
        state.annReportDocs = filtered;
        state.annReportCfg = cfg;
        shell.openToolMdiTab('annreport', 'Annotation Report', 'report');
      }),
    onToast: setToast,
  });
  if (failed) {
    const notice = document.createElement('div');
    notice.setAttribute('role', 'status');
    setHtml(notice, html`Board changes are unsaved. Retry or export the board before reloading.
      <button class="aug-small-btn" data-bs-retry>Retry board save</button>`);
    notice.querySelector<HTMLButtonElement>('[data-bs-retry]')!.addEventListener('click', (event) => {
      (event.currentTarget as HTMLButtonElement).disabled = true;
      void persistCanvasToVault(true);
    });
    container.prepend(notice);
  }
}
