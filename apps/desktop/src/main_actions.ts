import { beginExpedition, expeditionPayload } from './qiqqa_expedition_core';
// Library and document actions behind the shell's buttons and menus: create/import/export, DOI enrichment, annotation reports, flashcards, read-aloud and expeditions.
import { fullTextResultFor } from './fulltext_search';
import { openReferenceLookup } from './main_metadata_lookup';
import { changeBrowserDirectory, catalogLibraries } from './browser_catalog';
import { openBrowserCatalog } from './browser_library';
import { isDoi, normalizeDoi } from './metadata_resolve_core';
import { changeWorkbook, getSelectedDoc, saveWordDocToStorage, setToast, state } from './app_state';
import {
  base64ToBytes,
  describeReferencesJump,
  desktopStep,
  findReferencesPage,
  invokeDesktopOrThrow,
  invokeDesktopReporting,
  isTauriRuntime,
  pickNativeFiles,
  pickNativeFolder,
  pickNativeSavePath,
  triggerBrowserDownload,
} from './bridge';
import type {
  DocRecord,
  DuplicateClusterDto,
  ExpeditionDto,
  LibraryRecord,
  NativeDocumentDto,
  SpreadsheetCellDto,
  SrsCardItem,
  SynthesizedAudioResult,
} from './bridge';
import { copyText } from './copy_text';
import { localYmd } from './date_local';
import { shell } from './app_shell';
import { persistCanvasToVault } from './main_notes_views';
import { newId } from './new_id';
import { withSuite } from './suite_loader';
import { insertTextIntoWordModelAtCursor, keepWordCursor, WORD_POSITION_ERROR } from './office_panes';
import { pinWordReferences, wordSourceIndex } from './word_citation_plan';
import { WRITER_KEY } from './writing_citations';
import { refreshWordLabels } from './office_word_pane';
import type { DockLocation } from './qiqqa_dock_layout';
import { createDefaultSnifferState, openAnnotationReportOptionsModal, queryCrossrefCandidates } from './qiqqa_incite_sniffer_config';
import type { ScholarlySniffCandidate } from './qiqqa_incite_sniffer_config';
import { exportDocs } from './csl_items_core';
import { describeDesktopError } from './desktop_step';
import { describeImport, importBibliographyFiles, importParsedRecords } from './library_import';
import { openIdentifierLookupDialog } from './identifier_lookup_ui';
import { findBrowserDuplicateClusters } from './main_library_actions';
import { readAnnotationReportSource } from './main_doc_detail';
import { doiUrl } from './doi_url';

let ttsTimer: number | null = null;
let ttsAudioEl: HTMLAudioElement | null = null;
// ============================================================================
// Reusable Rust-Backed Classic Qiqqa & Studio Actions
// ============================================================================

export async function handleCreateLibrary(defaultDesc = 'Local Portable Qiqqa Vault') {
  const name = window.prompt('New Library Name:', 'PhD Systematic Review');
  if (!name || !name.trim()) return;
  if (isTauriRuntime()) {
    const created = await invokeDesktopReporting<LibraryRecord>('create_library', {
      title: name.trim(),
      description: defaultDesc,
    }, setToast);
    if (created) {
      const switched = await shell.hydrateFromNativeDesktop(false, created.id);
      if (switched && state.activeLibraryId === created.id) {
        shell.openToolMdiTab('library');
        setToast(`Created & switched to library "${created.title}"`);
      } else {
        if (!state.libraries.some((library) => library.id === created.id)) state.libraries.push(created);
        setToast(`Created library "${created.title}". Select it in Home to open it.`);
        shell.renderApp();
      }
    }
  } else {
    const lib: LibraryRecord = {
      id: newId('lib'),
      title: name.trim(),
      description: defaultDesc,
      watch_folders: [],
      created_at_ms: Date.now(),
    };
    if (!changeBrowserDirectory((dir) => {
      dir.libraries.push(lib);
      return true;
    })) return;
    state.libraries = catalogLibraries();
    await openBrowserCatalog(lib.id);
  }
}

export async function handleAddFiles() {
  if (isTauriRuntime()) {
    const paths = await pickNativeFiles({
      title: 'Add PDF & EPUB Documents',
      multiple: true,
      extensions: ['pdf', 'epub'],
    });
    if (!paths || paths.length === 0) return;
    setToast(`Adding ${paths.length} document${paths.length === 1 ? '' : 's'}…`);
    const res = await desktopStep<{ doc_id: string }[]>(
      'ingest_local_files',
      { libraryId: state.activeLibraryId, paths, tags: ['imported'] },
      'add the files',
      setToast
    );
    if (!res.ok) return;
    await shell.hydrateFromNativeDesktop(true);
    const n = res.value.length;
    setToast(
      n === paths.length
        ? `Added ${n} document${n === 1 ? '' : 's'} to the library.`
        : `Added ${n} of ${paths.length} documents; the others were already in the library or could not be read.`
    );
    if (n > 0) shell.openDocInReader(res.value[n - 1].doc_id);
  } else {
    (document.getElementById('hidden-file-picker') as HTMLInputElement | null)?.click();
  }
}

export async function handleCreateVanilla() {
  const title = window.prompt('Title of the reference (book, report, web page…):', '');
  if (!title || !title.trim()) return;
  const authors = (window.prompt('Authors, separated by semicolons (leave blank if unknown):', '') || '').trim();
  const yearStr = (window.prompt('Publication year (leave blank if unknown):', '') || '').trim();
  const yearParsed = Number(yearStr);
  const year = /^\d{3,4}$/.test(yearStr) && yearParsed > 0 ? yearParsed : null;
  const surname =
    (authors.split(/[;,]/)[0] ?? '').trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, '') ||
    title.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12);
  const citekey = `${surname}${year ?? 'nd'}`;
  const bibAuthors = authors ? `, author={${authors.replace(/;\s*/g, ' and ')}}` : '';
  await shell.importCrossrefJournalWork({
    doi: '',
    title: title.trim(),
    authors: authors.split(';').map((x) => x.trim()).filter(Boolean),
    authors_display: authors.split(';').map((author) => author.trim()).filter(Boolean).join('; '),
    venue: '',
    issns: [],
    published_date: year ? String(year) : '',
    year,
    work_type: 'book',
    cited_by_count: 0,
    abstract_text: '',
    url: '',
    citekey,
    bibtex: `@misc{${citekey}, title={${title.trim()}}${bibAuthors}${year ? `, year={${year}}` : ''}}`,
  });
}

export async function attachPdfOrEpubToVanilla(doc: DocRecord, stillCurrent?: () => boolean) {
  if (!isTauriRuntime()) {
    setToast('In-place Vanilla Reference PDF/EPUB attachment runs natively in Tauri Desktop');
    return;
  }
  const files = await pickNativeFiles({
    title: 'Attach PDF or EPUB to Reference',
    multiple: false,
    extensions: ['pdf', 'epub'],
  });
  if (!files || files.length === 0) return;
  if (stillCurrent && !stillCurrent()) {
    setToast('The selected reference changed. Select it again before attaching a file.');
    return;
  }
  const upgraded = await desktopStep<NativeDocumentDto>(
    'attach_file_to_vanilla',
    { docId: doc.id, filePath: files[0] },
    'attach the file',
    setToast
  );
  if (!upgraded.ok) return;
  await shell.hydrateFromNativeDesktop(true);
  setToast(`Attached the ${upgraded.value.doc_kind === 'pdf' ? 'PDF' : 'EPUB'} to this reference.`);
}

export async function handleImportBibRis() {
  if (!isTauriRuntime()) {
    // The browser picker accepts PDFs, EPUBs and bibliography files alike.
    (document.getElementById('hidden-file-picker') as HTMLInputElement | null)?.click();
    return;
  }
  const files = await pickNativeFiles({
    title: 'Import BibTeX, RIS, CSL-JSON, PubMed (.nbib) or EndNote XML',
    multiple: true,
    extensions: ['bib', 'bibtex', 'ris', 'json', 'nbib', 'medline', 'xml', 'txt'],
  });
  if (!files || files.length === 0) return;
  // Every format takes the same path as a dropped file: parsed here, checked against the library
  // for duplicates, then saved to the vault with its BibTeX (volume, pages, ISBN… included).
  await importBibliographyFiles(
    files.map((p) => ({
      name: p.split(/[\\/]/).pop() ?? p,
      text: async () => {
        const r = await desktopStep<string>('read_text_file', { inputPath: p }, 'read the file', () => {});
        if (!r.ok) throw new Error(r.error);
        return r.value;
      },
    }))
  );
}

export async function handleExportBibOrRis(format: 'bib' | 'ris') {
  if (isTauriRuntime()) {
    const outPath = await pickNativeSavePath({
      title: `Export Library as ${format.toUpperCase()}`,
      defaultPath: `qiqqa-library.${format}`,
      extensions: [format],
    });
    if (!outPath) return;
    const bytes = await desktopStep<number>(
      'export_library_bibliography_file',
      { libraryId: state.activeLibraryId, format, outputPath: outPath },
      `export the ${format.toUpperCase()} file`,
      setToast
    );
    if (!bytes.ok) return;
    setToast(`Exported ${format.toUpperCase()} (${bytes.value} bytes) to ${outPath}`);
  } else {
    try {
      const items = state.docs.map((doc) => ({ doc, extra: shell.getDocExtra(doc) }));
      const text = exportDocs(items, format === 'bib' ? 'bibtex' : 'ris');
      triggerBrowserDownload(`qiqqa-library.${format}`, new TextEncoder().encode(text), 'text/plain');
      setToast(`Exported ${format.toUpperCase()} for ${items.length} documents`);
    } catch (error) {
      setToast(`Could not export the ${format.toUpperCase()} file: ${describeDesktopError(error)}`);
    }
  }
}

/** Opens the identifier lookup dialog (DOI / ISBN / PubMed ID / arXiv ID, field-by-field merge). */
export function openIdentifierLookupNow(targetDoc?: DocRecord | null, initial?: string) {
  openIdentifierLookupDialog({
    doc: targetDoc ?? null,
    initial,
    getExtra: shell.getDocExtra,
    onApplied: (doc, changed) => {
      void shell.persistDocMutation(doc);
      setToast(changed.length ? `Updated ${changed.join(', ')} of "${doc.title.slice(0, 40)}".` : 'No fields changed.');
      shell.renderApp();
    },
    onCreate: async (rec) => {
      const res = await importParsedRecords([rec]);
      setToast(res.skipped ? `"${rec.title.slice(0, 40)}" is already in the library.` : describeImport(res, 'the identifier lookup'));
      if (res.lastId) state.selectedDocId = res.lastId;
      shell.renderApp();
    },
    onToast: setToast,
  });
}

export async function handleEnrichDoi(targetDoc?: DocRecord, overrideIdent?: string) {
  if (targetDoc) {
    // A record: look it up in Crossref and OpenAlex (its DOI, a DOI in its PDF, or its title)
    // and let the user review every change.
    openReferenceLookup(targetDoc, overrideIdent);
    return;
  }
  if (!overrideIdent) {
    // No record: the identifier dialog (DOI, ISBN, PubMed ID or arXiv ID) adds what it finds.
    openIdentifierLookupNow(null);
    return;
  }
  const ident = overrideIdent;
  if (!ident.trim()) return;
  setToast(`Resolving ${ident.trim()} via Crossref / OpenAlex / S2 / arXiv...`);
  if (isTauriRuntime()) {
    try {
      const enriched = await invokeDesktopOrThrow<NativeDocumentDto>(
        'enrich_document_by_identifier',
        {
          libraryId: state.activeLibraryId,
          docId: null,
          identifier: ident.trim(),
        }
      );
      await shell.hydrateFromNativeDesktop(true);
      state.selectedDocId = enriched.id;
      setToast(`Enriched "${enriched.title}" (@${enriched.citekey ?? 'ref'})`);
      shell.renderApp();
    } catch (err) {
      setToast(`Identifier lookup failed: ${String(err)}`);
    }
  } else {
    // Only an exact DOI identifies one work; a title search needs the user to choose.
    const doi = normalizeDoi(ident);
    if (!isDoi(doi)) {
      setToast('Enter a DOI here, or search by title in Open Discovery and add the work you mean.');
      return;
    }
    const cands = await queryCrossrefCandidates(doi);
    const exact = cands.find((c) => c.doi && normalizeDoi(c.doi) === doi);
    if (exact) await importSniffCandidateToLibrary(exact);
    else setToast(`Crossref has no record for DOI ${doi} (or could not be reached).`);
  }
}

export async function importSniffCandidateToLibrary(cand: ScholarlySniffCandidate) {
  await shell.importCrossrefJournalWork({
    doi: cand.doi || '',
    title: cand.title,
    authors: cand.authors.split(',').map((x) => x.trim()).filter(Boolean),
    authors_display: cand.authors,
    venue: cand.venue || '',
    issns: [],
    published_date: cand.year ? String(cand.year) : '',
    year: cand.year ?? null,
    work_type: 'journal-article',
    cited_by_count: 0,
    abstract_text: '',
    url: doiUrl(cand.doi),
    citekey: cand.citekey,
    bibtex: cand.bibtex || '',
  });
}

export async function handleImportQiqqa() {
  if (!isTauriRuntime()) {
    setToast('Classic Qiqqa folder importer runs natively inside Tauri Desktop');
    return;
  }
  const dir = await pickNativeFolder('Select Classic Qiqqa Library Directory');
  if (!dir) return;
  const rep = await desktopStep<{ documents_imported: number; annotations_imported: number }>(
    'import_classic_qiqqa',
    { qiqqaDir: dir, libraryId: state.activeLibraryId },
    'import the Classic Qiqqa library',
    setToast
  );
  if (!rep.ok) return;
  await shell.hydrateFromNativeDesktop(true);
  shell.openToolMdiTab('library');
  setToast(
    `Imported ${rep.value.documents_imported} Classic Qiqqa documents and ${rep.value.annotations_imported} annotations.`
  );
}

export { handleImportZotero } from './main_zotero_import';

export async function handleRunDuplicateAudit() {
  if (isTauriRuntime()) {
    const libraryId = state.activeLibraryId;
    const clusters = await desktopStep<DuplicateClusterDto[]>(
      'find_duplicate_clusters',
      { libraryId },
      'run the duplicate check',
      setToast
    );
    if (!clusters.ok || state.activeLibraryId !== libraryId) return;
    state.duplicateClusters = clusters.value;
  } else {
    state.duplicateClusters = findBrowserDuplicateClusters();
  }
  setToast(`Duplicate audit finished: ${state.duplicateClusters.length} potential pair(s)`);
}

export async function handleGenerateAnnotationReport(selected: DocRecord[] = state.docs) {
  const docs = [...selected];
  const source = await readAnnotationReportSource(docs);
  if (!source) return;
  openAnnotationReportOptionsModal(docs, (filtered, cfg) => {
    if (source.expired()) return setToast('The library or file changed. Open a new report.');
    state.annReportDocs = filtered;
    state.annReportCfg = cfg;
    shell.openToolMdiTab('annreport', 'Annotation Report', 'report');
  }, shell.getDocExtra, source);
}

/** Save a frozen selection. Canceling never copies data or changes a working document. */
export async function saveAnnotationFile(content: string, format: 'md' | 'json', expired: () => boolean) {
  if (expired()) return setToast('The selection changed. Reopen the export to save it.');
  const name = format === 'md' ? 'annotation-report.md' : 'annotations.json';
  try {
    if (isTauriRuntime()) {
      const outputPath = await pickNativeSavePath({
        title: format === 'md' ? 'Save Markdown Annotation Report' : 'Save Annotations as JSON',
        defaultPath: name, extensions: [format],
      });
      if (!outputPath) return;
      if (expired()) return setToast('The selection changed. Reopen the export to save it.');
      const saved = await desktopStep<number>('write_text_file', { outputPath, content }, 'save the annotations', setToast);
      if (saved.ok) setToast(`Saved ${outputPath}`);
      return;
    }
    const mime = format === 'md' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';
    triggerBrowserDownload(name, new TextEncoder().encode(content), mime);
    setToast(`Prepared ${name} for download.`);
  } catch (error) {
    setToast(`Could not save ${name}. ${describeDesktopError(error)}`);
  }
}

export async function exportAnnotationsJson(selected: DocRecord[]) {
  const docs = [...selected];
  const source = await readAnnotationReportSource(docs);
  if (!source || source.expired()) return;
  const rows = docs.map((doc) => {
    const extra = shell.getDocExtra(doc);
    return {
      id: doc.id, title: doc.title, citekey: doc.citekey, tags: doc.tags,
      comments: extra.comments, highlights: source.highlights.get(doc), boxes: extra.boxAnnotations,
      ink: extra.inkStrokes ?? {}, notes: source.native || extra.highlights?.length ? [] : state.marginNotes[doc.id] ?? [],
    };
  });
  await saveAnnotationFile(JSON.stringify({ version: 1, documents: rows }, null, 2), 'json', source.expired);
}

export async function handleOpenDocRefsSplit(docId: string) {
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return;
  const lookup = await findReferencesPage(doc.id, doc.page_or_spine_cnt || 1);
  shell.openDocInReader(doc.id, state.pdfPageByDoc[doc.id] || 1, 'top-left');
  shell.cloneDocTab(doc.id, 'top-right', lookup.page);
  setToast(`Split Same Paper in DualTabbedLayout · ${describeReferencesJump(lookup, 'Right pane')}`);
}

export { saveHighlightAndNote } from './main_reader_annotations';

export async function createFlashcardFromExcerpt(doc: DocRecord, front: string, back: string) {
  const card: SrsCardItem = {
    id: newId('srs'),
    deck_id: 'Default',
    source_anchor_id: null,
    card_kind: front.includes('{{c') ? 'cloze' : 'basic',
    source_label: `@${doc.citekey}`,
    front,
    back,
    stability: 0,
    difficulty: 5.0,
    reps: 0,
    lapses: 0,
    state: 0,
    due_at_ms: Date.now(),
  };
  try {
    await withSuite('knowledge', (k) => k.addCardsToStudio([card], [doc.citekey]));
  } catch (err) {
    setToast(`Could not save the flashcard: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  state.srsCards = [card, ...state.srsCards];
  setToast(`Created a flashcard from @${doc.citekey} in the Default deck.`);
}

export async function toggleKokoroReadAloud(doc: DocRecord, fullTextOverride?: string) {
  if (state.ttsPlaying) {
    stopTimers();
    setToast('Stopped Read Out Loud playback');
    if (state.tab !== 'reader') shell.renderWorkspace();
    return;
  }
  state.ttsPlaying = true;
  const speakText = (fullTextOverride && fullTextOverride.trim()) || doc.abstract_text || doc.title;
  const synth = await invokeDesktopReporting<SynthesizedAudioResult>('synthesize_read_aloud_audio', {
    text: speakText,
    voiceId: 'af_heart',
    speed: 1.0,
  }, setToast);
  if (synth?.wav_base64) {
    const wavBytes = base64ToBytes(synth.wav_base64);
    const copy = new Uint8Array(wavBytes.length);
    copy.set(wavBytes);
    const url = URL.createObjectURL(new Blob([copy.buffer], { type: 'audio/wav' }));
    ttsAudioEl = new Audio(url);
    ttsAudioEl.onended = () => {
      URL.revokeObjectURL(url);
      stopTimers();
      if (state.tab !== 'reader') shell.renderWorkspace();
    };
    const cues = synth.word_cues.length;
    ttsAudioEl.play().then(
      () => setToast(`Reading out loud via local Kokoro TTS (${cues} word cues)`),
      (err: unknown) => {
        URL.revokeObjectURL(url);
        stopTimers();
        setToast(`Could not play the read-aloud audio: ${err instanceof Error ? err.message : String(err)}`);
      }
    );
  } else if ('speechSynthesis' in window) {
    const utt = new SpeechSynthesisUtterance(speakText);
    utt.onend = () => {
      stopTimers();
      if (state.tab !== 'reader') shell.renderWorkspace();
    };
    window.speechSynthesis.speak(utt);
    setToast('Reading out loud via offline OS speech synthesis');
  }
}

type SnifferTarget = {
  libraryId: string;
  doc: DocRecord;
  initialQuery?: string;
  fromCatalog?: boolean;
};

function currentCatalogPaperId(): string | null {
  const { treeSelection: tree, classicCurrent: classic } = state.libFilters;
  if (tree) {
    return tree.libraryId === state.activeLibraryId && tree.ids.length === 1 && tree.ids[0] === tree.current
      ? tree.current : null;
  }
  return classic?.libraryId === state.activeLibraryId ? classic.id : null;
}

/** Explicit actions own a particular paper, even when another dock has focus.
 * Shortcuts have no such target and must use the active view's current paper. */
export function openSnifferForDoc(request?: SnifferTarget) {
  const libraryId = state.activeLibraryId;
  const fromCatalog = request ? request.fromCatalog : state.tab === 'library';
  const selected = fromCatalog ? currentCatalogPaperId() : null;
  if (fromCatalog && (!selected || (request && request.doc.id !== selected))) {
    return setToast('Select one paper in this view to use BibTeX Sniffer.');
  }
  const id = request?.doc.id ?? selected;
  let target: DocRecord | undefined;
  if (id !== null) {
    const loaded = state.docs.find((d) => d.id === id);
    target = loaded ?? (fromCatalog ? fullTextResultFor(state.searchQuery, libraryId)?.documents?.get(id) : undefined);
    if (!target || (request && (request.libraryId !== libraryId || request.doc !== target))) {
      return setToast('That paper changed or is no longer available. Select it again in the active library.');
    }
    if (!loaded) state.docs.push(target);
  } else if (state.tab === 'reader') {
    const dock = state.dockLayout;
    const reader = dock.tabs.find((t) => t.id === dock.activeTabByGroup[dock.focusedGroup] && t.kind === 'reader');
    target = state.docs.find((d) => d.id === (reader?.docId ?? state.selectedDocId));
    if (!target) return setToast('This document is unavailable in the current library.');
  } else {
    target = getSelectedDoc();
  }
  if (target) {
    // A late response from a previous tab or query cannot populate this session.
    const previous = state.snifferState;
    const session = previous.libraryId !== undefined && previous.libraryId !== libraryId
      ? createDefaultSnifferState(target.id) : previous;
    state.snifferState = {
      ...session, libraryId, currentDocId: target.id, request: undefined, loading: false, candidates: [],
      libraryTargetId: target.id, pdfPage: 1,
      query: request?.initialQuery ?? `${target.title} ${target.authors_display.split(';')[0] ?? ''}`.trim(),
    };
  }
  shell.openToolMdiTab('sniffer', 'BibTeX Sniffer', 'sniffer');
}

export async function insertCitationIntoManuscriptAndWord(
  formatted: string, citekeys: string[], keepLabel: boolean | import('./writing_ranges').WordCluster = false,
) {
  const index = wordSourceIndex(state.docs);
  const sources = citekeys.map((key) => WRITER_KEY.test(key) ? index.get(key.toLowerCase()) : null);
  if (!sources.length || sources.some((doc) => !doc)) {
    setToast('Choose papers with unique citation keys in this library before inserting.');
    return;
  }
  const inlineCitationText = `${formatted} ${citekeys.map((k) => `[@${k}]`).join(' ')}`;
  const copy = structuredClone(state.wordDoc);
  copy.numeric = state.cslStyle === 'ieee' || state.cslStyle === 'nature';
  keepWordCursor(state.wordDoc, copy);
  if (!insertTextIntoWordModelAtCursor(copy, inlineCitationText, citekeys, sources.map((doc) => doc!.id), keepLabel)) {
    setToast(WORD_POSITION_ERROR);
    return;
  }
  pinWordReferences(copy, index);
  refreshWordLabels(copy, state.docs, copy.numeric);
  if (!await saveWordDocToStorage(copy)) return;
  keepWordCursor(copy, state.wordDoc);
  // Do not update the manuscript or mark sources as cited until Word commits.
  state.manuscriptBody += ` ${citekeys.map((k) => `@${k}`).join(' ')}`;
  const today = localYmd();
  for (const doc of sources) if (doc) shell.getDocExtra(doc).dateLastCited = today;
  shell.saveDocExtrasToStorage();
  const copied = await copyText(formatted);
  setToast(
    copied.ok
      ? `Inserted ${formatted} into Word (.docx) & Typst manuscript (and copied to clipboard)`
      : `Inserted ${formatted} into Word (.docx) & Typst manuscript. It was not copied to the clipboard: ${copied.error}`
  );
  if (state.tab !== 'reader') {
    shell.renderWorkspace();
  } else {
    // Re-mount any visible split Word pane in-place so split PDF + Word stays 100% live without flashing PDF canvases!
    const locs: DockLocation[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    for (const loc of locs) {
      const actId = state.dockLayout.activeTabByGroup[loc];
      const actTab = state.dockLayout.tabs.find((t) => t.id === actId);
      if (actTab?.kind === 'word') {
        const paneEl = document.querySelector<HTMLElement>(`[data-dtl-content="${loc}"]`);
        if (paneEl) shell.renderWordTabView(paneEl);
      }
    }
  }
}

export async function sendMatrixToIronCalcTab(sheetTitle: string, matrix: string[][], fromClips = false) {
  const rows = Math.max(20, matrix.length + 4);
  const cols = Math.max(8, (matrix[0]?.length ?? 4) + 2);
  const cells: SpreadsheetCellDto[] = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix[r].length; c++) {
      const val = matrix[r][c] ?? '';
      // Clips and tables are evidence, not executable workbook expressions.
      // Only count an unambiguous numeric measure or a single page as a number.
      const numeric = val.length <= 15 && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(val) && String(Number(val)) === val;
      const literal = !numeric || (fromClips && c !== 2);
      cells.push({ row: r + 1, col: c + 1, input: val, display: val, literal });
    }
  }
  const cleanBase =
    sheetTitle
      .replace(/[:\\/?*[\]]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 24) || 'Matrix';
  const uniqueName = await changeWorkbook((workbook) => {
    let name = cleanBase;
    let suffix = 2;
    while (workbook.sheets.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      name = `${cleanBase.slice(0, 20)} (${suffix++})`;
    }
    workbook.sheets.unshift({ name, rows, cols, cells });
    return name;
  });
  if (uniqueName === null) {
    const kept = fromClips ? ' Your clips remain in the stack.' : '';
    return setToast(`Sheet not saved.${kept} Check storage and unsaved edits, then retry.`);
  }
  shell.openToolMdiTab('sheet', 'Excel (.xlsx)', 'sheet', 'top-right');
  setToast(`Opened "${uniqueName}" as a new sheet in the spreadsheet tab.`);
}

export function dropDocsIntoBrainstorm(docs: DocRecord[]) {
  docs.forEach((d, idx) => {
    const exists = state.canvasNodes.find((n) => n.text.includes(`@${d.citekey}`));
    if (!exists) {
      const id = `bs-doc-${d.id}-${Date.now()}-${idx}`;
      state.canvasNodes.push({
        id,
        type: 'text',
        x: 160 + (idx % 3) * 270,
        y: 150 + Math.floor(idx / 3) * 140,
        width: 245,
        height: 96,
        text: `${d.title.slice(0, 52)}\n${d.authors_display.slice(0, 36)} (${d.year ?? 'n.d.'})\n@${d.citekey}`,
        kindTag: d.doc_kind.toUpperCase(),
        color: '#1d4ed8',
      });
      state.canvasSelectedNodeId = id;
    } else {
      state.canvasSelectedNodeId = exists.id;
    }
  });
  void persistCanvasToVault();
}

/** Opening a tab never updates paper metadata. Only explicit refresh actions
 * ask the native engine to persist AutoTags. */
export async function refreshExpeditionFromRust(numThemes: number, mode: 'preview' | 'update') {
  const updateTags = mode === 'update';
  const owner = state.expeditionState;
  if (!isTauriRuntime()) {
    setToast('Expedition runs in the desktop app. No themes or tags changed.');
    return;
  }
  if (!updateTags && (owner.busy || state.liveExpedition)) return;
  if (owner.busy === 'update') {
    setToast('Expedition is already updating automatic tags. Wait for it to finish before refreshing.');
    return;
  }
  const libraryId = state.activeLibraryId;
  const current = beginExpedition(state);
  owner.busy = mode;
  owner.numThemes = numThemes;
  if (updateTags) setToast('Finding themes and updating automatic tags locally…');
  try {
    const exp = await desktopStep<ExpeditionDto>(
      'run_expedition_and_autotags',
      expeditionPayload(libraryId, numThemes, state.autoTagRules, updateTags),
      'run Expedition',
      message => { if (current()) setToast(message); }
    );
    if (!current() || !exp.ok) return;
    state.liveExpedition = exp.value;
    owner.collapsedTopics = {};
    owner.expandedMoreTopics = {};
    if (updateTags) {
      const refreshed = await shell.hydrateFromNativeDesktop(true, libraryId, true);
      if (!current()) return;
      const { themes, doc_order, tags_updated } = exp.value;
      setToast(`Expedition found ${themes.length} themes across ${doc_order.length} papers. ${tags_updated} automatic tag writes.${refreshed ? '' : ' Reload the library to see updated tags.'}`);
    }
    // A late preview must not replace an editor the user opened while it was running.
    if (updateTags || (state.tab === 'review' && state.reviewSubtab === 'expedition') ||
        document.querySelector('.exp-workspace')) shell.renderWorkspace();
  } finally {
    if (current()) owner.busy = undefined;
  }
}

export function stopTimers() {
  if (ttsTimer !== null) {
    window.clearInterval(ttsTimer);
    ttsTimer = null;
  }
  if (ttsAudioEl) {
    ttsAudioEl.pause();
    ttsAudioEl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  state.ttsPlaying = false;
}

export * from './main_desktop_actions';
