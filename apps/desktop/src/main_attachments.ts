// Attachment glue: connects the attachment screens to the app (records, extra details, saves,
// the reader, learned proxies), keeps the per-library attachment index loaded, names files
// saved from the web with the file-name template, and reports web snapshots saved by the
// browser extension.

import { setToast, setToastAction, state } from './app_state';
import { shell } from './app_shell';
import { isTauriRuntime, listenDesktopEvent } from './bridge';
import { promoteBrowserPdf, saveBrowserLibraryNow } from './browser_library';
import { configureAttachmentHost, loadAttachmentIndex } from './attachments_core';
import { nameNewPrimaryFile } from './attachments_ui';
import { rememberRenameStems } from './file_rename_on_edit';
import { pendingNameRound } from './file_rename_plan';

let configured = false;

/** Connects the attachment screens to the app. Called before the first render, so a Reader or
 *  item pane opened while the library is still loading can use them. */
export function configure(): void {
  if (configured) return;
  configured = true;
  configureAttachmentHost({
    libraryId: () => state.activeLibraryId,
    docs: () => state.docs,
    getExtra: (d) => shell.getDocExtra(d),
    saveExtras: () => shell.saveDocExtrasToStorage(),
    promotePdf: promoteBrowserPdf,
    persistDoc: async (d) => {
      if (isTauriRuntime() && state.usingNativeVaultDocs) return shell.persistDocMutation(d);
      const r = await saveBrowserLibraryNow();
      if (!r.saved) setToast(`Not saved in this browser: ${r.reason}`);
      return r.saved;
    },
    hydrate: async () => { await shell.hydrateFromNativeDesktop(true); },
    openInReader: (id) => shell.openDocInReader(id),
    toast: setToast,
    toastAction: setToastAction,
    rerender: () => shell.renderWorkspace(),
    proxies: () => state.connectorProxies,
  });
}

/** Called at start-up and after every desktop hydrate (with the library model). */
export async function syncAttachmentIndex(render = () => shell.renderWorkspace()): Promise<void> {
  configure();
  await loadAttachmentIndex(state.activeLibraryId);
  // The names files carry now, so a later edit of an item's details can rename them.
  rememberRenameStems(state.docs);
  render();
}

// Records saved from the web get their file named once the records are loaded again with
// their file (a PDF that waited for its record arrives a moment after the record).
const pendingNames = new Map<string, number>();
let nameTimer: ReturnType<typeof setTimeout> | null = null;

function nameSoon(ids: string[]): void {
  for (const id of ids) pendingNames.set(id, 0);
  if (nameTimer) clearTimeout(nameTimer);
  nameTimer = setTimeout(nameRound, 2500);
}

function nameRound(): void {
  nameTimer = null;
  const r = pendingNameRound(
    pendingNames,
    (id) => {
      const d = state.docs.find((x) => x.id === id);
      return d ? { hasFile: d.doc_kind !== 'vanilla' } : undefined;
    },
    (id) => {
      const d = state.docs.find((x) => x.id === id);
      return d ? nameNewPrimaryFile(d) : false;
    }
  );
  if (r.named) shell.renderWorkspace();
  if (r.again) nameTimer = setTimeout(nameRound, 2500);
}

/** Desktop: listens for the connector's file events. */
export async function setupAttachmentListeners(): Promise<void> {
  configure();
  if (!isTauriRuntime()) return;
  await listenDesktopEvent<{ doc_ids?: string[] }>('folio://capture-received', (cap) => nameSoon(cap.doc_ids ?? []));
  await listenDesktopEvent<{ docId?: string }>('folio://connector-attachment', (ev) => {
    if (ev.docId) nameSoon([ev.docId]);
  });
  await listenDesktopEvent<{ docId: string; title: string; createdRecord: boolean }>('folio://snapshot-saved', (ev) => {
    setToast(`Saved a web snapshot${ev.title ? ` of "${ev.title.slice(0, 60)}"` : ''}${ev.createdRecord ? ' as a new web page item' : ''}. Open it from the item's Attachments section.`);
    state.selectedDocId = ev.docId;
    void (ev.createdRecord ? shell.hydrateFromNativeDesktop(true) : syncAttachmentIndex());
  });
}
