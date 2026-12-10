import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { externalHttpUrl, installExternalLinkHandler, openExternal } from '../../src/open_external';

test('externalHttpUrl accepts only absolute http(s) addresses', () => {
  assert.equal(externalHttpUrl('https://doi.org/10.1/x'), 'https://doi.org/10.1/x');
  assert.equal(externalHttpUrl('  http://example.org/a b'), 'http://example.org/a%20b');
  // URL parsing drops the tab just as a browser would, so the normalised address is safe.
  assert.equal(externalHttpUrl('ht\ttps://example.org'), 'https://example.org/');
  assert.equal(externalHttpUrl('javascript:alert(1)'), '');
  assert.equal(externalHttpUrl('java\nscript:alert(1)'), '');
  assert.equal(externalHttpUrl('file:///etc/passwd'), '');
  assert.equal(externalHttpUrl('mailto:a@b.c'), '');
  assert.equal(externalHttpUrl('//example.org'), '');
  assert.equal(externalHttpUrl('https://user:pass@example.org/'), '');
  assert.equal(externalHttpUrl('https://user@example.org/'), '');
  assert.equal(externalHttpUrl('/relative'), '');
  assert.equal(externalHttpUrl('https://'), '');
  assert.equal(externalHttpUrl(null), '');
});

type FakeWindow = {
  __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  location?: { origin: string };
  open?: (...args: unknown[]) => unknown;
};

function withWindow(fake: FakeWindow, run: () => Promise<void>) {
  const g = globalThis as unknown as { window?: FakeWindow };
  const before = g.window;
  g.window = fake;
  return run().finally(() => {
    g.window = before;
  });
}

test('under Tauri openExternal asks the opener plugin and reports a refusal', async () => {
  const calls: unknown[] = [];
  const messages: string[] = [];
  await withWindow(
    {
      __TAURI_INTERNALS__: {
        invoke: async (cmd, args) => {
          calls.push([cmd, args]);
          if (String((args as { url: string }).url).includes('blocked')) throw 'url not allowed on the configured scope';
          return null;
        },
      },
      open: () => assert.fail('window.open must not be used under Tauri'),
    },
    async () => {
      assert.equal(await openExternal('https://doi.org/10.1/x', (m) => messages.push(m)), true);
      assert.deepEqual(calls, [['plugin:opener|open_url', { url: 'https://doi.org/10.1/x' }]]);
      assert.equal(await openExternal('https://blocked.example/', (m) => messages.push(m)), false);
      assert.match(messages[0], /Could not open https:\/\/blocked\.example\/ in your browser: url not allowed/);
      assert.equal(await openExternal('javascript:alert(1)', (m) => messages.push(m)), false);
      assert.match(messages[1], /Only http and https/);
      assert.equal(calls.length, 2);
    }
  );
});

test('in the browser build openExternal opens a noopener tab', async () => {
  const opened: unknown[] = [];
  await withWindow({ open: (...args) => opened.push(args) }, async () => {
    assert.equal(await openExternal('https://example.org/x', () => assert.fail('no report expected')), true);
  });
  assert.deepEqual(opened, [['https://example.org/x', '_blank', 'noopener,noreferrer']]);
});

test('click interception cancels credential-bearing links and keeps normal navigation', async (t) => {
  const appOrigin = 'http://tauri.localhost';
  class Link {
    readonly href: string;
    readonly rawHref: string;
    readonly target = '';

    constructor(rawHref: string) {
      this.rawHref = rawHref;
      this.href = new URL(rawHref, appOrigin).href;
    }

    closest() { return this; }
    hasAttribute() { return false; }
    getAttribute() { return this.rawHref; }
  }

  const previousElement = Object.getOwnPropertyDescriptor(globalThis, 'Element');
  Object.defineProperty(globalThis, 'Element', { configurable: true, value: Link });
  t.after(() => {
    if (previousElement) Object.defineProperty(globalThis, 'Element', previousElement);
    else Reflect.deleteProperty(globalThis, 'Element');
  });
  const warn = t.mock.method(console, 'warn', () => {});
  const handlers = new Map<string, (event: MouseEvent) => void>();
  const doc = { addEventListener: (type: string, handler: (event: MouseEvent) => void) => handlers.set(type, handler) };
  installExternalLinkHandler(doc as unknown as Document);

  const click = (type: 'click' | 'auxclick', button: 0 | 1, href: string) => {
    const event = {
      button,
      target: new Link(href),
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
    };
    handlers.get(type)!(event as unknown as MouseEvent);
    return event.defaultPrevented;
  };

  const opened: unknown[] = [];
  await withWindow({
    location: { origin: appOrigin },
    __TAURI_INTERNALS__: { invoke: async (cmd, args) => opened.push([cmd, args]) },
  }, async () => {
    assert.equal(click('click', 0, '/library'), false);
    assert.equal(click('click', 0, `${appOrigin}/library`), false);
    assert.equal(click('click', 0, 'https://user@example.org/'), true);
    assert.equal(click('auxclick', 1, 'https://example.org/paper'), true);
  });
  assert.deepEqual(opened, [['plugin:opener|open_url', { url: 'https://example.org/paper' }]]);

  await withWindow({}, async () => {
    assert.equal(click('auxclick', 1, 'https://user@example.org/'), true);
    assert.equal(click('click', 0, 'https://example.org/paper'), false);
  });
  assert.equal(warn.mock.callCount(), 2);
  assert.match(String(warn.mock.calls[0].arguments[0]), /username or password/);
});

// window.open is allowed only for windows that show this app itself (browser-build fallbacks
// for pop-out panes and portals, split views). External pages go through openExternal().
const WINDOW_OPEN_ALLOWED: Record<string, number> = {
  'open_external.ts': 1,
  'main_desktop_actions.ts': 3, // pop-out pane, floating document and portal windows (browser build)
  'split_workspace.ts': 1, // a second copy of the app for a split view
  'web_capture.ts': 1, // inside the bookmarklet's source text: runs on the publisher's page, opening this app
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

test('window.open is used only by open_external.ts and same-app windows', () => {
  const src = join(import.meta.dirname, '../../src');
  const found: Record<string, number> = {};
  for (const file of walk(src)) {
    const n = (readFileSync(file, 'utf8').match(/\bwindow\s*\.\s*open\s*\(|\bwindow\s*\[\s*['"]open['"]\s*\]/g) ?? []).length;
    if (n) found[relative(src, file).replace(/\\/g, '/')] = n;
  }
  assert.deepEqual(found, WINDOW_OPEN_ALLOWED, 'open web pages with openExternal() from open_external.ts');
});
