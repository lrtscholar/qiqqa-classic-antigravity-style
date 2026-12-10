// Folio Studio capture: result lists over several pages. The user asks for the next page, or
// for all pages, in the popup; the next-page link of each page is followed one page at a time
// with the same pauses as a batch save, until there is no next page, the batch limit is
// reached, the user presses Stop, or the site limits or challenges the requests.
// Written from scratch for Folio Studio (MIT OR Apache-2.0).

(function (root) {
  const FC = (root.FolioCapture = root.FolioCapture || {});

  /** Most result pages read in one go (with the batch limit of 500 items, more never helps). */
  FC.MAX_RESULT_PAGES = 50;

  const NEXT_TEXT = /^(next|next page|next results|more results|›|»|>|→|next\s*[›»>→])$/i;

  function sameDoc(a, b) {
    return String(a || '').split('#')[0] === String(b || '').split('#')[0];
  }

  /**
   * The address of the next page of a result list: an adapter's own `nextPage(doc, url)` when it
   * has one, else `rel="next"`, else a link labelled "Next" (text, aria-label or title). Only
   * http(s) links on the same site that lead to another page count.
   */
  FC.nextPageUrl = function (doc, url, adapter) {
    const origin = FC.originOf(url);
    const ok = (href) => {
      const abs = FC.absUrl(href, url);
      return abs && FC.originOf(abs) === origin && !sameDoc(abs, url) ? abs : '';
    };
    if (adapter && typeof adapter.nextPage === 'function') {
      try {
        const own = adapter.nextPage(doc, url);
        if (own) return ok(own);
      } catch (_) {
        // The adapter could not read this page's pager: fall back to the generic links.
      }
    }
    for (const el of doc.querySelectorAll('link[rel~="next"][href], a[rel~="next"][href]')) {
      const u = ok(el.getAttribute('href'));
      if (u) return u;
    }
    for (const a of doc.querySelectorAll('a[href]')) {
      if (a.getAttribute('aria-disabled') === 'true' || /(^|\s)disabled(\s|$)/.test(a.getAttribute('class') || '')) continue;
      const label = [FC.text(a), a.getAttribute('aria-label') || '', a.getAttribute('title') || ''].map((t) => t.trim()).find((t) => NEXT_TEXT.test(t));
      if (!label) continue;
      const u = ok(a.getAttribute('href'));
      if (u) return u;
    }
    return '';
  };

  /** Adds `more` to `items`, skipping keys already there. Returns how many were new. */
  FC.mergePageItems = function (items, more) {
    const seen = new Set(items.map((i) => i.key));
    let added = 0;
    for (const it of more || []) {
      if (!it || seen.has(it.key)) continue;
      seen.add(it.key);
      items.push(it);
      added += 1;
    }
    return added;
  };

  /**
   * Reads further result pages. `state` is {items, pages, next}; `load(url)` returns
   * {items, next} for one page (or throws, with code 'challenge' or 'throttle' when the site
   * pushes back). `all` keeps going until the end; otherwise one page is read. Waits a paced,
   * jittered gap before every page. Returns why it stopped: 'one', 'end', 'cap', 'limit',
   * 'stopped', 'empty', 'challenge', 'throttle' or 'error' (with `error`).
   */
  FC.walkPages = async function (state, o) {
    const pacing = o.pacing && o.pacing.minMs >= 0 ? o.pacing : { minMs: 1000, maxMs: 2000 };
    const maxPages = o.maxPages || FC.MAX_RESULT_PAGES;
    for (;;) {
      if (!state.next) return { why: 'end' };
      if (state.items.length >= o.cap) return { why: 'cap' };
      if (state.pages >= maxPages) return { why: 'limit' };
      if (o.shouldStop && o.shouldStop()) return { why: 'stopped' };
      await o.wait(FC.jitter(pacing.minMs, Math.max(pacing.minMs, pacing.maxMs)));
      if (o.shouldStop && o.shouldStop()) return { why: 'stopped' };
      let got;
      try {
        got = await o.load(state.next);
      } catch (err) {
        const code = err && (err.code === 'challenge' || err.code === 'throttle') ? err.code : 'error';
        return { why: code, error: (err && err.message) || String(err) };
      }
      const added = FC.mergePageItems(state.items, (got && got.items) || []);
      state.pages += 1;
      state.next = (got && got.next) || '';
      if (o.onPage) o.onPage(state, added);
      if (!added) return { why: 'empty' };
      if (!o.all) return { why: state.next ? 'one' : 'end' };
    }
  };

  /** The popup's line for a walk that stopped. */
  FC.walkStopText = function (res, state, cap) {
    const pages = `${state.pages} page${state.pages === 1 ? '' : 's'}, ${state.items.length} results`;
    switch (res.why) {
      case 'one':
        return `${pages} loaded.`;
      case 'end':
        return `${pages} loaded. That was the last page.`;
      case 'cap':
        return `${pages} loaded. Stopped at the batch limit of ${cap} items (Settings).`;
      case 'limit':
        return `${pages} loaded. Stopped after ${FC.MAX_RESULT_PAGES} pages; save these first.`;
      case 'stopped':
        return `${pages} loaded. Stopped by you.`;
      case 'empty':
        return `${pages} loaded. The next page showed no new results that Folio can read (some sites build their pages in the browser); open it in this tab to save from there.`;
      case 'challenge':
        return `${pages} loaded. The site asked for a robot check, so Folio stopped. Complete it in the tab yourself before loading more.`;
      case 'throttle':
        return `${pages} loaded. The site is limiting requests (${res.error}), so Folio stopped. Try again in a few minutes.`;
      default:
        return `${pages} loaded. The next page could not be read (${res.error || 'unknown error'}).`;
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
