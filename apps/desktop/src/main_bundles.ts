// Library bundles, the intranet sync dialog and catalog-bound unified backups.

import { DOC_EXTRAS_STORAGE_KEY, setToast, state } from './app_state';
import { invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import type { LibraryRecord } from './bridge';
import { shell } from './app_shell';
import { BROWSER_CATALOG_KEY, browserCatalogUrl, browserDirectory, catalogKey, catalogLibraries, changeBrowserDirectory, parseBrowserDirectory } from './browser_catalog';
import { announceRestoredCatalog, openBrowserCatalog, requireSettledLibrary, userDocs, withBrowserBackupRows } from './browser_library';
import { missingBackupRows, recoverBrowserPins, restoreStoredReferences, saveStoredDocs } from './browser_library_store';
import { parseBundle, shareBundle, type BundleArchive } from './bundle_archive';
import { asRecord, isLocalStoreLocked, readLocal, saveLocalJson } from './local_store';
import { newId } from './new_id';
import type { LibraryRestorePlan, UnifiedLibrarySource } from './studio_vault';
import { isSampleDoc } from './sample_library';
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

/** Read the owner and the suites in the same turn as the committed rows.
 * Desktop documents are supplied by the fully loaded native vault. */
export async function withUnifiedLibrary<T>(capture: (source: UnifiedLibrarySource) => T): Promise<T> {
  const native = isTauriRuntime();
  const read = (docs: UnifiedLibrarySource['docs']) => {
    const libraries = native ? state.libraries : browserDirectory().libraries;
    const owner = libraries.find((l) => l.id === state.activeLibraryId);
    if (!owner || (!native && isLocalStoreLocked(BROWSER_CATALOG_KEY))) {
      throw new Error('Reopen the active library before making a backup.');
    }
    return capture({ id: owner.id, title: owner.title, docs, detailsKey: DOC_EXTRAS_STORAGE_KEY });
  };
  if (!native) return withBrowserBackupRows(read);
  requireSettledLibrary();
  return read(state.docs);
}

/** Bind to one destination at preview and recheck it before the first write.
 * No startup hook, second tab or native bootstrap can consume another library's backup. */
export function planUnifiedRestore(raw: unknown, isolated = false): LibraryRestorePlan {
  const payload = asRecord(raw);
  const owner = asRecord(payload?.library);
  const source = typeof owner?.id === 'string' ? owner.id : '';
  const archive = parseBundle(payload, 'Recovered library');
  const native = isTauriRuntime();
  const active = state.activeLibraryId;
  const id = isolated ? newId('bundle') : source;
  const create = id !== active;
  const record: LibraryRecord = {
    id, title: isolated ? `[Recovered] ${archive.title}` : archive.title, description: 'Recovered from a unified backup',
    watch_folders: [], created_at_ms: Date.now(),
  };
  if (isolated && (native || !archive.docs.length)) throw new Error('Open this backup in the browser to recover separate references.');
  if (!isolated) {
    if (!source || source.trim() !== source) throw new Error('This backup does not identify its library. Its suites cannot be restored safely.');
    if (payload?.storage && payload.storage !== (native ? 'desktop' : 'browser')) {
      throw new Error('This backup belongs to another type of library. Restore it in the original app.');
    }
    if (!native && payload?.storage === 'browser') recoverBrowserPins(archive.docs, payload.browserPortalFiles);
    if (Array.isArray(payload?.docs) && payload.docs.some((doc) => {
      const id = asRecord(doc)?.library_id;
      return id !== undefined && id !== source;
    })) throw new Error('Some references belong to a different library.');
  }
  const check = () => {
    requireSettledLibrary();
    if (state.activeLibraryId !== active) throw new Error('The active library changed. Choose the backup again.');
    const saved = native ? null : readLocal(BROWSER_CATALOG_KEY);
    const directory = native ? null : saved === null ? browserDirectory() : parseBrowserDirectory(JSON.parse(saved));
    if (!native && (isLocalStoreLocked(BROWSER_CATALOG_KEY) || !directory?.libraries.some((lib) => lib.id === active))) {
      throw new Error('The browser library list changed. Reopen the original library and try again.');
    }
    if (create) {
      if (!directory || directory.libraries.some((lib) => lib.id === id)) {
        throw new Error(`This backup belongs to a different library. Open “${archive.title}” before restoring it.`);
      }
      if (!parseBrowserDirectory({ ...directory, libraries: [...directory.libraries, record] })) {
        throw new Error('The backup does not identify a browser library.');
      }
    } else {
      const missing = missingBackupRows(archive.docs, userDocs());
      if (native && missing.length) {
        throw new Error('Restore the original desktop vault first. Some papers in this backup are missing from the open library.');
      }
    }
  };
  check();
  const ids = new Set(archive.docs.map((doc) => doc.id));
  if (!create) for (const doc of state.docs) if (isSampleDoc(doc.id)) ids.add(doc.id);
  const scope = { native, libraryId: id, isolated, ids, fallback: archive.extras };
  return {
    scope,
    afterCommit: native ? undefined : () => announceRestoredCatalog(id),
    summary: isolated
      ? `Recover ${ids.size} references and their portable annotations in a new library, “${record.title}”. Current suites and libraries stay unchanged.`
      : `${create ? 'Recreate' : 'Restore'} “${archive.title}” and replace the studio suites. Existing paper records and PDF files stay in place.`,
    commit: async (write) => {
      check();
      if (native) {
        // Native paper IDs belong to the desktop database. Restore annotations
        // only for validated live rows, never insert a browser record into it.
        write();
        return;
      }
      let registered = false;
      try {
        await restoreStoredReferences(id, archive.docs, check, () => {
          check();
          write();
          if (!create) return;
          registered = changeBrowserDirectory((dir) => {
            if (dir.libraries.some((lib) => lib.id === id)) return false;
            dir.libraries.push(record);
            return true;
          });
          if (!registered) throw new Error('Could not register the restored library.');
        });
      } catch (error) {
        if (registered) changeBrowserDirectory((dir) => {
          dir.libraries = dir.libraries.filter((lib) => lib.id !== id || lib.created_at_ms !== record.created_at_ms);
          return true;
        });
        throw error;
      }
      if (create) return browserCatalogUrl(window.location.href, id);
    },
  };
}
