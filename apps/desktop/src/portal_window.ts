// Dedicated Tear-Off Multi-Window / Multi-Monitor Viewer for:
// 1. Sioyek Portals (`?view=portal&doc=<id>&page=<n>`)
// 2. Popped-Out Split Workspace Panes (`?view=pane&kind=doc|word|sheet|note|ink|citnet&lib=...`)

import { escapeHtml } from './html_util';
import {
  invokeDesktop,
  isTauriRuntime,
  mapNativeDocToRecord,
  studioCasUrl,
  type CitationNetworkDto,
  type DocRecord,
  type InkNotebookRecord,
  type NativeBootstrapPayload,
  type NativeDocDetailPayload,
  type NoteRecord,
} from './bridge';
import { SEED_DOCUMENTS } from './data';
import {
  createDefaultSpreadsheet,
  createDefaultWordDocument,
} from './office_panes';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import {
  createDefaultSplitWorkspaceState,
  mountSingleWorkspacePane,
  type PaneContentKind,
  type SplitPaneConfig,
  type SplitWorkspaceHostCtx,
} from './split_workspace';


export function isPortalWindowMode(): boolean {
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  return view === 'portal' || view === 'pane';
}

export async function mountTearOffPortalWindow() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'pane') {
    await mountPopOutPaneWindow(params);
    return;
  }

  const docId = params.get('doc') ?? '';
  let pageNum = Math.max(1, Number(params.get('page') ?? '1') || 1);
  let scale = 1.3;
  let theme: 'qiqqa' | 'dark' = 'qiqqa';
  let totalPages = pageNum;
  let docTitle = 'Synchronized Sioyek Portal';
  let blake3: string | null = null;

  const detail = docId
    ? await invokeDesktop<NativeDocDetailPayload>('get_document_detail', { docId })
    : null;
  if (detail) {
    docTitle = detail.document.title || docTitle;
    totalPages = Math.max(1, detail.document.page_or_spine_cnt || 1);
    blake3 = detail.document.content_blake3;
  }

  const root = document.getElementById('app');
  if (!root) return;

  const render = async () => {
    document.documentElement.setAttribute('data-theme', theme);
    root.innerHTML = `
      <div class="portal-window-shell">
        <div class="portal-header">
          <span>SIOYEK TEAR-OFF PORTAL · ${escapeHtml(docTitle.slice(0, 48))}</span>
          <div style="display:flex;gap:6px;align-items:center;">
            <button class="btn" id="pw-prev" aria-label="Previous page" title="Previous page">←</button>
            <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));" id="pw-page">p.${pageNum} / ${totalPages}</span>
            <button class="btn" id="pw-next" aria-label="Next page" title="Next page">→</button>
            <button class="btn" id="pw-zout" aria-label="Zoom out" title="Zoom out">−</button>
            <span style="font-family:var(--font-mono);font-size:max(11px, calc(11px * var(--q-fs, 1)));">${Math.round(scale * 100)}%</span>
            <button class="btn" id="pw-zin" aria-label="Zoom in" title="Zoom in">+</button>
            <button class="btn" id="pw-theme">${theme === 'qiqqa' ? 'Dark' : 'Qiqqa Blue'}</button>
          </div>
        </div>
        <div class="reader-stage" style="text-align:center;">
          ${
            blake3
              ? `<div class="pdf-page-frame"><canvas id="pw-canvas" class="pdf-canvas-el"></canvas><div id="pw-text" class="pdf-text-layer"></div></div>`
              : `<div class="paper-sheet"><h2>${escapeHtml(docTitle)}</h2><p>Target Page ${pageNum} pinned in multi-monitor Sioyek Portal window. Open a local PDF in the main vault to stream high-DPI pages directly via <code>studio-pdf://</code>.</p></div>`
          }
        </div>
      </div>
    `;

    document.getElementById('pw-prev')?.addEventListener('click', () => {
      pageNum = Math.max(1, pageNum - 1);
      void render();
    });
    document.getElementById('pw-next')?.addEventListener('click', () => {
      pageNum = Math.min(totalPages, pageNum + 1);
      void render();
    });
    document.getElementById('pw-zout')?.addEventListener('click', () => {
      scale = Math.max(0.7, Number((scale - 0.15).toFixed(2)));
      void render();
    });
    document.getElementById('pw-zin')?.addEventListener('click', () => {
      scale = Math.min(2.5, Number((scale + 0.15).toFixed(2)));
      void render();
    });
    document.getElementById('pw-theme')?.addEventListener('click', () => {
      theme = theme === 'qiqqa' ? 'dark' : 'qiqqa';
      void render();
    });

    if (blake3) {
      const canvas = document.getElementById('pw-canvas') as HTMLCanvasElement | null;
      const textHost = document.getElementById('pw-text');
      if (canvas) {
        try {
          const handle = await loadPdfDocument(`portal-${docId}`, {
            url: studioCasUrl(blake3, 'pdf'),
            blake3,
          });
          totalPages = handle.numPages;
          const lbl = document.getElementById('pw-page');
          if (lbl) lbl.textContent = `p.${Math.min(pageNum, totalPages)} / ${totalPages}`;
          await renderPdfPageToCanvas(handle.doc, pageNum, canvas, {
            scale,
            textLayerHost: textHost,
          });
        } catch (err) {
          const stg = root.querySelector('.reader-stage');
          if (stg) {
            stg.innerHTML = `<div class="paper-sheet"><h3>Unable to load PDF in Tear-Off Portal</h3><p>${escapeHtml(err instanceof Error ? err.message : String(err))}</p></div>`;
          }
        }
      }
    }
  };

  await render();
}

/// Mounts ANY popped-out workspace pane (PDF, EPUB, Word .docx, IronCalc Spreadsheet,
/// Notes, Stylus Ink, or Citation Map) as a full independent multi-monitor OS window.
async function mountPopOutPaneWindow(params: URLSearchParams) {
  const root = document.getElementById('app');
  if (!root) return;

  const requestedLib = params.get('lib') || undefined;
  let libraryId = requestedLib || 'demo-lib';
  let docs: DocRecord[] = [...SEED_DOCUMENTS];
  let notes: NoteRecord[] = [];
  let notebooks: InkNotebookRecord[] = [
    { id: 'nb-default', title: 'Research Scratchpad', attached_doc_id: null },
  ];
  let citationNet: CitationNetworkDto | null = null;

  if (isTauriRuntime()) {
    const boot = await invokeDesktop<NativeBootstrapPayload>('bootstrap_library_state', {
      libraryId: requestedLib ?? null,
    });
    if (boot) {
      libraryId = boot.active_library_id;
      docs = boot.documents.map((d) => mapNativeDocToRecord(d.document, d.tags));
      if (boot.notebooks.length > 0) notebooks = boot.notebooks;
      citationNet = await invokeDesktop<CitationNetworkDto>('get_citation_network_view', {
        libraryId,
      });
    }
  }

  // Notes live in the vault (shared with the main window through local storage).
  try {
    notes = (await import('./knowledge_productivity_suites')).vaultNoteRecords();
  } catch {
    notes = [];
  }

  const rawKind = (params.get('kind') || 'doc') as PaneContentKind;
  const kind: PaneContentKind = ['doc', 'word', 'sheet', 'note', 'ink', 'citnet'].includes(rawKind)
    ? rawKind
    : 'doc';

  const pane: SplitPaneConfig = {
    id: 'popout',
    kind,
    docId: params.get('doc') || docs[0]?.id || '',
    page: Math.max(1, Number(params.get('page') || '1') || 1),
    zoom: 1.2,
    noteId: params.get('note') || notes[0]?.id || '',
    notebookId: params.get('notebook') || notebooks[0]?.id || 'nb-default',
    inkPage: 0,
    penOnly: false,
    citEdgeFilter: 'all',
  };

  let theme: 'qiqqa' | 'dark' = 'qiqqa';
  let toastText = '';
  let wordDoc = createDefaultWordDocument(docs);
  let workbook = createDefaultSpreadsheet(docs);
  const wsState = createDefaultSplitWorkspaceState(docs, notes, notebooks);
  wsState.preset = 'single';
  wsState.panes[0] = pane;

  const renderWindow = () => {
    document.documentElement.setAttribute('data-theme', theme);
    root.innerHTML = `
      <div class="portal-window-shell">
        <div class="portal-header">
          <span>FOLIO STUDIO · POPPED-OUT MONITOR PANE</span>
          <div style="display:flex;gap:8px;align-items:center;">
            ${toastText ? `<span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--accent-primary);">${escapeHtml(toastText)}</span>` : ''}
            <button class="btn" id="pop-theme">${theme === 'qiqqa' ? 'Dark' : 'Qiqqa Blue'}</button>
          </div>
        </div>
        <div id="pop-slot" style="flex:1;min-height:0;display:flex;flex-direction:column;"></div>
      </div>
    `;
    document.getElementById('pop-theme')?.addEventListener('click', () => {
      theme = theme === 'qiqqa' ? 'dark' : 'qiqqa';
      renderWindow();
    });
    const slot = document.getElementById('pop-slot');
    if (!slot) return;
    const hostCtx: SplitWorkspaceHostCtx = {
      libraryId,
      theme: theme === 'dark' ? 'dark' : 'light',
      touchMode: false,
      docs,
      notes,
      notebooks,
      wordDoc,
      workbook,
      citationNet,
      wsState,
      onWordChange: (next) => {
        wordDoc = next;
      },
      onWorkbookChange: (next) => {
        workbook = next;
      },
      onCitationNetChange: (next) => {
        citationNet = next;
      },
      onSaveNote: async (rec) => (await import('./knowledge_productivity_suites')).saveVaultNoteRecord(rec),
      onToast: (msg) => {
        toastText = msg;
        const hdr = root.querySelector('.portal-header span:last-of-type');
        if (hdr && hdr.textContent !== 'FOLIO STUDIO · POPPED-OUT MONITOR PANE') {
          hdr.textContent = msg;
        }
      },
      onPersistState: () => {},
    };
    mountSingleWorkspacePane(slot, pane, 0, hostCtx, renderWindow, true);
  };

  renderWindow();
}
