// Unified library bundles: export, intranet sync dialog and restoring a pending backup library.

import { setToast, state } from './app_state';
import { invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import type { DocRecord, LibraryRecord } from './bridge';
import { shell } from './app_shell';
import { catalogKey, catalogLibraries, changeBrowserDirectory } from './browser_catalog';
import { openBrowserCatalog } from './browser_library';
import { saveStoredDocs } from './browser_library_store';
import { parseBundle, shareBundle, type BundleArchive } from './bundle_archive';
import { saveLocalJson } from './local_store';
import { newId } from './new_id';
import type { DocExtraUserMeta } from './qiqqa_widgets';
import { consumePendingLibraryMount } from './studio_vault';
import { loadIntranetConfigs, openIntranetLibraryDialog, saveIntranetConfigs } from './synthetic_pdf';

export function exportBundleLibraryNow() {
  const activeLib = state.libraries.find((l) => l.id === state.activeLibraryId);
  if (state.nativeCatalogLoad === 'loading' || state.nativeCatalogLoad === 'error') {
    setToast('Wait for the complete library before sharing a bundle.');
    return;
  }
  const payload = shareBundle(activeLib ?? { id: state.activeLibraryId, title: 'Bundle Library' }, state.docs, state.docExtras);
  if (!payload.docs.length) {
    setToast('Add your own papers before sharing a bundle. Sample records stay on this device.');
    return;
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(activeLib?.title || 'qiqqa-library').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.qiqqa-bundle.json`;
  a.click();
  URL.revokeObjectURL(url);
  setToast(`Downloaded a shareable bundle with ${payload.docs.length} references.`);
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
        const bundle = parseBundle(JSON.parse(await file.text()), file.name.replace(/\.[^.]+$/, ''));
        const { openBundlePreview } = await import('./bundle_reader');
        openBundlePreview(bundle, isTauriRuntime() ? undefined : () => saveBundleLibrary(bundle));
      } catch (error) {
        setToast(error instanceof Error ? `Could not open the bundle. ${error.message}` : 'Could not parse the bundle file.');
      }
    }
  );
}

async function saveBundleLibrary(bundle: BundleArchive) {
  const id = newId('bundle');
  const record = { id, title: `[Bundle] ${bundle.title}`, description: 'Imported bundle references', watch_folders: [], created_at_ms: Date.now() };
  await saveStoredDocs(bundle.docs, [], id);
  if (!saveLocalJson(catalogKey('folio_qiqqa_doc_extra_v5', id), bundle.extras, 'the bundle annotations')) {
    throw new Error('Could not save the annotations. Make space and try again.');
  }
  if (!changeBrowserDirectory((dir) => {
    dir.libraries.push(record);
    return true;
  })) throw new Error('Could not save the browser library list.');
  state.libraries = catalogLibraries();
  await openBrowserCatalog(id);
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
