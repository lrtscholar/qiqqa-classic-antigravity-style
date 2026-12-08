// Fetches from open scholarly APIs (Crossref, OpenAlex, doi.org, ...).
//
// Desktop: through the Rust `fetch_open_scholarly_text` command, which only reaches an
// allow-list of hosts and checks every redirect; the webview CSP does not list these hosts.
// Browser build (no Tauri): a plain fetch with a timeout.
//
// Every request carries the polite-pool parameters the user set (a contact email for Crossref,
// an optional OpenAlex API key), and every failure says what went wrong in plain words.

import { invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import { loadScholarlyApiSettings, withPoliteParams } from './scholarly_api_settings';

export interface ScholarlyFetchOptions {
  accept?: string;
  timeoutMs?: number;
}

/** A failed scholarly request; `message` is fit to show (e.g. "not found (HTTP 404)"). */
export class ScholarlyFetchError extends Error {
  readonly notFound: boolean;
  constructor(message: string, notFound = false) {
    super(message);
    this.notFound = notFound;
  }
}

export const NOT_FOUND_MESSAGE = 'not found (HTTP 404)';
const RATE_LIMITED = 'the service is rate-limiting requests; try again in a minute';

/** True when the service answered that the work does not exist (as opposed to failing). */
export function isNotFound(err: unknown): boolean {
  return err instanceof ScholarlyFetchError ? err.notFound : /\b404\b|not found/i.test(String((err as Error)?.message ?? err));
}

function fromStatus(status: number): ScholarlyFetchError {
  if (status === 404) return new ScholarlyFetchError(NOT_FOUND_MESSAGE, true);
  if (status === 429) return new ScholarlyFetchError(RATE_LIMITED);
  return new ScholarlyFetchError(`HTTP ${status}`);
}

/** Fetches `url` as text. Throws ScholarlyFetchError on network errors, timeouts and non-2xx answers. */
export async function fetchScholarlyText(url: string, opts: ScholarlyFetchOptions = {}): Promise<string> {
  const target = withPoliteParams(url, loadScholarlyApiSettings());
  if (isTauriRuntime()) {
    try {
      return await invokeDesktopOrThrow<string>('fetch_open_scholarly_text', { url: target, accept: opts.accept ?? null });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = /\bHTTP (\d{3})\b/.exec(msg)?.[1] ?? /\b(404|429)\b/.exec(msg)?.[1];
      throw status ? fromStatus(Number(status)) : new ScholarlyFetchError(msg || 'the service could not be reached');
    }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ScholarlyFetchError('you are offline');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 12000);
  try {
    const res = await fetch(target, { signal: ctl.signal, headers: { Accept: opts.accept ?? 'application/json' } });
    if (!res.ok) throw fromStatus(res.status);
    return await res.text();
  } catch (err) {
    if (err instanceof ScholarlyFetchError) throw err;
    throw new ScholarlyFetchError(ctl.signal.aborted ? 'the request timed out' : 'the service could not be reached');
  } finally {
    clearTimeout(t);
  }
}

/** Fetches `url` and parses it as JSON. */
export async function fetchScholarlyJson<T = unknown>(url: string, opts: ScholarlyFetchOptions = {}): Promise<T> {
  const text = await fetchScholarlyText(url, { accept: 'application/json', ...opts });
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ScholarlyFetchError('the service sent an unreadable answer');
  }
}
