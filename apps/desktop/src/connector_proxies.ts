// Library proxies (EZproxy, OpenAthens) that the browser extension learned from pages the user
// opened, as the desktop connector stores them (crates/folio-app/src/connector_hub.rs,
// ProxyRule). Pure helpers, so DOI links and full-text lookups can open an address through the
// user's library.

export interface ProxyRule {
  /** `ezproxy` or `openathens`. */
  kind: string;
  /** The proxy server, e.g. `ezproxy.univ.edu`. */
  proxyHost: string;
  /** EZproxy writes publisher hosts with dashes (`www-jstor-org.ezproxy.univ.edu`). */
  hyphens: boolean;
  /** Address that starts a visit through the proxy; the target address is appended. */
  loginPrefix: string;
  /** Publisher hosts seen through this proxy. */
  hosts: string[];
  learnedAtMs: number;
}

/** Keeps only well-formed rules from what the desktop sent. */
export function normalizeProxyRules(raw: unknown): ProxyRule[] {
  if (!Array.isArray(raw)) return [];
  const out: ProxyRule[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const kind = String(o.kind ?? '');
    const proxyHost = String(o.proxyHost ?? '');
    const loginPrefix = String(o.loginPrefix ?? '');
    if (!/^(ezproxy|openathens)$/.test(kind) || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(proxyHost)) continue;
    if (loginPrefix && !/^https?:\/\//.test(loginPrefix)) continue;
    out.push({
      kind,
      proxyHost,
      hyphens: o.hyphens === true,
      loginPrefix,
      hosts: Array.isArray(o.hosts) ? o.hosts.map(String) : [],
      learnedAtMs: Number(o.learnedAtMs) || 0,
    });
  }
  return out;
}

/**
 * `url` opened through `rule`. EZproxy takes the address as it is after `url=`; the OpenAthens
 * redirector needs it encoded. Without a login prefix the address is returned unchanged.
 */
export function proxiedUrl(url: string, rule: ProxyRule | null | undefined): string {
  if (!rule || !rule.loginPrefix || !url) return url;
  return rule.loginPrefix + (rule.kind === 'openathens' ? encodeURIComponent(url) : url);
}

/**
 * The prefix to put before a plain address for the app's existing "EZproxy prefix" setting
 * (which appends the address as is), or '' for rules that need the address encoded.
 */
export function plainPrefixFor(rule: ProxyRule): string {
  return rule.kind === 'ezproxy' ? rule.loginPrefix : '';
}

/** "EZproxy · ezproxy.univ.edu · 3 sites seen". */
export function describeProxyRule(rule: ProxyRule): string {
  const n = rule.hosts.length;
  return `${rule.kind === 'openathens' ? 'OpenAthens' : 'EZproxy'} · ${rule.proxyHost} · ${n} site${n === 1 ? '' : 's'} seen`;
}
