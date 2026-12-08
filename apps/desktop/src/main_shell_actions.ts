// Shell-level actions: BibTeX import, document extras, dock tab management, Crossref import, workspace presets and the command palette.
import { saveBrowserLibraryNow } from './browser_library';
import { newId } from './new_id';
import { attachOaPdfOnDesktop, downloadOaPdfInBrowser } from './oa_pdf';
import { escapeHtml, setToast, state } from './app_state';
import { setBibDetailsLookup } from './bib_details';
import { desktopStep, invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import type { DocRecord, NativeDocumentDto } from './bridge';
import { inferBibType } from './citation_format';
import { openUniversalCommandPalette } from './command_palette';
import type { PaletteActionItem } from './command_palette';
import { localYmd } from './date_local';
import type { IconName } from './icons';
import type { JournalWorkItemDto } from './journal_alerts';
import { saveLocalJson } from './local_store';
import { shell } from './app_shell';
import type { ParsedBibRecord } from './bib_formats';
import { describeImport, importParsedRecords } from './library_import';
import { buildPaletteActions } from './main_palette';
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
export function getDocExtra(doc: DocRecord): DocExtraUserMeta {
  let ex = state.docExtras[doc.id];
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
    state.docExtras[doc.id] = ex;
  }
  return ensureDocExtraNormalized(ex);
}

export function saveDocExtrasToStorage() {
  saveLocalJson('folio_qiqqa_doc_extra_v5', state.docExtras, 'the extra document details');
  observeResearchGraph();
}

/** Saves an edited record. Returns false when the save failed (the failure is already reported). */
export async function persistDocMutation(doc: DocRecord, addTags: string[] = []): Promise<boolean> {
  saveDocExtrasToStorage();
  if (!isTauriRuntime()) {
    const r = await saveBrowserLibraryNow();
    if (!r.saved) setToast(`The change is open in this tab but NOT saved in this browser (${r.reason}).`);
    return r.saved;
  }
  if (!state.usingNativeVaultDocs) return true;
  const metaSaved = await desktopStep('update_document_meta', {
    docId: doc.id,
    readingStage: doc.reading_stage,
    rating: doc.rating,
    isFavourite: doc.is_favourite,
    addTags,
  }, 'save the change to the library database', setToast);
  if (!metaSaved.ok) return false;
  const bibSaved = await desktopStep('update_document_bibliographic_fields', {
    docId: doc.id,
    title: doc.title,
    authorsDisplay: doc.authors_display,
    year: doc.year,
    venue: doc.venue,
    doi: doc.doi,
    citekey: doc.citekey,
    abstractText: doc.abstract_text,
    bibtexRaw: getDocExtra(doc).rawBibtexOverride ?? null,
  }, 'save the reference details to the library database', setToast);
  return bibSaved.ok;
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
  if (page && state.readerStateByTab[existing.id]) {
    state.readerStateByTab[existing.id].page = page;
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

/**
 * Adds a reference to the library. Missing fields stay missing: no placeholder DOI, year or venue
 * is ever invented. Returns true only when the reference was really saved.
 */
export async function importCrossrefJournalWork(
  work: JournalWorkItemDto,
  opts: { quiet?: boolean } = {}
): Promise<boolean> {
  const doi = (work.doi || '').trim() || null;
  const titleKey = work.title.trim().toLowerCase();
  const existing = state.docs.find((d) =>
    doi
      ? (d.doi ?? '').toLowerCase() === doi.toLowerCase()
      : d.title.trim().toLowerCase() === titleKey
  );
  if (existing) {
    if (!opts.quiet) openDocInReader(existing.id);
    return true;
  }
  const fromDate = Number((work.published_date || '').slice(0, 4));
  const yearNum: number | null = work.year ?? (Number.isFinite(fromDate) && fromDate > 0 ? fromDate : null);
  const venue = (work.venue || '').trim();
  const oaUrl = (work.oa_url || '').trim();
  // What happened to the open-access PDF, for the toast ('' when the card had no PDF link).
  let pdfNote = '';
  let addedId = '';
  if (isTauriRuntime()) {
    try {
      const nativeDoc = await invokeDesktopOrThrow<NativeDocumentDto>('create_vanilla_reference', {
        libraryId: state.activeLibraryId,
        title: work.title,
        authors: work.authors_display,
        year: yearNum,
        venue,
        doi,
        bibtexRaw: work.bibtex,
        abstractText: work.abstract_text || null,
      });
      addedId = nativeDoc.id;
      if (oaUrl) {
        if (!opts.quiet) setToast(`Added "${work.title.slice(0, 42)}"; downloading its open-access PDF…`);
        const r = await attachOaPdfOnDesktop(nativeDoc.id, oaUrl, work.citekey);
        pdfNote = r.ok ? ' with its open-access PDF' : `. Its open-access PDF was NOT attached (${r.reason}); the link is kept in the record`;
      }
      await shell.hydrateFromNativeDesktop(true);
      state.selectedDocId = nativeDoc.id;
    } catch (err) {
      setToast(`Could not add "${work.title.slice(0, 42)}": ${String(err)}`);
      shell.renderApp();
      return false;
    }
  } else {
    const id = newId('doc-jwatch');
    addedId = id;
    let pdfBytes: Uint8Array | undefined;
    if (oaUrl) {
      if (!opts.quiet) setToast(`Downloading the open-access PDF of "${work.title.slice(0, 42)}"…`);
      const r = await downloadOaPdfInBrowser(oaUrl);
      if (r.ok) pdfBytes = r.bytes;
      else pdfNote = `. Its open-access PDF was NOT downloaded (${r.reason}); the link is kept in the record`;
    }
    state.docs.unshift({
      id,
      doc_kind: pdfBytes ? 'pdf' : 'vanilla',
      title: work.title,
      authors_display: work.authors_display,
      year: yearNum,
      venue,
      reading_stage: 'Top Priority',
      rating: 0,
      is_favourite: false,
      page_or_spine_cnt: 1,
      citekey: work.citekey,
      doi,
      tags: [
        'journal-watch',
        ...(venue ? [venue.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)] : []),
      ],
      auto_tags: [],
      abstract_text: work.abstract_text || '',
      excerpt_html: `<p>${escapeHtml(work.abstract_text || work.title)}</p>`,
      portals: [],
      ...(pdfBytes ? { localPdfBytes: pdfBytes } : {}),
    });
    state.selectedDocId = id;
    if (pdfBytes) {
      const saved = await saveBrowserLibraryNow();
      pdfNote = saved.saved
        ? ' with its open-access PDF (saved in this browser)'
        : ` with its open-access PDF, but NOT saved in this browser (${saved.reason}); it will be gone when this tab closes`;
    }
  }
  if (oaUrl) {
    // Keep the open-access link with the record, so the PDF can be fetched again by hand.
    const ex = shell.getDocExtra({ id: addedId, venue, doc_kind: 'vanilla' } as DocRecord);
    const custom = ex.customBibFields ?? (ex.customBibFields = []);
    if (!custom.some((c) => c.key === 'url')) custom.push({ key: 'url', value: oaUrl });
    shell.saveDocExtrasToStorage();
  }
  if (!opts.quiet) {
    const missing = [!doi ? 'DOI' : '', yearNum == null ? 'year' : '', !venue ? 'venue' : '']
      .filter(Boolean)
      .join(', ');
    setToast(
      `Added "${work.title.slice(0, 42)}" (@${work.citekey}) to the library${pdfNote}` +
        (missing ? `. Missing: ${missing}; add them in the reference details.` : '.')
    );
    shell.renderApp();
  }
  return true;
}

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
    openDocInReader(state.selectedDocId || state.docs[0]?.id || '', undefined, 'top-left');
    setToast('Applied Workspace Preset 2: Deep Reading Zen (Full Width + Focus Ruler)');
  } else if (preset === 'synthesis_matrix') {
    saveAppearanceSettings(state.appearance);
    openToolMdiTab('library', undefined, undefined, 'top-left');
    openToolMdiTab('matrix', 'Synthesis Matrix', 'matrix', 'top-right');
    setToast('Applied Workspace Preset 3: Synthesis Studio (Library + Literature Matrix Split)');
  } else if (preset === 'drafting_split') {
    saveAppearanceSettings(state.appearance);
    if (state.docs[0]) {
      openDocInReader(state.selectedDocId || state.docs[0].id, undefined, 'top-left');
    }
    openToolMdiTab('word', 'Word (.docx)', 'word', 'top-right');
    setToast('Applied Workspace Preset 4: Manuscript Split (PDF Reader + Word .docx)');
  }
}

export function openBibtexLinterNow() {
  openBibtexLinterModal({
    docs: state.docs,
    getExtra: getDocExtra,
    onMutateAll: () => {
      saveDocExtrasToStorage();
      for (const d of state.docs) {
        void persistDocMutation(d);
      }
      shell.renderWorkspace();
    },
    onOpenSniffer: (doc) => shell.openSnifferForDoc(doc),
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
