// Attachment glue: connects the attachment screens to the app (records, extra details, saves,
// the reader, learned proxies), keeps the per-library attachment index loaded, names files
// saved from the web with the file-name template, and reports web snapshots saved by the
// browser extension.

import { setToast, state } from './app_state';
import { shell } from './app_shell';
import { isTauriRuntime, listenDesktopEvent } from './bridge';
import { saveBrowserLibraryNow } from './browser_library';
import { configureAttachmentHost, loadAttachmentIndex } from './attachments_core';
import { nameNewPrimaryFile } from './attachments_ui';

let configured = false;

function configure(): void {
  if (configured) return;
  configured = true;
  configureAttachmentHost({
    libraryId: () => state.activeLibraryId,
    docs: () => state.docs,
    getExtra: (d) => shell.getDocExtra(d),
    saveExtras: () => shell.saveDocExtrasToStorage(),
    persistDoc: async (d) => {
      if (isTauriRuntime() && state.usingNativeVaultDocs) return shell.persistDocMutation(d);
      const r = await saveBrowserLibraryNow();
      if (!r.saved) setToast(`Not saved in this browser: ${r.reason}`);
      return r.saved;
    },
    hydrate: () => shell.hydrateFromNativeDesktop(true),
    openInReader: (id) => shell.openDocInReader(id),
    toast: setToast,
    rerender: () => shell.renderWorkspace(),
    proxies: () => state.connectorProxies,
  });
}

/** Called at start-up and after every desktop hydrate (with the library model). */
export async function syncAttachmentIndex(): Promise<void> {
  configure();
  await loadAttachmentIndex(state.activeLibraryId);
  shell.renderWorkspace();
}

// Records saved from the web get their file named once the records are loaded again.
const pendingNames = new Set<string>();
let nameTimer: ReturnType<typeof setTimeout> | null = null;

function nameSoon(ids: string[]): void {
  for (const id of ids) pendingNames.add(id);
  if (nameTimer) clearTimeout(nameTimer);
  nameTimer = setTimeout(() => {
    nameTimer = null;
    let n = 0;
    for (const id of [...pendingNames]) {
      const doc = state.docs.find((d) => d.id === id);
      if (!doc) continue;
      pendingNames.delete(id);
      if (nameNewPrimaryFile(doc)) n++;
    }
    if (n) shell.renderWorkspace();
  }, 2500);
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
