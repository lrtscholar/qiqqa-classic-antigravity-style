import { describeDesktopError } from './desktop_step';

/**
 * Clipboard writes for user actions. `navigator.clipboard.writeText` can reject (no focus, no
 * permission, insecure context) or be missing, so callers must not claim "copied" before it resolves.
 */
type ClipboardLike = { writeText(text: string): Promise<void> } | undefined;

export type CopyResult = { ok: true } | { ok: false; error: string };

function defaultClipboard(): ClipboardLike {
  return typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
}

const copiedListeners = new Set<(text: string) => void>();

/**
 * Registers a listener called with the text after every successful copyText write (the
 * Clipboard Stack records in-app copies this way). Returns a remover.
 */
export function onTextCopied(cb: (text: string) => void): () => void {
  copiedListeners.add(cb);
  return () => copiedListeners.delete(cb);
}

export async function copyText(text: string, clipboard: ClipboardLike = defaultClipboard()): Promise<CopyResult> {
  if (!clipboard || typeof clipboard.writeText !== 'function') {
    return { ok: false, error: 'this window has no clipboard access' };
  }
  try {
    await clipboard.writeText(text);
    for (const cb of copiedListeners) {
      try {
        cb(text);
      } catch {
        // A listener failing must not turn a successful copy into a reported failure.
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describeDesktopError(err) };
  }
}

/** Copies `text`, then reports `success` only if the clipboard accepted it, or the reason it did not. */
export async function copyTextReporting(
  text: string,
  success: string,
  report: (message: string) => void,
  clipboard: ClipboardLike = defaultClipboard()
): Promise<boolean> {
  const res = await copyText(text, clipboard);
  report(res.ok ? success : `Could not copy to the clipboard: ${res.error}`);
  return res.ok;
}
