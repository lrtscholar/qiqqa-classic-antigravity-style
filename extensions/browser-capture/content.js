// Folio Studio capture: the page side. Finds what the page offers (one record, a result list,
// or plain page metadata) with the site adapters in adapters/ and the generic reader in
// lib/generic.js, and runs record and PDF fetches in the page's own origin when the service
// worker asks, so the user's own login (and library proxy) applies. Nothing is sent anywhere
// except the local Folio Studio app, and only for items the user picked.

(function () {
  const FC = globalThis.FolioCapture;
  const PDF_LIMIT = 36 * 1048576;

  function parseHtml(text) {
    return new DOMParser().parseFromString(String(text || ''), 'text/html');
  }

  /** Asks the service worker to fetch an address a page script may not read (CORS). */
  function workerFetch(url) {
    return chrome.runtime.sendMessage({ type: 'FOLIO_SW_FETCH', url }).then((r) => {
      if (!r || r.error) throw new Error((r && r.error) || 'the extension could not fetch the record');
      return { ok: r.ok, status: r.status, url: r.url, text: async () => r.text, headers: { get: () => '' } };
    });
  }

  function env(adapter) {
    return FC.makeEnv({
      doc: document,
      url: location.href,
      parseHtml,
      pacing: (adapter && adapter.pacing) || FC.DEFAULT_PACING,
      fetch: (u, init) => (init && init.viaWorker ? workerFetch(u) : fetch(u, init)),
    });
  }

  /** What the page offers: adapter, mode and the items to pick from. */
  function describePage() {
    const hit = FC.pickAdapter(document, location.href);
    if (!hit) return { mode: null, items: [] };
    let items = [];
    try {
      items = hit.adapter.listItems(document, location.href) || [];
    } catch (_) {
      items = [];
    }
    const mode = items.length > 1 ? 'multiple' : hit.mode;
    let nextPage = '';
    try {
      nextPage = mode === 'multiple' ? FC.nextPageUrl(document, location.href, hit.adapter) : '';
    } catch (_) {
      nextPage = '';
    }
    return {
      adapterId: hit.adapter.id,
      label: hit.adapter.label,
      mode,
      pacing: hit.adapter.pacing || null,
      extraOrigins: hit.adapter.extraOrigins || [],
      pageUrl: location.href,
      nextPage,
      items,
    };
  }

  /** One further page of a result list (the user asked for it in the popup). */
  async function listPage(adapter, url) {
    const doc = await env(adapter).fetchDoc(url);
    return { items: adapter.listItems(doc, url) || [], next: FC.nextPageUrl(doc, url, adapter) };
  }

  /** Downloads a PDF in the page's own context (cookies of this site apply). */
  async function fetchPdfAsBase64(url, maxBytes) {
    let resp;
    try {
      resp = await fetch(url, { credentials: 'include' });
    } catch (err) {
      // Another site that sends no CORS headers: the extension itself has to fetch it.
      return { error: `the PDF could not be downloaded here (${err && err.message ? err.message : err})`, kind: 'network' };
    }
    if (resp.status === 429 || resp.status === 503) return { error: `the site answered HTTP ${resp.status} (it is limiting requests)`, kind: 'throttle', status: resp.status, retryAfterMs: FC.retryAfterMs(resp.headers.get('retry-after'), Date.now()) };
    if (!resp.ok) return { error: `the publisher answered HTTP ${resp.status}`, kind: resp.status === 401 || resp.status === 403 ? 'html' : 'http' };
    const blob = await resp.blob();
    if (blob.size > maxBytes) return { error: `the PDF is larger than ${Math.round(maxBytes / 1048576)} MB`, kind: 'size' };
    const head = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
    const text = String.fromCharCode(...head);
    if (!text.includes('%PDF-')) return { error: 'the link returned a web page, not a PDF (a sign-in, terms or robot-check page)', kind: 'html' };
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
    return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), bytes: blob.size, url: resp.url || url };
  }

  /** Fetches one image in the page's own context as a data: URL (null when it cannot). */
  async function imageAsDataUrl(url, maxBytes) {
    let resp;
    try {
      resp = await fetch(url, { credentials: 'include' });
    } catch (_) {
      return null;
    }
    if (!resp.ok) return null;
    const blob = await resp.blob();
    if (!/^image\//i.test(blob.type) || blob.size > maxBytes) return null;
    const dataUrl = await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => resolve('');
      r.readAsDataURL(blob);
    });
    return dataUrl ? { dataUrl, bytes: blob.size } : null;
  }

  /** The page as one HTML file, for "Save snapshot" (the user pressed it in the popup). */
  async function takeSnapshot() {
    const base = location.href;
    const urls = FC.snapshotImageUrls(document, base);
    const inl = await FC.inlineImages(urls, imageAsDataUrl);
    const styles = FC.readableStyleText(document);
    const html = FC.serializeSnapshot(document, { base, images: inl.map, css: styles.css });
    if (html.length > FC.SNAPSHOT_LIMITS.total) return { error: `the page is larger than ${Math.round(FC.SNAPSHOT_LIMITS.total / 1048576)} MB even after leaving out images` };
    return {
      html,
      url: base,
      title: document.title || '',
      doi: FC.snapshotDoi(document),
      images: inl.map.size,
      imagesSkipped: inl.skipped,
      stylesSkipped: styles.unreadable,
    };
  }

  function failure(err) {
    if (err && err.code === 'challenge') return { error: err.message, challenge: true };
    if (err && err.code === 'throttle') return { error: err.message, throttle: true, status: err.status, retryAfterMs: err.retryAfterMs || 0 };
    return { error: (err && err.message) || String(err) };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return false;
    if (msg.type === 'FOLIO_DETECT') {
      sendResponse(describePage());
      return false;
    }
    if (msg.type === 'FOLIO_FETCH_RECORD' || msg.type === 'FOLIO_FIND_PDF') {
      const adapter = FC.adapterById(msg.adapterId);
      if (!adapter) {
        sendResponse({ error: 'this page has changed; go back to the results page and resume' });
        return false;
      }
      const run = msg.type === 'FOLIO_FETCH_RECORD'
        ? adapter.fetchRecord(msg.key, msg.meta || {}, env(adapter)).then((rec) => {
            const raw = FC.recordToRaw(rec);
            return raw ? { raw } : { error: 'no citation data came back' };
          })
        : adapter.findPdf(msg.key, msg.meta || {}, env(adapter)).then((url) => ({ url: url || '' }));
      run.then(sendResponse, (err) => sendResponse(failure(err)));
      return true;
    }
    if (msg.type === 'FOLIO_LIST_PAGE' && typeof msg.url === 'string') {
      const adapter = FC.adapterById(msg.adapterId);
      if (!adapter) {
        sendResponse({ error: 'this page has changed; open the results page again' });
        return false;
      }
      listPage(adapter, msg.url).then(sendResponse, (err) => sendResponse(failure(err)));
      return true;
    }
    if (msg.type === 'FOLIO_SNAPSHOT') {
      takeSnapshot().then(sendResponse, (err) => sendResponse({ error: `the page could not be saved (${err && err.message ? err.message : err})` }));
      return true;
    }
    if (msg.type === 'FETCH_FOLIO_PDF' && typeof msg.url === 'string') {
      fetchPdfAsBase64(msg.url, msg.maxBytes || PDF_LIMIT)
        .then(sendResponse)
        .catch((err) => sendResponse({ error: `the PDF could not be downloaded (${err && err.message ? err.message : err})`, kind: 'network' }));
      return true;
    }
    return false;
  });

  // Tell the toolbar button what this page offers (a count badge for result lists).
  let lastReport = '';
  function report() {
    let hit;
    let count = 0;
    try {
      hit = FC.pickAdapter(document, location.href);
      // Only result lists need their items counted; a single page is one item.
      count = hit && hit.mode === 'multiple' ? hit.adapter.listItems(document, location.href).length : hit ? 1 : 0;
    } catch (_) {
      return;
    }
    const d = { adapterId: hit ? hit.adapter.id : '', label: hit ? hit.adapter.label : '', mode: hit ? hit.mode : null };
    const sig = `${d.adapterId}|${d.mode}|${count}`;
    if (sig === lastReport) return;
    lastReport = sig;
    chrome.runtime.sendMessage({ type: 'FOLIO_PAGE_STATE', adapterId: d.adapterId, label: d.label, mode: d.mode, count }).catch(() => {
      // The service worker is starting or the extension was reloaded: the next change reports again.
    });
  }

  // Result lists of single-page apps (EBSCO research, Web of Science, Scopus) change without a
  // page load: look again shortly after the page changes.
  let timer = 0;
  const started = Date.now();
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(report, 1200);
    // Pages no adapter knows stop being watched after a minute.
    if (Date.now() - started > 60000 && (!lastReport || lastReport.startsWith('generic|'))) observer.disconnect();
  });
  if (document.body) observer.observe(document.body, { childList: true, subtree: true });
  report();

  // Library proxies: only when the user turned learning on in the extension.
  const seen = (rule) =>
    chrome.runtime.sendMessage({ type: 'FOLIO_PROXY_SEEN', rule }).catch(() => {
      // Not critical: the proxy is seen again on the next page through it.
    });
  chrome.storage.local.get(['folioLearnProxies', 'folioProxies', 'folioProxyHeaderChecked', 'folioProxyOnCampus', 'folioProxyReopened']).then(async (s) => {
    const rules = s.folioProxies || [];
    // A page on a site the user reached through a proxy that offers reopening: mark the button.
    const offer = window.top === window && FC.proxyOffer(location.href, rules, { onCampus: !!s.folioProxyOnCampus, reopened: s.folioProxyReopened || {} });
    if (offer && !offer.bounced) chrome.runtime.sendMessage({ type: 'FOLIO_PROXY_OFFER', proxyHost: offer.rule.proxyHost }).catch(() => {
      // The service worker is starting: the popup still shows the offer.
    });
    if (!s.folioLearnProxies) return;
    const known = rules.map((r) => r.proxyHost);
    const cand = FC.detectProxy(location.href, known);
    if (cand) return seen(cand);
    // An EZproxy host without a "proxy" label: ask this same site once whether its Server
    // header names EZproxy (a same-origin request, so no extra permission is needed).
    const hc = window.top === window && FC.hyphenProxyCandidate(location.hostname, known);
    const checked = Array.isArray(s.folioProxyHeaderChecked) ? s.folioProxyHeaderChecked : [];
    if (!hc || checked.includes(location.hostname)) return;
    await chrome.storage.local.set({ folioProxyHeaderChecked: [location.hostname, ...checked].slice(0, 200) });
    const resp = await fetch(location.href, { method: 'HEAD', credentials: 'include', redirect: 'manual' });
    const rule = FC.ezproxyFromHeader(hc, resp.headers.get('server'));
    if (rule) seen(rule);
  }).catch(() => {
    // Storage or the header check failed in this frame: nothing to learn here.
  });
})();
