// Tells the desktop connector what the browser extension needs to know about the library: the
// collection selected in the library (Zotero's "selected collection", the default target of the
// extension's picker) and the records marked "not duplicates" (so a title match on them does not
// make a captured item a duplicate). Sent only when it changes.

import { invokeDesktop, isTauriRuntime } from './bridge';
import { notDuplicateIds, onLibraryMarksChange } from './library_marks';

let last = '';
let selected: string | null = null;
let activeLibraryId: string | undefined;
let pending = Promise.resolve();

/**
 * Sends the hints when they differ from what was sent last (desktop app only). Without an
 * argument the last selected collection is kept (after a change to the "not duplicates" list).
 */
export function pushConnectorHints(selectedCollectionId?: string | null, libraryId?: string): void {
  if (libraryId && libraryId !== activeLibraryId) {
    activeLibraryId = libraryId;
    selected = null;
  }
  if (selectedCollectionId !== undefined) selected = selectedCollectionId;
  const current = selected;
  if (!isTauriRuntime()) return;
  const notDuplicateDocIds = [...notDuplicateIds()].sort();
  const sig = `${activeLibraryId ?? ''}#${current ?? ''}#${notDuplicateDocIds.join(',')}`;
  if (sig === last) return;
  last = sig;
  // A background hint: when it fails the extension's picker starts at My library and the
  // duplicate check matches titles as before, which the user can still change in the popup.
  const hints = { libraryId: activeLibraryId, selectedCollectionId: current, notDuplicateDocIds };
  pending = pending.then(async () => {
    await invokeDesktop('connector_set_library_hints', hints);
  });
}

// A change to the marks (here, from the vault or from a sync) is sent at once.
onLibraryMarksChange(() => queueMicrotask(() => pushConnectorHints()));
