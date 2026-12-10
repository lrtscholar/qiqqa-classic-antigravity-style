// Folio Studio capture: shared helpers and the site adapter registry.
// Plain script (no modules) so it loads as a content script, in the service worker through
// importScripts, and in Node unit tests; everything hangs off globalThis.FolioCapture.
// Written from scratch for Folio Studio (MIT OR Apache-2.0); no third-party code.

(function (root) {
  const FC = (root.FolioCapture = root.FolioCapture || {});

  FC.DOI_RE = /\b(10\.\d{4,9}\/[^\s"'<>]+)/i;

  /** decodeURIComponent that keeps the raw text when it holds a stray "%" (it would throw). */
  FC.safeDecode = function (s) {
    try {
      return decodeURIComponent(s);
    } catch (_) {
      return s;
    }
  };

  /** The DOI in `raw` (a bare DOI, doi: form or resolver URL), without trailing punctuation. */
  FC.cleanDoi = function (raw) {
    const m = FC.DOI_RE.exec(String(raw || '').replace(/^\s*(doi:\s*|https?:\/\/(dx\.)?doi\.org\/)/i, ''));
    return m ? m[1].replace(/[.,;:)\]}>]+$/, '') : '';
  };

  /** Lower-case title without accents or punctuation, for duplicate checks. */
  FC.normTitle = function (t) {
    return String(t || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  /** A four-digit year from 1000 to 2999 in `raw`, or null. */
  FC.yearOf = function (raw) {
    const m = /(1\d{3}|2\d{3})/.exec(String(raw == null ? '' : raw));
    return m ? Number(m[1]) : null;
  };

  /** Collapses whitespace and trims. */
  FC.squash = function (s) {
    return String(s == null ? '' : s)
      .replace(/\s+/g, ' ')
      .trim();
  };

  /** Text of an element (or ''), whitespace collapsed. */
  FC.text = function (el) {
    return el ? FC.squash(el.textContent) : '';
  };

  /** `href` resolved against `base`, or '' when it is not an http(s) URL. */
  FC.absUrl = function (href, base) {
    if (!href) return '';
    try {
      const u = new URL(href, base);
      return /^https?:$/.test(u.protocol) ? u.href : '';
    } catch (_) {
      return '';
    }
  };

  /** Random delay in [minMs, maxMs]. */
  FC.jitter = function (minMs, maxMs, rnd) {
    const r = typeof rnd === 'number' ? rnd : Math.random();
    return Math.round(minMs + (maxMs - minMs) * r);
  };

  /** URL-safe base64 (no padding) of an ASCII/UTF-8 string. */
  FC.base64Url = function (s) {
    const bytes = new TextEncoder().encode(String(s));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };

  /** Query parameter `name` of `url`, or ''. */
  FC.param = function (url, name) {
    try {
      return new URL(url).searchParams.get(name) || '';
    } catch (_) {
      return '';
    }
  };

  // Signs that a site answered with a robot check or a block page instead of content. Folio
  // never tries to pass these: the job pauses and the user deals with the page in the tab.
  const CAPTCHA_WIDGET = /g-recaptcha|h-captcha|hcaptcha\.com\/1\/api/i;
  const CHALLENGE_MARKERS = [
    /\/cdn-cgi\/challenge-platform\/|cf-chl-|cf_chl_/i,
    /unusual traffic from your computer/i,
    /id=["']?gs_captcha/i,
    /please verify you are (a )?human|are you a robot\??</i,
    /px-captcha|captcha-delivery\.com/i,
  ];

  /** True when a response is a robot check or block page (a person has to act), not content. */
  FC.isChallenge = function (res) {
    if (!res) return false;
    if (/\/sorry\/|\/captcha|validate\.perfdrive|\/cdn-cgi\/challenge/i.test(String(res.url || ''))) return true;
    if ((res.status === 403 || res.status === 429 || res.status === 503 || res.status === 200) && res.text) {
      const text = String(res.text);
      const head = text.slice(0, 40000);
      if (CHALLENGE_MARKERS.some((re) => re.test(head))) return true;
      // A captcha widget alone is common on ordinary pages (comment forms); it counts only on a
      // short page or an error answer, which is what a block page looks like.
      return CAPTCHA_WIDGET.test(head) && (res.status !== 200 || text.length < 30000);
    }
    return false;
  };

  /**
   * True when a response (that is not a robot check) means the site is limiting requests:
   * 429 Too Many Requests, 503 Service Unavailable, or 403 Forbidden without a robot check
   * (how many library databases answer while they lock an account out). The job then backs
   * off and pauses after several in a row instead of moving on to the next item.
   */
  FC.isThrottle = function (res) {
    return !!res && (res.status === 429 || res.status === 503 || res.status === 403) && !FC.isChallenge(res);
  };

  /**
   * True when an error means the site pushes back on the whole session: a robot check, or a
   * rate limit (429/503). A 403 is not: many sites refuse one record the user has no access to
   * while the rest load, so adapters try their next source for it, and the job counts it as one
   * of that item's tries.
   */
  FC.isPushBack = function (err) {
    return !!err && (err.code === 'challenge' || (err.code === 'throttle' && err.status !== 403));
  };

  /** Error thrown when a site limits requests: the job waits longer, then pauses. */
  class ThrottleError extends Error {
    constructor(status, retryAfterMs) {
      super(`the site answered HTTP ${status} (it is limiting requests)`);
      this.name = 'ThrottleError';
      this.code = 'throttle';
      this.status = status;
      this.retryAfterMs = retryAfterMs || 0;
    }
  }
  FC.ThrottleError = ThrottleError;

  /**
   * Retry-After header value (seconds or an HTTP date) as milliseconds from `now`; 0 when
   * absent or unreadable.
   */
  FC.retryAfterMs = function (value, now) {
    const v = String(value || '').trim();
    if (!v) return 0;
    if (/^\d+$/.test(v)) return Number(v) * 1000;
    const at = Date.parse(v);
    return Number.isFinite(at) ? Math.max(0, at - (now || Date.now())) : 0;
  };

  /** Error thrown when a site shows a robot check: the job pauses instead of retrying. */
  class ChallengeError extends Error {
    constructor(url) {
      super('The site asked for a robot check. Open the tab, complete it yourself, then resume.');
      this.name = 'ChallengeError';
      this.code = 'challenge';
      this.url = url || '';
    }
  }
  FC.ChallengeError = ChallengeError;

  /** True when the host of `url` matches `re` (host names keep their words through EZproxy). */
  FC.hostMatches = function (url, re) {
    try {
      return re.test(new URL(url).hostname);
    } catch (_) {
      return false;
    }
  };

  /** Origin of `url`, or ''. */
  FC.originOf = function (url) {
    try {
      return new URL(url).origin;
    } catch (_) {
      return '';
    }
  };

  /** Path of `url` (decoded), or ''. */
  FC.pathOf = function (url) {
    try {
      return FC.safeDecode(new URL(url).pathname);
    } catch (_) {
      return '';
    }
  };

  /**
   * Result-list items from links: every `a` matching `selector` whose href gives an id through
   * `idOf`. One item per id, titled with the longest link text seen for it (result rows often
   * hold several links to the same record: title, "Abstract", "PDF").
   */
  FC.linkItems = function (doc, base, selector, idOf, extra) {
    const byId = new Map();
    for (const a of doc.querySelectorAll(selector)) {
      const href = FC.absUrl(a.getAttribute('href'), base);
      const id = href ? idOf(href, a) : null;
      if (!id) continue;
      const title = FC.text(a);
      const cur = byId.get(id);
      if (!cur) byId.set(id, { key: id, title, meta: Object.assign({ url: href }, extra ? extra(a, href, id) : {}) });
      else if (title.length > cur.title.length) cur.title = title;
    }
    return Array.from(byId.values()).filter((i) => i.title.length >= 3);
  };

  /** The page itself when `url` is the page, else the fetched page. */
  FC.docFor = async function (env, url) {
    if (env.doc && env.url && url.split('#')[0] === env.url.split('#')[0]) return env.doc;
    return env.fetchDoc(url);
  };

  // ------------------------------------------------------------------ adapter registry

  FC.adapters = FC.adapters || [];

  /**
   * Registers a site adapter. An adapter is an object with:
   *   id, label, pacing? {minMs, maxMs}, extraOrigins? [match patterns],
   *   detect(doc, url) -> 'single' | 'multiple' | null
   *   listItems(doc, url) -> [{ key, title, meta }]   (meta is plain JSON)
   *   fetchRecord(key, meta, env) -> { ris } | { bibtex } | { csl } | { nbib }
   *   findPdf(key, meta, env) -> url | null
   * Adapters match page paths and structure, not host names, so they also work through
   * EZproxy-style rewritten hosts.
   */
  FC.registerAdapter = function (adapter) {
    const i = FC.adapters.findIndex((a) => a.id === adapter.id);
    if (i >= 0) FC.adapters.splice(i, 1);
    if (adapter.id === 'generic') FC.adapters.push(adapter);
    else {
      const g = FC.adapters.findIndex((a) => a.id === 'generic');
      if (g >= 0) FC.adapters.splice(g, 0, adapter);
      else FC.adapters.push(adapter);
    }
  };

  FC.adapterById = function (id) {
    return FC.adapters.find((a) => a.id === id) || null;
  };

  /** The first adapter that recognises the page, with its mode, or null. */
  FC.pickAdapter = function (doc, url) {
    for (const a of FC.adapters) {
      let mode = null;
      try {
        mode = a.detect(doc, url);
      } catch (_) {
        mode = null;
      }
      if (mode) return { adapter: a, mode };
    }
    return null;
  };

  /** Turns an adapter's record result into {format, text} for the desktop. */
  FC.recordToRaw = function (rec) {
    if (!rec) return null;
    if (rec.ris) return { format: 'ris', text: String(rec.ris) };
    if (rec.bibtex) return { format: 'bibtex', text: String(rec.bibtex) };
    if (rec.nbib) return { format: 'nbib', text: String(rec.nbib) };
    if (rec.csl) return { format: 'csl-json', text: JSON.stringify(Array.isArray(rec.csl) ? rec.csl : [rec.csl]) };
    return null;
  };

  /** True when `text` looks like a RIS record. */
  FC.looksLikeRis = function (text) {
    return /^\s*TY {2}- /m.test(String(text || '')) && /^ER {2}-/m.test(String(text || ''));
  };

  /** True when `text` looks like a BibTeX entry. */
  FC.looksLikeBibtex = function (text) {
    return /@[a-z]+\s*[{(]/i.test(String(text || ''));
  };

  /**
   * Builds the fetch helpers adapters use. `doFetch` is fetch (or a test double); `parseHtml`
   * turns HTML text into a document. Every response is checked for robot checks first.
   */
  FC.makeEnv = function (opts) {
    const doFetch = opts.fetch;
    const env = {
      doc: opts.doc || null,
      url: opts.url || '',
      parseHtml: opts.parseHtml,
      async fetchText(url, init) {
        const i = Object.assign({ credentials: 'include' }, init || {});
        const resp = await doFetch(url, i);
        const text = await resp.text();
        const header = (name) => (resp.headers && resp.headers.get && resp.headers.get(name)) || '';
        const res = { ok: resp.ok, status: resp.status, url: resp.url || url, text, contentType: header('content-type') };
        if (FC.isChallenge(res)) throw new ChallengeError(res.url);
        if (FC.isThrottle(res)) throw new ThrottleError(res.status, FC.retryAfterMs(header('retry-after'), Date.now()));
        return res;
      },
      async fetchOk(url, init) {
        const res = await env.fetchText(url, init);
        if (!res.ok) throw new Error(`the site answered HTTP ${res.status}`);
        return res.text;
      },
      async fetchJson(url, init) {
        const text = await env.fetchOk(url, Object.assign({ headers: { Accept: 'application/json' } }, init || {}));
        try {
          return JSON.parse(text);
        } catch (_) {
          throw new Error('the site did not answer with JSON');
        }
      },
      async fetchDoc(url, init) {
        return env.parseHtml(await env.fetchOk(url, init));
      },
      /** Waits between two requests one step makes (the job paces the steps themselves). */
      wait(ms) {
        return (opts.sleep || ((n) => new Promise((r) => setTimeout(r, n))))(ms);
      },
      pacing: opts.pacing || { minMs: 1000, maxMs: 2000 },
    };
    return env;
  };

  /** The reply a page sends back for an error: robot check, throttling, or a plain failure. */
  FC.failureReply = function (err) {
    if (err && err.code === 'challenge') return { error: err.message, challenge: true };
    if (err && err.code === 'throttle') return { error: err.message, throttle: true, status: err.status, retryAfterMs: err.retryAfterMs || 0 };
    return { error: (err && err.message) || String(err) };
  };

  /**
   * Runs a request the service worker sends to the results page (FOLIO_FETCH_RECORD,
   * FOLIO_FIND_PDF or FOLIO_LIST_PAGE) with the page's adapter. `envFor(adapter)` builds the
   * fetch helpers (the content script's own fetch, so the user's login applies). Always
   * resolves with the reply to send back.
   */
  FC.pageRequest = async function (msg, envFor) {
    const adapter = FC.adapterById(msg && msg.adapterId);
    if (!adapter) return { error: msg && msg.type === 'FOLIO_LIST_PAGE' ? 'this page has changed; open the results page again' : 'this page has changed; go back to the results page and resume' };
    try {
      if (msg.type === 'FOLIO_FETCH_RECORD') {
        const raw = FC.recordToRaw(await adapter.fetchRecord(msg.key, msg.meta || {}, envFor(adapter)));
        return raw ? { raw } : { error: 'no citation data came back' };
      }
      if (msg.type === 'FOLIO_FIND_PDF') return { url: (await adapter.findPdf(msg.key, msg.meta || {}, envFor(adapter))) || '' };
      if (msg.type === 'FOLIO_LIST_PAGE') {
        const env = envFor(adapter);
        const doc = await env.fetchDoc(msg.url);
        return { items: adapter.listItems(doc, msg.url) || [], next: FC.nextPageUrl ? FC.nextPageUrl(doc, msg.url, adapter) : '' };
      }
      return { error: 'unknown request' };
    } catch (err) {
      return FC.failureReply(err);
    }
  };

  /**
   * The desktop's collection list (`GET /connector/collections`) as picker options in tree
   * order, each labelled with its path depth, plus the collection selected in Folio Studio.
   */
  FC.collectionOptions = function (json) {
    const raw = (json && Array.isArray(json.collections) ? json.collections : []).slice(0, 2000);
    const list = [];
    for (const c of raw) {
      if (!c || typeof c.id !== 'string' || !c.id || typeof c.name !== 'string') continue;
      const level = Math.max(0, Math.min(12, Number(c.level) || 0));
      list.push({ id: c.id, label: `${'\u00a0\u00a0'.repeat(level)}${level ? '\u21b3 ' : ''}${c.name.slice(0, 120)}` });
    }
    const sel = json && typeof json.selectedId === 'string' && list.some((c) => c.id === json.selectedId) ? json.selectedId : '';
    return { list, selectedId: sel };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FC;
})(typeof globalThis !== 'undefined' ? globalThis : self);
