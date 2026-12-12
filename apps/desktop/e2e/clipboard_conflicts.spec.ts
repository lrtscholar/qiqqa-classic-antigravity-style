import type { Page } from '@playwright/test';
import { audit, boot, expect, expectAccessible, test } from './fixtures';

const stack = (p: Page) => p.evaluate(() => JSON.parse(localStorage.getItem('folio_clip_stack_v1') || '{"clips":[]}').clips);

async function openPeer(page: Page, errors: string[]) {
  const peer = await page.context().newPage();
  peer.on('pageerror', (e) => errors.push(e.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  return peer;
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
  await expect.poll(() => p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("folio_clip_pending/")).length)).toBe(0);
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
  // The owning tab can repaint before the other renderer receives its storage event.
  await expect.poll(() => stack(page)).toMatchObject([{ note: 'independent note', pinned: true }]);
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
