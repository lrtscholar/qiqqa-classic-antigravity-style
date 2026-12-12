import type { Page } from '@playwright/test';
import { audit, boot, expect, expectAccessible, test } from './fixtures';
import { pdfWithText } from './native_library_fixture';

const stack = (p: Page) => p.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1') || '{"clips":[]}').clips);
const card = (p: Page, text: string) => p.locator('.cs-card').filter({ hasText: text });

async function openPeer(page: Page, errors: string[]) {
  const peer = await page.context().newPage();
  peer.on('pageerror', (e) => errors.push(e.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  return peer;
}

async function openPdf(p: Page, text: string) {
  await p.locator('#hidden-file-picker').setInputFiles({
    name: text + '.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfWithText(text)),
  });
  await expect(p.locator('[data-pdf-text-layer="1"]').first()).toContainText(text);
}

async function copy(p: Page) {
  await p.locator('[data-pdf-text-layer="1"] span').first().evaluate((span) => {
    const range = document.createRange();
    range.selectNodeContents(span);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    span.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true }));
    selection.removeAllRanges();
  });
}

async function send(p: Page, text: string) {
  await p.evaluate((body) => window.dispatchEvent(new CustomEvent('folio:clip',
    { detail: { text: body }, cancelable: true })), text);
}

async function pane(p: Page) {
  if (!await p.locator('.cs-pane').isVisible()) await p.keyboard.press('Control+Alt+v');
  await expect(p.locator('.cs-pane')).toBeVisible();
}

async function idle(p: Page) {
  await expect.poll(() => p.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('folio_clip_pending/')).length)).toBe(0);
}

for (const missed of [false, true]) {
  test('a copy in a stale second library retains peer pins, notes and undo through reload' +
      (missed ? ' without Web Locks or storage events' : ''), async ({ page, pageErrors }) => {
    if (missed) await page.context().addInitScript(() => {
      Object.defineProperty(navigator, 'locks', { value: undefined });
      window.addEventListener('storage', (e) => e.stopImmediatePropagation(), true);
    });
    await boot(page);
    await page.evaluate(() => localStorage.setItem('folio_browser_catalogs_v1', JSON.stringify({
      libraries: ['default', 'lib-two'].map((id) => ({ id, title: id, description: '', watch_folders: [], created_at_ms: 0 })), hidden: [],
    })));
    const peer = await openPeer(page, pageErrors);
    await peer.goto('/?folioLibrary=lib-two');
    await openPdf(peer, 'Library two passage');
    await pane(peer);
    await expect(peer.locator('.cs-card')).toHaveCount(0);
    await openPdf(page, 'Library one passage');
    await copy(page);
    await idle(page);
    await pane(page);
    const first = card(page, 'Library one passage');
    await first.getByRole('button', { name: 'Pin clip', exact: true }).click();
    await expect(first.locator('[data-act=pin]')).toHaveAttribute('aria-pressed', 'true');
    await first.locator('[data-act=edit]').click();
    await page.locator('.cs-edit-note').fill('Keep this private note');
    await page.locator('[data-act=save]').click();
    await expect(first).toContainText('Keep this private note');
    await expect.poll(() => stack(peer)).toMatchObject([{ sourceLibraryId: 'default', pinned: true, note: 'Keep this private note' }]);
    if (missed) await peer.evaluate(() => {
      let lag = 5;
      const read = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (key === 'folio_clip_stack_v1' && lag-- > 0) return null;
        return read.call(this, key);
      };
    });
    await copy(peer);
    await idle(peer);
    await expect.poll(() => stack(page)).toMatchObject([
      { sourceLibraryId: 'default', pinned: true, note: 'Keep this private note' },
      { sourceLibraryId: 'lib-two', text: 'Library two passage' },
    ]);
    const second = card(peer, 'Library two passage');
    await second.locator('[data-act=delete]').click();
    await expect(second).toHaveCount(0);
    await first.locator('[data-act=edit]').click();
    await page.locator('.cs-edit-note').fill('A later note during undo');
    await page.locator('[data-act=save]').click();
    await expect(first).toContainText('A later note during undo');
    await peer.locator('#cs-undo').click();
    await expect(second).toHaveCount(1);
    await Promise.all([send(peer, 'Simultaneous one'), send(page, 'Simultaneous two')]);
    await Promise.all([idle(page), idle(peer)]);
    await peer.close();
    await page.reload();
    await expect(page.locator('#dtl-root')).toBeVisible();
    await pane(page);
    await expect(page.locator('.cs-card')).toHaveCount(4);
    await expect(first).toContainText('A later note during undo');
    await expect(first.locator('[data-act=pin]')).toHaveAttribute('aria-pressed', 'true');
    await expect(card(page, 'Library two passage')).toHaveCount(1);
    expect(pageErrors).toEqual([]);
  });
}

test('simultaneous edits retain the conflicting draft and merge independent changes', async ({ page, pageErrors }) => {
  await boot(page);
  await send(page, 'Study passage');
  await idle(page);
  await pane(page);
  const peer = await openPeer(page, pageErrors);
  await boot(peer);
  await pane(peer);
  for (const p of [page, peer]) {
    await p.locator('[data-act=edit]').click();
    await p.locator('.cs-edit-note').fill(p === peer ? 'peer draft' : 'first writer');
  }
  await peer.locator('.cs-edit-note').evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 4));
  await page.locator('[data-act=save]').click();
  await expect(page.locator('.cs-note')).toHaveText('first writer');
  await expect(peer.locator('.cs-edit-note')).toHaveValue('peer draft');
  expect(await peer.locator('.cs-edit-note').evaluate((el: HTMLInputElement) => el.selectionEnd)).toBe(4);
  await peer.locator('[data-act=save]').click();
  await expect(peer.locator('.cs-edit [role=alert]')).toContainText('Copy your draft');
  await expect(peer.locator('.cs-edit-note')).toHaveValue('peer draft');
  expect((await stack(page))[0].note).toBe('first writer');
  await peer.locator('[data-act=cancel]').click();
  await peer.locator('[data-act=edit]').click();
  await peer.locator('.cs-edit-note').fill('independent note');
  await page.locator('[data-act=pin]').click();
  await expect(page.locator('[data-act=pin]')).toHaveAttribute('aria-pressed', 'true');
  await peer.locator('[data-act=save]').click();
  await expect(peer.locator('.cs-note')).toHaveText('independent note');
  expect(await stack(page)).toMatchObject([{ note: 'independent note', pinned: true }]);
  await peer.close();
  await page.locator('#cs-undo').click();
  await expect(page.locator('#cs-undo')).toBeDisabled();
  expect(await stack(page)).toMatchObject([{ note: 'independent note', pinned: true }]);
  expect(pageErrors).toEqual([]);
});

test('denied clipboard writes preserve the previous stack and make copies and undo retryable', async ({ page, pageErrors }) => {
  await boot(page);
  await send(page, 'Original');
  await idle(page);
  await pane(page);
  await page.locator('[data-act=delete]').click();
  await expect(page.locator('.cs-card')).toHaveCount(0);
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'folio_clip_stack_v1' && document.body.dataset.denyClips) throw new DOMException('full', 'QuotaExceededError');
      original.call(this, key, value);
    };
    document.body.dataset.denyClips = 'yes';
  });
  await page.locator('#cs-undo').click();
  await expect(page.locator('#cs-undo')).toBeEnabled();
  await send(page, 'Recover me');
  await expect(page.locator('[data-cs-retry]')).toBeVisible();
  await expect(page.locator('.cs-card')).toHaveCount(0);
  expect(await stack(page)).toEqual([]);
  expectAccessible(await audit(page), 'Recover a clipboard capture');
  await page.evaluate(() => { delete document.body.dataset.denyClips; });
  await page.locator('[data-cs-retry]').click();
  await idle(page);
  await page.locator('#cs-undo').click();
  await expect(page.locator('.cs-card')).toHaveCount(2);
  expect((await stack(page)).map((c: { text: string }) => c.text).sort()).toEqual(['Original', 'Recover me']);
  expect(pageErrors).toEqual([]);
});
