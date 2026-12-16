// Tauri gives each onCloseRequested listener a separate veto. A listener
// which returns without preventing its own event destroys the window, even
// if another listener vetoed the same request. Own exactly one subscription.
import { isTauriRuntime } from './bridge';
import { reportLocalStoreProblem } from './local_store';

type Priority = 'saving' | 'draft' | 'form';
interface Editor {
  pending: () => boolean;
  review: () => void;
  priority: Priority;
}
const editors = new Set<Editor>();
let release: (() => void) | undefined;
let registering = false;

function requestClose(event: { preventDefault: () => void }): void {
  let selected: Editor | undefined;
  try {
    // A form already on screen takes precedence. An untouched form cannot
    // override a draft elsewhere. Only one editor opens recovery at a time.
    for (const priority of ['form', 'draft', 'saving']) {
      selected = [...editors].find((entry) => entry.priority === priority && entry.pending());
      if (selected) break;
    }
    if (!selected) return;
    event.preventDefault();
    // A modal HTML dialog makes every shell form and recovery control inert.
    // Leave other editors open and honor the existing form/draft priority.
    document.querySelector<HTMLDialogElement>('dialog.ff-room[open]')?.close();
    if (selected.priority !== 'form' && document.querySelector('.qiqqa-modal-backdrop')) {
      reportLocalStoreProblem('Close the open dialog to review unsaved work before exiting.');
      return;
    }
    selected.review();
  } catch {
    event.preventDefault();
    reportLocalStoreProblem('Check your unsaved work before closing Folio. The review could not open.');
  }
}

async function register(): Promise<void> {
  if (registering || release || !editors.size) return;
  registering = true;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    if (!editors.size) return;
    const off = await getCurrentWindow().onCloseRequested(requestClose);
    if (editors.size) release = off;
    else off();
  } catch {
    if (editors.size) reportLocalStoreProblem('Desktop close protection is unavailable. Save or copy your work before closing Folio.');
  } finally {
    registering = false;
  }
}

/** Register a live predicate, not a snapshot taken when a dialog opened. */
export function guardNativeClose(pending: () => boolean, review: () => void, priority: Priority = 'draft'): () => void {
  if (!isTauriRuntime()) return () => {};
  const editor = { pending, review, priority };
  editors.add(editor);
  void register();
  return () => {
    editors.delete(editor);
    if (editors.size) return;
    release?.();
    release = undefined;
  };
}

/** An editor with in-place recovery needs only a close warning until its
 * existing controls have finished the save or resolved the conflict. */
export function nativeSaveWarning(message: string, pending: () => boolean): () => void {
  let stop: (() => void) | undefined;
  return () => {
    if (pending()) {
      stop ??= guardNativeClose(pending, () => reportLocalStoreProblem(message), 'saving');
    } else {
      stop?.();
      stop = undefined;
    }
  };
}
