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
