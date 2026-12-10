// "Import Zotero data directory": runs the desktop importer, then stores what lives in the app's
// own stores (reader annotations, notes vault, tag colours, smart collections) and shows the
// import report. Running it again updates what it imported before. One import runs at a time;
// the report's "Use Zotero's version" / "Keep Folio's" settle conflicts (notes and annotations
// here, item fields by importing again with the user's choices).

import { setToast, state } from './app_state';
import { shell } from './app_shell';
import { desktopStep, isTauriRuntime, listenDesktopEvent, pickNativeFolder, pickNativeSavePath } from './bridge';
import { loadColoredTags, saveColoredTags } from './library_model_prefs';
import { loadSmartCollections, saveSmartCollections } from './library_pro';
import { getDocExtra, saveDocExtrasToStorage } from './main_shell_actions';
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
  type ZoteroImportOutcome,
  type ZoteroImportProgress,
} from './zotero_import_core';
import { openZoteroImportReport } from './zotero_import_ui';

/**
 * Stores the app-side parts of an import. Returns how many notes and annotations were added or
 * updated, and the ones kept as they are because they were edited in Folio (conflicts).
 */
export async function applyZoteroOutcome(o: ZoteroImportOutcome): Promise<{ notes: number; annotations: number; conflicts: ZoteroConflict[] }> {
  let annotations = 0;
  const conflicts: ZoteroConflict[] = [];
  for (const a of o.annotations) {
    const doc = state.docs.find((d) => d.id === a.doc_id);
    if (!doc) continue;
    const r = mergeImportedAnnotations(getDocExtra(doc), a);
    annotations += r.added + r.updated;
    conflicts.push(...r.conflicts.map((c) => ({ ...c, title: c.title || doc.title })));
  }
  if (o.annotations.length) saveDocExtrasToStorage();
  const colours = mergeTagColors(loadColoredTags(), o.tag_colors);
  if (colours.added) saveColoredTags(colours.list);
  if (o.smart_collections.length) saveSmartCollections(mergeSmartCollections(loadSmartCollections(), o.smart_collections));
  let notes = 0;
  if (o.notes.length) {
    const byId = new Map(state.docs.map((d) => [d.id, d]));
    const vault = vaultNotesFromImport(o.notes, (id) => byId.get(id)?.title, (id) => byId.get(id)?.citekey ?? '');
    const r = await withSuite('knowledge', (k) => k.upsertVaultNotes(vault));
    notes = r.added + r.updated;
    conflicts.push(...r.conflicts.map((c) => ({ kind: 'note', key: c.id, title: c.title, fields: ['note text'], reason: c.reason, record_id: c.id })));
    if (!r.saved) setToast('The imported Zotero notes could not be saved in the notes vault (storage may be full).');
  }
  return { notes, annotations, conflicts };
}

/** Set while an import runs (and while its folder is being chosen): a second one is refused. */
let importRunning = false;

/** Settles notes and annotation conflicts in the app's own stores; returns how many. */
async function resolveLocalConflicts(o: ZoteroImportOutcome, chosen: ZoteroConflict[], takeZotero: boolean): Promise<number> {
  let n = 0;
  const marks = chosen.filter((c) => c.kind === 'annotation' && c.doc_id && c.record_id);
  for (const c of marks) {
    const doc = state.docs.find((d) => d.id === c.doc_id);
    const incoming = o.annotations.find((a) => a.doc_id === c.doc_id);
    if (doc && incoming && resolveAnnotationConflict(getDocExtra(doc), incoming, c.record_id!, takeZotero)) n++;
  }
  if (marks.length) saveDocExtrasToStorage();
  const noteIds = new Set(chosen.filter((c) => c.kind === 'note' && c.record_id).map((c) => c.record_id!));
  if (noteIds.size) {
    const byId = new Map(state.docs.map((d) => [d.id, d]));
    const vault = vaultNotesFromImport(
      o.notes.filter((x) => noteIds.has(x.id)),
      (id) => byId.get(id)?.title,
      (id) => byId.get(id)?.citekey ?? ''
    );
    const choices = Object.fromEntries([...noteIds].map((id) => [id, takeZotero]));
    const r = await withSuite('knowledge', (k) => k.upsertVaultNotes(vault, undefined, choices));
    if (!r.saved) setToast('The notes vault could not be saved (storage may be full).');
    else n += vault.length;
  }
  return n;
}

async function runImport(dir: string, linkedBaseDir: string | null, choices: ZoteroFieldChoice[] = []): Promise<void> {
  if (importRunning) {
    setToast('A Zotero import is already running. Wait for it to finish.');
    return;
  }
  importRunning = true;
  try {
    await importOnce(dir, linkedBaseDir, choices);
  } finally {
    importRunning = false;
  }
}

async function importOnce(dir: string, linkedBaseDir: string | null, choices: ZoteroFieldChoice[]): Promise<void> {
  setToast(choices.length ? 'Importing the Zotero library again with your choices…' : 'Importing the Zotero library…');
  // The import runs off the window's thread; its progress arrives as events.
  const stop = await listenDesktopEvent<ZoteroImportProgress>('folio://zotero-import-progress', (p) => setToast(importProgressText(p)));
  let rep;
  try {
    rep = await desktopStep<ZoteroImportOutcome>(
      'import_zotero_local',
      { zoteroDir: dir, libraryId: state.activeLibraryId, linkedBaseDir, choices },
      'import the Zotero library',
      setToast
    );
  } finally {
    stop?.();
  }
  if (!rep.ok) return;
  const o = rep.value;
  await shell.hydrateFromNativeDesktop(true);
  const applied = await applyZoteroOutcome(o);
  shell.renderWorkspace();
  const r = o.report;
  const conflicts = [...(r.conflicts ?? []), ...applied.conflicts];
  setToast(`Zotero import: ${r.documents_imported} new, ${r.documents_updated} updated${conflicts.length ? `, ${conflicts.length} kept as they are in Folio` : ''}.`);
  showReport(o, conflicts, dir, linkedBaseDir);
}

function showReport(o: ZoteroImportOutcome, conflicts: ZoteroConflict[], dir: string, linkedBaseDir: string | null): void {
  openZoteroImportReport(o, conflicts, {
    saveAttachmentsList: () => void saveAttachmentsList(o),
    chooseBaseAndReimport: () => {
      void (async () => {
        const base = await pickNativeFolder("Select Zotero's linked attachment base directory");
        if (base) await runImport(dir, base);
      })();
    },
    openLibrary: () => shell.openToolMdiTab('library'),
    resolveConflicts: (chosen, takeZotero) => {
      void (async () => {
        if (importRunning) {
          setToast('A Zotero import is already running. Wait for it to finish.');
          return;
        }
        const settled = await resolveLocalConflicts(o, chosen, takeZotero);
        const items = itemChoices(chosen, takeZotero);
        // Item fields are settled by the importer, which imports again with the choices and
        // opens a new report.
        if (items.length) return runImport(dir, linkedBaseDir, items);
        if (settled) shell.renderWorkspace();
        const left = conflicts.filter((c) => !chosen.includes(c));
        setToast(`${settled} ${settled === 1 ? 'conflict' : 'conflicts'} settled.`);
        showReport(o, left, dir, linkedBaseDir);
      })();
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
  importRunning = true;
  let dir: string | null;
  try {
    dir = await pickNativeFolder('Select Zotero Data Directory (zotero.sqlite + storage/)');
  } finally {
    importRunning = false;
  }
  if (!dir) return;
  await runImport(dir, null);
}
