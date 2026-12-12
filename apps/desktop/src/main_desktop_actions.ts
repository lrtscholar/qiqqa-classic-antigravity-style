// Desktop-only actions: floating pop-out windows, DOCX formatting/migration, watch folders, cloud and LAN sync, browser capture and AnkiConnect.

import { setToast, state } from './app_state';
import {
  desktopStep,
  invokeDesktopOrThrow,
  invokeDesktopReporting,
  isTauriRuntime,
  pickNativeFiles,
  pickNativeFolder,
  pickNativeSavePath,
} from './bridge';
import type { DocRecord, WatchFolderItem } from './bridge';
import { shell } from './app_shell';
import { activePdfId, pdfPageWarning } from './pdf_file_details';
import { syncWaitNote } from './sync_status_text';
import type { DockTab } from './qiqqa_dock_layout';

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
    noteId: null,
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
  const libraryId = state.activeLibraryId;
  const fileId = activePdfId(doc);
  if (!state.docs.includes(doc) || !Number.isSafeInteger(page) || page < 1) {
    return setToast('Reopen the document in the Reader before opening a new window.');
  }
  const warning = pdfPageWarning(doc, { page, pdfId: fileId });
  if (warning) return setToast(warning);
  if (isTauriRuntime()) {
    const opened = await desktopStep<boolean>('open_workspace_pane_window', {
      paneId: `float-${libraryId}-${doc.id}-${fileId ?? 'doc'}-${page}`,
      kind: 'doc', libraryId, docId: doc.id, fileId: fileId ?? null, page,
      noteId: null, notebookId: null,
      title: `${doc.title.slice(0, 42)} (p.${page})`,
    }, 'open the Reader window', setToast);
    if (opened.ok) setToast(opened.value ? `Opened "${doc.title.slice(0, 34)}" in its own window.` : 'The Reader window could not be opened.');
    return;
  }
  const query = new URLSearchParams({
    view: 'pane', kind: 'doc', lib: libraryId, folioLibrary: libraryId, doc: doc.id, page: String(page),
  });
  if (fileId) query.set('file', fileId);
  const win = window.open(
    `/?${query}`,
    '_blank',
    'width=960,height=760'
  );
  setToast(win ? `Opened "${doc.title.slice(0, 34)}" in a new browser window.` : 'The browser blocked the new window. Allow pop-ups for this page and try again.');
}

export async function popOutPortalWindow(doc: DocRecord, page: number) {
  const libraryId = state.activeLibraryId;
  const fileId = activePdfId(doc);
  if (!fileId || !state.docs.includes(doc) || doc.doc_kind !== 'pdf' || !Number.isSafeInteger(page) || page < 1) {
    setToast('Open a saved PDF in the Reader before opening a portal window.');
    return;
  }
  const warning = pdfPageWarning(doc, { page, pdfId: fileId });
  if (warning) return setToast(warning);
  if (isTauriRuntime()) {
    const opened = await desktopStep<boolean>('open_portal_window', {
      portalId: `portal-${libraryId}-${doc.id}-${fileId}-${page}`,
      title: `${doc.title.slice(0, 38)} (p.${page})`,
      targetDocId: doc.id, libraryId, fileId, page,
    }, 'open the portal window', setToast);
    if (opened.ok) setToast(opened.value ? `Opened a portal window on page ${page}.` : 'The portal window could not be opened.');
    return;
  }
  const query = new URLSearchParams({
    view: 'portal', doc: doc.id, lib: libraryId, folioLibrary: libraryId, file: fileId, page: String(page),
  });
  const win = window.open(
    `/?${query}`,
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
    const rep = await invokeDesktopOrThrow<{ ops_applied: number; devices_scanned: number; held_logs?: string[]; skipped_ops?: number }>('sync_cloud_folder_ops');
    state.lastSyncInfo =
      `Synced at ${new Date().toLocaleTimeString()}: applied ${rep.ops_applied} change(s) from ${rep.devices_scanned} device log(s)` +
      syncWaitNote(rep.held_logs?.length ?? 0, rep.skipped_ops ?? 0);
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
    const sum = await invokeDesktopOrThrow<{ ops_applied: number; blobs_transferred: number; held_logs?: string[]; skipped_ops?: number }>(
      'sync_with_lan_peer_addr',
      { libraryId: state.activeLibraryId, peerAddr, pairingCode }
    );
    state.lastSyncInfo =
      `Pulled from ${peerAddr}: applied ${sum.ops_applied} change(s), copied ${sum.blobs_transferred} file(s)` + syncWaitNote(sum.held_logs?.length ?? 0, sum.skipped_ops ?? 0);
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
