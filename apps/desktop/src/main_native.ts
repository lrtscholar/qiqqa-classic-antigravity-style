import { createDefaultQiqqaExpeditionState } from './qiqqa_expedition_core';
// Desktop (Tauri) hydration and daemon events, status-bar fitting, drag-and-drop ingestion and the reading ruler.
import { newId } from './new_id';
import { docExtraStore, escapeHtml, setSyncNotice, setToast, state } from './app_state';
import { refreshLibrarySearch } from './qiqqa_dock_layout';
import { catalogMatches } from './quick_search_core';
import { NO_PDF, activePdfId, pdfRevision } from './pdf_file_details';
import {
  argbToHex,
  bytesToBase64,
  invokeDesktop,
  invokeDesktopOrThrow,
  isTauriRuntime,
  listenDesktopEvent,
  mapNativeDocToRecord,
  studioCasUrl,
} from './bridge';
import type { DocRecord, NativeBootstrapPayload } from './bridge';
import { shell } from './app_shell';
import { saveBrowserLibraryNow, type BrowserSaveResult } from './browser_library';
import { lookupAfterImport } from './main_metadata_lookup';
import { syncKnowledgeMirrors } from './main_knowledge_sync';
import { rebaselineResearchGraph } from './research_bus';
import { importBibliographyFiles, isBibliographyFileName } from './library_import';
import { syncLibraryModel } from './main_library_model';
import { setupAttachmentListeners } from './main_attachments';
import { applyStructuredCaptureTarget, setupConnectorReceiver } from './connector_receiver';
import { normalizeProxyRules } from './connector_proxies';
import { pushConnectorHints } from './connector_hints';
import { cancelFullTextSearch } from './fulltext_search';
import { scheduleAutoExportsOnChange } from './auto_export';
import { nativeCitationKeys } from './citation_keys';
import { reconcileNativeDocumentWrites, withNativeCatalogRead, type CatalogWrites } from './native_document_writes';

// ============================================================================
// Live SQLite / CAS Multi-Library Hydration & Background Daemon Subscriptions
// ============================================================================

let citationHydration = 0;
let completedCitationLoad: typeof state.citationLibraryLoad = null;
let pendingLibrarySwitch: Promise<boolean> | null = null;

/** An explicit switch takes priority over refreshes from background events. */
export async function hydrateFromNativeDesktop(
  silent = false,
  targetLibraryId?: string,
  preserveActiveLibrary = false,
): Promise<boolean> {
  if (!isTauriRuntime() || (preserveActiveLibrary && targetLibraryId !== state.activeLibraryId)) return false;
  if (targetLibraryId && !preserveActiveLibrary) {
    if (!pendingLibrarySwitch && targetLibraryId === state.activeLibraryId) return true;
    const request = applyNativeHydration(silent, targetLibraryId);
    pendingLibrarySwitch = request;
    try {
      return await request;
    } finally {
      if (pendingLibrarySwitch === request) pendingLibrarySwitch = null;
    }
  }
  while (pendingLibrarySwitch) await pendingLibrarySwitch;
  if (preserveActiveLibrary && targetLibraryId !== state.activeLibraryId) return false;
  return applyNativeHydration(silent, targetLibraryId ?? (state.usingNativeVaultDocs ? state.activeLibraryId : undefined));
}

type NativeDocSummaries = NativeBootstrapPayload['documents'];

const CATALOG_FIELDS = [
  'doc_kind', 'title', 'authors_display', 'year', 'venue', 'reading_stage', 'rating', 'is_favourite',
  'page_or_spine_cnt', 'citekey', 'doi', 'abstract_text', 'excerpt_html', 'content_blake3',
  'ocr_status', 'csl', 'modified_at_ms',
] as const satisfies readonly (keyof DocRecord)[];

function snapshotDocument(doc: DocRecord): DocRecord {
  // Tags can be changed in place. Document editors replace CSL and reader caches as units.
  return { ...doc, tags: [...doc.tags], auto_tags: [...doc.auto_tags] };
}

function snapshotCatalog(): Map<string, DocRecord> {
  return new Map(state.docs.map((doc) => [doc.id, snapshotDocument(doc)]));
}

function mergeCatalogField<K extends keyof DocRecord>(fresh: DocRecord, before: DocRecord, live: DocRecord, key: K): void {
  if (before[key] !== live[key]) fresh[key] = live[key];
}

function mergeCatalogTags(fresh: string[], before: string[], live: string[], owned?: ReadonlySet<string>): string[] {
  if (before.length === live.length && before.every((tag, i) => tag === live[i])) return fresh;
  const existing = new Set(before);
  const local = new Set(live);
  const merged = new Set(fresh.filter((tag) => owned?.has(tag) || !existing.has(tag) || local.has(tag)));
  for (const tag of live) if (!owned?.has(tag) && !existing.has(tag)) merged.add(tag);
  return [...merged];
}

/** Applies the native snapshot while keeping changes made in this window after the read began. */
function reconcileCatalog(
  rows: NativeDocSummaries,
  baseline: Map<string, DocRecord>,
  currentDocs: DocRecord[],
  writes: CatalogWrites,
  options: { partial?: boolean; completeReadBaseline?: Map<string, DocRecord> } = {},
): DocRecord[] {
  const previous = new Map(currentDocs.map((doc) => [doc.id, doc]));
  const docs: DocRecord[] = [];
  const included = new Set<string>();
  for (const { document, tags } of rows) {
    const before = baseline.get(document.id);
    const live = previous.get(document.id);
    if (before && !live) continue; // Locally removed while native was reading.
    const fresh = mapNativeDocToRecord(document, tags);
    options.completeReadBaseline?.set(fresh.id, snapshotDocument(fresh));
    const owned = reconcileNativeDocumentWrites(fresh, live, writes);
    if (before && live) {
      for (const key of CATALOG_FIELDS) {
        if (!owned.fields.has(key)) mergeCatalogField(fresh, before, live, key);
      }
      fresh.tags = mergeCatalogTags(fresh.tags, before.tags, live.tags, owned.tags);
      fresh.auto_tags = mergeCatalogTags(fresh.auto_tags, before.auto_tags, live.auto_tags);
    }
    if (live && live.content_blake3 === fresh.content_blake3 && live.doc_kind === fresh.doc_kind) {
      fresh.localPdfBytes = live.localPdfBytes;
      fresh.epubChapters = live.epubChapters;
      if (live.portals.length) fresh.portals = live.portals;
    } else if (live) {
      delete state.marginNotes[live.id];
      delete state.pdfPageByDoc[live.id];
    }
    // A legacy prefix is safe to expose only after the full library can check for collisions.
    Object.assign(fresh, { legacyNativeCitekey: undefined }, nativeCitationKeys(fresh.id, fresh.citekey, !options.partial));
    // Keep references held by an already open editor and clear optional fields omitted by native.
    docs.push(live ? Object.assign(live, {
      csl: undefined, modified_at_ms: undefined, localPdfBytes: undefined, epubChapters: undefined,
    }, fresh) : fresh);
    included.add(fresh.id);
  }
  for (const doc of currentDocs) {
    if (!included.has(doc.id) && (options.partial || !baseline.has(doc.id))) {
      Object.assign(doc, { legacyNativeCitekey: undefined }, nativeCitationKeys(doc.id, doc.citekey, !options.partial));
      docs.push(doc);
    }
  }
  return docs;
}

function adoptCatalog(docs: DocRecord[], complete: boolean): void {
  state.docs = docs;
  const sheet = state.searchSheet;
  if (complete && sheet?.source === 'catalog' && sheet.libraryId === state.activeLibraryId) {
    Object.assign(sheet, catalogMatches(sheet.query, docs));
  }
  // Ask can have a different submitted query from the search tab. Keep
  // indexed excerpts and their page numbers, even after a catalog refresh.
  const answer = state.askAnswer;
  if (complete && answer?.source === 'catalog' && answer.libraryId === state.activeLibraryId &&
      answer.query === state.searchQuery.trim()) {
    answer.excerpts = sheet?.source === 'catalog' && sheet.libraryId === answer.libraryId && sheet.query === answer.query
      ? sheet.excerpts : catalogMatches(answer.query, docs).excerpts;
  }
  // A document ID survives primary attachment replacement. Project the
  // matching archive before rendering or establishing the Research Bus baseline.
  for (const doc of docs) {
    const file = activePdfId(doc);
    if (file) docExtraStore.selectFile(doc.id, file);
    else if (state.docExtras[doc.id]?.browserPdfId) docExtraStore.selectFile(doc.id, NO_PDF);
  }
  if (!complete) return;
  const live = new Set(docs.map((doc) => doc.id));
  if (!live.has(state.selectedDocId)) state.selectedDocId = docs[0]?.id ?? '';
  state.openTabDocIds = state.openTabDocIds.filter((id) => live.has(id));
  if (!state.openTabDocIds.length && state.selectedDocId) state.openTabDocIds = [state.selectedDocId];
}

const CATALOG_INPUTS = new Set(['lc-quick-search', 'cls-input', 'sp-global-search', 'zl-tag-filter', 'zl-add-tag', 'dm-tag-input']);

function renderKeepingCatalogInput(render: () => void): void {
  const input = document.activeElement;
  if (!(input instanceof HTMLInputElement) || !CATALOG_INPUTS.has(input.id)) {
    render();
    return;
  }
  const { id, value, selectionStart, selectionEnd, selectionDirection } = input;
  const docId = input.dataset.catalogDoc;
  render();
  const next = document.getElementById(id);
  if (!(next instanceof HTMLInputElement) || next.dataset.catalogDoc !== docId) return;
  next.value = value;
  next.focus({ preventScroll: true });
  if (selectionStart !== null && selectionEnd !== null) {
    next.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
  }
}

function refreshCatalogView(refreshMissingReader = false): void {
  const { tabs, activeTabByGroup } = state.dockLayout;
  const visible = tabs.filter((tab) => activeTabByGroup[tab.location] === tab.id);
  const staleReader = refreshMissingReader && visible.some((tab) => {
    if (tab.kind !== 'reader') return false;
    const doc = state.docs.find((row) => row.id === tab.docId);
    return !doc || state.readerStateByTab[tab.id]?.browserPdfRevision !== pdfRevision(state.activeLibraryId, doc);
  });
  if (!staleReader && !visible.some((tab) => tab.kind === 'library' || tab.kind === 'start' || tab.kind === 'expedition')) {
    // The background read replaces the catalog array. Tell just the
    // mounted panes, keeping editors in adjacent panes intact.
    if (refreshMissingReader) {
      for (const pane of document.querySelectorAll<HTMLElement>('[data-dtl-content]')) {
        pane.dispatchEvent(new Event('folio:catalog-ready'));
      }
    }
    const root = document.querySelector<HTMLElement>('.cls-workspace');
    if (root && state.searchSheet?.libraryId === state.activeLibraryId) refreshLibrarySearch(root, state.searchSheet, state.docs, state.nativeCatalogLoad);
    return;
  }
  renderKeepingCatalogInput(() => shell.renderWorkspace());
}

function finishNativeCatalog(libraryId: string, load: number, baseline = snapshotCatalog()): Promise<void> {
  return withNativeCatalogRead((writes) => readNativeCatalog(libraryId, load, baseline, writes));
}

async function readNativeCatalog(libraryId: string, load: number, baseline: Map<string, DocRecord>, writes: CatalogWrites): Promise<void> {
  const current = () => load === citationHydration && state.activeLibraryId === libraryId;
  let rows: NativeDocSummaries;
  try {
    rows = await invokeDesktopOrThrow<NativeDocSummaries>('read_library_catalog', { libraryId });
    if (!current()) return;
    if (!Array.isArray(rows) || rows.some(({ document }) => document.library_id !== libraryId)) {
      throw new Error('The catalog did not match the requested library.');
    }
  } catch {
    if (!current()) return;
    state.nativeCatalogLoad = 'error';
    refreshCatalogView();
    return;
  }
  adoptCatalog(reconcileCatalog(rows, baseline, state.docs, writes), true);
  state.nativeCatalogLoad = 'ready';
  rebaselineResearchGraph();
  refreshCatalogView(true);
}

function applyNativeHydration(silent: boolean, targetLibraryId?: string): Promise<boolean> {
  return withNativeCatalogRead((writes) => applyNativeHydrationRead(silent, targetLibraryId, writes));
}

async function applyNativeHydrationRead(silent: boolean, targetLibraryId: string | undefined, writes: CatalogWrites): Promise<boolean> {
  const citationLoad = ++citationHydration;
  const previousLibraryId = state.activeLibraryId;
  const isCurrent = () => citationLoad === citationHydration && state.activeLibraryId === previousLibraryId;
  const bootBaseline = state.usingNativeVaultDocs && (!targetLibraryId || targetLibraryId === previousLibraryId)
    ? snapshotCatalog()
    : new Map<string, DocRecord>();
  state.citationLibraryLoad = null;
  const boot = await invokeDesktop<NativeBootstrapPayload>('bootstrap_library_state', {
    libraryId: targetLibraryId ?? null,
  });
  if (!isCurrent()) return false;
  if (!boot || (targetLibraryId && boot.active_library_id !== targetLibraryId)) {
    state.citationLibraryLoad = completedCitationLoad;
    if (state.nativeCatalogLoad === 'loading') void finishNativeCatalog(previousLibraryId, citationLoad);
    if (!silent && targetLibraryId) setToast('Could not open the requested library.');
    return false;
  }
  const [connectorSettings, proxies] = await Promise.all([
    invokeDesktop<{ token: string; allowZoteroConnector: boolean }>('get_connector_settings'),
    invokeDesktop<unknown>('get_connector_proxies'),
  ]);
  if (!isCurrent()) return false;
  const sameNativeLibrary = state.usingNativeVaultDocs && boot.active_library_id === previousLibraryId;
  const needsCatalog = (boot.document_count ?? boot.documents.length) > boot.documents.length;
  // Compare later catalog rows with the unmodified boot rows so a slow write survives both reads.
  const completeReadBaseline = needsCatalog ? new Map(bootBaseline) : undefined;

  if (boot.libraries && boot.libraries.length > 0) {
    state.libraries = boot.libraries;
  }
  if (boot.active_library_id !== previousLibraryId) {
    state.searchSheet = undefined;
    state.askAnswer = undefined;
    state.duplicateClusters = [];
    state.liveExpedition = null;
    state.expeditionState = createDefaultQiqqaExpeditionState('');
  }
  state.activeLibraryId = boot.active_library_id;
  pushConnectorHints(undefined, boot.active_library_id);
  state.notebooks =
    boot.notebooks && boot.notebooks.length > 0
      ? boot.notebooks
      : [{ id: boot.default_notebook_id, title: 'Research Scratchpad', attached_doc_id: null }];
  if (!state.notebooks.some((n) => n.id === state.activeNotebookId)) {
    state.activeNotebookId = boot.default_notebook_id;
    state.activeInkPage = 0;
  }
  state.watchFolders = boot.watch_folders ?? [];
  state.connectorSettings = connectorSettings ?? state.connectorSettings;
  // Library proxies the browser extension learned (null when the call fails: keep what we had).
  if (proxies) state.connectorProxies = normalizeProxyRules(proxies);
  state.audioRecordings = boot.audio_recordings ?? [];
  if (boot.model_packs && boot.model_packs.length > 0) {
    state.modelPacks = boot.model_packs;
  }

  if (boot.documents.length || targetLibraryId || state.usingNativeVaultDocs) {
    // An empty native library is distinct from the desktop's startup sample library.
    state.usingNativeVaultDocs = true;
    if (!sameNativeLibrary) state.marginNotes = {};
    const docs = reconcileCatalog(boot.documents, bootBaseline, sameNativeLibrary ? state.docs : [], writes, {
      partial: needsCatalog,
      completeReadBaseline,
    });
    adoptCatalog(docs, !sameNativeLibrary || !needsCatalog);
    state.nativeCatalogLoad = needsCatalog ? 'loading' : 'ready';
  } else {
    state.nativeCatalogLoad = null;
  }

  // Notes, cards and the Brainstorm board live in the vault and the Anki studio; anything an older
  // release kept in the desktop store is adopted there once.
  void syncKnowledgeMirrors({
    notes: boot.notes ?? [],
    canvases: boot.canvases ?? [],
  });

  if (boot.ink_strokes && boot.ink_strokes.length > 0) {
    state.inkStrokes = boot.ink_strokes.map((s) => ({
      id: s.id,
      layerId: s.layer_id || 'layer-base',
      tool:
        s.tool_kind === 'highlighter' || s.tool_kind === 'fountain' || s.tool_kind === 'shape'
          ? s.tool_kind
          : 'pen',
      color: argbToHex(s.color_argb),
      width: s.base_width,
      points: s.points,
      audioOffsetMs: s.audio_offset_ms ?? 0,
    }));
  }

  if (boot.audio_recordings && boot.audio_recordings.length > 0 && !state.recordedAudioUrl) {
    const latest = boot.audio_recordings[0];
    state.recordedAudioUrl = studioCasUrl(latest.blob_blake3, 'webm');
    state.audioDurationMs = Math.max(10000, latest.duration_ms);
  }

  if (!silent) {
    setToast(
      `Vault hydrated (${boot.libraries.length} libraries · ${boot.document_count ?? boot.documents.length} docs · ${boot.due_cards.length} FSRS cards)`
    );
  }
  // A hydration can change references beyond the first page shown in the window.
  completedCitationLoad = { libraryId: boot.active_library_id, native: state.usingNativeVaultDocs };
  state.citationLibraryLoad = completedCitationLoad;
  scheduleAutoExportsOnChange();
  cancelFullTextSearch();
  if (sameNativeLibrary) renderKeepingCatalogInput(() => shell.renderApp());
  else shell.renderApp();
  rebaselineResearchGraph();
  void syncLibraryModel(() => renderKeepingCatalogInput(() => shell.renderWorkspace()));
  if (state.nativeCatalogLoad === 'loading') void finishNativeCatalog(boot.active_library_id, citationLoad, completeReadBaseline);
  return true;
}

export async function setupNativeDaemonListeners() {
  if (!isTauriRuntime()) return;
  await setupConnectorReceiver();
  await setupAttachmentListeners();
  await listenDesktopEvent<{ saved: number; doc_ids: string[]; pdfs_attached?: number; pdfs_refused?: number; libraryId?: string; filingError?: string; target?: unknown }>('folio://capture-received', (cap) => {
    const pdfs = cap.pdfs_attached ? `, ${cap.pdfs_attached} with the PDF` : '';
    const refused = cap.pdfs_refused ? ` ${cap.pdfs_refused} PDF${cap.pdfs_refused === 1 ? ' was' : 's were'} not a usable PDF (often a sign-in page), so only the reference was saved.` : '';
    const filing = cap.filingError ? ` ${cap.filingError}` : '';
    setToast(`The browser extension added ${cap.saved} reference${cap.saved === 1 ? '' : 's'}${pdfs}.${refused}${filing}`);
    void hydrateFromNativeDesktop(true);
    if (!cap.libraryId || cap.libraryId === state.activeLibraryId) lookupAfterImport(cap.doc_ids);
    applyStructuredCaptureTarget(cap.doc_ids, cap.target);
  });
  await listenDesktopEvent<number>('folio://watch-ingested', (count) => {
    setToast(`Added ${count} new document${count === 1 ? '' : 's'} from your watch folders.`);
    void hydrateFromNativeDesktop(true);
  });
  await listenDesktopEvent<string>('folio://lan-peer-synced', (peerId) => {
    state.lastSyncInfo = `Synced over the local network with ${peerId} at ${new Date().toLocaleTimeString()}`;
    setSyncNotice(`Synced with ${peerId} over the local network.`);
    void hydrateFromNativeDesktop(true);
  });
  await listenDesktopEvent<string>('folio://lan-listener-stopped', (reason) => {
    state.daemonStatus.lanListener = `LAN listener: ${reason}`;
    setToast(state.daemonStatus.lanListener);
    shell.renderWorkspace();
  });
}

/**
 * Keeps the status bar on one row without cutting items off: the least important items
 * (data-sb-priority 5, then 4, ...) are hidden whole until the rest fit, leaving room for messages.
 */
export function fitStatusBarByPriority() {
  const bar = document.querySelector<HTMLElement>('.qiqqa-statusbar');
  if (!bar) return;
  const items = Array.from(bar.querySelectorAll<HTMLElement>(':scope > [data-sb-priority]'));
  items.forEach((el) => (el.hidden = false));
  const toast = bar.querySelector<HTMLElement>('#status-toast');
  const minToast = Math.min(260, Math.max(120, bar.clientWidth * 0.18));
  const fits = () => {
    const used = items.reduce((w, el) => (el.hidden ? w : w + el.getBoundingClientRect().width + 6), 0);
    return used + (toast && toast.textContent?.trim() ? minToast : 0) <= bar.clientWidth - 12;
  };
  for (let p = 5; p >= 2 && !fits(); p--) {
    for (const el of items.filter((x) => Number(x.dataset.sbPriority) === p).reverse()) {
      if (fits()) break;
      el.hidden = true;
    }
  }
}
let statusBarResizeBound = false;
export function bindStatusBarResize() {
  if (statusBarResizeBound) return;
  statusBarResizeBound = true;
  let raf = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(fitStatusBarByPriority);
  });
  // Cosmetic re-fit once web fonts load; the bar was already fitted with fallback fonts.
  document.fonts?.ready.then(() => fitStatusBarByPriority()).catch(() => {});
}

export async function ingestBrowserFileObjects(files: FileList | File[]) {
  const all = Array.from(files);
  const bibFiles = all.filter((f) => isBibliographyFileName(f.name));
  if (bibFiles.length > 0) await importBibliographyFiles(bibFiles);
  const arr = all.filter((f) => {
    const low = f.name.toLowerCase();
    return low.endsWith('.pdf') || low.endsWith('.epub');
  });
  if (arr.length === 0) {
    if (bibFiles.length === 0) {
      setToast('Drop or pick PDF or EPUB files, or BibTeX, RIS, CSL-JSON, PubMed (.nbib) or EndNote XML files.');
    }
    return;
  }

  let lastId: string | null = null;
  let importedCount = 0;
  const importedIds: string[] = [];
  const failedNames: string[] = [];
  for (const file of arr) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const isPdf = file.name.toLowerCase().endsWith('.pdf');
    if (isTauriRuntime()) {
      try {
        const outcome = await invokeDesktopOrThrow<{ doc_id: string }>('ingest_dropped_bytes', {
          libraryId: state.activeLibraryId,
          filename: file.name,
          bytesBase64: bytesToBase64(buf),
          tags: ['imported'],
        });
        lastId = outcome.doc_id;
        importedIds.push(outcome.doc_id);
        importedCount += 1;
      } catch {
        failedNames.push(file.name);
      }
    } else {
      const id = newId('local');
      const cleanTitle = file.name.replace(/\.(pdf|epub)$/i, '').replace(/[_-]+/g, ' ');
      const doc: DocRecord = {
        id,
        doc_kind: isPdf ? 'pdf' : 'epub_reflow',
        title: cleanTitle,
        authors_display: '',
        year: null,
        venue: '',
        reading_stage: 'Unread',
        rating: 0,
        is_favourite: false,
        page_or_spine_cnt: 1,
        citekey:
          cleanTitle
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '')
            .slice(0, 14) || 'localdoc',
        doi: null,
        tags: ['imported'],
        auto_tags: [],
        abstract_text: `Imported ${file.name} (${Math.round(buf.length / 1024)} KB). Press Find in Properties to look up its details.`,
        excerpt_html: `<p>Loaded <strong>${escapeHtml(file.name)}</strong> (${Math.round(buf.length / 1024)} KB).</p>`,
        portals: [],
        localPdfBytes: isPdf ? buf : undefined,
      };
      state.docs.unshift(doc);
      importedIds.push(id);
      lastId = id;
      importedCount += 1;
    }
  }

  let browserSave: BrowserSaveResult | null = null;
  if (isTauriRuntime()) {
    await hydrateFromNativeDesktop(true);
  } else if (importedCount > 0) {
    browserSave = await saveBrowserLibraryNow();
  }
  const fileWord = (n: number) => `${n} file${n === 1 ? '' : 's'}`;
  const failNote = failedNames.length
    ? ` Could not import ${fileWord(failedNames.length)}: ${failedNames.slice(0, 3).join(', ')}${failedNames.length > 3 ? '…' : ''}.`
    : '';
  if (importedCount > 0 || failNote) {
    setToast(
      (importedCount > 0
        ? isTauriRuntime()
          ? `Imported ${fileWord(importedCount)}.`
          : browserSave?.saved
            ? `Imported ${fileWord(importedCount)}; saved in this browser.`
            : `Imported ${fileWord(importedCount)}, but NOT saved in this browser (${browserSave?.reason ?? 'unknown reason'}). They will be gone when this tab closes, so export them first.`
        : '') + failNote
    );
  }
  if (lastId) shell.openDocInReader(lastId);
  lookupAfterImport(importedIds);
}

export function setupGlobalDragAndDrop() {
  let dragDepth = 0;
  const ensureOverlay = () => {
    let ov = document.getElementById('global-drop-overlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'global-drop-overlay';
      ov.className = 'drop-overlay';
      ov.innerHTML = `
        <div class="drop-overlay-card">
          <div class="is-6c07ad2">
            Drop PDFs, EPUBs or bibliography files into Folio Studio
          </div>
          <div class="is-72626f8">
            ${isTauriRuntime() ? 'PDF and EPUB files are hashed, checked for near-duplicates and indexed.' : 'PDF and EPUB files are saved in this browser; the desktop app also indexes their full text.'}
            BibTeX, RIS, CSL-JSON, PubMed (.nbib) and EndNote XML files are imported as references.
          </div>
        </div>`;
      document.body.appendChild(ov);
    }
    return ov;
  };

  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepth += 1;
    ensureOverlay().classList.add('active');
  });
  window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      document.getElementById('global-drop-overlay')?.classList.remove('active');
    }
  });
  window.addEventListener('drop', (e) => {
    dragDepth = 0;
    document.getElementById('global-drop-overlay')?.classList.remove('active');
    if (e.defaultPrevented || !e.dataTransfer?.files.length) return;
    e.preventDefault();
    void ingestBrowserFileObjects(e.dataTransfer.files);
  });
}

export function ensureReadingRulerElement(): HTMLElement {
  let el = document.getElementById('sioyek-reading-ruler');
  if (!el) {
    el = document.createElement('div');
    el.id = 'sioyek-reading-ruler';
    el.className = 'reading-ruler-line';
    document.body.appendChild(el);
    window.addEventListener('mousemove', (ev) => {
      if (state.readingRulerActive && state.tab === 'reader') {
        el!.style.display = 'block';
        el!.style.top = `${Math.max(46, ev.clientY - 13)}px`;
      } else {
        el!.style.display = 'none';
      }
    });
  }
  el.style.display = state.readingRulerActive && state.tab === 'reader' ? 'block' : 'none';
  return el;
}
