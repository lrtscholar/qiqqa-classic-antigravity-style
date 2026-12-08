// Runtime stylesheets without inline <style> elements.
//
// The desktop CSP sets `style-src-elem 'self'`, so a <style> element created at run time is
// blocked. Constructable stylesheets (document.adoptedStyleSheets) are not subject to
// style-src, so suites that build their CSS in code mount it here instead.

const sheets = new Map<string, CSSStyleSheet>();

function canAdopt(): boolean {
  return (
    typeof document !== 'undefined' &&
    typeof CSSStyleSheet !== 'undefined' &&
    'adoptedStyleSheets' in Document.prototype &&
    'replaceSync' in CSSStyleSheet.prototype
  );
}

/** Mounts (or replaces) the stylesheet registered under `id`. */
export function setStyleSheet(id: string, css: string): void {
  if (typeof document === 'undefined') return;
  if (!canAdopt()) {
    // Older WebKit without constructable sheets: fall back to a <style> element.
    let el = document.getElementById(id) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = id;
      document.head.appendChild(el);
    }
    el.textContent = css;
    return;
  }
  let sheet = sheets.get(id);
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheets.set(id, sheet);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  sheet.replaceSync(css);
}

/** Mounts the stylesheet under `id` once; later calls do nothing. */
export function ensureStyleSheet(id: string, css: () => string): void {
  if (sheets.has(id) || (typeof document !== 'undefined' && document.getElementById(id))) return;
  setStyleSheet(id, css());
}

/** True when the stylesheet under `id` is mounted. */
export function hasStyleSheet(id: string): boolean {
  return sheets.has(id) || (typeof document !== 'undefined' && !!document.getElementById(id));
}
