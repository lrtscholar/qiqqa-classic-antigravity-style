import type { Page } from '@playwright/test';
import { boot, expect, test } from './fixtures';

const sender = (page: Page, text: string) => page.evaluate((text) => {
  const event = new CustomEvent('folio:clip', {
    detail: { text, contentType: 'quote', sourceDocId: 'doc-fsrs', page: 3 }, cancelable: true,
  });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}, text);

const openStack = async (page: Page) => {
  await page.keyboard.press('Control+Alt+v');
  await expect(page.locator('.cs-pane')).toBeVisible();
};

test('a saved pinned excerpt and its note survive a copy from a second window', async ({ page, context, pageErrors }) => {
  await boot(page);
  const peer = await context.newPage();
  peer.on('pageerror', (err) => pageErrors.push(err.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  await openStack(peer);
  await expect(peer.locator('.cs-card')).toHaveCount(0);
  await sender(page, 'Excerpt from the first window');
  await openStack(page);
  const card = page.locator('.cs-card').filter({ hasText: 'Excerpt from the first window' });
  await card.locator('[data-act=pin]').click();
  await expect(card.locator('[data-act=pin]')).toHaveAttribute('aria-pressed', 'true');
  await card.locator('[data-act=edit]').click();
  await card.locator('.cs-edit-note').fill('Unique annotation on the first excerpt');
  await card.locator('[data-act=save]').click();
  const storage = (tab: Page) => tab.evaluate(() => localStorage.getItem('folio_clip_stack_v1'));
  await expect.poll(() => storage(peer)).toContain('Unique annotation on the first excerpt');
  await sender(peer, 'Excerpt from the second window');
  await expect.poll(() => storage(page)).toContain('Excerpt from the second window');
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await expect.poll(() => storage(page)).toContain('Unique annotation on the first excerpt');
  if (!await page.locator('.cs-pane').isVisible()) await openStack(page);
  await expect(page.locator('.cs-card')).toHaveCount(2);
  await expect(card.locator('[data-act=pin]')).toHaveAttribute('aria-pressed', 'true');
  await expect(card).toContainText('Unique annotation on the first excerpt');
  await peer.close();
  expect(pageErrors).toEqual([]);
});

const waiting = (page: Page) => page.evaluate(() =>
  Object.keys(localStorage).filter((key) => key.startsWith('folio_clip_pending/')).length);

test('an acknowledged passage survives closing its tab during a queued write and needs an explicit retry', async ({ page, context, pageErrors }) => {
  await boot(page);
  const writer = await context.newPage();
  writer.on('pageerror', (err) => pageErrors.push(err.message));
  await writer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(writer);
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    void navigator.locks.request('folio-clip-stack', () => new Promise<void>((release) => {
      window.addEventListener('release-clip-test', () => release(), { once: true });
      resolve();
    })).catch(reject);
  }));
  try {
    expect(await sender(writer, 'Retain during interruption')).toBe(true);
    expect(await waiting(writer)).toBe(1);
    await writer.close({ runBeforeUnload: false });
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event('release-clip-test')));
  }
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await openStack(page);
  await expect(page.locator('[data-cs-retry]')).toBeVisible();
  await expect(page.locator('.cs-card')).toHaveCount(0);
  await page.locator('[data-cs-retry]').click();
  await expect(page.locator('.cs-card')).toHaveCount(1);
  await expect(page.locator('.cs-card')).toContainText('Retain during interruption');
  await expect.poll(() => waiting(page)).toBe(0);
  expect(pageErrors).toEqual([]);
});

test('simultaneous copies keep both passages when browser notifications and Web Locks are unavailable', async ({ page, context, pageErrors }) => {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined });
    window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true);
  });
  await boot(page);
  const peer = await context.newPage();
  peer.on('pageerror', (err) => pageErrors.push(err.message));
  await peer.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('internetdisconnected'));
  await boot(peer);
  const names = ['First contributor', 'Second contributor'];
  const results = await Promise.all([sender(page, names[0]), sender(peer, names[1])]);
  expect(results).toEqual([true, true]);
  await expect.poll(() => waiting(page)).toBe(0);
  await peer.close();
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await openStack(page);
  await expect(page.locator('.cs-card')).toHaveCount(2);
  for (const name of names) await expect(page.locator('.cs-card').filter({ hasText: name })).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('recapturing a passage keeps both annotations and refuses a partial image', async ({ page, pageErrors }) => {
  await boot(page);
  const accepted = await page.evaluate(() => {
    const send = (detail: unknown) => !window.dispatchEvent(new CustomEvent('folio:clip', { cancelable: true, detail }));
    const capture = { text: 'Same passage', sourceDocId: 'doc-fsrs', page: 2 };
    return [
      send(capture), send({ ...capture, note: 'a'.repeat(2050) + ' end marker' }),
      send({ ...capture, note: 'Other note' }),
      send({ ...capture, contentType: 'image', imageDataUrl: 'data:image/png;base64,' + 'A'.repeat(400001) }),
    ];
  });
  expect(accepted).toEqual([true, true, true, false]);
  await expect.poll(() => waiting(page)).toBe(0);
  await page.reload();
  await expect(page.locator('.qiqqa-statusbar')).toBeVisible();
  await openStack(page);
  await expect(page.locator('.cs-card')).toHaveCount(2);
  await expect(page.locator('.cs-card').filter({ hasText: 'end marker' })).toHaveCount(1);
  await expect(page.locator('.cs-card').filter({ hasText: 'Other note' })).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('discarding a recovery copy requires explicit confirmation with Keep focused first', async ({ page, pageErrors }) => {
  await boot(page);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === 'folio_clip_stack_v1') throw new DOMException('full', 'QuotaExceededError');
      write.call(this, k, v);
    };
  });
  expect(await sender(page, 'Pending recovery discard')).toBe(true);
  await openStack(page);
  await page.locator('[data-cs-discard]').click();
  await expect(page.locator('[data-cs-keep]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-cs-discard]')).toBeFocused();
  expect(await waiting(page)).toBe(1);
  await page.locator('[data-cs-discard]').click();
  await page.locator('[data-cs-forget]').click();
  await expect(page.locator('[data-cs-retry]')).toHaveCount(0);
  expect(await waiting(page)).toBe(0);
  await expect(page.locator('#cs-collection')).toBeFocused();
  await expect(page.locator('.cs-card')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
