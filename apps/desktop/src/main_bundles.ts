// Unified library bundles: export, intranet sync dialog and restoring a pending backup library.

import { setToast, state } from './app_state';
import { invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import type { DocRecord, LibraryRecord } from './bridge';
import { shell } from './app_shell';
import { catalogKey, catalogLibraries, changeBrowserDirectory } from './browser_catalog';
import { openBrowserCatalog, userDocs } from './browser_library';
import { isStoredDoc, saveStoredDocs } from './browser_library_store';
import { asRecord, saveLocalJson } from './local_store';
import { newId } from './new_id';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { consumePendingLibraryMount } from './studio_vault';
import { loadIntranetConfigs, openIntranetLibraryDialog, saveIntranetConfigs } from './synthetic_pdf';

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
      let targetId = existingLibId ?? newId('intranet');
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
        const record: LibraryRecord = {
          id: targetId,
          title,
          description: desc || `Imports PDFs from the shared folder ${syncPath}`,
          watch_folders: syncPath ? [{ path: syncPath, auto_tags: ['intranet-sync'], recursive: true }] : [],
          created_at_ms: Date.now(),
        };
        if (isTauriRuntime()) {
          if (!await shell.hydrateFromNativeDesktop(false, targetId) || state.activeLibraryId !== targetId) return;
        } else {
          if (!changeBrowserDirectory((dir) => {
            dir.libraries.push(record);
            return true;
          })) return;
          state.libraries = catalogLibraries();
        }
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
      if (!isTauriRuntime() && existingLibId) {
        const updated = state.libraries.find((l) => l.id === targetId);
        if (updated && !changeBrowserDirectory((dir) => {
          const index = dir.libraries.findIndex((l) => l.id === targetId);
          if (index < 0) return false;
          dir.libraries[index] = updated;
          return true;
        })) return;
      }
      cfgs[targetId] = {
        libraryId: targetId,
        libraryType: 'intranet',
        syncPointPath: syncPath,
        lastSyncedAt: prev?.lastSyncedAt ?? '',
      };
      saveIntranetConfigs(cfgs);
      shell.renderApp();
      if (!existingLibId && !isTauriRuntime()) {
        await openBrowserCatalog(targetId);
        return;
      }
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
        const newLibId = newId('bundle');
        const bTitle = `[Bundle] ${parsed.library?.title || file.name.replace(/\.[^.]+$/, '')}`;
        if (!isTauriRuntime()) {
          if (!Array.isArray(parsed.docs) || !parsed.docs.every(isStoredDoc)) {
            setToast('The bundle contains unreadable document records. Nothing was imported.');
            return;
          }
          const records = userDocs(parsed.docs);
          const ids = new Set(records.map((d) => d.id));
          if (ids.size !== records.length) {
            setToast('The bundle has repeated document identifiers. Nothing was imported.');
            return;
          }
          const extras = Object.fromEntries(Object.entries(asRecord(parsed.docExtras) ?? {}).filter(([id]) => ids.has(id)));
          const record = { id: newLibId, title: bTitle, description: 'Imported bundle references', watch_folders: [], created_at_ms: Date.now() };
          try {
            await saveStoredDocs(records.map((d) => ({ ...d, localPdfBytes: undefined, browserStoredPdf: false })), [], newLibId);
          } catch (error) {
            setToast(`Could not store the bundle. ${error instanceof Error ? error.message : String(error)}`);
            return;
          }
          if (!saveLocalJson(catalogKey('folio_qiqqa_doc_extra_v5', newLibId), extras, 'the bundle annotations')) return;
          if (!changeBrowserDirectory((dir) => {
            dir.libraries.push(record);
            return true;
          })) return;
          state.libraries = catalogLibraries();
          await openBrowserCatalog(newLibId);
          return;
        }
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
          shell.saveDocExtrasToStorage();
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
    shell.saveDocExtrasToStorage();
  }
  setToast(`Restored unified backup · re-mounted ${added} library reference(s)`);
}
