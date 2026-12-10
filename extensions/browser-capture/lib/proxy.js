// Folio Studio capture: recognising library proxies (EZproxy, OpenAthens) from page addresses
// the user visits, when they have turned that on, and undoing the proxy's host rewriting so
// saved records keep the publisher's own address.
// Written from scratch for Folio Studio (MIT OR Apache-2.0).

(function (root) {
  const FC = (root.FolioCapture = root.FolioCapture || {});

  /** EZproxy "hyphen" hosts: "www-jstor-org" -> "www.jstor.org" ("--" stands for a real "-"). */
  FC.decodeHyphenHost = function (label) {
    return String(label).replace(/--/g, '\u0000').replace(/-/g, '.').replace(/\u0000/g, '-');
  };

  const PROXY_LABEL = /(^|[.-])(ez)?proxy|^ezp[a-z0-9]*$|^libproxy/i;

  function hostLike(h) {
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(h);
  }

  /**
   * Splits a proxied host ("www-jstor-org.ezproxy.univ.edu") into the publisher host and the
   * proxy host, or returns null. The proxy part must have a label naming a proxy.
   */
  FC.splitProxiedHost = function (host, knownProxyHosts) {
    const h = String(host || '').toLowerCase();
    const known = (knownProxyHosts || []).find((p) => h.endsWith(`.${p}`));
    let prefix = '';
    let proxyHost = '';
    if (known) {
      prefix = h.slice(0, -known.length - 1);
      proxyHost = known;
    } else {
      const labels = h.split('.');
      for (let i = 1; i < labels.length - 1; i += 1) {
        if (PROXY_LABEL.test(labels[i])) {
          prefix = labels.slice(0, i).join('.');
          proxyHost = labels.slice(i).join('.');
          break;
        }
      }
    }
    if (!prefix || !proxyHost) return null;
    const hyphens = !prefix.includes('.') && prefix.includes('-');
    const original = hyphens ? FC.decodeHyphenHost(prefix) : prefix;
    if (!hostLike(original) || !hostLike(proxyHost)) return null;
    return { original, proxyHost, hyphens };
  };

  /**
   * A proxy rule suggested by one visited address, or null. Recognises an EZproxy login
   * address (`https://ezproxy.univ.edu/login?url=…`), an EZproxy-rewritten host and the
   * OpenAthens redirector (`https://go.openathens.net/redirector/univ.edu?url=…`).
   */
  FC.detectProxy = function (url, knownProxyHosts) {
    let u;
    try {
      u = new URL(url);
    } catch (_) {
      return null;
    }
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.toLowerCase();
    if (host === 'go.openathens.net') {
      const m = /^\/redirector\/([a-z0-9.-]+)\/?$/i.exec(u.pathname);
      const target = u.searchParams.get('url') || '';
      if (!m) return null;
      let targetHost = '';
      try {
        targetHost = new URL(target).hostname.toLowerCase();
      } catch (_) {
        targetHost = '';
      }
      return { kind: 'openathens', proxyHost: host, hyphens: false, loginPrefix: `https://go.openathens.net/redirector/${m[1].toLowerCase()}?url=`, hosts: targetHost ? [targetHost] : [] };
    }
    if (/^\/login\/?$/i.test(u.pathname) && (u.searchParams.has('url') || u.searchParams.has('qurl'))) {
      const target = u.searchParams.get('url') || u.searchParams.get('qurl') || '';
      const isProxyHost = host.split('.').some((l) => PROXY_LABEL.test(l)) || (knownProxyHosts || []).includes(host);
      if (!isProxyHost || !/^https?:\/\//i.test(target)) return null;
      let targetHost = '';
      try {
        targetHost = new URL(target).hostname.toLowerCase();
      } catch (_) {
        targetHost = '';
      }
      return { kind: 'ezproxy', proxyHost: host, hyphens: false, loginPrefix: `${u.protocol}//${host}/login?url=`, hosts: targetHost ? [targetHost] : [] };
    }
    const split = FC.splitProxiedHost(host, knownProxyHosts);
    if (split) {
      return { kind: 'ezproxy', proxyHost: split.proxyHost, hyphens: split.hyphens, loginPrefix: `https://${split.proxyHost}/login?url=`, hosts: [split.original] };
    }
    return null;
  };

  /** Adds a detected rule to `rules`; returns the new list and whether anything changed. */
  FC.mergeProxyRule = function (rules, cand, now) {
    const list = (rules || []).map((r) => Object.assign({}, r, { hosts: (r.hosts || []).slice() }));
    const same = list.find((r) => r.kind === cand.kind && r.proxyHost === cand.proxyHost);
    if (!same) {
      list.push(Object.assign({}, cand, { hosts: (cand.hosts || []).slice(0, 500), learnedAtMs: now || Date.now() }));
      return { rules: list.slice(-20), changed: true };
    }
    let changed = false;
    for (const h of cand.hosts || []) {
      if (!same.hosts.includes(h) && same.hosts.length < 500) {
        same.hosts.push(h);
        changed = true;
      }
    }
    if (cand.hyphens && !same.hyphens) {
      same.hyphens = true;
      changed = true;
    }
    return { rules: list, changed };
  };

  /** The publisher's own address for a page reached through a known proxy (else `url`). */
  FC.unproxyUrl = function (url, rules) {
    let u;
    try {
      u = new URL(url);
    } catch (_) {
      return url;
    }
    const hosts = (rules || []).filter((r) => r.kind === 'ezproxy').map((r) => r.proxyHost);
    if (!hosts.length) return url;
    const split = FC.splitProxiedHost(u.hostname, hosts);
    if (!split || !hosts.includes(split.proxyHost)) return url;
    u.hostname = split.original;
    u.port = '';
    return u.href;
  };

  /** `url` opened through `rule` (the login prefix with the address appended). */
  FC.proxiedUrl = function (url, rule) {
    if (!rule || !rule.loginPrefix) return url;
    return rule.loginPrefix + (rule.kind === 'openathens' ? encodeURIComponent(url) : url);
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
