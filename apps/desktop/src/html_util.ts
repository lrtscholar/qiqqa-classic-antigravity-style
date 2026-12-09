// Leaf HTML helpers with no app imports, so any module (including shell-core) can use them
// without creating an import cycle.

/** Escapes text for use in HTML element content and in quoted attribute values. */
export function escapeHtml(s: string | number | null | undefined): string {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('`', '&#96;');
}

/**
 * Markup that is already safe to insert. Only `html` and `rawHtml` make one, so a plain
 * string can never pass as markup by accident.
 */
export class SafeHtml {
  readonly #markup: string;
  constructor(markup: string, token: symbol) {
    if (token !== MINT) throw new Error('Use html`` or rawHtml() to build SafeHtml');
    this.#markup = markup;
  }
  toString(): string {
    return this.#markup;
  }
}

const MINT = Symbol('SafeHtml');

/** Values an `html` template accepts. Arrays are joined with no separator. */
export type HtmlValue = SafeHtml | string | number | boolean | null | undefined | readonly HtmlValue[];

function renderValue(v: HtmlValue): string {
  if (v instanceof SafeHtml) return v.toString();
  if (Array.isArray(v)) return v.map(renderValue).join('');
  if (v === null || v === undefined || v === false || v === true) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  return escapeHtml(String(v));
}

/**
 * Tagged template that escapes every interpolated value unless it is already `SafeHtml`.
 * Nest `html` templates for inner markup and pass arrays from `.map()` directly (no
 * `.join('')`, which would turn the parts back into escaped text).
 *
 *   setHtml(el, html`<li title="${title}">${title}</li>`)
 *
 * `true`, `false`, `null` and `undefined` render as nothing, so `${cond && html`...`}` works.
 */
export function html(strings: TemplateStringsArray, ...values: HtmlValue[]): SafeHtml {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += renderValue(values[i]) + strings[i + 1];
  return new SafeHtml(out, MINT);
}

/**
 * Marks markup built by trusted app code (such as an icon or toolbar-button builder) as
 * safe. Never pass text that came from a document, an import, a peer or the network.
 */
export function rawHtml(markup: string): SafeHtml {
  return new SafeHtml(markup, MINT);
}

/** Replaces an element's content with safe markup. */
export function setHtml(el: Element, markup: SafeHtml): void {
  el.innerHTML = markup.toString();
}

/**
 * Returns `url` if it is safe to put in `href` or `src`, otherwise ''. Allows http(s),
 * mailto, page-relative links and in-page anchors, plus `data:image/...` and `blob:` when
 * `allowImageData` is set. Blocks `javascript:`, `vbscript:`, other `data:` URLs and
 * anything else. Escape the result (html`` does this) before inserting it.
 */
export function safeUrl(url: string | null | undefined, allowImageData = false): string {
  if (!url) return '';
  const u = String(url).trim();
  // Browsers ignore tabs, newlines and other controls inside a scheme ("java\tscript:").
  const scheme = u.replace(/[\u0000- ]/g, '').toLowerCase();
  if (/^https?:\/\//.test(scheme) || scheme.startsWith('mailto:')) return u;
  if (allowImageData && (/^data:image\/(png|jpe?g|gif|webp|bmp|avif);/.test(scheme) || scheme.startsWith('blob:'))) {
    return u;
  }
  // No scheme at all: a relative path, a query or an anchor.
  if (!/^[a-z][a-z0-9+.-]*:/.test(scheme) && !scheme.startsWith('//')) return u;
  return '';
}

/** "#rrggbb" to an rgba() string for inline styles. */
export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  // Only a malformed colour falls back to the default sky blue; a 00 channel is a real zero.
  if (!/^[0-9a-f]{6}$/i.test(clean)) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
