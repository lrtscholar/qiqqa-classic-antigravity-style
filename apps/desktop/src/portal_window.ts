// Dedicated Tear-Off Multi-Window / Multi-Monitor Viewer for:
// 1. Sioyek Portals (`?view=portal&lib=<id>&doc=<id>&file=<id>&page=<n>`)
// 2. Popped-Out Split Workspace Panes (`?view=pane&kind=doc|word|sheet|note|ink|citnet&lib=...`)

import { html, setHtml } from './html_util';
import { browserCatalogId } from './browser_catalog';
import { loadStoredDocs, mergeRestoredDocs, readBrowserPdfSource } from './browser_library_store';
import { activePdfId, validPdfId } from './pdf_file_details';
import { wordFiles } from './office_word_state';
import { mountWritingRecovery } from './writing_recovery';
import {
  desktopStep,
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
} from './office_panes';
import { loadPdfDocument, renderPdfPageToCanvas, type LoadedPdfHandle } from './pdf_reader';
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

export async function mountTearOffPortalWindow(passwordFor: (id: string, file: string) => string | undefined) {
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'pane') {
    await mountPopOutPaneWindow(params);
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
  const mismatch = 'The requested PDF is no longer the primary file for this paper.';
  try {
    let source: Parameters<typeof loadPdfDocument>[1];
    if (isTauriRuntime()) {
      const step = await desktopStep<NativeDocDetailPayload | null>(
        'get_document_detail', { docId }, 'open the portal source', fail,
      );
      if (!step.ok) return;
      const doc = step.value?.document;
      if (!doc || doc.id !== docId || doc.library_id !== library || doc.doc_kind !== 'pdf' || !doc.content_blake3 ||
          activePdfId({ doc_kind: doc.doc_kind, content_blake3: doc.content_blake3 }) !== file) return fail(mismatch);
      title = doc.title;
      source = { url: studioCasUrl(doc.content_blake3, 'pdf'), blake3: doc.content_blake3, ext: 'pdf' };
    } else {
      if (library !== browserCatalogId) return fail('The link does not match the active library.');
      const stored = await readBrowserPdfSource(docId);
      if (!stored || activePdfId(stored.saved) !== file) return fail(mismatch);
      title = stored.saved.title;
      source = { data: stored.bytes };
    }
    source.password = passwordFor(docId, file);
    handle = await loadPdfDocument(JSON.stringify(['portal', library, docId, file]), source);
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
async function mountPopOutPaneWindow(params: URLSearchParams) {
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
  const drafts = wordFiles();
  let wordDoc = drafts.open(libraryId, docs).doc;
  let workbook = createDefaultSpreadsheet(docs);
  const wsState = createDefaultSplitWorkspaceState(docs, notes, notebooks);
  wsState.preset = 'single';
  wsState.panes[0] = pane;

  const renderWindow = () => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.dataset.colorScheme = theme === 'dark' ? 'dark' : 'light';
    setHtml(root, html`
      <div class="portal-window-shell">
        <div class="portal-header">
          <span>FOLIO STUDIO · POPPED-OUT MONITOR PANE</span>
          <div class="is-01ef7fc">
            <span class="is-9432a3f" role="status" data-pane-status>${toastText}</span>
            <button class="btn" id="pop-theme">${theme === 'qiqqa' ? 'Dark' : 'Qiqqa Blue'}</button>
          </div>
        </div>
        <div id="pop-slot" class="is-f45fb38"></div>
      </div>
    `);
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
      get wordDoc() { return wordDoc; },
      workbook,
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
      onWorkbookChange: (next) => {
        workbook = next;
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
