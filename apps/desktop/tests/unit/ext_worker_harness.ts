// Runs the browser extension's service worker (extensions/browser-capture/background.js) in a
// Node vm context with a fake `chrome` API, a fake desktop connector and timers that fire at
// once, so batch saves and page walks can be driven end to end. The results tab is a function
// the test supplies (usually FolioCapture.pageRequest over a fake fetch, which is exactly what
// content.js runs).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { EXT_DIR } from './ext_harness';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export interface DesktopCall {
  path: string;
  body: Any;
}

export interface WorkerOptions {
  /** Answers a message the worker sends to the results tab. */
  tab: (msg: Any) => Promise<Any> | Any;
  /** Answers a connector request (path after /connector/); default: saveItems saves each item. */
  desktop?: (path: string, body: Any) => { status: number; json?: Any } | undefined;
  /** Storage contents before the worker starts (a restarted worker finds them). */
  storage?: Record<string, Any>;
}

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export function startWorker(o: WorkerOptions) {
  const store: Record<string, Any> = clone(o.storage ?? {});
  const desktopCalls: DesktopCall[] = [];
  const tabMessages: Any[] = [];
  const sleeps: number[] = [];
  let listener: ((msg: Any, sender: Any, send: (r: Any) => void) => boolean) | null = null;
  const keysOf = (k: Any): string[] => (k == null ? Object.keys(store) : Array.isArray(k) ? k : [k]);
  const chrome = {
    runtime: { id: 'folio-ext', onMessage: { addListener: (fn: Any) => void (listener = fn) } },
    storage: {
      local: {
        get: async (k: Any) => Object.fromEntries(keysOf(k).filter((x) => x in store).map((x) => [x, clone(store[x])])),
        set: async (obj: Record<string, Any>) => void Object.assign(store, clone(obj)),
        remove: async (k: Any) => void keysOf(k).forEach((x) => delete store[x]),
      },
    },
    tabs: {
      sendMessage: async (_tabId: number, msg: Any) => {
        tabMessages.push(clone(msg));
        return clone(await o.tab(clone(msg)));
      },
    },
    action: { setBadgeText: async () => {}, setTitle: async () => {}, getBadgeText: async () => '' },
    alarms: { create: () => {}, clear: async () => true, onAlarm: { addListener: () => {} } },
    permissions: { contains: async () => false },
  };
  const desktop =
    o.desktop ??
    ((path: string, body: Any) => {
      if (path === 'saveItems') return { status: 201, json: { items: body.items.map((it: Any) => ({ key: it.key, status: 'saved', docId: `doc-${it.key}` })) } };
      return { status: 404 };
    });
  const fetch = async (url: string, init: Any = {}) => {
    const path = String(url).replace(/^http:\/\/127\.0\.0\.1:23119\/connector\//, '');
    const body = init.body ? JSON.parse(String(init.body)) : null;
    desktopCalls.push({ path, body });
    const r = desktop(path, body) ?? { status: 404 };
    return { status: r.status, ok: r.status < 300, json: async () => (r.json === undefined ? null : clone(r.json)) };
  };
  const ctx: Any = {
    chrome,
    fetch,
    console,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    atob,
    btoa,
    Uint8Array,
    // Every pause (pacing, backoff, the walk's gaps) is recorded and fires at once.
    setTimeout: (fn: () => void, ms: number) => {
      sleeps.push(ms);
      setImmediate(fn);
      return 0;
    },
    clearTimeout: () => {},
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  ctx.importScripts = (...files: string[]) => {
    for (const f of files) vm.runInContext(readFileSync(join(EXT_DIR, f), 'utf8'), ctx, { filename: f });
  };
  vm.runInContext(readFileSync(join(EXT_DIR, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });
  /** Sends a message as the popup does and waits for the answer. */
  const send = (msg: Any) =>
    new Promise<Any>((resolve) => {
      const async = listener!(clone(msg), { id: 'folio-ext' }, (r: Any) => resolve(clone(r)));
      if (!async) resolve(undefined);
    });
  /** Waits (letting the worker's immediate timers run) until `pred` holds for the storage. */
  const until = async (pred: (s: Record<string, Any>) => boolean, what: string) => {
    for (let i = 0; i < 5000; i++) {
      if (pred(store)) return;
      await new Promise((r) => setImmediate(r));
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  return { ctx, store, desktopCalls, tabMessages, sleeps, send, until, FC: ctx.FolioCapture };
}
