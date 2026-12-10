// "Import Zotero data directory": runs the desktop importer, then stores what lives in the app's
// own stores (reader annotations, notes vault, tag colours, smart collections) and shows the
// import report. Running it again updates what it imported before. One import runs at a time;
// the report's "Use Zotero's version" / "Keep Folio's" settle conflicts (notes and annotations
// here, item fields by importing again with the user's choices).

import { setToast, state } from './app_state';
import { shell } from './app_shell';
import { desktopStep, isTauriRuntime, listenDesktopEvent, pickNativeFolder, pickNativeSavePath, type DocRecord } from './bridge';
import { loadColoredTags, saveColoredTags } from './library_model_prefs';
import { loadSmartCollections, saveSmartCollections } from './library_pro';
import { getDocExtra, saveDocExtrasToStorage } from './main_shell_actions';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { withSuite } from './suite_loader';
import {
  attachmentsSidecarJson,
  importProgressText,
  itemChoices,
  mergeImportedAnnotations,
  mergeSmartCollections,
  mergeTagColors,
  resolveAnnotationConflict,
  vaultNotesFromImport,
  type ZoteroConflict,
  type ZoteroFieldChoice,
  type ZoteroImportedNote,
  type ZoteroImportOutcome,
  type ZoteroImportProgress,
} from './zotero_import_core';
import { openZoteroImportReport } from './zotero_import_ui';

interface ImportDestination {
  libraryId: string;
  libraryTitle: string;
}

type ImportDocument = Pick<DocRecord, 'id' | 'title' | 'citekey' | 'venue' | 'doc_kind'>;

async function loadImportDocuments(
  libraryId: string,
  ids: Iterable<string | null | undefined>,
): Promise<Map<string, ImportDocument>> {
  const docIds = [...new Set([...ids].filter((id): id is string => !!id))];
  if (!docIds.length) return new Map();
  const result = await desktopStep<ImportDocument[]>('get_zotero_import_documents', { libraryId, docIds }, 'read the imported records', setToast);
  return new Map(result.ok ? result.value.map((doc) => [doc.id, doc]) : []);
}

/** Clone the current extra before changing it, so a failed save leaves the reader alone. */
function editExtra(doc: ImportDocument, drafts: Record<string, DocExtraUserMeta>): DocExtraUserMeta {
  const current = state.docExtras[doc.id];
  if (!drafts[doc.id] && current) drafts[doc.id] = structuredClone(current);
  return getDocExtra(doc, drafts);
}

function saveImportedNotes(
  rows: ZoteroImportedNote[],
  byId: Map<string, ImportDocument>,
  choices?: Record<string, boolean>,
) {
  const vault = vaultNotesFromImport(rows, (id) => byId.get(id)?.title, (id) => byId.get(id)?.citekey ?? '');
  return withSuite('knowledge', (k) => {
    const existing = new Map(k.vaultNoteRecords().map((note) => [note.id, note.doc_id]));
    const sourceIds = new Map<string, string>();
    for (const note of vault) {
      // Keep existing vault links. The same Zotero note can also come in with a different paper
      // when the Zotero library is imported into multiple Folio libraries.
      const sourceId = note.id;
      const docId = note.frontmatter.docId;
      const scopedId = `${sourceId}-folio-${docId ?? 'standalone'}`;
      if (existing.has(scopedId) || (existing.has(sourceId) && existing.get(sourceId) !== docId)) note.id = scopedId;
      sourceIds.set(note.id, sourceId);
    }
    const mappedChoices = choices && Object.fromEntries(vault.map((note) => [note.id, choices[sourceIds.get(note.id)!]]));
    const result = k.upsertVaultNotes(vault, undefined, mappedChoices);
    const conflicts = result.conflicts.map((c) => ({ ...c, id: sourceIds.get(c.id) ?? c.id }));
    return { ...result, conflicts };
  });
}

async function applyZoteroOutcome(libraryId: string, o: ZoteroImportOutcome) {
  const byId = await loadImportDocuments(libraryId, [
    ...o.annotations.map((a) => a.doc_id),
    ...o.notes.map((note) => note.doc_id),
  ]);
  const conflicts: ZoteroConflict[] = [];
  const warnings: string[] = [];
  const drafts: Record<string, DocExtraUserMeta> = {};
  let annotations = 0;
  let missingAnnotations = 0;
  for (const a of o.annotations) {
    const doc = byId.get(a.doc_id);
    if (!doc) {
      missingAnnotations += a.highlights.length + a.boxes.length + a.ink.length;
      continue;
    }
    const r = mergeImportedAnnotations(editExtra(doc, drafts), a);
    annotations += r.added + r.updated;
    conflicts.push(...r.conflicts.map((c) => ({ ...c, title: c.title || doc.title })));
  }
  if (missingAnnotations) warnings.push(`${missingAnnotations} PDF ${missingAnnotations === 1 ? 'annotation was' : 'annotations were'} not saved because Folio could not read the destination records.`);
  if (Object.keys(drafts).length && !saveDocExtrasToStorage(drafts)) {
    warnings.push('The changes to imported PDF annotations could not be saved. Import again after resolving the storage error.');
    annotations = 0;
  }
  const colours = mergeTagColors(loadColoredTags(), o.tag_colors);
  const coloursSaved = colours.added === 0 || saveColoredTags(colours.list);
  if (!coloursSaved) warnings.push('The imported tag colours could not be saved.');
  const searchesSaved = !o.smart_collections.length ||
    saveSmartCollections(mergeSmartCollections(loadSmartCollections(), o.smart_collections));
  if (!searchesSaved) warnings.push('The converted saved searches could not be saved.');
  let notes = 0;
  const readableNotes = o.notes.filter((note) => !note.doc_id || byId.has(note.doc_id));
  const missingNotes = o.notes.length - readableNotes.length;
  if (missingNotes) warnings.push(`${missingNotes} linked Zotero ${missingNotes === 1 ? 'note was' : 'notes were'} not saved because Folio could not read the destination records.`);
  if (readableNotes.length) {
    const r = await saveImportedNotes(readableNotes, byId);
    if (r.saved) notes = r.added + r.updated;
    else warnings.push('The imported Zotero notes could not be saved in the notes vault.');
    conflicts.push(...r.conflicts.map((c) => ({ kind: 'note', key: c.id, title: c.title, fields: ['note text'], reason: c.reason, record_id: c.id })));
  }
  return {
    notes, annotations, conflicts, warnings,
    colouredTags: coloursSaved ? colours.added : 0,
    savedSearches: searchesSaved ? o.report.saved_searches_imported : 0,
  };
}

/** Set while an import runs or a report choice is applied. */
let importRunning = false;

/** Settles changes in the app's own stores and returns only the choices that were saved. */
async function resolveLocalConflicts(
  libraryId: string,
  o: ZoteroImportOutcome,
  chosen: ZoteroConflict[],
  takeZotero: boolean,
): Promise<Set<ZoteroConflict>> {
  const marks = chosen.filter((c) => c.kind === 'annotation' && c.doc_id && c.record_id);
  const notes = chosen.filter((c) => c.kind === 'note' && c.record_id);
  const noteIds = new Set(notes.map((c) => c.record_id!));
  const noteRows = o.notes.filter((row) => noteIds.has(row.id));
  const byId = await loadImportDocuments(libraryId, [
    ...marks.map((c) => c.doc_id),
    ...noteRows.map((row) => row.doc_id),
  ]);
  const drafts: Record<string, DocExtraUserMeta> = {};
  const proposed: ZoteroConflict[] = [];
  for (const c of marks) {
    const doc = byId.get(c.doc_id!);
    const incoming = o.annotations.find((a) => a.doc_id === c.doc_id);
    if (doc && incoming && resolveAnnotationConflict(editExtra(doc, drafts), incoming, c.record_id!, takeZotero)) {
      proposed.push(c);
    }
  }
  const settled = new Set(proposed.length && saveDocExtrasToStorage(drafts) ? proposed : []);
  const readableNotes = noteRows.filter((note) => !note.doc_id || byId.has(note.doc_id));
  if (readableNotes.length) {
    const choices = Object.fromEntries([...noteIds].map((id) => [id, takeZotero]));
    const r = await saveImportedNotes(readableNotes, byId, choices);
    if (r.saved) {
      const keys = new Set(readableNotes.map((note) => note.id));
      for (const note of notes) if (keys.has(note.record_id!)) settled.add(note);
    }
  }
  return settled;
}

async function runImport(
  destination: ImportDestination,
  dir: string,
  linkedBaseDir: string | null,
  choices: ZoteroFieldChoice[] = [],
): Promise<void> {
  if (importRunning) {
    setToast('A Zotero import is already running. Wait for it to finish.');
    return;
  }
  importRunning = true;
  try {
    await importOnce(destination, dir, linkedBaseDir, choices);
  } finally {
    importRunning = false;
  }
}

async function importOnce(
  destination: ImportDestination,
  dir: string,
  linkedBaseDir: string | null,
  choices: ZoteroFieldChoice[],
): Promise<void> {
  const { libraryId, libraryTitle } = destination;
  setToast(choices.length ? 'Importing the Zotero library again with your choices…' : 'Importing the Zotero library…');
  // The import runs off the window's thread; its progress arrives as events.
  const stop = await listenDesktopEvent<ZoteroImportProgress>('folio://zotero-import-progress', (p) => setToast(importProgressText(p)));
  let rep;
  try {
    rep = await desktopStep<ZoteroImportOutcome>(
      'import_zotero_local',
      { zoteroDir: dir, libraryId, linkedBaseDir, choices },
      'import the Zotero library',
      setToast
    );
  } finally {
    stop?.();
  }
  if (!rep.ok) return;
  const applied = await applyZoteroOutcome(libraryId, rep.value);
  const o = {
    ...rep.value,
    report: {
      ...rep.value.report,
      notes_imported: applied.notes,
      annotations_imported: applied.annotations,
      coloured_tags: applied.colouredTags,
      saved_searches_imported: applied.savedSearches,
    },
  };
  if (state.activeLibraryId === libraryId) await shell.hydrateFromNativeDesktop(true, libraryId, true);
  shell.renderWorkspace();
  const r = o.report;
  const conflicts = [...(r.conflicts ?? []), ...applied.conflicts];
  const kept = conflicts.length ? `, ${conflicts.length} kept as they are in Folio` : '';
  const warning = applied.warnings.length ? ' See the import report for unsaved changes.' : '';
  setToast(`Zotero import into ${libraryTitle} finished with ${r.documents_imported} new items and ${r.documents_updated} updated${kept}.${warning}`);
  showReport(o, conflicts, destination, dir, linkedBaseDir, applied.warnings);
}

function showReport(
  o: ZoteroImportOutcome,
  conflicts: ZoteroConflict[],
  destination: ImportDestination,
  dir: string,
  linkedBaseDir: string | null,
  localWarnings: string[],
): void {
  openZoteroImportReport(o, conflicts, {
    libraryTitle: destination.libraryTitle,
    localWarnings,
    saveAttachmentsList: () => void saveAttachmentsList(o),
    chooseBaseAndReimport: async () => {
      if (importRunning) {
        setToast('A Zotero import is already running. Wait for it to finish.');
        showReport(o, conflicts, destination, dir, linkedBaseDir, localWarnings);
        return;
      }
      const base = await pickNativeFolder("Select Zotero's linked attachment base directory");
      if (base) await runImport(destination, dir, base);
      else showReport(o, conflicts, destination, dir, linkedBaseDir, localWarnings);
    },
    openLibrary: () => {
      if (state.activeLibraryId !== destination.libraryId) {
        state.activeLibraryId = destination.libraryId;
        void shell.hydrateFromNativeDesktop(false, destination.libraryId, true);
      }
      shell.openToolMdiTab('library');
    },
    resolveConflicts: async (chosen, takeZotero) => {
      if (importRunning) {
        setToast('A Zotero import is already running. Wait for it to finish.');
        showReport(o, conflicts, destination, dir, linkedBaseDir, localWarnings);
        return;
      }
      importRunning = true;
      let settled;
      try {
        settled = await resolveLocalConflicts(destination.libraryId, o, chosen, takeZotero);
      } finally {
        importRunning = false;
      }
      const items = itemChoices(chosen, takeZotero);
      // Item fields are settled by the importer, which imports again with the choices and
      // opens a new report.
      if (items.length) return runImport(destination, dir, linkedBaseDir, items);
      if (settled.size) shell.renderWorkspace();
      const left = conflicts.filter((c) => !settled.has(c));
      const unresolved = chosen.length - settled.size;
      const warning = unresolved ? ` ${unresolved} could not be settled and remain in the report.` : '';
      setToast(`${settled.size} ${settled.size === 1 ? 'conflict' : 'conflicts'} settled.${warning}`);
      showReport(o, left, destination, dir, linkedBaseDir, localWarnings);
    },
  });
}

async function saveAttachmentsList(o: ZoteroImportOutcome): Promise<void> {
  const out = await pickNativeSavePath({ title: 'Save the list of attachments not imported yet', defaultPath: 'zotero-attachments.json', extensions: ['json'] });
  if (!out) return;
  const wrote = await desktopStep<number>('write_text_file', { outputPath: out, content: attachmentsSidecarJson(o) }, 'save the attachments list', setToast);
  if (wrote.ok) setToast(`Saved ${o.extra_attachments.length} attachments to ${out}`);
}

export async function handleImportZotero(): Promise<void> {
  if (!isTauriRuntime()) {
    setToast('The Zotero importer reads zotero.sqlite on disk, so it runs in the desktop app.');
    return;
  }
  if (importRunning) {
    setToast('A Zotero import is already running. Wait for it to finish.');
    return;
  }
  const libraryId = state.activeLibraryId;
  const destination = {
    libraryId,
    libraryTitle: state.libraries.find((library) => library.id === libraryId)?.title ?? 'Folio library',
  };
  importRunning = true;
  let dir: string | null;
  try {
    dir = await pickNativeFolder('Select Zotero Data Directory (zotero.sqlite + storage/)');
  } finally {
    importRunning = false;
  }
  if (!dir) return;
  await runImport(destination, dir, null);
}
