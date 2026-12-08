// One way to call the open scholarly APIs from both builds. Desktop: the allow-listed Rust proxy
// (fetch_open_scholarly_text checks every host and redirect). Browser: plain fetch, which these
// APIs allow with CORS. Errors are thrown with a readable reason so callers can report them.

import { desktopStep, isTauriRuntime } from './bridge';
import { loadScholarlyApiSettings, withPoliteParams } from './scholarly_api_settings';

export class ScholarlyFetchError extends Error {}

export async function fetchScholarlyText(url: string, accept?: string, timeoutMs = 12000): Promise<string> {
  const target = withPoliteParams(url, loadScholarlyApiSettings());
  if (isTauriRuntime()) {
    const r = await desktopStep<string>('fetch_open_scholarly_text', { url: target, accept: accept ?? null }, 'fetch', () => {});
    if (!r.ok) throw new ScholarlyFetchError(/\b404\b/.test(r.error) ? 'not found' : /\b429\b/.test(r.error) ? 'the service is rate-limiting requests; try again in a minute' : r.error);
    return r.value;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ScholarlyFetchError('you are offline');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(target, { signal: ctl.signal, headers: accept ? { Accept: accept } : undefined });
    if (res.status === 404) throw new ScholarlyFetchError('not found');
    if (res.status === 429) throw new ScholarlyFetchError('the service is rate-limiting requests; try again in a minute');
    if (!res.ok) throw new ScholarlyFetchError(`HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    if (err instanceof ScholarlyFetchError) throw err;
    throw new ScholarlyFetchError(ctl.signal.aborted ? 'the request timed out' : 'the service could not be reached');
  } finally {
    clearTimeout(t);
  }
}

export async function fetchScholarlyJson<T = unknown>(url: string): Promise<T> {
  const text = await fetchScholarlyText(url, 'application/json');
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ScholarlyFetchError('the service sent an unreadable answer');
  }
}
