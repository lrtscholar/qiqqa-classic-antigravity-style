// Dedicated Tear-Off Multi-Window / Multi-Monitor Viewer for:
// 1. Sioyek Portals (`?view=portal&lib=<id>&doc=<id>&file=<id>&page=<n>`)
// 2. Popped-Out Split Workspace Panes (`?view=pane&kind=doc|word|sheet|note|ink|citnet&lib=...`)

import { html, setHtml } from './html_util';
import { browserCatalogId } from './browser_catalog';
import { loadStoredDocs, mergeRestoredDocs } from './browser_library_store';
import { activePdfId, validPdfId } from './pdf_file_details';
import { CHANGED_READER_PDF, loadSavedReaderPdf, type PdfPasswordLookup } from './saved_reader_pdf';
import { wordFiles } from './office_word_state';
import { workbookFile } from './office_documents';
import { mountWritingRecovery } from './writing_recovery';
import {
  desktopStep,
  invokeDesktop,
  isTauriRuntime,
  mapNativeDocToRecord,
  type CitationNetworkDto,
  type DocRecord,
  type InkNotebookRecord,
  type NativeBootstrapPayload,
  type NoteRecord,
} from './bridge';
import { SEED_DOCUMENTS } from './data';
import {
  createDefaultSpreadsheet,
} from './office_panes';
import { renderPdfPageToCanvas, type LoadedPdfHandle } from './pdf_reader';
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

export async function mountTearOffPortalWindow(passwordFor: PdfPasswordLookup) {
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'pane') {
    await mountPopOutPaneWindow(params, passwordFor);
    return;
  }

  const root = document.getElementById('app');
  if (!root) return;
  const fail = (message: string) => setHtml(root, html`<section class="rs-scope ww-import" role="alert">
    <h2>Could not open this portal</h2><p>${message}</p>
    <p>Return to the Reader and reopen the portal from its original PDF.</p>
  </section>`);
  const library = params.get('lib');
  const docId = params.get('doc');
  const file = params.get('file');
  let pageNum = Number(params.get('page'));
  if (!library || !docId || !validPdfId(file) || !Number.isSafeInteger(pageNum) || pageNum < 1) {
    return fail('This link does not identify a saved PDF and page.');
  }

  setHtml(root, html`<p role="status">Opening the selected PDF…</p>`);
  let title: string, handle: LoadedPdfHandle;
  try {
    ({ title, handle } = await loadSavedReaderPdf(library, docId, file, passwordFor));
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'The saved PDF could not be read.');
  }
  const totalPages = handle.numPages;
  if (pageNum > totalPages) return fail(`Page ${pageNum} is outside this PDF. The last page is ${totalPages}.`);
  let scale = 1.3;
  let theme: 'qiqqa' | 'dark' = 'qiqqa';
  const render = async () => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.dataset.colorScheme = theme === 'dark' ? 'dark' : 'light';
    setHtml(root, html`
      <div class="portal-window-shell">
        <div class="portal-header portal-reader-header">
          <span title="${title}">Portal · ${title.slice(0, 48)}</span>
          <div class="portal-reader-controls">
            <button class="btn" id="pw-prev" aria-label="Previous page" ${pageNum === 1 ? 'disabled' : ''}>←</button>
            <span class="is-849fb24" id="pw-page" role="status">p.${pageNum} / ${totalPages}</span>
            <button class="btn" id="pw-next" aria-label="Next page" ${pageNum === totalPages ? 'disabled' : ''}>→</button>
            <button class="btn" id="pw-zout" aria-label="Zoom out" ${scale <= 0.7 ? 'disabled' : ''}>−</button>
            <span class="is-849fb24">${Math.round(scale * 100)}%</span>
            <button class="btn" id="pw-zin" aria-label="Zoom in" ${scale >= 2.5 ? 'disabled' : ''}>+</button>
            <button class="btn" id="pw-theme">${theme === 'qiqqa' ? 'Dark' : 'Qiqqa Blue'}</button>
          </div>
        </div>
        <div class="is-91a8701 reader-stage">
          <div class="pdf-page-frame">
            <canvas id="pw-canvas" class="pdf-canvas-el" aria-label="${title}, page ${pageNum}"></canvas>
            <div id="pw-text" class="pdf-text-layer"></div>
          </div>
        </div>
      </div>
    `);
    const adjust = (id: string, change: () => void, alternate?: string) => {
      document.getElementById(id)?.addEventListener('click', () => {
        change();
        void render();
        const next = document.getElementById(id);
        const focus = alternate && next?.matches(':disabled') ? document.getElementById(alternate) : next;
        focus?.focus({ preventScroll: true });
      });
    };
    adjust('pw-prev', () => pageNum--, 'pw-next');
    adjust('pw-next', () => pageNum++, 'pw-prev');
    adjust('pw-zout', () => { scale = Math.max(0.7, Number((scale - 0.15).toFixed(2))); }, 'pw-zin');
    adjust('pw-zin', () => { scale = Math.min(2.5, Number((scale + 0.15).toFixed(2))); }, 'pw-zout');
    adjust('pw-theme', () => { theme = theme === 'qiqqa' ? 'dark' : 'qiqqa'; });
    const canvas = root.querySelector<HTMLCanvasElement>('#pw-canvas')!;
    try {
      await renderPdfPageToCanvas(handle.doc, pageNum, canvas, {
        scale, textLayerHost: document.getElementById('pw-text'),
      });
    } catch (error) {
      if (canvas.isConnected) fail(error instanceof Error ? error.message : 'The PDF page could not be rendered.');
    }
  };

  await render();
}

/// Mounts ANY popped-out workspace pane (PDF, EPUB, Word .docx, IronCalc Spreadsheet,
/// Notes, Stylus Ink, or Citation Map) as a full independent multi-monitor OS window.
async function mountPopOutPaneWindow(params: URLSearchParams, passwordFor: PdfPasswordLookup) {
  const root = document.getElementById('app');
  if (!root) return;

  const requestedLib = params.get('lib') || undefined;
  const fail = (message: string) => setHtml(root, html`<section class="rs-scope ww-import" role="alert">
    <h2>Could not open this pane</h2><p>${message}</p>
    <p>Return to the library and open this pane again.</p>
  </section>`);
  let libraryId = requestedLib || browserCatalogId;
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
    if (!boot || requestedLib && boot.active_library_id !== requestedLib) {
      return fail('The requested library is unavailable.');
    }
    if (boot) {
      libraryId = boot.active_library_id;
      const completeLibrary = boot.document_count === boot.documents.length;
      docs = boot.documents.map((d) => mapNativeDocToRecord(d.document, d.tags, completeLibrary));
      if (!completeLibrary) {
        const result = await desktopStep<NativeBootstrapPayload['documents']>(
          'read_library_catalog', { libraryId }, 'read the full citation library', fail,
        );
        if (!result.ok) return;
        if (!Array.isArray(result.value) || result.value.some((row) => row.document.library_id !== libraryId)) {
          return fail('The citation library changed.');
        }
        docs = result.value.map((row) => mapNativeDocToRecord(row.document, row.tags, true));
      }
      if (boot.notebooks.length > 0) notebooks = boot.notebooks;
      citationNet = await invokeDesktop<CitationNetworkDto>('get_citation_network_view', {
        libraryId,
      });
    }
  } else {
    if (libraryId !== browserCatalogId) return fail('The link does not match the active library.');
    try {
      const stored = await loadStoredDocs();
      if (stored.skipped) return fail('Some saved documents are unreadable.');
      docs = mergeRestoredDocs(libraryId === 'default' ? docs : [],
        stored.docs.filter((doc) => typeof doc.trashed_at_ms !== 'number') as DocRecord[]);
    } catch {
      return fail('The browser could not read the saved library.');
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

  const requestedDoc = params.get('doc');
  const page = Number(params.get('page') ?? '1');
  if (kind === 'doc') {
    const doc = docs.find((d) => d.id === requestedDoc);
    if (!doc || !requestedLib || !Number.isSafeInteger(page) || page < 1) {
      return fail('This link does not identify a saved document and page.');
    }
    const file = params.get('file');
    const current = activePdfId(doc);
    if (file !== null || current) {
      if (!validPdfId(file) || current !== file) return fail(CHANGED_READER_PDF);
      if (!params.has('page')) return fail('This link does not identify a PDF page.');
    }
  }
  const pane: SplitPaneConfig = {
    id: 'popout',
    kind,
    docId: requestedDoc || docs[0]?.id || '',
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    zoom: 1.2,
    noteId: params.get('note') || notes[0]?.id || '',
    notebookId: params.get('notebook') || notebooks[0]?.id || 'nb-default',
    inkPage: 0,
    penOnly: false,
    citEdgeFilter: 'all',
  };

  let theme: 'qiqqa' | 'dark' = 'qiqqa';
  let toastText = '';
  const drafts = wordFiles();
  let wordDoc = drafts.open(libraryId, docs).doc;
  const firstWorkbook = () => createDefaultSpreadsheet(browserCatalogId === 'default' ? SEED_DOCUMENTS : []);
  const wsState = createDefaultSplitWorkspaceState(docs, notes, notebooks);
  wsState.preset = 'single';
  wsState.panes[0] = pane;

  const renderWindow = () => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.dataset.colorScheme = theme === 'dark' ? 'dark' : 'light';
    setHtml(root, html`
      <div class="portal-window-shell">
        <div class="portal-header portal-reader-header">
          <span>Folio Studio</span>
          <span role="status" data-pane-status>${toastText}</span>
          <button class="btn" id="pop-theme">${theme === 'qiqqa' ? 'Dark' : 'Qiqqa Blue'}</button>
        </div>
        <div id="pop-slot" class="is-f45fb38"></div>
      </div>
    `);
    document.getElementById('pop-theme')?.addEventListener('click', () => {
      theme = theme === 'qiqqa' ? 'dark' : 'qiqqa';
      renderWindow();
      document.getElementById('pop-theme')?.focus({ preventScroll: true });
    });
    const slot = document.getElementById('pop-slot');
    if (!slot) return;
    const hostCtx: SplitWorkspaceHostCtx = {
      libraryId,
      passwordFor,
      theme: theme === 'dark' ? 'dark' : 'light',
      touchMode: false,
      docs,
      notes,
      notebooks,
      get wordDoc() { return wordDoc; },
      get workbook() { return workbookFile.open(firstWorkbook); },
      citationNet,
      wsState,
      isWordCurrent: (model) => drafts.open(libraryId, docs).doc === model,
      onWordChange: (next) => {
        if (next !== wordDoc) return hostCtx.onToast('Quick Word changed. Reopen this pane to refresh it.');
        void drafts.save(libraryId, next).then((saved) => {
          if (!saved) hostCtx.onToast('Your draft needs review. Copy any unsaved text before closing.');
        });
      },
      onWordMount: (host) => mountWritingRecovery(host, 'word', libraryId,
        drafts.recovery(libraryId, () => {
          wordDoc = drafts.open(libraryId, docs).doc;
          renderWindow();
        }, docs)),
      onWordReplace: async (next) => {
        if (!await drafts.save(libraryId, next)) return;
        wordDoc = drafts.open(libraryId, docs).doc;
        return wordDoc;
      },
      onWorkbookChange: (next, previous) => {
        void workbookFile.save(next, previous);
      },
      onCitationNetChange: (next) => {
        citationNet = next;
      },
      onSaveNote: async (rec) => (await import('./knowledge_productivity_suites')).saveVaultNoteRecord(rec),
      onToast: (msg) => {
        toastText = msg;
        const hdr = root.querySelector('[data-pane-status]');
        if (hdr) {
          hdr.textContent = msg;
        }
      },
      onPersistState: () => {},
    };
    mountSingleWorkspacePane(slot, pane, 0, hostCtx, renderWindow, true);
  };

  renderWindow();
}
