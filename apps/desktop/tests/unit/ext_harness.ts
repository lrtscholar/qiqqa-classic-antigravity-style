// Loads the browser extension's plain-script modules (extensions/browser-capture) into Node and
// provides a fake fetch, so the site adapters can be tested against synthetic pages.

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseHtml, type MiniDocument } from './ext_mini_dom';

export const EXT_DIR = join(import.meta.dirname, '..', '..', '..', '..', 'extensions', 'browser-capture');

/** Content-script files in manifest order (without content.js, which needs chrome.*). */
export const EXT_LIBS = ['lib/core.js', 'lib/records.js', 'lib/proxy.js', 'lib/job.js', 'lib/generic.js', 'lib/snapshot.js', 'lib/pages.js', 'adapters/ebsco.js', 'adapters/databases.js', 'adapters/publishers.js'];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FCApi = any;

export async function loadExtension(): Promise<FCApi> {
  for (const f of EXT_LIBS) await import(pathToFileURL(join(EXT_DIR, f)).href);
  return (globalThis as unknown as { FolioCapture: FCApi }).FolioCapture;
}

export interface Call {
  url: string;
  method: string;
  body: string;
  headers: Record<string, string>;
  viaWorker: boolean;
}

type Route = string | { status?: number; text: string; url?: string; headers?: Record<string, string> };

/** A fetch that answers from `routes` (exact URL, or a function) and records every call. */
export function fakeFetch(routes: Record<string, Route> | ((url: string, init: RequestInit & { viaWorker?: boolean }) => Route | undefined)) {
  const calls: Call[] = [];
  const fn = async (url: string, init: RequestInit & { viaWorker?: boolean } = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: String(init.body ?? ''), headers: (init.headers as Record<string, string>) ?? {}, viaWorker: !!init.viaWorker });
    const r = typeof routes === 'function' ? routes(url, init) : routes[url];
    if (r === undefined) return { ok: false, status: 404, url, text: async () => 'not found', headers: { get: () => '' } };
    const o = typeof r === 'string' ? { text: r } : r;
    const status = o.status ?? 200;
    const hdrs = Object.fromEntries(Object.entries(o.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    return { ok: status >= 200 && status < 300, status, url: o.url ?? url, text: async () => o.text, headers: { get: (n: string) => hdrs[n.toLowerCase()] ?? '' } };
  };
  return { fn, calls };
}

/** Adapter helpers over `fetchFn`; waits between requests are recorded in `waits`, not slept. */
export function makeEnv(FC: FCApi, fetchFn: unknown, doc: MiniDocument | null, url: string, waits: number[] = []) {
  return FC.makeEnv({ fetch: fetchFn, parseHtml, doc, url, sleep: async (ms: number) => void waits.push(ms) });
}

export { parseHtml };
