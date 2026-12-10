/**
 * The one way to open a web page outside the app.
 *
 * The desktop shell (WKWebView on macOS, WebView2 on Windows) does not open new browser windows
 * from a `_blank` window.open call or from `<a target="_blank">`, so those clicks could do
 * nothing. Under Tauri the link goes to the opener plugin, whose capability only allows http(s)
 * URLs; in the browser build it opens a new tab with noopener. Failures are reported in words.
 *
 * tests/unit/open_external.test.ts bans `window.open` everywhere else except the listed
 * same-app windows (pop-out panes, portals, split views, print previews).
 */
import { isTauriRuntime, invokeDesktopOrThrow } from './bridge';

type Reporter = (message: string) => void;

let reporter: Reporter = (message) => console.warn(`[Folio] ${message}`);

/** The status bar registers itself here so every failure reaches the person. */
export function setOpenExternalReporter(report: Reporter) {
  reporter = report;
}

function parseExternalHttpUrl(url: string | null | undefined): URL | null {
  if (!url) return null;
  const raw = String(url).trim();
  // Browsers ignore control characters and spaces inside a scheme ("ht\ttps:").
  const scheme = raw.replace(/[\u0000- ]/g, '').toLowerCase();
  if (!/^https?:\/\/[^/]/.test(scheme)) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

function hasUrlCredentials(url: URL): boolean {
  return Boolean(url.username || url.password);
}

/** Returns an absolute http(s) address without credentials, or ''. */
export function externalHttpUrl(url: string | null | undefined): string {
  const parsed = parseExternalHttpUrl(url);
  return parsed && !hasUrlCredentials(parsed) ? parsed.href : '';
}

/**
 * Opens an http(s) page in the default browser. Resolves to true when the request was handed
 * over, false (after reporting why) when it was refused or failed.
 */
export async function openExternal(url: string | null | undefined, report: Reporter = reporter): Promise<boolean> {
  const href = externalHttpUrl(url);
  if (!href) {
    report('Only http and https addresses without a username or password can be opened in the browser.');
    return false;
  }
  if (isTauriRuntime()) {
    try {
      await invokeDesktopOrThrow('plugin:opener|open_url', { url: href });
      return true;
    } catch (err) {
      const why = err instanceof Error ? err.message : typeof err === 'string' ? err : JSON.stringify(err);
      report(`Could not open ${href} in your browser: ${(why || 'unknown error').slice(0, 200)}`);
      return false;
    }
  }
  // noopener makes window.open return null even on success, so a blocked pop-up cannot be
  // detected here; browsers show their own pop-up notice in that case.
  window.open(href, '_blank', 'noopener,noreferrer');
  return true;
}

let linkHandlerInstalled = false;

/**
 * Refuses links with credentials in either build.
 * Under Tauri, routes clicks on http(s) links that would open a new window (target="_blank") or
 * leave the app (another origin) through openExternal: the webview ignores the first and the
 * second would replace the app. Links aimed at a named iframe are left alone. The browser build
 * keeps its normal behaviour.
 */
export function installExternalLinkHandler(doc: Document = document) {
  if (linkHandlerInstalled) return;
  linkHandlerInstalled = true;
  // Plain, modifier (Ctrl/Shift/Meta) and middle clicks all route through openExternal, so the
  // webview never opens a second app window or silently drops the click.
  const handle = (event: MouseEvent) => {
    if (event.defaultPrevented || (event.button !== 0 && event.button !== 1)) return;
    const target = event.target instanceof Element ? event.target : null;
    const anchor = target?.closest<HTMLAnchorElement>('a[href]');
    if (!anchor) return;
    const destination = parseExternalHttpUrl(anchor.href);
    if (destination && hasUrlCredentials(destination)) {
      event.preventDefault();
      reporter('Links containing a username or password cannot be opened.');
      return;
    }
    if (!isTauriRuntime() || anchor.hasAttribute('download')) return;
    const href = externalHttpUrl(anchor.getAttribute('href'));
    if (!href) return;
    const frame = anchor.target;
    if (frame && frame !== '_blank' && frame !== '_self' && frame !== '_top') return; // a named iframe
    // Same-origin pages are app pages: leave them to the app unless the link asks for a new window.
    if (frame !== '_blank' && new URL(href).origin === window.location.origin) return;
    event.preventDefault();
    void openExternal(href);
  };
  doc.addEventListener('click', handle, true);
  doc.addEventListener('auxclick', handle, true);
}
