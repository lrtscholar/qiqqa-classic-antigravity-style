// Folio Studio capture: a web snapshot of the page the user is looking at, made only when they
// press "Save snapshot". The page's current DOM is written out as one HTML file: scripts,
// frames, plug-ins and event handlers are left out, the page's own stylesheets are copied into
// a <style> element where the browser lets the page read them, and images are inlined as
// data: URLs until a size budget is spent (the rest are dropped, since the snapshot viewer
// loads nothing from the network). Folio Studio cleans the file again before storing it.
// Written from scratch for Folio Studio (MIT OR Apache-2.0).

(function (root) {
  const FC = (root.FolioCapture = root.FolioCapture || {});

  const LIMITS = {
    /** The whole file; Folio Studio refuses snapshots over 24 MB. */
    total: 20 * 1048576,
    /** All inlined images together. */
    images: 12 * 1048576,
    /** One image. */
    image: 3 * 1048576,
    /** How many images are fetched at most. */
    imageCount: 150,
  };

  // Left out with everything inside them.
  const SKIP = new Set(['script', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'template', 'portal', 'base', 'link', 'dialog', 'canvas', 'video', 'audio', 'source', 'track']);
  const VOID = new Set(['area', 'br', 'col', 'hr', 'img', 'input', 'meta', 'param', 'wbr']);
  const RAW_TEXT = new Set(['style', 'title', 'textarea']);
  const URL_ATTR = new Set(['href', 'src', 'action', 'background', 'poster', 'cite']);

  function escText(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function escAttr(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  function isElement(node) {
    return !!node && typeof node.getAttribute === 'function' && typeof node.localName === 'string';
  }

  /** `href` made absolute against the page address; '' for anything but http(s) and mailto. */
  function absolute(href, base) {
    const v = String(href || '').trim();
    if (!v || v.startsWith('#')) return v;
    try {
      const u = new URL(v, base);
      return /^(https?|mailto):$/.test(u.protocol) ? u.href : '';
    } catch (_) {
      return '';
    }
  }

  /** The address an <img> shows: the chosen srcset candidate when the browser knows it. */
  function imageSource(el, base) {
    const current = typeof el.currentSrc === 'string' && el.currentSrc ? el.currentSrc : '';
    if (current) return absolute(current, base);
    const src = el.getAttribute('src');
    if (src && !/^data:/i.test(src)) return absolute(src, base);
    const set = el.getAttribute('srcset');
    if (set) {
      const first = set.split(',')[0].trim().split(/\s+/)[0];
      return absolute(first, base);
    }
    return '';
  }

  /** Image addresses on the page, in page order, without repeats, at most `LIMITS.imageCount`. */
  FC.snapshotImageUrls = function (doc, base) {
    const out = [];
    const seen = new Set();
    for (const el of doc.querySelectorAll('img')) {
      const u = imageSource(el, base);
      if (!u || !/^https?:/.test(u) || seen.has(u)) continue;
      seen.add(u);
      out.push(u);
      if (out.length >= LIMITS.imageCount) break;
    }
    return out;
  };

  /**
   * Fetches images in page order until the budget is spent. `fetchImage(url)` resolves to
   * `{ dataUrl, bytes }` or null. Returns the inlined map and how many images were left out.
   */
  FC.inlineImages = async function (urls, fetchImage, limits) {
    const lim = Object.assign({}, LIMITS, limits || {});
    const map = new Map();
    let spent = 0;
    let skipped = 0;
    for (const u of urls) {
      if (spent >= lim.images) {
        skipped += 1;
        continue;
      }
      let got = null;
      try {
        got = await fetchImage(u, Math.min(lim.image, lim.images - spent));
      } catch (_) {
        got = null;
      }
      if (!got || !/^data:image\//i.test(got.dataUrl) || /^data:image\/svg/i.test(got.dataUrl) || got.bytes > lim.image || spent + got.bytes > lim.images) {
        skipped += 1;
        continue;
      }
      map.set(u, got.dataUrl);
      spent += got.bytes;
    }
    return { map, bytes: spent, skipped };
  };

  function keepAttr(name, value) {
    if (name.startsWith('on')) return false;
    if (name === 'srcset' || name === 'sizes' || name === 'srcdoc' || name === 'formaction' || name === 'http-equiv' || name === 'ping' || name === 'integrity' || name === 'nonce') return false;
    if (/^\s*(javascript|vbscript):/i.test(value)) return false;
    return true;
  }

  /**
   * Writes the page out as one HTML document. `opts`: `base` (page address), `images` (Map of
   * address to data: URL), `css` (stylesheet text to add), `title`.
   */
  FC.serializeSnapshot = function (doc, opts) {
    const o = opts || {};
    const base = o.base || '';
    const images = o.images || new Map();
    const parts = [];
    const walk = (node) => {
      if (!isElement(node)) {
        if (node && node.nodeType === 8) return;
        const t = node && node.textContent != null ? node.textContent : '';
        if (t) parts.push(escText(t));
        return;
      }
      const name = node.localName.toLowerCase();
      if (SKIP.has(name) || name.includes(':')) return;
      if (name === 'meta' && !node.hasAttribute('charset')) return;
      let attrs = '';
      for (const a of node.getAttributeNames()) {
        const n = a.toLowerCase();
        let v = node.getAttribute(a) || '';
        if (!keepAttr(n, v)) continue;
        if (name === 'img' && n === 'src') continue;
        if (n === 'style' && /expression\s*\(|url\s*\(\s*['"]?\s*(javascript|vbscript):/i.test(v)) continue;
        if (URL_ATTR.has(n)) {
          v = absolute(v, base);
          if (!v) continue;
        }
        attrs += ` ${n}="${escAttr(v)}"`;
      }
      if (name === 'img') {
        const src = images.get(imageSource(node, base));
        if (src) attrs += ` src="${escAttr(src)}"`;
      }
      if (name === 'meta') {
        parts.push('<meta charset="utf-8">');
        return;
      }
      parts.push(`<${name}${attrs}>`);
      if (VOID.has(name)) return;
      if (RAW_TEXT.has(name)) {
        const t = String(node.textContent || '');
        parts.push(name === 'style' ? t.replace(/<\/style/gi, '<\\/style') : escText(t));
      } else {
        for (const c of node.childNodes || []) walk(c);
      }
      parts.push(`</${name}>`);
    };
    const html = doc.documentElement || (doc.children && doc.children[0]);
    if (!html) return '';
    walk(html);
    let out = `<!DOCTYPE html>\n${parts.join('')}`;
    const extra = [];
    if (!/<meta charset=/i.test(out)) extra.push('<meta charset="utf-8">');
    if (o.css) extra.push(`<style data-folio-snapshot-css>${String(o.css).replace(/<\/style/gi, '<\\/style')}</style>`);
    if (extra.length) {
      const m = /<head(\s[^>]*)?>/i.exec(out);
      if (m) out = out.slice(0, m.index + m[0].length) + extra.join('') + out.slice(m.index + m[0].length);
      else out = out.replace(/<html(\s[^>]*)?>/i, (h) => `${h}<head>${extra.join('')}</head>`);
    }
    return out;
  };

  /** The text of the page's linked stylesheets the page may read (other sites' are skipped). */
  FC.readableStyleText = function (doc) {
    let css = '';
    let unreadable = 0;
    for (const sheet of Array.from(doc.styleSheets || [])) {
      const owner = sheet.ownerNode;
      if (!owner || String(owner.localName).toLowerCase() !== 'link') continue;
      try {
        css += `${Array.from(sheet.cssRules || [], (r) => r.cssText).join('\n')}\n`;
      } catch (_) {
        unreadable += 1;
      }
    }
    return { css, unreadable };
  };

  /** The page's DOI from its citation tags, when it names one. */
  FC.snapshotDoi = function (doc) {
    for (const sel of ['meta[name="citation_doi"]', 'meta[name="dc.identifier"]', 'meta[name="DC.identifier"]', 'meta[name="prism.doi"]']) {
      const el = doc.querySelector(sel);
      const doi = el && FC.cleanDoi ? FC.cleanDoi(el.getAttribute('content') || '') : '';
      if (doi) return doi;
    }
    return '';
  };

  FC.SNAPSHOT_LIMITS = LIMITS;
})(typeof globalThis !== 'undefined' ? globalThis : self);
