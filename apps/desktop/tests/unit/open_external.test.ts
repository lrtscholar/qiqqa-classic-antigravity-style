import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { externalHttpUrl, openExternal } from '../../src/open_external';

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
