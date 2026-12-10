// "Import Zotero data directory": runs the desktop importer, then stores what lives in the app's
// own stores (reader annotations, notes vault, tag colours, smart collections) and shows the
// import report. Running it again updates what it imported before.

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
  mergeImportedAnnotations,
  mergeSmartCollections,
  mergeTagColors,
  vaultNotesFromImport,
  type ZoteroConflict,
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
    conflicts.push(...r.conflicts.map((c) => ({ kind: 'note', key: c.id, title: c.title, fields: ['note text'] })));
    if (!r.saved) setToast('The imported Zotero notes could not be saved in the notes vault (storage may be full).');
  }
  return { notes, annotations, conflicts };
}

async function runImport(dir: string, linkedBaseDir: string | null): Promise<void> {
  setToast('Importing the Zotero library…');
  // The import runs off the window's thread; its progress arrives as events.
  const stop = await listenDesktopEvent<ZoteroImportProgress>('folio://zotero-import-progress', (p) => setToast(importProgressText(p)));
  let rep;
  try {
    rep = await desktopStep<ZoteroImportOutcome>(
      'import_zotero_local',
      { zoteroDir: dir, libraryId: state.activeLibraryId, linkedBaseDir },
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
  setToast(`Zotero import: ${r.documents_imported} new, ${r.documents_updated} updated${conflicts.length ? `, ${conflicts.length} kept as edited in Folio` : ''}.`);
  openZoteroImportReport(o, conflicts, {
    saveAttachmentsList: () => void saveAttachmentsList(o),
    chooseBaseAndReimport: () => {
      void (async () => {
        const base = await pickNativeFolder("Select Zotero's linked attachment base directory");
        if (base) await runImport(dir, base);
      })();
    },
    openLibrary: () => shell.openToolMdiTab('library'),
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
  const dir = await pickNativeFolder('Select Zotero Data Directory (zotero.sqlite + storage/)');
  if (!dir) return;
  await runImport(dir, null);
}
