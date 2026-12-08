// Browser build only: registers the service worker that keeps the app shell available offline,
// and opens PDFs the operating system hands to the installed app (File Handling API).

import { isTauriRuntime } from './bridge';

export function registerBrowserAppShell(onFiles: (files: File[]) => void): void {
  if (isTauriRuntime() || typeof navigator === 'undefined') return;
  if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => {
      // A failed registration only means no offline copy; the app itself works the same.
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => undefined);
    });
  }
  const lq = (window as unknown as { launchQueue?: { setConsumer: (cb: (p: { files?: { getFile: () => Promise<File> }[] }) => void) => void } }).launchQueue;
  lq?.setConsumer(async (params) => {
    const handles = params.files ?? [];
    if (!handles.length) return;
    const files = await Promise.all(handles.map((h) => h.getFile()));
    onFiles(files);
  });
}
