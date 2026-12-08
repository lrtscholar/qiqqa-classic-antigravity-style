// Library and document actions behind the shell's buttons and menus: create/import/export, DOI enrichment, annotation reports, read-aloud, pop-outs, watch folders, sync and connector checks.
import { getSelectedDoc, saveWordDocToStorage, saveWorkbookToStorage, setToast, state } from './app_state';
import {
  base64ToBytes,
  describeReferencesJump,
  desktopStep,
  findReferencesPage,
  hexToArgb,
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
  SynthesizedAudioResult,
  WatchFolderItem,
} from './bridge';
import { copyText, copyTextReporting } from './copy_text';
import { localYmd } from './date_local';
import { shell } from './app_shell';
import { persistCanvasToVault } from './main_notes_views';
import { insertTextIntoWordModelAtCursor } from './office_panes';
import type { DockLocation, DockTab } from './qiqqa_dock_layout';
import { queryCrossrefCandidates } from './qiqqa_incite_sniffer_config';
import type { ScholarlySniffCandidate } from './qiqqa_incite_sniffer_config';
import { formatDocBibtex } from './qiqqa_widgets';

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
      await shell.hydrateFromNativeDesktop(false, created.id);
      shell.openToolMdiTab('library');
      setToast(`Created & switched to library "${created.title}"`);
    }
  } else {
    const lib: LibraryRecord = {
      id: `lib-${Date.now()}`,
      title: name.trim(),
      description: defaultDesc,
      watch_folders: [],
      created_at_ms: Date.now(),
    };
    state.libraries.push(lib);
    state.activeLibraryId = lib.id;
    setToast(`Created library "${lib.title}"`);
    shell.openToolMdiTab('library');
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
    authors_display: authors.replace(/;\s*/g, ', '),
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

export async function attachPdfOrEpubToVanilla(doc: DocRecord) {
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
    setToast('Native BibTeX (.bib) & RIS (.ris) importer runs inside Tauri Desktop');
    return;
  }
  const files = await pickNativeFiles({
    title: 'Import BibTeX (.bib) or RIS (.ris)',
    multiple: false,
    extensions: ['bib', 'bibtex', 'ris'],
  });
  if (!files || files.length === 0) return;
  const imported = await desktopStep<NativeDocumentDto[]>(
    'import_bibliography_file',
    { libraryId: state.activeLibraryId, filePath: files[0] },
    'import the bibliography file',
    setToast
  );
  if (!imported.ok) return;
  await shell.hydrateFromNativeDesktop(true);
  const n = imported.value.length;
  setToast(`Imported ${n} reference${n === 1 ? '' : 's'}`);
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
    const text = state.docs
      .map((d) =>
        format === 'bib'
          ? formatDocBibtex(d, shell.getDocExtra(d))
          : `TY  - JOUR\nTI  - ${d.title}\nAU  - ${d.authors_display}\nPY  - ${d.year ?? ''}\nER  -`
      )
      .join('\n\n');
    triggerBrowserDownload(`qiqqa-library.${format}`, new TextEncoder().encode(text), 'text/plain');
    setToast(`Exported ${format.toUpperCase()} for ${state.docs.length} documents`);
  }
}

export async function handleEnrichDoi(targetDoc?: DocRecord, overrideIdent?: string) {
  const ident =
    overrideIdent ??
    window.prompt(
      'Enter DOI (e.g. 10.1145/3534678.3539081) or arXiv ID (e.g. 2504.10258) to resolve via Crossref / OpenAlex / Semantic Scholar / arXiv:',
      targetDoc?.doi ?? ''
    );
  if (!ident || !ident.trim()) return;
  setToast(`Resolving ${ident.trim()} via Crossref / OpenAlex / S2 / arXiv...`);
  if (isTauriRuntime()) {
    try {
      const enriched = await invokeDesktopOrThrow<NativeDocumentDto>(
        'enrich_document_by_identifier',
        {
          libraryId: state.activeLibraryId,
          docId: state.usingNativeVaultDocs && targetDoc ? targetDoc.id : null,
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
    const cands = await queryCrossrefCandidates(ident.trim());
    if (cands[0] && targetDoc) {
      targetDoc.title = cands[0].title;
      targetDoc.authors_display = cands[0].authors;
      targetDoc.year = cands[0].year;
      targetDoc.venue = cands[0].venue;
      targetDoc.doi = cands[0].doi;
      targetDoc.citekey = cands[0].citekey;
      setToast(`Matched "${cands[0].title}" via Crossref`);
      shell.renderWorkspace();
    } else if (cands[0]) {
      await importSniffCandidateToLibrary(cands[0]);
    }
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
    url: cand.doi ? `https://doi.org/${cand.doi}` : '',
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

export async function handleImportZotero() {
  if (!isTauriRuntime()) {
    setToast('Zotero directory importer runs natively inside Tauri Desktop');
    return;
  }
  const dir = await pickNativeFolder('Select Zotero Data Directory (zotero.sqlite + storage/)');
  if (!dir) return;
  const rep = await desktopStep<{ items_imported: number }>(
    'import_zotero_local',
    { zoteroDir: dir, libraryId: state.activeLibraryId },
    'import the Zotero library',
    setToast
  );
  if (!rep.ok) return;
  await shell.hydrateFromNativeDesktop(true);
  shell.openToolMdiTab('library');
  setToast(`Imported ${rep.value.items_imported} Zotero reference${rep.value.items_imported === 1 ? '' : 's'}.`);
}

export async function handleRunDuplicateAudit() {
  if (isTauriRuntime()) {
    const clusters = await desktopStep<DuplicateClusterDto[]>(
      'find_duplicate_clusters',
      { libraryId: state.activeLibraryId },
      'run the duplicate check',
      setToast
    );
    if (!clusters.ok) return;
    state.duplicateClusters = clusters.value;
  } else {
    state.duplicateClusters = [];
  }
  setToast(`Duplicate audit finished: ${state.duplicateClusters.length} potential pair(s)`);
}

export async function handleGenerateAnnotationReport() {
  if (isTauriRuntime()) {
    const rep = await invokeDesktopReporting<[number, string]>('generate_annotation_report_md', {
      libraryId: state.activeLibraryId,
      title: `${state.libraries.find((l) => l.id === state.activeLibraryId)?.title ?? 'Research Library'} — Annotation Report`,
    }, setToast);
    if (rep) {
      const outPath = await pickNativeSavePath({
        title: 'Save Markdown Annotation Report',
        defaultPath: 'annotation-report.md',
        extensions: ['md'],
      });
      if (outPath) {
        const wrote = await desktopStep<number>(
          'write_text_file',
          { outputPath: outPath, content: rep[1] },
          'save the file',
          setToast
        );
        if (!wrote.ok) return;
        setToast(`Saved Annotation Report (${rep[0]} entries) -> ${outPath}`);
      } else {
        await copyTextReporting(rep[1], `Copied Annotation Report (${rep[0]} entries) to clipboard`, setToast);
      }
      return;
    }
  }
  const report = state.docs
    .map(
      (d) =>
        `## ${d.title} (@${d.citekey})\n- Stage: ${d.reading_stage} | Rating: ${d.rating}/5\n- Key Excerpt: ${d.abstract_text}`
    )
    .join('\n\n');
  await copyTextReporting(report, `Copied Markdown Annotation Report across ${state.docs.length} documents`, setToast);
}

export async function handleOpenDocRefsSplit(docId: string) {
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return;
  const lookup = await findReferencesPage(doc.id, doc.page_or_spine_cnt || 1);
  shell.openDocInReader(doc.id, state.pdfPageByDoc[doc.id] || 1, 'top-left');
  shell.cloneDocTab(doc.id, 'top-right', lookup.page);
  setToast(`Split Same Paper in DualTabbedLayout · ${describeReferencesJump(lookup, 'Right pane')}`);
}

export function saveHighlightAndNote(doc: DocRecord, quote: string, colorHex: string, loc: string) {
  if (!state.marginNotes[doc.id]) state.marginNotes[doc.id] = [];
  state.marginNotes[doc.id].push(`[${loc}] "${quote.slice(0, 160)}"`);
  shell.saveDocExtrasToStorage();
  const pageNum = Number(loc.replace(/[^0-9]/g, '')) || 1;
  if (isTauriRuntime() && state.usingNativeVaultDocs) {
    void desktopStep(
      'add_document_annotation',
      {
        docId: doc.id,
        kind: 'highlight',
        page: pageNum,
        epubCfi: loc.startsWith('epubcfi') ? loc : null,
        quote,
        comment: '',
        colorArgb: hexToArgb(colorHex),
      },
      'save the highlight to the library database (it is kept in this window\'s notes)',
      setToast
    );
  }
  setToast(`Highlighted on @${doc.citekey} (${loc}).`);
  if (state.tab !== 'reader') {
    shell.renderWorkspace();
  }
}

export async function createFlashcardFromExcerpt(doc: DocRecord, front: string, back: string) {
  let savedId = `card-${Date.now()}`;
  if (isTauriRuntime()) {
    const saved = await desktopStep<{ id: string }>(
      'create_flashcard_simple',
      { libraryId: state.activeLibraryId, sourceAnchorId: null, front, back, kind: 'basic' },
      'save the flashcard',
      setToast
    );
    if (!saved.ok) return;
    savedId = saved.value.id;
  }
  state.srsCards.unshift({
    id: savedId,
    card_kind: 'basic',
    source_label: `@${doc.citekey}`,
    front,
    back,
    stability: 0,
    difficulty: 5.0,
    reps: 0,
  });
  setToast(`Created a flashcard from @${doc.citekey}.`);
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
    void ttsAudioEl.play().catch(() => {});
    setToast(`Reading out loud via local Kokoro TTS (${synth.word_cues.length} word cues)`);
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

export function openSnifferForDoc(doc?: DocRecord, initialQuery?: string) {
  const target = doc ?? getSelectedDoc();
  if (target) {
    state.snifferState.currentDocId = target.id;
    state.snifferState.query =
      initialQuery ?? `${target.title} ${target.authors_display.split(';')[0] ?? ''}`.trim();
    state.snifferState.candidates = [];
  }
  shell.openToolMdiTab('sniffer', 'BibTeX Sniffer', 'sniffer');
}

export async function insertCitationIntoManuscriptAndWord(formatted: string, citekeys: string[]) {
  const today = localYmd();
  for (const ck of citekeys) {
    const d = state.docs.find((x) => x.citekey === ck);
    if (d) shell.getDocExtra(d).dateLastCited = today;
  }
  shell.saveDocExtrasToStorage();

  const keyTokens = citekeys.map((k) => `@${k}`).join(' ');
  state.manuscriptBody += ` ${keyTokens}`;
  const inlineCitationText = `${formatted} ${citekeys.map((k) => `[@${k}]`).join(' ')}`;
  insertTextIntoWordModelAtCursor(state.wordDoc, inlineCitationText);
  saveWordDocToStorage(state.wordDoc);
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

export function sendMatrixToIronCalcTab(sheetTitle: string, matrix: string[][]) {
  const rows = Math.max(20, matrix.length + 4);
  const cols = Math.max(8, (matrix[0]?.length ?? 4) + 2);
  const cells = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix[r].length; c++) {
      const val = matrix[r][c] ?? '';
      cells.push({ row: r + 1, col: c + 1, input: val, display: val });
    }
  }
  const cleanBase =
    sheetTitle
      .replace(/[:\\/?*[\]]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 24) || 'Matrix';
  let uniqueName = cleanBase;
  let suffix = 2;
  while (state.workbook.sheets.some((s) => s.name.toLowerCase() === uniqueName.toLowerCase())) {
    uniqueName = `${cleanBase.slice(0, 20)} (${suffix})`;
    suffix += 1;
  }
  state.workbook.sheets.unshift({ name: uniqueName, rows, cols, cells });
  saveWorkbookToStorage(state.workbook);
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

export async function refreshExpeditionFromRust(numThemes: number) {
  state.expeditionState.numThemes = numThemes;
  if (isTauriRuntime()) {
    const exp = await desktopStep<ExpeditionDto>(
      'run_expedition_and_autotags',
      {
        libraryId: state.activeLibraryId,
        numThemes,
        whitelist: state.autoTagRules.whitelist,
        blacklist: state.autoTagRules.blacklist,
        persistTags: true,
      },
      'run Expedition',
      setToast
    );
    if (!exp.ok) return;
    state.liveExpedition = exp.value;
    await shell.hydrateFromNativeDesktop(true);
    setToast(`Expedition found ${exp.value.themes.length} themes and updated automatic tags on ${exp.value.tags_updated} papers.`);
    shell.renderWorkspace();
    return;
  }
  setToast('Expedition runs in the desktop app; nothing was computed in this browser preview.');
  shell.renderWorkspace();
}

export async function popOutDockTabFloating(tab: DockTab) {
  if (tab.kind === 'reader' && tab.docId) {
    const doc = state.docs.find((d) => d.id === tab.docId);
    if (doc) await popOutDocFloating(doc, state.pdfPageByDoc[doc.id] || 1);
    return;
  }
  const paneKind =
    tab.kind === 'word' || tab.kind === 'sheet' || tab.kind === 'notes' || tab.kind === 'ink'
      ? tab.kind === 'notes'
        ? 'note'
        : tab.kind
      : 'citnet';
  const opened = await invokeDesktopReporting<boolean>('open_workspace_pane_window', {
    paneId: tab.id,
    kind: paneKind,
    libraryId: state.activeLibraryId,
    docId: tab.docId ?? null,
    page: 1,
    noteId: state.activeNoteId ?? null,
    notebookId: state.activeNotebookId ?? null,
    title: `${tab.title} — Floating Qiqqa Window`,
  }, setToast);
  if (isTauriRuntime()) {
    // A failure was already reported by invokeDesktopReporting.
    if (opened) setToast(`Opened "${tab.title}" in its own window.`);
    return;
  }
  const win = window.open(
    `/?view=pane&kind=${paneKind}&lib=${encodeURIComponent(state.activeLibraryId)}`,
    '_blank',
    'width=980,height=740'
  );
  setToast(win ? `Opened "${tab.title}" in a new browser window.` : 'The browser blocked the new window. Allow pop-ups for this page and try again.');
}

export async function popOutDocFloating(doc: DocRecord, page: number) {
  const opened = await invokeDesktopReporting<boolean>('open_workspace_pane_window', {
    paneId: `float-${doc.id}`,
    kind: 'doc',
    libraryId: state.activeLibraryId,
    docId: doc.id,
    page,
    noteId: null,
    notebookId: null,
    title: `${doc.title.slice(0, 42)} (p.${page})`,
  }, setToast);
  if (isTauriRuntime()) {
    if (opened) setToast(`Opened "${doc.title.slice(0, 34)}" in its own window.`);
    return;
  }
  const win = window.open(
    `/?view=pane&kind=doc&lib=${encodeURIComponent(state.activeLibraryId)}&doc=${encodeURIComponent(doc.id)}&page=${page}`,
    '_blank',
    'width=960,height=760'
  );
  setToast(win ? `Opened "${doc.title.slice(0, 34)}" in a new browser window.` : 'The browser blocked the new window. Allow pop-ups for this page and try again.');
}

export async function popOutPortalWindow(doc: DocRecord, page: number) {
  const res = await invokeDesktopReporting<boolean>('open_portal_window', {
    portalId: `portal-${doc.id}-${page}`,
    title: `${doc.title.slice(0, 38)} (p.${page})`,
    targetDocId: doc.id,
    page,
  }, setToast);
  if (isTauriRuntime()) {
    if (res) setToast(`Opened a portal window on page ${page}.`);
    return;
  }
  const win = window.open(
    `/?view=portal&doc=${encodeURIComponent(doc.id)}&page=${page}`,
    '_blank',
    'width=860,height=720'
  );
  setToast(win ? `Opened a portal window on page ${page}.` : 'The browser blocked the new window. Allow pop-ups for this page and try again.');
}

export async function handleFormatExternalDocx() {
  if (!isTauriRuntime()) {
    setToast('External Word .docx CSL formatter runs natively inside Tauri Desktop');
    return;
  }
  const picked = await pickNativeFiles({
    title: 'Select Word .docx Manuscript',
    multiple: false,
    extensions: ['docx'],
  });
  if (!picked || picked.length === 0) return;
  const outPath = await pickNativeSavePath({
    title: 'Save Formatted Word .docx',
    defaultPath: 'formatted-manuscript.docx',
    extensions: ['docx'],
  });
  if (!outPath) return;
  const count = await desktopStep<number>(
    'format_docx_file',
    {
      libraryId: state.activeLibraryId,
      inputPath: picked[0],
      outputPath: outPath,
      citekeys: state.docs.map((d) => d.citekey),
      numeric: state.cslStyle === 'ieee' || state.cslStyle === 'nature',
    },
    'format the Word file',
    setToast
  );
  if (!count.ok) return;
  setToast(`Formatted ${count.value} citations and added the reference list in ${outPath}`);
}

export async function handleMigrateLegacyQiqqaDocx() {
  if (!isTauriRuntime()) {
    setToast('Classic Qiqqa MERGEFIELD .docx migrator runs natively inside Tauri Desktop');
    return;
  }
  const files = await pickNativeFiles({
    title: 'Select Classic Qiqqa InCite .docx',
    multiple: false,
    extensions: ['docx'],
  });
  if (!files || files.length === 0) return;
  const outPath = await pickNativeSavePath({
    title: 'Save Migrated Portable .docx',
    defaultPath: 'migrated-manuscript.docx',
    extensions: ['docx'],
  });
  if (!outPath) return;
  const rep = await desktopStep<{ clusters_migrated: number }>(
    'migrate_qiqqa_docx_file',
    { libraryId: state.activeLibraryId, inputPath: files[0], outputPath: outPath },
    'convert the Qiqqa Word file',
    setToast
  );
  if (!rep.ok) return;
  setToast(`Converted ${rep.value.clusters_migrated} Qiqqa citation fields in ${outPath}`);
}

export async function handleAddWatchFolder(recursive = true) {
  if (!isTauriRuntime()) {
    setToast('Native OS Watch Folder picker runs inside Tauri Desktop');
    return;
  }
  const dir = await pickNativeFolder('Choose Local Folder (PDF & EPUB)');
  if (!dir) return;
  const updated = await desktopStep<WatchFolderItem[]>(
    'add_watch_folder',
    { libraryId: state.activeLibraryId, path: dir, autoTags: ['watch-folder'], recursive },
    'add the watch folder',
    setToast
  );
  if (!updated.ok) return;
  state.watchFolders = updated.value;
  const scanned = await desktopStep<number>(
    'scan_all_watch_folders',
    { libraryId: state.activeLibraryId },
    'scan the watch folder',
    setToast
  );
  await shell.hydrateFromNativeDesktop(true);
  if (scanned.ok) {
    setToast(`Watching ${dir}. The first scan added ${scanned.value} new file${scanned.value === 1 ? '' : 's'}.`);
  }
  shell.renderWorkspace();
}

export async function handleScanWatchFolders() {
  if (!isTauriRuntime()) {
    setToast('Watch folders are scanned by the desktop app; the browser preview cannot read local folders');
    return;
  }
  try {
    const added = await invokeDesktopOrThrow<number>('scan_all_watch_folders', { libraryId: state.activeLibraryId });
    if (added > 0) await shell.hydrateFromNativeDesktop(true);
    setToast(`Watch folder scan complete: ${added} new document(s) added`);
  } catch (err) {
    setToast(`Watch folder scan failed: ${String(err)}`);
  }
}

export async function handleRunCloudSync() {
  if (!isTauriRuntime()) {
    state.lastSyncInfo = 'Not synced: folder sync runs in the desktop app only';
    setToast(state.lastSyncInfo);
    shell.renderWorkspace();
    return;
  }
  try {
    const rep = await invokeDesktopOrThrow<{ ops_applied: number; files_scanned: number }>('sync_cloud_folder_ops');
    state.lastSyncInfo = `Synced at ${new Date().toLocaleTimeString()}: applied ${rep.ops_applied} change(s) from ${rep.files_scanned} device log(s)`;
  } catch (err) {
    state.lastSyncInfo = `Sync failed: ${String(err)}`;
  }
  setToast(state.lastSyncInfo);
  shell.renderWorkspace();
}

export async function handleStartLanListener() {
  if (!isTauriRuntime()) {
    setToast('Not started: the LAN listener runs in the desktop app only');
    return;
  }
  try {
    // Started only on this explicit click. Peers must enter the pairing code shown in the result.
    const msg = await invokeDesktopOrThrow<string>('start_lan_sync_listener', {
      libraryId: state.activeLibraryId,
      bindAddr: '0.0.0.0:24242',
    });
    state.daemonStatus.lanListener = msg;
  } catch (err) {
    state.daemonStatus.lanListener = `LAN listener failed to start: ${String(err)}`;
  }
  state.lastSyncInfo = state.daemonStatus.lanListener;
  setToast(state.daemonStatus.lanListener);
  shell.renderWorkspace();
}

export async function handleStopLanListener() {
  if (!isTauriRuntime()) {
    setToast('The LAN listener runs in the desktop app only');
    return;
  }
  try {
    state.daemonStatus.lanListener = await invokeDesktopOrThrow<string>('stop_lan_sync_listener');
  } catch (err) {
    state.daemonStatus.lanListener = `Could not stop the LAN listener: ${String(err)}`;
  }
  setToast(state.daemonStatus.lanListener);
  shell.renderWorkspace();
}

export async function handleSyncLanPeer(peerAddr: string, pairingCode: string) {
  if (!peerAddr) {
    setToast('Enter a LAN peer address such as 192.168.1.42:24242');
    return;
  }
  if (!pairingCode) {
    setToast('Enter the pairing code shown on the other device');
    return;
  }
  if (!isTauriRuntime()) {
    setToast(`LAN P2P pull from ${peerAddr} runs natively inside Tauri Desktop`);
    return;
  }
  try {
    const sum = await invokeDesktopOrThrow<{ ops_applied: number; blobs_transferred: number }>(
      'sync_with_lan_peer_addr',
      { libraryId: state.activeLibraryId, peerAddr, pairingCode }
    );
    state.lastSyncInfo = `Pulled from ${peerAddr}: applied ${sum.ops_applied} change(s), copied ${sum.blobs_transferred} file(s)`;
    await shell.hydrateFromNativeDesktop(true);
    setToast(state.lastSyncInfo);
    shell.renderWorkspace();
  } catch (err) {
    setToast(`LAN sync error: ${String(err)}`);
  }
}

export async function handleTestBrowserCapture() {
  if (!isTauriRuntime()) {
    setToast('The browser connector runs only in the desktop app; nothing was tested in this browser preview.');
    return;
  }
  // Asks the running connector over HTTP, the way the extension does; nothing is saved.
  const step = await desktopStep<{ listening: boolean; tokenAccepted: boolean }>(
    'ping_browser_connector',
    {},
    'check the browser connector',
    setToast
  );
  if (!step.ok) return;
  if (!step.value.listening) {
    setToast('The connector is not answering on 127.0.0.1:23119. Another program may be using that port; restart Folio Studio.');
  } else if (!step.value.tokenAccepted) {
    setToast('The connector answers but refused the token. Make a new token and paste it into the extension.');
  } else {
    setToast('The connector is listening on 127.0.0.1:23119 and accepts the token shown here.');
  }
}

export async function handlePingAnkiConnect() {
  if (!isTauriRuntime()) {
    setToast('AnkiConnect v6 live ping targets http://127.0.0.1:8765 inside Tauri Desktop');
    return;
  }
  try {
    const ver = await invokeDesktopOrThrow<number>('ping_ankiconnect');
    setToast(`Connected to Anki Desktop! AnkiConnect API v${ver} online at 127.0.0.1:8765`);
  } catch {
    setToast('AnkiConnect not detected on 127.0.0.1:8765 (open Anki Desktop with AnkiConnect)');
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
