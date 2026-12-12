// Shell-level actions: BibTeX import, document extras, dock tab management, Crossref import, workspace presets and the command palette.
import { saveBrowserExtras, saveBrowserLibraryNow } from './browser_library';
import { activePdfId } from './pdf_file_details';
import { docExtraStore, setToast, state } from './app_state';
import { setBibDetailsLookup } from './bib_details';
import { desktopStep, isTauriRuntime, mapNativeDocToRecord } from './bridge';
import type { DocRecord, NativeDocumentDto } from './bridge';
import { inferBibType } from './citation_format';
import { openUniversalCommandPalette } from './command_palette';
import type { PaletteActionItem } from './command_palette';
import { localYmd } from './date_local';
import type { IconName } from './icons';
import { importCrossrefJournalWork } from './main_journal_import';
import { shell } from './app_shell';
import type { ParsedBibRecord } from './bib_formats';
import { describeImport, importParsedRecords } from './library_import';
import { buildPaletteActions } from './main_palette';
import { requirePaper } from './main_paper_selection';
import { refreshRustCslBibliography } from './main_publish_view';
import { refreshReviewTabFromRust } from './main_study_views';
import type { DockLocation, DockTabKind } from './qiqqa_dock_layout';
import { createDefaultPdfReaderTabState } from './qiqqa_reader';
import { ensureDocExtraNormalized } from './qiqqa_widgets';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { observeResearchGraph } from './research_bus';
import { openBibtexLinterModal } from './research_power_tools';
import { fetchModelPackDiagnostics } from './settings';
import type { Shelf3dGalaxyCtx } from './shelf3d_and_galaxy';
import {
  getSidebarLayouts,
  loadAppearanceSettings,
  openQuickAppearanceDrawer,
  resolveActivePalette,
  saveAppearanceSettings,
  saveSidebarLayouts,
} from './theme_and_layout';
import type { WorkspacePresetId } from './theme_and_layout';
import { doiUrl } from './doi_url';
import { savingWithRename } from './file_rename_on_edit';
import { itemOf, type CslItem } from './csl_item';
import { bibliographyWriteFields, itemWriteFields, readingWriteFields, takeRawBibtexEdit, writeNativeDocument } from './native_document_writes';

const DOCK_TAB_DEFAULTS: Record<
  Exclude<DockTabKind, 'start' | 'library' | 'reader'>,
  { title: string; iconName: IconName }
> = {
  incite: { title: 'Qiqqa InCite', iconName: 'quote' },
  expedition: { title: 'Expedition', iconName: 'expedition' },
  canvas: { title: 'Brainstorm', iconName: 'brainstorm' },
  web: { title: 'Web Browser', iconName: 'globe' },
  sniffer: { title: 'BibTeX Sniffer', iconName: 'sniffer' },
  pivot: { title: 'Pivot', iconName: 'pivot' },
  duplicates: { title: 'Find Duplicates', iconName: 'duplicate' },
  annreport: { title: 'Annotation Report', iconName: 'report' },
  crosssearch: { title: 'Cross-Library Search', iconName: 'search' },
  manual: { title: 'The Qiqqa Manual', iconName: 'book' },
  settings: { title: 'Configuration (Shift-F1)', iconName: 'settings' },
  word: { title: 'Word (.docx)', iconName: 'word' },
  sheet: { title: 'Excel (.xlsx)', iconName: 'sheet' },
  ink: { title: 'Stylus Ink', iconName: 'ink' },
  notes: { title: 'Notes & Backlinks', iconName: 'notes' },
  srs: { title: 'Active Recall (FSRS)', iconName: 'cards' },
  review: { title: 'Systematic Review & Graph', iconName: 'citations' },
  publish: { title: 'Typst & DOCX Publisher', iconName: 'pdf' },
  workspace: { title: 'Multi-Pane Workspace', iconName: 'split' },
  journals: { title: 'ABDC & Nature/Science Pool', iconName: 'journal' },
  matrix: { title: 'Synthesis Matrix', iconName: 'matrix' },
  discourse: { title: 'Discourse QCE Ledger', iconName: 'discourse' },
  shelf3d: { title: '3D Shelf & Citation Galaxy', iconName: 'citations' },
  cpu_ai: { title: 'CPU Embedding & Copilot', iconName: 'sparkles' },
  knowledge_suite: { title: 'Obsidian · Notion · Anki', iconName: 'notes' },
  office_stats: { title: 'Writer · Calc · PRISMA Lab', iconName: 'word' },
  open_discovery: { title: 'Open Discovery', iconName: 'globe' },
  submission_desk: { title: 'Submission Desk', iconName: 'lint' },
  clipboard: { title: 'Clipboard Stack', iconName: 'copy' },
};

export function buildShelf3dCtx(): Shelf3dGalaxyCtx {
  return {
    docs: state.docs,
    getHighlightsCount: (docId) => (state.docExtras[docId]?.highlights ?? []).length,
    onOpenDoc: (docId, page) => openDocInReader(docId, page),
    onOpenSplitDoc: (docId) => openDocInReader(docId, undefined, 'top-right'),
    onImportWork: (item) => {
      const yr = item.year ?? null;
      const firstAuthor =
        (item.authors_display.split(',')[0] ?? 'author')
          .trim()
          .split(/\s+/)
          .pop()
          ?.toLowerCase()
          .replace(/[^a-z0-9]/g, '') || 'paper';
      return importCrossrefJournalWork({
        doi: item.doi || '',
        title: item.title,
        authors: item.authors_display.split(',').map((s) => s.trim()).filter(Boolean),
        authors_display: item.authors_display,
        venue: item.venue || '',
        issns: [],
        published_date: yr ? `${yr}` : '',
        year: yr,
        work_type: 'journal-article',
        cited_by_count: 0,
        abstract_text: item.abstract_text,
        url: doiUrl(item.doi),
        citekey: `${firstAuthor}${yr ?? 'nd'}`,
        bibtex: '',
      });
    },
    onCiteDoc: (doc) => {
      const formatted = `(${doc.authors_display.split(',')[0]}, ${doc.year ?? 'n.d.'})`;
      shell.insertCitationIntoManuscriptAndWord(formatted, [doc.citekey]);
    },
    onToast: setToast,
  };
}

export async function importParsedBibRecordsToLibrary(items: ParsedBibRecord[]) {
  const res = await importParsedRecords(items);
  setToast(describeImport(res, 'the pasted text'));
  if (res.lastId) state.selectedDocId = res.lastId;
  shell.renderApp();
}

setBibDetailsLookup((docId) => {
  const ex = state.docExtras[docId];
  if (!ex) return null;
  const details = { volume: (ex.volume || '').trim(), issue: (ex.number || '').trim(), pages: (ex.pages || '').trim() };
  return details.volume || details.issue || details.pages ? details : null;
});

/** The user's extra bibliographic details for a record, created with an inferred BibTeX type on first use. */
export function getDocExtra(
  doc: Pick<DocRecord, 'id' | 'venue' | 'doc_kind'>,
  extras: Record<string, DocExtraUserMeta> | null = state.docExtras,
): DocExtraUserMeta {
  const source = extras ?? state.docExtras;
  let ex = Object.hasOwn(source, doc.id) ? source[doc.id] : undefined;
  if (!ex) {
    ex = {
      bibType: inferBibType(doc.venue || '', doc.doc_kind || ''),
      volume: '',
      number: '',
      pages: '',
      publisher: /^Self-published/i.test(doc.venue) ? '' : doc.doc_kind === 'vanilla' ? doc.venue : '',
      rawBibtexOverride: undefined,
      comments: '',
      colour: '',
      dateAdded: localYmd(),
      dateLastRead: '',
      dateLastCited: '',
      boxAnnotations: [],
      highlights: [],
      customBibFields: [],
    };
    if (extras) {
      extras[doc.id] = ensureDocExtraNormalized(ex);
      if (extras === state.docExtras) docExtraStore.rememberDefaults(doc.id, ex);
    }
  }
  return ensureDocExtraNormalized(extras ? ex : { ...ex });
}

export function saveDocExtrasToStorage(replacements: Record<string, DocExtraUserMeta>): boolean;
export function saveDocExtrasToStorage(): boolean | Promise<boolean>;
export function saveDocExtrasToStorage(replacements?: Record<string, DocExtraUserMeta>): boolean | Promise<boolean> {
  // Native importers must know immediately whether their staged annotation changes committed.
  if (isTauriRuntime() || replacements) {
    const result = docExtraStore.save({ replacements });
    if (result.saved) observeResearchGraph();
    return result.saved;
  }
  return saveBrowserExtras().then((saved) => {
    if (saved) observeResearchGraph();
    return saved;
  });
}

/** How a save stores the record's BibTeX: `bibtexRaw` replaces the user's own override. */
export interface PersistDocOptions {
  bibtexRaw?: string | null;
  csl?: CslItem;
}

/**
 * Saves an edited record. Returns false when the save failed (the failure is already reported).
 * Every edit of an item's details (the item pane, a merge, a lookup) goes through here, so files
 * named from those details follow them.
 */
export async function persistDocMutation(doc: DocRecord, addTags: string[] = [], opts: PersistDocOptions = {}): Promise<boolean> {
  // Files named from the item's details follow an edit of them (when that setting is on).
  const saved = await savingWithRename(persistDocMutationNow)(doc, addTags, opts);
  if (!saved && isTauriRuntime() && state.docs.includes(doc)) shell.renderWorkspace();
  return saved;
}

async function persistDocMutationNow(doc: DocRecord, addTags: string[], opts: PersistDocOptions): Promise<boolean> {
  const extras = saveDocExtrasToStorage();
  const rawEdit = takeRawBibtexEdit(doc) || opts.bibtexRaw !== undefined;
  if (!isTauriRuntime()) {
    const r = await saveBrowserLibraryNow();
    if (!r.saved) setToast(`The change is open in this tab but NOT saved in this browser (${r.reason}).`);
    return await extras && r.saved;
  }
  if (!state.usingNativeVaultDocs) return extras === true;
  const docId = doc.id;
  const { csl } = opts;
  const bibtexRaw = !rawEdit ? null : opts.bibtexRaw !== undefined ? opts.bibtexRaw : getDocExtra(doc).rawBibtexOverride ?? null;
  const tags = [...addTags];
  const fields = [...readingWriteFields, ...bibliographyWriteFields, ...(csl ? itemWriteFields : [])];
  const liveResponse = (row: NativeDocumentDto | null) => row?.id === docId ? row : null;
  let nativeChanged = false;
  const saved = await writeNativeDocument(doc, { fields, addTags: tags }, async (write) => {
    const reading = write.values();
    const metaSaved = await desktopStep<NativeDocumentDto | null>('update_document_meta', {
      docId,
      readingStage: write.changed('reading_stage') ? reading.reading_stage : null,
      rating: write.changed('rating') ? reading.rating : null,
      isFavourite: write.changed('is_favourite') ? reading.is_favourite : null,
      addTags: tags,
    }, 'save the change to the library database', setToast);
    if (!metaSaved.ok) return false;
    let native = liveResponse(metaSaved.value);
    if (write.confirm(readingWriteFields, true, native ? mapNativeDocToRecord(native, []) : undefined)) nativeChanged = true;
    const referenceFields = () => {
      const local = write.values();
      const value = <K extends typeof bibliographyWriteFields[number]>(key: K) =>
        write.changed(key) || !native ? local[key] : native[key];
      return {
        title: value('title'), authors_display: value('authors_display'), year: value('year'),
        venue: value('venue'), doi: value('doi'), citekey: value('citekey'), abstract_text: value('abstract_text'),
      };
    };
    if (rawEdit || bibliographyWriteFields.some(write.changed)) {
      const bib = referenceFields();
      const bibSaved = await desktopStep<NativeDocumentDto | null>('update_document_bibliographic_fields', {
        docId, title: bib.title, authorsDisplay: bib.authors_display, year: bib.year,
        venue: bib.venue, doi: bib.doi, citekey: bib.citekey, abstractText: bib.abstract_text, bibtexRaw,
      }, 'save the reference details to the library database', setToast);
      if (!bibSaved.ok) return false;
      const written = liveResponse(bibSaved.value);
      native = written ?? native;
      if (write.confirm(bibliographyWriteFields, false, written ? mapNativeDocToRecord(written, []) : undefined)) nativeChanged = true;
    }
    if (!csl) return true;

    const item = referenceFields();
    const cslJson = itemOf({ ...doc, ...item, citekey: item.citekey ?? '', csl });
    const itemSaved = await desktopStep<NativeDocumentDto | null>('update_document_csl', {
      docId, cslJson, authorsDisplay: item.authors_display, year: item.year, venue: item.venue,
    }, 'save the item data', setToast);
    if (itemSaved.ok) {
      const written = liveResponse(itemSaved.value);
      if (write.confirm(itemWriteFields, false, written ? mapNativeDocToRecord(written, []) : undefined)) nativeChanged = true;
    }
    return itemSaved.ok;
  });
  if (saved && nativeChanged && state.docs.includes(doc)) shell.renderWorkspace();
  return saved && extras === true;
}

export function openToolMdiTab(
  kind: Exclude<DockTabKind, 'reader'>,
  customTitle?: string,
  customIcon?: IconName,
  targetLocation?: DockLocation
) {
  shell.stopTimers();
  const dest = targetLocation ?? state.dockLayout.focusedGroup ?? 'top-left';
  if (kind === 'start') {
    const startTab = state.dockLayout.tabs.find((t) => t.id === 'start')!;
    state.dockLayout.activeTabByGroup[startTab.location] = 'start';
    state.dockLayout.focusedGroup = startTab.location;
    state.tab = 'start';
    shell.renderApp();
    return;
  }
  if (kind === 'library') {
    let libTab = state.dockLayout.tabs.find((t) => t.kind === 'library');
    const activeLib = state.libraries.find((l) => l.id === state.activeLibraryId);
    if (!libTab) {
      libTab = {
        id: 'library',
        kind: 'library',
        title: activeLib?.title ?? 'Research Library',
        iconName: 'library',
        canClose: true,
        location: dest,
        libraryId: state.activeLibraryId,
      };
      state.dockLayout.tabs.push(libTab);
    } else if (targetLocation) {
      libTab.location = targetLocation;
    }
    state.dockLayout.activeTabByGroup[libTab.location] = libTab.id;
    state.dockLayout.focusedGroup = libTab.location;
    state.tab = 'library';
    shell.renderApp();
    return;
  }

  const id = `tool:${kind}`;
  let existing = state.dockLayout.tabs.find((t) => t.id === id);
  const meta = DOCK_TAB_DEFAULTS[kind];
  if (!existing) {
    existing = {
      id,
      kind,
      title: customTitle ?? meta.title,
      iconName: customIcon ?? meta.iconName,
      canClose: true,
      location: dest,
    };
    state.dockLayout.tabs.push(existing);
  } else {
    if (customTitle) existing.title = customTitle;
    if (customIcon) existing.iconName = customIcon;
    if (targetLocation) existing.location = targetLocation;
  }
  state.dockLayout.activeTabByGroup[existing.location] = existing.id;
  state.dockLayout.focusedGroup = existing.location;
  state.tab = kind;
  shell.renderApp();

  if (kind === 'review') void refreshReviewTabFromRust();
  if (kind === 'publish' || kind === 'incite') void refreshRustCslBibliography();
  if (kind === 'settings' && isTauriRuntime()) {
    void fetchModelPackDiagnostics().then((p) => {
      state.modelPacks = p;
    });
  }
}

export function closeDockTab(tabId: string) {
  const idx = state.dockLayout.tabs.findIndex((t) => t.id === tabId);
  if (idx < 0) return;
  const tab = state.dockLayout.tabs[idx];
  if (!tab.canClose) return;
  state.dockLayout.tabs.splice(idx, 1);
  delete state.readerStateByTab[tabId];
  if (tab.docId) {
    state.openTabDocIds = state.openTabDocIds.filter((id) => id !== tab.docId);
  }
  shell.renderApp();
}

export function openDocInReader(docId: string, page?: number, targetLocation?: DockLocation) {
  shell.stopTimers();
  state.selectedDocId = docId;
  if (!state.openTabDocIds.includes(docId)) {
    state.openTabDocIds.push(docId);
  }
  const doc = state.docs.find((d) => d.id === docId);
  if (doc) {
    // Explicitly reopening a saved file re-reads its bytes. A suspended tab
    // can miss the message announcing a replacement by another window.
    if (doc.browserStoredPdf && !isTauriRuntime()) delete doc.localPdfBytes;
    getDocExtra(doc).dateLastRead = localYmd();
    saveDocExtrasToStorage();
  }
  if (page && page >= 1) {
    state.pdfPageByDoc[docId] = page;
  }
  const tabId = `doc:${docId}`;
  let existing = state.dockLayout.tabs.find((t) => t.id === tabId);
  const dest = targetLocation ?? state.dockLayout.focusedGroup ?? 'top-left';
  if (!existing) {
    const ic: IconName = doc?.doc_kind.startsWith('epub')
      ? 'epub'
      : doc?.doc_kind === 'vanilla'
        ? 'vanilla'
        : 'pdf';
    existing = {
      id: tabId,
      kind: 'reader',
      title: doc ? doc.title.slice(0, 34) : 'Document',
      iconName: ic,
      canClose: true,
      location: dest,
      docId,
      tintColor: doc ? getDocExtra(doc).colour || undefined : undefined,
    };
    state.dockLayout.tabs.push(existing);
  } else if (targetLocation) {
    existing.location = targetLocation;
  }
  if (doc && activePdfId(doc)) {
    const reader = state.readerStateByTab[existing.id] ??= createDefaultPdfReaderTabState(state.qConfig.isNovice);
    // A pending page jump is tied to the file that the source view displayed.
    reader.requestedPdfId = page ? activePdfId(doc) : undefined;
    if (!page && reader.browserPdfRevision === undefined) reader.page = state.pdfPageByDoc[doc.id] || 1;
  }
  if (page && state.readerStateByTab[existing.id]) {
    state.readerStateByTab[existing.id].page = page;
    if (doc?.doc_kind.startsWith('epub')) state.readerStateByTab[existing.id].epubChapterIdx = page - 1;
  }
  state.dockLayout.activeTabByGroup[existing.location] = existing.id;
  state.dockLayout.focusedGroup = existing.location;
  state.tab = 'reader';
  shell.renderApp();
  if (isTauriRuntime()) {
    void shell.loadNativeDocumentDetail(docId);
  }
}

export function cloneDocTab(docId: string, targetLocation: DockLocation, initialPage?: number) {
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return;
  const cloneId = `doc:${docId}:clone:${Date.now().toString(36)}`;
  const ic: IconName = doc.doc_kind.startsWith('epub')
    ? 'epub'
    : doc.doc_kind === 'vanilla'
      ? 'vanilla'
      : 'pdf';
  const page = initialPage ?? (state.pdfPageByDoc[docId] || 1);
  const rs = createDefaultPdfReaderTabState(state.qConfig.isNovice);
  rs.page = page;
  if (doc.doc_kind.startsWith('epub')) rs.epubChapterIdx = page - 1;
  rs.leftCollapsed = true;
  rs.rightCollapsed = true;
  state.readerStateByTab[cloneId] = rs;
  state.dockLayout.tabs.push({
    id: cloneId,
    kind: 'reader',
    title: `${doc.title.slice(0, 24)} (p.${page})`,
    iconName: ic,
    canClose: true,
    location: targetLocation,
    docId,
  });
  state.dockLayout.activeTabByGroup[targetLocation] = cloneId;
  state.dockLayout.focusedGroup = targetLocation;
  shell.renderApp();
}

export { importCrossrefJournalWork, importJournalWorksInTurn } from './main_journal_import';

export function unsplitAllPanesNow(silentToast = false) {
  const keepActiveId =
    state.dockLayout.activeTabByGroup[state.dockLayout.focusedGroup] ||
    state.dockLayout.activeTabByGroup['top-left'] ||
    'start';
  for (const t of state.dockLayout.tabs) {
    t.location = 'top-left';
  }
  state.dockLayout.activeTabByGroup = {
    'top-left': keepActiveId,
    'top-right': '',
    'bottom-left': '',
    'bottom-right': '',
  };
  state.dockLayout.focusedGroup = 'top-left';
  for (const rs of Object.values(state.readerStateByTab)) {
    rs.leftCollapsed = state.qConfig.isNovice;
    rs.rightCollapsed = false;
  }
  if (!silentToast) {
    setToast('Merged all split panes back into a single full-width workspace');
  }
  shell.renderApp();
}

export function applyWorkspacePresetNow(preset: WorkspacePresetId) {
  const needsReader = preset === 'zen_reading' || preset === 'drafting_split';
  const paper = needsReader ? requirePaper() : undefined;
  if (needsReader && !paper) return;
  state.appearance = loadAppearanceSettings();
  state.appearance.activePreset = preset;
  const layouts = getSidebarLayouts();

  if (preset === 'balanced') {
    state.appearance.readingRulerEnabled = false;
    layouts.library_left.collapsed = false;
    layouts.library_right.collapsed = false;
    layouts.reader_left.collapsed = false;
    layouts.reader_right.collapsed = false;
    saveSidebarLayouts();
    saveAppearanceSettings(state.appearance);
    unsplitAllPanesNow(true);
    setToast('Applied Workspace Preset 1: Single Full-Width Classic Qiqqa 3-Column Layout');
  } else if (preset === 'zen_reading') {
    state.appearance.readingRulerEnabled = true;
    layouts.reader_left.collapsed = true;
    layouts.reader_right.collapsed = true;
    saveSidebarLayouts();
    saveAppearanceSettings(state.appearance);
    unsplitAllPanesNow(true);
    if (paper) openDocInReader(paper.id, undefined, 'top-left');
    setToast('Applied Workspace Preset 2: Deep Reading Zen (Full Width + Focus Ruler)');
  } else if (preset === 'synthesis_matrix') {
    saveAppearanceSettings(state.appearance);
    openToolMdiTab('library', undefined, undefined, 'top-left');
    openToolMdiTab('matrix', 'Synthesis Matrix', 'matrix', 'top-right');
    setToast('Applied Workspace Preset 3: Synthesis Studio (Library + Literature Matrix Split)');
  } else if (preset === 'drafting_split') {
    saveAppearanceSettings(state.appearance);
    if (paper) openDocInReader(paper.id, undefined, 'top-left');
    openToolMdiTab('word', 'Word (.docx)', 'word', 'top-right');
    setToast('Applied Workspace Preset 4: Manuscript Split (PDF Reader + Word .docx)');
  }
}

export function openBibtexLinterNow() {
  const libraryId = state.activeLibraryId;
  const docs = [...state.docs];
  openBibtexLinterModal({
    docs,
    isCurrent: () => libraryId === state.activeLibraryId && docs.length === state.docs.length &&
      docs.every((doc, i) => state.docs[i] === doc),
    getExtra: getDocExtra,
    onMutateAll: () => {
      saveDocExtrasToStorage();
      for (const d of state.docs) {
        void persistDocMutation(d);
      }
      shell.renderWorkspace();
    },
    onOpenSniffer: (doc) => shell.openSnifferForDoc({ doc, libraryId }),
    onToast: setToast,
  });
}

export function openQuickAppearanceDrawerNow() {
  state.appearance = loadAppearanceSettings();
  openQuickAppearanceDrawer({
    appearance: state.appearance,
    isNovice: state.qConfig.isNovice,
    touchMode: state.touchMode,
    onApplyAppearance: (next) => {
      state.appearance = next;
      const pal = resolveActivePalette(next);
      state.qConfig.darkMode = pal.scheme === 'dark';
      state.theme = pal.scheme === 'dark' ? 'dark' : 'qiqqa';
      shell.renderApp();
    },
    onApplyPreset: (preset) => applyWorkspacePresetNow(preset),
    onToggleNovice: () => {
      state.qConfig.isNovice = !state.qConfig.isNovice;
      shell.renderApp();
    },
    onToggleTouch: () => {
      state.touchMode = !state.touchMode;
      state.inkPenOnly = state.touchMode;
      shell.renderApp();
    },
    onOpenFullConfig: () => openToolMdiTab('settings', 'Configuration (Shift-F1)', 'settings'),
    onRerender: () => shell.renderApp(),
  });
}

export function openUniversalCommandPaletteNow(initialQuery?: string) {
  const actions = buildPaletteActions();
  openUniversalCommandPaletteWithActions(actions, initialQuery);
}

function openUniversalCommandPaletteWithActions(actions: PaletteActionItem[], initialQuery?: string) {
  openUniversalCommandPalette({
    actions,
    docs: state.docs,
    initialQuery,
    onOpenDoc: (docId, splitRight) =>
      openDocInReader(docId, undefined, splitRight ? 'top-right' : undefined),
    onCiteDoc: (doc) => {
      const formatted = `(${doc.authors_display.split(',')[0]}, ${doc.year ?? 'n.d.'})`;
      shell.insertCitationIntoManuscriptAndWord(formatted, [doc.citekey]);
    },
    onFilterTag: (tag) => {
      const isUserTag = state.docs.some((d) => d.tags.includes(tag));
      if (isUserTag) {
        state.libFilters.facets.tags.selected = [tag];
        state.libFilters.activeSideTab = 'tags';
      } else {
        state.libFilters.facets.autotags.selected = [tag];
        state.libFilters.activeSideTab = 'autotags';
      }
      openToolMdiTab('library');
      setToast(`Filtered Library by #${tag}`);
    },
  });
}

export function computeOcrStatusSummary(): string {
  if (state.qConfig.ocrPaused) return 'Paused';
  const pendingOcr = state.docs.filter((d) => {
    if (d.doc_kind !== 'pdf') return false;
    const ex = getDocExtra(d);
    const hasLocalOcr = ex.ocrPages && Object.keys(ex.ocrPages).length > 0;
    if (hasLocalOcr) return false;
    return d.ocr_status === 'none' || d.ocr_status === 'failed';
  }).length;
  const searchable = Math.max(0, state.docs.length - pendingOcr);
  return pendingOcr > 0
    ? `${pendingOcr} need OCR · ${searchable} searchable`
    : `0 pending OCR · ${searchable} searchable`;
}

export * from './main_feature_atlas';
export * from './main_bundles';
