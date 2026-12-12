import { describeDesktopError } from './desktop_step';

/**
 * Clipboard writes for user actions. `navigator.clipboard.writeText` can reject (no focus, no
 * permission, insecure context) or be missing, so callers must not claim "copied" before it resolves.
 */
type ClipboardLike = { writeText(text: string): Promise<void> } | undefined;

export type CopyResult = { ok: true } | { ok: false; error: string };

/** During a user copy event the plain text remains available to other apps.
 * A random, opaque token lets a local editor identify its own last selection
 * without putting library ids or private citation data on the clipboard. */
export function copySelectionWithToken(event: ClipboardEvent, text: string, type: string, token: string) {
  if (!event.isTrusted || !event.clipboardData || event.defaultPrevented) return false;
  try {
    event.clipboardData.setData('text/plain', text);
    event.clipboardData.setData(type, token);
    event.preventDefault();
    return true;
  } catch {
    // A platform that rejects custom formats can still copy the selection natively.
    return false;
  }
}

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

type RichClipboardLike =
  | {
      write?(items: ClipboardItem[]): Promise<void>;
      writeText(text: string): Promise<void>;
    }
  | undefined;

/**
 * Copies rich text (HTML) with a plain-text alternative, so word processors paste formatting and
 * plain editors get text. Falls back to plain text where rich clipboard writes are unavailable;
 * `rich` in the result says which happened.
 */
export async function copyRichText(
  html: string,
  text: string,
  clipboard: RichClipboardLike = defaultClipboard() as RichClipboardLike
): Promise<CopyResult & { rich?: boolean }> {
  const canRich = !!clipboard && typeof clipboard.write === 'function' && typeof ClipboardItem !== 'undefined';
  if (!canRich) return copyText(text, clipboard);
  try {
    await clipboard!.write!([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      }),
    ]);
    for (const cb of copiedListeners) {
      try {
        cb(text);
      } catch {
        // A listener failing must not turn a successful copy into a reported failure.
      }
    }
    return { ok: true, rich: true };
  } catch {
    // Some webviews refuse rich writes; plain text still helps.
    return copyText(text, clipboard);
  }
}
