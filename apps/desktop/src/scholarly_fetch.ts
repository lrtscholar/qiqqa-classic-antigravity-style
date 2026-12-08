// Fetches text from an open scholarly API on user action. Desktop: the allow-listed Rust proxy
// (the webview CSP blocks direct calls and every redirect hop is checked there). Browser: fetch.

import { desktopStep, isTauriRuntime } from './bridge';

export async function fetchScholarlyText(url: string, accept?: string, timeoutMs = 12000): Promise<string> {
  if (isTauriRuntime()) {
    const r = await desktopStep<string>('fetch_open_scholarly_text', { url, accept: accept ?? null }, 'fetch', () => {});
    if (!r.ok) throw new Error(r.error);
    return r.value;
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: accept ? { Accept: accept } : undefined });
    if (!res.ok) throw new Error(res.status === 404 ? 'not found (HTTP 404)' : `HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}
