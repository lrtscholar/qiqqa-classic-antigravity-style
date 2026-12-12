import type { BrowserContext, Page } from '@playwright/test';
import { boot, expect } from './fixtures';
import type { PersistedKnowledgeSuitesState as Suite } from '../src/knowledge_types';

export const key = 'folio_knowledge_suites_v1';
export const saved = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as Suite | null, key);
export const notes = async (page: Page) => (await saved(page))?.obsidian.notes ?? [];
export const cards = async (page: Page) => (await saved(page))?.anki.cards ?? [];

export async function useTestClipboard(context: BrowserContext) {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await context.addInitScript(() => {
    let text = '';
    Object.defineProperty(navigator, 'clipboard', { value: {
      readText: async () => text, writeText: async (s: string) => { text = s; },
    } });
  });
}

export async function peerOf(page: Page, errors: string[]) {
  const peer = await page.context().newPage();
  peer.on('pageerror', (err) => errors.push(err.message));
  await peer.addInitScript((k) => window.addEventListener('storage', (event) => {
    if (event.key === k) event.stopImmediatePropagation();
  }, true), key);
  await boot(peer);
  return peer;
}

export async function capture(page: Page, text: string, source = 'ye2022stochastic', library = 'default',
  { docId = 'doc-fsrs', note = '' }: { docId?: string; note?: string } = {}) {
  expect(await page.evaluate(({ text, source, library, docId, note }) => !window.dispatchEvent(new CustomEvent('folio:clip', {
    cancelable: true, detail: source ? {
      text, contentType: 'quote', sourceLibraryId: library, sourceDocId: docId, citekey: source, note, page: 3,
    } : { text },
  })), { text, source, library, docId, note })).toBe(true);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('folio_clip_pending/')))).toEqual([]);
}

export async function select(page: Page, ...texts: string[]) {
  if (!await page.locator('.cs-pane').isVisible()) await page.keyboard.press('Control+Alt+v');
  await expect(page.locator('.cs-pane')).toBeVisible();
  const clear = page.locator('#cs-sel-none');
  if (await clear.isEnabled()) await clear.click();
  for (const text of texts) await page.locator('.cs-card').filter({ hasText: text }).locator('.cs-check').click();
}

// Exercise the real window listener. Only the IPC transport is simulated.
type ApiReply = { status: number; body: { notes: { id: string; markdown: string }[] } };
export async function installLocalNotesRequest(page: Page) {
  await page.addInitScript(() => {
    const host = window as { __TAURI_INTERNALS__?: unknown; requestTestNotes?: (docId: string) => Promise<unknown> };
    let send: ((event: unknown) => void) | undefined;
    let reply: (result: unknown) => void;
    const wire = {
      transformCallback: (fn: unknown) => fn,
      invoke: async (name: string, args: { event: string; handler: (e: unknown) => void }) => {
        if (name === 'load_studio_suite_snapshot') return { entries: {} };
        if (name === 'save_studio_suite_snapshot') return { written: 0 };
        if (name === 'plugin:event|listen' && args.event === 'folio://local-api-request') {
          send = args.handler;
          delete host.__TAURI_INTERNALS__;
          return 1;
        }
        if (name === 'resolve_local_api_request') {
          delete host.__TAURI_INTERNALS__;
          reply(args);
          return true;
        }
        return null;
      },
    };
    host.__TAURI_INTERNALS__ = wire;
    host.requestTestNotes = (docId) => new Promise((resolve, reject) => {
      reply = resolve;
      if (!send) return reject(new Error('Local read handler was not installed.'));
      host.__TAURI_INTERNALS__ = wire;
      send({ payload: { id: 93, request: { kind: 'itemNotes', id: docId } } });
    });
  });
}

export async function linkedNotes(page: Page, docId = 'doc-fsrs') {
  const result = await page.evaluate((id) =>
    (window as Window & { requestTestNotes?: (id: string) => Promise<ApiReply> }).requestTestNotes!(id), docId);
  expect(result.status).toBe(200);
  return result.body.notes;
}

export const stack = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1')!));
export const fakeClipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

export async function prepareTransfer(page: Page, format: string) {
  await capture(page, 'Foreign Smith excerpt', 'ye2022stochastic', 'peer-B');
  // A literal citation inside the quote must remain distinct from its verified source.
  await capture(page, 'Local Ye excerpt with literal [@ahrens2022smart]');
  await select(page, 'Foreign Smith excerpt', 'Local Ye excerpt');
  await page.locator('#cs-format').selectOption(format);
  await expect.poll(async () => (await stack(page)).format).toBe(format);
}

export async function pasteHead(page: Page, selector: string, cancel?: 'paste' | 'beforeinput') {
  await page.locator(selector).evaluate(async (el, cancel) => {
    const data = new DataTransfer();
    data.setData('text/plain', (await navigator.clipboard.readText()).replace(/\n/g, '\r\n'));
    if (cancel) el.addEventListener(cancel, (e) => e.preventDefault(), { once: true });
    const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (el.dispatchEvent(paste)) document.execCommand('insertText', false, data.getData('text/plain'));
  }, cancel);
}

export async function delayFormatEdit(page: Page) {
  await expect(page.locator('#cs-format')).toHaveValue('obsidian');
  await page.evaluate(() => {
    const request = navigator.locks.request.bind(navigator.locks);
    Object.defineProperty(navigator.locks, 'request', {
      configurable: true,
      value: async (...args: Parameters<typeof navigator.locks.request>) => {
        if (args[0] === 'folio-clip-stack') {
          Reflect.deleteProperty(navigator.locks, 'request');
          document.body.dataset.editWaiting = 'yes';
          await new Promise<void>((resolve) => window.addEventListener('release-edit', () => resolve(), { once: true }));
        }
        return request(...args);
      },
    });
  });
  await page.locator('#cs-format').selectOption('bulleted');
  await expect(page.locator('body')).toHaveAttribute('data-edit-waiting', 'yes');
  return () => page.evaluate(() => window.dispatchEvent(new Event('release-edit')));
}

export async function denyReplacement(sender: Page, automatic: boolean) {
  await sender.evaluate(async (automatic) => {
    const write = navigator.clipboard.writeText;
    navigator.clipboard.writeText = async () => {
      navigator.clipboard.writeText = write;
      throw new DOMException('Test refusal', 'NotAllowedError');
    };
    if (automatic) {
      const field = document.createElement('textarea');
      field.id = 'automatic-target';
      document.body.appendChild(field);
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', await navigator.clipboard.readText());
      field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    }
  }, automatic);
  if (!automatic) await sender.locator('#cs-q-next').click();
  else await expect(sender.locator('#automatic-target')).toHaveValue(/Foreign Smith excerpt/);
  await expect(sender.locator('#status-toast')).toContainText('Could not copy');
  await expect(sender.locator('#cs-q-retry')).toBeVisible();
}
