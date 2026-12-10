// Output for rendered citations: copy (rich text + plain), save as a file and print.

import { desktopStep, isTauriRuntime, pickNativeSavePath, triggerBrowserDownload } from './bridge';
import { copyRichText, copyText } from './copy_text';
import { html, rawHtml, setHtml } from './html_util';
import type { RenderedPiece } from './csl_render';

/** Copies rendered pieces (one per line); rich text when `asHtml`. Reports the outcome. */
export async function copyPieces(pieces: RenderedPiece[], asHtml: boolean, what: string, report: (m: string) => void): Promise<boolean> {
  if (pieces.length === 0) {
    report('Nothing to copy.');
    return false;
  }
  const text = pieces.map((p) => p.text).join('\n');
  const markup = html`${pieces.map((p) => html`<div class="csl-entry">${rawHtml(p.html)}</div>`)}`.toString();
  const res = asHtml ? await copyRichText(markup, text) : await copyText(text);
  if (!res.ok) {
    report(`Could not copy to the clipboard: ${res.error}`);
    return false;
  }
  const rich = 'rich' in res && res.rich;
  report(`Copied ${what}${asHtml && !rich ? ' as plain text (this window does not accept rich text)' : ''}.`);
  return true;
}

/** Saves text through the native save dialog (desktop) or as a download (browser). */
export async function saveTextOutput(opts: {
  title: string;
  fileName: string;
  ext: string;
  mime: string;
  content: string;
  report: (m: string) => void;
}): Promise<boolean> {
  if (isTauriRuntime()) {
    const path = await pickNativeSavePath({ title: opts.title, defaultPath: opts.fileName, extensions: [opts.ext] });
    if (!path) return false;
    const res = await desktopStep<number>('write_text_file', { outputPath: path, content: opts.content }, 'save the file', opts.report);
    if (res.ok) opts.report(`Saved ${path}.`);
    return res.ok;
  }
  triggerBrowserDownload(opts.fileName, new TextEncoder().encode(opts.content), opts.mime);
  opts.report(`Downloaded ${opts.fileName}.`);
  return true;
}

/** Prints the pieces on their own (the rest of the window is hidden while printing). */
export function printPieces(pieces: RenderedPiece[], hangingIndent: boolean): void {
  document.getElementById('cite-print-root')?.remove();
  const root = document.createElement('div');
  root.id = 'cite-print-root';
  if (hangingIndent) root.classList.add('cite-hanging');
  setHtml(root, html`${pieces.map((p) => html`<div class="csl-entry">${rawHtml(p.html)}</div>`)}`);
  document.body.appendChild(root);
  document.body.classList.add('cite-printing');
  const done = () => {
    document.body.classList.remove('cite-printing');
    root.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
  // Some webviews never fire afterprint; print() blocks until the dialog closes, so clean up now too.
  window.setTimeout(done, 0);
}
