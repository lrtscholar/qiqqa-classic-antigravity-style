// Fetches from open scholarly APIs (Crossref, OpenAlex, doi.org, ...).
//
// Desktop: through the Rust `fetch_open_scholarly_text` command, which only reaches an
// allow-list of hosts and checks every redirect; the webview CSP does not list these hosts.
// Browser preview (no Tauri): a plain fetch, so the dev build keeps working.

import { invokeDesktopOrThrow, isTauriRuntime } from './bridge';

/** Fetches `url` as text. Throws on network errors, timeouts and non-2xx answers. */
export async function fetchScholarlyText(url: string, opts: { accept?: string; timeoutMs?: number } = {}): Promise<string> {
  if (isTauriRuntime()) {
    return await invokeDesktopOrThrow<string>('fetch_open_scholarly_text', { url, accept: opts.accept ?? null });
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 12000);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { Accept: opts.accept ?? 'application/json' } });
    if (!res.ok) throw new Error(res.status === 404 ? 'not found (HTTP 404)' : `HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

/** Fetches `url` and parses it as JSON. */
export async function fetchScholarlyJson<T>(url: string, opts: { accept?: string; timeoutMs?: number } = {}): Promise<T> {
  return JSON.parse(await fetchScholarlyText(url, opts)) as T;
}
