// Shell-level actions: feature atlas, quick capture, BibTeX import, intranet bundles, dock tab management, Crossref import, workspace presets and the command palette.
import { escapeHtml, setToast, state } from './app_state';
import { setBibDetailsLookup } from './bib_details';
import { desktopStep, invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import type { DocRecord, LibraryRecord, NativeDocumentDto } from './bridge';
import { inferBibType } from './citation_format';
import { openUniversalCommandPalette } from './command_palette';
import type { PaletteActionItem } from './command_palette';
import { localYmd } from './date_local';
import {
  LEAD_CORE_FEATURE_CATALOG,
  openFeatureAtlasModal,
  openGlobalQuickCaptureModal,
  recordResearchActivityPulse,
} from './home_library_reader_pro';
import type { AtlasFeatureItem } from './home_library_reader_pro';
import type { IconName } from './icons';
import type { JournalWorkItemDto } from './journal_alerts';
import { saveLocalJson } from './local_store';
import { shell } from './app_shell';
import { refreshNoteBacklinks } from './main_notes_views';
import { buildPaletteActions } from './main_palette';
import { refreshRustCslBibliography } from './main_publish_view';
import { refreshReviewTabFromRust, refreshSrsIntervalPreview } from './main_study_views';
import type { DockLocation, DockTabKind } from './qiqqa_dock_layout';
import { createDefaultPdfReaderTabState } from './qiqqa_reader';
import { loadHomeHubState, saveHomeHubState } from './qiqqa_start';
import { ensureDocExtraNormalized } from './qiqqa_widgets';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { observeResearchGraph, openResearchSyncPanel } from './research_bus';
import { openBibtexLinterModal } from './research_power_tools';
import { fetchModelPackDiagnostics } from './settings';
import type { Shelf3dGalaxyCtx } from './shelf3d_and_galaxy';
import { consumePendingLibraryMount } from './studio_vault';
import {
  CPU_AI_LAB_FEATURE_CATALOG,
  KNOWLEDGE_SUITE_FEATURE_CATALOG,
  OFFICE_STATS_FEATURE_CATALOG,
  SHELF3D_GALAXY_FEATURE_CATALOG,
  V11_STUDIO_FEATURE_CATALOG,
} from './suite_catalogs';
import { withSuite } from './suite_loader';
import { loadIntranetConfigs, openIntranetLibraryDialog, saveIntranetConfigs } from './synthetic_pdf';
import {
  getSidebarLayouts,
  loadAppearanceSettings,
  openQuickAppearanceDrawer,
  resolveActivePalette,
  saveAppearanceSettings,
  saveSidebarLayouts,
} from './theme_and_layout';
import type { WorkspacePresetId } from './theme_and_layout';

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
};

function buildCombinedFeatureAtlasItems(): AtlasFeatureItem[] {
  const out: AtlasFeatureItem[] = [...LEAD_CORE_FEATURE_CATALOG];
  for (const item of V11_STUDIO_FEATURE_CATALOG) {
    out.push({ ...item, suite: 'v1.1.0 Studio & Submission' });
  }
  for (const item of SHELF3D_GALAXY_FEATURE_CATALOG) {
    const targetTab = item.category.includes('Citation')
      ? 'citation_galaxy'
      : item.category.includes('Topographic')
        ? 'topo_islands'
        : 'shelf3d';
    out.push({
      id: item.id.toUpperCase(),
      suite: `3D Shelf & Citation Galaxy · ${item.category}`,
      title: item.title,
      detail: `${item.category} — runs locally`,
      targetTab,
    });
  }
  for (const item of CPU_AI_LAB_FEATURE_CATALOG) {
    out.push({
      id: item.id.toUpperCase(),
      suite: `Local CPU Semantic AI & Copilot · ${item.category}`,
      title: item.title,
      detail: `${item.category} — runs on your CPU; optional local Ollama/llama.cpp`,
      targetTab: 'cpu_ai',
    });
  }
  for (const item of KNOWLEDGE_SUITE_FEATURE_CATALOG) {
    const targetTab = item.id.startsWith('not-')
      ? 'notion'
      : item.id.startsWith('ank-')
        ? 'anki'
        : 'obsidian';
    out.push({
      id: item.id.toUpperCase(),
      suite: `Knowledge Suites · ${item.category}`,
      title: item.title,
      detail: `${item.category} — Integrated local-first Obsidian / Notion / Anki FSRS-6 workflow`,
      targetTab,
    });
  }
  for (const item of OFFICE_STATS_FEATURE_CATALOG) {
    const targetTab = item.id.startsWith('c-')
      ? 'calc'
      : item.id.startsWith('s-')
        ? 'slides'
        : item.id.startsWith('p-')
          ? 'prisma_stats'
          : 'writer';
    out.push({
      id: item.id.toUpperCase(),
      suite: `Academic Office & Stats · ${item.category}`,
      title: item.title,
      detail: `${item.category} — writing, statistics, slides and meta-analysis`,
      targetTab,
    });
  }
  return out;
}

export function openFeatureAtlasNow() {
  openFeatureAtlasModal({
    allFeatures: buildCombinedFeatureAtlasItems(),
    onLaunchTarget: (target) => {
      switch (target) {
        case 'appearance_drawer':
          openQuickAppearanceDrawerNow();
          break;
        case 'quick_capture':
          openQuickCaptureNow();
          break;
        case 'start':
          openToolMdiTab('start');
          break;
        case 'library':
          openToolMdiTab('library');
          break;
        case 'reader':
          openDocInReader(state.selectedDocId || state.docs[0]?.id || '');
          break;
        case 'journals':
          openToolMdiTab('journals', 'ABDC & Nature/Science Pool', 'journal');
          break;
        case 'shelf3d':
        case 'topo_islands':
        case 'citation_galaxy':
          shell.openShelf3dSuiteNow(target);
          break;
        case 'cpu_ai':
          shell.openCpuAiLabNow();
          break;
        case 'submission_desk':
          shell.openSubmissionDeskNow();
          break;
        case 'open_discovery':
          shell.openOpenDiscoveryNow();
          break;
        case 'vault':
          shell.openUnifiedVaultNow();
          break;
        case 'research_sync':
          openResearchSyncPanel();
          break;
        case 'customize':
          shell.openCustomizeWorkspaceNow('toolbar');
          break;
        case 'shortcuts':
          shell.openCustomizeWorkspaceNow('shortcuts');
          break;
        case 'obsidian':
        case 'notion':
        case 'anki':
          shell.openKnowledgeSuiteNow(target);
          break;
        case 'writer':
        case 'calc':
        case 'slides':
        case 'prisma_stats':
          shell.openOfficeStatsLabNow(target);
          break;
        default:
          openToolMdiTab('start');
      }
    },
  });
}

export function appendQuickCaptureToVaultLazy(
  text: string,
  kind: Parameters<typeof import('./knowledge_productivity_suites').appendQuickCaptureToVault>[1]
) {
  void withSuite('knowledge', (k) => k.appendQuickCaptureToVault(text, kind));
}

export function openQuickCaptureNow() {
  openGlobalQuickCaptureModal({
    docs: state.docs,
    onSendToObsidian: (md) => {
      appendQuickCaptureToVaultLazy(md, 'fleeting_note');
      recordResearchActivityPulse(2);
      setToast('Sent Quick-Capture note into Obsidian Vault (00 Inbox / Fleeting).');
    },
    onAddTodo: (taskText) => {
      const hh = loadHomeHubState();
      const linkedCitekeys = Array.from(taskText.matchAll(/@([a-zA-Z0-9_-]+)/g)).map(
        (m) => m[1]
      );
      hh.todos.unshift({
        id: `td-${Date.now()}`,
        text: taskText,
        done: false,
        priority: 'medium',
        milestone: 'Quick Capture',
        dueDate: '',
        linkedCitekeys,
        createdAt: localYmd(),
      });
      saveHomeHubState(hh);
      appendQuickCaptureToVaultLazy(taskText, 'kanban_task');
      recordResearchActivityPulse(1);
      if (state.tab === 'start') shell.renderWorkspace();
    },
    onToast: setToast,
  });
}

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
        url: item.doi ? `https://doi.org/${item.doi}` : '',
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

export async function importParsedBibRecordsToLibrary(
  items: {
    title: string;
    authors: string[];
    year: number | null;
    venue: string;
    doi: string;
    abstract_text: string;
  }[]
) {
  let added = 0;
  let failed = 0;
  let incomplete = 0;
  for (const rec of items) {
    const yr = rec.year ?? null;
    const authorsDisplay = rec.authors.join(', ');
    const firstSurname =
      (rec.authors[0] ?? 'anon')
        .trim()
        .split(/[,\s]+/)[0]
        ?.toLowerCase()
        .replace(/[^a-z0-9]/g, '') || 'anon';
    const citekey = `${firstSurname}${yr ?? 'nd'}${rec.title.slice(0, 6).toLowerCase().replace(/[^a-z]/g, '')}`;
    if (!rec.doi || yr == null || !rec.venue) incomplete += 1;
    const ok = await importCrossrefJournalWork(
      {
        doi: rec.doi || '',
        title: rec.title,
        authors: rec.authors,
        authors_display: authorsDisplay,
        venue: rec.venue || '',
        issns: [],
        published_date: yr ? `${yr}` : '',
        year: yr,
        work_type: 'journal-article',
        cited_by_count: 0,
        abstract_text: rec.abstract_text,
        url: rec.doi ? `https://doi.org/${rec.doi}` : '',
        citekey,
        bibtex: '',
      },
      { quiet: true }
    );
    if (ok) added += 1;
    else failed += 1;
  }
  recordResearchActivityPulse(added);
  const recWord = (n: number) => `${n} reference${n === 1 ? '' : 's'}`;
  setToast(
    `Imported ${recWord(added)}` +
      (failed ? `; ${recWord(failed)} could not be saved` : '') +
      (incomplete ? `; ${recWord(incomplete)} lack a DOI, year or venue (left blank, not guessed)` : '') +
      '.'
  );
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

export function exportBundleLibraryNow() {
  const activeLib = state.libraries.find((l) => l.id === state.activeLibraryId);
  const payload = {
    format: 'qiqqa-bundle-v6',
    exportedAt: new Date().toISOString(),
    library: activeLib ?? { id: state.activeLibraryId, title: 'Bundle Library', description: '' },
    docs: state.docs.map((d) => ({ ...d, localPdfBytes: undefined })),
    docExtras: state.docExtras,
    brainstorm: { nodes: state.canvasNodes, edges: state.canvasEdges },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(activeLib?.title || 'qiqqa-library').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.qiqqa-bundle.json`;
  a.click();
  URL.revokeObjectURL(url);
  setToast(`Built & downloaded Bundle Library (${state.docs.length} documents)`);
}

export function openIntranetSyncAndBundleDialog() {
  openIntranetLibraryDialog(
    state.libraries,
    state.activeLibraryId,
    (title, desc, syncPath, existingLibId) => void (async () => {
      const cfgs = loadIntranetConfigs();
      let targetId = existingLibId ?? `intranet-${Date.now()}`;
      if (!existingLibId && isTauriRuntime()) {
        // Create the library in the desktop vault first so folder scans have a real library.
        try {
          const created = await invokeDesktopOrThrow<LibraryRecord>('create_library', {
            title,
            description: desc || `Imports PDFs from the shared folder ${syncPath}`,
          });
          targetId = created.id;
        } catch (err) {
          setToast(`Could not create library "${title}": ${String(err)}`);
          return;
        }
      }
      if (!existingLibId) {
        state.libraries.push({
          id: targetId,
          title,
          description: desc || `Imports PDFs from the shared folder ${syncPath}`,
          watch_folders: syncPath ? [{ path: syncPath, auto_tags: ['intranet-sync'], recursive: true }] : [],
          created_at_ms: Date.now(),
        });
        state.activeLibraryId = targetId;
      } else {
        const lib = state.libraries.find((l) => l.id === existingLibId);
        if (lib) {
          lib.title = title;
          lib.description = desc || `Intranet Sync-Point: ${syncPath}`;
          if (syncPath && !lib.watch_folders.some((wf) => wf.path === syncPath)) {
            lib.watch_folders.push({ path: syncPath, auto_tags: ['intranet-sync'], recursive: true });
          }
        }
      }
      const prev = cfgs[targetId];
      cfgs[targetId] = {
        libraryId: targetId,
        libraryType: 'intranet',
        syncPointPath: syncPath,
        lastSyncedAt: prev?.lastSyncedAt ?? '',
      };
      saveIntranetConfigs(cfgs);
      shell.renderApp();
      if (!syncPath) {
        setToast(`Saved library "${title}". Add a sync-point folder to sync it.`);
        return;
      }
      if (!isTauriRuntime()) {
        setToast(`Saved library "${title}". Not synced: folder sync runs in the desktop app only.`);
        return;
      }
      {
        try {
          await invokeDesktopOrThrow('add_watch_folder', { libraryId: targetId, path: syncPath, autoTags: ['intranet-sync'], recursive: true });
          const added = await invokeDesktopOrThrow<number>('scan_all_watch_folders', { libraryId: targetId });
          if (added > 0) await shell.hydrateFromNativeDesktop(true);
          const after = loadIntranetConfigs();
          if (after[targetId]) after[targetId].lastSyncedAt = new Date().toLocaleString();
          saveIntranetConfigs(after);
          setToast(`Scanned ${syncPath} for "${title}": ${added} new document(s)`);
        } catch (err) {
          setToast(`Sync with ${syncPath} failed: ${String(err)}`);
        }
        shell.renderApp();
      }
    })(),
    exportBundleLibraryNow,
    async (file) => {
      try {
        const txt = await file.text();
        const parsed = JSON.parse(txt) as {
          library?: { title?: string };
          docs?: DocRecord[];
          docExtras?: Record<string, DocExtraUserMeta>;
        };
        const newLibId = `bundle-${Date.now()}`;
        const bTitle = `[Bundle] ${parsed.library?.title || file.name.replace(/\.[^.]+$/, '')}`;
        state.libraries.push({
          id: newLibId,
          title: bTitle,
          description: 'Mounted Read-Only Qiqqa Bundle Archive',
          watch_folders: [],
          created_at_ms: Date.now(),
        });
        if (Array.isArray(parsed.docs)) {
          for (const d of parsed.docs) {
            if (!state.docs.some((x) => x.id === d.id)) state.docs.push(d);
          }
        }
        if (parsed.docExtras) {
          Object.assign(state.docExtras, parsed.docExtras);
          saveDocExtrasToStorage();
        }
        setToast(`Mounted Bundle Library "${bTitle}" (${parsed.docs?.length ?? 0} references)`);
        shell.renderApp();
      } catch {
        setToast('Could not parse .qiqqa-bundle archive');
      }
    }
  );
}

/** Re-mounts library references carried by a restored unified backup (see studio_vault.ts). */
export function mountPendingUnifiedBackupLibrary() {
  const payload = consumePendingLibraryMount() as
    | { library?: { title?: string }; docs?: DocRecord[]; docExtras?: Record<string, DocExtraUserMeta> }
    | undefined;
  if (!payload || !Array.isArray(payload.docs)) return;
  let added = 0;
  for (const d of payload.docs) {
    if (!state.docs.some((x) => x.id === d.id)) {
      state.docs.push(d);
      added++;
    }
  }
  if (payload.docExtras) {
    for (const [k, v] of Object.entries(payload.docExtras)) {
      if (!state.docExtras[k]) state.docExtras[k] = v;
    }
    saveDocExtrasToStorage();
  }
  setToast(`Restored unified backup · re-mounted ${added} library reference(s)`);
}

export function saveDocExtrasToStorage() {
  saveLocalJson('folio_qiqqa_doc_extra_v5', state.docExtras, 'the extra document details');
  observeResearchGraph();
}

export async function persistDocMutation(doc: DocRecord, addTags: string[] = []) {
  saveDocExtrasToStorage();
  if (!isTauriRuntime() || !state.usingNativeVaultDocs) return;
  const metaSaved = await desktopStep('update_document_meta', {
    docId: doc.id,
    readingStage: doc.reading_stage,
    rating: doc.rating,
    isFavourite: doc.is_favourite,
    addTags,
  }, 'save the change to the library database', setToast);
  if (!metaSaved.ok) return;
  await desktopStep('update_document_bibliographic_fields', {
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
  if (kind === 'srs') void refreshSrsIntervalPreview();
  if (kind === 'publish' || kind === 'incite') void refreshRustCslBibliography();
  if (kind === 'notes') void refreshNoteBacklinks();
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
      await shell.hydrateFromNativeDesktop(true);
      state.selectedDocId = nativeDoc.id;
    } catch (err) {
      setToast(`Could not add "${work.title.slice(0, 42)}": ${String(err)}`);
      shell.renderApp();
      return false;
    }
  } else {
    const id = `doc-jwatch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    state.docs.unshift({
      id,
      doc_kind: 'vanilla',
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
    });
    state.selectedDocId = id;
  }
  if (!opts.quiet) {
    const missing = [!doi ? 'DOI' : '', yearNum == null ? 'year' : '', !venue ? 'venue' : '']
      .filter(Boolean)
      .join(', ');
    setToast(
      `Added "${work.title.slice(0, 42)}" (@${work.citekey}) to the library` +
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
